import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from 'three';

const VERT = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
uniform float uScale;
uniform float uMaxSize;
uniform float uIntensity;
uniform float fogNear;
uniform float fogFar;
varying vec3 vColor;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float depth = max(-mvPosition.z, 0.1);
  float sz = aSize * uScale / depth;
  gl_PointSize = min(sz, uMaxSize);
  float fade = 1.0 - smoothstep(fogNear, fogFar * 1.1, depth);
  // tiny sprites flicker; fade them out instead
  fade *= smoothstep(0.5, 2.5, sz);
  vColor = aColor * fade * uIntensity;
}`;

const FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  if (r2 > 1.0) discard;
  float halo = (1.0 - r2);
  halo *= halo;
  float core = exp(-r2 * 28.0);
  gl_FragColor = vec4(vColor * (halo * 0.55 + core * 1.6), 1.0);
}`;

/**
 * Additive, distance-attenuated glow sprites rendered as GL points.
 * `size` is the sprite diameter in metres.
 */
export class GlowPoints {
  readonly points: Points;
  readonly material: ShaderMaterial;
  readonly capacity: number;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private geom: BufferGeometry;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    const g = (this.geom = new BufferGeometry());
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new BufferAttribute(this.size, 1));
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: true,
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        { uScale: { value: 500 }, uMaxSize: { value: 256 }, uIntensity: { value: 1 } },
      ]),
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  set(i: number, x: number, y: number, z: number, r: number, g: number, b: number, size: number): void {
    const i3 = i * 3;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;
    this.col[i3] = r;
    this.col[i3 + 1] = g;
    this.col[i3 + 2] = b;
    this.size[i] = size;
  }

  hide(i: number): void {
    this.size[i] = 0;
  }

  setDrawCount(n: number): void {
    this.geom.setDrawRange(0, n);
  }

  /** Upload a range of points (or everything). */
  commit(start = 0, count = this.capacity): void {
    for (const name of ['position', 'aColor', 'aSize']) {
      const a = this.geom.getAttribute(name) as BufferAttribute;
      a.addUpdateRange(start * a.itemSize, count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** Must be called on resize / fov change: pixels per metre at unit distance. */
  setViewport(heightPx: number, fovDeg: number, maxPointSize: number): void {
    this.material.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
    this.material.uniforms.uMaxSize.value = maxPointSize;
  }
}
