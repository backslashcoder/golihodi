import { GroundSim, initPhysics, quantizeShot } from '@goli/sim';
import { chooseShot, type Level } from '../src/index.ts';

// The same request must give the same shot: think time is capped by steps, not the clock.
await initPhysics();
let fail = false;
for (const [variant, surface] of [['ring', 'dust'], ['hole', 'dust'], ['ring', 'stone'], ['hole', 'sand']] as const) {
  const g = new GroundSim({ variant, surface, players: 2, seed: 4242 });
  g.shoot(1, quantizeShot(Math.PI * 1.5, 0.8, Math.PI * 0.5));
  g.runToRest();
  g.judge();
  for (const level of ['easy', 'normal', 'hard'] as Level[]) {
    const req = () => ({ snapshot: g.snapshot(), me: 0, level, won: [0, 0], seed: 99 });
    const a = chooseShot(req());
    const b = chooseShot(req());
    const same = JSON.stringify(a.shot) === JSON.stringify(b.shot) && a.steps === b.steps;
    console.log(`${surface} ${variant} ${level}: ${JSON.stringify(a.shot)} · ${a.steps} steps · ${a.ms.toFixed(0)} ms ${same ? 'same' : 'DIFFERENT'}`);
    if (!same) fail = true;
  }
  g.dispose();
}
if (fail) process.exit(1);
console.log('PASS repeatable');
