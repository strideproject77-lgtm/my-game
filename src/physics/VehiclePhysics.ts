import {
  clamp,
  DEG2RAD,
  GRAVITY,
  quatFromAxisAngleY,
  quatGetYaw,
  quatIntegrateWorld,
  quatInvRotateVec,
  quatRotateVec,
  RAD2DEG,
  v3Add,
  v3Cross,
  v3Dot,
  v3Len,
  v3Norm,
  v3Scale,
  v3Sub
} from '../core/math.ts';
import type {
  AssistSettings,
  BuildingCollider,
  ComputedVehicleSpec,
  InputState,
  SurfaceType,
  Vec3,
  VehicleState,
  WheelTelemetry
} from '../core/types.ts';
import { EngineSim } from './EngineSim.ts';
import { computeAckermannAngles, computeWheelSuspension, getEffectiveRestLengths } from './Suspension.ts';
import { playerSteerRate, playerSteerTarget } from './Steering.ts';
import { computeTireForces, SURFACE_GRIP, TIRE_COMPOUNDS } from './TireModel.ts';
import { TransmissionSim } from './Transmission.ts';

export interface GroundSample {
  height: number;
  normal: Vec3;
  surface: SurfaceType;
}

export interface PhysicsWorldQuery {
  sampleGround(x: number, z: number): GroundSample;
  getCollidersNear(x: number, z: number, radius: number): BuildingCollider[];
  getRoadWallCollision(x: number, z: number, radius: number): { normal: Vec3; penetration: number } | null;
  wetness: number; // 0..1
  ambientTempC: number;
}

export interface AudioEventFlags {
  blowOff: boolean;
  shift: boolean;
  collisionIntensity: number; // 0..1
  limiterCut: boolean;
}

const AIR_DENSITY = 1.225;

/**
 * Separating-axis test between the vehicle's oriented footprint and a world AABB.
 * The returned normal always points from the obstacle toward the vehicle.
 */
function vehicleAabbContact(
  centerX: number,
  centerZ: number,
  right: Vec3,
  forward: Vec3,
  halfWidth: number,
  halfLength: number,
  box: BuildingCollider
): { normal: Vec3; penetration: number } | null {
  const boxX = (box.minX + box.maxX) * 0.5;
  const boxZ = (box.minZ + box.maxZ) * 0.5;
  const boxHalfX = (box.maxX - box.minX) * 0.5;
  const boxHalfZ = (box.maxZ - box.minZ) * 0.5;
  const dx = centerX - boxX;
  const dz = centerZ - boxZ;
  const axes: Vec3[] = [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: right.x, y: 0, z: right.z },
    { x: forward.x, y: 0, z: forward.z }
  ];
  let minOverlap = Number.POSITIVE_INFINITY;
  let contactNormal: Vec3 | null = null;

  for (const axis of axes) {
    const distance = dx * axis.x + dz * axis.z;
    const vehicleRadius =
      halfWidth * Math.abs(right.x * axis.x + right.z * axis.z) +
      halfLength * Math.abs(forward.x * axis.x + forward.z * axis.z);
    const obstacleRadius = boxHalfX * Math.abs(axis.x) + boxHalfZ * Math.abs(axis.z);
    const overlap = vehicleRadius + obstacleRadius - Math.abs(distance);
    if (overlap <= 0) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const direction = Math.abs(distance) > 1e-5 ? Math.sign(distance) : 1;
      contactNormal = { x: axis.x * direction, y: 0, z: axis.z * direction };
    }
  }

  return contactNormal ? { normal: contactNormal, penetration: minOverlap } : null;
}

export class VehiclePhysics {
  public spec: ComputedVehicleSpec;
  public state: VehicleState;
  public audioEvents: AudioEventFlags = {
    blowOff: false,
    shift: false,
    collisionIntensity: 0,
    limiterCut: false
  };

  private engineSim = new EngineSim();
  private transmissionSim = new TransmissionSim();
  private wheelLocalAnchors: Vec3[] = [];
  private wheelPrevLengths: [number, number, number, number] = [0.3, 0.3, 0.3, 0.3];
  private inertiaDiag: Vec3 = { x: 2200, y: 2600, z: 620 };
  private smoothSteer = 0;
  private drifting = false;
  private smoothThrottle = 0;
  private smoothBrake = 0;
  private prevForwardSpeed = 0;
  private prevLateralSpeed = 0;

  constructor(spec: ComputedVehicleSpec, spawnPos: Vec3 = { x: 0, y: 2, z: 0 }, spawnYaw = 0) {
    this.spec = spec;
    this.state = this.createInitialState(spawnPos, spawnYaw);
    this.rebuildGeometryCache();
  }

  private rebuildGeometryCache(): void {
    const d = this.spec.base.dimensions;
    const frontZ = d.wheelbase * (1 - d.frontWeightDist);
    const rearZ = -d.wheelbase * d.frontWeightDist;
    const attachY = -d.cgHeight + d.frontWheelRadius + 0.08;
    const attachYR = -d.cgHeight + d.rearWheelRadius + 0.08;

    // Right-handed: +X = right, +Y = up, +Z = forward
    this.wheelLocalAnchors = [
      { x: -d.frontTrack * 0.5, y: attachY, z: frontZ }, // FL
      { x: d.frontTrack * 0.5, y: attachY, z: frontZ },  // FR
      { x: -d.rearTrack * 0.5, y: attachYR, z: rearZ },  // RL
      { x: d.rearTrack * 0.5, y: attachYR, z: rearZ }    // RR
    ];

    // Box approximation inertia tensor for realistic pitch, roll, yaw response
    const m = this.spec.massKg;
    const L = d.length;
    const W = d.width;
    const H = d.height;
    this.inertiaDiag = {
      x: (m * (H * H + L * L)) / 11.2, // pitch
      y: (m * (W * W + L * L)) / 10.6, // yaw
      z: (m * (W * W + H * H)) / 11.5  // roll
    };
  }

