import * as THREE from 'three';
import { disposePBRTextureCache } from '../graphics/PBRMaterialLibrary.ts';
import { AudioEngine } from '../audio/AudioEngine.ts';
import { EventBus } from '../core/events.ts';
import { clamp, quatGetYaw } from '../core/math.ts';
import { loadSaveData, persistSaveData, resetSaveData } from '../core/storage.ts';
import type {
  CameraMode,
  ComputedVehicleSpec,
  InputState,
  OwnedVehicle,
  RaceDefinition,
  RaceResultSummary,
  SaveData,
  Vec3,
  VehicleSpec,
  VehicleTuningConfig,
  VehicleVisualConfig,
  WeatherCondition
} from '../core/types.ts';
import { CameraSystem } from '../graphics/CameraSystem.ts';
import { ParticleSystem } from '../graphics/Particles.ts';
import { GameRenderer } from '../graphics/Renderer.ts';
import { RoadSurfaceEffects } from '../graphics/RoadSurfaceEffects.ts';
import { InputManager } from '../input/InputManager.ts';
import { MultiplayerClient } from '../network/MultiplayerClient.ts';
import { VehiclePhysics } from '../physics/VehiclePhysics.ts';
import { WorldCollider } from '../physics/WorldCollider.ts';
import { AIController } from '../racing/AIController.ts';
import { buildRaceCatalog } from '../racing/RaceCatalog.ts';
import { RaceManager } from '../racing/RaceManager.ts';
import { computeVehicleSpec } from '../vehicles/TuningSystem.ts';
import { createStockTuning, getVehicleSpecById, VEHICLE_CATALOG } from '../vehicles/VehicleCatalog.ts';
import { buildVehicleRig, syncVehicleRig, VehicleRig } from '../vehicles/VehicleMeshBuilder.ts';
import { RoadNetwork } from '../world/RoadNetwork.ts';
import { TrafficAI } from '../world/TrafficAI.ts';
import { WeatherSystem } from '../world/WeatherSystem.ts';
import { WorldMap } from '../world/WorldMap.ts';
import { WorldEnvironment } from '../world/WorldEnvironment.ts';
import { GrassField } from '../world/GrassField.ts';
import { WorldStreaming } from '../world/WorldStreaming.ts';

interface AIRacer {
  id: string;
  name: string;
  spec: ComputedVehicleSpec;
  physics: VehiclePhysics;
  controller: AIController;
  rig: VehicleRig;
}

const AI_ROSTER = [
  { name: 'Kenji Takahashi', specId: 'ronin-d180', color: '#1e88e5' },
  { name: 'Yuki Sato', specId: 'kuro-sedan-rs', color: '#e5e7eb' },
  { name: 'Ren Kurokawa', specId: 'hayabusa-v10', color: '#f59e0b' },
  { name: 'Haru Tanaka', specId: 'ironclad-v8', color: '#10b981' },
  { name: 'Sora Watanabe', specId: 'akira-s90', color: '#ef4444' }
];

export class GameEngine {
  public readonly events = new EventBus();
  public save: SaveData;
  public readonly roadNetwork: RoadNetwork;
  public readonly worldMap: WorldMap;
  public readonly weather: WeatherSystem;
  public readonly worldCollider: WorldCollider;
  public readonly worldStreaming: WorldStreaming;
  public readonly worldEnvironment: WorldEnvironment;
  private readonly grass: GrassField;
  public readonly traffic: TrafficAI;
  public readonly renderer: GameRenderer;
  public readonly cameraSystem: CameraSystem;
  public readonly particles: ParticleSystem;
  public readonly roadSurfaceEffects: RoadSurfaceEffects;
  public readonly audio: AudioEngine;
  public readonly input: InputManager;
  public readonly races: RaceDefinition[];
  public readonly raceManager = new RaceManager();
  public readonly multiplayer = new MultiplayerClient();

