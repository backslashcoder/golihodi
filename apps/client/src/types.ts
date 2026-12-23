import type { Level } from '@goli/bot';
import type { SurfaceId, Variant } from '@goli/sim';

/** Who sits in a seat: a person at this screen, or a bot at a level. */
export interface Seat {
  name: string;
  color: string;
  bot: Level | null;
}

export interface GameConfig {
  variant: Variant;
  /** What the ground is made of: changes roll, bounce, look and sound. */
  surface: SurfaceId;
  seats: Seat[];
  /** Varies the starting layout. */
  seed: number;
  /** Solo (one human vs bots) or pass & play. */
  mode: 'solo' | 'local';
}

/** Player colours: saffron, teal, rani pink, leaf green. */
export const SEAT_COLORS = ['#ff8a1f', '#14b3a6', '#e8457f', '#7cc63e'];

/** Menu names and one-line feel for each ground. */
export const SURFACE_INFO: Record<SurfaceId, { label: string; blurb: string }> = {
  dust: { label: 'Dust', blurb: 'Packed playground earth. The classic.' },
  sand: { label: 'Sand', blurb: 'Soft and slow: marbles stop short. Flick hard.' },
  mud: { label: 'Mud', blurb: 'Sticky and dead: no bounce off the bank.' },
  stone: { label: 'Stone', blurb: 'Hard and fast, with lively bounces off the kerb.' },
  wood: { label: 'Wood', blurb: 'Slick planks: long glides, a light touch wins.' },
};
