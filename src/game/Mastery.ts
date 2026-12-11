/**
 * Car mastery: every car levels up with the distance driven in it. Each level pays coins;
 * the badge shows in the garage. Thresholds are cumulative kilometres.
 */
export const MASTERY_KM = [0, 4, 10, 18, 28, 40, 55, 72, 92, 115] as const;
export const MASTERY_MAX = MASTERY_KM.length;

/** Coins paid when a car reaches `level` (2..MASTERY_MAX). */
export const masteryReward = (level: number): number => 80 + level * 40 + (level === MASTERY_MAX ? 600 : 0);

/** Mastery level (1..MASTERY_MAX) for a distance in metres. */
export function masteryLevel(metres: number): number {
  const km = metres / 1000;
  let lv = 1;
  for (let i = 1; i < MASTERY_KM.length; i++) if (km >= MASTERY_KM[i]) lv = i + 1;
  return lv;
}

/** Progress (0..1) towards the next level; 1 at max level. */
export function masteryProgress(metres: number): number {
  const lv = masteryLevel(metres);
  if (lv >= MASTERY_MAX) return 1;
  const a = MASTERY_KM[lv - 1];
  const b = MASTERY_KM[lv];
  return Math.min(1, Math.max(0, (metres / 1000 - a) / (b - a)));
}
