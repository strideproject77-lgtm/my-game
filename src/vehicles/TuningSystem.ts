import { clamp } from '../core/math.ts';
import type { ComputedVehicleSpec, TireCompound, VehicleSpec, VehicleTuningConfig } from '../core/types.ts';
import { estimatePeakPowerAndTorque } from '../physics/EngineSim.ts';
import { TIRE_COMPOUNDS } from '../physics/TireModel.ts';
import { ENGINE_SWAPS } from './VehicleCatalog.ts';

export const UPGRADE_COSTS = {
  engineSwap: 45000,
  turbo: [0, 8500, 18500, 34000],
  ecu: [0, 4500, 9500, 18000],
  intakeExhaust: [0, 3800, 8200, 15500],
  weightReduction: [0, 5000, 12000, 24000],
  brake: [0, 4000, 8800, 16000],
  clutch: [0, 3200, 7200, 14000],
  aero: [0, 4200, 9000, 18500],
  steerAngleKit: 6500,
  tires: {
    street: 1500,
    sport: 3800,
    'semi-slick': 8200,
    slick: 14500,
    drift: 4800,
    offroad: 5200
  } as Record<TireCompound, number>
};

/** Apply every mechanical tuning & upgrade selection directly onto physics parameters */
export function computeVehicleSpec(base: VehicleSpec, tuning: VehicleTuningConfig): ComputedVehicleSpec {
  const stockEngine = tuning.engineSwapId && ENGINE_SWAPS[tuning.engineSwapId]
    ? ENGINE_SWAPS[tuning.engineSwapId]
    : base.engine;

  const ecuMult = 1 + tuning.ecuLevel * 0.065;
  const intakeMult = 1 + tuning.intakeExhaustLevel * 0.055;
  const turboAddBar = tuning.turboLevel * 0.28;
  const turboBaseBoost = stockEngine.aspiration === 'na' && tuning.turboLevel > 0 ? 0.35 + turboAddBar : stockEngine.maxBoostBar + turboAddBar;
  const nextAspiration = stockEngine.aspiration === 'na' && tuning.turboLevel > 0 ? 'turbo' : stockEngine.aspiration;

  const engine = {
    ...stockEngine,
    basePeakTorqueNm: Math.round(stockEngine.basePeakTorqueNm * ecuMult * intakeMult),
    redlineRpm: stockEngine.redlineRpm + tuning.ecuLevel * 220,
    limiterRpm: stockEngine.limiterRpm + tuning.ecuLevel * 220,
    aspiration: nextAspiration,
    maxBoostBar: nextAspiration === 'na' ? 0 : Math.min(2.6, turboBaseBoost),
    turboSpoolRate: nextAspiration === 'na' ? 0 : Math.max(4.4, stockEngine.turboSpoolRate + tuning.turboLevel * 0.5),
    exhaustRasp: clamp(stockEngine.exhaustRasp + tuning.intakeExhaustLevel * 0.08, 0.2, 1.0),
    baseFuelRate: stockEngine.baseFuelRate * (1 + tuning.ecuLevel * 0.05 + tuning.turboLevel * 0.06)
  };

  const weightFactor = 1 - tuning.weightReductionLevel * 0.055;
  const massKg = Math.round(base.massKg * weightFactor);

  const brakeTorqueNm = Math.round(base.baseBrakeTorqueNm * (1 + tuning.brakeLevel * 0.14));

  const shiftSpeedMult = 1 - tuning.clutchLevel * 0.15;
  const transmission = {
    ...base.transmission,
    finalDrive: clamp(base.transmission.finalDrive * clamp(tuning.finalDriveScale, 0.78, 1.25), 2.4, 5.4),
    shiftTimeSec: clamp(base.transmission.shiftTimeSec * shiftSpeedMult, 0.045, 0.28),
    diffType: tuning.diffType,
    diffLockPower: clamp(tuning.diffLockPower, 0.08, 1.0),
    diffLockCoast: clamp(tuning.diffLockCoast, 0.05, 1.0)
  };

  const suspension = {
    ...base.suspension,
    rideHeightOffset: clamp(tuning.rideHeightOffset, -0.07, 0.08),
    frontSpringRate: Math.round(base.suspension.frontSpringRate * clamp(tuning.frontSpringScale, 0.6, 1.6)),
    rearSpringRate: Math.round(base.suspension.rearSpringRate * clamp(tuning.rearSpringScale, 0.6, 1.6)),
    frontDamperBump: Math.round(base.suspension.frontDamperBump * clamp(tuning.damperScale, 0.6, 1.6)),
    frontDamperRebound: Math.round(base.suspension.frontDamperRebound * clamp(tuning.damperScale, 0.6, 1.6)),
    rearDamperBump: Math.round(base.suspension.rearDamperBump * clamp(tuning.damperScale, 0.6, 1.6)),
    rearDamperRebound: Math.round(base.suspension.rearDamperRebound * clamp(tuning.damperScale, 0.6, 1.6)),
    camberFrontDeg: clamp(tuning.camberFrontDeg, -6, 0),
    camberRearDeg: clamp(tuning.camberRearDeg, -5, 0),
    maxSteerAngleDeg: clamp(base.suspension.maxSteerAngleDeg + (tuning.steerAngleKit ? 14 : 0), 28, 64)
  };

  const downforceFrontCoeff = base.downforceFrontCoeff + tuning.aeroDownforceLevel * 0.09;
  const downforceRearCoeff = base.downforceRearCoeff + tuning.aeroDownforceLevel * 0.14;
  const dragCoefficient = base.dragCoefficient + tuning.aeroDownforceLevel * 0.015;

  const { peakHp, peakTorqueNm } = estimatePeakPowerAndTorque(engine);
  const powerToWeightHpPerTon = Math.round((peakHp / (massKg / 1000)) * 10) / 10;

  // Physics-based top speed estimate (drag-limited vs gearing-limited)
  const powerWatts = peakHp * 745.7 * transmission.efficiency;
  const dragFactor = 0.5 * 1.225 * dragCoefficient * base.frontalAreaM2;
  const aeroTopMs = Math.cbrt(powerWatts / Math.max(0.15, dragFactor));
  const topRatio = transmission.gearRatios[transmission.gearRatios.length - 1] * transmission.finalDrive;
  const gearTopMs = ((engine.redlineRpm * Math.PI) / 30 / topRatio) * base.dimensions.rearWheelRadius;
  const estimatedTopSpeedKmh = Math.round(Math.min(aeroTopMs, gearTopMs) * 3.6);

  // Performance Index (100..999) reflecting real simulated attributes
  const tireGrip = TIRE_COMPOUNDS[tuning.tireCompound].peakMuLat;
  const rawPI =
    powerToWeightHpPerTon * 0.72 +
    tireGrip * 165 +
    (downforceFrontCoeff + downforceRearCoeff) * 90 +
    (estimatedTopSpeedKmh - 160) * 0.45 +
    (brakeTorqueNm / Math.max(1000, massKg)) * 32;
  const ratingPI = Math.round(clamp(rawPI, 150, 999));

  return {
    base,
    engine,
    transmission,
    suspension,
    massKg,
    brakeTorqueNm,
    brakeBiasFront: clamp(tuning.brakeBiasFront, 0.5, 0.78),
    tireCompound: tuning.tireCompound,
    downforceFrontCoeff,
    downforceRearCoeff,
    dragCoefficient,
    peakHorsepower: peakHp,
    peakTorqueNm,
    powerToWeightHpPerTon,
    estimatedTopSpeedKmh,
    ratingPI
  };
}
