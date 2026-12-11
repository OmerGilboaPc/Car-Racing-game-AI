/** Geometry + style description of a procedurally built vehicle (front is +Z, metres). */

export interface BodyStation {
  z: number;
  /** half width at the widest point */
  w: number;
  /** bottom height */
  yb: number;
  /** top height (centre line) */
  yt: number;
}

export interface CabinStation {
  z: number;
  /** height of the roof above the body top */
  h: number;
}

export type RimStyle = 'spoke5' | 'multi' | 'turbine' | 'mesh' | 'steel';

export interface VehicleDesign {
  body: BodyStation[];
  /** super-ellipse exponents (higher = boxier) */
  nTop: number;
  nBot: number;
  /** tumblehome: how much the upper body narrows */
  taper: number;
  cabin: CabinStation[];
  cabinBase: number; // half width at the cabin base
  cabinRoof: number; // half width at the roof
  nCab: number;
  wheel: { r: number; w: number; front: number; rear: number; track: number; rim: RimStyle; rimColor: string; caliper?: string };
  paint: string;
  accent: string;
  roof?: string;
  stripes?: 'twin' | 'single' | 'side';
  spoiler?: 'lip' | 'ducktail' | 'wing' | 'gtwing';
  head: 'slim' | 'round' | 'bar';
  tail: 'bar' | 'twin' | 'quad';
  exhaust: 'twin' | 'quad' | 'center' | 'none';
  flares?: number; // extra flare size (0 = none)
  scoop?: boolean;
  sideIntake?: boolean;
  splitter?: boolean;
  diffuser?: boolean;
  hoodVents?: boolean;
  glass?: string;
  metalness?: number;
  roughness?: number;
}

