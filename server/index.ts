import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { ClientToServerMessage, MarketplaceListing, NetPlayerState, ServerToClientMessage } from '../src/network/protocol.ts';

interface AccountRecord {
  playerId: string;
  token: string;
  name: string;
  credits: number;
  ownedVehicleIds: string[];
  createdAt: number;
}

interface ServerDB {
  accounts: Record<string, AccountRecord>;
  listings: MarketplaceListing[];
}

export interface RunningGameServer {
  port: number;
  close: () => Promise<void>;
}

const MAX_PLAUSIBLE_SPEED_MS = 145; // ~522 km/h anti-cheat hard ceiling
const RACE_REWARD_MAP: Record<string, number> = {
  'shinjuku-street': 28000,
  'kaze-gp': 48000,
  'wangan-highway': 62000,
  'touge-battle': 38000,
  'touge-drift': 42000,
  'harbor-drag': 25000,
  'hinoki-time-trial': 30000
};

function loadDb(dbPath: string): ServerDB {
  try {
    if (fs.existsSync(dbPath)) {
      return JSON.parse(fs.readFileSync(dbPath, 'utf8')) as ServerDB;
    }
  } catch {
    // Recreate empty DB if corrupted
  }
  return { accounts: {}, listings: [] };
}

function saveDbAtomic(dbPath: string, db: ServerDB): void {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${dbPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, dbPath);
}

