export type Drivetrain = 'FWD' | 'RWD' | 'AWD';
export type VehicleClass =
  | 'jdm-sports'
  | 'supercar'
  | 'hypercar'
  | 'muscle'
  | 'sedan'
  | 'suv'
  | 'drift'
  | 'track'
  | 'classic'
  | 'offroad';

export type TireCompound = 'street' | 'sport' | 'semi-slick' | 'slick' | 'drift' | 'offroad';
export type DiffType = 'open' | 'lsd-1way' | 'lsd-1.5way' | 'lsd-2way' | 'welded';
export type SurfaceType = 'asphalt' | 'circuit' | 'wet-asphalt' | 'cobble' | 'gravel' | 'grass' | 'tunnel';
export type WeatherCondition = 'clear' | 'overcast' | 'fog' | 'rain' | 'storm';
export type CameraMode = 'chase' | 'close-chase' | 'hood' | 'cockpit' | 'bumper' | 'free';
export type TransmissionMode = 'auto' | 'manual';
export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';
export type RaceDiscipline = 'street' | 'circuit' | 'highway' | 'drift' | 'drag' | 'time-trial' | 'sprint' | 'touge';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface EngineSpec {
  id: string;
  name: string;
  cylinders: number;
  displacementL: number;
  redlineRpm: number;
  idleRpm: number;
  limiterRpm: number;
  /** Peak torque in Nm (naturally aspirated base before forced induction boost) */
  basePeakTorqueNm: number;
  peakTorqueRpm: number;
  /** Normalized torque curve points [rpmFraction, torqueFraction] */
  torqueCurve: Array<[number, number]>;
  inertia: number; // kg*m^2
  engineBrakingFactor: number;
  aspiration: 'na' | 'turbo' | 'twin-turbo' | 'supercharger';
  maxBoostBar: number;
  turboSpoolRate: number;
  optimalTempC: number;
  overheatTempC: number;
  fuelCapacityL: number;
  baseFuelRate: number; // L/s at full load redline
  soundPitchBase: number;
  exhaustRasp: number;
}

export interface TransmissionSpec {
  gearRatios: number[]; // index 0 = 1st gear, ...
  reverseRatio: number;
  finalDrive: number;
  shiftTimeSec: number;
  efficiency: number;
  diffType: DiffType;
  diffLockPower: number; // 0..1
  diffLockCoast: number; // 0..1
  awdFrontSplit: number; // 0..1 (only used for AWD)
}

export interface SuspensionSpec {
  frontRestLength: number;
  rearRestLength: number;
  frontSpringRate: number; // N/m
  rearSpringRate: number;
  frontDamperBump: number; // N*s/m
  frontDamperRebound: number;
  rearDamperBump: number;
  rearDamperRebound: number;
  frontAntiRoll: number; // N/m
  rearAntiRoll: number;
  rideHeightOffset: number; // m
  maxSteerAngleDeg: number;
  ackermann: number; // 0..1
  camberFrontDeg: number;
  camberRearDeg: number;
}

export interface VehicleBodyDimensions {
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  frontTrack: number;
  rearTrack: number;
  frontWheelRadius: number;
  rearWheelRadius: number;
  frontWheelWidth: number;
  rearWheelWidth: number;
  groundClearance: number;
  cgHeight: number;
  frontWeightDist: number; // 0..1
}

export interface VehicleVisualConfig {
  paintColor: string;
  paintFinish: 'metallic' | 'gloss' | 'matte' | 'pearl' | 'satin';
  rimColor: string;
  caliperColor: string;
  windowTint: number; // 0..0.92
  spoilerStyle: 'none' | 'lip' | 'gt-wing' | 'ducktail' | 'swan-neck';
  frontBumperStyle: 'stock' | 'sport' | 'aero' | 'widebody';
  sideSkirtStyle: 'stock' | 'aero' | 'widebody';
  hoodStyle: 'stock' | 'vented' | 'carbon';
  wheelStyle: '5-spoke' | 'mesh' | 'multi-spoke' | 'deep-dish' | 'aero-disc';
  underglowColor: string; // '' for off
  headlightTint: 'warm' | 'xenon' | 'ice' | 'yellow-gt';
  liveryStyle: 'none' | 'racing-stripe' | 'touge-banner' | 'two-tone' | 'drift-slash';
  liveryColor: string;
}

