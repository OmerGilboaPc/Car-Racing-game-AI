import type { AudioEngine, Sfx } from '../audio/AudioEngine';
import { isTouchDevice } from '../core/Engine';
import type { Input } from '../core/Input';
import { formatInt } from '../core/math';
import { BOOSTER_IDS, BOOSTER_MAX, BOOSTERS, type BoosterId } from '../game/boosters';
import { CARS, UPGRADE_INFO, UPGRADE_KINDS, UPGRADE_MAX, carById, carClass, performanceIndex, upgradeCost, upgradedSpec, type CarSpec, type UpgradeKind } from '../game/cars';
import { FINISHES, NEON_COLORS, PAINT_COLORS, RIM_COLORS, customCost, type CarCustom, type Swatch } from '../game/paint';
import { BOOSTER_ICONS, PART_ICONS, svgIcon } from './icons';
import type { Game, GameHooks, GameState, Hud, PopupKind } from '../game/Game';
import type { RunResult } from '../game/Run';
import { levelInfo, missionById, type MissionReport } from '../game/Missions';
import { GAME_MODES, type GameMode, type Save } from '../game/Save';
import { TRACKS, trackById } from '../world/Track';
import { TROPHIES } from '../game/Trophies';
import { dailySpec, dayKey } from '../game/Daily';
import { DAILY_REWARD } from '../game/Run';
import { CAREER, MAX_STARS, goalText, tierOpen, totalStars, type CareerEvent } from '../game/Career';
import { LOGIN_REWARDS } from '../game/LoginReward';
import { MASTERY_KM, MASTERY_MAX, masteryLevel, masteryProgress } from '../game/Mastery';

const MODE_NAMES: Record<GameMode, string> = {
  endless: 'ENDLESS',
  timeattack: 'TIME ATTACK',
  race: 'STREET RACE',
  knockout: 'KNOCKOUT',
  duel: 'DUEL',
  cup: 'CHAMPIONSHIP',
  speedtrap: 'SPEED TRAP',
  nearmiss: 'THRILL RIDE',
  daily: 'DAILY CHALLENGE',
  pursuit: 'PURSUIT',
};
const isRace = (m: GameMode): m is 'race' | 'knockout' | 'duel' | 'cup' => m === 'race' || m === 'knockout' || m === 'duel' || m === 'cup';
import type { AtmosphereId } from '../world/Atmosphere';

type BaseScreen = 'loading' | 'menu' | 'mode' | 'garage' | 'tune' | 'career' | 'hud';
type Overlay = 'pause' | 'over' | 'settings' | 'confirm' | 'trophies' | 'login' | 'photo';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

const ARC_LEN = 252;

/** DOM user interface: screens, HUD, popups, settings and garage. */
export class UI implements GameHooks {
  game!: Game;
  private base: BaseScreen = 'loading';
  private overlays = new Set<Overlay>();
  private settingsReturn: Overlay | null = null;
  private garageIndex = 0;
  private last: Record<string, string | number | boolean> = {};
  private popupEls: HTMLElement[] = [];
  private toastTimer = 0;
  private busy = false;
  private el = {
    hudScore: $('hud-score'),
    hudMult: $('hud-mult'),
    hudChain: $('hud-chain'),
    hudDist: $('hud-dist'),
    hudSpeed: $('hud-speed'),
    hudGear: $('hud-gear'),
    hudNitro: $('hud-nitro'),
    hudHearts: $('hud-hearts'),
    hudTimer: $('hud-timer'),
    hudCp: $('hud-cp'),
    hudRival: $('hud-rival'),
    hudPos: $('hud-pos'),
    hudTogo: $('hud-togo'),
    hudStandings: $('hud-standings'),
    hudRaceBar: $('hud-racebar'),
    hudFps: $('hud-fps'),
    speedo: $('speedo'),
    arc: $('speedo-arc'),
    popups: $('popups'),
    countdown: $('countdown'),
    flash: $('flash'),
    fade: $('fade'),
    nitroBtn: document.querySelector<HTMLElement>('.tc-btn.nitro'),
  };

  constructor(
    private save: Save,
    private audio: AudioEngine,
    private input: Input,
  ) {
    if (isTouchDevice()) document.body.classList.add('touch');
    this.input.attachTouch($('touch'));
    this.bindButtons();
    this.bindSettings();
    this.applyBodyFlags();
    this.refreshMenu();
  }

  // ------------------------------------------------------------------ screens

  private setBase(s: BaseScreen): void {
    this.base = s;
    if (s === 'menu' && this.save.loginPending()) window.setTimeout(() => this.openLogin(), 450);
    for (const id of ['loading', 'menu', 'mode', 'garage', 'tune', 'career', 'hud'] as BaseScreen[]) {
      $(`screen-${id}`).classList.toggle('active', id === s);
    }
  }

  private open(o: Overlay): void {
    this.overlays.add(o);
    $(`screen-${o === 'over' ? 'over' : o}`).classList.add('active');
  }

  private close(o: Overlay): void {
    this.overlays.delete(o);
    $(`screen-${o}`).classList.remove('active');
  }

  /** Fade to black, run `fn`, fade back in. */
  transition(fn: () => void): void {
    if (this.busy) return;
    this.busy = true;
    this.el.fade.classList.add('on');
    window.setTimeout(() => {
      try {
        fn();
      } finally {
        window.setTimeout(() => {
          this.el.fade.classList.remove('on');
          this.busy = false;
        }, 60);
      }
    }, 240);
  }

  private sfx(s: Sfx): void {
    this.audio.play(s);
  }

  setLoading(progress: number, text?: string): void {
    $('loader-bar').style.width = `${Math.round(progress * 100)}%`;
    if (text) $('loading-text').textContent = text;
  }

