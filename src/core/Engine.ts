import {
  ACESFilmicToneMapping,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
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
}

export const QUALITY: Record<QualityLevel, QualityConfig> = {
  low: { level: 'low', pixelRatioCap: 1, drawDistance: 460, shadows: false, physicalPaint: false, anisotropy: 2, trafficCap: 18 },
  medium: { level: 'medium', pixelRatioCap: 1.6, drawDistance: 600, shadows: false, physicalPaint: true, anisotropy: 4, trafficCap: 22 },
  high: { level: 'high', pixelRatioCap: 2, drawDistance: 760, shadows: true, physicalPaint: true, anisotropy: 8, trafficCap: 26 },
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
    this.renderer.shadowMap.type = PCFSoftShadowMap;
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
    this.resize();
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
    for (const cb of this.onResizeCbs) cb();
  }

  /** Height of the drawing buffer in physical pixels (for point sprite scaling). */
  get bufferHeight(): number {
    return this.height * this.pixelRatio;
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
