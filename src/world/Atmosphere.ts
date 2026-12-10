import { Color, Vector3 } from 'three';

export type AtmosphereId = 'sunset' | 'night' | 'day';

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
};
