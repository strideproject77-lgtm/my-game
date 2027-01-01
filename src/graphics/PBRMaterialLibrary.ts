import * as THREE from 'three';

export type PBRSurface =
  | 'asphalt' | 'circuit-asphalt' | 'gravel' | 'grass' | 'rock'
  | 'concrete' | 'plaster' | 'wood' | 'roof-tile' | 'steel'
  | 'paint' | 'carbon-fiber' | 'rubber' | 'chrome' | 'glass';

export interface PBRTextureSet {
  albedo: THREE.DataTexture;
  normal: THREE.DataTexture;
  roughness: THREE.DataTexture;
  metalness: THREE.DataTexture;
  ao: THREE.DataTexture;
  height: THREE.DataTexture;
  resolution: number;
  surface: PBRSurface;
}

export interface PBRMaterialOptions {
  albedo?: boolean;
  aoIntensity?: number;
  normalScale?: number;
  repeat?: number;
}

const DEFAULT_RESOLUTION = 256;
const textureCache = new Map<string, PBRTextureSet>();

const SURFACE_PROFILE: Record<PBRSurface, {
  roughness: number;
  metalness: number;
  normalStrength: number;
  relief: number;
  grain: number;
}> = {
  asphalt: { roughness: 0.82, metalness: 0.025, normalStrength: 2.6, relief: 0.72, grain: 1.0 },
  'circuit-asphalt': { roughness: 0.66, metalness: 0.055, normalStrength: 1.9, relief: 0.48, grain: 0.82 },
  gravel: { roughness: 0.96, metalness: 0.005, normalStrength: 4.8, relief: 1.8, grain: 1.3 },
  grass: { roughness: 0.98, metalness: 0, normalStrength: 3.2, relief: 1.15, grain: 1.15 },
  rock: { roughness: 0.94, metalness: 0.015, normalStrength: 4.2, relief: 1.6, grain: 1.25 },
  concrete: { roughness: 0.88, metalness: 0.015, normalStrength: 2.4, relief: 0.72, grain: 0.9 },
  plaster: { roughness: 0.91, metalness: 0, normalStrength: 1.35, relief: 0.32, grain: 0.65 },
  wood: { roughness: 0.78, metalness: 0, normalStrength: 2.5, relief: 0.72, grain: 1.1 },
  'roof-tile': { roughness: 0.76, metalness: 0.025, normalStrength: 3.1, relief: 1.0, grain: 1.0 },
  steel: { roughness: 0.34, metalness: 0.86, normalStrength: 1.25, relief: 0.18, grain: 0.55 },
  paint: { roughness: 0.23, metalness: 0.56, normalStrength: 0.32, relief: 0.055, grain: 0.32 },
  'carbon-fiber': { roughness: 0.31, metalness: 0.42, normalStrength: 1.4, relief: 0.24, grain: 0.8 },
  rubber: { roughness: 0.9, metalness: 0.015, normalStrength: 2.1, relief: 0.42, grain: 0.8 },
  chrome: { roughness: 0.19, metalness: 0.96, normalStrength: 0.38, relief: 0.035, grain: 0.2 },
  glass: { roughness: 0.075, metalness: 0.08, normalStrength: 0.12, relief: 0.012, grain: 0.12 }
};

function fract(value: number): number {
  return value - Math.floor(value);
}

