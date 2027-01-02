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
  private heatEl!: HTMLElement;
  private gtaFuelEl!: HTMLElement;
  private gtaBoostEl!: HTMLElement;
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
            <span id="hud-district">Sunset Highway</span>
            <span class="sep">·</span>
            <span id="hud-clock">16:30 CLEAR</span>
            <span class="sep">·</span>
            <span id="hud-fps">60 FPS</span>
          </div>
        </div>
        <div class="hud-right-bar">
          <div class="hud-wallet">
            <div id="hud-heat" class="hud-heat" title="Driving heat">☆☆☆☆☆</div>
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
        <canvas id="hud-minimap" width="256" height="256"></canvas>
        <div class="gta-bars" title="Fuel / Boost">
          <div class="gta-bar fuel"><span id="gta-fuel-bar"></span></div>
          <div class="gta-bar"><span id="gta-boost-bar"></span></div>
        </div>
        <div class="minimap-hint">HEADING UP <span>•</span> LIVE MAP</div>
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
          <div id="t-steer" class="steer-wheel" role="slider" aria-label="Steering wheel" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0">
            <i class="wheel-rim"><b></b></i>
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
    this.heatEl = this.el.querySelector('#hud-heat')!;
    this.gtaFuelEl = this.el.querySelector('#gta-fuel-bar')!;
    this.gtaBoostEl = this.el.querySelector('#gta-boost-bar')!;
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
    // Steering wheel: turn it with a thumb like a real one; it springs back when released.
    const wheel = this.el.querySelector('#t-steer') as HTMLElement;
    const rim = wheel.querySelector('.wheel-rim') as HTMLElement;
    const LOCK_DEG = 110;
    let steerPointer: number | null = null;
    let lastAngle = 0;
    let turned = 0;
    const setSteer = (degrees: number) => {
      turned = Math.max(-LOCK_DEG, Math.min(LOCK_DEG, degrees));
      const value = turned / LOCK_DEG;
      handlers.onTouch({ steer: value });
      rim.style.transform = `rotate(${turned}deg)`;
      wheel.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    };
    const angleOf = (e: PointerEvent) => {
      const box = wheel.getBoundingClientRect();
      return (Math.atan2(e.clientY - (box.top + box.height / 2), e.clientX - (box.left + box.width / 2)) * 180) / Math.PI;
    };
    const release = (e: PointerEvent) => {
      if (e.pointerId !== steerPointer) return;
      steerPointer = null;
      rim.classList.remove('held');
      setSteer(0);
    };
    wheel.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      steerPointer = e.pointerId;
      wheel.setPointerCapture(e.pointerId);
      rim.classList.add('held');
      lastAngle = angleOf(e);
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== steerPointer) return;
      const angle = angleOf(e);
      const delta = ((angle - lastAngle + 540) % 360) - 180;
      lastAngle = angle;
      setSteer(turned + delta);
    });
    wheel.addEventListener('pointerup', release);
    wheel.addEventListener('pointercancel', release);
    wheel.addEventListener('lostpointercapture', release);

    // Pedals are pressure-like: the higher the thumb sits on the pedal, the harder it is pressed.
    const bindPedal = (id: string, apply: (amount: number) => void) => {
      const pedal = this.el.querySelector(id) as HTMLElement;
      let pointer: number | null = null;
      const press = (e: PointerEvent) => {
        const box = pedal.getBoundingClientRect();
        const amount = Math.max(0.3, Math.min(1, 0.3 + ((box.bottom - e.clientY) / (box.height * 0.75)) * 0.7));
        pedal.style.setProperty('--press', `${Math.round(amount * 100)}%`);
        apply(amount);
      };
      const lift = (e: PointerEvent) => {
        if (e.pointerId !== pointer) return;
        pointer = null;
        pedal.style.setProperty('--press', '0%');
        apply(0);
      };
      pedal.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        pointer = e.pointerId;
        pedal.setPointerCapture(e.pointerId);
        press(e);
      });
      pedal.addEventListener('pointermove', (e) => { if (e.pointerId === pointer) press(e); });
      pedal.addEventListener('pointerup', lift);
      pedal.addEventListener('pointercancel', lift);
      pedal.addEventListener('lostpointercapture', lift);
    };
    bindPedal('#t-gas', (throttle) => handlers.onTouch({ throttle }));
    bindPedal('#t-brk', (brake) => handlers.onTouch({ brake }));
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
    const fuelPct = Math.min(100, (s.fuelL / Math.max(1, spec.engine.fuelCapacityL)) * 100);
    this.fuelBarEl.style.width = `${fuelPct}%`;
    this.gtaFuelEl.style.width = `${fuelPct}%`;
    this.gtaBoostEl.style.width = `${Math.min(100, (boostPos / 1.8) * 100)}%`;
    // GTA-style wanted heat: rises with extreme speed and committed drifts.
    const heat = s.speedKmh > 230 || s.driftScoreCurrent > 2500 ? 5
      : s.speedKmh > 185 || s.driftScoreCurrent > 1200 ? 4
      : s.speedKmh > 145 ? 3
      : s.isDrifting ? 2
      : s.speedKmh > 105 ? 1 : 0;
    this.heatEl.textContent = '★'.repeat(heat) + '☆'.repeat(5 - heat);
    this.heatEl.classList.toggle('lit', heat > 0);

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
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const scale = 0.31; // Local navigation scale: readable nearby streets and destinations.
    const p = engine.playerPhysics.state.position;
    const yaw = quatGetYaw(engine.playerPhysics.state.quaternion);

    ctx.clearRect(0, 0, w, h);

    // Heading-up circular map (GTA-style): the world rotates so the car always
    // faces up, and a compass "N" orbits the rim showing true north.
    ctx.save();
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    const bg = ctx.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w / 2);
    bg.addColorStop(0, '#141b24');
    bg.addColorStop(1, '#090e15');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.translate(w / 2, h / 2);
    ctx.rotate(yaw - Math.PI);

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
      ctx.strokeStyle = road.surface === 'circuit' ? '#f59e0b' : road.surface === 'gravel' ? '#a1887f' : '#93a5bc';
      ctx.lineWidth = Math.max(2.5, road.width * scale * 0.85);
      ctx.stroke();
    }

    // Active checkpoint beacon with a soft pulse ring
    if (engine.raceManager.activeRace && engine.raceManager.phase !== 'idle') {
      const cp = engine.raceManager.activeRace.checkpoints[engine.raceManager.getPlayerCheckpointIndex()];
      if (cp) {
        const [cx, cy] = toMap(cp.x, cp.z);
        const pulse = (performance.now() * 0.0022) % 1;
        ctx.strokeStyle = `rgba(0, 229, 255, ${0.75 * (1 - pulse)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 5 + pulse * 13, 0, Math.PI * 2);
        ctx.stroke();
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
      ctx.arc(ax, ay, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const rp of engine.multiplayer.remotePlayers.values()) {
      const [rx, ry] = toMap(rp.position.x, rp.position.z);
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(rx, ry, 5, 0, Math.PI * 2);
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
    ctx.font = '700 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    for (const landmark of engine.worldMap.landmarks) {
      const [lx, ly] = toMap(landmark.x, landmark.z);
      if (Math.hypot(lx, ly) > w / 2 - 6) continue;
      const style = landmarkStyle[landmark.kind];
      ctx.fillStyle = 'rgba(5, 10, 16, .92)';
      ctx.beginPath();
      ctx.arc(lx, ly, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = style.color;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = style.color;
      ctx.fillText(style.glyph, lx, ly + 4);
    }
    ctx.restore();

    // Range rings
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    for (const r of [w * 0.18, w * 0.32, w * 0.46]) {
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // North marker orbiting the rim (north = -Z in world space).
    const northX = -Math.sin(yaw);
    const northY = Math.cos(yaw);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '800 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', w / 2 + northX * (w / 2 - 14), h / 2 + northY * (w / 2 - 14) + 4);

    // Player arrow: always points up in heading-up mode, with a dark keyline.
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = '#e63946';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }
}