  public activeSpec!: ComputedVehicleSpec;
  public activeOwned!: OwnedVehicle;
  public playerPhysics!: VehiclePhysics;
  public playerRig!: VehicleRig;

  public aiRacers: AIRacer[] = [];
  private remoteRigs = new Map<string, { rig: VehicleRig; specId: string; lastX: number; lastY: number; lastZ: number }>();
  private aiGroup = new THREE.Group();
  private remoteGroup = new THREE.Group();

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private accumulator = 0;
  private readonly fixedDt = 1 / 120; // Crisp 120Hz vehicle physics simulation
  private saveCooldown = 0;
  private lastToast = '';
  private toastTimer = 0;
  private fpsSmooth = 60;
  private frameCounter = 0;
  private fpsTimer = 0;
  private driftBanked = false;
  private lastCheckpointRendered = -1;
  private disposed = false;

  public onTelemetry?: (engine: GameEngine) => void;
  public onRaceResult?: (result: RaceResultSummary) => void;
  public onToast?: (msg: string) => void;
  public onFps?: (fps: number) => void;

  constructor(container: HTMLElement) {
    this.save = loadSaveData();
    this.roadNetwork = new RoadNetwork('highway');
    this.worldMap = new WorldMap(this.roadNetwork);
    this.weather = new WeatherSystem(16.4, this.save.weather);
    // Kaze Horizon opens in warm late-afternoon light, which gives long shadows and depth.
    this.save.timeOfDayHours = 16.4;
    this.worldCollider = new WorldCollider(this.worldMap, this.weather);
    this.renderer = new GameRenderer(container, this.save.graphics);
    this.worldStreaming = new WorldStreaming(this.worldMap);
    this.worldEnvironment = new WorldEnvironment(this.worldMap);
    this.grass = new GrassField(this.worldMap, (x, z) => this.worldStreaming.terrainHeightAt(x, z));
    this.traffic = new TrafficAI(this.roadNetwork, this.save.graphics.dynamicTraffic ? 24 : 0);
    this.cameraSystem = new CameraSystem();
    this.particles = new ParticleSystem();
    this.roadSurfaceEffects = new RoadSurfaceEffects();
    this.particles.setEnabled(this.save.graphics.particles);
    this.audio = new AudioEngine();
    this.input = new InputManager(this.save.controls);
    this.races = buildRaceCatalog(this.roadNetwork).filter((race) => race.checkpoints.length > 0);

    this.renderer.scene.add(this.worldStreaming.group);
    this.renderer.scene.add(this.worldEnvironment.group);
    this.renderer.scene.add(this.grass.mesh);
    this.renderer.scene.add(this.traffic.group);
    this.renderer.scene.add(this.aiGroup);
    this.renderer.scene.add(this.remoteGroup);
    this.renderer.scene.add(this.particles.group);
    this.renderer.scene.add(this.roadSurfaceEffects.group);

    this.loadActiveVehicle(true);

    // Unlock Web Audio on first user interaction
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    window.addEventListener('resize', () => this.renderer.resize());

    // Multiplayer callbacks
    this.multiplayer.onRaceVerified = (msg) => {
      if (msg.accepted) {
        this.save.credits = msg.newCredits;
        this.notify(`Server verified race: +¥${msg.creditsAwarded.toLocaleString()}`);
        this.saveNow();
      }
    };
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.stepFrame(rawDt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public notify(msg: string): void {
    this.lastToast = msg;
    this.toastTimer = 3.2;
    this.onToast?.(msg);
  }

  public getActiveOwned(): OwnedVehicle {
    const found = this.save.ownedVehicles.find((v) => v.instanceId === this.save.activeVehicleInstanceId);
    return found ?? this.save.ownedVehicles[0];
  }

  public loadActiveVehicle(useSavedSpawn = false): void {
    this.activeOwned = this.getActiveOwned();
    const base = getVehicleSpecById(this.activeOwned.specId);
    this.activeSpec = computeVehicleSpec(base, this.activeOwned.tuning);

    let spawnPos: Vec3;
    let spawnYaw = 0;

    // A position saved in the old, larger map may now be in the middle of a hillside.
    const saved = this.save.lastPosition;
    if (useSavedSpawn && saved && this.roadNetwork.findNearestRoad(saved.x, saved.z, 20)) {
      const g = this.worldMap.sampleHeight(saved.x, saved.z).height;
      spawnPos = { x: saved.x, y: Math.max(g + 1.0, saved.y), z: saved.z };
      spawnYaw = this.save.lastHeadingRad;
    } else if (this.playerPhysics) {
      spawnPos = { ...this.playerPhysics.state.position };
      spawnPos.y += 0.35;
      spawnYaw = this.playerPhysics.getHeadingRad();
    } else {
      // Clean scenic spawn facing Shinjuku Neon Loop straightaway
      const road = this.roadNetwork.getRoad('city-ring')!;
      const s = this.roadNetwork.sampleRoadAtT(road, 0.01);
      spawnPos = { x: s.x, y: s.y + 1.0, z: s.z };
      spawnYaw = this.roadNetwork.getHeadingFromSample(s);
    }

    if (!this.playerPhysics) {
      this.playerPhysics = new VehiclePhysics(this.activeSpec, spawnPos, spawnYaw);
    } else {
      this.playerPhysics.setSpec(this.activeSpec);
      if (useSavedSpawn) {
        this.playerPhysics.resetTo(spawnPos, spawnYaw, true);
      }
    }

    // Rebuild 3D rig reflecting paint, body kit, hood, spoiler, rims, livery, lighting
    if (this.playerRig) {
      this.renderer.scene.remove(this.playerRig.root);
    }
    this.playerRig = buildVehicleRig(base, this.activeOwned.visual, true);
    this.renderer.scene.add(this.playerRig.root);
    syncVehicleRig(this.playerRig, this.playerPhysics.state, base, this.weather.getLighting().nightFactor);
  }

  public rebuildPlayerMeshAndPhysics(): void {
    this.loadActiveVehicle(false);
    this.saveNow();
  }

  public switchActiveVehicle(instanceId: string): void {
    if (!this.save.ownedVehicles.some((v) => v.instanceId === instanceId)) return;
    this.save.activeVehicleInstanceId = instanceId;
    this.activeOwned = this.getActiveOwned();
    const base = getVehicleSpecById(this.activeOwned.specId);
    this.activeSpec = computeVehicleSpec(base, this.activeOwned.tuning);
    const pos = { ...this.playerPhysics.state.position };
    pos.y += 0.5;
    const yaw = this.playerPhysics.getHeadingRad();
    this.playerPhysics.setSpec(this.activeSpec);
    this.playerPhysics.resetTo(pos, yaw, true);
    this.renderer.scene.remove(this.playerRig.root);
    this.playerRig = buildVehicleRig(base, this.activeOwned.visual, true);
    this.renderer.scene.add(this.playerRig.root);
    this.saveNow();
    this.notify(`Switched to ${base.name} (PI ${this.activeSpec.ratingPI})`);
  }

  public buyVehicle(spec: VehicleSpec): { ok: boolean; message: string } {
    if (this.save.credits < spec.price) {
      return { ok: false, message: `Need ¥${(spec.price - this.save.credits).toLocaleString()} more` };
    }
    this.save.credits -= spec.price;
    const instId = `veh_${spec.id}_${Date.now()}`;
    this.save.ownedVehicles.push({
      instanceId: instId,
      specId: spec.id,
      visual: { ...spec.defaultVisual },
      tuning: createStockTuning(spec),
      odometerKm: 0,
      acquiredAt: Date.now(),
      wins: 0,
      bestDriftScore: 0
    });
    this.save.activeVehicleInstanceId = instId;
    this.switchActiveVehicle(instId);
    this.saveNow();
    return { ok: true, message: `Purchased ${spec.name}!` };
  }

  public updateVisual(partial: Partial<VehicleVisualConfig>): void {
    Object.assign(this.activeOwned.visual, partial);
    const base = getVehicleSpecById(this.activeOwned.specId);
    this.renderer.scene.remove(this.playerRig.root);
    this.playerRig = buildVehicleRig(base, this.activeOwned.visual, true);
    this.renderer.scene.add(this.playerRig.root);
    this.saveNow();
  }

  public applyTuningChange(partial: Partial<VehicleTuningConfig>, cost = 0): boolean {
    if (cost > 0 && this.save.credits < cost) {
      this.notify(`Insufficient credits (need ¥${cost.toLocaleString()})`);
      return false;
    }
    if (cost > 0) this.save.credits -= cost;
    Object.assign(this.activeOwned.tuning, partial);
    const base = getVehicleSpecById(this.activeOwned.specId);
    this.activeSpec = computeVehicleSpec(base, this.activeOwned.tuning);
    this.playerPhysics.setSpec(this.activeSpec);
    this.saveNow();
    return true;
  }

  public fastTravel(x: number, z: number, headingRad = 0, label?: string): void {
    const h = this.worldMap.sampleHeight(x, z).height;
    this.playerPhysics.resetTo({ x, y: h + 1.0, z }, headingRad, false);
    this.saveNow();
    if (label) this.notify(`Fast traveled to ${label}`);
  }

  public setWeather(condition: WeatherCondition): void {
    this.weather.setWeather(condition);
    this.save.weather = condition;
    this.saveNow();
  }

  public setTimeOfDay(hour: number): void {
    this.weather.setTime(hour);
    this.save.timeOfDayHours = hour;
    this.saveNow();
  }

  public setCameraMode(mode?: CameraMode): CameraMode {
    const next = mode ? (this.cameraSystem.setMode(mode), mode) : this.cameraSystem.cycleMode();
    this.notify(`Camera: ${next.toUpperCase()}`);
    return next;
  }

  public startRace(race: RaceDefinition): void {
    this.clearAIRacers();
    const road = this.roadNetwork.getRoad(race.roadId);
    const cp0 = race.checkpoints[0];
    if (!cp0 || !road) return;

    const rightX = Math.cos(cp0.headingRad);
    const rightZ = -Math.sin(cp0.headingRad);
    const fwdX = Math.sin(cp0.headingRad);
    const fwdZ = Math.cos(cp0.headingRad);

    // Place player on starting grid
    const playerStart: Vec3 = {
      x: cp0.x - fwdX * 6 + rightX * (race.aiCount > 0 ? -3.2 : 0),
      y: cp0.y + 1.0,
      z: cp0.z - fwdZ * 6 + rightZ * (race.aiCount > 0 ? -3.2 : 0)
    };
    this.playerPhysics.resetTo(playerStart, cp0.headingRad, true);

    // Spawn real physics-driven AI opponents
    const aiNames: Array<{ id: string; name: string; vehicleName: string }> = [];
    for (let i = 0; i < race.aiCount; i++) {
      const profile = AI_ROSTER[i % AI_ROSTER.length];
      const base = getVehicleSpecById(profile.specId);
      const tuning = createStockTuning(base);
      // Scale rival performance slightly toward recommended race PI
      if (race.recommendedPI > 600) {
        tuning.turboLevel = 2;
        tuning.ecuLevel = 2;
        tuning.tireCompound = 'semi-slick';
      }
      const computed = computeVehicleSpec(base, tuning);
      const row = Math.floor((i + 1) / 2);
      const side = (i + 1) % 2 === 1 ? 3.2 : -3.2;
      const startPos: Vec3 = {
        x: cp0.x - fwdX * (6 + row * 8.5) + rightX * side,
        y: cp0.y + 1.0,
        z: cp0.z - fwdZ * (6 + row * 8.5) + rightZ * side
      };
      const phys = new VehiclePhysics(computed, startPos, cp0.headingRad);
      const rig = buildVehicleRig(base, { ...base.defaultVisual, paintColor: profile.color }, false);
      this.aiGroup.add(rig.root);
      const ctrl = new AIController(this.roadNetwork, road, race.aiDifficulty + (i - 1) * 0.04, side * 0.4, 0.01);
      const id = `ai_${i}`;
      this.aiRacers.push({ id, name: profile.name, spec: computed, physics: phys, controller: ctrl, rig });
      aiNames.push({ id, name: profile.name, vehicleName: base.name });
    }

    this.raceManager.startRace(race, this.save.playerName, this.activeSpec.base.name, aiNames);
    this.lastCheckpointRendered = -1;
    this.worldStreaming.showRaceCheckpoints(race, this.raceManager.getPlayerCheckpointIndex());
    this.traffic.setEnabled(false); // Clear casual traffic during sanctioned race
    this.notify(`Race: ${race.name}`);
  }

  public quitRace(): void {
    this.raceManager.cancelRace();
    this.clearAIRacers();
    this.worldStreaming.showRaceCheckpoints(null, 0);
    this.traffic.setEnabled(this.save.graphics.dynamicTraffic);
    this.notify('Returned to free roam');
  }

  private clearAIRacers(): void {
    for (const a of this.aiRacers) {
      this.aiGroup.remove(a.rig.root);
    }
    this.aiRacers = [];
  }

  public resetToNearestRoad(): void {
    const pos = this.playerPhysics.state.position;
    const nearest = this.roadNetwork.findNearestRoad(pos.x, pos.z, 250);
    if (nearest) {
      const yaw = this.roadNetwork.getHeadingFromSample(nearest.sample);
      this.playerPhysics.resetTo({ x: nearest.sample.x, y: nearest.sample.y + 1.0, z: nearest.sample.z }, yaw, true);
      this.notify(`Reset onto ${nearest.road.name}`);
    } else {
      const road = this.roadNetwork.getRoad('city-ring')!;
      const s = this.roadNetwork.sampleRoadAtT(road, 0.01);
      this.playerPhysics.resetTo({ x: s.x, y: s.y + 1.0, z: s.z }, this.roadNetwork.getHeadingFromSample(s), true);
      this.notify('Reset to Shinjuku Hub');
    }
  }

  public saveNow(): void {
    if (this.playerPhysics) {
      this.save.lastPosition = { ...this.playerPhysics.state.position };
      this.save.lastHeadingRad = this.playerPhysics.getHeadingRad();
    }
    this.save.timeOfDayHours = this.weather.timeOfDayHours;
    this.save.weather = this.weather.condition;
    persistSaveData(this.save);
  }

  public resetAllProgress(): void {
    this.save = resetSaveData();
    this.weather.setTime(this.save.timeOfDayHours);
    this.weather.setWeather(this.save.weather);
    this.loadActiveVehicle(false);
    this.notify('Progress reset to default');
  }

  public applyGraphicsSettings(): void {
    this.renderer.applyQuality(this.save.graphics);
    this.particles.setEnabled(this.save.graphics.particles);
    if (this.raceManager.phase === 'idle') {
      this.traffic.setEnabled(this.save.graphics.dynamicTraffic);
    }
    this.saveNow();
  }

  public stepFrame(rawDt: number): void {
    this.frameCounter++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.fpsSmooth = Math.round(this.frameCounter / this.fpsTimer);
      this.frameCounter = 0;
      this.fpsTimer = 0;
      this.onFps?.(this.fpsSmooth);
    }

    if (this.toastTimer > 0) this.toastTimer -= rawDt;

    const input = this.input.sample();
    if (input.cameraTogglePressed) this.setCameraMode();
    if (input.lightsTogglePressed) {
      this.playerPhysics.state.lightsOn = !this.playerPhysics.state.lightsOn;
      this.notify(`Lights: ${this.playerPhysics.state.lightsOn ? 'ON' : 'OFF'}`);
    }
    if (input.highBeamsTogglePressed) {
      this.playerPhysics.state.highBeams = !this.playerPhysics.state.highBeams;
      this.notify(`High Beams: ${this.playerPhysics.state.highBeams ? 'ON' : 'OFF'}`);
    }
    if (input.resetPressed) this.resetToNearestRoad();
    this.playerPhysics.state.hornActive = input.horn;

    // Step dynamic weather & day/night cycle
    this.weather.step(rawDt, false);
    const lighting = this.weather.getLighting();

    // During race countdown hold brakes on starting grid
    const raceFrozen = this.raceManager.phase === 'countdown';
    const driveInput: InputState = raceFrozen
      ? { ...input, throttle: 0, brake: 1, handbrake: 1 }
      : input;

    // Fixed-timestep 120Hz physics accumulator
    this.accumulator = Math.min(this.accumulator + rawDt, 0.08);
    let substeps = 0;
    const prevDrift = this.playerPhysics.state.driftScoreCurrent;

    while (this.accumulator >= this.fixedDt && substeps < 8) {
      this.playerPhysics.step(driveInput, this.save.assists, this.worldCollider, this.fixedDt);

      // Step AI race competitors with real physics
      if (this.aiRacers.length > 0) {
        const allPos = [
          { x: this.playerPhysics.state.position.x, z: this.playerPhysics.state.position.z },
          ...this.aiRacers.map((a) => ({ x: a.physics.state.position.x, z: a.physics.state.position.z }))
        ];
        for (const a of this.aiRacers) {
          const aiInput = raceFrozen
            ? { ...driveInput, throttle: 0, brake: 1, handbrake: 1 }
            : a.controller.computeInput(a.physics.state, allPos, this.fixedDt);
          a.physics.step(aiInput, { abs: true, tcs: true, esc: true, transmissionMode: 'auto', steerSensitivity: 1, cameraSensitivity: 1, autoCounterSteer: 0 }, this.worldCollider, this.fixedDt);

          // Soft car-to-car collision between player and AI rival
          const dx = this.playerPhysics.state.position.x - a.physics.state.position.x;
          const dz = this.playerPhysics.state.position.z - a.physics.state.position.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.05 && d < 2.8) {
            const nx = dx / d;
            const nz = dz / d;
            this.playerPhysics.resolveCollision({ x: nx, y: 0, z: nz }, (2.8 - d) * 0.5, 0.35, 0.15);
            a.physics.resolveCollision({ x: -nx, y: 0, z: -nz }, (2.8 - d) * 0.5, 0.35, 0.15);
          }
        }
      }

      this.accumulator -= this.fixedDt;
      substeps++;
    }

    // Track odometer & free-roam drift rewards
    const distDeltaKm = (this.playerPhysics.state.speedMs * rawDt) / 1000;
    this.save.totalDistanceKm += distDeltaKm;
    this.activeOwned.odometerKm += distDeltaKm;

    if (!this.playerPhysics.state.isDrifting && prevDrift > 180 && !this.driftBanked) {
      const pts = Math.round(prevDrift);
      this.save.totalDriftPoints += pts;
      if (pts > this.activeOwned.bestDriftScore) this.activeOwned.bestDriftScore = pts;
      const bonus = Math.round(pts * 0.4);
      this.save.credits += bonus;
      this.notify(`Drift banked: ${pts.toLocaleString()} pts (+¥${bonus.toLocaleString()})`);
      this.driftBanked = true;
    } else if (this.playerPhysics.state.isDrifting) {
      this.driftBanked = false;
    }

    // Ambient traffic collision interaction
    const trafficHits = this.traffic.step(rawDt, this.playerPhysics.state.position);
    for (const th of trafficHits) {
      const dx = this.playerPhysics.state.position.x - th.pos.x;
      const dz = this.playerPhysics.state.position.z - th.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05 && dist < th.radius + 1.05) {
        this.playerPhysics.resolveCollision({ x: dx / dist, y: 0, z: dz / dist }, th.radius + 1.05 - dist, 0.38, 0.25);
      }
    }