export const CAR_DESIGNS: Record<string, VehicleDesign> = {
  vortex: {
    body: [
      { z: 2.25, w: 0.5, yb: 0.3, yt: 0.46 },
      { z: 2.17, w: 0.85, yb: 0.2, yt: 0.57 },
      { z: 1.92, w: 0.95, yb: 0.17, yt: 0.66 },
      { z: 1.3, w: 0.975, yb: 0.17, yt: 0.73 },
      { z: 0.55, w: 0.96, yb: 0.18, yt: 0.82 },
      { z: -0.35, w: 0.94, yb: 0.18, yt: 0.87 },
      { z: -1.25, w: 1.0, yb: 0.18, yt: 0.89 },
      { z: -1.95, w: 0.97, yb: 0.22, yt: 0.9 },
      { z: -2.21, w: 0.88, yb: 0.3, yt: 0.86 },
      { z: -2.28, w: 0.55, yb: 0.4, yt: 0.76 },
    ],
    nTop: 2.6,
    nBot: 5,
    taper: 0.14,
    cabin: [
      { z: 0.62, h: 0 },
      { z: 0.35, h: 0.19 },
      { z: -0.05, h: 0.37 },
      { z: -0.5, h: 0.44 },
      { z: -0.98, h: 0.42 },
      { z: -1.42, h: 0.27 },
      { z: -1.86, h: 0.05 },
      { z: -1.96, h: 0 },
    ],
    cabinBase: 0.8,
    cabinRoof: 0.58,
    nCab: 3,
    wheel: { r: 0.35, w: 0.27, front: 1.42, rear: -1.38, track: 0.84, rim: 'spoke5', rimColor: '#d7dbe0', caliper: '#e01b2b' },
    paint: '#c8101e',
    accent: '#111111',
    spoiler: 'lip',
    head: 'slim',
    tail: 'bar',
    exhaust: 'twin',
    splitter: true,
    diffuser: true,
    hoodVents: false,
  },
  kaze: {
    body: [
      { z: 2.2, w: 0.62, yb: 0.28, yt: 0.48 },
      { z: 2.12, w: 0.86, yb: 0.2, yt: 0.6 },
      { z: 1.8, w: 0.93, yb: 0.17, yt: 0.7 },
      { z: 1.0, w: 0.945, yb: 0.17, yt: 0.78 },
      { z: 0.0, w: 0.93, yb: 0.18, yt: 0.86 },
      { z: -1.2, w: 0.96, yb: 0.19, yt: 0.9 },
      { z: -1.98, w: 0.93, yb: 0.23, yt: 0.92 },
      { z: -2.16, w: 0.86, yb: 0.3, yt: 0.9 },
      { z: -2.22, w: 0.6, yb: 0.38, yt: 0.8 },
    ],
    nTop: 3.0,
    nBot: 5,
    taper: 0.12,
    cabin: [
      { z: 0.58, h: 0 },
      { z: 0.3, h: 0.22 },
      { z: -0.1, h: 0.41 },
      { z: -0.7, h: 0.45 },
      { z: -1.3, h: 0.33 },
      { z: -1.88, h: 0.07 },
      { z: -1.98, h: 0 },
    ],
    cabinBase: 0.78,
    cabinRoof: 0.6,
    nCab: 3.2,
    wheel: { r: 0.34, w: 0.28, front: 1.36, rear: -1.34, track: 0.8, rim: 'multi', rimColor: '#2a2c30', caliper: '#f2c200' },
    paint: '#ff6a00',
    accent: '#141414',
    stripes: 'side',
    spoiler: 'gtwing',
    head: 'slim',
    tail: 'twin',
    exhaust: 'center',
    flares: 0.07,
    splitter: true,
    diffuser: true,
    hoodVents: true,
  },
  thunder: {
    body: [
      { z: 2.37, w: 0.82, yb: 0.32, yt: 0.62 },
      { z: 2.3, w: 0.95, yb: 0.22, yt: 0.74 },
      { z: 1.9, w: 0.985, yb: 0.2, yt: 0.82 },
      { z: 0.8, w: 0.99, yb: 0.2, yt: 0.87 },
      { z: -0.2, w: 0.98, yb: 0.2, yt: 0.9 },
      { z: -1.3, w: 1.0, yb: 0.2, yt: 0.92 },
      { z: -2.15, w: 0.99, yb: 0.24, yt: 0.92 },
      { z: -2.33, w: 0.95, yb: 0.32, yt: 0.88 },
      { z: -2.38, w: 0.72, yb: 0.42, yt: 0.8 },
    ],
    nTop: 3.8,
    nBot: 6,
    taper: 0.07,
    cabin: [
      { z: 0.18, h: 0 },
      { z: -0.02, h: 0.3 },
      { z: -0.32, h: 0.46 },
      { z: -0.92, h: 0.49 },
      { z: -1.38, h: 0.42 },
      { z: -1.78, h: 0.17 },
      { z: -1.98, h: 0 },
    ],
    cabinBase: 0.82,
    cabinRoof: 0.66,
    nCab: 4,
    wheel: { r: 0.36, w: 0.3, front: 1.48, rear: -1.42, track: 0.83, rim: 'steel', rimColor: '#c9ced6', caliper: '#202020' },
    paint: '#173fae',
    accent: '#f4f4f4',
    stripes: 'twin',
    spoiler: 'ducktail',
    head: 'round',
    tail: 'quad',
    exhaust: 'twin',
    scoop: true,
    diffuser: false,
  },
  aero: {
    body: [
      { z: 2.35, w: 0.6, yb: 0.26, yt: 0.46 },
      { z: 2.25, w: 0.9, yb: 0.18, yt: 0.58 },
      { z: 1.8, w: 0.97, yb: 0.16, yt: 0.66 },
      { z: 0.9, w: 0.98, yb: 0.16, yt: 0.75 },
      { z: -0.4, w: 0.97, yb: 0.17, yt: 0.81 },
      { z: -1.6, w: 0.985, yb: 0.2, yt: 0.83 },
      { z: -2.2, w: 0.9, yb: 0.28, yt: 0.81 },
      { z: -2.35, w: 0.58, yb: 0.36, yt: 0.72 },
    ],
    nTop: 2.2,
    nBot: 4.5,
    taper: 0.2,
    cabin: [
      { z: 1.08, h: 0 },
      { z: 0.75, h: 0.2 },
      { z: 0.2, h: 0.42 },
      { z: -0.5, h: 0.46 },
      { z: -1.2, h: 0.34 },
      { z: -1.9, h: 0.1 },
      { z: -2.16, h: 0 },
    ],
    cabinBase: 0.8,
    cabinRoof: 0.54,
    nCab: 2.6,
    wheel: { r: 0.35, w: 0.26, front: 1.48, rear: -1.45, track: 0.84, rim: 'turbine', rimColor: '#e8eaee', caliper: '#21c7ff' },
    paint: '#eef0f3',
    accent: '#1ad3ff',
    roof: '#0c0f14',
    head: 'bar',
    tail: 'bar',
    exhaust: 'none',
    splitter: false,
    diffuser: true,
    metalness: 0.35,
    roughness: 0.22,
  },
  spectre: {
    body: [
      { z: 2.28, w: 0.55, yb: 0.2, yt: 0.32 },
      { z: 2.18, w: 0.9, yb: 0.13, yt: 0.42 },
      { z: 1.7, w: 0.99, yb: 0.12, yt: 0.55 },
      { z: 0.9, w: 1.0, yb: 0.12, yt: 0.64 },
      { z: 0.0, w: 0.95, yb: 0.13, yt: 0.72 },
      { z: -0.9, w: 1.04, yb: 0.13, yt: 0.8 },
      { z: -1.7, w: 1.04, yb: 0.15, yt: 0.81 },
      { z: -2.15, w: 0.98, yb: 0.2, yt: 0.79 },
      { z: -2.27, w: 0.7, yb: 0.3, yt: 0.7 },
    ],
    nTop: 2.8,
    nBot: 5.5,
    taper: 0.18,
    cabin: [
      { z: 1.02, h: 0 },
      { z: 0.75, h: 0.14 },
      { z: 0.3, h: 0.3 },
      { z: -0.2, h: 0.37 },
      { z: -0.7, h: 0.32 },
      { z: -1.3, h: 0.16 },
      { z: -1.9, h: 0.02 },
      { z: -2.0, h: 0 },
    ],
    cabinBase: 0.76,
    cabinRoof: 0.48,
    nCab: 2.8,
    wheel: { r: 0.35, w: 0.31, front: 1.42, rear: -1.4, track: 0.86, rim: 'mesh', rimColor: '#1b1c20', caliper: '#9cff1a' },
    paint: '#8cff1a',
    accent: '#0d0d0d',
    roof: '#0d0d0d',
    spoiler: 'wing',
    head: 'slim',
    tail: 'bar',
    exhaust: 'quad',
    sideIntake: true,
    splitter: true,
    diffuser: true,
    flares: 0.03,
  },
  phantom: {
    body: [
      { z: 2.35, w: 0.6, yb: 0.18, yt: 0.3 },
      { z: 2.25, w: 0.98, yb: 0.11, yt: 0.4 },
      { z: 1.75, w: 1.06, yb: 0.1, yt: 0.54 },
      { z: 1.0, w: 1.02, yb: 0.11, yt: 0.6 },
      { z: 0.0, w: 0.95, yb: 0.12, yt: 0.68 },
      { z: -1.0, w: 1.09, yb: 0.12, yt: 0.77 },
      { z: -1.8, w: 1.09, yb: 0.14, yt: 0.79 },
      { z: -2.25, w: 1.0, yb: 0.2, yt: 0.75 },
      { z: -2.36, w: 0.7, yb: 0.28, yt: 0.66 },
    ],
    nTop: 2.6,
    nBot: 5.5,
    taper: 0.2,
    cabin: [
      { z: 1.1, h: 0 },
      { z: 0.8, h: 0.14 },
      { z: 0.3, h: 0.32 },
      { z: -0.25, h: 0.4 },
      { z: -0.8, h: 0.34 },
      { z: -1.4, h: 0.16 },
      { z: -2.0, h: 0 },
    ],
    cabinBase: 0.74,
    cabinRoof: 0.47,
    nCab: 2.6,
    wheel: { r: 0.36, w: 0.33, front: 1.46, rear: -1.46, track: 0.89, rim: 'turbine', rimColor: '#16161a', caliper: '#b54dff' },
    paint: '#17121f',
    accent: '#b54dff',
    stripes: 'single',
    spoiler: 'wing',
    head: 'slim',
    tail: 'bar',
    exhaust: 'center',
    sideIntake: true,
    splitter: true,
    diffuser: true,
    flares: 0.04,
    metalness: 0.7,
    roughness: 0.3,
  },
};

