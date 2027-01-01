import { describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/world/RoadNetwork.ts';
import { WorldMap } from '../src/world/WorldMap.ts';

describe('Road and mountain terrain integration', () => {
  it('reserves physical safety barriers for dedicated racing surfaces only', () => {
    const roads = new RoadNetwork().roads;
    expect(roads.filter((road) => road.guardrails).map((road) => road.id).sort()).toEqual([
      'drag-strip',
      'kaze-circuit'
    ]);
    expect(roads.find((road) => road.id === 'coastal-loop')?.guardrails).toBe(false);
    expect(roads.find((road) => road.id === 'touge-pass')?.guardrails).toBe(false);
  });

  it('keeps mountain road centerlines aligned with their designed elevation', () => {
    const world = new WorldMap();
    const road = world.roadNetwork.getRoad('touge-pass');
    expect(road).toBeDefined();
    for (const index of [8, 28, 52, 86, 118, 150, 190]) {
      const sample = road!.samples[Math.min(index, road!.samples.length - 1)];
      const ground = world.sampleHeight(sample.x, sample.z);
      expect(Math.abs(ground.height - sample.y)).toBeLessThan(0.08);
    }
  });

  it('blends mountain shoulders gradually instead of exposing raw high terrain beside asphalt', () => {
    const world = new WorldMap();
    const road = world.roadNetwork.getRoad('touge-pass')!;
    const sample = road.samples[Math.floor(road.samples.length * 0.55)];
    const near = world.sampleHeight(sample.x + sample.nx * (road.width * 0.5 + 12), sample.z + sample.nz * (road.width * 0.5 + 12));
    const farther = world.sampleHeight(sample.x + sample.nx * (road.width * 0.5 + 48), sample.z + sample.nz * (road.width * 0.5 + 48));
    expect(Math.abs(farther.height - near.height)).toBeLessThan(55);
    expect(near.surface).toBe('grass');
  });
});
