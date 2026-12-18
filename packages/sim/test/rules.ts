import assert from 'node:assert/strict';
import { isDecided, newMatch, resolveShot } from '../src/rules.ts';

let m = newMatch('ring', 2, 13);
// Win two, stay in: shoot again.
let r = resolveShot(m, { marblesWon: [0, 1], shootersLost: [] });
assert.equal(r.report.again, true);
assert.equal(r.match.turn, 0);
assert.deepEqual(r.match.won, [2, 0]);
// Win one but the shooter leaves: keep it, turn passes.
r = resolveShot(r.match, { marblesWon: [2], shootersLost: [0] });
assert.equal(r.report.again, false);
assert.equal(r.match.turn, 1);
assert.deepEqual(r.match.won, [3, 0]);
// Miss: turn passes; knocking a rival's shooter out is reported.
r = resolveShot(r.match, { marblesWon: [], shootersLost: [0] });
assert.deepEqual(r.report.knocked, [0]);
assert.equal(r.match.turn, 0);
// Clinch: 7 of 13 can't be caught.
m = { ...r.match, won: [6, 0], left: 7 };
r = resolveShot(m, { marblesWon: [3], shootersLost: [] });
assert.equal(r.match.over, true);
assert.deepEqual(r.match.winners, [0]);
assert.equal(r.report.again, false);
// Tie when the marbles run out.
m = { ...newMatch('hole', 3, 9), won: [4, 3, 1], left: 1, turn: 1 };
r = resolveShot(m, { marblesWon: [8], shootersLost: [] });
assert.deepEqual(r.match.winners, [0, 1]);
assert.equal(isDecided([2, 2], 0), true);
assert.equal(isDecided([5, 1, 0], 3), true);
assert.equal(isDecided([5, 2, 0], 3), false);
console.log('PASS rules');
