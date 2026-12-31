import { clamp, lerp, sampleCurve } from '../core/math.ts';
import type { EngineSpec } from '../core/types.ts';

export interface EngineStepResult {
  rpm: number;
  torqueNm: number;
  boostBar: number;
  tempC: number;
  fuelL: number;
  health: number;
  blowOffTriggered: boolean;
  limiterCut: boolean;
  horsepower: number;
}

export interface EngineStepInput {
  spec: EngineSpec;
  rpm: number;
  throttle: number; // 0..1
  boostBar: number;
  tempC: number;
  fuelL: number;
  health: number; // 0..1
  wheelCoupledRpm: number | null;
  clutchEngagement: number; // 0..1
  vehicleSpeedMs: number;
  ambientTempC: number;
  dt: number;
}

/** Calculate torque in Nm at a given RPM and boost level (static curve helper) */
export function evaluateEngineTorque(spec: EngineSpec, rpm: number, boostBar: number, health = 1): number {
  const frac = clamp(rpm / spec.redlineRpm, 0, 1.15);
  const curveMult = sampleCurve(spec.torqueCurve, frac);
  const healthMult = 0.55 + 0.45 * clamp(health, 0, 1);

  let inductionMult = 1.0;
  if (spec.aspiration === 'turbo' || spec.aspiration === 'twin-turbo') {
    inductionMult = 1.0 + Math.max(0, boostBar) * 0.62;
  } else if (spec.aspiration === 'supercharger') {
    inductionMult = 1.0 + Math.max(0, boostBar) * 0.55;
  }

  return spec.basePeakTorqueNm * curveMult * inductionMult * healthMult;
}

export function estimatePeakPowerAndTorque(spec: EngineSpec): { peakHp: number; peakTorqueNm: number } {
  let peakHp = 0;
  let peakTorqueNm = 0;
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const rpm = spec.idleRpm + ((spec.redlineRpm - spec.idleRpm) * i) / steps;
    const boostAtRpm =
      spec.aspiration === 'supercharger'
        ? spec.maxBoostBar * clamp(rpm / spec.redlineRpm, 0.25, 1)
        : spec.aspiration === 'na'
          ? 0
          : spec.maxBoostBar * clamp((rpm - spec.redlineRpm * 0.28) / (spec.redlineRpm * 0.26), 0, 1);
    const tq = evaluateEngineTorque(spec, rpm, boostAtRpm, 1);
    const hp = (tq * rpm) / 7127; // Nm * RPM / 7127 ≈ mechanical HP
    if (tq > peakTorqueNm) peakTorqueNm = tq;
    if (hp > peakHp) peakHp = hp;
  }
  return { peakHp: Math.round(peakHp), peakTorqueNm: Math.round(peakTorqueNm) };
}

export class EngineSim {
  private prevThrottle = 0;
  private limiterTimer = 0;

  reset(): void {
    this.prevThrottle = 0;
    this.limiterTimer = 0;
  }

