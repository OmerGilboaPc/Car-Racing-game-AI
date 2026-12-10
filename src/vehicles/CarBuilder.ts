import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import { patchMaterial } from '../world/fog';
import { merge, paint } from '../world/geo';
import { blobShadowTexture } from '../world/textures';
import { Loft, catmull, spow } from './Loft';
import type { VehicleDesign } from './designs';

export type MatKey =
  | 'paint'
  | 'accent'
  | 'roof'
  | 'glass'
  | 'trim'
  | 'chrome'
  | 'rubber'
  | 'rim'
  | 'caliper'
  | 'head'
  | 'tail'
  | 'plate';

interface Part {
  geom: BufferGeometry;
  mat: MatKey;
  /** wheel index (0 FL,1 FR,2 RL,3 RR) for spinning parts, -1 = body, -2 = fixed wheel part (caliper) */
  wheel: number;
}

export interface WheelRef {
  pivot: Object3D;
  spin: Object3D;
  front: boolean;
}

export interface CarModel {
  root: Group;
  chassis: Group;
  wheels: WheelRef[];
  materials: Partial<Record<MatKey, Material>>;
  exhausts: Vector3[];
  tailLights: Vector3[];
  headLights: Vector3[];
  halfW: number;
  halfL: number;
  height: number;
  wheelR: number;
  shadow: Mesh;
}

const PI = Math.PI;
const HALF = PI / 2;

/** Body + cabin surfaces and derived dimensions for a design. */
class Shape {
  readonly body: Loft;
  readonly cabin: Loft | null;
  readonly n: number;
  readonly seg: number;
  private zTable: Float32Array;
  readonly zFront: number;
  readonly zRear: number;
  readonly maxW: number;
  readonly roofY: number;
  private cz: number[];
  private ch: number[];

  constructor(readonly d: VehicleDesign) {
    const zs = d.body.map((s) => s.z);
    const ws = d.body.map((s) => s.w);
    const ybs = d.body.map((s) => s.yb);
    const yts = d.body.map((s) => s.yt);
    this.n = d.body.length;
    this.seg = 1 / (this.n - 1);
    this.zFront = zs[0];
    this.zRear = zs[zs.length - 1];
    this.maxW = Math.max(...ws);
    const bodyFn = (u: number, phi: number, out: Vector3): void => {
      const z = catmull(zs, u);
      const w = catmull(ws, u);
      const yb = catmull(ybs, u);
      const yt = catmull(yts, u);
      const yc = (yb + yt) / 2;
      const h = (yt - yb) / 2;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      const e = 2 / (s >= 0 ? d.nTop : d.nBot);
      let x = w * spow(c, e);
      if (s > 0) x *= 1 - d.taper * Math.pow(s, 1.5);
      out.set(x, yc + h * spow(s, e), z);
    };
    this.body = new Loft(bodyFn, -HALF, PI + HALF, -1);

    this.zTable = new Float32Array(257);
    for (let i = 0; i <= 256; i++) this.zTable[i] = catmull(zs, i / 256);

    this.cz = d.cabin.map((c) => c.z);
    this.ch = d.cabin.map((c) => c.h);
    let roofY = Math.max(...yts);
    if (d.cabin.length > 1) {
      const cz = this.cz;
      const ch = this.ch;
      const tmp = new Vector3();
      const cabinFn = (v: number, phi: number, out: Vector3): void => {
        const z = catmull(cz, v);
        const h = Math.max(0, catmull(ch, v));
        const u = this.uAtZ(z);
        const baseY = this.bodyYAtX(u, d.cabinBase, tmp) - 0.035;
        const c = Math.cos(phi);
        const s = Math.sin(phi);
        const e = 2 / d.nCab;
        const ys = Math.pow(Math.abs(s), e);
        const width = d.cabinBase + (d.cabinRoof - d.cabinBase) * ys;
        out.set(width * spow(c, e), baseY + h * ys, z);
      };
      this.cabin = new Loft(cabinFn, 0, PI, -1);
      const p = new Vector3();
      for (let i = 0; i <= 40; i++) {
        this.cabin.point(i / 40, HALF, p);
        roofY = Math.max(roofY, p.y);
      }
    } else {
      this.cabin = null;
    }
    this.roofY = roofY;
  }

  /** body parameter u for a given z (z decreases with u) */
  uAtZ(z: number): number {
    const t = this.zTable;
    if (z >= t[0]) return 0;
    for (let i = 1; i <= 256; i++) {
      if (t[i] <= z) {
        const f = (t[i - 1] - z) / (t[i - 1] - t[i] || 1);
        return (i - 1 + f) / 256;
      }
    }
    return 1;
  }

