import {
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { Rng, approach, clamp, smoothstep } from '../core/math';
import { GlowPoints } from '../fx/Glows';
import { buildCar, buildMergedVehicle, type CarModel, type MergedVehicle } from '../vehicles/CarBuilder';
import { CAR_DESIGNS, TRAFFIC_DESIGNS } from '../vehicles/designs';
import { patchMaterial } from '../world/fog';
import { Frame, LANES, ROAD_HALF, Track, laneX } from '../world/Track';

const ZERO = new Matrix4().makeScale(0, 0, 0);

interface KindDef {
  id: string;
  merged: MergedVehicle;
  weight: number;
  cap: number;
  speedMul: number;
  colors: Color[];
  meshes: InstancedMesh[];
  used: number;
}

export class TrafficCar {
  active = false;
  kind = 0;
  slot = 0;
  s = 0;
  x = 0;
  lane = 0;
  fromX = 0;
  targetLane = 0;
  laneT = 1;
  v = 20;
  desiredV = 20;
  color = new Color();
  blink = 0;
  blinkTimer = 0;
  changeCooldown = 0;
  knocked = false;
  spin = 0;
  spinV = 0;
  vx = 0;
  ghost = 0;
  ahead = true;
  halfW = 1;
  halfL = 2.3;
  rival = false;
  braking = false;
  yaw = 0;
  /** seconds left of yielding (slowing down) to break up a 4-abreast wall */
  yieldT = 0;
}

/** Something on the road that traffic must respect but does not own (AI racers). */
export interface Obstacle {
  s: number;
  x: number;
  v: number;
  halfL: number;
}

export interface TrafficParams {
  count: number;
  minV: number;
  maxV: number;
  laneChange: number;
  heavyBias: number;
}

export interface PassEvent {
  car: TrafficCar;
  nearMiss: boolean;
  gap: number;
}

const PALETTE = ['#e9e9e9', '#c9ccd1', '#8a8f96', '#2b2d31', '#111214', '#7d1f22', '#1f3b73', '#2f5d3a', '#c7a46b', '#6f8fb5', '#b33a3a', '#f4f4f4', '#5a2d6e', '#d9822b', '#3e6e8c'].map((c) => new Color(c));

/** Civilian traffic + one rival racer, simulated in track space. */
export class Traffic {
  readonly group = new Group();
  readonly cars: TrafficCar[] = [];
  readonly glows: GlowPoints;
  private kinds: KindDef[] = [];
  private totalWeight = 0;
  private rng = new Rng(9);
  private frame = new Frame();
  private m = new Matrix4();
  private q = new Quaternion();
  private e = new Euler(0, 0, 0, 'YXZ');
  private p = new Vector3();
  private one = new Vector3(1, 1, 1);
  private tmp = new Vector3();
  private time = 0;
  rival: TrafficCar | null = null;
  /** extra road users (AI racers) that traffic yields to and won't cut up */
  obstacles: Obstacle[] = [];
  private rivalModels: CarModel[] = [];
  private rivalModel: CarModel | null = null;
  readonly passEvents: PassEvent[] = [];
  private brakeFlash = 0;
  private wallCheck = 0;

  constructor(private track: Track, cap: number) {
    const paintMat = patchMaterial(new MeshStandardMaterial({ roughness: 0.32, metalness: 0.5 }), undefined, 'traffic-paint');
    const darkMat = patchMaterial(new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.55 }), undefined, 'traffic-dark');
    const lightMat = patchMaterial(new MeshBasicMaterial({ vertexColors: true, color: new Color(1.6, 1.6, 1.6) }), undefined, 'traffic-light');
    const defs: Array<[string, MergedVehicle, number, number, number, Color[]]> = [
      ['sedan', buildMergedVehicle(TRAFFIC_DESIGNS.sedan), 30, 12, 1, PALETTE],
      ['hatch', buildMergedVehicle(TRAFFIC_DESIGNS.hatch), 22, 10, 1, PALETTE],
      ['suv', buildMergedVehicle(TRAFFIC_DESIGNS.suv), 18, 9, 0.97, PALETTE],
      ['taxi', buildMergedVehicle(TRAFFIC_DESIGNS.sedan, { taxi: true }), 8, 5, 1.02, [new Color('#f5c116')]],
      ['van', buildMergedVehicle(TRAFFIC_DESIGNS.van), 10, 6, 0.92, PALETTE.slice(0, 6)],
      ['truck', buildMergedVehicle(TRAFFIC_DESIGNS.truck, { box: { len: 6, h: 2.9 } }), 8, 5, 0.85, [new Color('#f2f2f2'), new Color('#d8392b'), new Color('#2a6bb0'), new Color('#e8b21a')]],
    ];
    const scale = cap / 26;
    for (const [id, merged, weight, kcap, speedMul, colors] of defs) {
      const c = Math.max(3, Math.round(kcap * scale));
      const meshes = [merged.paint, merged.dark, merged.lights].map((g, i) => {
        const im = new InstancedMesh(g, i === 0 ? paintMat : i === 1 ? darkMat : lightMat, c);
        im.instanceMatrix.setUsage(DynamicDrawUsage);
        im.frustumCulled = false;
        im.castShadow = i < 2;
        for (let k = 0; k < c; k++) im.setMatrixAt(k, ZERO);
        if (i === 0) {
          for (let k = 0; k < c; k++) im.setColorAt(k, colors[0]);
        }
        this.group.add(im);
        return im;
      });
      this.kinds.push({ id, merged, weight, cap: c, speedMul, colors, meshes, used: 0 });
      this.totalWeight += weight;
      for (let k = 0; k < c; k++) {
        const car = new TrafficCar();
        car.kind = this.kinds.length - 1;
        car.slot = k;
        car.halfW = merged.halfW;
        car.halfL = merged.halfL;
        this.cars.push(car);
      }
    }
    this.glows = new GlowPoints(this.cars.length * 4 + 16);
    this.group.add(this.glows.points);
  }

  /** Lazily build rival car models (full detail) – call once after loading. */
  prepareRivals(physical: boolean): void {
    if (this.rivalModels.length) return;
    const looks: Array<[string, string, string]> = [
      ['spectre', '#ff2fb4', '#111111'],
      ['kaze', '#22d3ff', '#111111'],
      ['phantom', '#f7f7f7', '#ff2fb4'],
    ];
    for (const [id, paint, accent] of looks) {
      const model = buildCar(CAR_DESIGNS[id], { detail: 'high', physical });
      (model.materials.paint as MeshStandardMaterial | undefined)?.color.set(paint);
      (model.materials.accent as MeshStandardMaterial | undefined)?.color.set(accent);
      model.root.visible = false;
      this.group.add(model.root);
      this.rivalModels.push(model);
    }
  }

  reset(seed: number): void {
    this.rng.seed(seed);
    for (const c of this.cars) c.active = false;
    this.rival = null;
    for (const m of this.rivalModels) m.root.visible = false;
    this.rivalModel = null;
    this.passEvents.length = 0;
  }

  get activeCount(): number {
    let n = 0;
    for (const c of this.cars) if (c.active && !c.rival) n++;
    return n;
  }

  private pickKind(heavyBias: number): number {
    let r = this.rng.next() * (this.totalWeight + heavyBias * 14);
    for (let i = 0; i < this.kinds.length; i++) {
      const k = this.kinds[i];
      const w = k.weight + (k.id === 'truck' || k.id === 'van' ? heavyBias * 7 : 0);
      if (r < w) return i;
      r -= w;
    }
    return 0;
  }

  private freeCarOfKind(kind: number): TrafficCar | null {
    for (const c of this.cars) if (!c.active && c.kind === kind && !c.rival) return c;
    return null;
  }

  /** Is the lane free of cars within [s-behind, s+ahead]? */
  laneFree(lane: number, s: number, behind: number, ahead: number, except: TrafficCar | null = null): boolean {
    const lx = laneX(lane);
    for (const c of this.cars) {
      if (!c.active || c === except) continue;
      if (Math.abs(c.x - lx) > 2.6 && Math.abs(laneX(c.targetLane) - lx) > 0.5) continue;
      if (c.s > s - behind - c.halfL && c.s < s + ahead + c.halfL) return false;
    }
    for (const o of this.obstacles) {
      if (Math.abs(o.x - lx) > 2.6) continue;
      if (o.s > s - behind - o.halfL && o.s < s + ahead + o.halfL) return false;
    }
    return true;
  }

  /** Bit mask of lanes occupied (current or target lane) by cars within `window` of s. */
  private laneMask(s: number, window: number, except: TrafficCar | null): number {
    let mask = 0;
    for (const c of this.cars) {
      if (!c.active || c === except) continue;
      if (Math.abs(c.s - s) > window + c.halfL) continue;
      mask |= (1 << c.lane) | (1 << c.targetLane);
    }
    return mask;
  }

  /** Number of distinct lanes blocked around distance s. */
  private lanesBlocked(s: number, window: number): number {
    let mask = 0;
    for (const c of this.cars) {
      if (!c.active) continue;
      if (Math.abs(c.s - s) > window) continue;
      mask |= 1 << c.lane;
      mask |= 1 << c.targetLane;
    }
    let n = 0;
    for (let i = 0; i < LANES; i++) if (mask & (1 << i)) n++;
    return n;
  }

  private init(car: TrafficCar, s: number, lane: number, v: number): void {
    const k = this.kinds[car.kind];
    car.active = true;
    car.rival = false;
    car.s = s;
    car.lane = car.targetLane = lane;
    car.x = car.fromX = laneX(lane);
    car.laneT = 1;
    car.desiredV = v;
    car.v = v;
    car.color.copy(this.rng.pick(k.colors));
    car.blink = 0;
    car.blinkTimer = 0;
    car.changeCooldown = this.rng.range(2, 6);
    car.knocked = false;
    car.spin = 0;
    car.spinV = 0;
    car.vx = 0;
    car.ghost = 0;
    car.ahead = true;
    car.yaw = 0;
    car.braking = false;
    car.yieldT = 0;
  }

  /** Spawn a car in a given lane (menu ambience); no lane changes. */
  spawnInLane(s: number, lane: number, v: number): boolean {
    if (!this.laneFree(lane, s, 30, 30)) return false;
    const car = this.freeCarOfKind(this.pickKind(0)) ?? this.freeCarOfKind(0);
    if (!car) return false;
    this.init(car, s, lane, v);
    car.changeCooldown = 1e9;
    return true;
  }

  /** Try to spawn one car around distance `s`. */
  spawnAt(s: number, p: TrafficParams, playerX: number | null): boolean {
    const kind = this.pickKind(p.heavyBias);
    const car = this.freeCarOfKind(kind) ?? this.freeCarOfKind(0) ?? this.freeCarOfKind(1);
    if (!car) return false;
    const k = this.kinds[car.kind];
    for (let attempt = 0; attempt < 4; attempt++) {
      const lane = this.rng.int(0, LANES - 1);
      if (playerX !== null && Math.abs(laneX(lane) - playerX) < 2 && s < 140) continue;
      if (!this.laneFree(lane, s, 28, 28)) continue;
      if (this.lanesBlocked(s, 26) >= LANES - 1) return false;
      this.init(car, s, lane, this.rng.range(p.minV, p.maxV) * k.speedMul);
      return true;
    }
    return false;
  }

  /** Populate the road ahead at the start of a run. */
  populate(playerS: number, playerX: number, p: TrafficParams, from = 80, to = 560): void {
    const n = p.count;
    for (let i = 0; i < n * 3 && this.activeCount < n; i++) {
      const s = playerS + from + this.rng.next() * (to - from);
      this.spawnAt(s, p, playerX);
    }
  }

  spawnRival(playerS: number, playerV: number, vmax: number): void {
    if (this.rival || !this.rivalModels.length) return;
    const car = this.cars.find((c) => !c.active);
    if (!car) return;
    const lane = this.rng.int(0, LANES - 1);
    car.active = true;
    car.rival = true;
    car.s = playerS + 260;
    car.lane = car.targetLane = lane;
    car.x = car.fromX = laneX(lane);
    car.laneT = 1;
    car.desiredV = Math.max(playerV * 0.92, vmax * 0.8);
    car.v = car.desiredV;
    car.knocked = false;
    car.ghost = 0;
    car.ahead = true;
    car.spin = car.spinV = car.vx = 0;
    car.changeCooldown = 0.5;
    this.rivalModel = this.rng.pick(this.rivalModels);
    this.rivalModel.root.visible = true;
    car.halfW = this.rivalModel.halfW;
    car.halfL = this.rivalModel.halfL;
    this.rival = car;
  }

  private release(c: TrafficCar): void {
    c.active = false;
    if (c.rival) {
      c.rival = false;
      const k = this.kinds[c.kind];
      c.halfW = k.merged.halfW;
      c.halfL = k.merged.halfL;
      if (this.rivalModel) this.rivalModel.root.visible = false;
      this.rival = null;
      this.rivalModel = null;
    }
  }

  /** Leader (closest car ahead in the same lane band) gap and speed. */
  private leader(c: TrafficCar, playerS: number, playerX: number, playerV: number): { gap: number; v: number } {
    let gap = Infinity;
    let v = 0;
    for (const o of this.cars) {
      if (!o.active || o === c || o.knocked) continue;
      if (Math.abs(o.x - c.x) > 2.4) continue;
      const d = o.s - o.halfL - (c.s + c.halfL);
      if (d > -1 && d < gap) {
        gap = d;
        v = o.v;
      }
    }
    for (const o of this.obstacles) {
      if (Math.abs(o.x - c.x) > 2.2) continue;
      const d = o.s - o.halfL - (c.s + c.halfL);
      if (d > -1 && d < gap) {
        gap = d;
        v = o.v;
      }
    }
    if (Math.abs(playerX - c.x) < 2.2) {
      const d = playerS - 2.3 - (c.s + c.halfL);
      if (d > -1 && d < gap) {
        gap = d;
        v = playerV;
      }
    }
    return { gap, v };
  }

  update(dt: number, playerS: number, playerX: number, playerV: number, playerHalfW: number, p: TrafficParams, spawning: boolean): void {
    this.time += dt;
    this.passEvents.length = 0;
    for (const c of this.cars) {
      if (!c.active) continue;
      if (c.ghost > 0) c.ghost -= dt;
      if (c.knocked) {
        c.v = Math.max(0, c.v - 7 * dt);
        c.s += c.v * dt;
        c.x += c.vx * dt;
        c.vx *= Math.exp(-1.6 * dt);
        c.spin += c.spinV * dt;
        c.spinV *= Math.exp(-1.1 * dt);
        const lim = ROAD_HALF - c.halfW * 0.8;
        if (Math.abs(c.x) > lim) {
          c.x = Math.sign(c.x) * lim;
          c.vx *= -0.3;
        }
      } else {
        const lead = this.leader(c, playerS, playerX, playerV);
        let target = c.desiredV;
        if (c.yieldT > 0) {
          c.yieldT -= dt;
          target *= 0.72;
        }
        const safe = c.v * (c.rival ? 0.55 : 1.05) + 9;
        c.braking = false;
        if (lead.gap < safe) {
          target = Math.min(target, lead.v - (safe - lead.gap) * 0.25);
          if (lead.gap < safe * 0.6) c.braking = true;
        }
        c.v = approach(c.v, Math.max(0, target), (target < c.v ? 9 : 3.5) * dt);

        // lane changes (signalled with blinkers first, except the rival)
        c.changeCooldown -= dt;
        if (c.blinkTimer > 0) {
          c.blinkTimer -= dt;
          if (c.blinkTimer <= 0) {
            const lane = c.lane + c.blink;
            const playerClose = Math.abs(playerS - c.s) < 9 && Math.abs(laneX(lane) - playerX) < 2.4;
            const wall = popcount(this.laneMask(c.s, 12, c) | (1 << c.lane) | (1 << lane)) >= LANES;
            if (lane >= 0 && lane < LANES && this.laneFree(lane, c.s, 14, 22, c) && !playerClose && !wall) {
              c.fromX = c.x;
              c.targetLane = lane;
              c.laneT = 0;
            } else {
              c.blink = 0;
            }
          }
        } else if (c.laneT >= 1 && c.changeCooldown <= 0) {
          const blocked = lead.gap < safe * 1.6 && lead.v < c.desiredV - 2;
          if (blocked || this.rng.chance(p.laneChange * dt * 8)) {
            const dir = this.rng.sign();
            const lane = c.lane + dir;
            const alt = c.lane - dir;
            const others = this.laneMask(c.s, 12, c) | (1 << c.lane);
            const ok = (l: number): boolean => l >= 0 && l < LANES && this.laneFree(l, c.s, 14, 26, c) && popcount(others | (1 << l)) < LANES;
            const pick = ok(lane) ? lane : ok(alt) ? alt : -1;
            if (pick >= 0) {
              c.blink = pick - c.lane;
              c.blinkTimer = c.rival ? 0.01 : 1.0;
            }
            c.changeCooldown = c.rival ? this.rng.range(0.6, 1.4) : this.rng.range(4, 9);
          }
        }
        if (c.laneT < 1) {
          c.laneT = Math.min(1, c.laneT + dt / (c.rival ? 0.9 : 1.7));
          const prevX = c.x;
          c.x = c.fromX + (laneX(c.targetLane) - c.fromX) * smoothstep(0, 1, c.laneT);
          c.yaw = Math.atan2(c.x - prevX, Math.max(c.v * dt, 1e-3)) * 0.9;
          if (c.laneT >= 1) {
            c.lane = c.targetLane;
            c.blink = 0;
            c.yaw = 0;
          }
        } else {
          c.yaw *= Math.exp(-6 * dt);
        }
        c.s += c.v * dt;
      }

      // pass detection (player overtakes car)
      const rel = c.s - playerS;
      if (c.ahead && rel < 0 && !c.knocked) {
        const gap = Math.abs(c.x - playerX) - c.halfW - playerHalfW;
        this.passEvents.push({ car: c, nearMiss: gap < 0.85 && playerV > 30, gap });
      }
      c.ahead = rel > 0;

      if (rel < -110 || rel > 950) this.release(c);
    }

    // break up 4-abreast walls: the rearmost car of such a cluster backs off
    this.wallCheck -= dt;
    if (this.wallCheck <= 0) {
      this.wallCheck = 0.2;
      for (const c of this.cars) {
        if (!c.active || c.knocked || c.rival) continue;
        if (popcount(this.laneMask(c.s, 9, null)) < LANES) continue;
        let rear: TrafficCar | null = null;
        for (const o of this.cars) {
          if (!o.active || o.knocked || o.rival || Math.abs(o.s - c.s) > 9 + o.halfL) continue;
          if (!rear || o.s < rear.s) rear = o;
        }
        if (rear && rear.yieldT <= 0) rear.yieldT = 3;
      }
    }

    if (spawning) {
      let guard = 0;
      while (this.activeCount < p.count && guard++ < 3) {
        if (!this.spawnAt(playerS + this.rng.range(470, 600), p, null)) break;
      }
    }
  }

  /** First solid car overlapping the player's box, if any. */
  collide(s: number, x: number, halfW: number, halfL: number): TrafficCar | null {
    for (const c of this.cars) {
      if (!c.active || c.ghost > 0) continue;
      if (Math.abs(c.s - s) < c.halfL + halfL - 0.15 && Math.abs(c.x - x) < c.halfW + halfW - 0.08) return c;
    }
    return null;
  }

  /** Throw a car aside after an impact. */
  knock(c: TrafficCar, push: number, lateral: number): void {
    c.knocked = true;
    c.ghost = 0.6;
    c.v = Math.max(c.v, c.v + push);
    c.vx = lateral;
    c.spinV = (this.rng.range(1.2, 2.8) * (lateral >= 0 ? 1 : -1) * Math.min(1, Math.abs(push) / 10 + 0.4));
    c.blink = 0;
  }

  /** Write instance matrices, the rival model transform and light glows. */
  render(dt: number): void {
    this.brakeFlash += dt;
    for (const k of this.kinds) k.used = 0;
    const F = this.frame;
    let g = 0;
    const glows = this.glows;
    const blinkOn = Math.sin(this.time * 9) > 0;
    for (const c of this.cars) {
      const k = this.kinds[c.kind];
      if (!c.active) continue;
      this.track.frameAt(c.s, F);
      const yaw = F.yaw + c.yaw + c.spin;
      this.p.set(F.x + F.rx * c.x, F.y, F.z + F.rz * c.x);
      this.e.set(Math.atan(F.slope), -yaw, 0);
      this.q.setFromEuler(this.e);
      this.m.compose(this.p, this.q, this.one);
      let tails = k.merged.tailLights;
      if (c.rival && this.rivalModel) {
        const root = this.rivalModel.root;
        root.position.copy(this.p);
        root.quaternion.copy(this.q);
        for (const w of this.rivalModel.wheels) {
          w.spin.rotation.x += (c.v * dt) / this.rivalModel.wheelR;
        }
        tails = this.rivalModel.tailLights;
        // magenta marker above the rival
        this.tmp.set(0, this.rivalModel.height + 1.1 + Math.sin(this.time * 4) * 0.12, 0).applyMatrix4(this.m);
        glows.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, 1.6, 0.25, 1.4, 1.6);
      } else {
        const i = k.used++;
        k.meshes[0].setMatrixAt(i, this.m);
        k.meshes[1].setMatrixAt(i, this.m);
        k.meshes[2].setMatrixAt(i, this.m);
        k.meshes[0].setColorAt(i, c.color);
      }
      // tail lights
      const bright = c.braking || c.knocked ? 2.4 : 1.0;
      for (let t = 0; t < tails.length && t < 2; t++) {
        const tl = tails[tails.length > 2 ? (t === 0 ? 0 : tails.length - 1) : t];
        this.tmp.copy(tl).applyMatrix4(this.m);
        glows.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, 1.0 * bright, 0.04, 0.05, c.braking ? 1.0 : 0.75);
      }
      if (c.blink !== 0 && blinkOn && !c.knocked) {
        const side = c.blink;
        this.tmp.set(side * (c.halfW - 0.1), 0.8, c.halfL - 0.05).applyMatrix4(this.m);
        glows.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, 1.6, 0.75, 0.05, 0.9);
      }
    }
    // draw only the instances in use and upload only that part of the buffers
    for (const k of this.kinds) {
      for (const m of k.meshes) {
        m.count = k.used;
        m.visible = k.used > 0;
        if (k.used > 0) {
          m.instanceMatrix.clearUpdateRanges();
          m.instanceMatrix.addUpdateRange(0, k.used * 16);
          m.instanceMatrix.needsUpdate = true;
        }
      }
      const ic = k.meshes[0].instanceColor;
      if (ic && k.used > 0) {
        ic.clearUpdateRanges();
        ic.addUpdateRange(0, k.used * 3);
        ic.needsUpdate = true;
      }
    }
    glows.setDrawCount(g);
    glows.commit(0, Math.max(1, g));
  }

  dispose(): void {
    // geometries are shared for the lifetime of the app; nothing to do
  }

  /** Used by HUD: distance to the rival (positive = ahead). */
  rivalGap(playerS: number): number | null {
    return this.rival ? this.rival.s - playerS : null;
  }
}

const popcount = (m: number): number => {
  let n = 0;
  for (let i = 0; i < LANES; i++) if (m & (1 << i)) n++;
  return n;
};

export const clampLane = (l: number): number => clamp(l, 0, LANES - 1);
