import {
  ACESFilmicToneMapping,
  HalfFloatType,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector2,
  WebGLRenderTarget,
  WebGLRenderer,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { installFogChunks } from '../world/fog';

export type QualityLevel = 'low' | 'medium' | 'high';

export interface QualityConfig {
  level: QualityLevel;
  pixelRatioCap: number;
  drawDistance: number;
  shadows: boolean;
  physicalPaint: boolean;
  anisotropy: number;
  trafficCap: number;
  /** HDR bloom post-processing (light glow); 0 = off, otherwise the bloom buffer scale */
  bloom: number;
  /** MSAA samples of the HDR render target when post-processing is on */
  msaa: number;
}

export const QUALITY: Record<QualityLevel, QualityConfig> = {
  low: { level: 'low', pixelRatioCap: 1, drawDistance: 460, shadows: false, physicalPaint: false, anisotropy: 2, trafficCap: 18, bloom: 0, msaa: 0 },
  medium: { level: 'medium', pixelRatioCap: 1.6, drawDistance: 600, shadows: false, physicalPaint: true, anisotropy: 4, trafficCap: 22, bloom: 0.35, msaa: 2 },
  high: { level: 'high', pixelRatioCap: 2, drawDistance: 760, shadows: true, physicalPaint: true, anisotropy: 8, trafficCap: 26, bloom: 0.5, msaa: 4 },
};

export const isTouchDevice = (): boolean =>
  typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);

export const isMobile = (): boolean =>
  isTouchDevice() && Math.min(window.screen.width, window.screen.height) < 900;

/** Owns the WebGL renderer, the scene and the main camera; handles resizing and resolution scaling. */
export class Engine {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(62, 1, 0.3, 2800);
  width = 1;
  height = 1;
  maxPointSize = 256;
  quality: QualityConfig = QUALITY.medium;
  /** dynamic resolution multiplier (0.55..1) applied on top of the device pixel ratio cap */
  renderScale = 1;
  private onResizeCbs: Array<() => void> = [];
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  /** bloom strength set by the atmosphere (night glows more than midday) */
  bloomStrength = 0.6;

  constructor(canvas: HTMLCanvasElement) {
    installFogChunks();
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.type = PCFShadowMap;
    const gl = this.renderer.getContext();
    const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array | null;
    if (range && range[1]) this.maxPointSize = Math.min(512, range[1]);

    const onResize = (): void => this.resize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
    window.visualViewport?.addEventListener('resize', onResize);
    this.resize();
  }

  onResize(cb: () => void): void {
    this.onResizeCbs.push(cb);
  }

  setQuality(q: QualityConfig): void {
    this.quality = q;
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderScale = 1;
    this.setupPost();
    this.resize();
  }

  /** (Re)build the post-processing chain: HDR scene -> bloom -> tone mapping + sRGB. */
  private setupPost(): void {
    this.composer?.dispose();
    this.bloomPass?.dispose();
    this.composer = null;
    this.bloomPass = null;
    const q = this.quality;
    if (!q.bloom || !this.renderer.capabilities.isWebGL2) return;
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: q.msaa });
    const composer = new EffectComposer(this.renderer, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    // threshold ~1 in linear HDR: only real light sources (lamps, tail lights, neon, the sun) glow
    const bloom = new UnrealBloomPass(new Vector2(1, 1), this.bloomStrength, 0.55, 0.92);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.bloomPass = bloom;
  }

  setBloom(strength: number): void {
    this.bloomStrength = strength;
    if (this.bloomPass) this.bloomPass.strength = strength;
  }

  private sizePost(): void {
    if (!this.composer || !this.bloomPass) return;
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.width, this.height);
    // bloom is soft, so render it at a fraction of the screen resolution
    const k = this.pixelRatio * this.quality.bloom;
    this.bloomPass.setSize(Math.max(1, Math.round(this.width * k)), Math.max(1, Math.round(this.height * k)));
  }

  get pixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    return Math.max(0.5, Math.min(dpr, this.quality.pixelRatioCap) * this.renderScale);
  }

  setRenderScale(s: number): void {
    const clamped = Math.max(0.55, Math.min(1, s));
    if (Math.abs(clamped - this.renderScale) < 0.01) return;
    this.renderScale = clamped;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.sizePost();
    for (const cb of this.onResizeCbs) cb();
  }

  resize(): void {
    const w = Math.max(1, Math.round(window.innerWidth));
    const h = Math.max(1, Math.round(window.innerHeight));
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.sizePost();
    for (const cb of this.onResizeCbs) cb();
  }

  /** Height of the drawing buffer in physical pixels (for point sprite scaling). */
  get bufferHeight(): number {
    return this.height * this.pixelRatio;
  }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
