import { clamp, DEG2RAD } from '../core/math.ts';
import type { SuspensionSpec } from '../core/types.ts';

export interface WheelSuspensionForce {
  normalForceN: number;
  compression: number; // 0..1
  springForceN: number;
  damperForceN: number;
}

/**
 * Compute Ackermann steering angles for left and right front wheels.
 * Positive input turns toward screen-right; with the chase camera facing +Z, this is negative world yaw.
 */
export function computeAckermannAngles(
  steerInput: number,
  maxSteerAngleDeg: number,
  ackermann: number,
  wheelbase: number,
  frontTrack: number
): [number, number] {
  const maxRad = maxSteerAngleDeg * DEG2RAD;
  const baseAngle = -clamp(steerInput, -1, 1) * maxRad;
  if (Math.abs(baseAngle) < 1e-4) return [0, 0];

  const turnRadius = wheelbase / Math.tan(Math.abs(baseAngle));
  const halfTrack = frontTrack * 0.5;
  const innerAngle = Math.atan(wheelbase / Math.max(0.5, turnRadius - halfTrack));
  const outerAngle = Math.atan(wheelbase / Math.max(0.5, turnRadius + halfTrack));

  const sign = Math.sign(baseAngle);
  const absBase = Math.abs(baseAngle);
  const blendedInner = absBase + (innerAngle - absBase) * ackermann;
  const blendedOuter = absBase + (outerAngle - absBase) * ackermann;

  // Positive steerInput turns toward screen-right (-X), making the negative-X front wheel the inner wheel.
  if (sign > 0) {
    return [blendedOuter * sign, blendedInner * sign];
  }
  return [blendedInner * sign, blendedOuter * sign];
}

/**
 * Compute single-wheel spring + damper + bump-stop normal load.
 */
export function computeWheelSuspension(params: {
  restLength: number;
  currentLength: number;
  prevLength: number;
  springRate: number;
  damperBump: number;
  damperRebound: number;
  antiRollForceN: number;
  dt: number;
}): WheelSuspensionForce {
  const { restLength, currentLength, prevLength, springRate, damperBump, damperRebound, antiRollForceN, dt } = params;
  const safeLen = clamp(currentLength, 0.02, restLength);
  const rawCompressionDist = restLength - safeLen;
  const compression = clamp(rawCompressionDist / Math.max(0.05, restLength), 0, 1);

  // Rising-rate spring: the final third of travel progressively firms up before the bump stop.
  const springProgression = 1 + 0.72 * compression * compression + 0.34 * Math.pow(compression, 4);
  const progressiveSpringN = rawCompressionDist * springRate * springProgression;

  // Hydraulic bump stop engages progressively near full compression, not as a hard collision.
  const bumpEngagement = clamp((compression - 0.76) / 0.24, 0, 1);
  const bumpStop = Math.pow(bumpEngagement, 2.4) * springRate * restLength * 2.25;
  const springForceN = progressiveSpringN + bumpStop;

  // Digressive damper curve: strong low-speed body control, softened high-speed impacts.
  // Positive velocity means compression; negative velocity means rebound.
  const compressionVel = clamp((prevLength - safeLen) / Math.max(0.001, dt), -5.5, 5.5);
  const damperCoeff = compressionVel >= 0 ? damperBump : damperRebound;
  const absVelocity = Math.abs(compressionVel);
  const digressiveVelocity = Math.sign(compressionVel) *
    (absVelocity / (1 + absVelocity / 2.15));
  const rawDamperForceN = digressiveVelocity * damperCoeff;
  // Keep wheel contact stable over sharp road seams while preventing solver impulses.
  const damperForceN = clamp(rawDamperForceN, -springForceN * 0.68, springForceN * 1.35 + 1800);

  const normalForceN = Math.max(0, springForceN + damperForceN + antiRollForceN);

  return {
    normalForceN,
    compression,
    springForceN,
    damperForceN
  };
}

export function getEffectiveRestLengths(spec: SuspensionSpec): [number, number] {
  const front = clamp(spec.frontRestLength + spec.rideHeightOffset, 0.14, 0.55);
  const rear = clamp(spec.rearRestLength + spec.rideHeightOffset, 0.14, 0.55);
  return [front, rear];
}
