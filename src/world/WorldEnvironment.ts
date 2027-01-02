import * as THREE from 'three';
import { applyPBRMaps } from '../graphics/PBRMaterialLibrary.ts';
import { hash2D } from '../core/math.ts';
import { WorldMap } from './WorldMap.ts';
import type { BuildingCollider } from '../core/types.ts';
import { createRockGeometry } from './ProceduralGeometry.ts';
import { createCrownGeometry, createFoliageMaterial, createTrunkGeometry } from './Foliage.ts';

export interface WorldEnvironmentStats {
  rocks: number;
  shrubs: number;
  roadMarkers: number;
  directionSigns: number;
  conifers: number;
  broadleafTrees: number;
}

/**
 * Instanced, deterministic roadside dressing. The world is authored once, but
 * repeated props are submitted in a handful of GPU batches to keep mobile draw
 * calls bounded. All placements are derived from the map and road network.
 */
export class WorldEnvironment {
  public readonly group = new THREE.Group();
  public readonly stats: WorldEnvironmentStats = {
    rocks: 0, shrubs: 0, roadMarkers: 0, directionSigns: 0, conifers: 0, broadleafTrees: 0
  };

  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];

  constructor(world: WorldMap) {
    this.group.name = 'Kaze Horizon roadside environment';
    this.buildRockFields(world);
    this.buildTreeCanopy(world);
    this.buildUnderstory(world);
    this.buildRoadMarkers(world);
    this.buildDirectionSigns(world);
  }

  private material(color: number, roughness = 0.9, metalness = 0, surface: Parameters<typeof applyPBRMaps>[1] = 'rock'): THREE.MeshStandardMaterial {
    const mat = applyPBRMaps(new THREE.MeshStandardMaterial({ color, roughness, metalness }), surface, {
      normalScale: surface === 'grass' ? 0.42 : surface === 'steel' ? 0.24 : 0.58
    });
    this.ownedMaterials.push(mat);
    return mat;
  }

  private geometry<T extends THREE.BufferGeometry>(geo: T): T {
    this.ownedGeometries.push(geo);
    return geo;
  }

  private addInstances(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    matrices: THREE.Matrix4[],
    receiveShadow = true
  ): THREE.InstancedMesh | null {
    if (matrices.length === 0) return null;
    if (geometry.getAttribute('uv') && !geometry.getAttribute('uv2')) geometry.setAttribute('uv2', geometry.getAttribute('uv').clone());
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.receiveShadow = receiveShadow;
    mesh.castShadow = false;
    this.group.add(mesh);
    return mesh;
  }

  private makeTransform(
    dummy: THREE.Object3D,
    x: number, y: number, z: number,
    sx: number, sy: number, sz: number,
    yaw: number, tilt = 0
  ): THREE.Matrix4 {
    dummy.position.set(x, y, z);
    dummy.rotation.set(tilt, yaw, -tilt * 0.42);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  }

  private buildRockFields(world: WorldMap): void {
    const matrices: THREE.Matrix4[] = [];
    const colliders: BuildingCollider[] = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < (world.roadNetwork.area === 'highway' ? 160 : 420); i++) {
      const span = world.roadNetwork.area === 'highway' ? 1100 : 2050;
      const x = (hash2D(i, 71) - 0.5) * span;
      const z = (hash2D(i, 72) - 0.5) * span + (span === 1100 ? 260 : 0);
      const ground = world.sampleHeight(x, z);
      if (ground.height < -0.2) continue;
      if (world.roadNetwork.findNearestRoad(x, z, 24)) continue;
      if (world.roadNetwork.area === 'full' && Math.hypot(x - 10, z - 165) < 260) continue;
      if (world.getCollidersNear(x, z, 10).length) continue;
      const scale = 0.65 + hash2D(i, 73) * 2.4;
      matrices.push(this.makeTransform(
        dummy, x, ground.height + scale * 0.42, z,
        scale * (0.8 + hash2D(i, 74) * 0.7),
        scale * (0.55 + hash2D(i, 75) * 0.9),
        scale * (0.8 + hash2D(i, 76) * 0.7),
        hash2D(i, 77) * Math.PI * 2,
        (hash2D(i, 78) - 0.5) * 0.34
      ));
      const halfX = scale * (0.8 + hash2D(i, 74) * 0.7) * 0.92;
      const halfZ = scale * (0.8 + hash2D(i, 76) * 0.7) * 0.92;
      const rockHeight = scale * (0.55 + hash2D(i, 75) * 0.9);
      colliders.push({ minX: x-halfX, maxX: x+halfX, minY: ground.height, maxY: ground.height+rockHeight, minZ: z-halfZ, maxZ: z+halfZ, kind: 'wall' });
    }
    world.registerEnvironmentColliders(colliders);

    const rockGeo = this.geometry(createRockGeometry({ seed: 71, detail: 3, roughness: 0.29, overhang: 0.2 }));
    const rockMat = this.material(world.roadNetwork.area === 'highway' ? 0xd6d2c6 : 0x77766e, 0.98, 0.01, 'rock');
    this.addInstances(rockGeo, rockMat, matrices);
    this.stats.rocks = matrices.length;
  }

  private buildTreeCanopy(world: WorldMap): void {
    const conifers: THREE.Matrix4[] = [];
    const broadleaf: THREE.Matrix4[] = [];
    const cedar: THREE.Matrix4[] = [];
    const colliders: BuildingCollider[] = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < (world.roadNetwork.area === 'highway' ? 2300 : 3000); i++) {
      const span = world.roadNetwork.area === 'highway' ? 1100 : 2040;
      let x = (hash2D(i, 121) - 0.5) * span;
      let z = (hash2D(i, 122) - 0.5) * span + (span === 1100 ? 260 : 0);
      if (span === 1100 && i % 2 === 0) {
        // Half of the trees form a forest belt the driver passes closely.
        const samples = world.roadNetwork.roads[0].samples;
        const s = samples[Math.floor(hash2D(i, 129) * samples.length)];
        const offset = (17 + hash2D(i, 130) ** 1.6 * 70) * (hash2D(i, 131) > 0.5 ? 1 : -1);
        x = s.x + s.nx * offset;
        z = s.z + s.nz * offset;
      }
      const ground = world.sampleHeight(x, z);
      if (ground.surface !== 'grass' || ground.height < 2) continue;
      if (world.roadNetwork.findNearestRoad(x, z, world.roadNetwork.area === 'highway' ? 13 : 18)) continue;
      if (world.roadNetwork.area === 'full' && Math.hypot(x - 10, z - 165) < 245) continue;
      if (world.roadNetwork.area === 'full' && world.getCollidersNear(x, z, 12).length) continue;
      const height = 5.5 + hash2D(i, 123) * 11.5;
      const scale = height / 10;
      const yaw = hash2D(i, 124) * Math.PI * 2;
      const matrix = this.makeTransform(dummy, x, ground.height, z,
        scale * (0.84 + hash2D(i, 125) * 0.28),
        scale,
        scale * (0.84 + hash2D(i, 126) * 0.28),
        yaw,
        (hash2D(i, 127) - 0.5) * 0.08);
      const trunkRadius = 0.52 * scale;
      colliders.push({ minX: x-trunkRadius, maxX: x+trunkRadius, minY: ground.height, maxY: ground.height+5.8*scale, minZ: z-trunkRadius, maxZ: z+trunkRadius, kind: 'pillar' });
      const type = hash2D(i, 128);
      if (type < 0.42) conifers.push(matrix);
      else if (type < 0.68) cedar.push(matrix);
      else broadleaf.push(matrix);
    }
    world.registerEnvironmentColliders(colliders);
    const bark = this.material(0x5a4636, 0.95, 0, 'wood');
    const pineTrunk = this.geometry(createTrunkGeometry('pine'));
    const oakTrunk = this.geometry(createTrunkGeometry('oak'));
    this.addInstances(pineTrunk, bark, conifers);
    this.addInstances(oakTrunk, bark, [...cedar, ...broadleaf]);
    const crown = (form: 'pine' | 'oak' | 'sakura', seed: number, matrices: THREE.Matrix4[]) => {
      const material = createFoliageMaterial(form);
      this.ownedMaterials.push(material);
      const mesh = this.addInstances(this.geometry(createCrownGeometry(form, seed)), material, matrices);
      if (mesh) mesh.castShadow = true;
    };
    crown('pine', 41, conifers);
    crown('oak', 83, cedar);
    crown('oak', 127, broadleaf.filter((_, i) => i % 5 !== 0));
    crown('sakura', 151, broadleaf.filter((_, i) => i % 5 === 0));
    this.stats.conifers = conifers.length;
    this.stats.broadleafTrees = cedar.length + broadleaf.length;
  }

  private buildUnderstory(world: WorldMap): void {
    const matrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 2000; i++) {
      const span = world.roadNetwork.area === 'highway' ? 1100 : 2050;
      const x = (hash2D(i, 81) - 0.5) * span;
      const z = (hash2D(i, 82) - 0.5) * span + (span === 1100 ? 260 : 0);
      const ground = world.sampleHeight(x, z);
      if (ground.surface !== 'grass' || ground.height < 0) continue;
      if (world.roadNetwork.findNearestRoad(x, z, 13)) continue;
      if (world.roadNetwork.area === 'full' && Math.hypot(x - 10, z - 165) < 230) continue;
      if (world.roadNetwork.area === 'full' && world.getCollidersNear(x, z, 7).length) continue;
      const scale = 0.42 + hash2D(i, 83) * 0.9;
      matrices.push(this.makeTransform(
        dummy, x, ground.height + scale * 0.48, z,
        scale * (0.8 + hash2D(i, 84) * 0.7),
        scale * (0.65 + hash2D(i, 85) * 0.8),
        scale * (0.8 + hash2D(i, 86) * 0.7),
        hash2D(i, 87) * Math.PI * 2
      ));
    }
    const shrubMat = createFoliageMaterial('bush');
    this.ownedMaterials.push(shrubMat);
    this.addInstances(this.geometry(createCrownGeometry('bush', 7)), shrubMat, matrices);
    // The highway area draws its grass with the moving GrassField instead.
    if (world.roadNetwork.area === 'full') this.buildGrassTufts(world);
    this.stats.shrubs = matrices.length;
  }

  /** Dense grass along the road edges, where the camera actually sees it. */
  private buildGrassTufts(world: WorldMap): void {
    const matrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    let n = 0;
    for (const road of world.roadNetwork.roads) {
      if (road.surface === 'tunnel' || road.surface === 'circuit') continue;
      for (const s of road.samples) {
        for (let k = 0; k < 4; k++, n++) {
          const side = k % 2 ? 1 : -1;
          const offset = (road.width * 0.5 + 3.2 + hash2D(n, 201) * 11) * side;
          const x = s.x + s.nx * offset + (hash2D(n, 202) - 0.5) * 4;
          const z = s.z + s.nz * offset + (hash2D(n, 203) - 0.5) * 4;
          const ground = world.sampleHeight(x, z);
          if (ground.surface !== 'grass' || Math.abs(ground.height - s.y) > 3) continue;
          if (world.roadNetwork.findNearestRoad(x, z, 2.8)) continue;
          const scale = 0.45 + hash2D(n, 204) * 0.5;
          matrices.push(this.makeTransform(dummy, x, ground.height - 0.08, z, scale, scale, scale, hash2D(n, 205) * Math.PI * 2));
        }
      }
    }
    const material = createFoliageMaterial('tuft');
    this.ownedMaterials.push(material);
    this.addInstances(this.geometry(createCrownGeometry('tuft', 19)), material, matrices);
  }

  private buildRoadMarkers(world: WorldMap): void {
    const posts: THREE.Matrix4[] = [];
    const reflectors: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const postGeo = this.geometry(new THREE.CylinderGeometry(0.075, 0.11, 0.95, 6));
    const reflectorGeo = this.geometry(new THREE.BoxGeometry(0.22, 0.12, 0.07));
    const postMat = this.material(0xd7d9d5, 0.72, 0.12, 'steel');
    const reflectorMat = this.material(0xffc85a, 0.4, 0.08, 'steel');

    for (const road of world.roadNetwork.roads) {
      if (road.surface === 'gravel' || road.surface === 'tunnel') continue;
      const stride = road.id === 'kaze-circuit' ? 10 : 13;
      for (let i = 4; i < road.samples.length; i += stride) {
        const s = road.samples[i];
        const side = (Math.floor(i / stride) % 2 === 0) ? 1 : -1;
        const offset = road.width * 0.5 + 1.9;
        const x = s.x + s.nx * offset * side;
        const z = s.z + s.nz * offset * side;
        const ground = world.sampleHeight(x, z);
        if (Math.abs(ground.height - s.y) > 8) continue;
        posts.push(this.makeTransform(dummy, x, ground.height + 0.48, z, 1, 1, 1, Math.atan2(s.tx, s.tz)));
        reflectors.push(this.makeTransform(dummy, x, ground.height + 0.77, z, 1, 1, 1, Math.atan2(s.tx, s.tz)));
      }
    }
    this.addInstances(postGeo, postMat, posts, false);
    this.addInstances(reflectorGeo, reflectorMat, reflectors, false);
    this.stats.roadMarkers = posts.length;
  }

  private buildDirectionSigns(world: WorldMap): void {
    const signMat = this.material(0x173c4b, 0.58, 0.12, 'steel');
    const edgeMat = this.material(0xe8edf0, 0.5, 0.08, 'steel');
    const poleMat = this.material(0x444b52, 0.64, 0.55, 'steel');
    const signGeo = this.geometry(new THREE.BoxGeometry(3.8, 1.05, 0.16));
    const edgeGeo = this.geometry(new THREE.BoxGeometry(3.92, 1.17, 0.1));
    const poleGeo = this.geometry(new THREE.CylinderGeometry(0.075, 0.09, 3.1, 7));
    const arrowGeo = this.geometry(new THREE.ConeGeometry(0.24, 0.62, 3));
    const arrowMat = this.material(0xffd36a, 0.5, 0.05);
    const signRoads = ['coastal-loop', 'touge-pass', 'forest-trail', 'east-coast-run', 'south-valley-rally'];
    const dummy = new THREE.Object3D();
    let placed = 0;

    for (const id of signRoads) {
      const road = world.roadNetwork.getRoad(id);
      if (!road) continue;
      for (let i = 18; i < road.samples.length; i += Math.max(32, Math.floor(road.samples.length / 4))) {
        const s = road.samples[i];
        const side = i % 2 === 0 ? 1 : -1;
        const yaw = Math.atan2(s.tx, s.tz);
        const x = s.x + s.nx * (road.width * 0.5 + 5.2) * side;
        const z = s.z + s.nz * (road.width * 0.5 + 5.2) * side;
        const ground = world.sampleHeight(x, z);
        if (Math.abs(ground.height - s.y) > 10) continue;
        const sign = new THREE.Group();
        sign.position.set(x, ground.height, z);
        sign.rotation.y = yaw + (side < 0 ? Math.PI : 0);
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.y = 1.55;
        const edge = new THREE.Mesh(edgeGeo, edgeMat);
        edge.position.set(0, 2.55, 0);
        const panel = new THREE.Mesh(signGeo, signMat);
        panel.position.set(0, 2.55, 0.08);
        const arrow = new THREE.Mesh(arrowGeo, arrowMat);
        arrow.position.set(1.2, 2.55, 0.2);
        arrow.rotation.z = -Math.PI * 0.5;
        sign.add(pole, edge, panel, arrow);
        this.group.add(sign);
        placed++;
      }
    }
    this.stats.directionSigns = placed;
  }

  public dispose(): void {
    this.group.clear();
    for (const material of this.ownedMaterials) material.dispose();
    for (const geometry of this.ownedGeometries) geometry.dispose();
    this.ownedMaterials.length = 0;
    this.ownedGeometries.length = 0;
  }
}
