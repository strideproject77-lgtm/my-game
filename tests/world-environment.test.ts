import { describe, expect, it } from 'vitest';
import { WorldMap } from '../src/world/WorldMap.ts';
import { WorldEnvironment } from '../src/world/WorldEnvironment.ts';

describe('WorldEnvironment', () => {
  it('builds deterministic instanced roadside dressing with bounded object batches', () => {
    const firstWorld = new WorldMap();
    const secondWorld = new WorldMap();
    const first = new WorldEnvironment(firstWorld);
    const second = new WorldEnvironment(secondWorld);
    expect(first.stats.rocks).toBeGreaterThan(80);
    expect(first.stats.shrubs).toBeGreaterThan(100);
    expect(first.stats.roadMarkers).toBeGreaterThan(40);
    expect(first.stats.directionSigns).toBeGreaterThan(8);
    expect(first.stats.conifers + first.stats.broadleafTrees).toBeGreaterThan(80);
    expect(first.stats).toEqual(second.stats);
    const environmentColliders = firstWorld.getCollidersNear(-600, 0, 1200).filter((c) => c.kind === 'pillar' || c.kind === 'wall');
    expect(environmentColliders.length).toBeGreaterThan(40);
    expect(first.group.children.length).toBeLessThan(30);
    first.dispose();
    second.dispose();
  });
});