  /** height of the upper body surface where its half width equals `x` */
  bodyYAtX(u: number, x: number, tmp: Vector3): number {
    let lo = 0;
    let hi = HALF;
    for (let it = 0; it < 22; it++) {
      const mid = (lo + hi) / 2;
      this.body.point(u, mid, tmp);
      if (tmp.x > x) lo = mid;
      else hi = mid;
    }
    this.body.point(u, (lo + hi) / 2, tmp);
    return tmp.y;
  }

  /** body point on the outer side at height y (searching phi in [-pi/2, pi/2]) */
  bodyXAtY(u: number, y: number, tmp: Vector3): number {
    let lo = -HALF;
    let hi = HALF;
    for (let it = 0; it < 22; it++) {
      const mid = (lo + hi) / 2;
      this.body.point(u, mid, tmp);
      if (tmp.y < y) lo = mid;
      else hi = mid;
    }
    this.body.point(u, (lo + hi) / 2, tmp);
    return tmp.x;
  }

  cabinRoofRange(): [number, number] {
    let hmax = 0;
    for (let i = 0; i <= 100; i++) hmax = Math.max(hmax, catmull(this.ch, i / 100));
    let a = 0;
    let b = 1;
    for (let i = 0; i <= 100; i++) {
      if (catmull(this.ch, i / 100) > hmax * 0.8) {
        a = i / 100;
        break;
      }
    }
    for (let i = 100; i >= 0; i--) {
      if (catmull(this.ch, i / 100) > hmax * 0.8) {
        b = i / 100;
        break;
      }
    }
    return [a, b];
  }
}

export interface BuildOptions {
  detail: 'high' | 'low';
  physical: boolean;
}

