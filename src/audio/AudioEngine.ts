import type { CarSpec } from '../game/cars';

export type EngineType = CarSpec['engine'];
export type Sfx =
  | 'nitro'
  | 'crash'
  | 'hit'
  | 'ui'
  | 'confirm'
  | 'back'
  | 'boost'
  | 'beep'
  | 'go'
  | 'near'
  | 'overtake'
  | 'rival'
  | 'checkpoint'
  | 'unlock'
  | 'error'
  | 'pickup'
  | 'shift'
  | 'gameover'
  | 'warn';

interface EngineVoice {
  /** base frequency at idle (Hz) */
  idle: number;
  /** frequency at the red line (Hz) */
  red: number;
  wave: OscillatorType;
  sub: number;
  grit: number;
  electric: boolean;
  cutoff: number;
}

const VOICES: Record<EngineType, EngineVoice> = {
  v6: { idle: 38, red: 205, wave: 'sawtooth', sub: 0.45, grit: 0.25, electric: false, cutoff: 1.0 },
  i4turbo: { idle: 46, red: 260, wave: 'sawtooth', sub: 0.25, grit: 0.4, electric: false, cutoff: 1.25 },
  v8: { idle: 30, red: 165, wave: 'sawtooth', sub: 0.7, grit: 0.5, electric: false, cutoff: 0.8 },
  electric: { idle: 120, red: 980, wave: 'sine', sub: 0.0, grit: 0.0, electric: true, cutoff: 2.5 },
  v10: { idle: 44, red: 290, wave: 'sawtooth', sub: 0.35, grit: 0.3, electric: false, cutoff: 1.4 },
  v12: { idle: 48, red: 320, wave: 'square', sub: 0.3, grit: 0.2, electric: false, cutoff: 1.6 },
};

// A-minor synthwave progression: Am F C G (MIDI roots)
const PROG = [45, 41, 48, 43];
const CHORDS = [
  [57, 60, 64],
  [53, 57, 60],
  [55, 60, 64],
  [55, 59, 62],
];
const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

