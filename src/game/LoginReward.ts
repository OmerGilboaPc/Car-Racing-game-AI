import type { BoosterId } from './boosters';

/** Seven-day login calendar; missing a day starts again from day 1. */
export interface LoginReward {
  coins: number;
  booster?: BoosterId;
}

export const LOGIN_REWARDS: LoginReward[] = [
  { coins: 100 },
  { coins: 150 },
  { coins: 150, booster: 'launch' },
  { coins: 250 },
  { coins: 250, booster: 'shield' },
  { coins: 350, booster: 'overdrive' },
  { coins: 600, booster: 'coins' },
];
