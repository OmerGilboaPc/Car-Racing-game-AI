/** One-use boosters: bought in the upgrade station, equipped before a race, used up at the start. */
export type BoosterId = 'launch' | 'tank' | 'shield' | 'overdrive' | 'coins' | 'xp';
export const BOOSTER_IDS: readonly BoosterId[] = ['launch', 'tank', 'shield', 'overdrive', 'coins', 'xp'];

export interface BoosterInfo {
  id: BoosterId;
  name: string;
  desc: string;
  price: number;
}

export const BOOSTERS: Record<BoosterId, BoosterInfo> = {
  launch: { id: 'launch', name: 'ROCKET START', desc: 'A guaranteed perfect launch with a long boost off the line.', price: 60 },
  tank: { id: 'tank', name: 'SPARE TANK', desc: 'A second full nitro tank that kicks in when the first runs dry.', price: 90 },
  shield: { id: 'shield', name: 'CRASH SHIELD', desc: 'Shrugs off your first big crash: no lost life, time or speed.', price: 120 },
  overdrive: { id: 'overdrive', name: 'OVERDRIVE', desc: 'Unlocks the rev limiter: +6% top speed for the whole race.', price: 140 },
  coins: { id: 'coins', name: 'COIN DOUBLER', desc: 'Doubles the coins you earn from the race.', price: 150 },
  xp: { id: 'xp', name: 'XP DOUBLER', desc: 'Doubles the driver XP you earn from the race.', price: 80 },
};

export const BOOSTER_MAX = 9;
