import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DEG2RAD } from '../core/math.ts';
import type { VehicleSpec, VehicleState, VehicleVisualConfig } from '../core/types.ts';

export interface VehicleRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Group[]; // 4 wheel steering/susp pivots
  wheelMeshes: THREE.Group[]; // 4 spinning rims+tires
  brakeLightsMat: THREE.MeshStandardMaterial;
  reverseLightsMat: THREE.MeshStandardMaterial;
  headLightMat: THREE.MeshStandardMaterial;
  headLightLeft?: THREE.SpotLight;
  headLightRight?: THREE.SpotLight;
  steeringWheelMesh: THREE.Object3D;
  premiumWheelPivots?: THREE.Group[];
  premiumWheelSpinners?: THREE.Group[];
  premiumBrakeMaterials?: THREE.MeshStandardMaterial[];
  underglowLight?: THREE.PointLight;
}

function getPaintMaterialParams(finish: VehicleVisualConfig['paintFinish']): { metalness: number; roughness: number; clearcoat: number; clearcoatRoughness: number } {
  switch (finish) {
    case 'matte':
      return { metalness: 0.12, roughness: 0.78, clearcoat: 0.0, clearcoatRoughness: 0.9 };
    case 'satin':
      return { metalness: 0.35, roughness: 0.42, clearcoat: 0.32, clearcoatRoughness: 0.45 };
    case 'pearl':
      return { metalness: 0.58, roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.06 };
    case 'gloss':
      return { metalness: 0.25, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.05 };
    case 'metallic':
    default:
      return { metalness: 0.72, roughness: 0.22, clearcoat: 0.95, clearcoatRoughness: 0.08 };
  }
}

function buildWheelMesh(
  radius: number,
  width: number,
  rimColor: string,
  caliperColor: string,
  style: VehicleVisualConfig['wheelStyle']
): { pivot: THREE.Group; spinner: THREE.Group } {
  const pivot = new THREE.Group();
  const spinner = new THREE.Group();
  pivot.add(spinner);

  // Tire rubber cylinder
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.88, metalness: 0.05 });
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spinner.add(tire);

  // Rim barrel
  const rimR = radius * 0.71;
  const rimMat = new THREE.MeshStandardMaterial({ color: rimColor, metalness: 0.85, roughness: 0.22 });
  const rimBarrelGeo = new THREE.CylinderGeometry(rimR, rimR, width * 0.94, 20);
  rimBarrelGeo.rotateZ(Math.PI * 0.5);
  const rimBarrel = new THREE.Mesh(rimBarrelGeo, new THREE.MeshStandardMaterial({ color: 0x101216, metalness: 0.5, roughness: 0.45 }));
  spinner.add(rimBarrel);

  // Outer lip ring
  const lipGeo = new THREE.TorusGeometry(rimR * 0.96, radius * 0.036, 8, 24);
  lipGeo.rotateY(Math.PI * 0.5);
  const lipOuter = new THREE.Mesh(lipGeo, rimMat);
  lipOuter.position.x = width * 0.46;
  spinner.add(lipOuter);
  const lipInner = lipOuter.clone();
  lipInner.position.x = -width * 0.46;
  spinner.add(lipInner);

  // Spokes according to wheel style
  const spokeCount = style === '5-spoke' ? 5 : style === 'deep-dish' ? 6 : style === 'aero-disc' ? 10 : 8;
  const spokeWidth = style === '5-spoke' ? radius * 0.14 : style === 'deep-dish' ? radius * 0.11 : radius * 0.075;
  const spokeDepth = width * (style === 'deep-dish' ? 0.1 : 0.14);
  const spokeGeo = new THREE.BoxGeometry(spokeDepth, rimR * 1.85, spokeWidth);

  if (style === 'aero-disc') {
    const discGeo = new THREE.CylinderGeometry(rimR * 0.88, rimR * 0.88, 0.025, 20);
    discGeo.rotateZ(Math.PI * 0.5);
    const disc = new THREE.Mesh(discGeo, rimMat);
    disc.position.x = width * 0.34;
    spinner.add(disc);
  }

  for (let i = 0; i < Math.ceil(spokeCount / 2); i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.position.x = width * (style === 'deep-dish' ? 0.24 : 0.36);
    spoke.rotation.x = (i / Math.ceil(spokeCount / 2)) * Math.PI;
    spinner.add(spoke);
  }

  // Center cap
  const capGeo = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, width * 0.22, 12);
  capGeo.rotateZ(Math.PI * 0.5);
  const cap = new THREE.Mesh(capGeo, new THREE.MeshStandardMaterial({ color: caliperColor, metalness: 0.7, roughness: 0.25 }));
  cap.position.x = width * 0.34;
  spinner.add(cap);

  // Brake rotor (spins with wheel)
  const rotorGeo = new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.032, 18);
  rotorGeo.rotateZ(Math.PI * 0.5);
  const rotor = new THREE.Mesh(rotorGeo, new THREE.MeshStandardMaterial({ color: 0x7c828a, metalness: 0.88, roughness: 0.34 }));
  rotor.position.x = width * 0.08;
  spinner.add(rotor);

  // Stationary caliper mounted to pivot (does not spin!)
  const caliperGeo = new THREE.BoxGeometry(0.09, radius * 0.32, radius * 0.19);
  const caliper = new THREE.Mesh(
    caliperGeo,
    new THREE.MeshStandardMaterial({ color: caliperColor, metalness: 0.5, roughness: 0.32 })
  );
  caliper.position.set(width * 0.1, radius * 0.18, -rimR * 0.58);
  pivot.add(caliper);

  return { pivot, spinner };
}


