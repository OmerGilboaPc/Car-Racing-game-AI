import { describe, expect, it } from 'vitest';
import { Save, defaultSave, sanitize, type StorageLike } from '../src/game/Save';
import { UPGRADE_MAX, carById, carPhysics, upgradeCost } from '../src/game/cars';

class MemStorage implements StorageLike {
  map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

describe('save data', () => {
  it('sanitizes garbage to defaults', () => {
    expect(sanitize(null)).toEqual(defaultSave());
    expect(sanitize('nope')).toEqual(defaultSave());
    const d = sanitize({ coins: -50, unlocked: ['kaze', 5, null], selected: 'phantom', mode: 'drift', best: { endless: 'x', timeattack: 1200.7 }, settings: { master: 7, quality: 'ultra', atmosphere: 'night', shake: false } });
    expect(d.coins).toBe(0);
    expect(d.unlocked).toEqual(['vortex', 'kaze']);
    expect(d.selected).toBe('vortex'); // phantom not unlocked
    expect(d.mode).toBe('endless');
    expect(d.best.endless).toBe(0);
    expect(d.best.timeattack).toBe(1200);
    expect(d.settings.master).toBe(1);
    expect(d.settings.quality).toBe('auto');
    expect(d.settings.atmosphere).toBe('night');
    expect(d.settings.shake).toBe(false);
  });

  it('persists, unlocks and records best scores', () => {
    const mem = new MemStorage();
    const s = new Save(mem);
    expect(s.unlock('kaze', 350)).toBe(false);
    expect(s.recordRun('endless', 5000, 400, 2500)).toBe(true);
    expect(s.data.coins).toBe(400);
    expect(s.unlock('kaze', 350)).toBe(true);
    expect(s.data.coins).toBe(50);
    s.select('kaze');
    expect(s.recordRun('endless', 4000, 10, 100)).toBe(false);
    const again = new Save(mem);
    expect(again.data.selected).toBe('kaze');
    expect(again.data.best.endless).toBe(5000);
    expect(again.data.coins).toBe(60);
    expect(again.isUnlocked('kaze')).toBe(true);
  });

  it('survives corrupted or failing storage', () => {
    const mem = new MemStorage();
    mem.setItem('streetrush.save.v1', '{not json');
    expect(new Save(mem).data.coins).toBe(0);
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
    };
    const s = new Save(throwing);
    expect(() => s.recordRun('timeattack', 10, 1, 1)).not.toThrow();
    expect(new Save(null).data.selected).toBe('vortex');
  });

  it('reset keeps settings', () => {
    const s = new Save(new MemStorage());
    s.data.settings.muted = true;
    s.recordRun('endless', 100, 1000, 1);
    s.reset();
    expect(s.data.coins).toBe(0);
    expect(s.data.settings.muted).toBe(true);
  });
});

describe('garage upgrades', () => {
  it('buys levels up to the cap, charging coins, only for owned cars', () => {
    const save = new Save(null);
    save.data.coins = 100000;
    expect(save.upgrade('apex', 'engine')).toBe(false); // not owned
    const start = save.data.coins;
    expect(save.upgrade('vortex', 'engine')).toBe(true);
    expect(save.data.coins).toBe(start - upgradeCost(carById('vortex'), 0));
    expect(save.upgrade('vortex', 'engine')).toBe(true);
    for (let i = 2; i < UPGRADE_MAX; i++) expect(save.upgrade('vortex', 'engine')).toBe(true);
    expect(save.upgrade('vortex', 'engine')).toBe(false); // maxed
    expect(save.upgradesOf('vortex')).toEqual({ engine: UPGRADE_MAX, turbo: 0, nitro: 0, boost: 0, handling: 0, aero: 0, weight: 0 });
  });

  it('refuses when coins are short', () => {
    const save = new Save(null);
    save.data.coins = 10;
    expect(save.upgrade('vortex', 'nitro')).toBe(false);
    expect(save.data.coins).toBe(10);
  });

  it('sanitizes stored levels', () => {
    const d = sanitize({ upgrades: { vortex: { engine: 9, nitro: -2, handling: 'x' }, bogus: { engine: 1 } } });
    expect(d.upgrades.vortex).toEqual({ engine: UPGRADE_MAX, turbo: 0, nitro: 0, boost: 0, handling: 0, aero: 0, weight: 0 });
    expect(d.upgrades.bogus).toBeUndefined();
  });

  it('upgrades make the car faster and grippier', () => {
    const base = carPhysics(carById('vortex'));
    const up = carPhysics(carById('vortex'), { engine: 5, turbo: 5, nitro: 5, boost: 5, handling: 5, aero: 5, weight: 5 });
    expect(up.vmax).toBeGreaterThan(base.vmax * 1.06);
    expect(up.accel).toBeGreaterThan(base.accel);
    expect(up.nitroSeconds).toBeGreaterThan(base.nitroSeconds);
    expect(up.grip).toBeGreaterThan(base.grip);
    expect(up.nitroTop).toBeGreaterThan(base.nitroTop);
  });
});

describe('boosters', () => {
  it('buys, equips and consumes boosters', () => {
    const save = new Save(null);
    save.data.coins = 1000;
    save.data.boosters = { launch: 0, tank: 0, shield: 0, overdrive: 0, coins: 0, xp: 0 };
    expect(save.toggleBooster('shield')).toBe(false); // none owned
    expect(save.buyBooster('shield')).toBe(true);
    expect(save.buyBooster('shield')).toBe(true);
    expect(save.toggleBooster('shield')).toBe(true);
    expect(save.consumeBoosters()).toEqual(['shield']);
    expect(save.data.boosters.shield).toBe(1);
    expect(save.data.equipped).toEqual(['shield']); // still one left: stays equipped
    expect(save.consumeBoosters()).toEqual(['shield']);
    expect(save.data.equipped).toEqual([]);
    expect(save.consumeBoosters()).toEqual([]);
  });

  it('sanitizes stored boosters', () => {
    const d = sanitize({ boosters: { launch: 99, tank: -1 }, equipped: ['shield', 'nope', 3] });
    expect(d.boosters.launch).toBe(9);
    expect(d.boosters.tank).toBe(0);
    expect(d.equipped).toEqual(['shield']);
  });
});
