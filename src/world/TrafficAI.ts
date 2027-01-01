import * as THREE from 'three';
import { attachTrafficModel } from '../vehicles/CarModel.ts';
import type { Vec3 } from '../core/types.ts';
import { RoadDef, RoadNetwork } from './RoadNetwork.ts';

interface TrafficCar {
  mesh: THREE.Group; road: RoadDef; t: number; direction: 1 | -1; laneOffset: number;
  baseSpeedMs: number; currentSpeedMs: number; position: Vec3; yaw: number; routeSeed: number;
}
export interface TrafficSnapshot {
  roadId: string; t: number; direction: 1 | -1; laneOffset: number; speedMs: number; position: Vec3;
}
const TRAFFIC_COLORS = [0xe8edf2, 0x263238, 0x455a64, 0x9e2a2b, 0x1e6091, 0xd4a373, 0x6c757d, 0xf2cc8f];

function createTrafficCarMesh(colorHex: number): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, metalness: 0.55, roughness: 0.32 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x101824, roughness: 0.15, metalness: 0.4 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.72, 4.35), bodyMat);
  body.position.y = 0.68; body.castShadow = true; g.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.62, 2.2), glassMat);
  cabin.position.set(0, 1.28, -0.18); g.add(cabin);
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12); wheelGeo.rotateZ(Math.PI * 0.5);
  for (const [wx, wz] of [[-0.84, 1.32], [0.84, 1.32], [-0.84, -1.32], [0.84, -1.32]]) {
    const wheel = new THREE.Mesh(wheelGeo, tireMat); wheel.position.set(wx, 0.32, wz); g.add(wheel);
  }
  const headlightMat = new THREE.MeshStandardMaterial({ color: 0xfff5d6, emissive: 0xfff5d6, emissiveIntensity: 1.5 });
  const tailLightMat = new THREE.MeshStandardMaterial({ color: 0xd90429, emissive: 0xff1e2d, emissiveIntensity: 1.4 });
  const headlights = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.12, 0.08), headlightMat);
  headlights.position.set(0, 0.74, 2.18); g.add(headlights);
  const tailLights = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.08), tailLightMat);
  tailLights.position.set(0, 0.74, -2.18); g.add(tailLights);
  attachTrafficModel(g, colorHex);
  return g;
}

interface RoadExit { road: RoadDef; t: number; direction: 1 | -1; distance: number; }
export class TrafficAI {
  public readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private roadNetwork: RoadNetwork;
  private readonly roads: RoadDef[];

  constructor(roadNetwork: RoadNetwork, count = 26) {
    this.roadNetwork = roadNetwork;
    this.roads = roadNetwork.roads;
    const activeRoads = this.roads.filter(road => road.surface !== 'circuit' && road.totalLength > 180);
    for (let i = 0; i < count; i++) {
      const road = activeRoads[i % activeRoads.length];
      const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const laneOffset = direction === 1 ? -road.width * 0.24 : road.width * 0.24;
      const t = (i / count + (i % 3) * 0.07) % 1;
      const mesh = createTrafficCarMesh(TRAFFIC_COLORS[i % TRAFFIC_COLORS.length]);
      this.group.add(mesh);
      const car: TrafficCar = {
        mesh, road, t, direction, laneOffset, routeSeed: i,
        baseSpeedMs: road.surface === 'gravel' ? 10 + (i % 3) * 2 : road.id === 'coastal-loop' ? 24 + (i % 4) * 3 : 13 + (i % 4) * 2,
        currentSpeedMs: 14, position: { x: 0, y: 2, z: 0 }, yaw: 0
      };
      this.cars.push(car);
      this.placeCar(car);
    }
  }

  public setEnabled(enabled: boolean): void { this.group.visible = enabled; }

  public getSnapshot(): TrafficSnapshot[] {
    return this.cars.map(car => ({
      roadId: car.road.id, t: car.t, direction: car.direction, laneOffset: car.laneOffset,
      speedMs: car.currentSpeedMs, position: { ...car.position }
    }));
  }

  private placeCar(car: TrafficCar): void {
    const sample = this.roadNetwork.sampleRoadAtT(car.road, car.t);
    const position = this.roadNetwork.getPointInLane(sample, car.laneOffset);
    car.position = position;
    const heading = this.roadNetwork.getHeadingFromSample(sample);
    car.yaw = car.direction === 1 ? heading : heading + Math.PI;
    car.mesh.position.set(position.x, position.y + 0.06, position.z);
    car.mesh.rotation.set(0, car.yaw, 0);
  }

  private distanceAhead(fromT: number, toT: number, direction: 1 | -1, road: RoadDef): number {
    const distance = (toT - fromT) * road.totalLength * direction;
    if (road.closed) return ((distance % road.totalLength) + road.totalLength) % road.totalLength;
    return distance;
  }