let premiumCarTemplate: Promise<THREE.Group> | null = null;
const PREMIUM_CAR_URL = 'https://raw.githubusercontent.com/JaronKBragg7337/spectral-gt-rs/main/spectral_gt_rs_game_ready.glb';
const PREMIUM_WHEEL_LABELS = ['Front_Left', 'Front_Right', 'Rear_Left', 'Rear_Right'] as const;

/** CC0 game-ready Spectral GT RS asset: detailed PBR exterior, cockpit and four independent wheel assemblies. */
export async function loadPremiumVehicleAsset(
  rig: VehicleRig,
  spec: VehicleSpec,
  visual: VehicleVisualConfig,
  state: VehicleState
): Promise<boolean> {
  if (!['coupe', 'supercar', 'hypercar'].includes(spec.bodyStyle)) return false;
  try {
    if (!premiumCarTemplate) {
      premiumCarTemplate = new GLTFLoader().loadAsync(PREMIUM_CAR_URL).then((gltf) => gltf.scene).catch((error) => {
        premiumCarTemplate = null;
        throw error;
      });
    }
    const template = await premiumCarTemplate;
    if (!rig.root.parent) return false;

    const assetRoot = template.clone(true);
    const axis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0)
    );
    assetRoot.quaternion.setFromRotationMatrix(axis);
    assetRoot.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(assetRoot);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = Math.min(spec.dimensions.length / size.z, spec.dimensions.width / size.x, spec.dimensions.height / size.y);
    assetRoot.scale.setScalar(scale);
    assetRoot.position.set(-center.x * scale, -center.y * scale, -center.z * scale);

    const carQuaternion = new THREE.Quaternion(state.quaternion.x, state.quaternion.y, state.quaternion.z, state.quaternion.w);
    rig.bodyGroup.position.set(state.position.x, state.position.y, state.position.z);
    rig.bodyGroup.quaternion.copy(carQuaternion);
    const fallbackChildren = [...rig.bodyGroup.children];
    rig.bodyGroup.updateMatrixWorld(true);
    rig.bodyGroup.add(assetRoot);
    assetRoot.updateMatrixWorld(true);

    const wheelMeshes = PREMIUM_WHEEL_LABELS.map((label) => {
      const parts: THREE.Mesh[] = [];
      assetRoot.traverse((node) => {
        if ((node as THREE.Mesh).isMesh && node.name.startsWith(`${label}_`)) parts.push(node as THREE.Mesh);
      });
      return parts;
    });
    if (wheelMeshes.some((parts) => parts.length === 0)) {
      rig.bodyGroup.remove(assetRoot);
      console.warn('[Kaze] Premium vehicle asset wheel hierarchy incomplete; procedural vehicle retained.');
      return false;
    }

    const inverseCar = carQuaternion.clone().invert();
    const targetWheelLocals = state.wheels.map((wheel) => new THREE.Vector3(
      wheel.worldWheelPos.x - state.position.x,
      wheel.worldWheelPos.y - state.position.y,
      wheel.worldWheelPos.z - state.position.z
    ).applyQuaternion(inverseCar));
    const assetWheelLocals = wheelMeshes.map((parts) => {
      const box = new THREE.Box3();
      for (const part of parts) box.expandByObject(part);
      return rig.bodyGroup.worldToLocal(box.getCenter(new THREE.Vector3()));
    });
    const offset = new THREE.Vector3();
    for (let i = 0; i < 4; i++) offset.add(targetWheelLocals[i].clone().sub(assetWheelLocals[i]));
    offset.multiplyScalar(0.25);
    assetRoot.position.add(offset);
    rig.bodyGroup.updateMatrixWorld(true);

    const pivots: THREE.Group[] = [];
    const spinners: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const box = new THREE.Box3();
      for (const part of wheelMeshes[i]) box.expandByObject(part);
      const centerWorld = box.getCenter(new THREE.Vector3());
      const pivot = new THREE.Group();
      pivot.position.copy(rig.bodyGroup.worldToLocal(centerWorld.clone()));
      const spinner = new THREE.Group();
      pivot.add(spinner);
      rig.bodyGroup.add(pivot);
      rig.bodyGroup.updateMatrixWorld(true);
      for (const part of wheelMeshes[i]) {
        part.castShadow = true;
        part.receiveShadow = true;
        spinner.attach(part);
      }
      pivots.push(pivot);
      spinners.push(spinner);
    }

    const brakeMaterials: THREE.MeshStandardMaterial[] = [];
    assetRoot.traverse((node) => {
      const carMesh = node as THREE.Mesh;
      if (!carMesh.isMesh) return;
      carMesh.castShadow = true;
      carMesh.receiveShadow = true;
      const sourceMaterials = Array.isArray(carMesh.material) ? carMesh.material : [carMesh.material];
      const clonedMaterials = sourceMaterials.map((source) => {
        const material = source.clone();
        const materialName = material.name.toLowerCase();
        if (materialName.includes('spectral blue') || materialName.includes('clearcoat paint')) {
          if ('color' in material) (material as THREE.MeshStandardMaterial).color.set(visual.paintColor);
        }
        if ((node.name.toLowerCase().includes('tail') || node.name.toLowerCase().includes('brake_light')) && 'emissive' in material) {
          brakeMaterials.push(material as THREE.MeshStandardMaterial);
        }
        return material;
      });
      carMesh.material = Array.isArray(carMesh.material) ? clonedMaterials : clonedMaterials[0];
    });

    // Hide the procedural box-built body, but preserve the dynamic spotlights.
    for (const child of fallbackChildren) child.visible = false;
    for (const light of [rig.headLightLeft, rig.headLightRight]) {
      if (light) { light.visible = true; light.target.visible = true; }
    }
    if (rig.underglowLight) rig.underglowLight.visible = true;
    for (const wheel of rig.wheels) rig.root.remove(wheel);
    rig.premiumWheelPivots = pivots;
    rig.premiumWheelSpinners = spinners;
    rig.premiumBrakeMaterials = brakeMaterials;
    const steeringControl = assetRoot.getObjectByName('STEERING_INPUT_CTRL');
    if (steeringControl) rig.steeringWheelMesh = steeringControl;
    rig.bodyGroup.updateMatrixWorld(true);
    console.info('[Kaze] Premium CC0 sports-car GLB loaded; four wheel assemblies are physics-driven.');
    return true;
  } catch (error) {
    console.warn('[Kaze] Premium vehicle asset load failed; procedural fallback remains active.', error);
    return false;
  }
}

