import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import {
  ANGLE_LIMIT,
  DT,
  GRAVITY,
  GROUND,
  HOLE,
  MARBLE,
  MAX_SHOT_STEPS,
  RING,
  SETTLE_ANG,
  SETTLE_LIN,
  SETTLE_STEPS,
  SHOOTER,
  SHOT,
  launchRadius,
  surfaceOf,
  type Surface,
  type SurfaceId,
  type Variant,
} from './constants.ts';
import { Fnv1a } from './hash.ts';
import { mulberry32 } from './random.ts';

let ready: Promise<void> | null = null;

/** Loads the physics WASM once. Await before creating a GroundSim. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

/**
 * Where a ball is:
 * - ground: in play on the patch.
 * - gone: a marble that was won (knocked out of the ring or into the pit).
 * - hand: a shooter that is off the ground, waiting to be placed on the chalk circle.
 */
export type BallStatus = 'ground' | 'gone' | 'hand';

export interface BallState {
  pos: Vec3;
  rot: Quat;
  status: BallStatus;
}

/**
 * One flick. All integers so the input is exact on every machine.
 * - angle: direction of travel in milliradians, in the XZ plane from +X toward +Z.
 * - power: 1..1000.
 * - place: for a shooter in hand, where on the chalk circle to put it down
 *   (milliradians, same convention as angle). -1 shoots from where it lies.
 */
export interface ShotInput {
  angle: number;
  power: number;
  place: number;
}

export interface Setup {
  variant: Variant;
  /** What the ground is made of (default dust). */
  surface?: SurfaceId;
  /** 2-4 players, each with one shooter. */
  players: number;
  /** Varies the starting layout. Any 32-bit integer. */
  seed: number;
}

/** A settled ground, serialised. Transferable to a Web Worker. */
export interface GroundSnapshot {
  setup: Setup;
  bytes: Uint8Array;
  status: BallStatus[];
  handles: number[];
}

export interface StepEvents {
  /** Ball-to-ball impacts that started this step, with closing speed (cm/s). */
  hits: { a: number; b: number; speed: number }[];
  /** Balls that hit the mud bank. */
  bank: { a: number; speed: number }[];
  /** Balls that dropped into the pit this step (hole variant). */
  drops: number[];
}

/** What a settled shot decided, from the ground's point of view. */
export interface Judgement {
  /** Marble indices that left play on this shot. */
  marblesWon: number[];
  /** Players whose shooter left play (out of the ring, or into the pit). */
  shootersLost: number[];
}

/** Clamp and round raw (float) shot values into a valid ShotInput. */
export function quantizeShot(angleRad: number, power01: number, placeRad: number | null): ShotInput {
  const wrap = (a: number) => {
    const tau = Math.PI * 2;
    const r = Math.round((((a % tau) + tau) % tau) * SHOT.angleScale);
    return r >= ANGLE_LIMIT ? 0 : r;
  };
  return {
    angle: wrap(angleRad),
    power: Math.max(1, Math.round(Math.min(1, Math.max(0, power01)) * SHOT.powerScale)),
    place: placeRad === null ? -1 : wrap(placeRad),
  };
}

export function isValidShot(s: ShotInput): boolean {
  const okAngle = (a: number) => Number.isInteger(a) && a >= 0 && a < ANGLE_LIMIT;
  return (
    okAngle(s.angle) &&
    Number.isInteger(s.power) &&
    s.power >= 1 &&
    s.power <= SHOT.powerScale &&
    (s.place === -1 || okAngle(s.place))
  );
}

/** Launch speed (cm/s) for an integer power on a surface. A curve gives finer control of soft shots. */
export function shotSpeed(power: number, surface: Surface): number {
  const p = power / SHOT.powerScale;
  return surface.minSpeed + (surface.maxSpeed - surface.minSpeed) * p ** SHOT.curve;
}

