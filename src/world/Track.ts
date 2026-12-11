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
  /** pine forest on rolling hills, a rocky shore on the sea side */
  Forest = 3,
  /** lit road tunnel under a hill */
  Tunnel = 4,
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

export type TrackId = 'coast' | 'downtown' | 'harbor' | 'dawn' | 'alpine' | 'expressway' | 'lakeside';

/** A selectable "track": how the endless highway is generated and lit. */
export interface TrackProfile {
  id: TrackId;
  name: string;
  tagline: string;
  /** default time of day */
  atmosphere: 'sunset' | 'night' | 'day' | 'dawn';
  /** raining by default */
  rain?: boolean;
  /** curvature multiplier (higher = twistier) */
  curve: number;
  /** share of sections that are straight */
  straights: number;
  /** hill amplitude multiplier */
  hills: number;
  /** section length multipliers by biome (index = Biome; missing = 1) */
  lengths: number[];
  /** biome that follows each biome: [biome, weight] pairs (missing = back to `first`) */
  next: Partial<Record<Biome, Array<[Biome, number]>>>;
  first: Biome;
}

export const TRACKS: TrackProfile[] = [
  {
    id: 'coast',
    name: 'SUNSET COAST',
    tagline: 'Palm-lined seafront, downtown towers and the bay bridge',
    atmosphere: 'sunset',
    curve: 1,
    straights: 0.32,
    hills: 1,
    lengths: [1, 1, 1],
    next: { [Biome.Coast]: [[Biome.Bridge, 1], [Biome.Downtown, 1]], [Biome.Downtown]: [[Biome.Coast, 1]], [Biome.Bridge]: [[Biome.Coast, 3], [Biome.Downtown, 1]] },
    first: Biome.Coast,
  },
  {
    id: 'downtown',
    name: 'NEON DOWNTOWN',
    tagline: 'Tight, twisting, rain-soaked canyons of glass and neon',
    atmosphere: 'night',
    rain: true,
    curve: 1.35,
    straights: 0.2,
    hills: 0.6,
    lengths: [0.45, 1.8, 0.6],
    next: { [Biome.Coast]: [[Biome.Downtown, 1]], [Biome.Downtown]: [[Biome.Downtown, 2], [Biome.Coast, 1], [Biome.Bridge, 0.5]], [Biome.Bridge]: [[Biome.Downtown, 1]] },
    first: Biome.Downtown,
  },
  {
    id: 'harbor',
    name: 'HARBOR BRIDGES',
    tagline: 'Long sweeping spans high over the bay in full daylight',
    atmosphere: 'day',
    curve: 0.8,
    straights: 0.45,
    hills: 1.4,
    lengths: [0.7, 0.6, 1.7],
    next: { [Biome.Coast]: [[Biome.Bridge, 3], [Biome.Downtown, 1]], [Biome.Downtown]: [[Biome.Bridge, 1], [Biome.Coast, 1]], [Biome.Bridge]: [[Biome.Coast, 1], [Biome.Bridge, 1]] },
    first: Biome.Bridge,
  },
  {
    id: 'dawn',
    name: 'DAWN RIDGE',
    tagline: 'Rolling hills and fast esses along the coast at first light',
    atmosphere: 'dawn',
    curve: 1.6,
    straights: 0.15,
    hills: 2.1,
    lengths: [1.4, 0.7, 0.8],
    next: { [Biome.Coast]: [[Biome.Coast, 1], [Biome.Bridge, 1], [Biome.Downtown, 0.6]], [Biome.Downtown]: [[Biome.Coast, 1]], [Biome.Bridge]: [[Biome.Coast, 1]] },
    first: Biome.Coast,
  },
  {
    id: 'alpine',
    name: 'ALPINE PASS',
    tagline: 'Pine forests, steep climbs and long lit tunnels',
    atmosphere: 'day',
    curve: 1.45,
    straights: 0.2,
    hills: 2.4,
    lengths: [0.6, 0.5, 0.7, 1.3, 1],
    next: {
      [Biome.Forest]: [[Biome.Tunnel, 2], [Biome.Bridge, 1], [Biome.Forest, 0.4]],
      [Biome.Tunnel]: [[Biome.Forest, 3], [Biome.Coast, 0.4]],
      [Biome.Bridge]: [[Biome.Forest, 1]],
      [Biome.Coast]: [[Biome.Forest, 1]],
      [Biome.Downtown]: [[Biome.Forest, 1]],
    },
    first: Biome.Forest,
  },
  {
    id: 'expressway',
    name: 'MIDNIGHT EXPRESSWAY',
    tagline: 'Flat-out at night: city tunnels, towers and long spans',
    atmosphere: 'night',
    curve: 0.85,
    straights: 0.45,
    hills: 0.5,
    lengths: [0.5, 1.2, 1.1, 1, 1.4],
    next: {
      [Biome.Downtown]: [[Biome.Tunnel, 2], [Biome.Bridge, 1]],
      [Biome.Tunnel]: [[Biome.Downtown, 2], [Biome.Bridge, 1]],
      [Biome.Bridge]: [[Biome.Downtown, 1], [Biome.Tunnel, 1]],
      [Biome.Coast]: [[Biome.Downtown, 1]],
      [Biome.Forest]: [[Biome.Tunnel, 1]],
    },
    first: Biome.Downtown,
  },
  {
    id: 'lakeside',
    name: 'PINE LAKE',
    tagline: 'Golden hour along the water, through woods and fishing towns',
    atmosphere: 'sunset',
    curve: 1.15,
    straights: 0.3,
    hills: 1.3,
    lengths: [0.8, 0.5, 0.8, 1.4, 0.8],
    next: {
      [Biome.Forest]: [[Biome.Coast, 1], [Biome.Bridge, 1], [Biome.Tunnel, 0.6]],
      [Biome.Coast]: [[Biome.Forest, 2]],
      [Biome.Bridge]: [[Biome.Forest, 1]],
      [Biome.Tunnel]: [[Biome.Forest, 1]],
      [Biome.Downtown]: [[Biome.Forest, 1]],
    },
    first: Biome.Forest,
  },
];

