import { clamp } from '../core/math.ts';
import type { SurfaceType, TireCompound } from '../core/types.ts';

export interface TireCompoundParams {
  peakMuLong: number;
  peakMuLat: number;
  B_long: number;
  C_long: number;
  E_long: number;
  B_lat: number;
  C_lat: number;
  E_lat: number;
  optimalTempC: number;
  tempWindowC: number;
  wearRate: number;
  rollingResistance: number;
  wetGripFactor: number;
  offroadGripFactor: number;
}

export const TIRE_COMPOUNDS: Record<TireCompound, TireCompoundParams> = {
  street: {
    peakMuLong: 0.96,
    peakMuLat: 0.94,
    B_long: 10.0,
    C_long: 1.65,
    E_long: 0.4,
    B_lat: 8.5,
    C_lat: 1.5,
    E_lat: -0.2,
    optimalTempC: 72,
    tempWindowC: 42,
    wearRate: 0.00018,
    rollingResistance: 0.015,
    wetGripFactor: 0.86,
    offroadGripFactor: 0.68
  },
  sport: {
    peakMuLong: 1.09,
    peakMuLat: 1.07,
    B_long: 11.2,
    C_long: 1.7,
    E_long: 0.45,
    B_lat: 9.6,
    C_lat: 1.55,
    E_lat: -0.15,
    optimalTempC: 84,
    tempWindowC: 36,
    wearRate: 0.00028,
    rollingResistance: 0.016,
    wetGripFactor: 0.8,
    offroadGripFactor: 0.6
  },
  'semi-slick': {
    peakMuLong: 1.24,
    peakMuLat: 1.22,
    B_long: 12.6,
    C_long: 1.78,
    E_long: 0.55,
    B_lat: 10.8,
    C_lat: 1.62,
    E_lat: -0.1,
    optimalTempC: 94,
    tempWindowC: 30,
    wearRate: 0.00046,
    rollingResistance: 0.018,
    wetGripFactor: 0.68,
    offroadGripFactor: 0.48
  },
  slick: {
    peakMuLong: 1.4,
    peakMuLat: 1.38,
    B_long: 14.0,
    C_long: 1.85,
    E_long: 0.6,
    B_lat: 12.0,
    C_lat: 1.68,
    E_lat: 0.0,
    optimalTempC: 102,
    tempWindowC: 26,
    wearRate: 0.00068,
    rollingResistance: 0.019,
    wetGripFactor: 0.54,
    offroadGripFactor: 0.4
  },
  drift: {
    peakMuLong: 0.92,
    peakMuLat: 0.88,
    B_long: 9.2,
    C_long: 1.52,
    E_long: 0.35,
    B_lat: 7.4,
    C_lat: 1.35,
    E_lat: -0.35, // Progressive breakaway for controllable drifting
    optimalTempC: 88,
    tempWindowC: 48,
    wearRate: 0.00038,
    rollingResistance: 0.017,
    wetGripFactor: 0.8,
    offroadGripFactor: 0.62
  },
  offroad: {
    peakMuLong: 0.9,
    peakMuLat: 0.84,
    B_long: 8.6,
    C_long: 1.55,
    E_long: 0.25,
    B_lat: 7.6,
    C_lat: 1.42,
    E_lat: -0.3,
    optimalTempC: 65,
    tempWindowC: 50,
    wearRate: 0.00024,
    rollingResistance: 0.025,
    wetGripFactor: 0.9,
    offroadGripFactor: 1.12
  }
};

export const SURFACE_GRIP: Record<SurfaceType, { grip: number; rolling: number; wetSensitive: boolean; offroad: boolean }> = {
  asphalt: { grip: 1.0, rolling: 1.0, wetSensitive: true, offroad: false },
  circuit: { grip: 1.08, rolling: 0.94, wetSensitive: true, offroad: false },
  'wet-asphalt': { grip: 0.82, rolling: 1.18, wetSensitive: true, offroad: false },
  tunnel: { grip: 1.02, rolling: 0.98, wetSensitive: false, offroad: false },
  cobble: { grip: 0.86, rolling: 1.25, wetSensitive: true, offroad: false },
  gravel: { grip: 0.66, rolling: 1.85, wetSensitive: true, offroad: true },
  grass: { grip: 0.56, rolling: 2.35, wetSensitive: true, offroad: true }
};

