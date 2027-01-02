import { clamp, hash2D, lerp, smoothstep } from '../core/math.ts';
import type { BuildingCollider, SurfaceType, Vec3, WorldLandmark } from '../core/types.ts';
import { RoadNetwork } from './RoadNetwork.ts';

export const WORLD_HALF_SIZE = 1200;
export const WATER_LEVEL = -1.8;

export interface BuildingPlacement {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  style: 'tower' | 'neon-mid' | 'traditional' | 'warehouse' | 'garage' | 'shrine';
  accentColor: string;
}

export class WorldMap {
  public readonly roadNetwork: RoadNetwork;
  public landmarks: WorldLandmark[];
  public readonly buildings: BuildingPlacement[] = [];
  public readonly colliders: BuildingCollider[] = [];
  private colliderGrid = new Map<string, BuildingCollider[]>();
  private colliderCell = 64;

  constructor(roadNetwork = new RoadNetwork()) {
    this.roadNetwork = roadNetwork;

    this.landmarks = [
      { id: 'garage-main', name: 'Kaze Garage HQ', kind: 'garage', x: 0, y: 2.0, z: 24, district: 'Shinjuku Hub' },
      { id: 'dealership-central', name: 'Kuroda Flagship Showroom', kind: 'dealership', x: 180, y: 2.0, z: 46, district: 'Shinjuku Hub' },
      { id: 'workshop-touge', name: 'Akagi Tuning Workshop', kind: 'workshop', x: -162, y: 2.0, z: 32, district: 'West Boulevard' },
      { id: 'gas-bay', name: 'Wangan Service Plaza', kind: 'gas-station', x: 22, y: 2.0, z: 342, district: 'South Ring' },
      { id: 'parking-underground', name: 'Shibuya Underground Meet Deck', kind: 'parking', x: 180, y: 2.0, z: 292, district: 'Downtown' },
      { id: 'circuit-paddock', name: 'Kaze International Circuit', kind: 'circuit', x: 470, y: 2.2, z: 60, district: 'East Motorsport Park' },
      { id: 'shrine-hinoki', name: 'Hinoki Mountain Shrine', kind: 'shrine', x: -495, y: 17.5, z: 260, district: 'Hinoki Forest' },
      { id: 'overlook-kaze', name: 'Mount Kaze Summit Overlook', kind: 'overlook', x: -240, y: 92.0, z: -310, district: 'Mount Kaze' }
    ];

    if (roadNetwork.area === 'highway') {
      this.landmarks = [{ id: 'garage-main', name: 'Kaze Garage HQ', kind: 'garage', x: 0, y: 2, z: 0, district: 'Sunset Highway' }];
    } else {
      this.generateDistrictBuildings();
    }
    this.indexColliders();
  }

  /** Base natural heightfield before road blending */
  public sampleRawTerrain(x: number, z: number): number {
    if (this.roadNetwork.area === 'highway') {
      const rise = smoothstep(340, 700, Math.hypot(x, z - 260));
      const rolling = Math.sin(x * 0.019) * Math.cos(z * 0.016) * 6 + Math.sin(x * 0.043 + 1.3) * Math.sin(z * 0.037) * 2;
      return 4 + rolling + rise * (48 + Math.sin(x * 0.011) * Math.cos(z * 0.013) * 26);
    }
    // Low flat basin around city & circuit
    const cityDist = Math.hypot(x - 10, z - 170);
    const cityFlat = smoothstep(230, 560, cityDist);

    // Mount Kaze northern massif peaking behind touge pass
    const mtnDist = Math.hypot(x + 60, z + 380);
    const mountKaze = Math.max(0, 1 - mtnDist / 480) ** 1.75 * 110;

    // Gentle western Hinoki hills
    const westDist = Math.hypot(x + 560, z - 360);
    const westHills = Math.max(0, 1 - westDist / 420) ** 1.5 * 44;

    // Coastal dropoff beyond r > 860m into Tokyo-inspired bay
    const coastDist = Math.hypot(x * 0.94, z * 0.9);
    const bayDrop = smoothstep(820, 1080, coastDist) * -10.5;

    // Smooth undulating hills outside flat zones
    const wave =
      Math.sin(x * 0.0085) * Math.cos(z * 0.008) * 14 +
      Math.sin(x * 0.021 + 1.2) * Math.sin(z * 0.019) * 4.5;

    const base = 1.6 + wave * cityFlat * 0.6 + mountKaze + westHills + bayDrop;

    // Flatten east racing circuit pad
    const inCircuitX = smoothstep(280, 340, x) * (1 - smoothstep(660, 720, x));
    const inCircuitZ = smoothstep(10, 60, z) * (1 - smoothstep(430, 480, z));
    const circuitPad = inCircuitX * inCircuitZ;

    // Flatten drag strip harbor pad
    const inDragX = smoothstep(-50, -10, x) * (1 - smoothstep(50, 90, x));
    const inDragZ = smoothstep(320, 370, z) * (1 - smoothstep(980, 1060, z));
    const dragPad = inDragX * inDragZ;

    let h = lerp(base, 2.0, Math.max(circuitPad * 0.92, dragPad * 0.95));
    // Ensure city hub stays neatly around y=2.0
    h = lerp(2.0, h, smoothstep(170, 300, Math.hypot(x - 10, z - 170)));
    return h;
  }

