import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl, isBrowser } from '../graphics/Assets.ts';
import type { VehicleSpec, VehicleVisualConfig } from '../core/types.ts';
import type { VehicleRig } from './VehicleMeshBuilder.ts';

/** The road ribbon is drawn this far above the physics ground. */
const ROAD_LIFT = 0.06;
const WHEEL_NAMES = ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'];
const HIDDEN = /(license|emblem|khronos)/i;
// Cabin and engine parts are invisible on distant traffic, so they are skipped there.
const DETAIL = /^(interior|engine|axles|bodyunderside)/i;

let template: Promise<THREE.Group> | null = null;

function loadTemplate(): Promise<THREE.Group> {
  template ??= new GLTFLoader().loadAsync(assetUrl('car.glb')).then((gltf) => gltf.scene).catch((error) => {
    template = null;
    throw error;
  });
  return template;
}

interface Layout {
  car: THREE.Group;
  wheels: THREE.Object3D[];
  centers: THREE.Vector3[];
}

/** Clone the model, turned so that +Z is forward, and measure its wheels. */
function prepare(source: THREE.Group): Layout {
  const car = new THREE.Group();
  const model = source.clone(true);
  car.add(model);
  const find = (name: string) => model.getObjectByName(name)!;
  const center = (node: THREE.Object3D) => new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
  car.updateMatrixWorld(true);
  const forward = center(find(WHEEL_NAMES[0])).add(center(find(WHEEL_NAMES[1])))
    .sub(center(find(WHEEL_NAMES[2]))).sub(center(find(WHEEL_NAMES[3])));
  model.rotation.y = -Math.atan2(forward.x, forward.z);
  car.updateMatrixWorld(true);
  const wheels = WHEEL_NAMES.map(find);
  return { car, wheels, centers: wheels.map(center) };
}

function styleMaterials(root: THREE.Object3D, paintColor: string, finish: VehicleVisualConfig['paintFinish']) {
  const made = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const byName = new Map<string, THREE.MeshStandardMaterial>();
  root.traverse((object) => {
    if (HIDDEN.test(object.name)) object.visible = false;
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const source = mesh.material as THREE.MeshStandardMaterial;
    if (HIDDEN.test(source.name)) mesh.visible = false;
    let material = made.get(source);
    if (!material) {
      material = source.clone();
      if (/^paint 1/i.test(source.name)) {
        material.color.set(paintColor);
        material.metalness = finish === 'matte' ? 0.2 : finish === 'gloss' ? 0.3 : 0.65;
        material.roughness = finish === 'matte' ? 0.72 : finish === 'satin' ? 0.45 : 0.26;
      } else if (/^paint 2/i.test(source.name)) {
        material.color.set(0x0c0d0f);
        material.roughness = 0.32;
      } else if (/^glass/i.test(source.name)) {
        // Transmission needs an extra render pass; plain alpha glass is far cheaper on phones.
        const physical = material as THREE.MeshPhysicalMaterial;
        physical.transmission = 0;
        physical.color.set(0x11181f);
        physical.transparent = true;
        physical.opacity = 0.42;
        physical.roughness = 0.04;
        physical.metalness = 0.3;
      }
      made.set(source, material);
      byName.set(source.name.toLowerCase(), material);
    }
    mesh.material = material;
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = true;
  });
  return byName;
}

