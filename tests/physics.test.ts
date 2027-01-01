import { describe, expect, it } from 'vitest';
import { computeTireForces } from '../src/physics/TireModel.ts';
import { EngineSim } from '../src/physics/EngineSim.ts';
import { computeAckermannAngles, computeWheelSuspension } from '../src/physics/Suspension.ts';
import { TransmissionSim } from '../src/physics/Transmission.ts';
import { VehiclePhysics, type PhysicsWorldQuery } from '../src/physics/VehiclePhysics.ts';
import type { BuildingCollider } from '../src/core/types.ts';
import { computeVehicleSpec } from '../src/vehicles/TuningSystem.ts';
import { createStockTuning, getVehicleSpecById } from '../src/vehicles/VehicleCatalog.ts';

const flatWorld: PhysicsWorldQuery = {
  wetness: 0,
  ambientTempC: 22,
  sampleGround: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 }, surface: 'asphalt' }),
  getCollidersNear: () => [],
  getRoadWallCollision: () => null
};

const defaultAssists = {
  abs: true,
  tcs: false,
  esc: false,
  transmissionMode: 'auto' as const,
  steerSensitivity: 1,
  cameraSensitivity: 1,
  autoCounterSteer: 0
};

const neutralInput = {
  throttle: 0, brake: 0, steer: 0, handbrake: 0, clutch: 0,
  shiftUpPressed: false, shiftDownPressed: false, cameraTogglePressed: false,
  lightsTogglePressed: false, highBeamsTogglePressed: false, resetPressed: false,
  horn: false, freeCamDeltaX: 0, freeCamDeltaY: 0, freeCamZoom: 0, usingTouch: false
};

describe('TireModel (Pacejka combined slip)', () => {
  it('generates higher longitudinal grip on slicks than street tires and drops on wet roads', () => {
    const dryStreet = computeTireForces({
      compound: 'street', surface: 'asphalt', wetness: 0, normalLoadN: 4000,
      slipRatio: 0.14, slipAngleRad: 0, camberRad: 0, temperatureC: 72, wear: 0, wheelSpeedAbsMs: 25, dt: 0.016
    });
    const drySlick = computeTireForces({
      compound: 'slick', surface: 'asphalt', wetness: 0, normalLoadN: 4000,
      slipRatio: 0.14, slipAngleRad: 0, camberRad: 0, temperatureC: 102, wear: 0, wheelSpeedAbsMs: 25, dt: 0.016
    });
    const wetSlick = computeTireForces({
      compound: 'slick', surface: 'wet-asphalt', wetness: 1, normalLoadN: 4000,
      slipRatio: 0.14, slipAngleRad: 0, camberRad: 0, temperatureC: 102, wear: 0, wheelSpeedAbsMs: 25, dt: 0.016
    });

    expect(drySlick.fx).toBeGreaterThan(dryStreet.fx);
    expect(wetSlick.fx).toBeLessThan(drySlick.fx * 0.6);
  });

  it('offroad tires outperform slicks on gravel', () => {
    const offroad = computeTireForces({
      compound: 'offroad', surface: 'gravel', wetness: 0, normalLoadN: 4000,
      slipRatio: 0.18, slipAngleRad: 0, camberRad: 0, temperatureC: 65, wear: 0, wheelSpeedAbsMs: 18, dt: 0.016
    });
    const slick = computeTireForces({
      compound: 'slick', surface: 'gravel', wetness: 0, normalLoadN: 4000,
      slipRatio: 0.18, slipAngleRad: 0, camberRad: 0, temperatureC: 90, wear: 0, wheelSpeedAbsMs: 18, dt: 0.016
    });
    expect(offroad.fx).toBeGreaterThan(slick.fx * 1.4);
  });
});

