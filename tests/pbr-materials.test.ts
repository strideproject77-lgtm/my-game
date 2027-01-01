import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { addWorldAlignedUVs, applyPBRMaps, disposePBRTextureCache, getPBRTextureCacheStats, getPBRTextureSet } from '../src/graphics/PBRMaterialLibrary.ts';
afterEach(() => disposePBRTextureCache());
describe('PBR material texture pipeline', () => {
  it('builds complete seamless texture channels for world and vehicle surfaces', () => {
    for (const surface of ['asphalt', 'gravel', 'grass', 'rock', 'wood', 'steel', 'paint', 'carbon-fiber', 'rubber'] as const) {
      const maps = getPBRTextureSet(surface, 128);
      for (const map of [maps.albedo, maps.normal, maps.roughness, maps.metalness, maps.ao, maps.height]) {
        expect(map.image.data).toHaveLength(128 * 128 * 4);
        expect(map.wrapS).toBe(THREE.RepeatWrapping);
        expect(map.wrapT).toBe(THREE.RepeatWrapping);
      }
      expect(maps.albedo.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(maps.normal.colorSpace).toBe(THREE.NoColorSpace);
      expect(Array.from(maps.normal.image.data as Uint8Array).every(Number.isFinite)).toBe(true);
    }
  });
  it('reuses cached maps and binds albedo, normal, roughness, metalness, AO and clearcoat channels', () => {
    const first = getPBRTextureSet('paint');
    expect(getPBRTextureSet('paint')).toBe(first);
    const material = applyPBRMaps(new THREE.MeshPhysicalMaterial({ color: 0xffffff }), 'paint');
    expect(material.map).toBe(first.albedo);
    expect(material.normalMap).toBe(first.normal);
    expect(material.roughnessMap).toBe(first.roughness);
    expect(material.metalnessMap).toBe(first.metalness);
    expect(material.aoMap).toBe(first.ao);
    expect(material.clearcoatNormalMap).toBe(first.normal);
    expect(material.map?.repeat.x).toBe(1);
    expect(getPBRTextureCacheStats()).toEqual({ sets: 1, textures: 6, estimatedBytes: 256 * 256 * 4 * 6 });
  });
  it('creates world-aligned UV and AO channels for procedural body geometry', () => {
    const geometry = new THREE.BoxGeometry(2, 1, 4);
    addWorldAlignedUVs(geometry, 1.5);
    expect(geometry.getAttribute('uv').count).toBe(geometry.getAttribute('position').count);
    expect(geometry.getAttribute('uv2').count).toBe(geometry.getAttribute('position').count);
    expect(Number.isFinite(geometry.getAttribute('uv').getX(0))).toBe(true);
    geometry.dispose();
  });
});
