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
/** Knockout: distance between elimination gates (m) */
export const KNOCKOUT_GATE = 1000;

/** Speed Trap: cameras on the road, and how far apart they are */
export const TRAP_COUNT = 8;
export const TRAP_SPACING = 750;

/** Thrill Ride: starting clock, time per near miss, crash penalty */
export const THRILL_TIME = 60;
export const THRILL_NEAR_BONUS = 2;
export const THRILL_CRASH = 5;
/** Daily Challenge: coins for the first clear of the day */
export const DAILY_REWARD = 500;
/** Pursuit: escape distance, police units and the coins for getting away */
export const PURSUIT_DISTANCE = 5000;
export const PURSUIT_UNITS = 3;
export const PURSUIT_ESCAPE_COINS = 320;

export type RaceModeId = 'race' | 'knockout' | 'duel' | 'cup';

export interface RaceSetup {
  /** AI opponents */
  racers: number;
  /** race length in metres (Infinity = until eliminated / last one standing) */
  distance: number;
  /** AI pace relative to the player's car */
  pace: number;
  /** civilian traffic on the road? */
  traffic: boolean;
  /** garage coins by finishing place (1st, 2nd, ...) */
  placeCoins: number[];
}

export const RACE_SETUP: Record<RaceModeId, RaceSetup> = {
  // competitors only: an eight-car street race
  race: { racers: 7, distance: 5000, pace: 0.965, traffic: false, placeCoins: [260, 170, 120, 85, 60, 45, 35, 25] },
  knockout: { racers: 5, distance: Infinity, pace: 0.93, traffic: true, placeCoins: [240, 150, 100, 65, 45, 30] },
  duel: { racers: 1, distance: 3000, pace: 0.945, traffic: false, placeCoins: [300, 50] },
  // one championship round (the cup prize is paid at the end)
  cup: { racers: 7, distance: 4000, pace: 0.96, traffic: false, placeCoins: [120, 90, 70, 55, 45, 35, 25, 20] },
};

export const isRaceMode = (m: GameMode): m is RaceModeId => m === 'race' || m === 'knockout' || m === 'duel' || m === 'cup';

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
  /** race modes: finishing place (1 = win), 0 otherwise */
  place: number;
  /** race modes: number of cars in the race */
  field: number;
  placeCoins: number;
  /** 2 when the coin doubler booster was used */
  coinMult: number;
  maxSpeed: number;
  time: number;
  maxChain: number;
  checkpoints: number;
  reason: 'wrecked' | 'timeup' | 'finished' | 'eliminated' | 'busted';
  /** speed trap: km/h through each camera */
  traps: number[];
  /** daily challenge target score (0 = not a daily) */
  target: number;
  /** track the run was on (set by the game) */
  track?: string;
  /** 2 when the XP doubler booster was used */
  xpMult?: number;
  /** daily challenge: coins paid for the first clear today */
  daily?: { cleared: boolean; reward: number; streak: number };
  /** career event result: stars this run, best so far, newly earned stars and their coins */
  career?: { event: string; stars: number; best: number; newStars: number; reward: number };
  /** car mastery after this run: level, the level before, coins for new levels, progress to the next */
  mastery?: { car: string; level: number; prev: number; reward: number; progress: number };
  /** trophies unlocked by this run */
  trophies?: Array<{ name: string; reward: number }>;
  /** championship: standings after this round */
  cup?: { round: number; rounds: number; rows: Array<{ name: string; color: string; me: boolean; points: number; last: number }>; done: boolean; pos: number; prize: number };
  /** race modes: final running order */
  order?: Array<{ name: string; color: string; me: boolean; out: boolean }>;
}

/** Score, combo chain, lives / timer and difficulty for a single race. */
export class Run {
  score = 0;
  distance = 0;
  overtakes = 0;
  /** crash shield booster charges */
  shield = 0;
  /** coin multiplier (coin doubler booster) */
  coinMult = 1;
  /** XP multiplier (XP doubler booster) */
  xpMult = 1;
  /** finishing-place coin multiplier from the AI difficulty */
  placeMult = 1;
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
  /** race modes: final place once known */
  place = 0;
  racersPassed = 0;
  /** speed trap readings (km/h) */
  traps: number[] = [];
  /** daily challenge: target score (0 otherwise) */
  target = 0;
  /** pursuit: the busted meter (1 = caught) */
  heat = 0;

