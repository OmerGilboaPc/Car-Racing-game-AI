import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

export type SurfaceFn = (u: number, phi: number, out: Vector3) => void;

const pa = new Vector3();
const pb = new Vector3();
const pc = new Vector3();
const pd = new Vector3();
const du = new Vector3();
const dp = new Vector3();

/**
 * A parametric surface P(u, phi): u runs along the car (0 = front, 1 = rear),
 * phi runs around the cross-section. Generates the main skin plus "patches"
 * (lights, stripes, vents...) that hug the skin with a small outward offset.
 */
export class Loft {
  constructor(
    readonly fn: SurfaceFn,
    readonly phi0: number,
    readonly phi1: number,
    /** sign so that cross(dP/dphi, dP/du) points outwards */
    private normalSign = 1,
  ) {}

  point(u: number, phi: number, out: Vector3): Vector3 {
    this.fn(u, phi, out);
    return out;
  }

  normal(u: number, phi: number, out: Vector3): Vector3 {
    const e = 1e-3;
    const u0 = Math.max(0, u - e);
    const u1 = Math.min(1, u + e);
    this.fn(u0, phi, pa);
    this.fn(u1, phi, pb);
    du.subVectors(pb, pa);
    this.fn(u, phi - e, pc);
    this.fn(u, phi + e, pd);
    dp.subVectors(pd, pc);
    out.crossVectors(dp, du).multiplyScalar(this.normalSign);
    const l = out.length();
    if (l < 1e-9) return out.set(0, 1, 0);
    return out.multiplyScalar(1 / l);
  }

  /**
   * Grid geometry over [u0,u1] x [phiA,phiB] offset along the normal.
   * Optionally caps the u=0 / u=1 ends with a fan (for closed bodies).
   */
  grid(u0: number, u1: number, phiA: number, phiB: number, segU: number, segP: number, offset = 0, capStart = false, capEnd = false): BufferGeometry {
    const cols = segP + 1;
    const rows = segU + 1;
    const extra = (capStart ? 1 : 0) + (capEnd ? 1 : 0);
    const vcount = rows * cols + extra;
    const pos = new Float32Array(vcount * 3);
    const uv = new Float32Array(vcount * 2);
    const p = new Vector3();
    const n = new Vector3();
    for (let i = 0; i < rows; i++) {
      const u = u0 + ((u1 - u0) * i) / segU;
      for (let j = 0; j < cols; j++) {
        const phi = phiA + ((phiB - phiA) * j) / segP;
        this.fn(u, phi, p);
        if (offset !== 0) {
          this.normal(u, phi, n);
          p.addScaledVector(n, offset);
        }
        const k = i * cols + j;
        pos[k * 3] = p.x;
        pos[k * 3 + 1] = p.y;
        pos[k * 3 + 2] = p.z;
        uv[k * 2] = j / segP;
        uv[k * 2 + 1] = i / segU;
      }
    }
    const idx: number[] = [];
    for (let i = 0; i < segU; i++) {
      for (let j = 0; j < segP; j++) {
        const a = i * cols + j;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    let k = rows * cols;
    const cap = (row: number, flip: boolean): void => {
      // centre = average of ring
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let j = 0; j < cols; j++) {
        const q = row * cols + j;
        cx += pos[q * 3];
        cy += pos[q * 3 + 1];
        cz += pos[q * 3 + 2];
      }
      pos[k * 3] = cx / cols;
      pos[k * 3 + 1] = cy / cols;
      pos[k * 3 + 2] = cz / cols;
      for (let j = 0; j < segP; j++) {
        const a = row * cols + j;
        if (flip) idx.push(k, a + 1, a);
        else idx.push(k, a, a + 1);
      }
      k++;
    };
    if (capStart) cap(0, false);
    if (capEnd) cap(rows - 1, true);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // ensure normals face outwards (flip the whole thing if needed)
    this.orient(g, (u0 + u1) / 2, (phiA + phiB) / 2);
    return g;
  }

  private orient(g: BufferGeometry, u: number, phi: number): void {
    const n = new Vector3();
    this.normal(u, phi, n);
    const nrm = g.getAttribute('normal') as BufferAttribute;
    // sample the vertex closest to the middle of the grid
    const pos = g.getAttribute('position') as BufferAttribute;
    const target = new Vector3();
    this.fn(u, phi, target);
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - target.x;
      const dy = pos.getY(i) - target.y;
      const dz = pos.getZ(i) - target.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const dot = nrm.getX(best) * n.x + nrm.getY(best) * n.y + nrm.getZ(best) * n.z;
    if (dot < 0) {
      const index = g.index!;
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i + 1);
        index.setX(i + 1, index.getX(i + 2));
        index.setX(i + 2, a);
      }
      for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
    }
  }
}

/** Catmull-Rom interpolation of one numeric field across stations. */
export function catmull(values: number[], t: number): number {
  const n = values.length;
  if (n === 1) return values[0];
  const x = Math.max(0, Math.min(n - 1, t * (n - 1)));
  const i = Math.min(n - 2, Math.floor(x));
  const f = x - i;
  const p0 = values[Math.max(0, i - 1)];
  const p1 = values[i];
  const p2 = values[i + 1];
  const p3 = values[Math.min(n - 1, i + 2)];
  const f2 = f * f;
  const f3 = f2 * f;
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
}

/** Signed power helper for super-ellipses. */
export const spow = (v: number, e: number): number => Math.sign(v) * Math.pow(Math.abs(v), e);