function pacejka(slip: number, B: number, C: number, D: number, E: number): number {
  const bx = B * slip;
  return D * Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

export interface TireForceOutput {
  fx: number; // Longitudinal force (N) — positive accelerates forward
  fy: number; // Lateral force (N) — positive pushes right relative to wheel
  muEffective: number;
  skidIntensity: number; // 0..1
  heatDeltaC: number;
  wearDelta: number;
}

export interface TireForceInput {
  compound: TireCompound;
  surface: SurfaceType;
  wetness: number; // 0..1 from weather
  normalLoadN: number;
  slipRatio: number; // unitless
  slipAngleRad: number; // radians
  camberRad: number;
  temperatureC: number;
  wear: number; // 0..1
  wheelSpeedAbsMs: number;
  dt: number;
}

export function computeTireForces(input: TireForceInput): TireForceOutput {
  const {
    compound,
    surface,
    wetness,
    normalLoadN,
    slipRatio,
    slipAngleRad,
    camberRad,
    temperatureC,
    wear,
    wheelSpeedAbsMs,
    dt
  } = input;

  if (normalLoadN <= 1) {
    return {
      fx: 0,
      fy: 0,
      muEffective: 0,
      skidIntensity: 0,
      heatDeltaC: (24 - temperatureC) * Math.min(1, dt * 0.04),
      wearDelta: 0
    };
  }

  const p = TIRE_COMPOUNDS[compound];
  const s = SURFACE_GRIP[surface];

  // Tire load sensitivity: heavier loads slightly reduce coefficient of friction
  const refLoad = 3800;
  const loadSensitivity = clamp(1.0 - 0.11 * ((normalLoadN - refLoad) / refLoad), 0.72, 1.14);

  // Temperature bell curve centered on optimalTempC
  const tempDiff = Math.abs(temperatureC - p.optimalTempC);
  const tempFactor = clamp(1.0 - 0.22 * Math.pow(tempDiff / Math.max(12, p.tempWindowC), 1.6), 0.76, 1.03);

  // Wear degrades grip progressively
  const wearFactor = clamp(1.0 - wear * 0.32, 0.68, 1.0);

  // Weather & surface grip
  let surfaceMult = s.grip;
  if (s.offroad) {
    surfaceMult *= p.offroadGripFactor;
  }
  if (s.wetSensitive && wetness > 0.01) {
    const wetPenalty = 1.0 - (1.0 - p.wetGripFactor) * wetness * 0.9 - wetness * 0.14;
    surfaceMult *= clamp(wetPenalty, 0.45, 1.0);
  }

  const envScale = loadSensitivity * tempFactor * wearFactor * surfaceMult;
  const dLong = normalLoadN * p.peakMuLong * envScale;
  const dLat = normalLoadN * p.peakMuLat * envScale;

  // Normalized slips for combined-slip friction ellipse
  const sLong = clamp(slipRatio, -2.5, 2.5);
  const sLat = clamp(Math.tan(clamp(slipAngleRad, -1.35, 1.35)), -3.0, 3.0);

  // Camber thrust slightly increases lateral grip when leaning outside tire negatively
  const camberGain = clamp(1.0 + Math.abs(camberRad) * 1.15 - Math.max(0, Math.abs(camberRad) - 0.085) * 1.6, 0.88, 1.08);

  const fxRaw = pacejka(sLong, p.B_long, p.C_long, dLong, p.E_long);
  const fyRaw = pacejka(-sLat, p.B_lat, p.C_lat, dLat * camberGain, p.E_lat);

  // Combined-slip ellipse clamp so longitudinal & lateral forces share traction budget
  const ux = fxRaw / Math.max(1, dLong);
  const uy = fyRaw / Math.max(1, dLat);
  const combined = Math.hypot(ux, uy);
  const scale = combined > 1.0 ? 1.0 / combined : 1.0;

  const fx = fxRaw * scale;
  const fy = fyRaw * scale;

  // Skid intensity for audio, smoke & marks
  const slipMag = Math.hypot(sLong * 2.2, sLat * 1.85);
  const skidIntensity = clamp((slipMag - 0.24) * 1.25 * clamp(wheelSpeedAbsMs / 3.5, 0, 1), 0, 1);

  // Tire heating from slip power & cooling from ambient air + airflow
  const slipEnergy = skidIntensity * wheelSpeedAbsMs * (normalLoadN / 4000);
  const ambientC = 24 - wetness * 6;
  const cooling = (temperatureC - ambientC) * (0.015 + clamp(wheelSpeedAbsMs / 80, 0, 0.065) + wetness * 0.03);
  const heatDeltaC = (slipEnergy * 0.58 - cooling) * dt;

  // Tread wear proportional to slip work
  const wearDelta = (skidIntensity * skidIntensity * (0.4 + wheelSpeedAbsMs / 30) * p.wearRate) * dt;

  return {
    fx,
    fy,
    muEffective: envScale * (p.peakMuLong + p.peakMuLat) * 0.5,
    skidIntensity,
    heatDeltaC,
    wearDelta
  };
}
