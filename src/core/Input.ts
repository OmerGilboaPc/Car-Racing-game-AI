export type Ctl = 'left' | 'right' | 'gas' | 'brake' | 'nitro';
export type InputAction = 'pause' | 'restart' | 'mute' | 'confirm';

const CTLS: Ctl[] = ['left', 'right', 'gas', 'brake', 'nitro'];

/**
 * Unified driving input from keyboard, on-screen touch buttons and gamepads.
 * Touch: every active pointer is mapped to the button under it on every move,
 * so a thumb can slide from GAS onto NITRO (or between steering buttons).
 */
export class Input {
  private keys = new Set<string>();
  private touch: Record<Ctl, boolean> = { left: false, right: false, gas: false, brake: false, nitro: false };
  private pointers = new Map<number, Ctl | null>();
  private buttons = new Map<Ctl, HTMLElement[]>();
  private pad = { steer: 0, gas: 0, brake: 0, nitro: false };
  private padPrev: boolean[] = [];
  onAction: ((a: InputAction) => void) | null = null;
  /** True once any touch interaction was seen (used to show touch UI). */
  usedTouch = false;
  /** steering injected by automated tests / demo bot (-1..1) */
  botSteer = 0;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) {
        if (isDriveKey(e.code)) e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      if (isDriveKey(e.code)) e.preventDefault();
      if (e.code === 'Escape' || e.code === 'KeyP') this.onAction?.('pause');
      else if (e.code === 'KeyR') this.onAction?.('restart');
      else if (e.code === 'KeyM') this.onAction?.('mute');
      else if (e.code === 'Enter') this.onAction?.('confirm');
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.releaseAll();
    });
  }

  releaseAll(): void {
    this.keys.clear();
    this.pointers.clear();
    this.refreshTouch();
  }

  /** Wire up on-screen buttons: any element with data-ctl inside `root`. */
  attachTouch(root: HTMLElement): void {
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-ctl]'))) {
      const c = el.dataset.ctl as Ctl;
      if (!CTLS.includes(c)) continue;
      const list = this.buttons.get(c) ?? [];
      list.push(el);
      this.buttons.set(c, list);
    }
    const hit = (x: number, y: number): Ctl | null => {
      const el = document.elementFromPoint(x, y) as HTMLElement | null;
      const btn = el?.closest<HTMLElement>('[data-ctl]');
      const c = btn?.dataset.ctl as Ctl | undefined;
      return c && CTLS.includes(c) ? c : null;
    };
    root.addEventListener(
      'pointerdown',
      (e) => {
        const c = hit(e.clientX, e.clientY);
        if (!c) return;
        e.preventDefault();
        if (e.pointerType === 'touch') this.usedTouch = true;
        this.pointers.set(e.pointerId, c);
        this.refreshTouch();
      },
      { passive: false },
    );
    window.addEventListener(
      'pointermove',
      (e) => {
        if (!this.pointers.has(e.pointerId)) return;
        const c = hit(e.clientX, e.clientY);
        if (c !== this.pointers.get(e.pointerId)) {
          this.pointers.set(e.pointerId, c);
          this.refreshTouch();
        }
      },
      { passive: true },
    );
    const end = (e: PointerEvent): void => {
      if (this.pointers.delete(e.pointerId)) this.refreshTouch();
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    // stop iOS scroll / zoom / callouts while playing
    root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private refreshTouch(): void {
    for (const c of CTLS) this.touch[c] = false;
    for (const c of this.pointers.values()) if (c) this.touch[c] = true;
    for (const c of CTLS) {
      for (const el of this.buttons.get(c) ?? []) el.classList.toggle('pressed', this.touch[c]);
    }
  }

  /** Poll connected gamepads (call once per frame). */
  pollGamepad(): void {
    const pads = navigator.getGamepads?.() ?? [];
    let found = false;
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      found = true;
      const ax = gp.axes[0] ?? 0;
      this.pad.steer = Math.abs(ax) > 0.15 ? ax : 0;
      if (gp.buttons[14]?.pressed) this.pad.steer = -1;
      if (gp.buttons[15]?.pressed) this.pad.steer = 1;
      this.pad.gas = Math.max(gp.buttons[7]?.value ?? 0, gp.buttons[12]?.pressed ? 1 : 0);
      this.pad.brake = Math.max(gp.buttons[6]?.value ?? 0, gp.buttons[13]?.pressed ? 1 : 0);
      this.pad.nitro = !!(gp.buttons[0]?.pressed || gp.buttons[5]?.pressed);
      const start = !!gp.buttons[9]?.pressed;
      if (start && !this.padPrev[9]) this.onAction?.('pause');
      this.padPrev[9] = start;
      break;
    }
    if (!found) {
      this.pad.steer = 0;
      this.pad.gas = 0;
      this.pad.brake = 0;
      this.pad.nitro = false;
    }
  }

  private key(...codes: string[]): boolean {
    for (const c of codes) if (this.keys.has(c)) return true;
    return false;
  }

  get steer(): number {
    let s = 0;
    if (this.key('ArrowLeft', 'KeyA') || this.touch.left) s -= 1;
    if (this.key('ArrowRight', 'KeyD') || this.touch.right) s += 1;
    if (s === 0) s = this.pad.steer || this.botSteer;
    return Math.max(-1, Math.min(1, s));
  }
  get gas(): boolean {
    return this.key('ArrowUp', 'KeyW') || this.touch.gas || this.pad.gas > 0.3;
  }
  get brake(): boolean {
    return this.key('ArrowDown', 'KeyS') || this.touch.brake || this.pad.brake > 0.3;
  }
  get nitro(): boolean {
    return this.key('Space', 'ShiftLeft', 'ShiftRight', 'KeyN') || this.touch.nitro || this.pad.nitro;
  }
}

function isDriveKey(code: string): boolean {
  return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(code);
}
