import { describe, expect, it } from 'vitest';
import { CHAIN_WINDOW, CHECKPOINT_SPACING, MAX_HEARTS, RIVAL_COINS, Run, SCORE_PER_COIN, START_TIME } from '../src/game/Run';

describe('run scoring', () => {
  it('scores distance and builds a decaying combo chain', () => {
    const r = new Run('endless', 0);
    r.tick(1, 100, 100);
    expect(r.score).toBeCloseTo(100);
    expect(r.onOvertake()).toBe(100);
    expect(r.multiplier).toBeCloseTo(1.1);
    expect(r.onNearMiss()).toBe(275);
    expect(r.chain).toBe(3);
    r.tick(CHAIN_WINDOW + 0.1, 0, 0);
    expect(r.chain).toBe(0);
    expect(r.multiplier).toBe(1);
    expect(r.maxChain).toBe(3);
  });

  it('caps the multiplier', () => {
    const r = new Run('endless', 0);
    for (let i = 0; i < 100; i++) r.onOvertake();
    expect(r.multiplier).toBeCloseTo(5);
  });

  it('endless ends after losing all hearts, with invulnerability between hits', () => {
    const r = new Run('endless', 0);
    expect(r.onCrash()).toBe(false);
    expect(r.hearts).toBe(MAX_HEARTS - 1);
    // still invulnerable: no extra damage
    expect(r.onCrash()).toBe(false);
    expect(r.hearts).toBe(MAX_HEARTS - 1);
    r.tick(3, 0, 0);
    expect(r.onCrash()).toBe(false);
    r.tick(3, 0, 0);
    expect(r.onCrash()).toBe(true);
    expect(r.hearts).toBe(0);
  });

  it('time attack: checkpoints add time, crashes cost time, timer expires', () => {
    const r = new Run('timeattack', 50);
    expect(r.timeLeft).toBe(START_TIME);
    expect(r.checkCheckpoint(50 + CHECKPOINT_SPACING - 1)).toBe(0);
    const bonus = r.checkCheckpoint(50 + CHECKPOINT_SPACING + 1);
    expect(bonus).toBeGreaterThan(0);
    expect(r.timeLeft).toBe(START_TIME + bonus);
    expect(r.nextCheckpoint).toBe(50 + CHECKPOINT_SPACING * 2);
    expect(r.onCrash()).toBe(false);
    expect(r.timeLeft).toBe(START_TIME + bonus - 3);
    expect(r.tick(1000, 0, 0)).toBe('timeup');
  });

  it('checkpoint bonus shrinks but never below 8 s', () => {
    const r = new Run('timeattack', 0);
    let last = Infinity;
    for (let i = 1; i <= 20; i++) {
      const b = r.checkCheckpoint(i * CHECKPOINT_SPACING + 1);
      expect(b).toBeLessThanOrEqual(last);
      expect(b).toBeGreaterThanOrEqual(8);
      last = b;
    }
  });

  it('difficulty ramps up and drives traffic parameters', () => {
    const r = new Run('endless', 0);
    const easy = r.trafficParams(26);
    r.tick(200, 15000, 250);
    const hard = r.trafficParams(26);
    expect(r.difficulty).toBe(1);
    expect(hard.count).toBeGreaterThan(easy.count);
    expect(hard.count).toBeLessThanOrEqual(26);
    expect(hard.maxV).toBeGreaterThan(easy.maxV);
  });

  it('pays garage coins from score and beaten rivals', () => {
    const r = new Run('endless', 0);
    r.tick(1, 4600, 100);
    r.onRival();
    r.onOvertake();
    const res = r.result('wrecked');
    expect(res.scoreCoins).toBe(Math.floor(res.score / SCORE_PER_COIN));
    expect(res.rivalCoins).toBe(RIVAL_COINS);
    expect(res.coins).toBe(res.scoreCoins + res.rivalCoins);
    expect(res.coins).toBeGreaterThan(0);
  });
});