// ------------------------------------------------------------------ derived player cars

interface DeriveOpts {
  /** length / width / body height scale */
  len?: number;
  wid?: number;
  hgt?: number;
  /** cabin height scale and fore/aft shift (m) */
  cab?: number;
  cabZ?: number;
}

/** Build a new design by re-proportioning an existing body and restyling it. */
function derive(base: VehicleDesign, o: DeriveOpts, style: Partial<VehicleDesign>): VehicleDesign {
  const len = o.len ?? 1;
  const wid = o.wid ?? 1;
  const hgt = o.hgt ?? 1;
  const cab = o.cab ?? 1;
  const cabZ = o.cabZ ?? 0;
  const d: VehicleDesign = {
    ...base,
    body: base.body.map((b) => ({ z: b.z * len, w: b.w * wid, yb: b.yb, yt: b.yb + (b.yt - b.yb) * hgt })),
    cabin: base.cabin.map((c) => ({ z: c.z * len + cabZ, h: c.h * cab })),
    cabinBase: base.cabinBase * wid,
    cabinRoof: base.cabinRoof * wid,
    wheel: { ...base.wheel, front: base.wheel.front * len, rear: base.wheel.rear * len, track: base.wheel.track * wid },
    ...style,
  };
  if (style.wheel) d.wheel = { ...d.wheel, ...style.wheel, front: d.wheel.front, rear: d.wheel.rear, track: d.wheel.track };
  return d;
}

