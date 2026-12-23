import {
  GroundSim,
  HOLE,
  MARBLE,
  RING,
  SHOOTER,
  SHOT,
  gaussian,
  isDecided,
  launchRadius,
  len2,
  mulberry32,
  quantizeShot,
  type BallState,
  type GroundSnapshot,
  type ShotInput,
  type Surface,
  type Variant,
} from '@goli/sim';
import { LEVELS, type Level } from './profiles.ts';

export interface BotRequest {
  snapshot: GroundSnapshot;
  /** The bot's player index. */
  me: number;
  level: Level;
  /** Marbles won so far, per player (for knowing when a shot clinches). */
  won: number[];
  /** Seed for this decision, so play is reproducible. */
  seed: number;
}

export interface BotDecision {
  shot: ShotInput;
  /** What the bot was going for, for UI flavour. */
  intent: 'win' | 'safe';
  score: number;
  considered: number;
  /** Physics steps simulated while deciding (the deterministic think budget). */
  steps: number;
  ms: number;
}

/**
 * A single trial shot that hasn't settled after this many steps (5 s of game
 * time) is abandoned and scored as too unpredictable to play.
 */
const MAX_EVAL_STEPS = 600;
const UNSETTLED_SCORE = -200;

/** A candidate before quantising: raw angle and placement (rad), power 0..1. */
interface Plan {
  angle: number;
  power: number;
  /** Placement angle on the chalk circle, or null to shoot from where it lies. */
  place: number | null;
  /** Geometric promise, used to decide which plans get simulated. */
  prior: number;
}

interface Scored extends Plan {
  score: number;
}

const TAU = Math.PI * 2;
const MASS_S = SHOOTER.density * SHOOTER.radius ** 3;
const MASS_M = MARBLE.density * MARBLE.radius ** 3;
/** Speed passed to a marble per unit of shooter speed, in a head-on hit. */
const TRANSFER = ((1 + MARBLE.restitution) * MASS_S) / (MASS_S + MASS_M);
/**
 * A flicked goli, and a marble it strikes, both start out sliding with no
 * spin. Friction turns the slide into a roll at 5/7 of the speed (a solid
 * sphere), so rolling speed is 5/7 of the launch or impact speed.
 */
const SLIDE_TO_ROLL = 5 / 7;

/** Power (0..1) that launches at `speed` cm/s on a surface: the inverse of the sim's shotSpeed(). */
function powerFor(speed: number, sf: Surface) {
  const t = (speed - sf.minSpeed) / (sf.maxSpeed - sf.minSpeed);
  return Math.max(0, t) ** (1 / SHOT.curve);
}

/**
 * Distance a ball rolls while slowing from v0 to v1, under rolling resistance
 * `a` (cm/s²) plus drag `k` (1/s): dv/dt = -a - k·v.
 */
function rollDistance(v0: number, v1: number, a: number, k: number) {
  if (v0 <= v1) return 0;
  return (v0 - v1) / k - (a / (k * k)) * Math.log((a + k * v0) / (a + k * v1));
}

/**
 * Launch speed that still has `v1` left after rolling `dist`. Drag matters on
 * slick ground (wood, stone), where a roll lasts long; rolling resistance
 * alone would undershoot there.
 */
