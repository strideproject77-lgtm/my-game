import { formatCredits, formatTime, quatGetYaw } from '../core/math.ts';
import type { GameEngine } from '../game/GameEngine.ts';
import { WORLD_HALF_SIZE } from '../world/WorldMap.ts';

export class HUD {
  public readonly el: HTMLElement;
  private minimapCtx: CanvasRenderingContext2D;
  private speedEl!: HTMLElement;
  private gearEl!: HTMLElement;
  private rpmBarEl!: HTMLElement;
  private rpmTextEl!: HTMLElement;
  private boostBarEl!: HTMLElement;
  private boostTextEl!: HTMLElement;
  private tempEl!: HTMLElement;
  private hpEl!: HTMLElement;
  private fuelBarEl!: HTMLElement;
  private absEl!: HTMLElement;
  private tcsEl!: HTMLElement;
  private escEl!: HTMLElement;
  private creditsEl!: HTMLElement;
  private districtEl!: HTMLElement;
  private clockEl!: HTMLElement;
  private carNameEl!: HTMLElement;
  private driftBannerEl!: HTMLElement;
  private raceHudEl!: HTMLElement;
  private countdownEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private fpsEl!: HTMLElement;
  private wheelEls: HTMLElement[] = [];

  constructor(
    parent: HTMLElement,
    handlers: {
      onOpenGarage: () => void;
      onOpenMap: () => void;
      onOpenMultiplayer: () => void;
      onOpenMarketplace: () => void;
      onOpenSettings: () => void;
      onCycleCamera: () => void;
      onResetRoad: () => void;
      onQuitRace: () => void;
      onTouch: (partial: { throttle?: number; brake?: number; steer?: number; handbrake?: number }) => void;
      onShiftUp: () => void;
      onShiftDown: () => void;
    }
  ) {
    this.el = document.createElement('div');
    this.el.className = 'hud-root';
    this.el.innerHTML = `
      <div class="hud-topbar ui-overlay">
        <div class="hud-info-strip">
          <div class="hud-brand">KAZE <span>HORIZON</span></div>
          <div class="hud-meta">
            <span id="hud-district">Shinjuku Neon District</span>
            <span class="sep">·</span>
            <span id="hud-clock">16:30 CLEAR</span>
            <span class="sep">·</span>
            <span id="hud-fps">60 FPS</span>
          </div>
        </div>
        <div class="hud-right-bar">
          <div class="hud-wallet">
            <span id="hud-credits">¥120,000</span>
            <small id="hud-car-name">Akira S90 GT-R</small>
          </div>
          <div class="hud-actions">
            <button id="btn-garage" class="hud-btn">Garage <kbd>G</kbd></button>
            <button id="btn-map" class="hud-btn">Map &amp; Races <kbd>M</kbd></button>
            <button id="btn-online" class="hud-btn">Online</button>
            <button id="btn-market" class="hud-btn">Market</button>
            <button id="btn-cam" class="hud-btn">Cam <kbd>C</kbd></button>
            <button id="btn-settings" class="hud-btn">Settings</button>
          </div>
        </div>
      </div>

      <div id="hud-race-panel" class="hud-race-panel hidden ui-overlay">
        <div id="hud-race-info"></div>
        <button id="btn-quit-race" class="hud-btn danger">Leave Race</button>
      </div>

      <div id="hud-countdown" class="hud-countdown hidden"></div>
      <div id="hud-drift" class="hud-drift hidden"></div>
      <div id="hud-toast" class="hud-toast hidden"></div>

      <div class="hud-minimap-wrap ui-overlay">
        <canvas id="hud-minimap" width="184" height="184"></canvas>
        <div class="minimap-hint">LIVE MAP <span>•</span> NORTH UP</div>
      </div>

      <div class="hud-cluster ui-overlay">
        <div class="cluster-top">
          <div class="gear-box">
            <span class="label">GEAR</span>
            <strong id="hud-gear">1</strong>
          </div>
          <div class="speed-box">
            <strong id="hud-speed">0</strong>
            <span class="unit">KM/H</span>
          </div>
        </div>
        <div class="rpm-bar-wrap">
          <div id="hud-rpm-bar" class="rpm-bar"></div>
        </div>
        <div class="cluster-metrics">
          <div><span class="label">RPM</span><span id="hud-rpm-text">900</span></div>
          <div><span class="label">BOOST</span><span id="hud-boost-text">0.0 bar</span></div>
          <div><span class="label">POWER</span><span id="hud-hp">0 HP</span></div>
          <div><span class="label">TEMP</span><span id="hud-temp">76°C</span></div>
        </div>
        <div class="boost-bar-wrap">
          <div id="hud-boost-bar" class="boost-bar"></div>
        </div>
        <div class="cluster-bottom">
          <div class="assist-pills">
            <span id="pill-abs" class="pill">ABS</span>
            <span id="pill-tcs" class="pill">TCS</span>
            <span id="pill-esc" class="pill">ESC</span>
          </div>
          <div class="fuel-wrap">
            <span class="label">FUEL</span>
            <div class="fuel-track"><div id="hud-fuel-bar" class="fuel-bar"></div></div>
          </div>
          <div class="tires-mini" title="Tire temperature / grip state">
            <span id="tire-0" class="tire-dot"></span>
            <span id="tire-1" class="tire-dot"></span>
            <span id="tire-2" class="tire-dot"></span>
            <span id="tire-3" class="tire-dot"></span>
          </div>
        </div>
      </div>

      <div class="touch-controls ui-overlay">
        <div class="touch-left">
          <div id="t-steer" class="steer-pad" role="slider" aria-label="Steering" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0">
            <span>◀</span><i class="steer-knob"></i><span>▶</span>
          </div>
        </div>
        <div class="touch-right">
          <button id="t-shift-dn" class="touch-btn sm">−</button>
          <button id="t-shift-up" class="touch-btn sm">+</button>
          <button id="t-hb" class="touch-btn hb">DRIFT</button>
          <button id="t-brk" class="touch-btn brk">BRK</button>
          <button id="t-gas" class="touch-btn gas">GAS</button>
        </div>
      </div>
    `;
    parent.appendChild(this.el);

    const canvas = this.el.querySelector('#hud-minimap') as HTMLCanvasElement;
    this.minimapCtx = canvas.getContext('2d')!;

    this.speedEl = this.el.querySelector('#hud-speed')!;
    this.gearEl = this.el.querySelector('#hud-gear')!;
    this.rpmBarEl = this.el.querySelector('#hud-rpm-bar')!;
    this.rpmTextEl = this.el.querySelector('#hud-rpm-text')!;
    this.boostBarEl = this.el.querySelector('#hud-boost-bar')!;
    this.boostTextEl = this.el.querySelector('#hud-boost-text')!;
    this.tempEl = this.el.querySelector('#hud-temp')!;
    this.hpEl = this.el.querySelector('#hud-hp')!;
    this.fuelBarEl = this.el.querySelector('#hud-fuel-bar')!;
    this.absEl = this.el.querySelector('#pill-abs')!;
    this.tcsEl = this.el.querySelector('#pill-tcs')!;
    this.escEl = this.el.querySelector('#pill-esc')!;
    this.creditsEl = this.el.querySelector('#hud-credits')!;
    this.districtEl = this.el.querySelector('#hud-district')!;
    this.clockEl = this.el.querySelector('#hud-clock')!;
    this.carNameEl = this.el.querySelector('#hud-car-name')!;
    this.driftBannerEl = this.el.querySelector('#hud-drift')!;
    this.raceHudEl = this.el.querySelector('#hud-race-panel')!;
    this.countdownEl = this.el.querySelector('#hud-countdown')!;
    this.toastEl = this.el.querySelector('#hud-toast')!;
    this.fpsEl = this.el.querySelector('#hud-fps')!;
    this.wheelEls = [0, 1, 2, 3].map((i) => this.el.querySelector(`#tire-${i}`)!);

    this.el.querySelector('#btn-garage')!.addEventListener('click', handlers.onOpenGarage);
    this.el.querySelector('#btn-map')!.addEventListener('click', handlers.onOpenMap);
    this.el.querySelector('#btn-online')!.addEventListener('click', handlers.onOpenMultiplayer);
    this.el.querySelector('#btn-market')!.addEventListener('click', handlers.onOpenMarketplace);
    this.el.querySelector('#btn-cam')!.addEventListener('click', handlers.onCycleCamera);
    this.el.querySelector('#btn-settings')!.addEventListener('click', handlers.onOpenSettings);
    this.el.querySelector('#btn-quit-race')!.addEventListener('click', handlers.onQuitRace);

    // Multi-touch bindings
    const bindHold = (id: string, onDown: () => void, onUp: () => void) => {
      const btn = this.el.querySelector(id) as HTMLElement;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        onDown();
      });
      btn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        onUp();
        const target = e.currentTarget as HTMLElement;
        if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
      });
      btn.addEventListener('pointercancel', onUp);
    };
    // Analog steering: drag left/right; the further from centre, the more lock.
    const pad = this.el.querySelector('#t-steer') as HTMLElement;
    const knob = pad.querySelector('.steer-knob') as HTMLElement;
    let steerPointer: number | null = null;
    const setSteer = (value: number) => {
      handlers.onTouch({ steer: value });
      knob.style.transform = `translateX(${value * pad.clientWidth * 0.36}px)`;
      pad.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    };
    const steerFrom = (e: PointerEvent) => {
      const box = pad.getBoundingClientRect();
      const value = (e.clientX - (box.left + box.width / 2)) / (box.width * 0.4);
      setSteer(Math.max(-1, Math.min(1, value)));
    };
    const release = (e: PointerEvent) => {
      if (e.pointerId !== steerPointer) return;
      steerPointer = null;
      setSteer(0);
    };
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      steerPointer = e.pointerId;
      pad.setPointerCapture(e.pointerId);
      steerFrom(e);
    });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === steerPointer) steerFrom(e); });
    pad.addEventListener('pointerup', release);
    pad.addEventListener('pointercancel', release);
    pad.addEventListener('lostpointercapture', release);
    bindHold('#t-gas', () => handlers.onTouch({ throttle: 1 }), () => handlers.onTouch({ throttle: 0 }));
    bindHold('#t-brk', () => handlers.onTouch({ brake: 1 }), () => handlers.onTouch({ brake: 0 }));
    bindHold('#t-hb', () => handlers.onTouch({ handbrake: 1 }), () => handlers.onTouch({ handbrake: 0 }));
    this.el.querySelector('#t-shift-up')!.addEventListener('click', handlers.onShiftUp);
    this.el.querySelector('#t-shift-dn')!.addEventListener('click', handlers.onShiftDown);
  }

  private toastTimer = 0;
  public showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    this.toastTimer = 3.0;
  }

  public update(engine: GameEngine): void {
    const s = engine.playerPhysics.state;
    const spec = engine.activeSpec;

    this.speedEl.textContent = String(Math.round(Math.abs(s.speedKmh)));
    this.gearEl.textContent = s.gear === -1 ? 'R' : s.gear === 0 ? 'N' : String(s.gear);
    const rpmPct = Math.min(100, Math.max(0, (s.rpm / spec.engine.redlineRpm) * 100));
    this.rpmBarEl.style.width = `${rpmPct}%`;
    this.rpmBarEl.classList.toggle('redline', rpmPct > 88);
    this.rpmTextEl.textContent = String(Math.round(s.rpm));

    const boostPos = Math.max(0, s.boostBar);
    this.boostBarEl.style.width = `${Math.min(100, (boostPos / 1.8) * 100)}%`;
    this.boostTextEl.textContent = `${boostPos.toFixed(2)} bar`;
    this.hpEl.textContent = `${Math.round(s.horsepowerNow)} HP`;
    this.tempEl.textContent = `${Math.round(s.engineTempC)}°C`;
    this.tempEl.classList.toggle('warn', s.engineTempC > spec.engine.overheatTempC - 6);
    this.fuelBarEl.style.width = `${Math.min(100, (s.fuelL / Math.max(1, spec.engine.fuelCapacityL)) * 100)}%`;

    this.absEl.classList.toggle('on', engine.save.assists.abs);
    this.absEl.classList.toggle('triggered', s.absActive);
    this.tcsEl.classList.toggle('on', engine.save.assists.tcs);
    this.tcsEl.classList.toggle('triggered', s.tcsActive);
    this.escEl.classList.toggle('on', engine.save.assists.esc);
    this.escEl.classList.toggle('triggered', s.escActive);

    this.creditsEl.textContent = formatCredits(engine.save.credits);
    this.carNameEl.textContent = `${spec.base.name} · PI ${spec.ratingPI}`;
    this.districtEl.textContent = engine.getDistrictName();
    const hh = Math.floor(engine.weather.timeOfDayHours);
    const mm = Math.floor((engine.weather.timeOfDayHours - hh) * 60);
    this.clockEl.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${engine.weather.condition.toUpperCase()}`;
    this.fpsEl.textContent = `${engine.getFps()} FPS`;

    // Wheel temps
    for (let i = 0; i < 4; i++) {
      const t = s.wheels[i].temperatureC;
      const el = this.wheelEls[i];
      el.style.background = t > 112 ? '#ef4444' : t > 75 ? '#22c55e' : '#38bdf8';
    }

    // Drift combo popup
    if (s.isDrifting && s.driftScoreCurrent > 25 && engine.raceManager.phase === 'idle') {
      this.driftBannerEl.classList.remove('hidden');
      this.driftBannerEl.innerHTML = `<span>DRIFT ${Math.round(Math.abs(s.driftAngleDeg))}°</span><strong>+${Math.round(s.driftScoreCurrent).toLocaleString()}</strong>`;
    } else {
      this.driftBannerEl.classList.add('hidden');
    }

    // Race panel & countdown
    const rm = engine.raceManager;
    if (rm.activeRace && rm.phase !== 'idle') {
      this.raceHudEl.classList.remove('hidden');
      const pc = rm.getPlayerCompetitor();
      const infoEl = this.raceHudEl.querySelector('#hud-race-info')!;
      const nextCheckpoint = rm.activeRace.checkpoints[pc?.checkpointIndex ?? 0];
      const checkpointDistance = nextCheckpoint ? Math.hypot(s.position.x - nextCheckpoint.x, s.position.z - nextCheckpoint.z) : 0;
      const checkpointLabel = nextCheckpoint?.label || `CHECKPOINT ${(pc?.checkpointIndex ?? 0) + 1}`;
      infoEl.innerHTML = `
        <strong>${rm.activeRace.name}</strong>
        <span>P${pc?.position ?? 1}/${rm.competitors.length} · Lap ${pc?.lap ?? 1}/${rm.activeRace.laps} · ${formatTime(rm.elapsedSec)}${rm.activeRace.discipline === 'drift' ? ` · Drift ${Math.round(pc?.driftScore ?? 0).toLocaleString()}` : ''}</span>
        <small class="race-next-gate">${pc?.finished ? 'FINISH' : checkpointLabel} · ${Math.round(checkpointDistance)} m</small>
      `;
      if (rm.phase === 'countdown') {
        this.countdownEl.classList.remove('hidden');
        this.countdownEl.textContent = rm.countdownTimer > 0.6 ? String(Math.ceil(rm.countdownTimer - 0.3)) : 'GO!';
      } else {
        this.countdownEl.classList.add('hidden');
      }
    } else {
      this.raceHudEl.classList.add('hidden');
      this.countdownEl.classList.add('hidden');
    }

    if (this.toastTimer > 0) this.toastTimer -= 0.016;
    // Keep transient notifications out of the driver's sightline during active races.
    if (rm.activeRace && rm.phase !== 'finished') this.toastEl.classList.add('hidden');
    else if (this.toastTimer <= 0) this.toastEl.classList.add('hidden');

    this.drawMinimap(engine);
  }

  private drawMinimap(engine: GameEngine): void {
    const ctx = this.minimapCtx;
    const w = 184;
    const h = 184;
    const scale = 0.24; // Local navigation scale: readable nearby streets and destinations.
    const p = engine.playerPhysics.state.position;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(11, 16, 24, 0.88)';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);

    const toMap = (x: number, z: number) => [(x - p.x) * scale, (z - p.z) * scale];

    // Draw roads
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const road of engine.roadNetwork.roads) {
      ctx.beginPath();
      road.samples.forEach((s, idx) => {
        const [mx, my] = toMap(s.x, s.z);
        if (idx === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      if (road.closed) ctx.closePath();
      ctx.strokeStyle = road.surface === 'circuit' ? '#f59e0b' : road.surface === 'gravel' ? '#a1887f' : '#8b9ab0';
      ctx.lineWidth = Math.max(2, road.width * scale * 0.8);
      ctx.stroke();
    }

    // Active checkpoint beacon
    if (engine.raceManager.activeRace && engine.raceManager.phase !== 'idle') {
      const cp = engine.raceManager.activeRace.checkpoints[engine.raceManager.getPlayerCheckpointIndex()];
      if (cp) {
        const [cx, cy] = toMap(cp.x, cp.z);
        ctx.fillStyle = '#00e5ff';
        ctx.beginPath();
        ctx.arc(cx, cy, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // AI & online racers
    for (const a of engine.aiRacers) {
      const [ax, ay] = toMap(a.physics.state.position.x, a.physics.state.position.z);
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(ax, ay, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const rp of engine.multiplayer.remotePlayers.values()) {
      const [rx, ry] = toMap(rp.position.x, rp.position.z);
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(rx, ry, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Nearby world destinations use consistent, readable map symbols.
    const landmarkStyle: Record<string, { color: string; glyph: string }> = {
      garage: { color: '#f8fafc', glyph: 'G' },
      dealership: { color: '#fbbf24', glyph: 'D' },
      workshop: { color: '#fb923c', glyph: 'W' },
      'gas-station': { color: '#4ade80', glyph: 'F' },
      parking: { color: '#38bdf8', glyph: 'P' },
      circuit: { color: '#f472b6', glyph: 'R' },
      shrine: { color: '#c4b5fd', glyph: 'S' },
      overlook: { color: '#67e8f9', glyph: 'V' }
    };
    ctx.font = '700 8px Inter, sans-serif';
    ctx.textAlign = 'center';
    for (const landmark of engine.worldMap.landmarks) {
      const [lx, ly] = toMap(landmark.x, landmark.z);
      if (Math.abs(lx) > 88 || Math.abs(ly) > 88) continue;
      const style = landmarkStyle[landmark.kind];
      ctx.fillStyle = 'rgba(5, 10, 16, .92)';
      ctx.beginPath();
      ctx.arc(lx, ly, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = style.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = style.color;
      ctx.fillText(style.glyph, lx, ly + 3);
    }

    // Player heading arrow
    const yaw = quatGetYaw(engine.playerPhysics.state.quaternion);
    ctx.rotate(-yaw);
    ctx.fillStyle = '#e63946';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}