function hash(ix: number, iy: number, seed: number): number {
  let n = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function periodicNoise(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells;
  const y = v * cells;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  const wrap = (n: number) => ((n % cells) + cells) % cells;
  const a = THREE.MathUtils.lerp(hash(wrap(x0), wrap(y0), seed), hash(wrap(x0 + 1), wrap(y0), seed), tx);
  const b = THREE.MathUtils.lerp(hash(wrap(x0), wrap(y0 + 1), seed), hash(wrap(x0 + 1), wrap(y0 + 1), seed), tx);
  return THREE.MathUtils.lerp(a, b, ty);
}

function fractalNoise(u: number, v: number, seed: number): number {
  return periodicNoise(u, v, 3, seed) * 0.38
    + periodicNoise(u, v, 7, seed + 11) * 0.27
    + periodicNoise(u, v, 17, seed + 23) * 0.2
    + periodicNoise(u, v, 43, seed + 37) * 0.1
    + periodicNoise(u, v, 97, seed + 53) * 0.05;
}

function surfaceHeight(surface: PBRSurface, u: number, v: number, seed: number): number {
  const broad = fractalNoise(u, v, seed) - 0.5;
  const fine = periodicNoise(u, v, 127, seed + 71) - 0.5;
  const grain = periodicNoise(u, v, 61, seed + 89) - 0.5;
  switch (surface) {
    case 'asphalt':
    case 'circuit-asphalt': {
      const tirePolish = Math.exp(-Math.pow((u - 0.34) * 8, 2)) + Math.exp(-Math.pow((u - 0.68) * 8, 2));
      const crack = Math.pow(Math.max(0, Math.sin((u * 31 + broad * 2) * Math.PI) * Math.sin((v * 19 + grain) * Math.PI)), 18);
      return broad * 0.42 + fine * 0.12 + grain * 0.08 - tirePolish * 0.035 - crack * 0.08;
    }
    case 'gravel':
      return broad * 0.72 + fine * 0.55 + Math.pow(Math.max(0, grain), 5) * 0.65;
    case 'grass':
      return broad * 0.35 + fine * 0.2 + Math.sin(v * Math.PI * 92 + grain * 4) * 0.035;
    case 'rock':
      return broad * 0.8 + fine * 0.32 + Math.sin((u + v * 0.31) * Math.PI * 23) * 0.06;
    case 'concrete':
    case 'plaster':
      return broad * 0.48 + fine * 0.16 + grain * 0.08;
    case 'wood':
      return broad * 0.18 + Math.sin(v * Math.PI * 52 + broad * 5) * 0.22 + grain * 0.08;
    case 'roof-tile': {
      const tile = Math.sin(u * Math.PI * 18) * Math.sin(v * Math.PI * 12);
      return broad * 0.25 + Math.max(0, tile) * 0.2 + fine * 0.08;
    }
    case 'steel':
    case 'chrome':
      return broad * 0.1 + Math.sin(v * Math.PI * 180) * 0.025 + fine * 0.025;
    case 'carbon-fiber': {
      const weave = Math.sin(u * Math.PI * 54) * Math.sin(v * Math.PI * 54);
      return broad * 0.08 + weave * 0.12 + fine * 0.025;
    }
    case 'rubber': {
      const tread = Math.sin(v * Math.PI * 28 + Math.sin(u * Math.PI * 9) * 0.4);
      return broad * 0.28 + fine * 0.13 + tread * 0.055;
    }
    case 'paint':
      return broad * 0.08 + fine * 0.035;
    case 'glass':
      return broad * 0.025 + fine * 0.012;
  }
}

function makeTexture(data: Uint8Array, resolution: number, colorSpace: THREE.ColorSpace = THREE.NoColorSpace): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, resolution, resolution, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
}

function generateTextureSet(surface: PBRSurface, resolution: number): PBRTextureSet {
  const profile = SURFACE_PROFILE[surface];
  const count = resolution * resolution * 4;
  const albedo = new Uint8Array(count);
  const normal = new Uint8Array(count);
  const roughness = new Uint8Array(count);
  const metalness = new Uint8Array(count);
  const ao = new Uint8Array(count);
  const height = new Uint8Array(count);
  const seed = surface.split('').reduce((value, char) => (value * 31 + char.charCodeAt(0)) | 0, 17);
  const heights = new Float32Array(resolution * resolution);
  const base = surface === 'asphalt' || surface === 'circuit-asphalt' ? 0.42
    : surface === 'gravel' || surface === 'rock' ? 0.52
    : surface === 'grass' ? 0.48
    : surface === 'wood' ? 0.46
    : surface === 'steel' || surface === 'chrome' ? 0.9
    : surface === 'carbon-fiber' || surface === 'rubber' ? 0.34
    : surface === 'glass' ? 0.96 : 0.76;

  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const u = x / resolution;
      const v = y / resolution;
      const n = fractalNoise(u, v, seed);
      const h = surfaceHeight(surface, u, v, seed);
      const i = y * resolution + x;
      heights[i] = h;
      const variation = (n - 0.5) * profile.grain;
      const shade = THREE.MathUtils.clamp(base + variation * 0.18, 0.04, 1);
      const offset = i * 4;
      const value = Math.round(shade * 255);
      albedo[offset] = value;
      albedo[offset + 1] = value;
      albedo[offset + 2] = value;
      albedo[offset + 3] = 255;
      const rough = THREE.MathUtils.clamp(profile.roughness + (n - 0.5) * 0.22 + Math.abs(h) * 0.06, 0.035, 1);
      const metal = THREE.MathUtils.clamp(profile.metalness + (n - 0.5) * 0.035, 0, 1);
      const ambient = THREE.MathUtils.clamp(0.92 - Math.max(0, h) * 0.13 - Math.abs(h) * 0.08, 0.62, 1);
      roughness[offset] = roughness[offset + 1] = roughness[offset + 2] = Math.round(rough * 255);
      roughness[offset + 3] = 255;
      metalness[offset] = metalness[offset + 1] = metalness[offset + 2] = Math.round(metal * 255);
      metalness[offset + 3] = 255;
      ao[offset] = ao[offset + 1] = ao[offset + 2] = Math.round(ambient * 255);
      ao[offset + 3] = 255;
      height[offset] = height[offset + 1] = height[offset + 2] = Math.round(THREE.MathUtils.clamp(0.5 + h * profile.relief, 0, 1) * 255);
      height[offset + 3] = 255;
    }
  }

  const sampleHeight = (x: number, y: number) => heights[((y + resolution) % resolution) * resolution + ((x + resolution) % resolution)];
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const i = (y * resolution + x) * 4;
      const dx = (sampleHeight(x - 1, y) - sampleHeight(x + 1, y)) * profile.normalStrength;
      const dy = (sampleHeight(x, y - 1) - sampleHeight(x, y + 1)) * profile.normalStrength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      normal[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      normal[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      normal[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      normal[i + 3] = 255;
    }
  }

  return {
    surface,
    resolution,
    albedo: makeTexture(albedo, resolution, THREE.SRGBColorSpace),
    normal: makeTexture(normal, resolution),
    roughness: makeTexture(roughness, resolution),
    metalness: makeTexture(metalness, resolution),
    ao: makeTexture(ao, resolution),
    height: makeTexture(height, resolution)
  };
}