  constructor(readonly mode: GameMode, readonly startS: number) {
    if (mode === 'nearmiss') this.timeLeft = THRILL_TIME;
    this.nextCheckpoint = startS + (mode === 'speedtrap' ? TRAP_SPACING : CHECKPOINT_SPACING);
  }

  /** Speed Trap: returns the points scored when passing the next camera, 0 otherwise. */
  checkTrap(s: number, kmh: number): number {
    if (this.mode !== 'speedtrap' || s < this.nextCheckpoint || this.traps.length >= TRAP_COUNT) return 0;
    this.traps.push(Math.round(kmh));
    this.nextCheckpoint += TRAP_SPACING;
    const pts = Math.round(kmh * 10 * this.multiplier);
    this.score += pts;
    this.bump(2);
    return pts;
  }

  get trapsDone(): boolean {
    return this.traps.length >= TRAP_COUNT;
  }

  get multiplier(): number {
    return 1 + Math.min(this.chain, 40) * 0.1;
  }

  /** 0..1 difficulty ramp. */
  get difficulty(): number {
    if (this.mode === 'timeattack') return clamp(0.15 + this.elapsed / 200, 0, 0.85);
    if (this.mode === 'nearmiss') return clamp(0.65 + this.elapsed / 240, 0, 1);
    if (isRaceMode(this.mode)) return clamp(0.2 + this.distance / 9000, 0, 0.7);
    return clamp((0.6 * this.elapsed) / 140 + (0.4 * this.distance) / 12000, 0, 1);
  }

  trafficParams(cap: number): TrafficParams {
    const d = this.difficulty;
    const race = isRaceMode(this.mode);
    if (race && !RACE_SETUP[this.mode as RaceModeId].traffic) return { count: 0, minV: 20, maxV: 30, laneChange: 0, heavyBias: 0 };
    return {
      count: Math.round(lerp(race ? 7 : 10, race ? cap * 0.65 : cap, d)),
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
    if ((this.mode === 'timeattack' || this.mode === 'nearmiss') && !this.over) {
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

  /** Seconds a near miss adds to the clock (Thrill Ride), 0 otherwise. */
  get nearMissTime(): number {
    return this.mode === 'nearmiss' ? THRILL_NEAR_BONUS : 0;
  }

  onNearMiss(): number {
    this.nearMisses++;
    if (this.mode === 'nearmiss') this.timeLeft += THRILL_NEAR_BONUS;
    const pts = Math.round((this.mode === 'nearmiss' ? 750 : 250) * this.multiplier);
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

  /** Overtaking an AI racer. */
  onRacerPass(): number {
    this.racersPassed++;
    this.overtakes++;
    const pts = Math.round(400 * this.multiplier);
    this.score += pts;
    this.bump(2);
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
    if (isRaceMode(this.mode) || this.mode === 'speedtrap' || this.mode === 'pursuit') return false; // a crash only costs time
    if (this.mode === 'timeattack') {
      this.timeLeft = Math.max(0, this.timeLeft - 3);
      return false;
    }
    if (this.mode === 'nearmiss') {
      this.timeLeft = Math.max(0, this.timeLeft - THRILL_CRASH);
      return false;
    }
    this.hearts = Math.max(0, this.hearts - 1);
    return this.hearts === 0;
  }

  result(reason: RunResult['reason']): RunResult {
    const scoreCoins = Math.floor(this.score / SCORE_PER_COIN);
    const rivalCoins = this.rivals * RIVAL_COINS;
    const setup = isRaceMode(this.mode) ? RACE_SETUP[this.mode] : null;
    const field = setup ? setup.racers + 1 : 0;
    let placeCoins = setup && this.place > 0 ? Math.round(setup.placeCoins[Math.min(setup.placeCoins.length - 1, this.place - 1)] * this.placeMult) : 0;
    if (this.mode === 'pursuit' && reason === 'finished') placeCoins = Math.round(PURSUIT_ESCAPE_COINS * this.placeMult);
    return {
      mode: this.mode,
      score: Math.floor(this.score),
      distance: this.distance,
      overtakes: this.overtakes,
      nearMisses: this.nearMisses,
      rivals: this.rivals,
      coins: (scoreCoins + rivalCoins + placeCoins) * this.coinMult,
      coinMult: this.coinMult,
      scoreCoins,
      rivalCoins,
      place: this.place,
      field,
      placeCoins,
      maxSpeed: this.maxSpeed,
      time: this.elapsed,
      maxChain: this.maxChain,
      checkpoints: this.checkpoints,
      traps: [...this.traps],
      target: this.target,
      xpMult: this.xpMult,
      reason,
    };
  }
}
