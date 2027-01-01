import { describe, expect, it } from 'vitest';
import { WeatherSystem } from '../src/world/WeatherSystem.ts';

describe('Stable time-of-day lighting', () => {
  it('keeps the selected time fixed when the dynamic cycle is disabled', () => {
    const weather = new WeatherSystem(12, 'clear');
    weather.step(60, false);
    expect(weather.timeOfDayHours).toBe(12);
    expect(weather.getLighting().sunIntensity).toBeGreaterThan(2);
  });

  it('fades direct sunlight below the horizon instead of retaining a daytime key light', () => {
    const weather = new WeatherSystem(0, 'clear');
    const night = weather.getLighting();
    expect(night.isNight).toBe(true);
    expect(night.sunIntensity).toBeLessThan(0.05);
    weather.setTime(12);
    expect(weather.getLighting().sunIntensity).toBeGreaterThan(2);
  });

  it('keeps clear-weather lighting deterministic across repeated snapshots', () => {
    const weather = new WeatherSystem(14, 'clear');
    expect(weather.getLighting()).toEqual(weather.getLighting());
  });
});
