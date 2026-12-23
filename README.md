# Goli Hodi

A 3D marbles game for the browser, after the Indian playground game *kanche* / *goli*. You flick your shooter (goli) across a dusty patch of ground to knock marbles out of a chalk ring, or into a little pit. All art, names and characters are original and procedural.

**Status: playable prototype.** It has real deterministic physics, both variants, solo against bots (easy, normal or hard) and pass & play for 2–4 players.

## Run it

```powershell
npm install
npm run dev
```

Open http://127.0.0.1:5174.

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server for the client |
| `npm run build` | Production build into `dist/` at the repo root (what Vercel serves) |
| `npm run typecheck` | `tsc` over the sim, the bots and the client |
| `npm run test:sim` | Rules unit tests, the determinism check (a scripted game on both variants, run twice) and the snapshot round trip |
| `npm run test:determinism -- <hash>` | Compare against a hash from another machine, or from the menu's **Run physics determinism check** in a browser |
| `npm run test:bots` | Repeatability check (the same request gives the same shot), then the bot arena: headless bot-vs-bot matches on the real physics, with win counts, shots per match, and think time and steps. `npm run test:bots -- 6` plays 6 matches per pairing and variant; `npx tsx packages/bot/test/arena.ts 10 ring hard-normal` plays one variant and pairing; add a ground to play on it (`... 4 ring all stone`) |

## How to play

- Press on **your goli** (the shooter in your colour), drag **back**, and let go. It shoots the opposite way. The further your finger travels, the harder the flick. There's no power bar: the dotted line grows with power and stops at the first marble you'd hit, with a short tick showing which way that marble will go.
- When your goli is **in hand** (at the start, or after it left play), press anywhere on the chalk line to slide it there, then drag back from it.
- **Ring:** knock marbles out of the chalk circle to win them. Win at least one with your goli still inside, and you shoot again from where it stopped. If your goli rolls out, your turn ends (you keep what you won) and you start from the line next time. Knocking a rival's goli out sends it back to their hand.
- **Hole:** flick marbles into the pit in the middle. Pot one and shoot again from where your goli stopped. Miss, and you pick your goli up, so every turn starts from the chalk circle. Drop your own goli in and your turn ends. Marbles that stop on the chalk line or past it are put back inside it (6 cm in), so a marble never blocks the spot where a goli goes down.
- Most marbles wins. The game ends early once the leader can't be caught.
- <kbd>T</kbd> toggles the overhead view, <kbd>M</kbd> toggles sound, and <kbd>Esc</kbd> cancels a drag.

## Modes

| Mode | Players |
|---|---|
| Solo vs bots | You plus 1–3 bots, all at one level: Easy (Tinku, Pinky, Chhotu), Normal (Meena, Raju, Guddu) or Hard (Bablu Ustad, Lakshmi Akka, Sultan) |
| Pass & play | 2–4 people on one screen, with editable names |

Each mode can be played as **Ring** or **Hole**, on any of five grounds.

## Grounds

The ground is part of the physics, not just the look. Each surface sets the rolling resistance, launch speeds, the grip and bounce of the floor, and the bounce off the bank (`SURFACES` in `packages/sim/src/constants.ts`).

| Ground | Bank | Full-power roll | Bounce off the bank | Feel |
|---|---|---|---|---|
| Dust | lumpy mud bank | ~115 cm | 55% | Packed playground earth: the classic |
| Sand | low sand berm | ~70 cm | 15% | Soft and slow: marbles plough in and stop short |
| Mud | wet mud bank | ~75 cm | 25% | Sticky and dead: no life off the bank |
| Stone | stone kerb | ~170 cm | 80% | Hard and fast, with lively ricochets |
| Wood | timber frame | ~230 cm | 65% | Slick planks: long glides, so a light touch wins |

`npx tsx packages/sim/test/surfaces.ts` measures these on the real physics. Bots read the surface from the ground they're given, so they adjust their power on their own.

