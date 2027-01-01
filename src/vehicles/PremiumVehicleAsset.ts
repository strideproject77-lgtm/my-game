import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { VehicleSpec, VehicleVisualConfig } from '../core/types.ts';
import type { VehicleRig } from './VehicleMeshBuilder.ts';

const PREMIUM_MODEL_URL = 'https://raw.githubusercontent.com/JaronKBragg7337/spectral-gt-rs/main/spectral_gt_rs_game_ready.glb';
let templatePromise: Promise<THREE.Group> | null = null;

async function loadTemplate(): Promise<THREE.Group> {
  if (!templatePromise) {
    templatePromise = new GLTFLoader().loadAsync(PREMIUM_MODEL_URL)
      .then((gltf) => gltf.scene)
      .catch((error) => {
        templatePromise = null;
        throw error;
      });
  }
  return templatePromise;
}

/** Loads a detailed CC0 vehicle shell while retaining the physics-driven wheel rig. */
export async function loadPremiumVehicleAsset(
  rig: VehicleRig,
  spec: VehicleSpec,
  visual: VehicleVisualConfig
): Promise<boolean> {
  if (!['coupe', 'supercar', 'hypercar'].includes(spec.bodyStyle) || !rig.root.parent) return false;
  try {
    const template = await loadTemplate();
    if (!rig.root.parent) return false;
    const modelRoot = new THREE.Group();
    modelRoot.add(template.clone(true));

    // Source coordinates are +X forward, +Y lateral, +Z up; game coordinates are +Z forward, +X right, +Y up.
    const basis = new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1);
    modelRoot.quaternion.setFromRotationMatrix(basis);
    modelRoot.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(modelRoot);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    bounds.getSize(size);
    bounds.getCenter(center);
    if (!Number.isFinite(size.x + size.y + size.z) || size.x < 0.1 || size.y < 0.1 || size.z < 0.1) {
      throw new Error('Premium vehicle asset has invalid bounds');
    }

    const d = spec.dimensions;
    const scale = Math.min((d.width * 1.02) / size.x, (d.height * 1.12) / size.y, (d.length * 0.98) / size.z);
    modelRoot.scale.setScalar(scale);
    modelRoot.position.set(-center.x * scale, -d.cgHeight + d.groundClearance - bounds.min.y * scale, -center.z * scale);

    const paint = new THREE.Color(visual.paintColor);
    modelRoot.traverse((object) => {
      if (/(front[_ -]?left|front[_ -]?right|rear[_ -]?left|rear[_ -]?right|wheel|tire|tyre|rim)/i.test(object.name)) {
        object.visible = false;
      }
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const mapped = source.map((entry) => {
        const material = entry.clone();
        if (/(paint|body|exterior|shell|lacquer)/i.test(material.name) && 'color' in material) {
          const standard = material as THREE.MeshStandardMaterial;
          standard.color.copy(paint);
          standard.metalness = 0.58;
          standard.roughness = 0.24;
        }
        return material;
      });
      mesh.material = Array.isArray(mesh.material) ? mapped : mapped[0];
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });

    // Hide the procedural shell only after the downloaded asset is ready; failed loads keep the fallback.
    for (const child of rig.bodyGroup.children) {
      if (!(child instanceof THREE.Light)) child.visible = false;
    }
    rig.bodyGroup.add(modelRoot);
    return true;
  } catch (error) {
    console.warn('[Kaze Horizon] Premium vehicle asset unavailable; keeping procedural vehicle:', error);
    return false;
  }
}
