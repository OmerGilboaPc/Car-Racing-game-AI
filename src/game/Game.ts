import { Color, Material, Mesh, Texture, Vector3 } from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import { Engine, QUALITY, isMobile, type QualityLevel } from '../core/Engine';
import type { Input } from '../core/Input';
import { clamp, damp, Rng } from '../core/math';
import { ParticleSystem } from '../fx/Particles';
import { SpeedLines } from '../fx/SpeedLines';
import { buildCar, type CarModel } from '../vehicles/CarBuilder';
import { CAR_DESIGNS } from '../vehicles/designs';
import type { AtmosphereId } from '../world/Atmosphere';
import { Environment } from '../world/Environment';
import { detailTexture, noiseTexture, roadTexture } from '../world/textures';
import { Frame, Track, laneX } from '../world/Track';
import { World } from '../world/World';
import { CameraRig, type CameraTarget } from './CameraRig';
import { carById, carPhysics } from './cars';
import { PickupKind, Pickups } from './Pickups';
import { PlayerSim } from './Player';
import { PlayerCar } from './PlayerCar';
import { Run, type RunResult } from './Run';
import type { GameMode, Save } from './Save';
import { Traffic, type TrafficParams } from './Traffic';

export type GameState = 'menu' | 'garage' | 'countdown' | 'racing' | 'paused' | 'finishing' | 'gameover';
export type PopupKind = 'overtake' | 'near' | 'rival' | 'checkpoint' | 'crash' | 'nitro' | 'boost' | 'info' | 'start';

export interface Hud {
  speed: number;
  gear: number;
  rpm: number;
  score: number;
  mult: number;
  chain: number;
  chainT: number;
  nitro: number;
  nitroActive: boolean;
  hearts: number;
  timeLeft: number;
  distance: number;
  rivalGap: number | null;
  boost: boolean;
  fps: number;
  mode: GameMode;
  best: number;
  nextCheckpoint: number;
}

export interface GameHooks {
  state(s: GameState, prev: GameState): void;
  popup(text: string, kind: PopupKind, sub?: string): void;
  countdown(n: number): void;
  gameOver(r: RunResult, best: boolean, earned: number): void;
  damage(strength: number): void;
}

const TRAFFIC_CAP = 26;
const START_LANE = 1;
const STEP = 1 / 60;

/**
 * Owns the 3D world and runs the game state machine: showroom (menu /
 * garage), countdown, racing, crash / time-up finish and game over.
 */
export class Game {
  readonly engine: Engine;
  state: GameState = 'menu';
  mode: GameMode = 'endless';
  readonly hud: Hud = {
    speed: 0,
    gear: 1,
    rpm: 0,
    score: 0,
    mult: 1,
    chain: 0,
    chainT: 0,
    nitro: 1,
    nitroActive: false,
    hearts: 3,
    timeLeft: 0,
    distance: 0,
    rivalGap: null,
    boost: false,
    fps: 60,
    mode: 'endless',
    best: 0,
    nextCheckpoint: 0,
  };

  private track: Track;
  private world: World;
  private env: Environment;
  private traffic: Traffic;
  private pickups: Pickups;
  private flames: ParticleSystem;
  private smoke: ParticleSystem;
  private car: PlayerCar;
  private rig: CameraRig;
  private speedLines: SpeedLines;
  private sim: PlayerSim;
  private run: Run | null = null;
  private models = new Map<string, CarModel>();
  private carId = 'vortex';
  private previewId = 'vortex';
  private seed = 1;
  private startS = 60;
  private fresh = false;
  private time = 0;
  private stateT = 0;
  private lastCount = 0;
  private finishReason: RunResult['reason'] = 'wrecked';
  private timeScale = 1;
  private slowmo = 0;
  private spinV = 0;
  private F = new Frame();
  private camTarget: CameraTarget = { pos: new Vector3(), yaw: 0, roadYaw: 0, vx: 0, speed: 0, nitro: false, boost: false, steer: 0 };
  private menuSpawnT = 0;
  private rivalNextS = 0;
  private rivalBeaten = false;
  private rivalWasActive = false;
  private lastWarnSec = 99;
  private quality: QualityLevel = 'high';
  private roadTex: Texture;
  private detailTex: Texture;
  private rng = new Rng(Date.now() & 0xffff);
  private perf = { acc: 0, frames: 0, slow: 0, fast: 0 };
  private lastFov = 0;
  private gateClear = [-1, -1];
  private dirtyRender = true;
  private menuParams: TrafficParams = { count: 0, minV: 18, maxV: 26, laneChange: 0, heavyBias: 0.2 };
  private launchHeld = false;

