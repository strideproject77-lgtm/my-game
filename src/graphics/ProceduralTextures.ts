import * as THREE from 'three';
import { seededRandom } from '../world/seeded.ts';

/** Tileable value noise on a size x size grid with `period` lattice cells. */
function tileNoise(size: number, period: number, seed: number): Float32Array {
  const random = seededRandom(seed);
  const grid = Array.from({ length: period * period }, () => random());
  const out = new Float32Array(size * size);
  const at = (x: number, y: number) => grid[(y % period) * period + (x % period)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * period;
      const fy = (y / size) * period;
      const xi = Math.floor(fx);
      const yi = Math.floor(fy);
      let u = fx - xi;
      let v = fy - yi;
      u = u * u * (3 - 2 * u);
      v = v * v * (3 - 2 * v);
      out[y * size + x] =
        (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) +
        (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
    }
  }
  return out;
}

function tileFbm(size: number, base: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let amplitude = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const noise = tileNoise(size, base << o, seed + o * 17);
    for (let i = 0; i < out.length; i++) out[i] += noise[i] * amplitude;
    total += amplitude;
    amplitude *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function dataTexture(data: Uint8Array, size: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** R: soft fbm, G: fine grain, B: medium clumps, A: cracked ridges. */
export function noiseTexture(): THREE.DataTexture {
  const size = 512;
  const channels = [tileFbm(size, 4, 6, 1), tileFbm(size, 64, 3, 2), tileFbm(size, 16, 5, 3), tileFbm(size, 8, 6, 4)];
  const data = new Uint8Array(size * size * 4);
  const stretch = (v: number) => Math.max(0, Math.min(255, ((v - 0.5) * 1.7 + 0.5) * 255));
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = stretch(channels[0][i]);
    data[i * 4 + 1] = stretch(channels[1][i]);
    data[i * 4 + 2] = stretch(channels[2][i]);
    data[i * 4 + 3] = stretch(1 - Math.abs(channels[3][i] * 2 - 1));
  }
  return dataTexture(data, size);
}

export function bumpNormalTexture(seed: number, base: number, strength: number): THREE.DataTexture {
  const size = 256;
  const h = tileFbm(size, base, 5, seed);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)]) * strength;
      const dy = (h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x]) * strength;
      const length = Math.hypot(dx, dy, 1);
      data.set([(-dx / length) * 127 + 128, (-dy / length) * 127 + 128, (1 / length) * 127 + 128, 255], (y * size + x) * 4);
    }
  }
  return dataTexture(data, size);
}
