import * as THREE from 'three';

/** Dotted aim line. */
const DOT_RADIUS = 0.42;
const DOT_GAP = 1.8;
const MAX_DOTS = 48;
const MARCH_SPEED = 6; // cm/s
/** Power comes from finger travel on screen, so full power is reachable on any screen. */
const DEAD_PX = 10;
const fullPowerPx = () => THREE.MathUtils.clamp(0.4 * Math.min(innerWidth, innerHeight), 130, 260);
/** Extra room (px) round the shooter that still grabs it. Fingers get more. */
const grabSlop = (e: PointerEvent) => (e.pointerType === 'mouse' ? 12 : 30);
/** Aim line length (cm) at zero and full power. */
const LINE_MIN = 5;
const LINE_MAX = 46;

export interface AimTarget {
  /** Shooter centre (world). */
  pos: THREE.Vector3;
  radius: number;
  /** Shooter is in hand: presses on the chalk circle move it. */
  inHand: boolean;
  /** Radius of the circle a shooter in hand sits on. */
  launchRadius: number;
}

/** Other balls on the ground, for the aim line's first-contact preview. */
export interface Obstacle {
  x: number;
  z: number;
  r: number;
}

export interface AimCallbacks {
  /** The shooter the local player may flick right now, or null. */
  target(): AimTarget | null;
  obstacles(): Obstacle[];
  /** A shooter in hand was moved to this angle on the circle. */
  onPlace(angle: number): void;
  onAim(power: number | null): void;
  /** angle: radians in the XZ plane from +X toward +Z. */
  onShoot(angle: number, power: number): void;
}

/**
 * Press on your goli, drag back, release. Pointer rays are projected onto the
 * ground plane so the direction is right from any camera angle; power comes
 * from how far the finger travelled on screen.
 */
