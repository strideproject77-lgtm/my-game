import * as THREE from 'three';
import type { VehicleState } from '../core/types.ts';

/**
 * Persistent, GPU-batched tire transfer marks. Each wheel owns an independent
 * contact history so counter-steer and wheel slip produce the correct curved tracks.
 */
export class RoadSurfaceEffects {
  public readonly group = new THREE.Group();

  private static readonly MAX_SEGMENTS = 5200;
  private readonly positions = new Float32Array(RoadSurfaceEffects.MAX_SEGMENTS * 4 * 3);
  private readonly indices = new Uint32Array(RoadSurfaceEffects.MAX_SEGMENTS * 6);
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.MeshBasicMaterial({
    color: 0x111318,
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide
  });
  private readonly previous: Array<THREE.Vector3 | null> = [null, null, null, null];
  private segmentCount = 0;
  private lastWetness = -1;

  constructor() {
    for (let i = 0; i < RoadSurfaceEffects.MAX_SEGMENTS; i++) {
      const v = i * 4;
      const k = i * 6;
      this.indices.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], k);
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(new THREE.BufferAttribute(this.indices, 1));
    this.geometry.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    this.group.add(mesh);
  }

  public update(state: VehicleState, dt: number, wetness: number): void {
    if (Math.abs(this.lastWetness - wetness) > 0.035) {
      this.material.opacity = 0.66 - wetness * 0.22;
      this.lastWetness = wetness;
    }

    for (let i = 0; i < 4; i++) {
      const wheel = state.wheels[i];
      const validSurface = wheel.surface === 'asphalt' || wheel.surface === 'circuit' || wheel.surface === 'wet-asphalt';
      const slipping = wheel.grounded && validSurface && state.speedMs > 5.5 &&
        wheel.skidIntensity > 0.28 &&
        (Math.abs(wheel.slipRatio) > 0.16 || Math.abs(wheel.slipAngle) > 0.13);

      if (!slipping) {
        this.previous[i] = null;
        continue;
      }

      const point = new THREE.Vector3(
        wheel.worldContact.x,
        wheel.worldContact.y + 0.085,
        wheel.worldContact.z
      );
      const prior = this.previous[i];
      this.previous[i] = point.clone();
      if (!prior) continue;

      const distance = point.distanceTo(prior);
      if (distance < 0.055 || distance > Math.max(1.25, state.speedMs * dt * 2.2)) continue;

      if (this.segmentCount >= RoadSurfaceEffects.MAX_SEGMENTS) {
        this.segmentCount = 0;
        this.geometry.setDrawRange(0, 0);
        this.previous.fill(null);
        continue;
      }

      const dx = point.x - prior.x;
      const dz = point.z - prior.z;
      const length = Math.max(0.001, Math.hypot(dx, dz));
      const halfWidth = (i < 2 ? 0.105 : 0.135) * THREE.MathUtils.clamp(wheel.skidIntensity, 0.35, 1.0);
      const nx = -dz / length * halfWidth;
      const nz = dx / length * halfWidth;
      const base = this.segmentCount * 12;
      this.positions.set([
        prior.x + nx, prior.y, prior.z + nz,
        prior.x - nx, prior.y, prior.z - nz,
        point.x + nx, point.y, point.z + nz,
        point.x - nx, point.y, point.z - nz
      ], base);
      this.segmentCount++;
    }

    const attribute = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    attribute.needsUpdate = true;
    this.geometry.setDrawRange(0, this.segmentCount * 6);
    this.geometry.computeBoundingSphere();
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.group.clear();
    this.previous.fill(null);
  }
}