  /** Ground elevation with seamless road carving & embankments */
  public sampleHeight(x: number, z: number): { height: number; surface: SurfaceType } {
    const raw = this.sampleRawTerrain(x, z);
    // Keep a wide, continuous cut corridor around elevated roads so the terrain mesh
    // cannot leave mountain vertices poking through the asphalt.
    const nearest = this.roadNetwork.findNearestRoad(x, z, 112);
    if (!nearest) {
      return {
        height: raw,
        surface: raw < WATER_LEVEL + 1.8 ? 'gravel' : 'grass'
      };
    }

    const halfW = nearest.road.width * 0.5;
    const dist = Math.abs(nearest.signedLateral);
    if (dist <= halfW + 2.0) {
      return {
        height: nearest.sample.y,
        surface: nearest.sample.surface
      };
    }

    // Long, smooth shoulders avoid near-vertical terrain walls beside mountain roads.
    const shoulderEnd = halfW + 82;
    const blend = smoothstep(halfW + 2.0, shoulderEnd, dist);
    return {
      height: lerp(nearest.sample.y, raw, blend),
      surface: dist < halfW + 10 ? 'gravel' : 'grass'
    };
  }

  public sampleNormal(x: number, z: number): Vec3 {
    const eps = 1.2;
    const hL = this.sampleHeight(x - eps, z).height;
    const hR = this.sampleHeight(x + eps, z).height;
    const hD = this.sampleHeight(x, z - eps).height;
    const hU = this.sampleHeight(x, z + eps).height;
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.max(1e-5, Math.hypot(nx, ny, nz));
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  private isNearAnyRoad(x: number, z: number, clearance: number): boolean {
    return this.roadNetwork.findNearestRoad(x, z, clearance) !== null;
  }

  private generateDistrictBuildings(): void {
    const neonPalette = ['#ff2e63', '#08d9d6', '#ffb703', '#f72585', '#4cc9f0', '#fb8500'];

    // Modern Japanese city towers inside the Shinjuku Neon Loop
    for (let gx = -160; gx <= 160; gx += 46) {
      for (let gz = 55; gz <= 295; gz += 48) {
        const jx = gx + (hash2D(gx, gz) - 0.5) * 14;
        const jz = gz + (hash2D(gz, gx) - 0.5) * 14;
        if (this.isNearAnyRoad(jx, jz, 25)) continue;
        // Leave central meet plaza open
        if (Math.hypot(jx - 10, jz - 165) < 42) continue;

        const w = 18 + hash2D(gx + 3, gz) * 18;
        const d = 18 + hash2D(gx, gz + 7) * 18;
        const centerFactor = 1 - clamp(Math.hypot(jx, jz - 160) / 220, 0, 1);
        const h = 24 + hash2D(gx + 11, gz + 17) * (58 + centerFactor * 64);
        const accent = neonPalette[Math.floor(hash2D(gx + 5, gz + 2) * neonPalette.length)];
        const baseY = this.sampleHeight(jx, jz).height;

        this.buildings.push({
          x: jx,
          y: baseY,
          z: jz,
          w,
          h,
          d,
          style: h > 64 ? 'tower' : 'neon-mid',
          accentColor: accent
        });
        this.colliders.push({
          minX: jx - w * 0.5,
          maxX: jx + w * 0.5,
          minY: baseY,
          maxY: baseY + h,
          minZ: jz - d * 0.5,
          maxZ: jz + d * 0.5,
          kind: 'building'
        });
      }
    }

    // Industrial Harbor warehouses flanking the Drag Strip
    for (let gz = 420; gz <= 860; gz += 88) {
      for (const side of [-1, 1]) {
        const wx = 20 + side * 66;
        if (this.isNearAnyRoad(wx, gz, 26)) continue;
        const baseY = this.sampleHeight(wx, gz).height;
        const w = 34;
        const d = 48;
        const h = 14 + hash2D(wx, gz) * 8;
        this.buildings.push({ x: wx, y: baseY, z: gz, w, h, d, style: 'warehouse', accentColor: '#ff9f1c' });
        this.colliders.push({
          minX: wx - w * 0.5,
          maxX: wx + w * 0.5,
          minY: baseY,
          maxY: baseY + h,
          minZ: gz - d * 0.5,
          maxZ: gz + d * 0.5,
          kind: 'building'
        });
      }
    }

    // Traditional wooden neighborhood along Hinoki forest trail
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const dist = 54 + hash2D(i, 91) * 88;
      const hx = -440 + Math.cos(ang) * dist;
      const hz = 290 + Math.sin(ang) * dist;
      if (this.isNearAnyRoad(hx, hz, 20)) continue;
      const baseY = this.sampleHeight(hx, hz).height;
      const w = 10 + hash2D(i, 12) * 5;
      const d = 9 + hash2D(i, 23) * 5;
      const h = 6.5 + hash2D(i, 34) * 3.5;
      this.buildings.push({ x: hx, y: baseY, z: hz, w, h, d, style: 'traditional', accentColor: '#f4a261' });
      this.colliders.push({
        minX: hx - w * 0.5,
        maxX: hx + w * 0.5,
        minY: baseY,
        maxY: baseY + h,
        minZ: hz - d * 0.5,
        maxZ: hz + d * 0.5,
        kind: 'building'
      });
    }

    // Key landmark structures (Garage HQ & Circuit grandstand)
    const garageY = this.sampleHeight(0, 32).height;
    this.buildings.push({ x: 26, y: garageY, z: 32, w: 20, h: 9, d: 14, style: 'garage', accentColor: '#ff3b30' });
    this.colliders.push({ minX: 16, maxX: 36, minY: garageY, maxY: garageY + 9, minZ: 25, maxZ: 39, kind: 'building' });
  }

