import type { VehicleSpec, VehicleState, VehicleVisualConfig } from '../core/types.ts';
import type { ClientToServerMessage, MarketplaceListing, NetPlayerState, ServerToClientMessage } from './protocol.ts';

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  public connected = false;
  public playerId: string | null = null;
  public token: string | null = null;
  public roomId: string | null = null;
  public remotePlayers = new Map<string, NetPlayerState>();
  public statusText = 'Offline';

  public onStatusChange?: (status: string, connected: boolean) => void;
  public onChat?: (from: string, text: string) => void;
  public onRaceVerified?: (msg: { raceId: string; accepted: boolean; creditsAwarded: number; newCredits: number; reason?: string }) => void;

  private lastSendAt = 0;

  private getWsUrl(): string {
    if (typeof window === 'undefined') return 'ws://127.0.0.1:8787/ws';
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  public connect(playerName: string, roomId = 'public-tokyo-1'): void {
    this.disconnect();
    this.statusText = 'Connecting...';
    this.onStatusChange?.(this.statusText, false);

    try {
      const ws = new WebSocket(this.getWsUrl());
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.statusText = `Connected (${roomId})`;
        this.onStatusChange?.(this.statusText, true);
        const savedToken = typeof localStorage !== 'undefined' ? localStorage.getItem('kaze_mp_token') ?? undefined : undefined;
        this.send({ type: 'auth', name: playerName, token: savedToken });
        this.send({ type: 'join_room', roomId });
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
          this.handleServerMessage(msg);
        } catch {
          // Ignore malformed packet
        }
      };

      ws.onerror = () => {
        this.statusText = 'Server unreachable (run npm run server)';
        this.onStatusChange?.(this.statusText, false);
      };

      ws.onclose = () => {
        this.connected = false;
        this.remotePlayers.clear();
        if (this.statusText.startsWith('Connected')) {
          this.statusText = 'Disconnected';
        }
        this.onStatusChange?.(this.statusText, false);
      };
    } catch {
      this.statusText = 'Offline (backend unavailable)';
      this.onStatusChange?.(this.statusText, false);
    }
  }

  public disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.roomId = null;
    this.remotePlayers.clear();
    this.statusText = 'Offline';
    this.onStatusChange?.(this.statusText, false);
  }

  private handleServerMessage(msg: ServerToClientMessage): void {
    if (msg.type === 'authed') {
      this.playerId = msg.playerId;
      this.token = msg.token;
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('kaze_mp_token', msg.token);
      }
    } else if (msg.type === 'room_joined') {
      this.roomId = msg.roomId;
      this.remotePlayers.clear();
      for (const p of msg.players) {
        if (p.playerId !== this.playerId) this.remotePlayers.set(p.playerId, p);
      }
      this.statusText = `Room ${msg.roomId} · ${msg.players.length} online`;
      this.onStatusChange?.(this.statusText, true);
    } else if (msg.type === 'player_joined') {
      if (msg.player.playerId !== this.playerId) this.remotePlayers.set(msg.player.playerId, msg.player);
    } else if (msg.type === 'player_left') {
      this.remotePlayers.delete(msg.playerId);
    } else if (msg.type === 'state') {
      if (msg.player.playerId !== this.playerId) this.remotePlayers.set(msg.player.playerId, msg.player);
    } else if (msg.type === 'chat') {
      this.onChat?.(msg.from, msg.text);
    } else if (msg.type === 'race_verified') {
      this.onRaceVerified?.(msg);
    }
  }

  public send(msg: ClientToServerMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  public broadcastState(state: VehicleState, spec: VehicleSpec, visual: VehicleVisualConfig): void {
    if (!this.connected) return;
    const now = performance.now();
    if (now - this.lastSendAt < 65) return; // ~15Hz network sync
    this.lastSendAt = now;
    this.send({
      type: 'state',
      payload: {
        vehicleSpecId: spec.id,
        paintColor: visual.paintColor,
        position: state.position,
        quaternion: state.quaternion,
        velocity: state.velocity,
        speedKmh: state.speedKmh,
        rpm: state.rpm,
        gear: state.gear,
        steerInput: state.steerInput,
        brakeLightsOn: state.brakeLightsOn,
        lightsOn: state.lightsOn
      }
    });
  }

  public async fetchMarketplace(): Promise<MarketplaceListing[]> {
    const res = await fetch('/api/marketplace');
    if (!res.ok) throw new Error('Marketplace unavailable');
    const data = await res.json();
    return Array.isArray(data.listings) ? data.listings : [];
  }

  public async listVehicle(payload: {
    vehicleInstanceId: string;
    specId: string;
    vehicleName: string;
    visual: VehicleVisualConfig;
    price: number;
  }): Promise<MarketplaceListing> {
    if (!this.token) throw new Error('Connect to server first');
    const res = await fetch('/api/marketplace/list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Listing failed');
    return data.listing;
  }

  public async buyListing(listingId: string): Promise<{ newCredits: number; listing: MarketplaceListing }> {
    if (!this.token) throw new Error('Connect to server first');
    const res = await fetch('/api/marketplace/buy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ listingId })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Purchase failed');
    return data;
  }
}
