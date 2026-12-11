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
  { id: 'hornet', name: 'HORNET RS', tagline: 'Featherweight track toy', price: 950, topSpeed: 318, accel: 0.84, handling: 0.94, nitro: 0.64, engine: 'i4turbo' },
  { id: 'stallion', name: 'STALLION GT', tagline: 'Long-hood V8 grand tourer', price: 1100, topSpeed: 336, accel: 0.8, handling: 0.6, nitro: 0.76, engine: 'v8' },
  { id: 'aero', name: 'AERO EV', tagline: 'Silent electric rocket', price: 1500, topSpeed: 340, accel: 0.95, handling: 0.7, nitro: 0.62, engine: 'electric' },
  { id: 'spectre', name: 'NEON SPECTRE', tagline: 'Track-bred wedge', price: 2600, topSpeed: 366, accel: 0.86, handling: 0.88, nitro: 0.82, engine: 'v10' },
  { id: 'titan', name: 'TITAN GTR', tagline: 'Twin-turbo armoured brute', price: 3300, topSpeed: 378, accel: 0.88, handling: 0.74, nitro: 0.9, engine: 'v8' },
  { id: 'phantom', name: 'PHANTOM X', tagline: 'Hypercar. No limits.', price: 4200, topSpeed: 394, accel: 0.93, handling: 0.92, nitro: 1.0, engine: 'v12' },
  { id: 'volt', name: 'VOLT ONE', tagline: 'Electric hyper-saloon', price: 5200, topSpeed: 386, accel: 1.0, handling: 0.86, nitro: 0.8, engine: 'electric' },
  { id: 'zephyr', name: 'ZEPHYR S', tagline: 'V12 land missile', price: 6200, topSpeed: 410, accel: 0.94, handling: 0.9, nitro: 0.92, engine: 'v12' },
  { id: 'apex', name: 'APEX LM', tagline: 'Le Mans prototype for the street', price: 7500, topSpeed: 420, accel: 0.97, handling: 0.98, nitro: 1.0, engine: 'v10' },
  { id: 'nebula', name: 'NEBULA X', tagline: 'Quad-motor electric hypercar', price: 10000, topSpeed: 445, accel: 1.05, handling: 0.95, nitro: 1.0, engine: 'electric' },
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
export type UpgradeKind = 'engine' | 'turbo' | 'nitro' | 'boost' | 'handling';
export const UPGRADE_KINDS: readonly UpgradeKind[] = ['engine', 'turbo', 'nitro', 'boost', 'handling'];
export const UPGRADE_MAX = 5;
export type UpgradeLevels = Record<UpgradeKind, number>;
export const noUpgrades = (): UpgradeLevels => ({ engine: 0, turbo: 0, nitro: 0, boost: 0, handling: 0 });

export interface UpgradeInfo {
  kind: UpgradeKind;
  name: string;
  desc: string;
  /** effect of one level, for the UI */
  per: string;
}

export const UPGRADE_INFO: Record<UpgradeKind, UpgradeInfo> = {
  engine: { kind: 'engine', name: 'ENGINE', desc: 'Forged internals and a freer exhaust', per: '+2% top speed' },
  turbo: { kind: 'turbo', name: 'TURBO', desc: 'Bigger turbos and launch control', per: '+5% acceleration' },
  nitro: { kind: 'nitro', name: 'NITRO TANK', desc: 'Larger bottles: nitro lasts longer', per: '+8% nitro time' },
  boost: { kind: 'boost', name: 'BOOSTER', desc: 'Hotter nitro mix: harder kick', per: '+2% nitro speed' },
  handling: { kind: 'handling', name: 'GRIP', desc: 'Semi-slick tyres and stiffer suspension', per: '+3% handling' },
};

/** Coin cost of buying the next level (level = current level, 0-based). */
export function upgradeCost(c: CarSpec, level: number): number {
  return Math.round(((90 + c.price * 0.06) * Math.pow(level + 1, 1.3)) / 10) * 10;
}

/** Car stats with upgrades applied (the values the garage displays). */
export function upgradedSpec(c: CarSpec, up: UpgradeLevels = noUpgrades()): CarSpec {
  return {
    ...c,
    topSpeed: Math.round(c.topSpeed * (1 + 0.02 * up.engine)),
    accel: Math.min(1.3, c.accel + 0.05 * up.turbo),
    nitro: Math.min(1.4, c.nitro + 0.08 * up.nitro),
    handling: Math.min(1.12, c.handling + 0.03 * up.handling),
  };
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
