import type { BoosterId } from '../game/boosters';
import type { UpgradeKind } from '../game/cars';

/** 24x24 SVG path data for upgrade parts and boosters. */
export const PART_ICONS: Record<UpgradeKind, string> = {
  engine: 'M7 4h6v2h-2v2h4l2 2h2V8h2v8h-2v-2h-2l-2 3H9l-2-3H5v3H3V9h2v3h2V8h2V6H7z',
  turbo: 'M12 2a10 10 0 1 0 10 10h-3a7 7 0 1 1-7-7zm0 6a4 4 0 1 0 4 4h-3a1 1 0 1 1-1-1z',
  nitro: 'M10 2h4v3h-1v2a4 4 0 0 1 3 3.9V20a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-9.1A4 4 0 0 1 11 7V5h-1zm0 10v6h4v-6z',
  boost: 'M13 2 4 14h7l-1 8 9-12h-7z',
  handling: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12zm0 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  aero: 'M2 15c4-6 10-8 20-8v3c-6 0-10 1-13 4h13v3H2z',
  weight: 'M7 6a5 5 0 0 1 10 0h3l2 15H2L4 6zm3 0h4a2 2 0 0 0-4 0zm-1 6v6h2v-2l2 2h2.5l-3-3 3-3H13l-2 2v-2z',
};

export const BOOSTER_ICONS: Record<BoosterId, string> = {
  launch: 'M12 2c3 2 5 6 5 10l2 3v4l-3-2H8l-3 2v-4l2-3c0-4 2-8 5-10zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-2 11h4l-2 3z',
  tank: PART_ICONS.nitro,
  shield: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5zm-1 13-4-4 1.4-1.4L11 12.2l4.6-4.6L17 9z',
  overdrive: 'M12 4a10 10 0 0 0-10 10c0 2 .6 3.9 1.6 5.4l1.7-1A8 8 0 1 1 20 14a8 8 0 0 1-1.3 4.4l1.7 1A10 10 0 0 0 12 4zm6.5 3.5-7 6a1.6 1.6 0 1 0 2.1 2.1z',
  xp: 'M12 2l2.9 6.2 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.2 1.3-6.6-4.9-4.6 6.6-.8z',
  coins: 'M12 3C7 3 3 4.8 3 7v10c0 2.2 4 4 9 4s9-1.8 9-4V7c0-2.2-4-4-9-4zm0 2c4.4 0 7 1.4 7 2s-2.6 2-7 2-7-1.4-7-2 2.6-2 7-2zm-7 6.3c1.7.9 4.2 1.4 7 1.4s5.3-.5 7-1.4V13c0 .6-2.6 2-7 2s-7-1.4-7-2z',
};

export function svgIcon(path: string): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', path);
  svg.appendChild(p);
  return svg;
}
