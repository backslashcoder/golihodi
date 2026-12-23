import * as THREE from 'three';
import { GROUND, type SurfaceId } from '@goli/sim';
import { Particles } from './particles.ts';

/**
 * How each surface reacts: colours of the cloud and the chunks thrown up, how
 * much of each, extra sparks (hard ground), and how deep the tracks are.
 */
interface Look {
  dust: string[];
  clod: string[];
  /** Multipliers on the default amounts. */
  dustAmt: number;
  clodAmt: number;
  sparks: number;
  /** Track strength (0 = the ground takes no marks) and colour. */
  tracks: number;
  trackColor: string;
}

const LOOKS: Record<SurfaceId, Look> = {
  dust: { dust: ['#d9b98c', '#cfa877', '#e3c9a0'], clod: ['#7a5233', '#6a4529', '#8d6240'], dustAmt: 1, clodAmt: 1, sparks: 1, tracks: 1, trackColor: '#4a2d16' },
  sand: { dust: ['#f1dfb6', '#e8d2a2', '#f6e8c8'], clod: ['#d9b77c', '#cba468', '#e6c992'], dustAmt: 0.6, clodAmt: 2.2, sparks: 0.6, tracks: 1.2, trackColor: '#8a6532' },
  mud: { dust: ['#9a7656', '#86664a'], clod: ['#4a2e18', '#3b2412', '#5a3a20'], dustAmt: 0.25, clodAmt: 2.4, sparks: 0.5, tracks: 1.6, trackColor: '#22140a' },
  stone: { dust: ['#c9c4ba', '#b5afa5'], clod: ['#8c877f', '#6f6a63', '#a29d95'], dustAmt: 0.35, clodAmt: 0.6, sparks: 2.2, tracks: 0, trackColor: '#000' },
  wood: { dust: ['#e2c79c', '#d4b384'], clod: ['#b98b5a'], dustAmt: 0.3, clodAmt: 0, sparks: 1.4, tracks: 0, trackColor: '#000' },
};
const DEFAULT_LOOK = LOOKS.dust;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)]!;

/**
 * Rolling tracks pressed into the dust: a canvas over the play patch that
 * balls draw into as they roll. Cleared each game.
 */
class Tracks {
  readonly mesh: THREE.Mesh;
  private readonly g: CanvasRenderingContext2D;
  private readonly tex: THREE.CanvasTexture;
  private readonly px: number;
  private readonly size: number;
  private dirty = false;
  private lastUpload = 0;

