import type { Level } from '@goli/bot';
import type { Variant } from '@goli/sim';

/** Who sits in a seat: a person at this screen, or a bot at a level. */
export interface Seat {
  name: string;
  color: string;
  bot: Level | null;
}

export interface GameConfig {
  variant: Variant;
  seats: Seat[];
  /** Varies the starting layout. */
  seed: number;
  /** Solo (one human vs bots) or pass & play. */
  mode: 'solo' | 'local';
}

/** Player colours: saffron, teal, rani pink, leaf green. */
export const SEAT_COLORS = ['#ff8a1f', '#14b3a6', '#e8457f', '#7cc63e'];
