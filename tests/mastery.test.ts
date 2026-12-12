import { describe, expect, it } from 'vitest';
import { MASTERY_KM, MASTERY_MAX, masteryLevel, masteryProgress, masteryReward } from '../src/game/Mastery';
import { PURSUIT_ESCAPE_COINS, Run } from '../src/game/Run';
import { Save, sanitize } from '../src/game/Save';
import { GAME_MODES } from '../src/game/Save';

const mem = (): Storage => {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
};

describe('car mastery', () => {
  it('levels follow the kilometre thresholds', () => {
    expect(masteryLevel(0)).toBe(1);
    expect(masteryLevel(MASTERY_KM[1] * 1000 - 1)).toBe(1);
    expect(masteryLevel(MASTERY_KM[1] * 1000)).toBe(2);
    expect(masteryLevel(1e9)).toBe(MASTERY_MAX);
    expect(masteryProgress(1e9)).toBe(1);
    const mid = ((MASTERY_KM[1] + MASTERY_KM[2]) / 2) * 1000;
    expect(masteryProgress(mid)).toBeCloseTo(0.5, 5);
  });

  it('pays once for every level reached, and persists through sanitize', () => {
    const save = new Save(mem());
    const coins = save.data.coins;
    const r1 = save.recordMastery('vortex', 3000);
    expect(r1.level).toBe(1);
    expect(r1.reward).toBe(0);
    // jump two levels in one long run
    const r2 = save.recordMastery('vortex', 8000);
    expect(r2.prev).toBe(1);
    expect(r2.level).toBe(3);
    expect(r2.reward).toBe(masteryReward(2) + masteryReward(3));
    expect(save.data.coins).toBe(coins + r2.reward);
    const back = sanitize(JSON.parse(JSON.stringify(save.data)));
    expect(back.mastery.vortex).toBe(11000);
    // unknown cars and junk are dropped
    const junk = sanitize({ mastery: { nope: 5000, vortex: 'x', kaze: -4 } });
    expect(junk.mastery).toEqual({});
  });
});

describe('pursuit', () => {
  it('is a selectable mode with its own best score', () => {
    expect(GAME_MODES).toContain('pursuit');
    expect(sanitize({}).best.pursuit).toBe(0);
  });

  it('a crash never ends the chase by itself, and escaping pays the bonus', () => {
    const run = new Run('pursuit', 0);
    for (let i = 0; i < 6; i++) {
      run.invuln = 0;
      expect(run.onCrash()).toBe(false);
    }
    run.place = 1;
    const escaped = run.result('finished');
    expect(escaped.placeCoins).toBe(PURSUIT_ESCAPE_COINS);
    const busted = run.result('busted');
    expect(busted.placeCoins).toBe(0);
  });
});
