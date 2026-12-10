import { Vector3 } from 'three';
import { Rng, approach, clamp } from '../core/math';

/** Metres between two centre-line samples. */
export const SEG = 2;
export const LANES = 4;
export const LANE_WIDTH = 3.6;
/** Half width of the drivable asphalt (lanes + shoulders). */
export const ROAD_HALF = (LANES * LANE_WIDTH) / 2 + 1.0;
/** Water surface height. */
export const SEA_Y = -2;

export const laneX = (lane: number): number => (lane - (LANES - 1) / 2) * LANE_WIDTH;

export const enum Biome {
  Coast = 0,
  Downtown = 1,
  Bridge = 2,
}

/** Reusable description of the road at a given distance. */
export class Frame {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  /** forward (unit, horizontal) */
  fx = 0;
  fz = -1;
  /** right (unit, horizontal) */
  rx = 1;
  rz = 0;
  slope = 0;
  curv = 0;
  biome: Biome = Biome.Coast;
}

const CAP = 2048;

/**
 * An endless, procedurally generated highway.
 *
 * The centre line is sampled every SEG metres into a ring buffer. Heading is
 * driven by smoothly-varying curvature sections whose direction is biased so
 * the road never turns back on itself (|heading| stays below ~40 deg); this
 * keeps the sea permanently on the left and the city on the right.
 * Gameplay lives in track space (s = distance, x = lateral offset) and is
 * mapped to the world through `frameAt` / `toWorld`.
 */
export class Track {
  private px = new Float64Array(CAP);
  private py = new Float64Array(CAP);
  private pz = new Float64Array(CAP);
  private yaw = new Float64Array(CAP);
  private curv = new Float64Array(CAP);
  private bio = new Uint8Array(CAP);

  /** Index of the newest generated sample. */
  last = -1;

  // generator state
  private rng = new Rng(1);
  private gHeading = 0;
  private gX = 0;
  private gY = 5;
  private gYVel = 0;
  private gZ = 0;
  private gCurv = 0;
  private gTargetCurv = 0;
  private gSectionLeft = 0;
  private gBiome: Biome = Biome.Coast;
  private gBiomeLeft = 0;
  private gNextBiome: Biome = Biome.Downtown;
  private hillPhase1 = 0;
  private hillPhase2 = 0;

  constructor(seed = 1) {
    this.reset(seed);
  }

  reset(seed: number): void {
    this.rng.seed(seed);
    this.last = -1;
    this.gHeading = 0;
    this.gX = 0;
    this.gZ = 0;
    this.gY = 5;
    this.gYVel = 0;
    this.gCurv = 0;
    this.gTargetCurv = 0;
    this.gSectionLeft = 260; // start with a straight run-up
    this.gBiome = Biome.Coast;
    this.gBiomeLeft = 1100;
    this.gNextBiome = this.rng.chance(0.5) ? Biome.Bridge : Biome.Downtown;
    this.hillPhase1 = this.rng.range(0, Math.PI * 2);
    this.hillPhase2 = this.rng.range(0, Math.PI * 2);
    // Generate a little bit behind zero so negative s queries stay valid.
    this.ensure(400);
  }

  /** Generate samples until distance `s` is covered. */
  ensure(s: number): void {
    const target = Math.ceil(s / SEG) + 2;
    while (this.last < target) this.generateNext();
  }

  get firstValidS(): number {
    return Math.max(0, this.last - CAP + 8) * SEG;
  }

  private nextCurveSection(): void {
    const rng = this.rng;
    const bridge = this.gBiome === Biome.Bridge;
    if (rng.chance(bridge ? 0.55 : 0.32)) {
      this.gTargetCurv = 0;
      this.gSectionLeft = rng.range(120, 300);
      return;
    }
    let mag = rng.range(1 / 900, 1 / 330);
    if (bridge) mag *= 0.45;
    let len = rng.range(140, 380);
    const h = this.gHeading;
    let dir = h > 0.3 ? -1 : h < -0.3 ? 1 : rng.sign();
    const limit = 0.62;
    let end = h + dir * mag * len;
    if (Math.abs(end) > limit) {
      // shorten the section so heading stays bounded, or flip direction
      const room = limit - Math.abs(h);
      if (Math.sign(end) === Math.sign(h) && room / mag < 80) {
        dir = -dir;
        end = h + dir * mag * len;
        if (Math.abs(end) > limit) len = (limit + Math.abs(h)) / mag;
      } else {
        len = Math.max(60, room / mag);
      }
    }
    this.gTargetCurv = dir * mag;
    this.gSectionLeft = len;
  }

