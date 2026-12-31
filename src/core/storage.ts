import type { SaveData } from './types.ts';
import { createStockTuning, VEHICLE_CATALOG } from '../vehicles/VehicleCatalog.ts';

const SAVE_KEY = 'kaze_horizon_save_v1';
export const SAVE_VERSION = 1;

export function createDefaultSave(): SaveData {
  const starter = VEHICLE_CATALOG[0];
  const starterInstanceId = `veh_starter_${Date.now()}`;

  return {
    version: SAVE_VERSION,
    playerName: 'Driver',
    credits: 120000,
    xp: 0,
    level: 1,
    reputation: 100,
    ownedVehicles: [
      {
        instanceId: starterInstanceId,
        specId: starter.id,
        visual: { ...starter.defaultVisual },
        tuning: createStockTuning(starter),
        odometerKm: 0,
        acquiredAt: Date.now(),
        wins: 0,
        bestDriftScore: 0
      }
    ],
    activeVehicleInstanceId: starterInstanceId,
    raceRecords: {},
    assists: {
      abs: true,
      tcs: true,
      esc: true,
      transmissionMode: 'auto',
      steerSensitivity: 1.0,
      cameraSensitivity: 1.0,
      autoCounterSteer: 0.25
    },
    controls: {
      throttle: 'KeyW',
      brake: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      handbrake: 'Space',
      shiftUp: 'KeyE',
      shiftDown: 'KeyQ',
      clutch: 'ShiftLeft',
      lights: 'KeyL',
      camera: 'KeyC',
      reset: 'KeyR',
      horn: 'KeyH',
      map: 'KeyM',
      garage: 'KeyG'
    },
    graphics: {
      preset: 'high',
      shadows: true,
      particles: true,
      dynamicTraffic: true,
      weatherEffects: true,
      fovBase: 64,
      motionEffects: true,
      pixelRatioCap: 2
    },
    audio: {
      masterVolume: 0.72,
      engineVolume: 0.85,
      tireVolume: 0.72,
      environmentVolume: 0.55,
      interiorFilter: true
    },
    totalDistanceKm: 0,
    totalDriftPoints: 0,
    timeOfDayHours: 16.5, // Golden hour afternoon start
    weather: 'clear',
    lastPosition: null,
    lastHeadingRad: 0,
    updatedAt: Date.now()
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateAndMigrateSave(raw: unknown): SaveData {
  const def = createDefaultSave();
  if (!isRecord(raw)) return def;

  const ownedVehicles = Array.isArray(raw.ownedVehicles) && raw.ownedVehicles.length > 0
    ? raw.ownedVehicles.filter((v): v is SaveData['ownedVehicles'][number] => isRecord(v) && typeof v.instanceId === 'string' && typeof v.specId === 'string')
    : def.ownedVehicles;

  const activeId =
    typeof raw.activeVehicleInstanceId === 'string' && ownedVehicles.some((v) => v.instanceId === raw.activeVehicleInstanceId)
      ? raw.activeVehicleInstanceId
      : ownedVehicles[0].instanceId;

  return {
    version: SAVE_VERSION,
    playerName: typeof raw.playerName === 'string' && raw.playerName.trim() ? raw.playerName.slice(0, 24) : def.playerName,
    credits: typeof raw.credits === 'number' && Number.isFinite(raw.credits) ? Math.max(0, Math.round(raw.credits)) : def.credits,
    xp: typeof raw.xp === 'number' && Number.isFinite(raw.xp) ? Math.max(0, Math.round(raw.xp)) : def.xp,
    level: typeof raw.level === 'number' && Number.isFinite(raw.level) ? Math.max(1, Math.round(raw.level)) : def.level,
    reputation: typeof raw.reputation === 'number' && Number.isFinite(raw.reputation) ? Math.max(0, Math.round(raw.reputation)) : def.reputation,
    ownedVehicles,
    activeVehicleInstanceId: activeId,
    raceRecords: isRecord(raw.raceRecords) ? (raw.raceRecords as SaveData['raceRecords']) : {},
    assists: isRecord(raw.assists) ? { ...def.assists, ...(raw.assists as Partial<SaveData['assists']>) } : def.assists,
    controls: isRecord(raw.controls) ? { ...def.controls, ...(raw.controls as Partial<SaveData['controls']>) } : def.controls,
    graphics: isRecord(raw.graphics) ? { ...def.graphics, ...(raw.graphics as Partial<SaveData['graphics']>) } : def.graphics,
    audio: isRecord(raw.audio) ? { ...def.audio, ...(raw.audio as Partial<SaveData['audio']>) } : def.audio,
    totalDistanceKm: typeof raw.totalDistanceKm === 'number' && Number.isFinite(raw.totalDistanceKm) ? Math.max(0, raw.totalDistanceKm) : 0,
    totalDriftPoints: typeof raw.totalDriftPoints === 'number' && Number.isFinite(raw.totalDriftPoints) ? Math.max(0, raw.totalDriftPoints) : 0,
    timeOfDayHours: typeof raw.timeOfDayHours === 'number' && Number.isFinite(raw.timeOfDayHours) ? ((raw.timeOfDayHours % 24) + 24) % 24 : def.timeOfDayHours,
    weather: typeof raw.weather === 'string' ? (raw.weather as SaveData['weather']) : def.weather,
    lastPosition: isRecord(raw.lastPosition) && typeof raw.lastPosition.x === 'number' && typeof raw.lastPosition.y === 'number' && typeof raw.lastPosition.z === 'number'
      ? { x: raw.lastPosition.x, y: raw.lastPosition.y, z: raw.lastPosition.z }
      : null,
    lastHeadingRad: typeof raw.lastHeadingRad === 'number' && Number.isFinite(raw.lastHeadingRad) ? raw.lastHeadingRad : 0,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now()
  };
}

export function loadSaveData(): SaveData {
  try {
    if (typeof localStorage === 'undefined') return createDefaultSave();
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return createDefaultSave();
    return validateAndMigrateSave(JSON.parse(raw));
  } catch {
    return createDefaultSave();
  }
}

export function persistSaveData(save: SaveData): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    save.updatedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

export function resetSaveData(): SaveData {
  const def = createDefaultSave();
  persistSaveData(def);
  return def;
}