describe('EngineSim & TransmissionSim', () => {
  it('spools turbo boost under load, triggers BOV on lift, and consumes fuel', () => {
    const base = getVehicleSpecById('akira-s90');
    const sim = new EngineSim();
    let rpm = 3600;
    let boost = 0;
    let temp = 80;
    let fuel = base.engine.fuelCapacityL;

    for (let i = 0; i < 60; i++) {
      const r = sim.step({
        spec: base.engine, rpm, throttle: 1, boostBar: boost, tempC: temp, fuelL: fuel, health: 1,
        wheelCoupledRpm: 4800, clutchEngagement: 1, vehicleSpeedMs: 30, ambientTempC: 20, dt: 0.016
      });
      rpm = r.rpm; boost = r.boostBar; temp = r.tempC; fuel = r.fuelL;
    }

    expect(boost).toBeGreaterThan(0.5);
    expect(fuel).toBeLessThan(base.engine.fuelCapacityL);

    const lift = sim.step({
      spec: base.engine, rpm, throttle: 0, boostBar: boost, tempC: temp, fuelL: fuel, health: 1,
      wheelCoupledRpm: 4800, clutchEngagement: 1, vehicleSpeedMs: 30, ambientTempC: 20, dt: 0.016
    });
    expect(lift.blowOffTriggered).toBe(true);
  });

  it('keeps reverse engaged while the reverse pedal is held and exits only on forward intent', () => {
    const base = getVehicleSpecById('akira-s90');
    const tx = new TransmissionSim();
    const common = {
      transmission: base.transmission, engine: base.engine, drivetrain: base.drivetrain,
      currentGear: -1, shiftingTimer: 0, engineTorqueNm: 420, rpm: 1800,
      throttle: 0.7, brake: 0, clutchInput: 0, wheelOmegas: [0, 0, 0, 0] as [number, number, number, number],
      wheelRadius: base.dimensions.rearWheelRadius, forwardSpeedMs: 0, autoShift: true,
      shiftUpReq: false, shiftDownReq: false, transmissionHealth: 1, dt: 1 / 120
    };
    expect(tx.step({ ...common, reverseExitRequest: false }).activeGear).toBe(-1);
    expect(tx.step({ ...common, reverseExitRequest: true }).activeGear).toBe(1);
  });

  it('splits torque differently between open and welded differentials', () => {
    const base = getVehicleSpecById('ronin-d180');
    const tx = new TransmissionSim();
    const open = tx.splitDifferential(400, 30, 20, { ...base.transmission, diffType: 'open' });
    const welded = tx.splitDifferential(400, 30, 20, { ...base.transmission, diffType: 'welded' });
    expect(open[0]).toBe(open[1]);
    expect(welded[1]).toBeGreaterThan(welded[0]); // Slower right wheel receives more torque
  });
});

describe('Suspension geometry', () => {
  it('computes larger inner angle via Ackermann geometry', () => {
    const [left, right] = computeAckermannAngles(1, 35, 0.8, 2.7, 1.6);
    expect(right).toBeGreaterThan(left);
    expect(left).toBeLessThan(0);
    expect(right).toBeLessThan(0);
    expect(Math.abs(left)).toBeGreaterThan(Math.abs(right));
  });

  it('increases normal force under compression and damping', () => {
    const rest = computeWheelSuspension({
      restLength: 0.3, currentLength: 0.25, prevLength: 0.25, springRate: 50000,
      damperBump: 3500, damperRebound: 5000, antiRollForceN: 0, dt: 0.016
    });
    const bump = computeWheelSuspension({
      restLength: 0.3, currentLength: 0.16, prevLength: 0.25, springRate: 50000,
      damperBump: 3500, damperRebound: 5000, antiRollForceN: 0, dt: 0.016
    });
    expect(bump.normalForceN).toBeGreaterThan(rest.normalForceN * 2);
  });
});