  private createInitialState(spawnPos: Vec3, spawnYaw: number): VehicleState {
    const [restF, restR] = getEffectiveRestLengths(this.spec.suspension);
    const wheels: WheelTelemetry[] = [0, 1, 2, 3].map((i) => ({
      index: i,
      grounded: true,
      compression: 0.4,
      suspensionLength: (i < 2 ? restF : restR) * 0.6,
      normalLoadN: (this.spec.massKg * GRAVITY) / 4,
      angularVelocity: 0,
      steerAngle: 0,
      slipRatio: 0,
      slipAngle: 0,
      longitudinalForceN: 0,
      lateralForceN: 0,
      temperatureC: 34,
      wear: 0,
      surface: 'asphalt',
      worldContact: { ...spawnPos },
      worldWheelPos: { ...spawnPos },
      skidIntensity: 0,
      spinAngle: 0
    }));

    return {
      position: { ...spawnPos },
      velocity: { x: 0, y: 0, z: 0 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      quaternion: quatFromAxisAngleY(spawnYaw),
      speedMs: 0,
      speedKmh: 0,
      forwardSpeedMs: 0,
      lateralSpeedMs: 0,
      rpm: this.spec.engine.idleRpm,
      throttle: 0,
      brake: 0,
      clutch: 0,
      steerInput: 0,
      handbrake: 0,
      gear: 1,
      shiftingTimer: 0,
      boostBar: 0,
      engineTempC: 76,
      fuelL: this.spec.engine.fuelCapacityL,
      engineHealth: 1,
      transmissionHealth: 1,
      bodyHealth: 1,
      absActive: false,
      tcsActive: false,
      escActive: false,
      isDrifting: false,
      driftAngleDeg: 0,
      driftScoreCurrent: 0,
      gForceLong: 0,
      gForceLat: 0,
      wheelLoadTotalN: this.spec.massKg * GRAVITY,
      horsepowerNow: 0,
      torqueNowNm: 0,
      lightsOn: true,
      highBeams: false,
      brakeLightsOn: false,
      reverseLightsOn: false,
      hazardLights: false,
      hornActive: false,
      wheels
    };
  }

  public setSpec(spec: ComputedVehicleSpec): void {
    this.spec = spec;
    this.rebuildGeometryCache();
    this.state.fuelL = Math.min(this.state.fuelL, spec.engine.fuelCapacityL);
  }

  public resetTo(pos: Vec3, yaw: number, repair = false): void {
    const prevLights = this.state.lightsOn;
    const prevFuel = repair ? this.spec.engine.fuelCapacityL : this.state.fuelL;
    this.state = this.createInitialState(pos, yaw);
    this.state.lightsOn = prevLights;
    this.state.fuelL = prevFuel;
    this.engineSim.reset();
    this.smoothSteer = 0;
    this.drifting = false;
    this.smoothThrottle = 0;
    this.smoothBrake = 0;
    this.prevForwardSpeed = 0;
    this.prevLateralSpeed = 0;
    const [restF, restR] = getEffectiveRestLengths(this.spec.suspension);
    this.wheelPrevLengths = [restF * 0.6, restF * 0.6, restR * 0.6, restR * 0.6];
  }

  public refuelAndRepair(): void {
    this.state.fuelL = this.spec.engine.fuelCapacityL;
    this.state.engineHealth = 1;
    this.state.transmissionHealth = 1;
    this.state.bodyHealth = 1;
    this.state.engineTempC = this.spec.engine.optimalTempC;
    for (const w of this.state.wheels) {
      w.wear = 0;
      w.temperatureC = TIRE_COMPOUNDS[this.spec.tireCompound].optimalTempC * 0.65;
    }
  }

  private getWheelRadius(idx: number): number {
    return idx < 2 ? this.spec.base.dimensions.frontWheelRadius : this.spec.base.dimensions.rearWheelRadius;
  }

  public step(input: InputState, assists: AssistSettings, world: PhysicsWorldQuery, dt: number): void {
    const clampedDt = clamp(dt, 0.001, 0.025);
    const s = this.state;
    const spec = this.spec;
    const mass = spec.massKg;

    // Reset transient audio flags
    this.audioEvents.blowOff = false;
    this.audioEvents.shift = false;
    this.audioEvents.collisionIntensity = 0;
    this.audioEvents.limiterCut = false;

    // Local axes of chassis (+Z forward, +X right, +Y up)
    const fwdWorld = quatRotateVec(s.quaternion, { x: 0, y: 0, z: 1 });
    const rightWorld = quatRotateVec(s.quaternion, { x: 1, y: 0, z: 0 });
    const upWorld = quatRotateVec(s.quaternion, { x: 0, y: 1, z: 0 });

    const forwardSpeed = v3Dot(s.velocity, fwdWorld);
    const lateralSpeed = v3Dot(s.velocity, rightWorld);
    const speedMs = v3Len(s.velocity);

    // Smooth driver inputs for realistic weight transfer & keyboard drivability
    const sens = clamp(assists.steerSensitivity, 0.4, 1.8);
    let desiredSteer: number;
    let steerRate: number;
    if (input.player) {
      desiredSteer = playerSteerTarget({
        input: input.steer,
        speedMs,
        forwardSpeedMs: forwardSpeed,
        lateralSpeedMs: lateralSpeed,
        maxSteerAngleDeg: spec.suspension.maxSteerAngleDeg,
        wheelbase: spec.base.dimensions.wheelbase,
        sensitivity: sens,
        counterSteerAssist: assists.autoCounterSteer
      });
      steerRate = playerSteerRate(this.smoothSteer, desiredSteer, speedMs, input.analogSteer === true);
    } else {
      const speedSteerScale = clamp(1.0 - (speedMs / 75) * 0.42, 0.56, 1.0);
      desiredSteer = clamp(input.steer * sens * speedSteerScale, -1, 1);
      steerRate = 5.6;
    }

    // Player drift mode: started by the handbrake in a turn (or a big slide), ends once the car is straight.
    const slide = forwardSpeed > 4 ? Math.atan2(lateralSpeed, forwardSpeed) : 0;
    if (input.player && speedMs > 9 && forwardSpeed > 4 && ((input.handbrake > 0.3 && Math.abs(input.steer) > 0.2) || Math.abs(slide) > 0.28)) {
      this.drifting = true;
    } else if (speedMs < 7 || forwardSpeed <= 4 || (input.handbrake < 0.1 && Math.abs(slide) < 0.1 && (Math.abs(input.steer) < 0.2 || input.throttle < 0.2))) {
      this.drifting = false;
    }
    if (this.drifting) {
      // Front wheels visibly counter-steer along the direction of travel.
      desiredSteer = clamp(-slide / (spec.suspension.maxSteerAngleDeg * DEG2RAD) + input.steer * 0.25, -1, 1);
      steerRate = 12;
    }
    this.smoothSteer += (desiredSteer - this.smoothSteer) * Math.min(1, clampedDt * steerRate);

    // Smart reverse handling when in automatic mode and stopped/reversing
    let effectiveThrottle = clamp(input.throttle, 0, 1);
    let effectiveBrake = clamp(input.brake, 0, 1);
    if (input.player && assists.transmissionMode === 'auto' && s.gear === -1) {
      // Pressing brake (S/Down) drives backwards; pressing throttle (W/Up) brakes forward to shift back to D
      if (input.brake > 0.05 && input.throttle < 0.05) {
        effectiveThrottle = input.brake;
        effectiveBrake = 0;
      } else if (input.throttle > 0.05) {
        effectiveBrake = input.throttle;
        effectiveThrottle = 0;
      }
    }

    this.smoothThrottle += (effectiveThrottle - this.smoothThrottle) * Math.min(1, clampedDt * 12);
    this.smoothBrake += (effectiveBrake - this.smoothBrake) * Math.min(1, clampedDt * 14);

    // Ackermann steering angles (positive steerInput => right turn => yaw negative around +Y)
    const [steerAngleL, steerAngleR] = computeAckermannAngles(
      this.smoothSteer,
      spec.suspension.maxSteerAngleDeg,
      spec.suspension.ackermann,
      spec.base.dimensions.wheelbase,
      spec.base.dimensions.frontTrack
    );

    // Update wheel raycasts & suspension forces first
    const [restF, restR] = getEffectiveRestLengths(spec.suspension);
    const springLengths: [number, number, number, number] = [restF, restF, restR, restR];
    const groundHits: GroundSample[] = [];
    const groundedFlags: boolean[] = [false, false, false, false];
    const wheelWorldAnchors: Vec3[] = [];
    const wheelContactPoints: Vec3[] = [];

    for (let i = 0; i < 4; i++) {
      const rest = i < 2 ? restF : restR;
      const radius = this.getWheelRadius(i);
      const anchorWorld = v3Add(s.position, quatRotateVec(s.quaternion, this.wheelLocalAnchors[i]));
      wheelWorldAnchors.push(anchorWorld);

      const sample = world.sampleGround(anchorWorld.x, anchorWorld.z);
      groundHits.push(sample);

      // Ray length from anchor down to ground along world -Y (adjusted for up tilt)
      const upDot = Math.max(0.45, upWorld.y);
      const distToGround = (anchorWorld.y - sample.height) / upDot;
      const suspLen = distToGround - radius;

      if (suspLen <= rest) {
        groundedFlags[i] = true;
        springLengths[i] = clamp(suspLen, 0.02, rest);
        wheelContactPoints.push({
          x: anchorWorld.x,
          y: sample.height,
          z: anchorWorld.z
        });
      } else {
        groundedFlags[i] = false;
        springLengths[i] = rest;
        wheelContactPoints.push({
          x: anchorWorld.x,
          y: anchorWorld.y - rest - radius,
          z: anchorWorld.z
        });
      }
    }

    // Anti-roll bar lateral load transfer per axle
    const antiRollFront = (springLengths[1] - springLengths[0]) * spec.suspension.frontAntiRoll;
    const antiRollRear = (springLengths[3] - springLengths[2]) * spec.suspension.rearAntiRoll;

    const normalLoads: [number, number, number, number] = [0, 0, 0, 0];
    const compressions: [number, number, number, number] = [0, 0, 0, 0];

    // Accumulated world force & torque
    let netForce: Vec3 = { x: 0, y: -mass * GRAVITY, z: 0 };
    let netTorque: Vec3 = { x: 0, y: 0, z: 0 };

    // Aerodynamic drag & downforce
    const dynamicPressure = 0.5 * AIR_DENSITY * speedMs * speedMs;
    const dragMag = dynamicPressure * spec.dragCoefficient * spec.base.frontalAreaM2;
    if (speedMs > 0.1) {
      const dragVec = v3Scale(s.velocity, -dragMag / speedMs);
      netForce = v3Add(netForce, dragVec);
    }

    const downforceF = dynamicPressure * spec.downforceFrontCoeff * spec.base.frontalAreaM2;
    const downforceR = dynamicPressure * spec.downforceRearCoeff * spec.base.frontalAreaM2;
    const aeroDownTotal = downforceF + downforceR;
    netForce = v3Add(netForce, v3Scale(upWorld, -aeroDownTotal));
    // Pitching torque from front/rear downforce balance
    const frontArm = spec.base.dimensions.wheelbase * (1 - spec.base.dimensions.frontWeightDist);
    const rearArm = spec.base.dimensions.wheelbase * spec.base.dimensions.frontWeightDist;
    netTorque = v3Add(
      netTorque,
      v3Scale(rightWorld, downforceF * frontArm - downforceR * rearArm)
    );

    // Compute wheel suspension forces and apply along ground/up normal
    let totalWheelLoad = 0;
    for (let i = 0; i < 4; i++) {
      if (!groundedFlags[i]) {
        this.wheelPrevLengths[i] = i < 2 ? restF : restR;
        continue;
      }

      const isFront = i < 2;
      const antiRoll = isFront ? (i === 0 ? -antiRollFront : antiRollFront) : i === 2 ? -antiRollRear : antiRollRear;

      const sf = computeWheelSuspension({
        restLength: isFront ? restF : restR,
        currentLength: springLengths[i],
        prevLength: this.wheelPrevLengths[i],
        springRate: isFront ? spec.suspension.frontSpringRate : spec.suspension.rearSpringRate,
        damperBump: isFront ? spec.suspension.frontDamperBump : spec.suspension.rearDamperBump,
        damperRebound: isFront ? spec.suspension.frontDamperRebound : spec.suspension.rearDamperRebound,
        antiRollForceN: antiRoll,
        dt: clampedDt
      });

      this.wheelPrevLengths[i] = springLengths[i];
      const aeroWheelAdd = (isFront ? downforceF : downforceR) * 0.5;
      normalLoads[i] = sf.normalForceN + aeroWheelAdd;
      compressions[i] = sf.compression;
      totalWheelLoad += normalLoads[i];

      const forceVec = v3Scale(groundHits[i].normal, sf.normalForceN);
      netForce = v3Add(netForce, forceVec);
      const r = v3Sub(wheelWorldAnchors[i], s.position);
      netTorque = v3Add(netTorque, v3Cross(r, forceVec));
    }

    // Transmission & Engine step
    const wheelOmegas: [number, number, number, number] = [
      s.wheels[0].angularVelocity,
      s.wheels[1].angularVelocity,
      s.wheels[2].angularVelocity,
      s.wheels[3].angularVelocity
    ];

    const preEngineTq = Math.max(
      0,
      spec.engine.basePeakTorqueNm * (0.4 + 0.6 * this.smoothThrottle) * (1 + Math.max(0, s.boostBar) * 0.6)
    );

    const driveOut = this.transmissionSim.step({
      transmission: spec.transmission,
      engine: spec.engine,
      drivetrain: spec.base.drivetrain,
      currentGear: s.gear,
      shiftingTimer: s.shiftingTimer,
      engineTorqueNm: preEngineTq,
      rpm: s.rpm,
      throttle: this.smoothThrottle,
      brake: this.smoothBrake,
      clutchInput: input.clutch,
      wheelOmegas,
      wheelRadius: spec.base.dimensions.rearWheelRadius,
      forwardSpeedMs: forwardSpeed,
      autoShift: assists.transmissionMode === 'auto',
      shiftUpReq: input.shiftUpPressed,
      shiftDownReq: input.shiftDownPressed,
      reverseExitRequest: input.player === true && input.throttle > 0.05,
      allowAutoReverse: input.player === true,
      transmissionHealth: s.transmissionHealth,
      dt: clampedDt
    });

    if (driveOut.shiftOccurred) {
      this.audioEvents.shift = true;
    }

    const engOut = this.engineSim.step({
      spec: spec.engine,
      rpm: s.rpm,
      throttle: driveOut.shiftingTimer > 0 ? 0 : this.smoothThrottle,
      boostBar: s.boostBar,
      tempC: s.engineTempC,
      fuelL: s.fuelL,
      health: s.engineHealth,
      wheelCoupledRpm: driveOut.coupledEngineRpm,
      clutchEngagement: driveOut.shiftingTimer > 0 ? 0 : 1 - input.clutch,
      vehicleSpeedMs: speedMs,
      ambientTempC: world.ambientTempC,
      dt: clampedDt
    });

    if (engOut.blowOffTriggered) this.audioEvents.blowOff = true;
    if (engOut.limiterCut) this.audioEvents.limiterCut = true;

    // Recompute exact wheel torques using real engine torque output
    const exactDrive = this.transmissionSim.step({
      transmission: spec.transmission,
      engine: spec.engine,
      drivetrain: spec.base.drivetrain,
      currentGear: driveOut.activeGear,
      shiftingTimer: driveOut.shiftingTimer,
      engineTorqueNm: engOut.torqueNm,
      rpm: engOut.rpm,
      throttle: this.smoothThrottle,
      brake: this.smoothBrake,
      clutchInput: input.clutch,
      wheelOmegas,
      wheelRadius: spec.base.dimensions.rearWheelRadius,
      forwardSpeedMs: forwardSpeed,
      autoShift: false,
      shiftUpReq: false,
      shiftDownReq: false,
      transmissionHealth: s.transmissionHealth,
      dt: 0.00001
    });

    // Traction Control, ABS & ESC detection
    let absActive = false;
    let tcsActive = false;
    let escActive = false;

    const compoundParams = TIRE_COMPOUNDS[spec.tireCompound];
    const maxTireGripRef = Math.max(0.5, compoundParams.peakMuLong);
    let maxSlipAngleDeg = 0;

    for (let i = 0; i < 4; i++) {
      const wheel = s.wheels[i];
      const isFront = i < 2;
      const radius = this.getWheelRadius(i);
      const steerRad = isFront ? (i === 0 ? steerAngleL : steerAngleR) : 0;
      const camberRad = (isFront ? spec.suspension.camberFrontDeg : spec.suspension.camberRearDeg) * DEG2RAD;
      const surface = groundHits[i].surface;
      const surfData = SURFACE_GRIP[surface];

      wheel.steerAngle = steerRad;
      wheel.grounded = groundedFlags[i];
      wheel.suspensionLength = springLengths[i];
      wheel.compression = compressions[i];
      wheel.normalLoadN = normalLoads[i];
      wheel.surface = surface;
      wheel.worldContact = wheelContactPoints[i];
      wheel.worldWheelPos = {
        x: wheelWorldAnchors[i].x - upWorld.x * springLengths[i],
        y: wheelWorldAnchors[i].y - upWorld.y * springLengths[i],
        z: wheelWorldAnchors[i].z - upWorld.z * springLengths[i]
      };

      // World velocity at contact patch
      const rVec = v3Sub(wheel.worldContact, s.position);
      const patchVelWorld = v3Add(s.velocity, v3Cross(s.angularVelocity, rVec));

      // Rotate patch velocity into wheel local frame (yawed by steerRad around chassis up)
      const cosS = Math.cos(steerRad);
      const sinS = Math.sin(steerRad);
      const vxChassis = v3Dot(patchVelWorld, rightWorld);
      const vzChassis = v3Dot(patchVelWorld, fwdWorld);

      // Right-handed: turning right (steerRad > 0) rotates forward (+Z) toward (+X)
      const vWheelFwd = vzChassis * cosS + vxChassis * sinS;
      const vWheelLat = vxChassis * cosS - vzChassis * sinS;

      // Wheel drive & brake torques
      let driveTq = exactDrive.wheelTorquesNm[i];
      if (assists.tcs && !this.drifting && driveTq > 0 && Math.abs(wheel.slipRatio) > 0.24 && input.handbrake < 0.1) {
        driveTq *= 0.48;
        tcsActive = true;
      }

      const bias = isFront ? spec.brakeBiasFront : 1 - spec.brakeBiasFront;
      let brakeTq = this.smoothBrake * spec.brakeTorqueNm * bias;
      if (assists.abs && brakeTq > 10 && Math.abs(wheel.slipRatio) > 0.22 && speedMs > 3.5) {
        brakeTq *= 0.35;
        absActive = true;
      }

      const handbrakeTq = !isFront ? input.handbrake * spec.brakeTorqueNm * 1.45 : 0;
      const totalBrakeTq = brakeTq + handbrakeTq;

      // Compute slip ratio
      const refSpeed = Math.max(Math.abs(vWheelFwd), Math.abs(wheel.angularVelocity * radius), 2.5);
      const slipRatio = wheel.grounded
        ? clamp((wheel.angularVelocity * radius - vWheelFwd) / refSpeed, -2.5, 2.5)
        : 0;

      // Compute slip angle (rad)
      const slipAngle = wheel.grounded
        ? Math.atan2(vWheelLat, Math.max(1.2, Math.abs(vWheelFwd)))
        : 0;

      wheel.slipRatio = slipRatio;
      wheel.slipAngle = slipAngle;
      if (Math.abs(slipAngle * RAD2DEG) > maxSlipAngleDeg) {
        maxSlipAngleDeg = Math.abs(slipAngle * RAD2DEG);
      }

      if (wheel.grounded) {
        const tf = computeTireForces({
          compound: spec.tireCompound,
          surface,
          wetness: world.wetness,
          normalLoadN: normalLoads[i],
          slipRatio,
          slipAngleRad: slipAngle,
          camberRad,
          temperatureC: wheel.temperatureC,
          wear: wheel.wear,
          wheelSpeedAbsMs: Math.abs(vWheelFwd),
          dt: clampedDt
        });

        wheel.longitudinalForceN = tf.fx;
        wheel.lateralForceN = tf.fy;
        wheel.skidIntensity = tf.skidIntensity;
        wheel.temperatureC = clamp(wheel.temperatureC + tf.heatDeltaC, 15, 165);
        wheel.wear = clamp(wheel.wear + tf.wearDelta, 0, 1);

        // Rolling resistance opposes wheel forward motion
        const rollResN = normalLoads[i] * compoundParams.rollingResistance * surfData.rolling;
        const rollForce = Math.abs(vWheelFwd) > 0.15 ? -Math.sign(vWheelFwd) * rollResN : 0;

        // Convert wheel forces back to chassis frame then world frame
        const fLongNet = tf.fx + rollForce;
        if (this.drifting && !isFront) tf.fy *= 0.8; // looser rear while drifting
        const fFwdChassis = fLongNet * cosS - tf.fy * sinS;
        const fRightChassis = fLongNet * sinS + tf.fy * cosS;

        const forceWorld = v3Add(
          v3Scale(fwdWorld, fFwdChassis),
          v3Scale(rightWorld, fRightChassis)
        );

        netForce = v3Add(netForce, forceWorld);
        netTorque = v3Add(netTorque, v3Cross(rVec, forceWorld));

        // Integrate wheel angular velocity with effective drivetrain inertia to avoid stiff oscillation
        const reflectedDrivetrainInertia = driveOut.activeGear === 0 ? 0 : 2.6;
        const wheelInertia = 1.6 + radius * 2.2 + reflectedDrivetrainInertia;
        const reactionTq = tf.fx * radius;
        const nextOmegaRaw = wheel.angularVelocity + ((driveTq - reactionTq) / wheelInertia) * clampedDt;

        // Apply brake torque opposing rotation without reversing direction
        const brakeDelta = (totalBrakeTq / wheelInertia) * clampedDt;
        if (Math.abs(nextOmegaRaw) <= brakeDelta) {
          wheel.angularVelocity = 0;
        } else {
          wheel.angularVelocity = nextOmegaRaw - Math.sign(nextOmegaRaw) * brakeDelta;
        }

        // Prevent unphysical runaway wheelspin
        const maxWheelOmega = (460 / 3.6) / radius;
        wheel.angularVelocity = clamp(wheel.angularVelocity, -maxWheelOmega * 0.35, maxWheelOmega);
      } else {
        // Airborne wheel free spin
        wheel.longitudinalForceN = 0;
        wheel.lateralForceN = 0;
        wheel.skidIntensity = 0;
        const wheelInertia = 1.5 + radius * 2.0;
        const omegaRaw = wheel.angularVelocity + (driveTq / wheelInertia) * clampedDt;
        const brakeDelta = (totalBrakeTq / wheelInertia) * clampedDt;
        wheel.angularVelocity = Math.abs(omegaRaw) <= brakeDelta ? 0 : omegaRaw - Math.sign(omegaRaw) * brakeDelta;
      }

      wheel.spinAngle = (wheel.spinAngle + wheel.angularVelocity * clampedDt) % (Math.PI * 2);
    }

    // Electronic Stability Control (applies gentle stabilizing yaw torque when spinning out)
    if (assists.esc && !this.drifting && speedMs > 9 && input.handbrake < 0.1) {
      const targetYawRate = (forwardSpeed * Math.tan((steerAngleL + steerAngleR) * 0.5)) / spec.base.dimensions.wheelbase;
      const yawErr = s.angularVelocity.y - targetYawRate;
      if (Math.abs(yawErr) > 0.32 && maxTireGripRef > 0.5) {
        const stabilizeTq = clamp(-yawErr * mass * 2.4, -mass * 4.5, mass * 4.5);
        netTorque.y += stabilizeTq;
        escActive = true;
      }
    }

    // Drift control: steer picks the angle, throttle holds it, lifting off straightens the car.
    if (this.drifting) {
      const throttle = clamp(input.throttle, 0, 1);
      const targetSlide = input.steer * (0.25 + 0.4 * Math.max(throttle, input.handbrake));
      const targetYawRate = -input.steer * 0.65 - (targetSlide - slide) * 2.6;
      netTorque.y += (targetYawRate - s.angularVelocity.y) * this.inertiaDiag.y * 5;
      // Keep momentum so the drift does not scrub to a stop.
      netForce = v3Add(netForce, v3Scale(fwdWorld, mass * 3.2 * throttle * Math.min(1, Math.abs(slide) * 2)));
    }

    // Road-car stability envelope: suppress accidental snap-oversteer without
    // interfering with intentional handbrake drifts or low-speed manoeuvring.
    // The correction only activates beyond the normal 8-degree tyre slip window.
    if (input.player && !this.drifting && input.handbrake < 0.1 && Math.abs(forwardSpeed) > 7) {
      const slipAngle = Math.atan2(lateralSpeed, Math.max(1.2, Math.abs(forwardSpeed)));
      const excessSlip = Math.sign(slipAngle) * Math.max(0, Math.abs(slipAngle) - 8 * DEG2RAD);
      if (Math.abs(excessSlip) > 0) {
        const lateralCorrection = clamp(-excessSlip * 2.8 * Math.abs(forwardSpeed), -GRAVITY * 0.62, GRAVITY * 0.62);
        netForce = v3Add(netForce, v3Scale(rightWorld, mass * lateralCorrection));
        const desiredYawRate = (forwardSpeed * Math.tan((steerAngleL + steerAngleR) * 0.5)) / spec.base.dimensions.wheelbase;
        const yawCorrection = clamp((desiredYawRate - s.angularVelocity.y) * 0.32, -1.8, 1.8);
        netTorque.y += yawCorrection * this.inertiaDiag.y;
        escActive = true;
      }
    }

    // Low-speed parking brake hold prevents micro-creep on hills
    if (speedMs < 0.35 && this.smoothThrottle < 0.04 && (this.smoothBrake > 0.25 || input.handbrake > 0.2)) {
      s.velocity.x *= 0.6;
      s.velocity.z *= 0.6;
      s.angularVelocity.y *= 0.6;
    }

    // Semi-implicit Euler linear integration
    const accelWorld = v3Scale(netForce, 1 / mass);
    s.velocity = v3Add(s.velocity, v3Scale(accelWorld, clampedDt));

    // Apply angular acceleration in local frame (diagonal inertia tensor)
    const torqueLocal = quatInvRotateVec(s.quaternion, netTorque);
    const omegaLocal = quatInvRotateVec(s.quaternion, s.angularVelocity);
    const dOmegaLocal: Vec3 = {
      x: torqueLocal.x / this.inertiaDiag.x,
      y: torqueLocal.y / this.inertiaDiag.y,
      z: torqueLocal.z / this.inertiaDiag.z
    };
    const nextOmegaLocal = v3Add(omegaLocal, v3Scale(dOmegaLocal, clampedDt));

    // Natural angular damping prevents oscillation instability
    nextOmegaLocal.x *= Math.exp(-3.8 * clampedDt);
    nextOmegaLocal.y *= Math.exp(-0.85 * clampedDt);
    nextOmegaLocal.z *= Math.exp(-4.2 * clampedDt);
    // Keep vehicle stable against unrealistic flips during extreme curb impacts
    nextOmegaLocal.x = clamp(nextOmegaLocal.x, -3.5, 3.5);
    nextOmegaLocal.z = clamp(nextOmegaLocal.z, -3.8, 3.8);

    s.angularVelocity = quatRotateVec(s.quaternion, nextOmegaLocal);
    const previousPosition = { ...s.position };
    const integratedTarget = v3Add(s.position, v3Scale(s.velocity, clampedDt));
    s.position = integratedTarget;
    s.quaternion = quatIntegrateWorld(s.quaternion, s.angularVelocity, clampedDt);

    // Four-corner suspension support: prevent the chassis from sinking through the
    // road while keeping the wheels free to follow slopes and uneven terrain.
    // Re-sample after integration so this constraint uses the actual rendered pose.
    const supportHeights: number[] = [];
    for (let i = 0; i < 4; i++) {
      const radius = this.getWheelRadius(i);
      const rest = i < 2 ? restF : restR;
      const anchorOffset = quatRotateVec(s.quaternion, this.wheelLocalAnchors[i]);
      const ground = world.sampleGround(s.position.x + anchorOffset.x, s.position.z + anchorOffset.z);
      supportHeights.push(
        ground.height - anchorOffset.y + radius + rest * 0.56
      );
    }
    supportHeights.sort((a, b) => b - a);
    // Two-wheel support avoids a single roadside bump lifting the whole vehicle.
    const suspensionFloor = supportHeights[1];
    if (s.position.y < suspensionFloor) {
      const penetration = suspensionFloor - s.position.y;
      s.position.y += penetration;
      if (s.velocity.y < 0) s.velocity.y = Math.max(0, s.velocity.y * 0.12);
    }

    // Retain a conservative underbody floor for severe rollovers and recovery states.
    const centerGround = world.sampleGround(s.position.x, s.position.z);
    const minCenterY = centerGround.height + spec.base.dimensions.cgHeight * 0.56;
    if (s.position.y < minCenterY) {
      s.position.y = minCenterY;
      if (s.velocity.y < 0) s.velocity.y = 0;
    }

    // Compute the post-integration vehicle basis before resolving world contacts.
    const nextFwdWorld = quatRotateVec(s.quaternion, { x: 0, y: 0, z: 1 });
    const nextRightWorld = quatRotateVec(s.quaternion, { x: 1, y: 0, z: 0 });

    // Road boundaries use the vehicle's actual half-width rather than a broad
    // circular proxy, so narrow roads do not create an artificial centerline wall.
    const halfWidth = spec.base.dimensions.width * 0.5;
    const halfLength = spec.base.dimensions.length * 0.5;
    const broadPhaseRadius = Math.hypot(halfWidth, halfLength) + 1.5;
    const wallHit = world.getRoadWallCollision(s.position.x, s.position.z, halfWidth);
    if (wallHit && wallHit.penetration > 0) {
      this.resolveCollision(wallHit.normal, Math.min(wallHit.penetration, 2.5), 0.18, 0.34);
    }

    // Oriented-box vs AABB collision: catches the nose/tail and side of the car,
    // while avoiding the oversized circular footprint that traps cars at corners.
    // Continuous collision sampling prevents fast cars tunnelling through narrow trunks and rocks.
    const travelX = integratedTarget.x - previousPosition.x;
    const travelZ = integratedTarget.z - previousPosition.z;
    const collisionSteps = Math.max(1, Math.ceil(Math.hypot(travelX, travelZ) / 0.32));
    let contactResolved = false;
    for (let step = 1; step <= collisionSteps; step++) {
      const t = step / collisionSteps;
      const sampleX = previousPosition.x + travelX * t;
      const sampleZ = previousPosition.z + travelZ * t;
      s.position.x = sampleX;
      s.position.z = sampleZ;
      const colliders = world.getCollidersNear(sampleX, sampleZ, broadPhaseRadius + 1);
      const vehicleBottom = s.position.y - spec.base.dimensions.cgHeight - 0.18;
      const vehicleTop = s.position.y + spec.base.dimensions.height - spec.base.dimensions.cgHeight;
      for (const box of colliders) {
        if (vehicleTop < box.minY || vehicleBottom > box.maxY) continue;
        const contact = vehicleAabbContact(sampleX, sampleZ, nextRightWorld, nextFwdWorld, halfWidth + 0.08, halfLength + 0.12, box);
        if (!contact || contact.penetration <= 0) continue;
        let normal = contact.normal;
        if (s.velocity.x * normal.x + s.velocity.z * normal.z > 0) normal = { x: -normal.x, y: 0, z: -normal.z };
        this.resolveCollision(normal, Math.min(contact.penetration + 0.025, 2.5), 0.16, 0.48);
        contactResolved = true;
        break;
      }
      if (contactResolved) break;
    }
    if (!contactResolved) {
      s.position.x = integratedTarget.x;
      s.position.z = integratedTarget.z;
    }

    // Telemetry updates
    const nextFwdSpeed = v3Dot(s.velocity, nextFwdWorld);
    const nextLatSpeed = v3Dot(s.velocity, nextRightWorld);
    const nextSpeedMs = v3Len(s.velocity);

    s.gForceLong = (nextFwdSpeed - this.prevForwardSpeed) / (clampedDt * GRAVITY);
    s.gForceLat = (nextLatSpeed - this.prevLateralSpeed) / (clampedDt * GRAVITY);
    this.prevForwardSpeed = nextFwdSpeed;
    this.prevLateralSpeed = nextLatSpeed;

    s.speedMs = nextSpeedMs;
    s.speedKmh = nextSpeedMs * 3.6;
    s.forwardSpeedMs = nextFwdSpeed;
    s.lateralSpeedMs = nextLatSpeed;
    s.rpm = engOut.rpm;
    s.throttle = this.smoothThrottle;
    s.brake = this.smoothBrake;
    s.clutch = input.clutch;
    s.steerInput = this.smoothSteer;
    s.handbrake = input.handbrake;
    s.gear = driveOut.activeGear;
    s.shiftingTimer = driveOut.shiftingTimer;
    s.boostBar = engOut.boostBar;
    s.engineTempC = engOut.tempC;
    s.fuelL = engOut.fuelL;
    s.engineHealth = engOut.health;
    s.absActive = absActive;
    s.tcsActive = tcsActive;
    s.escActive = escActive;
    s.wheelLoadTotalN = totalWheelLoad;
    s.horsepowerNow = engOut.horsepower;
    s.torqueNowNm = Math.max(0, engOut.torqueNm);
    s.brakeLightsOn = this.smoothBrake > 0.08 || input.handbrake > 0.2;
    s.reverseLightsOn = s.gear === -1;

    // Drift detection & real-time drift scoring
    const bodySlipRad = nextFwdSpeed > 4 ? Math.atan2(nextLatSpeed, nextFwdSpeed) : 0;
    const bodySlipDeg = bodySlipRad * RAD2DEG;
    s.driftAngleDeg = bodySlipDeg;
    const driftingNow =
      nextSpeedMs > 7.5 &&
      Math.abs(bodySlipDeg) > 13 &&
      Math.abs(bodySlipDeg) < 88 &&
      (s.wheels[2].grounded || s.wheels[3].grounded);
    s.isDrifting = driftingNow;
    if (driftingNow) {
      const rate = (Math.abs(bodySlipDeg) * 1.45 + nextSpeedMs * 3.2) * clampedDt * 8;
      s.driftScoreCurrent += rate;
    } else if (s.driftScoreCurrent > 0) {
      s.driftScoreCurrent = 0;
    }
  }

  public resolveCollision(normal: Vec3, penetration: number, restitution = 0.28, friction = 0.22): void {
    const n = v3Norm(normal);
    this.state.position.x += n.x * penetration;
    this.state.position.z += n.z * penetration;

    const vn = v3Dot(this.state.velocity, n);
    if (vn < 0) {
      const impactSpeed = -vn;
      const impulseN = -(1 + restitution) * vn;
      this.state.velocity.x += n.x * impulseN;
      this.state.velocity.z += n.z * impulseN;

      // Tangential scrape friction
      const tx = this.state.velocity.x - n.x * v3Dot(this.state.velocity, n);
      const tz = this.state.velocity.z - n.z * v3Dot(this.state.velocity, n);
      this.state.velocity.x -= tx * friction * 0.25;
      this.state.velocity.z -= tz * friction * 0.25;

      // Damp spinout yaw slightly
      this.state.angularVelocity.y *= 0.72;

      if (impactSpeed > 1.8) {
        const intensity = clamp(impactSpeed / 26, 0, 1);
        this.audioEvents.collisionIntensity = Math.max(this.audioEvents.collisionIntensity, intensity);
        this.state.bodyHealth = Math.max(0.15, this.state.bodyHealth - intensity * 0.045);
        this.state.transmissionHealth = Math.max(0.3, this.state.transmissionHealth - intensity * 0.015);
      }
    }
  }

  public getHeadingRad(): number {
    return quatGetYaw(this.state.quaternion);
  }
}