function speedNeeded(dist: number, v1: number, a: number, k: number) {
  let lo = v1;
  let hi = v1 + 2000;
  for (let it = 0; it < 32; it++) {
    const mid = (lo + hi) / 2;
    if (rollDistance(mid, v1, a, k) < dist) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** Distance along unit direction d from p to the ring's edge (p inside the ring). */
function toRingEdge(px: number, pz: number, dx: number, dz: number, R: number) {
  const b = px * dx + pz * dz;
  const c = px * px + pz * pz - R * R;
  return -b + Math.sqrt(Math.max(0, b * b - c));
}

/** Point on a circle of radius R reached from (cx,cz) going backward along -d. */
function backToCircle(cx: number, cz: number, dx: number, dz: number, R: number) {
  // Solve |c - t d| = R for t > 0, taking the far side.
  const b = -(cx * dx + cz * dz);
  const c = cx * cx + cz * cz - R * R;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b + Math.sqrt(disc);
  if (t <= 0) return null;
  return { x: cx - dx * t, z: cz - dz * t };
}

/** Is the straight path from s to c free of every ball except `skip`? */
function pathClear(sx: number, sz: number, cx: number, cz: number, balls: Ball[], skip: number, self: number) {
  const vx = cx - sx;
  const vz = cz - sz;
  const L2 = vx * vx + vz * vz;
  for (const b of balls) {
    if (b.i === skip || b.i === self) continue;
    const t = L2 > 0 ? Math.min(1, Math.max(0, ((b.x - sx) * vx + (b.z - sz) * vz) / L2)) : 0;
    const dx = sx + vx * t - b.x;
    const dz = sz + vz * t - b.z;
    if (dx * dx + dz * dz < (SHOOTER.radius + b.r - 0.15) ** 2) return false;
  }
  return true;
}

interface Ball {
  i: number;
  x: number;
  z: number;
  r: number;
  marble: boolean;
}

function balls(states: BallState[], marbles: number): Ball[] {
  return states.flatMap((s, i) =>
    s.status === 'ground'
      ? [{ i, x: s.pos.x, z: s.pos.z, r: i < marbles ? MARBLE.radius : SHOOTER.radius, marble: i < marbles }]
      : [],
  );
}

/**
 * Geometric candidates: ghost-ball shots that send a marble out of the ring
 * (or toward the pit), from every sensible starting spot, plus a spread of
 * plain aims so there is always something to try.
 */
function candidates(
  variant: Variant,
  sf: Surface,
  states: BallState[],
  marbles: number,
  me: number,
  placements: number,
  rand: () => number,
): Plan[] {
  const all = balls(states, marbles);
  const selfIdx = marbles + me;
  const mine = states[selfIdx]!;
  const inHand = mine.status === 'hand';
  const Lr = launchRadius(variant);
  const plans: Plan[] = [];
  const reach = sf.maxSpeed;
  const decel = sf.rollDecel;
  const drag = MARBLE.linearDamping;

  const starts: { x: number; z: number; place: number | null }[] = [];
  if (inHand) {
    const phase = rand() * TAU;
    for (let k = 0; k < placements; k++) {
      const a = phase + (k / placements) * TAU;
      starts.push({ x: Math.cos(a) * Lr, z: Math.sin(a) * Lr, place: a });
    }
  } else {
    starts.push({ x: mine.pos.x, z: mine.pos.z, place: null });
  }

  // Power spreads: the model is rough, so try around its estimate. The
  // cleanest line (goli straight behind the marble) gets a wide sweep, which
  // also finds narrow windows like a pot on heavy sand.
  const NARROW = variant === 'ring' ? [0.92, 1.05, 1.25] : [0.9, 1.0, 1.12];
  const WIDE = [0.7, 0.8, 0.9, 1.0, 1.1, 1.22, 1.36];
  const addShot = (sx: number, sz: number, place: number | null, target: Ball, dx: number, dz: number, travel: number, wide = false) => {
    const gap = target.r + SHOOTER.radius;
    const cx = target.x - dx * gap;
    const cz = target.z - dz * gap;
    const ax = cx - sx;
    const az = cz - sz;
    const D = len2(ax, az);
    if (D < 0.5) return;
    const cos = (ax * dx + az * dz) / D;
    if (cos < 0.35) return; // too thin a cut
    if (!pathClear(sx, sz, cx, cz, all, target.i, selfIdx)) return;
    // Rolling speed the marble needs, then the impact that gives it (after its slide).
    const vm = speedNeeded(travel, 0, decel, drag) / SLIDE_TO_ROLL;
    const vc = vm / (TRANSFER * cos);
    // The goli must still be rolling at vc on arrival, after its own launch slide.
    const v0 = speedNeeded(D * 1.08, vc, decel, drag) / SLIDE_TO_ROLL;
    const feasible = v0 <= reach;
    const base = powerFor(Math.min(v0, reach), sf);
    const prior = cos * cos * (feasible ? 1 : 0.35) / (1 + D / 45);
    const angle = Math.atan2(az, ax);
    const mults = wide ? WIDE : NARROW;
    for (const m of mults) plans.push({ angle, power: Math.min(1, Math.max(0.05, base * m)), place, prior });
  };

  for (const t of all) {
    if (!t.marble) continue;
    // Directions we'd like the marble to go.
    const dirs: [number, number, number][] = [];
    if (variant === 'ring') {
      const r = len2(t.x, t.z) || 1;
      const out = Math.atan2(t.z / r, t.x / r);
      for (const off of [0, -0.45, 0.45, -0.9, 0.9]) {
        const dx = Math.cos(out + off);
        const dz = Math.sin(out + off);
        dirs.push([dx, dz, toRingEdge(t.x, t.z, dx, dz, RING.radius) + MARBLE.radius + 2.5]);
      }
    } else {
      const r = len2(t.x, t.z);
      if (r > 0.01) dirs.push([-t.x / r, -t.z / r, r + 0.5]);
    }
    for (const [dx, dz, travel] of dirs) {
      if (inHand) {
        // The spot on the chalk circle directly behind the ghost ball.
        const gap = t.r + SHOOTER.radius;
        const s = backToCircle(t.x - dx * gap, t.z - dz * gap, dx, dz, Lr);
        if (s) addShot(s.x, s.z, Math.atan2(s.z, s.x), t, dx, dz, travel, variant === 'hole');
        for (const st of starts) addShot(st.x, st.z, st.place, t, dx, dz, travel);
      } else {
        addShot(mine.pos.x, mine.pos.z, null, t, dx, dz, travel);
      }
    }
  }

  // Plain aims at each marble and a few soft "safety" rolls, for when nothing lines up.
  for (const st of starts.filter((_, k) => k % 3 === 0)) {
    for (const t of all) {
      if (!t.marble) continue;
      const angle = Math.atan2(t.z - st.z, t.x - st.x);
      for (const power of [0.45, 0.75]) plans.push({ angle, power, place: st.place, prior: 0.05 });
    }
  }
  if (!inHand) {
    for (let k = 0; k < 8; k++) plans.push({ angle: (k / 8) * TAU, power: 0.2, place: null, prior: 0.02 });
  }
  return plans;
}

/** Play one plan out on a copy of the ground and score the settled result. */
function evaluate(req: BotRequest, plan: Plan): { score: number; steps: number } {
  const g = new GroundSim(req.snapshot);
  try {
    const shot = quantizeShot(plan.angle, plan.power, plan.place);
    if (!g.shoot(req.me, shot)) return { score: -Infinity, steps: 0 };
    const steps = g.runToRest(MAX_EVAL_STEPS);
    if (g.moving) return { score: UNSETTLED_SCORE, steps };
    return { score: scoreSettled(req, g), steps };
  } finally {
    g.dispose();
  }
}

/** Score a ground after the bot's trial shot has come to rest. */
function scoreSettled(req: BotRequest, g: GroundSim): number {
  {
    const j = g.judge();
    const variant = g.setup.variant;
    const won = j.marblesWon.length;
    const lost = j.shootersLost.includes(req.me);
    const tally = [...req.won];
    tally[req.me]! += won;
    const left = g.marblesLeft();
    if (isDecided(tally, left)) {
      const top = Math.max(...tally);
      return tally[req.me] === top ? 5000 : -5000;
    }
    let score = won * 100;
    const again = won > 0 && !lost;
    const states = g.states();
    const marbles = states.slice(0, g.marbles).filter((s) => s.status === 'ground');
    if (again) {
      score += 45;
      // Somewhere useful to shoot from next: close to marbles, not on the line.
      const me = states[g.shooterIndex(req.me)]!.pos;
      const near = marbles.filter((m) => len2(m.pos.x - me.x, m.pos.z - me.z) < 12).length;
      score += Math.min(4, near) * 4;
      if (variant === 'ring') score -= 12 * Math.exp(-(RING.radius - len2(me.x, me.z)) / 3);
    } else {
      // The turn passes: don't leave easy pickings behind.
      for (const m of marbles) {
        const easy =
          variant === 'ring'
            ? Math.exp(-(RING.radius - len2(m.pos.x, m.pos.z)) / 4)
            : Math.exp(-(len2(m.pos.x, m.pos.z) - HOLE.pitRadius) / 4);
        score -= easy * 12;
      }
      if (lost && variant === 'hole') score -= 30;
    }
    return score;
  }
}

/** Pick a shot for the bot. Pure and deterministic for a given request. */
export function chooseShot(req: BotRequest): BotDecision {
  const t0 = performance.now();
  const lv = LEVELS[req.level];
  const rand = mulberry32(req.seed);
  const g = new GroundSim(req.snapshot);
  const states = g.states();
  const variant = g.setup.variant;
  const surface = g.surface;
  const marbles = g.marbles;
  g.dispose();
  let considered = 0;
  // Think time is capped by physics steps, not the clock, so the same request
  // gives the same shot on every device, however fast.
  let spent = 0;
  const refines = lv.refineTop > 0 || lv.robustTop > 0;
  const firstPassCap = lv.stepBudget * (refines ? 0.7 : 1);

  const score = (p: Plan): Scored => {
    considered++;
    const r = evaluate(req, p);
    spent += r.steps;
    return { ...p, score: r.score };
  };

  // 1. Geometric candidates, best first; simulate as many as the level allows.
  const plans = candidates(variant, surface, states, marbles, req.me, lv.placements, rand);
  plans.sort((a, b) => b.prior - a.prior);
  let scored: Scored[] = [];
  for (const p of plans.slice(0, lv.budget)) {
    if (spent >= firstPassCap && scored.length > 0) break;
    scored.push(score(p));
  }
  scored.sort((a, b) => b.score - a.score);

  // 2. Refine around the best few with small nudges.
  if (lv.refineTop > 0) {
    const extra: Scored[] = [];
    for (const best of scored.slice(0, lv.refineTop)) {
      for (let v = 0; v < lv.refineVariants; v++) {
        if (spent >= lv.stepBudget) break;
        extra.push(
          score({
            ...best,
            angle: best.angle + gaussian(rand) * 0.02,
            power: Math.min(1, Math.max(0.05, best.power * (1 + gaussian(rand) * 0.08))),
          }),
        );
      }
    }
    scored = scored.concat(extra).sort((a, b) => b.score - a.score);
  }

  // 3. Prefer shots that still work if the hand wobbles a little.
  if (lv.robustTop > 0) {
    // Only re-test candidates there is budget left to test fully, so every
    // re-tested score is averaged the same way.
    const top: Scored[] = [];
    for (const c of scored.slice(0, lv.robustTop)) {
      if (spent >= lv.stepBudget) break;
      let sum = 0;
      for (let k = 0; k < lv.robustSamples; k++) {
        sum += score({
          ...c,
          angle: c.angle + gaussian(rand) * Math.max(0.008, lv.angleNoise),
          power: Math.min(1, Math.max(0.05, c.power * (1 + gaussian(rand) * Math.max(0.03, lv.powerNoise)))),
        }).score;
      }
      top.push({ ...c, score: 0.4 * c.score + 0.6 * (sum / lv.robustSamples) });
    }
    scored = top.sort((a, b) => b.score - a.score).concat(scored.slice(top.length));
  }

  // 4. Choose (weaker bots pick loosely among several), then apply hand wobble.
  const pool = scored.slice(0, Math.max(1, lv.pickFrom));
  const pick = pool[Math.floor(rand() * pool.length)] ?? { angle: rand() * TAU, power: 0.6, place: 0, prior: 0, score: 0 };
  const shot = quantizeShot(
    pick.angle + gaussian(rand) * lv.angleNoise,
    pick.power * (1 + gaussian(rand) * lv.powerNoise),
    pick.place === null ? null : pick.place + gaussian(rand) * lv.angleNoise * 0.3,
  );
  return { shot, intent: pick.score >= 60 ? 'win' : 'safe', score: pick.score, considered, steps: spent, ms: performance.now() - t0 };
}
