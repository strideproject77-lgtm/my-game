import type { BuildingCollider, Vec3 } from '../core/types.ts';
import type { GroundSample, PhysicsWorldQuery } from '../physics/VehiclePhysics.ts';
import { WorldMap } from '../world/WorldMap.ts';
import { WeatherSystem } from '../world/WeatherSystem.ts';

export class WorldCollider implements PhysicsWorldQuery {
  private worldMap: WorldMap;
  private weather: WeatherSystem;

  constructor(worldMap: WorldMap, weather: WeatherSystem) {
    this.worldMap = worldMap;
    this.weather = weather;
  }

  get wetness(): number {
    return this.weather.wetness;
  }

  get ambientTempC(): number {
    return this.weather.ambientTempC;
  }

  sampleGround(x: number, z: number): GroundSample {
    const h = this.worldMap.sampleHeight(x, z);
    const normal = this.worldMap.sampleNormal(x, z);
    return {
      height: h.height,
      normal,
      surface: h.surface === 'asphalt' && this.weather.wetness > 0.45 ? 'wet-asphalt' : h.surface
    };
  }

  getCollidersNear(x: number, z: number, radius: number): BuildingCollider[] {
    return this.worldMap.getCollidersNear(x, z, radius);
  }

  getRoadWallCollision(x: number, z: number, radius: number): { normal: Vec3; penetration: number } | null {
    return this.worldMap.getRoadWallCollision(x, z, radius);
  }
}
