def sub(path, old, new, count=1):
    s=open(path).read()
    assert s.count(old)>=1, (path, old[:70])
    open(path,'w').write(s.replace(old,new,count))
V='src/vehicles/VehicleMeshBuilder.ts'
sub(V,"color: 0x101216, metalness: 0.5, roughness: 0.45 }));\n  spinner.add(rimBarrel)","color: 0x101216, metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide }));\n  spinner.add(rimBarrel)")

T='src/core/types.ts'
sub(T,"  usingTouch: boolean;","  usingTouch: boolean;\n  /** Set for the local player's input; enables speed-sensitive steering (AI drivers leave it unset). */\n  player?: boolean;\n  analogSteer?: boolean;")

P='src/physics/VehiclePhysics.ts'
sub(P,"import { computeTireForces,","import { playerSteerRate, playerSteerTarget } from './Steering.ts';\nimport { computeTireForces,")
s=open(P).read()
a=s.index('    // Speed-sensitive steering limit prevents'); b=s.index('    // Smart reverse handling')
new='''    let desiredSteer: number;
    let steerRate: number;
    if (input.player) {
      desiredSteer = playerSteerTarget({
        input: input.steer,
        speedMs,
        forwardSpeedMs: forwardSpeed,
        lateralSpeedMs: lateralSpeed,
        maxSteerAngleDeg: spec.suspension.maxSteerAngleDeg,
        wheelbase: spec.base.dimensions.wheelbase,
        sensitivity: sens,
        counterSteerAssist: assists.autoCounterSteer
      });
      steerRate = playerSteerRate(this.smoothSteer, desiredSteer, speedMs, input.analogSteer === true);
    } else {
      const speedSteerScale = clamp(1.0 - (speedMs / 75) * 0.42, 0.56, 1.0);
      desiredSteer = clamp(input.steer * sens * speedSteerScale, -1, 1);
      steerRate = 5.6;
    }
    this.smoothSteer += (desiredSteer - this.smoothSteer) * Math.min(1, clampedDt * steerRate);

'''
s=s[:a]+new+s[b:]
open(P,'w').write(s)

I='src/input/InputManager.ts'
sub(I,"import type { ControlBindings","import { shapeAnalogSteer } from '../physics/Steering.ts';\nimport type { ControlBindings")
sub(I,"  private pendingShiftUp = false;","  private padButtons: boolean[] = [];\n  private pendingShiftUp = false;")
sub(I,"      const dead = 0.08;\n      const sx = pad.axes[0] ?? 0;\n      gpSteer = Math.abs(sx) > dead ? sx : 0;","      gpSteer = shapeAnalogSteer(pad.axes[0] ?? 0, 0.08);")
sub(I,"      gpHandbrake = pad.buttons[0]?.pressed ? 1 : 0;\n    }",'''      gpHandbrake = pad.buttons[0]?.pressed ? 1 : 0;

      // Edge-triggered buttons: LB/RB shift, Y camera, Back resets.
      const tapped = (i: number) => {
        const down = pad.buttons[i]?.pressed ?? false;
        const fresh = down && !this.padButtons[i];
        this.padButtons[i] = down;
        return fresh;
      };
      if (tapped(4)) this.pendingShiftDown = true;
      if (tapped(5)) this.pendingShiftUp = true;
      if (tapped(3)) this.pendingCamera = true;
      if (tapped(8)) this.pendingReset = true;
      // Right stick looks around.
      this.camDeltaX += shapeAnalogSteer(pad.axes[2] ?? 0, 0.15) * 14;
      this.camDeltaY += shapeAnalogSteer(pad.axes[3] ?? 0, 0.15) * 10;
    }''')
s=open(I).read()
a=s.index('    const steer = clamp('); b=s.index('    const handbrake = clamp(', a)
s=s[:a]+'''    const touchSteer = shapeAnalogSteer(this.touchState.steer, 0.06);
    const analogSteer = gpSteer !== 0 || touchSteer !== 0;
    const steer = clamp(gpSteer !== 0 ? gpSteer : touchSteer !== 0 ? touchSteer : kbSteer, -1, 1);
'''+s[b:]
s=s.replace("usingTouch: this.touchActive && Math.abs(this.touchState.steer) > 0.01","usingTouch: this.touchActive && Math.abs(this.touchState.steer) > 0.01,\n      player: true,\n      analogSteer")
open(I,'w').write(s)

H='src/ui/HUD.ts'
sub(H,'''          <button id="t-left" class="touch-btn">◀</button>
          <button id="t-right" class="touch-btn">▶</button>''','''          <div id="t-steer" class="steer-pad" role="slider" aria-label="Steering" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0">
            <span>◀</span><i class="steer-knob"></i><span>▶</span>
          </div>''')
