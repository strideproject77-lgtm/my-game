import { clamp, DEG2RAD } from '../core/math.ts';

/** Slip angle (rad) the front tyres need, on top of the geometric angle, to reach peak grip. */
const PEAK_SLIP_RAD = 7 * DEG2RAD;
const GRIP_ACCEL = 11.5; // m/s^2

export interface SteeringContext {
  input: number; // -1..1, positive = right
  speedMs: number;
  forwardSpeedMs: number;
  lateralSpeedMs: number; // chassis +X, which is screen-left
  maxSteerAngleDeg: number;
  wheelbase: number;
  sensitivity: number;
  counterSteerAssist: number;
}

/**
 * Speed-sensitive steering: full lock when parking, only as much lock as the tyres can use at speed,
 * with extra lock opened up when the driver (or the assist) is catching a slide.
 */
export function playerSteerTarget(c: SteeringContext): number {
  const maxRad = c.maxSteerAngleDeg * DEG2RAD;
  const v = Math.max(1, c.speedMs);
  const usable = Math.atan((c.wheelbase * GRIP_ACCEL) / (v * v)) + PEAK_SLIP_RAD;
  let limit = clamp(usable / maxRad, 0.18, 1);

  // Positive slide = car travelling toward screen-left of its nose, so catching it means steering left.
  const slide = c.forwardSpeedMs > 4 ? Math.atan2(c.lateralSpeedMs, c.forwardSpeedMs) : 0;
  if (c.input * slide < 0) limit = clamp(limit + Math.abs(slide) / maxRad, 0, 1);

  let target = clamp(c.input * c.sensitivity, -1, 1) * limit;
  const excess = Math.sign(slide) * Math.max(0, Math.abs(slide) - 4 * DEG2RAD);
  target -= (excess / maxRad) * c.counterSteerAssist * 1.6;
  return clamp(target, -1, 1);
}

/** How fast the rack moves toward the target (1/s). Digital keys turn in gently and self-centre quickly. */
export function playerSteerRate(current: number, target: number, speedMs: number, analog: boolean): number {
  if (analog) return 14;
  const returning = Math.abs(target) < Math.abs(current) || target * current < 0;
  if (returning) return 10;
  return 6 - clamp(speedMs / 60, 0, 1) * 2.5;
}

/** Dead zone with rescale plus a progressive curve, for sticks and the touch pad. */
export function shapeAnalogSteer(raw: number, deadZone: number): number {
  const amount = Math.max(0, Math.abs(raw) - deadZone) / (1 - deadZone);
  return Math.sign(raw) * Math.pow(clamp(amount, 0, 1), 1.5);
}
