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

/**
 * Normal map from a canvas's brightness (bright = raised), with Sobel slopes.
 * Wraps at the edges so tiled textures stay seamless.
 */
function normalMap(src: HTMLCanvasElement, strength: number, repeat: number): THREE.Texture {
  const W = src.width;
  const H = src.height;
  const data = src.getContext('2d')!.getImageData(0, 0, W, H).data;
  const h = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) h[i] = (data[i * 4]! * 0.3 + data[i * 4 + 1]! * 0.59 + data[i * 4 + 2]! * 0.11) / 255;
  const at = (x: number, y: number) => h[((y + H) % H) * W + ((x + W) % W)]!;
  const { c, g } = canvas(W, H);
  const out = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) * strength;
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * W + x) * 4;
      out.data[o] = ((-dx / len) * 0.5 + 0.5) * 255;
      out.data[o + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      out.data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return finish(c, repeat, false);
}

/** Packed, dusty earth: colour map plus a matching normal map for grit and pebbles. */
export function dirtMaps(repeat = 3): { map: THREE.Texture; normal: THREE.Texture } {
  const c = dirtCanvas();
  return { map: finish(c, repeat), normal: normalMap(c, 2.2, repeat) };
}

/** Packed, dusty earth: warm ochre with grit, footprints of colour and tiny pebbles. */
export function dirtTexture(): THREE.Texture {
  return finish(dirtCanvas(), 3);
}

function dirtCanvas(): HTMLCanvasElement {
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
    const tone = rand() < 0.5 ? '160,112,70' : '205,160,112';
    // Draw a copy on each side so the tile wraps seamlessly.
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        const grad = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        grad.addColorStop(0, `rgba(${tone},0.22)`);
        grad.addColorStop(1, `rgba(${tone},0)`);
        g.fillStyle = grad;
        g.fillRect(x - r + dx, y - r + dy, r * 2, r * 2);
      }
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
  // Fine cracks in the dry crust.
  for (let k = 0; k < 26; k++) {
    let x = rand() * S;
    let y = rand() * S;
    let a = rand() * Math.PI * 2;
    g.strokeStyle = `rgba(70,45,25,${0.18 + rand() * 0.2})`;
    g.lineWidth = 0.6 + rand() * 0.8;
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 8; s++) {
      a += (rand() - 0.5) * 1.2;
      x += Math.cos(a) * (4 + rand() * 8);
      y += Math.sin(a) * (4 + rand() * 8);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  return c;
}

/** Fine sand: pale gold grains with soft wind ripples. */
function sandCanvas(): HTMLCanvasElement {
  const S = 512;
  const { c, g } = canvas(S, S);
  const rand = mulberry32(13);
  g.fillStyle = '#d6b984';
  g.fillRect(0, 0, S, S);
  // Ripples: wavy bands, lit on one side. Periods divide S so the tile wraps.
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x += 2) {
      // Two ripple trains at slight angles break up the corrugated look.
      const w =
        0.65 * Math.sin((y / S) * Math.PI * 2 * 11 + Math.sin((x / S) * Math.PI * 2 * 3) * 2.2) +
        0.35 * Math.sin(((y + x * 0.25) / S) * Math.PI * 2 * 17 + Math.sin((x / S) * Math.PI * 2 * 2) * 1.5);
      if (w > 0.6) {
        g.fillStyle = `rgba(250,228,180,${(w - 0.6) * 0.4})`;
        g.fillRect(x, y, 2, 1);
      } else if (w < -0.72) {
        g.fillStyle = `rgba(150,110,60,${(-w - 0.72) * 0.35})`;
        g.fillRect(x, y, 2, 1);
      }
    }
  }
  for (let k = 0; k < 26000; k++) {
    const v = rand();
    g.fillStyle = v < 0.45 ? `rgba(160,120,70,${0.15 + rand() * 0.3})` : v < 0.9 ? `rgba(255,240,205,${0.15 + rand() * 0.35})` : `rgba(120,100,90,${0.3 + rand() * 0.3})`;
    g.fillRect(rand() * S, rand() * S, 1, 1);
  }
  return c;
}