/** Generate all parts of a vehicle in build space (front = +Z). */
function buildParts(d: VehicleDesign, opts: BuildOptions): { parts: Part[]; shape: Shape; info: Omit<CarModel, 'root' | 'chassis' | 'wheels' | 'materials' | 'shadow'> } {
  const hi = opts.detail === 'high';
  const S = new Shape(d);
  const parts: Part[] = [];
  const add = (geom: BufferGeometry, mat: MatKey, wheel = -1): void => {
    parts.push({ geom, mat, wheel });
  };
  const seg = S.seg;
  const tmp = new Vector3();

  // ---- main skin
  add(S.body.grid(0, 1, -HALF, PI + HALF, hi ? 60 : 24, hi ? 40 : 18, 0, true, true), 'paint');

  // ---- cabin
  if (S.cabin) {
    const C = S.cabin;
    add(C.grid(0, 1, 0, PI, hi ? 36 : 14, hi ? 24 : 10), 'glass');
    const [ra, rb] = S.cabinRoofRange();
    const roofHalf = 0.62;
    add(C.grid(ra, rb, HALF - roofHalf, HALF + roofHalf, hi ? 16 : 6, hi ? 12 : 6, 0.006), d.roof ? 'roof' : 'paint');
    // C-pillars (rear side of greenhouse)
    const cp0 = Math.min(0.95, rb + 0.02);
    add(C.grid(cp0, 1, 0.08, HALF - roofHalf + 0.02, hi ? 10 : 4, hi ? 6 : 3, 0.005), d.roof ? 'roof' : 'paint');
    add(C.grid(cp0, 1, HALF + roofHalf - 0.02, PI - 0.08, hi ? 10 : 4, hi ? 6 : 3, 0.005), d.roof ? 'roof' : 'paint');
    // A-pillars
    add(C.grid(0.0, ra + 0.01, 0.42, 0.62, hi ? 10 : 4, 2, 0.005), 'trim');
    add(C.grid(0.0, ra + 0.01, PI - 0.62, PI - 0.42, hi ? 10 : 4, 2, 0.005), 'trim');
    // belt-line trim
    add(C.grid(0.02, 0.98, 0.0, 0.07, hi ? 20 : 6, 1, 0.004), 'trim');
    add(C.grid(0.02, 0.98, PI - 0.07, PI, hi ? 20 : 6, 1, 0.004), 'trim');
    // B-pillar
    const bm = (ra + rb) / 2;
    add(C.grid(bm - 0.025, bm + 0.025, 0.05, HALF - roofHalf + 0.02, 2, 3, 0.005), 'trim');
    add(C.grid(bm - 0.025, bm + 0.025, HALF + roofHalf - 0.02, PI - 0.05, 2, 3, 0.005), 'trim');
    if (d.stripes === 'twin' || d.stripes === 'single') {
      const bands: Array<[number, number]> = d.stripes === 'twin' ? [[HALF - 0.2, HALF - 0.07], [HALF + 0.07, HALF + 0.2]] : [[HALF - 0.12, HALF + 0.12]];
      for (const [a, b] of bands) add(C.grid(ra, rb, a, b, hi ? 16 : 4, 2, 0.009), 'accent');
    }
    // mirrors
    {
      const z = S.d.cabin[0].z - 0.28;
      const u = S.uAtZ(z);
      const y = S.bodyYAtX(u, d.cabinBase, tmp) + 0.1;
      for (const sx of [-1, 1]) {
        const m = new SphereGeometry(0.1, hi ? 10 : 6, hi ? 6 : 4);
        m.scale(0.9, 0.62, 1.3);
        m.translate(sx * (d.cabinBase + 0.15), y + 0.1, z);
        add(m, 'paint');
        const stalk = new BoxGeometry(0.14, 0.035, 0.06);
        stalk.translate(sx * (d.cabinBase + 0.06), y + 0.06, z);
        add(stalk, 'trim');
      }
    }
  } else {
    // vans/trucks: windscreen where the roof line rises the most, then side windows
    let jump = 0;
    let ji = 1;
    for (let i = 0; i < d.body.length - 1; i++) {
      const dy = d.body[i + 1].yt - d.body[i].yt;
      if (dy > jump) {
        jump = dy;
        ji = i;
      }
    }
    const u0 = (ji + 0.12) * seg;
    const u1 = (ji + 0.95) * seg;
    add(S.body.grid(u0, u1, 0.55, PI - 0.55, hi ? 6 : 3, hi ? 10 : 5, 0.008), 'glass');
    const sideEnd = Math.min(u1 + 0.65 * seg, u1 + 0.1);
    add(S.body.grid(u1 + 0.008, sideEnd, 0.18, 0.6, 3, 3, 0.008), 'glass');
    add(S.body.grid(u1 + 0.008, sideEnd, PI - 0.6, PI - 0.18, 3, 3, 0.008), 'glass');
  }

  // ---- front details
  const fHeadA = 0.3 * seg;
  const fHeadB = 0.85 * seg;
  const headLights: Vector3[] = [];
  const tailLights: Vector3[] = [];
  const lightPos = (loft: Loft, u: number, phi: number): Vector3 => loft.point(u, phi, new Vector3());
  if (d.head === 'bar') {
    add(S.body.grid(fHeadA, fHeadA + 0.25 * seg, 0.35, PI - 0.35, 2, hi ? 16 : 6, 0.006), 'head');
    headLights.push(lightPos(S.body, fHeadA, 0.6), lightPos(S.body, fHeadA, PI - 0.6));
  } else if (d.head === 'round') {
    for (const [a, b] of [[0.18, 0.62], [PI - 0.62, PI - 0.18]] as Array<[number, number]>) {
      add(S.body.grid(0.12 * seg, 0.6 * seg, a, b, 3, 5, 0.006), 'head');
      headLights.push(lightPos(S.body, 0.36 * seg, (a + b) / 2));
    }
  } else {
    for (const [a, b] of [[0.28, 0.78], [PI - 0.78, PI - 0.28]] as Array<[number, number]>) {
      add(S.body.grid(fHeadA, fHeadB, a, b, 3, hi ? 8 : 4, 0.006), 'head');
      headLights.push(lightPos(S.body, (fHeadA + fHeadB) / 2, (a + b) / 2));
    }
  }
  // lower intake / grille
  add(S.body.grid(0.15 * seg, 0.95 * seg, -HALF - 1.05, -HALF + 1.05, 3, hi ? 14 : 6, 0.005), 'trim');

  // ---- rear details
  const r0 = 1 - seg;
  const tA = r0 + 0.18 * seg;
  const tB = r0 + 0.55 * seg;
  if (d.tail === 'bar') {
    add(S.body.grid(tA, tB, 0.22, PI - 0.22, 2, hi ? 18 : 8, 0.006), 'tail');
    tailLights.push(lightPos(S.body, (tA + tB) / 2, 0.45), lightPos(S.body, (tA + tB) / 2, PI - 0.45), lightPos(S.body, (tA + tB) / 2, HALF));
  } else if (d.tail === 'twin') {
    for (const [a, b] of [[0.16, 0.72], [PI - 0.72, PI - 0.16]] as Array<[number, number]>) {
      add(S.body.grid(tA, tB, a, b, 2, hi ? 6 : 3, 0.006), 'tail');
      tailLights.push(lightPos(S.body, (tA + tB) / 2, (a + b) / 2));
    }
  } else {
    for (const [a, b] of [[0.15, 0.42], [0.5, 0.78], [PI - 0.78, PI - 0.5], [PI - 0.42, PI - 0.15]] as Array<[number, number]>) {
      add(S.body.grid(tA, tB, a, b, 2, 3, 0.006), 'tail');
      tailLights.push(lightPos(S.body, (tA + tB) / 2, (a + b) / 2));
    }
  }
  // rear lower bumper insert
  add(S.body.grid(r0 + 0.35 * seg, 1 - 0.05 * seg, -HALF - 0.95, -HALF + 0.95, 2, hi ? 10 : 5, 0.005), 'trim');

  const last = d.body[d.body.length - 1];
  const rearMidY = (last.yb + last.yt) / 2;
  // number plate
  {
    const plate = new PlaneGeometry(0.5, 0.12);
    plate.rotateY(PI);
    plate.translate(0, rearMidY - 0.04, S.zRear - 0.012);
    add(plate, 'plate');
  }

  // ---- side details
  add(S.body.grid(0.22, 0.78, -0.42, -0.2, hi ? 16 : 5, 2, 0.005), 'trim');
  add(S.body.grid(0.22, 0.78, PI + 0.2, PI + 0.42, hi ? 16 : 5, 2, 0.005), 'trim');
  if (d.sideIntake) {
    add(S.body.grid(0.56, 0.68, -0.05, 0.45, 4, 5, 0.006), 'trim');
    add(S.body.grid(0.56, 0.68, PI - 0.45, PI + 0.05, 4, 5, 0.006), 'trim');
  }
  if (d.stripes === 'side') {
    add(S.body.grid(0.06, 0.94, 0.05, 0.16, hi ? 24 : 8, 1, 0.006), 'accent');
    add(S.body.grid(0.06, 0.94, PI - 0.16, PI - 0.05, hi ? 24 : 8, 1, 0.006), 'accent');
  }
  if (d.stripes === 'twin' || d.stripes === 'single') {
    const bands: Array<[number, number]> = d.stripes === 'twin' ? [[HALF - 0.2, HALF - 0.07], [HALF + 0.07, HALF + 0.2]] : [[HALF - 0.12, HALF + 0.12]];
    for (const [a, b] of bands) add(S.body.grid(0.4 * seg, 1 - 0.4 * seg, a, b, hi ? 40 : 10, 2, 0.007), 'accent');
  }
  if (d.hoodVents) {
    for (const [a, b] of [[HALF - 0.6, HALF - 0.32], [HALF + 0.32, HALF + 0.6]] as Array<[number, number]>) {
      add(S.body.grid(1.6 * seg, 2.4 * seg, a, b, 3, 3, 0.006), 'trim');
    }
  }
  // door shut lines
  if (hi && S.cabin) {
    const zA = d.cabin[0].z - 0.05;
    const [ra, rb] = S.cabinRoofRange();
    const zB = catmull(d.cabin.map((c) => c.z), (ra + rb) / 2 + 0.12);
    for (const z of [zA, zB]) {
      const u = S.uAtZ(z);
      add(S.body.grid(u, u + 0.0025, -0.3, 0.72, 1, 8, 0.004), 'trim');
      add(S.body.grid(u, u + 0.0025, PI - 0.72, PI + 0.3, 1, 8, 0.004), 'trim');
    }
  }

  // ---- hood scoop
  if (d.scoop) {
    const z = d.body[0].z - 1.0;
    const u = S.uAtZ(z);
    S.body.point(u, HALF, tmp);
    const sc = new BoxGeometry(0.5, 0.11, 0.8);
    sc.translate(0, tmp.y + 0.04, z);
    add(sc, 'accent');
    const mouth = new PlaneGeometry(0.42, 0.06);
    mouth.translate(0, tmp.y + 0.05, z + 0.405);
    add(mouth, 'trim');
  }

  // ---- spoilers
  const deckU = 1 - 1.15 * seg;
  S.body.point(deckU, HALF, tmp);
  const deckY = tmp.y;
  const deckZ = tmp.z;
  const deckW = d.body[d.body.length - 2].w;
  if (d.spoiler === 'lip' || d.spoiler === 'ducktail') {
    const big = d.spoiler === 'ducktail';
    const g = new BoxGeometry(deckW * (big ? 1.9 : 1.7), big ? 0.07 : 0.035, big ? 0.2 : 0.12);
    g.rotateX(big ? -0.35 : -0.15);
    g.translate(0, deckY + (big ? 0.02 : 0.01), deckZ + 0.02);
    add(g, big ? 'paint' : 'accent');
  } else if (d.spoiler === 'wing' || d.spoiler === 'gtwing') {
    const gt = d.spoiler === 'gtwing';
    const h = gt ? 0.38 : 0.26;
    const span = S.maxW * (gt ? 1.9 : 1.75);
    const chord = gt ? 0.36 : 0.3;
    const wy = deckY + h;
    const wz = deckZ - 0.02;
    const plank = new BoxGeometry(span, 0.035, chord);
    plank.rotateX(0.12);
    plank.translate(0, wy, wz);
    add(plank, 'accent');
    for (const sx of [-1, 1]) {
      const plate = new BoxGeometry(0.025, gt ? 0.2 : 0.14, chord + 0.08);
      plate.translate((sx * span) / 2, wy + 0.02, wz);
      add(plate, 'accent');
      const post = new BoxGeometry(0.035, h, 0.1);
      post.translate(sx * span * 0.3, deckY + h / 2 - 0.02, wz + 0.02);
      add(post, 'trim');
    }
  }

  // ---- splitter & diffuser
  if (d.splitter) {
    const g = new BoxGeometry(S.maxW * 1.82, 0.03, 0.3);
    g.translate(0, d.body[1].yb + 0.01, S.zFront - 0.12);
    add(g, 'trim');
  }
  if (d.diffuser) {
    const g = new BoxGeometry(S.maxW * 1.45, 0.14, 0.34);
    g.translate(0, last.yb - 0.02, S.zRear + 0.2);
    add(g, 'trim');
    if (hi) {
      for (let i = -3; i <= 3; i++) {
        const fin = new BoxGeometry(0.02, 0.16, 0.36);
        fin.translate(i * 0.2, last.yb - 0.03, S.zRear + 0.19);
        add(fin, 'trim');
      }
    }
  }

  // ---- exhaust
  const exhausts: Vector3[] = [];
  if (d.exhaust !== 'none') {
    const xs = d.exhaust === 'twin' ? [-0.55, 0.55] : d.exhaust === 'quad' ? [-0.62, -0.44, 0.44, 0.62] : [-0.1, 0.1];
    const ey = Math.max(0.2, last.yb + (d.exhaust === 'center' ? 0.16 : 0.06));
    for (const x of xs) {
      const g = new CylinderGeometry(0.052, 0.058, 0.26, hi ? 14 : 6, 1, true);
      g.rotateX(HALF);
      g.translate(x, ey, S.zRear + 0.06);
      add(g, 'chrome');
      const inner = new CircleGeometry(0.046, hi ? 12 : 6);
      inner.rotateY(PI);
      inner.translate(x, ey, S.zRear - 0.03);
      add(inner, 'rubber');
      exhausts.push(new Vector3(x, ey, S.zRear - 0.08));
    }
  }

  // ---- wheels (track auto-fitted so the tyre face sits just proud of the body)
  const W = d.wheel;
  const wheelPos = wheelCenters(d, S);
  for (let wi = 0; wi < 4; wi++) {
    const p = wheelPos[wi];
    const side = Math.sign(p.x);
    for (const part of wheelParts(d, hi)) {
      const g = part.geom.clone();
      if (side < 0) g.rotateY(PI);
      add(g, part.mat, part.fixed ? -2 - wi : wi);
    }
    add(archGeometry(S, p, W.r + 0.055, side, hi), 'rubber');
    if (d.flares && hi) {
      const f = d.flares;
      const shell = new CylinderGeometry(W.r + 0.06 + f * 0.5, W.r + 0.06 + f * 0.5, W.w + 0.05, 20, 1, true, -0.3, PI + 0.6);
      shell.rotateZ(HALF);
      shell.translate(p.x + side * f * 0.35, p.y, p.z);
      add(shell, 'paint');
    }
  }

  const info = {
    exhausts,
    tailLights,
    headLights,
    halfW: Math.max(S.maxW, Math.abs(wheelPos[0].x) + W.w / 2) + (d.flares ?? 0) * 0.5,
    halfL: (S.zFront - S.zRear) / 2,
    height: S.roofY,
    wheelR: W.r,
  };
  return { parts, shape: S, info };
}

