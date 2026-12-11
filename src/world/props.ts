import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, DodecahedronGeometry, PlaneGeometry, Vector3 } from 'three';
import { Rng } from '../core/math';
import { beam, box, merge, paint, rawGeometry } from './geo';
import { ROAD_HALF } from './Track';

/** Curved palm tree with serrated, drooping fronds (vertex coloured). Base at origin. */
export function palmGeometry(seed = 3): BufferGeometry {
  const rng = new Rng(seed);
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();

  // trunk
  const H = 7.6;
  const rings = 9;
  const radial = 6;
  const bend = 0.9;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const cx = bend * t * t;
    const cy = H * t;
    const r = 0.25 * (1 - 0.38 * t) + (i % 2 ? 0.025 : 0);
    c.set(i % 2 ? '#7a5c3e' : '#5e452f');
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      pos.push(cx + Math.cos(a) * r, cy, Math.sin(a) * r);
      nrm.push(Math.cos(a), 0.15, Math.sin(a));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  // fronds
  const top = new Vector3(bend, H, 0);
  const fronds = 9;
  const segs = 9;
  for (let f = 0; f < fronds; f++) {
    const az = (f / fronds) * Math.PI * 2 + rng.range(-0.2, 0.2);
    const L = rng.range(3.1, 4.0);
    const lift = rng.range(0.4, 0.9);
    const droop = rng.range(1.4, 2.2);
    const dx = Math.cos(az);
    const dz = Math.sin(az);
    const sx = -dz;
    const sz = dx;
    const base = pos.length / 3;
    for (let k = 0; k <= segs; k++) {
      const u = k / segs;
      const spx = top.x + dx * L * u;
      const spy = top.y + lift * u - droop * u * u;
      const spz = top.z + dz * L * u;
      let w = 0.62 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.1)), 0.6);
      if (k % 2 === 1) w *= 0.45; // serrated leaflets
      const fold = 0.16 * w;
      const shade = 0.75 + 0.25 * (1 - u);
      c.set('#3d7a35').multiplyScalar(shade);
      const cl = c.clone().multiplyScalar(0.8);
      pos.push(spx + sx * w, spy - fold, spz + sz * w);
      pos.push(spx, spy, spz);
      pos.push(spx - sx * w, spy - fold, spz - sz * w);
      for (let v = 0; v < 3; v++) nrm.push(0, 1, 0);
      col.push(cl.r, cl.g, cl.b, c.r * 1.1, c.g * 1.1, c.b * 1.1, cl.r, cl.g, cl.b);
    }
    for (let k = 0; k < segs; k++) {
      const a = base + k * 3;
      const b = a + 3;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
      idx.push(a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
    }
  }
  const trunkAndFronds = rawGeometry(pos, nrm, col, idx);
  const nuts: BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const g = new DodecahedronGeometry(0.17, 0);
    const a = (i / 3) * Math.PI * 2;
    g.translate(top.x + Math.cos(a) * 0.22, top.y - 0.25, Math.sin(a) * 0.22);
    nuts.push(paint(g, '#4a3a1e'));
  }
  return merge([trunkAndFronds, ...nuts]);
}

/** Street light pole with the arm pointing towards -X. Lamp head returned separately. */
export function streetLightGeometry(): { pole: BufferGeometry; head: BufferGeometry; lampOffset: Vector3 } {
  const dark = '#3b3e46';
  const parts: BufferGeometry[] = [];
  const pole = new CylinderGeometry(0.08, 0.14, 9.2, 8);
  pole.translate(0, 4.6, 0);
  parts.push(paint(pole, dark));
  const base = new CylinderGeometry(0.22, 0.27, 0.7, 8);
  base.translate(0, 0.35, 0);
  parts.push(paint(base, '#2c2e33'));
  parts.push(beam(new Vector3(0, 9.0, 0), new Vector3(-1.6, 9.45, 0), 0.09, 0.09, dark));
  parts.push(beam(new Vector3(-1.6, 9.45, 0), new Vector3(-2.75, 9.4, 0), 0.08, 0.08, dark));
  parts.push(box(1.1, 0.16, 0.42, -2.95, 9.38, 0, '#2a2c31'));
  const head = new PlaneGeometry(0.95, 0.32);
  head.rotateX(Math.PI / 2);
  head.translate(-2.95, 9.29, 0);
  return { pole: merge(parts), head: merge([paint(head, '#ffffff')]), lampOffset: new Vector3(-2.95, 9.2, 0) };
}

