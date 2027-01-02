import * as THREE from 'three';
import { addWorldAlignedUVs, applyPBRMaps } from '../graphics/PBRMaterialLibrary.ts';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEG2RAD } from '../core/math.ts';
import { buildSupercarShape, type PartKind } from './SupercarShape.ts';
import { buildRimSpokes, buildRotorDrillPattern, buildTreadBlocks, buildWheelLugNuts } from './WheelDetailGeometry.ts';
import { attachCarModel } from './CarModel.ts';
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
  underglowLight?: THREE.PointLight;
  /** Fake volumetric headlight cones (player car only), opacity driven at night. */
  headlightCones?: THREE.Mesh[];
  contactShadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  suspensionSprings: THREE.Mesh[];
  suspensionBodies: THREE.Mesh[];
  suspensionRods: THREE.Mesh[];
  brakePitch: number;
  /** Visual-only raise for wheels drawn larger than the physics radius. */
  wheelLift?: number;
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
  const tireMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.88, metalness: 0.05 }), 'rubber', { normalScale: 0.42 });
  const half = width * 0.5;
  const profile = [
    [radius * 0.68, -half * 0.9], [radius * 0.86, -half], [radius * 0.96, -half * 0.94], [radius, -half * 0.72],
    [radius, half * 0.72], [radius * 0.96, half * 0.94], [radius * 0.86, half], [radius * 0.68, half * 0.9]
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const tireGeo = new THREE.LatheGeometry(profile, 64);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spinner.add(tire);

  // Rim barrel
  const rimR = radius * 0.71;
  const rimMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: rimColor, metalness: 0.85, roughness: 0.22 }), 'chrome', { normalScale: 0.16 });
  const rimBarrelGeo = new THREE.CylinderGeometry(rimR, rimR, width * 0.94, 48, 1, true);
  rimBarrelGeo.rotateZ(Math.PI * 0.5);
  const rimBarrel = new THREE.Mesh(rimBarrelGeo, new THREE.MeshStandardMaterial({ color: 0x101216, metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide }));
  spinner.add(rimBarrel);

  // Outer lip ring
  const lipGeo = new THREE.TorusGeometry(rimR * 0.96, radius * 0.036, 12, 56);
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

  const spokes = buildRimSpokes(radius, width, rimR, spokeCount, spokeWidth);
  spokes.material = rimMat;
  spokes.position.x = width * (style === 'deep-dish' ? 0.24 : 0.36);
  spinner.add(spokes);
  const tread = buildTreadBlocks({ radius, width, rimRadius: rimR, spokeCount });
  spinner.add(tread);

  // Center cap
  const capGeo = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, width * 0.22, 12);
  capGeo.rotateZ(Math.PI * 0.5);
  const cap = new THREE.Mesh(capGeo, new THREE.MeshStandardMaterial({ color: caliperColor, metalness: 0.7, roughness: 0.25 }));
  cap.position.x = width * 0.34;
  spinner.add(cap);

  // Brake rotor (spins with wheel)
  const rotorGeo = new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.032, 40);
  rotorGeo.rotateZ(Math.PI * 0.5);
  const rotor = new THREE.Mesh(rotorGeo, new THREE.MeshStandardMaterial({ color: 0x7c828a, metalness: 0.88, roughness: 0.34 }));
  rotor.position.x = width * 0.08;
  spinner.add(rotor);
  spinner.add(buildRotorDrillPattern(radius, width));
  spinner.add(buildWheelLugNuts(radius, width, style === '5-spoke' ? 5 : 6));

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


/** Static ride position of the wheel centres relative to the CG, matching the physics suspension. */
function restingWheelY(spec: VehicleSpec): number {
  const d = spec.dimensions;
  const s = spec.suspension;
  const load = (spec.massKg * 9.81 * (1 - d.frontWeightDist)) / 2;
  const sag = load / s.rearSpringRate;
  return -d.cgHeight + d.rearWheelRadius + 0.08 - (s.rearRestLength + s.rideHeightOffset - sag);
}