export function getPBRTextureSet(surface: PBRSurface, resolution = DEFAULT_RESOLUTION): PBRTextureSet {
  const safeResolution = THREE.MathUtils.clamp(Math.floor(resolution), 64, 512);
  const key = surface + ':' + safeResolution;
  let set = textureCache.get(key);
  if (!set) {
    set = generateTextureSet(surface, safeResolution);
    textureCache.set(key, set);
  }
  return set;
}

export function applyPBRMaps<T extends THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>(
  material: T,
  surface: PBRSurface,
  options: PBRMaterialOptions = {}
): T {
  const maps = getPBRTextureSet(surface);
  if (options.albedo !== false && !material.map) material.map = maps.albedo;
  material.normalMap = maps.normal;
  material.normalScale.setScalar(options.normalScale ?? 0.72);
  material.roughnessMap = maps.roughness;
  material.metalnessMap = maps.metalness;
  material.aoMap = maps.ao;
  material.aoMapIntensity = options.aoIntensity ?? 0.78;
  if (material instanceof THREE.MeshPhysicalMaterial && surface === 'paint') {
    material.clearcoat = Math.max(material.clearcoat, 0.85);
    material.clearcoatRoughness = Math.min(material.clearcoatRoughness, 0.12);
    material.clearcoatNormalMap = maps.normal;
    material.clearcoatNormalScale.setScalar(0.22);
  }
  // Maps are shared across materials; per-material repeat changes would mutate
  // every car and world surface using the same cached GPU texture. Tiling density
  // is therefore authored in UVs, while shared maps remain at a stable repeat of 1.
  material.needsUpdate = true;
  return material;
}

export function addWorldAlignedUVs(geometry: THREE.BufferGeometry, repeatPerMeter = 1.6): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!position) return;
  if (!normal) geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  const uv = new Float32Array(position.count * 2);
  const uv2 = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const nx = Math.abs(normals.getX(i));
    const ny = Math.abs(normals.getY(i));
    const nz = Math.abs(normals.getZ(i));
    let u: number;
    let v: number;
    if (ny >= nx && ny >= nz) {
      u = x * repeatPerMeter;
      v = z * repeatPerMeter;
    } else if (nx >= nz) {
      u = z * repeatPerMeter;
      v = y * repeatPerMeter;
    } else {
      u = x * repeatPerMeter;
      v = y * repeatPerMeter;
    }
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
    uv2[i * 2] = u;
    uv2[i * 2 + 1] = v;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('uv2', new THREE.BufferAttribute(uv2, 2));
}

export function disposePBRTextureCache(): void {
  for (const set of textureCache.values()) {
    set.albedo.dispose();
    set.normal.dispose();
    set.roughness.dispose();
    set.metalness.dispose();
    set.ao.dispose();
    set.height.dispose();
  }
  textureCache.clear();
}

export function getPBRTextureCacheStats(): { sets: number; textures: number; estimatedBytes: number } {
  let estimatedBytes = 0;
  for (const set of textureCache.values()) estimatedBytes += set.resolution * set.resolution * 4 * 6;
  return { sets: textureCache.size, textures: textureCache.size * 6, estimatedBytes };
}
