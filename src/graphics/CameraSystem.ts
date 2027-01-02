import * as THREE from 'three';
import { clamp, lerp } from '../core/math.ts';
import type { CameraMode, GraphicsSettings, InputState, VehicleSpec, VehicleState } from '../core/types.ts';

const CAMERA_ORDER: CameraMode[] = ['chase', 'close-chase', 'hood', 'cockpit', 'bumper', 'free'];

export class CameraSystem {
  public mode: CameraMode = 'chase';
  private smoothPos = new THREE.Vector3(0, 5, -10);
  private smoothLook = new THREE.Vector3(0, 2, 0);
  private freeYaw = 0.6;
  private freePitch = 0.25;
  private freeDist = 8.5;
  private initialized = false;
  private heading = 0;
  private lookYaw = 0;
  private lookIdle = 0;

  public cycleMode(): CameraMode {
    const idx = CAMERA_ORDER.indexOf(this.mode);
    this.mode = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    return this.mode;
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  public isInterior(): boolean {
    return this.mode === 'cockpit';
  }

  public update(
    camera: THREE.PerspectiveCamera,
    state: VehicleState,
    spec: VehicleSpec,
    input: InputState,
    graphics: GraphicsSettings,
    sampleGroundHeight: (x: number, z: number) => number,
    cameraSensitivity: number,
    dt: number
  ): void {
    const q = new THREE.Quaternion(state.quaternion.x, state.quaternion.y, state.quaternion.z, state.quaternion.w);
    const carPos = new THREE.Vector3(state.position.x, state.position.y, state.position.z);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const d = spec.dimensions;

    // Speed-dependent FOV surge for visceral sense of speed
    const speedFovAdd = graphics.motionEffects ? clamp((state.speedKmh / 265) * 22, 0, 23) : 0;
    const driftFovAdd = graphics.motionEffects ? clamp(Math.abs(state.lateralSpeedMs) * 0.16, 0, 3.5) : 0;
    const targetFov = clamp(graphics.fovBase + (this.mode === 'cockpit' ? -2 : 0) + speedFovAdd + driftFovAdd, 54, 106);
    camera.fov = lerp(camera.fov, targetFov, clamp(dt * 4.5, 0, 1));
    camera.updateProjectionMatrix();

    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();

    if (this.mode === 'chase' || this.mode === 'close-chase') {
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
      // Lean the view into lateral load so the chase camera anticipates the
      // corner instead of lagging flat behind the car.
      const lat = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      targetLook.addScaledVector(lat, clamp(state.gForceLat * 0.22, -0.55, 0.55));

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
      // A whisper of camera roll with lateral G sells weight transfer.
      if (graphics.motionEffects) camera.rotateZ(clamp(state.gForceLat * 0.012, -0.035, 0.035));
      if (graphics.motionEffects) {
        // Road buzz that grows with speed.
        const shake = clamp((state.speedKmh - 90) / 210, 0, 1) * 0.028;
        const time = performance.now() * 0.001;
        camera.position.x += Math.sin(time * 47) * shake;
        camera.position.y += Math.sin(time * 61 + 1.7) * shake * 0.7;
      }
    } else if (this.mode === 'hood') {
      const local = new THREE.Vector3(0, d.height * 0.56, d.length * 0.16).applyQuaternion(q);
      camera.position.copy(carPos).add(local);
      targetLook.copy(camera.position).addScaledVector(fwd, 18).addScaledVector(up, -0.4);
      camera.lookAt(targetLook);
    } else if (this.mode === 'bumper') {
      const local = new THREE.Vector3(0, -d.cgHeight + 0.46, d.length * 0.5 + 0.25).applyQuaternion(q);
      camera.position.copy(carPos).add(local);
      targetLook.copy(camera.position).addScaledVector(fwd, 20);
      camera.lookAt(targetLook);
    } else if (this.mode === 'cockpit') {
      // Authentic right-hand-drive Japanese cockpit view
      const local = new THREE.Vector3(d.width * 0.18, d.height * 0.52, -d.length * 0.04).applyQuaternion(q);
      camera.position.copy(carPos).add(local);
      const gShake = new THREE.Vector3(
        clamp(-state.gForceLat * 0.06, -0.1, 0.1),
        clamp(-state.gForceLong * 0.04, -0.08, 0.08),
        0
      ).applyQuaternion(q);
      camera.position.add(gShake);
      targetLook.copy(camera.position).addScaledVector(fwd, 16).addScaledVector(up, -0.5);
      camera.lookAt(targetLook);
    } else {
      // Free orbit camera (drag mouse/touch + wheel zoom)
      this.freeYaw -= input.freeCamDeltaX * 0.0055 * cameraSensitivity;
      this.freePitch = clamp(this.freePitch + input.freeCamDeltaY * 0.004 * cameraSensitivity, 0.06, 1.32);
      this.freeDist = clamp(this.freeDist + input.freeCamZoom * 0.01, 3.6, 20);

      const ox = Math.sin(this.freeYaw) * Math.cos(this.freePitch) * this.freeDist;
      const oy = Math.sin(this.freePitch) * this.freeDist;
      const oz = Math.cos(this.freeYaw) * Math.cos(this.freePitch) * this.freeDist;
      targetPos.set(carPos.x + ox, carPos.y + oy + 0.8, carPos.z + oz);
      const gY = sampleGroundHeight(targetPos.x, targetPos.z);
      if (targetPos.y < gY + 0.8) targetPos.y = gY + 0.8;
      camera.position.copy(targetPos);
      camera.lookAt(carPos.x, carPos.y + 0.7, carPos.z);
    }
  }
}
