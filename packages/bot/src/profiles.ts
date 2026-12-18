export type Level = 'easy' | 'normal' | 'hard';

/** Search effort and hand steadiness per difficulty. */
export interface LevelSettings {
  /** Placements tried round the chalk circle when the shooter is in hand. */
  placements: number;
  /** Candidate shots simulated in the first pass (at most). */
  budget: number;
  /**
   * Cap on physics steps simulated per decision: the think-time limit. Counted
   * in steps rather than milliseconds so decisions stay reproducible. A trial
   * shot is ~75 steps on average; Node runs ~10,000 steps a second.
   */
  stepBudget: number;
  refineTop: number;
  refineVariants: number;
  robustTop: number;
  robustSamples: number;
  /** Picks at random among this many of the best shots. */
  pickFrom: number;
  /** Hand wobble: angle (rad, 1 sigma) and power (fraction, 1 sigma). */
  angleNoise: number;
  powerNoise: number;
}

export const LEVELS: Record<Level, LevelSettings> = {
  easy: { placements: 10, budget: 24, stepBudget: 3500, refineTop: 0, refineVariants: 0, robustTop: 0, robustSamples: 0, pickFrom: 4, angleNoise: 0.065, powerNoise: 0.15 },
  normal: { placements: 16, budget: 64, stepBudget: 7000, refineTop: 3, refineVariants: 4, robustTop: 0, robustSamples: 0, pickFrom: 2, angleNoise: 0.035, powerNoise: 0.09 },
  hard: { placements: 24, budget: 110, stepBudget: 10000, refineTop: 4, refineVariants: 5, robustTop: 3, robustSamples: 4, pickFrom: 1, angleNoise: 0.014, powerNoise: 0.04 },
};

/** Bot characters. Original names; three per level so a table of bots never repeats. */
export const BOT_NAMES: Record<Level, string[]> = {
  easy: ['Tinku', 'Pinky', 'Chhotu'],
  normal: ['Meena', 'Raju', 'Guddu'],
  hard: ['Bablu Ustad', 'Lakshmi Akka', 'Sultan'],
};

export const LEVEL_LABEL: Record<Level, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
