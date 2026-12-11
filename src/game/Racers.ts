import { Euler, Group, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { Rng, approach, clamp, damp } from '../core/math';
import { GlowPoints } from '../fx/Glows';
import { buildCar, type CarModel } from '../vehicles/CarBuilder';
import { CAR_DESIGNS } from '../vehicles/designs';
import { Frame, LANES, LANE_WIDTH, ROAD_HALF, Track, laneX } from '../world/Track';
import type { Obstacle, TrafficCar } from './Traffic';

/** Fictional rival drivers. Colours double as their HUD / marker colours. */
/**
 * Driving styles:
 * - aggressive: blocks the player, bumps, burns nitro early
 * - tactician: lives in the slipstream, slingshots past, saves nitro for the line
 * - steady: clean lines, rarely makes a mistake
 */
export type RacerStyle = 'aggressive' | 'tactician' | 'steady';

export const RACER_PROFILES = [
  { name: 'BLAZE', design: 'spectre', paint: '#ff6a1a', accent: '#151515', skill: 1.0, style: 'aggressive' },
  { name: 'NOVA', design: 'volt', paint: '#2fd6ff', accent: '#f4f4f4', skill: 0.985, style: 'tactician' },
  { name: 'RONIN', design: 'phantom', paint: '#b46bff', accent: '#151515', skill: 0.975, style: 'steady' },
  { name: 'VIPER', design: 'raider', paint: '#7cff4f', accent: '#151515', skill: 0.965, style: 'aggressive' },
  { name: 'KITE', design: 'kaze', paint: '#ffd21f', accent: '#202020', skill: 0.955, style: 'tactician' },
  { name: 'MAKO', design: 'apex', paint: '#2f6bff', accent: '#f4f4f4', skill: 0.99, style: 'steady' },
  { name: 'JUNO', design: 'stallion', paint: '#ff3b6b', accent: '#f0e0b0', skill: 0.945, style: 'aggressive' },
] as const satisfies ReadonlyArray<{ name: string; design: string; paint: string; accent: string; skill: number; style: RacerStyle }>;

/** Difficulty presets for the AI field. */
export const AI_LEVELS = {
  easy: { pace: 0.95, mistakes: 1.7, block: 0.4, coins: 0.8 },
  normal: { pace: 1, mistakes: 1, block: 1, coins: 1 },
  hard: { pace: 1.035, mistakes: 0.45, block: 1.5, coins: 1.35 },
} as const;
export type AiLevel = keyof typeof AI_LEVELS;

export const PLAYER_NAME = 'YOU';
export const POLICE_COLOR = '#3b82ff';
const POLICE_DESIGNS = ['titan', 'stallion', 'spectre'] as const;
export const PLAYER_COLOR = '#ff2fb4';

export class Racer implements Obstacle {
  s = 0;
  x = 0;
  v = 0;
  vx = 0;
  lane = 0;
  targetLane = 0;
  heading = 0;
  halfW = 1;
  halfL = 2.3;
  /** personal top speed (m/s) */
  vmax = 70;
  accel = 12;
  nitro = 1;
  nitroT = 0;
  draft = 0;
  changeCd = 0;
  reaction = 0;
  finished = false;
  finishT = 0;
  /** knocked out (Knockout mode): pulls over and stops racing */
  out = false;
  braking = false;
  /** a brief mistake (lift, twitch): seconds remaining */
  wobbleT = 0;
  /** cooldown before the racer may block again */
  blockCd = 0;
  /** speed bonus after pulling out of a slipstream */
  slingT = 0;
  /** police unit (Pursuit mode): chases and boxes in the player */
  cop = false;
  /** police: cooldown before the next ram / box-in move */
  ramCd = 0;
  readonly colorRgb: [number, number, number];

  constructor(
    readonly index: number,
    readonly name: string,
    readonly color: string,
    readonly skill: number,
    readonly model: CarModel,
    readonly style: RacerStyle = 'steady',
  ) {
    this.halfW = model.halfW;
    this.halfL = model.halfL;
    const n = parseInt(color.slice(1), 16);
    this.colorRgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
}

export interface RacerContext {
  traffic: readonly TrafficCar[];
  playerS: number;
  playerX: number;
  playerV: number;
  /** player's car top speed: the field is tuned around it so every car can win */
  playerVmax: number;
  /** false during the countdown: everyone holds on the line */
  go: boolean;
  /** finish distance (race) or Infinity */
  finishS: number;
  /** 0..1, how hard the field pushes */
  difficulty: number;
  /** base pace of the field relative to the player's car (1 = same top speed) */
  pace: number;
  /** difficulty preset chosen in the settings */
  level: AiLevel;
}

/** Ahead-of-us obstacle seen by a racer. */
interface Lead {
  gap: number;
  v: number;
  draftable: boolean;
}

/**
 * AI opponents for the race modes. They drive in track space like the player:
 * pick a lane, avoid traffic and each other, slipstream, use nitro on clear
 * road and rubber-band gently so the pack stays together.
 */
export class Racers {
  readonly group = new Group();
  readonly glows = new GlowPoints(16);
  readonly list: Racer[] = [];
  private models: CarModel[] = [];
  private copModels: CarModel[] = [];
  private rng = new Rng(11);
  private frame = new Frame();
  private m = new Matrix4();
  private q = new Quaternion();
  private e = new Euler(0, 0, 0, 'YXZ');
  private p = new Vector3();
  private tmp = new Vector3();
  private one = new Vector3(1, 1, 1);
  private time = 0;
  active = false;

  constructor(private track: Track) {
    this.group.add(this.glows.points);
  }

  /** Build the opponent car models once (after loading). */
  prepare(physical: boolean): void {
    if (this.models.length) return;
    for (const prof of RACER_PROFILES) {
      const model = buildCar(CAR_DESIGNS[prof.design], { detail: 'high', physical });
      (model.materials.paint as MeshStandardMaterial | undefined)?.color.set(prof.paint);
      (model.materials.accent as MeshStandardMaterial | undefined)?.color.set(prof.accent);
      model.root.visible = false;
      this.group.add(model.root);
      this.models.push(model);
    }
    // police interceptors: black and white
    for (const design of POLICE_DESIGNS) {
      const model = buildCar(CAR_DESIGNS[design], { detail: 'high', physical });
      (model.materials.paint as MeshStandardMaterial | undefined)?.color.set('#f2f3f5');
      (model.materials.accent as MeshStandardMaterial | undefined)?.color.set('#0c0e13');
      model.root.visible = false;
      this.group.add(model.root);
      this.copModels.push(model);
    }
  }

  /** Pursuit: police units start behind the player and give chase after a short delay. */
  startPursuit(seed: number, count: number, startS: number, playerLane: number): void {
    this.rng.seed(seed);
    this.list.length = 0;
    this.active = count > 0;
    for (const m of this.models) m.root.visible = false;
    for (const m of this.copModels) m.root.visible = false;
    for (let i = 0; i < count && i < this.copModels.length; i++) {
      const r = new Racer(i, `UNIT ${i + 1}`, POLICE_COLOR, 0.99, this.copModels[i], 'aggressive');
      r.cop = true;
      const lane = i === 0 ? playerLane : (playerLane + (i % 2 ? 1 : -1) + LANES) % LANES;
      r.s = startS - 45 - i * 22;
      r.lane = r.targetLane = lane;
      r.x = laneX(lane);
      r.reaction = 1.2 + i * 0.6;
      r.model.root.visible = true;
      this.list.push(r);
    }
  }

  /** Police driving: catch up, match the player's speed, then box in and ram. */
  private copUpdate(r: Racer, dt: number, ctx: RacerContext): void {
    const lvl = AI_LEVELS[ctx.level];
    const gap = r.s - ctx.playerS; // < 0: behind the player
    let target = r.vmax;
    if (gap < -25) target *= 1 + clamp((-gap - 25) / 220, 0, 0.3);
    else if (gap < -6) target = Math.max(r.vmax, ctx.playerV + 7);
    else target = Math.max(ctx.playerV + (gap < 3 ? 2.5 : -3), 8);
    // nitro burst when well behind
    r.nitro = Math.min(1, r.nitro + 0.05 * dt);
    if (r.nitroT > 0) {
      r.nitroT -= dt;
      target *= 1.14;
    } else if (r.nitro > 0.6 && gap < -90) {
      r.nitroT = 2.4;
      r.nitro = 0;
    }
    r.changeCd -= dt;
    r.ramCd -= dt;
    const changing = Math.abs(r.x - laneX(r.targetLane)) > 0.3;
    const playerLane = clamp(Math.round(ctx.playerX / LANE_WIDTH + (LANES - 1) / 2), 0, LANES - 1);
    // close in: take the player's lane from behind, or swing into them from alongside
    if (!changing && r.ramCd <= 0 && gap > -70 && gap < 8) {
      const want = Math.abs(gap) < 5 ? r.lane + Math.sign(ctx.playerX - r.x) : playerLane;
      if (want !== r.lane && want >= 0 && want < LANES && this.laneClearOfTraffic(r, want, ctx)) {
        r.targetLane = want;
        r.ramCd = this.rng.range(1.6, 3.2) / Math.min(1.5, lvl.block);
        r.changeCd = 0.8;
      }
    }
    // traffic avoidance (ignore the player as an obstacle: they are the target)
    const lead = this.leadFor(r, r.x, ctx);
    const look = 14 + r.v * 0.9;
    const leadIsPlayer = Math.abs(ctx.playerX - r.x) < 2.1 && Math.abs(ctx.playerS - 2.3 - (r.s + r.halfL) - lead.gap) < 0.5;
    if (!leadIsPlayer && lead.gap < look && lead.v < target - 1.5 && r.changeCd <= 0 && !changing) {
      let best = -1;
      let bestGap = lead.gap + 6;
      for (const d of this.rng.chance(0.5) ? [-1, 1] : [1, -1]) {
        const l = r.lane + d;
        if (l < 0 || l >= LANES || !this.laneClear(r, l, ctx)) continue;
        const g = this.leadFor(r, laneX(l), ctx).gap;
        if (g > bestGap) {
          bestGap = g;
          best = l;
        }
      }
      if (best >= 0) {
        r.targetLane = best;
        r.changeCd = 0.6;
      } else r.changeCd = 0.25;
    }
    r.braking = false;
    if (!leadIsPlayer && lead.gap < look && !changing) {
      const cap = lead.v + (lead.gap - Math.max(5, r.v * 0.3)) * 0.6;
      if (cap < target) {
        target = Math.max(0, cap);
        r.braking = lead.gap < 6;
      }
    }
    if (r.v < target) r.v = Math.min(target, r.v + r.accel * 1.15 * (1 - 0.5 * clamp(r.v / (r.vmax * 1.2), 0, 1)) * dt);
    else r.v = Math.max(target, r.v - (r.braking ? 20 : 10) * dt);
    const tx = laneX(r.targetLane);
    r.vx = damp(r.vx, clamp((tx - r.x) * 2.8, -7, 7), 7, dt);
    r.x += r.vx * dt;
    if (Math.abs(tx - r.x) < 0.25) r.lane = r.targetLane;
    const lim = ROAD_HALF - r.halfW - 0.15;
    r.x = clamp(r.x, -lim, lim);
    r.heading = Math.atan2(r.vx, Math.max(r.v, 4));
    r.s += r.v * dt;
    this.resolve(r, ctx);
  }

  /** Line up `count` opponents on a grid ahead of the player. */
  start(seed: number, count: number, startS: number, playerLane: number, duel = false): void {
    this.rng.seed(seed);
    this.list.length = 0;
    this.active = count > 0;
    for (const m of this.models) m.root.visible = false;
    if (duel) {
      // one of the top drivers, side by side with the player
      const k = this.rng.pick([0, 5, 1]);
      const prof = RACER_PROFILES[k];
      const r = new Racer(k, prof.name, prof.paint, Math.min(1.02, prof.skill + 0.02), this.models[k], prof.style);
      const lane = playerLane < 3 ? playerLane + 1 : playerLane - 1;
      r.s = startS;
      r.lane = r.targetLane = lane;
      r.x = laneX(lane);
      r.reaction = this.rng.range(0.1, 0.3);
      r.model.root.visible = true;
      this.list.push(r);
      return;
    }
    // grid: two cars per row, player at the back
    const slots: Array<[number, number]> = [];
    const otherLanes = [0, 1, 2, 3].filter((l) => l !== playerLane);
    for (let row = 1; slots.length < count; row++) {
      const lanes = row % 2 ? [otherLanes[0], otherLanes[2]] : [otherLanes[1], playerLane];
      for (const l of lanes) if (slots.length < count) slots.push([startS + row * 9, l]);
    }
    for (let i = 0; i < count && i < this.models.length; i++) {
      const prof = RACER_PROFILES[i];
      const r = new Racer(i, prof.name, prof.paint, prof.skill, this.models[i], prof.style);
      const [s, lane] = slots[count - 1 - i]; // the strongest drivers start at the front
      r.s = s;
      r.lane = r.targetLane = lane;
      r.x = laneX(lane);
      r.reaction = this.rng.range(0.05, 0.4);
      r.model.root.visible = true;
      this.list.push(r);
    }
  }

  stop(): void {
    this.active = false;
    this.list.length = 0;
    for (const m of this.models) m.root.visible = false;
    for (const m of this.copModels) m.root.visible = false;
    this.glows.setDrawCount(0);
  }

  private leadFor(r: Racer, x: number, ctx: RacerContext): Lead {
    let gap = Infinity;
    let v = 0;
    let draftable = false;
    for (const c of ctx.traffic) {
      if (!c.active || c.knocked) continue;
      if (Math.abs(c.x - x) > 2.3) continue;
      const d = c.s - c.halfL - (r.s + r.halfL);
      if (d > -1.5 && d < gap) {
        gap = d;
        v = c.v;
        draftable = true;
      }
    }
    for (const o of this.list) {
      if (o === r || o.out) continue;
      if (Math.abs(o.x - x) > 2.1) continue;
      const d = o.s - o.halfL - (r.s + r.halfL);
      if (d > -1.5 && d < gap) {
        gap = d;
        v = o.v;
        draftable = true;
      }
    }
    if (Math.abs(ctx.playerX - x) < 2.1) {
      const d = ctx.playerS - 2.3 - (r.s + r.halfL);
      if (d > -1.5 && d < gap) {
        gap = d;
        v = ctx.playerV;
        draftable = true;
      }
    }
    return { gap, v, draftable };
  }

  /** Is the lane clear for a racer to move into? */
  private laneClear(r: Racer, lane: number, ctx: RacerContext): boolean {
    const lx = laneX(lane);
    const behind = 7;
    const ahead = 10 + r.v * 0.35;
    for (const c of ctx.traffic) {
      if (!c.active) continue;
      if (Math.abs(c.x - lx) > 2.5 && Math.abs(laneX(c.targetLane) - lx) > 0.5) continue;
      if (c.s > r.s - behind - c.halfL && c.s < r.s + ahead + c.halfL) return false;
    }
    for (const o of this.list) {
      if (o === r || o.out) continue;
      if (Math.abs(o.x - lx) > 2.4 && Math.abs(laneX(o.targetLane) - lx) > 0.5) continue;
      if (o.s > r.s - behind - o.halfL && o.s < r.s + ahead * 0.6 + o.halfL) return false;
    }
    if (Math.abs(ctx.playerX - lx) < 2.4 && ctx.playerS > r.s - behind - 2.3 && ctx.playerS < r.s + ahead * 0.6 + 2.3) return false;
    return true;
  }

  /** Only civilian traffic matters for a blocking move (racers bump, that's the point). */
  private laneClearOfTraffic(r: Racer, lane: number, ctx: RacerContext): boolean {
    const lx = laneX(lane);
    for (const c of ctx.traffic) {
      if (!c.active || Math.abs(c.x - lx) > 2.5) continue;
      if (c.s > r.s - 8 - c.halfL && c.s < r.s + 30 + c.halfL) return false;
    }
    return true;
  }

  update(dt: number, ctx: RacerContext): void {
    this.time += dt;
    if (!this.active) return;
    const pv = ctx.playerVmax;
    const lvl = AI_LEVELS[ctx.level];
    for (const r of this.list) {
      // the field scales with the player's car so every car can win a race
      r.vmax = pv * ctx.pace * lvl.pace * (1 + 0.03 * ctx.difficulty) * (0.965 + (r.skill - 0.94) * 1.1);
      r.accel = 9 + 6 * r.skill;
      if (!ctx.go) {
        r.v = 0;
        r.vx = 0;
        continue;
      }
      if (r.reaction > 0) {
        r.reaction -= dt;
        continue;
      }
      if (r.cop) {
        r.vmax = pv * lvl.pace * (1.02 + 0.03 * ctx.difficulty);
        this.copUpdate(r, dt, ctx);
        continue;
      }
      if (r.out) {
        // eliminated: ease off and drift to the hard shoulder
        r.v = Math.max(0, r.v - 10 * dt);
        r.x = approach(r.x, Math.sign(r.x || 1) * (ROAD_HALF - r.halfW - 0.2), 2.5 * dt);
        r.s += r.v * dt;
        continue;
      }

      let target = r.vmax;
      // rubber band: keep the pack within reach of the player (gently)
      const gap = r.s - ctx.playerS;
      if (!r.finished) {
        if (gap > 40) target *= 1 - clamp((gap - 40) / 500, 0, 0.09);
        else if (gap < -40) target *= 1 + clamp((-gap - 40) / 450, 0, 0.07);
      } else target = Math.min(target, r.vmax * 0.6);

      const lead = this.leadFor(r, r.x, ctx);
      // slipstream behind any car 4..30 m ahead
      const inTow = lead.draftable && lead.gap > 3 && lead.gap < 30 && r.v > 25;
      r.draft = approach(r.draft, inTow ? 1 : 0, (inTow ? 0.9 : 2) * dt);
      target *= 1 + (r.style === 'tactician' ? 0.065 : 0.05) * r.draft;

      // mistakes: a lift or a twitch now and then (steady drivers rarely slip)
      if (r.wobbleT > 0) {
        r.wobbleT -= dt;
        target *= 0.9;
      } else if (!r.finished && r.v > r.vmax * 0.7) {
        const rate = (r.style === 'steady' ? 0.012 : 0.03) * (1.06 - r.skill) * 20 * lvl.mistakes;
        if (this.rng.chance(dt * rate)) {
          r.wobbleT = this.rng.range(0.5, 1.1);
          r.vx += this.rng.sign() * 1.6;
        }
      }

      // slingshot: a tactician (or anyone stuck in a tow) pulls out and passes with the extra speed
      if (r.slingT > 0) {
        r.slingT -= dt;
        target *= 1.05;
      }

      // nitro on clear road, a bit more eager when the player is close
      r.nitro = Math.min(1, r.nitro + 0.035 * dt);
      if (r.nitroT > 0) {
        r.nitroT -= dt;
        target *= 1.13;
      } else if (r.nitro > 0.25 && !r.finished && ctx.finishS - r.s < 700 && ctx.finishS - r.s > 0) {
        // save some nitro for the final sprint
        r.nitroT = 2.6;
        r.nitro = 0;
      } else if (
        r.style !== 'tactician' &&
        r.nitro > (r.style === 'aggressive' ? 0.45 : 0.6) &&
        lead.gap > 90 &&
        !r.finished &&
        r.v > r.vmax * 0.8 &&
        this.rng.chance(dt * (Math.abs(gap) < 60 ? (r.style === 'aggressive' ? 0.8 : 0.5) : 0.12))
      ) {
        r.nitroT = 2.2;
        r.nitro -= 0.6;
      }

      // traffic ahead: change lane if one is clear, otherwise follow
      r.changeCd -= dt;
      const look = 14 + r.v * 0.9;
      const changing = Math.abs(r.x - laneX(r.targetLane)) > 0.3;
      // defend: block the player when they are closing in right behind
      r.blockCd -= dt;
      const behindGap = r.s - ctx.playerS;
      if (
        r.style !== 'steady' &&
        !changing &&
        r.blockCd <= 0 &&
        behindGap > 6 &&
        behindGap < 28 &&
        ctx.playerV > r.v + 1 &&
        Math.abs(ctx.playerX - r.x) > 1.6 &&
        Math.abs(ctx.playerX - r.x) < 5
      ) {
        r.blockCd = this.rng.range(2.5, 4.5) / lvl.block;
        const l = r.lane + Math.sign(ctx.playerX - r.x);
        if (l >= 0 && l < LANES && this.rng.chance((r.style === 'aggressive' ? 0.75 : 0.4) * Math.min(1, lvl.block)) && this.laneClearOfTraffic(r, l, ctx)) {
          r.targetLane = l;
          r.changeCd = 1.2;
        }
      }
      // tow pass: pull out of a close slipstream to overtake
      if (r.draft > 0.8 && lead.gap < 9 && lead.v > r.v - 3 && r.changeCd <= 0 && !changing && r.slingT <= 0) {
        const dirs = this.rng.chance(0.5) ? [-1, 1] : [1, -1];
        for (const d of dirs) {
          const l = r.lane + d;
          if (l < 0 || l >= LANES || !this.laneClear(r, l, ctx)) continue;
          r.targetLane = l;
          r.changeCd = 1;
          r.slingT = r.style === 'tactician' ? 2.2 : 1.4;
          break;
        }
      }
      if (lead.gap < look && lead.v < target - 1.5 && r.changeCd <= 0 && !changing) {
        let best = -1;
        let bestGap = lead.gap + 6;
        const dirs = this.rng.chance(0.5) ? [-1, 1] : [1, -1];
        for (const d of dirs) {
          const l = r.lane + d;
          if (l < 0 || l >= LANES || !this.laneClear(r, l, ctx)) continue;
          const g = this.leadFor(r, laneX(l), ctx).gap;
          if (g > bestGap) {
            bestGap = g;
            best = l;
          }
        }
        if (best >= 0) {
          r.targetLane = best;
          r.changeCd = 0.7;
        } else r.changeCd = 0.25;
      }
      const followGap = Math.max(5, r.v * 0.3);
      r.braking = false;
      if (lead.gap < look && !changing) {
        const cap = lead.v + (lead.gap - followGap) * 0.6;
        if (cap < target) {
          target = Math.max(0, cap);
          r.braking = lead.gap < followGap;
        }
      }

      // longitudinal
      if (r.v < target) r.v = Math.min(target, r.v + r.accel * (1 - 0.55 * clamp(r.v / r.vmax, 0, 1)) * dt);
      else r.v = Math.max(target, r.v - (r.braking ? 20 : 9) * dt);
      if (r.finished) r.v = Math.max(0, r.v - 3 * dt);

      // lateral: smooth lane change, nose points where the car goes
      const tx = laneX(r.targetLane);
      const desired = clamp((tx - r.x) * 2.4, -6.5, 6.5);
      r.vx = damp(r.vx, desired, 7, dt);
      r.x += r.vx * dt;
      if (Math.abs(tx - r.x) < 0.25) r.lane = r.targetLane;
      const lim = ROAD_HALF - r.halfW - 0.15;
      r.x = clamp(r.x, -lim, lim);
      r.heading = Math.atan2(r.vx, Math.max(r.v, 4));
      r.s += r.v * dt;

      // never drive through a traffic car or another racer
      this.resolve(r, ctx);

      if (!r.finished && r.s >= ctx.finishS) {
        r.finished = true;
        r.finishT = this.time;
      }
    }
  }

  private resolve(r: Racer, ctx: RacerContext): void {
    for (const c of ctx.traffic) {
      if (!c.active) continue;
      const ds = c.s - r.s;
      const reach = c.halfL + r.halfL;
      if (Math.abs(ds) > reach || Math.abs(c.x - r.x) > c.halfW + r.halfW - 0.1) continue;
      if (ds > 0) {
        r.s = c.s - reach;
        r.v = Math.min(r.v, c.v * 0.92);
      } else {
        c.s = r.s - reach;
        c.v = Math.min(c.v, r.v * 0.95);
      }
    }
    for (const o of this.list) {
      if (o === r || o.out) continue;
      const ds = o.s - r.s;
      const reach = o.halfL + r.halfL;
      const dx = o.x - r.x;
      if (Math.abs(ds) > reach || Math.abs(dx) > o.halfW + r.halfW - 0.1) continue;
      if (Math.abs(ds) < reach * 0.6) {
        // side by side: lean on each other
        const push = (o.halfW + r.halfW - Math.abs(dx)) * 0.5 + 0.02;
        const sx = Math.sign(dx) || 1;
        r.x -= sx * push;
        o.x += sx * push;
      } else if (ds > 0) {
        r.s = o.s - reach;
        r.v = Math.min(r.v, o.v);
      }
    }
  }

  /** Is any racer overlapping the player's box? */
  collide(s: number, x: number, halfW: number, halfL: number): Racer | null {
    for (const r of this.list) {
      if (r.out) continue;
      if (Math.abs(r.s - s) < r.halfL + halfL - 0.1 && Math.abs(r.x - x) < r.halfW + halfW - 0.05) return r;
    }
    return null;
  }

  render(dt: number, playerS: number): void {
    if (!this.active) return;
    const F = this.frame;
    let g = 0;
    for (const r of this.list) {
      const root = r.model.root;
      const far = Math.abs(r.s - playerS) > 700;
      root.visible = !far;
      if (far) continue;
      this.track.frameAt(r.s, F);
      this.p.set(F.x + F.rx * r.x, F.y, F.z + F.rz * r.x);
      this.e.set(Math.atan(F.slope), -(F.yaw + r.heading), 0);
      this.q.setFromEuler(this.e);
      root.position.copy(this.p);
      root.quaternion.copy(this.q);
      this.m.compose(this.p, this.q, this.one);
      for (const w of r.model.wheels) {
        w.spin.rotation.x += (r.v * dt) / r.model.wheelR;
        if (w.front) w.pivot.rotation.y = -clamp(r.heading * 3, -0.4, 0.4);
      }
      if (r.out) continue;
      if (r.cop) {
        // roof light bar: alternating red / blue strobes
        const ph = Math.floor((this.time + r.index * 0.13) * 7) % 4;
        const on = ph < 2 ? 0 : 1;
        for (let k = 0; k < 2; k++) {
          const red = k === 0;
          const lit = red ? (ph === 0 || ph === 2 ? 1 : 0.15) : ph === 1 || ph === 3 ? 1 : 0.15;
          this.tmp.set((k ? 1 : -1) * r.halfW * 0.45, r.model.height + 0.12, -0.1).applyMatrix4(this.m);
          this.glows.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, red ? 3.2 * lit : 0.2 * lit, 0.15 * lit, red ? 0.25 * lit : 3.4 * lit, 1.1 + on * 0.5 * lit);
        }
      } else {
        // driver-coloured marker floating above the car
        const [cr, cg, cb] = r.colorRgb;
        this.tmp.set(0, r.model.height + 1.0 + Math.sin(this.time * 4 + r.index) * 0.1, 0).applyMatrix4(this.m);
        this.glows.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, cr * 1.6, cg * 1.6, cb * 1.6, 1.4);
      }
      // tail lights (brighter when braking), nitro glow at the exhaust
      const tails = r.model.tailLights;
      const bright = r.braking ? 2.4 : 1.1;
      for (let t = 0; t < 2 && t < tails.length; t++) {
        const tl = tails[tails.length > 2 ? (t === 0 ? 0 : tails.length - 1) : t];
        this.tmp.copy(tl).applyMatrix4(this.m);
        this.glows.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, bright, 0.05, 0.06, r.braking ? 1.0 : 0.75);
      }
      if (r.nitroT > 0 && r.model.exhausts.length) {
        this.tmp.copy(r.model.exhausts[0]).applyMatrix4(this.m);
        this.glows.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, 0.4, 0.8, 2.2, 2.2);
      }
      if (g > this.glows.capacity - 5) break;
    }
    this.glows.setDrawCount(g);
    this.glows.commit(0, Math.max(1, g));
  }

  /** Current running order including the player: returns player's position (1-based). */
  standings(playerS: number, playerFinishedAt: number, out: Array<{ name: string; color: string; s: number; me: boolean; out: boolean; done: boolean }>): number {
    out.length = 0;
    for (const r of this.list) out.push({ name: r.name, color: r.color, s: r.finished ? 1e9 - r.finishT : r.s, me: false, out: r.out, done: r.finished });
    out.push({ name: PLAYER_NAME, color: PLAYER_COLOR, s: playerFinishedAt >= 0 ? 1e9 - playerFinishedAt : playerS, me: true, out: false, done: playerFinishedAt >= 0 });
    // eliminated drivers drop to the bottom in the order they went out
    out.sort((a, b) => (a.out !== b.out ? (a.out ? 1 : -1) : b.s - a.s));
    return out.findIndex((e) => e.me) + 1;
  }

  get clock(): number {
    return this.time;
  }
}
