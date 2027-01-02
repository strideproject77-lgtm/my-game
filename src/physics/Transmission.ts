import { clamp } from '../core/math.ts';
import type { Drivetrain, EngineSpec, TransmissionSpec } from '../core/types.ts';

export interface DrivetrainOutput {
  wheelTorquesNm: [number, number, number, number]; // FL, FR, RL, RR
  coupledEngineRpm: number | null;
  activeGear: number;
  shiftingTimer: number;
  shiftOccurred: boolean;
}

export class TransmissionSim {
  private shiftCooldown = 0;
  private clutchBlend = 1;
  /** Recent throttle, released slowly so a brief lift does not change the shift points. */
  private demand = 0;

  getGearRatio(spec: TransmissionSpec, gear: number): number {
    if (gear === 0) return 0;
    if (gear === -1) return -Math.abs(spec.reverseRatio);
    const idx = clamp(gear - 1, 0, spec.gearRatios.length - 1);
    return spec.gearRatios[idx];
  }

  /** Split axle torque between left and right wheel according to differential design */
  splitDifferential(
    axleTorque: number,
    omegaLeft: number,
    omegaRight: number,
    spec: TransmissionSpec
  ): [number, number] {
    if (spec.diffType === 'open') {
      return [axleTorque * 0.5, axleTorque * 0.5];
    }

    const deltaOmega = omegaLeft - omegaRight;
    let lock = 0;
    const isAccelerating = axleTorque >= 0;

    if (spec.diffType === 'welded') {
      lock = 1.0;
    } else if (spec.diffType === 'lsd-1way') {
      lock = isAccelerating ? spec.diffLockPower : 0.08;
    } else if (spec.diffType === 'lsd-1.5way') {
      lock = isAccelerating ? spec.diffLockPower : spec.diffLockCoast * 0.55;
    } else {
      // lsd-2way
      lock = isAccelerating ? spec.diffLockPower : spec.diffLockCoast;
    }

    // Torque biasing transfers torque toward the slower (more gripped) wheel
    const bias = clamp(deltaOmega * 0.42 * lock, -0.45, 0.45);
    const leftShare = 0.5 - bias;
    const rightShare = 0.5 + bias;
    return [axleTorque * leftShare, axleTorque * rightShare];
  }

