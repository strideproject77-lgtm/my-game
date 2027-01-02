import * as THREE from 'three';
import { bumpNormalTexture, noiseTexture } from '../graphics/ProceduralTextures.ts';

/**
 * Layered ground shader: grass, dry patches, soil, roadside gravel and stratified rock,
 * blended per pixel in world space so there is no visible tiling.
 * Needs an `aRoad` vertex attribute (metres from the road edge).
 */
export function createSplatTerrainMaterial(): THREE.MeshStandardMaterial {
  const noise = noiseTexture();
  const bump = bumpNormalTexture(21, 8, 14);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, envMapIntensity: 0.55 });
  material.addEventListener('dispose', () => { noise.dispose(); bump.dispose(); });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noise };
    shader.uniforms.uBump = { value: bump };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aRoad;\nvarying vec3 vWPos;\nvarying vec3 vWN;\nvarying float vRoad;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = position; vWN = normal; vRoad = aRoad;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uNoise;
uniform sampler2D uBump;
varying vec3 vWPos;
varying vec3 vWN;
varying float vRoad;
float gRock;`)
      .replace('#include <map_fragment>', `
vec2 p = vWPos.xz;
vec4 nBig = texture2D(uNoise, p / 620.0);
vec4 nMid = texture2D(uNoise, p / 71.0);
vec4 nFine = texture2D(uNoise, p / 7.3);
vec4 nMicro = texture2D(uNoise, p / 1.9);
vec3 wn = normalize(vWN);
float slope = 1.0 - wn.y;

vec3 grass = mix(vec3(0.045,0.085,0.018), vec3(0.13,0.17,0.035), smoothstep(0.2,0.8,nMid.r));
grass = mix(grass, vec3(0.23,0.19,0.065), smoothstep(0.48,0.78,nBig.b + nFine.r*0.18));
grass = mix(grass, vec3(0.03,0.065,0.02), smoothstep(0.55,0.8,nBig.a*nMid.b*1.5));
grass *= 0.6 + 0.8 * nMicro.g * (0.5 + nFine.b);

vec3 dirt = mix(vec3(0.12,0.075,0.04), vec3(0.27,0.18,0.1), nFine.r) * (0.65 + 0.7*nMicro.g);
vec3 col = mix(grass, dirt, smoothstep(0.62, 0.75, nMid.b*0.7 + nFine.r*0.35) * 0.8);
float shoulder = 1.0 - smoothstep(1.5, 7.0, vRoad + (nFine.b-0.5)*6.0);
col = mix(col, vec3(0.2,0.17,0.13) * (0.35 + 1.3*nMicro.g), shoulder * 0.8);

vec3 tw = pow(abs(wn), vec3(4.0)); tw /= (tw.x+tw.y+tw.z);
float r1 = texture2D(uNoise, vWPos.zy/23.0).a*tw.x + texture2D(uNoise, p/23.0).a*tw.y + texture2D(uNoise, vWPos.xy/23.0).a*tw.z;
float r2 = texture2D(uNoise, vWPos.zy/5.0).b*tw.x + texture2D(uNoise, p/5.0).b*tw.y + texture2D(uNoise, vWPos.xy/5.0).b*tw.z;
float strata = texture2D(uNoise, vec2(vWPos.y/47.0 + nMid.r*0.25, nBig.r)).r;
vec3 rock = mix(vec3(0.07,0.062,0.056), vec3(0.27,0.235,0.2), strata);
rock *= (0.45 + 0.75*r1) * (0.6 + 0.8*r2);
gRock = smoothstep(0.14, 0.3, slope + (nFine.r-0.5)*0.14);
col = mix(col, rock, gRock);

float wet = 1.0 - smoothstep(-1.6, -0.6, vWPos.y);
col = mix(col, vec3(0.3,0.24,0.15), wet);
diffuseColor.rgb = col;
`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.96, 0.82, gRock);')
      .replace('#include <normal_fragment_maps>', `
vec3 b1 = texture2D(uBump, vWPos.xz/3.1).xyz*2.0-1.0;
vec3 b2 = texture2D(uBump, vWPos.xz/19.0).xyz*2.0-1.0;
vec3 b3 = texture2D(uBump, (vWPos.xy + vWPos.zz*0.7)/13.0).xyz*2.0-1.0;
vec3 pert = vec3(b1.x, 0.0, b1.y)*0.7 + vec3(b2.x, 0.0, b2.y)*0.5 + vec3(b3.x, b3.y, b3.x)*gRock*0.9;
normal = normalize((viewMatrix * vec4(normalize(normalize(vWN) + pert), 0.0)).xyz);
`);
  };
  return material;
}