export function buildVehicleRig(
  spec: VehicleSpec,
  visual: VehicleVisualConfig,
  withSpotlights = true
): VehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const d = spec.dimensions;
  const paintParams = getPaintMaterialParams(visual.paintFinish);
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: visual.paintColor,
    ...paintParams
  });
  const carbonMat = new THREE.MeshStandardMaterial({ color: 0x16181c, metalness: 0.45, roughness: 0.28 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x121417, metalness: 0.25, roughness: 0.62 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 0.94, roughness: 0.14 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b111a,
    metalness: 0.1,
    roughness: 0.06,
    transparent: true,
    opacity: 0.52 + visual.windowTint * 0.44,
    clearcoat: 1.0
  });
  const liveryMat = new THREE.MeshPhysicalMaterial({
    color: visual.liveryColor,
    metalness: 0.35,
    roughness: 0.25,
    clearcoat: 0.85
  });

  const headlightHex =
    visual.headlightTint === 'yellow-gt' ? 0xffe066 :
    visual.headlightTint === 'ice' ? 0xcbeaff :
    visual.headlightTint === 'warm' ? 0xfff0c4 : 0xf2f7ff;

  const headLightMat = new THREE.MeshStandardMaterial({
    color: headlightHex,
    emissive: headlightHex,
    emissiveIntensity: 2.2,
    roughness: 0.1
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: 0x8f0d18,
    emissive: 0xff1e2d,
    emissiveIntensity: 0.65,
    roughness: 0.15
  });
  const reverseLightsMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ee,
    emissive: 0xffffff,
    emissiveIntensity: 0.0,
    roughness: 0.2
  });

  const baseY = -d.cgHeight + d.groundClearance + d.height * 0.24;
  const isSuv = spec.bodyStyle === 'suv' || spec.bodyStyle === 'offroad';
  const isHyper = spec.bodyStyle === 'hypercar' || spec.bodyStyle === 'supercar';
  const isWide = visual.frontBumperStyle === 'widebody' || visual.sideSkirtStyle === 'widebody';
  const bodyW = d.width * (isWide ? 1.04 : 0.96);

  // Lower main chassis tub
  const lowerH = d.height * (isSuv ? 0.42 : 0.36);
  const lowerGeo = new THREE.BoxGeometry(bodyW, lowerH, d.length * 0.94);
  const lower = new THREE.Mesh(lowerGeo, bodyMat);
  lower.position.set(0, baseY, 0);
  lower.castShadow = true;
  lower.receiveShadow = true;
  bodyGroup.add(lower);

  // Sloped front hood
  const hoodLen = d.length * (isHyper ? 0.32 : 0.36);
  const hoodGeo = new THREE.BoxGeometry(bodyW * 0.9, lowerH * 0.38, hoodLen);
  const hood = new THREE.Mesh(hoodGeo, visual.hoodStyle === 'carbon' ? carbonMat : bodyMat);
  hood.position.set(0, baseY + lowerH * 0.46, d.length * 0.25);
  hood.rotation.x = isHyper ? 0.16 : 0.08;
  hood.castShadow = true;
  bodyGroup.add(hood);

  if (visual.hoodStyle === 'vented') {
    const ventGeo = new THREE.BoxGeometry(bodyW * 0.46, 0.04, hoodLen * 0.42);
    const vent = new THREE.Mesh(ventGeo, trimMat);
    vent.position.set(0, baseY + lowerH * 0.66, d.length * 0.25);
    vent.rotation.x = isHyper ? 0.16 : 0.08;
    bodyGroup.add(vent);
  }

  // Sculpted upper cabin greenhouse
  const cabinLen = d.length * (isSuv ? 0.64 : isHyper ? 0.44 : spec.bodyStyle === 'sedan' ? 0.56 : 0.48);
  const cabinW = bodyW * (isHyper ? 0.78 : isSuv ? 0.88 : 0.82);
  const cabinH = d.height * (isSuv ? 0.48 : 0.42);
  const cabinZ = isSuv ? -d.length * 0.1 : isHyper ? d.length * 0.02 : -d.length * 0.05;

  const roofGeo = new THREE.BoxGeometry(cabinW * 0.9, 0.08, cabinLen * 0.72);
  const roof = new THREE.Mesh(roofGeo, isHyper ? carbonMat : bodyMat);
  roof.position.set(0, baseY + lowerH * 0.5 + cabinH, cabinZ - 0.05);
  roof.castShadow = true;
  bodyGroup.add(roof);

  // Windshield & rear glass housing
  const cabinCoreGeo = new THREE.BoxGeometry(cabinW, cabinH * 0.92, cabinLen);
  const cabinCore = new THREE.Mesh(cabinCoreGeo, glassMat);
  cabinCore.position.set(0, baseY + lowerH * 0.46 + cabinH * 0.48, cabinZ);
  cabinCore.castShadow = true;
  bodyGroup.add(cabinCore);

  // Sloped A-pillars / front windshield frame
  const wsGeo = new THREE.BoxGeometry(cabinW * 0.96, 0.06, cabinLen * 0.42);
  const ws = new THREE.Mesh(wsGeo, glassMat);
  ws.position.set(0, baseY + lowerH * 0.5 + cabinH * 0.56, cabinZ + cabinLen * 0.52);
  ws.rotation.x = isHyper ? 0.95 : 0.72;
  bodyGroup.add(ws);

  // Minimal interior cockpit (dashboard, bucket seats, steering wheel visible in cockpit/chase cam!)
  const dashGeo = new THREE.BoxGeometry(cabinW * 0.86, 0.24, 0.36);
  const dash = new THREE.Mesh(dashGeo, trimMat);
  dash.position.set(0, baseY + lowerH * 0.42 + 0.14, cabinZ + cabinLen * 0.28);
  bodyGroup.add(dash);

  const steeringGeo = new THREE.TorusGeometry(0.15, 0.022, 8, 18);
  const steeringWheelMesh = new THREE.Mesh(steeringGeo, trimMat);
  // Right-hand drive (Japanese authentic!)
  steeringWheelMesh.position.set(cabinW * 0.22, baseY + lowerH * 0.46 + 0.2, cabinZ + cabinLen * 0.14);
  steeringWheelMesh.rotation.x = -0.35;
  bodyGroup.add(steeringWheelMesh);

  for (const sx of [-1, 1]) {
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.14), trimMat);
    seatBack.position.set(sx * cabinW * 0.22, baseY + lowerH * 0.4 + 0.22, cabinZ - cabinLen * 0.08);
    seatBack.rotation.x = -0.18;
    bodyGroup.add(seatBack);
  }

  // Front splitter / bumper accents
  const splitterDepth = visual.frontBumperStyle === 'aero' || visual.frontBumperStyle === 'widebody' ? 0.26 : 0.14;
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 1.03, 0.07, splitterDepth), carbonMat);
  splitter.position.set(0, baseY - lowerH * 0.48, d.length * 0.48);
  bodyGroup.add(splitter);

  // Side skirts
  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, d.wheelbase * 0.88), carbonMat);
    skirt.position.set(sx * (bodyW * 0.5 + 0.02), baseY - lowerH * 0.46, 0);
    bodyGroup.add(skirt);
  }

  // Flared fenders for widebody kit
  if (isWide) {
    for (const sx of [-1, 1]) {
      for (const sz of [d.wheelbase * 0.46, -d.wheelbase * 0.52]) {
        const arch = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.82), bodyMat);
        arch.position.set(sx * (bodyW * 0.49), baseY - lowerH * 0.1, sz);
        bodyGroup.add(arch);
      }
    }
  }

  // Rear diffuser + dual/quad exhaust tips
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.88, 0.16, 0.2), carbonMat);
  diffuser.position.set(0, baseY - lowerH * 0.4, -d.length * 0.47);
  bodyGroup.add(diffuser);

  const exhaustCount = spec.engine.cylinders >= 8 ? 4 : 2;
  for (let i = 0; i < exhaustCount; i++) {
    const xOff = exhaustCount === 2 ? (i === 0 ? -0.46 : 0.46) : -0.52 + i * 0.346;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.18, 10), chromeMat);
    tip.rotation.x = Math.PI * 0.5;
    tip.position.set(xOff, baseY - lowerH * 0.36, -d.length * 0.5);
    bodyGroup.add(tip);
  }

  // Liveries
  if (visual.liveryStyle === 'racing-stripe') {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.02, d.length * 0.92), liveryMat);
    stripe.position.set(0, baseY + lowerH * 0.52, 0);
    bodyGroup.add(stripe);
    const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.02, cabinLen * 0.7), liveryMat);
    roofStripe.position.set(0, baseY + lowerH * 0.5 + cabinH + 0.045, cabinZ - 0.05);
    bodyGroup.add(roofStripe);
  } else if (visual.liveryStyle === 'two-tone') {
    const skirtBand = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 1.01, lowerH * 0.42, d.length * 0.95), liveryMat);
    skirtBand.position.set(0, baseY - lowerH * 0.28, 0);
    bodyGroup.add(skirtBand);
  } else if (visual.liveryStyle === 'drift-slash' || visual.liveryStyle === 'touge-banner') {
    for (const sx of [-1, 1]) {
      const slash = new THREE.Mesh(new THREE.BoxGeometry(0.03, lowerH * 0.42, d.length * 0.54), liveryMat);
      slash.position.set(sx * (bodyW * 0.5 + 0.005), baseY - 0.02, -0.1);
      slash.rotation.x = visual.liveryStyle === 'drift-slash' ? 0.22 : 0;
      bodyGroup.add(slash);
    }
  }

  // Rear spoiler variations
  const wingZ = -d.length * 0.44;
  const wingBaseY = baseY + lowerH * 0.5;
  if (visual.spoilerStyle === 'lip') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.88, 0.06, 0.16), carbonMat);
    lip.position.set(0, wingBaseY + 0.04, wingZ);
    bodyGroup.add(lip);
  } else if (visual.spoilerStyle === 'ducktail') {
    const duck = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.9, 0.14, 0.24), bodyMat);
    duck.position.set(0, wingBaseY + 0.09, wingZ - 0.03);
    duck.rotation.x = -0.5;
    bodyGroup.add(duck);
  } else if (visual.spoilerStyle === 'gt-wing' || visual.spoilerStyle === 'swan-neck') {
    const bladeH = visual.spoilerStyle === 'swan-neck' ? 0.46 : 0.34;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 1.04, 0.055, 0.32), carbonMat);
    blade.position.set(0, wingBaseY + bladeH, wingZ - 0.06);
    blade.rotation.x = -0.1;
    blade.castShadow = true;
    bodyGroup.add(blade);
    for (const sx of [-1, 1]) {
      const endPlate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.42), bodyMat);
      endPlate.position.set(sx * bodyW * 0.52, wingBaseY + bladeH, wingZ - 0.06);
      bodyGroup.add(endPlate);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.045, bladeH, 0.1), trimMat);
      strut.position.set(sx * bodyW * 0.26, wingBaseY + bladeH * 0.5, wingZ);
      bodyGroup.add(strut);
    }
  }


  // Precision exterior detailing: layered intakes, panel gaps, aero and lighting signatures.
  const seamMat = new THREE.MeshBasicMaterial({ color: 0x080b10 });
  const satinMetal = new THREE.MeshStandardMaterial({ color: 0x8d969f, metalness: 0.88, roughness: 0.24 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xff263f, emissive: 0xff102c, emissiveIntensity: 1.35, roughness: 0.18
  });

  // Front lower intake with individual horizontal vanes.
  const intakeW = bodyW * 0.52;
  for (let i = 0; i < 5; i++) {
    const vane = new THREE.Mesh(new THREE.BoxGeometry(intakeW, 0.018, 0.035), satinMetal);
    vane.position.set(0, baseY - lowerH * 0.13 + i * 0.035, d.length * 0.493);
    bodyGroup.add(vane);
  }
  // Brake-cooling ducts and canards.
  for (const sx of [-1, 1]) {
    const duct = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.13, lowerH * 0.23, 0.045), carbonMat);
    duct.position.set(sx * bodyW * 0.37, baseY - lowerH * 0.18, d.length * 0.49);
    bodyGroup.add(duct);
    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.035, 0.11), carbonMat);
    canard.position.set(sx * bodyW * 0.46, baseY - lowerH * 0.32, d.length * 0.43);
    canard.rotation.y = sx * -0.16;
    bodyGroup.add(canard);

    // Door shut-lines and sculpted side air extractors.
    const doorLine = new THREE.Mesh(new THREE.BoxGeometry(0.012, lowerH * 0.48, d.length * 0.29), seamMat);
    doorLine.position.set(sx * (bodyW * 0.501), baseY - lowerH * 0.02, -d.length * 0.04);
    bodyGroup.add(doorLine);
    const sideVent = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.13, 0.38), carbonMat);
    sideVent.position.set(sx * (bodyW * 0.505), baseY + lowerH * 0.16, -d.length * 0.29);
    bodyGroup.add(sideVent);
    for (let v = 0; v < 3; v++) {
      const ventSlat = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.27), satinMetal);
      ventSlat.position.set(sx * (bodyW * 0.523), baseY + lowerH * 0.12 + v * 0.035, -d.length * 0.29);
      bodyGroup.add(ventSlat);
    }

    // Mirror stalks and mirror housings.
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.2), satinMetal);
    stalk.position.set(sx * (cabinW * 0.48), baseY + lowerH * 0.5 + cabinH * 0.45, cabinZ + cabinLen * 0.24);
    stalk.rotation.y = sx * 0.2;
    bodyGroup.add(stalk);
    const mirrorCap = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.09, 0.13), bodyMat);
    mirrorCap.position.set(sx * (cabinW * 0.55), baseY + lowerH * 0.5 + cabinH * 0.47, cabinZ + cabinLen * 0.23);
    bodyGroup.add(mirrorCap);
  }

  // Rear LED light bar and diffuser strakes.
  const rearLightBar = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.72, 0.055, 0.035), ledMat);
  rearLightBar.position.set(0, baseY + lowerH * 0.13, -d.length * 0.493);
  bodyGroup.add(rearLightBar);
  for (let fin = -2; fin <= 2; fin++) {
    const diffuserFin = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.24), carbonMat);
    diffuserFin.position.set(fin * 0.19, baseY - lowerH * 0.48, -d.length * 0.43);
    bodyGroup.add(diffuserFin);
  }

  // Hood heat-extractor louvers and subtle panel lines.
  if (visual.hoodStyle === 'vented' || visual.hoodStyle === 'carbon') {
    for (let l = 0; l < 4; l++) {
      const louver = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.24, 0.016, 0.045), satinMetal);
      louver.position.set(0, baseY + lowerH * 0.68, d.length * (0.18 + l * 0.045));
      louver.rotation.x = 0.08;
      bodyGroup.add(louver);
    }
  }

  // Headlights & grilles
  const grille = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.56, lowerH * 0.34, 0.06), trimMat);
  grille.position.set(0, baseY - lowerH * 0.12, d.length * 0.475);
  bodyGroup.add(grille);

  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.22, 0.09, 0.08), headLightMat);
    hl.position.set(sx * bodyW * 0.32, baseY + lowerH * 0.16, d.length * 0.465);
    bodyGroup.add(hl);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.12), bodyMat);
    mirror.position.set(sx * (bodyW * 0.52), baseY + lowerH * 0.54, d.length * 0.14);
    bodyGroup.add(mirror);
  }

  // Tail lights & reverse lights
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.86, 0.095, 0.06), brakeLightsMat);
  tailBar.position.set(0, baseY + lowerH * 0.16, -d.length * 0.475);
  bodyGroup.add(tailBar);

  for (const sx of [-1, 1]) {
    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.055, 0.065), reverseLightsMat);
    rev.position.set(sx * bodyW * 0.24, baseY + lowerH * 0.05, -d.length * 0.476);
    bodyGroup.add(rev);
  }

  // Real dynamic headlight spotlights (for player car)
  let headLightLeft: THREE.SpotLight | undefined;
  let headLightRight: THREE.SpotLight | undefined;
  if (withSpotlights) {
    headLightLeft = new THREE.SpotLight(headlightHex, 14, 85, Math.PI * 0.24, 0.45, 1.3);
    headLightLeft.position.set(-bodyW * 0.32, baseY + 0.12, d.length * 0.48);
    headLightLeft.target.position.set(-bodyW * 0.25, -0.8, 32);
    bodyGroup.add(headLightLeft, headLightLeft.target);

    headLightRight = new THREE.SpotLight(headlightHex, 14, 85, Math.PI * 0.24, 0.45, 1.3);
    headLightRight.position.set(bodyW * 0.32, baseY + 0.12, d.length * 0.48);
    headLightRight.target.position.set(bodyW * 0.25, -0.8, 32);
    bodyGroup.add(headLightRight, headLightRight.target);
  }

  // Optional neon underglow
  let underglowLight: THREE.PointLight | undefined;
  if (visual.underglowColor) {
    underglowLight = new THREE.PointLight(visual.underglowColor, 6, 7.5);
    underglowLight.position.set(0, baseY - lowerH * 0.55, 0);
    bodyGroup.add(underglowLight);
  }

  // 4 independent articulated wheels in world space (added directly to root for accurate raycast grounding)
  const wheels: THREE.Group[] = [];
  const wheelMeshes: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const isFront = i < 2;
    const isLeft = i % 2 === 0;
    const radius = isFront ? d.frontWheelRadius : d.rearWheelRadius;
    const w = isFront ? d.frontWheelWidth : d.rearWheelWidth;
    const { pivot, spinner } = buildWheelMesh(radius, w, visual.rimColor, visual.caliperColor, visual.wheelStyle);
    if (isLeft) {
      pivot.scale.x = -1; // Mirror spoke depth & caliper nicely to exterior side
    }
    root.add(pivot);
    wheels.push(pivot);
    wheelMeshes.push(spinner);
  }

  return {
    root,
    bodyGroup,
    wheels,
    wheelMeshes,
    brakeLightsMat,
    reverseLightsMat,
    headLightMat,
    headLightLeft,
    headLightRight,
    steeringWheelMesh,
    underglowLight
  };
}

