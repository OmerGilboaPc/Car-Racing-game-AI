import type { RunResult } from './Run';

export interface TrophyDef {
  id: string;
  name: string;
  desc: string;
  reward: number;
  test: (r: RunResult, d: TrophyContext) => boolean;
}

/** Career numbers a trophy may check (after the run is recorded). */
export interface TrophyContext {
  totalRaces: number;
  wins: number;
  unlocked: string[];
  daily: { streak: number };
  career: Record<string, number>;
  custom: Record<string, unknown>;
}

const stars = (d: TrophyContext): number => Object.values(d.career).reduce((a, b) => a + b, 0);

export const TROPHIES: TrophyDef[] = [
  { id: 'first', name: 'First Run', desc: 'Finish your first run', reward: 100, test: () => true },
  { id: 'win', name: 'Winner', desc: 'Win any race', reward: 200, test: (r) => r.place === 1 && r.reason === 'finished' },
  { id: 'speed400', name: 'Four Hundred', desc: 'Hit 400 km/h', reward: 400, test: (r) => r.maxSpeed >= 400 },
  { id: 'near50', name: 'Daredevil', desc: '50 near misses in one run', reward: 350, test: (r) => r.nearMisses >= 50 },
  { id: 'chain25', name: 'Chain Reaction', desc: 'Build a x25 chain', reward: 350, test: (r) => r.maxChain >= 25 },
  { id: 'marathon', name: 'Marathon', desc: 'Drive 15 km in one run', reward: 300, test: (r) => r.distance >= 15000 },
  { id: 'champ', name: 'Champion', desc: 'Win a Championship', reward: 600, test: (r) => !!r.cup?.done && r.cup.pos === 1 },
  { id: 'ko', name: 'Last One Standing', desc: 'Win a Knockout', reward: 400, test: (r) => r.mode === 'knockout' && r.place === 1 },
  { id: 'thrill', name: 'Thrill Seeker', desc: 'Score 60,000 in Thrill Ride', reward: 400, test: (r) => r.mode === 'nearmiss' && r.score >= 60000 },
  { id: 'daily', name: 'Daily Driver', desc: 'Clear a Daily Challenge', reward: 200, test: (r) => !!r.daily?.cleared },
  { id: 'streak3', name: 'Regular', desc: 'Clear the Daily Challenge 3 days in a row', reward: 500, test: (_r, d) => d.daily.streak >= 3 },
  { id: 'veteran', name: 'Veteran', desc: 'Finish 50 runs', reward: 500, test: (_r, d) => d.totalRaces >= 50 },
  { id: 'wins10', name: 'Serial Winner', desc: 'Win 10 races', reward: 600, test: (_r, d) => d.wins >= 10 },
  { id: 'collector', name: 'Collector', desc: 'Own 6 cars', reward: 500, test: (_r, d) => d.unlocked.length >= 6 },
  { id: 'rising', name: 'Rising Star', desc: 'Earn 15 career stars', reward: 400, test: (_r, d) => stars(d) >= 15 },
  { id: 'legend', name: 'Street Legend', desc: 'Earn all 75 career stars', reward: 2500, test: (_r, d) => stars(d) >= 75 },
  { id: 'tunnel', name: 'Mole', desc: 'Drive 10 km in one run on Alpine Pass or Midnight Expressway', reward: 300, test: (r) => r.distance >= 10000 && (r.track === 'alpine' || r.track === 'expressway') },
  { id: 'stylist', name: 'Custom Job', desc: 'Give a car a paint job in the paint shop', reward: 150, test: (_r, d) => Object.keys(d.custom).length > 0 },
  { id: 'escape', name: 'Escape Artist', desc: 'Escape a Pursuit', reward: 400, test: (r) => r.mode === 'pursuit' && r.reason === 'finished' },
  { id: 'speed500', name: 'Five Hundred', desc: 'Hit 500 km/h', reward: 800, test: (r) => r.maxSpeed >= 500 },
];

/** Trophies this run earns that are not yet owned. */
export function newTrophies(r: RunResult, d: TrophyContext & { trophies: string[] }): TrophyDef[] {
  return TROPHIES.filter((t) => !d.trophies.includes(t.id) && t.test(r, d));
}