Each ground also has its own:
- **Look:** a texture and normal map for the floor, and a matching bank.
- **Particles:** pale grain sprays on sand, heavy dark clods on mud, grit and sparks on stone, and a little sawdust on wood.
- **Tracks:** grooves in sand, deep ruts in mud, and no marks on stone or wood.
- **Sound:** the bank impact (a thump, hiss, squelch, crack or knock) and a rolling rumble whose pitch suits the floor.

## Bots

How a bot picks a shot (`packages/bot/src/brain.ts`):

1. Restore the settled ground from a snapshot.
2. Generate candidates geometrically. For each marble and each direction worth sending it (out of the ring by the shortest ways, or straight at the pit), work out the ghost-ball contact point, the spot on the chalk line directly behind it (if the goli is in hand), a clear path check, the cut angle, and the power the rolling resistance needs. Plain aims and soft safety rolls are added too.
   - Power comes from a physical model: rolling resistance plus drag, and the slide a flicked marble makes before it rolls (it keeps about 5/7 of its speed). The cleanest line on each marble also gets a wide spread of powers, so narrow windows, like a pot on heavy sand, still get found.
3. Simulate the most promising ones on copies of the world with the same deterministic physics, and score the results. Each marble won counts heavily. Keeping the turn counts, and so does where your goli ends up. Leaving easy marbles for the next player, or dropping your own goli in the pit, costs points. A shot that clinches the match beats everything.
4. Normal and Hard refine their best ideas. Hard also re-tests them with a wobbly hand, to prefer shots that still work.
   - **Think-time cap:** every level has a budget of physics steps per decision: Easy 3,500, Normal 7,000 and Hard 10,000 (`stepBudget` in `profiles.ts`). The first pass may use 70% of it, and refining and wobble tests share the rest. A trial shot that hasn't settled after 600 steps is dropped as too unpredictable. Counting steps instead of milliseconds keeps decisions reproducible on any device. `npm run test:bots` checks that the same request gives the same shot.
5. Pick (Easy chooses loosely among its top 4), then add hand wobble by level.

The search runs in a Web Worker (`apps/client/src/bot/`), so rendering never stalls. The bot visibly slides its goli along the line, then "drags" before releasing. Decisions are seeded, so a given ground and seed always give the same shot.

Arena: 3 matches per pairing on every ground and variant (60 matches in all).
- **Every match finished.** Hard won every ground/variant pairing: it went 3–0 in 15 of the 20 and 2–1 in the other 5.
- **Match length:** ring matches take 3–6 shots and hole matches 12–17.
- **Think time:** 0.6–1.1 s on average in Node, 3.0 s at most.

Ring matches this short mean a good player often clears the ring in one run.

Physics fix that came with the cap: a marble down in the pit is out of play whatever it does next, so a shot no longer waits for it to stop rattling. Before, a trial shot could take up to 1,000 steps; now the longest is about 170.

## Layout

```
packages/sim/      deterministic game core: no DOM, no Three.js
  src/constants.ts   units (cm, g, s), ball sizes, ring/pit sizes, rolling resistance, shot tuning
  src/ground.ts      Rapier3D world: shoot(), step(), judge(), pickUp(), snapshot(), hash()
  src/rules.ts       match state machine: turns, shoot-again, clinch, ties; finishShot() glue
  src/scenario.ts    scripted shots used by the determinism check (Node and browser)
packages/bot/      bot search and levels (pure TS; runs in a worker or Node)
  src/brain.ts       ghost-ball candidates, simulate-and-score, refine, robustness, pick
  src/profiles.ts    level settings and bot names
  test/arena.ts      headless bot-vs-bot matches
apps/client/       Vite + Three.js
  src/game.ts        render loop, fixed 120 Hz stepping with interpolation, turn flow, camera framing
  src/aim.ts         press-drag-release input, placement on the chalk line, dotted aim line with contact preview
  src/scene/         procedural ground (normal-mapped dirt), chalk, pit, lumpy mud bank, dappled tree shade,
                     props (merged into a few draw calls), glass marbles with contact shadows
  src/fx/            particles.ts: pooled GPU sprites (dust, mud clods, glints, chalk);
                     effects.ts: shot/hit/bank/pit/chalk effects, tracks pressed into the dirt,
                     shockwaves, camera shake and punch, phone haptics
  src/hud.ts         player chips and tallies, toasts, hints, end card
  src/audio.ts       synthesised glass clicks, thuds, pit drop, chimes
  src/main.ts        menu (mode, variant, bots or names), saved to localStorage
```

