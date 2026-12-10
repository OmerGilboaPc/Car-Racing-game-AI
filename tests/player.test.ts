import { describe, expect, it } from 'vitest';
import { CARS, carPhysics } from '../src/game/cars';
import { PlayerSim } from '../src/game/Player';
import { ROAD_HALF, laneX } from '../src/world/Track';

const drive = (sim: PlayerSim, secs: number, inp: { steer?: number; gas?: boolean; brake?: boolean; nitro?: boolean }): void => {
  for (let i = 0; i < secs * 60; i++) sim.update(1 / 60, { steer: inp.steer ?? 0, gas: !!inp.gas, brake: !!inp.brake, nitro: !!inp.nitro }, 0, false);
};

describe('player driving model', () => {
  it('every car reaches close to its top speed in a reasonable time', () => {
    for (const c of CARS) {
      const sim = new PlayerSim(carPhysics(c));
      sim.reset(0);
      drive(sim, 25, { gas: true });
      expect(sim.kmh).toBeGreaterThan(c.topSpeed * 0.95);
      expect(sim.kmh).toBeLessThan(c.topSpeed * 1.02);
    }
  });

  it('faster cars accelerate harder', () => {
    const t = CARS.map((c) => {
      const sim = new PlayerSim(carPhysics(c));
      sim.reset(0);
      let time = 0;
      while (sim.kmh < 200 && time < 30) {
        sim.update(1 / 60, { steer: 0, gas: true, brake: false, nitro: false }, 0, false);
        time += 1 / 60;
      }
      return time;
    });
    expect(t[t.length - 1]).toBeLessThan(t[0]);
  });

  it('brakes to a stop and coasts down without gas', () => {
    const sim = new PlayerSim(carPhysics(CARS[0]));
    sim.reset(0);
    drive(sim, 10, { gas: true });
    const v = sim.v;
    drive(sim, 2, {});
    expect(sim.v).toBeLessThan(v);
    drive(sim, 8, { brake: true });
    expect(sim.v).toBe(0);
  });

  it('nitro drains and raises speed above the normal top speed', () => {
    const c = CARS[0];
    const sim = new PlayerSim(carPhysics(c));
    sim.reset(0);
    drive(sim, 25, { gas: true });
    drive(sim, 2, { gas: true, nitro: true });
    expect(sim.nitroActive || sim.nitro === 0).toBe(true);
    expect(sim.kmh).toBeGreaterThan(c.topSpeed * 1.05);
    expect(sim.nitro).toBeLessThan(1);
    drive(sim, 20, { gas: true, nitro: true });
    expect(sim.nitro).toBe(0);
    expect(sim.nitroActive).toBe(false);
  });

  it('steering moves the car and the barrier keeps it on the road', () => {
    const sim = new PlayerSim(carPhysics(CARS[2]));
    sim.reset(0, 0);
    drive(sim, 6, { gas: true, steer: 1 });
    expect(sim.x).toBeGreaterThan(0);
    expect(sim.x).toBeLessThanOrEqual(ROAD_HALF - sim.halfW);
    expect(sim.scrape).toBeGreaterThan(0);
    drive(sim, 6, { gas: true, steer: -1 });
    expect(sim.x).toBeLessThan(0);
  });

  it('auto-throttle accelerates without input', () => {
    const sim = new PlayerSim(carPhysics(CARS[0]));
    sim.reset(0);
    for (let i = 0; i < 120; i++) sim.update(1 / 60, { steer: 0, gas: false, brake: false, nitro: false }, 0, true);
    expect(sim.v).toBeGreaterThan(10);
  });

  it('the car rotates into the turn, not just sideways', () => {
    const sim = new PlayerSim(carPhysics(CARS[0]));
    sim.reset(0, 0);
    sim.v = 45;
    drive(sim, 0.4, { gas: true, steer: 1 });
    expect(sim.heading).toBeGreaterThan(0.12); // ~7 degrees or more
    expect(sim.yawOffset).toBeGreaterThan(sim.heading); // tail steps out a little at speed
    drive(sim, 0.4, { gas: true, steer: -1 });
    expect(sim.heading).toBeLessThan(-0.12);
  });

  it('lane changes are quick and settle crisply after releasing the stick', () => {
    for (const c of CARS) {
      for (const kmh of [90, 180, 240]) {
        const sim = new PlayerSim(carPhysics(c));
        sim.reset(0, laneX(1));
        sim.v = kmh / 3.6;
        let t = 0;
        while (sim.x < laneX(2) && t < 2) {
          sim.update(1 / 60, { steer: 1, gas: true, brake: false, nitro: false }, 0, false);
          t += 1 / 60;
        }
        expect(t).toBeGreaterThan(0.3);
        expect(t).toBeLessThan(0.65);
        const xRelease = sim.x;
        drive(sim, 1.5, { gas: true });
        expect(sim.x - xRelease).toBeLessThan(1.4);
        expect(Math.abs(sim.heading)).toBeLessThan(0.002);
        expect(Math.abs(sim.vx)).toBeLessThan(0.05);
      }
    }
  });

  it('the car cannot turn while standing still', () => {
    const sim = new PlayerSim(carPhysics(CARS[0]));
    sim.reset(0, 0);
    drive(sim, 1, { steer: 1 });
    expect(Math.abs(sim.x)).toBeLessThan(0.01);
  });
});