  /** Loading finished: wait for a tap (needed to unlock audio on mobile). */
  ready(onStart: () => void): void {
    this.setLoading(1, 'Ready');
    const btn = $('btn-tap');
    btn.classList.remove('hidden');
    $('loading-hint').textContent = isTouchDevice() ? 'Best in landscape · Sound on' : 'Press Enter or click to start';
    const go = (): void => {
      btn.removeEventListener('click', go);
      window.removeEventListener('keydown', key);
      onStart();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.code === 'Enter' || e.code === 'Space') go();
    };
    btn.addEventListener('click', go);
    window.addEventListener('keydown', key);
  }

  showError(msg: string): void {
    this.setLoading(0, msg);
    $('loading-text').style.color = '#ff8b97';
  }

  // ------------------------------------------------------------------ hooks from Game

  state(s: GameState, prev: GameState): void {
    switch (s) {
      case 'menu':
        this.close('pause');
        this.close('over');
        this.refreshMenu();
        if (this.base !== 'mode' && this.base !== 'career') this.setBase('menu');
        break;
      case 'garage':
        this.setBase('garage');
        break;
      case 'countdown':
      case 'racing':
        this.close('pause');
        this.close('over');
        this.setBase('hud');
        if (prev !== 'paused' && s === 'countdown') this.resetHud();
        break;
      case 'paused':
        this.open('pause');
        break;
      case 'finishing':
        break;
      case 'gameover':
        break;
    }
  }

  popup(text: string, kind: PopupKind, sub?: string): void {
    const p = document.createElement('div');
    p.className = `popup ${kind}`;
    p.textContent = text;
    if (sub) {
      const s = document.createElement('small');
      s.textContent = sub;
      p.appendChild(s);
    }
    this.el.popups.appendChild(p);
    this.popupEls.push(p);
    while (this.popupEls.length > 3) this.popupEls.shift()!.remove();
    window.setTimeout(() => {
      p.remove();
      const i = this.popupEls.indexOf(p);
      if (i >= 0) this.popupEls.splice(i, 1);
    }, 1300);
  }

  countdown(n: number): void {
    const c = this.el.countdown;
    c.innerHTML = '';
    const s = document.createElement('span');
    s.textContent = n > 0 ? String(n) : 'GO!';
    if (n === 0) s.className = 'go';
    c.appendChild(s);
    if (n === 0) window.setTimeout(() => s.remove(), 900);
  }

  damage(strength: number): void {
    const f = this.el.flash;
    f.style.setProperty('--flash', String(Math.min(1, strength)));
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
    if (navigator.vibrate && strength > 0.5) {
      try {
        navigator.vibrate(60);
      } catch {
        /* not allowed */
      }
    }
  }

  gameOver(r: RunResult, best: boolean, earned: number, report: MissionReport): void {
    const cup = r.cup;
    const titles: Record<RunResult['reason'], string> = {
      wrecked: 'WRECKED',
      timeup: "TIME'S UP",
      eliminated: 'KNOCKED OUT',
      busted: 'BUSTED!',
      finished: r.mode === 'pursuit' ? 'ESCAPED!' : r.place === 1 ? (r.mode === 'knockout' ? 'LAST ONE STANDING' : r.mode === 'duel' ? 'DUEL WON!' : 'WINNER!') : r.mode === 'duel' ? 'DUEL LOST' : `FINISHED P${r.place}`,
    };
    const daily = r.daily;
    const career = r.career ? CAREER.flatMap((t) => t.events).find((e) => e.id === r.career!.event) : undefined;
    $('over-title').textContent = career && r.career
      ? r.career.stars > 0
        ? `${'★'.repeat(r.career.stars)}${'☆'.repeat(3 - r.career.stars)}`
        : 'NO STARS'
      : daily
      ? daily.cleared
        ? 'CHALLENGE CLEARED'
        : 'CHALLENGE FAILED'
      : cup && cup.done ? (cup.pos === 1 ? 'CHAMPION!' : `CUP: P${cup.pos}`) : cup ? `ROUND ${cup.round}: P${r.place}` : r.mode === 'speedtrap' && r.reason === 'finished' ? 'TRAPS CLEARED' : titles[r.reason];
    $('over-title').classList.toggle('win', r.career ? r.career.stars > 0 : daily ? daily.cleared : cup ? cup.done && cup.pos === 1 : r.reason === 'finished' && r.place === 1);
    this.countUp($('over-score'), r.score, 1100);
    $('over-best').classList.toggle('hidden', !best);
    const race = isRace(r.mode);
    const bestPlace = isRace(r.mode) ? this.save.data.bestPlace[r.mode] : 0;
    $('over-sub').textContent = career
      ? `CAREER · ${career.name.toUpperCase()} · ${race && r.place > 0 ? `P${r.place} OF ${r.field}` : `${formatInt(r.score)} PTS`}`
      : cup
      ? `CHAMPIONSHIP · ROUND ${cup.round} OF ${cup.rounds} · ${cup.done ? 'FINAL' : `P${cup.pos} OVERALL`}`
      : race
        ? `${MODE_NAMES[r.mode]} · ${r.place > 0 ? `P${r.place} OF ${r.field}` : ''} · BEST ${bestPlace ? `P${bestPlace}` : '–'}`
        : daily
          ? `DAILY · TARGET ${formatInt(r.target)} · BEST ${formatInt(this.save.data.best.daily)}`
          : `${MODE_NAMES[r.mode]} · BEST ${formatInt(this.save.data.best[r.mode])}`;
    $('over-dist').textContent = `${(r.distance / 1000).toFixed(2)} km`;
    $('over-speed').textContent = `${Math.round(r.maxSpeed)} km/h`;
    $('over-overtakes').textContent = String(r.overtakes);
    $('over-near').textContent = String(r.nearMisses);
    const trap = r.mode === 'speedtrap';
    const chase = r.mode === 'pursuit';
    $('over-rivals-label').textContent = race ? 'POSITION' : trap ? 'AVG TRAP' : chase ? 'POLICE' : 'RIVALS';
    $('over-rivals').textContent = chase
      ? r.reason === 'finished' ? 'ESCAPED' : 'BUSTED'
      : race
      ? `${r.place}/${r.field}`
      : trap
        ? `${r.traps.length ? Math.round(r.traps.reduce((a, b) => a + b, 0) / r.traps.length) : 0} km/h`
        : String(r.rivals);
    $('over-chain').textContent = `x${r.maxChain}`;
    $('over-coins').textContent = formatInt(earned);
    const parts = [`${formatInt(r.scoreCoins)} score`];
    if (r.rivalCoins > 0) parts.push(`${formatInt(r.rivalCoins)} rivals`);
    if (r.placeCoins > 0) parts.push(chase ? `${formatInt(r.placeCoins)} escape` : `${formatInt(r.placeCoins)} for P${r.place}`);
    if (cup && cup.prize > 0) parts.push(`${formatInt(cup.prize)} cup prize`);
    if (daily && daily.reward > 0) parts.push(`${formatInt(daily.reward)} daily`);
    if (r.career && r.career.reward > 0) parts.push(`${formatInt(r.career.reward)} career`);
    $('over-coins-detail').textContent = `(${parts.join(' + ')})${r.coinMult > 1 ? ` ×${r.coinMult} doubler` : ''}`;
    const order = $('over-order');
    order.innerHTML = '';
    order.classList.toggle('hidden', !r.order);
    order.classList.toggle('cup', !!cup);
    const rows = cup
      ? cup.rows.map((c) => ({ name: c.name, color: c.color, me: c.me, out: false, extra: `${c.points} pts` }))
      : (r.order ?? []).map((o) => ({ ...o, extra: '' }));
    for (const [i, o] of rows.entries()) {
      const li = document.createElement('li');
      li.className = (o.me ? 'me ' : '') + (o.out ? 'out' : '');
      li.innerHTML = `<em>${i + 1}</em><i style="background:${o.color}"></i><span></span><small></small>`;
      li.querySelector('span')!.textContent = o.name;
      li.querySelector('small')!.textContent = o.extra;
      order.appendChild(li);
    }
    // driver XP and missions
    const lv = levelInfo(this.save.data.xp);
    $('over-level').textContent = `LV ${lv.level}`;
    $('over-xp').textContent = `+${report.xp} XP`;
    const bar = $('over-xp-bar');
    bar.style.transition = 'none';
    bar.style.width = report.levelAfter > report.levelBefore ? '0%' : `${Math.max(0, ((lv.into - report.xp) / lv.need) * 100)}%`;
    window.setTimeout(() => {
      bar.style.transition = '';
      bar.style.width = `${(lv.into / lv.need) * 100}%`;
    }, 350);
    const ms = $('over-missions');
    ms.innerHTML = '';
    if (report.levelAfter > report.levelBefore) {
      const li = document.createElement('li');
      li.className = 'lvl';
      li.textContent = `LEVEL UP! You are now level ${report.levelAfter}`;
      ms.appendChild(li);
    }
    for (const m of report.completed) {
      const li = document.createElement('li');
      li.textContent = `MISSION COMPLETE: ${m.text}`;
      const b = document.createElement('b');
      b.textContent = `+${formatInt(m.reward)}`;
      li.appendChild(b);
      ms.appendChild(li);
    }
    if (daily) {
      const li = document.createElement('li');
      li.className = daily.cleared ? '' : 'fail';
      li.textContent = daily.reward > 0
        ? `DAILY CLEARED · ${daily.streak} DAY STREAK`
        : daily.cleared
          ? 'DAILY ALREADY CLEARED TODAY'
          : `MISSED THE TARGET BY ${formatInt(Math.max(0, r.target - r.score))}`;
      if (daily.reward > 0) {
        const b = document.createElement('b');
        b.textContent = `+${formatInt(daily.reward)}`;
        li.appendChild(b);
      }
      ms.appendChild(li);
    }
    if (career && r.career) {
      const li = document.createElement('li');
      const c = r.career;
      li.className = c.stars ? 'trophy' : 'fail';
      const next = c.best < 3 ? goalText(career, c.best) : 'all stars earned';
      li.textContent = c.newStars > 0 ? `+${c.newStars} STAR${c.newStars > 1 ? 'S' : ''} · NEXT: ${next}` : c.best >= 3 ? 'ALL THREE STARS EARNED' : `NEXT STAR: ${next}`;
      if (c.reward > 0) {
        const b = document.createElement('b');
        b.textContent = `+${formatInt(c.reward)}`;
        li.appendChild(b);
      }
      ms.appendChild(li);
    }
    if (r.mastery) {
      // car mastery: a slim progress row, highlighted on a level-up
      const m = r.mastery;
      const li = document.createElement('li');
      li.className = m.level > m.prev ? 'trophy mastery' : 'mastery';
      const name = carById(m.car).name;
      li.textContent = m.level > m.prev ? `${name} MASTERY ${m.level}!` : `${name} MASTERY ${m.level}${m.level >= MASTERY_MAX ? ' · MAX' : ''}`;
      const bar = document.createElement('i');
      bar.className = 'mastery-bar';
      bar.style.setProperty('--p', `${Math.round(m.progress * 100)}%`);
      li.appendChild(bar);
      if (m.reward > 0) {
        const b = document.createElement('b');
        b.textContent = `+${formatInt(m.reward)}`;
        li.appendChild(b);
      }
      ms.appendChild(li);
    }
    let trophyCoins = 0;
    for (const t of r.trophies ?? []) {
      trophyCoins += t.reward;
      const li = document.createElement('li');
      li.className = 'trophy';
      li.textContent = `TROPHY: ${t.name}`;
      const b = document.createElement('b');
      b.textContent = `+${formatInt(t.reward)}`;
      li.appendChild(b);
      ms.appendChild(li);
    }
    const extra = report.bonusCoins + trophyCoins + (daily?.reward ?? 0) + (r.career?.reward ?? 0) + (r.mastery?.reward ?? 0);
    this.countUp($('over-coins'), earned + extra, 1300, 350);
    if (report.completed.length || r.trophies?.length || report.levelAfter > report.levelBefore) window.setTimeout(() => this.sfx('unlock'), 900);
    $('btn-again').textContent = cup ? (cup.done ? 'NEW CUP' : `ROUND ${cup.round + 1} ›`) : career ? 'RETRY EVENT' : 'RACE AGAIN';
    this.open('over');
    if (best) window.setTimeout(() => this.sfx('unlock'), 500);
    this.refreshMenu();
  }

  // ------------------------------------------------------------------ HUD

  private resetHud(): void {
    this.last = {};
    this.el.countdown.innerHTML = '';
    for (const p of this.popupEls) p.remove();
    this.popupEls.length = 0;
    const mode = this.game.mode;
    const timed = mode === 'timeattack' || mode === 'speedtrap' || mode === 'nearmiss';
    const ta = timed || mode === 'daily';
    const race = isRace(mode);
    this.el.hudTimer.classList.toggle('trap', mode === 'speedtrap');
    $('screen-hud').classList.toggle('race-mode', race);
    this.el.hudHearts.classList.toggle('hidden', mode !== 'endless' && mode !== 'daily');
    this.el.hudTimer.classList.toggle('hidden', !timed);
    this.el.hudCp.classList.toggle('hidden', !ta);
    this.el.hudPos.classList.toggle('hidden', !race);
    this.el.hudTogo.classList.toggle('hidden', !race && mode !== 'pursuit');
    $('hud-pursuit').classList.toggle('hidden', mode !== 'pursuit');
    $('screen-hud').classList.toggle('pursuit-mode', mode === 'pursuit');
    this.el.hudStandings.classList.toggle('hidden', !race);
    this.el.hudStandings.innerHTML = '';
    this.standingRows.length = 0;
    this.el.hudRaceBar.classList.toggle('hidden', !race || mode === 'knockout');
    for (const d of this.raceDots) d.remove();
    this.raceDots.length = 0;
  }

  private set(key: string, value: string | number | boolean, apply: () => void): void {
    if (this.last[key] === value) return;
    this.last[key] = value;
    apply();
  }

  /** Called every frame while racing. Only touches the DOM when values change. */
  updateHud(h: Hud): void {
    if (this.base !== 'hud') return;
    const e = this.el;
    const score = Math.floor(h.score);
    this.set('score', score, () => (e.hudScore.textContent = formatInt(score)));
    const mult = h.mult.toFixed(1);
    this.set('mult', mult, () => {
      e.hudMult.textContent = `x${mult}`;
      e.hudMult.classList.toggle('hot', h.mult >= 2);
    });
    const chain = Math.round(h.chainT * 50);
    this.set('chain', chain, () => (e.hudChain.style.width = `${chain * 2}%`));
    const dist = (h.distance / 1000).toFixed(1);
    this.set('dist', dist, () => (e.hudDist.textContent = `${dist} km`));
    const speed = Math.round(h.speed);
    this.set('speed', speed, () => {
      e.hudSpeed.textContent = String(speed);
      const frac = Math.min(1, h.speed / 480);
      e.arc.style.strokeDashoffset = String(ARC_LEN * (1 - frac));
    });
    this.set('gear', h.gear, () => (e.hudGear.textContent = speed < 1 ? 'N' : String(h.gear)));
    const nitro = Math.round(h.nitro * 100);
    this.set('nitro', nitro, () => {
      e.hudNitro.style.transform = `scaleX(${nitro / 100})`;
      e.nitroBtn?.classList.toggle('empty', nitro < 6);
    });
    this.set('nitroOn', h.nitroActive, () => e.speedo.classList.toggle('nitro', h.nitroActive));
    if (h.mode === 'endless' || h.mode === 'daily') {
      this.set('hearts', h.hearts, () => {
        const hs = e.hudHearts.children;
        for (let i = 0; i < hs.length; i++) hs[i].classList.toggle('lost', i >= h.hearts);
      });
      if (h.mode === 'daily') {
        const left = Math.max(0, h.target - Math.floor(h.score));
        const cp = left > 0 ? `TARGET ${formatInt(h.target)} · ${formatInt(left)} TO GO` : 'TARGET BEATEN!';
        this.set('cp', cp, () => {
          e.hudCp.textContent = cp;
          e.hudCp.classList.toggle('done', left <= 0);
        });
      }
    } else if (isRace(h.mode)) {
      this.updateRaceHud(h);
    } else if (h.mode === 'pursuit') {
      const togo = h.togo >= 1000 ? `${(h.togo / 1000).toFixed(1)} km` : `${Math.round(h.togo / 10) * 10} m`;
      this.set('togo', togo, () => (e.hudTogo.textContent = `ESCAPE IN ${togo}`));
      const heat = Math.round(h.heat * 100);
      this.set('heat', heat, () => {
        const bar = $('hud-heat');
        bar.style.transform = `scaleX(${heat / 100})`;
        $('hud-pursuit').classList.toggle('danger', h.danger);
      });
      const gap = h.copGap === Infinity ? '—' : h.copGap < 1 ? 'ON YOU' : `${Math.round(h.copGap)} m`;
      this.set('cops', gap, () => ($('hud-cops').textContent = `POLICE ${gap}`));
      const close = h.copGap < 45;
      this.set('copsClose', close, () => $('screen-hud').classList.toggle('cops-close', close));
    } else if (h.mode === 'speedtrap') {
      const last = h.trapLast > 0 ? `${h.trapLast}` : '---';
      this.set('timer', last, () => (e.hudTimer.textContent = last));
      const cp = `TRAP ${Math.min(h.trapCount + 1, h.trapTotal)}/${h.trapTotal} IN ${Math.round(h.nextCheckpoint / 10) * 10} m`;
      this.set('cp', cp, () => (e.hudCp.textContent = cp));
    } else {
      const t = h.timeLeft.toFixed(1);
      this.set('timer', t, () => {
        e.hudTimer.textContent = t;
        e.hudTimer.classList.toggle('low', h.timeLeft < 10);
      });
      if (h.mode === 'nearmiss') this.set('cp', 'thrill', () => (e.hudCp.textContent = 'NEAR MISS = +2s'));
      else {
        const cp = Math.round(h.nextCheckpoint / 10) * 10;
        this.set('cp', cp, () => (e.hudCp.textContent = `CHECKPOINT ${cp} m`));
      }
    }
    const rival = h.rivalGap === null ? -9999 : Math.round(h.rivalGap);
    this.set('rival', rival, () => {
      const on = h.rivalGap !== null && h.rivalGap > 0;
      e.hudRival.classList.toggle('hidden', !on);
      if (on) e.hudRival.lastElementChild!.textContent = `${rival} m`;
    });
    if (this.save.data.settings.showFps) {
      const fps = Math.round(h.fps);
      this.set('fps', fps, () => (e.hudFps.textContent = `${fps} FPS`));
    }
  }

  private raceDots: HTMLElement[] = [];
  private standingRows: Array<{ li: HTMLElement; dot: HTMLElement; name: HTMLElement; gap: HTMLElement }> = [];

  private updateRaceHud(h: Hud): void {
    const e = this.el;
    this.set('pos', `${h.position}/${h.field}`, () => {
      e.hudPos.firstElementChild!.textContent = `P${h.position}`;
      e.hudPos.lastElementChild!.textContent = `/${h.field}`;
      e.hudPos.classList.toggle('lead', h.position === 1);
    });
    const togo = h.togo >= 1000 ? `${(h.togo / 1000).toFixed(1)} km` : `${Math.round(h.togo / 10) * 10} m`;
    const label = h.mode !== 'knockout' ? `${togo} TO GO` : h.danger ? `LAST! GATE IN ${togo}` : `GATE IN ${togo}`;
    this.set('togo', label, () => {
      e.hudTogo.textContent = label;
      e.hudTogo.classList.toggle('danger', h.danger);
    });
    // progress bar: one dot per car along the race distance
    if (h.mode !== 'knockout') {
      while (this.raceDots.length < h.standings.length) {
        const dot = document.createElement('b');
        e.hudRaceBar.appendChild(dot);
        this.raceDots.push(dot);
      }
      for (let i = 0; i < this.raceDots.length; i++) {
        const d = h.standings[i];
        const dot = this.raceDots[i];
        if (!d) continue;
        const left = `${(d.f * 100).toFixed(1)}%`;
        if (dot.style.left !== left) dot.style.left = left;
        if (dot.dataset.c !== d.color) {
          dot.dataset.c = d.color;
          dot.style.background = d.color;
        }
        dot.classList.toggle('me', d.me);
      }
    }
    // standings: build rows lazily, then update text only when it changes
    while (this.standingRows.length < h.standings.length) {
      const li = document.createElement('li');
      const dot = document.createElement('i');
      const name = document.createElement('span');
      const gap = document.createElement('em');
      li.append(dot, name, gap);
      e.hudStandings.appendChild(li);
      this.standingRows.push({ li, dot, name, gap });
    }
    for (let i = 0; i < this.standingRows.length; i++) {
      const row = this.standingRows[i];
      const d = h.standings[i];
      if (!d) {
        row.li.style.display = 'none';
        continue;
      }
      row.li.style.display = '';
      const gapText = d.me ? '' : d.out ? 'OUT' : d.done ? 'FIN' : `${d.gap > 0 ? '+' : ''}${Math.round(d.gap)}`;
      this.set(`st${i}`, `${d.name}|${gapText}|${d.me}|${d.out}`, () => {
        row.name.textContent = `${i + 1} ${d.name}`;
        row.gap.textContent = gapText;
        row.dot.style.background = d.color;
        row.li.classList.toggle('me', d.me);
        row.li.classList.toggle('out', d.out);
      });
    }
  }

  // ------------------------------------------------------------------ menu / garage

  refreshMenu(): void {
    const d = this.save.data;
    $('menu-coins').textContent = formatInt(d.coins);
    for (const el of Array.from(document.querySelectorAll('.coins-val'))) el.textContent = formatInt(d.coins);
    $('menu-best-endless').textContent = formatInt(d.best.endless);
    $('menu-best-ta').textContent = formatInt(d.best.timeattack);
    $('mode-best-endless').textContent = formatInt(d.best.endless);
    $('mode-best-ta').textContent = formatInt(d.best.timeattack);
    $('mode-best-race').textContent = d.bestPlace.race ? `P${d.bestPlace.race}` : '–';
    $('mode-best-ko').textContent = d.bestPlace.knockout ? `P${d.bestPlace.knockout}` : '–';
    $('mode-best-cup').textContent = d.bestPlace.cup === 1 ? 'CHAMPION' : d.bestPlace.cup ? `P${d.bestPlace.cup}` : '–';
    $('mode-best-trap').textContent = formatInt(d.best.speedtrap);
    $('mode-best-thrill').textContent = formatInt(d.best.nearmiss);
    $('mode-best-pursuit').textContent = d.best.pursuit ? formatInt(d.best.pursuit) : '–';
    this.renderDaily();
    $('trophy-count').textContent = `${d.trophies.length}/${TROPHIES.length}`;
    $('mode-career-stars').textContent = `${totalStars(d.career)} / ${MAX_STARS}`;
    $('mode-best-duel').textContent = d.bestPlace.duel === 1 ? 'WON' : d.bestPlace.duel ? 'LOST' : '–';
    $('menu-wins').textContent = formatInt(d.wins);
    this.renderTrack();
    this.renderLoadout();
    this.renderProgress();
    $('menu-car-name').textContent = carById(d.selected).name;
    // notification dot: something in the garage can be bought right now
    const lv = this.save.upgradesOf(d.selected);
    const sel = carById(d.selected);
    const canUpgrade = UPGRADE_KINDS.some((k) => lv[k] < UPGRADE_MAX && d.coins >= upgradeCost(sel, lv[k]));
    const canBuy = CARS.some((c) => c.price > 0 && !this.save.isUnlocked(c.id) && d.coins >= c.price);
    $('btn-garage').classList.toggle('has-dot', canUpgrade || canBuy);
    document.querySelector('.mode-pursuit')?.classList.toggle('is-new', !d.best.pursuit);
  }

  // ------------------------------------------------------------------ career

  private careerTier = 0;

  private openCareer(): void {
    const d = this.save.data;
    // open on the newest tier the player has unlocked
    let t = 0;
    CAREER.forEach((tier, i) => {
      if (tierOpen(tier, d.career)) t = i;
    });
    this.careerTier = t;
    this.setBase('career');
    this.renderCareer();
  }

  private renderCareer(): void {
    const d = this.save.data;
    $('career-stars').textContent = `${totalStars(d.career)} / ${MAX_STARS}`;
    const tabs = $('career-tiers');
    tabs.innerHTML = '';
    CAREER.forEach((tier, i) => {
      const b = document.createElement('button');
      const open = tierOpen(tier, d.career);
      b.className = `tab${i === this.careerTier ? ' on' : ''}${open ? '' : ' locked'}`;
      const got = tier.events.reduce((a, e) => a + (d.career[e.id] ?? 0), 0);
      b.textContent = open ? `${tier.name} ${got}/15★` : `${tier.name} 🔒${tier.need}★`;
      b.addEventListener('click', () => {
        this.sfx('ui');
        this.careerTier = i;
        this.renderCareer();
      });
      tabs.appendChild(b);
    });
    const tier = CAREER[this.careerTier];
    const open = tierOpen(tier, d.career);
    const box = $('career-events');
    box.innerHTML = '';
    const myPi = performanceIndex(upgradedSpec(carById(d.selected), this.save.upgradesOf(d.selected)));
    for (const e of tier.events) {
      const card = document.createElement('button');
      const stars = d.career[e.id] ?? 0;
      card.className = `event-card${open ? '' : ' locked'}${stars === 3 ? ' done' : ''}`;
      card.disabled = !open;
      const track = trackById(e.track);
      card.dataset.track = e.track;
      card.innerHTML = `<div class="ev-head"><span class="ev-mode"></span><span class="ev-stars"></span></div><h4></h4><div class="ev-track"></div><ul class="ev-goals"></ul><div class="ev-foot"><span class="ev-pi"></span><span class="ev-coins"></span></div>`;
      card.querySelector('.ev-mode')!.textContent = MODE_NAMES[e.mode];
      card.querySelector('.ev-stars')!.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
      card.querySelector('h4')!.textContent = e.name;
      card.querySelector('.ev-track')!.textContent = track.name;
      const ul = card.querySelector('.ev-goals')!;
      for (let i = 0; i < 3; i++) {
        const li = document.createElement('li');
        li.className = i < stars ? 'got' : '';
        li.textContent = goalText(e, i);
        ul.appendChild(li);
      }
      const pi = card.querySelector<HTMLElement>('.ev-pi')!;
      pi.textContent = `SUGGESTED PI ${e.pi} · YOURS ${myPi}`;
      pi.classList.toggle('low', myPi < e.pi);
      card.querySelector('.ev-coins')!.textContent = stars < 3 ? `+${formatInt(tier.coins)} / ★` : 'COMPLETE';
      card.addEventListener('click', () => this.startEvent(e));
      box.appendChild(card);
    }
    if (!open) {
      const lock = document.createElement('div');
      lock.className = 'career-lock';
      lock.textContent = `Earn ${tier.need - totalStars(d.career)} more stars to open ${tier.name}`;
      box.appendChild(lock);
    }
  }

  private startEvent(e: CareerEvent): void {
    this.sfx('confirm');
    this.transition(() => {
      this.close('over');
      this.game.startEvent(e);
    });
  }

  // ------------------------------------------------------------------ daily login

  private openLogin(): void {
    if (!this.save.loginPending() || this.base !== 'menu' || this.overlays.size) return;
    const today = this.save.loginDay();
    const list = $('login-days');
    list.innerHTML = '';
    LOGIN_REWARDS.forEach((rw, i) => {
      const li = document.createElement('li');
      li.className = i < today ? 'past' : i === today ? 'today' : '';
      li.innerHTML = `<small>DAY ${i + 1}</small><b></b><span></span>`;
      li.querySelector('b')!.textContent = formatInt(rw.coins);
      li.querySelector('span')!.textContent = rw.booster ? `+ ${BOOSTERS[rw.booster].name}` : 'coins';
      if (rw.booster) li.querySelector('span')!.prepend(svgIcon(BOOSTER_ICONS[rw.booster]));
      list.appendChild(li);
    });
    $('login-sub').textContent = today > 0 ? `Day ${today + 1} in a row! Keep the streak going for bigger rewards.` : 'Come back every day: the rewards grow for seven days in a row.';
    this.open('login');
    this.sfx('ui');
  }

  private claimLogin(): void {
    const got = this.save.claimLogin();
    this.close('login');
    if (!got) return;
    this.sfx('unlock');
    this.toast(`Day ${got.day + 1} reward: +${formatInt(got.reward.coins)} coins${got.reward.booster ? ` and a ${BOOSTERS[got.reward.booster].name}` : ''}`);
    this.refreshMenu();
  }

  /** Today's challenge on its mode card. */
  private renderDaily(): void {
    const spec = dailySpec();
    const d = this.save.data;
    const done = d.daily.last === spec.day;
    const atmo: Record<string, string> = { sunset: 'sunset', night: 'night', day: 'midday', dawn: 'dawn' };
    $('daily-desc').textContent = `Today: ${trackById(spec.track).name}, ${atmo[spec.atmosphere]}${spec.rain ? ', rain' : ''}. Three lives, same road for everyone. Beat the target for +${DAILY_REWARD}${d.daily.streak > 0 ? ` (streak ${d.daily.streak})` : ''}.`;
    $('mode-best-daily').textContent = done ? `${formatInt(spec.target)} ✓` : formatInt(spec.target);
    document.querySelector('.mode-card.daily')?.classList.toggle('cleared', done);
  }

  private renderTrophies(): void {
    const d = this.save.data;
    const list = $('trophy-list');
    list.innerHTML = '';
    for (const t of TROPHIES) {
      const li = document.createElement('li');
      const got = d.trophies.includes(t.id);
      li.className = got ? 'got' : '';
      li.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 2h10v2h4v3a5 5 0 0 1-4.6 5A5 5 0 0 1 13 14.9V18h3v2H8v-2h3v-3.1A5 5 0 0 1 7.6 12 5 5 0 0 1 3 7V4h4zm10 4v4.8A3 3 0 0 0 19 7V6zM5 6v1a3 3 0 0 0 2 2.8V6z"/></svg><div><b></b><span></span></div><em></em>';
      li.querySelector('b')!.textContent = t.name;
      li.querySelector('span')!.textContent = t.desc;
      li.querySelector('em')!.textContent = got ? 'DONE' : `+${formatInt(t.reward)}`;
      list.appendChild(li);
    }
    const today = d.daily.last === dayKey();
    $('daily-streak').textContent = `${d.trophies.length} OF ${TROPHIES.length} UNLOCKED · DAILY STREAK ${d.daily.streak}${today ? ' · TODAY CLEARED' : ''}`;
  }

  /** Driver level and missions on the main menu. */
  private renderProgress(): void {
    const d = this.save.data;
    const lv = levelInfo(d.xp);
    $('driver-level').textContent = String(lv.level);
    $('driver-xp').style.width = `${(lv.into / lv.need) * 100}%`;
    $('driver-xp-text').textContent = `${formatInt(lv.into)} / ${formatInt(lv.need)} XP`;
    const list = $('mission-list');
    list.innerHTML = '';
    for (const m of d.missions) {
      const def = missionById(m.id);
      if (!def) continue;
      const li = document.createElement('li');
      const fmt = (v: number): string => (def.unit === 'km' ? `${(v / 1000).toFixed(1)}` : def.unit === 'kmh' ? `${Math.round(v)}` : formatInt(Math.floor(v)));
      const head = document.createElement('div');
      const t = document.createElement('span');
      t.textContent = def.text;
      const reward = document.createElement('b');
      reward.innerHTML = '<i class="coin-ico"></i>';
      reward.append(formatInt(def.reward));
      head.append(t, reward);
      const bar = document.createElement('div');
      bar.className = 'xpbar';
      const fill = document.createElement('i');
      fill.style.width = `${Math.min(100, (m.progress / def.target) * 100)}%`;
      bar.appendChild(fill);
      const prog = document.createElement('small');
      prog.textContent = `${fmt(m.progress)} / ${fmt(def.target)}${def.unit === 'km' ? ' km' : def.unit === 'kmh' ? ' km/h' : ''}`;
      li.append(head, bar, prog);
      list.appendChild(li);
    }
  }

  private renderGarage(): void {
    const car = CARS[this.garageIndex];
    const d = this.save.data;
    $('garage-index').textContent = `${this.garageIndex + 1} / ${CARS.length}`;
    $('garage-name').textContent = car.name;
    $('garage-tag').textContent = car.tagline;
    const pct = (v: number): string => `${Math.round(Math.max(0.06, Math.min(1, v)) * 100)}%`;
    const owned = this.save.isUnlocked(car.id);
    const lv = this.save.upgradesOf(car.id);
    const up = upgradedSpec(car, lv);
    const bar = (id: string, base: number, boosted: number, label: string): void => {
      $(`stat-${id}`).style.width = pct(base);
      $(`stat-${id}-up`).style.width = pct(boosted);
      $(`stat-${id}-val`).textContent = label;
    };
    bar('speed', (car.topSpeed - 250) / 330, (up.topSpeed - 250) / 330, String(up.topSpeed));
    bar('accel', car.accel / 1.5, up.accel / 1.5, (up.accel * 10).toFixed(1));
    bar('handling', car.handling / 1.25, up.handling / 1.25, (up.handling * 10).toFixed(1));
    bar('nitro', car.nitro / 1.55, up.nitro / 1.55, `${(3 + 4 * up.nitro).toFixed(1)}s`);
    this.classBadge('garage-class', up);
    // car mastery: level and progress to the next one (owned cars)
    const mb = $('garage-mastery');
    mb.classList.toggle('hidden', !owned);
    if (owned) {
      const m = this.save.data.mastery[car.id] ?? 0;
      const lv = masteryLevel(m);
      mb.querySelector('b')!.textContent = lv >= MASTERY_MAX ? 'MASTERED' : `MASTERY ${lv}`;
      (mb.querySelector('u') as HTMLElement).style.width = `${Math.round(masteryProgress(m) * 100)}%`;
      mb.classList.toggle('max', lv >= MASTERY_MAX);
      mb.title = lv >= MASTERY_MAX ? 'Fully mastered' : `${((MASTERY_KM[lv] * 1000 - m) / 1000).toFixed(1)} km to mastery ${lv + 1}`;
    }
    $<HTMLButtonElement>('btn-tune').disabled = !owned;
    const dots = $('garage-dots');
    dots.innerHTML = '';
    CARS.forEach((c, i) => {
      const dot = document.createElement('i');
      if (i === this.garageIndex) dot.className = 'on';
      else if (!this.save.isUnlocked(c.id)) dot.className = 'locked';
      dots.appendChild(dot);
    });
    const btn = $<HTMLButtonElement>('btn-car-action');
    btn.classList.remove('owned');
    btn.disabled = false;
    if (this.save.isUnlocked(car.id)) {
      if (d.selected === car.id) {
        btn.textContent = 'SELECTED';
        btn.classList.add('owned');
      } else btn.textContent = 'SELECT';
    } else {
      btn.innerHTML = '';
      const label = document.createElement('span');
      label.textContent = d.coins >= car.price ? 'UNLOCK' : 'LOCKED';
      const ico = document.createElement('i');
      ico.className = 'coin-ico';
      const price = document.createElement('span');
      price.textContent = formatInt(car.price);
      btn.append(label, ico, price);
      if (d.coins < car.price) btn.disabled = true;
    }
    $('garage-tag').textContent = this.save.isUnlocked(car.id) || d.coins >= car.price ? car.tagline : `${car.tagline} · earn ${formatInt(car.price - d.coins)} more coins`;
    this.refreshMenu();
  }

  private openGarage(): void {
    this.garageIndex = Math.max(0, CARS.findIndex((c) => c.id === this.save.data.selected));
    this.game.showGarage();
    this.game.preview(CARS[this.garageIndex].id);
    this.renderGarage();
  }

  private garageNav(dir: number): void {
    this.garageIndex = (this.garageIndex + dir + CARS.length) % CARS.length;
    this.game.preview(CARS[this.garageIndex].id);
    this.renderGarage();
    this.sfx('ui');
  }

  private garageAction(): void {
    const car = CARS[this.garageIndex];
    if (!this.save.isUnlocked(car.id)) {
      if (!this.save.unlock(car.id, car.price)) {
        this.sfx('error');
        return;
      }
      this.sfx('unlock');
      this.toast(`${car.name} unlocked!`);
    } else this.sfx('confirm');
    this.save.select(car.id);
    this.game.selectCar(car.id);
    this.renderGarage();
  }

  /** Performance class badge (D..S+) with the car's PI. */
  private classBadge(id: string, spec: CarSpec): void {
    const pi = performanceIndex(spec);
    const k = carClass(pi);
    const el = $(id);
    el.style.setProperty('--cls', k.color);
    el.querySelector('b')!.textContent = k.id;
    el.querySelector('em')!.textContent = `PI ${pi}`;
  }

  // ------------------------------------------------------------------ upgrade station

  private tuneTab: 'parts' | 'boosters' | 'paint' = 'parts';
  /** paint job being previewed (not bought yet) */
  private paintDraft: CarCustom = {};

  private openTune(): void {
    const car = CARS[this.garageIndex];
    if (!this.save.isUnlocked(car.id)) return;
    this.paintDraft = this.save.customOf(car.id);
    this.setBase('tune');
    this.renderTune();
  }

  private closeTune(): void {
    this.revertPaint();
    this.setBase('garage');
    this.renderGarage();
  }

  private setTuneTab(tab: 'parts' | 'boosters' | 'paint'): void {
    if (this.tuneTab === 'paint' && tab !== 'paint') this.revertPaint();
    if (tab === 'paint' && this.tuneTab !== 'paint') this.paintDraft = this.save.customOf(CARS[this.garageIndex].id);
    this.tuneTab = tab;
    this.renderTune();
  }

  private coinButton(price: number, enabled: boolean, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'tune-buy';
    const ico = document.createElement('i');
    ico.className = 'coin-ico';
    const n = document.createElement('span');
    n.textContent = formatInt(price);
    b.append(ico, n);
    b.disabled = !enabled;
    b.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      onClick();
    });
    return b;
  }

  private tuneRow(icon: string, name: string, desc: string, note: string): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'tune-row';
    const ico = document.createElement('div');
    ico.className = 'tune-ico';
    ico.appendChild(svgIcon(icon));
    const txt = document.createElement('div');
    txt.className = 'tune-txt';
    const b = document.createElement('b');
    b.textContent = name;
    const sp = document.createElement('span');
    sp.textContent = desc;
    const em = document.createElement('em');
    em.textContent = note;
    txt.append(b, sp, em);
    row.append(ico, txt);
    return row;
  }

  private renderTuneStats(car: CarSpec): void {
    const lv = this.save.upgradesOf(car.id);
    const up = upgradedSpec(car, lv);
    const pct = (v: number): string => `${Math.round(Math.max(0.06, Math.min(1, v)) * 100)}%`;
    const rows: Array<[string, number, number, string]> = [
      ['TOP SPEED', (car.topSpeed - 250) / 330, (up.topSpeed - 250) / 330, `${up.topSpeed}`],
      ['ACCEL', car.accel / 1.5, up.accel / 1.5, (up.accel * 10).toFixed(1)],
      ['HANDLING', car.handling / 1.25, up.handling / 1.25, (up.handling * 10).toFixed(1)],
      ['NITRO', car.nitro / 1.55, up.nitro / 1.55, `${(3 + 4 * up.nitro).toFixed(1)}s`],
    ];
    const box = $('tune-stats');
    box.innerHTML = '';
    for (const [label, base, boosted, val] of rows) {
      const st = document.createElement('div');
      st.className = 'stat';
      st.innerHTML = `<label></label><div class="bar"><em style="width:${pct(boosted)}"></em><i style="width:${pct(base)}"></i></div><b></b>`;
      (st.querySelector('label') as HTMLElement).textContent = label;
      (st.querySelector('b') as HTMLElement).textContent = val;
      box.appendChild(st);
    }
  }

  private renderTune(): void {
    const car = CARS[this.garageIndex];
    const d = this.save.data;
    $('tune-car').textContent = car.name;
    for (const t of Array.from(document.querySelectorAll<HTMLElement>('#screen-tune .tab'))) t.classList.toggle('on', t.dataset.tab === this.tuneTab);
    $('tune-parts').classList.toggle('hidden', this.tuneTab !== 'parts');
    $('tune-boosters').classList.toggle('hidden', this.tuneTab !== 'boosters');
    $('tune-stats').classList.toggle('hidden', this.tuneTab !== 'parts');
    $('tune-paint').classList.toggle('hidden', this.tuneTab !== 'paint');
    $('paint-bar').classList.toggle('hidden', this.tuneTab !== 'paint');
    this.renderTuneStats(car);
    this.classBadge('tune-class', upgradedSpec(car, this.save.upgradesOf(car.id)));
    if (this.tuneTab === 'paint') this.renderPaint();

    const parts = $('tune-parts');
    parts.innerHTML = '';
    const lv = this.save.upgradesOf(car.id);
    for (const k of UPGRADE_KINDS) {
      const info = UPGRADE_INFO[k];
      const level = lv[k];
      const row = this.tuneRow(PART_ICONS[k], info.name, info.desc, `${info.per} per level`);
      const pips = document.createElement('div');
      pips.className = 'pips';
      for (let i = 0; i < UPGRADE_MAX; i++) {
        const p = document.createElement('i');
        if (i < level) p.className = 'on';
        pips.appendChild(p);
      }
      row.appendChild(pips);
      if (level >= UPGRADE_MAX) {
        row.classList.add('maxed');
        const b = document.createElement('button');
        b.className = 'tune-buy max';
        b.disabled = true;
        b.textContent = 'MAX';
        row.appendChild(b);
      } else {
        const price = upgradeCost(car, level);
        row.appendChild(this.coinButton(price, d.coins >= price, () => this.buyUpgrade(k)));
      }
      parts.appendChild(row);
    }

    const boosts = $('tune-boosters');
    boosts.innerHTML = '';
    for (const id of BOOSTER_IDS) {
      const info = BOOSTERS[id];
      const row = this.tuneRow(BOOSTER_ICONS[id], info.name, info.desc, d.equipped.includes(id) ? 'EQUIPPED FOR NEXT RACE' : 'equip on the mode screen');
      const count = document.createElement('div');
      count.className = 'tune-count';
      count.innerHTML = `${d.boosters[id]}<small>OWNED</small>`;
      row.appendChild(count);
      row.appendChild(this.coinButton(info.price, d.coins >= info.price && d.boosters[id] < BOOSTER_MAX, () => this.buyBooster(id)));
      boosts.appendChild(row);
    }
    this.refreshMenu();
  }

  // ------------------------------------------------------------------ paint shop

  private renderPaint(): void {
    const car = CARS[this.garageIndex];
    const box = $('tune-paint');
    box.innerHTML = '';
    const draft = this.paintDraft;
    const section = (title: string, note: string): HTMLDivElement => {
      const sec = document.createElement('div');
      sec.className = 'paint-sec';
      const h = document.createElement('h5');
      h.textContent = title;
      const em = document.createElement('em');
      em.textContent = note;
      h.appendChild(em);
      sec.appendChild(h);
      box.appendChild(sec);
      return sec;
    };
    const swatches = (sec: HTMLElement, list: Swatch[], cur: string | undefined, set: (hex: string | undefined) => void, allowOff = false): void => {
      const row = document.createElement('div');
      row.className = 'swatches';
      if (allowOff) {
        const off = document.createElement('button');
        off.className = `swatch off${cur ? '' : ' on'}`;
        off.title = 'Off';
        off.addEventListener('click', () => set(undefined));
        row.appendChild(off);
      }
      for (const sw of list) {
        const b = document.createElement('button');
        b.className = `swatch${cur === sw.hex ? ' on' : ''}`;
        b.style.setProperty('--sw', sw.hex);
        b.title = sw.name;
        b.setAttribute('aria-label', sw.name);
        b.addEventListener('click', () => set(sw.hex));
        row.appendChild(b);
      }
      sec.appendChild(row);
    };
    const update = (next: CarCustom): void => {
      this.paintDraft = next;
      this.sfx('ui');
      this.game.paintCar(car.id, next);
      this.renderPaint();
    };
    swatches(section('BODY COLOUR', '150 each'), PAINT_COLORS, draft.paint, (hex) => update({ ...draft, paint: hex }));
    const fin = section('FINISH', 'gloss is free');
    const chips = document.createElement('div');
    chips.className = 'finish-chips';
    for (const f of FINISHES) {
      const b = document.createElement('button');
      const on = (draft.finish ?? 'gloss') === f.id;
      b.className = `finish-chip ${f.id}${on ? ' on' : ''}`;
      b.innerHTML = `<b></b><small></small>`;
      b.querySelector('b')!.textContent = f.name;
      b.querySelector('small')!.textContent = f.price ? formatInt(f.price) : 'FREE';
      b.addEventListener('click', () => update({ ...draft, finish: f.id }));
      chips.appendChild(b);
    }
    fin.appendChild(chips);
    swatches(section('RIMS', '100 each'), RIM_COLORS, draft.rim, (hex) => update({ ...draft, rim: hex }));
    swatches(section('UNDERGLOW NEON', '250 · best at night'), NEON_COLORS, draft.neon, (hex) => update({ ...draft, neon: hex }), true);
    const cost = customCost(this.save.customOf(car.id), draft);
    const changed = JSON.stringify(this.save.customOf(car.id)) !== JSON.stringify(this.cleanCustom(draft));
    $('paint-cost').textContent = changed ? (cost ? `PAINT JOB: ${formatInt(cost)}` : 'FREE CHANGE') : 'NO CHANGES';
    const apply = $<HTMLButtonElement>('btn-paint-apply');
    apply.disabled = !changed || this.save.data.coins < cost;
    apply.querySelector('span')!.textContent = changed && cost ? formatInt(cost) : 'APPLY';
  }

  private cleanCustom(c: CarCustom): CarCustom {
    const out: CarCustom = {};
    if (c.paint) out.paint = c.paint;
    if (c.finish) out.finish = c.finish;
    if (c.rim) out.rim = c.rim;
    if (c.neon) out.neon = c.neon;
    return out;
  }

  private applyPaint(): void {
    const car = CARS[this.garageIndex];
    if (!this.save.applyCustom(car.id, this.cleanCustom(this.paintDraft))) {
      this.sfx('error');
      this.toast('Not enough coins for this paint job');
      return;
    }
    this.sfx('unlock');
    this.toast(`${car.name}: new paint job applied`);
    this.paintDraft = this.save.customOf(car.id);
    this.game.paintCar(car.id, this.paintDraft);
    this.renderTune();
  }

  private factoryPaint(): void {
    this.paintDraft = {};
    this.game.paintCar(CARS[this.garageIndex].id, {});
    this.sfx('back');
    this.renderPaint();
  }

  /** Drop an unbought preview and show the car's real paint again. */
  private revertPaint(): void {
    const id = CARS[this.garageIndex].id;
    this.game.paintCar(id, this.save.customOf(id));
  }

  private buyUpgrade(kind: UpgradeKind): void {
    const car = CARS[this.garageIndex];
    if (!this.save.upgrade(car.id, kind)) {
      this.sfx('error');
      return;
    }
    this.sfx('unlock');
    this.toast(`${UPGRADE_INFO[kind].name} upgraded to level ${this.save.upgradesOf(car.id)[kind]}`);
    if (car.id === this.save.data.selected) this.game.refreshCar();
    this.renderTune();
  }

  private buyBooster(id: BoosterId): void {
    if (!this.save.buyBooster(id)) {
      this.sfx('error');
      return;
    }
    this.sfx('unlock');
    this.toast(`${BOOSTERS[id].name} bought`);
    this.renderTune();
  }

  /** Booster toggles on the mode screen. */
  private renderLoadout(): void {
    const d = this.save.data;
    const box = $('loadout-chips');
    box.innerHTML = '';
    for (const id of BOOSTER_IDS) {
      const chip = document.createElement('button');
      const on = d.equipped.includes(id);
      chip.className = `boost-chip${on ? ' on' : ''}${d.boosters[id] ? '' : ' empty'}`;
      chip.title = `${BOOSTERS[id].name}: ${BOOSTERS[id].desc}`;
      chip.setAttribute('aria-pressed', String(on));
      chip.appendChild(svgIcon(BOOSTER_ICONS[id]));
      const n = document.createElement('b');
      n.textContent = String(d.boosters[id]);
      chip.appendChild(n);
      chip.addEventListener('click', (e) => {
        (e.currentTarget as HTMLElement).blur();
        if (!d.boosters[id]) {
          this.sfx('error');
          this.toast(`No ${BOOSTERS[id].name} left: buy more in the Upgrade Station`);
          return;
        }
        const now = this.save.toggleBooster(id);
        this.sfx(now ? 'confirm' : 'back');
        this.toast(now ? `${BOOSTERS[id].name} equipped` : `${BOOSTERS[id].name} removed`);
        this.renderLoadout();
      });
      box.appendChild(chip);
    }
  }

  toast(msg: string): void {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('on'), 2200);
  }

  // ------------------------------------------------------------------ actions

  private startRace(mode: GameMode): void {
    if (!(this.overlays.has('over') && this.game.event)) this.save.data.mode = mode;
    this.save.persist();
    this.sfx('confirm');
    const fromOver = this.overlays.has('over');
    this.transition(() => {
      this.close('over');
      if (fromOver && this.game.event) this.game.startEvent(this.game.event);
      else if (mode === 'cup') {
        if (fromOver) this.game.nextCupRound();
        else this.game.startCup();
      } else this.game.startRace(mode);
    });
  }

  goMenu(): void {
    this.transition(() => {
      this.close('over');
      this.close('pause');
      this.setBase('menu');
      this.game.showMenu();
    });
  }

  /** Esc / P / gamepad start. */
  handlePause(): void {
    if (this.overlays.has('photo')) {
      this.closePhoto();
      return;
    }
    if (this.overlays.has('settings')) {
      this.closeSettings();
      return;
    }
    if (this.overlays.has('trophies')) {
      this.close('trophies');
      return;
    }
    if (this.overlays.has('login')) {
      this.claimLogin();
      return;
    }
    if (this.base === 'career' && !this.game.isRacing) {
      this.sfx('back');
      this.setBase('mode');
      return;
    }
    if (this.game.state === 'paused') {
      this.close('pause');
      this.game.resume();
    } else if (this.game.isRacing) this.game.pause();
    else if (this.base === 'tune') {
      this.sfx('back');
      this.closeTune();
    } else if (this.base === 'mode' || this.base === 'garage') {
      this.sfx('back');
      if (this.base === 'garage') this.game.showMenu();
      this.setBase('menu');
    }
  }

  private countTokens = new WeakMap<HTMLElement, number>();

  /** Animate a number from 0 up to `to` (ease-out), e.g. the results score and coins. */
  private countUp(el: HTMLElement, to: number, ms: number, delay = 0): void {
    const token = (this.countTokens.get(el) ?? 0) + 1;
    this.countTokens.set(el, token);
    el.textContent = '0';
    if (to <= 0) return;
    const t0 = performance.now() + delay;
    const step = (now: number): void => {
      if (this.countTokens.get(el) !== token) return;
      const k = Math.min(1, Math.max(0, (now - t0) / ms));
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = formatInt(Math.round(to * e));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ photo mode

  private photoFilter = 'none';
  private static readonly PHOTO_FILTERS: Record<string, string> = {
    none: 'none',
    vivid: 'saturate(1.45) contrast(1.12)',
    warm: 'sepia(0.35) saturate(1.3) contrast(1.05) brightness(1.04)',
    cool: 'hue-rotate(-18deg) saturate(1.5) contrast(1.15)',
    noir: 'grayscale(1) contrast(1.35) brightness(0.95)',
  };

  private openPhoto(): void {
    if (this.game.state !== 'paused') return;
    this.close('pause');
    this.game.enterPhoto();
    document.body.classList.add('photo-mode');
    this.open('photo');
  }

  private closePhoto(): void {
    if (!this.overlays.has('photo')) return;
    this.close('photo');
    this.game.exitPhoto();
    document.body.classList.remove('photo-mode');
    this.setPhotoFilter('none');
    if (this.game.state === 'paused') this.open('pause');
  }

  private setPhotoFilter(id: string): void {
    this.photoFilter = id;
    const css = UI.PHOTO_FILTERS[id] ?? 'none';
    const canvas = document.querySelector('canvas');
    if (canvas) canvas.style.filter = css === 'none' ? '' : css;
    for (const b of Array.from(document.querySelectorAll<HTMLElement>('#photo-filters .chip'))) b.classList.toggle('active', b.dataset.filter === id);
  }

  private snapPhoto(): void {
    const url = this.game.snapshot(UI.PHOTO_FILTERS[this.photoFilter] ?? 'none');
    const a = document.createElement('a');
    a.href = url;
    a.download = `street-rush-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    this.sfx('confirm');
    this.toast('Photo saved');
    const el = $('screen-photo');
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }

  /** Drag to orbit, wheel or pinch to zoom, filter chips and the lens slider. */
  private bindPhoto(): void {
    const el = $('screen-photo');
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    el.addEventListener('pointerdown', (ev) => {
      if ((ev.target as HTMLElement).closest('button, input, label')) return;
      el.setPointerCapture(ev.pointerId);
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    el.addEventListener('pointermove', (ev) => {
      const p = pts.get(ev.pointerId);
      if (!p) return;
      const dx = ev.clientX - p.x;
      const dy = ev.clientY - p.y;
      p.x = ev.clientX;
      p.y = ev.clientY;
      if (pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) this.game.photoOrbit(0, 0, (pinch - d) * 0.03);
        pinch = d;
      } else this.game.photoOrbit(-dx * 0.008, dy * 0.006, 0);
    });
    const up = (ev: PointerEvent): void => {
      pts.delete(ev.pointerId);
      if (pts.size < 2) pinch = 0;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      this.game.photoOrbit(0, 0, ev.deltaY * 0.01);
    }, { passive: false });
    for (const b of Array.from(document.querySelectorAll<HTMLElement>('#photo-filters .chip'))) {
      b.addEventListener('click', () => {
        this.sfx('ui');
        this.setPhotoFilter(b.dataset.filter ?? 'none');
      });
    }
    const fov = $('photo-fov') as HTMLInputElement;
    fov.addEventListener('input', () => this.game.setPhotoFov(Number(fov.value)));
  }

  handleConfirm(): void {
    if (this.overlays.has('login')) {
      this.claimLogin();
      return;
    }
    if (this.base === 'menu' && !this.overlays.size) {
      this.sfx('confirm');
      this.setBase('mode');
    } else if (this.base === 'mode') this.startRace(this.save.data.mode);
    else if (this.overlays.has('over')) this.startRace(this.game.mode);
    else if (this.game.state === 'paused') this.handlePause();
  }

  handleRestart(): void {
    if (this.game.isRacing || this.game.state === 'paused' || this.game.state === 'gameover') {
      this.transition(() => {
        this.close('pause');
        this.close('over');
        this.game.restart();
      });
    }
  }

  private openSettings(from: Overlay | null): void {
    this.settingsReturn = from;
    if (from) this.close(from);
    this.syncSettings();
    this.open('settings');
    this.sfx('ui');
  }

  private closeSettings(): void {
    this.close('settings');
    if (this.settingsReturn) this.open(this.settingsReturn);
    this.settingsReturn = null;
    this.sfx('back');
  }

  private bindButtons(): void {
    const click = (id: string, fn: () => void, sound: Sfx | null = 'ui'): void => {
      $(id).addEventListener('click', (e) => {
        (e.currentTarget as HTMLElement).blur();
        if (sound) this.sfx(sound);
        fn();
      });
    };
    click('btn-play', () => this.setBase('mode'), 'confirm');
    click('btn-garage', () => this.openGarage());
    click('btn-settings', () => this.openSettings(null));
    click('btn-trophies', () => {
      this.renderTrophies();
      this.open('trophies');
    });
    click('btn-trophies-back', () => this.close('trophies'), 'back');
    click('btn-mode-back', () => this.setBase('menu'), 'back');
    click('btn-career', () => this.openCareer(), 'confirm');
    click('btn-career-back', () => this.setBase('mode'), 'back');
    click('btn-login-claim', () => this.claimLogin(), null);
    click('btn-track-prev', () => this.trackNav(-1), 'ui');
    click('btn-track-next', () => this.trackNav(1), 'ui');
    for (const card of Array.from(document.querySelectorAll<HTMLElement>('.mode-card[data-mode]'))) {
      card.addEventListener('click', () => this.startRace(card.dataset.mode as GameMode));
    }
    click(
      'btn-garage-back',
      () => {
        this.game.showMenu();
        this.setBase('menu');
      },
      'back',
    );
    click('btn-car-prev', () => this.garageNav(-1), null);
    click('btn-car-next', () => this.garageNav(1), null);
    click('btn-car-action', () => this.garageAction(), null);
    click('btn-tune', () => this.openTune());
    click('btn-tune-back', () => this.closeTune(), 'back');
    for (const t of Array.from(document.querySelectorAll<HTMLElement>('#screen-tune .tab'))) {
      t.addEventListener('click', () => {
        this.sfx('ui');
        this.setTuneTab(t.dataset.tab as 'parts' | 'boosters' | 'paint');
      });
    }
    click('btn-paint-apply', () => this.applyPaint(), null);
    click('btn-paint-reset', () => this.factoryPaint(), null);
    click('btn-pause', () => this.game.pause());
    click('btn-resume', () => {
      this.close('pause');
      this.game.resume();
    }, 'confirm');
    click('btn-restart', () => this.handleRestart());
    click('btn-pause-settings', () => this.openSettings('pause'));
    click('btn-photo', () => this.openPhoto());
    click('btn-photo-exit', () => this.closePhoto(), 'back');
    click('btn-photo-snap', () => this.snapPhoto(), null);
    this.bindPhoto();
    click('btn-quit', () => this.goMenu(), 'back');
    click('btn-again', () => this.startRace(this.game.mode), null);
    click('btn-over-garage', () => {
      this.transition(() => {
        this.close('over');
        this.game.showMenu();
        this.openGarage();
      });
    });
    click('btn-over-menu', () => this.goMenu(), 'back');
    click('btn-settings-back', () => this.closeSettings(), null);
    click('btn-reset', () => {
      this.close('settings');
      this.open('confirm');
    });
    click('btn-confirm-no', () => {
      this.close('confirm');
      this.open('settings');
    }, 'back');
    click('btn-confirm-yes', () => {
      this.save.reset();
      this.game.selectCar(this.save.data.selected);
      this.close('confirm');
      this.open('settings');
      this.refreshMenu();
      this.toast('Progress reset');
    }, 'back');
    click('btn-rotate-dismiss', () => document.body.classList.add('portrait-ok'));

    // swipe left/right in the garage to browse cars
    const garage = $('screen-garage');
    let sx = 0;
    let sy = 0;
    let tracking = false;
    garage.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      tracking = true;
      sx = e.clientX;
      sy = e.clientY;
    });
    garage.addEventListener('pointerup', (e) => {
      if (!tracking) return;
      tracking = false;
      const dx = e.clientX - sx;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - sy)) this.garageNav(dx < 0 ? 1 : -1);
    });
    window.addEventListener('keydown', (e) => {
      if (this.base === 'garage' && !this.overlays.size) {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.garageNav(-1);
        else if (e.code === 'ArrowRight' || e.code === 'KeyD') this.garageNav(1);
        else if (e.code === 'Enter') this.garageAction();
      } else if (this.base === 'mode' && !this.overlays.size) {
        if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
          const i = GAME_MODES.indexOf(this.save.data.mode);
          const n = GAME_MODES.length;
          this.save.data.mode = GAME_MODES[(i + (e.code === 'ArrowRight' ? 1 : n - 1)) % n];
          this.focusMode();
        }
      }
    });
  }

  private trackNav(dir: number): void {
    const i = TRACKS.findIndex((t) => t.id === this.save.data.track);
    const t = TRACKS[(i + dir + TRACKS.length) % TRACKS.length];
    this.save.data.track = t.id;
    this.save.persist();
    this.game.setTrack(t.id);
    this.renderTrack();
  }

  private renderTrack(): void {
    const t = TRACKS.find((x) => x.id === this.save.data.track) ?? TRACKS[0];
    $('track-name').textContent = t.name;
    $('track-tag').textContent = t.tagline;
    $('screen-mode').dataset.track = t.id;
  }

  private focusMode(): void {
    const card = document.querySelector<HTMLElement>(`.mode-card[data-mode="${this.save.data.mode}"]`);
    card?.focus();
  }

  // ------------------------------------------------------------------ settings

  private bindSettings(): void {
    const s = this.save.data.settings;
    const range = (id: string, key: 'master' | 'music' | 'sfx'): void => {
      const el = $<HTMLInputElement>(id);
      el.addEventListener('input', () => {
        s[key] = Number(el.value) / 100;
        this.applyAudio();
      });
      el.addEventListener('change', () => this.save.persist());
    };
    range('set-master', 'master');
    range('set-music', 'music');
    range('set-sfx', 'sfx');
    const toggle = (id: string, key: 'muted' | 'battery' | 'showFps' | 'autoThrottle' | 'shake', after?: () => void): void => {
      const el = $<HTMLInputElement>(id);
      el.addEventListener('change', () => {
        s[key] = el.checked;
        this.save.persist();
        this.sfx('ui');
        after?.();
      });
    };
    toggle('set-muted', 'muted', () => this.applyAudio());
    toggle('set-battery', 'battery');
    toggle('set-fps', 'showFps', () => this.applyBodyFlags());
    toggle('set-auto', 'autoThrottle', () => this.applyBodyFlags());
    toggle('set-shake', 'shake');
    const seg = (id: string, apply: (v: string) => void): void => {
      const root = $(id);
      root.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
        if (!b?.dataset.v) return;
        apply(b.dataset.v);
        this.save.persist();
        this.sfx('ui');
        this.syncSettings();
      });
    };
    seg('set-quality', (v) => {
      s.quality = v as typeof s.quality;
      this.game.setQuality(s.quality);
      this.toast(`Graphics: ${v === 'auto' ? `auto (${this.game.qualityLevel})` : v}`);
    });
    seg('set-atmosphere', (v) => {
      s.atmosphere = v as 'auto' | AtmosphereId;
      this.game.applyAtmosphere();
    });
    seg('set-weather', (v) => {
      s.weather = v as typeof s.weather;
      this.game.applyAtmosphere();
    });
    seg('set-difficulty', (v) => {
      s.difficulty = v as typeof s.difficulty;
      this.toast(`AI: ${v}${v === 'hard' ? ' (+35% race coins)' : v === 'easy' ? ' (-20% race coins)' : ''}`);
    });
  }

  private syncSettings(): void {
    const s = this.save.data.settings;
    $<HTMLInputElement>('set-master').value = String(Math.round(s.master * 100));
    $<HTMLInputElement>('set-music').value = String(Math.round(s.music * 100));
    $<HTMLInputElement>('set-sfx').value = String(Math.round(s.sfx * 100));
    $<HTMLInputElement>('set-muted').checked = s.muted;
    $<HTMLInputElement>('set-battery').checked = s.battery;
    $<HTMLInputElement>('set-fps').checked = s.showFps;
    $<HTMLInputElement>('set-auto').checked = s.autoThrottle;
    $<HTMLInputElement>('set-shake').checked = s.shake;
    for (const [id, v] of [
      ['set-quality', s.quality],
      ['set-atmosphere', s.atmosphere],
      ['set-weather', s.weather],
      ['set-difficulty', s.difficulty],
    ] as const) {
      for (const b of Array.from($(id).querySelectorAll<HTMLElement>('button'))) b.classList.toggle('on', b.dataset.v === v);
    }
  }

  applyAudio(): void {
    const s = this.save.data.settings;
    this.audio.setVolumes(s.master, s.music, s.sfx, s.muted);
  }

  toggleMute(): void {
    const s = this.save.data.settings;
    s.muted = !s.muted;
    this.save.persist();
    this.applyAudio();
    this.toast(s.muted ? 'Sound off' : 'Sound on');
  }

  private applyBodyFlags(): void {
    const s = this.save.data.settings;
    document.body.classList.toggle('autogas', s.autoThrottle);
    this.el.hudFps.classList.toggle('hidden', !s.showFps);
  }

  enterMenu(): void {
    this.setBase('menu');
    this.refreshMenu();
  }

  get screen(): BaseScreen {
    return this.base;
  }
}