  constructor(
    canvas: HTMLCanvasElement,
    private save: Save,
    private audio: AudioEngine,
    private input: Input,
    private hooks: GameHooks,
  ) {
    this.engine = new Engine(canvas);
    const settings = save.data.settings;
    this.quality = settings.quality === 'auto' ? (isMobile() ? 'medium' : 'high') : settings.quality;
    const q = QUALITY[this.quality];
    this.engine.setQuality(q);
    const scene = this.engine.scene;

    this.track = new Track(this.seed);
    this.roadTex = roadTexture(q.anisotropy);
    this.detailTex = detailTexture();
    this.world = new World(this.track, { road: this.roadTex, detail: this.detailTex }, { drawDistance: q.drawDistance, quality: q.level, anisotropy: q.anisotropy, seed: this.seed });
    scene.add(this.world.group);
    this.env = new Environment(scene, this.engine.renderer, noiseTexture());
    this.env.sun.castShadow = q.shadows;

    this.traffic = new Traffic(this.track, TRAFFIC_CAP);
    this.traffic.prepareRivals(q.physicalPaint);
    scene.add(this.traffic.group);
    this.pickups = new Pickups(this.track);
    scene.add(this.pickups.group);

    this.flames = new ParticleSystem(700, true);
    this.smoke = new ParticleSystem(260, false);
    scene.add(this.flames.points, this.smoke.points);
    this.car = new PlayerCar(this.flames, this.smoke);
    scene.add(this.car.group);

    this.rig = new CameraRig(this.engine.camera);
    this.speedLines = new SpeedLines();
    this.engine.camera.add(this.speedLines.mesh);
    scene.add(this.engine.camera);

    this.carId = save.data.selected;
    this.previewId = this.carId;
    this.sim = new PlayerSim(carPhysics(carById(this.carId)));
    this.mode = save.data.mode;
    this.setAtmosphere(settings.atmosphere);
    this.useModel(this.carId);
    this.prepareStart();
    this.engine.onResize(() => {
      this.syncViewport(true);
      this.dirtyRender = true;
    });
    this.rig.setMode('menu', true);
  }

  // ------------------------------------------------------------------ setup helpers

  get qualityLevel(): QualityLevel {
    return this.quality;
  }

  private modelFor(id: string): CarModel {
    let m = this.models.get(id);
    if (!m) {
      m = buildCar(CAR_DESIGNS[id] ?? CAR_DESIGNS.vortex, { detail: 'high', physical: QUALITY[this.quality].physicalPaint });
      this.models.set(id, m);
    }
    return m;
  }

  private useModel(id: string): void {
    const m = this.modelFor(id);
    if (this.car.model !== m) this.car.setModel(m);
    this.sim.halfW = m.halfW;
    this.sim.halfL = m.halfL;
  }

  /** Build all player car models up-front (spread over idle frames by the caller). */
  warmModel(id: string): void {
    this.modelFor(id);
  }

  setAtmosphere(id: AtmosphereId): void {
    this.env.setPreset(id, QUALITY[this.quality].drawDistance);
    const p = this.env.preset;
    this.world.setLighting(p.lampGlow, p.windowGlow);
    this.car.headlights = p.headlights;
    this.speedLines.setColor(new Color(0.75, 0.9, 1.0));
    this.dirtyRender = true;
  }

