import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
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
  private skyDome!: THREE.Mesh;
  private hdriTexture: THREE.DataTexture | null = null;
  private hdriEnvironment: THREE.Texture | null = null;
  private container: HTMLElement;
  private disposed = false;
  private motionTarget!: THREE.WebGLRenderTarget;
  private motionMaterial!: THREE.ShaderMaterial;
  private motionScene!: THREE.Scene;
  private motionCamera!: THREE.OrthographicCamera;

  // CC0 Poly Haven 1K outdoor sky: lightweight enough for mobile while retaining HDR highlights.
  private static readonly HDRI_URL = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloofendal_48d_partly_cloudy_puresky_1k.hdr';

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

    this.motionTarget = new THREE.WebGLRenderTarget(w, h, {
      depthBuffer: true, stencilBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat
    });
    this.motionTarget.texture.colorSpace = THREE.SRGBColorSpace;
    this.motionMaterial = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.motionTarget.texture }, strength: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position,1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float strength;
        varying vec2 vUv;
        void main() {
          vec2 radial = vUv - vec2(0.5);
          vec4 color = texture2D(tDiffuse, vUv) * 0.34;
          color += texture2D(tDiffuse, vUv - radial * strength * 0.22) * 0.22;
          color += texture2D(tDiffuse, vUv - radial * strength * 0.48) * 0.18;
          color += texture2D(tDiffuse, vUv - radial * strength * 0.76) * 0.14;
          color += texture2D(tDiffuse, vUv - radial * strength) * 0.12;
          gl_FragColor = color;
        }
      `,
      depthTest: false, depthWrite: false, toneMapped: false
    });
    this.motionScene = new THREE.Scene();
    this.motionCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.motionScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.motionMaterial));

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
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);
    this.loadOutdoorHDRI();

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

  private loadOutdoorHDRI(): void {
    new RGBELoader()
      .setDataType(THREE.HalfFloatType)
      .load(
        GameRenderer.HDRI_URL,
        (texture) => {
          if (this.disposed) {
            texture.dispose();
            return;
          }

          texture.mapping = THREE.EquirectangularReflectionMapping;
          texture.colorSpace = THREE.LinearSRGBColorSpace;

          const pmrem = new THREE.PMREMGenerator(this.renderer);
          pmrem.compileEquirectangularShader();
          const environment = pmrem.fromEquirectangular(texture).texture;
          pmrem.dispose();

          this.hdriTexture?.dispose();
          this.hdriEnvironment?.dispose();
          this.hdriTexture = texture;
          this.hdriEnvironment = environment;

          // Keep the time-of-day procedural sky as the visible background.
          // The fixed daytime HDRI is reflection lighting only; using it as the
          // background made night/day lighting appear to jump between two skies.
          this.scene.environment = environment;
          this.scene.environmentIntensity = 0.72;
          this.scene.background = null;
          this.skyDome.visible = true;
        },
        undefined,
        () => {
          // Retain the procedural sky and studio reflections if the remote asset is unavailable.
          this.skyDome.visible = true;
        }
      );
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
    this.motionTarget.setSize(Math.max(1, Math.floor(w * this.renderer.getPixelRatio())), Math.max(1, Math.floor(h * this.renderer.getPixelRatio())));
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
  }

  public updateLighting(lighting: LightingSnapshot, focusPos: { x: number; y: number; z: number }): void {
    this.skyUniforms.topColor.value.setHex(lighting.skyTopColor);
    this.skyUniforms.bottomColor.value.setHex(lighting.skyHorizonColor);
    this.fog.color.setHex(lighting.fogColor);
    // Keep image exposure and reflection fill stable while sun/sky colors transition.
    // The previous large environment-intensity swing made the whole scene pulse dark/light.
    this.scene.environmentIntensity = 0.72;
    this.renderer.toneMappingExposure = 1.08;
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
    this.sunLight.intensity = THREE.MathUtils.clamp(lighting.sunIntensity, 0.32, 2.4);
  }

  public render(speedKmh = 0, enabled = true): void {
    const blurStrength = enabled ? THREE.MathUtils.smoothstep(speedKmh, 105, 285) * 0.014 : 0;
    this.motionMaterial.uniforms.strength.value = blurStrength;
    if (blurStrength < 0.00015) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.renderer.setRenderTarget(this.motionTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.motionScene, this.motionCamera);
  }

  public dispose(): void {
    this.disposed = true;
    this.scene.background = null;
    this.hdriTexture?.dispose();
    this.hdriEnvironment?.dispose();
    this.motionTarget.dispose();
    this.motionMaterial.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
