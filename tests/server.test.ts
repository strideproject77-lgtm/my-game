import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createGameServer, type RunningGameServer } from '../server/index.ts';

function connectClient(port: number): Promise<{ ws: WebSocket; messages: Array<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const messages: Array<Record<string, unknown>> = [];
    ws.on('message', (buf) => messages.push(JSON.parse(buf.toString())));
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

async function waitFor(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for WS condition');
    await new Promise((r) => setTimeout(r, 15));
  }
}

describe('Multiplayer HTTP + WebSocket Server Integration', () => {
  let srv: RunningGameServer;
  let dbPath: string;

  beforeAll(async () => {
    dbPath = path.join(os.tmpdir(), `kaze_test_db_${Date.now()}.json`);
    srv = await createGameServer({ port: 0, dbPath });
  });

  afterAll(async () => {
    await srv.close();
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  });

  it('syncs two real WebSocket clients in a room and rejects duplicate marketplace buys', async () => {
    const healthRes = await fetch(`http://127.0.0.1:${srv.port}/api/health`);
    const health = await healthRes.json();
    expect(health.ok).toBe(true);

    const a = await connectClient(srv.port);
    const b = await connectClient(srv.port);

    a.ws.send(JSON.stringify({ type: 'auth', name: 'Alice' }));
    b.ws.send(JSON.stringify({ type: 'auth', name: 'Bob' }));
    await waitFor(() => a.messages.some((m) => m.type === 'authed') && b.messages.some((m) => m.type === 'authed'));

    const tokenA = String(a.messages.find((m) => m.type === 'authed')!.token);
    const tokenB = String(b.messages.find((m) => m.type === 'authed')!.token);

    a.ws.send(JSON.stringify({ type: 'join_room', roomId: 'touge-test' }));
    b.ws.send(JSON.stringify({ type: 'join_room', roomId: 'touge-test' }));
    await waitFor(() => a.messages.some((m) => m.type === 'room_joined') && b.messages.some((m) => m.type === 'room_joined'));

    // Alice broadcasts vehicle position and Bob receives it in real time
    a.ws.send(JSON.stringify({
      type: 'state',
      payload: {
        vehicleSpecId: 'akira-s90', paintColor: '#d92638',
        position: { x: 10, y: 2, z: 20 }, quaternion: { x: 0, y: 0, z: 0, w: 1 },
        velocity: { x: 0, y: 0, z: 10 }, speedKmh: 36, rpm: 3200, gear: 2,
        steerInput: 0, brakeLightsOn: false, lightsOn: true
      }
    }));
    await waitFor(() => b.messages.some((m) => m.type === 'player_joined'));

    // Marketplace list -> duplicate list rejected -> atomic buy -> double-buy rejected
    const listRes = await fetch(`http://127.0.0.1:${srv.port}/api/marketplace/list`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        vehicleInstanceId: 'inst_123', specId: 'ronin-d180', vehicleName: 'Ronin D180',
        visual: { paintColor: '#1e88e5' }, price: 32000
      })
    });
    expect(listRes.status).toBe(201);
    const { listing } = await listRes.json();

    const dupRes = await fetch(`http://127.0.0.1:${srv.port}/api/marketplace/list`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        vehicleInstanceId: 'inst_123', specId: 'ronin-d180', vehicleName: 'Ronin D180',
        visual: { paintColor: '#1e88e5' }, price: 32000
      })
    });
    expect(dupRes.status).toBe(409);

    const buyRes = await fetch(`http://127.0.0.1:${srv.port}/api/marketplace/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ listingId: listing.listingId })
    });
    expect(buyRes.status).toBe(200);
    const buyData = await buyRes.json();
    expect(buyData.newCredits).toBe(88000);

    const doubleBuy = await fetch(`http://127.0.0.1:${srv.port}/api/marketplace/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ listingId: listing.listingId })
    });
    expect(doubleBuy.status).toBe(404);

    a.ws.close();
    b.ws.close();
  });
});
