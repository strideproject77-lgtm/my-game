import { describe, expect, it } from 'vitest';
import { WorldMap } from '../src/world/WorldMap.ts';
import { WorldEnvironment } from '../src/world/WorldEnvironment.ts';

describe('WorldEnvironment', () => {
  it('builds deterministic instanced roadside dressing with bounded object batches', () => {
    const first = new WorldEnvironment(new WorldMap());
    const second = new WorldEnvironment(new WorldMap());
    expect(first.stats.rocks).toBeGreaterThan(80);
    expect(first.stats.shrubs).toBeGreaterThan(120);
    expect(first.stats.roadMarkers).toBeGreaterThan(40);
    expect(first.stats.directionSigns).toBeGreaterThan(8);
    expect(first.stats.conifers + first.stats.broadleafTrees).toBeGreaterThan(80);
    expect(first.stats).toEqual(second.stats);
    expect(first.group.children.length).toBeLessThan(30);
    first.dispose();
    second.dispose();
  });
});
