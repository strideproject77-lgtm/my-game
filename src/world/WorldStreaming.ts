import * as THREE from 'three';
import { applyPBRMaps } from '../graphics/PBRMaterialLibrary.ts';
import { hash2D } from '../core/math.ts';
import type { RaceDefinition } from '../core/types.ts';
import { RoadDef } from './RoadNetwork.ts';
import { WATER_LEVEL, WORLD_HALF_SIZE, WorldMap } from './WorldMap.ts';

function makeAsphaltTexture(isCircuit: boolean, isGravel: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  if (isGravel) {
    ctx.fillStyle = '#6c6252';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 6500; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 80 + Math.floor(Math.random() * 55);
      ctx.fillStyle = `rgb(${v + 12},${v + 4},${v - 8})`;
      ctx.fillRect(x, y, 2.5, 2.5);
    }
  } else {
    ctx.fillStyle = isCircuit ? '#282c32' : '#24272c';
    ctx.fillRect(0, 0, 512, 512);

    // Fine aggregate grain
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 28 + Math.floor(Math.random() * 28);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Subtle tire groove darkening
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(92, 0, 74, 512);
    ctx.fillRect(346, 0, 74, 512);

    // Edge lines & center dashed line
    if (isCircuit) {
      // FIA red/white rumble curbing on edges
      for (let y = 0; y < 512; y += 64) {
        ctx.fillStyle = (y / 64) % 2 === 0 ? '#d92638' : '#eceff2';
        ctx.fillRect(0, y, 20, 64);
        ctx.fillRect(492, y, 20, 64);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(26, 0, 5, 512);
      ctx.fillRect(481, 0, 5, 512);
    } else {
      ctx.fillStyle = '#dde3e9';
      ctx.fillRect(14, 0, 8, 512);
      ctx.fillRect(490, 0, 8, 512);
      // Japanese yellow/white center markings
      ctx.fillStyle = '#f2b705';
      for (let y = 0; y < 512; y += 128) {
        ctx.fillRect(250, y + 12, 12, 68);
      }
    }
  }


    // Fine, deterministic asphalt fatigue: hairline cracks and tiny repaired seams
    // are baked into the shared road texture, avoiding extra draw calls on mobile.
    if (!isGravel) {
      let seed = isCircuit ? 0x51f15e : 0x2a5a17;
      const random = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let c = 0; c < 54; c++) {
        let x = 28 + random() * 456;
        let y = random() * 512;
        let angle = (random() - 0.5) * 0.8;
        const steps = 3 + Math.floor(random() * 7);
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let p = 0; p < steps; p++) {
          angle += (random() - 0.5) * 0.9;
          x = THREE.MathUtils.clamp(x + Math.cos(angle) * (5 + random() * 17), 3, 509);
          y = (y + Math.sin(angle) * (5 + random() * 17) + 512) % 512;
          ctx.lineTo(x, y);
          if (p > 1 && random() > 0.58) {
            ctx.moveTo(x, y);
            ctx.lineTo(x + (random() - 0.5) * 12, y + (random() - 0.5) * 16);
            ctx.moveTo(x, y);
          }
        }
        ctx.strokeStyle = 'rgba(5,7,10,0.34)';
        ctx.lineWidth = 0.8 + random() * 0.7;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(112,116,120,0.12)';
        ctx.lineWidth = 0.45;
        ctx.stroke();
      }
    }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBuildingWindowTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#181e2a';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 12; y < 498; y += 22) {
    for (let x = 10; x < 246; x += 24) {
      const lit = Math.random();
      if (lit > 0.34) {
        ctx.fillStyle = lit > 0.88 ? accentHex : lit > 0.65 ? '#ffe7a8' : '#7ec8e3';
        ctx.fillRect(x, y, 16, 12);
      } else {
        ctx.fillStyle = '#0e131c';
        ctx.fillRect(x, y, 16, 12);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRoadRibbon(road: RoadDef, material: THREE.Material): THREE.Mesh {
  const samples = road.samples;
  const n = samples.length;
  const segCount = road.closed ? n + 1 : n;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < segCount; i++) {
    const s = samples[i % n];
    const halfW = s.width * 0.5;
    const yLift = s.y + 0.06;
    const lx = s.x - s.nx * halfW;
    const lz = s.z - s.nz * halfW;
    const rx = s.x + s.nx * halfW;
    const rz = s.z + s.nz * halfW;
    const vCoord = i === segCount - 1 && road.closed ? road.totalLength / 18 : s.s / 18;

    positions.push(lx, yLift, lz, rx, yLift, rz);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, vCoord, 1, vCoord);

    if (i < segCount - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * A shallow, textured gravel shoulder alongside the asphalt ribbon.
 * Kept as one mesh per road to preserve low draw-call counts on mobile.
 */
function buildRoadShoulderRibbon(road: RoadDef, material: THREE.Material): THREE.Mesh {
  const samples = road.samples;
  const count = road.closed ? samples.length + 1 : samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const shoulderWidth = 2.35;

  for (let i = 0; i < count; i++) {
    const sample = samples[i % samples.length];
    const inner = sample.width * 0.5 + 0.08;
    const outer = inner + shoulderWidth;
    const y = sample.y + 0.025;
    for (const side of [-1, 1]) {
      const offset = inner;
      positions.push(
        sample.x + sample.nx * offset * side,
        y,
        sample.z + sample.nz * offset * side
      );
      positions.push(
        sample.x + sample.nx * outer * side,
        y - 0.035,
        sample.z + sample.nz * outer * side
      );
      const v = sample.s / 13;
      uvs.push(0, v, 1, v);
    }
    if (i < count - 1) {
      const base = i * 4;
      indices.push(base, base + 1, base + 4, base + 1, base + 5, base + 4);
      indices.push(base + 2, base + 6, base + 3, base + 3, base + 6, base + 7);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('uv2', geometry.getAttribute('uv').clone());
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

export class WorldStreaming {
  public readonly group = new THREE.Group();
  public readonly roadMaterials: THREE.MeshStandardMaterial[] = [];
  public readonly lampMaterials: THREE.MeshStandardMaterial[] = [];
  public readonly neonMaterials: THREE.MeshStandardMaterial[] = [];
  public readonly checkpointGroup = new THREE.Group();

  private waterMesh: THREE.Mesh;
  private checkpointRingMat: THREE.MeshBasicMaterial;
  private activeCheckpoints: THREE.Mesh[] = [];

  constructor(worldMap: WorldMap) {
    // 1. Multi-material PBR terrain. Triangle batches are split by sampled
    // biome so grass, alpine rock, gravel shoulders and shoreline use real maps.
    const terrainSize = WORLD_HALF_SIZE * 2;
    const segs = 256;
    const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
    terrainGeo.rotateX(-Math.PI * 0.5);
    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const uv = new Float32Array(posAttr.count * 2);
    const colors = new Float32Array(posAttr.count * 3);
    const color = new THREE.Color();
    const terrainKinds: number[] = new Array(posAttr.count).fill(0);

    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const sample = worldMap.sampleHeight(x, z);
      const nearest = worldMap.roadNetwork.findNearestRoad(x, z, 118);
      let terrainY = sample.height - 0.04;
      if (nearest) {
        const roadHalf = nearest.road.width * 0.5;
        const lateral = Math.abs(nearest.signedLateral);
        if (lateral <= roadHalf + 16) {
          const edgeFade = THREE.MathUtils.smoothstep(lateral, roadHalf + 3, roadHalf + 16);
          const roadBed = nearest.sample.y - 0.62;
          terrainY = THREE.MathUtils.lerp(roadBed, sample.height - 0.04, edgeFade);
        }
      }
      posAttr.setY(i, terrainY);
      uv[i * 2] = x / 13;
      uv[i * 2 + 1] = z / 13;

      const nearRoad = nearest && Math.abs(nearest.signedLateral) < nearest.road.width * 0.5 + 13;
      const kind = sample.height < WATER_LEVEL + 1.0 ? 2
        : sample.height > 62 ? 1
        : nearRoad || sample.surface === 'gravel' ? 2 : 0;
      terrainKinds[i] = kind;
      if (kind === 2) color.setHex(sample.height < WATER_LEVEL + 1.0 ? 0xc0a77f : 0x898477);
      else if (kind === 1) color.setHex(0x8b9695);
      else if (sample.height > 32) color.setHex(0x78906c);
      else color.setHex(0x9bb27b);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }

    terrainGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    terrainGeo.setAttribute('uv2', new THREE.BufferAttribute(uv.slice(), 2));
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();

    const terrainMaterials = [
      applyPBRMaps(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0 }), 'grass', { normalScale: 0.72, aoIntensity: 0.82 }),
      applyPBRMaps(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.015 }), 'rock', { normalScale: 0.82, aoIntensity: 0.88 }),
      applyPBRMaps(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.99, metalness: 0.0 }), 'gravel', { normalScale: 0.92, aoIntensity: 0.9 })
    ];

    const sourceIndex = terrainGeo.getIndex();
    if (sourceIndex) {
      const batches: number[][] = [[], [], []];
      for (let i = 0; i < sourceIndex.count; i += 3) {
        const a = sourceIndex.getX(i);
        const b = sourceIndex.getX(i + 1);
        const c = sourceIndex.getX(i + 2);
        const cx = (posAttr.getX(a) + posAttr.getX(b) + posAttr.getX(c)) / 3;
        const cz = (posAttr.getZ(a) + posAttr.getZ(b) + posAttr.getZ(c)) / 3;
        const sample = worldMap.sampleHeight(cx, cz);
        const nearest = worldMap.roadNetwork.findNearestRoad(cx, cz, 118);
        const nearRoad = nearest && Math.abs(nearest.signedLateral) < nearest.road.width * 0.5 + 13;
        const kind = sample.height < WATER_LEVEL + 1.0 ? 2
          : sample.height > 62 ? 1
          : nearRoad || sample.surface === 'gravel' ? 2 : 0;
        batches[kind].push(a, b, c);
      }
      const merged: number[] = [];
      terrainGeo.clearGroups();
      for (let materialIndex = 0; materialIndex < batches.length; materialIndex++) {
        const indices = batches[materialIndex];
        const start = merged.length;
        merged.push(...indices);
        if (indices.length) terrainGeo.addGroup(start, indices.length, materialIndex);
      }
      terrainGeo.setIndex(merged);
    }
    const terrain = new THREE.Mesh(terrainGeo, terrainMaterials);
    terrain.receiveShadow = true;
    this.group.add(terrain);

    // 2. Surrounding ocean / bay plane
    const waterGeo = new THREE.PlaneGeometry(terrainSize * 1.9, terrainSize * 1.9);
    waterGeo.rotateX(-Math.PI * 0.5);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x164a6e,
      roughness: 0.14,
      metalness: 0.65,
      transparent: true,
      opacity: 0.88
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.y = WATER_LEVEL;
    this.group.add(this.waterMesh);

    // 3. Roads with textured PBR surfaces
    const asphaltMat = applyPBRMaps(new THREE.MeshStandardMaterial({
      map: makeAsphaltTexture(false, false),
      roughness: 0.72,
      metalness: 0.12
    }), 'asphalt', { albedo: false, normalScale: 0.68 });
    const circuitMat = applyPBRMaps(new THREE.MeshStandardMaterial({
      map: makeAsphaltTexture(true, false),
      roughness: 0.58,
      metalness: 0.16
    }), 'circuit-asphalt', { albedo: false, normalScale: 0.55 });
    const gravelMat = applyPBRMaps(new THREE.MeshStandardMaterial({
      map: makeAsphaltTexture(false, true),
      roughness: 0.96,
      metalness: 0.02
    }), 'gravel', { albedo: false, normalScale: 0.92 });
    this.roadMaterials.push(asphaltMat, circuitMat);

    const shoulderMat = applyPBRMaps(new THREE.MeshStandardMaterial({
      map: makeAsphaltTexture(false, true),
      color: 0x77736b,
      roughness: 0.98,
      metalness: 0.01
    }), 'gravel', { albedo: false, normalScale: 0.82 });
    const reflectorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x5a4c2a,
      emissiveIntensity: 0.34,
      roughness: 0.32,
      metalness: 0.12,
      vertexColors: true
    });

    const railMat = applyPBRMaps(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.28, roughness: 0.62 }), 'steel', { normalScale: 0.34 });
    const tunnelMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.88, side: THREE.DoubleSide }), 'concrete', { normalScale: 0.52 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffd27d,
      emissiveIntensity: 0.3
    });
    this.lampMaterials.push(lampMat);

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, metalness: 0.7, roughness: 0.4 });
    const railPositions: THREE.Matrix4[] = [];
    const polePositions: THREE.Matrix4[] = [];
    const bulbPositions: THREE.Matrix4[] = [];
    const reflectorPositions: THREE.Matrix4[] = [];
    const reflectorColors: THREE.Color[] = [];
    const dummy = new THREE.Object3D();

    for (const road of worldMap.roadNetwork.roads) {
      const mat = road.surface === 'circuit' ? circuitMat : road.surface === 'gravel' ? gravelMat : asphaltMat;
      this.group.add(buildRoadRibbon(road, mat));
      // A visible shoulder gives every road a readable edge and softens the
      // transition from the road ribbon into the terrain without adding physics walls.
      if (road.surface !== 'gravel') {
        this.group.add(buildRoadShoulderRibbon(road, shoulderMat));
      }

      // Guardrails, streetlamps, tunnel arches & bridge pillars
      for (let i = 0; i < road.samples.length; i++) {
        const s = road.samples[i];
        const yaw = Math.atan2(s.tx, s.tz);
        const halfW = s.width * 0.5 + 0.35;

        // Low retroreflective delineators make road edges legible at night and
        // in rain. Instancing keeps the added geometry inexpensive on phones.
        if (i % 5 === 0) {
          for (const side of [-1, 1]) {
            dummy.position.set(
              s.x + s.nx * (halfW + 0.95) * side,
              s.y + 0.42,
              s.z + s.nz * (halfW + 0.95) * side
            );
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(0.16, 0.84, 0.16);
            dummy.updateMatrix();
            reflectorPositions.push(dummy.matrix.clone());
            reflectorColors.push(side < 0 ? new THREE.Color(0xf5e6bf) : new THREE.Color(0xffc15c));
          }
        }

        if (road.guardrails && (road.closed || i < road.samples.length - 1)) {
          const next = road.samples[(i + 1) % road.samples.length];
          const dx = next.x - s.x;
          const dz = next.z - s.z;
          const segmentLength = Math.hypot(dx, dz) + 0.55;
          const segmentYaw = Math.atan2(dx, dz);
          for (const side of [-1, 1]) {
            dummy.position.set(
              (s.x + next.x) * 0.5 + (s.nx + next.nx) * halfW * 0.5 * side,
              (s.y + next.y) * 0.5 + 0.72,
              (s.z + next.z) * 0.5 + (s.nz + next.nz) * halfW * 0.5 * side
            );
            dummy.rotation.set(0, segmentYaw, 0);
            dummy.scale.set(0.34, 1.12, segmentLength);
            dummy.updateMatrix();
            railPositions.push(dummy.matrix.clone());
          }
        }

        if (s.isTunnel && i % 3 === 0) {
          const arch = new THREE.Mesh(
            new THREE.CylinderGeometry(halfW + 1.2, halfW + 1.2, 16, 12, 1, true, 0, Math.PI),
            tunnelMat
          );
          arch.position.set(s.x, s.y, s.z);
          arch.rotation.set(Math.PI * 0.5, 0, -yaw);
          this.group.add(arch);
        }

        if (i % 5 === 0 && road.surface !== 'gravel') {
          const side = i % 10 === 0 ? 1 : -1;
          dummy.position.set(s.x + s.nx * (halfW + 0.7) * side, s.y + 3.6, s.z + s.nz * (halfW + 0.7) * side);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(0.18, 7.2, 0.18);
          dummy.updateMatrix();
          polePositions.push(dummy.matrix.clone());

          dummy.position.set(s.x + s.nx * (halfW - 0.5) * side, s.y + 7.1, s.z + s.nz * (halfW - 0.5) * side);
          dummy.scale.set(1.2, 0.18, 0.45);
          dummy.updateMatrix();
          bulbPositions.push(dummy.matrix.clone());
        }
      }
    }

    // GPU Instanced guardrails and streetlamps for strong frame rate
    if (railPositions.length > 0) {
      const railInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), railMat, railPositions.length);
      const racingRed = new THREE.Color(0xd92f3a);
      const racingWhite = new THREE.Color(0xf1f2f4);
      railPositions.forEach((m, i) => {
        railInst.setMatrixAt(i, m);
        // Alternating FIA-style red/white impact blocks instead of generic silver walls.
        railInst.setColorAt(i, i % 2 === 0 ? racingRed : racingWhite);
      });
      railInst.instanceMatrix.needsUpdate = true;
      if (railInst.instanceColor) railInst.instanceColor.needsUpdate = true;
      railInst.receiveShadow = true;
      this.group.add(railInst);
    }
    if (reflectorPositions.length > 0) {
      const reflectorInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        reflectorMat,
        reflectorPositions.length
      );
      reflectorPositions.forEach((matrix, index) => {
        reflectorInst.setMatrixAt(index, matrix);
        reflectorInst.setColorAt(index, reflectorColors[index]);
      });
      reflectorInst.instanceMatrix.needsUpdate = true;
      if (reflectorInst.instanceColor) reflectorInst.instanceColor.needsUpdate = true;
      reflectorInst.castShadow = false;
      reflectorInst.receiveShadow = true;
      this.group.add(reflectorInst);
    }

    if (polePositions.length > 0) {
      const poleInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), poleMat, polePositions.length);
      polePositions.forEach((m, i) => poleInst.setMatrixAt(i, m));
      this.group.add(poleInst);

      const bulbInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lampMat, bulbPositions.length);
      bulbPositions.forEach((m, i) => bulbInst.setMatrixAt(i, m));
      this.group.add(bulbInst);
    }

    // 4. Buildings (neon Tokyo towers, warehouses, traditional timber houses, garage HQ)
    const texCache = new Map<string, THREE.CanvasTexture>();
    const woodMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 }), 'wood', { normalScale: 0.64 });
    const roofTileMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x2c323b, roughness: 0.72 }), 'roof-tile', { normalScale: 0.7 });
    const warehouseMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.45, roughness: 0.55 }), 'concrete', { normalScale: 0.5 });
    const trimMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x20252b, metalness: 0.32, roughness: 0.62 }), 'steel', { normalScale: 0.3 });
    const carbonMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x171b20, metalness: 0.52, roughness: 0.3 }), 'carbon-fiber', { normalScale: 0.34 });
    const satinMetal = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x9ba6af, metalness: 0.86, roughness: 0.24 }), 'steel', { normalScale: 0.22 });

    for (const b of worldMap.buildings) {
      const seed = Math.abs(Math.floor(hash2D(Math.round(b.x * 3), Math.round(b.z * 5)) * 10000));
      const variation = (seed % 7);
      const building = new THREE.Group();
      building.position.set(b.x, b.y, b.z);
      building.rotation.y = (hash2D(seed, 31) - 0.5) * 0.24;

      const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, cast = true) => {
        if (geometry.getAttribute('uv') && !geometry.getAttribute('uv2')) geometry.setAttribute('uv2', geometry.getAttribute('uv').clone());
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        building.add(mesh);
        return mesh;
      };

      if (b.style === 'traditional') {
        const timber = applyPBRMaps(new THREE.MeshStandardMaterial({ color: variation % 2 ? 0x604333 : 0x75604a, roughness: 0.88 }), 'wood', { normalScale: 0.56 });
        const plaster = applyPBRMaps(new THREE.MeshStandardMaterial({ color: variation % 2 ? 0xe7ddc8 : 0xd6c9b2, roughness: 0.94 }), 'plaster', { normalScale: 0.32 });
        add(new THREE.BoxGeometry(b.w, b.h, b.d), plaster, 0, b.h * 0.5, 0);
        // Dark exposed timber frame and deep verandah.
        for (const side of [-1, 1]) {
          for (let x = -1; x <= 1; x++) {
            add(new THREE.BoxGeometry(0.16, b.h * 0.92, 0.18), timber, x * b.w * 0.34, b.h * 0.48, side * b.d * 0.505);
          }
          add(new THREE.BoxGeometry(b.w * 1.08, 0.18, 0.42), timber, 0, b.h * 0.34, side * b.d * 0.58);
          for (let floor = 1; floor <= 2; floor++) {
            add(new THREE.BoxGeometry(b.w * 0.13, 0.9, 0.035), trimMat, 0, b.h * (floor * 0.29), side * (b.d * 0.512));
          }
        }
        // Asymmetric gabled roof with overhanging eaves and ridge beam.
        const roofHalf = b.w * 0.62;
        const roofRise = 1.8 + variation * 0.18;
        for (const side of [-1, 1]) {
          const panel = add(new THREE.BoxGeometry(roofHalf * 1.45, 0.16, b.d * 1.22), roofTileMat, side * roofHalf * 0.36, b.h + roofRise * 0.5, 0);
          panel.rotation.z = side * -Math.atan2(roofRise, roofHalf);
          add(new THREE.BoxGeometry(b.w * 0.08, 0.22, b.d * 1.28), timber, 0, b.h + roofRise, 0);
        }
        // Stone foundation blocks.
        add(new THREE.BoxGeometry(b.w * 1.05, 0.42, b.d * 1.05), applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x68645b, roughness: 1 }), 'rock', { normalScale: 0.55 }), 0, 0.21, 0);
      } else if (b.style === 'warehouse') {
        add(new THREE.BoxGeometry(b.w, b.h, b.d), warehouseMat, 0, b.h * 0.5, 0);
        const ribMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x7b8790, metalness: 0.62, roughness: 0.46 }), 'steel', { normalScale: 0.24 });
        const ribCount = Math.max(6, Math.floor(b.w / 2.8));
        for (let i = 0; i <= ribCount; i++) {
          const x = -b.w * 0.48 + (b.w * 0.96 * i / ribCount);
          add(new THREE.BoxGeometry(0.055, b.h * 0.94, 0.06), ribMat, x, b.h * 0.5, b.d * 0.505);
        }
        // Saw-tooth roof modules and loading-bay frames create a distinct industrial silhouette.
        const modules = 2 + variation % 3;
        for (let i = 0; i < modules; i++) {
          const z = -b.d * 0.38 + i * (b.d * 0.76 / Math.max(1, modules - 1));
          const roof = add(new THREE.BoxGeometry(b.w * 1.08, 0.28, b.d / modules * 0.88), roofTileMat, 0, b.h + 0.24 + (i % 2) * 0.6, z);
          roof.rotation.z = (i % 2 ? 1 : -1) * 0.035;
          const doorMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x303943, metalness: 0.3, roughness: 0.7 }), 'steel', { normalScale: 0.24 });
          add(new THREE.BoxGeometry(b.w * (0.18 + (i % 2) * 0.04), b.h * 0.54, 0.12), doorMat, (i - (modules - 1) / 2) * b.w * 0.29, b.h * 0.28, -b.d * 0.508);
          add(new THREE.BoxGeometry(b.w * 0.23, 0.14, 0.18), satinMetal, (i - (modules - 1) / 2) * b.w * 0.29, b.h * 0.56, -b.d * 0.52);
        }
      } else if (b.style === 'garage') {
        const gMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x242830, metalness: 0.4, roughness: 0.4 }), 'steel', { normalScale: 0.28 });
        add(new THREE.BoxGeometry(b.w, b.h, b.d), gMat, 0, b.h * 0.5, 0);
        const shutterMat = applyPBRMaps(new THREE.MeshStandardMaterial({ color: 0x737d87, metalness: 0.58, roughness: 0.38 }), 'steel', { normalScale: 0.3 });
        add(new THREE.BoxGeometry(b.w * 0.62, b.h * 0.57, 0.18), shutterMat, 0, b.h * 0.31, -b.d * 0.51);
        for (let slat = 0; slat < 9; slat++) add(new THREE.BoxGeometry(b.w * 0.6, 0.035, 0.2), trimMat, 0, b.h * (0.06 + slat * 0.063), -b.d * 0.52);
        const signMat = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff3b30, emissiveIntensity: 1.8 });
        this.neonMaterials.push(signMat);
        add(new THREE.BoxGeometry(b.w * 0.78, 0.68, 0.3), signMat, 0, b.h - 1.0, -b.d * 0.52);
      } else {
        let winTex = texCache.get(b.accentColor);
        if (!winTex) {
          winTex = makeBuildingWindowTexture(b.accentColor);
          texCache.set(b.accentColor, winTex);
        }
        const bMat = new THREE.MeshStandardMaterial({
          map: winTex, emissiveMap: winTex, emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.26, roughness: 0.36, metalness: 0.45
        });
        // Tapered podium + offset upper volumes break the repeated cuboid skyline.
        const podiumH = b.h * (0.12 + (variation % 3) * 0.025);
        add(new THREE.BoxGeometry(b.w * 1.08, podiumH, b.d * 1.08), warehouseMat, 0, podiumH * 0.5, 0);
        const towerW = b.w * (0.78 + (variation % 3) * 0.055);
        const towerD = b.d * (0.78 + ((variation + 1) % 3) * 0.055);
        const tower = add(new THREE.BoxGeometry(towerW, b.h - podiumH, towerD), bMat, (variation % 2 ? -1 : 1) * b.w * 0.045, podiumH + (b.h - podiumH) * 0.5, 0);
        tower.rotation.y = (variation - 3) * 0.018;
        // Recessed balcony bands, corner fins, floor slabs and rooftop machinery.
        const floors = Math.max(4, Math.floor(b.h / 4.2));
        for (let floor = 1; floor <= floors; floor++) {
          const y = podiumH + (b.h - podiumH) * floor / (floors + 1);
          if ((floor + variation) % 3 !== 0) {
            for (const side of [-1, 1]) {
              const balcony = add(new THREE.BoxGeometry(towerW * 0.92, 0.11, 0.62), satinMetal, 0, y, side * towerD * 0.5);
              balcony.position.z += side * 0.12;
            }
          }
        }
        const finCount = 2 + variation % 4;
        for (let fin = 0; fin < finCount; fin++) {
          const x = -towerW * 0.44 + fin * towerW * 0.88 / Math.max(1, finCount - 1);
          add(new THREE.BoxGeometry(0.16, b.h * 0.88, 0.22), carbonMat, x, b.h * 0.56, towerD * 0.51);
        }
        const crownMat = new THREE.MeshStandardMaterial({ color: b.accentColor, emissive: b.accentColor, emissiveIntensity: 1.15 });
        this.neonMaterials.push(crownMat);
        add(new THREE.BoxGeometry(towerW * (0.55 + variation * 0.035), 0.5 + variation * 0.08, towerD * 0.55), crownMat, 0, b.h + 0.22, 0);
        const roofUnit = add(new THREE.BoxGeometry(towerW * 0.28, 0.7, towerD * 0.24), warehouseMat, towerW * 0.2, b.h + 0.55, -towerD * 0.12);
        roofUnit.rotation.y = variation * 0.12;
      }
      this.group.add(building);
    }

    // 5. Japanese vermilion Torii gates marking the Shrine Forest Trail entrance
    const toriiMat = new THREE.MeshStandardMaterial({ color: 0xc92a2a, roughness: 0.45 });
    for (const spot of [
      { x: -330, z: 162, yaw: 1.35 },
      { x: -495, z: 260, yaw: 0.4 },
      { x: -240, z: -310, yaw: 0.85 }
    ]) {
      const y = worldMap.sampleHeight(spot.x, spot.z).height;
      const torii = new THREE.Group();
      const postGeo = new THREE.CylinderGeometry(0.45, 0.55, 10, 10);
      const leftPost = new THREE.Mesh(postGeo, toriiMat);
      leftPost.position.set(-4.5, 5, 0);
      const rightPost = leftPost.clone();
      rightPost.position.x = 4.5;
      const topBeam = new THREE.Mesh(new THREE.BoxGeometry(14.5, 1.0, 1.1), toriiMat);
      topBeam.position.set(0, 9.8, 0);
      const lowerBeam = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.65, 0.7), toriiMat);
      lowerBeam.position.set(0, 7.6, 0);
      torii.add(leftPost, rightPost, topBeam, lowerBeam);
      torii.position.set(spot.x, y, spot.z);
      torii.rotation.y = spot.yaw;
      this.group.add(torii);
    }

    // 6. GPU Instanced cedar & sakura cherry-blossom trees across hills and avenues
    const trunkMats: THREE.Matrix4[] = [];
    const cedarMats: THREE.Matrix4[] = [];
    const sakuraMats: THREE.Matrix4[] = [];

    for (let i = 0; i < 650; i++) {
      const rx = (hash2D(i, 1) - 0.5) * 1850;
      const rz = (hash2D(i, 2) - 0.5) * 1850;
      const sample = worldMap.sampleHeight(rx, rz);
      if (sample.height < WATER_LEVEL + 1.5) continue;
      if (sample.surface !== 'grass') continue;
      if (worldMap.roadNetwork.findNearestRoad(rx, rz, 18)) continue;
      if (Math.hypot(rx - 10, rz - 165) < 42) continue;

      const s = 0.75 + hash2D(i, 3) * 1.15;
      dummy.position.set(rx, sample.height + 2.4 * s, rz);
      dummy.rotation.set(0, hash2D(i, 4) * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunkMats.push(dummy.matrix.clone());

      const isSakura = hash2D(i, 5) > 0.72;
      dummy.position.set(rx, sample.height + (isSakura ? 5.8 : 6.4) * s, rz);
      dummy.updateMatrix();
      if (isSakura) sakuraMats.push(dummy.matrix.clone());
      else cedarMats.push(dummy.matrix.clone());
    }

    if (trunkMats.length > 0) {
      const trunkInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.32, 0.48, 5, 6),
        new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.95 }),
        trunkMats.length
      );
      trunkMats.forEach((m, i) => trunkInst.setMatrixAt(i, m));
      this.group.add(trunkInst);
    }
    if (cedarMats.length > 0) {
      const cedarInst = new THREE.InstancedMesh(
        new THREE.ConeGeometry(2.8, 7.6, 7),
        new THREE.MeshStandardMaterial({ color: 0x204728, roughness: 0.9 }),
        cedarMats.length
      );
      cedarMats.forEach((m, i) => cedarInst.setMatrixAt(i, m));
      this.group.add(cedarInst);
    }
    if (sakuraMats.length > 0) {
      const sakuraInst = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(3.1, 1),
        new THREE.MeshStandardMaterial({ color: 0xf4a8bc, roughness: 0.78 }),
        sakuraMats.length
      );
      sakuraMats.forEach((m, i) => sakuraInst.setMatrixAt(i, m));
      this.group.add(sakuraInst);
    }

    // 7. Landmark beacon rings (Garage, Showroom, Workshop, Circuit, Overlook)
    for (const lm of worldMap.landmarks) {
      const colorHex =
        lm.kind === 'garage' ? 0xff3b30 :
        lm.kind === 'dealership' ? 0x08d9d6 :
        lm.kind === 'circuit' ? 0xffb703 : 0x64dfdf;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(4.2, 5.2, 32),
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
      );
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.set(lm.x, lm.y + 0.14, lm.z);
      this.group.add(ring);
    }

    // 8. Dynamic race checkpoint marker group
    this.checkpointRingMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65
    });
    this.group.add(this.checkpointGroup);
  }

  public updateEnvironment(wetness: number, nightFactor: number): void {
    // Wet roads become glossy & reflective in rain
    for (const mat of this.roadMaterials) {
      mat.roughness = 0.72 - wetness * 0.56;
      mat.metalness = 0.12 + wetness * 0.28;
    }

    // Streetlamps & neon city signage brighten dynamically at night
    for (const lm of this.lampMaterials) {
      lm.emissiveIntensity = 0.15 + nightFactor * 2.8;
    }
    for (const nm of this.neonMaterials) {
      nm.emissiveIntensity = 0.65 + nightFactor * 2.4;
    }
  }

  public showRaceCheckpoints(race: RaceDefinition | null, activeIndex: number): void {
    while (this.checkpointGroup.children.length > 0) {
      this.checkpointGroup.remove(this.checkpointGroup.children[0]);
    }
    this.activeCheckpoints = [];
    if (!race) return;

    const cp = race.checkpoints[activeIndex % race.checkpoints.length];
    if (!cp) return;

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(cp.radius * 0.78, 0.36, 10, 32, Math.PI),
      this.checkpointRingMat
    );
    ring.position.set(cp.x, cp.y + 0.1, cp.z);
    ring.rotation.y = cp.headingRad;
    this.checkpointGroup.add(ring);

    const floorRing = new THREE.Mesh(
      new THREE.RingGeometry(cp.radius * 0.72, cp.radius * 0.92, 32),
      this.checkpointRingMat
    );
    floorRing.rotation.x = -Math.PI * 0.5;
    floorRing.position.set(cp.x, cp.y + 0.16, cp.z);
    this.checkpointGroup.add(floorRing);

    this.activeCheckpoints.push(ring, floorRing);
  }
}
