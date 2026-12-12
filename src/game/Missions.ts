import type { RunResult } from './Run';

/** A goal tracked across races; completing it pays coins and XP. */
export interface MissionDef {
  id: string;
  text: string;
  target: number;
  reward: number;
  /** 'sum' adds up over races, 'max' needs one race to reach the target */
  kind: 'sum' | 'max';
  metric: (r: RunResult) => number;
  /** how progress is shown */
  unit?: 'km' | 'kmh';
}

const podium = (r: RunResult): number => (r.place > 0 && r.place <= 3 && r.reason === 'finished' ? 1 : 0);

export const MISSION_POOL: MissionDef[] = [
  { id: 'win-race', text: 'Win a Street Race', target: 1, reward: 220, kind: 'sum', metric: (r) => (r.mode === 'race' && r.place === 1 ? 1 : 0) },
  { id: 'near', text: 'Make 25 near misses', target: 25, reward: 180, kind: 'sum', metric: (r) => r.nearMisses },
  { id: 'podium', text: 'Finish on the podium 3 times', target: 3, reward: 260, kind: 'sum', metric: podium },
  { id: 'overtake', text: 'Overtake 60 cars', target: 60, reward: 200, kind: 'sum', metric: (r) => r.overtakes },
  { id: 'drive', text: 'Drive 25 km', target: 25000, reward: 220, kind: 'sum', metric: (r) => r.distance, unit: 'km' },
  { id: 'speed', text: 'Hit 360 km/h', target: 360, reward: 200, kind: 'max', metric: (r) => r.maxSpeed, unit: 'kmh' },
  { id: 'duel', text: 'Win a Duel', target: 1, reward: 240, kind: 'sum', metric: (r) => (r.mode === 'duel' && r.place === 1 ? 1 : 0) },
  { id: 'trap', text: 'Clock 330 km/h in a Speed Trap', target: 330, reward: 220, kind: 'max', metric: (r) => (r.traps.length ? Math.max(...r.traps) : 0), unit: 'kmh' },
  { id: 'chain', text: 'Build a x12 chain', target: 12, reward: 200, kind: 'max', metric: (r) => r.maxChain },
  { id: 'ko', text: 'Win a Knockout', target: 1, reward: 300, kind: 'sum', metric: (r) => (r.mode === 'knockout' && r.place === 1 ? 1 : 0) },
  { id: 'endless', text: 'Score 30,000 in Endless', target: 30000, reward: 240, kind: 'max', metric: (r) => (r.mode === 'endless' ? r.score : 0) },
  { id: 'cup', text: 'Win a Championship round', target: 1, reward: 260, kind: 'sum', metric: (r) => (r.mode === 'cup' && r.place === 1 ? 1 : 0) },
  { id: 'ta', text: 'Pass 5 checkpoints in one Time Attack', target: 5, reward: 220, kind: 'max', metric: (r) => (r.mode === 'timeattack' ? r.checkpoints : 0) },
  { id: 'thrill', text: 'Score 25,000 in Thrill Ride', target: 25000, reward: 240, kind: 'max', metric: (r) => (r.mode === 'nearmiss' ? r.score : 0) },
  { id: 'daily', text: 'Clear a Daily Challenge', target: 1, reward: 200, kind: 'sum', metric: (r) => (r.daily?.cleared ? 1 : 0) },
  { id: 'stars', text: 'Earn 3 career stars', target: 3, reward: 220, kind: 'sum', metric: (r) => r.career?.newStars ?? 0 },
  { id: 'forest', text: 'Drive 15 km on the forest tracks', target: 15000, reward: 200, kind: 'sum', metric: (r) => (r.track === 'alpine' || r.track === 'lakeside' ? r.distance : 0), unit: 'km' },
  { id: 'escape', text: 'Escape a Pursuit', target: 1, reward: 260, kind: 'sum', metric: (r) => (r.mode === 'pursuit' && r.reason === 'finished' ? 1 : 0) },
  { id: 'races', text: 'Finish 5 races of any kind', target: 5, reward: 160, kind: 'sum', metric: () => 1 },
];

export const missionById = (id: string): MissionDef | undefined => MISSION_POOL.find((m) => m.id === id);

export const ACTIVE_MISSIONS = 3;

export interface MissionState {
  id: string;
  progress: number;
}

export interface MissionReport {
  completed: Array<{ text: string; reward: number }>;
  xp: number;
  levelBefore: number;
  levelAfter: number;
  /** coins from missions and level-ups */
  bonusCoins: number;
}

/** XP needed to go from `level` to the next one. */
export const xpForLevel = (level: number): number => 300 + 150 * (level - 1);

export function levelInfo(xp: number): { level: number; into: number; need: number } {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  while (rest >= xpForLevel(level) && level < 99) {
    rest -= xpForLevel(level);
    level++;
  }
  return { level, into: rest, need: xpForLevel(level) };
}

/** XP for one race. */
export function runXp(r: RunResult): number {
  const placeXp = r.place === 1 ? 60 : r.place > 0 && r.place <= 3 ? 35 : r.place > 0 ? 15 : 10;
  return Math.round(Math.min(150, r.score / 800) + r.distance / 250 + placeXp);
}

/** Top the active list back up to ACTIVE_MISSIONS, cycling through the pool. */
export function refillMissions(active: MissionState[], counter: number): { active: MissionState[]; counter: number } {
  const out = active.filter((m) => missionById(m.id));
  let c = counter;
  let guard = 0;
  while (out.length < ACTIVE_MISSIONS && guard++ < MISSION_POOL.length * 3) {
    const def = MISSION_POOL[(c * 5 + 3) % MISSION_POOL.length];
    c++;
    if (!out.some((m) => m.id === def.id)) out.push({ id: def.id, progress: 0 });
  }
  return { active: out, counter: c };
}

/** Apply a finished race to the active missions. Completed missions are replaced. */
export function progressMissions(active: MissionState[], r: RunResult): { active: MissionState[]; completed: MissionDef[] } {
  const completed: MissionDef[] = [];
  const keep: MissionState[] = [];
  for (const m of active) {
    const def = missionById(m.id);
    if (!def) continue;
    const v = def.metric(r);
    const progress = def.kind === 'sum' ? m.progress + v : Math.max(m.progress, v);
    if (progress >= def.target) completed.push(def);
    else keep.push({ id: m.id, progress });
  }
  return { active: keep, completed };
}
