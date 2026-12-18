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
| `npm run test:bots` | Repeatability check (the same request gives the same shot), then the bot arena: headless bot-vs-bot matches on the real physics, with win counts, shots per match, and think time and steps. `npm run test:bots -- 6` plays 6 matches per pairing and variant; `npx tsx packages/bot/test/arena.ts 10 ring hard-normal` plays one variant and pairing |

## How to play

- Press on **your goli** (the shooter in your colour), drag **back**, and let go. It shoots the opposite way. The further your finger travels, the harder the flick. There's no power bar: the dotted line grows with power and stops at the first marble you'd hit, with a short tick showing which way that marble will go.
- When your goli is **in hand** (at the start, or after it left play), press anywhere on the chalk line to slide it there, then drag back from it.
- **Ring:** knock marbles out of the chalk circle to win them. Win at least one with your goli still inside, and you shoot again from where it stopped. If your goli rolls out, your turn ends (you keep what you won) and you start from the line next time. Knocking a rival's goli out sends it back to their hand.
- **Hole:** flick marbles into the pit in the middle. Pot one and shoot again from where your goli stopped. Miss, and you pick your goli up, so every turn starts from the chalk circle. Drop your own goli in and your turn ends. Marbles that roll past the circle are put back just inside it.
- Most marbles wins. The game ends early once the leader can't be caught.
- <kbd>T</kbd> toggles the overhead view, <kbd>M</kbd> toggles sound, and <kbd>Esc</kbd> cancels a drag.

## Modes

| Mode | Players |
|---|---|
| Solo vs bots | You plus 1–3 bots, all at one level: Easy (Tinku, Pinky, Chhotu), Normal (Meena, Raju, Guddu) or Hard (Bablu Ustad, Lakshmi Akka, Sultan) |
| Pass & play | 2–4 people on one screen, with editable names |

Each mode can be played as **Ring** or **Hole**.

## Bots

How a bot picks a shot (`packages/bot/src/brain.ts`):

1. Restore the settled ground from a snapshot.
2. Generate candidates geometrically. For each marble and each direction worth sending it (out of the ring by the shortest ways, or straight at the pit), work out the ghost-ball contact point, the spot on the chalk line directly behind it (if the goli is in hand), a clear path check, the cut angle, and the power the rolling resistance needs. Plain aims and soft safety rolls are added too.
3. Simulate the most promising ones on copies of the world with the same deterministic physics, and score the results. Each marble won counts heavily. Keeping the turn counts, and so does where your goli ends up. Leaving easy marbles for the next player, or dropping your own goli in the pit, costs points. A shot that clinches the match beats everything.
4. Normal and Hard refine their best ideas. Hard also re-tests them with a wobbly hand, to prefer shots that still work.
   - **Think-time cap:** every level has a budget of physics steps per decision: Easy 3,500, Normal 7,000 and Hard 10,000 (`stepBudget` in `profiles.ts`). The first pass may use 70% of it, and refining and wobble tests share the rest. A trial shot that hasn't settled after 600 steps is dropped as too unpredictable. Counting steps instead of milliseconds keeps decisions reproducible on any device. `npm run test:bots` checks that the same request gives the same shot.
5. Pick (Easy chooses loosely among its top 4), then add hand wobble by level.

The search runs in a Web Worker (`apps/client/src/bot/`), so rendering never stalls. The bot visibly slides its goli along the line, then "drags" before releasing. Decisions are seeded, so a given ground and seed always give the same shot.

Arena (4 matches per pairing, with the think-time cap):

| Pairing | Ring | Hole |
|---|---|---|
| Hard vs Easy | 4–0 | 4–0 |
| Normal vs Easy | 4–0 | 4–0 |
| Hard vs Normal | 6–4 over 10 (7–3 with no cap) | 3–1 |

Ring matches are short (5–10 shots) and swing on who clears the ring first, so Hard vs Normal is close there. Think time averages 0.3–1.1 s in Node. The slowest decision is 3.5 s, down from 11 s before the cap and the pit fix. Hole matches take 18–32 shots.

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
  src/scene/         procedural ground, chalk, pit, mud bank, props, glass marbles (canvas textures)
  src/hud.ts         player chips and tallies, toasts, hints, end card
  src/audio.ts       synthesised glass clicks, thuds, pit drop, chimes
  src/main.ts        menu (mode, variant, bots or names), saved to localStorage
```

## Physics and determinism

- World units are centimetres, and the ground surface is y = 0. Marbles have a 1.4 cm radius and shooters 1.75 cm. The ring has a 30 cm radius, and the hole variant's throwing circle a 27 cm radius around a 3.5 cm pit. The scale is enlarged against real marbles so balls stay touchable on a phone.
- The engine is `@dimforge/rapier3d-deterministic-compat`, stepped at a fixed 1/120 s. The pit is a real hole in a triangle-mesh ground, so marbles can lip out or roll over it when fast.
- Rapier has no rolling resistance, so the sim applies a constant slow-down (`ROLL_DECEL`) to every ball touching the ground. This is what makes marbles stop crisply on dust. It uses only `+ - * / sqrt`, which IEEE 754 rounds exactly. `Math.hypot`, which isn't guaranteed to, is avoided in the sim.
- Shots are integers: `angle` in milliradians, `power` 1–1000, and `place` (where on the chalk circle a goli in hand goes down, in milliradians, or −1). Launch speed is `min + (max − min) · power^0.6`, so roll distance is roughly proportional to drag distance.
- The menu's **Run physics determinism check** runs the same scenario as `npm run test:sim`, so hashes can be compared across browsers and devices.

## Deploy (Vercel)

`vercel.json` sets the install and build commands and `dist/` as the output, with long-cache headers on hashed assets. Import the repo in Vercel (framework preset "Other") or run `vercel` in the repo root.

## Known prototype limits

- The bundle is large (~2 MB gzipped) because the `-compat` Rapier build inlines its WASM as base64, and the bot worker bundles a second copy. Switching to the non-compat package with a WASM loader would let both share one cached `.wasm` file.
- Hard decides in about 0.6–1.8 s in desktop Chrome. It hasn't been timed on a phone yet; if it feels slow there, lower `stepBudget` in `packages/bot/src/profiles.ts`.
- There's no save/continue, online play or replays yet. The sim's snapshot and seeded inputs are built to support them.
- Art is procedural greybox: canvas textures, primitive props and synthesised sounds.
- The dev build exposes `window.__game` for console testing. Production builds strip it.
