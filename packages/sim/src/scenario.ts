import { SHOT, SURFACES, type SurfaceId, type Variant } from './constants.ts';
import { GroundSim, marbleCount, placePoint, type ShotInput } from './ground.ts';
import { finishShot, newMatch } from './rules.ts';

/**
 * A fixed script of shots on both variants and every surface, played through the real physics
 * and rules. Used by the determinism check in Node and in the browser: the
 * same script must give the same hashes everywhere.
 */
export function runScenario(): { hashes: string[]; final: string; won: number[][] } {
  const hashes: string[] = [];
  const won: number[][] = [];
  for (const surface of Object.keys(SURFACES) as SurfaceId[]) {
    for (const variant of ['ring', 'hole'] as Variant[]) {
    const sim = new GroundSim({ variant, surface, players: 2, seed: 1234 });
    let m = newMatch(variant, 2, marbleCount(variant));
    hashes.push(sim.hash());
    for (let k = 0; k < 10 && !m.over; k++) {
      const p = m.turn;
      const inHand = sim.shooterInHand(p);
      const place = ((k * 1733 + 400) % 6283) | 0;
      // Aim at the middle (from the placement or the current spot), skewed a little per shot.
      const from = inHand ? placePoint(variant, place) : sim.state(sim.shooterIndex(p)).pos;
      const aim = Math.atan2(-from.z, -from.x) + ((k % 5) - 2) * 0.03;
      const tau = Math.PI * 2;
      const shot: ShotInput = {
        angle: Math.round((((aim % tau) + tau) % tau) * SHOT.angleScale) % 6283,
        power: 450 + ((k * 137) % 500),
        place: inHand ? place : -1,
      };
      if (!sim.shoot(p, shot)) throw new Error(`scenario shot ${k} rejected`);
      sim.runToRest();
      m = finishShot(sim, m).match;
      hashes.push(sim.hash());
    }
    won.push(m.won);
    sim.dispose();
    }
  }
  return { hashes, final: hashes[hashes.length - 1]!, won };
}
