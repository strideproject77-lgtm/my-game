import * as THREE from 'three';
import { seededRandom } from './seeded.ts';
import type { WorldMap } from './WorldMap.ts';

const SPACING = 1.1;
const CELL = 2;

/** Wind-blown grass blades in a ring around the car, re-placed as it moves. */
export class GrassField {
  public readonly mesh: THREE.InstancedMesh;
  private readonly time = { value: 0 };
  private readonly blocked = new Set<number>();
  private readonly capacity: number;
  private centerX = Number.POSITIVE_INFINITY;
  private centerZ = 0;
  private radius = 55;

  constructor(world: WorldMap, private readonly heightAt: (x: number, z: number) => number) {
    // Rasterise road + gravel shoulder once, so placement never has to search the network.
    for (const road of world.roadNetwork.roads) {
      for (const s of road.samples) {
        const reach = s.width * 0.5 + 3;
        for (let dx = -reach; dx <= reach; dx += 1) {
          for (let dz = -reach; dz <= reach; dz += 1) {
            if (dx * dx + dz * dz <= reach * reach) this.blocked.add(this.key(s.x + dx, s.z + dz));
          }
        }
      }
    }

    const random = seededRandom(5);
    const position: number[] = [];
    const color: number[] = [];
    const normal: number[] = [];
    for (let blade = 0; blade < 11; blade++) {
      const angle = random() * Math.PI * 2;
      const ox = (random() - 0.5) * 0.7;
      const oz = (random() - 0.5) * 0.7;
      const height = 0.22 + random() * 0.36;
      const lean = (random() - 0.5) * 0.3;
      const sx = Math.cos(angle) * 0.028;
      const sz = Math.sin(angle) * 0.028;
      const mx = ox - Math.sin(angle) * lean * 0.35;
      const mz = oz + Math.cos(angle) * lean * 0.35;
      const points = [
        [ox - sx, 0, oz - sz, 0], [ox + sx, 0, oz + sz, 0],
        [mx - sx * 0.6, height * 0.6, mz - sz * 0.6, 0.6], [mx + sx * 0.6, height * 0.6, mz + sz * 0.6, 0.6],
        [ox - Math.sin(angle) * lean, height, oz + Math.cos(angle) * lean, 1]
      ];
      for (const i of [0, 1, 2, 1, 3, 2, 2, 3, 4]) {
        const [x, y, z, t] = points[i];
        position.push(x, y, z);
        normal.push(0, 1, 0);
        color.push(0.05 + t * 0.2, 0.09 + t * 0.22, 0.015 + t * 0.06);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));

    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.55 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 ip = instanceMatrix[3].xyz;
float sway = sin(uTime*1.8 + ip.x*0.21 + ip.z*0.17) + 0.5*sin(uTime*3.7 + ip.x*0.6);
transformed.x += sway * position.y * position.y * 0.28;
transformed.z += sway * position.y * position.y * 0.12;`);
      // Keep the up-facing normal on back faces so blades never turn black.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };

    this.capacity = Math.ceil((Math.PI * this.radius * this.radius) / (SPACING * SPACING)) + 200;
    this.mesh = new THREE.InstancedMesh(geometry, material, this.capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  private key(x: number, z: number): number {
    return (Math.round(x / CELL) + 4096) * 8192 + Math.round(z / CELL) + 4096;
  }

  /** `radius` 0 hides the grass (low quality preset). */
  public setRadius(radius: number): void {
    const next = Math.min(55, radius);
    if (next === this.radius && this.mesh.visible === next > 0) return;
    this.mesh.visible = next > 0;
    this.radius = next;
    this.centerX = Number.POSITIVE_INFINITY;
  }

  public update(x: number, z: number, dt: number): void {
    this.time.value += dt;
    const radius = this.radius;
    if (!this.mesh.visible || Math.hypot(x - this.centerX, z - this.centerZ) < radius * 0.1) return;
    this.centerX = x;
    this.centerZ = z;

    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    let n = 0;
    for (let j = Math.floor((z - radius) / SPACING); j <= Math.ceil((z + radius) / SPACING); j++) {
      for (let i = Math.floor((x - radius) / SPACING); i <= Math.ceil((x + radius) / SPACING); i++) {
        // Deterministic jitter per cell, so tufts stay put while the window moves.
        let h = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
        const random = () => ((h = (Math.imul(h, 1664525) + 1013904223) >>> 0) / 4294967296);
        random();
        const px = (i + random() - 0.5) * SPACING;
        const pz = (j + random() - 0.5) * SPACING;
        const distance = Math.hypot(px - x, pz - z);
        if (distance > radius || n >= this.capacity || this.blocked.has(this.key(px, pz))) continue;
        const y = this.heightAt(px, pz);
        if (y < -0.6 || Math.abs(this.heightAt(px + 2, pz) - y) > 1.1 || Math.abs(this.heightAt(px, pz + 2) - y) > 1.1) continue;
        const dry = 0.5 + 0.5 * Math.sin(px * 0.047) * Math.cos(pz * 0.039);
        const scale = (0.6 + random() * 0.8) * Math.min(1, (radius - distance) / (radius * 0.3)) * (0.7 + dry * 0.5);
        const angle = random() * Math.PI * 2;
        const cos = Math.cos(angle) * scale;
        const sin = Math.sin(angle) * scale;
        matrix.set(cos, 0, sin, px, 0, scale, 0, y - 0.03, -sin, 0, cos, pz, 0, 0, 0, 1);
        this.mesh.setMatrixAt(n, matrix);
        this.mesh.setColorAt(n, color.setRGB(0.75 + dry * 0.9, 0.85 + dry * 0.25, 0.8));
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