  private findRoadExit(car: TrafficCar): RoadExit | null {
    const endpointT = car.direction === 1 ? 1 : 0;
    const endpoint = this.roadNetwork.sampleRoadAtT(car.road, endpointT);
    const exits: RoadExit[] = [];
    for (const road of this.roads) {
      if (road.id === car.road.id || road.closed || road.surface === 'circuit') continue;
      for (const candidateT of [0, 1]) {
        const sample = this.roadNetwork.sampleRoadAtT(road, candidateT);
        const distance = Math.hypot(sample.x - endpoint.x, sample.z - endpoint.z);
        if (distance > 28 || Math.abs(sample.y - endpoint.y) > 10) continue;
        exits.push({ road, t: candidateT === 0 ? 0.012 : 0.988, direction: candidateT === 0 ? 1 : -1, distance });
      }
    }
    if (!exits.length) return null;
    exits.sort((a, b) => a.distance - b.distance || a.road.id.localeCompare(b.road.id));
    const choice = exits[car.routeSeed % Math.min(2, exits.length)];
    return choice;
  }

  private advanceRoute(car: TrafficCar): void {
    const exit = this.findRoadExit(car);
    if (exit) {
      car.road = exit.road;
      car.t = exit.t;
      car.direction = exit.direction;
      car.laneOffset = car.direction === 1 ? -car.road.width * 0.24 : car.road.width * 0.24;
      car.baseSpeedMs = car.road.surface === 'gravel' ? 10 + (car.routeSeed % 3) * 2 : car.road.id === 'coastal-loop' ? 24 + (car.routeSeed % 4) * 3 : 13 + (car.routeSeed % 4) * 2;
      car.currentSpeedMs = Math.min(car.currentSpeedMs, car.baseSpeedMs);
      car.routeSeed = (car.routeSeed + 1) % 997;
    } else {
      car.direction = car.direction === 1 ? -1 : 1;
      car.laneOffset = car.direction === 1 ? -car.road.width * 0.24 : car.road.width * 0.24;
      car.t = THREE.MathUtils.clamp(car.t, 0.04, 0.96);
    }
  }

  public step(dt: number, playerPos: Vec3): Array<{ pos: Vec3; radius: number }> {
    if (!this.group.visible) return [];
    const stepDt = Math.max(0, Math.min(dt, 0.1));
    const hitList: Array<{ pos: Vec3; radius: number }> = [];
    const playerRoad = this.roadNetwork.findNearestRoad(playerPos.x, playerPos.z, 26);
    const targetSpeeds = new Array<number>(this.cars.length);

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      let targetSpeed = car.baseSpeedMs;
      for (let j = 0; j < this.cars.length; j++) {
        if (i === j) continue;
        const lead = this.cars[j];
        if (lead.road.id !== car.road.id || lead.direction !== car.direction ||
            Math.abs(lead.laneOffset - car.laneOffset) > 3.4) continue;
        const gap = this.distanceAhead(car.t, lead.t, car.direction, car.road);
        if (gap < 0.2 || gap > 34) continue;
        const safeSpeed = lead.currentSpeedMs + Math.max(0, gap - 8) * 0.68;
        targetSpeed = Math.min(targetSpeed, safeSpeed);
      }
      if (playerRoad?.road.id === car.road.id && Math.abs(playerRoad.signedLateral - car.laneOffset) < 3.4) {
        const gap = this.distanceAhead(car.t, playerRoad.sample.t, car.direction, car.road);
        if (gap > 0.2 && gap < 26) {
          const cap = gap < 7 ? 0.8 : Math.min(car.baseSpeedMs, 0.8 + (gap - 7) * 1.15);
          targetSpeed = Math.min(targetSpeed, cap);
        }
      }
      targetSpeeds[i] = Math.max(0, targetSpeed);
    }

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const targetSpeed = targetSpeeds[i];
      const rate = targetSpeed < car.currentSpeedMs ? 7.5 : 2.6;
      car.currentSpeedMs = Math.max(0, car.currentSpeedMs + THREE.MathUtils.clamp(targetSpeed - car.currentSpeedMs, -rate * stepDt, rate * stepDt));
      const nextT = car.t + car.currentSpeedMs * stepDt / Math.max(10, car.road.totalLength) * car.direction;
      if (car.road.closed) car.t = ((nextT % 1) + 1) % 1;
      else if (nextT >= 0.985 || nextT <= 0.015) {
        car.t = nextT >= 0.985 ? 1 : 0;
        this.advanceRoute(car);
      } else car.t = nextT;
      this.placeCar(car);
      const dx = playerPos.x - car.position.x, dz = playerPos.z - car.position.z;
      if (dx * dx + dz * dz < 3.2 * 3.2) hitList.push({ pos: { ...car.position }, radius: 1.9 });
    }
    return hitList;
  }

  public dispose(): void {
    this.group.traverse(object => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.dispose();
      }
    });
    this.group.clear();
    this.cars = [];
  }
}