  step(input: EngineStepInput): EngineStepResult {
    const { spec, dt, vehicleSpeedMs, ambientTempC } = input;
    const throttle = clamp(input.throttle, 0, 1);
    let rpm = Math.max(0, input.rpm);
    let boostBar = input.boostBar;
    let tempC = input.tempC;
    let fuelL = input.fuelL;
    let health = clamp(input.health, 0, 1);
    let blowOffTriggered = false;
    let limiterCut = false;

    const hasFuel = fuelL > 0.005;

    // Rev limiter rapid bounce (realistic fuel/spark cut)
    if (this.limiterTimer > 0) {
      this.limiterTimer = Math.max(0, this.limiterTimer - dt);
      limiterCut = true;
    } else if (rpm >= spec.limiterRpm && throttle > 0.1) {
      limiterCut = true;
      this.limiterTimer = 0.025;
    }

    // Forced induction boost pressure dynamics
    if (spec.aspiration === 'turbo' || spec.aspiration === 'twin-turbo') {
      const exhaustFlow = clamp((rpm / spec.redlineRpm) * (0.25 + throttle * 0.95), 0, 1.15);
      const targetBoost = limiterCut
        ? boostBar * 0.88
        : throttle > 0.18 && rpm > spec.redlineRpm * 0.24
          ? spec.maxBoostBar * clamp((exhaustFlow - 0.22) / 0.65, 0, 1) * throttle
          : -0.35; // vacuum off-throttle

      // Detect blow-off valve dump when lifting sharply under boost
      if (this.prevThrottle > 0.55 && throttle < 0.2 && boostBar > 0.35) {
        blowOffTriggered = true;
      }

      const rate = targetBoost > boostBar ? spec.turboSpoolRate : spec.turboSpoolRate * 2.8;
      boostBar = lerp(boostBar, targetBoost, clamp(rate * dt, 0, 1));
    } else if (spec.aspiration === 'supercharger') {
      // Belt-driven linear boost response
      const targetBoost = spec.maxBoostBar * clamp(rpm / spec.redlineRpm, 0.1, 1) * (0.15 + throttle * 0.85);
      boostBar = lerp(boostBar, targetBoost, clamp(10 * dt, 0, 1));
    } else {
      boostBar = 0;
    }

    this.prevThrottle = throttle;

    // Compute combustion torque and engine braking torque
    const effectiveThrottle = hasFuel ? (limiterCut ? throttle * 0.15 : throttle) : 0;
    const rawPositiveTorque = evaluateEngineTorque(spec, rpm, boostBar, health);
    const brakingTorque = -spec.engineBrakingFactor * (rpm / spec.redlineRpm) * spec.basePeakTorqueNm * 0.28;

    // Idle governor prevents stalling when clutch is open or barely loaded
    const idleAssist = rpm < spec.idleRpm && hasFuel ? clamp((spec.idleRpm - rpm) / 450, 0, 1) * 0.35 : 0;
    const torqueNm = rawPositiveTorque * Math.max(effectiveThrottle, idleAssist) + brakingTorque * (1 - effectiveThrottle);

    // Integrate RPM freely or blended with wheel coupling through clutch
    const dOmega = torqueNm / Math.max(0.06, spec.inertia);
    const freeRpm = Math.max(hasFuel ? spec.idleRpm * 0.72 : 0, rpm + ((dOmega * 30) / Math.PI) * dt);

    if (input.wheelCoupledRpm !== null && input.clutchEngagement > 0.01) {
      const k = clamp(input.clutchEngagement, 0, 1);
      // Smooth blend keeps drivetrain coupled without numerical stiffness explosions
      const blendRate = clamp(dt * (18 * k + 2), 0, 1);
      rpm = lerp(freeRpm, Math.max(hasFuel ? spec.idleRpm * 0.65 : 0, input.wheelCoupledRpm), blendRate);
    } else {
      rpm = freeRpm;
    }

    // Clamp extreme overspeed while applying mechanical stress if over-revved
    if (rpm > spec.limiterRpm * 1.07) {
      health = Math.max(0.2, health - 0.045 * dt);
      rpm = spec.limiterRpm * 1.07;
    } else {
      rpm = clamp(rpm, 0, spec.limiterRpm * 1.02);
    }

    // Engine thermal model: combustion heating vs radiator + airflow cooling
    const loadHeat = (0.08 + effectiveThrottle * 0.92) * (rpm / spec.redlineRpm) * (1 + Math.max(0, boostBar) * 0.38);
    const radiatorCooling = (tempC - ambientTempC) * (0.012 + clamp(vehicleSpeedMs / 55, 0, 0.048));
    tempC = clamp(tempC + (loadHeat * 4.4 - radiatorCooling) * dt, ambientTempC, 136);

    if (tempC > spec.overheatTempC) {
      const over = (tempC - spec.overheatTempC) / 18;
      health = Math.max(0.15, health - over * 0.015 * dt);
    }

    // Fuel consumption (liters per second)
    if (hasFuel) {
      const fuelBurn =
        spec.baseFuelRate *
        (0.06 + effectiveThrottle * 0.94) *
        (0.25 + 0.75 * (rpm / spec.redlineRpm)) *
        (1 + Math.max(0, boostBar) * 0.32) *
        dt;
      fuelL = Math.max(0, fuelL - fuelBurn);
    }

    const horsepower = Math.max(0, (torqueNm * Math.max(rpm, 0)) / 7127);

    return {
      rpm,
      torqueNm,
      boostBar,
      tempC,
      fuelL,
      health,
      blowOffTriggered,
      limiterCut,
      horsepower
    };
  }
}