function buildSupercarBody(
  bodyGroup: THREE.Group,
  spec: VehicleSpec,
  visual: VehicleVisualConfig,
  materials: Record<PartKind, THREE.Material>
): void {
  const d = spec.dimensions;
  const wheelY = restingWheelY(spec);
  const parts = buildSupercarShape(
    {
      length: d.length,
      halfWidth: Math.max(d.width * 0.5, d.rearTrack * 0.5 + d.rearWheelWidth * 0.5 - 0.01),
      groundY: wheelY - d.rearWheelRadius,
      clearance: d.groundClearance,
      height: d.height,
      frontAxleZ: d.wheelbase * (1 - d.frontWeightDist),
      rearAxleZ: -d.wheelbase * d.frontWeightDist,
      wheelY,
      frontRadius: d.frontWheelRadius,
      rearRadius: d.rearWheelRadius,
      profile: spec.id === 'valiant-mustang-gt' || spec.bodyStyle === 'muscle' ? 'muscle' :
        spec.id === 'bavaria-m4-cs' || spec.bodyStyle === 'sedan' ? 'sport-sedan' : 'mid-engine'
    },
    { spoiler: visual.spoilerStyle, stripe: visual.liveryStyle !== 'none' }
  );

  // One mesh per material keeps draw calls low on phones.
  const byKind = new Map<PartKind, THREE.BufferGeometry[]>();
  for (const part of parts) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(part.positions, 3));
    geo.setIndex(part.indices);
    geo.computeVertexNormals();
    const list = byKind.get(part.kind) ?? [];
    list.push(geo);
    byKind.set(part.kind, list);
  }
  for (const [kind, geometries] of byKind) {
    let merged = mergeGeometries(geometries);
    if (kind === 'paint' || kind === 'glass') {
      merged.deleteAttribute('normal');
      merged = toCreasedNormals(mergeVertices(merged, 0.002), Math.PI / 4);
    }
    addWorldAlignedUVs(merged, kind === 'glass' ? 0.45 : 1.45);
    const mesh = new THREE.Mesh(merged, materials[kind]);
    mesh.castShadow = kind !== 'glass';
    mesh.receiveShadow = true;
    bodyGroup.add(mesh);
    for (const geo of geometries) geo.dispose();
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
  const bodyMat = applyPBRMaps(new THREE.MeshPhysicalMaterial({
    color: visual.paintColor,
    envMapIntensity: 1.25,
    ...paintParams
  }), 'paint', { normalScale: 0.16, aoIntensity: 0.52 });
  const carbonMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x16181c, metalness: 0.45, roughness: 0.28 }), 'carbon-fiber', { normalScale: 0.36 });
  const trimMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x121417, metalness: 0.25, roughness: 0.62 }), 'rubber', { normalScale: 0.34 });
  const chromeMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 0.94, roughness: 0.14 }), 'chrome', { normalScale: 0.12 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b111a,
    metalness: 0.0,
    roughness: 0.05,
    transparent: true,
    opacity: 0.5 + visual.windowTint * 0.46,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.7,
    reflectivity: 0.9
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

  const isSporty = spec.bodyStyle === 'coupe' || isHyper;
  // Muscle cars and sport sedans also get the sculpted lofted body (with their
  // own shape profiles) instead of the slab-sided box build.
  const useSculpted = isSporty || spec.bodyStyle === 'muscle' || spec.bodyStyle === 'sedan';
  const lowerH = d.height * (isSuv ? 0.42 : 0.36);
  // Sculpted upper cabin greenhouse
  const cabinLen = d.length * (isSuv ? 0.64 : isHyper ? 0.44 : spec.bodyStyle === 'sedan' ? 0.56 : 0.48);
  const cabinW = bodyW * (isHyper ? 0.78 : isSuv ? 0.88 : 0.82);
  const cabinH = d.height * (isSuv ? 0.48 : 0.42);
  const cabinZ = isSuv ? -d.length * 0.1 : isHyper ? d.length * 0.02 : -d.length * 0.05;

  if (!useSculpted) {
    // Lower main chassis tub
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

  }

  // Minimal interior cockpit (dashboard, bucket seats, steering wheel visible in cockpit/chase cam!)
  const seatDrop = isSporty ? -0.17 : 0; // low supercar canopy
  const dashGeo = new THREE.BoxGeometry(cabinW * (isSporty ? 0.7 : 0.86), 0.24, 0.36);
  const dash = new THREE.Mesh(dashGeo, trimMat);
  dash.position.set(0, baseY + lowerH * 0.42 + 0.14 + seatDrop, cabinZ + cabinLen * 0.28);
  bodyGroup.add(dash);

  const steeringGeo = new THREE.TorusGeometry(0.15, 0.022, 8, 18);
  const steeringWheelMesh = new THREE.Mesh(steeringGeo, trimMat);
  // Right-hand drive (Japanese authentic!)
  steeringWheelMesh.position.set(cabinW * 0.22, baseY + lowerH * 0.46 + 0.2 + seatDrop, cabinZ + cabinLen * 0.14);
  steeringWheelMesh.rotation.x = -0.35;
  bodyGroup.add(steeringWheelMesh);

  for (const sx of [-1, 1]) {
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(isSporty ? 0.36 : 0.42, 0.58, 0.14), trimMat);
    seatBack.position.set(sx * cabinW * 0.22, baseY + lowerH * 0.4 + 0.22 + seatDrop, cabinZ - cabinLen * 0.08);
    seatBack.rotation.x = -0.18;
    bodyGroup.add(seatBack);
  }

  if (useSculpted) {
    buildSupercarBody(bodyGroup, spec, visual, {
      paint: bodyMat,
      glass: glassMat,
      carbon: carbonMat,
      trim: trimMat,
      headlight: headLightMat,
      taillight: brakeLightsMat,
      reverse: reverseLightsMat,
      chrome: chromeMat,
      livery: liveryMat
    });
  } else {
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
      const bladeH = visual.spoilerStyle === 'swan-neck' ? 0.52 : 0.38;
      // Cambered extruded airfoil instead of a flat rectangular plank.
      const chord = visual.spoilerStyle === 'swan-neck' ? 0.42 : 0.36;
      const foil = new THREE.Shape();
      foil.moveTo(-chord * 0.5, 0);
      foil.quadraticCurveTo(-chord * 0.22, 0.105, chord * 0.12, 0.072);
      foil.quadraticCurveTo(chord * 0.42, 0.035, chord * 0.5, 0.008);
      foil.quadraticCurveTo(chord * 0.18, -0.032, -chord * 0.5, 0);
      const foilGeo = new THREE.ExtrudeGeometry(foil, {
        depth: bodyW * 1.02, steps: 1, bevelEnabled: true,
        bevelSegments: 2, bevelSize: 0.009, bevelThickness: 0.009
      });
      foilGeo.rotateY(Math.PI * 0.5);
      foilGeo.translate(-bodyW * 0.51, 0, 0);
      const blade = new THREE.Mesh(foilGeo, carbonMat);
      blade.position.set(0, wingBaseY + bladeH, wingZ - 0.07);
      blade.rotation.x = -0.055;
      blade.castShadow = true;
      blade.receiveShadow = true;
      bodyGroup.add(blade);

      // Swept endplates and twin aero uprights.
      for (const sx of [-1, 1]) {
        const plateShape = new THREE.Shape();
        plateShape.moveTo(-0.22, -0.12);
        plateShape.lineTo(0.19, -0.12);
        plateShape.lineTo(0.21, 0.12);
        plateShape.lineTo(0.12, 0.19);
        plateShape.lineTo(-0.17, 0.16);
        plateShape.closePath();
        const plate = new THREE.Mesh(
          new THREE.ExtrudeGeometry(plateShape, { depth: 0.025, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.006, bevelSegments: 2 }),
          carbonMat
        );
        plate.position.set(sx * bodyW * 0.49, wingBaseY + bladeH, wingZ - 0.07);
        plate.rotation.y = sx * 0.06;
        plate.castShadow = true;
        bodyGroup.add(plate);

        for (const offset of [-0.12, 0.12]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.038, bladeH * 0.82, 10), carbonMat);
          post.position.set(sx * bodyW * 0.24, wingBaseY + bladeH * 0.49, wingZ + offset);
          post.rotation.z = visual.spoilerStyle === 'swan-neck' ? sx * -0.16 : 0;
          post.castShadow = true;
          bodyGroup.add(post);
        }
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
  }

  // Real dynamic headlight spotlights (for player car)
  let headLightLeft: THREE.SpotLight | undefined;
  let headLightRight: THREE.SpotLight | undefined;
  let headlightCones: THREE.Mesh[] | undefined;
  if (withSpotlights) {
    headLightLeft = new THREE.SpotLight(headlightHex, 14, 85, Math.PI * 0.24, 0.45, 1.3);
    headLightLeft.position.set(-bodyW * 0.32, baseY + 0.12, d.length * 0.48);
    headLightLeft.target.position.set(-bodyW * 0.25, -0.8, 32);
    bodyGroup.add(headLightLeft, headLightLeft.target);

    headLightRight = new THREE.SpotLight(headlightHex, 14, 85, Math.PI * 0.24, 0.45, 1.3);
    headLightRight.position.set(bodyW * 0.32, baseY + 0.12, d.length * 0.48);
    headLightRight.target.position.set(bodyW * 0.25, -0.8, 32);
    bodyGroup.add(headLightRight, headLightRight.target);

    // Volumetric-looking beam cones: additive, depth-write off, apex at each
    // lamp widening to the lit patch. Opacity is faded in by nightFactor.
    headlightCones = [];
    const coneGeo = new THREE.ConeGeometry(3.4, 26, 20, 1, true);
    coneGeo.rotateX(-Math.PI * 0.5); // apex toward -Z (at the lamp), base forward
    coneGeo.translate(0, 0, 13);
    for (const sx of [-1, 1]) {
      const coneMat = new THREE.MeshBasicMaterial({
        color: headlightHex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(sx * bodyW * 0.32, baseY + 0.12, d.length * 0.48);
      cone.rotation.x = 0.055;
      cone.renderOrder = 6;
      cone.frustumCulled = false;
      cone.userData.keep = true; // survive the GLB body swap in CarModel
      bodyGroup.add(cone);
      headlightCones.push(cone);
    }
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
  const suspensionSprings: THREE.Mesh[] = [];
  const suspensionBodies: THREE.Mesh[] = [];
  const suspensionRods: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const isFront = i < 2;
    const isLeft = i % 2 === 0;
    const radius = isFront ? d.frontWheelRadius : d.rearWheelRadius;
    const w = isFront ? d.frontWheelWidth : d.rearWheelWidth;
    const { pivot, spinner } = buildWheelMesh(radius, w, visual.rimColor, visual.caliperColor, visual.wheelStyle);
    if (isLeft) {
      pivot.scale.x = -1; // Mirror spoke depth & caliper nicely to exterior side
    }
    // Visible coil-over spring, damper casing and polished piston rod.
    const springPoints: THREE.Vector3[] = [];
    for (let turn = 0; turn <= 96; turn++) {
      const t = turn / 96;
      const angle = t * Math.PI * 2 * 6.5;
      springPoints.push(new THREE.Vector3(Math.cos(angle) * 0.038, t, Math.sin(angle) * 0.038));
    }
    const springGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(springPoints), 128, 0.008, 6, false);
    const spring = new THREE.Mesh(springGeo, applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0xd5d9df, metalness: 0.82, roughness: 0.28 }), 'steel', { normalScale: 0.18 }));
    // Mount the compact coil-over on the inboard face, safely inside the tyre envelope.
    const inboardX = -w * 0.48;
    spring.position.set(inboardX, radius * 0.34, -radius * 0.3);
    spring.scale.set(0.72, isFront ? 0.34 : 0.36, 0.72);
    spring.castShadow = true;
    pivot.add(spring);
    suspensionSprings.push(spring);

    const damperBody = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.42, 12), applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x252a31, metalness: 0.68, roughness: 0.34 }), 'steel', { normalScale: 0.2 }));
    damperBody.position.set(inboardX, radius * 0.4, -radius * 0.3);
    damperBody.scale.set(0.62, 0.68, 0.62);
    pivot.add(damperBody);
    suspensionBodies.push(damperBody);

    const damperRod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.32, 10), applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0xb8c1cb, metalness: 0.94, roughness: 0.16 }), 'chrome', { normalScale: 0.1 }));
    damperRod.position.set(inboardX, radius * 0.55, -radius * 0.3);
    damperRod.scale.set(0.58, 0.58, 0.58);
    pivot.add(damperRod);
    suspensionRods.push(damperRod);

    root.add(pivot);
    wheels.push(pivot);
    wheelMeshes.push(spinner);
  }

  // Soft real-time contact shadow blob supplements directional shadow maps at tire level.
  // A radial alpha texture keeps this inexpensive on mobile GPUs and avoids a hard decal edge.
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const shadowContext = shadowCanvas.getContext('2d')!;
  const gradient = shadowContext.createRadialGradient(64, 64, 9, 64, 64, 62);
  gradient.addColorStop(0, 'rgba(0,0,0,0.52)');
  gradient.addColorStop(0.42, 'rgba(0,0,0,0.32)');
  gradient.addColorStop(0.76, 'rgba(0,0,0,0.10)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  shadowContext.fillStyle = gradient;
  shadowContext.fillRect(0, 0, 128, 128);
  const shadowTexture = new THREE.CanvasTexture(shadowCanvas);
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      toneMapped: false
    })
  );
  contactShadow.rotation.x = -Math.PI * 0.5;
  contactShadow.renderOrder = 1;
  contactShadow.frustumCulled = false;
  root.add(contactShadow);

  const rig: VehicleRig = {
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
    underglowLight,
    headlightCones,
    contactShadow,
    suspensionSprings,
    suspensionBodies,
    suspensionRods,
    brakePitch: 0
  };
  attachCarModel(rig, spec, visual);
  return rig;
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
  const targetBrakePitch = THREE.MathUtils.clamp(-state.gForceLong * 0.0065, -0.018, 0.018);
  rig.brakePitch += (targetBrakePitch - rig.brakePitch) * 0.11;
  rig.bodyGroup.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rig.brakePitch));

  const qCar = new THREE.Quaternion(state.quaternion.x, state.quaternion.y, state.quaternion.z, state.quaternion.w);
  for (let i = 0; i < 4; i++) {
    const wt = state.wheels[i];
    const isFront = i < 2;
    const isLeft = i % 2 === 0;
    const pivot = rig.wheels[i];
    const spinner = rig.wheelMeshes[i];

    pivot.position.set(wt.worldWheelPos.x, wt.worldWheelPos.y + (rig.wheelLift ?? 0), wt.worldWheelPos.z);
    const restLength = isFront ? spec.suspension.frontRestLength : spec.suspension.rearRestLength;
    const suspensionScale = THREE.MathUtils.clamp(wt.suspensionLength / Math.max(0.12, restLength), 0.72, 1.18);
    rig.suspensionSprings[i].scale.y = suspensionScale * (isFront ? 0.58 : 0.62);
    rig.suspensionBodies[i].scale.y = suspensionScale;
    rig.suspensionRods[i].scale.y = suspensionScale;

    const camberRad = (isFront ? spec.suspension.camberFrontDeg : spec.suspension.camberRearDeg) * DEG2RAD;
    const qSteer = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), wt.steerAngle);
    const qCamber = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1),
      isLeft ? -camberRad : camberRad
    );
    pivot.quaternion.copy(qCar).multiply(qSteer).multiply(qCamber);
    spinner.rotation.x = isLeft ? -wt.spinAngle : wt.spinAngle;
  }

  // Keep the soft contact shadow pinned to the actual tire contact plane.
  let groundedCount = 0;
  let shadowX = 0;
  let shadowY = 0;
  let shadowZ = 0;
  for (const wheel of state.wheels) {
    if (!wheel.grounded) continue;
    groundedCount++;
    shadowX += wheel.worldContact.x;
    shadowY += wheel.worldContact.y;
    shadowZ += wheel.worldContact.z;
  }
  if (groundedCount > 0) {
    const inv = 1 / groundedCount;
    rig.contactShadow.position.set(shadowX * inv, shadowY * inv + 0.028, shadowZ * inv);
    const shadowYaw = Math.atan2(
      2 * (state.quaternion.w * state.quaternion.y + state.quaternion.x * state.quaternion.z),
      1 - 2 * (state.quaternion.y * state.quaternion.y + state.quaternion.z * state.quaternion.z)
    );
    rig.contactShadow.rotation.set(-Math.PI * 0.5, shadowYaw, 0);
  }
  rig.contactShadow.scale.set(spec.dimensions.width * 1.65, spec.dimensions.length * 1.48, 1);
  rig.contactShadow.material.opacity = groundedCount === 4 ? 0.78 : groundedCount >= 2 ? 0.62 : groundedCount === 1 ? 0.38 : 0.12;

  // Steering wheel animates inside cockpit
  rig.steeringWheelMesh.rotation.z = -state.steerInput * 1.9;

  // Functional lights
  const beamIntensity = state.lightsOn ? (state.highBeams ? 28 : 16) * (0.25 + nightFactor * 0.95) : 0;
  rig.headLightMat.emissiveIntensity = state.lightsOn ? (state.highBeams ? 4.2 : 2.6) : 0.0;
  if (rig.headLightLeft && rig.headLightRight) {
    rig.headLightLeft.intensity = beamIntensity;
    rig.headLightRight.intensity = beamIntensity;
  }
  if (rig.headlightCones) {
    const coneOpacity = state.lightsOn ? (state.highBeams ? 0.1 : 0.062) * (0.2 + nightFactor) : 0;
    for (const cone of rig.headlightCones) {
      (cone.material as THREE.MeshBasicMaterial).opacity = coneOpacity;
      cone.visible = coneOpacity > 0.004;
    }
  }

  rig.brakeLightsMat.emissiveIntensity = state.brakeLightsOn ? 3.8 : state.lightsOn ? 0.9 : 0.08;
  rig.reverseLightsMat.emissiveIntensity = state.reverseLightsOn ? 3.0 : 0.0;
}
