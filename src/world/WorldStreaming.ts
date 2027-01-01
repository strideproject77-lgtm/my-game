import * as THREE from 'three';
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
    // 1. Seamless vertex-colored Japanese terrain heightfield
    const terrainSize = WORLD_HALF_SIZE * 2;
    const segs = 256;
    const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
    terrainGeo.rotateX(-Math.PI * 0.5);
    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const color = new THREE.Color();

    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const sample = worldMap.sampleHeight(x, z);
      // Slight offset underneath roads to eliminate Z-fighting
      const yOffset = sample.surface === 'asphalt' || sample.surface === 'circuit' || sample.surface === 'tunnel' ? -0.14 : -0.04;
      posAttr.setY(i, sample.height + yOffset);

      if (sample.height < WATER_LEVEL + 1.0) {
        color.setHex(0xb39f7e); // shoreline sand
      } else if (sample.height > 62) {
        color.setHex(0x4c5856); // alpine mountain slate
      } else if (sample.height > 32) {
        color.setHex(0x365239); // cedar forest slope
      } else {
        color.setHex(0x426138); // lush valley grass
      }
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.02
    });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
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
    const asphaltMat = new THREE.MeshStandardMaterial({
      map: makeAsphaltTexture(false, false),
      roughness: 0.78,
      metalness: 0.08
    });
    const circuitMat = new THREE.MeshStandardMaterial({
      map: makeAsphaltTexture(true, false),
      roughness: 0.66,
      metalness: 0.12
    });
    const gravelMat = new THREE.MeshStandardMaterial({
      map: makeAsphaltTexture(false, true),
      roughness: 0.96,
      metalness: 0.02
    });
    this.roadMaterials.push(asphaltMat, circuitMat);

    const railMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.28, roughness: 0.62 });
    const tunnelMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.88, side: THREE.DoubleSide });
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
    const dummy = new THREE.Object3D();

    for (const road of worldMap.roadNetwork.roads) {
      const mat = road.surface === 'circuit' ? circuitMat : road.surface === 'gravel' ? gravelMat : asphaltMat;
      this.group.add(buildRoadRibbon(road, mat));

      // Guardrails, streetlamps, tunnel arches & bridge pillars
      for (let i = 0; i < road.samples.length; i++) {
        const s = road.samples[i];
        const yaw = Math.atan2(s.tx, s.tz);
        const halfW = s.width * 0.5 + 0.35;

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
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
    const roofTileMat = new THREE.MeshStandardMaterial({ color: 0x2c323b, roughness: 0.72 });
    const warehouseMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.45, roughness: 0.55 });

    for (const b of worldMap.buildings) {
      if (b.style === 'traditional') {
        const house = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), woodMat);
        house.position.set(b.x, b.y + b.h * 0.5, b.z);
        house.castShadow = true;
        house.receiveShadow = true;
        this.group.add(house);

        const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.78, 3.8, 4), roofTileMat);
        roof.position.set(b.x, b.y + b.h + 1.8, b.z);
        roof.rotation.y = Math.PI * 0.25;
        this.group.add(roof);
      } else if (b.style === 'warehouse') {
        const wh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), warehouseMat);
        wh.position.set(b.x, b.y + b.h * 0.5, b.z);
        wh.castShadow = true;
        wh.receiveShadow = true;
        this.group.add(wh);
      } else if (b.style === 'garage') {
        const gMat = new THREE.MeshStandardMaterial({ color: 0x242830, metalness: 0.4, roughness: 0.4 });
        const gm = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), gMat);
        gm.position.set(b.x, b.y + b.h * 0.5, b.z);
        gm.castShadow = true;
        this.group.add(gm);

        const signMat = new THREE.MeshStandardMaterial({
          color: 0xff3b30,
          emissive: 0xff3b30,
          emissiveIntensity: 1.8
        });
        this.neonMaterials.push(signMat);
        const sign = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.85, 0.8, 0.4), signMat);
        sign.position.set(b.x, b.y + b.h - 1.0, b.z - b.d * 0.51);
        this.group.add(sign);
      } else {
        let winTex = texCache.get(b.accentColor);
        if (!winTex) {
          winTex = makeBuildingWindowTexture(b.accentColor);
          texCache.set(b.accentColor, winTex);
        }
        const bMat = new THREE.MeshStandardMaterial({
          map: winTex,
          emissiveMap: winTex,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.35,
          roughness: 0.36,
          metalness: 0.45
        });
        const tower = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), bMat);
        tower.position.set(b.x, b.y + b.h * 0.5, b.z);
        tower.castShadow = true;
        tower.receiveShadow = true;
        this.group.add(tower);

        // Glowing neon crown stripe
        const crownMat = new THREE.MeshStandardMaterial({
          color: b.accentColor,
          emissive: b.accentColor,
          emissiveIntensity: 1.6
        });
        this.neonMaterials.push(crownMat);
        const crown = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.5, 1.2, b.d + 0.5), crownMat);
        crown.position.set(b.x, b.y + b.h - 1.4, b.z);
        this.group.add(crown);
      }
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
      mat.roughness = 0.78 - wetness * 0.58;
      mat.metalness = 0.08 + wetness * 0.34;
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
