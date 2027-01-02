import type { CheckpointDef, RaceDefinition } from '../core/types.ts';
import { RoadNetwork } from '../world/RoadNetwork.ts';

function buildCheckpointsFromRoad(
  roadNetwork: RoadNetwork,
  roadId: string,
  count: number,
  startT: number,
  endT: number,
  radius: number
): CheckpointDef[] {
  const road = roadNetwork.getRoad(roadId);
  if (!road) return [];
  const cps: CheckpointDef[] = [];
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? startT : i / (road.closed ? count : count - 1);
    const t = startT + (endT - startT) * frac;
    const s = roadNetwork.sampleRoadAtT(road, t);
    cps.push({
      x: s.x,
      y: s.y,
      z: s.z,
      radius,
      headingRad: roadNetwork.getHeadingFromSample(s)
    });
  }
  return cps;
}

export function buildRaceCatalog(roadNetwork: RoadNetwork): RaceDefinition[] {
  const make = (
    id: string,
    name: string,
    discipline: RaceDefinition['discipline'],
    district: string,
    description: string,
    roadId: string,
    cpCount: number,
    startT: number,
    endT: number,
    radius: number,
    laps: number,
    aiCount: number,
    aiDifficulty: number,
    recommendedPI: number,
    rewardCredits: [number, number, number],
    rewardXp: number,
    extra: Partial<RaceDefinition> = {}
  ): RaceDefinition => {
    const checkpoints = buildCheckpointsFromRoad(roadNetwork, roadId, cpCount, startT, endT, radius);
    return {
      id,
      name,
      discipline,
      district,
      description,
      laps,
      aiCount,
      aiDifficulty,
      recommendedPI,
      entryFee: 0,
      rewardCredits,
      rewardXp,
      startHeadingRad: checkpoints[0]?.headingRad ?? 0,
      checkpoints,
      roadId,
      ...extra
    };
  };

  if (roadNetwork.area === 'highway') {
    return [
      make('highway-loop', 'Sunset Loop', 'street', 'Sunset Highway', 'Two laps of the hill highway against three rivals.',
        'city-ring', 14, 0.0, 1.0, 16, 2, 3, 0.72, 460, [28000, 16000, 9000], 450),
      make('highway-sprint', 'Hill Sprint', 'street', 'Sunset Highway', 'A flat-out single lap.',
        'city-ring', 12, 0.0, 1.0, 16, 1, 3, 0.8, 600, [36000, 20000, 11000], 550)
    ];
  }

  return [
    make(
      'shinjuku-street',
      'Shinjuku Midnight Loop',
      'street',
      'Shinjuku Hub',
      'Fast two-lap neon boulevard street race against tuned rivals.',
      'city-ring',
      12,
      0.0,
      1.0,
      16,
      2,
      3,
      0.72,
      460,
      [28000, 16000, 9000],
      450
    ),
    make(
      'kaze-gp',
      'Kaze Grand Prix',
      'circuit',
      'East Motorsport Park',
      'Three-lap FIA-grade asphalt circuit championship with technical esses.',
      'kaze-circuit',
      14,
      0.0,
      1.0,
      15,
      3,
      4,
      0.8,
      620,
      [48000, 28000, 16000],
      750
    ),
    make(
      'wangan-highway',
      'Wangan Bay Expressway Run',
      'highway',
      'Wangan Coast',
      'High-speed top-end highway battle across bridges and bay tunnels.',
      'coastal-loop',
      16,
      0.0,
      1.0,
      18,
      1,
      3,
      0.84,
      700,
      [62000, 36000, 20000],
      900
    ),
    make(
      'touge-battle',
      'Mount Kaze Touge Uphill',
      'touge',
      'Mount Kaze',
      'Point-to-point mountain switchback duel to the Summit Overlook.',
      'touge-pass',
      14,
      0.02,
      0.68,
      14,
      1,
      1,
      0.78,
      540,
      [38000, 18000, 0],
      620
    ),
    make(
      'touge-drift',
      'Mount Kaze Drift Trial',
      'drift',
      'Mount Kaze',
      'Chain wide-angle drifts through mountain hairpins to smash the target score.',
      'touge-pass',
      12,
      0.04,
      0.7,
      16,
      1,
      0,
      0.7,
      480,
      [42000, 22000, 11000],
      680,
      { targetDriftScore: 8000 }
    ),
    make(
      'harbor-drag',
      'Harbor Dock Drag 1/2 Mile',
      'drag',
      'Industrial Port',
      'Pure flat-out acceleration launch battle on the Harbor straightaway.',
      'drag-strip',
      4,
      0.06,
      0.92,
      16,
      1,
      1,
      0.82,
      640,
      [25000, 10000, 0],
      350
    ),
    make(
      'hinoki-time-trial',
      'Hinoki Shrine Gravel Sprint',
      'time-trial',
      'Hinoki Forest',
      'Solo loose-surface forest rally sprint against the clock.',
      'forest-trail',
      10,
      0.03,
      0.95,
      15,
      1,
      0,
      0.7,
      440,
      [30000, 15000, 8000],
      500,
      { targetTimeSec: 65 }
    )
  ];
}
