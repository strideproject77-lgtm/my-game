import { clamp, lerp } from '../core/math.ts';
import type { WeatherCondition } from '../core/types.ts';

export interface LightingSnapshot {
  sunElevationRad: number;
  sunAzimuthRad: number;
  sunIntensity: number;
  sunColor: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  fogColor: number;
  fogDensity: number;
  skyTopColor: number;
  skyHorizonColor: number;
  isNight: boolean;
  nightFactor: number; // 0 = day, 1 = night
}

function lerpHex(c1: number, c2: number, t: number): number {
  const k = clamp(t, 0, 1);
  const r1 = (c1 >> 16) & 255;
  const g1 = (c1 >> 8) & 255;
  const b1 = c1 & 255;
  const r2 = (c2 >> 16) & 255;
  const g2 = (c2 >> 8) & 255;
  const b2 = c2 & 255;
  const r = Math.round(lerp(r1, r2, k));
  const g = Math.round(lerp(g1, g2, k));
  const b = Math.round(lerp(b1, b2, k));
  return (r << 16) | (g << 8) | b;
}

export class WeatherSystem {
  public timeOfDayHours: number;
  public timeScale: number = 0.008; // ~1 game hour every 125 real seconds
  public condition: WeatherCondition;
  public wetness: number; // 0..1 road surface wetness
  public rainIntensity: number; // 0..1 falling rain particles
  public fogFactor: number; // 0..1 extra fog thickness
  public ambientTempC: number = 21;
  public thunderFlash: number = 0;

  private thunderCooldown = 9;

  constructor(initialHour = 16.5, initialWeather: WeatherCondition = 'clear') {
    this.timeOfDayHours = initialHour;
    this.condition = initialWeather;
    this.wetness = initialWeather === 'rain' ? 0.8 : initialWeather === 'storm' ? 1.0 : 0.0;
    this.rainIntensity = initialWeather === 'rain' ? 0.65 : initialWeather === 'storm' ? 1.0 : 0.0;
    this.fogFactor = initialWeather === 'fog' ? 0.85 : initialWeather === 'storm' ? 0.55 : initialWeather === 'rain' ? 0.35 : 0.0;
  }

  public setWeather(condition: WeatherCondition): void {
    this.condition = condition;
  }

  public setTime(hour: number): void {
    this.timeOfDayHours = ((hour % 24) + 24) % 24;
  }

  public step(dt: number, dynamicCycle = true): void {
    if (dynamicCycle) {
      this.timeOfDayHours = (this.timeOfDayHours + dt * this.timeScale) % 24;
    }

    const targetRain = this.condition === 'storm' ? 1.0 : this.condition === 'rain' ? 0.68 : 0.0;
    const targetFog =
      this.condition === 'fog' ? 0.88 :
      this.condition === 'storm' ? 0.52 :
      this.condition === 'rain' ? 0.32 :
      this.condition === 'overcast' ? 0.16 : 0.0;

    this.rainIntensity = lerp(this.rainIntensity, targetRain, clamp(dt * 0.35, 0, 1));
    this.fogFactor = lerp(this.fogFactor, targetFog, clamp(dt * 0.3, 0, 1));

    // Rain accumulates wetness faster than sunlight dries it
    if (targetRain > 0.05) {
      this.wetness = clamp(this.wetness + targetRain * dt * 0.05, 0, 1);
    } else {
      const sunDry = this.getLighting().sunIntensity > 0.6 ? 0.015 : 0.005;
      this.wetness = clamp(this.wetness - sunDry * dt, 0, 1);
    }

    // Thunder lightning flashes during storm
    if (this.condition === 'storm') {
      this.thunderCooldown -= dt;
      if (this.thunderCooldown <= 0) {
        this.thunderFlash = 1.0;
        this.thunderCooldown = 6 + Math.random() * 14;
      }
    }
    this.thunderFlash = Math.max(0, this.thunderFlash - dt * 3.8);

    // Ambient temperature follows time of day and rain
    const dayArc = Math.sin(((this.timeOfDayHours - 6) / 24) * Math.PI * 2);
    this.ambientTempC = 18 + dayArc * 6 - this.rainIntensity * 4;
  }

  public getLighting(): LightingSnapshot {
    // Sun orbits: 6:00 sunrise, 12:00 zenith, 18:00 sunset
    const sunAngle = ((this.timeOfDayHours - 6) / 12) * Math.PI;
    const sunElevationRad = Math.sin(sunAngle) * 1.18;
    const sunAzimuthRad = Math.cos(sunAngle) * 1.2 + 0.55;

    const daylight = clamp((sunElevationRad + 0.2) / 0.88, 0, 1);
    const golden = clamp(1 - Math.abs(sunElevationRad - 0.14) / 0.36, 0, 1) * clamp(daylight + 0.25, 0, 1);
    // A broad twilight transition avoids harsh day/night brightness jumps.
    const nightFactor = clamp(1 - daylight, 0, 1);
    const overcastDim = this.condition === 'clear' ? 1 : this.condition === 'overcast' ? 0.66 : this.condition === 'fog' ? 0.58 : this.condition === 'rain' ? 0.44 : 0.3;

    const daySkyTop = 0x1d5fa7;
    const duskSkyTop = 0x2b3467;
    const nightSkyTop = 0x060914;
    const skyTopBase = lerpHex(lerpHex(nightSkyTop, daySkyTop, daylight), duskSkyTop, golden * 0.65);
    const skyTopColor = lerpHex(skyTopBase, 0x3b4454, this.fogFactor * 0.65);

    const dayHorizon = 0xa9cde8;
    const duskHorizon = 0xf48b4b;
    const nightHorizon = 0x141d30;
    const horizonBase = lerpHex(lerpHex(nightHorizon, dayHorizon, daylight), duskHorizon, golden * 0.85);
    const skyHorizonColor = lerpHex(horizonBase, 0x626b78, this.fogFactor * 0.7);

    const sunColor = lerpHex(lerpHex(0x8aa8e8, 0xfff5e0, daylight), 0xff8c42, golden * 0.82);
    // The direct sun must genuinely fade below the horizon. A non-zero night
    // floor made the directional key light illuminate the whole world at midnight.
    const sunIntensity = 2.4 * daylight * overcastDim + this.thunderFlash * 3.5;

    const hemiSkyColor = lerpHex(0x1f2d4c, 0xa8ccf0, daylight);
    const hemiGroundColor = lerpHex(0x121318, 0x3d4039, daylight);
    const hemiIntensity = lerp(0.45, 0.95, daylight) * (0.7 + 0.3 * overcastDim);

    const baseFog = lerp(0.00055, 0.00095, nightFactor);
    const fogDensity = baseFog + this.fogFactor * 0.0048;

    return {
      sunElevationRad,
      sunAzimuthRad,
      sunIntensity,
      sunColor,
      hemiSkyColor,
      hemiGroundColor,
      hemiIntensity,
      fogColor: skyHorizonColor,
      fogDensity,
      skyTopColor,
      skyHorizonColor,
      isNight: nightFactor > 0.52,
      nightFactor
    };
  }
}
