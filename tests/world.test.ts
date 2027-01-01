import { describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/world/RoadNetwork.ts';
import { WorldMap } from '../src/world/WorldMap.ts';
import { WeatherSystem } from '../src/world/WeatherSystem.ts';

describe('RoadNetwork & WorldMap', () => {
  it('builds continuous Japanese road districts including touge elevation and circuit', () => {
    const rn = new RoadNetwork();
    expect(rn.roads.length).toBeGreaterThanOrEqual(6);

    const touge = rn.getRoad('touge-pass')!;
    expect(touge.totalLength).toBeGreaterThan(1000);
    const maxElev = Math.max(...touge.samples.map((s) => s.y));
    expect(maxElev).toBeGreaterThan(80);

    const circuit = rn.getRoad('kaze-circuit')!;
    expect(circuit.closed).toBe(true);
    expect(circuit.surface).toBe('circuit');
  });

  it('blends terrain height seamlessly onto roads and provides landmark colliders', () => {
    const map = new WorldMap();
    const cityRoad = map.roadNetwork.getRoad('city-ring')!;
    const s = map.roadNetwork.sampleRoadAtT(cityRoad, 0.25);
    const h = map.sampleHeight(s.x, s.z);
    expect(Math.abs(h.height - s.y)).toBeLessThan(0.2);
    expect(h.surface).toBe('asphalt');
    expect(map.landmarks.length).toBeGreaterThanOrEqual(6);
    expect(map.buildings.length).toBeGreaterThan(10);
  });

  it('keeps a car inside guardrails even after it crosses beyond the rail line', () => {
    const map = new WorldMap();
    const circuit = map.roadNetwork.getRoad('kaze-circuit')!;
    const s = map.roadNetwork.sampleRoadAtT(circuit, 0.35);
    const beyondRail = circuit.width * 0.5 + 10;
    const hit = map.getRoadWallCollision(s.x + s.nx * beyondRail, s.z + s.nz * beyondRail, 1.1);
    expect(hit).not.toBeNull();
    expect(hit!.penetration).toBeGreaterThan(0);
  });

  it('adds connected alpine, coastal and rally routes to the open-world network', () => {
    const rn = new RoadNetwork();
    const alpine = rn.getRoad('alpine-ridge')!;
    const coast = rn.getRoad('east-coast-run')!;
    const rally = rn.getRoad('south-valley-rally')!;
    expect(alpine.totalLength).toBeGreaterThan(650);
    expect(coast.totalLength).toBeGreaterThan(650);
    expect(rally.totalLength).toBeGreaterThan(700);
    expect(alpine.surface).toBe('asphalt');
    expect(coast.samples.some((sample) => sample.isBridge)).toBe(true);
    expect(rally.surface).toBe('gravel');
  });

  it('keeps ordinary touge roads open without artificial guardrail collisions', () => {
    const map = new WorldMap();
    const touge = map.roadNetwork.getRoad('touge-pass')!;
    const s = map.roadNetwork.sampleRoadAtT(touge, 0.35);
    const edgeOffset = touge.width * 0.5 + 0.1;
    const hit = map.getRoadWallCollision(s.x + s.nx * edgeOffset, s.z + s.nz * edgeOffset, 1.1);
    expect(hit).toBeNull();
  });
});

describe('WeatherSystem', () => {
  it('accumulates rain wetness and changes lighting between noon and midnight', () => {
    const w = new WeatherSystem(12, 'clear');
    const noon = w.getLighting();
    expect(noon.isNight).toBe(false);
    expect(noon.sunIntensity).toBeGreaterThan(1.5);

    w.setTime(0);
    const midnight = w.getLighting();
    expect(midnight.isNight).toBe(true);
    expect(midnight.sunIntensity).toBeLessThan(noon.sunIntensity);

    w.setWeather('storm');
    for (let i = 0; i < 40; i++) w.step(0.5, false);
    expect(w.wetness).toBeGreaterThan(0.5);
    expect(w.rainIntensity).toBeGreaterThan(0.8);
  });
});
