import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const tmpColor = new Color();

/** Give every vertex of `g` the same vertex colour (in linear space). */
export function paint(g: BufferGeometry, color: ColorRepresentation): BufferGeometry {
  tmpColor.set(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = tmpColor.r;
    arr[i * 3 + 1] = tmpColor.g;
    arr[i * 3 + 2] = tmpColor.b;
  }
  g.setAttribute('color', new BufferAttribute(arr, 3));
  return g;
}

/** Merge geometries, normalising attributes (position, normal, uv, color) and indexing. */
export function merge(list: BufferGeometry[]): BufferGeometry {
  const prepared = list.map((g0) => {
    let g = g0;
    if (!g.index) {
      const idx = new Uint32Array(g.getAttribute('position').count);
      for (let i = 0; i < idx.length; i++) idx[i] = i;
      g.setIndex(new BufferAttribute(idx, 1));
    }
    const n = g.getAttribute('position').count;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.getAttribute('color')) paint(g, 0xffffff);
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    }
    g.morphAttributes = {};
    return g;
  });
  const out = mergeGeometries(prepared, false);
  if (!out) throw new Error('mergeGeometries failed');
  return out;
}

const up = new Vector3(0, 1, 0);
const q = new Quaternion();
const m = new Matrix4();
const dir = new Vector3();
const mid = new Vector3();
const sc = new Vector3();

/** A box stretched between two points. */
export function beam(a: Vector3, b: Vector3, w: number, h: number, color: ColorRepresentation): BufferGeometry {
  dir.subVectors(b, a);
  const len = dir.length();
  const g = new BoxGeometry(w, len, h);
  dir.normalize();
  q.setFromUnitVectors(up, dir);
  mid.addVectors(a, b).multiplyScalar(0.5);
  m.compose(mid, q, sc.set(1, 1, 1));
  g.applyMatrix4(m);
  return paint(g, color);
}

export function box(w: number, h: number, d: number, x: number, y: number, z: number, color: ColorRepresentation): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return paint(g, color);
}

/** Build an indexed geometry from raw arrays. */
export function rawGeometry(pos: number[], nrm: number[], col: number[], idx: number[], uv?: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv ?? new Array((pos.length / 3) * 2).fill(0), 2));
  g.setIndex(idx);
  return g;
}
