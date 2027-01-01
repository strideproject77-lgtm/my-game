import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type TreeForm = 'conifer' | 'broadleaf' | 'cedar';
export interface TreeGeometryOptions {
  form: TreeForm;
  height?: number;
  seed?: number;
  detail?: number;
}
export interface RockGeometryOptions {
  seed?: number;
  detail?: number;
  roughness?: number;
  overhang?: number;
}

function seeded(seed: number, salt: number): number {
  let x = (Math.imul(seed ^ salt, 0x45d9f3b) + 0x27100001) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function makePart(geometry: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  geometry.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  ));
  geometry.computeVertexNormals();
  return geometry;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const part of parts) {
    const source = part.index ? part.toNonIndexed() : part;
    const attribute = source.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < attribute.count; i++) {
      positions.push(attribute.getX(i), attribute.getY(i), attribute.getZ(i));
    }
    if (source !== part) source.dispose();
    part.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.computeVertexNormals();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function branchBetween(a: THREE.Vector3, b: THREE.Vector3, radius: number, radialSegments = 7): THREE.BufferGeometry {
  const delta = new THREE.Vector3().subVectors(b, a);
  const length = delta.length();
  const geometry = new THREE.CylinderGeometry(radius * 0.58, radius, length, radialSegments, 2);
  geometry.translate(0, length * 0.5, 0);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
  geometry.translate((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
  geometry.computeVertexNormals();
  return geometry;
}

function buildConifer(height: number, seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunkRadius = height * (0.045 + seeded(seed, 3) * 0.012);
  parts.push(makePart(new THREE.CylinderGeometry(trunkRadius * 0.58, trunkRadius, height * 0.58, 10, 3), 0, height * 0.29, 0));
  const tiers = 5 + Math.floor(seeded(seed, 4) * 3);
  for (let tier = 0; tier < tiers; tier++) {
    const t = tier / tiers;
    const y = height * (0.22 + t * 0.69);
    const radius = height * (0.31 * (1 - t * 0.82)) * (0.9 + seeded(seed, tier + 20) * 0.2);
    const coneHeight = height * (0.31 - t * 0.08);
    const foliage = new THREE.ConeGeometry(radius, coneHeight, 9 + (tier % 3) * 2, 2, false);
    makePart(foliage, 0, y + coneHeight * 0.34, 0, 1, 1, 1, 0, seeded(seed, tier + 70) * 0.12, 0);
    parts.push(foliage);
    const branchCount = 4 + (tier % 3);
    for (let branch = 0; branch < branchCount; branch++) {
      const angle = branch / branchCount * Math.PI * 2 + seeded(seed, branch + tier * 13) * 0.2;
      const start = new THREE.Vector3(Math.cos(angle) * trunkRadius * 0.4, y - coneHeight * 0.1, Math.sin(angle) * trunkRadius * 0.4);
      const end = new THREE.Vector3(Math.cos(angle) * radius * 0.82, y - coneHeight * 0.26, Math.sin(angle) * radius * 0.82);
      parts.push(branchBetween(start, end, Math.max(0.018, trunkRadius * 0.16), 5));
    }
  }
  return mergeParts(parts);
}

function buildBroadleaf(height: number, seed: number, cedar: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunkRadius = height * 0.055;
  const trunkHeight = height * (cedar ? 0.78 : 0.52);
  parts.push(makePart(new THREE.CylinderGeometry(trunkRadius * 0.55, trunkRadius, trunkHeight, 12, 5), 0, trunkHeight * 0.5, 0));
  const branchCount = cedar ? 8 : 10;
  for (let i = 0; i < branchCount; i++) {
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const level = 0.28 + (i % 5) * 0.105;
    const reach = height * (cedar ? 0.26 : 0.34) * (0.72 + seeded(seed, i + 11) * 0.38);
    const start = new THREE.Vector3(0, trunkHeight * level, 0);
    const end = new THREE.Vector3(Math.cos(angle) * reach, trunkHeight * level + reach * 0.62, Math.sin(angle) * reach);
    parts.push(branchBetween(start, end, trunkRadius * (0.62 - level * 0.32), 7));
  }
  const crownCount = cedar ? 9 : 13;
  for (let i = 0; i < crownCount; i++) {
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const ring = Math.sqrt((i + 0.5) / crownCount);
    const y = trunkHeight * 0.76 + (seeded(seed, i + 31) - 0.5) * height * 0.19;
    const radius = height * (cedar ? 0.17 : 0.21) * (0.82 + seeded(seed, i + 51) * 0.42);
    const canopy = new THREE.IcosahedronGeometry(1, 2);
    const p = canopy.getAttribute('position') as THREE.BufferAttribute;
    for (let v = 0; v < p.count; v++) {
      const noise = 0.88 + seeded(seed + v, i + 90) * 0.24;
      p.setXYZ(v, p.getX(v) * radius * noise, p.getY(v) * radius * 0.78 * noise, p.getZ(v) * radius * noise);
    }
    canopy.computeVertexNormals();
    canopy.translate(Math.cos(angle) * ring * height * 0.17, y, Math.sin(angle) * ring * height * 0.17);
    parts.push(canopy);
  }
  return mergeParts(parts);
}

export function createTreeGeometry(options: TreeGeometryOptions): THREE.BufferGeometry {
  const height = THREE.MathUtils.clamp(options.height ?? 9, 3.5, 28);
  const seed = options.seed ?? 1;
  if (options.form === 'conifer') return buildConifer(height, seed);
  return buildBroadleaf(height, seed, options.form === 'cedar');
}

export function createRockGeometry(options: RockGeometryOptions = {}): THREE.BufferGeometry {
  const seed = options.seed ?? 7;
  const detail = THREE.MathUtils.clamp(Math.floor(options.detail ?? 3), 1, 4);
  const roughness = THREE.MathUtils.clamp(options.roughness ?? 0.22, 0.02, 0.55);
  const overhang = THREE.MathUtils.clamp(options.overhang ?? 0.12, 0, 0.35);
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const color = new Float32Array(position.count * 3);
  const base = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const original = new THREE.Vector3(position.getX(i), position.getY(i), position.getZ(i));
    const n = original.clone().normalize();
    const broad = Math.sin(n.x * 7.2 + seed) * Math.cos(n.z * 5.4 - seed * 0.3);
    const fine = Math.sin(n.y * 17.3 + n.x * 11.1 + seed * 2.1);
    const ledge = Math.sin(n.y * 12.0 + n.x * 2.5) * overhang;
    const displacement = 1 + broad * roughness * 0.42 + fine * roughness * 0.18 + ledge;
    original.multiplyScalar(displacement);
    original.y *= 0.58 + seeded(seed, i + 12) * 0.18;
    position.setXYZ(i, original.x, original.y, original.z);
    const shade = 0.78 + seeded(seed, i + 30) * 0.24;
    base.setRGB(shade, shade * (0.99 + n.y * 0.025), shade * (0.94 + n.y * 0.04));
    color[i * 3] = base.r;
    color[i * 3 + 1] = base.g;
    color[i * 3 + 2] = base.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function createBoulderCluster(seed: number, radius: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const count = 3 + Math.floor(seeded(seed, 5) * 4);
  for (let i = 0; i < count; i++) {
    const r = radius * (0.34 + seeded(seed, i + 8) * 0.46);
    const rock = createRockGeometry({ seed: seed + i * 19, detail: 2, roughness: 0.27, overhang: 0.18 });
    rock.scale(r, r * (0.55 + seeded(seed, i + 18) * 0.22), r * (0.78 + seeded(seed, i + 28) * 0.32));
    rock.translate((seeded(seed, i + 38) - 0.5) * radius, r * 0.42, (seeded(seed, i + 48) - 0.5) * radius);
    parts.push(rock);
  }
  return mergeParts(parts);
}
