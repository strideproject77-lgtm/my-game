import { clamp, lerp } from '../core/math.ts';
import type { SurfaceType, Vec3 } from '../core/types.ts';

export interface RoadSample {
  /** Partial barriers: -1 or 1 rails that side only, 0 none. Undefined follows `guardrails`. */
  railSide?: number;
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  ty: number;
  tz: number; // unit tangent z
  nx: number; // unit right normal x
  nz: number; // unit right normal z
  width: number;
  s: number; // cumulative arc length m
  t: number; // 0..1 normalized parameter
  surface: SurfaceType;
  guardrails: boolean;
  isTunnel: boolean;
  isBridge: boolean;
}

export interface RoadDef {
  id: string;
  name: string;
  closed: boolean;
  width: number;
  surface: SurfaceType;
  guardrails: boolean;
  controlPoints: Array<{ x: number; y: number; z: number; tunnel?: boolean; bridge?: boolean }>;
  samples: RoadSample[];
  totalLength: number;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function buildRoad(
  id: string,
  name: string,
  closed: boolean,
  width: number,
  surface: SurfaceType,
  guardrails: boolean,
  controlPoints: Array<{ x: number; y: number; z: number; tunnel?: boolean; bridge?: boolean }>,
  samplesPerSegment = 16
): RoadDef {
  const n = controlPoints.length;
  const segCount = closed ? n : n - 1;
  const raw: Array<{ x: number; y: number; z: number; isTunnel: boolean; isBridge: boolean }> = [];

  for (let i = 0; i < segCount; i++) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i % n];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];
    const a = closed ? p0 : controlPoints[Math.max(0, i - 1)];
    const d = closed ? p3 : controlPoints[Math.min(n - 1, i + 2)];

    const steps = i === segCount - 1 && !closed ? samplesPerSegment + 1 : samplesPerSegment;
    for (let j = 0; j < steps; j++) {
      const u = j / samplesPerSegment;
      raw.push({
        x: catmullRom(a.x, p1.x, p2.x, d.x, u),
        y: catmullRom(a.y, p1.y, p2.y, d.y, u),
        z: catmullRom(a.z, p1.z, p2.z, d.z, u),
        isTunnel: Boolean(p1.tunnel && p2.tunnel),
        isBridge: Boolean(p1.bridge && p2.bridge)
      });
    }
  }

  const samples: RoadSample[] = [];
  let arc = 0;
  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i];
    const prev = raw[closed ? (i - 1 + raw.length) % raw.length : Math.max(0, i - 1)];
    const next = raw[closed ? (i + 1) % raw.length : Math.min(raw.length - 1, i + 1)];

    if (i > 0) {
      arc += Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
    }

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const len = Math.max(1e-5, Math.hypot(dx, dy, dz));
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;
    const horizLen = Math.max(1e-5, Math.hypot(tx, tz));
    // Right perpendicular vector in XZ plane: rotate forward (tx, tz) 90 deg right => (-tz, tx)
    const nx = -tz / horizLen;
    const nz = tx / horizLen;

    samples.push({
      x: cur.x,
      y: cur.y,
      z: cur.z,
      tx,
      ty,
      tz,
      nx,
      nz,
      width,
      s: arc,
      t: i / Math.max(1, raw.length - (closed ? 0 : 1)),
      surface: cur.isTunnel ? 'tunnel' : surface,
      guardrails,
      isTunnel: cur.isTunnel,
      isBridge: cur.isBridge
    });
  }

  const totalLength = closed && raw.length > 1
    ? arc + Math.hypot(raw[0].x - raw[raw.length - 1].x, raw[0].y - raw[raw.length - 1].y, raw[0].z - raw[raw.length - 1].z)
    : arc;

  return { id, name, closed, width, surface, guardrails, controlPoints, samples, totalLength };
}

