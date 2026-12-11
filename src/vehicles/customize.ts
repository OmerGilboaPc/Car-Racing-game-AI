import { Color, MeshPhysicalMaterial, MeshStandardMaterial } from 'three';
import { finishById, type CarCustom } from '../game/paint';
import type { CarModel } from './CarBuilder';

interface Factory {
  color: Color;
  metalness: number;
  roughness: number;
  clearcoat: number;
  rim: Color | null;
}

const factory = new WeakMap<CarModel, Factory>();

/** Apply a paint job (or the factory look for missing parts) to a built car model. */
export function applyCustom(model: CarModel, custom: CarCustom | null | undefined): void {
  const paint = model.materials.paint as MeshStandardMaterial | MeshPhysicalMaterial | undefined;
  const rim = model.materials.rim as MeshStandardMaterial | undefined;
  if (!paint) return;
  let f = factory.get(model);
  if (!f) {
    f = {
      color: paint.color.clone(),
      metalness: paint.metalness,
      roughness: paint.roughness,
      clearcoat: (paint as MeshPhysicalMaterial).clearcoat ?? 0,
      rim: rim ? rim.color.clone() : null,
    };
    factory.set(model, f);
  }
  const c = custom ?? {};
  if (c.paint) paint.color.set(c.paint);
  else paint.color.copy(f.color);
  const fin = finishById(c.finish);
  paint.metalness = fin ? fin.metalness : f.metalness;
  paint.roughness = fin ? fin.roughness : f.roughness;
  if (paint instanceof MeshPhysicalMaterial) {
    paint.clearcoat = fin ? fin.clearcoat : f.clearcoat;
    const irid = fin ? fin.iridescence : 0;
    if ((paint.iridescence > 0) !== (irid > 0)) paint.needsUpdate = true;
    paint.iridescence = irid;
    paint.iridescenceIOR = 1.6;
    paint.iridescenceThicknessMinimum = 180;
    paint.iridescenceThicknessMaximum = 620;
  }
  if (rim && f.rim) {
    if (c.rim) rim.color.set(c.rim);
    else rim.color.copy(f.rim);
  }
}