/** Point on the launch circle for a placement angle (milliradians). */
export function placePoint(variant: Variant, place: number): { x: number; z: number } {
  const a = place / SHOT.angleScale;
  const r = launchRadius(variant);
  return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

/** Starting marble positions for a setup. Deterministic for a given seed. */
export function layoutMarbles(setup: Setup): { x: number; z: number }[] {
  const rand = mulberry32(setup.seed ^ 0x9e3779b9);
  const out: { x: number; z: number }[] = [];
  if (setup.variant === 'ring') {
    // A plus-shaped cross, turned a little each game, with a hair of jitter.
    const turn = rand() * Math.PI * 0.5;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const pts: [number, number][] = [[0, 0]];
    for (let k = 1; k <= 3; k++) pts.push([k, 0], [-k, 0], [0, k], [0, -k]);
    for (const [i, j] of pts.slice(0, RING.marbles)) {
      const x = i * RING.spacing + (rand() - 0.5) * 0.4;
      const z = j * RING.spacing + (rand() - 0.5) * 0.4;
      out.push({ x: x * c - z * s, z: x * s + z * c });
    }
    return out;
  }
  // Hole: scattered round the pit, never touching each other.
  let guard = 0;
  while (out.length < HOLE.marbles && guard++ < 5000) {
    const a = rand() * Math.PI * 2;
    const r = HOLE.scatterMin + rand() * (HOLE.scatterMax - HOLE.scatterMin);
    const p = { x: Math.cos(a) * r, z: Math.sin(a) * r };
    if (out.every((q) => len2(q.x - p.x, q.z - p.z) > MARBLE.radius * 3.4)) out.push(p);
  }
  return out;
}

/** Lengths with sqrt, which IEEE 754 rounds exactly (Math.hypot is not guaranteed to). */
export const len2 = (x: number, z: number) => Math.sqrt(x * x + z * z);
const len3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

/** Marble count for a variant. */
export const marbleCount = (v: Variant) => (v === 'ring' ? RING.marbles : HOLE.marbles);

/**
 * The authoritative ground: marbles, shooters, the patch, its bank and (in
 * the hole variant) the pit, in a deterministic Rapier world.
 *
 * Bodies are indexed marbles first (0..M-1), then one shooter per player
 * (M..M+P-1).
 */
export class GroundSim {
  readonly world: RAPIER.World;
  readonly setup: Setup;
  readonly marbles: number;
  /** The ground's physical properties, from setup.surface. */
  readonly surface: Surface;
  private readonly events: RAPIER.EventQueue;
  private readonly bodies: RAPIER.RigidBody[] = [];
  private readonly owner = new Map<number, number>();
  private readonly bankColliders = new Set<number>();
  readonly status: BallStatus[];
  private stillSteps = 0;
  private shotSteps = 0;
  private dropped: boolean[];
  /** True while a shot is in motion. */
  moving = false;

  constructor(source: Setup | GroundSnapshot) {
    this.events = new RAPIER.EventQueue(true);

    if ('bytes' in source) {
      // Restore an exact copy of a settled ground (bots search on copies).
      this.setup = { ...source.setup };
      this.surface = surfaceOf(this.setup.surface);
      this.marbles = marbleCount(this.setup.variant);
      this.world = RAPIER.World.restoreSnapshot(source.bytes);
      this.world.timestep = DT;
      this.world.lengthUnit = 100;
      this.status = [...source.status];
      source.handles.forEach((h) => this.bodies.push(this.world.getRigidBody(h)));
      const byBody = new Map(source.handles.map((h, i) => [h, i]));
      this.world.forEachCollider((c) => {
        const parent = c.parent();
        const i = parent ? byBody.get(parent.handle) : undefined;
        if (i !== undefined) this.owner.set(c.handle, i);
        else if (c.translation().y > 0.5) this.bankColliders.add(c.handle);
      });
      this.dropped = this.status.map((s) => s !== 'ground');
      return;
    }

    this.setup = { ...source, surface: source.surface ?? 'dust' };
    this.surface = surfaceOf(this.setup.surface);
    if (this.setup.players < 2 || this.setup.players > 4) throw new Error('2-4 players');
    this.marbles = marbleCount(this.setup.variant);
    this.world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
    this.world.timestep = DT;
    this.world.lengthUnit = 100; // 100 units (cm) per metre

    this.buildGround();

    const spots = layoutMarbles(this.setup);
    spots.forEach((p, i) => this.addBall(MARBLE, p.x, p.z, i));
    for (let p = 0; p < this.setup.players; p++) this.addBall(SHOOTER, 0, 0, this.marbles + p);

    this.status = this.bodies.map((_, i) => (i < this.marbles ? 'ground' : 'hand'));
    this.status.forEach((s, i) => s === 'hand' && this.park(i));
    this.dropped = this.status.map((s) => s !== 'ground');

    // Let the marbles settle the last fraction of a millimetre so every game
    // starts from a resting, identical state.
    for (let s = 0; s < 60; s++) this.world.step(this.events);
    this.events.clear();
  }

  private buildGround() {
    const g = GROUND;
    const sf = this.surface;
    const Min = RAPIER.CoefficientCombineRule.Min;
    if (this.setup.variant === 'ring') {
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(g.half + 6, 2, g.half + 6)
          .setTranslation(0, -2, 0)
          .setFriction(sf.friction)
          .setRestitution(sf.restitution)
          .setRestitutionCombineRule(Min),
      );
    } else {
      this.world.createCollider(pitGround().setFriction(sf.friction).setRestitution(sf.restitution).setRestitutionCombineRule(Min));
    }
    // The low bank round the patch (mud, sand, stone or timber, by surface).
    const t = 2;
    const h = g.bankHeight / 2;
    const walls: [number, number, number, number][] = [
      [g.half + t, 0, t, g.half + 2 * t],
      [-(g.half + t), 0, t, g.half + 2 * t],
      [0, g.half + t, g.half + 2 * t, t],
      [0, -(g.half + t), g.half + 2 * t, t],
    ];
    for (const [x, z, hx, hz] of walls) {
      const c = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, h, hz)
          .setTranslation(x, h, z)
          .setFriction(sf.bankFriction)
          .setRestitution(sf.bankRestitution)
          .setRestitutionCombineRule(Min),
      );
      this.bankColliders.add(c.handle);
    }
  }

  private addBall(kind: typeof MARBLE | typeof SHOOTER, x: number, z: number, index: number) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, kind.radius + 0.002, z)
        .setLinearDamping(kind.linearDamping)
        .setAngularDamping(kind.angularDamping)
        .setCcdEnabled(true),
    );
    const c = this.world.createCollider(
      RAPIER.ColliderDesc.ball(kind.radius)
        .setDensity(kind.density)
        .setFriction(kind.friction)
        .setRestitution(kind.restitution)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body,
    );
    this.owner.set(c.handle, index);
    this.bodies.push(body);
  }

  /** Take a ball out of the world: disabled and moved to a fixed spot below ground. */
  private park(i: number) {
    const b = this.bodies[i]!;
    b.setLinvel({ x: 0, y: 0, z: 0 }, false);
    b.setAngvel({ x: 0, y: 0, z: 0 }, false);
    b.setTranslation({ x: i * 4, y: -60, z: 0 }, false);
    b.setRotation({ x: 0, y: 0, z: 0, w: 1 }, false);
    b.setEnabled(false);
  }

  get players() {
    return this.setup.players;
  }

  shooterIndex(player: number) {
    return this.marbles + player;
  }

  shooterInHand(player: number) {
    return this.status[this.shooterIndex(player)] === 'hand';
  }

  marblesLeft() {
    let n = 0;
    for (let i = 0; i < this.marbles; i++) if (this.status[i] === 'ground') n++;
    return n;
  }

  /**
   * Flick `player`'s shooter. A shooter in hand must be given a place on the
   * chalk circle. Rejects invalid input and shots while moving.
   */
  shoot(player: number, input: ShotInput): boolean {
    if (this.moving || player < 0 || player >= this.players || !isValidShot(input)) return false;
    const i = this.shooterIndex(player);
    const body = this.bodies[i]!;
    if (this.status[i] === 'hand') {
      if (input.place < 0) return false;
      const p = placePoint(this.setup.variant, input.place);
      body.setEnabled(true);
      body.setTranslation({ x: p.x, y: SHOOTER.radius + 0.002, z: p.z }, true);
      body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      this.status[i] = 'ground';
      this.dropped[i] = false;
    }
    const angle = input.angle / SHOT.angleScale;
    const speed = shotSpeed(input.power, this.surface);
    body.setLinvel({ x: Math.cos(angle) * speed, y: 0, z: Math.sin(angle) * speed }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.moving = true;
    this.stillSteps = 0;
    this.shotSteps = 0;
    return true;
  }

  /** Advance one fixed step. */
  step(): StepEvents {
    const result: StepEvents = { hits: [], bank: [], drops: [] };
    this.rollingResistance();
    this.world.step(this.events);
    this.events.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const a = this.owner.get(h1);
      const b = this.owner.get(h2);
      if (a !== undefined && b !== undefined && a !== b) {
        const va = this.bodies[a]!.linvel();
        const vb = this.bodies[b]!.linvel();
        const speed = len3(va.x - vb.x, va.y - vb.y, va.z - vb.z);
        result.hits.push({ a: Math.min(a, b), b: Math.max(a, b), speed });
      } else if (a !== undefined || b !== undefined) {
        const ball = (a ?? b)!;
        const other = a === undefined ? h1 : h2;
        if (this.bankColliders.has(other)) {
          const v = this.bodies[ball]!.linvel();
          result.bank.push({ a: ball, speed: len2(v.x, v.z) });
        }
      }
    });

    let still = true;
    for (let i = 0; i < this.bodies.length; i++) {
      if (this.status[i] !== 'ground') continue;
      const body = this.bodies[i]!;
      const t = body.translation();
      if (!this.dropped[i] && t.y < -0.4) {
        this.dropped[i] = true;
        result.drops.push(i);
      }
      if (body.isSleeping()) continue;
      // A ball down in the pit is out of play whatever it does next (it can't
      // climb the wall), so the shot doesn't wait for it to stop rattling.
      if (t.y < -(i < this.marbles ? MARBLE.radius : SHOOTER.radius)) continue;
      const v = body.linvel();
      const w = body.angvel();
      if (len3(v.x, v.y, v.z) > SETTLE_LIN || len3(w.x, w.y, w.z) > SETTLE_ANG) still = false;
    }

    if (this.moving) {
      this.shotSteps++;
      this.stillSteps = still ? this.stillSteps + 1 : 0;
      if (this.stillSteps >= SETTLE_STEPS || this.shotSteps >= MAX_SHOT_STEPS) this.moving = false;
    }
    return result;
  }

  /**
   * Slow every ball that is rolling on the flat ground by a constant amount.
   * Plain IEEE arithmetic only (+ - * / sqrt), so it is exact everywhere.
   */
  private rollingResistance() {
    const dv = this.surface.rollDecel * DT;
    for (let i = 0; i < this.bodies.length; i++) {
      if (this.status[i] !== 'ground') continue;
      const body = this.bodies[i]!;
      if (body.isSleeping()) continue;
      const radius = i < this.marbles ? MARBLE.radius : SHOOTER.radius;
      const t = body.translation();
      // Only while touching the ground or the pit floor (not airborne, not on
      // the pit wall). A rolling ball sits a little into the ground (the
      // solver's contact tolerance is about 0.1 cm), so the band reaches below.
      const onGround = t.y <= radius + 0.08 && t.y >= radius - 0.3;
      const floor = radius - HOLE.pitDepth;
      const onPitFloor = t.y <= floor + 0.08 && t.y >= floor - 0.3;
      if (!onGround && !onPitFloor) continue;
      const v = body.linvel();
      const speed = len2(v.x, v.z);
      if (speed === 0) continue;
      const scale = speed > dv ? (speed - dv) / speed : 0;
      body.setLinvel({ x: v.x * scale, y: v.y, z: v.z * scale }, false);
      const w = body.angvel();
      body.setAngvel({ x: w.x * scale, y: w.y * scale, z: w.z * scale }, false);
    }
  }

  /**
   * Run the current shot to completion without rendering (bots, tests).
   * Returns the steps it took. With `maxSteps`, stops early (still moving)
   * after that many; callers that do so must not judge() the result.
   */
  runToRest(maxSteps = Infinity): number {
    let n = 0;
    while (this.moving && n < maxSteps) {
      this.step();
      n++;
    }
    return n;
  }

  /**
   * Judge the settled ground: marbles out of the ring (or in the pit) are won
   * and removed; shooters out of the ring (or in the pit) go back to hand.
   * Call once per shot, after it has come to rest.
   */
  judge(): Judgement {
    if (this.moving) throw new Error('judge() needs a settled ground');
    const result: Judgement = { marblesWon: [], shootersLost: [] };
    this.returned = [];
    for (let i = 0; i < this.bodies.length; i++) {
      if (this.status[i] !== 'ground') continue;
      if (!this.isOut(i)) {
        if (this.setup.variant === 'hole' && i < this.marbles) this.returnToCircle(i);
        continue;
      }
      this.park(i);
      if (i < this.marbles) {
        this.status[i] = 'gone';
        result.marblesWon.push(i);
      } else {
        this.status[i] = 'hand';
        result.shootersLost.push(i - this.marbles);
      }
    }
    return result;
  }

  /**
   * Hole variant: a marble that rolled onto or past the chalk circle is put
   * back inside it, on the same bearing, slid along the circle until it touches
   * nothing. Plain arithmetic, so it is exact everywhere.
   */
  private returnToCircle(i: number) {
    const b = this.bodies[i]!;
    const t = b.translation();
    const d = len2(t.x, t.z);
    if (d <= HOLE.throwRadius - HOLE.returnClear) return;
    const r = HOLE.throwRadius - HOLE.returnInset;
    let ux = t.x / d;
    let uz = t.z / d;
    // Each try turns the spot 0.12 rad round the circle (rotation by fixed cos/sin).
    const c = 0.9928086358538663; // cos(0.12)
    const s = 0.11971220728891936; // sin(0.12)
    for (let tries = 0; tries < 52; tries++) {
      const x = ux * r;
      const z = uz * r;
      let clear = true;
      for (let k = 0; k < this.bodies.length && clear; k++) {
        if (k === i || this.status[k] !== 'ground') continue;
        const o = this.bodies[k]!.translation();
        const need = MARBLE.radius + (k < this.marbles ? MARBLE.radius : SHOOTER.radius) + 0.3;
        if (len2(o.x - x, o.z - z) < need) clear = false;
      }
      if (clear) break;
      const nx = ux * c - uz * s;
      uz = ux * s + uz * c;
      ux = nx;
    }
    b.setTranslation({ x: ux * r, y: MARBLE.radius + 0.002, z: uz * r }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.returned.push(i);
  }

  /** Marbles brought back to the circle by the last judge() (for the client to animate). */
  returned: number[] = [];

  /**
   * Take a player's shooter off the ground and back into hand (hole variant:
   * after a turn ends, the next one starts from the chalk circle).
   */
  pickUp(player: number) {
    if (this.moving) throw new Error('pickUp() needs a settled ground');
    const i = this.shooterIndex(player);
    if (this.status[i] !== 'ground') return;
    this.park(i);
    this.status[i] = 'hand';
  }

  /** Would ball i count as out of play if the ground were judged now? */
  isOut(i: number): boolean {
    if (this.status[i] !== 'ground') return false;
    const t = this.bodies[i]!.translation();
    const radius = i < this.marbles ? MARBLE.radius : SHOOTER.radius;
    if (t.y < -radius) return true; // in the pit, or somehow under the ground
    if (this.setup.variant === 'ring') return len2(t.x, t.z) > RING.radius;
    return false;
  }

  state(i: number): BallState {
    const body = this.bodies[i]!;
    const t = body.translation();
    const r = body.rotation();
    return { pos: { x: t.x, y: t.y, z: t.z }, rot: { x: r.x, y: r.y, z: r.z, w: r.w }, status: this.status[i]! };
  }

  states(): BallState[] {
    return this.bodies.map((_, i) => this.state(i));
  }

  /** Serialise a settled ground (not mid-shot) so it can be copied, e.g. into a bot worker. */
  snapshot(): GroundSnapshot {
    if (this.moving) throw new Error('cannot snapshot while a shot is moving');
    return {
      setup: { ...this.setup },
      bytes: this.world.takeSnapshot(),
      status: [...this.status],
      handles: this.bodies.map((b) => b.handle),
    };
  }

  /** Bit-exact fingerprint of the world, for cross-device checks. */
  hash(): string {
    const h = new Fnv1a();
    this.bodies.forEach((body, i) => {
      const t = body.translation();
      const r = body.rotation();
      h.floats([t.x, t.y, t.z, r.x, r.y, r.z, r.w]);
      h.int(this.status[i] === 'ground' ? 0 : this.status[i] === 'gone' ? 1 : 2);
    });
    return h.hex();
  }

  dispose() {
    this.events.free();
    this.world.free();
  }
}

