import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
} from 'three';
import { Rng } from '../core/math';
import { GlowPoints } from '../fx/Glows';
import { patchMaterial } from '../world/fog';
import { merge, paint } from '../world/geo';
import { Frame, LANES, ROAD_HALF, Track, laneX } from '../world/Track';

const ZERO = new Matrix4().makeScale(0, 0, 0);

export const enum PickupKind {
  Coin = 0,
  Nitro = 1,
  Boost = 2,
}

class Item {
  active = false;
  kind: PickupKind = PickupKind.Coin;
  s = 0;
  x = 0;
  collected = 0; // >0 while playing the collect animation
  phase = 0;
}

export interface PickupEvent {
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
}

const COIN_CAP = 64;
const NITRO_CAP = 4;
const BOOST_CAP = 4;

/** Coins, nitro canisters, boost pads and time-attack checkpoint gates. */
export class Pickups {
  readonly group = new Group();
  readonly glows = new GlowPoints(COIN_CAP + NITRO_CAP + 8);
  readonly events: PickupEvent[] = [];
  private coins: Item[] = [];
  private nitros: Item[] = [];
  private boosts: Item[] = [];
  private coinMesh: InstancedMesh;
  private nitroMesh: InstancedMesh;
  private boostMesh: InstancedMesh;
  private boostMat: ShaderMaterial;
  private gates: Group[] = [];
  private gateS = [-1, -1];
  private rng = new Rng(5);
  private nextS = 0;
  private frame = new Frame();
  private m = new Matrix4();
  private q = new Quaternion();
  private e = new Euler(0, 0, 0, 'YXZ');
  private p = new Vector3();
  private sc = new Vector3(1, 1, 1);
  private time = 0;
  nitroChance = 0.16;
  boostChance = 0.18;

