import { normalizeAngle } from '../core/math.ts';
import type { InputState, VehicleState } from '../core/types.ts';
import { RoadDef, RoadNetwork } from '../world/RoadNetwork.ts';

export class AIController {
  private road: RoadDef;
  private roadNetwork: RoadNetwork;
  private difficulty: number; // 0.5..1.0
  private laneOffset: number;
  private progressT = 0;

  constructor(roadNetwork: RoadNetwork, road: RoadDef, difficulty = 0.78, laneOffset = 0, initialT = 0) {
    this.roadNetwork = roadNetwork;
    this.road = road;
    this.difficulty = Math.max(0.45, Math.min(1.05, difficulty));
    this.laneOffset = laneOffset;
    this.progressT = initialT;
  }

  public setProgressT(t: number): void {
    this.progressT = t;
  }

  public computeInput(state: VehicleState, allRacersPos: Array<{ x: number; z: number }>, dt: number): InputState {
    // Advance target spline fraction near nearest point ahead of car
    const search = this.roadNetwork.findNearestRoad(state.position.x, state.position.z, 60);
    if (search && search.road.id === this.road.id) {
      this.progressT = search.sample.t;
    }

    const lookAheadDist = 16 + state.speedMs * 0.65;
    const dT = lookAheadDist / Math.max(40, this.road.totalLength);
    const targetT = this.road.closed ? (this.progressT + dT) % 1 : Math.min(0.99, this.progressT + dT);
    const targetSample = this.roadNetwork.sampleRoadAtT(this.road, targetT);

    // Only react to cars actually ahead and overlapping our lane. Choose the
    // clearer side instead of oscillating whenever any nearby car is detected.
    let dynamicOffset = this.laneOffset;
    const fwdX = 2 * (state.quaternion.x * state.quaternion.z + state.quaternion.w * state.quaternion.y);
    const fwdZ = 1 - 2 * (state.quaternion.x * state.quaternion.x + state.quaternion.y * state.quaternion.y);
    const rightX = fwdZ;
    const rightZ = -fwdX;
    let blockedAhead = false;
    let leftClearance = this.road.width * 0.34;
    let rightClearance = this.road.width * 0.34;
    for (const racer of allRacersPos) {
      const dx = racer.x - state.position.x;
      const dz = racer.z - state.position.z;
      const longitudinal = dx * fwdX + dz * fwdZ;
      const lateral = dx * rightX + dz * rightZ;
      if (longitudinal < 0.5 || longitudinal > 16 || Math.abs(lateral) > 3.1) continue;
      blockedAhead = true;
      if (lateral >= 0) rightClearance = Math.min(rightClearance, Math.max(0, Math.abs(lateral) - 3.0));
      else leftClearance = Math.min(leftClearance, Math.max(0, Math.abs(lateral) - 3.0));
    }
    if (blockedAhead) {
      const preferRight = rightClearance > leftClearance;
      const avoidance = preferRight ? 3.0 : -3.0;
      dynamicOffset = this.laneOffset + avoidance;
    }
    const halfSafe = this.road.width * 0.34;
    dynamicOffset = Math.max(-halfSafe, Math.min(halfSafe, dynamicOffset));

    const targetPos = this.roadNetwork.getPointInLane(targetSample, dynamicOffset);

    // Look further ahead for corner curvature braking estimation
    const farT = this.road.closed ? (this.progressT + dT * 2.2) % 1 : Math.min(0.995, this.progressT + dT * 2.2);
    const farSample = this.roadNetwork.sampleRoadAtT(this.road, farT);
    const curHeading = Math.atan2(targetSample.tx, targetSample.tz);
    const farHeading = Math.atan2(farSample.tx, farSample.tz);
    const curvature = Math.abs(normalizeAngle(farHeading - curHeading));

    // Steering angle to target
    const desiredHeading = Math.atan2(targetPos.x - state.position.x, targetPos.z - state.position.z);
    const fwdX = 2 * (state.quaternion.x * state.quaternion.z + state.quaternion.w * state.quaternion.y);
    const fwdZ = 1 - 2 * (state.quaternion.x * state.quaternion.x + state.quaternion.y * state.quaternion.y);
    const carHeading = Math.atan2(fwdX, fwdZ);
    // The chase camera faces +Z: screen-right is world -X and therefore negative yaw.
    const err = normalizeAngle(desiredHeading - carHeading);
    const steer = Math.max(-1, Math.min(1, -err * 2.1));

    // Target corner speed based on curvature and difficulty
    const maxSpeed = 68 * this.difficulty;
    const cornerSpeed = Math.max(12, (38 - curvature * 26) * this.difficulty);
    const targetSpeed = curvature > 0.25 ? Math.min(maxSpeed, cornerSpeed) : maxSpeed;

    const speedErr = targetSpeed - state.speedMs;
    let throttle = 0;
    let brake = 0;
    if (speedErr > 1.0) {
      throttle = Math.min(1, 0.35 + speedErr * 0.14);
    } else if (speedErr < -2.2) {
      brake = Math.min(1, (-speedErr - 1.5) * 0.18);
    } else {
      throttle = 0.25;
    }

    // Reduce throttle if way off heading
    if (Math.abs(err) > 0.9) throttle *= 0.45;

    return {
      throttle,
      brake,
      steer,
      handbrake: 0,
      clutch: 0,
      shiftUpPressed: false,
      shiftDownPressed: false,
      cameraTogglePressed: false,
      lightsTogglePressed: false,
      highBeamsTogglePressed: false,
      resetPressed: false,
      horn: false,
      freeCamDeltaX: 0,
      freeCamDeltaY: 0,
      freeCamZoom: 0,
      usingTouch: false
    };
  }
}
