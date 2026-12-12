import { Color, Material, Mesh, Quaternion, Texture, Vector3 } from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import { Engine, QUALITY, isMobile, type QualityLevel } from '../core/Engine';
import type { Input } from '../core/Input';
import { clamp, damp, Rng } from '../core/math';
import { ParticleSystem } from '../fx/Particles';
import { Rain } from '../fx/Rain';
import { SpeedLines } from '../fx/SpeedLines';
import { buildCar, type CarModel } from '../vehicles/CarBuilder';
import { CAR_DESIGNS } from '../vehicles/designs';
import type { AtmosphereId } from '../world/Atmosphere';
import { Environment } from '../world/Environment';
import { detailTexture, noiseTexture, roadTexture } from '../world/textures';
import { Biome, Frame, Track, laneX, trackById, type TrackId } from '../world/Track';
import { World } from '../world/World';
import { CameraRig, type CameraTarget } from './CameraRig';
import type { BoosterId } from './boosters';
import { carById, carPhysics, type CarPhysics } from './cars';
import { PickupKind, Pickups } from './Pickups';
import { PlayerSim } from './Player';
import { PlayerCar } from './PlayerCar';
import { AI_LEVELS, Racers, type Racer, type RacerContext } from './Racers';
import { applyCustom } from '../vehicles/customize';
import type { CarCustom } from './paint';
import { Cup } from './Cup';
import type { MissionReport } from './Missions';
import { KNOCKOUT_GATE, PURSUIT_DISTANCE, PURSUIT_UNITS, RACE_SETUP, Run, THRILL_CRASH, TRAP_COUNT, isRaceMode, type RunResult } from './Run';
import { dailySpec, type DailySpec } from './Daily';
import type { CareerEvent } from './Career';
import type { GameMode, Save } from './Save';
import { Traffic, type TrafficParams } from './Traffic';

export type GameState = 'menu' | 'garage' | 'countdown' | 'racing' | 'paused' | 'finishing' | 'gameover';
export type PopupKind = 'overtake' | 'near' | 'rival' | 'checkpoint' | 'crash' | 'nitro' | 'boost' | 'info' | 'start' | 'draft' | 'position';

export interface StandingRow {
  name: string;
  color: string;
  /** metres ahead (+) / behind (-) of the player */
  gap: number;
  me: boolean;
  out: boolean;
  done: boolean;
  /** 0..1 progress along the race (race / duel) or to the next gate (knockout) */
  f: number;
}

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
  /** race modes: current position (1-based), 0 otherwise */
  position: number;
  field: number;
  standings: StandingRow[];
  /** race: metres to the finish; knockout: metres to the next elimination gate */
  togo: number;
  /** knockout: the player is currently last of the cars still in */
  danger: boolean;
  draft: number;
  boost: boolean;
  fps: number;
  mode: GameMode;
  best: number;
  nextCheckpoint: number;
  /** speed trap: last camera reading (km/h), cameras passed and total */
  trapLast: number;
  trapCount: number;
  trapTotal: number;
  /** daily challenge target score */
  target: number;
  /** pursuit: busted meter (0..1) and the nearest police unit's distance behind (m) */
  heat: number;
  copGap: number;
}