/** Damp mud: dark, clumpy, with glossy wet patches and puddle stains. */
function mudCanvas(): HTMLCanvasElement {
  const S = 512;
  const { c, g } = canvas(S, S);
  const rand = mulberry32(17);
  g.fillStyle = '#6a4529';
  g.fillRect(0, 0, S, S);
  const blot = (x: number, y: number, r: number, color: string) => {
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        const grad = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        grad.addColorStop(0, color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
  };
  for (let k = 0; k < 60; k++) blot(rand() * S, rand() * S, 20 + rand() * 60, 'rgba(40,24,12,0.35)');
  for (let k = 0; k < 40; k++) blot(rand() * S, rand() * S, 10 + rand() * 35, 'rgba(150,110,75,0.22)');
  // Clumps: little lit lumps.
  for (let k = 0; k < 700; k++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 1 + rand() * 3.5;
    g.fillStyle = `rgba(${55 + rand() * 30},${35 + rand() * 20},${20 + rand() * 10},0.8)`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(190,150,110,0.35)';
    g.fillRect(x - r * 0.5, y - r * 0.6, r * 0.7, 1);
  }
  for (let k = 0; k < 9000; k++) {
    g.fillStyle = rand() < 0.5 ? `rgba(30,18,8,${rand() * 0.3})` : `rgba(160,120,85,${rand() * 0.2})`;
    g.fillRect(rand() * S, rand() * S, 1, 1);
  }
  return c;
}

/** Stone flags: irregular slabs in warm greys, with deep mortar joints and chips. */
function stoneCanvas(): HTMLCanvasElement {
  const S = 512;
  const { c, g } = canvas(S, S);
  const rand = mulberry32(19);
  g.fillStyle = '#4a443d'; // mortar
  g.fillRect(0, 0, S, S);
  const rows = 4;
  const rowH = S / rows;
  for (let r = 0; r < rows; r++) {
    let x = r % 2 ? -rowH * 0.5 : 0;
    while (x < S) {
      const w = rowH * (0.8 + rand() * 0.9);
      const tone = 120 + rand() * 50;
      const warm = rand() * 14;
      const gap = 3;
      const draw = (ox: number) => {
        g.fillStyle = `rgb(${tone + warm},${tone + warm * 0.6},${tone - 4})`;
        g.beginPath();
        g.roundRect(x + gap + ox, r * rowH + gap, Math.min(w, S + rowH) - gap * 2, rowH - gap * 2, 6);
        g.fill();
      };
      draw(0);
      if (x + w > S) draw(-S);
      x += w;
    }
  }
  // Wear and speckle on the slabs (mortar stays dark).
  for (let k = 0; k < 18000; k++) {
    const v = rand();
    g.fillStyle = v < 0.5 ? `rgba(60,55,50,${rand() * 0.25})` : `rgba(230,225,215,${rand() * 0.22})`;
    g.fillRect(rand() * S, rand() * S, 1 + (rand() < 0.1 ? 1 : 0), 1);
  }
  // Lichen and stains.
  for (let k = 0; k < 40; k++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 3 + rand() * 10;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, rand() < 0.5 ? 'rgba(150,150,90,0.35)' : 'rgba(70,60,50,0.3)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return c;
}

/** Wooden floor: planks of varied tone with wavy grain, dark seams and nails. */
function woodCanvas(): HTMLCanvasElement {
  const S = 512;
  const { c, g } = canvas(S, S);
  const rand = mulberry32(29);
  const planks = 8;
  const h = S / planks;
  for (let p = 0; p < planks; p++) {
    const base = [150 + rand() * 40, 98 + rand() * 30, 55 + rand() * 20];
    g.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
    g.fillRect(0, p * h, S, h);
    // Grain: long wavy lines along the plank. Periods divide S so it wraps.
    for (let k = 0; k < 26; k++) {
      const y0 = p * h + rand() * h;
      const amp = 1 + rand() * 3;
      const freq = (1 + Math.floor(rand() * 3)) * Math.PI * 2;
      const ph = rand() * 6;
      g.strokeStyle = rand() < 0.6 ? `rgba(80,45,20,${0.15 + rand() * 0.25})` : `rgba(230,180,120,${0.1 + rand() * 0.2})`;
      g.lineWidth = 0.5 + rand() * 1.2;
      g.beginPath();
      for (let x = 0; x <= S; x += 8) {
        const y = y0 + Math.sin((x / S) * freq + ph) * amp;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    // A knot or two.
    if (rand() < 0.6) {
      const kx = rand() * S;
      const ky = p * h + h * (0.3 + rand() * 0.4);
      for (let r = 7; r > 0; r -= 1.5) {
        g.strokeStyle = `rgba(70,35,15,${0.3})`;
        g.beginPath();
        g.ellipse(kx, ky, r * 2.2, r, 0, 0, Math.PI * 2);
        g.stroke();
      }
    }
    // Seam and nails.
    g.fillStyle = 'rgba(40,22,10,0.85)';
    g.fillRect(0, p * h, S, 2);
    for (const nx of [S * 0.25, S * 0.75]) {
      g.fillStyle = 'rgba(50,45,40,0.9)';
      g.beginPath();
      g.arc(nx + (p % 2) * 40, p * h + 6, 1.8, 0, Math.PI * 2);
      g.arc(nx + (p % 2) * 40, p * h + h - 6, 1.8, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Scuffs from feet.
  for (let k = 0; k < 6000; k++) {
    g.fillStyle = `rgba(255,230,190,${rand() * 0.08})`;
    g.fillRect(rand() * S, rand() * S, 2 + rand() * 5, 1);
  }
  return c;
}

export type SurfaceLook = 'dust' | 'sand' | 'mud' | 'stone' | 'wood';

/** Colour and normal maps for a ground surface, plus how rough it looks. */
export function groundMaps(id: SurfaceLook): { map: THREE.Texture; normal: THREE.Texture; roughness: number; normalScale: number } {
  switch (id) {
    case 'sand': {
      const c = sandCanvas();
      return { map: finish(c, 4), normal: normalMap(c, 1.6, 4), roughness: 1, normalScale: 0.8 };
    }
    case 'mud': {
      const c = mudCanvas();
      return { map: finish(c, 3), normal: normalMap(c, 3, 3), roughness: 0.55, normalScale: 1.1 };
    }
    case 'stone': {
      const c = stoneCanvas();
      return { map: finish(c, 2), normal: normalMap(c, 4, 2), roughness: 0.85, normalScale: 1.4 };
    }
    case 'wood': {
      const c = woodCanvas();
      return { map: finish(c, 2), normal: normalMap(c, 1.8, 2), roughness: 0.6, normalScale: 0.7 };
    }
    default: {
      const c = dirtCanvas();
      return { map: finish(c, 3), normal: normalMap(c, 2.2, 3), roughness: 0.97, normalScale: 0.9 };
    }
  }
}

/** Mud for the bank: colour plus a lumpy normal map. */
export function mudMaps(): { map: THREE.Texture; normal: THREE.Texture } {
  const S = 256;
  const { c, g } = canvas(S, S);
  const rand = mulberry32(31);
  g.fillStyle = '#8f6440';
  g.fillRect(0, 0, S, S);
  for (let k = 0; k < 220; k++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 4 + rand() * 16;
    const light = rand() < 0.5;
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        const grad = g.createRadialGradient(x + dx - r * 0.3, y + dy - r * 0.3, 0, x + dx, y + dy, r);
        grad.addColorStop(0, light ? 'rgba(200,150,100,0.35)' : 'rgba(70,45,25,0.3)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(x - r + dx, y - r + dy, r * 2, r * 2);
      }
  }
  for (let k = 0; k < 4000; k++) {
    g.fillStyle = rand() < 0.5 ? `rgba(55,35,18,${rand() * 0.35})` : `rgba(210,165,115,${rand() * 0.3})`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  return { map: finish(c, 1), normal: normalMap(c, 3, 1) };
}

/**
 * Tree canopy for dappled shade: opaque leaf clusters with sun gaps. Only its
 * alpha matters: the canopy is never drawn, it only casts shadows.
 */
export function canopyTexture(): THREE.Texture {
  const S = 512;
  const { c, g } = canvas(S, S);
  const rand = mulberry32(57);
  g.clearRect(0, 0, S, S);
  // Dense foliage that thins toward the edge of the crown, so the shade has
  // a soft, broken border and small sun flecks inside.
  for (let k = 0; k < 9000; k++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * S * 0.5;
    const edge = d / (S * 0.5);
    if (rand() < edge * edge * 1.2) continue;
    const x = S / 2 + Math.cos(a) * d;
    const y = S / 2 + Math.sin(a) * d;
    g.save();
    g.translate(x, y);
    g.rotate(rand() * Math.PI);
    g.fillStyle = '#fff';
    g.beginPath();
    g.ellipse(0, 0, 2.5 + rand() * 3, 1.2 + rand() * 1.6, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  // Punch sun gaps through the middle.
  g.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 160; k++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 2 + rand() * 7;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  return finish(c, 1, false);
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