const B = CAR_DESIGNS;
CAR_DESIGNS.raider = derive(B.kaze, { len: 0.96, hgt: 1.14, cab: 1.12, wid: 1.02 }, {
  wheel: { ...B.kaze.wheel, r: 0.37, rim: 'mesh', rimColor: '#f2f2f2', caliper: '#1468ff' },
  paint: '#f2f1ea',
  accent: '#1468ff',
  stripes: 'twin',
  spoiler: 'wing',
  scoop: true,
  flares: 0.1,
  head: 'round',
});
CAR_DESIGNS.stallion = derive(B.thunder, { len: 1.07, hgt: 0.93, cab: 0.88, cabZ: -0.25 }, {
  wheel: { ...B.thunder.wheel, rim: 'spoke5', rimColor: '#d6b25e', caliper: '#1a1a1a' },
  paint: '#0e5a39',
  accent: '#e9d8a6',
  stripes: 'single',
  spoiler: 'lip',
  head: 'round',
  tail: 'quad',
  metalness: 0.65,
  roughness: 0.28,
});
CAR_DESIGNS.volt = derive(B.aero, { len: 1.04, hgt: 0.9, cab: 0.86, wid: 1.03 }, {
  wheel: { ...B.aero.wheel, rim: 'turbine', rimColor: '#f4f4f4', caliper: '#ffe14d' },
  paint: '#1c1f6e',
  accent: '#ffe14d',
  roof: '#0b0b10',
  spoiler: 'wing',
  sideIntake: true,
  splitter: true,
});
CAR_DESIGNS.apex = derive(B.phantom, { len: 1.1, hgt: 0.84, wid: 1.04, cab: 0.8, cabZ: 0.15 }, {
  wheel: { ...B.phantom.wheel, rim: 'mesh', rimColor: '#121214', caliper: '#ff2f2f' },
  paint: '#f3f3f3',
  accent: '#ff2a2a',
  roof: '#111111',
  stripes: 'twin',
  spoiler: 'gtwing',
  flares: 0.06,
  metalness: 0.4,
  roughness: 0.24,
});

