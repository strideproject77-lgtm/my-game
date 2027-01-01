import * as THREE from 'three';
import type { Vec3, VehicleState } from '../core/types.ts';

interface ParticleItem {
  alive: boolean;
  tint: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  grow: number;
}

const MAX_SMOKE = 260;
const RAIN_COUNT = 700;

export class ParticleSystem {
  public readonly group = new THREE.Group();
  private smokeMesh: THREE.InstancedMesh;
  private smokeItems: ParticleItem[] = [];
  private smokeCursor = 0;
  private smokeDummy = new THREE.Object3D();

  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;
  private enabled = true;

  constructor() {
    const geo = new THREE.SphereGeometry(0.32, 10, 8);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xd9dde2,
      transparent: true,
      opacity: 0.42,
      depthWrite: false
    });
    this.smokeMesh = new THREE.InstancedMesh(geo, mat, MAX_SMOKE);
    this.smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_SMOKE; i++) {
      this.smokeItems.push({ alive: false, tint: 0xffffff, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 1, grow: 1 });
      this.smokeDummy.position.set(0, -999, 0);
      this.smokeDummy.scale.set(0.01, 0.01, 0.01);
      this.smokeDummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.smokeDummy.matrix);
      this.smokeMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.group.add(this.smokeMesh);

    // Rain particle box following camera/player
    this.rainPositions = new Float32Array(RAIN_COUNT * 3);
    for (let i = 0; i < RAIN_COUNT; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 90;
      this.rainPositions[i * 3 + 1] = Math.random() * 32;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xbcd9f5,
      size: 0.24,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.group.add(this.rainPoints);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  private spawnSmoke(pos: Vec3, vx: number, vy: number, vz: number, size: number, life: number, tint = 0xd9dde2): void {
    const p = this.smokeItems[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;
    p.alive = true;
    p.tint = tint;
    p.x = pos.x + (Math.random() - 0.5) * 0.22;
    p.y = pos.y + 0.14;
    p.z = pos.z + (Math.random() - 0.5) * 0.22;
    p.vx = vx + (Math.random() - 0.5) * 1.4;
    p.vy = vy + Math.random() * 1.1;
    p.vz = vz + (Math.random() - 0.5) * 1.4;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.grow = 2.4;
  }

  public update(state: VehicleState, rainIntensity: number, dt: number, wetness = 0): void {
    if (!this.enabled) return;

    // Emit effects from real wheel telemetry: rear-tire smoke only during a
    // sustained drift, dust on loose ground, and low white spray on wet asphalt.
    for (let i = 0; i < state.wheels.length; i++) {
      const w = state.wheels[i];
      if (!w.grounded || state.speedMs < 5.5) continue;
      const looseGround = w.surface === 'gravel' || w.surface === 'grass';
      const roadSurface = w.surface === 'asphalt' || w.surface === 'circuit' || w.surface === 'wet-asphalt';
      const rearDriftTire = i >= 2 && state.isDrifting && roadSurface &&
        Math.abs(state.driftAngleDeg) > 12 && w.skidIntensity > 0.34;
      const dusting = looseGround && w.skidIntensity > 0.12;
      const wetSpray = roadSurface && (rainIntensity > 0.08 || wetness > 0.32) && w.skidIntensity > 0.2;
      if (!rearDriftTire && !dusting && !wetSpray) continue;

      const tint = dusting ? 0xb7a58a : wetSpray ? 0xd8e8f2 : 0xc9cdd2;
      const count = rearDriftTire ? (w.skidIntensity > 0.68 ? 3 : 2) : 1;
      for (let k = 0; k < count; k++) {
        this.spawnSmoke(
          w.worldContact,
          -state.velocity.x * (rearDriftTire ? 0.12 : 0.08),
          rearDriftTire ? 1.0 : wetSpray ? 0.45 : 0.82,
          -state.velocity.z * (rearDriftTire ? 0.12 : 0.08),
          rearDriftTire ? 0.48 + w.skidIntensity * 0.85 : 0.42 + w.skidIntensity * 0.48,
          rearDriftTire ? 0.9 + Math.random() * 0.65 : 0.48 + Math.random() * 0.5,
          tint
        );
      }
    }

    // Update smoke pool
    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = this.smokeItems[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        this.smokeDummy.position.set(0, -999, 0);
        this.smokeDummy.scale.set(0.01, 0.01, 0.01);
        this.smokeDummy.updateMatrix();
        this.smokeMesh.setMatrixAt(i, this.smokeDummy.matrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.95;
      p.vz *= 0.95;
      const t = p.age / p.life;
      const s = p.size * (1 + t * p.grow) * (1 - t * 0.35);
      this.smokeDummy.position.set(p.x, p.y, p.z);
      this.smokeDummy.scale.set(s, s, s);
      this.smokeDummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.smokeDummy.matrix);
      this.smokeMesh.setColorAt(i, new THREE.Color(p.tint));
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;

    // Update falling rain box centered on player
    if (rainIntensity > 0.04) {
      this.rainPoints.visible = true;
      (this.rainPoints.material as THREE.PointsMaterial).opacity = 0.25 + rainIntensity * 0.55;
      const fallSpeed = 24 + rainIntensity * 14;
      for (let i = 0; i < RAIN_COUNT; i++) {
        let rx = this.rainPositions[i * 3];
        let ry = this.rainPositions[i * 3 + 1] - fallSpeed * dt;
        let rz = this.rainPositions[i * 3 + 2];
        if (ry < state.position.y - 3) {
          ry = state.position.y + 24 + Math.random() * 10;
          rx = state.position.x + (Math.random() - 0.5) * 86;
          rz = state.position.z + (Math.random() - 0.5) * 86;
        }
        // Keep rain box tethered horizontally around player
        if (Math.abs(rx - state.position.x) > 48) rx = state.position.x + (Math.random() - 0.5) * 86;
        if (Math.abs(rz - state.position.z) > 48) rz = state.position.z + (Math.random() - 0.5) * 86;
        this.rainPositions[i * 3] = rx;
        this.rainPositions[i * 3 + 1] = ry;
        this.rainPositions[i * 3 + 2] = rz;
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    } else {
      this.rainPoints.visible = false;
    }
  }
}