/**
 * Fully procedural Web Audio: synthesized engine per car type, wind, nitro
 * hiss, one-shot effects and a small synthwave sequencer for music.
 * Nothing is created until `unlock()` is called from a user gesture.
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private noise!: AudioBuffer;
  private volumes = { master: 0.8, music: 0.55, sfx: 0.85, muted: false };
  private engineType: EngineType = 'v6';
  private eng: {
    osc1: OscillatorNode;
    osc2: OscillatorNode;
    osc3: OscillatorNode;
    sub: GainNode;
    hi: GainNode;
    lfo: OscillatorNode;
    lfoGain: GainNode;
    shaper: WaveShaperNode;
    filter: BiquadFilterNode;
    out: GainNode;
    intake: GainNode;
    intakeFilter: BiquadFilterNode;
    wind: GainNode;
    windFilter: BiquadFilterNode;
    nitro: GainNode;
    scrape: GainNode;
    squeal: GainNode;
    squealFilter: BiquadFilterNode;
  } | null = null;

  private engineOn = false;
  private musicOn = false;
  private musicIntensity = 0;
  private musicTimer: number | null = null;
  private step = 0;
  private nextNote = 0;
  private delay!: DelayNode;
  private lastShift = 0;

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Create / resume the audio context. Must be called from a user gesture. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor({ latencyHint: 'interactive' });
        this.build();
      }
      if (this.ctx.state !== 'running') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  private build(): void {
    const ctx = this.ctx!;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    // feedback delay for the music arp
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = (60 / 112) * 0.75;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.delay.connect(fb).connect(this.delay);
    this.delay.connect(wet).connect(this.musicBus);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    this.buildEngine();
  }

  private noiseSource(loop = true): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = loop;
    return src;
  }

  private loops: {
    intake: GainNode;
    intakeFilter: BiquadFilterNode;
    wind: GainNode;
    windFilter: BiquadFilterNode;
    nitro: GainNode;
    scrape: GainNode;
    squeal: GainNode;
    squealFilter: BiquadFilterNode;
    rain: GainNode;
  } | null = null;

  private rainLevel = 0;
  private siren: { gain: GainNode; osc: OscillatorNode; lfo: OscillatorNode } | null = null;

  /**
   * Police siren (Pursuit): a wailing two-oscillator tone. `level` 0..1 follows how close
   * the nearest unit is; the siren is built lazily and silenced with 0.
   */
  setSiren(level: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.siren) {
      if (level <= 0) return;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 760;
      // wail: a slow LFO sweeps the pitch between ~600 and ~1100 Hz
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.55;
      const depth = ctx.createGain();
      depth.gain.value = 250;
      lfo.connect(depth).connect(osc.frequency);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1900;
      osc.connect(f).connect(gain).connect(this.sfxBus);
      osc.start();
      lfo.start();
      this.siren = { gain, osc, lfo };
    }
    this.siren.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.05, ctx.currentTime, 0.25);
  }

  /** Rain ambience: a soft, high hiss (0 = off). */
  setRain(level: number): void {
    this.rainLevel = level;
    if (this.ctx && this.loops) this.loops.rain.gain.setTargetAtTime(level * 0.11, this.ctx.currentTime, 0.6);
  }

  /** Noise-based loops (intake roar, wind, nitro hiss, scrape, tyre squeal) – built once. */
  private buildLoops(): void {
    const ctx = this.ctx!;
    const loop = (rate: number, type: BiquadFilterType, freq: number, q: number): [GainNode, BiquadFilterNode] => {
      const g = ctx.createGain();
      g.gain.value = 0;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const src = this.noiseSource();
      src.playbackRate.value = rate;
      src.connect(f).connect(g).connect(this.sfxBus);
      src.start();
      return [g, f];
    };
    const [intake, intakeFilter] = loop(1, 'bandpass', 600, 1.2);
    const [wind, windFilter] = loop(0.7, 'lowpass', 600, 0.7);
    const [nitro] = loop(1.3, 'bandpass', 2600, 0.6);
    const [scrape] = loop(0.9, 'bandpass', 3400, 3);
    // a very narrow band of noise reads as the tonal howl of a sliding tyre
    const [squeal, squealFilter] = loop(1, 'bandpass', 1750, 9);
    const [rain] = loop(0.85, 'highpass', 2200, 0.5);
    rain.gain.value = this.rainLevel * 0.11;
    this.loops = { intake, intakeFilter, wind, windFilter, nitro, scrape, squeal, squealFilter, rain };
  }

  private buildEngine(): void {
    const ctx = this.ctx!;
    if (!this.loops) this.buildLoops();
    if (this.eng) {
      for (const o of [this.eng.osc1, this.eng.osc2, this.eng.osc3, this.eng.lfo]) {
        try {
          o.stop();
        } catch {
          /* already stopped */
        }
      }
      this.eng.out.disconnect();
    }
    const v = VOICES[this.engineType];
    const out = ctx.createGain();
    out.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = v.electric ? 2 : 5;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    const k = 2 + v.grit * 18;
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    shaper.curve = curve;
    const amMod = ctx.createGain();
    amMod.gain.value = 0.7;
    const osc1 = ctx.createOscillator();
    osc1.type = v.wave;
    const osc2 = ctx.createOscillator();
    osc2.type = v.electric ? 'triangle' : 'square';
    const osc3 = ctx.createOscillator();
    osc3.type = v.electric ? 'sine' : 'sawtooth';
    const g1 = ctx.createGain();
    g1.gain.value = v.electric ? 0.25 : 0.32;
    const sub = ctx.createGain();
    sub.gain.value = v.sub * 0.5;
    const hi = ctx.createGain();
    hi.gain.value = v.electric ? 0.1 : 0.12;
    osc1.connect(g1).connect(amMod);
    osc2.connect(sub).connect(amMod);
    osc3.connect(hi).connect(amMod);
    // firing-pulse amplitude modulation gives the burble
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = v.electric ? 0.05 : 0.3;
    lfo.connect(lfoGain).connect(amMod.gain);
    amMod.connect(shaper).connect(filter).connect(out).connect(this.sfxBus);
    osc1.start();
    osc2.start();
    osc3.start();
    lfo.start();
    this.eng = { osc1, osc2, osc3, sub, hi, lfo, lfoGain, shaper, filter, out, ...this.loops! };
  }

  setEngineType(type: EngineType): void {
    if (type === this.engineType && this.eng) return;
    this.engineType = type;
    if (this.ctx) this.buildEngine();
  }

  setVolumes(master: number, music: number, sfx: number, muted: boolean): void {
    this.volumes = { master, music, sfx, muted };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const v = this.volumes;
    this.master.gain.setTargetAtTime(v.muted ? 0 : v.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(v.music * 0.55, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(v.sfx, t, 0.05);
  }

  setEngineRunning(on: boolean): void {
    this.engineOn = on;
    if (!on && this.eng && this.ctx) {
      const t = this.ctx.currentTime;
      for (const g of [this.eng.out, this.eng.intake, this.eng.wind, this.eng.nitro, this.eng.scrape, this.eng.squeal]) g.gain.setTargetAtTime(0, t, 0.08);
    }
  }

  /** Per-frame engine update (cheap: only AudioParam ramps). */
  updateEngine(rpm: number, throttle: number, speed01: number, nitro: boolean, scrape: number, shift: number, skid = 0): void {
    const e = this.eng;
    const ctx = this.ctx;
    if (!e || !ctx || !this.engineOn) return;
    const t = ctx.currentTime;
    const v = VOICES[this.engineType];
    const f = v.idle + (v.red - v.idle) * rpm;
    const dip = shift > 0.6 ? 0.82 : 1;
    const tc = 0.04;
    e.osc1.frequency.setTargetAtTime(f * dip, t, tc);
    e.osc2.frequency.setTargetAtTime(f * 0.5 * dip, t, tc);
    e.osc3.frequency.setTargetAtTime(f * (v.electric ? 3.01 : 2.005) * dip, t, tc);
    e.lfo.frequency.setTargetAtTime(v.electric ? 7 : f * 0.5, t, tc);
    const cut = (v.electric ? 900 : 280) + (throttle * 1700 + rpm * 1500) * v.cutoff;
    e.filter.frequency.setTargetAtTime(cut, t, 0.05);
    const load = 0.32 + throttle * 0.5 + (nitro ? 0.15 : 0);
    e.out.gain.setTargetAtTime(load * 0.42, t, 0.06);
    e.intake.gain.setTargetAtTime(v.electric ? 0.02 : throttle * 0.06 * (0.4 + rpm), t, 0.06);
    e.intakeFilter.frequency.setTargetAtTime(400 + rpm * 1600, t, 0.06);
    e.wind.gain.setTargetAtTime(speed01 * speed01 * 0.35, t, 0.1);
    e.windFilter.frequency.setTargetAtTime(400 + speed01 * 1800, t, 0.1);
    e.nitro.gain.setTargetAtTime(nitro ? 0.22 : 0, t, nitro ? 0.03 : 0.12);
    e.scrape.gain.setTargetAtTime(scrape > 0 ? 0.25 * scrape : 0, t, 0.03);
    const sq = skid > 0.35 ? Math.min(1, (skid - 0.35) / 0.5) : 0;
    e.squeal.gain.setTargetAtTime(sq * 0.5, t, sq > 0 ? 0.05 : 0.09);
    // slight pitch wander so the squeal doesn't sound like a steady whistle
    e.squealFilter.frequency.setTargetAtTime(1500 + sq * 380 + Math.sin(t * 23) * 90 + Math.sin(t * 61) * 40, t, 0.03);
    if (shift > 0.95 && t - this.lastShift > 0.25 && !v.electric) {
      this.lastShift = t;
      this.play('shift');
    }
  }

  // ------------------------------------------------------------------ SFX

  private env(g: GainNode, t: number, a: number, peak: number, d: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number, dest: AudioNode = this.sfxBus): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    this.env(g, t, 0.005, vol, dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(t: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q = 1, dest: AudioNode = this.sfxBus): void {
    const ctx = this.ctx!;
    const src = this.noiseSource(false);
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    this.env(g, t, 0.004, vol, dur);
    src.connect(flt).connect(g).connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  play(name: Sfx): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.005;
    switch (name) {
      case 'pickup':
        this.tone('sawtooth', 440, 1760, t, 0.25, 0.08);
        this.tone('sine', 880, 2640, t + 0.05, 0.3, 0.08);
        break;
      case 'nitro':
        this.burst(t, 0.5, 0.35, 'bandpass', 600, 4200, 0.8);
        this.tone('sawtooth', 90, 45, t, 0.35, 0.12);
        break;
      case 'boost':
        this.tone('sawtooth', 220, 880, t, 0.35, 0.09);
        this.burst(t, 0.4, 0.22, 'highpass', 1200, 5000, 0.7);
        break;
      case 'crash':
        this.burst(t, 0.9, 0.9, 'lowpass', 3000, 120, 0.7);
        this.burst(t, 0.35, 0.5, 'bandpass', 2500, 900, 2);
        this.tone('sine', 120, 38, t, 0.45, 0.5);
        this.tone('square', 1900, 1100, t + 0.04, 0.18, 0.05);
        break;
      case 'hit':
        this.burst(t, 0.45, 0.6, 'lowpass', 2200, 160, 0.8);
        this.tone('sine', 95, 45, t, 0.3, 0.35);
        break;
      case 'near':
        this.burst(t, 0.35, 0.3, 'bandpass', 500, 2400, 1.5);
        break;
      case 'overtake':
        this.burst(t, 0.22, 0.14, 'bandpass', 1800, 600, 1.2);
        break;
      case 'rival':
        [0, 4, 7, 12].forEach((n, i) => this.tone('square', midi(69 + n), midi(69 + n), t + i * 0.08, 0.2, 0.06));
        break;
      case 'checkpoint':
        this.tone('square', 880, 880, t, 0.09, 0.08);
        this.tone('square', 1318, 1318, t + 0.1, 0.25, 0.08);
        break;
      case 'unlock':
        [0, 4, 7, 11, 12].forEach((n, i) => this.tone('triangle', midi(72 + n), midi(72 + n), t + i * 0.07, 0.3, 0.1));
        break;
      case 'ui':
        this.tone('sine', 1500, 1100, t, 0.05, 0.06);
        break;
      case 'confirm':
        this.tone('triangle', 660, 660, t, 0.06, 0.09);
        this.tone('triangle', 990, 990, t + 0.06, 0.12, 0.09);
        break;
      case 'back':
        this.tone('triangle', 700, 440, t, 0.1, 0.08);
        break;
      case 'error':
        this.tone('square', 200, 150, t, 0.18, 0.06);
        break;
      case 'beep':
        this.tone('square', 587, 587, t, 0.18, 0.09);
        break;
      case 'go':
        this.tone('square', 1175, 1175, t, 0.45, 0.1);
        this.tone('sawtooth', 587, 587, t, 0.45, 0.05);
        break;
      case 'shift':
        this.burst(t, 0.08, 0.12, 'bandpass', 900, 300, 2);
        break;
      case 'warn':
        this.tone('square', 990, 990, t, 0.08, 0.05);
        break;
      case 'gameover':
        [0, -3, -7, -12].forEach((n, i) => this.tone('triangle', midi(64 + n), midi(64 + n), t + i * 0.16, 0.4, 0.09));
        break;
    }
  }

  // ------------------------------------------------------------------ music

  /** 0 = off, ~0.4 = menu groove, 1 = full race track. */
  setMusic(intensity: number): void {
    this.musicIntensity = intensity;
    if (!this.ctx) return;
    if (intensity > 0 && !this.musicOn) {
      this.musicOn = true;
      this.step = 0;
      this.nextNote = this.ctx.currentTime + 0.1;
      this.musicTimer = window.setInterval(() => this.schedule(), 40);
    } else if (intensity <= 0 && this.musicOn) {
      this.musicOn = false;
      if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const spb = 60 / 112 / 4; // sixteenth notes
    if (this.nextNote < ctx.currentTime - 0.2) this.nextNote = ctx.currentTime + 0.05;
    while (this.nextNote < ctx.currentTime + 0.15) {
      this.note(this.step, this.nextNote, spb);
      this.nextNote += spb;
      this.step = (this.step + 1) % 256;
    }
  }

  private note(step: number, t: number, spb: number): void {
    const I = this.musicIntensity;
    const bar = Math.floor(step / 16) % 4;
    const s = step % 16;
    const root = PROG[bar];
    const chord = CHORDS[bar];
    const bus = this.musicBus;
    const full = I > 0.7;
    // bass: driving eighths with octave jumps
    if (s % 2 === 0) {
      const n = root + (s % 4 === 2 ? 12 : 0);
      this.synth('sawtooth', midi(n - 12), t, spb * 1.7, 0.13, 420 + I * 400, bus);
    }
    // arp
    if (I > 0.3) {
      const n = chord[(s + (s >> 2)) % 3] + 12 + (s % 8 === 7 ? 12 : 0);
      this.synth('square', midi(n), t, spb * 0.8, 0.035, 2200, bus, true);
    }
    // pad on each bar
    if (s === 0) {
      for (const n of chord) {
        this.synth('sawtooth', midi(n), t, spb * 15.5, 0.022, 900, bus);
        this.synth('sawtooth', midi(n) * 1.006, t, spb * 15.5, 0.018, 900, bus);
      }
    }
    if (!full) {
      if (I > 0.3 && s % 8 === 0) this.kick(t, 0.35);
      return;
    }
    if (s % 4 === 0) this.kick(t, 0.75);
    if (s === 4 || s === 12) this.snare(t);
    if (s % 2 === 1) this.hat(t, s % 4 === 3 ? 0.05 : 0.03);
  }

  private synth(type: OscillatorType, f: number, t: number, dur: number, vol: number, cutoff: number, dest: AudioNode, delay = false): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = cutoff;
    flt.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.2));
    g.gain.setTargetAtTime(0.0001, t + dur * 0.6, dur * 0.25);
    o.connect(flt).connect(g).connect(dest);
    if (delay) g.connect(this.delay);
    o.start(t);
    o.stop(t + dur + 0.3);
  }

  private kick(t: number, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.32);
  }

  private snare(t: number): void {
    this.burst(t, 0.18, 0.16, 'highpass', 1800, 1200, 0.7, this.musicBus);
    this.tone('triangle', 220, 160, t, 0.1, 0.06, this.musicBus);
  }

  private hat(t: number, vol: number): void {
    this.burst(t, 0.04, vol, 'highpass', 8000, 7000, 0.7, this.musicBus);
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }
}