/** Cable-stayed bridge tower spanning the road (local X across road, -Z forward). */
export function bridgeTowerGeometry(): BufferGeometry {
  const concrete = '#b8b2a8';
  const cable = '#e8e6e0';
  const parts: BufferGeometry[] = [];
  const legX = ROAD_HALF + 3.2;
  const topY = 52;
  for (const s of [-1, 1]) {
    parts.push(beam(new Vector3(s * (legX + 1.2), -26, 0), new Vector3(s * legX, topY, 0), 2.6, 2.8, concrete));
  }
  parts.push(box(legX * 2 + 2.6, 2.2, 2.4, 0, 24, 0, concrete));
  parts.push(box(legX * 2 + 2.2, 2.6, 2.4, 0, topY - 3, 0, concrete));
  for (const s of [-1, 1]) {
    for (const zDir of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        const z = zDir * (14 + k * 11);
        const yTop = topY - 6 - k * 2.2;
        parts.push(beam(new Vector3(s * legX, yTop, zDir * 0.6), new Vector3(s * (ROAD_HALF + 1.0), 1.0, z), 0.09, 0.09, cable));
      }
    }
  }
  return merge(parts);
}

/** Pillar pair under a bridge deck; unit height (scale Y to fit), base at origin. */
export function bridgePillarGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const c = new CylinderGeometry(1.0, 1.15, 1, 10);
    c.translate(s * 4.6, 0.5, 0);
    parts.push(paint(c, '#a59f95'));
  }
  return merge(parts);
}

/** Overhead highway sign gantry. Returns frame and sign faces (UV mapped to the sign atlas). */
export function gantryGeometry(): { frame: BufferGeometry; signs: BufferGeometry } {
  const steel = '#7c8088';
  const parts: BufferGeometry[] = [];
  const px = ROAD_HALF + 1.1;
  for (const s of [-1, 1]) {
    parts.push(box(0.4, 8.6, 0.4, s * px, 4.3, 0, steel));
    parts.push(box(0.9, 0.5, 0.9, s * px, 0.25, 0, '#55585e'));
  }
  parts.push(box(px * 2 + 0.4, 0.28, 0.28, 0, 8.25, 0, steel));
  parts.push(box(px * 2 + 0.4, 0.22, 0.22, 0, 7.35, 0, steel));
  for (let i = -6; i <= 6; i++) {
    parts.push(beam(new Vector3(i * 1.3, 7.35, 0), new Vector3(i * 1.3 + 0.65, 8.25, 0), 0.08, 0.08, steel));
  }
  // sign backs
  parts.push(box(6.8, 2.7, 0.12, -3.7, 6.6, -0.22, '#2c4f3a'));
  parts.push(box(6.8, 2.7, 0.12, 3.7, 6.6, -0.22, '#2c4f3a'));
  const a = new PlaneGeometry(6.8, 2.7);
  a.translate(-3.7, 6.6, -0.15);
  setUvRect(a, 0, 0, 0.5, 1);
  const b = new PlaneGeometry(6.8, 2.7);
  b.translate(3.7, 6.6, -0.15);
  setUvRect(b, 0.5, 0, 1, 1);
  return { frame: merge(parts), signs: merge([a, b]) };
}

