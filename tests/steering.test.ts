import { describe, expect, it } from 'vitest';
import { playerSteerTarget, shapeAnalogSteer } from '../src/physics/Steering.ts';

const base = { input: 1, speedMs: 0, forwardSpeedMs: 0, lateralSpeedMs: 0, maxSteerAngleDeg: 33, wheelbase: 2.66, sensitivity: 1, counterSteerAssist: 0 };

describe('player steering', () => {
  it('gives full lock when parked and much less at speed', () => {
    expect(playerSteerTarget(base)).toBe(1);
    expect(playerSteerTarget({ ...base, speedMs: 60, forwardSpeedMs: 60 })).toBeLessThan(0.3);
  });

  it('counter-steer assist steers against the slide', () => {
    const sliding = { ...base, input: 0, speedMs: 25, forwardSpeedMs: 23, lateralSpeedMs: 9, counterSteerAssist: 0.5 };
    expect(playerSteerTarget(sliding)).toBeLessThan(0);
    expect(playerSteerTarget({ ...sliding, lateralSpeedMs: -9 })).toBeGreaterThan(0);
  });

  it('opens up more lock for a driver catching a slide', () => {
    const grip = { ...base, input: -1, speedMs: 30, forwardSpeedMs: 30 };
    expect(Math.abs(playerSteerTarget({ ...grip, lateralSpeedMs: 12 }))).toBeGreaterThan(Math.abs(playerSteerTarget(grip)));
  });

  it('shapes analog input with a dead zone', () => {
    expect(shapeAnalogSteer(0.05, 0.08)).toBe(0);
    expect(shapeAnalogSteer(-1, 0.08)).toBe(-1);
  });
});