export function syncVehicleRig(
  rig: VehicleRig,
  state: VehicleState,
  spec: VehicleSpec,
  nightFactor: number
): void {
  // Position & orient chassis directly from 6-DOF physics state
  rig.bodyGroup.position.set(state.position.x, state.position.y, state.position.z);
  rig.bodyGroup.quaternion.set(state.quaternion.x, state.quaternion.y, state.quaternion.z, state.quaternion.w);

  // Sync imported GLB wheel assemblies or the procedural fallback from identical physics telemetry.
  const qCar = new THREE.Quaternion(state.quaternion.x, state.quaternion.y, state.quaternion.z, state.quaternion.w);
  if (rig.premiumWheelPivots && rig.premiumWheelSpinners) {
    const inverseCar = qCar.clone().invert();
    for (let i = 0; i < 4; i++) {
      const wheel = state.wheels[i];
      const local = new THREE.Vector3(wheel.worldWheelPos.x - state.position.x, wheel.worldWheelPos.y - state.position.y, wheel.worldWheelPos.z - state.position.z).applyQuaternion(inverseCar);
      const pivot = rig.premiumWheelPivots[i];
      pivot.position.copy(local);
      const isLeft = i % 2 === 0;
      const isFront = i < 2;
      const camber = (isFront ? spec.suspension.camberFrontDeg : spec.suspension.camberRearDeg) * DEG2RAD;
      const steer = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), wheel.steerAngle);
      const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), isLeft ? -camber : camber);
      pivot.quaternion.copy(steer).multiply(tilt);
      rig.premiumWheelSpinners[i].rotation.x = isLeft ? -wheel.spinAngle : wheel.spinAngle;
    }
  } else for (let i = 0; i < 4; i++) {
    const wt = state.wheels[i];
    const isFront = i < 2;
    const isLeft = i % 2 === 0;
    const pivot = rig.wheels[i];
    const spinner = rig.wheelMeshes[i];

    pivot.position.set(wt.worldWheelPos.x, wt.worldWheelPos.y, wt.worldWheelPos.z);

    const camberRad = (isFront ? spec.suspension.camberFrontDeg : spec.suspension.camberRearDeg) * DEG2RAD;
    const qSteer = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), wt.steerAngle);
    const qCamber = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1),
      isLeft ? -camberRad : camberRad
    );
    pivot.quaternion.copy(qCar).multiply(qSteer).multiply(qCamber);
    spinner.rotation.x = isLeft ? -wt.spinAngle : wt.spinAngle;
  }

  // Steering wheel animates inside cockpit
  rig.steeringWheelMesh.rotation.z = -state.steerInput * 1.9;

  // Functional lights
  const beamIntensity = state.lightsOn ? (state.highBeams ? 28 : 16) * (0.25 + nightFactor * 0.95) : 0;
  rig.headLightMat.emissiveIntensity = state.lightsOn ? (state.highBeams ? 4.2 : 2.6) : 0.0;
  if (rig.headLightLeft && rig.headLightRight) {
    rig.headLightLeft.intensity = beamIntensity;
    rig.headLightRight.intensity = beamIntensity;
  }

  rig.brakeLightsMat.emissiveIntensity = state.brakeLightsOn ? 3.8 : state.lightsOn ? 0.9 : 0.08;
  for (const material of rig.premiumBrakeMaterials ?? []) material.emissiveIntensity = state.brakeLightsOn ? 3.8 : state.lightsOn ? 0.9 : 0.08;
  rig.reverseLightsMat.emissiveIntensity = state.reverseLightsOn ? 3.0 : 0.0;
}
