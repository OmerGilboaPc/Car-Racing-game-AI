import { approach, clamp, damp, smoothstep } from '../core/math';
import { ROAD_HALF } from '../world/Track';
import type { CarPhysics } from './cars';

export interface DriveInput {
  steer: number;
  gas: boolean;
  brake: boolean;
  nitro: boolean;
}

const GEARS = [0, 0.16, 0.31, 0.46, 0.62, 0.79];

/** Arcade driving model in track space (s along the road, x lateral). */
export class PlayerSim {
  s = 0;
  x = 0;
  v = 0;
  vx = 0;
  steer = 0;
  accel = 0;
  nitro = 1;
  nitroActive = false;
  boostTimer = 0;
  throttle = 0;
  braking = false;
  scrape = 0;
  gear = 1;
  rpm = 0.15;
  shiftEvent = 0;
  halfW = 1;
  halfL = 2.25;
  /** heading of the car relative to the road (rad, + = pointing right) */
  heading = 0;
  /** current yaw rate relative to the road (rad/s) */
  yawRate = 0;
  /** extra visual body angle when cornering hard (tail out) */
  slip = 0;
  /** 0..1 tyre stress: drives tyre smoke and squeal */
  skid = 0;
  /** how long the wheel has been held hard over in one direction (s) */
  private steerHold = 0;
  /** 0..1 slipstream strength (set by the game when tucked in behind a car) */
  draft = 0;
  /** booster: a second full nitro tank that refills the first once it runs dry */
  spareTank = 0;
  /** set for one frame when the spare tank kicks in */
  spareUsed = false;
  /** extra top-speed factor driven by game mode / difficulty */
  speedScale = 1;
  private canStartNitro = true;

  constructor(public phys: CarPhysics) {}

  reset(s: number, x = 0): void {
    this.s = s;
    this.x = x;
    this.v = 0;
    this.vx = 0;
    this.steer = 0;
    this.accel = 0;
    this.nitro = 1;
    this.nitroActive = false;
    this.boostTimer = 0;
    this.throttle = 0;
    this.scrape = 0;
    this.gear = 1;
    this.rpm = 0.15;
    this.heading = 0;
    this.yawRate = 0;
    this.slip = 0;
    this.skid = 0;
    this.steerHold = 0;
    this.draft = 0;
    this.spareTank = 0;
    this.spareUsed = false;
  }

  get topSpeed(): number {
    let top = this.phys.vmax * this.speedScale;
    if (this.nitroActive) top *= this.phys.nitroTop;
    if (this.boostTimer > 0) top *= 1.12;
    top *= 1 + 0.07 * this.draft;
    return top;
  }

  get kmh(): number {
    return this.v * 3.6;
  }

  get limitX(): number {
    return ROAD_HALF - this.halfW - 0.12;
  }