    // Step RaceManager
    if (this.raceManager.activeRace && this.raceManager.phase !== 'idle') {
      const result = this.raceManager.step(
        rawDt,
        this.playerPhysics.state,
        this.aiRacers.map((a) => ({ id: a.id, pos: a.physics.state.position }))
      );
      const cpIdx = this.raceManager.getPlayerCheckpointIndex();
      if (cpIdx !== this.lastCheckpointRendered) {
        this.lastCheckpointRendered = cpIdx;
        this.worldStreaming.showRaceCheckpoints(this.raceManager.activeRace, cpIdx);
      }
      if (result) {
        this.save.credits += result.creditsEarned;
        this.save.xp += result.xpEarned;
        const newLevel = 1 + Math.floor(this.save.xp / 1200);
        if (newLevel > this.save.level) this.save.level = newLevel;
        if (result.position === 1) this.activeOwned.wins += 1;

        const rec = this.save.raceRecords[result.raceId] ?? {
          raceId: result.raceId,
          bestTimeSec: null,
          bestDriftScore: 0,
          wins: 0,
          attempts: 0
        };
        rec.attempts += 1;
        if (result.position === 1) rec.wins += 1;
        if (rec.bestTimeSec === null || result.totalTimeSec < rec.bestTimeSec) {
          rec.bestTimeSec = result.totalTimeSec;
          result.newRecord = true;
        }
        if (result.driftScore > rec.bestDriftScore) {
          rec.bestDriftScore = result.driftScore;
          if (result.discipline === 'drift') result.newRecord = true;
        }
        this.save.raceRecords[result.raceId] = rec;
        this.saveNow();

        // Also submit to authoritative multiplayer server when connected
        if (this.multiplayer.connected) {
          this.multiplayer.send({
            type: 'race_submit',
            raceId: result.raceId,
            finishTimeSec: result.totalTimeSec,
            driftScore: result.driftScore,
            checkpointsHit: this.raceManager.activeRace.checkpoints.length
          });
        }
        this.onRaceResult?.(result);
      }
    }

