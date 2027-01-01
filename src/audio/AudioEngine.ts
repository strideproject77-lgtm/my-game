import { clamp } from '../core/math.ts';
import type { AudioSettings, ComputedVehicleSpec, VehicleState } from '../core/types.ts';
import type { AudioEventFlags } from '../physics/VehiclePhysics.ts';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private interiorFilter: BiquadFilterNode | null = null;

  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSub: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineNoiseGain: GainNode | null = null;
  private engineNoiseFilter: BiquadFilterNode | null = null;

  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;

  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private hornOsc: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private unlocked = false;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      this.interiorFilter = ctx.createBiquadFilter();
      this.interiorFilter.type = 'lowpass';
      this.interiorFilter.frequency.value = 18000;
      this.interiorFilter.connect(ctx.destination);

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = 0.65;
      this.masterGain.connect(this.interiorFilter);

      // Shared white noise buffer for tires, wind, rain, BOV, and impacts
      const sampleRate = ctx.sampleRate;
      const len = sampleRate * 2;
      const buf = ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;

      // Multi-harmonic engine synthesizer
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0.0;
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 720;
      this.engineGain.connect(engFilter);
      engFilter.connect(this.masterGain);

      this.engineOsc1 = ctx.createOscillator();
      this.engineOsc1.type = 'triangle';
      this.engineOsc1.frequency.value = 80;
      this.engineOsc1.connect(this.engineGain);
      this.engineOsc1.start();

      this.engineOsc2 = ctx.createOscillator();
      this.engineOsc2.type = 'sine';
      this.engineOsc2.frequency.value = 160;
      this.engineOsc2.connect(this.engineGain);
      this.engineOsc2.start();

      this.engineSub = ctx.createOscillator();
      this.engineSub.type = 'sine';
      this.engineSub.frequency.value = 40;
      this.engineSub.connect(this.engineGain);
      this.engineSub.start();

      // Filtered exhaust texture adds restrained broadband energy beneath the engine harmonics.
      const exhaustSrc = ctx.createBufferSource();
      exhaustSrc.buffer = buf;
      exhaustSrc.loop = true;
      this.engineNoiseFilter = ctx.createBiquadFilter();
      this.engineNoiseFilter.type = 'bandpass';
      this.engineNoiseFilter.frequency.value = 260;
      this.engineNoiseFilter.Q.value = 0.72;
      this.engineNoiseGain = ctx.createGain();
      this.engineNoiseGain.gain.value = 0;
      exhaustSrc.connect(this.engineNoiseFilter);
      this.engineNoiseFilter.connect(this.engineNoiseGain);
      this.engineNoiseGain.connect(this.masterGain);
      exhaustSrc.start();

      // Turbo spool whine
      this.turboGain = ctx.createGain();
      this.turboGain.gain.value = 0;
      this.turboOsc = ctx.createOscillator();
      this.turboOsc.type = 'sine';
      this.turboOsc.frequency.value = 1400;
      this.turboOsc.connect(this.turboGain);
      this.turboGain.connect(this.masterGain);
      this.turboOsc.start();

      // Tire screech bandpass noise loop
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = buf;
      screechSrc.loop = true;
      this.screechFilter = ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1280;
      this.screechFilter.Q.value = 5.5;
      this.screechGain = ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSrc.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      screechSrc.start();

      // Wind rush noise
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = buf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.8;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      windSrc.connect(windFilter);
      windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSrc.start();

      // Rain ambience loop
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = buf;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'highpass';
      rainFilter.frequency.value = 1800;
      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      // Car horn
      this.hornOsc = ctx.createOscillator();
      this.hornOsc.type = 'sawtooth';
      this.hornOsc.frequency.value = 415;
      this.hornGain = ctx.createGain();
      this.hornGain.gain.value = 0;
      this.hornOsc.connect(this.hornGain);
      this.hornGain.connect(this.masterGain);
      this.hornOsc.start();

      this.unlocked = true;
    } catch {
      // Headless or blocked audio context safely ignored
    }
  }

  public update(
    state: VehicleState,
    spec: ComputedVehicleSpec,
    events: AudioEventFlags,
    rainIntensity: number,
    isInterior: boolean,
    settings: AudioSettings
  ): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || !this.interiorFilter) return;
    const now = this.ctx.currentTime;

    this.masterGain.gain.setTargetAtTime(clamp(settings.masterVolume, 0, 1), now, 0.04);
    const cutoff = isInterior && settings.interiorFilter ? 1450 : 18000;
    this.interiorFilter.frequency.setTargetAtTime(cutoff, now, 0.08);

    // Engine pitch mapped from cylinder count + RPM
    const rpmFrac = clamp(state.rpm / spec.engine.redlineRpm, 0.08, 1.12);
    const baseHz = spec.engine.soundPitchBase * (0.32 + rpmFrac * 1.55);
    const harmMult = spec.engine.cylinders >= 10 ? 1.5 : spec.engine.cylinders >= 6 ? 1.333 : 2.0;

    this.engineOsc1?.frequency.setTargetAtTime(baseHz, now, 0.03);
    this.engineOsc2?.frequency.setTargetAtTime(baseHz * harmMult, now, 0.03);
    this.engineSub?.frequency.setTargetAtTime(baseHz * 0.5, now, 0.03);

    const engVol = (0.028 + state.throttle * 0.095 + rpmFrac * 0.035) * settings.engineVolume;
    this.engineGain?.gain.setTargetAtTime(events.limiterCut ? engVol * 0.42 : engVol, now, 0.065);
    this.engineNoiseFilter?.frequency.setTargetAtTime(145 + rpmFrac * 420, now, 0.08);
    this.engineNoiseGain?.gain.setTargetAtTime((0.008 + state.throttle * 0.035 + rpmFrac * 0.014) * settings.engineVolume, now, 0.08);

    // Turbo spool whine
    const boostPos = Math.max(0, state.boostBar);
    this.turboOsc?.frequency.setTargetAtTime(1200 + boostPos * 1900, now, 0.05);
    this.turboGain?.gain.setTargetAtTime(boostPos * 0.022 * settings.engineVolume, now, 0.08);

    // Tire screech scaled to actual slip intensity across all 4 wheels
    let maxSkid = 0;
    for (const w of state.wheels) {
      if (w.grounded && w.skidIntensity > maxSkid) maxSkid = w.skidIntensity;
    }
    this.screechFilter?.frequency.setTargetAtTime(980 + clamp(state.speedKmh / 160, 0, 1) * 620, now, 0.05);
    this.screechGain?.gain.setTargetAtTime(clamp(maxSkid - 0.12, 0, 1) * 0.14 * settings.tireVolume, now, 0.04);

    // Wind & rain ambience
    const windLevel = clamp((state.speedKmh - 30) / 260, 0, 1) * 0.12 * settings.environmentVolume;
    this.windGain?.gain.setTargetAtTime(windLevel, now, 0.08);
    this.rainGain?.gain.setTargetAtTime(rainIntensity * 0.09 * settings.environmentVolume, now, 0.12);

    // Horn
    this.hornGain?.gain.setTargetAtTime(state.hornActive ? 0.11 : 0, now, 0.02);

    // One-shot blow-off valve hiss
    if (events.blowOff) {
      this.playBurst(2800, 0.075 * settings.engineVolume, 0.22);
    }
    // One-shot gear shift mechanical pop
    if (events.shift) {
      this.playBurst(260, 0.08 * settings.engineVolume, 0.08);
    }
    // Collision thump
    if (events.collisionIntensity > 0.08) {
      this.playBurst(140, 0.24 * events.collisionIntensity, 0.26);
    }
  }

  private playBurst(filterFreq: number, volume: number, durationSec: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + durationSec + 0.02);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
