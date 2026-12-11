import { describe, expect, it } from 'vitest';
import { Cup, CUP_POINTS } from '../src/game/Cup';
import { ACTIVE_MISSIONS, levelInfo, progressMissions, refillMissions, xpForLevel } from '../src/game/Missions';
import type { RunResult } from '../src/game/Run';
import { Save, sanitize } from '../src/game/Save';

const run = (o: Partial<RunResult> = {}): RunResult => ({
  mode: 'race',
  score: 5000,
  distance: 5000,
  overtakes: 3,
  nearMisses: 2,
  rivals: 0,
  coins: 0,
  scoreCoins: 0,
  rivalCoins: 0,
  place: 2,
  field: 8,
  placeCoins: 0,
  coinMult: 1,
  maxSpeed: 300,
  time: 90,
  maxChain: 4,
  checkpoints: 0,
  traps: [],
  reason: 'finished',
  ...o,
});

describe('missions', () => {
  it('always keeps three distinct missions', () => {
    const { active } = refillMissions([], 0);
    expect(active).toHaveLength(ACTIVE_MISSIONS);
    expect(new Set(active.map((m) => m.id)).size).toBe(ACTIVE_MISSIONS);
  });

  it('completes sum and max missions and replaces them', () => {
    const r = progressMissions(
      [
        { id: 'near', progress: 24 },
        { id: 'speed', progress: 0 },
        { id: 'overtake', progress: 0 },
      ],
      run({ nearMisses: 2, maxSpeed: 365 }),
    );
    expect(r.completed.map((m) => m.id).sort()).toEqual(['near', 'speed']);
    expect(r.active).toEqual([{ id: 'overtake', progress: 3 }]);
  });

  it('pays rewards and XP through the save, with level-ups', () => {
    const save = new Save(null);
    save.data.missions = [
      { id: 'win-race', progress: 0 },
      { id: 'races', progress: 4 },
      { id: 'near', progress: 0 },
    ];
    const coins = save.data.coins;
    const rep = save.applyProgress(run({ place: 1 }), 0);
    expect(rep.completed).toHaveLength(2);
    expect(rep.xp).toBeGreaterThan(200);
    expect(save.data.coins).toBe(coins + rep.bonusCoins);
    expect(save.data.missions).toHaveLength(ACTIVE_MISSIONS);
    expect(rep.levelAfter).toBe(levelInfo(save.data.xp).level);
  });

  it('computes levels from XP', () => {
    expect(levelInfo(0).level).toBe(1);
    expect(levelInfo(xpForLevel(1)).level).toBe(2);
    expect(levelInfo(xpForLevel(1) + xpForLevel(2) - 1).level).toBe(2);
  });

  it('sanitizes stored missions', () => {
    const d = sanitize({ xp: 50, missions: [{ id: 'near', progress: 5 }, { id: 'bogus', progress: 1 }, 'x'] });
    expect(d.xp).toBe(50);
    expect(d.missions[0]).toEqual({ id: 'near', progress: 5 });
    expect(d.missions).toHaveLength(ACTIVE_MISSIONS);
  });
});

describe('championship', () => {
  it('adds points over four rounds and pays the podium', () => {
    const cup = new Cup();
    const field = ['BLAZE', 'NOVA', 'YOU', 'RONIN'];
    for (let i = 0; i < cup.rounds; i++) {
      cup.addRound(field.map((name) => ({ name, color: '#fff', me: name === 'YOU' })));
    }
    expect(cup.done).toBe(true);
    const rows = cup.standings();
    expect(rows[0].name).toBe('BLAZE');
    expect(rows[0].points).toBe(CUP_POINTS[0] * cup.rounds);
    expect(cup.playerPos).toBe(3);
    expect(cup.prize).toBeGreaterThan(0);
  });
});