## Game feel

Everything here is cosmetic and never touches the deterministic sim.

- **Flick:** dust kicks back from under the thumb, mud clods spray and bounce, the ground is scuffed, and a ring ripples out. The camera punches in a touch and the phone buzzes.
- **Rolling:** fast marbles trail dust, and every ball presses a track into the dirt that stays for the rest of the game.
- **Glass on glass:** a glint and sparks, a puff of dust, and a shockwave ring on hard hits. A very hard hit gets a 70 ms beat of slow motion (hit-stop).
- **The bank:** mud and dust spray back into the patch.
- **The pit:** a dust ring and clods when a marble drops in.
- **The chalk line:** crossing it kicks up chalk dust.
- **Winning a marble:** it sparkles, flies up out of the dust to the winner's score chip, and the tally ticks up as it lands.
- **Haptics:** sound and haptics share the mute button. The phone only vibrates after the player has tapped the page, because browsers block vibration before that.

On desktop Chrome a frame renders in about 4 ms of CPU time (85 draw calls).

## Physics and determinism

- World units are centimetres, and the ground surface is y = 0. Marbles have a 1.4 cm radius and shooters 1.75 cm. The ring has a 30 cm radius, and the hole variant's throwing circle a 27 cm radius around a 3.5 cm pit. The scale is enlarged against real marbles so balls stay touchable on a phone.
- The engine is `@dimforge/rapier3d-deterministic-compat`, stepped at a fixed 1/120 s. The pit is a real hole in a triangle-mesh ground, so marbles can lip out or roll over it when fast.
- Rapier has no rolling resistance, so the sim applies a constant slow-down (each surface's `rollDecel`) to every ball touching the ground. This is what makes marbles stop crisply. A rolling ball sits up to about 0.1 cm into the floor (the solver's contact tolerance), so "touching" allows for that. It uses only `+ - * / sqrt`, which IEEE 754 rounds exactly. `Math.hypot`, which isn't guaranteed to, is avoided in the sim.
- Shots are integers: `angle` in milliradians, `power` 1–1000, and `place` (where on the chalk circle a goli in hand goes down, in milliradians, or −1). Launch speed is `min + (max − min) · power^0.6`, using the surface's speeds, so roll distance is roughly proportional to drag distance.
- The ground and bank use Rapier's `Min` rule for bounce, so a surface's restitution values are the bounce you actually get. Glass marbles alone would otherwise make every floor bouncy.
- The menu's **Run physics determinism check** runs the same scenario as `npm run test:sim`, so hashes can be compared across browsers and devices.

## Deploy (Vercel)

`vercel.json` sets the install and build commands and `dist/` as the output, with long-cache headers on hashed assets. Import the repo in Vercel (framework preset "Other") or run `vercel` in the repo root.

## Known prototype limits

- The bundle is large (~2 MB gzipped) because the `-compat` Rapier build inlines its WASM as base64, and the bot worker bundles a second copy. Switching to the non-compat package with a WASM loader would let both share one cached `.wasm` file.
- Hard decides in about 0.6–1.8 s in desktop Chrome. It hasn't been timed on a phone yet; if it feels slow there, lower `stepBudget` in `packages/bot/src/profiles.ts`.
- There's no save/continue, online play or replays yet. The sim's snapshot and seeded inputs are built to support them.
- Art is procedural: canvas textures, primitive props and synthesised sounds. There are no hand-made models yet.
- The dev build exposes `window.__game` for console testing. Production builds strip it.
