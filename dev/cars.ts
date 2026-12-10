// Developer harness: showroom of all procedurally built vehicles.
import { Mesh, MeshStandardMaterial, PlaneGeometry, InstancedMesh, Matrix4, Color, Vector3 } from 'three';
import { Engine, QUALITY } from '../src/core/Engine';
import { Environment } from '../src/world/Environment';
import { noiseTexture } from '../src/world/textures';
import { buildCar, buildMergedVehicle } from '../src/vehicles/CarBuilder';
import { CAR_DESIGNS, TRAFFIC_DESIGNS } from '../src/vehicles/designs';
import { patchMaterial } from '../src/world/fog';
import type { AtmosphereId } from '../src/world/Atmosphere';

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'rear';
const only = params.get('only');
const engine = new Engine(document.getElementById('c') as HTMLCanvasElement);
engine.setQuality(QUALITY.high);
const env = new Environment(engine.scene, engine.renderer, noiseTexture());
env.setPreset((params.get('atm') ?? 'sunset') as AtmosphereId, 760);
const ground = new Mesh(new PlaneGeometry(400, 400), patchMaterial(new MeshStandardMaterial({ color: '#3a3a40', roughness: 0.8 })));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
engine.scene.add(ground);
const ids = (only ? [only] : Object.keys(CAR_DESIGNS)).filter((k) => CAR_DESIGNS[k]);
ids.forEach((id, i) => {
  const car = buildCar(CAR_DESIGNS[id], { detail: 'high', physical: true });
  car.root.position.set((i - (ids.length - 1) / 2) * 3.2, 0, 0);
  engine.scene.add(car.root);
});
if (params.get('traffic')) {
  const kinds = Object.keys(TRAFFIC_DESIGNS);
  kinds.forEach((k, i) => {
    const mv = buildMergedVehicle(TRAFFIC_DESIGNS[k], k === 'truck' ? { box: { len: 6, h: 2.8 } } : {});
    const mats = [
      patchMaterial(new MeshStandardMaterial({ roughness: 0.4, metalness: 0.4 })),
      patchMaterial(new MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.5 })),
      patchMaterial(new MeshStandardMaterial({ vertexColors: true, emissive: '#ffffff', emissiveIntensity: 1 })),
    ];
    [mv.paint, mv.dark, mv.lights].forEach((g, j) => {
      const im = new InstancedMesh(g, mats[j], 1);
      im.setMatrixAt(0, new Matrix4().makeTranslation((i - kinds.length / 2) * 3.4, 0, 9));
      if (j === 0) im.setColorAt(0, new Color(['#c0392b', '#2e86de', '#ffffff', '#555555', '#f1c40f', '#ffffff'][i % 6]));
      engine.scene.add(im);
    });
  });
}
const cam = engine.camera;
const d = Number(params.get('d') ?? (only ? 6.5 : 13));
if (view === 'rear') { cam.position.set(d * 0.55, d * 0.35, d); cam.lookAt(0, 0.5, 0); }
if (view === 'front') { cam.position.set(-d * 0.6, d * 0.3, -d); cam.lookAt(0, 0.5, 0); }
if (view === 'side') { cam.position.set(d * 1.1, 1.2, 0.01); cam.lookAt(0, 0.6, 0); }
if (view === 'top') { cam.position.set(0.01, d * 1.4, 0.5); cam.lookAt(0, 0, 0); }
if (view === 'chase') { cam.position.set(0, 2.3, 6.2); cam.lookAt(0, 0.8, -6); }
let t = 0;
const focus = new Vector3();
function loop() { t += 1 / 60; env.update(t, cam.position, focus); engine.render(); requestAnimationFrame(loop); }
loop();