export class Aimer {
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1);
  private drag: { id: number; sx: number; sy: number; fullPx: number; grab: THREE.Vector3 } | null = null;
  private placing: number | null = null;
  private dir = new THREE.Vector3(1, 0, 0);
  private power = 0;

  readonly visuals = new THREE.Group();
  private readonly lineMat = new THREE.MeshBasicMaterial({ color: '#fffbea', transparent: true, opacity: 0.95, depthWrite: false });
  private readonly dots: THREE.InstancedMesh;
  private readonly ghost: THREE.Mesh;
  private readonly push: THREE.Mesh;
  private readonly band: THREE.Mesh;
  private readonly tmp = new THREE.Object3D();
  private line = { from: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0 };

  constructor(
    private readonly el: HTMLElement,
    private readonly camera: THREE.Camera,
    private readonly cb: AimCallbacks,
  ) {
    this.dots = new THREE.InstancedMesh(new THREE.CircleGeometry(DOT_RADIUS, 12).rotateX(-Math.PI / 2), this.lineMat, MAX_DOTS);
    this.dots.count = 0;
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 6;
    this.ghost = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 32).rotateX(-Math.PI / 2), this.lineMat);
    this.ghost.renderOrder = 6;
    // Short arrow from the first marble hit, the way it will be pushed.
    this.push = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.4).translate(0.5, 0, 0).rotateX(-Math.PI / 2), this.lineMat);
    this.push.renderOrder = 6;
    this.band = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 0.3).translate(0.5, 0, 0).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, depthWrite: false }),
    );
    this.band.renderOrder = 5;
    this.visuals.add(this.dots, this.ghost, this.push, this.band);
    this.hide();

    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.cancel);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => e.key === 'Escape' && this.cancel());
  }

  get active() {
    return this.drag !== null || this.placing !== null;
  }

  private setRay(e: PointerEvent) {
    const r = this.el.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
  }

  private groundPoint(e: PointerEvent, y: number): THREE.Vector3 | null {
    this.setRay(e);
    this.plane.constant = -y;
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.plane, p) ? p : null;
  }

  /** On-screen distance (px) from the pointer to the shooter's edge. */
  private screenGap(e: PointerEvent, t: AimTarget) {
    const r = this.el.getBoundingClientRect();
    const toPx = (v: THREE.Vector3) => {
      const p = v.clone().project(this.camera);
      return new THREE.Vector2(((p.x + 1) / 2) * r.width + r.left, ((1 - p.y) / 2) * r.height + r.top);
    };
    const c = toPx(t.pos);
    const edge = toPx(t.pos.clone().add(new THREE.Vector3(t.radius, 0, 0)));
    return Math.hypot(e.clientX - c.x, e.clientY - c.y) - c.distanceTo(edge);
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0 || this.active) return;
    const t = this.cb.target();
    if (!t) return;
    const capture = () => {
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch {
        /* capture is a nicety */
      }
    };
    if (this.screenGap(e, t) <= grabSlop(e)) {
      const roomBelow = this.el.getBoundingClientRect().bottom - e.clientY - 12;
      const fullPx = Math.max(90, Math.min(fullPowerPx(), Math.max(roomBelow, fullPowerPx() * 0.7)));
      this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, fullPx, grab: t.pos.clone() };
      this.power = 0;
      capture();
      this.draw(t);
      e.preventDefault();
      return;
    }
    // A shooter in hand: press near the chalk circle to move it there.
    if (t.inHand) {
      const p = this.groundPoint(e, 0);
      if (p && Math.abs(Math.hypot(p.x, p.z) - t.launchRadius) < 7) {
        this.placing = e.pointerId;
        capture();
        this.cb.onPlace(Math.atan2(p.z, p.x));
        e.preventDefault();
      }
    }
  };

  private move = (e: PointerEvent) => {
    if (this.placing === e.pointerId) {
      const p = this.groundPoint(e, 0);
      if (p && Math.hypot(p.x, p.z) > 4) this.cb.onPlace(Math.atan2(p.z, p.x));
      return;
    }
    if (!this.drag) {
      this.hover(e);
      return;
    }
    if (e.pointerId !== this.drag.id) return;
    const t = this.cb.target();
    if (!t) return this.cancel();
    const p = this.groundPoint(e, t.pos.y);
    if (p) {
      const pull = p.sub(this.drag.grab).setY(0);
      if (pull.lengthSq() > 0.01) this.dir.copy(pull).multiplyScalar(-1).normalize();
    }
    const px = Math.hypot(e.clientX - this.drag.sx, e.clientY - this.drag.sy);
    this.power = px < DEAD_PX ? 0 : Math.min(1, (px - DEAD_PX) / (this.drag.fullPx - DEAD_PX));
    this.draw(t, p);
    this.cb.onAim(this.power);
  };

  private hover(e: PointerEvent) {
    const t = this.cb.target();
    if (!t || e.pointerType !== 'mouse') {
      this.el.style.cursor = '';
      return;
    }
    if (this.screenGap(e, t) <= grabSlop(e)) this.el.style.cursor = 'grab';
    else if (t.inHand) {
      const p = this.groundPoint(e, 0);
      this.el.style.cursor = p && Math.abs(Math.hypot(p.x, p.z) - t.launchRadius) < 7 ? 'ew-resize' : '';
    } else this.el.style.cursor = '';
  }

  private draw(t: AimTarget, finger: THREE.Vector3 | null = null) {
    if (this.power <= 0) {
      this.dots.count = 0;
      this.ghost.visible = this.push.visible = this.band.visible = false;
      return;
    }
    this.showLine(t.pos, this.dir, this.power, t.radius);
    if (finger) {
      // Rubber band from the goli back to the finger.
      const pull = finger.clone().sub(t.pos).setY(0);
      this.band.visible = true;
      this.band.position.set(t.pos.x, 0.06, t.pos.z);
      this.band.rotation.set(0, Math.atan2(-pull.z, pull.x), 0);
      this.band.scale.set(pull.length(), 1, 1);
    }
  }

  /**
   * Lay the dotted line from `from` along `dir`. It is longer with more power
   * and stops at the first ball it would hit, showing where that ball goes.
   */
  private showLine(from: THREE.Vector3, dir: THREE.Vector3, power: number, radius: number) {
    let len = LINE_MIN + power * (LINE_MAX - LINE_MIN);
    let hit: Obstacle | null = null;
    for (const o of this.cb.obstacles()) {
      // Ray vs circle of radius (o.r + radius) around the obstacle.
      const ox = o.x - from.x;
      const oz = o.z - from.z;
      const along = ox * dir.x + oz * dir.z;
      if (along <= 0) continue;
      const perp2 = ox * ox + oz * oz - along * along;
      const R = o.r + radius;
      if (perp2 > R * R) continue;
      const d = along - Math.sqrt(R * R - perp2);
      if (d > 0 && d < len) {
        len = d;
        hit = o;
      }
    }
    this.line.from.set(from.x, 0.07, from.z);
    this.line.dir.copy(dir);
    this.line.len = len;
    this.layoutDots();
    this.ghost.visible = this.push.visible = hit !== null;
    if (hit) {
      const gx = from.x + dir.x * len;
      const gz = from.z + dir.z * len;
      this.ghost.position.set(gx, 0.07, gz);
      this.ghost.scale.setScalar(radius);
      const nx = hit.x - gx;
      const nz = hit.z - gz;
      this.push.position.set(hit.x, 0.07, hit.z);
      this.push.rotation.set(0, Math.atan2(-nz, nx), 0);
      this.push.scale.set(3 + power * 6, 1, 1);
    }
  }

  /** Space the dots along the line, shifted by time so they march forward. */
  private layoutDots() {
    const { from, dir, len } = this.line;
    const offset = ((performance.now() / 1000) * MARCH_SPEED) % DOT_GAP;
    let n = 0;
    for (let d = 1.6 + offset; d < len && n < MAX_DOTS; d += DOT_GAP) {
      const s = Math.min(1, (len - d) / 2 + 0.4);
      this.tmp.position.set(from.x + dir.x * d, from.y, from.z + dir.z * d);
      this.tmp.scale.set(s, 1, s);
      this.tmp.updateMatrix();
      this.dots.setMatrixAt(n++, this.tmp.matrix);
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
  }

  /** Show a bot lining up, `t` 0..1 as its drag builds. */
  showGhostAim(t: AimTarget, angle: number, power: number, progress: number) {
    const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const p = power * Math.min(1, progress);
    if (p <= 0) return;
    this.showLine(t.pos, dir, p, t.radius);
    const pullLen = 2 + p * 9;
    this.band.visible = true;
    this.band.position.set(t.pos.x, 0.06, t.pos.z);
    this.band.rotation.set(0, Math.atan2(dir.z, -dir.x), 0);
    this.band.scale.set(pullLen, 1, 1);
  }

  /** Per-frame animation (marching dots). */
  tick() {
    if (this.dots.count > 0) this.layoutDots();
  }

  clearGhostAim() {
    if (!this.drag) this.hide();
  }

  private up = (e: PointerEvent) => {
    if (this.placing === e.pointerId) {
      this.release(e.pointerId);
      this.placing = null;
      return;
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const power = this.power;
    const angle = Math.atan2(this.dir.z, this.dir.x);
    this.finish();
    if (power > 0) this.cb.onShoot(angle, power);
  };

  /** Drop any drag in progress (Escape, or the turn changed under it). */
  cancel = () => {
    if (this.placing !== null) {
      this.release(this.placing);
      this.placing = null;
    }
    if (this.drag) this.finish();
  };

  private release(id: number) {
    if (this.el.hasPointerCapture(id)) {
      try {
        this.el.releasePointerCapture(id);
      } catch {
        /* already released */
      }
    }
  }

  private finish() {
    if (this.drag) this.release(this.drag.id);
    this.drag = null;
    this.power = 0;
    this.hide();
    this.cb.onAim(null);
  }

  private hide() {
    this.dots.count = 0;
    this.ghost.visible = this.push.visible = this.band.visible = false;
  }
}