  private biomeLength(b: Biome): number {
    switch (b) {
      case Biome.Coast:
        return this.rng.range(900, 1400);
      case Biome.Downtown:
        return this.rng.range(700, 1050);
      case Biome.Bridge:
        return this.rng.range(480, 720);
    }
  }

  private advanceBiome(): void {
    this.gBiome = this.gNextBiome;
    this.gBiomeLeft = this.biomeLength(this.gBiome);
    if (this.gBiome === Biome.Coast) {
      this.gNextBiome = this.rng.chance(0.5) ? Biome.Bridge : Biome.Downtown;
    } else if (this.gBiome === Biome.Bridge) {
      this.gNextBiome = this.rng.chance(0.75) ? Biome.Coast : Biome.Downtown;
    } else {
      this.gNextBiome = Biome.Coast;
    }
  }

  private elevationTarget(s: number): number {
    // Look ahead so the road starts climbing before a bridge begins.
    const b = this.gBiomeLeft < 140 ? this.gNextBiome : this.gBiome;
    const hills = 2.6 * Math.sin(s / 260 + this.hillPhase1) + 1.3 * Math.sin(s / 113 + this.hillPhase2);
    switch (b) {
      case Biome.Bridge:
        return 15 + 1.5 * Math.sin(s / 400 + this.hillPhase2);
      case Biome.Downtown:
        return 6 + hills * 0.6;
      default:
        return 5.5 + hills;
    }
  }

  private generateNext(): void {
    const i = this.last + 1;
    const slot = i & (CAP - 1);
    const s = i * SEG;

    if (i > 0) {
      // advance generator by one segment
      if (this.gSectionLeft <= 0) this.nextCurveSection();
      this.gSectionLeft -= SEG;
      this.gBiomeLeft -= SEG;
      if (this.gBiomeLeft <= 0) this.advanceBiome();

      this.gCurv = approach(this.gCurv, this.gTargetCurv, SEG * 2.6e-5);
      this.gHeading += this.gCurv * SEG;
      this.gX += Math.sin(this.gHeading) * SEG;
      this.gZ -= Math.cos(this.gHeading) * SEG;

      // critically damped spring for elevation (in distance domain)
      const w = (Math.PI * 2) / 520;
      const target = this.elevationTarget(s);
      const acc = w * w * (target - this.gY) - 2 * w * this.gYVel;
      this.gYVel += acc * SEG;
      this.gYVel = clamp(this.gYVel, -0.07, 0.07);
      this.gY += this.gYVel * SEG;
    }

    this.px[slot] = this.gX;
    this.py[slot] = this.gY;
    this.pz[slot] = this.gZ;
    this.yaw[slot] = this.gHeading;
    this.curv[slot] = this.gCurv;
    this.bio[slot] = this.gBiome;
    this.last = i;
  }

  biomeAt(s: number): Biome {
    const i = clamp(Math.round(s / SEG), 0, this.last);
    return this.bio[i & (CAP - 1)] as Biome;
  }

  /** Fill `out` with the interpolated road frame at distance `s`. */
  frameAt(s: number, out: Frame): Frame {
    if (s < 0) s = 0;
    let fi = s / SEG;
    if (fi > this.last - 1) {
      this.ensure(s + SEG * 4);
      fi = s / SEG;
    }
    const i0 = Math.floor(fi);
    const t = fi - i0;
    const a = i0 & (CAP - 1);
    const b = (i0 + 1) & (CAP - 1);
    out.x = this.px[a] + (this.px[b] - this.px[a]) * t;
    out.y = this.py[a] + (this.py[b] - this.py[a]) * t;
    out.z = this.pz[a] + (this.pz[b] - this.pz[a]) * t;
    const yaw = this.yaw[a] + (this.yaw[b] - this.yaw[a]) * t;
    out.yaw = yaw;
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    out.fx = sy;
    out.fz = -cy;
    out.rx = cy;
    out.rz = sy;
    out.slope = (this.py[b] - this.py[a]) / SEG;
    out.curv = this.curv[a] + (this.curv[b] - this.curv[a]) * t;
    out.biome = (t < 0.5 ? this.bio[a] : this.bio[b]) as Biome;
    return out;
  }

  /** World position of track-space point (s, lateral, height above road). */
  toWorld(s: number, lateral: number, height: number, out: Vector3, frame = this.tmpFrame): Vector3 {
    this.frameAt(s, frame);
    out.set(frame.x + frame.rx * lateral, frame.y + height, frame.z + frame.rz * lateral);
    return out;
  }

  private tmpFrame = new Frame();
}