  update(dt: number, inp: DriveInput, _curvature: number, autoThrottle: boolean, controlsLocked = false): void {
    const p = this.phys;
    const gas = !controlsLocked && (inp.gas || inp.nitro || (autoThrottle && !inp.brake));
    const brake = !controlsLocked && inp.brake;

    // nitro: needs a small reserve to start, drains while held
    const wantNitro = !controlsLocked && inp.nitro;
    if (!wantNitro) this.canStartNitro = this.nitro > 0.06;
    this.nitroActive = wantNitro && this.nitro > 0 && (this.nitroActive || this.canStartNitro);
    if (this.nitroActive) this.nitro = Math.max(0, this.nitro - dt / p.nitroSeconds);
    this.spareUsed = false;
    if (this.nitro <= 0 && this.spareTank > 0) {
      this.spareTank = 0;
      this.nitro = 1;
      this.spareUsed = true;
    }
    if (this.nitro <= 0) {
      this.nitroActive = false;
      this.canStartNitro = false;
    }
    if (this.boostTimer > 0) this.boostTimer -= dt;

    const top = this.topSpeed;
    let a: number;
    if (brake) {
      a = this.v > 0.5 ? -p.brake : -this.v / Math.max(dt, 1e-3);
    } else if (gas) {
      const r = this.v / top;
      a = r < 1 ? p.accel * Math.max(0.06, 1 - Math.pow(r, 2.2)) : -(this.v - top) * 0.9;
      if (this.nitroActive) a += this.phys.nitroAccel * Math.max(0, 1 - Math.pow(this.v / top, 4));
      a += 3 * this.draft * Math.max(0, 1 - r);
    } else {
      a = -(1.6 + 0.00042 * this.v * this.v);
      if (this.v > top) a -= (this.v - top) * 0.9;
    }
    if (this.boostTimer > 0 && !brake) a += 8;
    // scraping the barrier slows you down
    a -= this.scrape * this.v * 0.9;
    this.accel = a;
    this.v = Math.max(0, this.v + a * dt);
    this.throttle = damp(this.throttle, gas ? 1 : 0, 10, dt);
    this.braking = brake && this.v > 1;

    // ---- steering: digital buttons become a smooth analog input
    const target = controlsLocked ? 0 : clamp(inp.steer, -1, 1);
    const reversing = target !== 0 && this.steer !== 0 && Math.sign(target) !== Math.sign(this.steer);
    const rate = target === 0 ? 14 : reversing ? 13 : 5.5;
    this.steer = approach(this.steer, target, rate * dt);

    // ---- heading model: the car rotates towards a steering angle that shrinks
    // with speed, and its sideways motion comes from where it is pointing.
    const v = this.v;
    const latCap = (v < 24 ? v * 0.44 : 10.56 + (v - 24) * 0.045) * p.latMax;
    const maxHeading = v > 0.3 ? Math.asin(Math.min(0.55, latCap / Math.max(v, 1))) : 0;
    const targetHeading = this.steer * maxHeading;
    // straighten up a little quicker than turning in, so lane changes settle crisply
    const centring = target === 0;
    const k = centring ? p.turnIn * 2.3 : p.turnIn;
    const yawMax = centring ? p.yawRateMax * 1.8 : p.yawRateMax;
    this.yawRate = clamp((targetHeading - this.heading) * k, -yawMax, yawMax);
    this.heading += this.yawRate * dt;
    // tyres: sideways velocity follows the heading with a short lag
    this.vx = damp(this.vx, v * Math.sin(this.heading), p.grip * 3, dt);
    this.x += this.vx * dt;

    // visual tail-out and tyre stress when cornering hard at speed
    const fast = smoothstep(22, 62, v);
    this.slip = damp(this.slip, this.steer * fast * p.drift, 6, dt);
    // a quick lane change only chirps the tyres; holding the turn makes them howl
    if (Math.abs(target) > 0.5 && !reversing) this.steerHold += dt;
    else this.steerHold = reversing ? 0.25 : 0;
    const cornering = Math.abs(this.steer) * fast * smoothstep(0.2, 0.55, this.steerHold);
    const hardBrake = this.braking && v > 16 ? 0.85 : 0;
    this.skid = damp(this.skid, Math.max(cornering > 0.4 ? cornering : 0, hardBrake), 8, dt);

    const lim = this.limitX;
    this.scrape = 0;
    if (Math.abs(this.x) > lim) {
      const side = Math.sign(this.x);
      this.x = side * lim;
      if (this.vx * side > 0) this.vx = -this.vx * 0.25;
      // glance off the barrier: nose is pushed back towards the road
      if (this.heading * side > 0) this.heading = -this.heading * 0.35;
      this.scrape = clamp(v / 40, 0.2, 1);
    }

    this.s += v * dt;

    // gearbox for audio / HUD
    const ratio = v / (p.vmax * this.speedScale);
    let g = 1;
    for (let i = 1; i < GEARS.length; i++) if (ratio > GEARS[i] + (i < this.gear ? -0.03 : 0.0)) g = i + 1;
    if (g > this.gear) this.shiftEvent = 1;
    this.gear = g;
    const lo = GEARS[g - 1];
    const hi = g < GEARS.length ? GEARS[g] : 1.25;
    const t = clamp((ratio - lo) / (hi - lo), 0, 1);
    const target01 = v < 1 ? 0.14 + this.throttle * 0.18 : 0.3 + 0.7 * t;
    this.rpm = damp(this.rpm, target01, 12, dt);
    this.shiftEvent = Math.max(0, this.shiftEvent - dt * 4);
  }

  addNitro(amount: number): void {
    this.nitro = Math.min(1, this.nitro + amount);
  }

  /** Visual heading offset relative to the road (radians, + = right). */
  get yawOffset(): number {
    return this.heading + this.slip;
  }
}
