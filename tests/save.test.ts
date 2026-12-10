import { describe, expect, it } from 'vitest';
import { Save, defaultSave, sanitize, type StorageLike } from '../src/game/Save';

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