/** Roadside billboard facing +Z: frame + face (face UVs map to quadrant `q` of a 2x2 atlas). */
export function billboardGeometry(q: number): { frame: BufferGeometry; face: BufferGeometry } {
  const parts: BufferGeometry[] = [];
  parts.push(box(0.35, 6, 0.35, -2.6, 3, -0.32, '#45474d'));
  parts.push(box(0.35, 6, 0.35, 2.6, 3, -0.32, '#45474d'));
  parts.push(box(9.4, 4.6, 0.3, 0, 7.6, -0.12, '#2b2c31'));
  parts.push(box(9.4, 0.2, 1.0, 0, 5.2, 0.2, '#45474d'));
  const face = new PlaneGeometry(9, 4.2);
  face.translate(0, 7.6, 0.06);
  const u0 = (q % 2) * 0.5;
  const v0 = q < 2 ? 0.5 : 0;
  setUvRect(face, u0, v0, u0 + 0.5, v0 + 0.5);
  return { frame: merge(parts), face: merge([face]) };
}

/** Small sailing yacht. */
export function boatGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  // hull from a lofted set of boxes
  parts.push(box(2.6, 1.0, 8, 0, 0.5, 0, '#f2f2ee'));
  parts.push(beam(new Vector3(0, 0.5, -4), new Vector3(0, 0.7, -5.6), 1.6, 0.9, '#f2f2ee'));
  parts.push(box(2.66, 0.18, 8.05, 0, 0.35, 0, '#22406e'));
  parts.push(box(1.6, 0.8, 2.8, 0, 1.3, 0.8, '#e6e4dc'));
  parts.push(box(1.62, 0.25, 2.82, 0, 1.45, 0.8, '#2c3a4a'));
  const mast = new CylinderGeometry(0.07, 0.09, 11, 5);
  mast.translate(0, 6.4, -0.6);
  parts.push(paint(mast, '#c8c8c8'));
  // sail: one triangle (double sided via two windings)
  const p = [0, 1.6, -0.7, 0, 11.6, -0.7, 0, 1.6, 3.6];
  const sail = rawGeometry(
    [...p, ...p],
    [1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0],
    [0.95, 0.94, 0.9, 0.95, 0.94, 0.9, 0.95, 0.94, 0.9, 0.85, 0.84, 0.8, 0.85, 0.84, 0.8, 0.85, 0.84, 0.8],
    [0, 1, 2, 3, 5, 4],
  );
  parts.push(sail);
  return merge(parts);
}

/** Tiered skyscraper (unit footprint 1x1, unit height). Base at origin. */
export function towerGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  parts.push(box(1, 0.62, 1, 0, 0.31, 0, '#ffffff'));
  parts.push(box(0.82, 0.24, 0.82, 0, 0.62 + 0.12, 0, '#ffffff'));
  parts.push(box(0.6, 0.14, 0.6, 0, 0.86 + 0.07, 0, '#ffffff'));
  return merge(parts);
}

export function unitBoxGeometry(): BufferGeometry {
  return merge([box(1, 1, 1, 0, 0.5, 0, '#ffffff')]);
}

function setUvRect(g: BufferGeometry, u0: number, v0: number, u1: number, v1: number): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
}

/**
 * Rooftop clutter on a unit footprint (scale X/Z to the roof, Y stays in metres):
 * parapet, AC units, a stair/elevator housing and (variant 1) a water tank. Base at origin.
 */
