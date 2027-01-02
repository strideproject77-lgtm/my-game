import { describe, expect, it } from 'vitest';
import { sampleKazeHeightfield } from '../src/world/Heightfield.ts';
import { WorldMap } from '../src/world/WorldMap.ts';

describe('procedural Kaze heightfield', () => {
  it('is deterministic for repeated coordinates and remains finite across the playable world', () => {
    const points = [[0, 0], [10, 170], [-60, -380], [-760, -520], [900, 980], [1190, -1180]];
    for (const [x, z] of points) {
      expect(sampleKazeHeightfield(x, z)).toBe(sampleKazeHeightfield(x, z));
      expect(Number.isFinite(sampleKazeHeightfield(x, z))).toBe(true);
    }
  });

  it('preserves the flat city hub while adding measurable mountain relief', () => {
    expect(sampleKazeHeightfield(10, 170)).toBeCloseTo(2, 5);
    expect(sampleKazeHeightfield(-60, -380)).toBeGreaterThan(sampleKazeHeightfield(10, 170) + 18);
  });

  it('keeps the highway profile deterministic and distinct from the full-world terrain', () => {
    const highway = sampleKazeHeightfield(420, 520, 'highway');
    expect(Number.isFinite(highway)).toBe(true);
    expect(highway).not.toBe(sampleKazeHeightfield(420, 520, 'full'));
  });

  it('keeps road elevation authoritative after natural terrain blending', () => {
    const world = new WorldMap();
    const road = world.roadNetwork.getRoad('touge-pass');
    expect(road).toBeDefined();
    const sample = road!.samples[Math.floor(road!.samples.length * 0.55)];
    expect(world.sampleHeight(sample.x, sample.z).height).toBeCloseTo(sample.y, 2);
  });
});
