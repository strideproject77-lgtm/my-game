import { clamp } from '../core/math.ts';
import type { ControlBindings, InputState } from '../core/types.ts';

export class InputManager {
  private keys = new Set<string>();
  private bindings: ControlBindings;
  private touchState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: 0
  };
  private touchActive = false;

  private pendingShiftUp = false;
  private pendingShiftDown = false;
  private pendingCamera = false;
  private pendingLights = false;
  private pendingHighBeams = false;
  private pendingReset = false;

  private dragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private camDeltaX = 0;
  private camDeltaY = 0;
  private camZoom = 0;

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: () => void;
  private onWheelBound: (e: WheelEvent) => void;
  private onBlurBound: () => void;

  public onGlobalHotkey?: (action: 'map' | 'garage') => void;
  private blocked = false;

  constructor(bindings: ControlBindings) {
    this.bindings = { ...bindings };

    this.onKeyDownBound = (e) => {
      // Ignore hotkeys while typing in inputs
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === this.bindings.map && !e.repeat) {
        this.onGlobalHotkey?.('map');
        return;
      }
      if (e.code === this.bindings.garage && !e.repeat) {
        this.onGlobalHotkey?.('garage');
        return;
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        if (e.code === this.bindings.shiftUp) this.pendingShiftUp = true;
        if (e.code === this.bindings.shiftDown) this.pendingShiftDown = true;
        if (e.code === this.bindings.camera) this.pendingCamera = true;
        if (e.code === this.bindings.lights) this.pendingLights = true;
        if (e.code === 'KeyK') this.pendingHighBeams = true;
        if (e.code === this.bindings.reset) this.pendingReset = true;
      }
      this.keys.add(e.code);
    };

    this.onKeyUpBound = (e) => {
      this.keys.delete(e.code);
    };

    this.onPointerDownBound = (e) => {
      if ((e.target as HTMLElement)?.closest('.ui-overlay, .modal-card, .touch-controls, button, input, select')) return;
      this.dragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };

    this.onPointerMoveBound = (e) => {
      if (!this.dragging) return;
      this.camDeltaX += e.clientX - this.lastPointerX;
      this.camDeltaY += e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };

    this.onPointerUpBound = () => {
      this.dragging = false;
    };

    this.onWheelBound = (e) => {
      this.camZoom += e.deltaY;
    };

    this.onBlurBound = () => {
      this.keys.clear();
      this.dragging = false;
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('wheel', this.onWheelBound, { passive: true });
    window.addEventListener('blur', this.onBlurBound);
  }

  public setBindings(bindings: ControlBindings): void {
    this.bindings = { ...bindings };
  }

  public setBlocked(blocked: boolean): void {
    this.blocked = blocked;
    if (blocked) {
      this.keys.clear();
      this.touchState.throttle = 0;
      this.touchState.brake = 0;
      this.touchState.steer = 0;
      this.touchState.handbrake = 0;
    }
  }

  public setTouchValues(partial: Partial<typeof this.touchState>): void {
    Object.assign(this.touchState, partial);
    this.touchActive = true;
  }

  public triggerAction(action: 'shiftUp' | 'shiftDown' | 'camera' | 'lights' | 'reset'): void {
    if (action === 'shiftUp') this.pendingShiftUp = true;
    else if (action === 'shiftDown') this.pendingShiftDown = true;
    else if (action === 'camera') this.pendingCamera = true;
    else if (action === 'lights') this.pendingLights = true;
    else if (action === 'reset') this.pendingReset = true;
  }

  public sample(): InputState {
    if (this.blocked) {
      this.pendingShiftUp = false;
      this.pendingShiftDown = false;
      this.pendingCamera = false;
      this.pendingLights = false;
      this.pendingHighBeams = false;
      this.pendingReset = false;
      this.camDeltaX = 0;
      this.camDeltaY = 0;
      this.camZoom = 0;
      return {
        throttle: 0, brake: 0, steer: 0, handbrake: 0, clutch: 0,
        shiftUpPressed: false, shiftDownPressed: false, cameraTogglePressed: false,
        lightsTogglePressed: false, highBeamsTogglePressed: false, resetPressed: false,
        horn: false, freeCamDeltaX: 0, freeCamDeltaY: 0, freeCamZoom: 0, usingTouch: false
      };
    }

    const kbThrottle = this.keys.has(this.bindings.throttle) || this.keys.has('ArrowUp') ? 1 : 0;
    const kbBrake = this.keys.has(this.bindings.brake) || this.keys.has('ArrowDown') ? 1 : 0;
    const kbLeft = this.keys.has(this.bindings.left) || this.keys.has('ArrowLeft') ? 1 : 0;
    const kbRight = this.keys.has(this.bindings.right) || this.keys.has('ArrowRight') ? 1 : 0;
    const kbSteer = kbRight - kbLeft;
    const kbHandbrake = this.keys.has(this.bindings.handbrake) ? 1 : 0;
    const kbClutch = this.keys.has(this.bindings.clutch) ? 1 : 0;
    const kbHorn = this.keys.has(this.bindings.horn);

    // Gamepad API polling (Xbox / PlayStation / wheel-style triggers)
    let gpThrottle = 0;
    let gpBrake = 0;
    let gpSteer = 0;
    let gpHandbrake = 0;
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads?.[0];
    if (pad) {
      const dead = 0.08;
      const sx = pad.axes[0] ?? 0;
      gpSteer = Math.abs(sx) > dead ? sx : 0;
      gpThrottle = pad.buttons[7]?.value ?? 0; // RT / R2
      gpBrake = pad.buttons[6]?.value ?? 0;    // LT / L2
      gpHandbrake = pad.buttons[0]?.pressed ? 1 : 0;
    }

    const throttle = clamp(Math.max(kbThrottle, gpThrottle, this.touchState.throttle), 0, 1);
    const brake = clamp(Math.max(kbBrake, gpBrake, this.touchState.brake), 0, 1);
    const steer = clamp(
      Math.abs(gpSteer) > 0.08 ? gpSteer : Math.abs(this.touchState.steer) > 0.02 ? this.touchState.steer : kbSteer,
      -1,
      1
    );
    const handbrake = clamp(Math.max(kbHandbrake, gpHandbrake, this.touchState.handbrake), 0, 1);

    const out: InputState = {
      throttle,
      brake,
      steer,
      handbrake,
      clutch: kbClutch,
      shiftUpPressed: this.pendingShiftUp,
      shiftDownPressed: this.pendingShiftDown,
      cameraTogglePressed: this.pendingCamera,
      lightsTogglePressed: this.pendingLights,
      highBeamsTogglePressed: this.pendingHighBeams,
      resetPressed: this.pendingReset,
      horn: kbHorn,
      freeCamDeltaX: this.camDeltaX,
      freeCamDeltaY: this.camDeltaY,
      freeCamZoom: this.camZoom,
      usingTouch: this.touchActive && Math.abs(this.touchState.steer) > 0.01
    };

    this.pendingShiftUp = false;
    this.pendingShiftDown = false;
    this.pendingCamera = false;
    this.pendingLights = false;
    this.pendingHighBeams = false;
    this.pendingReset = false;
    this.camDeltaX = 0;
    this.camDeltaY = 0;
    this.camZoom = 0;

    return out;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('wheel', this.onWheelBound);
    window.removeEventListener('blur', this.onBlurBound);
  }
}
