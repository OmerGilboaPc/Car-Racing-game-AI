import { describe, expect, it } from 'vitest';
import { Traffic, type TrafficParams } from '../src/game/Traffic';
import { LANES, Track, laneX } from '../src/world/Track';

const params: TrafficParams = { count: 22, minV: 20, maxV: 32, laneChange: 0.08, heavyBias: 0.6 };

/** Lanes occupied by a car whose body overlaps [s - w, s + w]. */
function blockedLanes(t: Traffic, s: number, w: number): number {
  let mask = 0;
  for (const c of t.cars) {
    if (!c.active || c.knocked) continue;
    if (Math.abs(c.s - s) > w + c.halfL) continue;
    for (let l = 0; l < LANES; l++) if (Math.abs(c.x - laneX(l)) < c.halfW + 0.9) mask |= 1 << l;
  }
  let n = 0;
  for (let l = 0; l < LANES; l++) if (mask & (1 << l)) n++;
  return n;
}

describe('traffic', () => {
  it('populates the road without stacking cars on top of each other', () => {
    const track = new Track(5);
    const traffic = new Traffic(track, 26);
    traffic.reset(5);
    traffic.populate(0, laneX(1), params, 90, 560);
    const active = traffic.cars.filter((c) => c.active);
    expect(active.length).toBeGreaterThan(10);
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        const overlap = Math.abs(a.s - b.s) < a.halfL + b.halfL && Math.abs(a.x - b.x) < a.halfW + b.halfW;
        expect(overlap).toBe(false);
      }
    }
  });

  it('never keeps all lanes blocked for long (no unpassable walls)', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const track = new Track(seed);
      const traffic = new Traffic(track, 26);
      traffic.reset(seed);
      let s = 60;
      traffic.populate(s, laneX(1), params, 90, 560);
      let run = 0;
      let longest = 0;
      for (let i = 0; i < 60 * 180; i++) {
        const dt = 1 / 60;
        s += 55 * dt;
        traffic.update(dt, s, 100, 55, 1, params, true);
        if (i % 6 === 0) {
          let wall = false;
          for (let ahead = 40; ahead < 400 && !wall; ahead += 8) wall = blockedLanes(traffic, s + ahead, 4) >= LANES;
          run = wall ? run + 0.1 : 0;
          longest = Math.max(longest, run);
        }
      }
      expect(longest).toBeLessThan(0.5);
      expect(traffic.activeCount).toBeGreaterThan(5);
    }
  });

  it('reports overtakes as the player passes cars', () => {
    const track = new Track(9);
    const traffic = new Traffic(track, 26);
    traffic.reset(9);
    let s = 60;
    traffic.populate(s, laneX(1), params, 90, 300);
    let passes = 0;
    for (let i = 0; i < 60 * 30; i++) {
      s += 70 / 60;
      traffic.update(1 / 60, s, 100, 70, 1, params, true);
      passes += traffic.passEvents.length;
    }
    expect(passes).toBeGreaterThan(5);
  });

  it('detects collisions with the player box', () => {
    const track = new Track(4);
    const traffic = new Traffic(track, 26);
    traffic.reset(4);
    expect(traffic.spawnInLane(200, 2, 20)).toBe(true);
    const car = traffic.cars.find((c) => c.active)!;
    expect(traffic.collide(car.s, car.x, 1, 2.2)).toBe(car);
    expect(traffic.collide(car.s + 20, car.x, 1, 2.2)).toBe(null);
    expect(traffic.collide(car.s, car.x + 4, 1, 2.2)).toBe(null);
  });
});
