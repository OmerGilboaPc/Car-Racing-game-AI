import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Racers, type RacerContext } from '../src/game/Racers';
import { RACE_SETUP, Run } from '../src/game/Run';

const RACER_COUNT = RACE_SETUP.knockout.racers;
const RACE_DISTANCE = RACE_SETUP.race.distance;
import { Traffic, type TrafficParams } from '../src/game/Traffic';
import type { CarModel } from '../src/vehicles/CarBuilder';
import { ROAD_HALF, Track, laneX } from '../src/world/Track';

/** Lightweight stand-in for a real car model (no geometry needed for the AI). */
const fakeModel = (): CarModel =>
  ({
    root: new Group(),
    chassis: new Group(),
    wheels: [],
    materials: {},
    exhausts: [new Vector3()],
    tailLights: [new Vector3(), new Vector3()],
    headLights: [],
    halfW: 0.98,
    halfL: 2.3,
    height: 1.25,
    wheelR: 0.34,
    shadow: null,
  }) as unknown as CarModel;

const params: TrafficParams = { count: 16, minV: 20, maxV: 30, laneChange: 0.05, heavyBias: 0.4 };

function setup(seed: number) {
  const track = new Track(seed);
  const traffic = new Traffic(track, 26);
  traffic.reset(seed);
  const racers = new Racers(track);
  (racers as unknown as { models: CarModel[] }).models = Array.from({ length: RACER_COUNT }, fakeModel);
  racers.start(seed, RACER_COUNT, 60, 1);
  traffic.obstacles = racers.list;
  traffic.populate(60, laneX(1), params, 160, 520);
  return { track, traffic, racers };
}

describe('AI racers', () => {
  it('line up on a grid ahead of the player without overlapping', () => {
    const { racers } = setup(3);
    expect(racers.list.length).toBe(RACER_COUNT);
    for (const r of racers.list) expect(r.s).toBeGreaterThan(60);
    for (let i = 0; i < racers.list.length; i++)
      for (let j = i + 1; j < racers.list.length; j++) {
        const a = racers.list[i];
        const b = racers.list[j];
        expect(Math.abs(a.s - b.s) < a.halfL + b.halfL && Math.abs(a.x - b.x) < a.halfW + b.halfW).toBe(false);
      }
  });

  it('race through traffic to the finish without driving through cars', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { traffic, racers } = setup(seed);
      const finishS = 60 + RACE_DISTANCE;
      // the "player" cruises at 88% of top speed in the far-left lane
      const vmax = 75;
      let ps = 60;
      const ctx: RacerContext = { traffic: traffic.cars, playerS: ps, playerX: laneX(0), playerV: 0, playerVmax: vmax, go: true, finishS, difficulty: 0.4, level: 'normal', pace: RACE_SETUP.knockout.pace };
      let overlaps = 0;
      const dt = 1 / 60;
      for (let i = 0; i < 60 * 150; i++) {
        const pv = Math.min(vmax * 0.88, (i / 60) * 12);
        ps += pv * dt;
        ctx.playerS = ps;
        ctx.playerV = pv;
        traffic.update(dt, ps, 50, pv, 1, params, true);
        racers.update(dt, ctx);
        for (const r of racers.list) {
          expect(Math.abs(r.x)).toBeLessThan(ROAD_HALF);
          for (const c of traffic.cars) {
            if (!c.active || c.knocked) continue;
            if (Math.abs(c.s - r.s) < c.halfL + r.halfL - 0.3 && Math.abs(c.x - r.x) < c.halfW + r.halfW - 0.3) overlaps++;
          }
        }
        if (racers.list.every((r) => r.finished)) break;
      }
      // a few frames of contact while a lane-changing car cuts in are tolerated
      expect(overlaps).toBeLessThan(30);
      const finished = racers.list.filter((r) => r.finished).length;
      expect(finished).toBeGreaterThanOrEqual(3);
    }
  });

  it('rank the field and pay coins by place', () => {
    const { racers } = setup(1);
    const rows: Parameters<Racers['standings']>[2] = [];
    const pos = racers.standings(0, -1, rows);
    expect(pos).toBe(RACER_COUNT + 1); // player starts at the back of the grid
    expect(rows.length).toBe(RACER_COUNT + 1);
    const pos2 = racers.standings(1e6, 0, rows);
    expect(pos2).toBe(1);

    const win = new Run('race', 0);
    win.place = 1;
    const last = new Run('race', 0);
    last.place = 8;
    expect(win.result('finished').placeCoins).toBeGreaterThan(last.result('finished').placeCoins);
    expect(win.result('finished').field).toBe(RACE_SETUP.race.racers + 1);
    const duel = new Run('duel', 0);
    duel.place = 1;
    expect(duel.result('finished').field).toBe(2);
  });

  it('a crash in a race never ends it', () => {
    const r = new Run('knockout', 0);
    for (let i = 0; i < 10; i++) {
      r.invuln = 0;
      expect(r.onCrash()).toBe(false);
    }
  });
});