s=open(H).read()
a=s.index("    bindHold('#t-left'"); b=s.index("    bindHold('#t-gas'")
s=s[:a]+'''    // Analog steering: drag left/right; the further from centre, the more lock.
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
'''+s[b:]
open(H,'w').write(s)

open('src/style.css','a').write('''
/* Analog steering pad and pedal cluster */
.steer-pad {
  position: relative; display: flex; align-items: center; justify-content: space-between;
  width: clamp(138px, 38vw, 210px); height: 76px; padding: 0 12px; box-sizing: border-box;
  border-radius: 38px; background: rgba(12, 16, 22, 0.6); border: 1px solid rgba(255, 255, 255, 0.25);
  color: rgba(255, 255, 255, 0.55); touch-action: none; user-select: none; -webkit-user-select: none;
}
.steer-knob {
  position: absolute; left: calc(50% - 29px); top: 8px; width: 58px; height: 58px; border-radius: 50%;
  background: rgba(255, 255, 255, 0.28); border: 2px solid rgba(255, 255, 255, 0.7); pointer-events: none;
}
.touch-controls .touch-right { flex-wrap: wrap; justify-content: flex-end; align-items: flex-end; max-width: 52vw; }
.touch-controls .touch-btn.gas { width: 70px; height: 96px; border-radius: 22px; }
.touch-controls .touch-btn.brk { width: 66px; height: 74px; border-radius: 20px; }
''')

C='src/graphics/CameraSystem.ts'
sub(C,"  private initialized = false;",'''  private initialized = false;
  private heading = 0;
  private lookYaw = 0;
  private lookIdle = 0;''')
s=open(C).read()
a=s.index("    // Velocity-aligned horizontal heading"); b=s.index("    // Speed-dependent FOV surge")
s=s[:a]+s[b:]
a=s.index("    if (this.mode === 'chase' || this.mode === 'close-chase') {"); b=s.index("    } else if (this.mode === 'hood') {")
s=s[:a]+'''    if (this.mode === 'chase' || this.mode === 'close-chase') {
      // Follow the car's heading (blended toward travel direction in a slide). Damping the angle rather
      // than the position keeps the car the same size on screen at any speed.
      let aim = Math.atan2(fwd.x, fwd.z);
      if (state.forwardSpeedMs > 5.5) {
        const travel = Math.atan2(state.velocity.x, state.velocity.z);
        aim += Math.atan2(Math.sin(travel - aim), Math.cos(travel - aim)) * 0.4;
      }
      if (!this.initialized) this.heading = aim;
      this.heading += Math.atan2(Math.sin(aim - this.heading), Math.cos(aim - this.heading)) * (1 - Math.exp(-5.5 * dt));

      // Drag or right stick to look around; springs back once released.
      if (Math.abs(input.freeCamDeltaX) > 0.5) {
        this.lookYaw = clamp(this.lookYaw - input.freeCamDeltaX * 0.005 * cameraSensitivity, -Math.PI, Math.PI);
        this.lookIdle = 0;
      } else {
        this.lookIdle += dt;
        if (this.lookIdle > 0.8) this.lookYaw *= Math.exp(-4 * dt);
      }
      const yaw = this.heading + this.lookYaw;
      const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));

      const speedPull = graphics.motionEffects ? clamp(state.speedKmh / 300, 0, 1) : 0;
      const dist = (this.mode === 'chase' ? Math.max(5.6, d.length * 1.34) : Math.max(4.3, d.length * 1.02)) + speedPull * 0.7;
      const height = this.mode === 'chase' ? Math.max(1.7, d.height * 1.4) : Math.max(1.3, d.height * 1.1);

      targetPos.copy(carPos).addScaledVector(dir, -dist);
      targetPos.y += height;
      const gY = sampleGroundHeight(targetPos.x, targetPos.z);
      if (targetPos.y < gY + 0.9) targetPos.y = gY + 0.9;
      targetLook.copy(carPos).addScaledVector(dir, 2.6);
      targetLook.y += d.height * 0.42;

      if (!this.initialized) {
        this.smoothPos.copy(targetPos);
        this.initialized = true;
      }
      // Only height is smoothed, to soak up bumps and kerbs.
      targetPos.y = lerp(this.smoothPos.y, targetPos.y, 1 - Math.exp(-9 * dt));
      this.smoothPos.copy(targetPos);
      this.smoothLook.copy(targetLook);

      camera.position.copy(this.smoothPos);
      camera.lookAt(this.smoothLook);
'''+s[b:]
open(C,'w').write(s)