export interface GameHooks {
  state(s: GameState, prev: GameState): void;
  popup(text: string, kind: PopupKind, sub?: string): void;
  countdown(n: number): void;
  gameOver(r: RunResult, best: boolean, earned: number, report: MissionReport): void;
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
    heat: 0,
    copGap: 0,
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
    position: 0,
    field: 0,
    standings: [],
    togo: 0,
    danger: false,
    draft: 0,
    boost: false,
    fps: 60,
    mode: 'endless',
    best: 0,
    nextCheckpoint: 0,
    trapLast: 0,
    trapCount: 0,
    trapTotal: TRAP_COUNT,
    target: 0,
  };

  private track: Track;
  private world: World;
  private env: Environment;
  private traffic: Traffic;
  private racers: Racers;
  private raceCtx: RacerContext = { traffic: [], playerS: 0, playerX: 0, playerV: 0, playerVmax: 70, go: false, finishS: Infinity, difficulty: 0, pace: 1, level: 'normal' };
  private finishS = Infinity;
  /** knockout: gates passed by the player / each racer */
  private koPlayer = 0;
  private koRacer: number[] = [];
  private koNext = 1;
  private playerFinishT = -1;
  private racerAhead: boolean[] = [];
  /** time each racer was last passed for points (stops pass / re-pass farming) */
  private racerPassT: number[] = [];
  private draftPopupT = 0;
  private contactT = 0;
  private standingsTmp: Array<{ name: string; color: string; s: number; me: boolean; out: boolean; done: boolean }> = [];
  private pickups: Pickups;
  private flames: ParticleSystem;
  private smoke: ParticleSystem;
  private car: PlayerCar;
  private rig: CameraRig;
  private speedLines: SpeedLines;
  private rain!: Rain;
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
  /** the championship in progress, if any */
  cup: Cup | null = null;
  /** boosters used up for the current run */
  boosters = new Set<BoosterId>();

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

    this.track = new Track(this.seed, trackById(save.data.track));
    this.roadTex = roadTexture(q.anisotropy);
    this.detailTex = detailTexture();
    this.world = new World(this.track, { road: this.roadTex, detail: this.detailTex }, { drawDistance: q.drawDistance, quality: q.level, anisotropy: q.anisotropy, seed: this.seed });
    scene.add(this.world.group);
    this.env = new Environment(scene, this.engine.renderer, noiseTexture());
    this.env.sun.castShadow = q.shadows;

    this.traffic = new Traffic(this.track, TRAFFIC_CAP);
    this.traffic.prepareRivals(q.physicalPaint);
    scene.add(this.traffic.group);
    this.racers = new Racers(this.track);
    this.racers.prepare(q.physicalPaint);
    scene.add(this.racers.group);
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
    this.rain = new Rain(QUALITY[this.quality].level === 'low' ? 600 : 1400);
    this.engine.camera.add(this.rain.mesh);
    scene.add(this.engine.camera);

    this.carId = save.data.selected;
    this.previewId = this.carId;
    this.sim = new PlayerSim(this.physicsFor(this.carId));
    this.mode = save.data.mode;
    this.applyAtmosphere();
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
      applyCustom(m, this.save.data.custom[id]);
    }
    return m;
  }

  /** Show a paint job on a car (garage preview, or after buying one). */
  paintCar(id: string, custom: CarCustom | null): void {
    const m = this.modelFor(id);
    applyCustom(m, custom);
    if (this.car.model === m) this.car.setNeon(custom?.neon);
    this.dirtyRender = true;
  }

  private useModel(id: string): void {
    const m = this.modelFor(id);
    if (this.car.model !== m) this.car.setModel(m);
    this.car.setNeon(this.save.data.custom[id]?.neon);
    this.sim.halfW = m.halfW;
    this.sim.halfL = m.halfL;
  }

  /** Build all player car models up-front (spread over idle frames by the caller). */
  warmModel(id: string): void {
    this.modelFor(id);
  }

  /** Time of day: the setting, or the current track's own when set to auto. */
  applyAtmosphere(): void {
    if (this.daily) {
      this.setAtmosphere(this.daily.atmosphere);
      return;
    }
    const a = this.save.data.settings.atmosphere;
    this.setAtmosphere(a === 'auto' ? this.track.profile.atmosphere : a);
  }

  get trackId(): TrackId {
    return this.track.profile.id;
  }

  /** Switch track: rebuilds the road and scenery around the start line. */
  setTrack(id: TrackId): void {
    if (id === this.track.profile.id) return;
    this.track.profile = trackById(id);
    this.applyAtmosphere();
    if (this.state === 'menu' || this.state === 'garage' || this.fresh) {
      this.prepareStart();
      if (this.state === 'menu') this.rig.setMode('menu', true);
    } else this.fresh = false;
  }

  /** Is it raining on this track (or forced by the settings)? */
  get raining(): boolean {
    if (this.daily) return this.daily.rain;
    const w = this.save.data.settings.weather;
    return w === 'rain' || (w === 'auto' && !!this.track.profile.rain);
  }

  setAtmosphere(id: AtmosphereId): void {
    const rain = this.raining;
    this.env.setPreset(id, QUALITY[this.quality].drawDistance, rain);
    this.world.setWet(rain);
    this.car.wet = rain;
    this.rainOn = rain;
    this.rain.enabled = rain;
    this.audio.setRain(rain ? 1 : 0);
    const p = this.env.preset;
    this.world.setLighting(p.lampGlow, p.windowGlow);
    this.car.headlights = p.headlights;
    this.speedLines.setColor(new Color(0.75, 0.9, 1.0));
    const glow: Record<AtmosphereId, number> = { night: 0.95, sunset: 0.6, dawn: 0.55, day: 0.35 };
    this.engine.setBloom(glow[id]);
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
    this.seed = this.daily ? this.daily.seed : 1 + Math.floor(this.rng.next() * 1e6);
    this.track.reset(this.seed);
    this.world.setSeed(this.seed);
    this.startS = 60;
    this.track.ensure(this.startS + 1200);
    this.world.rebuildAll(this.startS);
    this.traffic.reset(this.seed);
    this.racers.stop();
    this.audio.setSiren(0);
    this.traffic.obstacles = [];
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
    if (prev === 'paused' && this.photo) this.exitPhoto();
    this.state = s;
    this.stateT = 0;
    this.dirtyRender = true;
    this.hooks.state(s, prev);
  }

  // ------------------------------------------------------------------ public flow

  /** Back to the player's chosen track after a championship took over. */
  private restoreTrack(): void {
    const id = this.save.data.track;
    const wasDaily = !!this.daily;
    this.daily = null;
    this.event = null;
    if (this.track.profile.id === id && !wasDaily) return;
    this.track.profile = trackById(id);
    this.applyAtmosphere();
    this.fresh = false;
  }

  showMenu(): void {
    if (this.state === 'gameover' || this.state === 'paused' || this.state === 'finishing') this.restoreTrack();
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
    this.sim.phys = this.physicsFor(id);
    this.preview(id);
  }

  /** The player's physics: the car's base stats plus its garage upgrades. */
  private physicsFor(id: string): CarPhysics {
    return carPhysics(carById(id), this.save.upgradesOf(id));
  }

  /** Re-read upgrades after a garage purchase. */
  refreshCar(): void {
    this.sim.phys = this.physicsFor(this.carId);
  }

  /** Start a new championship: round 1 on the first track. */
  private tunnelShade = 0;
  private rainOn = false;

  /** Today's challenge while a daily run is on (null otherwise). */
  daily: DailySpec | null = null;

  startCup(): void {
    this.cup = new Cup();
    this.startRace('cup');
  }

  /** Next championship round (or a new cup when the last one is over). */
  nextCupRound(): void {
    if (!this.cup || this.cup.done) this.cup = new Cup();
    this.startRace('cup');
  }

  /** Career event in progress (null otherwise). */
  event: CareerEvent | null = null;

  startEvent(e: CareerEvent): void {
    this.startRace(e.mode, e);
  }

  startRace(mode: GameMode, event: CareerEvent | null = null): void {
    if (event) {
      this.cup = null;
      this.daily = null;
      this.event = event;
      if (this.track.profile.id !== event.track) {
        this.track.profile = trackById(event.track);
        this.fresh = false;
      }
      this.applyAtmosphere();
    } else if (mode === 'cup') {
      this.event = null;
      this.cup ??= new Cup();
      if (this.track.profile.id !== this.cup.track) {
        this.track.profile = trackById(this.cup.track);
        this.applyAtmosphere();
        this.fresh = false;
      }
      this.daily = null;
    } else if (mode === 'daily') {
      this.cup = null;
      this.event = null;
      this.daily = dailySpec();
      this.track.profile = trackById(this.daily.track);
      this.applyAtmosphere();
      this.fresh = false;
    } else {
      this.cup = null;
      this.restoreTrack();
    }
    this.mode = mode;
    if (!this.fresh) this.prepareStart();
    if (this.previewId !== this.carId) this.preview(this.carId);
    this.fresh = false;
    this.sim.phys = this.physicsFor(this.carId);
    this.audio.setEngineType(carById(this.carId).engine);
    this.useModel(this.carId);
    this.sim.reset(this.startS, laneX(START_LANE));
    this.run = new Run(mode, this.startS);
    if (this.daily) this.run.target = this.daily.target;
    this.hud.best = this.save.data.best[mode];
    this.boosters = new Set(this.save.consumeBoosters());
    if (this.boosters.has('tank')) this.sim.spareTank = 1;
    if (this.boosters.has('shield')) this.run.shield = 1;
    if (this.boosters.has('coins')) this.run.coinMult = 2;
    if (this.boosters.has('xp')) this.run.xpMult = 2;
    if (this.boosters.has('overdrive')) this.sim.phys = { ...this.sim.phys, vmax: this.sim.phys.vmax * 1.06 };
    this.traffic.reset(this.seed);
    const race = isRaceMode(mode);
    this.racers.stop();
    this.audio.setSiren(0);
    this.traffic.obstacles = [];
    this.finishS = Infinity;
    this.playerFinishT = -1;
    this.koPlayer = 0;
    this.koNext = 1;
    this.koRacer = [];
    this.racerAhead = [];
    this.draftPopupT = 0;
    this.contactT = 0;
    if (race) {
      const setup = RACE_SETUP[mode];
      this.racers.start(this.seed, setup.racers, this.startS, START_LANE, mode === 'duel');
      this.raceCtx.pace = setup.pace;
      this.raceCtx.level = this.save.data.settings.difficulty;
      this.run.placeMult = AI_LEVELS[this.raceCtx.level].coins;
      this.traffic.obstacles = this.racers.list;
      this.koRacer = this.racers.list.map(() => 0);
      this.racerAhead = this.racers.list.map(() => true);
      this.racerPassT = this.racers.list.map(() => -99);
      if (setup.distance < Infinity) this.finishS = this.startS + setup.distance;
    }
    if (mode === 'pursuit') {
      this.racers.startPursuit(this.seed, PURSUIT_UNITS, this.startS, START_LANE);
      this.raceCtx.pace = 1;
      this.raceCtx.level = this.save.data.settings.difficulty;
      this.run.placeMult = AI_LEVELS[this.raceCtx.level].coins;
      this.traffic.obstacles = this.racers.list;
      this.racerAhead = this.racers.list.map(() => false);
      this.racerPassT = this.racers.list.map(() => -99);
      this.finishS = this.startS + PURSUIT_DISTANCE;
      this.heatWarned = false;
      this.evaded = false;
      this.pursuitCalled = false;
    }
    const params = this.run.trafficParams(QUALITY[this.quality].trafficCap);
    this.traffic.populate(this.startS, this.sim.x, params, race ? 160 : 90, 520);
    this.pickups.reset(this.seed, this.startS);
    if (mode === 'timeattack') this.pickups.setGate(0, this.run.nextCheckpoint);
    if (mode === 'race' || mode === 'duel' || mode === 'cup' || mode === 'pursuit') this.pickups.setGate(0, this.finishS);
    if (mode === 'speedtrap') this.pickups.setGate(0, this.run.nextCheckpoint);
    if (mode === 'knockout') this.pickups.setGate(0, this.startS + KNOCKOUT_GATE);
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
    this.startRace(this.mode, this.event);
  }

  // ------------------------------------------------------------------ photo mode

  /** Photo mode (from pause): a free orbit camera around the frozen car. */
  photo = false;
  private photoCam = { yaw: 0, pitch: 0.18, dist: 7.5, tYaw: 0, tPitch: 0.18, tDist: 7.5, fov: 50 };
  private photoSaved = { pos: new Vector3(), quat: new Quaternion(), fov: 62 };

  enterPhoto(): void {
    if (this.state !== 'paused' || this.photo) return;
    const cam = this.engine.camera;
    this.photoSaved.pos.copy(cam.position);
    this.photoSaved.quat.copy(cam.quaternion);
    this.photoSaved.fov = cam.fov;
    // start from the current chase view
    const p = this.car.pos;
    const yaw = Math.atan2(cam.position.x - p.x, cam.position.z - p.z);
    const pc = this.photoCam;
    pc.yaw = pc.tYaw = yaw;
    pc.pitch = pc.tPitch = 0.16;
    pc.dist = pc.tDist = 7.5;
    pc.fov = 50;
    this.speedLines.mesh.visible = false;
    this.photo = true;
  }

  exitPhoto(): void {
    if (!this.photo) return;
    this.photo = false;
    const cam = this.engine.camera;
    cam.position.copy(this.photoSaved.pos);
    cam.quaternion.copy(this.photoSaved.quat);
    cam.fov = this.photoSaved.fov;
    cam.updateProjectionMatrix();
    this.speedLines.mesh.visible = true;
    this.dirtyRender = true;
  }

  /** Orbit (radians), tilt (radians) and zoom (metres) the photo camera. */
  photoOrbit(dYaw: number, dPitch: number, dDist: number): void {
    const pc = this.photoCam;
    pc.tYaw += dYaw;
    pc.tPitch = clamp(pc.tPitch + dPitch, -0.05, 1.35);
    pc.tDist = clamp(pc.tDist + dDist, 3.2, 22);
  }

  setPhotoFov(fov: number): void {
    this.photoCam.fov = clamp(fov, 20, 90);
  }

  private updatePhotoCamera(dt: number): void {
    const pc = this.photoCam;
    const k = 1 - Math.exp(-12 * dt);
    pc.yaw += (pc.tYaw - pc.yaw) * k;
    pc.pitch += (pc.tPitch - pc.pitch) * k;
    pc.dist += (pc.tDist - pc.dist) * k;
    const cam = this.engine.camera;
    const p = this.car.pos;
    const ty = p.y + 0.75;
    const cp = Math.cos(pc.pitch);
    cam.position.set(p.x + Math.sin(pc.yaw) * cp * pc.dist, ty + Math.sin(pc.pitch) * pc.dist, p.z + Math.cos(pc.yaw) * cp * pc.dist);
    // keep the lens above the road surface
    this.track.frameAt(this.sim.s, this.F);
    cam.position.y = Math.max(cam.position.y, this.F.y + 0.35);
    cam.lookAt(p.x, ty, p.z);
    if (Math.abs(cam.fov - pc.fov) > 0.01) {
      cam.fov += (pc.fov - cam.fov) * k;
      cam.updateProjectionMatrix();
    }
  }

  /** Render the current view and return it as a PNG data URL (with an optional CSS filter). */
  snapshot(filter = 'none'): string {
    this.engine.render();
    const src = this.engine.renderer.domElement;
    if (filter === 'none') return src.toDataURL('image/png');
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext('2d')!;
    ctx.filter = filter;
    ctx.drawImage(src, 0, 0);
    return c.toDataURL('image/png');
  }

  pause(): void {
    if (this.state !== 'racing' && this.state !== 'countdown') return;
    this.pausedFrom = this.state;
    this.audio.setEngineRunning(false);
    this.audio.setSiren(0);
    this.input.releaseAll();
    this.setState('paused');
  }

  private pausedFrom: GameState = 'racing';

  resume(): void {
    this.exitPhoto();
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
      if (this.photo) {
        this.updatePhotoCamera(dt);
        this.engine.render();
        this.dirtyRender = false;
        return;
      }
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
    this.updateRacers(dt, false);
    if (n === 0) {
      this.rig.setMode('chase');
      this.setState('racing');
      if (this.boosters.has('launch')) {
        sim.boostTimer = 2.8;
        sim.v = Math.max(sim.v, 12);
        this.hooks.popup('ROCKET START', 'start', 'booster');
        this.audio.play('boost');
        this.rig.addKick(0.9);
      } else if (this.launchHeld) {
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
    for (let i = 0; i < steps && this.state === 'racing'; i++) {
      this.step(h);
      if (this.sim.spareUsed) {
        this.hooks.popup('SPARE TANK', 'boost', 'nitro refilled');
        this.audio.play('boost');
      }
    }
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
    if (this.racers.active) this.raceStep(h);
    this.updateDraft(h);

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
        this.hooks.popup('NEAR MISS', 'near', run.nearMissTime ? `+${pts} · +${run.nearMissTime}s` : `+${pts}`);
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
    if (this.racers.active) this.racerContact(h);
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

    // speed trap cameras
    if (run.mode === 'speedtrap') {
      const slot = run.traps.length % 2;
      const pts = run.checkTrap(sim.s, sim.kmh);
      if (pts > 0) {
        const kmh = run.traps[run.traps.length - 1];
        this.hooks.popup(`${kmh} KM/H`, 'checkpoint', `SPEED TRAP ${run.traps.length}/${TRAP_COUNT} +${pts}`);
        this.audio.play('checkpoint');
        this.rig.addKick(0.3);
        this.gateClear[slot] = sim.s + 160;
        if (run.trapsDone) {
          this.finish('finished');
          return;
        }
        this.pickups.setGate(run.traps.length % 2, run.nextCheckpoint);
      }
      for (let k = 0; k < 2; k++) {
        if (this.gateClear[k] > 0 && sim.s > this.gateClear[k]) {
          this.gateClear[k] = -1;
          if (k !== run.traps.length % 2) this.pickups.setGate(k, -1);
        }
      }
    }

    // rivals: one at a time, every ~1.8 km (not in the race modes: the whole field are rivals there)
    if (isRaceMode(run.mode) || run.mode === 'pursuit') {
      const res = run.tick(h, sim.s - prevS, sim.kmh);
      if (res === 'timeup') this.finish('timeup');
      if (this.state === 'racing') {
        if (run.mode === 'pursuit') this.checkPursuitEnd();
        else this.checkRaceEnd();
      }
      return;
    }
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

  // ------------------------------------------------------------------ race modes

  private get stockVmax(): number {
    return carById(this.carId).topSpeed / 3.6;
  }

  private updateRacers(dt: number, go: boolean): void {
    if (!this.racers.active) return;
    const sim = this.sim;
    const c = this.raceCtx;
    c.traffic = this.traffic.cars;
    c.playerS = sim.s;
    c.playerX = sim.x;
    c.playerV = sim.v;
    // AI pace keys off the car's stock top speed, so garage upgrades are a real edge
    c.playerVmax = this.stockVmax;
    c.go = go;
    c.finishS = this.finishS;
    c.difficulty = this.run ? this.run.difficulty : 0.3;
    this.racers.update(dt, c);
  }

  /** Racers, passes and position changes for one physics step. */
  private raceStep(h: number): void {
    const run = this.run!;
    const sim = this.sim;
    this.updateRacers(h, true);
    if (run.mode === 'pursuit') {
      this.pursuitStep(h);
      return;
    }
    const list = this.racers.list;
    const now = this.racers.clock;
    let passed: string | null = null;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const ahead = r.s > sim.s;
      if (this.racerAhead[i] && !ahead && !r.out && !r.finished && now - this.racerPassT[i] > 6) {
        this.racerPassT[i] = now;
        passed = r.name;
      }
      this.racerAhead[i] = ahead;
    }
    const pos = this.racers.standings(sim.s, this.playerFinishT, this.standingsTmp);
    if (passed) {
      const pts = run.onRacerPass();
      this.hooks.popup(pos === 1 ? 'P1 · YOU LEAD' : `PASSED ${passed}`, pos === 1 ? 'position' : 'rival', `P${pos} +${pts}`);
      this.audio.play('overtake');
      sim.addNitro(0.05);
    }
    if (run.mode === 'knockout') this.knockoutStep();
  }

  /** Knockout: the last car through each gate is eliminated. */
  private knockoutStep(): void {
    const sim = this.sim;
    const base = this.startS;
    const gateS = (k: number): number => base + k * KNOCKOUT_GATE;
    while (sim.s >= gateS(this.koPlayer + 1)) this.koPlayer++;
    const list = this.racers.list;
    for (let i = 0; i < list.length; i++) while (!list[i].out && list[i].s >= gateS(this.koRacer[i] + 1)) this.koRacer[i]++;
    const k = this.koNext;
    const alive = list.filter((r) => !r.out);
    const total = alive.length + 1;
    let crossed = this.koPlayer >= k ? 1 : 0;
    for (let i = 0; i < list.length; i++) if (!list[i].out && this.koRacer[i] >= k) crossed++;
    if (crossed >= total - 1) {
      // everyone except one is through gate k
      if (this.koPlayer < k) {
        this.run!.place = total;
        this.hooks.popup('ELIMINATED', 'crash', `out in P${total}`);
        this.finish('eliminated');
        return;
      }
      const victim = list.find((r, i) => !r.out && this.koRacer[i] < k);
      if (victim) {
        victim.out = true;
        this.hooks.popup(`${victim.name} OUT`, 'rival', `${total - 1} left`);
        this.audio.play('rival');
        this.sim.addNitro(0.25);
      }
      this.koNext++;
      if (alive.length - (victim ? 1 : 0) === 0) {
        this.run!.place = 1;
        this.playerFinishT = this.racers.clock;
        this.hooks.popup('LAST ONE STANDING', 'checkpoint', 'you win!');
        this.audio.play('checkpoint');
        this.finish('finished');
        return;
      }
    }
    this.pickups.setGate(0, gateS(this.koPlayer + 1));
  }

  private checkRaceEnd(): void {
    const run = this.run!;
    if (this.sim.s < this.finishS) return;
    this.playerFinishT = this.racers.clock;
    const pos = this.racers.standings(this.sim.s, this.playerFinishT, this.standingsTmp);
    run.place = pos;
    this.hooks.popup(pos === 1 ? 'WINNER!' : `FINISHED P${pos}`, pos === 1 ? 'checkpoint' : 'info', `${this.standingsTmp.length} cars`);
    this.audio.play(pos === 1 ? 'checkpoint' : 'rival');
    this.finish('finished');
  }

  private heatWarned = false;
  private evaded = false;
  private pursuitCalled = false;

  /**
   * Pursuit: police close in through traffic. The busted meter fills while units box you
   * in (much faster when you are slow or surrounded) and drains when you break away.
   */
  private pursuitStep(h: number): void {
    const run = this.run!;
    const sim = this.sim;
    if (!this.pursuitCalled && run.elapsed > 0.6) {
      this.pursuitCalled = true;
      this.hooks.popup('PURSUIT!', 'rival', `escape ${PURSUIT_DISTANCE / 1000} km`);
      this.audio.play('warn');
    }
    let close = 0;
    let nearest = Infinity;
    for (const r of this.racers.list) {
      const ds = r.s - sim.s;
      if (ds > -11 && ds < 9 && Math.abs(r.x - sim.x) < 3.4) close++;
      if (ds < 0) nearest = Math.min(nearest, -ds);
      else nearest = Math.min(nearest, 0);
    }
    const slow = clamp((150 - sim.kmh) / 90, 0, 1);
    if (close > 0) {
      let rate = close * (0.06 + 0.2 * slow);
      if (close >= 2) rate *= 1.5;
      // a moment to recover after a crash
      if (run.invuln > 0) rate *= 0.45;
      run.heat = Math.min(1, run.heat + rate * h);
    } else {
      run.heat = Math.max(0, run.heat - (nearest > 160 ? 0.14 : 0.05) * h);
    }
    if (run.heat > 0.7 && !this.heatWarned) {
      this.heatWarned = true;
      this.hooks.popup('BOXED IN', 'crash', 'break away!');
      this.audio.play('warn');
    } else if (run.heat < 0.4) this.heatWarned = false;
    // breaking away from every unit pays a bonus (again after they catch up)
    if (nearest > 320 && !this.evaded) {
      this.evaded = true;
      run.score += 2500 * run.multiplier;
      this.hooks.popup('EVADED', 'checkpoint', `+${Math.round(2500 * run.multiplier)}`);
      this.audio.play('checkpoint');
    } else if (nearest < 120) this.evaded = false;
    // siren: loud when a unit is right behind, fading out past ~400 m
    this.audio.setSiren(nearest < 400 ? 0.25 + 0.75 * (1 - nearest / 400) : 0);
    if (run.heat >= 1) this.finish('busted');
  }

  private checkPursuitEnd(): void {
    if (this.sim.s < this.finishS) return;
    this.run!.place = 1;
    this.hooks.popup('ESCAPED!', 'checkpoint', 'you lost them');
    this.audio.play('checkpoint');
    this.finish('finished');
  }

  /** Door-to-door contact with an AI racer: shove, scrub speed, no crash. */
  private racerContact(h: number): void {
    const sim = this.sim;
    this.contactT -= h;
    const r: Racer | null = this.racers.collide(sim.s, sim.x, sim.halfW, sim.halfL);
    if (!r) return;
    const ds = r.s - sim.s;
    const dx = r.x - sim.x;
    const side = Math.sign(dx) || 1;
    const reachS = r.halfL + sim.halfL;
    if (Math.abs(ds) < reachS * 0.7) {
      const push = (r.halfW + sim.halfW - Math.abs(dx)) * 0.5 + 0.03;
      sim.x -= side * push;
      r.x += side * push;
      sim.vx = -side * Math.max(2.5, Math.abs(sim.vx) * 0.5);
      r.vx = side * 3;
      sim.v *= 0.985;
    } else if (ds > 0) {
      // tapping the racer ahead
      sim.s = r.s - reachS;
      sim.v = Math.min(sim.v, r.v - 1);
      r.v += 1;
    } else {
      r.s = sim.s - reachS;
      r.v = Math.min(r.v, sim.v - 1);
      sim.v += 0.8;
    }
    if (this.contactT <= 0) {
      this.contactT = 0.5;
      if (this.run!.mode === 'pursuit') this.run!.heat = Math.min(1, this.run!.heat + 0.08);
      this.run!.chain = 0;
      this.run!.chainTimer = 0;
      this.rig.addShake(0.3);
      this.audio.play('hit');
      this.track.frameAt(sim.s, this.F);
      const F = this.F;
      const cx = sim.x + dx * 0.5;
      this.car.impact(F.x + F.rx * cx, F.y + 0.7, F.z + F.rz * cx, 0.15);
    }
  }

  /** Slipstream: tucked in 4-32 m behind a car at speed. */
  private updateDraft(h: number): void {
    const sim = this.sim;
    let best = Infinity;
    if (sim.v > 25) {
      for (const c of this.traffic.cars) {
        if (!c.active || c.knocked || Math.abs(c.x - sim.x) > 1.5) continue;
        const d = c.s - c.halfL - (sim.s + sim.halfL);
        if (d > 2 && d < best) best = d;
      }
      for (const r of this.racers.list) {
        if (r.out || Math.abs(r.x - sim.x) > 1.5) continue;
        const d = r.s - r.halfL - (sim.s + sim.halfL);
        if (d > 2 && d < best) best = d;
      }
    }
    const inTow = best < 32;
    sim.draft = Math.max(0, Math.min(1, sim.draft + (inTow ? 0.9 : -2.2) * h));
    if (inTow) sim.addNitro(0.03 * sim.draft * h);
    this.draftPopupT -= h;
    if (sim.draft >= 0.99 && this.draftPopupT <= 0) {
      this.draftPopupT = 6;
      this.hooks.popup('SLIPSTREAM', 'draft', 'speed + nitro');
    }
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
    if (run.shield > 0) {
      // crash shield booster: bounce off instead of wrecking
      run.shield--;
      this.traffic.knock(car, dv * 0.6, sideX * 5);
      sim.v = Math.max(cv, sim.v * 0.82);
      sim.vx = -sideX * 3;
      run.invuln = Math.max(run.invuln, 1.2);
      this.car.impact(hx, hy, hz, 0.25);
      this.rig.addShake(0.5);
      this.audio.play('hit');
      this.hooks.damage(0.25);
      this.hooks.popup('SHIELD', 'boost', 'crash absorbed');
      return;
    }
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
    if (run.mode === 'endless' || run.mode === 'daily') this.hooks.popup('CRASH', 'crash', run.hearts === 1 ? 'last life!' : `${run.hearts} lives left`);
    else if (run.mode === 'pursuit') {
      run.heat = Math.min(1, run.heat + 0.3);
      this.hooks.popup('CRASH', 'crash', 'they are closing in!');
    } else if (isRaceMode(run.mode) || run.mode === 'speedtrap') this.hooks.popup('CRASH', 'crash', 'keep going!');
    else this.hooks.popup('CRASH', 'crash', run.mode === 'nearmiss' ? `-${THRILL_CRASH}s` : '-3s');
  }

  private finish(reason: RunResult['reason']): void {
    this.finishReason = reason;
    this.audio.setSiren(0);
    this.timeScale = reason === 'wrecked' ? 0.35 : 1;
    this.spinV = reason === 'wrecked' ? (this.rng.chance(0.5) ? 1 : -1) * (2.5 + this.sim.v * 0.04) : 0;
    this.rig.setMode('crash');
    this.sim.draft = 0;
    if (reason === 'timeup') {
      this.hooks.popup("TIME'S UP", 'crash');
      this.audio.play('gameover');
    }
    if (reason === 'busted') {
      this.hooks.popup('BUSTED', 'crash', 'the police got you');
      this.audio.play('gameover');
    }
    this.setState('finishing');
  }

  private updateFinish(dt: number): void {
    const sim = this.sim;
    const sdt = dt * this.timeScale;
    if (this.state === 'finishing') this.timeScale = Math.min(1, this.timeScale + dt * 0.35);
    // coast / skid to a halt
    sim.v = Math.max(0, sim.v - (this.finishReason === 'wrecked' ? 28 : this.finishReason === 'finished' ? 9 : 14) * sdt);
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
    if (this.state === 'finishing') this.updateRacers(sdt, true);
    if (this.state === 'finishing' && this.stateT > 2.3) this.endRun();
  }

  private endRun(): void {
    const run = this.run!;
    const result = run.result(this.finishReason);
    result.track = this.track.profile.id;
    if (this.racers.active && isRaceMode(run.mode)) {
      this.racers.standings(this.sim.s, this.playerFinishT, this.standingsTmp);
      result.order = this.standingsTmp.map((r) => ({ name: r.name, color: r.color, me: r.me, out: r.out }));
    }
    if (run.mode === 'cup' && this.cup && result.order) {
      const cup = this.cup;
      cup.addRound(result.order);
      const prize = cup.prize * run.coinMult;
      result.coins += prize;
      result.cup = { round: cup.round, rounds: cup.rounds, rows: cup.standings(), done: cup.done, pos: cup.playerPos, prize };
      if (cup.done) this.save.recordCup(cup.playerPos);
    }
    const earned = result.coins;
    const best = this.save.recordRun(run.mode, result.score, earned, result.distance, result.place);
    if (run.mode === 'daily' && this.daily) {
      result.daily = this.save.recordDaily(result.score, run.target, this.daily.day);
      result.coins += result.daily.reward;
    }
    if (this.event) result.career = { event: this.event.id, ...this.save.recordEvent(this.event, result) };
    result.mastery = this.save.recordMastery(this.carId, result.distance);
    result.coins += result.mastery.reward;
    const report = this.save.applyProgress(result, result.cup?.done ? 150 : 0);
    result.trophies = this.save.checkTrophies(result);
    this.audio.setEngineRunning(false);
    this.audio.setMusic(0.45);
    if (this.finishReason === 'wrecked' || this.finishReason === 'eliminated' || this.finishReason === 'busted') this.audio.play('gameover');
    this.setState('gameover');
    this.hooks.gameOver(result, best, earned, report);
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
    this.racers.render(dt, sim.s);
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
    const sl = racing ? clamp((t.speed - 0.55) / 0.45, 0, 1) * 0.45 + (sim.nitroActive ? 0.75 : 0) + (sim.boostTimer > 0 ? 0.35 : 0) + sim.draft * 0.3 : 0;
    this.speedLines.intensity = damp(this.speedLines.intensity, sl, 5, dt);
    this.speedLines.update(dt, sim.v + 20);
    this.rain.update(dt, sim.v, this.env.preset.id === 'night');

    // tunnels: light fades as the camera goes in (sampled just ahead of the car)
    const inTunnel = this.track.biomeAt(this.sim.s + 4) === Biome.Tunnel && this.track.biomeAt(this.sim.s - 6) === Biome.Tunnel ? 1 : 0;
    this.tunnelShade = damp(this.tunnelShade, inTunnel, 3, dt);
    this.env.setShade(this.tunnelShade);
    this.rain.enabled = this.rainOn && this.tunnelShade < 0.5;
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
    this.racers.glows.setViewport(h, cam.fov, mp);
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
      h.target = run.target;
      h.distance = run.distance;
      h.nextCheckpoint = Math.max(0, run.nextCheckpoint - sim.s);
      h.trapCount = run.traps.length;
      h.trapLast = run.traps.length ? run.traps[run.traps.length - 1] : 0;
    }
    h.rivalGap = this.traffic.rivalGap(sim.s);
    h.draft = sim.draft;
    h.heat = run ? run.heat : 0;
    if (this.racers.active && run && run.mode === 'pursuit') {
      let nearest = Infinity;
      for (const r of this.racers.list) nearest = Math.min(nearest, Math.max(0, sim.s - r.s));
      h.copGap = nearest;
      h.togo = Math.max(0, this.finishS - sim.s);
      h.position = 0;
      h.field = 0;
      h.standings.length = 0;
      h.danger = run.heat > 0.6;
    } else if (this.racers.active && run) {
      const rows = this.standingsTmp;
      h.position = this.racers.standings(sim.s, this.playerFinishT, rows);
      h.field = rows.length;
      h.standings.length = rows.length;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const row = (h.standings[i] ??= { name: '', color: '', gap: 0, me: false, out: false, done: false, f: 0 });
        row.name = r.name;
        row.color = r.color;
        row.gap = r.done || r.me ? 0 : r.s - sim.s;
        row.me = r.me;
        row.out = r.out;
        row.done = r.done;
        const pos = r.done ? Infinity : r.me ? sim.s : r.s;
        row.f = run.mode === 'knockout' ? 0 : clamp((pos - this.startS) / (this.finishS - this.startS), 0, 1);
      }
      if (run.mode !== 'knockout') {
        h.togo = Math.max(0, this.finishS - sim.s);
        h.danger = false;
      } else {
        h.togo = Math.max(0, this.startS + (this.koPlayer + 1) * KNOCKOUT_GATE - sim.s);
        let alive = 1;
        for (const r of this.racers.list) if (!r.out) alive++;
        h.danger = h.position === alive && alive > 1;
      }
    } else {
      h.position = 0;
      h.field = 0;
      h.standings.length = 0;
      h.danger = false;
    }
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
