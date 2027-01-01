import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from './seeded.ts';

/** Alpha-cut leaf cluster painted into a DataTexture (no DOM needed). */
function leafTexture(rgb: [number, number, number], seed: number, needle: boolean): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set([rgb[0], rgb[1], rgb[2], 0], i * 4);
  const random = seededRandom(seed);
  const leaves = needle ? 520 : 300;
  for (let n = 0; n < leaves; n++) {
    const angle = random() * Math.PI * 2;
    const dist = Math.sqrt(random()) * size * 0.43;
    const cx = size / 2 + Math.cos(angle) * dist;
    const cy = size / 2 + Math.sin(angle) * dist;
    const dir = needle ? angle + (random() - 0.5) * 0.7 : random() * Math.PI * 2;
    const long = needle ? 13 + random() * 9 : 8 + random() * 7;
    const short = needle ? 2.2 : long * 0.52;
    const shade = 0.62 + random() * 0.62;
    const c = Math.cos(dir), s = Math.sin(dir);
    for (let y = Math.floor(cy - long); y <= cy + long; y++) {
      for (let x = Math.floor(cx - long); x <= cx + long; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const u = ((x - cx) * c + (y - cy) * s) / long;
        const v = (-(x - cx) * s + (y - cy) * c) / short;
        if (u * u + v * v > 1) continue;
        const vein = Math.abs(v) < 0.14 ? 1.18 : 1;
        data.set([
          Math.min(255, rgb[0] * shade * vein),
          Math.min(255, rgb[1] * shade * vein),
          Math.min(255, rgb[2] * shade * vein),
          255
        ], (y * size + x) * 4);
      }
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export type FoliageForm = 'pine' | 'oak' | 'sakura' | 'bush' | 'tuft';

export function createFoliageMaterial(form: FoliageForm): THREE.MeshStandardMaterial {
  const color: Record<FoliageForm, [number, number, number]> = {
    pine: [58, 92, 50], oak: [92, 128, 52], sakura: [232, 164, 188], bush: [76, 110, 46], tuft: [128, 150, 66]
  };
  const map = leafTexture(color[form], form.length * 97 + form.charCodeAt(0), form === 'pine' || form === 'tuft');
  // A little self-light fakes sunlight passing through thin leaves.
  return new THREE.MeshStandardMaterial({
    map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.16,
    alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95, metalness: 0
  });
}

/** Crown made of many textured leaf cards, for a 10 m tall tree (bush/tuft are about 2 m). */
export function createCrownGeometry(form: FoliageForm, seed: number): THREE.BufferGeometry {
  const random = seededRandom(seed);
  const cards: THREE.BufferGeometry[] = [];
  const small = form === 'bush' || form === 'tuft';
  const count = form === 'pine' ? 74 : form === 'tuft' ? 5 : form === 'bush' ? 16 : 64;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const angle = i * 2.39996 + random() * 0.6;
    let y: number, radius: number, size: number;
    if (form === 'pine') {
      const t = i / count;
      y = 2.4 + t * 7.6;
      radius = (1 - t) * 2.5 * (0.5 + random() * 0.5);
      size = 2.9 - t * 1.9;
    } else if (small) {
      y = form === 'tuft' ? 0.4 : 0.35 + random() * 0.8;
      radius = form === 'tuft' ? random() * 0.25 : random() * 0.75;
      size = form === 'tuft' ? 0.9 : 1.15;
    } else {
      const h = random() * 2 - 1;
      y = 7.0 + h * 2.4;
      radius = Math.sqrt(Math.max(0, 1 - h * h)) * 3.4 * Math.sqrt(random() * 0.8 + 0.2);
      size = 2.4;
    }
    const card = new THREE.PlaneGeometry(size, size);
    dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    if (form === 'tuft') dummy.rotation.set(0, i * Math.PI / count, 0);
    else if (form === 'pine') dummy.rotation.set(-Math.PI / 2 + 0.5 + (random() - 0.5) * 0.5, -angle + Math.PI / 2, 0, 'YXZ');
    else dummy.rotation.set((random() - 0.5) * 2.2, random() * Math.PI * 2, random() * Math.PI, 'YXZ');
    dummy.updateMatrix();
    card.applyMatrix4(dummy.matrix);
    // Point normals out of the crown so the whole tree shades as one soft volume.
    const position = card.getAttribute('position');
    const normal = card.getAttribute('normal');
    const centerY = form === 'pine' ? y - 1.5 : small ? 0 : 6.2;
    const n = new THREE.Vector3();
    for (let v = 0; v < position.count; v++) {
      n.set(position.getX(v), position.getY(v) - centerY, position.getZ(v)).normalize();
      normal.setXYZ(v, n.x, n.y, n.z);
    }
    cards.push(card);
  }
  const merged = mergeGeometries(cards)!;
  for (const card of cards) card.dispose();
  return merged;
}

export function createTrunkGeometry(form: 'pine' | 'oak'): THREE.BufferGeometry {
  const height = form === 'pine' ? 9 : 6.6;
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.1, 0.34, height, 9).translate(0, height / 2, 0)];
  if (form === 'oak') {
    for (let i = 0; i < 5; i++) {
      const branch = new THREE.CylinderGeometry(0.05, 0.13, 2.8, 6).translate(0, 1.4, 0);
      branch.rotateZ(0.75).rotateY(i * 1.26);
      branch.translate(0, 3.6 + i * 0.4, 0);
      parts.push(branch);
    }
  }
  const merged = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return merged;
}