    // Sync 3D visuals
    syncVehicleRig(this.playerRig, this.playerPhysics.state, this.activeSpec.base, lighting.nightFactor);
    for (const a of this.aiRacers) {
      syncVehicleRig(a.rig, a.physics.state, a.spec.base, lighting.nightFactor);
    }

    // Sync real online remote players with smooth interpolation
    this.syncRemotePlayers(rawDt, lighting.nightFactor);
    this.multiplayer.broadcastState(this.playerPhysics.state, this.activeSpec.base, this.activeOwned.visual);

    // Update environment lighting, wet road reflectivity, particles, camera & audio
    this.renderer.updateLighting(lighting, this.playerPhysics.state.position);
    this.worldStreaming.updateEnvironment(this.weather.wetness, lighting.nightFactor);
    this.roadSurfaceEffects.update(this.playerPhysics.state, rawDt, this.weather.wetness);
    const preset = this.save.graphics.preset;
    this.grass.setRadius(preset === 'low' ? 0 : preset === 'medium' ? 40 : 55);
    this.grass.update(this.playerPhysics.state.position.x, this.playerPhysics.state.position.z, rawDt);
    this.particles.update(this.playerPhysics.state, this.save.graphics.weatherEffects ? this.weather.rainIntensity : 0, rawDt, this.weather.wetness);
    this.cameraSystem.update(
      this.renderer.camera,
      this.playerPhysics.state,
      this.activeSpec.base,
      input,
      this.save.graphics,
      (x, z) => this.worldMap.sampleHeight(x, z).height,
      this.save.assists.cameraSensitivity,
      rawDt
    );
    this.audio.update(
      this.playerPhysics.state,
      this.activeSpec,
      this.playerPhysics.audioEvents,
      this.weather.rainIntensity,
      this.cameraSystem.isInterior(),
      this.save.audio
    );

