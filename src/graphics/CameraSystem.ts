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

    // Velocity-aligned horizontal heading for natural drift chase framing
    const flatFwd = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
    const velFlat = new THREE.Vector3(state.velocity.x, 0, state.velocity.z);
    const chaseDir =
      state.speedMs > 5.5
        ? flatFwd.clone().lerp(velFlat.clone().normalize(), 0.32).normalize()
        : flatFwd;

    // Speed-dependent FOV surge for visceral sense of speed
    const speedFovAdd = graphics.motionEffects ? clamp((state.speedKmh / 290) * 14, 0, 15) : 0;
    const targetFov = clamp(graphics.fovBase + (this.mode === 'cockpit' ? -4 : 0) + speedFovAdd, 52, 92);
    camera.fov = lerp(camera.fov, targetFov, clamp(dt * 4.5, 0, 1));
    camera.updateProjectionMatrix();

    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();

    if (this.mode === 'chase' || this.mode === 'close-chase') {
      const dist = this.mode === 'chase' ? Math.max(5.8, d.length * 1.48) : Math.max(4.4, d.length * 1.12);
      const height = this.mode === 'chase' ? Math.max(2.15, d.height * 1.65) : Math.max(1.65, d.height * 1.28);
      targetPos.copy(carPos).addScaledVector(chaseDir, -dist);
      targetPos.y += height;
      const gY = sampleGroundHeight(targetPos.x, targetPos.z);
      if (targetPos.y < gY + 1.0) targetPos.y = gY + 1.0;

      targetLook.copy(carPos).addScaledVector(fwd, 3.2);
      targetLook.y += d.height * 0.48;

      if (!this.initialized) {
        this.smoothPos.copy(targetPos);
        this.smoothLook.copy(targetLook);
        this.initialized = true;
      }

      const posBlend = clamp(dt * 8.2, 0, 1);
      const lookBlend = clamp(dt * 12.5, 0, 1);
      this.smoothPos.lerp(targetPos, posBlend);
      this.smoothLook.lerp(targetLook, lookBlend);

      camera.position.copy(this.smoothPos);
      camera.lookAt(this.smoothLook);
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
