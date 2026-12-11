/** Player car catalogue: names, prices and handling stats (all stats are 0..1). */
export interface CarSpec {
  id: string;
  name: string;
  tagline: string;
  price: number;
  /** top speed in km/h */
  topSpeed: number;
  accel: number;
  handling: number;
  nitro: number;
  engine: 'v6' | 'i4turbo' | 'v8' | 'electric' | 'v10' | 'v12';
}

export const CARS: CarSpec[] = [
  { id: 'vortex', name: 'VORTEX GT', tagline: 'Balanced grand tourer', price: 0, topSpeed: 288, accel: 0.55, handling: 0.6, nitro: 0.5, engine: 'v6' },
  { id: 'kaze', name: 'KAZE R', tagline: 'Turbo street weapon', price: 350, topSpeed: 302, accel: 0.66, handling: 0.82, nitro: 0.6, engine: 'i4turbo' },
  { id: 'raider', name: 'DUNE RAIDER', tagline: 'Rally-bred hot hatch', price: 550, topSpeed: 306, accel: 0.74, handling: 0.9, nitro: 0.6, engine: 'i4turbo' },
  { id: 'thunder', name: 'THUNDER V8', tagline: 'Old-school muscle', price: 800, topSpeed: 326, accel: 0.78, handling: 0.48, nitro: 0.72, engine: 'v8' },
  { id: 'ronin', name: 'RONIN DRIFT', tagline: 'Tail-happy turbo drift coupe', price: 700, topSpeed: 314, accel: 0.72, handling: 0.97, nitro: 0.64, engine: 'i4turbo' },
  { id: 'hornet', name: 'HORNET RS', tagline: 'Featherweight track toy', price: 950, topSpeed: 318, accel: 0.84, handling: 0.94, nitro: 0.64, engine: 'i4turbo' },
  { id: 'stallion', name: 'STALLION GT', tagline: 'Long-hood V8 grand tourer', price: 1100, topSpeed: 336, accel: 0.8, handling: 0.6, nitro: 0.76, engine: 'v8' },
  { id: 'brutus', name: 'BRUTUS TRX', tagline: 'Super-SUV with a supercharged V8', price: 1300, topSpeed: 330, accel: 0.86, handling: 0.58, nitro: 0.86, engine: 'v8' },
  { id: 'aero', name: 'AERO EV', tagline: 'Silent electric rocket', price: 1500, topSpeed: 340, accel: 0.95, handling: 0.7, nitro: 0.62, engine: 'electric' },
  { id: 'falcon', name: 'FALCON 300R', tagline: 'Retro racer, modern guts', price: 2100, topSpeed: 356, accel: 0.84, handling: 0.84, nitro: 0.78, engine: 'v12' },
  { id: 'spectre', name: 'NEON SPECTRE', tagline: 'Track-bred wedge', price: 2600, topSpeed: 366, accel: 0.86, handling: 0.88, nitro: 0.82, engine: 'v10' },
  { id: 'titan', name: 'TITAN GTR', tagline: 'Twin-turbo armoured brute', price: 3300, topSpeed: 378, accel: 0.88, handling: 0.74, nitro: 0.9, engine: 'v8' },
  { id: 'phantom', name: 'PHANTOM X', tagline: 'Hypercar. No limits.', price: 4200, topSpeed: 394, accel: 0.93, handling: 0.92, nitro: 1.0, engine: 'v12' },
  { id: 'volt', name: 'VOLT ONE', tagline: 'Electric hyper-saloon', price: 5200, topSpeed: 386, accel: 1.0, handling: 0.86, nitro: 0.8, engine: 'electric' },
  { id: 'zephyr', name: 'ZEPHYR S', tagline: 'V12 land missile', price: 6200, topSpeed: 410, accel: 0.94, handling: 0.9, nitro: 0.92, engine: 'v12' },
  { id: 'apex', name: 'APEX LM', tagline: 'Le Mans prototype for the street', price: 7500, topSpeed: 420, accel: 0.97, handling: 0.98, nitro: 1.0, engine: 'v10' },
  { id: 'nebula', name: 'NEBULA X', tagline: 'Quad-motor electric hypercar', price: 10000, topSpeed: 445, accel: 1.05, handling: 0.95, nitro: 1.0, engine: 'electric' },
  { id: 'omega', name: 'OMEGA W16', tagline: 'Sixteen cylinders. Four turbos. One king.', price: 14000, topSpeed: 470, accel: 1.08, handling: 0.97, nitro: 1.05, engine: 'v12' },
];

export const carById = (id: string): CarSpec => CARS.find((c) => c.id === id) ?? CARS[0];

/** Derived physical parameters used by the simulation. */
export interface CarPhysics {
  vmax: number; // m/s
  accel: number; // m/s^2 at low speed
  grip: number; // lateral response
  latMax: number; // multiplier on lateral speed
  nitroSeconds: number;
  brake: number;
  /** how quickly the car's heading follows the steering (1/s) */
  turnIn: number;
  /** maximum yaw rate (rad/s) */
  yawRateMax: number;
  /** visual tail-out angle when cornering hard at speed (rad) */
  drift: number;
  /** top-speed multiplier while nitro burns */
  nitroTop: number;
  /** extra acceleration while nitro burns (m/s^2) */
  nitroAccel: number;
}