    // Render frame
    this.renderer.render(this.playerPhysics.state.speedKmh, this.save.graphics.motionEffects);

    // Update telemetry HUD
    this.onTelemetry?.(this);

    // Periodic autosave
    this.saveCooldown += rawDt;
    if (this.saveCooldown >= 8) {
      this.saveCooldown = 0;
      this.saveNow();
    }
  }

  private syncRemotePlayers(dt: number, nightFactor: number): void {
    const activeIds = new Set<string>();
    for (const [id, rp] of this.multiplayer.remotePlayers) {
      activeIds.add(id);
      let entry = this.remoteRigs.get(id);
      if (!entry || entry.specId !== rp.vehicleSpecId) {
        if (entry) this.remoteGroup.remove(entry.rig.root);
        const spec = getVehicleSpecById(rp.vehicleSpecId);
        const rig = buildVehicleRig(spec, { ...spec.defaultVisual, paintColor: rp.paintColor }, false);
        this.remoteGroup.add(rig.root);
        entry = { rig, specId: rp.vehicleSpecId, lastX: rp.position.x, lastY: rp.position.y, lastZ: rp.position.z };
        this.remoteRigs.set(id, entry);
      }
      const k = clamp(dt * 12, 0, 1);
      entry.lastX += (rp.position.x - entry.lastX) * k;
      entry.lastY += (rp.position.y - entry.lastY) * k;
      entry.lastZ += (rp.position.z - entry.lastZ) * k;
      entry.rig.bodyGroup.position.set(entry.lastX, entry.lastY, entry.lastZ);
      entry.rig.bodyGroup.quaternion.set(rp.quaternion.x, rp.quaternion.y, rp.quaternion.z, rp.quaternion.w);
      entry.rig.brakeLightsMat.emissiveIntensity = rp.brakeLightsOn ? 3.5 : rp.lightsOn ? 0.8 : 0.08;
      entry.rig.headLightMat.emissiveIntensity = rp.lightsOn ? 2.6 * (0.4 + nightFactor * 0.8) : 0;
    }

    for (const [id, entry] of this.remoteRigs) {
      if (!activeIds.has(id)) {
        this.remoteGroup.remove(entry.rig.root);
        this.remoteRigs.delete(id);
      }
    }
  }

  public getDistrictName(): string {
    const p = this.playerPhysics.state.position;
    if (this.roadNetwork.area === 'highway') return 'Sunset Highway';
    if (p.z < -120 && p.x > -300) return 'Mount Kaze Touge';
    if (p.x < -300 && p.z < -330) return 'Alpine Ridge Highway';
    if (p.x > 700 && p.z > 170 && p.z < 680) return 'East Coast Run';
    if (p.x > 330 && p.z > 20 && p.z < 460) return 'Kaze GP Circuit';
    if (p.x < -300 && p.z > 120 && p.z < 700) return 'Hinoki Forest Shrine';
    if (p.z > 700 && p.x < 500) return 'South Valley Rally';
    if (p.z > 420 && Math.abs(p.x - 20) < 220) return 'Harbor Industrial Port';
    if (Math.hypot(p.x, p.z - 160) < 310) return 'Shinjuku Neon District';
    return 'Wangan Bay Coast';
  }

  public getFps(): number {
    return this.fpsSmooth;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.saveNow();
    this.multiplayer.disconnect();
    this.audio.dispose();
    this.roadSurfaceEffects.dispose();
    this.worldEnvironment.dispose();
    this.grass.dispose();
    this.input.dispose();
    this.renderer.dispose();
    disposePBRTextureCache();
  }
}