CAR_DESIGNS.hornet = derive(B.kaze, { len: 0.92, wid: 0.98, hgt: 0.96, cab: 0.94 }, {
  wheel: { ...B.kaze.wheel, rim: 'spoke5', rimColor: '#151515', caliper: '#ffd400' },
  paint: '#ffd400',
  accent: '#111111',
  roof: '#111111',
  stripes: 'twin',
  spoiler: 'ducktail',
  splitter: true,
  head: 'slim',
});
CAR_DESIGNS.titan = derive(B.thunder, { len: 1.03, wid: 1.06, hgt: 0.86, cab: 0.84, cabZ: 0.1 }, {
  wheel: { ...B.thunder.wheel, rim: 'multi', rimColor: '#2a2a2e', caliper: '#ff6a00' },
  paint: '#3a3d44',
  accent: '#ff6a00',
  stripes: 'side',
  spoiler: 'gtwing',
  scoop: true,
  flares: 0.14,
  splitter: true,
  metalness: 0.75,
  roughness: 0.32,
});
CAR_DESIGNS.zephyr = derive(B.phantom, { len: 1.06, wid: 0.98, hgt: 0.92, cab: 0.9, cabZ: -0.1 }, {
  wheel: { ...B.phantom.wheel, rim: 'turbine', rimColor: '#c9ccd2', caliper: '#00c2ff' },
  paint: '#8fd3ff',
  accent: '#0b2340',
  roof: '#0b2340',
  spoiler: 'lip',
  head: 'slim',
  tail: 'bar',
  metalness: 0.55,
  roughness: 0.2,
});
CAR_DESIGNS.nebula = derive(B.aero, { len: 1.12, wid: 1.06, hgt: 0.8, cab: 0.74, cabZ: 0.2 }, {
  wheel: { ...B.aero.wheel, rim: 'turbine', rimColor: '#1b1b22', caliper: '#c400ff' },
  paint: '#1a0b2e',
  accent: '#c400ff',
  roof: '#050507',
  stripes: 'twin',
  spoiler: 'wing',
  splitter: true,
  flares: 0.08,
  metalness: 0.55,
  roughness: 0.26,
});

CAR_DESIGNS.ronin = derive(B.kaze, { len: 1.02, wid: 1.03, hgt: 0.9, cab: 0.92, cabZ: -0.05 }, {
  wheel: { ...B.kaze.wheel, rim: 'multi', rimColor: '#e8e8ea', caliper: '#ff2f2f' },
  paint: '#f4f4f6',
  accent: '#e3122b',
  roof: '#111114',
  stripes: 'side',
  spoiler: 'gtwing',
  flares: 0.12,
  splitter: true,
  head: 'slim',
  tail: 'bar',
});
CAR_DESIGNS.brutus = derive(B.thunder, { len: 1.02, wid: 1.08, hgt: 1.22, cab: 1.25, cabZ: -0.2 }, {
  wheel: { ...B.thunder.wheel, r: 0.42, w: 0.34, rim: 'multi', rimColor: '#1d1d20', caliper: '#ffd400' },
  paint: '#20242b',
  accent: '#ffd400',
  roof: '#0d0e10',
  stripes: 'twin',
  spoiler: 'lip',
  scoop: true,
  flares: 0.16,
  head: 'bar',
  tail: 'bar',
  metalness: 0.35,
  roughness: 0.45,
});
CAR_DESIGNS.falcon = derive(B.stallion, { len: 0.98, wid: 0.99, hgt: 0.88, cab: 0.86, cabZ: 0.05 }, {
  wheel: { ...B.stallion.wheel, rim: 'spoke5', rimColor: '#e9e9ec', caliper: '#c8102e' },
  paint: '#c8102e',
  accent: '#f4f1e6',
  stripes: 'twin',
  spoiler: 'ducktail',
  head: 'round',
  tail: 'twin',
  metalness: 0.5,
  roughness: 0.22,
});
CAR_DESIGNS.omega = derive(B.phantom, { len: 1.12, wid: 1.07, hgt: 0.86, cab: 0.82, cabZ: 0.05 }, {
  wheel: { ...B.phantom.wheel, rim: 'turbine', rimColor: '#16161a', caliper: '#3df5ff' },
  paint: '#0a1b3d',
  accent: '#3df5ff',
  roof: '#04060c',
  stripes: 'single',
  spoiler: 'gtwing',
  sideIntake: true,
  splitter: true,
  diffuser: true,
  flares: 0.08,
  head: 'bar',
  tail: 'bar',
  metalness: 0.7,
  roughness: 0.18,
});