  setQuality(setting: 'auto' | QualityLevel): void {
    const level: QualityLevel = setting === 'auto' ? (isMobile() ? 'medium' : 'high') : setting;
    this.applyQuality(level);
  }

  private applyQuality(level: QualityLevel): void {
    if (level === this.quality) {
      this.engine.setRenderScale(1);
      return;
    }
    this.quality = level;
    const q = QUALITY[level];
    this.engine.setQuality(q);
    this.roadTex.anisotropy = q.anisotropy;
    this.roadTex.needsUpdate = true;
    const scene = this.engine.scene;
    scene.remove(this.world.group);
    this.world.dispose();
    this.world = new World(this.track, { road: this.roadTex, detail: this.detailTex }, { drawDistance: q.drawDistance, quality: q.level, anisotropy: q.anisotropy, seed: this.seed });
    scene.add(this.world.group);
    this.world.rebuildAll(this.sim.s);
    this.env.sun.castShadow = q.shadows;
    this.env.setDrawDistance(q.drawDistance);
    const p = this.env.preset;
    this.world.setLighting(p.lampGlow, p.windowGlow);
    // shadow map changes need a shader recompile
    scene.traverse((o) => {
      const mat = (o as Mesh).material as Material | Material[] | undefined;
      if (!mat) return;
      if (Array.isArray(mat)) mat.forEach((m) => (m.needsUpdate = true));
      else mat.needsUpdate = true;
    });
    this.syncViewport(true);
    this.dirtyRender = true;
  }

  /** Fresh track + empty road with the car parked at the start line. */
  private prepareStart(): void {
    this.seed = 1 + Math.floor(this.rng.next() * 1e6);
    this.track.reset(this.seed);
    this.world.setSeed(this.seed);
    this.startS = 60;
    this.track.ensure(this.startS + 1200);
    this.world.rebuildAll(this.startS);
    this.traffic.reset(this.seed);
    this.pickups.reset(this.seed, this.startS);
    this.flames.clear();
    this.smoke.clear();
    this.sim.reset(this.startS, laneX(START_LANE));
    this.car.spin = 0;
    this.car.ghost = 0;
    this.spinV = 0;
    this.menuSpawnT = 0.5;
    this.fresh = true;
    this.run = null;
    this.gateClear[0] = this.gateClear[1] = -1;
    this.dirtyRender = true;
  }

  private setState(s: GameState): void {
    const prev = this.state;
    if (prev === s) return;
    this.state = s;
    this.stateT = 0;
    this.dirtyRender = true;
    this.hooks.state(s, prev);
  }

  // ------------------------------------------------------------------ public flow

  showMenu(): void {
    if (!this.fresh || this.state === 'gameover' || this.state === 'paused' || this.state === 'finishing') {
      this.audio.setEngineRunning(false);
      this.prepareStart();
    }
    if (this.previewId !== this.carId) this.preview(this.carId);
    this.rig.setMode('menu', true);
    this.timeScale = 1;
    this.audio.setMusic(0.45);
    this.setState('menu');
  }

  showGarage(): void {
    if (!this.fresh) this.prepareStart();
    this.traffic.reset(this.seed);
    this.rig.setMode('garage', true);
    this.setState('garage');
  }

  /** Show a car on the showroom spot (garage browsing). */
  preview(id: string): void {
    this.previewId = id;
    this.useModel(id);
    this.dirtyRender = true;
  }

  selectCar(id: string): void {
    this.carId = id;
    this.sim.phys = carPhysics(carById(id));
    this.preview(id);
  }

