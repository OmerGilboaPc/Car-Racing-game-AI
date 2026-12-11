import { describe, expect, it } from 'vitest';
import { CAREER, CAREER_EVENTS, MAX_STARS, eventById, starsFor, tierOpen } from '../src/game/Career';
import { LOGIN_REWARDS } from '../src/game/LoginReward';
import { customCost, sanitizeCustom, PAINT_COLORS, FINISHES } from '../src/game/paint';
import { CARS, UPGRADE_KINDS, carClass, noUpgrades, performanceIndex, upgradedSpec } from '../src/game/cars';
import { CAR_DESIGNS } from '../src/vehicles/designs';
import { TRACKS } from '../src/world/Track';
import type { RunResult } from '../src/game/Run';
import { Save, sanitize } from '../src/game/Save';

const run = (o: Partial<RunResult> = {}): RunResult => ({
  mode: 'race', score: 0, distance: 4000, overtakes: 0, nearMisses: 0, rivals: 0, coins: 0, scoreCoins: 0, rivalCoins: 0,
  place: 1, field: 8, placeCoins: 0, coinMult: 1, maxSpeed: 300, time: 60, maxChain: 0, checkpoints: 0, traps: [], target: 0,
  reason: 'finished', ...o,
});

describe('career', () => {
  it('has 25 unique events on real tracks with rising tiers', () => {
    expect(CAREER_EVENTS).toHaveLength(25);
    expect(MAX_STARS).toBe(75);
    expect(new Set(CAREER_EVENTS.map((e) => e.id)).size).toBe(25);
    for (const e of CAREER_EVENTS) expect(TRACKS.some((t) => t.id === e.track)).toBe(true);
    for (let i = 1; i < CAREER.length; i++) expect(CAREER[i].need).toBeGreaterThan(CAREER[i - 1].need);
  });

  it('scores stars by place or score', () => {
    const race = eventById('r1')!;
    expect(starsFor(race, run({ place: 1 }))).toBe(3);
    expect(starsFor(race, run({ place: 3 }))).toBe(1);
    expect(starsFor(race, run({ place: 5 }))).toBe(0);
    const score = eventById('r2')!;
    expect(starsFor(score, run({ mode: 'endless', place: 0, score: 12500, reason: 'wrecked' }))).toBe(2);
  });

  it('keeps the best stars, pays only new ones and opens tiers', () => {
    const s = new Save(null);
    const c0 = s.data.coins;
    const e = eventById('r1')!;
    expect(s.recordEvent(e, run({ place: 3 })).newStars).toBe(1);
    expect(s.recordEvent(e, run({ place: 4 })).newStars).toBe(0);
    const best = s.recordEvent(e, run({ place: 1 }));
    expect(best.newStars).toBe(2);
    expect(s.data.career.r1).toBe(3);
    expect(s.data.coins).toBe(c0 + 3 * CAREER[0].coins);
    expect(tierOpen(CAREER[1], s.data.career)).toBe(false);
    expect(sanitize(JSON.parse(JSON.stringify(s.data))).career).toEqual({ r1: 3 });
    expect(sanitize({ career: { r1: 9, zz: 2 } }).career).toEqual({ r1: 3 });
  });
});

describe('daily login reward', () => {
  it('pays once a day, grows with the streak and resets after a gap', () => {
    const s = new Save(null);
    expect(s.claimLogin('2026-12-10')!.day).toBe(0);
    expect(s.claimLogin('2026-12-10')).toBeNull();
    expect(s.claimLogin('2026-12-11')!.day).toBe(1);
    expect(s.claimLogin('2026-12-12')!.reward).toEqual(LOGIN_REWARDS[2]);
    expect(s.loginPending('2026-12-12')).toBe(false);
    expect(s.claimLogin('2026-12-15')!.day).toBe(0);
  });
});

describe('paint shop', () => {
  it('charges only for changed parts and validates stored jobs', () => {
    const red = PAINT_COLORS[0].hex;
    expect(customCost({}, { paint: red })).toBeGreaterThan(0);
    expect(customCost({ paint: red }, { paint: red })).toBe(0);
    expect(customCost({}, { finish: 'chrome' })).toBe(FINISHES.find((f) => f.id === 'chrome')!.price);
    expect(sanitizeCustom({ paint: '#123456', finish: 'gold', neon: 7 })).toBeNull();
    const s = new Save(null);
    s.data.coins = 1000;
    expect(s.applyCustom('vortex', { paint: red, finish: 'matte' })).toBe(true);
    expect(s.data.coins).toBe(1000 - customCost({}, { paint: red, finish: 'matte' }));
    expect(s.applyCustom('omega', { paint: red })).toBe(false); // not owned
  });
});

describe('cars and upgrades', () => {
  it('every car has a design and a class; upgrades raise the class', () => {
    expect(CARS.length).toBe(18);
    for (const c of CARS) {
      expect(CAR_DESIGNS[c.id]).toBeDefined();
      const max = noUpgrades();
      for (const k of UPGRADE_KINDS) max[k] = 6;
      expect(performanceIndex(upgradedSpec(c, max))).toBeGreaterThan(performanceIndex(c));
    }
    expect(carClass(performanceIndex(CARS[0])).id).toBe('D');
    expect(carClass(999).id).toBe('S+');
  });
});
