// Developer harness: renders the procedural world from a fixed camera for visual checks.
import { Engine, QUALITY } from '../src/core/Engine';
import { Track, Frame } from '../src/world/Track';
import { World } from '../src/world/World';
import { Environment } from '../src/world/Environment';
import { roadTexture, detailTexture, noiseTexture } from '../src/world/textures';
import type { AtmosphereId } from '../src/world/Atmosphere';

const params = new URLSearchParams(location.search);
const s = Number(params.get('s') ?? 300);
const atm = (params.get('atm') ?? 'sunset') as AtmosphereId;
const q = (params.get('q') ?? 'high') as 'low' | 'medium' | 'high';
const view = params.get('view') ?? 'chase';
const engine = new Engine(document.getElementById('c') as HTMLCanvasElement);
engine.setQuality(QUALITY[q]);
const track = new Track(Number(params.get('seed') ?? 7));
const world = new World(track, { road: roadTexture(8), detail: detailTexture() }, { drawDistance: QUALITY[q].drawDistance, quality: q, anisotropy: 8, seed: 7 });
engine.scene.add(world.group);
const env = new Environment(engine.scene, engine.renderer, noiseTexture());
env.setPreset(atm, QUALITY[q].drawDistance);
world.setLighting(env.preset.lampGlow, env.preset.windowGlow);
world.rebuildAll(s);
world.staticGlows.setViewport(engine.bufferHeight, engine.camera.fov, engine.maxPointSize);
const f = new Frame();
track.frameAt(s, f);
const cam = engine.camera;
if (view === 'chase') {
  cam.position.set(f.x - f.fx * 7, f.y + 2.6, f.z - f.fz * 7);
  cam.lookAt(f.x + f.fx * 10, f.y + 1, f.z + f.fz * 10);
} else if (view === 'side') {
  cam.position.set(f.x - f.rx * 30, f.y + 12, f.z - f.rz * 30);
  cam.lookAt(f.x + f.fx * 40, f.y, f.z + f.fz * 40);
} else if (view === 'aerial') {
  cam.position.set(f.x - f.fx * 60 - f.rx * 60, f.y + 70, f.z - f.fz * 60 - f.rz * 60);
  cam.lookAt(f.x + f.fx * 100, f.y, f.z + f.fz * 100);
}
let t = 0;
function loop() {
  t += 1 / 60;
  env.update(t, cam.position, new (cam.position.constructor as any)(f.x, f.y, f.z));
  engine.render();
  requestAnimationFrame(loop);
}
loop();
(window as any).__ready = true;
{
  const t2 = new Track(Number(params.get('seed') ?? 7));
  let prev = -1; const out: string[] = [];
  for (let x = 0; x < 12000; x += 20) { const b = t2.biomeAt(x); if (b !== prev) { out.push(`${x}:${['coast','downtown','bridge'][b]}`); prev = b; } t2.ensure(x + 100); }
  console.log('BIOMES ' + out.join(' '));
}
