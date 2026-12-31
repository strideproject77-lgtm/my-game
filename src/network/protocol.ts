import type { Quat, Vec3, VehicleVisualConfig } from '../core/types.ts';

export interface NetPlayerState {
  playerId: string;
  name: string;
  vehicleSpecId: string;
  paintColor: string;
  position: Vec3;
  quaternion: Quat;
  velocity: Vec3;
  speedKmh: number;
  rpm: number;
  gear: number;
  steerInput: number;
  brakeLightsOn: boolean;
  lightsOn: boolean;
  updatedAt: number;
}

export interface MarketplaceListing {
  listingId: string;
  sellerId: string;
  sellerName: string;
  vehicleInstanceId: string;
  specId: string;
  vehicleName: string;
  visual: VehicleVisualConfig;
  price: number;
  listedAt: number;
}

export type ClientToServerMessage =
  | { type: 'auth'; token?: string; name: string }
  | { type: 'join_room'; roomId: string; isPrivate?: boolean }
  | { type: 'leave_room' }
  | { type: 'state'; payload: Omit<NetPlayerState, 'playerId' | 'name' | 'updatedAt'> }
  | { type: 'chat'; text: string }
  | { type: 'race_submit'; raceId: string; finishTimeSec: number; driftScore: number; checkpointsHit: number };

export type ServerToClientMessage =
  | { type: 'authed'; playerId: string; token: string; name: string; credits: number; ownedCount: number }
  | { type: 'room_joined'; roomId: string; players: NetPlayerState[] }
  | { type: 'player_joined'; player: NetPlayerState }
  | { type: 'player_left'; playerId: string }
  | { type: 'state'; player: NetPlayerState }
  | { type: 'chat'; from: string; text: string; ts: number }
  | { type: 'race_verified'; raceId: string; accepted: boolean; reason?: string; creditsAwarded: number; newCredits: number }
  | { type: 'error'; message: string };
