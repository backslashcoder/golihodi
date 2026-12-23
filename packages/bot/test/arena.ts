import { GroundSim, finishShot, initPhysics, marbleCount, newMatch, type SurfaceId, type Variant } from '@goli/sim';
import { chooseShot, type Level } from '../src/index.ts';

/**
 * Headless bot-vs-bot matches on the real physics and rules.
 * `npm run test:bots -- 4` plays 4 matches per pairing and variant.
 * `npm run test:bots -- 10 ring hard-normal` plays one variant and pairing.
 * `npm run test:bots -- 4 ring all stone` plays on one surface (default dust).
 */
await initPhysics();
const games = Number(process.argv[2] ?? 2);
const onlyVariant = process.argv[3] as Variant | undefined;
const onlyPairing = process.argv[4] === 'all' ? undefined : process.argv[4];
const surface = (process.argv[5] ?? 'dust') as SurfaceId;
const pairings = ([
  ['hard', 'easy'],
  ['normal', 'easy'],
  ['hard', 'normal'],
] as [Level, Level][]).filter(([a, b]) => !onlyPairing || onlyPairing === `${a}-${b}`);

for (const variant of (['ring', 'hole'] as Variant[]).filter((v) => !onlyVariant || v === onlyVariant)) {
  for (const [a, b] of pairings) {
    const wins = [0, 0];
    let draws = 0;
    let shots = 0;
    let thinkMs = 0;
    let decisions = 0;
    let maxMs = 0;
    let maxSteps = 0;
    for (let k = 0; k < games; k++) {
      // Alternate who goes first; the seat order flips the levels too.
      const levels: Level[] = k % 2 === 0 ? [a, b] : [b, a];
      const sim = new GroundSim({ variant, surface, players: 2, seed: 1000 + k * 7919 });
      let m = newMatch(variant, 2, marbleCount(variant));
      while (!m.over && m.shots < 160) {
        const d = chooseShot({ snapshot: sim.snapshot(), me: m.turn, level: levels[m.turn]!, won: m.won, seed: k * 10007 + m.shots });
        thinkMs += d.ms;
        maxMs = Math.max(maxMs, d.ms);
        maxSteps = Math.max(maxSteps, d.steps);
        decisions++;
        if (!sim.shoot(m.turn, d.shot)) throw new Error('bot shot rejected');
        sim.runToRest();
        m = finishShot(sim, m).match;
      }
      shots += m.shots;
      const seatOfA = k % 2 === 0 ? 0 : 1;
      if (!m.over || m.winners.length > 1) draws++;
      else wins[m.winners[0] === seatOfA ? 0 : 1]!++;
      sim.dispose();
    }
    console.log(
      `${surface} ${variant.padEnd(4)} ${a} vs ${b}: ${wins[0]}-${wins[1]}${draws ? ` (${draws} drawn/unfinished)` : ''}` +
        ` · ${(shots / games).toFixed(0)} shots/match · think avg ${(thinkMs / decisions).toFixed(0)} ms, max ${maxMs.toFixed(0)} ms (${maxSteps} steps)`,
    );
  }
}