export function roofKitGeometry(variant: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const rim = '#6f6a66';
  const t = 0.025;
  parts.push(box(1, 0.9, t, 0, 0.45, 0.5 - t / 2, rim));
  parts.push(box(1, 0.9, t, 0, 0.45, -0.5 + t / 2, rim));
  parts.push(box(t, 0.9, 1, 0.5 - t / 2, 0.45, 0, rim));
  parts.push(box(t, 0.9, 1, -0.5 + t / 2, 0.45, 0, rim));
  const rng = new Rng(17 + variant * 31);
  for (let i = 0; i < 4; i++) {
    const x = rng.range(-0.32, 0.32);
    const z = rng.range(-0.32, 0.32);
    parts.push(box(0.1, 1.2, 0.08, x, 0.6, z, '#9a9ea4'));
    parts.push(box(0.08, 0.12, 0.06, x, 1.26, z, '#5b6066'));
  }
  if (variant === 0) {
    parts.push(box(0.26, 3.2, 0.2, -0.22, 1.6, 0.18, '#8c8781'));
    parts.push(box(0.3, 0.2, 0.24, -0.22, 3.3, 0.18, '#5d5a57'));
  } else {
    parts.push(box(0.2, 2.6, 0.22, 0.25, 1.3, -0.2, '#8c8781'));
    const tank = new CylinderGeometry(1.5, 1.5, 3.2, 10);
    tank.scale(0.07, 1, 0.07);
    tank.translate(-0.2, 4.6, 0.2);
    parts.push(paint(tank, '#7b5a40'));
    for (const [dx, dz] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) {
      parts.push(box(0.02, 3, 0.02, -0.2 + dx, 1.5, 0.2 + dz, '#3d3a38'));
    }
    const cone = new CylinderGeometry(0, 1.6, 1, 10);
    cone.scale(0.075, 1, 0.075);
    cone.translate(-0.2, 6.7, 0.2);
    parts.push(paint(cone, '#5a4332'));
  }
  return merge(parts);
}

/** Thin rooftop antenna mast (unit height), base at origin. */
export function antennaGeometry(): BufferGeometry {
  const mast = new CylinderGeometry(0.08, 0.22, 1, 5);
  mast.translate(0, 0.5, 0);
  return merge([paint(mast, '#c9c6c0'), box(1.4, 0.02, 0.1, 0, 0.55, 0, '#a8a6a0'), box(0.9, 0.02, 0.1, 0, 0.75, 0, '#a8a6a0')]);
}

/** Conifer: a short trunk under four stacked, slightly irregular cones. Base at origin. */
export function pineGeometry(seed = 5): BufferGeometry {
  const rng = new Rng(seed);
  const parts: BufferGeometry[] = [];
  const trunk = new CylinderGeometry(0.12, 0.28, 3.2, 7);
  trunk.translate(0, 1.6, 0);
  parts.push(paint(trunk, '#4a3626'));
  // drooping, jagged branch skirts: dark and dense near the trunk, lighter at the tips
  const base = new Color('#25502f');
  const dark = base.clone().multiplyScalar(0.42);
  const tip = new Color('#3f7440');
  const tiers = 6;
  const seg = 14;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const r = 2.5 * (1 - t * 0.78) + rng.range(-0.12, 0.12);
    const h = 2.9 - t * 1.1;
    const cone = new CylinderGeometry(0, r, h, seg, 2);
    const p = cone.getAttribute('position');
    const n = cone.getAttribute('normal');
    const col = new Float32Array(p.count * 3);
    const c = new Color();
    const jag = rng.range(0, 1);
    for (let v = 0; v < p.count; v++) {
      let x = p.getX(v);
      let y = p.getY(v);
      let z = p.getZ(v);
      const rr = Math.hypot(x, z);
      const ang = Math.atan2(z, x);
      const k = Math.round(((ang + Math.PI) / (Math.PI * 2)) * seg + jag * 3);
      if (rr > 1e-4) {
        // alternate long and short branches, tips droop
        const out = k % 2 ? 1.16 : 0.84;
        const f = rr / r;
        x *= 1 + (out - 1) * f;
        z *= 1 + (out - 1) * f;
        y -= f * f * r * (k % 2 ? 0.22 : 0.1);
      }
      p.setXYZ(v, x, y, z);
      // soft, rounded lighting: normals point outwards and up
      const nl = Math.hypot(x, r * 0.7, z) || 1;
      n.setXYZ(v, x / nl, (r * 0.7) / nl, z / nl);
      const f = Math.min(1, Math.hypot(x, z) / r);
      const under = y < -h / 2 + 0.05 && f < 0.98 ? 1 : 0;
      c.copy(dark).lerp(base, Math.min(1, f * 1.4)).lerp(tip, Math.max(0, f - 0.65) * 1.6);
      if (under) c.copy(dark).multiplyScalar(0.8);
      col[v * 3] = c.r * (0.94 + t * 0.12);
      col[v * 3 + 1] = c.g * (0.94 + t * 0.12);
      col[v * 3 + 2] = c.b;
    }
    cone.translate(rng.range(-0.08, 0.08), 2.0 + i * 1.55 + h / 2, rng.range(-0.08, 0.08));
    cone.setAttribute('color', new BufferAttribute(col, 3));
    parts.push(cone);
  }
  return merge(parts);
}

