import './styles.css';
import { initPhysics, runScenario, type SurfaceId, type Variant } from '@goli/sim';
import { BOT_NAMES, type Level } from '@goli/bot';
import { Game } from './game.ts';
import { Hud } from './hud.ts';
import { SEAT_COLORS, SURFACE_INFO, type GameConfig, type Seat } from './types.ts';

await initPhysics();

interface MenuState {
  mode: 'solo' | 'local';
  variant: Variant;
  surface: SurfaceId;
  level: Level;
  bots: number;
  players: number;
  names: string[];
}

const KEY = 'goli.menu';
const defaults: MenuState = { mode: 'solo', variant: 'ring', surface: 'dust', level: 'normal', bots: 1, players: 2, names: ['Asha', 'Ravi', 'Zoya', 'Kabir'] };
let menu: MenuState = { ...defaults, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<MenuState>) };
const save = () => localStorage.setItem(KEY, JSON.stringify(menu));

const app = document.getElementById('app')!;
const hudRoot = document.getElementById('hud')!;
const menuRoot = document.getElementById('menu')!;

const hud: Hud = new Hud(hudRoot, {
  onMenu: () => showMenu(),
  onView: () => game.toggleOverhead(),
  onSound: (): boolean => game.toggleMute(),
  onRematch: () => {
    hud.hideEnd();
    game.rematch();
  },
});
const game: Game = new Game(app, hud);
hud.setMuted(game.sfx.muted);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const seg = (name: string, options: [string, string][], value: string) =>
  `<div class="seg" data-name="${name}">${options
    .map(([v, label]) => `<button type="button" data-v="${v}" class="${v === value ? 'on' : ''}">${label}</button>`)
    .join('')}</div>`;

function renderMenu() {
  const solo = menu.mode === 'solo';
  menuRoot.innerHTML = `
    <div class="card menu-card">
      <div class="title">
        <div class="logo-marbles"><i style="--c:#2f7bff"></i><i style="--c:#ff8a1f"></i><i style="--c:#21c46b"></i></div>
        <h1>Goli Hodi</h1>
        <p class="tag">Marbles in the dust: flick, knock, win.</p>
      </div>
      <label>Play</label>
      ${seg('mode', [['solo', 'Solo vs bots'], ['local', 'Pass &amp; play']], menu.mode)}
      <label>Game</label>
      ${seg('variant', [['ring', 'Ring'], ['hole', 'Hole']], menu.variant)}
      <p class="sub">${menu.variant === 'ring' ? 'Knock marbles out of the chalk circle.' : 'Flick marbles into the little pit.'}</p>
      <label>Ground</label>
      ${seg('surface', (Object.keys(SURFACE_INFO) as SurfaceId[]).map((id) => [id, SURFACE_INFO[id].label] as [string, string]), menu.surface)}
      <p class="sub">${SURFACE_INFO[menu.surface].blurb}</p>
      ${
        solo
          ? `<label>Opponents</label>${seg('bots', [['1', '1'], ['2', '2'], ['3', '3']], String(menu.bots))}
             <label>Bots</label>${seg('level', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], menu.level)}`
          : `<label>Players</label>${seg('players', [['2', '2'], ['3', '3'], ['4', '4']], String(menu.players))}
             <div class="names">${Array.from({ length: menu.players }, (_, i) => `
               <div class="name-row" style="--c:${SEAT_COLORS[i]}"><span class="goli-dot"></span>
               <input maxlength="14" data-i="${i}" value="${esc(menu.names[i] ?? `Player ${i + 1}`)}" aria-label="Player ${i + 1} name"></div>`).join('')}
             </div>`
      }
      <button class="btn primary big" data-act="start">Play</button>
      <details class="how">
        <summary>How to play</summary>
        <ul>
          <li>Press on <b>your goli</b> (the coloured shooter), drag <b>back</b>, and let go. It shoots the opposite way. Drag further for more power.</li>
          <li>The dotted line shows your aim and stops at the first marble you'd hit.</li>
          <li><b>Ring:</b> knock marbles out of the chalk circle to win them. Win one and keep your goli inside, and you shoot again. If your goli rolls out, your turn ends and next time you start from the chalk line.</li>
          <li><b>Hole:</b> flick marbles into the pit to win them. Pot one and you shoot again from where your goli stopped. Miss, or drop your own goli in, and the turn passes. Marbles that stop on the chalk line are put back inside it.</li>
          <li><b>Ground:</b> sand and mud swallow a roll, so flick hard. Stone and wood are slick and bouncy, so a light touch goes a long way.</li>
          <li>When your goli is in hand, slide it along the chalk line to choose where to shoot from.</li>
          <li>Most marbles wins. <kbd>T</kbd> overhead view, <kbd>M</kbd> sound, <kbd>Esc</kbd> cancels a drag.</li>
        </ul>
      </details>
      <button class="link" data-act="det">Run physics determinism check</button>
      <div class="det-out"></div>
    </div>`;

  menuRoot.querySelectorAll<HTMLElement>('.seg').forEach((s) => {
    s.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      const name = s.dataset.name as keyof MenuState;
      const v = b.dataset.v!;
      menu = { ...menu, [name]: ['bots', 'players'].includes(name) ? Number(v) : v };
      save();
      renderMenu();
    });
  });
  menuRoot.querySelectorAll<HTMLInputElement>('.names input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const names = [...menu.names];
      names[Number(inp.dataset.i)] = inp.value;
      menu = { ...menu, names };
      save();
    });
  });
  menuRoot.querySelector('[data-act="start"]')!.addEventListener('click', startGame);
  menuRoot.querySelector('[data-act="det"]')!.addEventListener('click', () => {
    const out = menuRoot.querySelector('.det-out')!;
    out.textContent = 'Running…';
    setTimeout(() => {
      const t0 = performance.now();
      const r = runScenario();
      out.textContent = `hash ${r.final} · ${r.hashes.length} shots · ${(performance.now() - t0).toFixed(0)} ms (Node gives the same hash on a matching build)`;
    }, 30);
  });
}

function startGame() {
  let seats: Seat[];
  if (menu.mode === 'solo') {
    seats = [{ name: 'You', color: SEAT_COLORS[0]!, bot: null }];
    for (let k = 0; k < menu.bots; k++) seats.push({ name: BOT_NAMES[menu.level][k]!, color: SEAT_COLORS[k + 1]!, bot: menu.level });
  } else {
    seats = Array.from({ length: menu.players }, (_, i) => ({
      name: (menu.names[i] ?? '').trim() || `Player ${i + 1}`,
      color: SEAT_COLORS[i]!,
      bot: null,
    }));
  }
  const config: GameConfig = { variant: menu.variant, surface: menu.surface in SURFACE_INFO ? menu.surface : 'dust', seats, seed: (Math.random() * 2 ** 31) | 0, mode: menu.mode };
  menuRoot.classList.add('hidden');
  hudRoot.classList.remove('hidden');
  game.start(config);
}

function showMenu() {
  game.abandon();
  hud.hideEnd();
  hudRoot.classList.add('hidden');
  renderMenu();
  menuRoot.classList.remove('hidden');
}

showMenu();
document.getElementById('boot')?.remove();

if (import.meta.env.DEV) {
  Object.assign(window, { __game: game });
}
