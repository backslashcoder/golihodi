import type { MatchState } from '@goli/sim';
import type { Seat } from './types.ts';

export interface HudHandlers {
  onMenu(): void;
  onView(): void;
  onSound(): boolean;
  onRematch(): void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** DOM overlay: player chips with marble tallies, toasts, hints and the end card. */
export class Hud {
  private readonly bar: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly endEl: HTMLElement;
  private readonly leftEl: HTMLElement;
  private seats: Seat[] = [];
  private toastTimer: number | undefined;

  constructor(root: HTMLElement, private readonly h: HudHandlers) {
    root.innerHTML = `
      <div class="hud-top">
        <div class="chips"></div>
        <div class="hud-buttons">
          <button class="icon-btn" data-act="view" title="Overhead view (T)" aria-label="Toggle overhead view">⤢</button>
          <button class="icon-btn" data-act="sound" title="Sound (M)" aria-label="Toggle sound">🔊</button>
          <button class="icon-btn" data-act="menu" title="Menu" aria-label="Back to menu">☰</button>
        </div>
      </div>
      <div class="left-pill"></div>
      <div class="toast"></div>
      <div class="hint"></div>
      <div class="end hidden"></div>`;
    this.bar = root.querySelector('.chips')!;
    this.toastEl = root.querySelector('.toast')!;
    this.hintEl = root.querySelector('.hint')!;
    this.endEl = root.querySelector('.end')!;
    this.leftEl = root.querySelector('.left-pill')!;
    const sound = root.querySelector<HTMLButtonElement>('[data-act="sound"]')!;
    root.querySelector('[data-act="menu"]')!.addEventListener('click', () => h.onMenu());
    root.querySelector('[data-act="view"]')!.addEventListener('click', () => h.onView());
    sound.addEventListener('click', () => this.setMuted(h.onSound()));
    this.soundBtn = sound;
  }

  private soundBtn: HTMLButtonElement;

  setMuted(muted: boolean) {
    this.soundBtn.textContent = muted ? '🔇' : '🔊';
  }

  setup(seats: Seat[]) {
    this.seats = seats;
    this.bar.innerHTML = seats
      .map(
        (s, i) => `
        <div class="chip" data-i="${i}" style="--c:${s.color}">
          <span class="goli-dot"></span>
          <span class="chip-name">${esc(s.name)}</span>
          <span class="chip-count"><span class="marble-ico"></span><b>0</b></span>
        </div>`,
      )
      .join('');
    // The marbles-left pill flows after the chips, so it never covers a wrapped row.
    this.bar.appendChild(this.leftEl);
    this.hideEnd();
  }

  update(m: MatchState) {
    this.bar.querySelectorAll<HTMLElement>('.chip').forEach((el, i) => {
      el.classList.toggle('active', !m.over && m.turn === i);
      const b = el.querySelector('b')!;
      if (b.textContent !== String(m.won[i])) {
        b.textContent = String(m.won[i]);
        el.classList.remove('bump');
        void el.offsetWidth;
        el.classList.add('bump');
      }
    });
    this.leftEl.textContent = m.left > 0 ? `${m.left} marble${m.left === 1 ? '' : 's'} left` : '';
  }

  /** Centre of player i's tally (CSS px), where won marbles fly to. */
  chipCenter(i: number): { x: number; y: number } {
    const el = this.bar.querySelector<HTMLElement>(`.chip[data-i="${i}"] .chip-count`);
    const r = el?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: innerWidth / 2, y: 30 };
  }

  setHint(text: string | null) {
    this.hintEl.textContent = text ?? '';
    this.hintEl.classList.toggle('show', !!text);
  }

  toast(text: string, kind: 'good' | 'bad' | 'info' = 'info', ms = 1600) {
    clearTimeout(this.toastTimer);
    this.toastEl.textContent = text;
    this.toastEl.className = `toast show ${kind}`;
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  showEnd(m: MatchState, title: string) {
    const order = m.won.map((w, i) => ({ w, i })).sort((a, b) => b.w - a.w);
    this.endEl.innerHTML = `
      <div class="card end-card">
        <h2>${esc(title)}</h2>
        <ol class="standings">
          ${order
            .map(
              ({ w, i }) => `<li style="--c:${this.seats[i]!.color}"><span class="goli-dot"></span>
                <span>${esc(this.seats[i]!.name)}</span><b>${w}</b></li>`,
            )
            .join('')}
        </ol>
        <div class="row">
          <button class="btn primary" data-act="again">Play again</button>
          <button class="btn" data-act="menu">Menu</button>
        </div>
      </div>`;
    this.endEl.classList.remove('hidden');
    this.endEl.querySelector('[data-act="again"]')!.addEventListener('click', () => this.h.onRematch());
    this.endEl.querySelector('[data-act="menu"]')!.addEventListener('click', () => this.h.onMenu());
  }

  hideEnd() {
    this.endEl.classList.add('hidden');
    this.endEl.innerHTML = '';
  }
}
