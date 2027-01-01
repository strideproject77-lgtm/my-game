import * as THREE from 'three';
import { applyPBRMaps } from '../graphics/PBRMaterialLibrary.ts';
import { hash2D } from '../core/math.ts';
import { WorldMap } from './WorldMap.ts';

export interface WorldEnvironmentStats {
  rocks: number;
  shrubs: number;
  roadMarkers: number;
  directionSigns: number;
}

/**
 * Instanced, deterministic roadside dressing. The world is authored once, but
 * repeated props are submitted in a handful of GPU batches to keep mobile draw
 * calls bounded. All placements are derived from the map and road network.
 */
export class WorldEnvironment {
  public readonly group = new THREE.Group();
  public readonly stats: WorldEnvironmentStats = {
    rocks: 0, shrubs: 0, roadMarkers: 0, directionSigns: 0
  };

  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];

  constructor(world: WorldMap) {
    this.group.name = 'Kaze Horizon roadside environment';
    this.buildRockFields(world);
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
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 420; i++) {
      const x = (hash2D(i, 71) - 0.5) * 2050;
      const z = (hash2D(i, 72) - 0.5) * 2050;
      const ground = world.sampleHeight(x, z);
      if (ground.height < -0.2) continue;
      if (world.roadNetwork.findNearestRoad(x, z, 24)) continue;
      if (Math.hypot(x - 10, z - 165) < 260) continue;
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
    }

    const rockGeo = this.geometry(new THREE.IcosahedronGeometry(1, 1));
    const rockMat = this.material(0x77766e, 0.98, 0.01, 'rock');
    this.addInstances(rockGeo, rockMat, matrices);
    this.stats.rocks = matrices.length;
  }

  private buildUnderstory(world: WorldMap): void {
    const matrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 760; i++) {
      const x = (hash2D(i, 81) - 0.5) * 2050;
      const z = (hash2D(i, 82) - 0.5) * 2050;
      const ground = world.sampleHeight(x, z);
      if (ground.surface !== 'grass' || ground.height < 0) continue;
      if (world.roadNetwork.findNearestRoad(x, z, 13)) continue;
      if (Math.hypot(x - 10, z - 165) < 230) continue;
      if (world.getCollidersNear(x, z, 7).length) continue;
      const scale = 0.42 + hash2D(i, 83) * 0.9;
      matrices.push(this.makeTransform(
        dummy, x, ground.height + scale * 0.48, z,
        scale * (0.8 + hash2D(i, 84) * 0.7),
        scale * (0.65 + hash2D(i, 85) * 0.8),
        scale * (0.8 + hash2D(i, 86) * 0.7),
        hash2D(i, 87) * Math.PI * 2
      ));
    }
    const shrubGeo = this.geometry(new THREE.DodecahedronGeometry(1, 0));
    const shrubMat = this.material(0x355b32, 1, 0, 'grass');
    this.addInstances(shrubGeo, shrubMat, matrices);
    this.stats.shrubs = matrices.length;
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
