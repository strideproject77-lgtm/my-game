import * as THREE from 'three';

export const isBrowser = typeof document !== 'undefined';

/** Relative URL so the build works from a GitHub Pages sub-path. */
export const assetUrl = (name: string): string => 'assets/' + name;

const cache = new Map<string, THREE.Texture>();

/** Photo texture; returns null under Node (tests), where there is no image loader. */
export function photoTexture(name: string, repeatX = 1, repeatY = repeatX, color = true): THREE.Texture | null {
  if (!isBrowser) return null;
  const key = `${name}:${repeatX}:${repeatY}`;
  let tex = cache.get(key);
  if (!tex) {
    tex = new THREE.TextureLoader().load(assetUrl(name));
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8;
    if (color) tex.colorSpace = THREE.SRGBColorSpace;
    cache.set(key, tex);
  }
  return tex;
}
