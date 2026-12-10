import { clamp, lerp } from '../core/math';
import type { GameMode } from './Save';
import type { TrafficParams } from './Traffic';

export const CHAIN_WINDOW = 3.5;
export const START_TIME = 45;
export const CHECKPOINT_SPACING = 1200;
export const MAX_HEARTS = 3;
/** points per garage coin */
export const SCORE_PER_COIN = 300;
/** garage coins for every rival beaten */
export const RIVAL_COINS = 25;

export interface RunResult {
  mode: GameMode;
  score: number;
  distance: number;
  overtakes: number;
  nearMisses: number;
  rivals: number;
  /** garage coins earned by this run (scoreCoins + rivalCoins) */
  coins: number;
  scoreCoins: number;
  rivalCoins: number;
  maxSpeed: number;
  time: number;
  maxChain: number;
  checkpoints: number;
  reason: 'wrecked' | 'timeup';
}

/** Score, combo chain, lives / timer and difficulty for a single race. */
export class Run {
  score = 0;
  distance = 0;
  overtakes = 0;
  nearMisses = 0;
  rivals = 0;
  chain = 0;
  chainTimer = 0;
  maxChain = 0;
  hearts = MAX_HEARTS;
  invuln = 0;
  elapsed = 0;
  maxSpeed = 0;
  timeLeft = START_TIME;
  checkpoints = 0;
  nextCheckpoint = CHECKPOINT_SPACING;
  over = false;

  constructor(readonly mode: GameMode, readonly startS: number) {
    this.nextCheckpoint = startS + CHECKPOINT_SPACING;
  }

  get multiplier(): number {
    return 1 + Math.min(this.chain, 40) * 0.1;
  }

  /** 0..1 difficulty ramp. */
  get difficulty(): number {
    if (this.mode === 'timeattack') return clamp(0.15 + this.elapsed / 200, 0, 0.85);
    return clamp((0.6 * this.elapsed) / 140 + (0.4 * this.distance) / 12000, 0, 1);
  }

  trafficParams(cap: number): TrafficParams {
    const d = this.difficulty;
    return {
      count: Math.round(lerp(10, cap, d)),
      minV: lerp(17, 25, d),
      maxV: lerp(28, 37, d),
      laneChange: lerp(0.02, 0.1, d),
      heavyBias: d,
    };
  }

  private bump(amount: number): void {
    this.chain += amount;
    this.chainTimer = CHAIN_WINDOW;
    this.maxChain = Math.max(this.maxChain, this.chain);
  }

  /** Advance time. Returns 'timeup' when time attack expires. */
  tick(dt: number, metres: number, speedKmh: number): 'timeup' | null {
    this.elapsed += dt;
    this.distance += metres;
    this.maxSpeed = Math.max(this.maxSpeed, speedKmh);
    this.score += metres * this.multiplier;
    if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);
    if (this.chainTimer > 0) {
      this.chainTimer -= dt;
      if (this.chainTimer <= 0) {
        this.chainTimer = 0;
        this.chain = 0;
      }
    }
    if (this.mode === 'timeattack' && !this.over) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) return 'timeup';
    }
    return null;
  }

  onOvertake(): number {
    this.overtakes++;
    const pts = Math.round(100 * this.multiplier);
    this.score += pts;
    this.bump(1);
    return pts;
  }

  onNearMiss(): number {
    this.nearMisses++;
    const pts = Math.round(250 * this.multiplier);
    this.score += pts;
    this.bump(2);
    return pts;
  }

  onRival(): number {
    this.rivals++;
    const pts = Math.round(1500 * this.multiplier);
    this.score += pts;
    this.bump(4);
    return pts;
  }

  /** Returns seconds added when passing a checkpoint at distance s (time attack). */
  checkCheckpoint(s: number): number {
    if (this.mode !== 'timeattack' || s < this.nextCheckpoint) return 0;
    this.checkpoints++;
    this.nextCheckpoint += CHECKPOINT_SPACING;
    const bonus = Math.max(8, 17 - this.checkpoints);
    this.timeLeft += bonus;
    this.score += 500 * this.checkpoints;
    return bonus;
  }

  /** Apply a crash. Returns true if the run is over (no hearts left). */
  onCrash(): boolean {
    this.chain = 0;
    this.chainTimer = 0;
    if (this.invuln > 0) return false;
    this.invuln = 2.2;
    if (this.mode === 'timeattack') {
      this.timeLeft = Math.max(0, this.timeLeft - 3);
      return false;
    }
    this.hearts = Math.max(0, this.hearts - 1);
    return this.hearts === 0;
  }

  result(reason: RunResult['reason']): RunResult {
    const scoreCoins = Math.floor(this.score / SCORE_PER_COIN);
    const rivalCoins = this.rivals * RIVAL_COINS;
    return {
      mode: this.mode,
      score: Math.floor(this.score),
      distance: this.distance,
      overtakes: this.overtakes,
      nearMisses: this.nearMisses,
      rivals: this.rivals,
      coins: scoreCoins + rivalCoins,
      scoreCoins,
      rivalCoins,
      maxSpeed: this.maxSpeed,
      time: this.elapsed,
      maxChain: this.maxChain,
      checkpoints: this.checkpoints,
      reason,
    };
  }
}
