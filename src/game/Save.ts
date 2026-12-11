import { ATMOSPHERE_IDS, type AtmosphereId } from '../world/Atmosphere';
import { TRACKS, type TrackId } from '../world/Track';
import type { QualityLevel } from '../core/Engine';
import { ACTIVE_MISSIONS, levelInfo, missionById, progressMissions, refillMissions, runXp, type MissionReport, type MissionState } from './Missions';
import type { RunResult } from './Run';
import { TROPHIES, newTrophies } from './Trophies';
import { customCost, sanitizeCustom, type CarCustom } from './paint';
import { CAREER_EVENTS, starsFor, tierOf, type CareerEvent } from './Career';
import { LOGIN_REWARDS, type LoginReward } from './LoginReward';
import { DAILY_REWARD } from './Run';
import { dayKey, prevDayKey } from './Daily';
import { masteryLevel, masteryProgress, masteryReward } from './Mastery';
import { BOOSTER_IDS, BOOSTER_MAX, BOOSTERS, type BoosterId } from './boosters';
import { CARS, UPGRADE_KINDS, UPGRADE_MAX, carById, noUpgrades, upgradeCost, type UpgradeKind, type UpgradeLevels } from './cars';

export type GameMode = 'endless' | 'timeattack' | 'race' | 'knockout' | 'duel' | 'cup' | 'speedtrap' | 'nearmiss' | 'daily' | 'pursuit';
export const GAME_MODES: readonly GameMode[] = ['daily', 'race', 'cup', 'duel', 'pursuit', 'knockout', 'speedtrap', 'nearmiss', 'endless', 'timeattack'];
export type RaceMode = 'race' | 'knockout' | 'duel' | 'cup';
const RACE_MODES: readonly RaceMode[] = ['race', 'knockout', 'duel', 'cup'];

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
  /** 'auto' = each track's own weather */
  weather: 'auto' | 'clear' | 'rain';
  /** AI racer difficulty */
  difficulty: 'easy' | 'normal' | 'hard';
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
  /** owned one-use boosters */
  boosters: Record<BoosterId, number>;
  /** boosters to use at the start of the next race */
  equipped: BoosterId[];
  /** driver experience points */
  xp: number;
  missions: MissionState[];
  /** how many missions have been handed out (picks the next ones) */
  missionCounter: number;
  /** career stars per event id */
  career: Record<string, number>;
  /** daily login calendar: last claimed day and the calendar day (0..6) it paid */
  login: { last: string; day: number };
  /** metres driven per car id (car mastery) */
  mastery: Record<string, number>;
  /** paint shop jobs per car id */
  custom: Record<string, CarCustom>;
  /** trophy ids unlocked */
  trophies: string[];
  /** daily challenge: last cleared day (YYYY-MM-DD) and the run of consecutive days */
  daily: { last: string; streak: number };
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
  weather: 'auto',
  difficulty: 'normal',
  battery: false,
});

const refillMissionsFresh = (): { missions: MissionState[]; missionCounter: number } => {
  const r = refillMissions([], 0);
  return { missions: r.active, missionCounter: r.counter };
};

