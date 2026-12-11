import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, LineSegments, ShaderMaterial } from 'three';

const VERT = /* glsl */ `
  attribute vec3 seed;
  attribute float tail;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uTravel;
  uniform float uFall;
  uniform vec3 uBox;
  uniform float uStretch;
  varying float vAlpha;
  void main() {
    // drops live in a box in front of the camera and stream past it as the car moves
    float y = mod(seed.y * uBox.y - uTime * uFall, uBox.y) - uBox.y * 0.45;
    float z = -2.0 - mod(seed.z * uBox.z - uTravel, uBox.z);
    float x = (seed.x - 0.5) * uBox.x * (0.35 + 0.65 * (-z / uBox.z));
    vec3 p = vec3(x, y, z);
    // the tail points back along the drop's motion (up, and away from the camera)
    vec3 vel = vec3(0.0, -uFall, uSpeed);
    p -= vel * uStretch * tail;
    vAlpha = (1.0 - tail * 0.85) * smoothstep(0.0, 6.0, -z) * (1.0 - smoothstep(uBox.z * 0.6, uBox.z, -z));
    gl_Position = projectionMatrix * vec4(p, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    gl_FragColor = vec4(uColor, vAlpha * uOpacity);
  }
`;

/**
 * Rain streaks in camera space: one line per drop, animated entirely on the GPU.
 * Add `mesh` to the camera.
 */
export class Rain {
  readonly mesh: LineSegments;
  private mat: ShaderMaterial;

  constructor(count = 1400) {
    const seeds = new Float32Array(count * 2 * 3);
    const tails = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const sx = Math.random();
      const sy = Math.random();
      const sz = Math.random();
      for (let k = 0; k < 2; k++) {
        const j = i * 2 + k;
        seeds[j * 3] = sx;
        seeds[j * 3 + 1] = sy;
        seeds[j * 3 + 2] = sz;
        tails[j] = k;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(count * 2 * 3), 3));
    g.setAttribute('seed', new BufferAttribute(seeds, 3));
    g.setAttribute('tail', new BufferAttribute(tails, 1));
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 0 },
        uTravel: { value: 0 },
        uFall: { value: 16 },
        uBox: { value: [26, 16, 60] },
        uStretch: { value: 0.03 },
        uColor: { value: new Color(0.55, 0.62, 0.75) },
        uOpacity: { value: 0.5 },
      },
    });
    this.mesh = new LineSegments(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  set enabled(on: boolean) {
    this.mesh.visible = on;
  }

  get enabled(): boolean {
    return this.mesh.visible;
  }

  /** `speed` in m/s: faster driving makes longer, faster streaks. */
  update(dt: number, speed: number, night: boolean): void {
    if (!this.mesh.visible) return;
    const u = this.mat.uniforms;
    u.uTime.value += dt;
    u.uSpeed.value += (speed * 0.9 + 4 - u.uSpeed.value) * Math.min(1, dt * 4);
    // integrate distance on the CPU so speed changes never make the drops jump
    u.uTravel.value = (u.uTravel.value + u.uSpeed.value * dt) % 6000;
    u.uStretch.value = 0.022 + Math.min(0.025, speed * 0.00025);
    (u.uColor.value as Color).setRGB(night ? 0.45 : 0.6, night ? 0.52 : 0.66, night ? 0.68 : 0.78);
  }
}