export interface VehicleTuningConfig {
  engineSwapId: string; // '' for stock engine
  turboLevel: number; // 0..3
  ecuLevel: number; // 0..3
  intakeExhaustLevel: number; // 0..3
  weightReductionLevel: number; // 0..3
  brakeLevel: number; // 0..3
  clutchLevel: number; // 0..3
  tireCompound: TireCompound;
  diffType: DiffType;
  diffLockPower: number; // 0.1..1.0
  diffLockCoast: number; // 0.05..0.9
  finalDriveScale: number; // 0.78..1.25
  rideHeightOffset: number; // -0.07..+0.08
  frontSpringScale: number; // 0.6..1.6
  rearSpringScale: number; // 0.6..1.6
  damperScale: number; // 0.6..1.6
  camberFrontDeg: number; // -6..0
  camberRearDeg: number; // -5..0
  aeroDownforceLevel: number; // 0..3
  brakeBiasFront: number; // 0.5..0.78
  steerAngleKit: boolean; // +14 deg angle kit for drifting
}

export interface VehicleSpec {
  id: string;
  name: string;
  maker: string;
  year: number;
  vehicleClass: VehicleClass;
  drivetrain: Drivetrain;
  massKg: number;
  dragCoefficient: number;
  frontalAreaM2: number;
  downforceFrontCoeff: number;
  downforceRearCoeff: number;
  baseBrakeTorqueNm: number;
  price: number;
  bodyStyle: 'coupe' | 'supercar' | 'hypercar' | 'muscle' | 'sedan' | 'suv' | 'classic' | 'offroad';
  description: string;
  dimensions: VehicleBodyDimensions;
  engine: EngineSpec;
  transmission: TransmissionSpec;
  suspension: SuspensionSpec;
  defaultTireCompound: TireCompound;
  defaultVisual: VehicleVisualConfig;
}

export interface ComputedVehicleSpec {
  base: VehicleSpec;
  engine: EngineSpec;
  transmission: TransmissionSpec;
  suspension: SuspensionSpec;
  massKg: number;
  brakeTorqueNm: number;
  brakeBiasFront: number;
  tireCompound: TireCompound;
  downforceFrontCoeff: number;
  downforceRearCoeff: number;
  dragCoefficient: number;
  peakHorsepower: number;
  peakTorqueNm: number;
  powerToWeightHpPerTon: number;
  estimatedTopSpeedKmh: number;
  ratingPI: number; // Performance Index 100..999
}

export interface WheelTelemetry {
  index: number; // 0=FL, 1=FR, 2=RL, 3=RR
  grounded: boolean;
  compression: number; // 0..1
  suspensionLength: number;
  normalLoadN: number;
  angularVelocity: number; // rad/s
  steerAngle: number; // rad
  slipRatio: number;
  slipAngle: number; // rad
  longitudinalForceN: number;
  lateralForceN: number;
  temperatureC: number;
  wear: number; // 0 = new, 1 = bald
  surface: SurfaceType;
  worldContact: Vec3;
  worldWheelPos: Vec3;
  skidIntensity: number; // 0..1
  spinAngle: number; // rad
}

export interface VehicleState {
  position: Vec3;
  velocity: Vec3; // world space m/s
  angularVelocity: Vec3; // world space rad/s
  quaternion: Quat;
  speedMs: number;
  speedKmh: number;
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  rpm: number;
  throttle: number;
  brake: number;
  clutch: number;
  steerInput: number;
  handbrake: number;
  gear: number; // -1 = R, 0 = N, 1..N = forward
  shiftingTimer: number;
  boostBar: number;
  engineTempC: number;
  fuelL: number;
  engineHealth: number; // 0..1
  transmissionHealth: number; // 0..1
  bodyHealth: number; // 0..1
  absActive: boolean;
  tcsActive: boolean;
  escActive: boolean;
  isDrifting: boolean;
  driftAngleDeg: number;
  driftScoreCurrent: number;
  gForceLong: number;
  gForceLat: number;
  wheelLoadTotalN: number;
  horsepowerNow: number;
  torqueNowNm: number;
  lightsOn: boolean;
  highBeams: boolean;
  brakeLightsOn: boolean;
  reverseLightsOn: boolean;
  hazardLights: boolean;
  hornActive: boolean;
  wheels: WheelTelemetry[];
}

