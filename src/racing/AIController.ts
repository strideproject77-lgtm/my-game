import { normalizeAngle } from '../core/math.ts';
import type { InputState, VehicleState } from '../core/types.ts';
import { RoadDef, RoadNetwork } from '../world/RoadNetwork.ts';

export class AIController {
  private road: RoadDef;
  private roadNetwork: RoadNetwork;
  private difficulty: number;
  private laneOffset: number;
  private progressT = 0;
  private currentAvoidance = 0;
  private targetAvoidance = 0;
  private avoidanceHold = 0;
  private lastSteer = 0;

  constructor(roadNetwork: RoadNetwork, road: RoadDef, difficulty = 0.78, laneOffset = 0, initialT = 0) {
    this.roadNetwork = roadNetwork;
    this.road = road;
    this.difficulty = Math.max(0.45, Math.min(1.05, difficulty));
    this.laneOffset = laneOffset;
    this.progressT = initialT;
  }

  public setProgressT(t: number): void {
    this.progressT = this.road.closed ? ((t % 1) + 1) % 1 : Math.max(0, Math.min(1, t));
  }

  private choosePassingOffset(state: VehicleState, racers: Array<{ x: number; z: number }>, forward: { x: number; z: number }, right: { x: number; z: number }): number {
    let blocked = false;
    let leftOccupied = false;
    let rightOccupied = false;
    for (const racer of racers) {
      const dx = racer.x - state.position.x;
      const dz = racer.z - state.position.z;
      const longitudinal = dx * forward.x + dz * forward.z;
      const lateral = dx * right.x + dz * right.z;
      if (longitudinal < 2 || longitudinal > 22 || Math.abs(lateral) > 3.5) continue;
      blocked = true;
    }
    if (!blocked) return 0;
    const halfSafe = Math.max(0, this.road.width * 0.34 - Math.abs(this.laneOffset));
    if (halfSafe < 1.2) return 0;
    for (const racer of racers) {
      const dx = racer.x - state.position.x;
      const dz = racer.z - state.position.z;
      const longitudinal = dx * forward.x + dz * forward.z;
      const lateral = dx * right.x + dz * right.z;
      if (longitudinal < -2 || longitudinal > 18) continue;
      if (lateral > 0.6) rightOccupied = true;
      if (lateral < -0.6) leftOccupied = true;
    }
    if (!leftOccupied && rightOccupied) return -Math.min(halfSafe, 2.5);
    if (!rightOccupied && leftOccupied) return Math.min(halfSafe, 2.5);
    if (!leftOccupied && !rightOccupied) return Math.min(halfSafe, 2.5);
    return 0;
  }

  public computeInput(state: VehicleState, allRacersPos: Array<{ x: number; z: number }>, dt: number): InputState {
    const stepDt = Math.max(0, Math.min(dt, 0.1));
    const search = this.roadNetwork.findNearestRoad(state.position.x, state.position.z, 60);
    if (search && search.road.id === this.road.id) this.progressT = search.sample.t;

    const lookAheadDist = 16 + state.speedMs * 0.65;
    const dT = lookAheadDist / Math.max(40, this.road.totalLength);
    const targetT = this.road.closed ? (this.progressT + dT) % 1 : Math.min(0.99, this.progressT + dT);
    const targetSample = this.roadNetwork.sampleRoadAtT(this.road, targetT);

    const fwdX = 2 * (state.quaternion.x * state.quaternion.z + state.quaternion.w * state.quaternion.y);
    const fwdZ = 1 - 2 * (state.quaternion.x * state.quaternion.x + state.quaternion.y * state.quaternion.y);
    const rightX = fwdZ;
    const rightZ = -fwdX;
    const forward = { x: fwdX, z: fwdZ };
    const right = { x: rightX, z: rightZ };
    const desiredAvoidance = this.choosePassingOffset(state, allRacersPos, forward, right);
    if (Math.abs(desiredAvoidance - this.targetAvoidance) > 0.5) {
      this.targetAvoidance = desiredAvoidance;
      this.avoidanceHold = desiredAvoidance === 0 ? 0.25 : 0.7;
    }
    this.avoidanceHold = Math.max(0, this.avoidanceHold - stepDt);
    if (this.avoidanceHold === 0 && this.targetAvoidance !== 0) this.targetAvoidance = 0;
    const laneRate = this.targetAvoidance === 0 ? 2.8 : 1.8;
    this.currentAvoidance += Math.max(-laneRate * stepDt, Math.min(laneRate * stepDt, this.targetAvoidance - this.currentAvoidance));
    const laneLimit = this.road.width * 0.34;
    const dynamicOffset = Math.max(-laneLimit, Math.min(laneLimit, this.laneOffset + this.currentAvoidance));
    const targetPos = this.roadNetwork.getPointInLane(targetSample, dynamicOffset);

    const farT = this.road.closed ? (this.progressT + dT * 2.2) % 1 : Math.min(0.995, this.progressT + dT * 2.2);
    const farSample = this.roadNetwork.sampleRoadAtT(this.road, farT);
    const curHeading = Math.atan2(targetSample.tx, targetSample.tz);
    const farHeading = Math.atan2(farSample.tx, farSample.tz);
    const curvature = Math.abs(normalizeAngle(farHeading - curHeading));

    const desiredHeading = Math.atan2(targetPos.x - state.position.x, targetPos.z - state.position.z);
    const carHeading = Math.atan2(fwdX, fwdZ);
    const err = normalizeAngle(desiredHeading - carHeading);
    const rawSteer = Math.max(-1, Math.min(1, -err * 2.1));
    const steerRate = 3.8 * stepDt;
    this.lastSteer += Math.max(-steerRate, Math.min(steerRate, rawSteer - this.lastSteer));
    const steer = this.lastSteer;

    const maxSpeed = 68 * this.difficulty;
    const cornerSpeed = Math.max(12, (38 - curvature * 26) * this.difficulty);
    const targetSpeed = curvature > 0.25 ? Math.min(maxSpeed, cornerSpeed) : maxSpeed;
    const speedErr = targetSpeed - state.speedMs;
    let throttle = 0;
    let brake = 0;
    if (speedErr > 1) throttle = Math.min(1, 0.35 + speedErr * 0.14);
    else if (speedErr < -2.2) brake = Math.min(1, (-speedErr - 1.5) * 0.18);
    else throttle = 0.25;
    if (Math.abs(err) > 0.9) throttle *= 0.45;
    if (Math.abs(this.currentAvoidance) > 0.8) throttle *= 0.9;

    return {
      throttle, brake, steer, handbrake: 0, clutch: 0,
      shiftUpPressed: false, shiftDownPressed: false, cameraTogglePressed: false,
      lightsTogglePressed: false, highBeamsTogglePressed: false, resetPressed: false,
      horn: false, freeCamDeltaX: 0, freeCamDeltaY: 0, freeCamZoom: 0, usingTouch: false
    };
  }
}