import * as THREE from 'three';
import { mulberry32 } from '@goli/sim';

/** Procedural canvas textures. No image assets: everything is drawn here. */

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

function finish(c: HTMLCanvasElement, repeat = 1, color = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Packed, dusty earth: warm ochre with grit, footprints of colour and tiny pebbles. */
export function dirtTexture(): THREE.Texture {
  const S = 512;
  const { c, g } = canvas(S, S);
  const rand = mulberry32(7);
  g.fillStyle = '#a87a4c';
  g.fillRect(0, 0, S, S);
  // Broad blotches.
  for (let k = 0; k < 90; k++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 20 + rand() * 70;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const tone = rand() < 0.5 ? '160,112,70' : '205,160,112';
    grad.addColorStop(0, `rgba(${tone},0.22)`);
    grad.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = grad;
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) g.fillRect(x - r + dx, y - r + dy, r * 2, r * 2);
  }
  // Grit.
  for (let k = 0; k < 14000; k++) {
    const v = rand();
    g.fillStyle = v < 0.5 ? `rgba(90,60,35,${0.15 + rand() * 0.25})` : `rgba(235,200,150,${0.1 + rand() * 0.25})`;
    const s = rand() < 0.95 ? 1 : 2;
    g.fillRect(rand() * S, rand() * S, s, s);
  }
  // Pebbles.
  for (let k = 0; k < 160; k++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 1 + rand() * 3;
    g.fillStyle = `rgba(${120 + rand() * 60},${95 + rand() * 40},${70 + rand() * 30},0.9)`;
    g.beginPath();
    g.ellipse(x, y, r, r * (0.6 + rand() * 0.4), rand() * Math.PI, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,240,210,0.35)';
    g.fillRect(x - r * 0.4, y - r * 0.5, 1, 1);
  }
  return finish(c, 3);
}

/** Rough chalk stroke for the circle: white with gaps and grain, alpha only where chalk is. */
export function chalkTexture(): THREE.Texture {
  const W = 1024;
  const H = 32;
  const { c, g } = canvas(W, H);
  const rand = mulberry32(11);
  for (let k = 0; k < 14000; k++) {
    const x = rand() * W;
    // Denser in the middle of the stroke.
    const y = H / 2 + (rand() + rand() + rand() - 1.5) * H * 0.42;
    const a = 0.45 + rand() * 0.55;
    g.fillStyle = `rgba(250,248,240,${a})`;
    g.fillRect(x, y, 1 + rand() * 3, 1 + rand() * 1.5);
  }
  // A few worn patches.
  g.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 14; k++) {
    g.fillStyle = `rgba(0,0,0,${0.3 + rand() * 0.5})`;
    g.fillRect(rand() * W, 0, 10 + rand() * 40, H);
  }
  const t = finish(c, 1);
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Soft round shadow / glow sprite. */
export function blobTexture(): THREE.Texture {
  const S = 64;
  const { c, g } = canvas(S, S);
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  return finish(c, 1, false);
}

/** Mud for the low bank round the patch. */
export function mudTexture(): THREE.Texture {
  const S = 256;
  const { c, g } = canvas(S, S);
  const rand = mulberry32(23);
  g.fillStyle = '#8a5f3a';
  g.fillRect(0, 0, S, S);
  for (let k = 0; k < 5000; k++) {
    g.fillStyle = rand() < 0.5 ? `rgba(60,38,20,${rand() * 0.35})` : `rgba(190,140,95,${rand() * 0.3})`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  return finish(c, 4);
}
