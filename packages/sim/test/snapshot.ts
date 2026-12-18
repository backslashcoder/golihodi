import { GroundSim, initPhysics, quantizeShot, type Variant } from '../src/index.ts';

await initPhysics();

// A restored snapshot must play out exactly like the original: bots rely on it.
let fail = false;
for (const variant of ['ring', 'hole'] as Variant[]) {
  const a = new GroundSim({ variant, players: 3, seed: 77 });
  // Get some shooters on the ground first.
  a.shoot(0, quantizeShot(Math.PI, 0.7, 0));
  a.runToRest();
  a.judge();
  const snap = a.snapshot();
  const b = new GroundSim({ ...snap, bytes: snap.bytes.slice() });
  if (a.hash() !== b.hash()) {
    console.error(`FAIL ${variant}: restored hash differs before shot`);
    fail = true;
  }
  const shot = quantizeShot(Math.PI * 1.5, 0.9, Math.PI * 0.5);
  for (const g of [a, b]) {
    g.shoot(1, shot);
    g.runToRest();
    g.judge();
  }
  console.log(`${variant}: ${a.hash()} vs ${b.hash()}`);
  if (a.hash() !== b.hash()) {
    console.error(`FAIL ${variant}: restored world diverged`);
    fail = true;
  }
  a.dispose();
  b.dispose();
}
if (fail) process.exit(1);
console.log('PASS snapshot');
