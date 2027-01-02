import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seededRandom } from './seeded.ts';

/** Pine bough: a twig with needles on both sides, painted into a DataTexture. */
function needleTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set([35, 70, 36, 0], i * 4);
  const random = seededRandom(3);
  const line = (x0: number, y0: number, x1: number, y1: number, shade: number) => {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
    for (let s = 0; s <= steps; s++) {
      const px = Math.round(x0 + ((x1 - x0) * s) / steps);
      const py = Math.round(y0 + ((y1 - y0) * s) / steps);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const x = px + dx, y = py + dy;
          if (x >= 0 && y >= 0 && x < size && y < size) data.set([shade * 0.45, shade, shade * 0.48, 255], (y * size + x) * 4);
        }
      }
    }
  };
  const twig = (x: number, y: number, angle: number, length: number) => {
    for (let t = 0; t < length; t += 3) {
      const px = x + Math.cos(angle) * t;
      const py = y + Math.sin(angle) * t;
      const needle = 20 * (1 - t / length) + 8;
      for (const side of [-1, 1]) {
        const a = angle + side * (0.9 + random() * 0.4);
        line(px, py, px + Math.cos(a) * needle, py + Math.sin(a) * needle, 60 + random() * 75);
      }
    }
  };
  twig(0, 128, 0, 240);
  for (let i = 1; i < 6; i++) {
    twig(i * 36, 128, 0.62, 100 - i * 13);
    twig(i * 36, 128, -0.62, 100 - i * 13);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Card whose normals point away from the crown core, with darker vertices near the trunk. */
function boughCard(corners: THREE.Vector3[], core: THREE.Vector3, shade: number): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  for (const corner of corners) {
    position.push(corner.x, corner.y, corner.z);
    const n = corner.clone().sub(core).normalize();
    n.y += 0.55;
    n.normalize();
    normal.push(n.x, n.y, n.z);
    const light = shade * Math.min(1, 0.45 + Math.hypot(corner.x, corner.z) * 0.4);
    color.push(light, light, light);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}

/** Tiers of drooping boughs, shorter towards the tip. */
function createPineCrown(seed: number): THREE.BufferGeometry {
  const random = seededRandom(seed);
  const cards: THREE.BufferGeometry[] = [];
  const tiers = 11;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const y = 2 + f * 7.4;
    const length = 3.2 * (1 - f) + 0.9;
    const count = t > 8 ? 4 : 6;
    for (let b = 0; b < count; b++) {
      const angle = (b / count) * Math.PI * 2 + t * 0.9 + random() * 0.5;
      const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(length * 0.42);
      const root = new THREE.Vector3(0, y + 0.35, 0);
      const tip = dir.multiplyScalar(length).setY(y - length * 0.28);
      cards.push(boughCard(
        [root.clone().sub(side), tip.clone().sub(side), tip.clone().add(side), root.clone().add(side)],
        new THREE.Vector3(0, y - 0.6, 0), 0.75 + f * 0.45
      ));
    }
  }
  for (let i = 0; i < 2; i++) {
    const side = new THREE.Vector3(Math.cos((i * Math.PI) / 2), 0, Math.sin((i * Math.PI) / 2)).multiplyScalar(0.75);
    const low = new THREE.Vector3(0, 8.8, 0);
    const high = new THREE.Vector3(0, 11, 0);
    cards.push(boughCard(
      [low.clone().sub(side), high.clone().sub(side), high.clone().add(side), low.clone().add(side)],
      new THREE.Vector3(0, 8.3, 0), 1.8
    ));
  }
  const merged = mergeGeometries(cards)!;
  for (const card of cards) card.dispose();
  return merged;
}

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
  const map = form === 'pine'
    ? needleTexture()
    : leafTexture(color[form], form.length * 97 + form.charCodeAt(0), form === 'tuft');
  // A little self-light fakes sunlight passing through thin leaves.
  const material = new THREE.MeshStandardMaterial({
    map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.16, vertexColors: form === 'pine',
    alphaTest: form === 'pine' ? 0.4 : 0.45, side: THREE.DoubleSide, roughness: 0.95, metalness: 0
  });
  // Keep the authored outward normals on back faces, otherwise half the cards turn dark.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  return material;
}

/** Crown made of many textured leaf cards, for a 10 m tall tree (bush/tuft are about 2 m). */
export function createCrownGeometry(form: FoliageForm, seed: number): THREE.BufferGeometry {
  if (form === 'pine') return createPineCrown(seed);
  const random = seededRandom(seed);
  const cards: THREE.BufferGeometry[] = [];
  const small = form === 'bush' || form === 'tuft';
  const count = form === 'tuft' ? 5 : form === 'bush' ? 16 : 64;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const angle = i * 2.39996 + random() * 0.6;
    let y: number, radius: number, size: number;
    if (small) {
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
    else dummy.rotation.set((random() - 0.5) * 2.2, random() * Math.PI * 2, random() * Math.PI, 'YXZ');
    dummy.updateMatrix();
    card.applyMatrix4(dummy.matrix);
    // Point normals out of the crown so the whole tree shades as one soft volume.
    const position = card.getAttribute('position');
    const normal = card.getAttribute('normal');
    const centerY = small ? 0 : 6.2;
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
