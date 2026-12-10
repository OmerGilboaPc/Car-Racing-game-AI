import { CanvasTexture, SRGBColorSpace, type Texture } from 'three';

const DISPLAY = '"Orbitron", "Arial Black", sans-serif';
const TEXT = '"Rajdhani", "Arial", sans-serif';

/** Two green highway signs side by side (1024x256). Names are fictional. */
export function gantrySignTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  const sign = (x0: number, title: string, sub: string, arrow: 'up' | 'right'): void => {
    g.fillStyle = '#0f6b3e';
    g.fillRect(x0, 0, 512, 256);
    g.strokeStyle = '#f1f1e8';
    g.lineWidth = 7;
    g.strokeRect(x0 + 10, 10, 492, 236);
    g.fillStyle = '#f4f4ec';
    g.font = `700 64px ${TEXT}`;
    g.textBaseline = 'middle';
    g.fillText(title, x0 + 40, 95);
    g.font = `600 44px ${TEXT}`;
    g.fillText(sub, x0 + 40, 175);
    // arrow
    g.save();
    g.translate(x0 + 440, 128);
    if (arrow === 'right') g.rotate(Math.PI / 4);
    g.beginPath();
    g.moveTo(0, -60);
    g.lineTo(32, -20);
    g.lineTo(11, -20);
    g.lineTo(11, 60);
    g.lineTo(-11, 60);
    g.lineTo(-11, -20);
    g.lineTo(-32, -20);
    g.closePath();
    g.fill();
    g.restore();
  };
  sign(0, 'OCEAN DRIVE', 'Harbor  3 km', 'up');
  sign(512, 'DOWNTOWN', 'Exit 21  Neon Bay', 'right');
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 2x2 atlas of roadside adverts for fictional brands (1024x512). */
export function adAtlasTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  const cell = (q: number): [number, number] => [(q % 2) * 512, q < 2 ? 0 : 256];

  // 0: radio station
  {
    const [x, y] = cell(0);
    const gr = g.createLinearGradient(x, y, x + 512, y + 256);
    gr.addColorStop(0, '#2b0a4f');
    gr.addColorStop(1, '#a3165f');
    g.fillStyle = gr;
    g.fillRect(x, y, 512, 256);
    g.font = `900 70px ${DISPLAY}`;
    g.textBaseline = 'middle';
    g.shadowColor = '#ff4fd8';
    g.shadowBlur = 24;
    g.fillStyle = '#ffe9fb';
    g.fillText('RUSH FM', x + 34, y + 95);
    g.shadowColor = '#33e5ff';
    g.fillStyle = '#c9fbff';
    g.font = `700 54px ${DISPLAY}`;
    g.fillText('101.5', x + 34, y + 180);
    g.shadowBlur = 0;
    g.font = `600 26px ${TEXT}`;
    g.fillStyle = '#ffd1f2';
    g.fillText('THE SOUND OF THE COAST', x + 230, y + 182);
  }
  // 1: soda
  {
    const [x, y] = cell(1);
    const gr = g.createLinearGradient(x, y, x, y + 256);
    gr.addColorStop(0, '#ff8a3c');
    gr.addColorStop(1, '#ff3f6c');
    g.fillStyle = gr;
    g.fillRect(x, y, 512, 256);
    g.fillStyle = '#ffe16b';
    g.beginPath();
    g.arc(x + 400, y + 150, 80, Math.PI, 0);
    g.fill();
    g.fillStyle = '#ff6b4a';
    for (let i = 0; i < 4; i++) g.fillRect(x + 310, y + 110 + i * 14, 180, 6);
    g.fillStyle = '#ffffff';
    g.font = `900 64px ${DISPLAY}`;
    g.textBaseline = 'middle';
    g.fillText('SUNSET', x + 28, y + 85);
    g.fillText('SODA', x + 28, y + 160);
    g.font = `600 26px ${TEXT}`;
    g.fillText('Ice cold. Always.', x + 30, y + 220);
  }
  // 2: hotel
  {
    const [x, y] = cell(2);
    g.fillStyle = '#071a2e';
    g.fillRect(x, y, 512, 256);
    g.strokeStyle = '#33e5ff';
    g.lineWidth = 6;
    g.shadowColor = '#33e5ff';
    g.shadowBlur = 20;
    g.strokeRect(x + 18, y + 18, 476, 220);
    g.fillStyle = '#bff8ff';
    g.font = `800 56px ${DISPLAY}`;
    g.textBaseline = 'middle';
    g.fillText('NEON BAY', x + 50, y + 100);
    g.shadowBlur = 0;
    g.font = `600 34px ${TEXT}`;
    g.fillStyle = '#ffd36b';
    g.fillText('★ ★ ★ ★ ★   HOTEL & MARINA', x + 52, y + 170);
  }
  // 3: tyre brand
  {
    const [x, y] = cell(3);
    g.fillStyle = '#f4f1ea';
    g.fillRect(x, y, 512, 256);
    g.fillStyle = '#111';
    g.fillRect(x, y + 180, 512, 76);
    g.fillStyle = '#e8172c';
    g.beginPath();
    g.moveTo(x + 20, y + 40);
    g.lineTo(x + 150, y + 40);
    g.lineTo(x + 110, y + 150);
    g.lineTo(x - 20, y + 150);
    g.fill();
    g.fillStyle = '#111';
    g.font = `900 58px ${DISPLAY}`;
    g.textBaseline = 'middle';
    g.fillText('VELOX', x + 175, y + 95);
    g.fillStyle = '#fff';
    g.font = `700 30px ${TEXT}`;
    g.fillText('PERFORMANCE TYRES  •  GRIP EVERY CURVE', x + 24, y + 218);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
