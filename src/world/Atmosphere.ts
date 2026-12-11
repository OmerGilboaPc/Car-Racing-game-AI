import { Color, Vector3 } from 'three';

export type AtmosphereId = 'sunset' | 'night' | 'day' | 'dawn';
export const ATMOSPHERE_IDS: readonly AtmosphereId[] = ['sunset', 'night', 'day', 'dawn'];

export interface AtmospherePreset {
  id: AtmosphereId;
  label: string;
  zenith: Color;
  mid: Color;
  fog: Color;
  sunFog: Color;
  sunFogAmt: number;
  sunDir: Vector3;
  sunColor: Color;
  sunIntensity: number;
  sunDisc: Color;
  sunGlow: number;
  hemiSky: Color;
  hemiGround: Color;
  hemiIntensity: number;
  fogNear: number;
  fogFar: number;
  windowGlow: number;
  lampGlow: number;
  exposure: number;
  cloud: Color;
  cloudLit: Color;
  cloudAmt: number;
  stars: number;
  waterDeep: Color;
  skyline: Color;
  skylineLights: number;
  headlights: boolean;
}

const dir = (az: number, el: number): Vector3 => {
  // az: 0 = straight ahead (-Z), positive towards +X (right). Degrees.
  const a = (az * Math.PI) / 180;
  const e = (el * Math.PI) / 180;
  return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
};

export const ATMOSPHERES: Record<AtmosphereId, AtmospherePreset> = {
  sunset: {
    id: 'sunset',
    label: 'Sunset',
    zenith: new Color('#1d1b4f'),
    mid: new Color('#7a3c86'),
    fog: new Color('#b86a7f'),
    sunFog: new Color('#ffb46e'),
    sunFogAmt: 1,
    sunDir: dir(-32, 4.5),
    sunColor: new Color('#ffb27a'),
    sunIntensity: 2.6,
    sunDisc: new Color('#fff1c4'),
    sunGlow: 1,
    hemiSky: new Color('#8f86e0'),
    hemiGround: new Color('#6a4038'),
    hemiIntensity: 1.25,
    fogNear: 90,
    fogFar: 720,
    windowGlow: 1.0,
    lampGlow: 1.0,
    exposure: 1.0,
    cloud: new Color('#5b3a78'),
    cloudLit: new Color('#ff9f7a'),
    cloudAmt: 0.75,
    stars: 0.15,
    waterDeep: new Color('#1d2a4a'),
    skyline: new Color('#4a2f5c'),
    skylineLights: 0.8,
    headlights: true,
  },
  night: {
    id: 'night',
    label: 'Neon Night',
    zenith: new Color('#03040d'),
    mid: new Color('#0d1236'),
    fog: new Color('#24204a'),
    sunFog: new Color('#4d4790'),
    sunFogAmt: 0.6,
    sunDir: dir(-40, 22),
    sunColor: new Color('#7f8fff'),
    sunIntensity: 0.55,
    sunDisc: new Color('#dfe6ff'),
    sunGlow: 0.25,
    hemiSky: new Color('#3b3f8f'),
    hemiGround: new Color('#2a1c2c'),
    hemiIntensity: 0.9,
    fogNear: 70,
    fogFar: 640,
    windowGlow: 1.7,
    lampGlow: 1.6,
    exposure: 1.15,
    cloud: new Color('#141532'),
    cloudLit: new Color('#3c3a78'),
    cloudAmt: 0.55,
    stars: 1,
    waterDeep: new Color('#070b1c'),
    skyline: new Color('#141436'),
    skylineLights: 1.6,
    headlights: true,
  },
  day: {
    id: 'day',
    label: 'Golden Day',
    zenith: new Color('#2a64c4'),
    mid: new Color('#78acea'),
    fog: new Color('#bcd3ea'),
    sunFog: new Color('#fff0d2'),
    sunFogAmt: 0.8,
    sunDir: dir(-35, 38),
    sunColor: new Color('#fff1dc'),
    sunIntensity: 3.0,
    sunDisc: new Color('#ffffff'),
    sunGlow: 0.6,
    hemiSky: new Color('#b8d4ff'),
    hemiGround: new Color('#8a7a62'),
    hemiIntensity: 1.35,
    fogNear: 120,
    fogFar: 800,
    windowGlow: 0.08,
    lampGlow: 0.0,
    exposure: 0.95,
    cloud: new Color('#c8d6ea'),
    cloudLit: new Color('#ffffff'),
    cloudAmt: 0.65,
    stars: 0,
    waterDeep: new Color('#1d5a8a'),
    skyline: new Color('#8ea6c6'),
    skylineLights: 0,
    headlights: false,
  },
  dawn: {
    id: 'dawn',
    label: 'Blue Dawn',
    zenith: new Color('#1b2f63'),
    mid: new Color('#6f86c0'),
    fog: new Color('#a7a9cf'),
    sunFog: new Color('#ffc6b0'),
    sunFogAmt: 0.85,
    sunDir: dir(28, 6),
    sunColor: new Color('#ffcfb8'),
    sunIntensity: 1.9,
    sunDisc: new Color('#fff3e8'),
    sunGlow: 0.85,
    hemiSky: new Color('#9fb2ee'),
    hemiGround: new Color('#5c5068'),
    hemiIntensity: 1.3,
    fogNear: 70,
    fogFar: 600,
    windowGlow: 0.6,
    lampGlow: 0.55,
    exposure: 1.02,
    cloud: new Color('#55618f'),
    cloudLit: new Color('#ffb9a8'),
    cloudAmt: 0.7,
    stars: 0.05,
    waterDeep: new Color('#1b3157'),
    skyline: new Color('#4f5a86'),
    skylineLights: 0.35,
    headlights: true,
  },
};

/** A rainy version of a preset: overcast sky, flat light, shorter fog, lights on. */
export function rainy(p: AtmospherePreset): AtmospherePreset {
  const grey = new Color('#5a6070');
  const mix = (c: Color, t: number, k = 1): Color => c.clone().lerp(grey.clone().multiplyScalar(k), t);
  const night = p.id === 'night';
  return {
    ...p,
    zenith: mix(p.zenith, 0.6, night ? 0.15 : 0.55),
    mid: mix(p.mid, 0.65, night ? 0.25 : 0.75),
    fog: mix(p.fog, 0.6, night ? 0.3 : 0.85),
    sunFog: mix(p.sunFog, 0.7, 0.8),
    sunFogAmt: p.sunFogAmt * 0.25,
    sunIntensity: p.sunIntensity * 0.35,
    sunDisc: p.sunDisc.clone().multiplyScalar(0.08),
    sunGlow: p.sunGlow * 0.15,
    hemiSky: mix(p.hemiSky, 0.5),
    hemiIntensity: p.hemiIntensity * 0.9,
    fogNear: p.fogNear * 0.45,
    fogFar: p.fogFar * 0.62,
    windowGlow: Math.max(p.windowGlow, 0.7),
    lampGlow: Math.max(p.lampGlow, 0.8),
    exposure: p.exposure * 0.97,
    cloud: mix(p.cloud, 0.7, night ? 0.25 : 0.7),
    cloudLit: mix(p.cloudLit, 0.8, night ? 0.3 : 0.9),
    cloudAmt: 1,
    stars: 0,
    waterDeep: mix(p.waterDeep, 0.4, 0.5),
    skyline: mix(p.skyline, 0.5, night ? 0.25 : 0.7),
    headlights: true,
  };
}
