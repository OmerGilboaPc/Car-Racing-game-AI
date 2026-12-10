import '@fontsource/orbitron/latin-700.css';
import '@fontsource/orbitron/latin-900.css';
import '@fontsource/rajdhani/latin-500.css';
import '@fontsource/rajdhani/latin-600.css';
import '@fontsource/rajdhani/latin-700.css';
import './styles/main.css';

import { AudioEngine } from './audio/AudioEngine';
import { Input } from './core/Input';
import { CARS } from './game/cars';
import { Game } from './game/Game';
import { Save } from './game/Save';
import { UI } from './ui/UI';

const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

async function boot(): Promise<void> {
  const save = new Save();
  const audio = new AudioEngine();
  const input = new Input();
  const ui = new UI(save, audio, input);
  ui.setLoading(0.08, 'Starting engine…');
  await nextFrame();
  await nextFrame();

  if (!webglAvailable()) {
    ui.showError('WebGL is not available on this device/browser.');
    return;
  }

  let game: Game;
  try {
    ui.setLoading(0.2, 'Building the city…');
    await nextFrame();
    game = new Game(document.getElementById('game') as HTMLCanvasElement, save, audio, input, ui);
  } catch (err) {
    console.error(err);
    ui.showError('Could not start the 3D renderer. Try reloading the page.');
    return;
  }
  ui.game = game;
  ui.applyAudio();

  // build the car models one per frame so the loader keeps animating
  for (let i = 0; i < CARS.length; i++) {
    ui.setLoading(0.45 + (0.4 * (i + 1)) / CARS.length, 'Tuning the cars…');
    await nextFrame();
    game.warmModel(CARS[i].id);
  }
  ui.setLoading(0.92, 'Warming up shaders…');
  await nextFrame();
  try {
    game.engine.renderer.compile(game.engine.scene, game.engine.camera);
  } catch {
    /* compile is an optimisation only */
  }

  // ---------------------------------------------------------------- main loop
  let last = performance.now();
  let running = true;
  const loop = (now: number): void => {
    requestAnimationFrame(loop);
    if (!running) return;
    const elapsed = now - last;
    // battery saver: cap at ~30 FPS
    if (save.data.settings.battery && elapsed < 1000 / 30 - 3) return;
    last = now;
    game.frame(Math.max(0, elapsed) / 1000);
    if (game.isRacing || game.state === 'finishing') ui.updateHud(game.hud);
  };
  requestAnimationFrame(loop);

  // ---------------------------------------------------------------- lifecycle
  const unlockAudio = (): void => audio.unlock();
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio);
  window.addEventListener('touchend', unlockAudio, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      running = false;
      if (game.isRacing) game.pause();
      audio.suspend();
    } else {
      running = true;
      last = performance.now();
      audio.resume();
    }
  });
  window.addEventListener('pagehide', () => save.persist());

  // pause when the phone is turned to portrait mid-race (rotate prompt shows)
  const portrait = window.matchMedia('(orientation: portrait)');
  portrait.addEventListener?.('change', () => {
    if (portrait.matches && document.body.classList.contains('touch') && !document.body.classList.contains('portrait-ok') && game.isRacing) game.pause();
  });

  input.onAction = (a) => {
    if (ui.screen === 'loading') return;
    if (a === 'pause') ui.handlePause();
    else if (a === 'restart') ui.handleRestart();
    else if (a === 'mute') ui.toggleMute();
    else if (a === 'confirm') ui.handleConfirm();
  };

  ui.ready(() => {
    audio.unlock();
    ui.applyAudio();
    audio.play('confirm');
    ui.transition(() => {
      ui.enterMenu();
      game.showMenu();
    });
  });

  // debug / automated test hook
  (window as unknown as { __streetRush: unknown }).__streetRush = { game, ui, save, input };
}

void boot();
