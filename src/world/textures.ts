import {
  CanvasTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Texture,
  UnsignedByteType,
} from 'three';
import { Rng } from '../core/math';
import { LANE_WIDTH, LANES, ROAD_HALF } from './Track';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finish(tex: Texture, srgb: boolean, anisotropy: number): Texture {
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  if (srgb) tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Tileable fractal value noise in [0,1]. */
export function fbm(size: number, basePeriod: number, octaves: number, seed: number): Float32Array {
  const rng = new Rng(seed);
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const lattice = new Float32Array(period * period);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rng.next();
    const cell = size / period;
    for (let y = 0; y < size; y++) {
      const fy = y / cell;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const ya = (y0 % period) * period;
      const yb = ((y0 + 1) % period) * period;
      for (let x = 0; x < size; x++) {
        const fx = x / cell;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const xa = x0 % period;
        const xb = (x0 + 1) % period;
        const a = lattice[ya + xa] + (lattice[ya + xb] - lattice[ya + xa]) * sx;
        const b = lattice[yb + xa] + (lattice[yb + xb] - lattice[yb + xa]) * sx;
        out[y * size + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
    period *= 2;
    if (period > size) break;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Single channel tileable noise texture (used for detail, clouds, water sparkle). */
export function noiseTexture(size = 256, basePeriod = 4, octaves = 5, seed = 7): Texture {
  const n = fbm(size, basePeriod, octaves, seed);
  const data = new Uint8Array(size * size);
  for (let i = 0; i < n.length; i++) data[i] = Math.max(0, Math.min(255, Math.round(n[i] * 255)));
  const tex = new DataTexture(data, size, size, RedFormat, UnsignedByteType);
  finish(tex, false, 1);
  return tex;
}

/** RGBA grey detail texture centred around ~0.85 so it can modulate vertex colours. */
export function detailTexture(size = 256, seed = 5): Texture {
  const n = fbm(size, 8, 5, seed);
  const rng = new Rng(seed);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < n.length; i++) {
    const v = Math.round(255 * Math.min(1, 0.68 + n[i] * 0.36 + (rng.next() - 0.5) * 0.08));
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  finish(tex, false, 4);
  return tex;
}

/** Asphalt with 4 lanes of markings. One tile = 12 m along the road. */
export const ROAD_TILE_LENGTH = 12;

export function roadTexture(anisotropy: number): Texture {
  const W = 512;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const width = ROAD_HALF * 2;
  const pxPerM = W / width;
  const pyPerM = H / ROAD_TILE_LENGTH;

  // base asphalt with fine grain
  const img = ctx.createImageData(W, H);
  const rng = new Rng(42);
  const big = fbm(256, 8, 4, 11);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const n = big[((y >> 1) & 255) * 256 + ((x >> 1) & 255)];
      const grain = rng.next();
      let v = 46 + n * 16 + (grain - 0.5) * 22;
      if (grain > 0.985) v += 30; // bright aggregate
      const lat = x / pxPerM - ROAD_HALF; // metres from centre
      // tyre wear: darker, smoother strips around each lane's wheel paths
      for (let l = 0; l < LANES; l++) {
        const cx = (l - (LANES - 1) / 2) * LANE_WIDTH;
        const d1 = Math.abs(lat - (cx - 0.85));
        const d2 = Math.abs(lat - (cx + 0.85));
        const d = Math.min(d1, d2);
        if (d < 0.45) v -= (1 - d / 0.45) * 9;
      }
      // shoulders slightly lighter and rougher
      if (Math.abs(lat) > LANES * LANE_WIDTH * 0.5) v += 6;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v * 1.06;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // a few patches / cracks
  ctx.globalAlpha = 0.18;
  for (let k = 0; k < 7; k++) {
    ctx.fillStyle = rng.chance(0.5) ? '#1b1b1f' : '#3a3a40';
    const x = rng.range(0, W);
    const y = rng.range(0, H);
    ctx.fillRect(x, y, rng.range(20, 70), rng.range(14, 60));
  }
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = '#141416';
  ctx.lineWidth = 1.2;
  for (let k = 0; k < 10; k++) {
    let x = rng.range(0, W);
    let y = rng.range(0, H);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let j = 0; j < 6; j++) {
      x += rng.range(-14, 14);
      y += rng.range(-22, 22);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const line = (latM: number, wM: number, color: string, dashed: boolean): void => {
    ctx.fillStyle = color;
    const x = (latM + ROAD_HALF) * pxPerM - (wM * pxPerM) / 2;
    if (dashed) {
      ctx.fillRect(x, 0, wM * pxPerM, 4 * pyPerM);
    } else {
      ctx.fillRect(x, 0, wM * pxPerM, H);
    }
  };
  const edge = (LANES * LANE_WIDTH) / 2;
  ctx.shadowColor = 'rgba(255,255,255,0.25)';
  ctx.shadowBlur = 2;
  line(-edge + 0.12, 0.16, '#e9e3d0', false);
  line(edge - 0.12, 0.16, '#e9e3d0', false);
  for (let l = 1; l < LANES; l++) {
    line((l - LANES / 2) * LANE_WIDTH, 0.14, '#ece8dc', true);
  }
  ctx.shadowBlur = 0;
  // worn paint: speckle the markings
  const img2 = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < img2.data.length; i += 4) {
    if (img2.data[i] > 150 && rng.next() < 0.18) {
      img2.data[i] *= 0.75;
      img2.data[i + 1] *= 0.75;
      img2.data[i + 2] *= 0.75;
    }
  }
  ctx.putImageData(img2, 0, 0);
  return finish(new CanvasTexture(c), true, anisotropy);
}

export interface FacadeSet {
  map: Texture;
  windows: Texture;
  /** white where there is window glass (drives the interior rooms in the shader) */
  mask: Texture;
  /** metres covered by one texture tile horizontally / vertically */
  tileW: number;
  tileH: number;
}

export const enum FacadeStyle {
  Glass = 0,
  Office = 1,
  Residential = 2,
  Dark = 3,
  Brick = 4,
}

/**
 * Building facade (diffuse + lit-window emissive). One tile is 8 bays x 8 floors,
 * 3 m per bay and 3.5 m per floor.
 */
export function facadeTextures(style: FacadeStyle, anisotropy: number, seed: number): FacadeSet {
  const S = 512;
  const bays = 8;
  const floors = 8;
  const bw = S / bays;
  const fh = S / floors;
  const [c, ctx] = makeCanvas(S, S);
  const [ce, cte] = makeCanvas(S, S);
  const [cm, ctm] = makeCanvas(S, S);
  const rng = new Rng(seed);
  cte.fillStyle = '#000';
  cte.fillRect(0, 0, S, S);
  ctm.fillStyle = '#000';
  ctm.fillRect(0, 0, S, S);
  const glassAt = (x: number, y: number, w: number, h: number, on = true): void => {
    ctm.fillStyle = on ? '#fff' : '#000';
    ctm.fillRect(x, y, w, h);
  };
  const warm = ['#ffcf8a', '#ffd9a0', '#ffc070', '#ffe2b8'];
  const cool = ['#cfe4ff', '#e8f1ff', '#b8d7ff'];
  const neon = ['#ff4fd8', '#33e5ff', '#8a7bff'];
  const litChance = style === FacadeStyle.Glass ? 0.38 : 0.32;

  const litColor = (): string => {
    if (style === FacadeStyle.Dark && rng.chance(0.25)) return rng.pick(neon);
    if (style === FacadeStyle.Glass || style === FacadeStyle.Office) return rng.chance(0.55) ? rng.pick(cool) : rng.pick(warm);
    return rng.pick(warm);
  };

  switch (style) {
    case FacadeStyle.Glass: {
      // blue-green glass with gradient reflection
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#6d8fb0');
      g.addColorStop(0.5, '#3e5f80');
      g.addColorStop(1, '#5a7c9c');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      for (let f = 0; f < floors; f++) {
        for (let b = 0; b < bays * 2; b++) {
          const x = (b * bw) / 2;
          const y = f * fh;
          const shade = rng.range(-14, 14);
          ctx.fillStyle = `rgba(${120 + shade},${150 + shade},${185 + shade},0.35)`;
          ctx.fillRect(x + 2, y + 3, bw / 2 - 3, fh - 8);
          glassAt(x + 2, y + 3, bw / 2 - 3, fh - 9);
          if (rng.chance(litChance)) {
            cte.fillStyle = litColor();
            cte.globalAlpha = rng.range(0.55, 1);
            cte.fillRect(x + 3, y + 5, bw / 2 - 5, fh - 12);
          }
        }
        // spandrel
        ctx.fillStyle = '#2b3d52';
        ctx.fillRect(0, f * fh + fh - 6, S, 6);
      }
      // mullions
      ctx.fillStyle = '#9fb6cc';
      for (let b = 0; b <= bays * 2; b++) ctx.fillRect((b * bw) / 2 - 1, 0, 2, S);
      break;
    }
    case FacadeStyle.Office: {
      ctx.fillStyle = '#d9d2c4';
      ctx.fillRect(0, 0, S, S);
      for (let f = 0; f < floors; f++) {
        const y = f * fh;
        // ribbon window band
        ctx.fillStyle = '#26303b';
        ctx.fillRect(0, y + fh * 0.22, S, fh * 0.52);
        for (let b = 0; b < bays * 2; b++) {
          const x = (b * bw) / 2;
          ctx.fillStyle = 'rgba(160,190,215,0.25)';
          ctx.fillRect(x + 2, y + fh * 0.24, bw / 2 - 4, fh * 0.48);
          glassAt(x + 2, y + fh * 0.24, bw / 2 - 4, fh * 0.48);
          if (rng.chance(litChance)) {
            cte.fillStyle = litColor();
            cte.globalAlpha = rng.range(0.5, 1);
            cte.fillRect(x + 3, y + fh * 0.25, bw / 2 - 6, fh * 0.46);
          }
        }
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(0, y + fh * 0.74, S, 3);
      }
      for (let b = 0; b <= bays * 2; b++) {
        ctx.fillStyle = '#c4bcad';
        ctx.fillRect((b * bw) / 2 - 1, 0, 2, S);
      }
      break;
    }
    case FacadeStyle.Residential: {
      ctx.fillStyle = '#f2ece2';
      ctx.fillRect(0, 0, S, S);
      // plaster noise
      for (let k = 0; k < 900; k++) {
        ctx.fillStyle = `rgba(0,0,0,${rng.range(0.01, 0.05)})`;
        ctx.fillRect(rng.range(0, S), rng.range(0, S), rng.range(2, 9), rng.range(2, 9));
      }
      for (let f = 0; f < floors; f++) {
        for (let b = 0; b < bays; b++) {
          const x = b * bw;
          const y = f * fh;
          const ww = bw * 0.42;
          const wh = fh * 0.55;
          const wx = x + (bw - ww) / 2;
          const wy = y + fh * 0.18;
          ctx.fillStyle = '#8a6f55';
          ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
          ctx.fillStyle = '#2c3440';
          ctx.fillRect(wx, wy, ww, wh);
          glassAt(wx, wy, ww, wh);
          ctx.fillStyle = 'rgba(190,210,230,0.3)';
          ctx.fillRect(wx + 2, wy + 2, ww / 2 - 3, wh - 4);
          // balcony every other bay
          if ((b + f) % 2 === 0) {
            ctx.fillStyle = 'rgba(60,60,60,0.55)';
            ctx.fillRect(x + bw * 0.12, y + fh * 0.72, bw * 0.76, 4);
            ctx.fillRect(x + bw * 0.12, y + fh * 0.72, 3, fh * 0.2);
            ctx.fillRect(x + bw * 0.88 - 3, y + fh * 0.72, 3, fh * 0.2);
          }
          if (rng.chance(litChance + 0.08)) {
            cte.fillStyle = litColor();
            cte.globalAlpha = rng.range(0.6, 1);
            cte.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
          }
        }
      }
      break;
    }
    case FacadeStyle.Dark: {
      ctx.fillStyle = '#3b3f48';
      ctx.fillRect(0, 0, S, S);
      for (let f = 0; f < floors; f++) {
        for (let b = 0; b < bays * 3; b++) {
          const x = (b * bw) / 3;
          const y = f * fh;
          ctx.fillStyle = '#1b1f27';
          ctx.fillRect(x + 4, y + 4, bw / 3 - 8, fh - 10);
          glassAt(x + 5, y + 4, bw / 3 - 9, fh - 10);
          ctx.fillStyle = 'rgba(120,140,170,0.18)';
          ctx.fillRect(x + 5, y + 5, 3, fh - 12);
          if (rng.chance(litChance - 0.05)) {
            cte.fillStyle = litColor();
            cte.globalAlpha = rng.range(0.5, 1);
            cte.fillRect(x + 5, y + 6, bw / 3 - 10, fh - 14);
          }
        }
        ctx.fillStyle = '#4d525d';
        ctx.fillRect(0, f * fh, S, 3);
      }
      break;
    }
    case FacadeStyle.Brick: {
      // warm brick with white-framed sash windows and string courses
      ctx.fillStyle = '#a5523c';
      ctx.fillRect(0, 0, S, S);
      for (let y = 0; y < S; y += 6) {
        const off = (y / 6) % 2 ? 0 : 7;
        for (let x = -off; x < S; x += 14) {
          const v = rng.range(-18, 18);
          ctx.fillStyle = `rgb(${165 + v},${82 + v * 0.6},${60 + v * 0.4})`;
          ctx.fillRect(x + 1, y + 1, 12, 4);
        }
      }
      for (let f = 0; f < floors; f++) {
        const y = f * fh;
        ctx.fillStyle = '#d8cfc0';
        ctx.fillRect(0, y + fh - 5, S, 5);
        for (let b = 0; b < bays; b++) {
          const ww = bw * 0.46;
          const wh = fh * 0.6;
          const wx = b * bw + (bw - ww) / 2;
          const wy = y + fh * 0.16;
          ctx.fillStyle = '#efe9df';
          ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
          ctx.fillStyle = '#28303a';
          ctx.fillRect(wx, wy, ww, wh);
          ctx.fillStyle = '#efe9df';
          ctx.fillRect(wx, wy + wh / 2 - 1.5, ww, 3);
          ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
          glassAt(wx, wy, ww, wh);
          glassAt(wx, wy + wh / 2 - 1.5, ww, 3, false);
          glassAt(wx + ww / 2 - 1.5, wy, 3, wh, false);
          ctx.fillStyle = 'rgba(190,210,235,0.28)';
          ctx.fillRect(wx + 2, wy + 2, ww / 2 - 4, wh / 2 - 4);
          if (rng.chance(litChance + 0.06)) {
            cte.fillStyle = litColor();
            cte.globalAlpha = rng.range(0.6, 1);
            cte.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
          }
        }
      }
      break;
    }
  }
  cte.globalAlpha = 1;
  return {
    map: finish(new CanvasTexture(c), true, anisotropy),
    windows: finish(new CanvasTexture(ce), true, anisotropy),
    mask: finish(new CanvasTexture(cm), false, anisotropy),
    tileW: 24,
    tileH: 28,
  };
}

/** Soft radial gradient (for light pools, blob shadows, glows). */
export function radialTexture(inner: string, outer: string, size = 128, power = 1): Texture {
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  if (power !== 1) g.addColorStop(Math.min(0.95, 0.5 / power), inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Contact shadow under cars: soft dark rounded rectangle. */
export function blobShadowTexture(): Texture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S * 2);
  ctx.filter = 'blur(10px)';
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  const r = 26;
  const x = 22;
  const y = 22;
  const w = S - 44;
  const h = S * 2 - 44;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.fill();
  ctx.filter = 'none';
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Generic RGBA DataTexture helper (used for small lookup textures). */
export function dataTexture(w: number, h: number, fill: (x: number, y: number, out: number[]) => void): Texture {
  const data = new Uint8Array(w * h * 4);
  const px = [0, 0, 0, 255];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      fill(x, y, px);
      const i = (y * w + x) * 4;
      data[i] = px[0];
      data[i + 1] = px[1];
      data[i + 2] = px[2];
      data[i + 3] = px[3];
    }
  const tex = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType);
  tex.needsUpdate = true;
  return tex;
}
