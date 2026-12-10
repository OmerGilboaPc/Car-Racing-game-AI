import { ATMOSPHERE_IDS, type AtmosphereId } from '../world/Atmosphere';
import { TRACKS, type TrackId } from '../world/Track';
import type { QualityLevel } from '../core/Engine';
import { CARS, UPGRADE_KINDS, UPGRADE_MAX, carById, noUpgrades, upgradeCost, type UpgradeKind, type UpgradeLevels } from './cars';

export type GameMode = 'endless' | 'timeattack' | 'race' | 'knockout' | 'duel';
export const GAME_MODES: readonly GameMode[] = ['race', 'duel', 'knockout', 'endless', 'timeattack'];
export type RaceMode = 'race' | 'knockout' | 'duel';

export interface Settings {
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
  quality: 'auto' | QualityLevel;
  autoThrottle: boolean;
  shake: boolean;
  showFps: boolean;
  /** 'auto' = each track's own time of day */
  atmosphere: 'auto' | AtmosphereId;
  battery: boolean;
}

export interface SaveData {
  version: 1;
  coins: number;
  unlocked: string[];
  selected: string;
  mode: GameMode;
  best: Record<GameMode, number>;
  /** best finishing place in the race modes (0 = never finished) */
  bestPlace: Record<RaceMode, number>;
  track: TrackId;
  /** garage upgrade levels per car id */
  upgrades: Record<string, UpgradeLevels>;
  wins: number;
  bestDistance: number;
  totalRaces: number;
  totalCoins: number;
  settings: Settings;
}

const KEY = 'streetrush.save.v1';

export const defaultSettings = (): Settings => ({
  master: 0.8,
  music: 0.55,
  sfx: 0.85,
  muted: false,
  quality: 'auto',
  autoThrottle: false,
  shake: true,
  showFps: false,
  atmosphere: 'auto',
  battery: false,
});

export const defaultSave = (): SaveData => ({
  version: 1,
  coins: 0,
  unlocked: ['vortex'],
  selected: 'vortex',
  mode: 'endless',
  best: { endless: 0, timeattack: 0, race: 0, knockout: 0, duel: 0 },
  bestPlace: { race: 0, knockout: 0, duel: 0 },
  track: 'coast',
  upgrades: {},
  wins: 0,
  bestDistance: 0,
  totalRaces: 0,
  totalCoins: 0,
  settings: defaultSettings(),
});

