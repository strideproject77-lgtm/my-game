import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GraphicsSettings } from '../core/types.ts';
import type { LightingSnapshot } from '../world/WeatherSystem.ts';

export class GameRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fog: THREE.FogExp2;

  private skyUniforms: { topColor: { value: THREE.Color }; bottomColor: { value: THREE.Color } };
  private container: HTMLElement;

  constructor(container: HTMLElement, settings: GraphicsSettings) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({
      antialias: settings.preset !== 'low',
      powerPreference: 'high-performance'
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = settings.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0x9fbcd8, 0.00075);
    this.scene.fog = this.fog;

    // Studio-style reflections so paint, glass and rims read as real materials.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(settings.fovBase, w / h, 0.15, 2200);

    // Atmospheric gradient sky dome
    this.skyUniforms = {
      topColor: { value: new THREE.Color(0x1d5fa7) },
      bottomColor: { value: new THREE.Color(0xa9cde8) }
    };
    const skyGeo = new THREE.SphereGeometry(1800, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPosition.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPosition;
        void main() {
          float h = clamp(normalize(vWorldPosition).y, 0.0, 1.0);
          gl_FragColor = vec4(mix(bottomColor, topColor, pow(h, 0.58)), 1.0);
        }
      `
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(skyDome);

    this.hemiLight = new THREE.HemisphereLight(0xa8ccf0, 0x3d4039, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.2);
    this.sunLight.castShadow = settings.shadows;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 260;
    const d = 82;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight, this.sunLight.target);

    this.applyQuality(settings);
    this.resize();
  }

  public applyQuality(settings: GraphicsSettings): void {
    const cap =
      settings.preset === 'low' ? 1 :
      settings.preset === 'medium' ? 1.25 :
      settings.preset === 'ultra' ? Math.min(2.5, settings.pixelRatioCap) :
      Math.min(2.0, settings.pixelRatioCap);

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.shadowMap.enabled = settings.shadows && settings.preset !== 'low';
    this.sunLight.castShadow = this.renderer.shadowMap.enabled;
    const mapSize = settings.preset === 'ultra' ? 2048 : settings.preset === 'high' ? 1536 : 1024;
    if (this.sunLight.shadow.mapSize.x !== mapSize) {
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.resize();
  }

  public resize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
  }

  public updateLighting(lighting: LightingSnapshot, focusPos: { x: number; y: number; z: number }): void {
    this.skyUniforms.topColor.value.setHex(lighting.skyTopColor);
    this.skyUniforms.bottomColor.value.setHex(lighting.skyHorizonColor);
    this.fog.color.setHex(lighting.fogColor);
    this.scene.environmentIntensity = 0.55 - lighting.nightFactor * 0.4;
    this.fog.density = lighting.fogDensity;

    this.hemiLight.color.setHex(lighting.hemiSkyColor);
    this.hemiLight.groundColor.setHex(lighting.hemiGroundColor);
    this.hemiLight.intensity = lighting.hemiIntensity;

    const r = 120;
    const elev = Math.max(0.12, lighting.sunElevationRad);
    this.sunLight.position.set(
      focusPos.x + Math.cos(lighting.sunAzimuthRad) * Math.cos(elev) * r,
      focusPos.y + Math.sin(elev) * r,
      focusPos.z + Math.sin(lighting.sunAzimuthRad) * Math.cos(elev) * r
    );
    this.sunLight.target.position.set(focusPos.x, focusPos.y, focusPos.z);
    this.sunLight.color.setHex(lighting.sunColor);
    this.sunLight.intensity = lighting.sunIntensity;
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