describe('VehiclePhysics 6-DOF integration', () => {
  it('accelerates forward, shifts up gears, brakes, and steers realistically', () => {
    const base = getVehicleSpecById('akira-s90');
    const spec = computeVehicleSpec(base, createStockTuning(base));
    const phys = new VehiclePhysics(spec, { x: 0, y: 1.0, z: 0 }, 0);

    // 4 seconds full throttle acceleration at 120Hz
    for (let i = 0; i < 480; i++) {
      phys.step({ ...neutralInput, throttle: 1 }, defaultAssists, flatWorld, 1 / 120);
    }
    expect(phys.state.speedKmh).toBeGreaterThan(75);
    expect(phys.state.position.z).toBeGreaterThan(35);
    expect(phys.state.gear).toBeGreaterThanOrEqual(2);

    // Steer right while accelerating
    const xBefore = phys.state.position.x;
    for (let i = 0; i < 120; i++) {
      phys.step({ ...neutralInput, throttle: 0.8, steer: 0.7 }, defaultAssists, flatWorld, 1 / 120);
    }
    expect(phys.state.position.x).toBeLessThan(xBefore); // Screen-right is world -X from the chase camera.

    // Brake hard for 2.6s and verify realistic ABS stopping deceleration
    const speedBeforeBrake = phys.state.speedKmh;
    for (let i = 0; i < 312; i++) {
      phys.step({ ...neutralInput, brake: 1, player: true }, defaultAssists, flatWorld, 1 / 120);
    }
    expect(phys.state.speedKmh).toBeLessThan(speedBeforeBrake * 0.35);
  });

  it('drives backwards from the brake pedal in automatic reverse', () => {
    const base = getVehicleSpecById('akira-s90');
    const spec = computeVehicleSpec(base, createStockTuning(base));
    const phys = new VehiclePhysics(spec, { x: 0, y: 1.0, z: 0 }, 0);
    for (let i = 0; i < 360; i++) {
      phys.step({ ...neutralInput, brake: 1, player: true }, defaultAssists, flatWorld, 1 / 120);
    }
    expect(phys.state.gear).toBe(-1);
    expect(phys.state.position.z).toBeLessThan(-1);
  });


  it('keeps non-player AI braking in forward gear instead of selecting reverse', () => {
    const base = getVehicleSpecById('akira-s90');
    const spec = computeVehicleSpec(base, createStockTuning(base));
    const phys = new VehiclePhysics(spec, { x: 0, y: 1.0, z: 0 }, 0);
    for (let i = 0; i < 360; i++) {
      phys.step({ ...neutralInput, brake: 1 }, defaultAssists, flatWorld, 1 / 120);
    }
    expect(phys.state.gear).toBe(1);
    expect(phys.state.forwardSpeedMs).toBeGreaterThan(-0.1);
  });

  it('uses the full oriented vehicle footprint for side and nose collisions', () => {
    const base = getVehicleSpecById('akira-s90');
    const spec = computeVehicleSpec(base, createStockTuning(base));
    const obstacle: BuildingCollider = {
      minX: 0.7, maxX: 1.7, minY: 0, maxY: 8, minZ: -2, maxZ: 2, kind: 'wall'
    };
    const worldWithSideWall: PhysicsWorldQuery = {
      ...flatWorld,
      getCollidersNear: () => [obstacle]
    };
    const phys = new VehiclePhysics(spec, { x: 0, y: 1.0, z: 0 }, 0);
    phys.state.velocity.x = 8;
    phys.step(neutralInput, defaultAssists, worldWithSideWall, 1 / 120);
    expect(phys.state.position.x).toBeLessThan(0);
    expect(Number.isFinite(phys.state.velocity.x)).toBe(true);
    expect(phys.audioEvents.collisionIntensity).toBeGreaterThan(0);
  });

  it('prevents a fast-moving car from tunnelling through a narrow roadside tree trunk', () => {
    const base = getVehicleSpecById('akira-s90');
    const spec = computeVehicleSpec(base, createStockTuning(base));
    const trunk: BuildingCollider = { minX: -0.24, maxX: 0.24, minY: 0, maxY: 6.5, minZ: 1.1, maxZ: 1.55, kind: 'pillar' };
    const worldWithTree: PhysicsWorldQuery = { ...flatWorld, getCollidersNear: () => [trunk] };
    const phys = new VehiclePhysics(spec, { x: 0, y: 1.0, z: 0 }, 0);
    phys.state.velocity.z = 95;
    phys.step(neutralInput, defaultAssists, worldWithTree, 1 / 40);
    expect(phys.state.position.z).toBeLessThan(3.9);
    expect(phys.state.velocity.z).toBeLessThan(95);
    expect(Number.isFinite(phys.state.position.z)).toBe(true);
  });

  it('resolves building collisions without NaN or penetration explosion', () => {
    const base = getVehicleSpecById('akira-s90');
    const spec = computeVehicleSpec(base, createStockTuning(base));
    const worldWithWall: PhysicsWorldQuery = {
      ...flatWorld,
      getCollidersNear: () => [{ minX: -10, maxX: 10, minY: 0, maxY: 12, minZ: 5, maxZ: 15, kind: 'building' }]
    };
    const phys = new VehiclePhysics(spec, { x: 0, y: 1.0, z: 4.5 }, 0);
    phys.state.velocity.z = 22;
    phys.step(neutralInput, defaultAssists, worldWithWall, 1 / 120);
    expect(Number.isFinite(phys.state.position.z)).toBe(true);
    expect(phys.state.position.z).toBeLessThan(5);
    expect(phys.audioEvents.collisionIntensity).toBeGreaterThan(0.2);
  });
});