  startRace(mode: GameMode): void {
    this.mode = mode;
    if (!this.fresh) this.prepareStart();
    if (this.previewId !== this.carId) this.preview(this.carId);
    this.fresh = false;
    this.sim.phys = carPhysics(carById(this.carId));
    this.audio.setEngineType(carById(this.carId).engine);
    this.useModel(this.carId);
    this.sim.reset(this.startS, laneX(START_LANE));
    this.run = new Run(mode, this.startS);
    this.hud.best = this.save.data.best[mode];
    this.traffic.reset(this.seed);
    const params = this.run.trafficParams(QUALITY[this.quality].trafficCap);
    this.traffic.populate(this.startS, this.sim.x, params, 90, 520);
    this.pickups.reset(this.seed, this.startS);
    if (mode === 'timeattack') this.pickups.setGate(0, this.run.nextCheckpoint);
    this.rivalNextS = this.startS + 900;
    this.rivalBeaten = false;
    this.rivalWasActive = false;
    this.lastWarnSec = 99;
    this.lastCount = 4;
    this.timeScale = 1;
    this.slowmo = 0;
    this.launchHeld = false;
    this.car.spin = 0;
    this.car.ghost = 0;
    this.rig.setMode('intro', true);
    this.audio.setEngineRunning(true);
    this.audio.setMusic(1);
    this.setState('countdown');
    this.updateHud();
  }

  restart(): void {
    this.prepareStart();
    this.startRace(this.mode);
  }

  pause(): void {
    if (this.state !== 'racing' && this.state !== 'countdown') return;
    this.pausedFrom = this.state;
    this.audio.setEngineRunning(false);
    this.input.releaseAll();
    this.setState('paused');
  }

  private pausedFrom: GameState = 'racing';

  resume(): void {
    if (this.state !== 'paused') return;
    this.audio.setEngineRunning(true);
    this.setState(this.pausedFrom);
  }

  quitToMenu(): void {
    this.audio.setEngineRunning(false);
    this.prepareStart();
    this.showMenu();
  }

  get isRacing(): boolean {
    return this.state === 'racing' || this.state === 'countdown';
  }

  // ------------------------------------------------------------------ frame

  /** Advance and render one frame. `realDt` in seconds. */
  frame(realDt: number, render = true): void {
    const dt = Math.min(realDt, 0.05);
    this.monitor(realDt);
    this.input.pollGamepad();
    if (this.state === 'paused') {
      if (this.dirtyRender) {
        this.engine.render();
        this.dirtyRender = false;
      }
      return;
    }
    this.time += dt;
    this.stateT += dt;

    switch (this.state) {
      case 'menu':
      case 'garage':
        this.updateShowroom(dt);
        break;
      case 'countdown':
        this.updateCountdown(dt);
        break;
      case 'racing':
        this.updateRace(dt);
        break;
      case 'finishing':
      case 'gameover':
        this.updateFinish(dt);
        break;
    }
    this.updateVisuals(this.state === 'racing' || this.state === 'finishing' ? dt * this.timeScale : dt);
    if (!render) return;
    this.engine.render();
    this.dirtyRender = false;
  }

  private updateShowroom(dt: number): void {
    const sim = this.sim;
    sim.v = 0;
    sim.vx = 0;
    sim.heading = 0;
    sim.slip = 0;
    sim.skid = 0;
    sim.steer = damp(sim.steer, this.state === 'garage' ? Math.sin(this.time * 0.6) * 0.6 : 0.35, 2, dt);
    sim.braking = false;
    sim.throttle = 0;
    sim.nitroActive = false;
    sim.boostTimer = 0;
    // ambient traffic cruising past the parked car (right-hand lanes only)
    if (this.state === 'menu') {
      this.menuSpawnT -= dt;
      if (this.menuSpawnT <= 0) {
        this.menuSpawnT = this.rng.range(2.2, 4.5);
        this.traffic.spawnInLane(sim.s - 105, this.rng.chance(0.5) ? 2 : 3, this.rng.range(19, 27));
      }
      this.traffic.update(dt, sim.s, 1000, 0, 1, this.menuParams, false);
    }
  }

