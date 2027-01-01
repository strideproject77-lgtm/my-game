import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createBoulderCluster, createRockGeometry, createTreeGeometry } from '../src/world/ProceduralGeometry.ts';
import { buildRimSpokes, buildRotorDrillPattern, buildTreadBlocks, buildWheelLugNuts } from '../src/vehicles/WheelDetailGeometry.ts';

describe('procedural world geometry', () => {
  it('creates bounded, finite conifer, cedar and broadleaf canopy meshes', () => {
    for (const form of ['conifer', 'cedar', 'broadleaf'] as const) {
      const geometry = createTreeGeometry({ form, height: 12, seed: 73 });
      expect(geometry.getAttribute('position').count).toBeGreaterThan(100);
      expect(geometry.boundingSphere?.radius).toBeGreaterThan(3);
      const position = geometry.getAttribute('position');
      for (let i = 0; i < position.count; i += 17) {
        expect(Number.isFinite(position.getX(i))).toBe(true);
        expect(Number.isFinite(position.getY(i))).toBe(true);
        expect(Number.isFinite(position.getZ(i))).toBe(true);
      }
      geometry.dispose();
    }
  });

  it('creates displaced rock surfaces with vertex color and stable topology', () => {
    const rock = createRockGeometry({ seed: 99, detail: 3, roughness: 0.3, overhang: 0.2 });
    expect(rock.getAttribute('color').count).toBe(rock.getAttribute('position').count);
    expect(rock.getAttribute('position').count).toBeGreaterThan(500);
    expect(rock.boundingBox?.max.y).toBeGreaterThan(0);
    rock.dispose();
    const cluster = createBoulderCluster(17, 2.5);
    expect(cluster.getAttribute('position').count).toBeGreaterThan(1000);
    cluster.dispose();
  });
});

describe('wheel surface detail geometry', () => {
  it('builds instanced tread, complete spoke rings, rotor drilling and lug nuts', () => {
    const tread = buildTreadBlocks({ radius: 0.34, width: 0.24, rimRadius: 0.24, spokeCount: 10 });
    const spokes = buildRimSpokes(0.34, 0.24, 0.24, 10, 0.03);
    const holes = buildRotorDrillPattern(0.34, 0.24);
    const lugs = buildWheelLugNuts(0.34, 0.24, 5);
    expect(tread.count).toBe(144);
    expect(spokes.count).toBe(10);
    expect(holes.count).toBe(28);
    expect(lugs.count).toBe(5);
    for (const object of [tread, spokes, holes, lugs]) {
      expect(object.instanceMatrix.count).toBeGreaterThan(0);
      object.geometry.dispose();
      const material = object.material;
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
      else material.dispose();
    }
  });
});
