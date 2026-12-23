import { GroundSim, SURFACES, initPhysics, quantizeShot, type SurfaceId } from '../src/index.ts';

/**
 * How each surface plays: a lone goli flicked on an empty patch. Reports path
 * length (through bank bounces), time to stop, and how fast it comes back off
 * the bank relative to how fast it hit. `npx tsx packages/sim/test/surfaces.ts`
 */
await initPhysics();
console.log('surface  | roll at power 25% / 50% / 100% (cm) | stop time at 100% | bank bounce');
for (const id of Object.keys(SURFACES) as SurfaceId[]) {
  const roll: string[] = [];
  let stop = 0;
  let bounce = 0;
  for (const power of [0.25, 0.5, 1]) {
    const g = new GroundSim({ variant: 'ring', surface: id, players: 2, seed: 1 });
    // Clear the marbles off so the goli runs free.
    for (let i = 0; i < g.marbles; i++) (g as unknown as { park(i: number): void }).park(i), (g.status[i] = 'gone');
    const i = g.shooterIndex(0);
    g.shoot(0, quantizeShot(Math.PI, power, 0)); // from (+31,0) toward -x: 77 cm to the far bank
    let path = 0;
    let prev = g.state(i).pos;
    let steps = 0;
    let vin = 0;
    while (g.moving) {
      const before = g.world.getRigidBody((g as unknown as { bodies: { handle: number }[] }).bodies[i]!.handle).linvel();
      const ev = g.step();
      steps++;
      const p = g.state(i).pos;
      path += Math.hypot(p.x - prev.x, p.z - prev.z);
      prev = p;
      if (ev.bank.length && power === 1 && !vin) {
        vin = Math.abs(before.x);
        // Speed a few steps after the bounce.
        for (let k = 0; k < 3; k++) g.step();
        const after = g.world.getRigidBody((g as unknown as { bodies: { handle: number }[] }).bodies[i]!.handle).linvel();
        bounce = Math.abs(after.x) / vin;
      }
    }
    roll.push(path.toFixed(0).padStart(4));
    if (power === 1) stop = steps / 120;
    g.dispose();
  }
  console.log(`${id.padEnd(8)} | ${roll.join(' / ')}                       | ${stop.toFixed(1)} s             | ${bounce ? `${(bounce * 100).toFixed(0)}% speed back` : 'never reached'}`);
}