/** Keeps barriers only on the outside of the sharpest bends, leaving the rest open to explore. */
function railSharpCurves(road: RoadDef): RoadDef {
  const n = road.samples.length;
  const span = 5;
  const bends = road.samples.map((p, i) => {
    const a = road.samples[(i - span + n) % n];
    const b = road.samples[(i + span) % n];
    const turn = Math.abs(Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz));
    const inward = ((a.x + b.x) / 2 - p.x) * p.nx + ((a.z + b.z) / 2 - p.z) * p.nz;
    return { turn, outer: inward > 0 ? -1 : 1 };
  });
  const threshold = bends.map((b) => b.turn).sort((a, b) => a - b)[Math.floor(n * 0.82)];
  road.samples.forEach((sample, i) => { sample.railSide = bends[i].turn >= threshold ? bends[i].outer : 0; });
  return road;
}

/** A 1.8 km sweeping loop through the hills. Keeps the 'city-ring' id the spawn and races use. */
function buildSunsetHighway(): RoadDef {
  return railSharpCurves(buildRoad('city-ring', 'Sunset Highway', true, 17, 'asphalt', true, [
    { x: 0, y: 2, z: 0 }, { x: 150, y: 2, z: 5 }, { x: 290, y: 5, z: 80 }, { x: 320, y: 10, z: 220 },
    { x: 230, y: 13, z: 330 }, { x: 240, y: 9, z: 450 }, { x: 110, y: 5, z: 520 }, { x: -70, y: 3, z: 470 },
    { x: -170, y: 7, z: 360 }, { x: -320, y: 12, z: 300 }, { x: -340, y: 7, z: 140 }, { x: -220, y: 3, z: 20 }
  ], 22));
}

export interface NearestRoadResult {
  road: RoadDef;
  sample: RoadSample;
  distance: number;
  signedLateral: number; // + = right side, - = left side
  sampleIndex: number;
}

export class RoadNetwork {
  public readonly roads: RoadDef[];
  private byId = new Map<string, RoadDef>();
  private gridCell = 64;
  private grid = new Map<string, Array<{ roadIdx: number; sampleIdx: number }>>();

