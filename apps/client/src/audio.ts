/** Synthesised sound effects (no audio files): glass clicks, thuds, the pit, a chime. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lastClick = 0;
  muted = localStorage.getItem('goli.muted') === '1';

  /** Browsers only allow audio after a user gesture: call from one. */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('goli.muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.8;
    return this.muted;
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', when = 0, endFreq?: number) {
    const c = this.ctx;
    if (!c || !this.master) return;
    const t = c.currentTime + when;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(dur: number, vol: number, filter: BiquadFilterType, freq: number, q = 1) {
    const c = this.ctx;
    if (!c || !this.master || !this.noise) return;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.3);
    s.stop(t + dur + 0.02);
  }

  /** Glass on glass. `speed` in cm/s. */
  click(speed: number) {
    const now = performance.now();
    if (now - this.lastClick < 18) return;
    this.lastClick = now;
    const v = Math.min(1, speed / 180);
    if (v < 0.03) return;
    const f = 2600 + Math.random() * 1600;
    this.tone(f, 0.05 + v * 0.05, 0.25 * v + 0.04);
    this.tone(f * 1.53, 0.04, 0.12 * v);
    this.burst(0.025, 0.25 * v, 'highpass', 3000);
  }

  /** Thumb flick. */
  flick(power: number) {
    this.burst(0.06, 0.18 + power * 0.25, 'bandpass', 1800, 2);
    this.tone(900, 0.04, 0.08 + power * 0.1, 'triangle');
  }

  /** Ball into the mud bank. */
  thud(speed: number) {
    const v = Math.min(1, speed / 200);
    if (v < 0.05) return;
    this.burst(0.12, 0.4 * v, 'lowpass', 260);
  }

  /** Into the pit: a hollow drop and a rattle. */
  drop() {
    this.tone(320, 0.18, 0.3, 'sine', 0, 140);
    this.burst(0.08, 0.2, 'lowpass', 700);
    this.tone(2400, 0.04, 0.06, 'sine', 0.12);
    this.tone(2100, 0.04, 0.05, 'sine', 0.2);
  }

  /** Marbles won. */
  win(n: number) {
    const notes = [880, 1109, 1319, 1760];
    for (let k = 0; k < Math.min(4, n + 1); k++) this.tone(notes[k]!, 0.22, 0.12, 'triangle', k * 0.08);
  }

  /** Turn lost. */
  miss() {
    this.tone(330, 0.2, 0.08, 'triangle', 0, 260);
  }

  fanfare() {
    [523, 659, 784, 1047, 1319].forEach((f, k) => this.tone(f, 0.35, 0.12, 'triangle', k * 0.11));
  }
}