/** Merge untrusted stored data onto defaults, keeping only valid fields. */
export function sanitize(raw: unknown): SaveData {
  const d = defaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<SaveData>;
  const num = (v: unknown, fallback: number, min = 0, max = 1e12): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  d.coins = Math.floor(num(r.coins, 0));
  if (Array.isArray(r.unlocked)) d.unlocked = Array.from(new Set(['vortex', ...r.unlocked.filter((x) => typeof x === 'string')]));
  if (typeof r.selected === 'string' && d.unlocked.includes(r.selected)) d.selected = r.selected;
  if (typeof r.mode === 'string' && GAME_MODES.includes(r.mode)) d.mode = r.mode;
  if (r.best && typeof r.best === 'object') {
    for (const m of GAME_MODES) d.best[m] = Math.floor(num((r.best as Partial<Record<GameMode, unknown>>)[m], 0));
  }
  if (r.bestPlace && typeof r.bestPlace === 'object') {
    for (const m of ['race', 'knockout', 'duel'] as const) d.bestPlace[m] = Math.floor(num((r.bestPlace as Partial<Record<RaceMode, unknown>>)[m], 0, 0, 8));
  }
  if (r.upgrades && typeof r.upgrades === 'object') {
    for (const c of CARS) {
      const u = (r.upgrades as Record<string, Partial<Record<UpgradeKind, unknown>>>)[c.id];
      if (!u || typeof u !== 'object') continue;
      const lv = noUpgrades();
      for (const k of UPGRADE_KINDS) lv[k] = Math.floor(num(u[k], 0, 0, UPGRADE_MAX));
      d.upgrades[c.id] = lv;
    }
  }
  d.wins = Math.floor(num(r.wins, 0));
  if (typeof r.track === 'string' && TRACKS.some((t) => t.id === r.track)) d.track = r.track;
  d.bestDistance = num(r.bestDistance, 0);
  d.totalRaces = Math.floor(num(r.totalRaces, 0));
  d.totalCoins = Math.floor(num(r.totalCoins, 0));
  const s = r.settings as Partial<Settings> | undefined;
  if (s && typeof s === 'object') {
    d.settings.master = num(s.master, d.settings.master, 0, 1);
    d.settings.music = num(s.music, d.settings.music, 0, 1);
    d.settings.sfx = num(s.sfx, d.settings.sfx, 0, 1);
    d.settings.muted = !!s.muted;
    if (s.quality === 'auto' || s.quality === 'low' || s.quality === 'medium' || s.quality === 'high') d.settings.quality = s.quality;
    d.settings.autoThrottle = !!s.autoThrottle;
    d.settings.shake = s.shake !== false;
    d.settings.showFps = !!s.showFps;
    d.settings.battery = !!s.battery;
    if (s.atmosphere === 'auto' || ATMOSPHERE_IDS.includes(s.atmosphere as AtmosphereId)) d.settings.atmosphere = s.atmosphere as 'auto' | AtmosphereId;
  }
  return d;
}

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/** Persistent progress, resilient to unavailable/blocked localStorage (private mode). */
export class Save {
  data: SaveData;
  private storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? Save.detectStorage() : storage;
    let raw: unknown = null;
    try {
      const txt = this.storage?.getItem(KEY);
      raw = txt ? JSON.parse(txt) : null;
    } catch {
      raw = null;
    }
    this.data = sanitize(raw);
  }

  private static detectStorage(): StorageLike | null {
    try {
      const s = window.localStorage;
      const k = '__sr_test__';
      s.setItem(k, '1');
      s.removeItem(k);
      return s;
    } catch {
      return null;
    }
  }

  persist(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* quota or private mode: keep playing without persistence */
    }
  }

  isUnlocked(id: string): boolean {
    return this.data.unlocked.includes(id);
  }

  upgradesOf(id: string): UpgradeLevels {
    return { ...noUpgrades(), ...this.data.upgrades[id] };
  }

  /** Buy the next level of an upgrade for an owned car. */
  upgrade(id: string, kind: UpgradeKind): boolean {
    if (!this.isUnlocked(id)) return false;
    const lv = this.upgradesOf(id);
    if (lv[kind] >= UPGRADE_MAX) return false;
    const cost = upgradeCost(carById(id), lv[kind]);
    if (this.data.coins < cost) return false;
    this.data.coins -= cost;
    lv[kind]++;
    this.data.upgrades[id] = lv;
    this.persist();
    return true;
  }

  /** Try to buy a car; returns true on success. */
  unlock(id: string, price: number): boolean {
    if (this.isUnlocked(id)) return true;
    if (this.data.coins < price) return false;
    this.data.coins -= price;
    this.data.unlocked.push(id);
    this.persist();
    return true;
  }

  select(id: string): void {
    if (!this.isUnlocked(id)) return;
    this.data.selected = id;
    this.persist();
  }

  /** Record a finished run; returns true if it is a new best. */
  recordRun(mode: GameMode, score: number, coins: number, distance: number, place = 0): boolean {
    const d = this.data;
    if (place > 0 && (mode === 'race' || mode === 'knockout' || mode === 'duel')) {
      if (place === 1) d.wins += 1;
      const isBestPlace = d.bestPlace[mode] === 0 || place < d.bestPlace[mode];
      if (isBestPlace) d.bestPlace[mode] = place;
    }
    d.coins += coins;
    d.totalCoins += coins;
    d.totalRaces += 1;
    d.bestDistance = Math.max(d.bestDistance, distance);
    const isBest = score > d.best[mode];
    if (isBest) d.best[mode] = Math.floor(score);
    this.persist();
    return isBest;
  }

  reset(): void {
    const settings = this.data.settings;
    this.data = defaultSave();
    this.data.settings = settings;
    this.persist();
  }
}