  /** 'highway' is the single detailed area the game ships; 'full' is the older open world. */
  constructor(public readonly area: 'full' | 'highway' = 'full') {
    this.roads = area === 'highway' ? [buildSunsetHighway()] : [
      // 1. Central City Ring (Shibuya-inspired neon metropolis, smooth wide boulevard)
      buildRoad(
        'city-ring',
        'Shinjuku Neon Loop',
        true,
        18,
        'asphalt',
        false,
        [
          { x: 0, y: 2.0, z: 0 },
          { x: 180, y: 2.0, z: 20 },
          { x: 260, y: 2.0, z: 160 },
          { x: 200, y: 2.0, z: 320 },
          { x: 20, y: 2.0, z: 360 },
          { x: -180, y: 2.0, z: 300 },
          { x: -240, y: 2.0, z: 150 },
          { x: -170, y: 2.0, z: 10 }
        ],
        18
      ),

      // 2. Wangan Coastal Expressway (high-speed outer ring with bridge + lit tunnel)
      buildRoad(
        'coastal-loop',
        'Wangan Bay Expressway',
        true,
        22,
        'asphalt',
        false,
        [
          { x: -620, y: 4.5, z: -260 },
          { x: -260, y: 5.0, z: -560 },
          { x: 240, y: 5.5, z: -580, bridge: true },
          { x: 640, y: 12.0, z: -420, bridge: true },
          { x: 780, y: 6.0, z: -60 },
          { x: 760, y: 4.0, z: 380, tunnel: true },
          { x: 560, y: 4.0, z: 680, tunnel: true },
          { x: 120, y: 4.0, z: 780 },
          { x: -380, y: 4.5, z: 720 },
          { x: -720, y: 5.5, z: 460 },
          { x: -790, y: 5.5, z: 80 }
        ],
        18
      ),

      // 3. Mount Kaze Touge Pass (elevated winding mountain road with hairpins)
      buildRoad(
        'touge-pass',
        'Mount Kaze Touge Pass',
        false,
        13.5,
        'asphalt',
        false,
        [
          { x: 0, y: 2.0, z: -18 },
          { x: 0, y: 3.5, z: -170 },
          { x: 110, y: 14.0, z: -260 },
          { x: 250, y: 28.0, z: -220 },
          { x: 350, y: 44.0, z: -310 },
          { x: 240, y: 58.0, z: -410 },
          { x: 60, y: 72.0, z: -350 },
          { x: -110, y: 84.0, z: -420 },
          { x: -240, y: 92.0, z: -310 },
          { x: -340, y: 74.0, z: -200 },
          { x: -260, y: 48.0, z: -90 },
          { x: -170, y: 18.0, z: -20 },
          { x: -170, y: 2.0, z: 10 }
        ],
        18
      ),

      // 4. Kaze International Circuit (high-grip closed track in east sector)
      buildRoad(
        'kaze-circuit',
        'Kaze Grand Prix Circuit',
        true,
        16,
        'circuit',
        true,
        [
          { x: 360, y: 2.2, z: 60 },
          { x: 560, y: 2.2, z: 60 },
          { x: 640, y: 3.0, z: 140 },
          { x: 580, y: 4.5, z: 240 },
          { x: 640, y: 3.2, z: 340 },
          { x: 540, y: 2.2, z: 430 },
          { x: 410, y: 2.2, z: 390 },
          { x: 430, y: 2.8, z: 270 },
          { x: 350, y: 2.2, z: 180 }
        ],
        18
      ),

      // 5. Shrine Forest Gravel Trail (traditional village & off-road track in west sector)
      buildRoad(
        'forest-trail',
        'Hinoki Shrine Forest Trail',
        false,
        11.5,
        'gravel',
        false,
        [
          { x: -240, y: 2.0, z: 150 },
          { x: -390, y: 6.0, z: 180 },
          { x: -510, y: 16.0, z: 260 },
          { x: -460, y: 26.0, z: 410 },
          { x: -580, y: 18.0, z: 540 },
          { x: -430, y: 8.0, z: 650 },
          { x: -380, y: 4.5, z: 720 }
        ],
        16
      ),

      // 6. Industrial Port Drag Strip & Connecting Boulevard
      buildRoad(
        'drag-strip',
        'Harbor Dock Dragway',
        false,
        18,
        'circuit',
        true,
        [
          { x: 20, y: 2.0, z: 360 },
          { x: 20, y: 2.0, z: 520 },
          { x: 20, y: 2.0, z: 760 },
          { x: 20, y: 2.0, z: 980 }
        ],
        16
      ),

      // 7. Connector Avenue from City East to Circuit Paddock
      buildRoad(
        'circuit-access',
        'Paddock Avenue',
        false,
        14,
        'asphalt',
        false,
        [
          { x: 260, y: 2.0, z: 160 },
          { x: 310, y: 2.1, z: 120 },
          { x: 360, y: 2.2, z: 60 }
        ],
        12
      ),
      buildRoad('alpine-ridge', 'Alpine Ridge Highway', false, 15, 'asphalt', false, [
        { x: -240, y: 92, z: -310 }, { x: -390, y: 101, z: -390 },
        { x: -560, y: 88, z: -520 }, { x: -430, y: 55, z: -600 },
        { x: -260, y: 5, z: -560 }
      ], 20),
      buildRoad('east-coast-run', 'East Coast Run', false, 16, 'asphalt', false, [
        { x: 640, y: 3, z: 140 }, { x: 790, y: 4, z: 230, bridge: true },
        { x: 920, y: 5, z: 390, bridge: true }, { x: 900, y: 6, z: 560, bridge: true },
        { x: 720, y: 5, z: 700 }, { x: 560, y: 4, z: 680 }
      ], 18),
      buildRoad('south-valley-rally', 'South Valley Rally Route', false, 12.5, 'gravel', false, [
        { x: -430, y: 8, z: 650 }, { x: -250, y: 5, z: 770 },
        { x: -40, y: 3, z: 830 }, { x: 180, y: 3, z: 810 },
        { x: 390, y: 4, z: 740 }, { x: 560, y: 4, z: 680 }
      ], 18)
    ];

    for (let r = 0; r < this.roads.length; r++) {
      const road = this.roads[r];
      this.byId.set(road.id, road);
      for (let i = 0; i < road.samples.length; i++) {
        const s = road.samples[i];
        const pad = road.width + 112;
        const minCx = Math.floor((s.x - pad) / this.gridCell);
        const maxCx = Math.floor((s.x + pad) / this.gridCell);
        const minCz = Math.floor((s.z - pad) / this.gridCell);
        const maxCz = Math.floor((s.z + pad) / this.gridCell);
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const key = `${cx},${cz}`;
            let bucket = this.grid.get(key);
            if (!bucket) {
              bucket = [];
              this.grid.set(key, bucket);
            }
            bucket.push({ roadIdx: r, sampleIdx: i });
          }
        }
      }
    }
  }

  public getRoad(id: string): RoadDef | undefined {
    return this.byId.get(id);
  }

  public findNearestRoad(x: number, z: number, maxSearchDist = 42): NearestRoadResult | null {
    const cx = Math.floor(x / this.gridCell);
    const cz = Math.floor(z / this.gridCell);
    const bucket = this.grid.get(`${cx},${cz}`);
    if (!bucket || bucket.length === 0) return null;

    let bestDistSq = maxSearchDist * maxSearchDist;
    let best: NearestRoadResult | null = null;

    for (let i = 0; i < bucket.length; i++) {
      const { roadIdx, sampleIdx } = bucket[i];
      const road = this.roads[roadIdx];
      const s = road.samples[sampleIdx];
      const dx = x - s.x;
      const dz = z - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        const signedLateral = dx * s.nx + dz * s.nz;
        best = {
          road,
          sample: s,
          distance: Math.sqrt(dSq),
          signedLateral,
          sampleIndex: sampleIdx
        };
      }
    }

    if (best) best.sample = this.projectOnRoad(best.road, best.sampleIndex, x, z);
    return best;
  }

  /**
   * Blend toward the neighbouring sample so road height changes as a ramp. Using the nearest
   * sample alone gives a staircase that kicks the suspension every few metres.
   */
  private projectOnRoad(road: RoadDef, index: number, x: number, z: number): RoadSample {
    const n = road.samples.length;
    const a = road.samples[index];
    const ahead = (x - a.x) * a.tx + (z - a.z) * a.tz >= 0 ? 1 : -1;
    const j = road.closed ? (index + ahead + n) % n : index + ahead;
    const b = road.samples[j];
    if (!b) return a;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const u = clamp(((x - a.x) * dx + (z - a.z) * dz) / Math.max(1e-6, dx * dx + dz * dz), 0, 1);
    return { ...a, x: a.x + dx * u, y: lerp(a.y, b.y, u), z: a.z + dz * u };
  }

  /** Interpolated point along a road by normalized fraction t (0..1) */
  public sampleRoadAtT(road: RoadDef, tNorm: number): RoadSample {
    const n = road.samples.length;
    if (n === 0) throw new Error(`Road ${road.id} has no samples`);
    const wrapped = road.closed ? ((tNorm % 1) + 1) % 1 : clamp(tNorm, 0, 1);
    const f = wrapped * (road.closed ? n : n - 1);
    const i0 = Math.floor(f) % n;
    const i1 = road.closed ? (i0 + 1) % n : Math.min(n - 1, i0 + 1);
    const u = f - Math.floor(f);
    const a = road.samples[i0];
    const b = road.samples[i1];
    return {
      x: lerp(a.x, b.x, u),
      y: lerp(a.y, b.y, u),
      z: lerp(a.z, b.z, u),
      tx: lerp(a.tx, b.tx, u),
      ty: lerp(a.ty, b.ty, u),
      tz: lerp(a.tz, b.tz, u),
      nx: lerp(a.nx, b.nx, u),
      nz: lerp(a.nz, b.nz, u),
      width: lerp(a.width, b.width, u),
      s: lerp(a.s, b.s, u),
      t: wrapped,
      surface: u < 0.5 ? a.surface : b.surface,
      guardrails: a.guardrails,
      isTunnel: a.isTunnel || b.isTunnel,
      isBridge: a.isBridge || b.isBridge
    };
  }

  public getHeadingFromSample(s: RoadSample): number {
    return Math.atan2(s.tx, s.tz);
  }

  public getPointInLane(sample: RoadSample, laneOffsetM: number): Vec3 {
    return {
      x: sample.x + sample.nx * laneOffsetM,
      y: sample.y,
      z: sample.z + sample.nz * laneOffsetM
    };
  }
}