/** Replace the placeholder shell and wheels of a rig with the detailed model. */
export function attachCarModel(rig: VehicleRig, spec: VehicleSpec, visual: VehicleVisualConfig): void {
  if (!isBrowser) return;
  const placeholders = [...rig.bodyGroup.children].filter((c) => !(c instanceof THREE.Light) && !c.userData.keep);
  void loadTemplate().then((source) => {
    const { car, wheels, centers } = prepare(source);
    const materials = styleMaterials(car, visual.paintColor, visual.paintFinish);
    const d = spec.dimensions;
    const s = spec.suspension;
    const frontZ = (centers[0].z + centers[1].z) / 2;
    const rearZ = (centers[2].z + centers[3].z) / 2;
    const wheelY = (centers[0].y + centers[2].y) / 2;
    const scale = d.wheelbase / (frontZ - rearZ);
    const sag = (spec.massKg * 9.81 * (1 - d.frontWeightDist)) / 2 / s.rearSpringRate;
    const restY = -d.cgHeight + d.rearWheelRadius + 0.08 - (s.rearRestLength + s.rideHeightOffset - sag);
    const midZ = d.wheelbase * (0.5 - d.frontWeightDist);

    // Keep the model's own wheel size so tyres fill the arches, lifted so they still meet the road.
    const modelRadius = new THREE.Box3().setFromObject(wheels[0]).getSize(new THREE.Vector3()).y / 2 * scale;
    const lift = Math.max(0, modelRadius - d.frontWheelRadius) + ROAD_LIFT;

    wheels.forEach((wheel, i) => {
      // Rig order is FL, FR, RL, RR with left on -X.
      const box = new THREE.Box3().setFromObject(wheel);
      const center = box.getCenter(new THREE.Vector3());
      const front = center.z > (frontZ + rearZ) / 2;
      const left = center.x < 0;
      const index = (front ? 0 : 2) + (left ? 0 : 1);
      const holder = new THREE.Group();
      holder.scale.set(left ? -scale : scale, scale, scale); // cancels the mirrored left pivot
      const halfTrack = (front ? d.frontTrack : d.rearTrack) / 2;
      // Spinner space: +X points outward on both sides because left pivots are mirrored.
      holder.position.x = Math.abs(center.x) * scale - halfTrack; // never y/z: the spinner rotates them
      wheel.updateWorldMatrix(true, false);
      const matrix = wheel.matrixWorld.clone();
      matrix.decompose(wheel.position, wheel.quaternion, wheel.scale);
      wheel.position.sub(center);
      holder.add(wheel);
      const spinner = rig.wheelMeshes[index];
      for (const child of spinner.children) child.visible = false;
      spinner.add(holder);
      for (const child of rig.wheels[index].children) if (child !== spinner) child.visible = false;
    });

    rig.wheelLift = lift;
    car.scale.setScalar(scale);
    car.position.set(0, restY + lift - wheelY * scale, midZ - ((frontZ + rearZ) / 2) * scale);
    for (const child of placeholders) child.visible = false;
    rig.bodyGroup.add(car);

    const glow = (name: string, color: number, fallback: THREE.MeshStandardMaterial) => {
      const material = materials.get(name);
      if (!material) return fallback;
      material.emissive.set(color);
      material.emissiveMap = null;
      return material;
    };
    rig.brakeLightsMat = glow('brakelight', 0xff1a1a, rig.brakeLightsMat);
    rig.headLightMat = glow('headlight', 0xdfeaff, rig.headLightMat);
  }).catch((error) => console.warn('Car model unavailable, keeping simple body:', error));
}

/** Swap a traffic car's boxes for the model when it is close enough to matter. */
export function attachTrafficModel(group: THREE.Group, colorHex: number): void {
  if (!isBrowser) return;
  const boxes = [...group.children];
  void loadTemplate().then((source) => {
    const { car, centers } = prepare(source);
    styleMaterials(car, '#' + colorHex.toString(16).padStart(6, '0'), 'metallic');
    car.traverse((o) => {
      if (DETAIL.test(o.name)) o.visible = false;
      o.castShadow = false;
    });
    const frontZ = (centers[0].z + centers[1].z) / 2;
    const rearZ = (centers[2].z + centers[3].z) / 2;
    const scale = 2.7 / (frontZ - rearZ);
    const radius = new THREE.Box3().setFromObject(car.getObjectByName(WHEEL_NAMES[0])!).getSize(new THREE.Vector3()).y / 2;
    car.scale.setScalar(scale);
    car.position.set(0, (radius - centers[0].y) * scale, -((frontZ + rearZ) / 2) * scale);

    const near = new THREE.LOD();
    const far = new THREE.Group();
    far.add(...boxes);
    near.addLevel(car, 0);
    near.addLevel(far, 75);
    group.add(near);
  }).catch(() => { /* keep the box fallback */ });
}
