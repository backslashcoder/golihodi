/**
 * World units are centimetres, mass is grams, time is seconds. The ground
 * patch lies in the XZ plane with its surface at y = 0.
 *
 * Everything here is shared by the client, the bots and the tests, so
 * changing a value changes the outcome of every shot.
 */
export const SIM_VERSION = 1;

/** Fixed physics step: 120 Hz. */
export const STEP_HZ = 120;
export const DT = 1 / STEP_HZ;
export const GRAVITY = -981;

export type Variant = 'ring' | 'hole';

/** The dusty patch of ground, edged by a low mud bank. */
export const GROUND = {
  /** Half the side of the square play patch, inside the bank. */
  half: 46,
  bankHeight: 3,
  friction: 0.7,
  restitution: 0.15,
  bankRestitution: 0.45,
} as const;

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

/**
 * Rolling resistance of the dusty ground (cm/s²): a constant slow-down for
 * any ball touching it. This, not damping, is what makes marbles stop crisply.
 */
export const ROLL_DECEL = 290;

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
  /** Shooters in hand are placed on this circle; marbles that roll past it are brought back to it. */
  throwRadius: 27,
  /** How far inside the circle a returned marble is put down. */
  returnInset: 2.5,
  marbles: 9,
  /** Marbles start scattered between these distances from the pit. */
  scatterMin: 9,
  scatterMax: 20,
} as const;

/** Radius of the chalk circle a shooter in hand is placed on, per variant. */
export const launchRadius = (v: Variant) => (v === 'ring' ? RING.radius : HOLE.throwRadius) + SHOOTER.radius + 0.25;

/** Shot tuning. */
export const SHOT = {
  /** Speed (cm/s) given to the shooter at full power. */
  maxSpeed: 260,
  /** Speed at the lowest non-zero power. */
  minSpeed: 22,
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
