import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { assetUrl } from './Assets.ts';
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
  private container: HTMLElement;
  private disposed = false;
  private motionTarget!: THREE.WebGLRenderTarget;
  private motionMaterial!: THREE.ShaderMaterial;
  private motionScene!: THREE.Scene;
  private motionCamera!: THREE.OrthographicCamera;

  constructor(container: HTMLElement, settings: GraphicsSettings) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({
      antialias: settings.preset !== 'low',
      powerPreference: 'high-performance'
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3;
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
    this.scene.environmentIntensity = 0.56;
    pmrem.dispose();
    // Photographic HDR reflections replace the studio room once downloaded.
    new RGBELoader().load(assetUrl('sky_env.hdr'), (hdr) => {
      if (this.disposed) return hdr.dispose();
      const generator = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = generator.fromEquirectangular(hdr).texture;
      generator.dispose();
      hdr.dispose();
    });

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
          vWorldPosition = position;
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPosition;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
        }
        void main() {
          vec3 dir = normalize(vWorldPosition);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 sky = mix(bottomColor, topColor, pow(h, 0.58));
          vec2 p = dir.xz / (dir.y + 0.18) * 1.6;
          float density = 0.0, amplitude = 0.55;
          for (int k = 0; k < 5; k++) { density += noise(p) * amplitude; p = p * 2.13 + 7.3; amplitude *= 0.5; }
          float cloud = smoothstep(0.48, 0.82, density) * smoothstep(0.015, 0.16, dir.y);
          float light = clamp(dot(bottomColor, vec3(0.33)) * 1.9, 0.04, 1.0);
          sky = mix(sky, vec3(light) * mix(1.0, 0.82, smoothstep(0.6, 0.95, density)), cloud * 0.9);
          gl_FragColor = vec4(sky, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);
    this.addMountains();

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

  /** Two hazy mountain ridges on the horizon; they travel with the sky so they are never reached. */
  private addMountains(): void {
    this.skyDome.renderOrder = -2;
    const ridge = (radius: number, height: number, seed: number, foot: number, peak: number) => {
      const segments = 360;
      const geometry = new THREE.CylinderGeometry(radius, radius, 1, segments, 6, true);
      const position = geometry.getAttribute('position');
      const colors = new Float32Array(position.count * 3);
      const low = new THREE.Color(foot);
      const high = new THREE.Color(peak);
      const color = new THREE.Color();
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const z = position.getZ(i);
        const a = Math.atan2(z, x);
        const t = position.getY(i) + 0.5;
        const shape = 0.5 + 0.24 * Math.sin(a * 5 + seed) + 0.14 * Math.sin(a * 13 + seed * 2)
          + 0.08 * Math.sin(a * 31 + seed * 3) + 0.04 * Math.sin(a * 67 + seed);
        position.setY(i, -40 + t * (40 + height * shape));
        color.lerpColors(low, high, Math.min(1, t * shape * 1.5));
        colors.set([color.r, color.g, color.b], i * 3);
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }));
      mesh.renderOrder = -1;
      mesh.frustumCulled = false;
      this.skyDome.add(mesh);
    };
    ridge(1750, 330, 1.7, 0xa9bccd, 0x7f97b4);
    ridge(1600, 190, 4.2, 0x8a9ea2, 0x546b68);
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
    this.skyDome.position.set(focusPos.x, focusPos.y, focusPos.z);
    this.skyUniforms.topColor.value.setHex(lighting.skyTopColor);
    this.skyUniforms.bottomColor.value.setHex(lighting.skyHorizonColor);
    this.fog.color.setHex(lighting.fogColor);
    // Keep image exposure and reflection fill stable while sun/sky colors transition.
    // The previous large environment-intensity swing made the whole scene pulse dark/light.
    this.scene.environmentIntensity = 0.56;
    this.renderer.toneMappingExposure = 1.3;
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
    this.sunLight.intensity = THREE.MathUtils.clamp(lighting.sunIntensity, 0.01, 2.4);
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
    this.motionTarget.dispose();
    this.motionMaterial.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