export const defaultSave = (): SaveData => ({
  version: 1,
  coins: 0,
  unlocked: ['vortex'],
  selected: 'vortex',
  mode: 'endless',
  best: { endless: 0, timeattack: 0, race: 0, knockout: 0, duel: 0, cup: 0, speedtrap: 0, nearmiss: 0, daily: 0, pursuit: 0 },
  bestPlace: { race: 0, knockout: 0, duel: 0, cup: 0 },
  track: 'coast',
  upgrades: {},
  boosters: { launch: 1, tank: 1, shield: 1, overdrive: 0, coins: 0, xp: 1 },
  equipped: [],
  xp: 0,
  ...refillMissionsFresh(),
  career: {},
  login: { last: '', day: -1 },
  mastery: {},
  custom: {},
  trophies: [],
  daily: { last: '', streak: 0 },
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
    for (const m of RACE_MODES) d.bestPlace[m] = Math.floor(num((r.bestPlace as Partial<Record<RaceMode, unknown>>)[m], 0, 0, 8));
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
  if (r.boosters && typeof r.boosters === 'object') {
    for (const b of BOOSTER_IDS) d.boosters[b] = Math.floor(num((r.boosters as Partial<Record<BoosterId, unknown>>)[b], d.boosters[b], 0, BOOSTER_MAX));
  }
  if (Array.isArray(r.equipped)) d.equipped = BOOSTER_IDS.filter((b) => r.equipped!.includes(b));
  d.xp = Math.floor(num(r.xp, 0));
  d.missionCounter = Math.floor(num(r.missionCounter, d.missionCounter, 0, 1e6));
  if (Array.isArray(r.missions)) {
    const list: MissionState[] = [];
    for (const m of r.missions as unknown[]) {
      if (!m || typeof m !== 'object') continue;
      const { id, progress } = m as Partial<MissionState>;
      if (typeof id === 'string' && missionById(id) && !list.some((x) => x.id === id)) list.push({ id, progress: num(progress, 0) });
    }
    const refill = refillMissions(list.slice(0, ACTIVE_MISSIONS), d.missionCounter);
    d.missions = refill.active;
    d.missionCounter = refill.counter;
  }
  if (r.career && typeof r.career === 'object') {
    for (const e of CAREER_EVENTS) {
      const v = (r.career as Record<string, unknown>)[e.id];
      if (typeof v === 'number' && v > 0) d.career[e.id] = Math.floor(num(v, 0, 0, 3));
    }
  }
  if (r.mastery && typeof r.mastery === 'object') {
    for (const [k, v] of Object.entries(r.mastery as Record<string, unknown>)) {
      if (CARS.some((c) => c.id === k) && typeof v === 'number' && v > 0) d.mastery[k] = Math.floor(num(v, 0, 0, 1e9));
    }
  }
  if (r.login && typeof r.login === 'object') {
    const l = r.login as Partial<SaveData['login']>;
    if (typeof l.last === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(l.last)) d.login.last = l.last;
    d.login.day = Math.floor(num(l.day, -1, -1, LOGIN_REWARDS.length - 1));
  }
  if (r.custom && typeof r.custom === 'object') {
    for (const c of CARS) {
      const v = sanitizeCustom((r.custom as Record<string, unknown>)[c.id]);
      if (v) d.custom[c.id] = v;
    }
  }
  if (Array.isArray(r.trophies)) d.trophies = TROPHIES.filter((t) => r.trophies!.includes(t.id)).map((t) => t.id);
  if (r.daily && typeof r.daily === 'object') {
    const dl = r.daily as Partial<SaveData['daily']>;
    if (typeof dl.last === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dl.last)) d.daily.last = dl.last;
    d.daily.streak = Math.floor(num(dl.streak, 0, 0, 1e5));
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
    if (s.weather === 'auto' || s.weather === 'clear' || s.weather === 'rain') d.settings.weather = s.weather;
    if (s.difficulty === 'easy' || s.difficulty === 'normal' || s.difficulty === 'hard') d.settings.difficulty = s.difficulty;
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

  buyBooster(id: BoosterId): boolean {
    const price = BOOSTERS[id].price;
    if (this.data.coins < price || this.data.boosters[id] >= BOOSTER_MAX) return false;
    this.data.coins -= price;
    this.data.boosters[id]++;
    this.persist();
    return true;
  }

  /** Toggle a booster for the next race; returns the new equipped state. */
  toggleBooster(id: BoosterId): boolean {
    const eq = this.data.equipped;
    const i = eq.indexOf(id);
    if (i >= 0) eq.splice(i, 1);
    else if (this.data.boosters[id] > 0) eq.push(id);
    this.persist();
    return eq.includes(id);
  }

  /** Use up the equipped boosters at the start of a race. Boosters that run out are unequipped. */
  consumeBoosters(): BoosterId[] {
    const used: BoosterId[] = [];
    for (const id of this.data.equipped) {
      if (this.data.boosters[id] > 0) {
        this.data.boosters[id]--;
        used.push(id);
      }
    }
    this.data.equipped = this.data.equipped.filter((id) => this.data.boosters[id] > 0);
    this.persist();
    return used;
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
    if (place > 0 && (RACE_MODES as readonly string[]).includes(mode) && mode !== 'cup') {
      const m = mode as RaceMode;
      if (place === 1) d.wins += 1;
      const isBestPlace = d.bestPlace[m] === 0 || place < d.bestPlace[m];
      if (isBestPlace) d.bestPlace[m] = place;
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

  /** Missions, XP and level-ups after a race. Rewards are paid into coins here. */
  applyProgress(r: RunResult, extraXp = 0): MissionReport {
    const d = this.data;
    const before = levelInfo(d.xp).level;
    const { active, completed } = progressMissions(d.missions, r);
    const refill = refillMissions(active, d.missionCounter);
    d.missions = refill.active;
    d.missionCounter = refill.counter;
    let bonusCoins = 0;
    let xp = (runXp(r) + extraXp) * (r.xpMult ?? 1);
    for (const m of completed) {
      bonusCoins += m.reward;
      xp += 100;
    }
    d.xp += xp;
    const after = levelInfo(d.xp).level;
    for (let l = before + 1; l <= after; l++) bonusCoins += 100 + 25 * l;
    d.coins += bonusCoins;
    d.totalCoins += bonusCoins;
    this.persist();
    return { completed: completed.map((m) => ({ text: m.text, reward: m.reward })), xp, levelBefore: before, levelAfter: after, bonusCoins };
  }

  /** Career: keep the best stars for an event and pay for each new one. */
  recordEvent(e: CareerEvent, r: RunResult): { stars: number; best: number; newStars: number; reward: number } {
    const d = this.data;
    const stars = starsFor(e, r);
    const before = d.career[e.id] ?? 0;
    const newStars = Math.max(0, stars - before);
    const reward = newStars * (tierOf(e.id)?.coins ?? 40);
    if (stars > before) d.career[e.id] = stars;
    d.coins += reward;
    d.totalCoins += reward;
    this.persist();
    return { stars, best: Math.max(stars, before), newStars, reward };
  }

  /** Car mastery: add the run's distance to the car and pay for any levels reached. */
  recordMastery(carId: string, metres: number): { car: string; level: number; prev: number; reward: number; progress: number } {
    const d = this.data;
    const before = d.mastery[carId] ?? 0;
    const after = before + Math.max(0, Math.floor(metres));
    d.mastery[carId] = after;
    const prev = masteryLevel(before);
    const level = masteryLevel(after);
    let reward = 0;
    for (let lv = prev + 1; lv <= level; lv++) reward += masteryReward(lv);
    d.coins += reward;
    d.totalCoins += reward;
    this.persist();
    return { car: carId, level, prev, reward, progress: masteryProgress(after) };
  }

  /** Has today's login reward not been claimed yet? */
  loginPending(day = dayKey()): boolean {
    return this.data.login.last !== day;
  }

  /** The calendar day (0..6) today's claim would pay. */
  loginDay(day = dayKey()): number {
    const l = this.data.login;
    if (l.last === day) return l.day;
    return l.last === prevDayKey(day) ? (l.day + 1) % LOGIN_REWARDS.length : 0;
  }

  /** Claim today's login reward (once a day). */
  claimLogin(day = dayKey()): { day: number; reward: LoginReward } | null {
    if (!this.loginPending(day)) return null;
    const i = this.loginDay(day);
    const reward = LOGIN_REWARDS[i];
    const d = this.data;
    d.login = { last: day, day: i };
    d.coins += reward.coins;
    d.totalCoins += reward.coins;
    if (reward.booster) d.boosters[reward.booster] = Math.min(BOOSTER_MAX, d.boosters[reward.booster] + 1);
    this.persist();
    return { day: i, reward };
  }

  customOf(id: string): CarCustom {
    return { ...this.data.custom[id] };
  }

  /** Buy a paint job for an owned car; returns false if it cannot be afforded. */
  applyCustom(id: string, next: CarCustom): boolean {
    if (!this.isUnlocked(id)) return false;
    const clean = sanitizeCustom(next) ?? {};
    const cost = customCost(this.customOf(id), clean);
    if (this.data.coins < cost) return false;
    this.data.coins -= cost;
    if (Object.keys(clean).length) this.data.custom[id] = clean;
    else delete this.data.custom[id];
    this.persist();
    return true;
  }

  /** Daily challenge: pay the reward on the first clear of `day`. */
  recordDaily(score: number, target: number, day = dayKey()): { cleared: boolean; reward: number; streak: number } {
    const d = this.data;
    if (score < target || d.daily.last === day) return { cleared: score >= target, reward: 0, streak: d.daily.streak };
    d.daily.streak = d.daily.last === prevDayKey(day) ? d.daily.streak + 1 : 1;
    d.daily.last = day;
    const reward = DAILY_REWARD + 100 * Math.min(d.daily.streak - 1, 5);
    d.coins += reward;
    d.totalCoins += reward;
    this.persist();
    return { cleared: true, reward, streak: d.daily.streak };
  }

  /** Unlock trophies earned by this run; rewards are paid here. */
  checkTrophies(r: RunResult): Array<{ name: string; reward: number }> {
    const d = this.data;
    const got = newTrophies(r, d);
    for (const t of got) {
      d.trophies.push(t.id);
      d.coins += t.reward;
      d.totalCoins += t.reward;
    }
    if (got.length) this.persist();
    return got.map((t) => ({ name: t.name, reward: t.reward }));
  }

  /** Championship finished in `pos`; the cup's own best is its final position. */
  recordCup(pos: number): void {
    const d = this.data;
    if (pos === 1) d.wins += 1;
    if (d.bestPlace.cup === 0 || pos < d.bestPlace.cup) d.bestPlace.cup = pos;
    this.persist();
  }

  reset(): void {
    const settings = this.data.settings;
    this.data = defaultSave();
    this.data.settings = settings;
    this.persist();
  }
}
