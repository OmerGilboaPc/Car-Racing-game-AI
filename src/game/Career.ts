import type { TrackId } from '../world/Track';
import type { RunResult } from './Run';
import type { GameMode } from './Save';

/** A single career event: a mode on a fixed track with three star goals. */
export interface CareerEvent {
  id: string;
  name: string;
  mode: Exclude<GameMode, 'cup' | 'daily'>;
  track: TrackId;
  /**
   * Race modes: stars by finishing place (goal = place needed for 1, 2, 3 stars).
   * Score modes: score needed for 1, 2, 3 stars.
   */
  goals: [number, number, number];
  /** suggested performance index */
  pi: number;
}

export interface CareerTier {
  name: string;
  /** stars needed to open the tier */
  need: number;
  /** coins per star earned in this tier */
  coins: number;
  events: CareerEvent[];
}

const ev = (id: string, name: string, mode: CareerEvent['mode'], track: TrackId, goals: [number, number, number], pi: number): CareerEvent => ({ id, name, mode, track, goals, pi });

export const CAREER: CareerTier[] = [
  {
    name: 'ROOKIE',
    need: 0,
    coins: 40,
    events: [
      ev('r1', 'First Night Out', 'race', 'coast', [3, 2, 1], 330),
      ev('r2', 'Seafront Sprint', 'endless', 'coast', [6000, 12000, 20000], 330),
      ev('r3', 'Rush Hour', 'nearmiss', 'downtown', [8000, 16000, 26000], 340),
      ev('r4', 'Beat the Clock', 'timeattack', 'dawn', [8000, 16000, 26000], 350),
      ev('r5', 'Rookie Duel', 'duel', 'lakeside', [2, 2, 1], 360),
    ],
  },
  {
    name: 'STREET',
    need: 8,
    coins: 60,
    events: [
      ev('s1', 'Pine Lake Run', 'race', 'lakeside', [3, 2, 1], 400),
      ev('s2', 'Radar Alley', 'speedtrap', 'harbor', [18000, 24000, 30000], 410),
      ev('s3', 'Neon Knockout', 'knockout', 'downtown', [3, 2, 1], 420),
      ev('s4', 'Tunnel Vision', 'endless', 'expressway', [12000, 22000, 34000], 430),
      ev('s5', 'Alpine Challenge', 'race', 'alpine', [3, 2, 1], 440),
    ],
  },
  {
    name: 'PRO',
    need: 20,
    coins: 85,
    events: [
      ev('p1', 'Bridge Duel', 'duel', 'harbor', [2, 2, 1], 480),
      ev('p2', 'Midnight Express', 'race', 'expressway', [3, 2, 1], 490),
      ev('p3', 'Thrill Seeker', 'nearmiss', 'expressway', [18000, 30000, 45000], 500),
      ev('p4', 'Ridge Runner', 'timeattack', 'alpine', [14000, 24000, 36000], 510),
      ev('p5', 'Last One Standing', 'knockout', 'coast', [2, 1, 1], 520),
    ],
  },
  {
    name: 'ELITE',
    need: 34,
    coins: 120,
    events: [
      ev('e1', 'Speed Demon', 'speedtrap', 'expressway', [24000, 30000, 36000], 560),
      ev('e2', 'Rain Master', 'race', 'downtown', [2, 1, 1], 580),
      ev('e3', 'Endurance', 'endless', 'alpine', [25000, 40000, 60000], 600),
      ev('e4', 'Lake Duel', 'duel', 'lakeside', [1, 1, 1], 610),
      ev('e5', 'Dawn Patrol', 'race', 'dawn', [2, 1, 1], 620),
    ],
  },
  {
    name: 'LEGEND',
    need: 50,
    coins: 180,
    events: [
      ev('l1', 'King of the Coast', 'race', 'coast', [1, 1, 1], 680),
      ev('l2', 'Untouchable', 'nearmiss', 'downtown', [35000, 55000, 80000], 690),
      ev('l3', 'Knockout King', 'knockout', 'expressway', [1, 1, 1], 700),
      ev('l4', 'Alpine Legend', 'race', 'alpine', [1, 1, 1], 720),
      ev('l5', 'Final Duel', 'duel', 'expressway', [1, 1, 1], 740),
    ],
  },
];

export const CAREER_EVENTS: CareerEvent[] = CAREER.flatMap((t) => t.events);
export const MAX_STARS = CAREER_EVENTS.length * 3;
export const eventById = (id: string): CareerEvent | undefined => CAREER_EVENTS.find((e) => e.id === id);
export const tierOf = (id: string): CareerTier | undefined => CAREER.find((t) => t.events.some((e) => e.id === id));

const isPlaceEvent = (e: CareerEvent): boolean => e.mode === 'race' || e.mode === 'duel' || e.mode === 'knockout';

/** Stars (0..3) a result earns in an event. */
export function starsFor(e: CareerEvent, r: RunResult): number {
  let n = 0;
  if (isPlaceEvent(e)) {
    if (r.place <= 0 || (r.reason !== 'finished' && e.mode !== 'knockout')) return 0;
    for (const g of e.goals) if (r.place <= g) n++;
    // duels with a "2" goal: just finishing (place 2) is worth the first stars
    return n;
  }
  for (const g of e.goals) if (r.score >= g) n++;
  return n;
}

/** Human-readable goal for star `i` (0-based). */
export function goalText(e: CareerEvent, i: number): string {
  const g = e.goals[i];
  if (isPlaceEvent(e)) {
    if (e.mode === 'duel') return g === 1 ? 'Win the duel' : 'Finish the duel';
    return g === 1 ? 'Finish 1st' : `Finish top ${g}`;
  }
  return `Score ${g.toLocaleString('en-US')}`;
}

export const totalStars = (stars: Record<string, number>): number => Object.values(stars).reduce((a, b) => a + b, 0);

export const tierOpen = (t: CareerTier, stars: Record<string, number>): boolean => totalStars(stars) >= t.need;
