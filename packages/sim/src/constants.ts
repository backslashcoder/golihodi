/**
 * World units are centimetres, mass is grams, time is seconds. The ground
 * patch lies in the XZ plane with its surface at y = 0.
 *
 * Everything here is shared by the client, the bots and the tests, so
 * changing a value changes the outcome of every shot.
 */
export const SIM_VERSION = 2;

/** Fixed physics step: 120 Hz. */
export const STEP_HZ = 120;
export const DT = 1 / STEP_HZ;
export const GRAVITY = -981;

export type Variant = 'ring' | 'hole';

/** The square play patch, edged by a low bank. */
export const GROUND = {
  /** Half the side of the square play patch, inside the bank. */
  half: 46,
  bankHeight: 3,
} as const;

export type SurfaceId = 'dust' | 'sand' | 'mud' | 'stone' | 'wood';

/**
 * What the game is played on. Each surface changes how far a marble rolls
 * and how lively it is off the ground and the bank.
 *
 * - rollDecel: rolling resistance (cm/s²), the constant slow-down that makes
 *   marbles stop. Soft ground (sand, mud) swallows a roll; hard ground
 *   (stone, wood) lets it run.
 * - maxSpeed / minSpeed: launch speed (cm/s) at full and lowest power. Kept
 *   close across surfaces (a flick is a flick), so a full-power shot runs
 *   about 75 cm on sand, 115 cm on dust and 230 cm on wood (ricocheting
 *   off the bank). See `npx tsx packages/sim/test/surfaces.ts`.
 * - restitution / bankRestitution: bounce off the ground and the bank. Both
 *   use the lower of the two touching materials (Min rule), so these are the
 *   values you actually get.
 * - friction: grip of the ground (how quickly a sliding marble starts to roll).
 */
export interface Surface {
  id: SurfaceId;
  rollDecel: number;
  maxSpeed: number;
  minSpeed: number;
  friction: number;
  restitution: number;
  bankRestitution: number;
  bankFriction: number;
}

export const SURFACES: Record<SurfaceId, Surface> = {
  // Packed playground earth: the classic.
  dust: { id: 'dust', rollDecel: 290, maxSpeed: 360, minSpeed: 30, friction: 0.7, restitution: 0.15, bankRestitution: 0.55, bankFriction: 0.4 },
  // Loose sand: marbles plough in and stop short; the sand berm soaks up hits.
  sand: { id: 'sand', rollDecel: 560, maxSpeed: 385, minSpeed: 36, friction: 0.85, restitution: 0.04, bankRestitution: 0.15, bankFriction: 0.8 },
  // Damp mud: sticky and heavy, dead bounces off a soft mud wall.
  mud: { id: 'mud', rollDecel: 430, maxSpeed: 368, minSpeed: 33, friction: 0.95, restitution: 0.03, bankRestitution: 0.25, bankFriction: 0.7 },
  // Stone flags: hard and fast; marbles skip, and ricochet off the stone kerb.
  stone: { id: 'stone', rollDecel: 125, maxSpeed: 313, minSpeed: 22, friction: 0.45, restitution: 0.5, bankRestitution: 0.8, bankFriction: 0.3 },
  // Wooden floor: the slickest; long, gliding rolls and springy plank edges.
  wood: { id: 'wood', rollDecel: 80, maxSpeed: 303, minSpeed: 18, friction: 0.38, restitution: 0.4, bankRestitution: 0.65, bankFriction: 0.3 },
};

export const surfaceOf = (id: SurfaceId | undefined): Surface => SURFACES[id ?? 'dust'] ?? SURFACES.dust;

/** Playing marbles (goli). */
export const MARBLE = {
  radius: 1.4,
  density: 2.5, // glass, g/cm³
  friction: 0.5,
  restitution: 0.85,
  /** Air and dust drag (exponential). */
  linearDamping: 0.25,
  angularDamping: 0.3,
} as const;

/** Each player's shooter: a slightly bigger, heavier marble. */
export const SHOOTER = {
  radius: 1.75,
  density: 2.6,
  friction: 0.5,
  restitution: 0.85,
  linearDamping: 0.25,
  angularDamping: 0.3,
} as const;

/** Ring variant: the chalk circle. Marbles whose centre crosses it are out. */
export const RING = {
  radius: 30,
  /** Marbles in the starting cross. */
  marbles: 13,
  spacing: 4.8,
} as const;

/** Hole variant: a small pit in the middle, shot at from a chalk circle. */
export const HOLE = {
  pitRadius: 3.5,
  pitDepth: 4.6,
  /** Shooters in hand are placed on this circle. */
  throwRadius: 27,
  /**
   * Marbles that end up this close to the circle, or past it, are brought
   * back inside: otherwise one resting on the line blocks every goli put down
   * next to it, and nobody can play it.
   */
  returnClear: 4,
  /** How far inside the circle a returned marble is put down. */
  returnInset: 6,
  marbles: 9,
  /** Marbles start scattered between these distances from the pit. */
  scatterMin: 9,
  scatterMax: 20,
} as const;

/** Radius of the chalk circle a shooter in hand is placed on, per variant. */
export const launchRadius = (v: Variant) => (v === 'ring' ? RING.radius : HOLE.throwRadius) + SHOOTER.radius + 0.25;

/** Shot tuning. */
export const SHOT = {
  /**
   * speed = min + (max - min) * power^curve. Roll distance grows with speed²,
   * so 0.6 makes distance roughly proportional to how far you drag.
   */
  curve: 0.6,
  /** Inputs are integers so every client agrees on them bit-for-bit. */
  powerScale: 1000,
  angleScale: 1000, // milliradians
} as const;

/** Largest valid angle input (exclusive), in milliradians. */
export const ANGLE_LIMIT = Math.ceil(Math.PI * 2 * SHOT.angleScale);

/** A shot ends once everything has been still for this many steps. */
export const SETTLE_STEPS = 18;
export const SETTLE_LIN = 0.5; // cm/s
export const SETTLE_ANG = 0.6; // rad/s
/** Hard cap so a shot can never run forever (15 s). */
export const MAX_SHOT_STEPS = STEP_HZ * 15;