/** Wheel centres in build space; the track is widened if the body would hide the tyres. */
function wheelCenters(d: VehicleDesign, S: Shape): Vector3[] {
  const W = d.wheel;
  const tmp = new Vector3();
  const out: Vector3[] = [];
  for (const [z, sx] of [[W.front, 1], [W.front, -1], [W.rear, 1], [W.rear, -1]] as Array<[number, number]>) {
    const bodyX = S.bodyXAtY(S.uAtZ(z), W.r, tmp);
    const track = Math.max(W.track, bodyX - W.w / 2 + 0.03);
    out.push(new Vector3(sx * track, W.r, z));
  }
  return out;
}

/** Dark wheel-arch decal projected onto the body side around a wheel. */
function archGeometry(S: Shape, c: Vector3, radius: number, side: number, hi: boolean): BufferGeometry {
  const segA = hi ? 18 : 9;
  const segR = 3;
  const pos: number[] = [];
  const idx: number[] = [];
  const tmp = new Vector3();
  for (let i = 0; i <= segA; i++) {
    const th = -0.22 + ((PI + 0.44) * i) / segA;
    for (let j = 0; j <= segR; j++) {
      const rho = (radius * j) / segR;
      const z = c.z + rho * Math.cos(th);
      const u = S.uAtZ(z);
      // keep the decal on the flank: never above the shoulder where the body curves inwards
      const yMax = S.bodyYAtX(u, Math.abs(c.x) - 0.06, tmp) - 0.02;
      const y = Math.min(c.y + rho * Math.sin(th), yMax);
      const x = S.bodyXAtY(u, y, tmp);
      pos.push(side * (Math.abs(x) + 0.006), y, z);
    }
  }
  for (let i = 0; i < segA; i++) {
    for (let j = 0; j < segR; j++) {
      const a = i * (segR + 1) + j;
      const b = a + segR + 1;
      if (side > 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
      else idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Wheel parts centred at origin, axle along X, outer face towards +X. */
function wheelParts(d: VehicleDesign, hi: boolean): Array<{ geom: BufferGeometry; mat: MatKey; fixed?: boolean }> {
  const W = d.wheel;
  const r = W.r;
  const w = W.w;
  const out: Array<{ geom: BufferGeometry; mat: MatKey; fixed?: boolean }> = [];
  const rim = r * 0.68;
  // tyre: lathe of a rounded profile around Y, then rotate to X
  const b = 0.05;
  const prof = [
    new Vector2(rim * 0.98, -w / 2),
    new Vector2(r - b, -w / 2),
    new Vector2(r - b * 0.3, -w / 2 + b * 0.4),
    new Vector2(r, -w / 2 + b),
    new Vector2(r, w / 2 - b),
    new Vector2(r - b * 0.3, w / 2 - b * 0.4),
    new Vector2(r - b, w / 2),
    new Vector2(rim * 0.98, w / 2),
  ];
  const tyre = new LatheGeometry(prof, hi ? 28 : 12);
  tyre.rotateZ(-HALF);
  out.push({ geom: tyre, mat: 'rubber' });
  // rim barrel + face
  const barrel = new CylinderGeometry(rim, rim, w * 0.9, hi ? 24 : 10, 1, true);
  barrel.rotateZ(HALF);
  out.push({ geom: barrel, mat: 'trim' });
  const face = new CylinderGeometry(rim * 0.98, rim * 0.98, 0.02, hi ? 24 : 10);
  face.rotateZ(HALF);
  face.translate(w * 0.36, 0, 0);
  const style = W.rim;
  if (style === 'turbine' || style === 'steel' || !hi) {
    out.push({ geom: face, mat: 'rim' });
  } else {
    // dark backing behind spokes
    face.translate(-0.03, 0, 0);
    out.push({ geom: face, mat: 'trim' });
  }
  if (hi) {
    const spokes: BufferGeometry[] = [];
    const n = style === 'spoke5' ? 5 : style === 'multi' ? 10 : style === 'mesh' ? 14 : style === 'turbine' ? 12 : 0;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2;
      const thick = style === 'spoke5' ? 0.075 : style === 'mesh' ? 0.025 : 0.035;
      const sp = new BoxGeometry(0.035, rim * 0.92, thick);
      sp.translate(0, rim * 0.48, 0);
      if (style === 'mesh') sp.rotateX(i % 2 ? 0.5 : -0.5);
      if (style === 'turbine') sp.rotateY(0.6);
      sp.rotateX(a);
      sp.translate(w * 0.4, 0, 0);
      spokes.push(sp);
    }
    if (spokes.length) out.push({ geom: merge(spokes.map((g) => paint(g, '#ffffff'))), mat: 'rim' });
    const hub = new CylinderGeometry(rim * 0.2, rim * 0.24, 0.06, 12);
    hub.rotateZ(HALF);
    hub.translate(w * 0.42, 0, 0);
    out.push({ geom: hub, mat: style === 'steel' ? 'chrome' : 'rim' });
    // brake disc + caliper (caliper does not spin)
    const disc = new CylinderGeometry(rim * 0.8, rim * 0.8, 0.03, 20);
    disc.rotateZ(HALF);
    disc.translate(w * 0.15, 0, 0);
    out.push({ geom: disc, mat: 'chrome' });
    if (W.caliper) {
      const cal = new BoxGeometry(0.07, rim * 0.5, rim * 0.34);
      cal.translate(w * 0.25, rim * 0.5, -rim * 0.32);
      out.push({ geom: cal, mat: 'caliper', fixed: true });
    }
  }
  return out;
}

function makeMaterial(key: MatKey, d: VehicleDesign, physical: boolean): Material {
  let m: Material;
  switch (key) {
    case 'paint':
    case 'accent':
    case 'roof': {
      const color = key === 'paint' ? d.paint : key === 'accent' ? d.accent : d.roof ?? d.paint;
      const params = {
        color: new Color(color),
        metalness: key === 'paint' ? d.metalness ?? 0.55 : 0.45,
        roughness: key === 'paint' ? d.roughness ?? 0.3 : 0.35,
      };
      m = physical
        ? new MeshPhysicalMaterial({ ...params, clearcoat: 1, clearcoatRoughness: 0.07 })
        : new MeshStandardMaterial(params);
      if (key === 'accent') {
        m.polygonOffset = true;
        m.polygonOffsetFactor = -1;
        m.polygonOffsetUnits = -2;
      }
      break;
    }
    case 'glass':
      m = new MeshStandardMaterial({ color: new Color(d.glass ?? '#0c1119'), metalness: 0.9, roughness: 0.06 });
      break;
    case 'trim':
      m = new MeshStandardMaterial({ color: new Color('#0e0f12'), metalness: 0.3, roughness: 0.5 });
      break;
    case 'chrome':
      m = new MeshStandardMaterial({ color: new Color('#e6e8ec'), metalness: 1, roughness: 0.14 });
      break;
    case 'rubber':
      m = new MeshStandardMaterial({ color: new Color('#121214'), metalness: 0, roughness: 0.92, side: DoubleSide });
      break;
    case 'rim':
      m = new MeshStandardMaterial({ color: new Color(d.wheel.rimColor), metalness: 0.85, roughness: 0.24 });
      break;
    case 'caliper':
      m = new MeshStandardMaterial({ color: new Color(d.wheel.caliper ?? '#333'), metalness: 0.3, roughness: 0.4 });
      break;
    case 'head':
      m = new MeshBasicMaterial({ color: new Color(2.4, 2.45, 2.7) });
      break;
    case 'tail':
      m = new MeshBasicMaterial({ color: new Color(1.7, 0.02, 0.05) });
      break;
    case 'plate':
      m = new MeshLambertMaterial({ color: new Color('#f2f2ea'), side: DoubleSide });
      break;
  }
  return patchMaterial(m, undefined, 'car-' + key + (physical ? '-p' : ''));
}

let shadowTex: ReturnType<typeof blobShadowTexture> | null = null;

/** Build a full-detail, animatable car (player / garage / rivals). Front faces -Z. */
export function buildCar(d: VehicleDesign, opts: BuildOptions): CarModel {
  const { parts, info, shape } = buildParts(d, opts);
  const materials: Partial<Record<MatKey, Material>> = {};
  const mat = (k: MatKey): Material => (materials[k] ??= makeMaterial(k, d, opts.physical));

  const root = new Group();
  const chassis = new Group();
  const bodyInner = new Group();
  bodyInner.rotation.y = PI;
  chassis.add(bodyInner);
  root.add(chassis);
  const wheelInner = new Group();
  wheelInner.rotation.y = PI;
  root.add(wheelInner);

  // merge body parts per material to keep draw calls low
  const byMat = new Map<MatKey, BufferGeometry[]>();
  for (const p of parts) {
    if (p.wheel !== -1) continue;
    const list = byMat.get(p.mat) ?? [];
    list.push(p.geom);
    byMat.set(p.mat, list);
  }
  for (const [k, list] of byMat) {
    const mesh = new Mesh(merge(list), mat(k));
    mesh.castShadow = true;
    bodyInner.add(mesh);
  }

  const centers = wheelCenters(d, shape);
  const wheels: WheelRef[] = [];
  for (let wi = 0; wi < 4; wi++) {
    const pivot = new Group();
    pivot.position.copy(centers[wi]);
    const spin = new Group();
    pivot.add(spin);
    wheelInner.add(pivot);
    const spinBy = new Map<MatKey, BufferGeometry[]>();
    const fixedBy = new Map<MatKey, BufferGeometry[]>();
    for (const p of parts) {
      if (p.wheel === wi) (spinBy.get(p.mat) ?? spinBy.set(p.mat, []).get(p.mat)!).push(p.geom);
      else if (p.wheel === -2 - wi) (fixedBy.get(p.mat) ?? fixedBy.set(p.mat, []).get(p.mat)!).push(p.geom);
    }
    for (const [k, list] of spinBy) {
      const m = new Mesh(merge(list), mat(k));
      m.castShadow = true;
      spin.add(m);
    }
    for (const [k, list] of fixedBy) pivot.add(new Mesh(merge(list), mat(k)));
    wheels.push({ pivot, spin, front: wi < 2 });
  }

  // contact shadow
  shadowTex ??= blobShadowTexture();
  const sg = new PlaneGeometry(info.halfW * 2 + 0.55, info.halfL * 2 + 0.7);
  sg.rotateX(-HALF);
  const shadow = new Mesh(
    sg,
    new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  shadow.position.y = 0.02;
  shadow.renderOrder = 1;
  root.add(shadow);

  const flip = (v: Vector3): Vector3 => v.set(-v.x, v.y, -v.z);
  info.exhausts.forEach(flip);
  info.tailLights.forEach(flip);
  info.headLights.forEach(flip);
  return { root, chassis, wheels, materials, shadow, ...info };
}

export interface MergedVehicle {
  paint: BufferGeometry;
  dark: BufferGeometry;
  lights: BufferGeometry;
  halfW: number;
  halfL: number;
  height: number;
  tailLights: Vector3[];
  headLights: Vector3[];
}

/**
 * Build a low-detail vehicle merged into 3 geometries (paint / dark details / lights),
 * front facing -Z, for instanced traffic rendering.
 */
export function buildMergedVehicle(d: VehicleDesign, extras: { taxi?: boolean; box?: { len: number; h: number } } = {}): MergedVehicle {
  const { parts, info, shape } = buildParts(d, { detail: 'low', physical: false });
  const paintList: BufferGeometry[] = [];
  const darkList: BufferGeometry[] = [];
  const lightList: BufferGeometry[] = [];
  const darkColor: Partial<Record<MatKey, string>> = {
    glass: '#141c26',
    trim: '#16171a',
    chrome: '#9a9ea6',
    rubber: '#111113',
    rim: '#8d9198',
    caliper: '#333333',
    plate: '#d8d8d0',
    accent: '#222222',
  };
  const centers = wheelCenters(d, shape);
  for (const p of parts) {
    const g = p.geom.clone();
    if (p.wheel >= 0) g.translate(centers[p.wheel].x, centers[p.wheel].y, centers[p.wheel].z);
    else if (p.wheel <= -2) {
      const c = centers[-2 - p.wheel];
      g.translate(c.x, c.y, c.z);
    }
    if (p.mat === 'paint' || p.mat === 'roof') paintList.push(paint(g, '#ffffff'));
    else if (p.mat === 'head') lightList.push(paint(g, '#fff4dd'));
    else if (p.mat === 'tail') lightList.push(paint(g, '#ff1020'));
    else darkList.push(paint(g, darkColor[p.mat] ?? '#222222'));
  }
  if (extras.taxi) {
    const g = new BoxGeometry(0.62, 0.17, 0.26);
    g.translate(0, shape.roofY + 0.06, -0.45);
    lightList.push(paint(g, '#ffcf2e'));
  }
  if (extras.box) {
    // cargo box behind the cab
    const b = extras.box;
    const g = new BoxGeometry(2.45, b.h, b.len);
    g.translate(0, 0.62 + b.h / 2, d.body[d.body.length - 1].z - 0.1 - b.len / 2);
    paintList.push(paint(g, '#ffffff'));
    const strip = new BoxGeometry(2.47, 0.2, b.len + 0.02);
    strip.translate(0, 0.72, d.body[d.body.length - 1].z - 0.1 - b.len / 2);
    darkList.push(paint(strip, '#2a2a2e'));
    const z = d.body[d.body.length - 1].z - 0.1 - b.len;
    for (const sx of [-1, 1]) {
      const tl = new BoxGeometry(0.3, 0.18, 0.04);
      tl.translate(sx * 1.0, 1.0, z - 0.02);
      lightList.push(paint(tl, '#ff1020'));
    }
    // rear axle
    for (const sx of [-1, 1]) {
      for (const dz of [0, -1.1]) {
        const t = new CylinderGeometry(0.5, 0.5, 0.32, 10);
        t.rotateZ(HALF);
        t.translate(sx * 0.95, 0.5, z + 1.6 + dz);
        darkList.push(paint(t, '#111113'));
      }
    }
    info.halfL = (d.body[0].z - z) / 2;
    info.tailLights = [new Vector3(-1.0, 1.0, z), new Vector3(1.0, 1.0, z)];
    info.height = Math.max(info.height, 0.62 + b.h);
  }
  const fin = (list: BufferGeometry[]): BufferGeometry => {
    const g = merge(list);
    g.rotateY(PI);
    return g;
  };
  // centre the vehicle lengthwise around its middle
  const paintG = fin(paintList);
  const darkG = fin(darkList);
  const lightG = fin(lightList);
  const zFront = -d.body[0].z;
  const center = zFront + info.halfL;
  for (const g of [paintG, darkG, lightG]) g.translate(0, 0, -center);
  const flip = (v: Vector3): Vector3 => v.set(-v.x, v.y, -v.z - center);
  info.tailLights.forEach(flip);
  info.headLights.forEach(flip);
  return { paint: paintG, dark: darkG, lights: lightG, halfW: info.halfW, halfL: info.halfL, height: info.height, tailLights: info.tailLights, headLights: info.headLights };
}
