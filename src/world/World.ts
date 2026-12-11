import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Texture,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
} from 'three';
import { GlowPoints } from '../fx/Glows';
import { Rng, hash01 } from '../core/math';
import { fogUniforms, patchMaterial } from './fog';
import {
  billboardGeometry,
  boatGeometry,
  bridgePillarGeometry,
  bridgeTowerGeometry,
  antennaGeometry,
  gantryGeometry,
  palmGeometry,
  pineGeometry,
  rockGeometry,
  bushGeometry,
  tunnelPortalGeometry,
  roofKitGeometry,
  streetLightGeometry,
  towerGeometry,
  unitBoxGeometry,
} from './props';
import { adAtlasTexture, gantrySignTexture } from './signage';
import { FacadeStyle, ROAD_TILE_LENGTH, facadeTextures, type FacadeSet } from './textures';
import { Biome, Frame, ROAD_HALF, SEA_Y, SEG, Track } from './Track';

export const CHUNK_LEN = 40;
const SAMPLES = CHUNK_LEN / SEG + 1;
const PROFILE_PTS = 12;
const PROFILE_SEGS = PROFILE_PTS - 1;
const BEHIND = 70;

const ZERO = new Matrix4().makeScale(0, 0, 0);

/** Shared clock for the streaming fade-in (seconds). */
const streamClock = { value: 0 };
/** How long newly streamed scenery takes to dissolve in. */
const FADE_IN = 0.9;

/**
 * Streamed-in scenery dissolves in (dithered, so it stays opaque and cheap) instead of
 * popping. Needs an `aSpawn` instance attribute (see SlotInstancer).
 */
function addFadeIn(shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }): void {
  shader.uniforms.uStreamTime = streamClock;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nattribute float aSpawn;\nuniform float uStreamTime;\nvarying float vSpawnA;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSpawnA = clamp((uStreamTime - aSpawn) / ${FADE_IN.toFixed(2)}, 0.0, 1.0);`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying float vSpawnA;`)
    .replace(
      'void main() {',
      `void main() {
        if (vSpawnA < 0.999) {
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (ign > vSpawnA) discard;
        }`,
    );
}

const GLSL_NOISE = `
float h21b(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21b(i), h21b(i + vec2(1.0, 0.0)), f.x), mix(h21b(i + vec2(0.0, 1.0)), h21b(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm2(vec2 p) { return 0.55 * vnoise2(p) + 0.3 * vnoise2(p * 2.13 + 3.1) + 0.15 * vnoise2(p * 4.37 + 7.7); }`;

/**
 * Side terrain: grass (green vertex colours) gets patchy colour variation, dry spots and
 * darker clumps in world space, so hillsides no longer look like flat paint.
 */
function terrainHook(shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vTW;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vTW;\n${GLSL_NOISE}`)
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      #if defined( USE_COLOR )
      float green = smoothstep(0.02, 0.08, vColor.g - max(vColor.r, vColor.b));
      if (green > 0.0) {
        float big = fbm2(vTW.xz * 0.025);
        float mid = vnoise2(vTW.xz * 0.17);
        float fine = vnoise2(vTW.xz * 1.3);
        vec3 g = diffuseColor.rgb;
        g *= 0.78 + 0.4 * big;
        g = mix(g, g * vec3(1.35, 1.15, 0.6), smoothstep(0.6, 0.85, mid) * 0.7);
        g *= 0.88 + 0.22 * fine;
        diffuseColor.rgb = mix(diffuseColor.rgb, g, green);
      } else {
        // rock, sand and concrete: gentle large-scale variation only
        diffuseColor.rgb *= 0.9 + 0.2 * fbm2(vTW.xz * 0.04);
      }
      #endif`,
    );
}

/** Trees and rocks: per-instance colour variation and a gentle wind sway (with the fade-in). */
function natureHook(shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }): void {
  addFadeIn(shader);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying float vTint;')
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float hs = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
      vTint = hs;
      float sway = position.y * position.y * 0.0028;
      float ph = instanceMatrix[3].x * 0.11 + instanceMatrix[3].z * 0.07 + hs * 6.0;
      transformed.x += sway * (sin(uStreamTime * 1.1 + ph) + 0.35 * sin(uStreamTime * 2.7 + ph * 1.7));
      transformed.z += sway * 0.6 * sin(uStreamTime * 1.4 + ph * 1.3);`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vTint;')
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      diffuseColor.rgb *= mix(vec3(0.82, 0.9, 0.86), vec3(1.14, 1.1, 0.88), vTint);`,
    );
}

export interface WorldOptions {
  drawDistance: number;
  quality: 'low' | 'medium' | 'high';
  anisotropy: number;
  seed: number;
}

export interface WorldTextures {
  road: Texture;
  detail: Texture;
}

/** A fixed-size block of instances per chunk slot inside one InstancedMesh. */
class SlotInstancer {
  readonly mesh: InstancedMesh;
  private cur = 0;
  private n = 0;
  private spawn: InstancedBufferAttribute | null = null;
  /** spawn time written for instances added from now on */
  static spawnTime = 0;
  constructor(
    geometry: BufferGeometry,
    material: Material,
    private slots: number,
    readonly per: number,
    colors = false,
    fade = false,
  ) {
    if (fade) {
      geometry = geometry.clone();
      this.spawn = new InstancedBufferAttribute(new Float32Array(slots * per).fill(-1e4), 1);
      this.spawn.setUsage(DynamicDrawUsage);
      geometry.setAttribute('aSpawn', this.spawn);
    }
    this.mesh = new InstancedMesh(geometry, material, slots * per);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < slots * per; i++) this.mesh.setMatrixAt(i, ZERO);
    if (colors) {
      const white = new Color(1, 1, 1);
      for (let i = 0; i < slots * per; i++) this.mesh.setColorAt(i, white);
      this.mesh.instanceColor!.setUsage(DynamicDrawUsage);
    }
  }
  begin(slot: number): void {
    this.cur = slot;
    this.n = 0;
  }
  add(m: Matrix4, color?: Color): boolean {
    if (this.n >= this.per) return false;
    const i = this.cur * this.per + this.n++;
    this.mesh.setMatrixAt(i, m);
    if (color && this.mesh.instanceColor) this.mesh.setColorAt(i, color);
    if (this.spawn) (this.spawn.array as Float32Array)[i] = SlotInstancer.spawnTime;
    return true;
  }
  end(): void {
    const start = this.cur * this.per;
    for (let i = this.n; i < this.per; i++) this.mesh.setMatrixAt(start + i, ZERO);
    this.mesh.instanceMatrix.addUpdateRange(start * 16, this.per * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.addUpdateRange(start * 3, this.per * 3);
      this.mesh.instanceColor.needsUpdate = true;
    }
    if (this.spawn) {
      this.spawn.addUpdateRange(start, this.per);
      this.spawn.needsUpdate = true;
    }
  }
  get slotCount(): number {
    return this.slots;
  }
}

class Chunk {
  index = -1;
  road: Mesh;
  sides: Mesh;
  constructor(
    readonly slot: number,
    roadMat: Material,
    sideMat: Material,
  ) {
    this.road = new Mesh(makeGeometry(SAMPLES * 2, (SAMPLES - 1) * 6), roadMat);
    const sideVerts = SAMPLES * PROFILE_SEGS * 2 * 2;
    const sideIdx = (SAMPLES - 1) * PROFILE_SEGS * 6 * 2;
    this.sides = new Mesh(makeGeometry(sideVerts, sideIdx, true), sideMat);
    this.road.matrixAutoUpdate = false;
    this.sides.matrixAutoUpdate = false;
  }
}

function makeGeometry(verts: number, indices: number, colors = false): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(verts * 3), 3).setUsage(DynamicDrawUsage));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(verts * 3), 3).setUsage(DynamicDrawUsage));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(verts * 2), 2).setUsage(DynamicDrawUsage));
  if (colors) g.setAttribute('color', new BufferAttribute(new Float32Array(verts * 3), 3).setUsage(DynamicDrawUsage));
  g.setIndex(new BufferAttribute(new Uint32Array(indices), 1));
  return g;
}