  step(params: {
    transmission: TransmissionSpec;
    engine: EngineSpec;
    drivetrain: Drivetrain;
    currentGear: number;
    shiftingTimer: number;
    engineTorqueNm: number;
    rpm: number;
    throttle: number;
    brake: number;
    clutchInput: number; // 0 = engaged, 1 = pressed/disengaged
    wheelOmegas: [number, number, number, number];
    wheelRadius: number;
    forwardSpeedMs: number;
    autoShift: boolean;
    shiftUpReq: boolean;
    shiftDownReq: boolean;
    transmissionHealth: number;
    reverseExitRequest?: boolean;
    allowAutoReverse?: boolean;
    dt: number;
  }): DrivetrainOutput {
    const {
      transmission,
      engine,
      drivetrain,
      engineTorqueNm,
      rpm,
      throttle,
      brake,
      clutchInput,
      wheelOmegas,
      wheelRadius,
      forwardSpeedMs,
      autoShift,
      shiftUpReq,
      shiftDownReq,
      transmissionHealth,
      dt
    } = params;

    let gear = params.currentGear;
    let shiftingTimer = Math.max(0, params.shiftingTimer - dt);
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    let shiftOccurred = false;

    const maxGear = transmission.gearRatios.length;

    // Manual shift requests
    if (shiftUpReq && shiftingTimer <= 0 && gear < maxGear) {
      gear = gear === -1 ? 0 : gear + 1;
      shiftingTimer = transmission.shiftTimeSec;
      this.shiftCooldown = 0.15;
      shiftOccurred = true;
    } else if (shiftDownReq && shiftingTimer <= 0 && gear > -1) {
      gear = gear === 1 ? 0 : gear - 1;
      if (gear === 0 && forwardSpeedMs < 1.2) gear = -1;
      shiftingTimer = transmission.shiftTimeSec;
      this.shiftCooldown = 0.15;
      shiftOccurred = true;
    }

    if (autoShift) this.demand = Math.max(throttle, this.demand - dt * 0.3);

    // Automatic transmission shifting logic driven by road-speed equivalent RPM (prevents wheelspin gear-hunting!)
    if (autoShift && shiftingTimer <= 0 && this.shiftCooldown <= 0) {
      if (params.allowAutoReverse !== false && Math.abs(forwardSpeedMs) < 0.8 && brake > 0.25 && throttle < 0.1) {
        if (gear !== -1) {
          gear = -1;
          shiftingTimer = transmission.shiftTimeSec * 1.1;
          this.shiftCooldown = 0.35;
          shiftOccurred = true;
        }
      } else if (gear === -1 && params.reverseExitRequest === true && forwardSpeedMs > -0.9) {
        gear = 1;
        shiftingTimer = transmission.shiftTimeSec * 1.1;
        this.shiftCooldown = 0.35;
        shiftOccurred = true;
      } else if (gear === 0 && throttle > 0.15) {
        gear = 1;
        shiftingTimer = transmission.shiftTimeSec * 0.7;
        this.shiftCooldown = 0.3;
        shiftOccurred = true;
      } else if (gear >= 1) {
        const curTotalRatio = Math.abs(this.getGearRatio(transmission, gear) * transmission.finalDrive);
        const roadRpm = ((Math.max(0, forwardSpeedMs) / Math.max(0.2, wheelRadius)) * curTotalRatio * 30) / Math.PI;
        const upshiftRpm = engine.redlineRpm * (0.6 + 0.31 * this.demand);
        const downshiftRpm = engine.redlineRpm * (0.26 + 0.18 * this.demand);
        // Only kick down if the lower gear would not immediately want to shift back up.
        const lowerGearRpm = gear > 1
          ? roadRpm * Math.abs(this.getGearRatio(transmission, gear - 1) / this.getGearRatio(transmission, gear))
          : 0;

        if (roadRpm >= upshiftRpm && gear < maxGear && (throttle > 0.1 || roadRpm > engine.redlineRpm * 0.93)) {
          gear += 1;
          shiftingTimer = transmission.shiftTimeSec;
          this.shiftCooldown = 0.9;
          shiftOccurred = true;
        } else if (roadRpm <= downshiftRpm && gear > 1 && forwardSpeedMs > 2.5 && lowerGearRpm < upshiftRpm * 0.92) {
          gear -= 1;
          shiftingTimer = transmission.shiftTimeSec * 0.9;
          this.shiftCooldown = 0.9;
          shiftOccurred = true;
        }
      }
    }

    const gearRatio = this.getGearRatio(transmission, gear);
    const totalRatio = gearRatio * transmission.finalDrive;

    // Progressive clutch torque transfer prevents a full-torque step immediately
    // after a gear change, avoiding the synthetic chassis kick on up/down shifts.
    let clutchTarget = 1.0 - clamp(clutchInput, 0, 1);
    if (shiftingTimer > 0 || gear === 0) clutchTarget = 0;
    else if (autoShift && Math.abs(forwardSpeedMs) < 3.2) {
      clutchTarget *= clamp(0.18 + throttle * 0.82 + Math.abs(forwardSpeedMs) / 4.2, 0.2, 1.0);
    }
    const clutchRate = clutchTarget < this.clutchBlend ? 34 : 12;
    this.clutchBlend += (clutchTarget - this.clutchBlend) * clamp(dt * clutchRate, 0, 1);
    const clutchEngage = clamp(this.clutchBlend, 0, 1);

    // Driven wheel speed determines coupled engine RPM
    let drivenOmega = 0;
    if (drivetrain === 'FWD') {
      drivenOmega = (wheelOmegas[0] + wheelOmegas[1]) * 0.5;
    } else if (drivetrain === 'RWD') {
      drivenOmega = (wheelOmegas[2] + wheelOmegas[3]) * 0.5;
    } else {
      const f = transmission.awdFrontSplit;
      drivenOmega =
        ((wheelOmegas[0] + wheelOmegas[1]) * 0.5) * f +
        ((wheelOmegas[2] + wheelOmegas[3]) * 0.5) * (1 - f);
    }

    const coupledEngineRpm =
      clutchEngage > 0.05 && Math.abs(totalRatio) > 0.01
        ? (drivenOmega * totalRatio * 30) / Math.PI
        : null;

    const healthEff = 0.72 + 0.28 * clamp(transmissionHealth, 0, 1);
    const totalWheelTorque = engineTorqueNm * totalRatio * transmission.efficiency * healthEff * clutchEngage;

    let frontAxleTq = 0;
    let rearAxleTq = 0;
    if (drivetrain === 'FWD') {
      frontAxleTq = totalWheelTorque;
    } else if (drivetrain === 'RWD') {
      rearAxleTq = totalWheelTorque;
    } else {
      // AWD center differential dynamically biases torque toward the axle with more traction (lower wheel speed)
      const omegaFront = (wheelOmegas[0] + wheelOmegas[1]) * 0.5;
      const omegaRear = (wheelOmegas[2] + wheelOmegas[3]) * 0.5;
      const centerBias = clamp((omegaRear - omegaFront) * 0.045, -0.28, 0.36);
      const effectiveFrontSplit = clamp(transmission.awdFrontSplit + centerBias, 0.15, 0.72);
      frontAxleTq = totalWheelTorque * effectiveFrontSplit;
      rearAxleTq = totalWheelTorque * (1 - effectiveFrontSplit);
    }

    const [fl, fr] = this.splitDifferential(frontAxleTq, wheelOmegas[0], wheelOmegas[1], transmission);
    const [rl, rr] = this.splitDifferential(rearAxleTq, wheelOmegas[2], wheelOmegas[3], transmission);

    return {
      wheelTorquesNm: [fl, fr, rl, rr],
      coupledEngineRpm,
      activeGear: gear,
      shiftingTimer,
      shiftOccurred
    };
  }
}
