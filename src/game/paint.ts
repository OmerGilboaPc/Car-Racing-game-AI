/** Paint shop: body colours, finishes, rim colours and underglow neon. */

export interface Swatch {
  id: string;
  name: string;
  hex: string;
}

export const PAINT_COLORS: Swatch[] = [
  { id: 'red', name: 'Rosso', hex: '#c8102e' },
  { id: 'orange', name: 'Blaze', hex: '#ff5a00' },
  { id: 'yellow', name: 'Solar', hex: '#ffcc00' },
  { id: 'lime', name: 'Toxic', hex: '#7ddc1f' },
  { id: 'green', name: 'Racing Green', hex: '#0e5a39' },
  { id: 'teal', name: 'Lagoon', hex: '#00a6a6' },
  { id: 'sky', name: 'Ice Blue', hex: '#8fd3ff' },
  { id: 'blue', name: 'Velocity', hex: '#1446d8' },
  { id: 'navy', name: 'Midnight', hex: '#0a1b3d' },
  { id: 'purple', name: 'Ultraviolet', hex: '#6a1fd1' },
  { id: 'pink', name: 'Hot Pink', hex: '#ff2f8f' },
  { id: 'white', name: 'Pearl White', hex: '#f3f3f1' },
  { id: 'silver', name: 'Liquid Silver', hex: '#b9bcc2' },
  { id: 'grey', name: 'Gunmetal', hex: '#3a3d44' },
  { id: 'black', name: 'Obsidian', hex: '#0c0c0f' },
  { id: 'gold', name: 'Champagne', hex: '#c9a55a' },
];

export type FinishId = 'gloss' | 'metallic' | 'matte' | 'pearl' | 'chrome';

export interface Finish {
  id: FinishId;
  name: string;
  price: number;
  metalness: number;
  roughness: number;
  clearcoat: number;
  iridescence: number;
}

export const FINISHES: Finish[] = [
  { id: 'gloss', name: 'GLOSS', price: 0, metalness: 0.35, roughness: 0.28, clearcoat: 1, iridescence: 0 },
  { id: 'metallic', name: 'METALLIC', price: 200, metalness: 0.85, roughness: 0.24, clearcoat: 1, iridescence: 0 },
  { id: 'matte', name: 'MATTE', price: 250, metalness: 0.15, roughness: 0.78, clearcoat: 0, iridescence: 0 },
  { id: 'pearl', name: 'PEARL', price: 400, metalness: 0.55, roughness: 0.2, clearcoat: 1, iridescence: 1 },
  { id: 'chrome', name: 'CHROME', price: 900, metalness: 1, roughness: 0.06, clearcoat: 1, iridescence: 0 },
];

export const RIM_COLORS: Swatch[] = [
  { id: 'silver', name: 'Silver', hex: '#d9dce1' },
  { id: 'black', name: 'Gloss Black', hex: '#141416' },
  { id: 'gold', name: 'Gold', hex: '#d6b25e' },
  { id: 'bronze', name: 'Bronze', hex: '#8a5a2b' },
  { id: 'white', name: 'White', hex: '#f4f4f4' },
  { id: 'red', name: 'Red', hex: '#d0162e' },
  { id: 'blue', name: 'Blue', hex: '#1f6bff' },
  { id: 'neon', name: 'Neon Green', hex: '#5cff3d' },
];

export const NEON_COLORS: Swatch[] = [
  { id: 'cyan', name: 'Cyan', hex: '#29e6ff' },
  { id: 'magenta', name: 'Magenta', hex: '#ff2fd6' },
  { id: 'violet', name: 'Violet', hex: '#8a5cff' },
  { id: 'green', name: 'Acid', hex: '#5cff3d' },
  { id: 'red', name: 'Red', hex: '#ff2a3a' },
  { id: 'amber', name: 'Amber', hex: '#ffa32a' },
  { id: 'white', name: 'White', hex: '#e8f0ff' },
];

export const PAINT_PRICE = 150;
export const RIM_PRICE = 100;
export const NEON_PRICE = 250;

/** A car's paint job; anything missing is the factory look. */
export interface CarCustom {
  paint?: string;
  finish?: FinishId;
  rim?: string;
  neon?: string;
}

export const finishById = (id: string | undefined): Finish | undefined => FINISHES.find((f) => f.id === id);

const HEX = /^#[0-9a-f]{6}$/i;

/** Keep only known values from stored or untrusted data. */
export function sanitizeCustom(raw: unknown): CarCustom | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const c: CarCustom = {};
  const pick = (v: unknown, list: Swatch[]): string | undefined => (typeof v === 'string' && HEX.test(v) && list.some((s) => s.hex === v) ? v : undefined);
  const paint = pick(r.paint, PAINT_COLORS);
  if (paint) c.paint = paint;
  if (typeof r.finish === 'string' && finishById(r.finish)) c.finish = r.finish as FinishId;
  const rim = pick(r.rim, RIM_COLORS);
  if (rim) c.rim = rim;
  const neon = pick(r.neon, NEON_COLORS);
  if (neon) c.neon = neon;
  return Object.keys(c).length ? c : null;
}

/** Coins to go from `cur` to `next` (only the parts that change are charged). */
export function customCost(cur: CarCustom, next: CarCustom): number {
  let cost = 0;
  if (next.paint && next.paint !== cur.paint) cost += PAINT_PRICE;
  if (next.finish && next.finish !== cur.finish) cost += finishById(next.finish)?.price ?? 0;
  if (next.rim && next.rim !== cur.rim) cost += RIM_PRICE;
  if (next.neon && next.neon !== cur.neon) cost += NEON_PRICE;
  return cost;
}