export const trackById = (id: string): TrackProfile => TRACKS.find((t) => t.id === id) ?? TRACKS[0];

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
  profile: TrackProfile = TRACKS[0];

  constructor(seed = 1, profile: TrackProfile = TRACKS[0]) {
    this.reset(seed, profile);
  }

  reset(seed: number, profile: TrackProfile = this.profile): void {
    this.profile = profile;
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
    this.gBiome = profile.first;
    this.gBiomeLeft = 1100 * (profile.lengths[profile.first] ?? 1);
    this.gNextBiome = this.pickNext(profile.first);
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
    const bridge = this.gBiome === Biome.Bridge || this.gBiome === Biome.Tunnel;
    if (rng.chance(bridge ? Math.max(0.55, this.profile.straights) : this.profile.straights)) {
      this.gTargetCurv = 0;
      this.gSectionLeft = rng.range(120, 300);
      return;
    }
    let mag = rng.range(1 / 900, 1 / 330) * this.profile.curve;
    if (bridge) mag *= 0.45;
    let len = rng.range(140, 380) / Math.sqrt(this.profile.curve);
    const h = this.gHeading;
    let dir = h > 0.3 ? -1 : h < -0.3 ? 1 : rng.sign();
    // curvature ramps in and out gradually, which overshoots the planned
    // heading; leave room for that so twisty tracks stay bounded too
    const limit = Math.max(0.25, 0.79 - (mag * mag) / (2 * 2.6e-5));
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

  private pickNext(b: Biome): Biome {
    const opts = this.profile.next[b] ?? [[this.profile.first === b ? Biome.Coast : this.profile.first, 1]];
    let total = 0;
    for (const [, w] of opts) total += w;
    let r = this.rng.next() * total;
    for (const [nb, w] of opts) {
      if (r < w) return nb;
      r -= w;
    }
    return opts[0][0];
  }

  private biomeLength(b: Biome): number {
    return this.baseBiomeLength(b) * (this.profile.lengths[b] ?? 1);
  }

  private baseBiomeLength(b: Biome): number {
    switch (b) {
      case Biome.Coast:
        return this.rng.range(900, 1400);
      case Biome.Downtown:
        return this.rng.range(700, 1050);
      case Biome.Bridge:
        return this.rng.range(480, 720);
      case Biome.Forest:
        return this.rng.range(900, 1400);
      case Biome.Tunnel:
        return this.rng.range(300, 560);
    }
  }

  private advanceBiome(): void {
    this.gBiome = this.gNextBiome;
    this.gBiomeLeft = this.biomeLength(this.gBiome);
    this.gNextBiome = this.pickNext(this.gBiome);
  }

  private elevationTarget(s: number): number {
    // Look ahead so the road starts climbing before a bridge begins.
    const b = this.gBiomeLeft < 140 ? this.gNextBiome : this.gBiome;
    const hills = (2.6 * Math.sin(s / 260 + this.hillPhase1) + 1.3 * Math.sin(s / 113 + this.hillPhase2)) * this.profile.hills;
    switch (b) {
      case Biome.Bridge:
        return 15 + 1.5 * Math.sin(s / 400 + this.hillPhase2);
      case Biome.Downtown:
        return 6 + hills * 0.6;
      case Biome.Tunnel:
        return 6 + hills * 0.35;
      case Biome.Forest:
        return 7 + hills * 1.15;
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

      // safety: never let the road swing past ~40 degrees from the coast line
      let ramp = 2.6e-5;
      if (Math.abs(this.gHeading) > 0.5 && Math.sign(this.gCurv) === Math.sign(this.gHeading) && this.gCurv !== 0) {
        this.gTargetCurv = 0;
        ramp *= 4;
      }
      this.gCurv = approach(this.gCurv, this.gTargetCurv, SEG * ramp);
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
