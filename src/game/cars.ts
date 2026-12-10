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
  { id: 'vortex', name: 'VORTEX GT', tagline: 'Balanced grand tourer', price: 0, topSpeed: 250, accel: 0.55, handling: 0.6, nitro: 0.5, engine: 'v6' },
  { id: 'kaze', name: 'KAZE R', tagline: 'Turbo street weapon', price: 350, topSpeed: 262, accel: 0.66, handling: 0.82, nitro: 0.6, engine: 'i4turbo' },
  { id: 'thunder', name: 'THUNDER V8', tagline: 'Old-school muscle', price: 800, topSpeed: 284, accel: 0.78, handling: 0.48, nitro: 0.72, engine: 'v8' },
  { id: 'aero', name: 'AERO EV', tagline: 'Silent electric rocket', price: 1500, topSpeed: 296, accel: 0.95, handling: 0.7, nitro: 0.62, engine: 'electric' },
  { id: 'spectre', name: 'NEON SPECTRE', tagline: 'Track-bred wedge', price: 2600, topSpeed: 318, accel: 0.86, handling: 0.88, nitro: 0.82, engine: 'v10' },
  { id: 'phantom', name: 'PHANTOM X', tagline: 'Hypercar. No limits.', price: 4200, topSpeed: 342, accel: 0.93, handling: 0.92, nitro: 1.0, engine: 'v12' },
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
}

export function carPhysics(c: CarSpec): CarPhysics {
  return {
    vmax: c.topSpeed / 3.6,
    accel: 7.5 + 9 * c.accel,
    grip: 5.5 + 5 * c.handling,
    latMax: 0.78 + 0.5 * c.handling,
    nitroSeconds: 3 + 4 * c.nitro,
    brake: 22 + 6 * c.handling,
    turnIn: 7 + 6 * c.handling,
    yawRateMax: 1.8 + 1.4 * c.handling,
    drift: 0.05 + 0.06 * (1 - c.handling),
  };
}