  constructor() {
    const R = 1024;
    this.size = (GROUND.half + 2) * 2;
    this.px = R / this.size;
    const c = document.createElement('canvas');
    c.width = c.height = R;
    this.g = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c);
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.size, this.size).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#4a2d16', alphaMap: this.tex, transparent: true, opacity: 0.75, depthWrite: false, roughness: 1 }),
    );
    this.mesh.position.y = 0.02;
    this.mesh.renderOrder = 1;
    this.mesh.receiveShadow = true;
    this.clear();
  }

  private toPx(x: number, z: number): [number, number] {
    return [(x + this.size / 2) * this.px, (z + this.size / 2) * this.px];
  }

  setColor(c: string) {
    (this.mesh.material as THREE.MeshStandardMaterial).color.set(c);
  }

  clear() {
    this.g.globalCompositeOperation = 'source-over';
    this.g.fillStyle = '#000';
    this.g.fillRect(0, 0, this.g.canvas.width, this.g.canvas.height);
    this.dirty = true;
  }

  /** A rolling ball pressed a line from (x0,z0) to (x1,z1). */
  line(x0: number, z0: number, x1: number, z1: number, width: number, strength: number) {
    const g = this.g;
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = `rgba(255,255,255,${Math.min(0.5, strength)})`;
    g.lineWidth = Math.max(1, width * this.px);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(...this.toPx(x0, z0));
    g.lineTo(...this.toPx(x1, z1));
    g.stroke();
    this.dirty = true;
  }

  /** A scuff: soft blotch where a goli was flicked or something landed hard. */
  scuff(x: number, z: number, radius: number, strength: number) {
    const g = this.g;
    g.globalCompositeOperation = 'lighter';
    const [cx, cy] = this.toPx(x, z);
    const r = radius * this.px;
    for (let k = 0; k < 6; k++) {
      const ox = cx + rnd(-r, r) * 0.4;
      const oy = cy + rnd(-r, r) * 0.4;
      const grad = g.createRadialGradient(ox, oy, 0, ox, oy, r * rnd(0.5, 1));
      grad.addColorStop(0, `rgba(255,255,255,${strength / 3})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(ox - r, oy - r, r * 2, r * 2);
    }
    this.dirty = true;
  }

  /** Upload changes at most ~20 times a second: texture uploads are the cost here. */
  update(now: number) {
    if (this.dirty && now - this.lastUpload > 50) {
      this.tex.needsUpdate = true;
      this.dirty = false;
      this.lastUpload = now;
    }
  }
}

/** Expanding ring on the ground for big impacts. */
class Shockwaves {
  readonly group = new THREE.Group();
  private readonly pool: { mesh: THREE.Mesh; t: number; life: number; scale: number }[] = [];

  constructor() {
    const geo = new THREE.RingGeometry(0.7, 1, 40).rotateX(-Math.PI / 2);
    for (let k = 0; k < 8; k++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#fff3d6', transparent: true, opacity: 0, depthWrite: false }));
      mesh.visible = false;
      mesh.renderOrder = 7;
      this.group.add(mesh);
      this.pool.push({ mesh, t: 1, life: 1, scale: 1 });
    }
  }

  spawn(x: number, z: number, scale: number, color = '#fff3d6') {
    const s = this.pool.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
    s.t = 0;
    s.life = 0.35 + scale * 0.03;
    s.scale = scale;
    s.mesh.position.set(x, 0.06, z);
    (s.mesh.material as THREE.MeshBasicMaterial).color.set(color);
    s.mesh.visible = true;
  }

  update(dt: number) {
    for (const s of this.pool) {
      if (!s.mesh.visible) continue;
      s.t += dt;
      const k = s.t / s.life;
      if (k >= 1) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.scale.setScalar(1 + (1 - (1 - k) ** 3) * s.scale);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
    }
  }
}

/**
 * Every cosmetic reaction to the game: dust, mud, glass glints, tracks in the
 * dirt, shockwaves, camera shake and phone haptics.
 */
export class Effects {
  readonly group = new THREE.Group();
  private readonly dust = new Particles(900, false);
  private readonly glow = new Particles(200, true);
  private readonly tracks = new Tracks();
  private readonly waves = new Shockwaves();
  private shake = 0;
  /** Brief zoom-in "punch" (0..1) on a flick, eased back out. */
  punch = 0;
  private lastBuzz = 0;
  /** Last position each ball drew a track from. */
  private trackFrom = new Map<number, { x: number; z: number }>();
  haptics = true;
  private look: Look = DEFAULT_LOOK;

  /** Match the effects to what the ground is made of. */
  setSurface(id: SurfaceId) {
    this.look = LOOKS[id] ?? DEFAULT_LOOK;
    this.tracks.setColor(this.look.trackColor);
  }

  /** A particle count scaled by the surface ("dust", "clod" or "sparks"). */
  private count(n: number, kind: 'dust' | 'clod' | 'sparks') {
    const m = kind === 'dust' ? this.look.dustAmt : kind === 'clod' ? this.look.clodAmt : this.look.sparks;
    return Math.round(n * m);
  }

  constructor() {
    this.group.add(this.tracks.mesh, this.waves.group, this.dust.points, this.glow.points);
  }

  setViewport(camera: THREE.PerspectiveCamera, heightPx: number) {
    this.dust.setScale(camera, heightPx);
    this.glow.setScale(camera, heightPx);
  }

  reset() {
    this.dust.clear();
    this.punch = 0;
    this.glow.clear();
    this.tracks.clear();
    this.trackFrom.clear();
    this.shake = 0;
  }

  /** A goli flicked from (x,z) toward `angle` at power 0..1. */
  launch(x: number, z: number, angle: number, power: number) {
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    // Dust kicked back and up from under the thumb.
    const n = this.count(18 + power * 40, 'dust');
    for (let k = 0; k < n; k++) {
      const spread = rnd(-1.1, 1.1);
      const back = rnd(15, 60) * (0.5 + power);
      this.dust.emit({
        x: x - dx * 1.2, y: 0.4, z: z - dz * 1.2,
        vx: (-dx + -dz * spread) * back, vy: rnd(8, 45) * (0.4 + power), vz: (-dz + dx * spread) * back,
        life: rnd(0.8, 1.8), size: rnd(2, 3.5), grow: rnd(7, 14) * (0.6 + power), color: pick(this.look.dust), alpha: rnd(0.45, 0.75),
        sprite: 0, gravity: 0.02, drag: 3.2,
      });
    }
    for (let k = 0; k < this.count(6 + power * 22, 'clod'); k++) {
      this.dust.emit({
        x: x - dx, y: 0.5, z: z - dz,
        vx: -dx * rnd(20, 90) + rnd(-40, 40), vy: rnd(60, 170) * (0.5 + power * 0.7), vz: -dz * rnd(20, 90) + rnd(-40, 40),
        life: rnd(0.7, 1.2), size: rnd(0.4, 0.9), grow: 0.5, color: pick(this.look.clod), alpha: 1,
        sprite: 1, gravity: 0.6, drag: 0.8, bounce: true, spin: rnd(-8, 8),
      });
    }
    if (this.look.tracks > 0) this.tracks.scuff(x - dx * 0.8, z - dz * 0.8, 2.2 + power * 1.8, (0.8 + power * 0.6) * this.look.tracks);
    // Hard ground: grit skitters and sparks off it.
    for (let k = 0; k < this.count(power * 6, 'sparks') - Math.round(power * 6); k++) {
      const a = rnd(0, Math.PI * 2);
      this.glow.emit({
        x, y: 0.3, z, vx: Math.cos(a) * rnd(30, 80), vy: rnd(10, 50), vz: Math.sin(a) * rnd(30, 80),
        life: rnd(0.15, 0.3), size: rnd(0.4, 0.8), grow: 0.1, color: '#fff3d0', alpha: 0.9, sprite: 2, gravity: 0.4, drag: 2.5,
      });
    }
    this.waves.spawn(x, z, 2 + power * 4, '#f3dcb4');
    this.kick(0.25 + power * 0.5);
    this.punch = Math.min(1, this.punch + 0.4 + power * 0.6);
    this.buzz(8 + power * 18);
  }

  /** Called every frame for each ball on the ground. */
  roll(i: number, x: number, z: number, speed: number, radius: number, inPit: boolean) {
    const from = this.trackFrom.get(i);
    if (inPit) {
      this.trackFrom.delete(i);
      return;
    }
    if (speed > 3 && from) {
      const moved = Math.hypot(x - from.x, z - from.z);
      if (moved > 0.15) {
        if (this.look.tracks > 0) this.tracks.line(from.x, from.z, x, z, radius * 0.75, (0.16 + Math.min(0.2, speed / 900)) * this.look.tracks);
        this.trackFrom.set(i, { x, z });
      }
    } else this.trackFrom.set(i, { x, z });
    // Dust trail: thicker the faster it rolls.
    const puffs = speed > 25 ? Math.min(2, speed / 110) * this.look.dustAmt : 0;
    for (let k = 0; k < Math.floor(puffs + Math.random()); k++) {
      this.dust.emit({
        x: x + rnd(-0.5, 0.5), y: 0.3, z: z + rnd(-0.5, 0.5),
        vx: rnd(-10, 10), vy: rnd(5, 20), vz: rnd(-10, 10),
        life: rnd(0.7, 1.4), size: radius * 1.2, grow: radius * rnd(3.5, 6), color: pick(this.look.dust), alpha: rnd(0.25, 0.42),
        sprite: 0, gravity: 0, drag: 2.5,
      });
    }
  }

  /** Glass on glass at (x,y,z). */
  hit(x: number, y: number, z: number, speed: number) {
    if (speed < 8) return;
    const s = Math.min(1, speed / 220);
    this.glow.emit({
      x, y: y + 0.3, z, vx: 0, vy: 0, vz: 0,
      life: 0.18 + s * 0.15, size: 3 + s * 8, grow: 0.5, color: '#fff6dc', alpha: 0.7 + s * 0.3, sprite: 2, gravity: 0, drag: 0,
      spin: rnd(-3, 3),
    });
    for (let k = 0; k < this.count(s * 10, 'sparks'); k++) {
      const a = rnd(0, Math.PI * 2);
      const v = rnd(20, 90) * s;
      this.glow.emit({
        x, y: y + 0.2, z, vx: Math.cos(a) * v, vy: rnd(10, 60) * s, vz: Math.sin(a) * v,
        life: rnd(0.15, 0.35), size: rnd(0.4, 0.8), grow: 0.1, color: '#fffbe8', alpha: 0.9, sprite: 2, gravity: 0.3, drag: 3,
      });
    }
    for (let k = 0; k < this.count(5 + s * 14, 'dust'); k++) {
      this.dust.emit({
        x: x + rnd(-1, 1), y: 0.3, z: z + rnd(-1, 1),
        vx: rnd(-40, 40) * s, vy: rnd(8, 45) * s, vz: rnd(-40, 40) * s,
        life: rnd(0.6, 1.3), size: 1.6, grow: rnd(5, 10), color: pick(this.look.dust), alpha: 0.42, sprite: 0, gravity: 0, drag: 3,
      });
    }
    if (speed > 70) this.waves.spawn(x, z, 3 + s * 7);
    this.kick(s * 0.5);
    this.buzz(4 + s * 16);
  }

  /** A ball thumped into the mud bank at (x,z), coming in at `speed`. */
  bank(x: number, z: number, speed: number) {
    if (speed < 15) return;
    const s = Math.min(1, speed / 200);
    // The bank faces inward; spray back toward the middle and up.
    const ix = Math.abs(x) > Math.abs(z) ? -Math.sign(x) : 0;
    const iz = Math.abs(x) > Math.abs(z) ? 0 : -Math.sign(z);
    for (let k = 0; k < this.count(8 + s * 26, 'dust'); k++) {
      this.dust.emit({
        x: x - ix, y: rnd(0.5, 2.5), z: z - iz,
        vx: ix * rnd(10, 50) * s + rnd(-25, 25) * s, vy: rnd(15, 60) * s, vz: iz * rnd(10, 50) * s + rnd(-25, 25) * s,
        life: rnd(0.9, 1.8), size: 2.5, grow: rnd(8, 16) * (0.5 + s), color: pick(this.look.dust), alpha: rnd(0.4, 0.65), sprite: 0, gravity: 0.03, drag: 2.6,
      });
    }
    for (let k = 0; k < this.count(4 + s * 24, 'clod'); k++) {
      this.dust.emit({
        x, y: rnd(1, 3), z,
        vx: ix * rnd(20, 80) * s + rnd(-30, 30), vy: rnd(50, 140) * s, vz: iz * rnd(20, 80) * s + rnd(-30, 30),
        life: rnd(0.8, 1.3), size: rnd(0.5, 1.1), grow: 0.6, color: pick(this.look.clod), alpha: 1, sprite: 1, gravity: 0.7, drag: 0.6, bounce: true,
        spin: rnd(-10, 10),
      });
    }
    this.kick(s * 0.6);
    this.buzz(6 + s * 20);
  }

  /** A marble dropped into the pit at (x,z). */
  drop(x: number, z: number) {
    for (let k = 0; k < this.count(18, 'dust'); k++) {
      const a = rnd(0, Math.PI * 2);
      this.dust.emit({
        x: x + Math.cos(a) * 2, y: 0.2, z: z + Math.sin(a) * 2,
        vx: Math.cos(a) * rnd(10, 35), vy: rnd(15, 50), vz: Math.sin(a) * rnd(10, 35),
        life: rnd(0.9, 1.6), size: 2.2, grow: rnd(8, 13), color: pick(this.look.dust), alpha: 0.5, sprite: 0, gravity: 0.02, drag: 2.8,
      });
    }
    for (let k = 0; k < this.count(8, 'clod'); k++) {
      this.dust.emit({
        x, y: 0.5, z, vx: rnd(-30, 30), vy: rnd(60, 120), vz: rnd(-30, 30),
        life: rnd(0.5, 0.9), size: rnd(0.25, 0.5), grow: 0.3, color: pick(this.look.clod), alpha: 1, sprite: 1, gravity: 0.7, drag: 0.5, bounce: true,
      });
    }
    this.waves.spawn(x, z, 5, '#ffe9b8');
    this.kick(0.4);
    this.buzz(25);
  }

  /** A ball rolled across a chalk line: a puff of chalk. */
  chalk(x: number, z: number, speed: number) {
    if (speed < 25) return;
    const s = Math.min(1, speed / 200);
    for (let k = 0; k < Math.round(6 + s * 16); k++) {
      this.dust.emit({
        x: x + rnd(-0.6, 0.6), y: 0.3, z: z + rnd(-0.6, 0.6),
        vx: rnd(-15, 15) * s, vy: rnd(5, 30) * s, vz: rnd(-15, 15) * s,
        life: rnd(0.8, 1.5), size: rnd(1.2, 2.2), grow: rnd(4, 8), color: '#fffdf6', alpha: rnd(0.55, 0.85), sprite: k % 2 ? 0 : 3,
        gravity: 0.01, drag: 3, spin: rnd(-2, 2),
      });
    }
  }

  /** Celebration sparkle where a marble was won. */
  sparkle(x: number, y: number, z: number, color = '#fff2b0') {
    for (let k = 0; k < 14; k++) {
      const a = rnd(0, Math.PI * 2);
      const v = rnd(15, 45);
      this.glow.emit({
        x, y: y + 0.5, z, vx: Math.cos(a) * v, vy: rnd(20, 70), vz: Math.sin(a) * v,
        life: rnd(0.4, 0.8), size: rnd(0.8, 1.8), grow: 0.2, color, alpha: 1, sprite: 2, gravity: 0.15, drag: 2.2, spin: rnd(-6, 6),
      });
    }
  }

  /** Add camera shake (0..1 scale). */
  kick(amount: number) {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  /** Short phone vibration, throttled. */
  buzz(ms: number) {
    const now = performance.now();
    if (!this.haptics || now - this.lastBuzz < 60 || !('vibrate' in navigator)) return;
    // Browsers refuse (and log an error) until the page has had a real tap.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    this.lastBuzz = now;
    try {
      navigator.vibrate(Math.round(ms));
    } catch {
      /* not allowed before a user gesture; harmless */
    }
  }

  /** Camera offset (cm) for this frame's shake. */
  shakeOffset(out: THREE.Vector3) {
    const s = this.shake * this.shake * 0.9;
    return out.set(rnd(-s, s), rnd(-s, s) * 0.5, rnd(-s, s));
  }

  update(dt: number, now: number) {
    this.dust.update(dt);
    this.glow.update(dt);
    this.waves.update(dt);
    this.tracks.update(now);
    this.shake = Math.max(0, this.shake - dt * 2.8);
    this.punch = Math.max(0, this.punch - dt * 3.5);
  }
}
