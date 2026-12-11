import type { TrackId } from '../world/Track';

/** The championship calendar: one Street Race on each of these tracks. */
export const CUP_TRACKS: readonly TrackId[] = ['coast', 'alpine', 'downtown', 'lakeside', 'expressway'];

/** Championship points for finishing places 1..8. */
export const CUP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
/** Coin prize for the final championship position (1st, 2nd, 3rd). */
export const CUP_PRIZE = [1500, 800, 400];

export interface CupRow {
  name: string;
  color: string;
  me: boolean;
  points: number;
  /** points scored in the latest round */
  last: number;
}

/** A five-round championship, one Street Race per calendar track. */
export class Cup {
  round = 0;
  readonly rounds = CUP_TRACKS.length;
  private table = new Map<string, CupRow>();

  get track(): TrackId {
    return CUP_TRACKS[Math.min(this.round, this.rounds - 1)];
  }

  get done(): boolean {
    return this.round >= this.rounds;
  }

  /** Record a finished round (finishing order, winner first). */
  addRound(order: Array<{ name: string; color: string; me: boolean }>): void {
    for (const row of this.table.values()) row.last = 0;
    order.forEach((o, i) => {
      const key = o.me ? '#me' : o.name;
      const row = this.table.get(key) ?? { name: o.name, color: o.color, me: o.me, points: 0, last: 0 };
      row.last = CUP_POINTS[i] ?? 0;
      row.points += row.last;
      this.table.set(key, row);
    });
    this.round++;
  }

  /** Standings, leader first. Ties go to the player's rivals (no gifts). */
  standings(): CupRow[] {
    return [...this.table.values()].sort((a, b) => b.points - a.points || Number(a.me) - Number(b.me));
  }

  get playerPos(): number {
    return this.standings().findIndex((r) => r.me) + 1;
  }

  /** Prize coins once the cup is over. */
  get prize(): number {
    return this.done ? CUP_PRIZE[this.playerPos - 1] ?? 0 : 0;
  }
}