/** Weathered boulder (unit size), sitting on the origin: lumpy, darker underneath, mossy on top. */
export function rockGeometry(seed = 9): BufferGeometry {
  const g = new DodecahedronGeometry(0.6, 2);
  const p = g.getAttribute('position');
  // displace by direction so shared corners stay welded
  const lump = (x: number, y: number, z: number): number =>
    0.82 + 0.18 * Math.sin(x * 5.1 + 1.3) * Math.cos(z * 4.7 - 0.4) + 0.12 * Math.sin(y * 7.3 + x * 3.1);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = lump(x + seed * 0.37, y, z);
    p.setXYZ(i, x * k * 1.15, Math.max(-0.1, y * k * 0.72), z * k);
  }
  g.computeVertexNormals();
  g.translate(0, 0.16, 0);
  const n = g.getAttribute('normal');
  const col = new Float32Array(p.count * 3);
  const stone = new Color('#6f6b64');
  const moss = new Color('#4d6b32');
  const c = new Color();
  for (let i = 0; i < p.count; i++) {
    const up = n.getY(i);
    const y = p.getY(i);
    c.copy(stone).multiplyScalar(0.7 + 0.45 * Math.min(1, Math.max(0, y + 0.2)));
    c.lerp(moss, Math.max(0, up - 0.55) * 1.6);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  return merge([g]);
}

/** Low leafy shrub (about 1.6 m across): a few squashed lumps, darker inside. */
export function bushGeometry(seed = 21): BufferGeometry {
  const rng = new Rng(seed);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const r = rng.range(0.45, 0.7);
    const g = new DodecahedronGeometry(r, 1);
    g.scale(1, 0.7, 1);
    g.translate(rng.range(-0.45, 0.45), r * 0.5, rng.range(-0.45, 0.45));
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    const c = new Color();
    for (let v = 0; v < p.count; v++) {
      c.set('#2f5a2c').multiplyScalar(0.6 + 0.6 * Math.min(1, p.getY(v) / (r * 1.1)));
      col[v * 3] = c.r;
      col[v * 3 + 1] = c.g;
      col[v * 3 + 2] = c.b;
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
    parts.push(g);
  }
  return merge(parts);
}

/** Tunnel headwall: a concrete portal face around the opening (local X across the road). */
export function tunnelPortalGeometry(): BufferGeometry {
  const conc = '#9c968c';
  const dark = '#6b665f';
  const half = ROAD_HALF + 1.6;
  const parts: BufferGeometry[] = [];
  parts.push(box(half * 2 + 6, 7.5, 1.6, 0, 8.4 + 3.75, 0, conc));
  parts.push(box(half * 2 + 6, 0.6, 2.2, 0, 8.4 + 7.5, 0, dark));
  for (const sx of [-1, 1]) parts.push(box(3, 16, 1.6, sx * (half + 1.5), 8, 0, conc));
  parts.push(box(half * 2, 0.5, 1.9, 0, 8.3, 0, dark));
  return merge(parts);
}
