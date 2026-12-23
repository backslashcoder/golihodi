import { initPhysics } from '../src/ground.ts';
import { runScenario } from '../src/scenario.ts';

await initPhysics();

const t0 = performance.now();
const a = runScenario();
const ms = performance.now() - t0;
const b = runScenario();

console.log(`shots hashed: ${a.hashes.length}  (${ms.toFixed(0)} ms)`);
console.log(`marbles won per game (surface x variant): ${a.won.map((w) => w.join('-')).join('  ')}`);
console.log(`final hash: ${a.final}`);

if (a.hashes.join() !== b.hashes.join()) {
  console.error('FAIL: two runs in the same process disagree');
  process.exit(1);
}
// Compare against a hash captured elsewhere (e.g. the browser's check):
// `npm run test:determinism -- <hash>`.
const expected = process.argv[2];
if (expected && expected !== a.final) {
  console.error(`FAIL: expected ${expected}, got ${a.final}`);
  process.exit(1);
}
console.log('PASS determinism');