  public registerEnvironmentColliders(colliders: BuildingCollider[]): void {
    for (const collider of colliders) {
      this.colliders.push(collider);
      this.indexCollider(collider);
    }
  }

  private indexCollider(c: BuildingCollider): void {
    const minCx = Math.floor(c.minX / this.colliderCell);
    const maxCx = Math.floor(c.maxX / this.colliderCell);
    const minCz = Math.floor(c.minZ / this.colliderCell);
    const maxCz = Math.floor(c.maxZ / this.colliderCell);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = String(cx) + "," + String(cz);
        let arr = this.colliderGrid.get(key);
        if (!arr) {
          arr = [];
          this.colliderGrid.set(key, arr);
        }
        arr.push(c);
      }
    }
  }

  private indexColliders(): void {
    for (const c of this.colliders) this.indexCollider(c);
  }

  public getCollidersNear(x: number, z: number, radius: number): BuildingCollider[] {
    const out: BuildingCollider[] = [];
    const seen = new Set<BuildingCollider>();
    const minCx = Math.floor((x - radius) / this.colliderCell);
    const maxCx = Math.floor((x + radius) / this.colliderCell);
    const minCz = Math.floor((z - radius) / this.colliderCell);
    const maxCz = Math.floor((z + radius) / this.colliderCell);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const arr = this.colliderGrid.get(`${cx},${cz}`);
        if (!arr) continue;
        for (const box of arr) {
          if (!seen.has(box)) {
            seen.add(box);
            out.push(box);
          }
        }
      }
    }
    return out;
  }

  /** Soft guardrail collisions keep players on touge/highway bridges instead of falling into void */
  public getRoadWallCollision(x: number, z: number, vehicleRadius: number): { normal: Vec3; penetration: number } | null {
    const worldLimit = WORLD_HALF_SIZE - 140;
    if (Math.abs(x) > worldLimit) {
      return { normal: { x: -Math.sign(x), y: 0, z: 0 }, penetration: Math.abs(x) - worldLimit };
    }
    if (Math.abs(z) > worldLimit) {
      return { normal: { x: 0, y: 0, z: -Math.sign(z) }, penetration: Math.abs(z) - worldLimit };
    }

    const nearest = this.roadNetwork.findNearestRoad(x, z, 64);
    if (!nearest || !nearest.road.guardrails) return null;
    const halfW = nearest.road.width * 0.5 + 0.35;
    const absLat = Math.abs(nearest.signedLateral);
    const safeCenter = halfW - vehicleRadius;

    // Continuous soft barrier catches cars that cross the visible rail, including during a low-FPS frame.
    if (absLat > safeCenter && absLat < halfW + 30) {
      const side = Math.sign(nearest.signedLateral) || 1;
      const penetration = Math.min(4.0, absLat - safeCenter);
      return {
        normal: { x: -nearest.sample.nx * side, y: 0, z: -nearest.sample.nz * side },
        penetration
      };
    }
    return null;
  }
}
