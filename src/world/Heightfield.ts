import { clamp, lerp, smoothstep } from '../core/math.ts';

/** Stable lattice hash; independent of frame order and runtime platform. */
function latticeHash(x: number, z: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(z, 668265263)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = latticeHash(ix, iz);
  const b = latticeHash(ix + 1, iz);
  const c = latticeHash(ix, iz + 1);
  const d = latticeHash(ix + 1, iz + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

function fbm(x: number, z: number, octaves: number): number {
  let sum = 0;
  let amplitude = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x, z) * amplitude;
    norm += amplitude;
    const nx = x * 1.6 - z * 1.2;
    z = x * 1.2 + z * 1.6;
    x = nx;
    amplitude *= 0.5;
  }
  return sum / Math.max(1e-6, norm);
}

function ridgedNoise(x: number, z: number, octaves: number): number {
  let sum = 0;
  let amplitude = 0.52;
  let previous = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const ridge = 1 - Math.abs(valueNoise(x, z) * 2 - 1);
    const signal = ridge * ridge * previous;
    sum += signal * amplitude;
    norm += amplitude;
    previous = signal;
    const nx = x * 1.6 - z * 1.2;
    z = x * 1.2 + z * 1.6;
    x = nx;
    amplitude *= 0.52;
  }
  return sum / Math.max(1e-6, norm);
}

function lakeDepression(x: number, z: number, cx: number, cz: number, radius: number, depth: number): number {
  const warpedDistance = Math.hypot(x - cx, z - cz) + (fbm(x / 88, z / 88, 3) - 0.5) * 34;
  const basin = 1 - smoothstep(radius * 0.42, radius * 1.22, warpedDistance);
  return -depth * clamp(basin, 0, 1);
}

/**
 * Multi-scale Japanese alpine heightfield. The city/circuit pads remain deliberately
 * level, while the outer terrain gains broad hills, ridged mountain faces and basins.
 */
export function sampleKazeHeightfield(x: number, z: number, area: 'full' | 'highway' = 'full'): number {
  if (area === 'highway') {
    const broad = (fbm(x / 250 + 4.1, z / 250 - 2.7, 5) - 0.5) * 22;
    const detail = (fbm(x / 68, z / 68, 3) - 0.5) * 5;
    const rise = smoothstep(340, 700, Math.hypot(x, z - 260));
    const rolling = Math.sin(x * 0.019) * Math.cos(z * 0.016) * 6;
    return 4 + rolling + (broad + detail) * rise + rise * (48 + Math.sin(x * 0.011) * Math.cos(z * 0.013) * 26);
  }

  const cityDistance = Math.hypot(x - 10, z - 170);
  const cityBlend = smoothstep(170, 560, cityDistance);
  const broadHills = (fbm(x / 330 + 11.3, z / 330 + 7.1, 5) - 0.5) * 54;
  const midHills = (fbm(x / 92 - 3.7, z / 92 + 8.2, 4) - 0.5) * 13;
  const fineTerrain = (fbm(x / 31 + 2.4, z / 31 - 5.1, 3) - 0.5) * 3.2;
  let height = 2.0 + (broadHills + midHills + fineTerrain) * cityBlend * 0.72;

  const mountainDistance = Math.hypot(x + 60, z + 380);
  const mountainMask = (1 - smoothstep(300, 610, mountainDistance)) * smoothstep(80, 260, -z);
  const mountainRidges = ridgedNoise(x / 245 + 3.7, z / 245 + 9.2, 6);
  height += mountainMask * (mountainRidges * 142 + (fbm(x / 180, z / 180, 4) - 0.42) * 24);

  const westDistance = Math.hypot(x + 560, z - 360);
  const westMask = 1 - smoothstep(80, 470, westDistance);
  height += westMask * (fbm(x / 135 + 7, z / 135 - 2, 4) - 0.35) * 58;

  const edge = smoothstep(0.72, 0.98, Math.max(Math.abs(x), Math.abs(z)) / 1200);
  height += edge * (ridgedNoise(x / 390 + 5.2, z / 390 - 1.4, 5) * 96 + 24);

  height += lakeDepression(x, z, -760, -520, 170, 11);
  height += lakeDepression(x, z, 760, 650, 145, 8);
  height += lakeDepression(x, z, -820, 690, 125, 7);

  const inCircuitX = smoothstep(280, 340, x) * (1 - smoothstep(660, 720, x));
  const inCircuitZ = smoothstep(10, 60, z) * (1 - smoothstep(430, 480, z));
  const circuitPad = inCircuitX * inCircuitZ;
  const inDragX = smoothstep(-50, -10, x) * (1 - smoothstep(50, 90, x));
  const inDragZ = smoothstep(320, 370, z) * (1 - smoothstep(980, 1060, z));
  const dragPad = inDragX * inDragZ;
  height = lerp(height, 2.0, Math.max(circuitPad * 0.92, dragPad * 0.95));
  return lerp(2.0, height, cityBlend);
}
