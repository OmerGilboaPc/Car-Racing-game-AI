import { describe, expect, it } from 'vitest';
import { Biome, Frame, LANES, ROAD_HALF, SEG, TRACKS, Track, laneX } from '../src/world/Track';

describe('procedural track', () => {
  it('lanes fit on the road', () => {
    expect(laneX(0)).toBeLessThan(0);
    expect(laneX(LANES - 1)).toBeGreaterThan(0);
    expect(Math.abs(laneX(0))).toBeLessThan(ROAD_HALF - 1);
    expect(laneX(1) + laneX(2)).toBeCloseTo(0);
  });

  it('is continuous and smooth over a long distance', () => {
    const track = new Track(7);
    const a = new Frame();
    const b = new Frame();
    track.frameAt(0, a);
    let maxStep = 0;
    let maxYawJump = 0;
    let maxSlope = 0;
    for (let s = 2; s < 30000; s += 2) {
      track.frameAt(s, b);
      const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      maxStep = Math.max(maxStep, Math.abs(d - 2));
      let dy = b.yaw - a.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      maxYawJump = Math.max(maxYawJump, Math.abs(dy));
      maxSlope = Math.max(maxSlope, Math.abs(b.slope));
      expect(Number.isFinite(b.x) && Number.isFinite(b.z) && Number.isFinite(b.y)).toBe(true);
      a.x = b.x;
      a.y = b.y;
      a.z = b.z;
      a.yaw = b.yaw;
    }
    expect(maxStep).toBeLessThan(0.1);
    expect(maxYawJump).toBeLessThan(0.05);
    expect(maxSlope).toBeLessThan(0.12);
  });

  it('frame vectors are unit length and orthogonal', () => {
    const track = new Track(3);
    const f = new Frame();
    for (let s = 0; s < 5000; s += 137) {
      track.frameAt(s, f);
      expect(Math.hypot(f.fx, f.fz)).toBeCloseTo(1, 4);
      expect(Math.hypot(f.rx, f.rz)).toBeCloseTo(1, 4);
      expect(f.fx * f.rx + f.fz * f.rz).toBeCloseTo(0, 4);
    }
  });

  it('visits every biome and is reproducible per seed', () => {
    const t1 = new Track(11);
    const t2 = new Track(11);
    const seen = new Set<Biome>();
    const f1 = new Frame();
    const f2 = new Frame();
    for (let s = 0; s < 12000; s += 10) {
      t1.ensure(s + 100);
      seen.add(t1.biomeAt(s));
      t1.frameAt(s, f1);
      t2.frameAt(s, f2);
      expect(f1.x).toBeCloseTo(f2.x, 6);
      expect(f1.z).toBeCloseTo(f2.z, 6);
    }
    expect(seen.size).toBe(3);
  });

  it('reset starts a fresh layout', () => {
    const t = new Track(1);
    const f = new Frame();
    t.frameAt(20000, f);
    t.reset(99);
    expect(t.firstValidS).toBe(0);
    t.frameAt(SEG * 10, f);
    expect(Number.isFinite(f.x)).toBe(true);
  });

  it('every track profile stays drivable and has its own character', () => {
    const F = new Frame();
    const stats = new Map<string, { curv: number; downtown: number; bridge: number }>();
    for (const p of TRACKS) {
      const t = new Track(7, p);
      let curv = 0;
      let downtown = 0;
      let bridge = 0;
      let prevY = t.frameAt(0, F).y;
      for (let s = 0; s < 3800; s += SEG) {
        t.frameAt(s, F);
        expect(Math.abs(F.yaw)).toBeLessThan(0.75); // never turns back on itself
        expect(Math.abs(F.y - prevY)).toBeLessThan(0.2); // no steps in elevation
        prevY = F.y;
        curv += Math.abs(F.curv);
        if (F.biome === Biome.Downtown) downtown++;
        if (F.biome === Biome.Bridge) bridge++;
      }
      stats.set(p.id, { curv, downtown, bridge });
    }
    expect(stats.get('downtown')!.downtown).toBeGreaterThan(stats.get('coast')!.downtown);
    expect(stats.get('harbor')!.bridge).toBeGreaterThan(stats.get('coast')!.bridge);
    expect(stats.get('dawn')!.curv).toBeGreaterThan(stats.get('harbor')!.curv);
  });

  it('builds forests and tunnels on the new tracks', () => {
    const F = new Frame();
    const count = (id: string, b: Biome): number => {
      const t = new Track(11, TRACKS.find((p) => p.id === id)!);
      let n = 0;
      for (let s = 0; s < 12000; s += SEG * 5) if (t.frameAt(s, F).biome === b) n++;
      return n;
    };
    expect(count('alpine', Biome.Forest)).toBeGreaterThan(100);
    expect(count('alpine', Biome.Tunnel)).toBeGreaterThan(20);
    expect(count('expressway', Biome.Tunnel)).toBeGreaterThan(20);
    expect(count('lakeside', Biome.Forest)).toBeGreaterThan(100);
    expect(count('coast', Biome.Tunnel)).toBe(0);
  });

  it('keeps the start of the road valid while querying up to its window ahead', () => {
    const t = new Track(3);
    const F = new Frame();
    const a = t.frameAt(60, new Frame());
    t.frameAt(60 + 1500, F);
    const b = t.frameAt(60, new Frame());
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.z).toBeCloseTo(a.z, 6);
  });
});