  private updateCountdown(dt: number): void {
    const sim = this.sim;
    const t = this.stateT;
    const n = Math.max(0, 3 - Math.floor(t / 0.9));
    if (n !== this.lastCount) {
      this.lastCount = n;
      this.hooks.countdown(n);
      this.audio.play(n > 0 ? 'beep' : 'go');
    }
    // rev the engine while waiting
    const gas = this.input.gas || this.input.nitro;
    sim.throttle = damp(sim.throttle, gas ? 1 : 0, 8, dt);
    sim.rpm = damp(sim.rpm, gas ? 0.62 + Math.sin(this.time * 30) * 0.02 : 0.15, gas ? 5 : 3, dt);
    this.launchHeld = gas;
    this.traffic.update(dt, sim.s, sim.x, 0, sim.halfW, this.run!.trafficParams(QUALITY[this.quality].trafficCap), false);
    if (n === 0) {
      this.rig.setMode('chase');
      this.setState('racing');
      if (this.launchHeld) {
        sim.boostTimer = 1.2;
        this.hooks.popup('GREAT START', 'start', 'launch boost');
        this.audio.play('boost');
        this.rig.addKick(0.6);
      }
    }
  }

  private updateRace(dt: number): void {
    // slow motion after crashes recovers quickly
    if (this.slowmo > 0) {
      this.slowmo = Math.max(0, this.slowmo - dt);
      this.timeScale = 1 - 0.6 * Math.min(1, this.slowmo / 0.45);
    } else this.timeScale = 1;
    const scaled = dt * this.timeScale;
    const steps = Math.min(4, Math.max(1, Math.ceil(scaled / STEP - 0.01)));
    const h = scaled / steps;
    for (let i = 0; i < steps && this.state === 'racing'; i++) this.step(h);
    this.updateHud();
  }

  private step(h: number): void {
    const run = this.run!;
    const sim = this.sim;
    const inp = this.input;
    const F = this.F;
    const settings = this.save.data.settings;
    this.track.frameAt(sim.s, F);
    const prevS = sim.s;
    const wasNitro = sim.nitroActive;
    sim.update(h, { steer: inp.steer, gas: inp.gas, brake: inp.brake, nitro: inp.nitro }, F.curv, settings.autoThrottle);
    if (!wasNitro && sim.nitroActive) {
      this.audio.play('nitro');
      this.rig.addKick(0.7);
      this.rig.addShake(0.25);
    }

    const params = run.trafficParams(QUALITY[this.quality].trafficCap);
    this.traffic.update(h, sim.s, sim.x, sim.v, sim.halfW, params, true);

    // overtakes, near misses, rival
    for (const e of this.traffic.passEvents) {
      if (e.car.rival) {
        if (!this.rivalBeaten) {
          this.rivalBeaten = true;
          const pts = run.onRival();
          sim.addNitro(0.3);
          this.hooks.popup('RIVAL DEFEATED', 'rival', `+${pts}`);
          this.audio.play('rival');
        }
        continue;
      }
      if (e.nearMiss) {
        const pts = run.onNearMiss();
        sim.addNitro(0.08);
        this.hooks.popup('NEAR MISS', 'near', `+${pts}`);
        this.audio.play('near');
      } else {
        const pts = run.onOvertake();
        this.hooks.popup('OVERTAKE', 'overtake', `+${pts}`);
        this.audio.play('overtake');
      }
    }

    // collisions
    if (run.invuln <= 0) {
      const c = this.traffic.collide(sim.s, sim.x, sim.halfW, sim.halfL);
      if (c) this.handleCollision(c.s, c.x, c.v, c.halfW, c.halfL, c);
    }
    this.car.ghost = run.invuln;

    // pickups
    this.pickups.update(h, sim.s, sim.x, sim.halfW, true);
    for (const e of this.pickups.events) {
      if (e.kind === PickupKind.Nitro) {
        sim.addNitro(0.4);
        this.audio.play('pickup');
        this.hooks.popup('NITRO +40%', 'nitro');
        this.car.sparkle(e.x, e.y, e.z, 0.4, 1.0, 2.4, sim.v);
      } else {
        sim.boostTimer = 2.4;
        this.audio.play('boost');
        this.rig.addKick(0.9);
        this.hooks.popup('BOOST', 'boost');
      }
    }

    // time attack checkpoints
    if (run.mode === 'timeattack') {
      const passedSlot = run.checkpoints % 2;
      const bonus = run.checkCheckpoint(sim.s);
      if (bonus > 0) {
        this.hooks.popup('CHECKPOINT', 'checkpoint', `+${bonus}s`);
        this.audio.play('checkpoint');
        this.gateClear[passedSlot] = sim.s + 160;
        this.pickups.setGate(run.checkpoints % 2, run.nextCheckpoint);
      }
      for (let k = 0; k < 2; k++) {
        if (this.gateClear[k] > 0 && sim.s > this.gateClear[k]) {
          this.gateClear[k] = -1;
          if (k !== run.checkpoints % 2) this.pickups.setGate(k, -1);
        }
      }
      const sec = Math.ceil(run.timeLeft);
      if (sec <= 10 && sec !== this.lastWarnSec && run.timeLeft > 0) {
        this.lastWarnSec = sec;
        this.audio.play('warn');
      }
      if (sec > 10) this.lastWarnSec = 99;
    }

    // rivals: one at a time, every ~1.8 km
    let rivalActive = !!this.traffic.rival;
    if (this.rivalWasActive && !rivalActive && !this.rivalBeaten) this.hooks.popup('RIVAL ESCAPED', 'info');
    if (!rivalActive && sim.s > this.rivalNextS && sim.v > 25) {
      this.traffic.spawnRival(sim.s, sim.v, sim.phys.vmax);
      rivalActive = !!this.traffic.rival;
      if (rivalActive) {
        this.rivalBeaten = false;
        this.hooks.popup('RIVAL AHEAD', 'rival', 'overtake for +1500');
        this.audio.play('warn');
      }
      this.rivalNextS = sim.s + this.rng.range(1600, 2300);
    }
    this.rivalWasActive = rivalActive;

    const res = run.tick(h, sim.s - prevS, sim.kmh);
    if (res === 'timeup') this.finish('timeup');
  }