const enum SideKind {
  Sea = 0,
  Land = 1,
  Bridge = 2,
  Downtown = 3,
  /** rocky, wooded shore sloping down to the water */
  Shore = 4,
  /** grassy hillside rising away from the road */
  Hill = 5,
  /** tunnel wall and ceiling, with the hill mounded over the top */
  Tunnel = 6,
}

const hex = (h: string): Color => new Color(h);
// segment colours for each side profile (11 segments)
const BARRIER = [hex('#c2beb4'), hex('#b5b1a7'), hex('#a8a49a'), hex('#d9d5cc'), hex('#9b978e')];
const SIDE_COLORS: Record<SideKind, Color[]> = {
  [SideKind.Sea]: [...BARRIER, hex('#8f8b83'), hex('#c7b49a'), hex('#efe9de'), hex('#d8d0c2'), hex('#7d7466'), hex('#d9bf92')],
  [SideKind.Land]: [...BARRIER, hex('#8f8b83'), hex('#a9a49c'), hex('#7f7a72'), hex('#4e6b38'), hex('#5f6a48'), hex('#4f4740')],
  [SideKind.Downtown]: [...BARRIER, hex('#8f8b83'), hex('#9d988f'), hex('#77726a'), hex('#6c6862'), hex('#55525a'), hex('#4f4740')],
  [SideKind.Bridge]: [...BARRIER, hex('#8f8b83'), hex('#9c9890'), hex('#d2cdc3'), hex('#bdb8ae'), hex('#a29d94'), hex('#6d6a66')],
  [SideKind.Shore]: [...BARRIER, hex('#7d7a72'), hex('#58703e'), hex('#6f6a5e'), hex('#7a7468'), hex('#6a6458'), hex('#5c564c')],
  [SideKind.Hill]: [...BARRIER, hex('#7d7a72'), hex('#55703a'), hex('#4d6a36'), hex('#44602f'), hex('#3d572b'), hex('#3a4f2a')],
  [SideKind.Tunnel]: [...BARRIER, hex('#77746e'), hex('#6c6964'), hex('#a7a59f'), hex('#3b3d42'), hex('#4a4640'), hex('#4c6a36')],
};

/** Fill `out` (12 x [lateral-from-road-edge, height]) for a side profile. */
function sideProfile(kind: SideKind, drop: number, out: Float32Array): void {
  let k = 0;
  const p = (lat: number, h: number): void => {
    out[k++] = lat;
    out[k++] = h;
  };
  // jersey barrier at the road edge
  p(-0.05, 0);
  p(0.02, 0.3);
  p(0.16, 0.6);
  p(0.2, 0.84);
  p(0.44, 0.84);
  p(0.48, 0.18);
  switch (kind) {
    case SideKind.Sea:
      p(0.5, 0.18);
      p(5.4, 0.18);
      p(5.4, 1.0);
      p(5.75, 1.0);
      p(5.75, -drop + 0.9);
      p(62, -drop - 1.6);
      break;
    case SideKind.Land:
    case SideKind.Downtown:
      p(0.5, 0.18);
      p(kind === SideKind.Downtown ? 6.5 : 4.6, 0.18);
      p(kind === SideKind.Downtown ? 6.5 : 4.6, 0.26);
      p(13, 0.26);
      p(170, 0.26);
      p(172, -drop - 3);
      break;
    case SideKind.Bridge:
      p(0.5, 0.18);
      p(1.7, 0.18);
      p(1.7, 1.1);
      p(2.0, 1.1);
      p(2.0, -2.6);
      p(-ROAD_HALF, -2.6);
      break;
    case SideKind.Shore:
      p(0.5, 0.18);
      p(3.2, 0.12);
      p(7, -0.7);
      p(16, -drop * 0.45);
      p(30, -drop - 0.4);
      p(62, -drop - 1.6);
      break;
    case SideKind.Hill:
      p(0.5, 0.18);
      p(3.4, 0.16);
      p(4.6, -0.25);
      p(10, 1.4);
      p(45, 9);
      p(172, 24);
      break;
    case SideKind.Tunnel:
      p(0.5, 0.18);
      p(1.3, 0.18);
      p(1.3, 6.3);
      p(-ROAD_HALF, 8.3);
      p(-ROAD_HALF, 15);
      p(70, -0.5);
      break;
  }
}

function sideKind(biome: Biome, side: number): SideKind {
  if (biome === Biome.Bridge) return SideKind.Bridge;
  if (biome === Biome.Downtown) return SideKind.Downtown;
  if (biome === Biome.Tunnel) return SideKind.Tunnel;
  if (biome === Biome.Forest) return side < 0 ? SideKind.Shore : SideKind.Hill;
  return side < 0 ? SideKind.Sea : SideKind.Land;
}

const RESIDENTIAL_TINTS = ['#f6dcc8', '#f3e8cc', '#d8ebe5', '#ecd5df', '#fff7ea', '#d2e3f2', '#f7e3b5'].map(hex);
const OFFICE_TINTS = ['#ffffff', '#efe6d6', '#d8dcdf', '#e8e0f0'].map(hex);
const GLASS_TINTS = ['#ffffff', '#d6f0ff', '#cdeee4', '#e4dcff', '#ffe3d6'].map(hex);
const DARK_TINTS = ['#ffffff', '#d6d6e6', '#e6dccf'].map(hex);
const BRICK_TINTS = ['#ffffff', '#f0d8c8', '#d8c0b0', '#e8e0d0', '#c8b8b8'].map(hex);
const tintsFor = (style: FacadeStyle): Color[] =>
  style === FacadeStyle.Residential
    ? RESIDENTIAL_TINTS
    : style === FacadeStyle.Glass
      ? GLASS_TINTS
      : style === FacadeStyle.Dark
        ? DARK_TINTS
        : style === FacadeStyle.Brick
          ? BRICK_TINTS
          : OFFICE_TINTS;

/**
 * Streams the visible world around the player: chunked road/side geometry and all
 * instanced scenery. Chunks are recycled in place (no runtime allocation).
 */
export class World {
  readonly group = new Group();
  readonly staticGlows: GlowPoints;
  readonly windowGlow = { value: 1 };
  private chunks: Chunk[] = [];
  private frame = new Frame();
  private frame2 = new Frame();
  private rng = new Rng(1);
  private profile = new Float32Array(PROFILE_PTS * 2);
  private origin = new Vector3();

  private lampPoles!: SlotInstancer;
  private lampHeads!: SlotInstancer;
  private lightPools!: SlotInstancer;
  private palms!: SlotInstancer;
  private pines!: SlotInstancer;
  private rocks!: SlotInstancer;
  private bushes!: SlotInstancer;
  private tunnelLamps!: SlotInstancer;
  private portals!: SlotInstancer;
  private groundProf = new Float32Array(PROFILE_PTS * 2);
  private buildings: SlotInstancer[] = [];
  private towers!: SlotInstancer;
  private roofKits: SlotInstancer[] = [];
  private antennas!: SlotInstancer;
  private pillars!: SlotInstancer;
  private bridgeTowers!: SlotInstancer;
  private gantries!: SlotInstancer;
  private gantrySigns!: SlotInstancer;
  private boards: SlotInstancer[] = [];
  private boardFrames!: SlotInstancer;
  private boats!: SlotInstancer;
  private instancers: SlotInstancer[] = [];
  private lampHeadMat!: MeshBasicMaterial;
  private poolMat!: ShaderMaterial;
  private lampOffset = new Vector3();
  private readonly glowsPerSlot = 12;
  private glowN = 0;
  private glowSlot = 0;
  private lampGlow = 1;
  private seed = 1;
  readonly roadMat: Material;
  private roadColor = new Color(1, 1, 1);

  /** Wet road: darker, glossier, reflects the sky and the lights. */
  private wetU = { value: 0 };