/**
 * Ground with a round pit, as one triangle mesh: a flat annulus out past the
 * bank, the pit's wall and its floor. Faces are wound so normals point into
 * the playable space, and internal edges are fixed so rolling stays smooth.
 */
function pitGround(): RAPIER.ColliderDesc {
  const N = 40;
  const outer = GROUND.half * 1.6;
  const r = HOLE.pitRadius;
  const d = HOLE.pitDepth;
  const v: number[] = [];
  const idx: number[] = [];
  const vert = (x: number, y: number, z: number) => (v.push(x, y, z), v.length / 3 - 1);
  const tri = (a: number, b: number, c: number, want: Vec3) => {
    const p = (k: number) => ({ x: v[k * 3]!, y: v[k * 3 + 1]!, z: v[k * 3 + 2]! });
    const A = p(a);
    const B = p(b);
    const C = p(c);
    const u = { x: B.x - A.x, y: B.y - A.y, z: B.z - A.z };
    const w = { x: C.x - A.x, y: C.y - A.y, z: C.z - A.z };
    const n = { x: u.y * w.z - u.z * w.y, y: u.z * w.x - u.x * w.z, z: u.x * w.y - u.y * w.x };
    if (n.x * want.x + n.y * want.y + n.z * want.z >= 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  };
  const rim: number[] = [];
  const far: number[] = [];
  const low: number[] = [];
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    rim.push(vert(c * r, 0, s * r));
    far.push(vert(c * outer, 0, s * outer));
    low.push(vert(c * r, -d, s * r));
  }
  const floor = vert(0, -d, 0);
  const up = { x: 0, y: 1, z: 0 };
  for (let k = 0; k < N; k++) {
    const n = (k + 1) % N;
    // Top annulus.
    tri(rim[k]!, far[k]!, far[n]!, up);
    tri(rim[k]!, far[n]!, rim[n]!, up);
    // Wall, facing the pit's axis.
    const mid = ((k + 0.5) / N) * Math.PI * 2;
    const inward = { x: -Math.cos(mid), y: 0, z: -Math.sin(mid) };
    tri(rim[k]!, rim[n]!, low[n]!, inward);
    tri(rim[k]!, low[n]!, low[k]!, inward);
    // Floor.
    tri(floor, low[k]!, low[n]!, up);
  }
  const desc = RAPIER.ColliderDesc.trimesh(
    new Float32Array(v),
    new Uint32Array(idx),
    RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
  );
  if (!desc) throw new Error('could not build pit ground');
  return desc;
}