  private handleCollision(cs: number, cx: number, cv: number, chw: number, chl: number, car: import('./Traffic').TrafficCar): void {
    const sim = this.sim;
    const run = this.run!;
    const ds = cs - sim.s;
    const dx = cx - sim.x;
    const overlapS = chl + sim.halfL - Math.abs(ds);
    const overlapX = chw + sim.halfW - Math.abs(dx);
    const sideX = dx === 0 ? (this.rng.chance(0.5) ? 1 : -1) : Math.sign(dx);
    this.track.frameAt(sim.s, this.F);
    const F = this.F;
    const hx = F.x + F.rx * (sim.x + dx * 0.5);
    const hz = F.z + F.rz * (sim.x + dx * 0.5);
    const hy = F.y + 0.7;

    if (overlapX < overlapS * 0.9 || ds < 0) {
      // side swipe (or being tapped from behind): push apart, scrape speed, lose combo
      sim.x -= sideX * (overlapX + 0.05);
      sim.vx = -sideX * Math.max(4, Math.abs(sim.vx) * 0.6);
      sim.heading = -sideX * 0.1;
      sim.v *= 0.88;
      this.traffic.knock(car, 0, sideX * 3.5);
      run.chain = 0;
      run.chainTimer = 0;
      run.invuln = Math.max(run.invuln, 0.35);
      this.car.impact(hx, hy, hz, 0.3);
      this.rig.addShake(0.45);
      this.audio.play('hit');
      this.hooks.damage(0.35);
      return;
    }
    const dv = sim.v - cv;
    if (dv < 5) {
      // gentle bump
      sim.v = Math.max(0, cv - 1.5);
      car.v += 1.5;
      run.chain = 0;
      run.chainTimer = 0;
      this.rig.addShake(0.2);
      this.audio.play('hit');
      return;
    }
    const severity = clamp(dv / 30, 0, 1);
    this.traffic.knock(car, dv * 0.55, sideX * (2.5 + severity * 6));
    sim.v = Math.max(cv * 0.5, sim.v * 0.3);
    sim.vx = -sideX * (3 + severity * 4);
    sim.heading = -sideX * (0.12 + severity * 0.15);
    this.car.impact(hx, hy, hz, severity);
    this.rig.addShake(0.6 + severity * 0.8);
    this.audio.play('crash');
    this.hooks.damage(0.6 + severity * 0.4);
    const over = run.onCrash();
    if (over) {
      this.finish('wrecked');
      return;
    }
    this.slowmo = 0.45;
    if (run.mode === 'endless') this.hooks.popup('CRASH', 'crash', run.hearts === 1 ? 'last life!' : `${run.hearts} lives left`);
    else this.hooks.popup('CRASH', 'crash', '-3s');
  }

