import { AdditiveBlending, Color, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { radialTexture } from '../world/textures';
import { clamp, damp } from '../core/math';
import { GlowPoints } from '../fx/Glows';
import type { ParticleSystem } from '../fx/Particles';
import type { CarModel } from '../vehicles/CarBuilder';
import type { Frame } from '../world/Track';
import type { PlayerSim } from './Player';

const TAIL_BASE = new Color(1.7, 0.02, 0.05);
const TAIL_BRAKE = new Color(5.5, 0.12, 0.12);

/**
 * Visual side of the player's car: places the model on the road, animates
 * suspension, wheels, lights and spawns nitro flames, sparks and tyre smoke.
 */
export class PlayerCar {
  readonly group = new Group();
  readonly glows = new GlowPoints(16);
  model: CarModel | null = null;
  /** world transform of the car root (for camera / audio) */
  readonly pos = new Vector3();
  yaw = 0;
  /** extra yaw while spinning out (wreck) */
  spin = 0;
  headlights = false;
  private roll = 0;
  private pitch = 0;
  private prevVx = 0;
  private prevV = 0;
  private latAcc = 0;
  private lonAcc = 0;
  private bounce = 0;
  private time = 0;
  private flicker = 0;
  private m = new Matrix4();
  private e = new Euler(0, 0, 0, 'YXZ');
  private one = new Vector3(1, 1, 1);
  private tmp = new Vector3();
  private fwd = new Vector3();
  private blink = 0;
  /** 0..1 visibility blink while invulnerable */
  ghost = 0;

  /** underglow neon (hidden when off) */
  private neon: Mesh;
  private neonMat: MeshBasicMaterial;
  private neonColor = new Color();

  constructor(private flames: ParticleSystem, private smoke: ParticleSystem) {
    this.group.add(this.glows.points);
    this.neonMat = new MeshBasicMaterial({
      map: radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)', 128, 1.4),
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const g = new PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    this.neon = new Mesh(g, this.neonMat);
    this.neon.position.y = 0.03;
    this.neon.renderOrder = 2;
    this.neon.visible = false;
  }

  /** Underglow colour ('' or undefined = off). */
  setNeon(hex: string | undefined): void {
    this.neon.visible = !!hex;
    if (hex) this.neonColor.set(hex);
  }

  setModel(model: CarModel): void {
    if (this.model) this.group.remove(this.model.root);
    this.model = model;
    model.root.visible = true;
    model.root.position.set(0, 0, 0);
    model.root.rotation.set(0, 0, 0);
    model.chassis.rotation.set(0, 0, 0);
    model.chassis.position.set(0, 0, 0);
    this.group.add(model.root);
    model.root.add(this.neon);
    this.neon.scale.set(model.halfW * 2 + 1.5, 1, model.halfL * 2 + 1.6);
  }

  /** Put the car at track position (s frame F, lateral x) with heading offset. */
  place(F: Frame, x: number, yawOffset: number): void {
    this.pos.set(F.x + F.rx * x, F.y, F.z + F.rz * x);
    this.yaw = F.yaw + yawOffset + this.spin;
    const root = this.model?.root;
    if (!root) return;
    this.e.set(Math.atan(F.slope), -this.yaw, 0);
    root.quaternion.setFromEuler(this.e);
    root.position.copy(this.pos);
    root.updateMatrix();
    root.updateMatrixWorld(true);
    this.m.compose(this.pos, root.quaternion, this.one);
    this.fwd.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** Animate the car for one frame. `sim` may be idle (menu). */
  /** raining: kick up spray */
  wet = false;

  update(dt: number, sim: PlayerSim, F: Frame, fxEnabled: boolean): void {
    const model = this.model;
    if (!model) return;
    this.time += dt;
    const idt = 1 / Math.max(dt, 1e-3);
    this.latAcc = damp(this.latAcc, (sim.vx - this.prevVx) * idt, 8, dt);
    this.lonAcc = damp(this.lonAcc, (sim.v - this.prevV) * idt, 6, dt);
    this.prevVx = sim.vx;
    this.prevV = sim.v;

    // body roll (lean out of turns), pitch (squat / dive) and a little road buzz
    // cornering force: yaw rate relative to the road plus the road's own curve
    const corner = sim.v * sim.yawRate + F.curv * sim.v * sim.v * 0.4;
    this.roll = damp(this.roll, clamp(corner * 0.0065 + this.latAcc * 0.003, -0.075, 0.075), 6, dt);
    this.pitch = damp(this.pitch, clamp(this.lonAcc * 0.0045, -0.05, 0.035), 6, dt);
    this.bounce += dt * (8 + sim.v * 0.3);
    const buzz = Math.sin(this.bounce) * 0.004 * Math.min(1, sim.v / 30) + (sim.scrape > 0 ? Math.sin(this.time * 70) * 0.006 : 0);
    model.chassis.rotation.set(this.pitch, 0, this.roll);
    model.chassis.position.y = buzz + (sim.v < 0.5 && sim.throttle > 0.5 ? Math.sin(this.time * 45) * 0.004 : 0);

    // wheels
    const spinRate = sim.v / model.wheelR;
    for (const w of model.wheels) {
      w.spin.rotation.x += spinRate * dt;
      if (w.front) w.pivot.rotation.y = -sim.steer * (0.45 - 0.22 * Math.min(1, sim.v / 70));
    }

    // underglow: gentle pulse, stronger at night
    if (this.neon.visible) {
      const k = (this.headlights ? 1.5 : 0.6) * (0.85 + 0.15 * Math.sin(this.time * 3));
      this.neonMat.color.copy(this.neonColor).multiplyScalar(k);
    }

    // brake lights
    const tail = model.materials.tail as MeshBasicMaterial | undefined;
    if (tail) tail.color.copy(sim.braking ? TAIL_BRAKE : TAIL_BASE);

    // invulnerability blink
    this.blink += dt;
    model.root.visible = this.ghost <= 0 || Math.sin(this.blink * 38) > -0.3;

    // ---- glows: tail lights, headlights at night, exhaust flames
    let g = 0;
    const G = this.glows;
    const tails = model.tailLights;
    const tb = sim.braking ? 1.0 : 0.45;
    for (let i = 0; i < tails.length && i < 4; i++) {
      this.tmp.copy(tails[i]).applyMatrix4(this.m);
      G.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, 1.4 * tb, 0.05 * tb, 0.06 * tb, sim.braking ? 1.4 : 0.8);
    }
    if (this.headlights) {
      const heads = model.headLights;
      for (let i = 0; i < heads.length && i < 4; i++) {
        this.tmp.copy(heads[i]).applyMatrix4(this.m);
        G.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, 0.9, 0.9, 0.85, 0.55);
      }
    }
    const nitro = sim.nitroActive;
    this.flicker = 0.75 + Math.random() * 0.5;
    if (nitro || sim.boostTimer > 0) {
      for (const ex of model.exhausts) {
        this.tmp.copy(ex).applyMatrix4(this.m);
        const k = nitro ? 1 : 0.5;
        G.set(g++, this.tmp.x, this.tmp.y, this.tmp.z, 0.5 * k * this.flicker, 0.75 * k * this.flicker, 2.2 * k * this.flicker, (nitro ? 1.3 : 0.8) * this.flicker);
      }
    }
    G.setDrawCount(g);
    G.commit(0, Math.max(1, g));

    if (!fxEnabled) return;
    const vx = this.fwd.x * sim.v;
    const vz = this.fwd.z * sim.v;

    // nitro flames: short-lived additive particles trailing out of the exhausts
    if (nitro || sim.boostTimer > 0) {
      const n = nitro ? 2 : 1;
      for (const ex of model.exhausts) {
        this.tmp.copy(ex).applyMatrix4(this.m);
        for (let i = 0; i < n; i++) {
          const back = 9 + Math.random() * 6;
          const hot = Math.random();
          this.flames.emit(
            this.tmp.x,
            this.tmp.y,
            this.tmp.z,
            vx - this.fwd.x * back + (Math.random() - 0.5) * 1.2,
            (Math.random() - 0.3) * 0.8,
            vz - this.fwd.z * back + (Math.random() - 0.5) * 1.2,
            nitro ? 0.35 + hot * 0.4 : 1.0,
            nitro ? 0.55 + hot * 0.35 : 0.55,
            nitro ? 1.6 : 0.2,
            0.9,
            0.32 + Math.random() * 0.18,
            0.11 + Math.random() * 0.06,
            { grow: 1.6, drag: 1 },
          );
        }
      }
    }

    // sparks when scraping the barrier
    if (sim.scrape > 0 && sim.v > 8) {
      const side = Math.sign(sim.x) || 1;
      const rx = Math.cos(this.yaw);
      const rz = Math.sin(this.yaw);
      for (let i = 0; i < 3; i++) {
        const along = (Math.random() - 0.5) * model.halfL * 1.4;
        const sx = this.pos.x + rx * side * model.halfW + this.fwd.x * along;
        const sz = this.pos.z + rz * side * model.halfW + this.fwd.z * along;
        this.flames.emit(
          sx,
          this.pos.y + 0.35 + Math.random() * 0.3,
          sz,
          vx * 0.75 - rx * side * Math.random() * 3 + (Math.random() - 0.5) * 3,
          1.5 + Math.random() * 3,
          vz * 0.75 - rz * side * Math.random() * 3 + (Math.random() - 0.5) * 3,
          2.2,
          1.1,
          0.3,
          1,
          0.09 + Math.random() * 0.06,
          0.25 + Math.random() * 0.25,
          { gravity: -14, drag: 0.6 },
        );
      }
    }

    // rain: a fine spray kicked up by the rear tyres
    if (this.wet && sim.v > 14 && fxEnabled) {
      const rx = Math.cos(this.yaw);
      const rz = Math.sin(this.yaw);
      const k = Math.min(1, (sim.v - 14) / 40);
      for (let side = -1; side <= 1; side += 2) {
        if (Math.random() > 0.35 + 0.5 * k) continue;
        const bx = this.pos.x - this.fwd.x * model.halfL * 0.95 + rx * side * model.halfW * 0.75;
        const bz = this.pos.z - this.fwd.z * model.halfL * 0.95 + rz * side * model.halfW * 0.75;
        this.smoke.emit(
          bx,
          this.pos.y + 0.2,
          bz,
          vx * 0.62 + (Math.random() - 0.5) * 2.2,
          0.8 + Math.random() * 1.2,
          vz * 0.62 + (Math.random() - 0.5) * 2.2,
          0.62,
          0.68,
          0.76,
          0.12 + 0.1 * k,
          0.9,
          0.45 + Math.random() * 0.35,
          { grow: 3.2, drag: 2.2, gravity: -1.5 },
        );
      }
    }

    // tyre smoke when cornering hard, braking hard or spinning the wheels at launch
    const launching = sim.v < 12 && sim.throttle > 0.8 && sim.accel > 6;
    const stress = launching ? 0.8 : sim.skid;
    if (stress > 0.3) {
      const rx = Math.cos(this.yaw);
      const rz = Math.sin(this.yaw);
      for (let side = -1; side <= 1; side += 2) {
        if (Math.random() > stress * 0.7) continue;
        const bx = this.pos.x - this.fwd.x * model.halfL * 0.62 + rx * side * model.halfW * 0.8;
        const bz = this.pos.z - this.fwd.z * model.halfL * 0.62 + rz * side * model.halfW * 0.8;
        this.smoke.emit(
          bx,
          this.pos.y + 0.25,
          bz,
          vx * 0.55 + (Math.random() - 0.5) * 1.5,
          0.6 + Math.random() * 0.6,
          vz * 0.55 + (Math.random() - 0.5) * 1.5,
          0.75,
          0.75,
          0.78,
          0.35,
          0.7,
          0.9 + Math.random() * 0.5,
          { grow: 2.4, drag: 1.4, gravity: 0.4 },
        );
      }
    }
  }

  /** Burst of sparks + debris at a collision point. */
  impact(x: number, y: number, z: number, strength: number): void {
    const n = Math.round(14 + strength * 20);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 9 * (0.5 + strength);
      this.flames.emit(
        x,
        y,
        z,
        this.fwd.x * this.prevV * 0.6 + Math.cos(a) * sp,
        2 + Math.random() * 5,
        this.fwd.z * this.prevV * 0.6 + Math.sin(a) * sp,
        2.4,
        1.2,
        0.35,
        1,
        0.1 + Math.random() * 0.08,
        0.3 + Math.random() * 0.4,
        { gravity: -16, drag: 0.8 },
      );
    }
    for (let i = 0; i < 6; i++) {
      this.smoke.emit(
        x + (Math.random() - 0.5),
        y,
        z + (Math.random() - 0.5),
        this.fwd.x * this.prevV * 0.5 + (Math.random() - 0.5) * 3,
        0.8 + Math.random(),
        this.fwd.z * this.prevV * 0.5 + (Math.random() - 0.5) * 3,
        0.55,
        0.55,
        0.58,
        0.45,
        1.1,
        1.4,
        { grow: 2.2, drag: 1.2, gravity: 0.5 },
      );
    }
  }

  /** Little sparkle when collecting a nitro canister. */
  sparkle(x: number, y: number, z: number, r: number, g: number, b: number, carV: number): void {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3;
      this.flames.emit(
        x,
        y,
        z,
        this.fwd.x * carV * 0.85 + Math.cos(a) * sp,
        1 + Math.random() * 3,
        this.fwd.z * carV * 0.85 + Math.sin(a) * sp,
        r,
        g,
        b,
        1,
        0.16 + Math.random() * 0.1,
        0.35 + Math.random() * 0.2,
        { gravity: -4, drag: 2 },
      );
    }
  }

  setViewport(h: number, fov: number, maxPoint: number): void {
    this.glows.setViewport(h, fov, maxPoint);
  }
}