  /**
   * Road surface detail on top of the tiled texture: large-scale tone variation (hides
   * the tiling), darker repair patches, polished wheel paths, and puddles in the rain.
   */
  private roadHook(shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }): void {
    shader.uniforms.uWet = this.wetU;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRW;\nuniform float uWet;\n${GLSL_NOISE}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float macro = fbm2(vRW.xz * 0.018);
        float patchN = vnoise2(vRW.xz * 0.06 + 17.0);
        float repair = smoothstep(0.66, 0.69, patchN);
        diffuseColor.rgb *= (0.86 + 0.28 * macro) * mix(1.0, 0.72, repair);
        float puddle = uWet * smoothstep(0.52, 0.6, fbm2(vRW.xz * 0.09 + 5.0));
        diffuseColor.rgb *= 1.0 - 0.35 * puddle;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float lum = dot(diffuseColor.rgb, vec3(0.333));
        roughnessFactor = clamp(roughnessFactor + (macro - 0.5) * 0.12 - repair * 0.08, 0.04, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.03, puddle);`,
      );
  }

  setWet(wet: boolean): void {
    this.wetU.value = wet ? 1 : 0;
    const m = this.roadMat as MeshStandardMaterial;
    if ('roughness' in m) {
      m.roughness = wet ? 0.22 : 0.78;
      m.metalness = wet ? 0.35 : 0.05;
      m.envMapIntensity = wet ? 1.35 : 0.55;
    }
    (m as unknown as { color: Color }).color.copy(this.roadColor).multiplyScalar(wet ? 0.62 : 1);
  }
  /** textures created by (and only used by) this world */
  private owned: Texture[] = [];

  // temporaries
  private m = new Matrix4();
  private q = new Quaternion();
  private e = new Euler();
  private v = new Vector3();
  private sc = new Vector3();
  private c = new Color();

  constructor(
    private track: Track,
    tex: WorldTextures,
    private opts: WorldOptions,
  ) {
    const count = Math.ceil((opts.drawDistance + BEHIND) / CHUNK_LEN) + 1;

    this.roadMat =
      opts.quality === 'low'
        ? patchMaterial(new MeshLambertMaterial({ map: tex.road }))
        : patchMaterial(new MeshStandardMaterial({ map: tex.road, roughness: 0.78, metalness: 0.05, envMapIntensity: 0.55 }), (sh) => this.roadHook(sh), 'road2');
    const sideMat = patchMaterial(new MeshLambertMaterial({ vertexColors: true, map: tex.detail }), terrainHook, 'terrain2');

    for (let i = 0; i < count; i++) {
      const ch = new Chunk(i, this.roadMat, sideMat);
      ch.road.receiveShadow = opts.quality === 'high';
      this.chunks.push(ch);
      this.group.add(ch.road, ch.sides);
    }

    this.staticGlows = new GlowPoints(count * this.glowsPerSlot);
    for (let i = 0; i < count * this.glowsPerSlot; i++) this.staticGlows.hide(i);
    this.group.add(this.staticGlows.points);

    this.createScenery(count, opts);
  }

  private createScenery(slots: number, opts: WorldOptions): void {
    const propMat = patchMaterial(new MeshLambertMaterial({ vertexColors: true }));
    const palmMat = patchMaterial(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), undefined, 'fog-ds');
    const add = (si: SlotInstancer): SlotInstancer => {
      this.instancers.push(si);
      this.group.add(si.mesh);
      return si;
    };
    const detail = opts.quality === 'low' ? 0.6 : 1;

    const sl = streetLightGeometry();
    this.lampOffset.copy(sl.lampOffset);
    this.lampPoles = add(new SlotInstancer(sl.pole, propMat, slots, 2));
    this.lampHeadMat = patchMaterial(new MeshBasicMaterial({ color: 0xffffff }), undefined, 'fog-basic');
    this.lampHeads = add(new SlotInstancer(sl.head, this.lampHeadMat, slots, 2));

    this.poolMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      fog: true,
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uColor: { value: new Color('#ffb877') }, uIntensity: { value: 0.35 } }]),
      vertexShader: /* glsl */ `
        uniform float fogNear; uniform float fogFar;
        varying vec2 vUv; varying float vFade;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          vFade = 1.0 - smoothstep(fogNear, fogFar, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uIntensity;
        varying vec2 vUv; varying float vFade;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          float a = pow(max(1.0 - r, 0.0), 1.7);
          gl_FragColor = vec4(uColor * a * uIntensity * vFade, 1.0);
        }`,
    });
    const poolGeom = new PlaneGeometry(1, 1);
    poolGeom.rotateX(-Math.PI / 2);
    this.lightPools = add(new SlotInstancer(poolGeom, this.poolMat, slots, 2));

    this.palms = add(new SlotInstancer(palmGeometry(), palmMat, slots, Math.round(7 * detail)));
    const natureMat = patchMaterial(new MeshLambertMaterial({ vertexColors: true }), natureHook, 'fog-nature2');
    this.pines = add(new SlotInstancer(pineGeometry(), natureMat, slots, Math.round(16 * detail), false, true));
    this.rocks = add(new SlotInstancer(rockGeometry(), natureMat, slots, Math.round(5 * detail), false, true));
    this.bushes = add(new SlotInstancer(bushGeometry(), natureMat, slots, Math.round(10 * detail), false, true));
    const tlGeom = new PlaneGeometry(0.5, 2.4);
    tlGeom.rotateX(Math.PI / 2);
    this.tunnelLamps = add(new SlotInstancer(tlGeom, patchMaterial(new MeshBasicMaterial({ color: new Color(2.4, 1.7, 0.9) }), undefined, 'fog-basic'), slots, 8));
    this.portals = add(new SlotInstancer(tunnelPortalGeometry(), propMat, slots, 1));

    const facadeStyles = [FacadeStyle.Glass, FacadeStyle.Office, FacadeStyle.Residential, FacadeStyle.Dark, FacadeStyle.Brick];
    const unitBox = unitBoxGeometry();
    for (const style of facadeStyles) {
      const set = facadeTextures(style, opts.anisotropy, 100 + style);
      this.owned.push(set.map, set.windows, set.mask);
      const mat = this.facadeMaterial(set, style, style === FacadeStyle.Glass ? 1 : style === FacadeStyle.Dark ? 0.55 : style === FacadeStyle.Office ? 0.3 : 0.12);
      // room for setback crowns on top of the main blocks
      this.buildings.push(add(new SlotInstancer(unitBox, mat, slots, style === FacadeStyle.Residential ? 9 : 8, true, true)));
    }
    const glassSet = facadeTextures(FacadeStyle.Glass, opts.anisotropy, 211);
    this.owned.push(glassSet.map, glassSet.windows, glassSet.mask);
    this.towers = add(new SlotInstancer(towerGeometry(), this.facadeMaterial(glassSet, 10, 1, false), slots, 3, true, true));
    const roofMat = patchMaterial(new MeshLambertMaterial({ vertexColors: true }), addFadeIn, 'fog-roof');
    const kits = opts.quality === 'low' ? 1 : 2;
    for (let v = 0; v < kits; v++) this.roofKits.push(add(new SlotInstancer(roofKitGeometry(v), roofMat, slots, 8, false, true)));
    this.antennas = add(new SlotInstancer(antennaGeometry(), roofMat, slots, 3, false, true));

    this.pillars = add(new SlotInstancer(bridgePillarGeometry(), propMat, slots, 1));
    this.bridgeTowers = add(new SlotInstancer(bridgeTowerGeometry(), propMat, slots, 1));

    const gg = gantryGeometry();
    this.gantries = add(new SlotInstancer(gg.frame, propMat, slots, 1));
    const signTex = gantrySignTexture();
    this.owned.push(signTex);
    const signMat = patchMaterial(
      new MeshLambertMaterial({ map: signTex, emissiveMap: signTex, emissive: new Color(0.35, 0.35, 0.35) }),
      undefined,
      'fog-sign',
    );
    this.gantrySigns = add(new SlotInstancer(gg.signs, signMat, slots, 1));

    const ads = adAtlasTexture();
    this.owned.push(ads);
    const adMat = patchMaterial(new MeshLambertMaterial({ map: ads, emissiveMap: ads, emissive: new Color(0.7, 0.7, 0.7) }), undefined, 'fog-ad');
    for (let q = 0; q < 4; q++) {
      const bg = billboardGeometry(q);
      if (q === 0) this.boardFrames = add(new SlotInstancer(bg.frame, propMat, slots, 1));
      this.boards.push(add(new SlotInstancer(bg.face, adMat, slots, 1)));
    }
    this.boats = add(new SlotInstancer(boatGeometry(), palmMat, slots, 2));
  }

  /**
   * Instanced facade, almost all in the shader:
   * - tiled facade / lit-window textures in metres;
   * - interior mapping: every window looks into a 3D room (walls, floor, ceiling,
   *   furniture, blinds) by ray-casting a box behind the glass, lit from inside at night;
   * - glass that reflects the real sky colours and glints in the sun (Fresnel);
   * - ground-floor shopfronts with lit windows and a neon sign band, a pale cornice;
   * - corner and ground occlusion, rain grime streaks, and the streaming fade-in.
   */
  private facadeMaterial(set: FacadeSet, key: number, glass: number, shops = true): Material {
    const mat = new MeshLambertMaterial({ color: 0xffffff });
    const glow = this.windowGlow;
    const interiors = this.opts.quality !== 'low';
    return patchMaterial(
      mat,
      (shader) => {
        shader.uniforms.uFacade = { value: set.map };
        shader.uniforms.uWindows = { value: set.windows };
        shader.uniforms.uMask = { value: set.mask };
        shader.uniforms.uWindowGlow = glow;
        shader.uniforms.uTile = { value: new Vector2(1 / set.tileW, 1 / set.tileH) };
        shader.uniforms.uGlass = { value: glass };
        shader.uniforms.uShops = { value: shops ? 1 : 0 };
        shader.uniforms.uSunDirR = fogUniforms.uFogSunDir;
        if (interiors) shader.defines = { ...(shader.defines ?? {}), INTERIORS: '' };
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform vec2 uTile;
            varying vec2 vFacadeUv;
            varying float vRoof;
            varying vec4 vBld;
            varying float vSeed;
            varying vec3 vRoomRay;
            varying vec3 vWN;
            varying vec3 vWV;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec3 bsc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
            vec3 bps = position * bsc + vec3(bsc.x * 0.5, 0.0, bsc.z * 0.5);
            float seed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
            bool sideX = abs(normal.x) > 0.5;
            vFacadeUv = vec2(sideX ? bps.z : bps.x, bps.y) * uTile;
            vFacadeUv += vec2(floor(seed * 8.0) * 0.125, floor(fract(seed * 13.0) * 8.0) * 0.125);
            vRoof = step(0.5, normal.y);
            // x: along the wall (m), y: height above the base (m), z: height below the top (m), w: wall width (m)
            vBld = vec4(sideX ? bps.z : bps.x, bps.y, bsc.y - bps.y, sideX ? bsc.z : bsc.x);
            vSeed = seed;
            mat3 imF = mat3(modelMatrix) * mat3(instanceMatrix);
            vec3 wN = normalize(imF * normal);
            vec3 wT = normalize(imF * (sideX ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
            vec3 wP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
            vec3 V = wP - cameraPosition;
            // view ray in room units: x along the wall, y up, z into the building
            vRoomRay = vec3(dot(V, wT) * uTile.x * 8.0, V.y * uTile.y * 8.0, -dot(V, wN) / 3.4);
            vWN = wN;
            vWV = V;`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform sampler2D uFacade;
            uniform sampler2D uWindows;
            uniform sampler2D uMask;
            uniform float uWindowGlow;
            uniform float uGlass;
            uniform float uShops;
            uniform vec3 uSkyZenith;
            uniform vec3 uSkyMid;
            uniform vec3 uSunCol;
            uniform vec3 uSunDirR;
            varying vec2 vFacadeUv;
            varying float vRoof;
            varying vec4 vBld;
            varying float vSeed;
            varying vec3 vRoomRay;
            varying vec3 vWN;
            varying vec3 vWV;
            vec3 hue3(float h) { return clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
            float h21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
            // cast a ray into a unit room behind the glass; face: 0 back, 1 floor, 2 ceiling, 3 side
            vec3 roomHit(vec2 rp, vec3 d, out float face) {
              d.z = max(d.z, 1e-3);
              vec3 inv = 1.0 / d;
              float tx = ((d.x > 0.0 ? 1.0 : 0.0) - rp.x) * inv.x;
              float ty = ((d.y > 0.0 ? 1.0 : 0.0) - rp.y) * inv.y;
              float tz = inv.z;
              float t = min(min(tx, ty), tz);
              face = t == tz ? 0.0 : t == ty ? (d.y < 0.0 ? 1.0 : 2.0) : 3.0;
              return vec3(rp, 0.0) + d * t;
            }
            float vnoise(vec2 p) {
              vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
              return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
            }`,
          )
          .replace(
            '#include <map_fragment>',
            `float wall = 1.0 - vRoof;
            // the seed is interpolated: quantise it so hashes stay constant over a building
            float seedQ = floor(vSeed * 4096.0 + 0.5) / 4096.0;
            vec3 fac = texture2D(uFacade, vFacadeUv).rgb;
            // ground floor shopfronts (below 4.3 m), with a sign band above the glass
            float shop = uShops * wall * step(vBld.y, 4.3) * step(14.0, vBld.y + vBld.z);
            float bay = fract(vBld.x / 4.5);
            float mull = step(0.06, bay) * step(bay, 0.94);
            float signB = step(3.35, vBld.y);
            vec3 shopCol = mix(vec3(0.07, 0.08, 0.1) + vec3(0.05) * (1.0 - mull), vec3(0.16, 0.15, 0.17), signB);
            fac = mix(fac, shopCol, shop);
            // pale cornice at the top, with a shadow line under it
            float cornice = wall * (1.0 - step(0.75, vBld.z)) * (1.0 - shop);
            fac = mix(fac, vec3(0.78, 0.76, 0.72), cornice);
            fac *= 1.0 - 0.35 * wall * step(0.75, vBld.z) * (1.0 - step(1.1, vBld.z));
            // occlusion: ground contact, building corners, under the roof edge
            float edge = min(vBld.x, vBld.w - vBld.x);
            float ao = mix(0.62, 1.0, smoothstep(0.0, 9.0, vBld.y)) * mix(0.72, 1.0, smoothstep(0.0, 1.6, edge));
            // weathering: vertical rain streaks and blotches, stronger low down
            float streak = vnoise(vec2(vBld.x * 1.7 + seedQ * 40.0, vBld.y * 0.06)) * vnoise(vec2(vBld.x * 0.35, vBld.y * 0.4 + seedQ * 9.0));
            float grime = wall * (1.0 - shop) * (0.16 * streak + 0.07 * (1.0 - smoothstep(0.0, 12.0, vBld.y)));
            fac *= 1.0 - grime;
            float gm = 0.0;
            vec3 roomEmit = vec3(0.0);
            #ifdef INTERIORS
            // fine interior detail fades out with distance (it would only shimmer)
            float near = 1.0 - smoothstep(22.0, 70.0, length(vWV));
            near *= smoothstep(0.15, 0.5, abs(dot(normalize(vWV), normalize(vWN))));
            gm = texture2D(uMask, vFacadeUv).r * wall * (1.0 - shop) * (1.0 - cornice);
            if (gm > 0.004) {
              vec2 rc = vFacadeUv * 8.0;
              vec2 rid = floor(rc) + floor(seedQ * 97.0);
              vec2 rp = fract(rc);
              vec3 d = vRoomRay;
              float face;
              vec3 hp = roomHit(rp, d, face);
              float rh = h21(rid + seedQ * 31.7);
              vec3 wallC = mix(vec3(0.8, 0.77, 0.71), hue3(rh * 5.3) * 0.4 + 0.45, 0.3 * step(0.4, fract(rh * 2.3)));
              vec3 rc3;
              float lightK = 1.0;
              if (face < 0.5) {
                rc3 = wallC * 0.82;
                float fx = 0.3 + 0.4 * fract(rh * 7.1);
                // sofa / desk / shelf silhouette against the back wall
                float furn = near * step(abs(hp.x - fx), 0.16 + 0.12 * fract(rh * 3.3)) * step(hp.y, 0.26 + 0.14 * fract(rh * 11.0));
                rc3 = mix(rc3, vec3(0.1, 0.09, 0.08) + hue3(rh * 2.1) * 0.1, furn);
                // a picture or a glowing screen
                float pic = near * step(abs(hp.x - 1.0 + fx), 0.11) * step(abs(hp.y - 0.58), 0.08) * step(0.45, fract(rh * 5.7));
                rc3 = mix(rc3, hue3(rh * 9.1) * 0.6 + 0.25, pic);
                lightK = 1.0 + pic * 1.5 * step(0.8, fract(rh * 4.3));
              } else if (face < 2.5) {
                if (face < 1.5) {
                  rc3 = mix(vec3(0.3, 0.21, 0.14), vec3(0.36, 0.37, 0.4), step(0.5, fract(rh * 3.9)));
                  rc3 *= 1.0 - 0.15 * near * step(0.5, fract(hp.x * 3.0 + floor(hp.z * 2.0) * 0.5));
                } else {
                  rc3 = vec3(0.9, 0.89, 0.86);
                  // ceiling light panel
                  lightK = 1.0 + 2.0 * mix(0.3, step(abs(hp.x - 0.5), 0.18) * step(abs(hp.z - 0.45), 0.14), near);
                }
              } else {
                rc3 = wallC * 0.92;
                // a door or bookcase on some side walls
                rc3 *= 1.0 - 0.45 * near * step(abs(hp.z - 0.55), 0.14) * step(hp.y, 0.62) * step(0.5, fract(rh * 8.7));
              }
              float depthK = 1.0 - 0.45 * clamp(hp.z, 0.0, 1.0);
              vec3 lit = texture2D(uWindows, vFacadeUv).rgb;
              float isLit = step(0.04, dot(lit, vec3(0.333)));
              // blinds pulled part-way down
              float bl = step(0.55, fract(rh * 13.7)) * (0.12 + 0.55 * fract(rh * 17.3));
              float blind = step(0.92 - bl, rp.y);
              vec3 day = rc3 * depthK * 0.2 * (1.0 - 0.85 * uWindowGlow);
              vec3 night = rc3 * lit * uWindowGlow * (1.3 * depthK * lightK + 0.15);
              roomEmit = mix(day + night + rc3 * 0.012, (vec3(0.82, 0.78, 0.7) * (0.22 * (1.0 - 0.85 * uWindowGlow)) + lit * uWindowGlow * 0.9), blind);
              roomEmit *= mix(1.0, 0.25, (1.0 - isLit) * uWindowGlow);
            }
            // shopfronts: deep lit stores behind big panes, or a roll-down shutter when closed
            float sg = shop * (1.0 - signB) * mull * step(0.35, vBld.y) * step(vBld.y, 3.1);
            float shopOpen = step(0.3, fract(seedQ * 7.31 + floor(vBld.x / 4.5) * 0.37));
            vec3 shutter = vec3(0.0);
            if (sg > 0.5) {
              if (shopOpen > 0.5) {
                vec2 sp = vec2(fract(vBld.x / 4.5), (vBld.y - 0.35) / 2.75);
                float sface;
                vec3 sh3 = roomHit(sp, vRoomRay * vec3(3.0 / 4.5, 3.5 / 2.75, 3.4 / 6.0), sface);
                float sid = h21(vec2(floor(vBld.x / 4.5), seedQ * 50.0));
                vec3 sc;
                if (sface > 1.5 && sface < 2.5) {
                  sc = vec3(0.95) * (1.0 + 2.0 * mix(0.25, step(0.82, fract(sh3.z * 3.0)) * step(abs(sh3.x - 0.5), 0.35), near));
                } else if (sface > 0.5 && sface < 1.5) {
                  sc = mix(vec3(0.62, 0.6, 0.57), vec3(0.5, 0.49, 0.47), near * step(0.5, fract(floor(sh3.x * 5.0) * 0.5 + floor(sh3.z * 4.0) * 0.5)));
                } else {
                  // shelves stocked with products on the back and side walls
                  // tall shelving units in the shop's colour, with a lighter shelf line
                  float along = sface < 0.5 ? sh3.x : sh3.z;
                  float unit = step(0.18, fract(along * 2.0)) * step(sh3.y, 0.72);
                  vec3 prod = mix(vec3(0.62, 0.6, 0.56), hue3(sid * 5.0) * 0.3 + 0.38, unit);
                  sc = mix(prod, vec3(0.86, 0.84, 0.8), unit * near * step(fract(sh3.y * 3.0), 0.1));
                  // counter near the back
                  sc = mix(sc, vec3(0.2, 0.17, 0.15) + hue3(sid) * 0.1, step(sface, 0.5) * step(sh3.y, 0.3) * step(abs(sh3.x - 0.35 - 0.3 * sid), 0.2));
                }
                vec3 tint = mix(vec3(1.0, 0.86, 0.66), vec3(0.86, 0.94, 1.0), step(0.5, fract(sid * 3.1)));
                roomEmit = sc * tint * (0.28 + 0.2 * uWindowGlow) * (1.0 - 0.45 * clamp(sh3.z, 0.0, 1.0));
                gm = 1.0;
              } else {
                shutter = vec3(0.36, 0.37, 0.39) * (0.82 + 0.18 * step(0.5, fract(vBld.y * 7.0))) * (0.85 + 0.15 * vnoise(vBld.xy * vec2(2.0, 0.5)));
              }
            }
            if (sg > 0.5 && shopOpen < 0.5) fac = shutter;
            #endif
            vec3 base = mix(fac * ao, vec3(0.30, 0.29, 0.31), vRoof);
            diffuseColor.rgb *= mix(base, vec3(0.035, 0.04, 0.05), gm);`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
            vec3 win = texture2D(uWindows, vFacadeUv).rgb * (1.0 - shop) * (1.0 - cornice) * (1.0 - gm);
            totalEmissiveRadiance += win * uWindowGlow * wall;
            // shops glow warm at night; sign bands carry a neon colour per building
            #ifndef INTERIORS
            float shopLit = shop * mull * (1.0 - signB) * step(0.55, fract(seedQ * 7.31 + floor(vBld.x / 4.5) * 0.37)) * (0.45 + 0.55 * smoothstep(0.3, 3.2, vBld.y));
            totalEmissiveRadiance += shopLit * vec3(1.0, 0.7, 0.42) * (0.03 + 0.13 * uWindowGlow);
            #endif
            float signLit = shop * signB * step(3.5, vBld.y) * step(vBld.y, 4.15) * step(0.25, fract(vBld.x / 9.0 + seedQ));
            totalEmissiveRadiance += signLit * hue3(seedQ * 3.7) * (0.12 + 0.42 * uWindowGlow);
            // glass: Fresnel reflection of the sky (mid band to zenith) and a sun glint
            vec3 vdir = normalize(vWV);
            vec3 rdir = reflect(vdir, normalize(vWN));
            float cosv = clamp(dot(-vdir, normalize(vWN)), 0.0, 1.0);
            float fres = 0.04 + 0.96 * pow(1.0 - cosv, 5.0);
            // panes are never perfectly flat: jitter the reflection per pane
            vec2 pane = floor(vFacadeUv * vec2(16.0, 8.0));
            float pj = h21(pane + seedQ * 17.0) - 0.5;
            float ry = rdir.y + pj * 0.14;
            vec3 skyR = mix(uSkyMid, uSkyZenith, smoothstep(0.1, 0.7, ry));
            skyR += uSunCol * pow(max(dot(rdir, uSunDirR), 0.0), 300.0) * 6.0;
            // low reflections hit the buildings across the street: dark, with lit windows at night
            float oppo = 1.0 - smoothstep(0.08, 0.42, ry);
            float litDots = step(0.7, h21(floor(vec2(vBld.x * 0.7, vBld.y * 0.55)) + seedQ * 7.0)) * uWindowGlow;
            vec3 cityR = mix(uSkyMid * 0.22 + vec3(0.03), vec3(1.0, 0.8, 0.55) * 0.2, litDots * 0.6);
            skyR = mix(skyR, cityR, oppo * 0.85);
            float glassAmt = max(gm, uGlass * (1.0 - min(1.0, dot(win, vec3(1.5)))) * (1.0 - shop)) * wall;
            float rk = glassAmt * mix(0.08 + 0.22 * (1.0 - gm), 1.0, fres);
            totalEmissiveRadiance += roomEmit * gm * (1.0 - 0.9 * fres) + skyR * 0.6 * rk;`,
          );
        addFadeIn(shader);
      },
      'facade-' + key + (interiors ? '-int' : ''),
    );
  }

  /** Visual intensity of street lamps / windows for the current atmosphere. */
  setLighting(lampGlow: number, windowGlow: number): void {
    this.lampGlow = lampGlow;
    this.windowGlow.value = windowGlow;
    this.poolMat.uniforms.uIntensity.value = 0.32 * lampGlow;
    const c = this.lampHeadMat.color;
    if (lampGlow > 0.05) c.setRGB(2.2, 1.6, 1.0).multiplyScalar(Math.min(1.2, 0.6 + lampGlow * 0.5));
    else c.setRGB(0.55, 0.55, 0.58);
  }

  setSeed(seed: number): void {
    this.seed = seed;
  }

  /** Rebuild every chunk around distance `s` (used on reset). */
  rebuildAll(s: number): void {
    // a full rebuild (reset / track change) shows everything at once
    SlotInstancer.spawnTime = -1e4;
    const first = Math.floor((s - BEHIND) / CHUNK_LEN);
    for (let i = 0; i < this.chunks.length; i++) {
      this.buildChunk(this.chunks[i], first + i);
    }
  }

  /** Recycle chunks that fell behind; at most `budget` rebuilds per call. */
  update(s: number, budget = 2): void {
    streamClock.value = performance.now() / 1000;
    SlotInstancer.spawnTime = streamClock.value;
    const first = Math.floor((s - BEHIND) / CHUNK_LEN);
    const n = this.chunks.length;
    // falling behind (very high speed or a slow frame): catch up faster
    let missing = 0;
    for (let i = 0; i < n; i++) {
      const idx = this.chunks[i].index;
      if (idx < first || idx >= first + n) missing++;
    }
    if (missing > budget + 1) budget = Math.min(missing, budget + Math.ceil(missing / 2));
    for (let want = first; want < first + n && budget > 0; want++) {
      let present = false;
      for (let i = 0; i < n; i++) {
        if (this.chunks[i].index === want) {
          present = true;
          break;
        }
      }
      if (present) continue;
      // reuse the chunk with the smallest (stale) index
      let stale: Chunk | null = null;
      for (let i = 0; i < n; i++) {
        const c = this.chunks[i];
        if (c.index < first || c.index >= first + n) {
          if (!stale || c.index < stale.index) stale = c;
        }
      }
      if (!stale) break;
      this.buildChunk(stale, want);
      budget--;
    }
  }

  private buildChunk(ch: Chunk, index: number): void {
    ch.index = index;
    const s0 = index * CHUNK_LEN;
    const visible = s0 + CHUNK_LEN >= 0;
    ch.road.visible = ch.sides.visible = visible;
    this.track.ensure(s0 + CHUNK_LEN + 200);
    if (!visible) {
      this.clearScenery(ch);
      return;
    }
    const F = this.frame;
    this.track.frameAt(s0, F);
    const O = this.origin.set(F.x, F.y, F.z);
    ch.road.position.copy(O);
    ch.sides.position.copy(O);
    ch.road.updateMatrix();
    ch.sides.updateMatrix();
    this.buildRoad(ch, s0, O);
    this.buildSides(ch, s0, O);
    this.buildScenery(ch, s0);
  }

  private buildRoad(ch: Chunk, s0: number, O: Vector3): void {
    const g = ch.road.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const nrm = g.getAttribute('normal') as BufferAttribute;
    const uv = g.getAttribute('uv') as BufferAttribute;
    const P = pos.array as Float32Array;
    const N = nrm.array as Float32Array;
    const U = uv.array as Float32Array;
    const F = this.frame;
    const vOff = ((s0 % ROAD_TILE_LENGTH) + ROAD_TILE_LENGTH) % ROAD_TILE_LENGTH;
    for (let k = 0; k < SAMPLES; k++) {
      const s = s0 + k * SEG;
      this.track.frameAt(s, F);
      const sl = F.slope;
      const nx = -F.rz * sl;
      const ny = F.rz * F.fx - F.rx * F.fz;
      const nz = F.rx * sl;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const v = (k * SEG + vOff) / ROAD_TILE_LENGTH;
      for (let j = 0; j < 2; j++) {
        const lat = j === 0 ? -ROAD_HALF : ROAD_HALF;
        const i = k * 2 + j;
        P[i * 3] = F.x + F.rx * lat - O.x;
        P[i * 3 + 1] = F.y - O.y;
        P[i * 3 + 2] = F.z + F.rz * lat - O.z;
        N[i * 3] = nx * inv;
        N[i * 3 + 1] = ny * inv;
        N[i * 3 + 2] = nz * inv;
        U[i * 2] = j;
        U[i * 2 + 1] = v;
      }
    }
    const idx = g.index!.array as Uint32Array;
    let w = 0;
    for (let k = 0; k < SAMPLES - 1; k++) {
      const a = k * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // CCW seen from above
      idx[w++] = a;
      idx[w++] = b;
      idx[w++] = d;
      idx[w++] = a;
      idx[w++] = d;
      idx[w++] = c;
    }
    g.index!.needsUpdate = true;
    pos.needsUpdate = nrm.needsUpdate = uv.needsUpdate = true;
    g.computeBoundingSphere();
  }

  private buildSides(ch: Chunk, s0: number, O: Vector3): void {
    const g = ch.sides.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const nrm = g.getAttribute('normal') as BufferAttribute;
    const uv = g.getAttribute('uv') as BufferAttribute;
    const col = g.getAttribute('color') as BufferAttribute;
    const P = pos.array as Float32Array;
    const N = nrm.array as Float32Array;
    const U = uv.array as Float32Array;
    const C = col.array as Float32Array;
    const idx = g.index!.array as Uint32Array;
    const F = this.frame;
    const prof = this.profile;
    const perSample = PROFILE_SEGS * 2;
    const vOff = ((s0 % 8) + 8) % 8;
    let w = 0;
    for (let side = 0; side < 2; side++) {
      const sgn = side === 0 ? -1 : 1;
      const base = side * SAMPLES * perSample;
      for (let k = 0; k < SAMPLES; k++) {
        const s = s0 + k * SEG;
        this.track.frameAt(s, F);
        const kind = sideKind(F.biome, sgn);
        const drop = F.y - SEA_Y;
        sideProfile(kind, drop, prof);
        const colors = SIDE_COLORS[kind];
        const ox = F.rx * sgn;
        const oz = F.rz * sgn;
        const v = (k * SEG + vOff) / 8;
        let uAcc = 0;
        for (let j = 0; j < PROFILE_SEGS; j++) {
          const la = prof[j * 2];
          const ha = prof[j * 2 + 1];
          const lb = prof[j * 2 + 2];
          const hb = prof[j * 2 + 3];
          let dl = lb - la;
          let dh = hb - ha;
          const len = Math.hypot(dl, dh);
          let nl = 0;
          let nh = 1;
          if (len > 1e-4) {
            dl /= len;
            dh /= len;
            nl = -dh;
            nh = dl;
          }
          const cc = colors[j];
          for (let e = 0; e < 2; e++) {
            const lat = ROAD_HALF + (e === 0 ? la : lb);
            const h = e === 0 ? ha : hb;
            const i = base + k * perSample + j * 2 + e;
            P[i * 3] = F.x + ox * lat - O.x;
            P[i * 3 + 1] = F.y + h - O.y;
            P[i * 3 + 2] = F.z + oz * lat - O.z;
            N[i * 3] = ox * nl;
            N[i * 3 + 1] = nh;
            N[i * 3 + 2] = oz * nl;
            C[i * 3] = cc.r;
            C[i * 3 + 1] = cc.g;
            C[i * 3 + 2] = cc.b;
            U[i * 2] = (uAcc + (e === 0 ? 0 : len)) / 6;
            U[i * 2 + 1] = v;
          }
          uAcc += len;
        }
      }
      for (let k = 0; k < SAMPLES - 1; k++) {
        for (let j = 0; j < PROFILE_SEGS; j++) {
          const a = base + k * perSample + j * 2;
          const b = a + 1;
          const c = a + perSample;
          const d = c + 1;
          if (sgn > 0) {
            idx[w++] = a;
            idx[w++] = b;
            idx[w++] = d;
            idx[w++] = a;
            idx[w++] = d;
            idx[w++] = c;
          } else {
            idx[w++] = a;
            idx[w++] = d;
            idx[w++] = b;
            idx[w++] = a;
            idx[w++] = c;
            idx[w++] = d;
          }
        }
      }
    }
    g.index!.needsUpdate = true;
    pos.needsUpdate = nrm.needsUpdate = uv.needsUpdate = col.needsUpdate = true;
    g.computeBoundingSphere();
  }

  // ---------------------------------------------------------------- scenery

  private clearScenery(ch: Chunk): void {
    for (const si of this.instancers) {
      si.begin(ch.slot);
      si.end();
    }
    this.beginGlows(ch.slot);
    this.endGlows();
  }

  /** Compose a road-aligned instance matrix at track point (s, lateral, height). */
  private place(s: number, lateral: number, height: number, yawExtra: number, sx: number, sy: number, sz: number, absY?: number): Matrix4 {
    const F = this.frame2;
    this.track.frameAt(s, F);
    this.v.set(F.x + F.rx * lateral, absY ?? F.y + height, F.z + F.rz * lateral);
    this.e.set(0, -F.yaw + yawExtra, 0);
    this.q.setFromEuler(this.e);
    this.sc.set(sx, sy, sz);
    return this.m.compose(this.v, this.q, this.sc);
  }

  private beginGlows(slot: number): void {
    this.glowSlot = slot;
    this.glowN = 0;
  }
  private addGlow(x: number, y: number, z: number, c: Color, intensity: number, size: number): void {
    if (this.glowN >= this.glowsPerSlot) return;
    const i = this.glowSlot * this.glowsPerSlot + this.glowN++;
    this.staticGlows.set(i, x, y, z, c.r * intensity, c.g * intensity, c.b * intensity, size);
  }
  private endGlows(): void {
    const start = this.glowSlot * this.glowsPerSlot;
    for (let i = this.glowN; i < this.glowsPerSlot; i++) this.staticGlows.hide(start + i);
    this.staticGlows.commit(start, this.glowsPerSlot);
  }

  private buildScenery(ch: Chunk, s0: number): void {
    const rng = this.rng;
    rng.seed(Math.floor(hash01(ch.index * 7919 + this.seed * 104729) * 4294967295));
    for (const si of this.instancers) si.begin(ch.slot);
    this.beginGlows(ch.slot);
    const F = this.frame2;
    const lampColor = this.c.set('#ffc58a');
    const q = this.opts.quality;

    // --- street lights (staggered)
    for (const side of [-1, 1]) {
      const s = s0 + (side < 0 ? 8 : 28);
      const biome = this.track.biomeAt(s);
      if (biome === Biome.Tunnel) continue;
      const lat = side * (ROAD_HALF + (biome === Biome.Bridge ? 1.05 : 1.25));
      const m = this.place(s, lat, 0, side < 0 ? Math.PI : 0, 1, 1, 1);
      this.lampPoles.add(m);
      this.lampHeads.add(m);
      // lamp world position
      const lampLat = lat - side * -this.lampOffset.x;
      this.track.frameAt(s, F);
      if (this.lampGlow > 0.05) {
        this.addGlow(F.x + F.rx * lampLat, F.y + this.lampOffset.y, F.z + F.rz * lampLat, lampColor, this.lampGlow * 0.9, 2.6);
        this.lightPools.add(this.place(s, lampLat - side * 0.4, 0.03, 0, 15, 1, 19));
      }
    }

    // --- palms (pines on the northern tracks)
    const biome0 = this.track.biomeAt(s0 + CHUNK_LEN / 2);
    const pid = this.track.profile.id;
    const northern = pid === 'lakeside' || pid === 'alpine';
    const trees = northern ? this.pines : this.palms;
    const tk = northern ? 0.62 : 1;
    if (biome0 === Biome.Coast) {
      for (let k = 0; k < 3; k++) {
        const s = s0 + 4 + k * 13 + rng.range(-1.5, 1.5);
        if (this.track.biomeAt(s) !== Biome.Coast) continue;
        trees.add(this.place(s, -(ROAD_HALF + 3.4 + rng.range(-0.4, 0.6)), 0.18, rng.range(0, 6.28), tk, tk * rng.range(0.85, 1.25), tk));
      }
      for (let k = 0; k < 2; k++) {
        const s = s0 + 10 + k * 20 + rng.range(-3, 3);
        if (this.track.biomeAt(s) !== Biome.Coast) continue;
        trees.add(this.place(s, ROAD_HALF + 8 + rng.range(0, 3), 0.26, rng.range(0, 6.28), tk, tk * rng.range(0.9, 1.3), tk));
      }
      if (q !== 'low' && rng.chance(0.6)) {
        const s = s0 + rng.range(0, CHUNK_LEN);
        trees.add(this.place(s, ROAD_HALF + rng.range(28, 60), 0.26, rng.range(0, 6.28), tk, tk * rng.range(1, 1.5), tk));
      }
    } else if (biome0 === Biome.Downtown) {
      for (const side of [-1, 1]) {
        const s = s0 + (side < 0 ? 18 : 2) + rng.range(-1, 1);
        trees.add(this.place(s, side * (ROAD_HALF + 3.6), 0.18, rng.range(0, 6.28), tk, tk * rng.range(0.9, 1.15), tk));
      }
    }

    // --- buildings
    if (biome0 === Biome.Coast) {
      this.buildingRow(s0, 1, 17, 26, 2, 6, [FacadeStyle.Residential, FacadeStyle.Residential, FacadeStyle.Brick, FacadeStyle.Office]);
      this.buildingRow(s0, 1, 46, 70, 6, 18, [FacadeStyle.Office, FacadeStyle.Glass, FacadeStyle.Residential, FacadeStyle.Dark]);
      if (q !== 'low') this.buildingRow(s0, 1, 95, 140, 14, 42, [FacadeStyle.Glass, FacadeStyle.Dark, FacadeStyle.Office], true);
    } else if (biome0 === Biome.Downtown) {
      for (const side of [-1, 1]) {
        this.buildingRow(s0, side, 15, 22, 8, 26, [FacadeStyle.Glass, FacadeStyle.Office, FacadeStyle.Dark, FacadeStyle.Residential, FacadeStyle.Brick]);
        if (q !== 'low') this.buildingRow(s0, side, 45, 80, 18, 55, [FacadeStyle.Glass, FacadeStyle.Dark, FacadeStyle.Glass], true);
      }
    }

    // --- forest: pines and boulders following the ground of the hill / shore
    if (biome0 === Biome.Forest) this.forest(s0);
    // --- tunnels: sodium lamps along the ceiling and a portal at each mouth
    this.tunnel(s0);

    // --- billboards on the land side
    if ((biome0 === Biome.Coast || biome0 === Biome.Downtown) && rng.chance(0.16)) {
      const side = biome0 === Biome.Coast ? 1 : rng.sign();
      const s = s0 + rng.range(5, 35);
      const quad = rng.int(0, 3);
      const m = this.place(s, side * (ROAD_HALF + rng.range(7, 11)), 0.26, -side * 0.42, 1, 1, 1);
      this.boardFrames.add(m);
      this.boards[quad].add(m);
    }

    // --- bridge structures
    if (biome0 === Biome.Bridge) {
      const s = s0 + 20;
      this.track.frameAt(s, F);
      const h = F.y - 2.6 - (SEA_Y - 1);
      this.pillars.add(this.place(s, 0, 0, 0, 1, h, 1, SEA_Y - 1));
      const allBridge =
        this.track.biomeAt(s - 70) === Biome.Bridge && this.track.biomeAt(s + 70) === Biome.Bridge;
      if (allBridge && ch.index % 5 === 0) {
        this.bridgeTowers.add(this.place(s, 0, 0, 0, 1, 1, 1));
        const red = this.c.set('#ff2a1a');
        for (const side of [-1, 1]) {
          const lat = side * (ROAD_HALF + 3.2);
          this.addGlow(F.x + F.rx * lat, F.y + 52.5, F.z + F.rz * lat, red, 1.4, 3.2);
        }
      }
    }

    // --- overhead gantry signs
    if (ch.index % 17 === 9 && biome0 !== Biome.Tunnel && this.track.biomeAt(s0 + 20) !== Biome.Tunnel) {
      const m = this.place(s0 + 20, 0, 0, 0, 1, 1, 1);
      this.gantries.add(m);
      this.gantrySigns.add(m);
    }

    // --- boats on the water
    const seaLeft = biome0 === Biome.Coast || biome0 === Biome.Bridge || biome0 === Biome.Forest;
    if (seaLeft && rng.chance(q === 'low' ? 0.12 : 0.28)) {
      const s = s0 + rng.range(0, CHUNK_LEN);
      const lat = -(ROAD_HALF + rng.range(70, 320));
      this.boats.add(this.place(s, lat, 0, rng.range(0, 6.28), 1, 1, 1, SEA_Y - 0.3));
    }
    if (biome0 === Biome.Bridge && rng.chance(0.2)) {
      const s = s0 + rng.range(0, CHUNK_LEN);
      this.boats.add(this.place(s, ROAD_HALF + rng.range(70, 300), 0, rng.range(0, 6.28), 1, 1, 1, SEA_Y - 0.3));
    }

    for (const si of this.instancers) si.end();
    this.endGlows();
  }

  private buildingRow(
    s0: number,
    side: number,
    latMin: number,
    latMax: number,
    floorsMin: number,
    floorsMax: number,
    styles: FacadeStyle[],
    allowTowers = false,
  ): void {
    const rng = this.rng;
    let cursor = s0 + rng.range(0, 5);
    const end = s0 + CHUNK_LEN;
    let guard = 0;
    while (cursor < end && guard++ < 6) {
      const w = 6 * rng.int(2, 4);
      const d = 6 * rng.int(2, 4);
      const sc = cursor + w / 2;
      if (sc > end + 4) break;
      cursor += w + rng.range(3, 10);
      const biome = this.track.biomeAt(sc);
      const land = biome === Biome.Downtown || (biome === Biome.Coast && side > 0);
      if (!land) continue;
      const lat = side * (ROAD_HALF + latMin + rng.range(0, latMax - latMin) + d / 2);
      const floors = rng.int(floorsMin, floorsMax);
      const h = floors * 3.5;
      if (allowTowers && h > 70 && rng.chance(0.45)) {
        const m = this.place(sc, lat, -0.5, 0, w * 1.1, h * 1.15, d * 1.1);
        this.towers.add(m, rng.pick(GLASS_TINTS));
        if (rng.chance(0.7)) this.antenna(sc, lat, h * 1.15 - 0.5, rng.range(10, 22));
        continue;
      }
      const style = rng.pick(styles);
      const tint = rng.pick(tintsFor(style));
      const m = this.place(sc, lat, -0.5, 0, w, h + 0.5, d);
      this.buildings[style].add(m, tint);
      let top = h;
      let rw = w;
      let rd = d;
      // setback crown on taller blocks; it starts inside the block so its base never shows
      if (floors >= 9 && rng.chance(0.55)) {
        const k = rng.range(0.55, 0.78);
        const ch = Math.round(rng.range(0.15, 0.35) * h / 3.5) * 3.5 + 3.5;
        rw = w * k;
        rd = d * rng.range(0.55, 0.8);
        this.buildings[style].add(this.place(sc, lat + side * rng.range(-0.1, 0.1) * d, h - 6, 0, rw, ch + 6, rd), tint);
        top = h + ch;
      }
      if (this.opts.quality !== 'low' || rng.chance(0.5)) {
        const kit = this.roofKits[rng.int(0, this.roofKits.length - 1)];
        kit.add(this.place(sc, lat, top, rng.chance(0.5) ? 0 : Math.PI, rw * 0.98, 1, rd * 0.98));
      }
      if (top > 45 && rng.chance(0.5)) this.antenna(sc, lat, top, rng.range(7, 14));
    }
  }

  /** Height of the side profile `kind` at `la` metres out from the road edge. */
  private groundAt(s: number, side: number, la: number): number {
    const F = this.frame2;
    this.track.frameAt(s, F);
    const kind = sideKind(F.biome, side);
    sideProfile(kind, F.y - SEA_Y, this.groundProf);
    const P = this.groundProf;
    for (let j = 6; j < PROFILE_PTS - 1; j++) {
      const a = P[j * 2];
      const b = P[j * 2 + 2];
      if (la >= a && la <= b && b > a) return P[j * 2 + 1] + ((la - a) / (b - a)) * (P[j * 2 + 3] - P[j * 2 + 1]);
    }
    return P[(PROFILE_PTS - 1) * 2 + 1];
  }

  private forest(s0: number): void {
    const rng = this.rng;
    const q = this.opts.quality;
    const n = q === 'low' ? 7 : 13;
    for (let i = 0; i < n; i++) {
      const s = s0 + rng.range(0, CHUNK_LEN);
      if (this.track.biomeAt(s) !== Biome.Forest) continue;
      // most trees on the hill side; a few along the shore
      const side = rng.chance(0.78) ? 1 : -1;
      const la = side > 0 ? (rng.chance(0.4) ? rng.range(6, 18) : rng.range(18, 120)) : rng.range(4.5, 12);
      const h = this.groundAt(s, side, la);
      const k = rng.range(0.75, 1.45);
      this.pines.add(this.place(s, side * (ROAD_HALF + la), h - 0.2, rng.range(0, 6.28), k, k * rng.range(0.9, 1.25), k));
    }
    // undergrowth: shrubs along the verge and between the trees
    const nb = q === 'low' ? 3 : 8;
    for (let i = 0; i < nb; i++) {
      const s = s0 + rng.range(0, CHUNK_LEN);
      if (this.track.biomeAt(s) !== Biome.Forest) continue;
      const side = rng.chance(0.75) ? 1 : -1;
      const la = side > 0 ? rng.range(5, 40) : rng.range(4.5, 9);
      const k = rng.range(0.7, 1.6);
      this.bushes.add(this.place(s, side * (ROAD_HALF + la), this.groundAt(s, side, la) - 0.1, rng.range(0, 6.28), k, k * rng.range(0.8, 1.2), k));
    }
    for (let i = 0; i < 3; i++) {
      if (!rng.chance(0.55)) continue;
      const s = s0 + rng.range(0, CHUNK_LEN);
      if (this.track.biomeAt(s) !== Biome.Forest) continue;
      const side = rng.sign();
      const la = rng.range(4.5, side > 0 ? 30 : 14);
      const k = rng.range(0.8, 3.2);
      this.rocks.add(this.place(s, side * (ROAD_HALF + la), this.groundAt(s, side, la) - 0.15 * k, rng.range(0, 6.28), k, k, k * rng.range(0.8, 1.3)));
    }
  }

  private tunnel(s0: number): void {
    const F = this.frame2;
    const warm = this.c.set('#ffb060');
    let any = false;
    for (let k = 0; k < 4; k++) {
      const s = s0 + 5 + k * 10;
      if (this.track.biomeAt(s) !== Biome.Tunnel) continue;
      any = true;
      for (const side of [-1, 1]) {
        const lat = side * (ROAD_HALF - 1.2);
        this.tunnelLamps.add(this.place(s, lat, 6.75, 0, 1, 1, 1));
        if (k % 2 === 0) {
          this.track.frameAt(s, F);
          this.addGlow(F.x + F.rx * lat, F.y + 6.55, F.z + F.rz * lat, warm, 0.7, 2.2);
        }
      }
    }
    if (!any && this.track.biomeAt(s0) !== Biome.Tunnel && this.track.biomeAt(s0 + CHUNK_LEN) !== Biome.Tunnel) return;
    // a portal where the tunnel starts or ends inside this chunk
    for (let s = s0; s < s0 + CHUNK_LEN; s += SEG) {
      const a = this.track.biomeAt(s) === Biome.Tunnel;
      const b = this.track.biomeAt(s + SEG) === Biome.Tunnel;
      if (a !== b) {
        this.portals.add(this.place(a ? s + SEG : s + SEG, 0, 0, 0, 1, 1, 1));
        break;
      }
    }
  }

  /** Mast with a red aircraft-warning light at its tip. */
  private antenna(s: number, lat: number, base: number, height: number): void {
    if (!this.antennas.add(this.place(s, lat, base, 0, 1, height, 1))) return;
    const red = this.c.set('#ff2a1a');
    this.addGlow(this.v.x, this.v.y + height, this.v.z, red, 1.2, 2.4);
  }

  /** Free GPU resources. Shared textures passed in (road, detail) are left alone. */
  dispose(): void {
    const mats = new Set<Material>();
    this.group.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const m = mesh.material as Material | Material[] | undefined;
      if (Array.isArray(m)) m.forEach((x) => mats.add(x));
      else if (m) mats.add(m);
    });
    for (const m of mats) m.dispose();
    for (const t of this.owned) t.dispose();
    this.owned.length = 0;
  }
}
