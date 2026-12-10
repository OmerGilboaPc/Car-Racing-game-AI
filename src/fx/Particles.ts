import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  NormalBlending,
  Points,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from 'three';

const VERT = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
uniform float uScale;
uniform float uMaxSize;
uniform float fogNear;
uniform float fogFar;
varying vec4 vColor;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float depth = max(-mvPosition.z, 0.1);
  gl_PointSize = min(aSize * uScale / depth, uMaxSize);
  float fade = 1.0 - smoothstep(fogNear, fogFar, depth);
  vColor = vec4(aColor.rgb, aColor.a * fade);
}`;

const FRAG_ADD = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  if (r2 > 1.0) discard;
  float a = (1.0 - r2);
  a = a * a * (0.6 + 0.4 * exp(-r2 * 10.0));
  gl_FragColor = vec4(vColor.rgb * vColor.a * a, 1.0);
}`;

const FRAG_SMOKE = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  if (r2 > 1.0) discard;
  float a = (1.0 - r2);
  gl_FragColor = vec4(vColor.rgb, vColor.a * a * a);
}`;

/** Fixed-capacity CPU particle system rendered as point sprites (no allocations). */
export class ParticleSystem {
  readonly points: Points;
  readonly material: ShaderMaterial;
  private cap: number;
  private pos: Float32Array;
  private vel: Float32Array;
  private col: Float32Array;
  private base: Float32Array; // r,g,b,a at birth
  private size: Float32Array;
  private size0: Float32Array;
  private grow: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private next = 0;
  private geom: BufferGeometry;

  constructor(capacity: number, additive: boolean) {
    this.cap = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 4);
    this.base = new Float32Array(capacity * 4);
    this.size = new Float32Array(capacity);
    this.size0 = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.grav = new Float32Array(capacity);
    const g = (this.geom = new BufferGeometry());
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new BufferAttribute(this.col, 4));
    g.setAttribute('aSize', new BufferAttribute(this.size, 1));
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: additive ? FRAG_ADD : FRAG_SMOKE,
      transparent: true,
      depthWrite: false,
      blending: additive ? AdditiveBlending : NormalBlending,
      fog: true,
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uScale: { value: 500 }, uMaxSize: { value: 256 } }]),
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 12;
  }

  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    a: number,
    size: number,
    life: number,
    opts: { grow?: number; drag?: number; gravity?: number } = NO_OPTS,
  ): void {
    const i = this.next;
    this.next = (this.next + 1) % this.cap;
    const i3 = i * 3;
    const i4 = i * 4;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;
    this.base[i4] = r;
    this.base[i4 + 1] = g;
    this.base[i4 + 2] = b;
    this.base[i4 + 3] = a;
    this.size0[i] = size;
    this.size[i] = size;
    this.grow[i] = opts.grow ?? 0;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.drag[i] = opts.drag ?? 0;
    this.grav[i] = opts.gravity ?? 0;
  }

  update(dt: number): void {
    const n = this.cap;
    for (let i = 0; i < n; i++) {
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const i3 = i * 3;
      const i4 = i * 4;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= k;
      this.vel[i3 + 1] = this.vel[i3 + 1] * k - this.grav[i] * dt;
      this.vel[i3 + 2] *= k;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.size[i] = this.size0[i] * (1 + this.grow[i] * (1 - t));
      this.col[i4] = this.base[i4];
      this.col[i4 + 1] = this.base[i4 + 1];
      this.col[i4 + 2] = this.base[i4 + 2];
      this.col[i4 + 3] = this.base[i4 + 3] * t;
      if (this.life[i] <= 0) this.size[i] = 0;
    }
    (this.geom.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (this.geom.getAttribute('aColor') as BufferAttribute).needsUpdate = true;
    (this.geom.getAttribute('aSize') as BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.size.fill(0);
  }

  setViewport(heightPx: number, fovDeg: number, maxPointSize: number): void {
    this.material.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
    this.material.uniforms.uMaxSize.value = maxPointSize;
  }
}

const NO_OPTS = {};