export interface AssistSettings {
  abs: boolean;
  tcs: boolean;
  esc: boolean;
  transmissionMode: TransmissionMode;
  steerSensitivity: number; // 0.4..1.8
  cameraSensitivity: number; // 0.4..1.8
  autoCounterSteer: number; // 0..1 (subtle accessibility assist)
}

export interface ControlBindings {
  throttle: string;
  brake: string;
  left: string;
  right: string;
  handbrake: string;
  shiftUp: string;
  shiftDown: string;
  clutch: string;
  lights: string;
  camera: string;
  reset: string;
  horn: string;
  map: string;
  garage: string;
}

export interface GraphicsSettings {
  preset: QualityPreset;
  shadows: boolean;
  particles: boolean;
  dynamicTraffic: boolean;
  weatherEffects: boolean;
  fovBase: number;
  motionEffects: boolean;
  pixelRatioCap: number;
}

export interface AudioSettings {
  masterVolume: number; // 0..1
  engineVolume: number;
  tireVolume: number;
  environmentVolume: number;
  interiorFilter: boolean;
}

export interface OwnedVehicle {
  instanceId: string;
  specId: string;
  visual: VehicleVisualConfig;
  tuning: VehicleTuningConfig;
  odometerKm: number;
  acquiredAt: number;
  wins: number;
  bestDriftScore: number;
}

export interface RaceRecord {
  raceId: string;
  bestTimeSec: number | null;
  bestDriftScore: number;
  wins: number;
  attempts: number;
}

export interface SaveData {
  version: number;
  playerName: string;
  credits: number;
  xp: number;
  level: number;
  reputation: number;
  ownedVehicles: OwnedVehicle[];
  activeVehicleInstanceId: string;
  raceRecords: Record<string, RaceRecord>;
  assists: AssistSettings;
  controls: ControlBindings;
  graphics: GraphicsSettings;
  audio: AudioSettings;
  totalDistanceKm: number;
  totalDriftPoints: number;
  timeOfDayHours: number;
  weather: WeatherCondition;
  lastPosition: Vec3 | null;
  lastHeadingRad: number;
  updatedAt: number;
}

export interface InputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: number; // 0..1
  clutch: number; // 0..1
  shiftUpPressed: boolean;
  shiftDownPressed: boolean;
  cameraTogglePressed: boolean;
  lightsTogglePressed: boolean;
  highBeamsTogglePressed: boolean;
  resetPressed: boolean;
  horn: boolean;
  freeCamDeltaX: number;
  freeCamDeltaY: number;
  freeCamZoom: number;
  usingTouch: boolean;
  /** Set for the local player's input; enables speed-sensitive steering (AI drivers leave it unset). */
  player?: boolean;
  analogSteer?: boolean;
}

export interface CheckpointDef {
  x: number;
  y: number;
  z: number;
  radius: number;
  headingRad: number;
  label?: string;
}

export interface RaceDefinition {
  id: string;
  name: string;
  discipline: RaceDiscipline;
  district: string;
  description: string;
  laps: number;
  aiCount: number;
  aiDifficulty: number; // 0.5..1.0
  recommendedPI: number;
  entryFee: number;
  rewardCredits: [number, number, number]; // 1st, 2nd, 3rd
  rewardXp: number;
  targetTimeSec?: number;
  targetDriftScore?: number;
  startHeadingRad: number;
  checkpoints: CheckpointDef[];
  roadId: string;
}

export interface RaceCompetitorState {
  id: string;
  name: string;
  isPlayer: boolean;
  isRemote: boolean;
  lap: number;
  checkpointIndex: number;
  progressScore: number;
  finished: boolean;
  finishTimeSec: number | null;
  penaltiesSec: number;
  position: number;
  driftScore: number;
  vehicleName: string;
}

export interface RaceResultSummary {
  raceId: string;
  raceName: string;
  discipline: RaceDiscipline;
  position: number;
  totalRacers: number;
  totalTimeSec: number;
  bestLapSec: number | null;
  penaltiesSec: number;
  driftScore: number;
  creditsEarned: number;
  xpEarned: number;
  newRecord: boolean;
  standings: RaceCompetitorState[];
}

export interface WorldLandmark {
  id: string;
  name: string;
  kind: 'garage' | 'dealership' | 'workshop' | 'gas-station' | 'parking' | 'circuit' | 'shrine' | 'overlook';
  x: number;
  y: number;
  z: number;
  district: string;
}

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  kind: 'building' | 'pillar' | 'wall' | 'barrier';
}