  private finish(reason: RunResult['reason']): void {
    this.finishReason = reason;
    this.timeScale = reason === 'wrecked' ? 0.35 : 1;
    this.spinV = reason === 'wrecked' ? (this.rng.chance(0.5) ? 1 : -1) * (2.5 + this.sim.v * 0.04) : 0;
    this.rig.setMode('crash');
    if (reason === 'timeup') {
      this.hooks.popup("TIME'S UP", 'crash');
      this.audio.play('gameover');
    }
    this.setState('finishing');
  }

  private updateFinish(dt: number): void {
    const sim = this.sim;
    const sdt = dt * this.timeScale;
    if (this.state === 'finishing') this.timeScale = Math.min(1, this.timeScale + dt * 0.35);
    // coast / skid to a halt
    sim.v = Math.max(0, sim.v - (this.finishReason === 'wrecked' ? 28 : 14) * sdt);
    sim.vx *= Math.exp(-2 * sdt);
    sim.x = clamp(sim.x + sim.vx * sdt, -sim.limitX, sim.limitX);
    sim.heading *= Math.exp(-2.5 * sdt);
    sim.slip *= Math.exp(-3 * sdt);
    sim.steer = damp(sim.steer, 0, 6, dt);
    sim.skid = damp(sim.skid, sim.v > 6 ? 0.9 : 0, 8, dt);
    sim.s += sim.v * sdt;
    sim.braking = true;
    sim.throttle = 0;
    sim.nitroActive = false;
    sim.boostTimer = 0;
    sim.rpm = damp(sim.rpm, 0.12, 3, dt);
    this.car.spin += this.spinV * sdt;
    this.spinV *= Math.exp(-1.8 * sdt);
    this.car.ghost = 0;
    this.traffic.update(sdt, sim.s, sim.x, sim.v, sim.halfW, this.run ? this.run.trafficParams(QUALITY[this.quality].trafficCap) : this.menuParams, false);
    if (this.state === 'finishing' && this.stateT > 2.3) this.endRun();
  }

  private endRun(): void {
    const run = this.run!;
    const result = run.result(this.finishReason);
    const earned = result.coins;
    const best = this.save.recordRun(run.mode, result.score, earned, result.distance);
    this.audio.setEngineRunning(false);
    this.audio.setMusic(0.45);
    if (this.finishReason === 'wrecked') this.audio.play('gameover');
    this.setState('gameover');
    this.hooks.gameOver(result, best, earned);
  }

  // ------------------------------------------------------------------ visuals