/** Upgrade station parts; each goes from level 0 to UPGRADE_MAX. */
export type UpgradeKind = 'engine' | 'turbo' | 'nitro' | 'boost' | 'handling' | 'aero' | 'weight';
export const UPGRADE_KINDS: readonly UpgradeKind[] = ['engine', 'turbo', 'nitro', 'boost', 'handling', 'aero', 'weight'];
export const UPGRADE_MAX = 6;
export type UpgradeLevels = Record<UpgradeKind, number>;
export const noUpgrades = (): UpgradeLevels => ({ engine: 0, turbo: 0, nitro: 0, boost: 0, handling: 0, aero: 0, weight: 0 });

export interface UpgradeInfo {
  kind: UpgradeKind;
  name: string;
  desc: string;
  /** effect of one level, for the UI */
  per: string;
}

export const UPGRADE_INFO: Record<UpgradeKind, UpgradeInfo> = {
  engine: { kind: 'engine', name: 'ENGINE', desc: 'Forged internals and a freer exhaust', per: '+2.5% top speed' },
  turbo: { kind: 'turbo', name: 'TURBO', desc: 'Bigger turbos and launch control', per: '+5% acceleration' },
  nitro: { kind: 'nitro', name: 'NITRO TANK', desc: 'Larger bottles: nitro lasts longer', per: '+8% nitro time' },
  boost: { kind: 'boost', name: 'BOOSTER', desc: 'Hotter nitro mix: harder kick', per: '+2% nitro speed' },
  handling: { kind: 'handling', name: 'GRIP', desc: 'Semi-slick tyres and stiffer suspension', per: '+3% handling' },
  aero: { kind: 'aero', name: 'AERO KIT', desc: 'Splitter, diffuser and a low-drag body', per: '+1.2% top speed, +1.5% handling' },
  weight: { kind: 'weight', name: 'LIGHTWEIGHT', desc: 'Carbon panels and a stripped interior', per: '+3% acceleration, +1.5% handling' },
};

/** Coin cost of buying the next level (level = current level, 0-based). */
export function upgradeCost(c: CarSpec, level: number): number {
  return Math.round(((90 + c.price * 0.06) * Math.pow(level + 1, 1.3)) / 10) * 10;
}

/** Car stats with upgrades applied (the values the garage displays). */
export function upgradedSpec(c: CarSpec, up: UpgradeLevels = noUpgrades()): CarSpec {
  return {
    ...c,
    topSpeed: Math.round(c.topSpeed * (1 + 0.025 * (up.engine ?? 0)) * (1 + 0.012 * (up.aero ?? 0))),
    accel: Math.min(1.5, c.accel + 0.05 * (up.turbo ?? 0) + 0.03 * (up.weight ?? 0)),
    nitro: Math.min(1.55, c.nitro + 0.08 * (up.nitro ?? 0)),
    handling: Math.min(1.25, c.handling + 0.03 * (up.handling ?? 0) + 0.015 * ((up.aero ?? 0) + (up.weight ?? 0))),
  };
}

/** Performance rating (100..999) from the car's stats; drives the class badge. */
export function performanceIndex(c: CarSpec): number {
  const speed = (c.topSpeed - 260) / 300;
  const pi = 100 + 900 * (0.46 * speed + 0.22 * (c.accel / 1.5) + 0.18 * (c.handling / 1.25) + 0.14 * (c.nitro / 1.55));
  return Math.max(100, Math.min(999, Math.round(pi)));
}

export const CLASSES = [
  { id: 'D', min: 0, color: '#8fd0ff' },
  { id: 'C', min: 360, color: '#5cffb0' },
  { id: 'B', min: 450, color: '#ffe14d' },
  { id: 'A', min: 540, color: '#ff9b2f' },
  { id: 'S', min: 640, color: '#ff3d6e' },
  { id: 'S+', min: 740, color: '#c46bff' },
] as const;

export function carClass(pi: number): (typeof CLASSES)[number] {
  let c: (typeof CLASSES)[number] = CLASSES[0];
  for (const k of CLASSES) if (pi >= k.min) c = k;
  return c;
}

export function carPhysics(spec: CarSpec, up?: UpgradeLevels): CarPhysics {
  const c = up ? upgradedSpec(spec, up) : spec;
  const boost = up ? up.boost : 0;
  return {
    nitroTop: 1.25 + 0.02 * boost,
    nitroAccel: 14 + 1.2 * boost,
    vmax: c.topSpeed / 3.6,
    accel: 9 + 10.5 * c.accel,
    grip: 5.5 + 5 * c.handling,
    latMax: 0.78 + 0.5 * c.handling,
    nitroSeconds: 3 + 4 * c.nitro,
    brake: 22 + 6 * c.handling,
    turnIn: 7 + 6 * c.handling,
    yawRateMax: 1.8 + 1.4 * c.handling,
    drift: 0.05 + 0.06 * (1 - Math.min(1, c.handling)),
  };
}