// ------------------------------------------------------------------ traffic

export const TRAFFIC_DESIGNS: Record<string, VehicleDesign> = {
  sedan: {
    body: [
      { z: 2.36, w: 0.7, yb: 0.34, yt: 0.62 },
      { z: 2.28, w: 0.9, yb: 0.26, yt: 0.76 },
      { z: 1.7, w: 0.92, yb: 0.24, yt: 0.86 },
      { z: 0.6, w: 0.93, yb: 0.25, yt: 0.95 },
      { z: -1.2, w: 0.93, yb: 0.26, yt: 0.98 },
      { z: -2.2, w: 0.9, yb: 0.32, yt: 1.0 },
      { z: -2.36, w: 0.7, yb: 0.42, yt: 0.9 },
    ],
    nTop: 3.4,
    nBot: 5,
    taper: 0.08,
    cabin: [
      { z: 0.95, h: 0 },
      { z: 0.6, h: 0.3 },
      { z: 0.2, h: 0.5 },
      { z: -0.8, h: 0.52 },
      { z: -1.3, h: 0.4 },
      { z: -1.7, h: 0.08 },
      { z: -1.8, h: 0 },
    ],
    cabinBase: 0.82,
    cabinRoof: 0.68,
    nCab: 3.6,
    wheel: { r: 0.33, w: 0.22, front: 1.45, rear: -1.4, track: 0.8, rim: 'steel', rimColor: '#b8bcc2' },
    paint: '#ffffff',
    accent: '#222222',
    head: 'slim',
    tail: 'twin',
    exhaust: 'none',
  },
  hatch: {
    body: [
      { z: 2.0, w: 0.68, yb: 0.34, yt: 0.62 },
      { z: 1.92, w: 0.86, yb: 0.27, yt: 0.76 },
      { z: 1.4, w: 0.88, yb: 0.25, yt: 0.86 },
      { z: 0.4, w: 0.89, yb: 0.26, yt: 0.94 },
      { z: -1.6, w: 0.89, yb: 0.28, yt: 0.98 },
      { z: -1.95, w: 0.85, yb: 0.32, yt: 0.98 },
      { z: -2.02, w: 0.6, yb: 0.42, yt: 0.9 },
    ],
    nTop: 3.4,
    nBot: 5,
    taper: 0.08,
    cabin: [
      { z: 0.85, h: 0 },
      { z: 0.5, h: 0.32 },
      { z: 0.1, h: 0.54 },
      { z: -1.2, h: 0.56 },
      { z: -1.75, h: 0.48 },
      { z: -1.94, h: 0.2 },
      { z: -1.99, h: 0 },
    ],
    cabinBase: 0.8,
    cabinRoof: 0.68,
    nCab: 3.8,
    wheel: { r: 0.31, w: 0.2, front: 1.28, rear: -1.25, track: 0.77, rim: 'steel', rimColor: '#a9adb3' },
    paint: '#ffffff',
    accent: '#222222',
    head: 'round',
    tail: 'twin',
    exhaust: 'none',
  },
  suv: {
    body: [
      { z: 2.4, w: 0.82, yb: 0.45, yt: 0.86 },
      { z: 2.32, w: 0.98, yb: 0.36, yt: 1.0 },
      { z: 1.7, w: 1.0, yb: 0.34, yt: 1.08 },
      { z: 0.6, w: 1.0, yb: 0.35, yt: 1.14 },
      { z: -1.8, w: 1.0, yb: 0.36, yt: 1.18 },
      { z: -2.32, w: 0.97, yb: 0.42, yt: 1.18 },
      { z: -2.4, w: 0.7, yb: 0.55, yt: 1.08 },
    ],
    nTop: 4,
    nBot: 6,
    taper: 0.06,
    cabin: [
      { z: 0.9, h: 0 },
      { z: 0.55, h: 0.36 },
      { z: 0.15, h: 0.58 },
      { z: -1.6, h: 0.6 },
      { z: -2.15, h: 0.52 },
      { z: -2.32, h: 0.2 },
      { z: -2.36, h: 0 },
    ],
    cabinBase: 0.9,
    cabinRoof: 0.8,
    nCab: 4.5,
    wheel: { r: 0.4, w: 0.26, front: 1.5, rear: -1.48, track: 0.84, rim: 'multi', rimColor: '#9ea2a8' },
    paint: '#ffffff',
    accent: '#1a1a1a',
    head: 'slim',
    tail: 'twin',
    exhaust: 'none',
  },
  van: {
    body: [
      { z: 2.6, w: 0.86, yb: 0.42, yt: 0.95 },
      { z: 2.52, w: 1.0, yb: 0.34, yt: 1.12 },
      { z: 2.0, w: 1.02, yb: 0.33, yt: 1.3 },
      { z: 1.4, w: 1.03, yb: 0.34, yt: 2.15 },
      { z: -2.5, w: 1.03, yb: 0.36, yt: 2.2 },
      { z: -2.62, w: 1.0, yb: 0.38, yt: 2.18 },
      { z: -2.66, w: 0.8, yb: 0.5, yt: 2.05 },
    ],
    nTop: 6,
    nBot: 7,
    taper: 0.04,
    cabin: [],
    cabinBase: 0.9,
    cabinRoof: 0.8,
    nCab: 4,
    wheel: { r: 0.37, w: 0.24, front: 1.75, rear: -1.7, track: 0.86, rim: 'steel', rimColor: '#c3c6ca' },
    paint: '#ffffff',
    accent: '#1a1a1a',
    head: 'slim',
    tail: 'twin',
    exhaust: 'none',
  },
  truck: {
    body: [
      { z: 4.3, w: 0.95, yb: 0.6, yt: 1.3 },
      { z: 4.22, w: 1.15, yb: 0.5, yt: 1.6 },
      { z: 3.9, w: 1.18, yb: 0.5, yt: 2.5 },
      { z: 2.4, w: 1.18, yb: 0.5, yt: 2.7 },
      { z: 2.2, w: 1.1, yb: 0.55, yt: 2.6 },
      { z: 2.1, w: 0.6, yb: 0.7, yt: 1.6 },
    ],
    nTop: 7,
    nBot: 7,
    taper: 0.03,
    cabin: [],
    cabinBase: 1,
    cabinRoof: 1,
    nCab: 4,
    wheel: { r: 0.5, w: 0.32, front: 3.2, rear: -3.0, track: 0.92, rim: 'steel', rimColor: '#d0d2d6' },
    paint: '#ffffff',
    accent: '#1a1a1a',
    head: 'round',
    tail: 'twin',
    exhaust: 'none',
  },
};
