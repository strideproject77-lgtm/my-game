import { describe, expect, it } from 'vitest';
import { computeVehicleSpec } from '../src/vehicles/TuningSystem.ts';
import { createStockTuning, getVehicleSpecById } from '../src/vehicles/VehicleCatalog.ts';

describe('TuningSystem real physics modifications', () => {
  it('every mechanical upgrade materially changes computed vehicle performance', () => {
    const base = getVehicleSpecById('kaze-86-classic');
    const stock = computeVehicleSpec(base, createStockTuning(base));

    const tunedConfig = {
      ...createStockTuning(base),
      engineSwapId: 'v10-na-52',
      turboLevel: 2,
      ecuLevel: 2,
      intakeExhaustLevel: 2,
      weightReductionLevel: 3,
      brakeLevel: 3,
      clutchLevel: 3,
      tireCompound: 'slick' as const,
      aeroDownforceLevel: 3,
      steerAngleKit: true
    };
    const tuned = computeVehicleSpec(base, tunedConfig);

    expect(tuned.peakHorsepower).toBeGreaterThan(stock.peakHorsepower * 2.5);
    expect(tuned.massKg).toBeLessThan(stock.massKg);
    expect(tuned.brakeTorqueNm).toBeGreaterThan(stock.brakeTorqueNm);
    expect(tuned.transmission.shiftTimeSec).toBeLessThan(stock.transmission.shiftTimeSec);
    expect(tuned.downforceRearCoeff).toBeGreaterThan(stock.downforceRearCoeff);
    expect(tuned.suspension.maxSteerAngleDeg).toBe(stock.suspension.maxSteerAngleDeg + 14);
    expect(tuned.ratingPI).toBeGreaterThan(stock.ratingPI + 200);
  });
});