  private updateVisuals(dt: number): void {
    const sim = this.sim;
    const F = this.F;
    this.track.frameAt(sim.s, F);
    this.car.place(F, sim.x, sim.yawOffset);
    const fx = true;
    this.car.update(dt, sim, F, fx);
    this.traffic.render(dt);
    this.pickups.render();
    this.flames.update(dt);
    this.smoke.update(dt);
    this.world.update(sim.s, this.state === 'racing' ? 2 : 4);

    const t = this.camTarget;
    t.pos.copy(this.car.pos);
    t.yaw = this.car.yaw - this.car.spin;
    t.roadYaw = F.yaw;
    t.vx = sim.vx;
    t.steer = this.state === 'racing' ? sim.steer : 0;
    t.speed = clamp(sim.v / sim.phys.vmax, 0, 1.3);
    t.nitro = sim.nitroActive;
    t.boost = sim.boostTimer > 0;
    this.rig.shakeEnabled = this.save.data.settings.shake;
    this.rig.update(dt, t);

    const racing = this.state === 'racing';
    const sl = racing ? clamp((t.speed - 0.55) / 0.45, 0, 1) * 0.45 + (sim.nitroActive ? 0.75 : 0) + (sim.boostTimer > 0 ? 0.35 : 0) : 0;
    this.speedLines.intensity = damp(this.speedLines.intensity, sl, 5, dt);
    this.speedLines.update(dt, sim.v + 20);

    this.env.update(this.time, this.engine.camera.position, this.car.pos);
    this.syncViewport(false);

    if (this.state === 'racing' || this.state === 'countdown' || this.state === 'finishing') {
      this.audio.updateEngine(sim.rpm, sim.throttle, clamp(sim.v / 90, 0, 1), sim.nitroActive, sim.scrape, sim.shiftEvent, sim.skid);
    }
  }

  private syncViewport(force: boolean): void {
    const cam = this.engine.camera;
    if (!force && Math.abs(cam.fov - this.lastFov) < 0.05) return;
    this.lastFov = cam.fov;
    const h = this.engine.bufferHeight;
    const mp = this.engine.maxPointSize;
    this.world.staticGlows.setViewport(h, cam.fov, mp);
    this.traffic.glows.setViewport(h, cam.fov, mp);
    this.pickups.glows.setViewport(h, cam.fov, mp);
    this.car.setViewport(h, cam.fov, mp);
    this.flames.setViewport(h, cam.fov, mp);
    this.smoke.setViewport(h, cam.fov, mp);
  }

  private updateHud(): void {
    const run = this.run;
    const sim = this.sim;
    const h = this.hud;
    h.speed = sim.kmh;
    h.gear = sim.gear;
    h.rpm = sim.rpm;
    h.nitro = sim.nitro;
    h.nitroActive = sim.nitroActive;
    h.boost = sim.boostTimer > 0;
    h.mode = this.mode;
    if (run) {
      h.score = run.score;
      h.mult = run.multiplier;
      h.chain = run.chain;
      h.chainT = run.chainTimer / 3.5;
      h.hearts = run.hearts;
      h.timeLeft = run.timeLeft;
      h.distance = run.distance;
      h.nextCheckpoint = Math.max(0, run.nextCheckpoint - sim.s);
    }
    h.rivalGap = this.traffic.rivalGap(sim.s);
  }

  // ------------------------------------------------------------------ performance

  private monitor(realDt: number): void {
    const p = this.perf;
    p.acc += realDt;
    p.frames++;
    if (p.acc < 0.5) return;
    const fps = p.frames / p.acc;
    this.hud.fps = fps;
    p.acc = 0;
    p.frames = 0;
    const settings = this.save.data.settings;
    if (settings.quality !== 'auto' || this.state !== 'racing') return;
    const target = settings.battery ? 28 : 50;
    const scale = this.engine.renderScale;
    if (fps < target) {
      p.fast = 0;
      p.slow += 0.5;
      if (scale > 0.56) this.engine.setRenderScale(scale - 0.08);
      else if (p.slow > 5 && this.quality !== 'low') {
        // still too slow at minimum resolution: drop a quality level
        p.slow = 0;
        this.applyQuality(this.quality === 'high' ? 'medium' : 'low');
      }
    } else if (fps > target + 8) {
      p.slow = 0;
      p.fast += 0.5;
      if (p.fast > 4 && scale < 1) {
        p.fast = 0;
        this.engine.setRenderScale(scale + 0.05);
      }
    }
  }
}