export function createGameServer(options: { port?: number; dbPath?: string } = {}): Promise<RunningGameServer> {
  const port = options.port ?? Number(process.env.PORT || 8787);
  const dbPath = options.dbPath ?? path.resolve(process.cwd(), 'server/data/db.json');
  const db = loadDb(dbPath);

  const clients = new Map<WebSocket, { playerId?: string; name: string; roomId?: string; lastState?: NetPlayerState }>();
  const rooms = new Map<string, Set<WebSocket>>();

  const findAccountByToken = (token: string | undefined): AccountRecord | undefined => {
    if (!token) return undefined;
    return Object.values(db.accounts).find((a) => a.token === token);
  };

  const broadcastRoom = (roomId: string, msg: ServerToClientMessage, except?: WebSocket) => {
    const members = rooms.get(roomId);
    if (!members) return;
    const raw = JSON.stringify(msg);
    for (const sock of members) {
      if (sock !== except && sock.readyState === WebSocket.OPEN) {
        sock.send(raw);
      }
    }
  };

  const leaveCurrentRoom = (ws: WebSocket) => {
    const meta = clients.get(ws);
    if (!meta?.roomId) return;
    const set = rooms.get(meta.roomId);
    if (set) {
      set.delete(ws);
      if (meta.playerId) broadcastRoom(meta.roomId, { type: 'player_left', playerId: meta.playerId }, ws);
      if (set.size === 0) rooms.delete(meta.roomId);
    }
    meta.roomId = undefined;
  };

  const readJsonBody = (req: http.IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 64_000) req.destroy(new Error('Body too large'));
      });
      req.on('end', () => {
        try {
          resolve(body ? (JSON.parse(body) as Record<string, unknown>) : {});
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });

  const sendJson = (res: http.ServerResponse, code: number, data: unknown) => {
    res.writeHead(code, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
    });
    res.end(JSON.stringify(data));
  };

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {});
      return;
    }

    const url = req.url || '/';

    if (req.method === 'GET' && url === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        rooms: rooms.size,
        onlinePlayers: clients.size,
        listings: db.listings.length
      });
      return;
    }

    if (req.method === 'GET' && url === '/api/marketplace') {
      sendJson(res, 200, { listings: db.listings });
      return;
    }

    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (req.method === 'POST' && url === '/api/marketplace/list') {
      const acc = findAccountByToken(bearerToken);
      if (!acc) {
        sendJson(res, 401, { error: 'Unauthorized' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const vehicleInstanceId = String(body.vehicleInstanceId || '').slice(0, 80);
        const specId = String(body.specId || '').slice(0, 60);
        const vehicleName = String(body.vehicleName || specId).slice(0, 64);
        const price = Math.round(Number(body.price));

        if (!vehicleInstanceId || !specId || !Number.isFinite(price) || price < 1000 || price > 10_000_000) {
          sendJson(res, 400, { error: 'Invalid listing parameters' });
          return;
        }
        // Prevent duplicate listings of the same vehicle instance
        if (db.listings.some((l) => l.vehicleInstanceId === vehicleInstanceId)) {
          sendJson(res, 409, { error: 'Vehicle is already listed' });
          return;
        }

        const listing: MarketplaceListing = {
          listingId: `lst_${crypto.randomBytes(6).toString('hex')}`,
          sellerId: acc.playerId,
          sellerName: acc.name,
          vehicleInstanceId,
          specId,
          vehicleName,
          visual: body.visual as MarketplaceListing['visual'],
          price,
          listedAt: Date.now()
        };
        db.listings.unshift(listing);
        saveDbAtomic(dbPath, db);
        sendJson(res, 201, { listing });
      } catch {
        sendJson(res, 400, { error: 'Malformed JSON body' });
      }
      return;
    }

    if (req.method === 'POST' && url === '/api/marketplace/buy') {
      const buyer = findAccountByToken(bearerToken);
      if (!buyer) {
        sendJson(res, 401, { error: 'Unauthorized' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const listingId = String(body.listingId || '');
        const idx = db.listings.findIndex((l) => l.listingId === listingId);
        if (idx === -1) {
          sendJson(res, 404, { error: 'Listing not found or already sold' });
          return;
        }
        const listing = db.listings[idx];
        if (listing.sellerId === buyer.playerId) {
          sendJson(res, 400, { error: 'Cannot buy your own listing' });
          return;
        }
        if (buyer.credits < listing.price) {
          sendJson(res, 400, { error: 'Insufficient credits' });
          return;
        }

        // Atomic credit debit, seller credit, and listing removal to prevent duplication
        const seller = db.accounts[listing.sellerId];
        buyer.credits -= listing.price;
        buyer.ownedVehicleIds.push(listing.specId);
        if (seller) {
          seller.credits += listing.price;
        }
        db.listings.splice(idx, 1);
        saveDbAtomic(dbPath, db);

        sendJson(res, 200, { newCredits: buyer.credits, listing });
      } catch {
        sendJson(res, 400, { error: 'Malformed JSON body' });
      }
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    clients.set(ws, { name: 'Guest' });

    ws.on('message', (rawBuf) => {
      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(rawBuf.toString()) as ClientToServerMessage;
      } catch {
        return;
      }
      const meta = clients.get(ws);
      if (!meta) return;

      const send = (m: ServerToClientMessage) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
      };

      if (msg.type === 'auth') {
        const cleanName = String(msg.name || 'Driver').replace(/[^\w\- ]/g, '').trim().slice(0, 24) || 'Driver';
        let acc = findAccountByToken(msg.token);
        if (!acc) {
          const playerId = `plr_${crypto.randomBytes(6).toString('hex')}`;
          const token = crypto.randomBytes(18).toString('hex');
          acc = {
            playerId,
            token,
            name: cleanName,
            credits: 120000,
            ownedVehicleIds: ['akira-s90'],
            createdAt: Date.now()
          };
          db.accounts[playerId] = acc;
          saveDbAtomic(dbPath, db);
        } else {
          acc.name = cleanName;
        }
        meta.playerId = acc.playerId;
        meta.name = acc.name;
        send({
          type: 'authed',
          playerId: acc.playerId,
          token: acc.token,
          name: acc.name,
          credits: acc.credits,
          ownedCount: acc.ownedVehicleIds.length
        });
        return;
      }

      if (msg.type === 'join_room') {
        const cleanRoom = String(msg.roomId || 'public-tokyo-1').replace(/[^\w\-]/g, '').slice(0, 32) || 'public-tokyo-1';
        leaveCurrentRoom(ws);
        meta.roomId = cleanRoom;
        let set = rooms.get(cleanRoom);
        if (!set) {
          set = new Set();
          rooms.set(cleanRoom, set);
        }
        set.add(ws);

        const players: NetPlayerState[] = [];
        for (const other of set) {
          const om = clients.get(other);
          if (om?.lastState) players.push(om.lastState);
        }
        send({ type: 'room_joined', roomId: cleanRoom, players });
        return;
      }

      if (msg.type === 'leave_room') {
        leaveCurrentRoom(ws);
        return;
      }

      if (msg.type === 'state' && meta.playerId && meta.roomId) {
        const p = msg.payload;
        if (!p || !p.position || !p.quaternion) return;

        // Basic anti-cheat speed/teleport sanity validation
        if (meta.lastState) {
          const dt = Math.max(0.02, (Date.now() - meta.lastState.updatedAt) / 1000);
          const dist = Math.hypot(
            p.position.x - meta.lastState.position.x,
            p.position.z - meta.lastState.position.z
          );
          if (dist / dt > MAX_PLAUSIBLE_SPEED_MS && dt < 2.0) {
            return; // Drop implausible teleport packet
          }
        }

        const nextState: NetPlayerState = {
          playerId: meta.playerId,
          name: meta.name,
          vehicleSpecId: String(p.vehicleSpecId || 'akira-s90'),
          paintColor: String(p.paintColor || '#d92638'),
          position: p.position,
          quaternion: p.quaternion,
          velocity: p.velocity,
          speedKmh: Math.min(480, Math.max(0, Number(p.speedKmh) || 0)),
          rpm: Math.min(12000, Math.max(0, Number(p.rpm) || 0)),
          gear: Math.max(-1, Math.min(8, Number(p.gear) || 1)),
          steerInput: Math.max(-1, Math.min(1, Number(p.steerInput) || 0)),
          brakeLightsOn: Boolean(p.brakeLightsOn),
          lightsOn: Boolean(p.lightsOn),
          updatedAt: Date.now()
        };
        const isFirst = !meta.lastState;
        meta.lastState = nextState;
        broadcastRoom(meta.roomId, isFirst ? { type: 'player_joined', player: nextState } : { type: 'state', player: nextState }, ws);
        return;
      }

      if (msg.type === 'chat' && meta.roomId) {
        const clean = String(msg.text || '').trim().slice(0, 180);
        if (!clean) return;
        broadcastRoom(meta.roomId, { type: 'chat', from: meta.name, text: clean, ts: Date.now() });
        return;
      }

      if (msg.type === 'race_submit' && meta.playerId) {
        const acc = db.accounts[meta.playerId];
        const maxReward = RACE_REWARD_MAP[msg.raceId];
        if (!acc || !maxReward || !Number.isFinite(msg.finishTimeSec) || msg.finishTimeSec < 4.5 || msg.checkpointsHit < 3) {
          send({
            type: 'race_verified',
            raceId: msg.raceId,
            accepted: false,
            reason: 'Invalid race telemetry',
            creditsAwarded: 0,
            newCredits: acc?.credits ?? 0
          });
          return;
        }
        acc.credits += maxReward;
        saveDbAtomic(dbPath, db);
        send({
          type: 'race_verified',
          raceId: msg.raceId,
          accepted: true,
          creditsAwarded: maxReward,
          newCredits: acc.credits
        });
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws);
      clients.delete(ws);
    });
  });

  return new Promise((resolve) => {
    server.listen(port, '0.0.0.0', () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        port: actualPort,
        close: () =>
          new Promise<void>((done) => {
            wss.close(() => {
              server.close(() => done());
            });
          })
      });
    });
  });
}

// Allow direct invocation via `npm run server`
if (process.argv[1] && process.argv[1].endsWith('server/index.ts')) {
  createGameServer().then((s) => {
    console.log(`[MY-GAME Server] HTTP + WebSocket listening on http://0.0.0.0:${s.port}`);
  });
}
