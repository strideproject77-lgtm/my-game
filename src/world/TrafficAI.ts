import * as THREE from 'three';
import type { Vec3 } from '../core/types.ts';
import { RoadDef, RoadNetwork } from './RoadNetwork.ts';

interface TrafficCar {
  mesh: THREE.Group;
  road: RoadDef;
  t: number; // 0..1 along road
  direction: 1 | -1;
  laneOffset: number;
  baseSpeedMs: number;
  currentSpeedMs: number;
  position: Vec3;
  yaw: number;
}

const TRAFFIC_COLORS = [0xe8edf2, 0x263238, 0x455a64, 0x9e2a2b, 0x1e6091, 0xd4a373, 0x6c757d, 0xf2cc8f];

function createTrafficCarMesh(colorHex: number): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, metalness: 0.55, roughness: 0.32 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x101824, roughness: 0.15, metalness: 0.4 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.9 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.72, 4.35), bodyMat);
  body.position.y = 0.68;
  body.castShadow = true;
  g.add(body);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.62, 2.2), glassMat);
  cabin.position.set(0, 1.28, -0.18);
  g.add(cabin);

  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12);
  wheelGeo.rotateZ(Math.PI * 0.5);
  for (const [wx, wz] of [[-0.84, 1.32], [0.84, 1.32], [-0.84, -1.32], [0.84, -1.32]]) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(wx, 0.32, wz);
    g.add(w);
  }

  const hlMat = new THREE.MeshStandardMaterial({ color: 0xfff5d6, emissive: 0xfff5d6, emissiveIntensity: 1.5 });
  const tlMat = new THREE.MeshStandardMaterial({ color: 0xd90429, emissive: 0xff1e2d, emissiveIntensity: 1.4 });
  const hl = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.12, 0.08), hlMat);
  hl.position.set(0, 0.74, 2.18);
  g.add(hl);
  const tl = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.08), tlMat);
  tl.position.set(0, 0.74, -2.18);
  g.add(tl);

  return g;
}

export class TrafficAI {
  public readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private roadNetwork: RoadNetwork;

  constructor(roadNetwork: RoadNetwork, count = 26) {
    this.roadNetwork = roadNetwork;
    const activeRoads = [
      roadNetwork.getRoad('city-ring'),
      roadNetwork.getRoad('coastal-loop'),
      roadNetwork.getRoad('touge-pass')
    ].filter((r): r is RoadDef => Boolean(r));

    for (let i = 0; i < count; i++) {
      const road = activeRoads[i % activeRoads.length];
      const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;
      // Japanese left-hand traffic convention!
      const laneOffset = direction === 1 ? -road.width * 0.24 : road.width * 0.24;
      const t = (i / count + (i % 3) * 0.07) % 1;
      const colorHex = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const mesh = createTrafficCarMesh(colorHex);
      this.group.add(mesh);

      this.cars.push({
        mesh,
        road,
        t,
        direction,
        laneOffset,
        baseSpeedMs: road.id === 'coastal-loop' ? 24 + (i % 4) * 3 : road.id === 'touge-pass' ? 12 + (i % 3) * 2 : 13 + (i % 4) * 2,
        currentSpeedMs: 14,
        position: { x: 0, y: 2, z: 0 },
        yaw: 0
      });
    }
  }

  public setEnabled(enabled: boolean): void {
    this.group.visible = enabled;
  }

  public step(dt: number, playerPos: Vec3): Array<{ pos: Vec3; radius: number }> {
    if (!this.group.visible) return [];
    const hitList: Array<{ pos: Vec3; radius: number }> = [];

    for (const c of this.cars) {
      let targetSpeed = c.baseSpeedMs;

      // Brake safely when approaching player or slowing behind another vehicle on same lane
      const dxp = playerPos.x - c.position.x;
      const dzp = playerPos.z - c.position.z;
      const distPlayer = Math.hypot(dxp, dzp);
      if (distPlayer < 16) {
        targetSpeed *= 0.25;
      }

      c.currentSpeedMs += (targetSpeed - c.currentSpeedMs) * Math.min(1, dt * 2.5);
      const dtArc = (c.currentSpeedMs * dt) / Math.max(10, c.road.totalLength);
      c.t += dtArc * c.direction;

      if (c.road.closed) {
        c.t = ((c.t % 1) + 1) % 1;
      } else if (c.t > 0.96 || c.t < 0.04) {
        c.direction = c.direction === 1 ? -1 : 1;
        c.laneOffset = c.direction === 1 ? -c.road.width * 0.24 : c.road.width * 0.24;
        c.t = Math.max(0.05, Math.min(0.95, c.t));
      }

      const sample = this.roadNetwork.sampleRoadAtT(c.road, c.t);
      const p = this.roadNetwork.getPointInLane(sample, c.laneOffset);
      c.position = p;
      const baseYaw = this.roadNetwork.getHeadingFromSample(sample);
      c.yaw = c.direction === 1 ? baseYaw : baseYaw + Math.PI;

      c.mesh.position.set(p.x, p.y + 0.06, p.z);
      c.mesh.rotation.set(0, c.yaw, 0);

      if (distPlayer < 12) {
        hitList.push({ pos: p, radius: 1.9 });
      }
    }

    return hitList;
  }
}
