import { describe, expect, it } from 'vitest';
import { buildRaceCatalog } from '../src/racing/RaceCatalog.ts';
import { RaceManager } from '../src/racing/RaceManager.ts';
import { RoadNetwork } from '../src/world/RoadNetwork.ts';
import { createDefaultSave, validateAndMigrateSave } from '../src/core/storage.ts';
import { VehiclePhysics } from '../src/physics/VehiclePhysics.ts';
import { computeVehicleSpec } from '../src/vehicles/TuningSystem.ts';
import { createStockTuning, getVehicleSpecById } from '../src/vehicles/VehicleCatalog.ts';

describe('RaceManager & SaveData', () => {
  it('completes a full checkpoint race from countdown to finish with rewards', () => {
    const rn = new RoadNetwork();
    const races = buildRaceCatalog(rn);
    const drag = races.find((r) => r.id === 'harbor-drag')!;
    const rm = new RaceManager();
    rm.startRace(drag, 'Tester', 'Akira S90', [{ id: 'ai_0', name: 'Rival', vehicleName: 'Ronin D180' }]);

    const base = getVehicleSpecById('akira-s90');
    const phys = new VehiclePhysics(computeVehicleSpec(base, createStockTuning(base)));

    // Finish countdown
    for (let i = 0; i < 8; i++) rm.step(0.5, phys.state, []);
    expect(rm.phase).toBe('racing');

    // Hit checkpoints sequentially through the finish line (last checkpoint)
    let result = null;
    for (let i = 1; i < drag.checkpoints.length; i++) {
      const cp = drag.checkpoints[i];
      phys.state.position = { x: cp.x, y: cp.y, z: cp.z };
      result = rm.step(1.2, phys.state, []);
    }

    expect(result).not.toBeNull();
    expect(result!.position).toBe(1);
    expect(result!.creditsEarned).toBe(drag.rewardCredits[0]);
  });


  it('detects a checkpoint crossed between physics frames', () => {
    const rn = new RoadNetwork();
    const race = buildRaceCatalog(rn).find((entry) => entry.id === 'harbor-drag')!;
    const manager = new RaceManager();
    manager.startRace(race, 'Driver', 'Akira S90', []);
    const base = getVehicleSpecById('akira-s90');
    const state = new VehiclePhysics(computeVehicleSpec(base, createStockTuning(base))).state;
    for (let i = 0; i < 7; i++) manager.step(0.5, state, []);
    const gate = race.checkpoints[1];
    state.position = { x: gate.x - gate.radius * 2, y: gate.y, z: gate.z };
    manager.step(1 / 120, state, []);
    state.position = { x: gate.x + gate.radius * 2, y: gate.y, z: gate.z };
    manager.step(1 / 120, state, []);
    expect(manager.getPlayerCheckpointIndex()).toBe(2);
  });

  it('does not advance a checkpoint when the car remains outside its gate', () => {
    const rn = new RoadNetwork();
    const race = buildRaceCatalog(rn).find((entry) => entry.id === 'harbor-drag')!;
    const manager = new RaceManager();
    manager.startRace(race, 'Driver', 'Akira S90', []);
    const base = getVehicleSpecById('akira-s90');
    const state = new VehiclePhysics(computeVehicleSpec(base, createStockTuning(base))).state;
    for (let i = 0; i < 7; i++) manager.step(0.5, state, []);
    state.position = { x: race.checkpoints[1].x + 500, y: state.position.y, z: race.checkpoints[1].z + 500 };
    manager.step(1 / 120, state, []);
    expect(manager.getPlayerCheckpointIndex()).toBe(1);
  });

  it('validates and safely migrates corrupted save payloads', () => {
    const def = createDefaultSave();
    const recovered = validateAndMigrateSave({ credits: -500, ownedVehicles: [] });
    expect(recovered.credits).toBe(0);
    expect(recovered.ownedVehicles.length).toBeGreaterThanOrEqual(1);
    expect(recovered.version).toBe(def.version);
  });
});