  constructor(private track: Track) {
    // ---- coin
    const prof = [
      new Vector2(0.0, 0.05),
      new Vector2(0.31, 0.05),
      new Vector2(0.44, 0.07),
      new Vector2(0.47, 0.0),
      new Vector2(0.44, -0.07),
      new Vector2(0.31, -0.05),
      new Vector2(0.0, -0.05),
    ];
    const coinG = new LatheGeometry(prof, 18);
    coinG.rotateX(Math.PI / 2);
    const coinMat = patchMaterial(
      new MeshStandardMaterial({ color: new Color('#ffc53a'), metalness: 1, roughness: 0.26, emissive: new Color('#8a5a00'), emissiveIntensity: 0.75 }),
      undefined,
      'coin',
    );
    this.coinMesh = new InstancedMesh(coinG, coinMat, COIN_CAP);
    // ---- nitro canister
    const body = new CylinderGeometry(0.26, 0.26, 0.8, 16);
    const capT = new SphereGeometry(0.26, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    capT.translate(0, 0.4, 0);
    const capB = capT.clone();
    capB.rotateX(Math.PI);
    const valve = new CylinderGeometry(0.07, 0.09, 0.2, 10);
    valve.translate(0, 0.72, 0);
    const band = new CylinderGeometry(0.27, 0.27, 0.16, 16);
    const nitroG = merge([paint(body, '#1aa7ff'), paint(capT, '#1aa7ff'), paint(capB, '#1aa7ff'), paint(valve, '#d8dde5'), paint(band, '#ffffff')]);
    nitroG.rotateZ(0.35);
    const nitroMat = patchMaterial(
      new MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.25, emissive: new Color('#0a5cff'), emissiveIntensity: 0.9 }),
      undefined,
      'nitro',
    );
    this.nitroMesh = new InstancedMesh(nitroG, nitroMat, NITRO_CAP);
    // ---- boost pad
    const padG = new PlaneGeometry(3.1, 7.5);
    padG.rotateX(-Math.PI / 2);
    this.boostMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      fog: true,
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uTime: { value: 0 } }]),
      vertexShader: /* glsl */ `
        uniform float fogNear; uniform float fogFar;
        varying vec2 vUv; varying float vFade;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          vFade = 1.0 - smoothstep(fogNear, fogFar, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv; varying float vFade;
        void main() {
          float x = abs(vUv.x - 0.5);
          float y = fract(vUv.y * 3.0 - uTime * 2.2);
          float band = y + x * 0.9;
          float chev = smoothstep(0.38, 0.44, band) * (1.0 - smoothstep(0.62, 0.68, band));
          float edge = smoothstep(0.42, 0.5, x) + smoothstep(0.03, 0.0, vUv.y) + smoothstep(0.97, 1.0, vUv.y);
          vec3 c1 = vec3(0.1, 0.9, 1.0);
          vec3 c2 = vec3(1.0, 0.2, 0.85);
          vec3 col = mix(c1, c2, vUv.y) * (chev * 1.6 + edge * 0.6 + 0.12);
          gl_FragColor = vec4(col * vFade, 1.0);
        }`,
    });
    this.boostMesh = new InstancedMesh(padG, this.boostMat, BOOST_CAP);

    for (const im of [this.coinMesh, this.nitroMesh, this.boostMesh]) {
      im.instanceMatrix.setUsage(DynamicDrawUsage);
      im.frustumCulled = false;
      for (let i = 0; i < im.count; i++) im.setMatrixAt(i, ZERO);
      this.group.add(im);
    }
    for (let i = 0; i < COIN_CAP; i++) this.coins.push(new Item());
    for (let i = 0; i < NITRO_CAP; i++) this.nitros.push(new Item());
    for (let i = 0; i < BOOST_CAP; i++) this.boosts.push(new Item());

    // ---- checkpoint gates
    for (let i = 0; i < 2; i++) this.gates.push(this.makeGate());
    this.group.add(this.glows.points);
  }

  private makeGate(): Group {
    const gate = new Group();
    const px = ROAD_HALF + 0.7;
    const frameG = merge([
      paint(new BoxGeometry(0.7, 7.2, 0.7).translate(-px, 3.6, 0), '#1b1d24'),
      paint(new BoxGeometry(0.7, 7.2, 0.7).translate(px, 3.6, 0), '#1b1d24'),
      paint(new BoxGeometry(px * 2 + 0.7, 1.3, 0.7).translate(0, 7.4, 0), '#1b1d24'),
    ]);
    const frame = new Mesh(frameG, patchMaterial(new MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.4 }), undefined, 'gate'));
    const neonG = merge([
      new BoxGeometry(0.12, 7.0, 0.74).translate(-px + 0.36, 3.6, 0),
      new BoxGeometry(0.12, 7.0, 0.74).translate(px - 0.36, 3.6, 0),
      new BoxGeometry(px * 2 + 0.2, 0.14, 0.74).translate(0, 6.8, 0),
      new BoxGeometry(px * 2 + 0.2, 0.14, 0.74).translate(0, 8.0, 0),
    ]);
    const neon = new Mesh(neonG, patchMaterial(new MeshBasicMaterial({ color: new Color(0.3, 2.2, 1.6) }), undefined, 'gate-neon'));
    const lineG = new PlaneGeometry(ROAD_HALF * 2, 1.4);
    lineG.rotateX(-Math.PI / 2);
    const line = new Mesh(
      lineG,
      new MeshBasicMaterial({ color: new Color(0.2, 1.4, 1.0), transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }),
    );
    line.position.y = 0.04;
    gate.add(frame, neon, line);
    gate.visible = false;
    this.group.add(gate);
    return gate;
  }

  reset(seed: number, startS: number): void {
    this.rng.seed(seed);
    for (const list of [this.coins, this.nitros, this.boosts]) for (const it of list) it.active = false;
    this.nextS = startS + 120;
    this.gateS[0] = this.gateS[1] = -1;
    for (const g of this.gates) g.visible = false;
  }

  /** Place a checkpoint gate at distance s (slot 0/1). */
  setGate(slot: number, s: number): void {
    this.gateS[slot] = s;
  }

  private alloc(list: Item[]): Item | null {
    for (const it of list) if (!it.active) return it;
    return null;
  }

  private spawnPattern(s: number): number {
    const rng = this.rng;
    const r = rng.next();
    if (r < this.nitroChance) {
      const it = this.alloc(this.nitros);
      if (it) {
        it.active = true;
        it.kind = PickupKind.Nitro;
        it.s = s;
        it.x = laneX(rng.int(0, LANES - 1));
        it.collected = 0;
        it.phase = rng.range(0, 6);
      }
      return 60;
    }
    if (r < this.nitroChance + this.boostChance) {
      const it = this.alloc(this.boosts);
      if (it) {
        it.active = true;
        it.kind = PickupKind.Boost;
        it.s = s;
        it.x = laneX(rng.int(0, LANES - 1));
        it.collected = 0;
      }
      return 50;
    }
    // coin patterns
    const kind = rng.int(0, 2);
    const n = rng.int(6, 10);
    const spacing = 7.5;
    let lane = rng.int(0, LANES - 1);
    const lane2 = Math.max(0, Math.min(LANES - 1, lane + (lane < 2 ? 1 : -1)));
    for (let i = 0; i < n; i++) {
      const it = this.alloc(this.coins);
      if (!it) break;
      let x = laneX(lane);
      if (kind === 1) {
        // smooth lane switch in the middle of the line
        const t = Math.min(1, Math.max(0, (i - n * 0.3) / (n * 0.4)));
        x = laneX(lane) + (laneX(lane2) - laneX(lane)) * (t * t * (3 - 2 * t));
      } else if (kind === 2) {
        x = laneX(lane) + Math.sin(i * 0.7) * 1.2;
      }
      it.active = true;
      it.kind = PickupKind.Coin;
      it.s = s + i * spacing;
      it.x = x;
      it.collected = 0;
      it.phase = i * 0.35;
    }
    if (kind === 1) lane = lane2;
    return n * spacing;
  }

  /** Spawn new patterns ahead of the player and collect overlapping items. */
  update(dt: number, playerS: number, playerX: number, halfW: number, spawning: boolean): void {
    this.time += dt;
    this.events.length = 0;
    if (spawning) {
      let guard = 0;
      while (this.nextS < playerS + 520 && guard++ < 4) {
        const used = this.spawnPattern(this.nextS);
        this.nextS += used + this.rng.range(90, 200);
      }
    } else if (this.nextS < playerS + 120) {
      this.nextS = playerS + 160;
    }
    const F = this.frame;
    const check = (list: Item[], ds: number, dx: number): void => {
      for (const it of list) {
        if (!it.active) continue;
        if (it.collected > 0) {
          it.collected += dt;
          if (it.collected > 0.45) it.active = false;
          continue;
        }
        if (it.s < playerS - 30) {
          it.active = false;
          continue;
        }
        if (Math.abs(it.s - playerS) < ds && Math.abs(it.x - playerX) < dx + halfW) {
          if (it.kind === PickupKind.Boost) {
            it.collected = 0.0001;
          } else {
            it.collected = 0.0001;
          }
          this.track.frameAt(it.s, F);
          this.events.push({ kind: it.kind, x: F.x + F.rx * it.x, y: F.y + 1, z: F.z + F.rz * it.x });
        }
      }
    };
    check(this.coins, 2.4, 0.55);
    check(this.nitros, 2.4, 0.6);
    check(this.boosts, 3.8, 0.6);
  }

  private place(s: number, x: number, h: number, yaw: number, scale: number): Matrix4 {
    const F = this.frame;
    this.track.frameAt(s, F);
    this.p.set(F.x + F.rx * x, F.y + h, F.z + F.rz * x);
    this.e.set(0, -F.yaw + yaw, 0);
    this.q.setFromEuler(this.e);
    this.sc.setScalar(scale);
    return this.m.compose(this.p, this.q, this.sc);
  }

  render(): void {
    let g = 0;
    this.boostMat.uniforms.uTime.value = this.time;
    let coinCount = 0;
    for (let i = 0; i < this.coins.length; i++) {
      const it = this.coins[i];
      if (!it.active) {
        this.coinMesh.setMatrixAt(i, ZERO);
        continue;
      }
      coinCount = i + 1;
      const c = it.collected;
      const h = 1.0 + Math.sin(this.time * 3 + it.phase) * 0.12 + c * 6;
      const scale = c > 0 ? Math.max(0, 1 - c * 2.2) : 1;
      this.coinMesh.setMatrixAt(i, this.place(it.s, it.x, h, this.time * 3.2 + it.phase + c * 20, scale * 1.05));
      if (c === 0) this.glows.set(g++, this.p.x, this.p.y, this.p.z, 0.55, 0.38, 0.05, 1.5);
    }
    for (let i = 0; i < this.nitros.length; i++) {
      const it = this.nitros[i];
      if (!it.active || it.collected > 0) {
        this.nitroMesh.setMatrixAt(i, ZERO);
        continue;
      }
      this.nitroMesh.setMatrixAt(i, this.place(it.s, it.x, 1.1 + Math.sin(this.time * 2.5 + it.phase) * 0.15, this.time * 2, 1.15));
      this.glows.set(g++, this.p.x, this.p.y, this.p.z, 0.2, 0.7, 1.6, 3.2);
    }
    for (let i = 0; i < this.boosts.length; i++) {
      const it = this.boosts[i];
      if (!it.active) {
        this.boostMesh.setMatrixAt(i, ZERO);
        continue;
      }
      this.boostMesh.setMatrixAt(i, this.place(it.s, it.x, 0.03, 0, 1));
    }
    for (let k = 0; k < 2; k++) {
      const gate = this.gates[k];
      const s = this.gateS[k];
      gate.visible = s >= 0;
      if (s >= 0) {
        this.place(s, 0, 0, 0, 1);
        gate.position.copy(this.p);
        gate.quaternion.copy(this.q);
      }
    }
    this.coinMesh.count = Math.max(1, coinCount);
    this.coinMesh.instanceMatrix.needsUpdate = true;
    this.nitroMesh.instanceMatrix.needsUpdate = true;
    this.boostMesh.instanceMatrix.needsUpdate = true;
    this.glows.setDrawCount(g);
    this.glows.commit(0, Math.max(1, g));
  }
}
