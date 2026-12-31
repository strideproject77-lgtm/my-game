import { formatCredits, formatTime } from '../core/math.ts';
import type { DiffType, RaceResultSummary, TireCompound, VehicleVisualConfig, WeatherCondition } from '../core/types.ts';
import type { GameEngine } from '../game/GameEngine.ts';
import { computeVehicleSpec, UPGRADE_COSTS } from '../vehicles/TuningSystem.ts';
import { createStockTuning, ENGINE_SWAPS, getVehicleSpecById, VEHICLE_CATALOG } from '../vehicles/VehicleCatalog.ts';

export class ModalManager {
  private backdrop: HTMLElement;
  private card: HTMLElement;
  private engine: GameEngine;
  private activeModal: string | null = null;

  constructor(parent: HTMLElement, engine: GameEngine) {
    this.engine = engine;
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'modal-backdrop hidden';
    this.card = document.createElement('div');
    this.card.className = 'modal-card';
    this.backdrop.appendChild(this.card);
    parent.appendChild(this.backdrop);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.activeModal) this.close();
    });
  }

  public isOpen(): boolean {
    return this.activeModal !== null;
  }

  public close(): void {
    this.activeModal = null;
    this.backdrop.classList.add('hidden');
    this.engine.input.setBlocked(false);
  }

  private open(name: string, html: string): void {
    this.activeModal = name;
    this.card.innerHTML = html;
    this.backdrop.classList.remove('hidden');
    this.engine.input.setBlocked(true);
    this.card.querySelectorAll('.modal-close').forEach((btn) => btn.addEventListener('click', () => this.close()));
  }

  public openGarage(tab: 'cars' | 'tuning' | 'visual' | 'dealership' = 'cars'): void {
    const e = this.engine;
    const owned = e.activeOwned;
    const base = getVehicleSpecById(owned.specId);
    const comp = e.activeSpec;

    const tabs = `
      <div class="modal-header">
        <div>
          <h2>KAZE GARAGE &amp; WORKSHOP</h2>
          <p class="sub">${base.name} · ${comp.peakHorsepower} HP · ${comp.massKg} kg · ${comp.estimatedTopSpeedKmh} km/h · PI ${comp.ratingPI}</p>
        </div>
        <div class="header-right">
          <span class="credit-badge">${formatCredits(e.save.credits)}</span>
          <button class="modal-close">✕</button>
        </div>
      </div>
      <div class="tab-bar">
        <button data-tab="cars" class="${tab === 'cars' ? 'active' : ''}">My Cars (${e.save.ownedVehicles.length})</button>
        <button data-tab="tuning" class="${tab === 'tuning' ? 'active' : ''}">Mechanical Tuning</button>
        <button data-tab="visual" class="${tab === 'visual' ? 'active' : ''}">Visual &amp; Livery</button>
        <button data-tab="dealership" class="${tab === 'dealership' ? 'active' : ''}">Showroom (${VEHICLE_CATALOG.length})</button>
      </div>
    `;

    let body = '';
    if (tab === 'cars') {
      body = `<div class="grid-list">${e.save.ownedVehicles
        .map((ov) => {
          const sp = getVehicleSpecById(ov.specId);
          const cs = computeVehicleSpec(sp, ov.tuning);
          const active = ov.instanceId === e.save.activeVehicleInstanceId;
          return `
            <div class="item-card ${active ? 'selected' : ''}">
              <div class="color-swatch" style="background:${ov.visual.paintColor}"></div>
              <div>
                <strong>${sp.name}</strong>
                <div class="meta">${sp.maker} · ${sp.drivetrain} · ${cs.peakHorsepower} HP · PI ${cs.ratingPI}</div>
                <div class="meta">Odometer: ${ov.odometerKm.toFixed(1)} km · Wins: ${ov.wins}</div>
              </div>
              <button class="hud-btn ${active ? '' : 'primary'}" data-drive="${ov.instanceId}">${active ? 'Active' : 'Drive'}</button>
            </div>
          `;
        })
        .join('')}</div>`;
    } else if (tab === 'dealership') {
      body = `<div class="grid-list">${VEHICLE_CATALOG.map((sp) => {
        const cs = computeVehicleSpec(sp, createStockTuning(sp));
        const ownedCount = e.save.ownedVehicles.filter((v) => v.specId === sp.id).length;
        return `
          <div class="item-card">
            <div class="color-swatch" style="background:${sp.defaultVisual.paintColor}"></div>
            <div>
              <strong>${sp.name}</strong>
              <div class="meta">${sp.maker} (${sp.year}) · ${sp.vehicleClass.toUpperCase()} · ${sp.drivetrain}</div>
              <div class="meta">${cs.peakHorsepower} HP · ${cs.massKg} kg · Est. ${cs.estimatedTopSpeedKmh} km/h · PI ${cs.ratingPI}</div>
              <p class="desc">${sp.description}</p>
            </div>
            <button class="hud-btn primary" data-buy="${sp.id}">${sp.price === 0 ? 'Free Claim' : formatCredits(sp.price)}${ownedCount ? ` (${ownedCount})` : ''}</button>
          </div>
        `;
      }).join('')}</div>`;
    } else if (tab === 'tuning') {
      const t = owned.tuning;
      const stageRow = (label: string, key: 'turboLevel' | 'ecuLevel' | 'intakeExhaustLevel' | 'weightReductionLevel' | 'brakeLevel' | 'clutchLevel' | 'aeroDownforceLevel', costs: number[]) => {
        const cur = t[key];
        const nextCost = cur < 3 ? costs[cur + 1] : 0;
        return `
          <div class="tune-row">
            <div><strong>${label}</strong><span class="meta">Stage ${cur} / 3</span></div>
            <div class="stage-btns">
              ${cur > 0 ? `<button class="hud-btn sm" data-stage="${key}:${cur - 1}:0">Downgrade</button>` : ''}
              ${cur < 3 ? `<button class="hud-btn sm primary" data-stage="${key}:${cur + 1}:${nextCost}">Upgrade ${formatCredits(nextCost)}</button>` : '<span class="pill on">MAX</span>'}
            </div>
          </div>
        `;
      };

      body = `
        <div class="tuning-layout">
          <div class="tune-section">
            <h3>Powertrain &amp; Performance</h3>
            <div class="tune-row">
              <strong>Engine Swap</strong>
              <select id="tune-swap">
                <option value="">Stock (${base.engine.name})</option>
                ${Object.values(ENGINE_SWAPS)
                  .map((en) => `<option value="${en.id}" ${t.engineSwapId === en.id ? 'selected' : ''}>${en.name} (${formatCredits(UPGRADE_COSTS.engineSwap)})</option>`)
                  .join('')}
              </select>
            </div>
            ${stageRow('Turbo / Boost Kit', 'turboLevel', UPGRADE_COSTS.turbo)}
            ${stageRow('ECU Tune & Redline', 'ecuLevel', UPGRADE_COSTS.ecu)}
            ${stageRow('Intake & Exhaust', 'intakeExhaustLevel', UPGRADE_COSTS.intakeExhaust)}
            ${stageRow('Weight Reduction', 'weightReductionLevel', UPGRADE_COSTS.weightReduction)}
            ${stageRow('Carbon Brakes', 'brakeLevel', UPGRADE_COSTS.brake)}
            ${stageRow('Race Clutch / Gearbox', 'clutchLevel', UPGRADE_COSTS.clutch)}
            ${stageRow('Aero Downforce', 'aeroDownforceLevel', UPGRADE_COSTS.aero)}
            <div class="tune-row">
              <strong>Tire Compound</strong>
              <select id="tune-tire">
                ${(['street', 'sport', 'semi-slick', 'slick', 'drift', 'offroad'] as TireCompound[])
                  .map((c) => `<option value="${c}" ${t.tireCompound === c ? 'selected' : ''}>${c.toUpperCase()} (${formatCredits(UPGRADE_COSTS.tires[c])})</option>`)
                  .join('')}
              </select>
            </div>
            <div class="tune-row">
              <strong>Drift Angle Kit (+14° steer)</strong>
              <button class="hud-btn sm ${t.steerAngleKit ? 'on' : 'primary'}" id="btn-angle-kit">${t.steerAngleKit ? 'Installed' : `Install ${formatCredits(UPGRADE_COSTS.steerAngleKit)}`}</button>
            </div>
          </div>

          <div class="tune-section">
            <h3>Suspension, Diff &amp; Gearing</h3>
            <div class="tune-row">
              <strong>Differential</strong>
              <select id="tune-diff">
                ${(['open', 'lsd-1way', 'lsd-1.5way', 'lsd-2way', 'welded'] as DiffType[])
                  .map((d) => `<option value="${d}" ${t.diffType === d ? 'selected' : ''}>${d.toUpperCase()}</option>`)
                  .join('')}
              </select>
            </div>
            <label class="slider-row"><span>Final Drive Ratio (${comp.transmission.finalDrive.toFixed(2)})</span><input type="range" id="sl-fd" min="0.78" max="1.25" step="0.02" value="${t.finalDriveScale}" /></label>
            <label class="slider-row"><span>Ride Height (${(t.rideHeightOffset * 100).toFixed(1)} cm)</span><input type="range" id="sl-rh" min="-0.07" max="0.08" step="0.01" value="${t.rideHeightOffset}" /></label>
            <label class="slider-row"><span>Front Spring (${Math.round(t.frontSpringScale * 100)}%)</span><input type="range" id="sl-fs" min="0.6" max="1.6" step="0.05" value="${t.frontSpringScale}" /></label>
            <label class="slider-row"><span>Rear Spring (${Math.round(t.rearSpringScale * 100)}%)</span><input type="range" id="sl-rs" min="0.6" max="1.6" step="0.05" value="${t.rearSpringScale}" /></label>
            <label class="slider-row"><span>Front Camber (${t.camberFrontDeg.toFixed(1)}°)</span><input type="range" id="sl-cf" min="-6" max="0" step="0.2" value="${t.camberFrontDeg}" /></label>
            <label class="slider-row"><span>Rear Camber (${t.camberRearDeg.toFixed(1)}°)</span><input type="range" id="sl-cr" min="-5" max="0" step="0.2" value="${t.camberRearDeg}" /></label>
            <label class="slider-row"><span>Brake Bias Front (${Math.round(t.brakeBiasFront * 100)}%)</span><input type="range" id="sl-bb" min="0.5" max="0.78" step="0.01" value="${t.brakeBiasFront}" /></label>
          </div>
        </div>
      `;
    } else {
      const v = owned.visual;
      body = `
        <div class="tuning-layout">
          <div class="tune-section">
            <h3>Exterior Paint &amp; Finish</h3>
            <label class="tune-row"><span>Paint Color</span><input type="color" id="vis-paint" value="${v.paintColor}" /></label>
            <div class="tune-row"><span>Finish</span><select id="vis-finish">${['metallic', 'gloss', 'pearl', 'satin', 'matte'].map((f) => `<option value="${f}" ${v.paintFinish === f ? 'selected' : ''}>${f.toUpperCase()}</option>`).join('')}</select></div>
            <label class="tune-row"><span>Rim Color</span><input type="color" id="vis-rim" value="${v.rimColor}" /></label>
            <label class="tune-row"><span>Caliper Color</span><input type="color" id="vis-caliper" value="${v.caliperColor}" /></label>
            <div class="tune-row"><span>Wheel Style</span><select id="vis-wheel">${['5-spoke', 'mesh', 'multi-spoke', 'deep-dish', 'aero-disc'].map((s) => `<option value="${s}" ${v.wheelStyle === s ? 'selected' : ''}>${s.toUpperCase()}</option>`).join('')}</select></div>
            <label class="slider-row"><span>Window Tint (${Math.round(v.windowTint * 100)}%)</span><input type="range" id="vis-tint" min="0" max="0.92" step="0.04" value="${v.windowTint}" /></label>
          </div>
          <div class="tune-section">
            <h3>Body Kit, Aero &amp; Livery</h3>
            <div class="tune-row"><span>Rear Spoiler</span><select id="vis-spoiler">${['none', 'lip', 'ducktail', 'gt-wing', 'swan-neck'].map((s) => `<option value="${s}" ${v.spoilerStyle === s ? 'selected' : ''}>${s.toUpperCase()}</option>`).join('')}</select></div>
            <div class="tune-row"><span>Body Kit / Bumper</span><select id="vis-bumper">${['stock', 'sport', 'aero', 'widebody'].map((s) => `<option value="${s}" ${v.frontBumperStyle === s ? 'selected' : ''}>${s.toUpperCase()}</option>`).join('')}</select></div>
            <div class="tune-row"><span>Hood</span><select id="vis-hood">${['stock', 'vented', 'carbon'].map((s) => `<option value="${s}" ${v.hoodStyle === s ? 'selected' : ''}>${s.toUpperCase()}</option>`).join('')}</select></div>
            <div class="tune-row"><span>Livery</span><select id="vis-livery">${['none', 'racing-stripe', 'touge-banner', 'two-tone', 'drift-slash'].map((s) => `<option value="${s}" ${v.liveryStyle === s ? 'selected' : ''}>${s.toUpperCase()}</option>`).join('')}</select></div>
            <label class="tune-row"><span>Livery Color</span><input type="color" id="vis-livery-color" value="${v.liveryColor}" /></label>
            <div class="tune-row"><span>Headlights</span><select id="vis-hl">${['warm', 'xenon', 'ice', 'yellow-gt'].map((s) => `<option value="${s}" ${v.headlightTint === s ? 'selected' : ''}>${s.toUpperCase()}</option>`).join('')}</select></div>
            <div class="tune-row"><span>Neon Underglow</span><select id="vis-glow">
              <option value="" ${!v.underglowColor ? 'selected' : ''}>OFF</option>
              <option value="#00e5ff" ${v.underglowColor === '#00e5ff' ? 'selected' : ''}>Cyan</option>
              <option value="#ff2e63" ${v.underglowColor === '#ff2e63' ? 'selected' : ''}>Crimson</option>
              <option value="#ffb703" ${v.underglowColor === '#ffb703' ? 'selected' : ''}>Amber</option>
              <option value="#22c55e" ${v.underglowColor === '#22c55e' ? 'selected' : ''}>Jade</option>
            </select></div>
          </div>
        </div>
      `;
    }

    this.open('garage', tabs + body);

    this.card.querySelectorAll('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => this.openGarage(b.getAttribute('data-tab') as 'cars'))
    );
    this.card.querySelectorAll('[data-drive]').forEach((b) =>
      b.addEventListener('click', () => {
        e.switchActiveVehicle(b.getAttribute('data-drive')!);
        this.openGarage('cars');
      })
    );
    this.card.querySelectorAll('[data-buy]').forEach((b) =>
      b.addEventListener('click', () => {
        const sp = getVehicleSpecById(b.getAttribute('data-buy')!);
        const res = e.buyVehicle(sp);
        e.notify(res.message);
        this.openGarage(res.ok ? 'cars' : 'dealership');
      })
    );

    if (tab === 'tuning') {
      this.card.querySelectorAll('[data-stage]').forEach((b) =>
        b.addEventListener('click', () => {
          const [key, lvl, cost] = b.getAttribute('data-stage')!.split(':');
          e.applyTuningChange({ [key]: Number(lvl) }, Number(cost));
          this.openGarage('tuning');
        })
      );
      this.card.querySelector('#tune-swap')?.addEventListener('change', (ev) => {
        const val = (ev.target as HTMLSelectElement).value;
        e.applyTuningChange({ engineSwapId: val }, val ? UPGRADE_COSTS.engineSwap : 0);
        this.openGarage('tuning');
      });
      this.card.querySelector('#tune-tire')?.addEventListener('change', (ev) => {
        const val = (ev.target as HTMLSelectElement).value as TireCompound;
        e.applyTuningChange({ tireCompound: val }, UPGRADE_COSTS.tires[val]);
        this.openGarage('tuning');
      });
      this.card.querySelector('#tune-diff')?.addEventListener('change', (ev) => {
        e.applyTuningChange({ diffType: (ev.target as HTMLSelectElement).value as DiffType }, 0);
        this.openGarage('tuning');
      });
      this.card.querySelector('#btn-angle-kit')?.addEventListener('click', () => {
        if (!owned.tuning.steerAngleKit) e.applyTuningChange({ steerAngleKit: true }, UPGRADE_COSTS.steerAngleKit);
        this.openGarage('tuning');
      });
      const bindSlider = (id: string, key: string) => {
        this.card.querySelector(id)?.addEventListener('input', (ev) => {
          e.applyTuningChange({ [key]: Number((ev.target as HTMLInputElement).value) }, 0);
        });
      };
      bindSlider('#sl-fd', 'finalDriveScale');
      bindSlider('#sl-rh', 'rideHeightOffset');
      bindSlider('#sl-fs', 'frontSpringScale');
      bindSlider('#sl-rs', 'rearSpringScale');
      bindSlider('#sl-cf', 'camberFrontDeg');
      bindSlider('#sl-cr', 'camberRearDeg');
      bindSlider('#sl-bb', 'brakeBiasFront');
    } else if (tab === 'visual') {
      const bindVis = (id: string, key: keyof VehicleVisualConfig, isNum = false) => {
        this.card.querySelector(id)?.addEventListener('input', (ev) => {
          const val = (ev.target as HTMLInputElement).value;
          e.updateVisual({ [key]: isNum ? Number(val) : val } as Partial<VehicleVisualConfig>);
        });
      };
      bindVis('#vis-paint', 'paintColor');
      bindVis('#vis-finish', 'paintFinish');
      bindVis('#vis-rim', 'rimColor');
      bindVis('#vis-caliper', 'caliperColor');
      bindVis('#vis-wheel', 'wheelStyle');
      bindVis('#vis-tint', 'windowTint', true);
      bindVis('#vis-spoiler', 'spoilerStyle');
      bindVis('#vis-bumper', 'frontBumperStyle');
      bindVis('#vis-hood', 'hoodStyle');
      bindVis('#vis-livery', 'liveryStyle');
      bindVis('#vis-livery-color', 'liveryColor');
      bindVis('#vis-hl', 'headlightTint');
      bindVis('#vis-glow', 'underglowColor');
    }
  }

  public openMapAndRaces(): void {
    const e = this.engine;
    const html = `
      <div class="modal-header">
        <div>
          <h2>WORLD MAP &amp; RACING EVENTS</h2>
          <p class="sub">Select a district landmark to fast-travel or enter a competitive discipline</p>
        </div>
        <button class="modal-close">✕</button>
      </div>
      <div class="tuning-layout">
        <div class="tune-section">
          <h3>Racing Disciplines (${e.races.length})</h3>
          <div class="grid-list compact">
            ${e.races
              .map((r) => {
                const rec = e.save.raceRecords[r.id];
                return `
                  <div class="item-card">
                    <div>
                      <strong>${r.name}</strong>
                      <div class="meta">${r.discipline.toUpperCase()} · ${r.district} · ${r.laps} Lap · ${r.aiCount} Rivals · 1st ${formatCredits(r.rewardCredits[0])}</div>
                      ${rec?.bestTimeSec ? `<div class="meta accent">Best: ${formatTime(rec.bestTimeSec)}${rec.bestDriftScore ? ` · Drift ${rec.bestDriftScore.toLocaleString()}` : ''}</div>` : ''}
                    </div>
                    <button class="hud-btn primary" data-race="${r.id}">Start</button>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
        <div class="tune-section">
          <h3>Fast Travel Landmarks</h3>
          <div class="grid-list compact">
            ${e.worldMap.landmarks
              .map(
                (lm) => `
                  <div class="item-card">
                    <div>
                      <strong>${lm.name}</strong>
                      <div class="meta">${lm.kind.toUpperCase()} · ${lm.district}</div>
                    </div>
                    <button class="hud-btn" data-tp="${lm.x},${lm.z},${lm.name}">Travel</button>
                  </div>
                `
              )
              .join('')}
          </div>
          <h3 style="margin-top:16px;">Environment Controls</h3>
          <div class="tune-row">
            <strong>Weather</strong>
            <select id="env-weather">
              ${(['clear', 'overcast', 'fog', 'rain', 'storm'] as WeatherCondition[])
                .map((w) => `<option value="${w}" ${e.weather.condition === w ? 'selected' : ''}>${w.toUpperCase()}</option>`)
                .join('')}
            </select>
          </div>
          <label class="slider-row"><span>Time of Day (${Math.floor(e.weather.timeOfDayHours)}:00)</span><input type="range" id="env-time" min="0" max="23.9" step="0.25" value="${e.weather.timeOfDayHours}" /></label>
        </div>
      </div>
    `;

    this.open('map', html);
    this.card.querySelectorAll('[data-race]').forEach((b) =>
      b.addEventListener('click', () => {
        const race = e.races.find((r) => r.id === b.getAttribute('data-race'));
        if (race) {
          this.close();
          e.startRace(race);
        }
      })
    );
    this.card.querySelectorAll('[data-tp]').forEach((b) =>
      b.addEventListener('click', () => {
        const [x, z, name] = b.getAttribute('data-tp')!.split(',');
        e.fastTravel(Number(x), Number(z), 0, name);
        this.close();
      })
    );
    this.card.querySelector('#env-weather')?.addEventListener('change', (ev) => {
      e.setWeather((ev.target as HTMLSelectElement).value as WeatherCondition);
    });
    this.card.querySelector('#env-time')?.addEventListener('input', (ev) => {
      e.setTimeOfDay(Number((ev.target as HTMLInputElement).value));
    });
  }

  public openMultiplayer(): void {
    const e = this.engine;
    const mp = e.multiplayer;
    const html = `
      <div class="modal-header">
        <div>
          <h2>ONLINE MULTIPLAYER LOBBY</h2>
          <p class="sub">Real WebSocket server synchronization — run <code>npm run server</code> for local backend hosting</p>
        </div>
        <button class="modal-close">✕</button>
      </div>
      <div class="tune-section">
        <div class="tune-row"><strong>Status</strong><span class="pill ${mp.connected ? 'on' : ''}">${mp.statusText}</span></div>
        <div class="tune-row"><strong>Driver Name</strong><input id="mp-name" class="text-in" value="${e.save.playerName}" maxlength="24" /></div>
        <div class="tune-row"><strong>Session Room ID</strong><input id="mp-room" class="text-in" value="${mp.roomId || 'public-tokyo-1'}" maxlength="32" /></div>
        <div class="row-actions">
          <button id="mp-connect" class="hud-btn primary">${mp.connected ? 'Reconnect Room' : 'Connect Online'}</button>
          ${mp.connected ? '<button id="mp-disconnect" class="hud-btn danger">Disconnect</button>' : ''}
        </div>
        <div style="margin-top:14px;">
          <strong>Remote Players in Room (${mp.remotePlayers.size})</strong>
          <div class="grid-list compact">
            ${Array.from(mp.remotePlayers.values())
              .map((p) => `<div class="item-card"><div><strong>${p.name}</strong><div class="meta">${p.vehicleSpecId} · ${Math.round(p.speedKmh)} km/h</div></div></div>`)
              .join('') || '<p class="meta">No other drivers currently in this room.</p>'}
          </div>
        </div>
      </div>
    `;
    this.open('mp', html);
    this.card.querySelector('#mp-connect')?.addEventListener('click', () => {
      const name = (this.card.querySelector('#mp-name') as HTMLInputElement).value.trim() || 'Driver';
      const room = (this.card.querySelector('#mp-room') as HTMLInputElement).value.trim() || 'public-tokyo-1';
      e.save.playerName = name;
      e.saveNow();
      mp.connect(name, room);
      setTimeout(() => { if (this.activeModal === 'mp') this.openMultiplayer(); }, 450);
    });
    this.card.querySelector('#mp-disconnect')?.addEventListener('click', () => {
      mp.disconnect();
      this.openMultiplayer();
    });
  }

  public async openMarketplace(): Promise<void> {
    const e = this.engine;
    this.open(
      'market',
      `<div class="modal-header"><div><h2>PLAYER VEHICLE MARKETPLACE</h2><p class="sub">Server-validated listings and atomic vehicle trades</p></div><button class="modal-close">✕</button></div><p class="meta">Loading live marketplace listings...</p>`
    );
    let listingsHtml = '';
    try {
      const listings = await e.multiplayer.fetchMarketplace();
      listingsHtml = listings.length
        ? listings
            .map(
              (l) => `
              <div class="item-card">
                <div class="color-swatch" style="background:${l.visual?.paintColor || '#d92638'}"></div>
                <div><strong>${l.vehicleName}</strong><div class="meta">Seller: ${l.sellerName} · ${formatCredits(l.price)}</div></div>
                <button class="hud-btn primary" data-buy-lst="${l.listingId}">Buy</button>
              </div>`
            )
            .join('')
        : '<p class="meta">No player listings yet. List one of your owned vehicles below!</p>';
    } catch {
      listingsHtml = '<p class="meta warn">Backend marketplace server is offline. Start it with <code>npm run server</code> to enable live trading.</p>';
    }

    if (this.activeModal !== 'market') return;
    this.card.innerHTML = `
      <div class="modal-header">
        <div>
          <h2>PLAYER VEHICLE MARKETPLACE</h2>
          <p class="sub">Server-validated listings and atomic vehicle trades</p>
        </div>
        <button class="modal-close">✕</button>
      </div>
      <div class="tune-section">
        <h3>Live Listings</h3>
        <div class="grid-list compact">${listingsHtml}</div>
        <h3 style="margin-top:16px;">List Active Vehicle (${e.activeSpec.base.name})</h3>
        <div class="tune-row">
          <input id="mk-price" class="text-in" type="number" min="1000" max="5000000" value="45000" />
          <button id="mk-list-btn" class="hud-btn primary">Create Listing</button>
        </div>
      </div>
    `;
    this.card.querySelectorAll('.modal-close').forEach((btn) => btn.addEventListener('click', () => this.close()));
    this.card.querySelector('#mk-list-btn')?.addEventListener('click', async () => {
      try {
        const price = Number((this.card.querySelector('#mk-price') as HTMLInputElement).value);
        await e.multiplayer.listVehicle({
          vehicleInstanceId: e.activeOwned.instanceId,
          specId: e.activeOwned.specId,
          vehicleName: e.activeSpec.base.name,
          visual: e.activeOwned.visual,
          price
        });
        e.notify('Listed on marketplace!');
        void this.openMarketplace();
      } catch (err) {
        e.notify(err instanceof Error ? err.message : 'Listing failed');
      }
    });
    this.card.querySelectorAll('[data-buy-lst]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          const res = await e.multiplayer.buyListing(b.getAttribute('data-buy-lst')!);
          e.save.credits = res.newCredits;
          e.notify(`Purchased ${res.listing.vehicleName}!`);
          void this.openMarketplace();
        } catch (err) {
          e.notify(err instanceof Error ? err.message : 'Purchase failed');
        }
      })
    );
  }

  public openSettings(): void {
    const e = this.engine;
    const html = `
      <div class="modal-header">
        <div><h2>SETTINGS &amp; ASSISTS</h2><p class="sub">Graphics quality, simulation assists, transmission, and audio</p></div>
        <button class="modal-close">✕</button>
      </div>
      <div class="tuning-layout">
        <div class="tune-section">
          <h3>Driving Assists &amp; Controls</h3>
          <div class="tune-row"><strong>Transmission</strong><select id="st-tx"><option value="auto" ${e.save.assists.transmissionMode === 'auto' ? 'selected' : ''}>Automatic</option><option value="manual" ${e.save.assists.transmissionMode === 'manual' ? 'selected' : ''}>Manual (Q/E)</option></select></div>
          <label class="tune-row"><span>ABS (Anti-lock Braking)</span><input type="checkbox" id="st-abs" ${e.save.assists.abs ? 'checked' : ''} /></label>
          <label class="tune-row"><span>TCS (Traction Control)</span><input type="checkbox" id="st-tcs" ${e.save.assists.tcs ? 'checked' : ''} /></label>
          <label class="tune-row"><span>ESC (Stability Control)</span><input type="checkbox" id="st-esc" ${e.save.assists.esc ? 'checked' : ''} /></label>
          <label class="slider-row"><span>Steer Sensitivity (${e.save.assists.steerSensitivity.toFixed(1)})</span><input type="range" id="st-steer" min="0.5" max="1.8" step="0.1" value="${e.save.assists.steerSensitivity}" /></label>
          <label class="slider-row"><span>Counter-Steer Assist (${Math.round(e.save.assists.autoCounterSteer * 100)}%)</span><input type="range" id="st-cs" min="0" max="1" step="0.05" value="${e.save.assists.autoCounterSteer}" /></label>
        </div>
        <div class="tune-section">
          <h3>Graphics &amp; Audio</h3>
          <div class="tune-row"><strong>Quality Preset</strong><select id="st-gfx">${['low', 'medium', 'high', 'ultra'].map((q) => `<option value="${q}" ${e.save.graphics.preset === q ? 'selected' : ''}>${q.toUpperCase()}</option>`).join('')}</select></div>
          <label class="tune-row"><span>Dynamic Shadows</span><input type="checkbox" id="st-sh" ${e.save.graphics.shadows ? 'checked' : ''} /></label>
          <label class="tune-row"><span>Ambient Traffic</span><input type="checkbox" id="st-tr" ${e.save.graphics.dynamicTraffic ? 'checked' : ''} /></label>
          <label class="slider-row"><span>Master Volume (${Math.round(e.save.audio.masterVolume * 100)}%)</span><input type="range" id="st-vol" min="0" max="1" step="0.05" value="${e.save.audio.masterVolume}" /></label>
          <label class="slider-row"><span>Engine Volume (${Math.round(e.save.audio.engineVolume * 100)}%)</span><input type="range" id="st-evol" min="0" max="1" step="0.05" value="${e.save.audio.engineVolume}" /></label>
          <div class="row-actions" style="margin-top:12px;">
            <button id="st-reset-car" class="hud-btn">Reset Car to Road</button>
            <button id="st-reset-save" class="hud-btn danger">Reset Save Data</button>
          </div>
        </div>
      </div>
    `;
    this.open('settings', html);
    this.card.querySelector('#st-tx')?.addEventListener('change', (ev) => { e.save.assists.transmissionMode = (ev.target as HTMLSelectElement).value as 'auto' | 'manual'; e.saveNow(); });
    this.card.querySelector('#st-abs')?.addEventListener('change', (ev) => { e.save.assists.abs = (ev.target as HTMLInputElement).checked; e.saveNow(); });
    this.card.querySelector('#st-tcs')?.addEventListener('change', (ev) => { e.save.assists.tcs = (ev.target as HTMLInputElement).checked; e.saveNow(); });
    this.card.querySelector('#st-esc')?.addEventListener('change', (ev) => { e.save.assists.esc = (ev.target as HTMLInputElement).checked; e.saveNow(); });
    this.card.querySelector('#st-steer')?.addEventListener('input', (ev) => { e.save.assists.steerSensitivity = Number((ev.target as HTMLInputElement).value); e.saveNow(); });
    this.card.querySelector('#st-cs')?.addEventListener('input', (ev) => { e.save.assists.autoCounterSteer = Number((ev.target as HTMLInputElement).value); e.saveNow(); });
    this.card.querySelector('#st-gfx')?.addEventListener('change', (ev) => { e.save.graphics.preset = (ev.target as HTMLSelectElement).value as 'high'; e.applyGraphicsSettings(); });
    this.card.querySelector('#st-sh')?.addEventListener('change', (ev) => { e.save.graphics.shadows = (ev.target as HTMLInputElement).checked; e.applyGraphicsSettings(); });
    this.card.querySelector('#st-tr')?.addEventListener('change', (ev) => { e.save.graphics.dynamicTraffic = (ev.target as HTMLInputElement).checked; e.applyGraphicsSettings(); });
    this.card.querySelector('#st-vol')?.addEventListener('input', (ev) => { e.save.audio.masterVolume = Number((ev.target as HTMLInputElement).value); e.saveNow(); });
    this.card.querySelector('#st-evol')?.addEventListener('input', (ev) => { e.save.audio.engineVolume = Number((ev.target as HTMLInputElement).value); e.saveNow(); });
    this.card.querySelector('#st-reset-car')?.addEventListener('click', () => { e.resetToNearestRoad(); this.close(); });
    this.card.querySelector('#st-reset-save')?.addEventListener('click', () => { e.resetAllProgress(); this.close(); });
  }

  public showRaceResult(result: RaceResultSummary): void {
    const html = `
      <div class="modal-header">
        <div>
          <h2>FINISH — P${result.position} / ${result.totalRacers}</h2>
          <p class="sub">${result.raceName} · Time ${formatTime(result.totalTimeSec)}${result.newRecord ? ' · NEW RECORD!' : ''}</p>
        </div>
        <button class="modal-close">✕</button>
      </div>
      <div class="tune-section">
        <div class="result-rewards">
          <span>Credits Earned: <strong>+${formatCredits(result.creditsEarned)}</strong></span>
          <span>XP Earned: <strong>+${result.xpEarned}</strong></span>
          ${result.driftScore > 0 ? `<span>Drift Score: <strong>${result.driftScore.toLocaleString()}</strong></span>` : ''}
        </div>
        <div class="grid-list compact">
          ${result.standings
            .map((s) => `<div class="item-card ${s.isPlayer ? 'selected' : ''}"><div><strong>P${s.position} · ${s.name}</strong><div class="meta">${s.vehicleName}${s.finishTimeSec ? ` · ${formatTime(s.finishTimeSec)}` : ''}</div></div></div>`)
            .join('')}
        </div>
        <div class="row-actions" style="margin-top:16px;">
          <button id="res-roam" class="hud-btn primary">Return to Free Roam</button>
        </div>
      </div>
    `;
    this.open('result', html);
    this.card.querySelector('#res-roam')?.addEventListener('click', () => {
      this.engine.quitRace();
      this.close();
    });
  }
}
