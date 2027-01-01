import { describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/world/RoadNetwork.ts';
import { TrafficAI } from '../src/world/TrafficAI.ts';

describe('TrafficAI', () => {
  it('places traffic on its road lanes immediately instead of at the world origin', () => {
    const network = new RoadNetwork();
    const traffic = new TrafficAI(network, 12);
    const cars = traffic.getSnapshot();
    expect(cars).toHaveLength(12);
    for (const car of cars) {
      const road = network.getRoad(car.roadId)!;
      const sample = network.sampleRoadAtT(road, car.t);
      expect(Math.hypot(car.position.x - sample.x, car.position.z - sample.z)).toBeCloseTo(Math.abs(car.laneOffset), 1);
      expect(car.position.y).toBeCloseTo(sample.y, 5);
    }
    traffic.dispose();
  });

  it('reports collision candidates only at actual close range', () => {
    const traffic = new TrafficAI(new RoadNetwork(), 12);
    const first = traffic.getSnapshot()[0];
    expect(traffic.step(0, first.position)).toHaveLength(1);
    expect(traffic.step(0, { x: 10000, y: 0, z: 10000 })).toHaveLength(0);
    traffic.dispose();
  });

  it('slows a vehicle for a player ahead in its lane but not for a player behind', () => {
    const network = new RoadNetwork();
    const baseline = new TrafficAI(network, 12);
    const blocked = new TrafficAI(network, 12);
    const rear = new TrafficAI(network, 12);
    const first = baseline.getSnapshot()[0];
    const road = network.getRoad(first.roadId)!;
    const aheadT = (first.t + 9 / road.totalLength) % 1;
    const behindT = (first.t - 9 / road.totalLength + 1) % 1;
    const ahead = network.getPointInLane(network.sampleRoadAtT(road, aheadT), first.laneOffset);
    const behind = network.getPointInLane(network.sampleRoadAtT(road, behindT), first.laneOffset);
    const far = { x: -10000, y: 0, z: -10000 };
    for (let frame = 0; frame < 8; frame++) {
      baseline.step(0.1, far);
      blocked.step(0.1, ahead);
      rear.step(0.1, behind);
    }
    const baseSpeed = baseline.getSnapshot()[0].speedMs;
    expect(blocked.getSnapshot()[0].speedMs).toBeLessThan(baseSpeed);
    expect(rear.getSnapshot()[0].speedMs).toBeCloseTo(baseSpeed, 4);
    baseline.dispose(); blocked.dispose(); rear.dispose();
  });
});
