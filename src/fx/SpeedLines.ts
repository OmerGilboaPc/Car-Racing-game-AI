import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial } from 'three';
import { Rng } from '../core/math';

const N = 56;

/**
 * Streaks flying past the camera (attached to the camera, in view space).
 * Intensity is driven by speed and nitro.
 */
export class SpeedLines {
  readonly mesh: Mesh;
  private pos: Float32Array;
  private alpha: Float32Array;
  private x = new Float32Array(N);
  private y = new Float32Array(N);
  private z = new Float32Array(N);
  private len = new Float32Array(N);
  private rng = new Rng(3);
  private mat: ShaderMaterial;
  intensity = 0;

  constructor() {
    this.pos = new Float32Array(N * 4 * 3);
    this.alpha = new Float32Array(N * 4);
    const idx = new Uint16Array(N * 6);
    for (let i = 0; i < N; i++) {
      const v = i * 4;
      idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
      this.respawn(i, true);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('aAlpha', new BufferAttribute(this.alpha, 1));
    g.setIndex(new BufferAttribute(idx, 1));
    this.mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color(0.75, 0.9, 1.0) }, uIntensity: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        varying float vA;
        void main() {
          vA = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uIntensity;
        varying float vA;
        void main() { gl_FragColor = vec4(uColor * vA * uIntensity, 1.0); }`,
    });
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 50;
  }

  private respawn(i: number, anywhere: boolean): void {
    const a = this.rng.range(0, Math.PI * 2);
    const r = this.rng.range(1.6, 4.2);
    this.x[i] = Math.cos(a) * r * 1.5;
    this.y[i] = Math.sin(a) * r;
    this.z[i] = anywhere ? this.rng.range(-60, -3) : this.rng.range(-70, -50);
    this.len[i] = this.rng.range(3, 9);
  }

  setColor(c: Color): void {
    this.mat.uniforms.uColor.value.copy(c);
  }

  update(dt: number, speed: number): void {
    this.mat.uniforms.uIntensity.value = this.intensity;
    this.mesh.visible = this.intensity > 0.01;
    if (!this.mesh.visible) return;
    const P = this.pos;
    for (let i = 0; i < N; i++) {
      this.z[i] += speed * 1.6 * dt;
      if (this.z[i] > -1) this.respawn(i, false);
      const x = this.x[i];
      const y = this.y[i];
      const z0 = this.z[i];
      const z1 = z0 - this.len[i] * (0.4 + this.intensity);
      const l = Math.hypot(x, y) || 1;
      const w = 0.012 + 0.012 * this.intensity;
      const px = (-y / l) * w;
      const py = (x / l) * w;
      const v = i * 12;
      P[v] = x + px;
      P[v + 1] = y + py;
      P[v + 2] = z0;
      P[v + 3] = x - px;
      P[v + 4] = y - py;
      P[v + 5] = z0;
      P[v + 6] = x + px;
      P[v + 7] = y + py;
      P[v + 8] = z1;
      P[v + 9] = x - px;
      P[v + 10] = y - py;
      P[v + 11] = z1;
      const fade = Math.min(1, (-z0 - 1) / 8) * Math.min(1, (70 + z0) / 15);
      const a = i * 4;
      this.alpha[a] = this.alpha[a + 1] = fade * 0.9;
      this.alpha[a + 2] = this.alpha[a + 3] = 0;
    }
    (this.mesh.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (this.mesh.geometry.getAttribute('aAlpha') as BufferAttribute).needsUpdate = true;
  }
}
