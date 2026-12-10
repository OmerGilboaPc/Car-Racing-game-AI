import { PerspectiveCamera, Vector3 } from 'three';
import { clamp, damp, smoothstep, wrapAngle } from '../core/math';

export type CameraMode = 'chase' | 'intro' | 'menu' | 'garage' | 'crash';

export interface CameraTarget {
  /** car position (ground level) */
  pos: Vector3;
  /** car heading in world yaw (0 = -Z) */
  yaw: number;
  /** road heading at the car */
  roadYaw: number;
  /** lateral velocity of the car (m/s, + = right) */
  vx: number;
  /** 0..1 fraction of top speed */
  speed: number;
  nitro: boolean;
  boost: boolean;
  /** smoothed steering input (-1..1) */
  steer: number;
}

/**
 * Smooth third-person camera with several framing modes. Everything is
 * expressed as offsets relative to the car so the camera never lags behind at
 * high speed, only its angles and lateral offset are smoothed.
 */
export class CameraRig {
  mode: CameraMode = 'menu';
  /** user setting: allow camera shake */
  shakeEnabled = true;
  private yaw = 0;
  private lag = 0;
  private y = 0;
  private fovBoost = 0;
  private shake = 0;
  private shakeT = 0;
  private modeT = 0;
  private orbit = 0;
  private back = 6.4;
  private height = 2.3;
  private kick = 0;
  private lean = 0;
  private look = new Vector3();
  private tmp = new Vector3();
  private initialized = false;
  /** horizontal screen offset of the subject for menus (-1..1, + = car on the right) */
  menuShift = 0.35;

  constructor(private camera: PerspectiveCamera) {}

  setMode(mode: CameraMode, reset = false): void {
    if (mode !== this.mode) this.modeT = 0;
    this.mode = mode;
    if (reset) this.initialized = false;
  }

  addShake(amount: number): void {
    this.shake = Math.min(1.4, this.shake + amount);
  }

  /** Short forward-lurch impulse (boost pads, nitro start). */
  addKick(amount: number): void {
    this.kick = Math.min(1, this.kick + amount);
  }

  update(dt: number, t: CameraTarget): void {
    const cam = this.camera;
    this.modeT += dt;
    if (!this.initialized) {
      this.yaw = t.yaw;
      this.y = t.pos.y;
      this.lag = 0;
      this.orbit = 0;
      this.initialized = true;
    }
    this.y = damp(this.y, t.pos.y, 6, dt);
    const baseFov = cam.aspect < 1.25 ? 74 : 62;
    let fov = baseFov;
    const px = t.pos.x;
    const pz = t.pos.z;
    const py = this.y;

    if (this.mode === 'chase' || this.mode === 'intro') {
      // follow the road more than the car, so the car's own rotation reads on screen
      const targetYaw = t.roadYaw + wrapAngle(t.yaw - t.roadYaw) * 0.22;
      this.yaw += wrapAngle(targetYaw - this.yaw) * (1 - Math.exp(-5 * dt));
      this.lag = damp(this.lag, clamp(t.vx * 0.06, -0.8, 0.8), 4, dt);
      this.lean = damp(this.lean, t.steer * clamp(t.speed * 1.5, 0, 1), 4.5, dt);
      this.kick = Math.max(0, this.kick - dt * 1.6);
      const sp = t.speed;
      this.back = damp(this.back, 6.1 + sp * 1.2 + (t.nitro ? 0.9 : 0) + this.kick * 1.4, 3, dt);
      this.height = damp(this.height, 2.25 - sp * 0.3 + (t.nitro ? -0.1 : 0), 3, dt);
      this.fovBoost = damp(this.fovBoost, sp * 13 + (t.nitro ? 9 : 0) + (t.boost ? 4 : 0), 3.5, dt);
      fov = baseFov + this.fovBoost;

      const fx = Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw);
      const rz = Math.sin(this.yaw);
      let cx = px - fx * this.back - rx * this.lag;
      let cy = py + this.height;
      let cz = pz - fz * this.back - rz * this.lag;
      // look slightly into the turn
      this.look.set(px + fx * 7 + rx * this.lean * 1.2, py + 1.05, pz + fz * 7 + rz * this.lean * 1.2);

      if (this.mode === 'intro') {
        // swing from a low front three-quarter view round to the chase position
        const k = smoothstep(0.2, 2.7, this.modeT);
        const a = this.yaw + Math.PI * 0.8 * (1 - k);
        const r = 5.6 + (this.back - 5.6) * k;
        const h = 0.95 + (this.height - 0.95) * k;
        const ox = px - Math.sin(a) * r;
        const oz = pz + Math.cos(a) * r;
        cx = ox;
        cy = py + h;
        cz = oz;
        this.look.set(px + fx * 7 * k, py + 0.7 + 0.35 * k, pz + fz * 7 * k);
        fov = baseFov - 6 * (1 - k);
      }
      cam.position.set(cx, cy, cz);
    } else if (this.mode === 'menu' || this.mode === 'garage') {
      const garage = this.mode === 'garage';
      this.orbit += dt * (garage ? 0.16 : 0.1);
      const a = t.yaw + 2.35 + Math.sin(this.orbit) * (garage ? 1.25 : 0.55);
      const r = garage ? 6.3 : 7.4;
      const h = garage ? 1.75 : 1.5;
      cam.position.set(px - Math.sin(a) * r, py + h, pz + Math.cos(a) * r);
      // shift the subject sideways on screen so menus have room
      const shift = garage ? 0 : this.menuShift * (cam.aspect > 1.2 ? 1 : 0.2);
      const rx = Math.cos(a);
      const rz = Math.sin(a);
      this.look.set(px - rx * shift * 2.6, py + (garage ? 0.35 : 0.65), pz - rz * shift * 2.6);
      fov = garage ? baseFov - 14 : baseFov - 10;
      if (garage && cam.aspect > 1.2) this.look.y -= 0.35;
    } else {
      // crash: slow orbit, pulled back and up
      this.orbit += dt * 0.35;
      const a = this.yaw + 0.9 + this.orbit;
      const r = 8.5 + Math.min(this.modeT, 2) * 1.5;
      cam.position.set(px - Math.sin(a) * r, py + 2.6 + Math.min(this.modeT, 2), pz + Math.cos(a) * r);
      this.look.set(px, py + 0.6, pz);
      fov = baseFov;
    }

    // shake: decaying random jitter plus a subtle high-speed rumble
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.shakeT += dt;
    const rumble = this.mode === 'chase' ? Math.max(0, t.speed - 0.55) * 0.05 + (t.nitro ? 0.05 : 0) : 0;
    const amp = this.shakeEnabled ? this.shake * this.shake * 0.35 + rumble : 0;
    if (amp > 0.0005) {
      const st = this.shakeT * 31;
      cam.position.x += Math.sin(st * 1.3) * amp;
      cam.position.y += Math.sin(st * 1.7 + 1.3) * amp * 0.7;
      cam.position.z += Math.cos(st * 1.1 + 0.4) * amp;
    }
    this.tmp.copy(this.look);
    cam.lookAt(this.tmp);
    // bank gently into turns
    if (this.mode === 'chase') cam.rotateZ(-this.lean * 0.04);
    else this.lean = 0;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
}
