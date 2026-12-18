import type { Variant } from './constants.ts';
import type { GroundSim, Judgement } from './ground.ts';

/**
 * The match state machine, independent of physics and rendering.
 *
 * - Players take turns flicking their own shooter.
 * - Every marble a shot knocks out of the ring (ring variant) or into the pit
 *   (hole variant) is won by the player who shot.
 * - Win at least one marble and keep your shooter in play, and you shoot again.
 *   Otherwise the turn passes. A shooter that leaves play goes back to hand and
 *   is next placed on the chalk circle.
 * - Hole variant only: when your turn ends you pick your goli up, so every
 *   turn starts from the chalk circle. (In the ring it stays where it stopped.)
 * - The match ends when the marbles run out, or when the leader can no longer
 *   be caught. Most marbles wins; equal tops share the win.
 */
export interface MatchState {
  variant: Variant;
  players: number;
  /** Marbles won, per player. */
  won: number[];
  /** Whose turn it is. */
  turn: number;
  /** Shots taken so far. */
  shots: number;
  /** Marbles still on the ground. */
  left: number;
  over: boolean;
  /** Set when over: every player tied on the top count. */
  winners: number[];
}

export interface ShotReport {
  shooter: number;
  /** Marbles won with this shot. */
  won: number;
  /** The shooter's own goli left play. */
  shooterLost: boolean;
  /** Other players whose shooters were knocked out of play. */
  knocked: number[];
  /** The same player shoots again. */
  again: boolean;
  /** The match was decided by this shot. */
  decided: boolean;
}

export function newMatch(variant: Variant, players: number, marbles: number, first = 0): MatchState {
  return {
    variant,
    players,
    won: Array.from({ length: players }, () => 0),
    turn: ((first % players) + players) % players,
    shots: 0,
    left: marbles,
    over: false,
    winners: [],
  };
}

/** Can the leader no longer be caught (or are the marbles all gone)? */
export function isDecided(won: number[], left: number): boolean {
  if (left <= 0) return true;
  const top = Math.max(...won);
  const leaders = won.filter((w) => w === top).length;
  if (leaders > 1) return false;
  return won.every((w) => w === top || w + left < top);
}

/** Apply a judged shot by the player whose turn it is. Returns a new state. */
export function resolveShot(m: MatchState, j: Judgement): { match: MatchState; report: ShotReport } {
  if (m.over) throw new Error('match is over');
  const shooter = m.turn;
  const won = [...m.won];
  won[shooter]! += j.marblesWon.length;
  const left = m.left - j.marblesWon.length;
  const shooterLost = j.shootersLost.includes(shooter);
  const decided = isDecided(won, left);
  const again = !decided && j.marblesWon.length > 0 && !shooterLost;
  const top = Math.max(...won);
  const match: MatchState = {
    ...m,
    won,
    left,
    shots: m.shots + 1,
    turn: decided || again ? shooter : (shooter + 1) % m.players,
    over: decided,
    winners: decided ? won.flatMap((w, i) => (w === top ? [i] : [])) : [],
  };
  return {
    match,
    report: {
      shooter,
      won: j.marblesWon.length,
      shooterLost,
      knocked: j.shootersLost.filter((p) => p !== shooter),
      again,
      decided,
    },
  };
}

/**
 * Judge a settled shot on the ground, apply it to the match, and do the
 * end-of-turn housekeeping. The one place the client, bots and tests turn a
 * finished shot into the next state.
 */
export function finishShot(sim: GroundSim, m: MatchState): { match: MatchState; report: ShotReport; marblesWon: number[] } {
  const j = sim.judge();
  const r = resolveShot(m, j);
  if (m.variant === 'hole' && !r.report.again && !r.report.decided) sim.pickUp(r.report.shooter);
  return { ...r, marblesWon: j.marblesWon };
}
