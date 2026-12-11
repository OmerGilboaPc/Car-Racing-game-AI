import { ATMOSPHERE_IDS, type AtmosphereId } from '../world/Atmosphere';
import { TRACKS, type TrackId } from '../world/Track';

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** The day before a YYYY-MM-DD key. */
export function prevDayKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - 1));
}

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

export interface DailySpec {
  day: string;
  track: TrackId;
  atmosphere: AtmosphereId;
  rain: boolean;
  target: number;
  /** road seed: everyone gets the same traffic and road that day */
  seed: number;
}

/** Today's challenge: the same track, time of day, weather and target for every player. */
export function dailySpec(day = dayKey()): DailySpec {
  const h = hash(day);
  return {
    day,
    track: TRACKS[h % TRACKS.length].id,
    atmosphere: ATMOSPHERE_IDS[(h >>> 4) % ATMOSPHERE_IDS.length],
    rain: (h >>> 8) % 3 === 0,
    target: 35000 + ((h >>> 12) % 7) * 5000,
    seed: 1 + ((h >>> 3) % 999983),
  };
}
