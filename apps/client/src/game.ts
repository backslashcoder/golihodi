import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  DT,
  GroundSim,
  HOLE,
  MARBLE,
  RING,
  SHOOTER,
  SHOT,
  finishShot,
  launchRadius,
  marbleCount,
  newMatch,
  quantizeShot,
  type BallState,
  type MatchState,
  type ShotInput,
  type ShotReport,
} from '@goli/sim';
import type { BotDecision } from '@goli/bot';
import { Aimer, type AimTarget, type Obstacle } from './aim.ts';
import { Sfx } from './audio.ts';
import { BotClient } from './bot/botClient.ts';
import type { Hud } from './hud.ts';
import { VANE_COLORS, buildBall, buildShooter, type BallView } from './scene/marbles.ts';
import { buildWorld, type World } from './scene/world.ts';
import type { GameConfig } from './types.ts';

type Phase = 'idle' | 'aim' | 'bot' | 'moving' | 'between' | 'over';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
/** How long a bot visibly "drags" before letting go, and the least time it seems to think. */
const BOT_AIM_MS = 800;
const BOT_MIN_THINK_MS = 650;
const FADE_MS = 450;
/** Screen fractions kept clear of the play circle: HUD on top, drag room below. */
const TOP_MARGIN = 0.1;
const BOTTOM_MARGIN = 0.2;

/** Shortest signed angle from a to b. */
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/**
 * Owns the renderer, the deterministic GroundSim for the current game and the
 * match state machine. Seats are played by people at this screen or by bots.
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 1, 1000);
  private readonly world: World;
  private readonly aimer: Aimer;
  private readonly bots = new BotClient();
  readonly sfx = new Sfx();

  private config: GameConfig | null = null;
  private sim: GroundSim | null = null;
  private match: MatchState | null = null;
  private views: BallView[] = [];
  private prev: BallState[] = [];
  private curr: BallState[] = [];
  /** Where each player's shooter goes down on the chalk circle when in hand (radians). */
  private places: number[] = [];
  /** Won marbles and lost shooters fading out where they last stood. */
  private fading = new Map<number, { pos: THREE.Vector3; t0: number }>();

  private phase: Phase = 'idle';
  private token = 0;
  private acc = 0;
  private last = performance.now();
  private botAim: { decision: BotDecision; t0: number } | null = null;
  private placeAnim: { player: number; from: number; to: number; t0: number; dur: number } | null = null;
  private overhead = false;
  private camAngle = 58;

  constructor(mount: HTMLElement, private readonly hud: Hud) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    mount.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color('#e9c99a');
    this.scene.fog = new THREE.Fog('#e9c99a', 260, 520);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    // Reflections are for the glass; keep them off the dirt so it doesn't wash out.
    this.scene.environmentIntensity = 0.15;
    this.world = buildWorld();
    this.scene.add(this.world.group);

    this.aimer = new Aimer(this.renderer.domElement, this.camera, {
      target: () => this.humanTarget(),
      obstacles: () => this.obstacles(),
      onPlace: (angle) => {
        if (this.match && this.phase === 'aim') this.places[this.match.turn] = angle;
      },
      onAim: (power) => {
        if (this.phase === 'aim') this.hud.setHint(power === null ? this.hintText() : null);
      },
      onShoot: (angle, power) => {
        if (this.phase !== 'aim' || !this.match || !this.sim) return;
        const p = this.match.turn;
        this.fire(p, quantizeShot(angle, power, this.sim.shooterInHand(p) ? this.places[p]! : null));
      },
    });
    this.scene.add(this.aimer.visuals);

    addEventListener('resize', () => this.resize());
    addEventListener('keydown', (e) => {
      if (e.key === 't' || e.key === 'T') this.toggleOverhead();
      if (e.key === 'm' || e.key === 'M') this.hud.setMuted(this.sfx.toggleMute());
    });
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Start a new game. */
  start(config: GameConfig) {
    this.sfx.unlock();
    this.token++;
    this.bots.cancelAll();
    this.aimer.cancel();
    this.botAim = null;
    this.placeAnim = null;
    this.fading.clear();
    this.config = config;
    this.sim?.dispose();
    const players = config.seats.length;
    this.sim = new GroundSim({ variant: config.variant, players, seed: config.seed });
    this.match = newMatch(config.variant, players, marbleCount(config.variant), 0);
    // Default spots: spread round the circle, player 1 nearest the camera.
    this.places = config.seats.map((_, i) => Math.PI / 2 + (i * Math.PI * 2) / players);

    for (const v of this.views) this.scene.remove(v.root);
    const M = this.sim.marbles;
    this.views = [];
    for (let i = 0; i < M; i++) this.views.push(buildBall(MARBLE.radius, VANE_COLORS[(i * 5 + config.seed) % VANE_COLORS.length]!));
    config.seats.forEach((s) => this.views.push(buildShooter(SHOOTER.radius, s.color)));
    for (const v of this.views) this.scene.add(v.root);

    this.curr = this.sim.states();
    this.prev = this.curr;
    this.world.setVariant(config.variant);
    this.hud.setup(config.seats);
    this.hud.update(this.match);
    this.resize();
    this.phase = 'between';
    const intro = config.variant === 'ring' ? 'Knock marbles out of the ring' : 'Flick marbles into the pit';
    this.hud.toast(intro, 'info', 1800);
    void this.beginTurn(1300);
  }

  rematch() {
    if (this.config) this.start({ ...this.config, seed: (Math.random() * 2 ** 31) | 0 });
  }

  /** Stop any game in progress (back to the menu). */
  abandon() {
    this.token++;
    this.bots.cancelAll();
    this.aimer.cancel();
    this.botAim = null;
    this.phase = 'idle';
    this.hud.setHint(null);
  }

  toggleOverhead() {
    this.overhead = !this.overhead;
  }

  private seat(i: number) {
    return this.config!.seats[i]!;
  }

  private isBot(i: number) {
    return this.seat(i).bot !== null;
  }

  /** "You" in solo play, otherwise the seat's name. */
  private who(i: number) {
    return this.config!.mode === 'solo' && !this.isBot(i) ? 'You' : this.seat(i).name;
  }

  private hintText() {
    if (!this.match || !this.sim) return null;
    const p = this.match.turn;
    const name = this.config!.mode === 'local' ? `${this.seat(p).name}: ` : '';
    if (this.sim.shooterInHand(p)) return `${name}slide your goli along the chalk line, then drag back from it`;
    return `${name}drag back from your goli and let go`;
  }

  private async beginTurn(delay = 0) {
    const token = this.token;
    if (delay) await sleep(delay);
    if (token !== this.token || !this.match || !this.sim || this.match.over) return;
    const p = this.match.turn;
    this.prev = this.curr = this.sim.states();
    if (this.isBot(p)) {
      this.phase = 'bot';
      this.hud.setHint(`${this.seat(p).name} is lining up…`);
      void this.botTurn(p, token);
    } else {
      this.phase = 'aim';
      this.hud.setHint(this.hintText());
      if (this.config!.mode === 'local') this.hud.toast(`${this.seat(p).name}'s turn`, 'info', 1100);
    }
  }

  private async botTurn(p: number, token: number) {
    const sim = this.sim!;
    const m = this.match!;
    const t0 = performance.now();
    let decision: BotDecision;
    try {
      decision = await this.bots.think({
        snapshot: sim.snapshot(),
        me: p,
        level: this.seat(p).bot!,
        won: [...m.won],
        seed: (this.config!.seed * 7919 + m.shots * 31 + p) | 0,
      });
    } catch (err) {
      console.error(err);
      return;
    }
    const wait = BOT_MIN_THINK_MS - (performance.now() - t0);
    if (wait > 0) await sleep(wait);
    if (token !== this.token) return;
    if (sim.shooterInHand(p) && decision.shot.place >= 0) {
      const to = decision.shot.place / SHOT.angleScale;
      const from = this.places[p]!;
      const dur = 250 + Math.abs(angleDelta(from, to)) * 220;
      this.placeAnim = { player: p, from, to: from + angleDelta(from, to), t0: performance.now(), dur };
      await sleep(dur + 150);
      if (token !== this.token) return;
      this.placeAnim = null;
      this.places[p] = to;
    }
    this.hud.setHint(null);
    this.botAim = { decision, t0: performance.now() };
    await sleep(BOT_AIM_MS);
    if (token !== this.token) return;
    this.botAim = null;
    this.aimer.clearGhostAim();
    this.fire(p, decision.shot);
  }

  private fire(p: number, shot: ShotInput) {
    const sim = this.sim!;
    if (shot.place >= 0 && sim.shooterInHand(p)) this.places[p] = shot.place / SHOT.angleScale;
    if (!sim.shoot(p, shot)) return;
    this.sfx.flick(shot.power / SHOT.powerScale);
    this.hud.setHint(null);
    this.curr = sim.states();
    this.prev = this.curr;
    this.acc = 0;
    this.phase = 'moving';
  }

  /** The shot has come to rest: judge it, update the match, report, and move on. */
  private settle() {
    const sim = this.sim!;
    const before = this.curr;
    const res = finishShot(sim, this.match!);
    const now = performance.now();
    before.forEach((s, i) => {
      if (s.status === 'ground' && sim.status[i] !== 'ground')
        this.fading.set(i, { pos: new THREE.Vector3(s.pos.x, s.pos.y, s.pos.z), t0: now });
    });
    this.match = res.match;
    this.curr = this.prev = sim.states();
    this.hud.update(this.match);
    this.report(res.report);
    if (this.match.over) {
      this.phase = 'over';
      void this.endGame();
      return;
    }
    this.phase = 'between';
    void this.beginTurn(res.report.again ? 700 : 1200);
  }

  private report(r: ShotReport) {
    const v = this.config!.variant;
    const who = this.who(r.shooter);
    const knocked = r.knocked.map((k) => this.seat(k).name).join(' & ');
    if (r.won > 0) this.sfx.win(r.won);
    if (r.decided) return;
    if (r.won > 0 && r.again) this.hud.toast(`+${r.won} marble${r.won > 1 ? 's' : ''}! Shoot again`, 'good');
    else if (r.won > 0) {
      this.hud.toast(`+${r.won}, but ${who === 'You' ? 'your' : `${who}'s`} goli ${v === 'ring' ? 'left the ring' : 'fell in'}`, 'info', 1900);
    } else if (r.shooterLost) {
      this.sfx.miss();
      this.hud.toast(v === 'ring' ? `${who === 'You' ? 'Your' : `${who}'s`} goli rolled out` : `${who === 'You' ? 'Your' : `${who}'s`} goli fell in the pit!`, 'bad');
    } else if (knocked) {
      this.hud.toast(`Knocked ${knocked}'s goli out`, 'info');
    } else {
      this.sfx.miss();
      this.hud.toast(who === 'You' ? 'Missed' : `${who} missed`, 'info', 1000);
    }
  }

  private async endGame() {
    const m = this.match!;
    const token = this.token;
    this.hud.setHint(null);
    await sleep(900);
    if (token !== this.token) return;
    const names = m.winners.map((i) => this.who(i));
    let title: string;
    if (names.length > 1) title = `Tie: ${names.join(' & ')}`;
    else if (names[0] === 'You') title = 'You win the marbles!';
    else title = `${names[0]} wins!`;
    if (this.config!.mode === 'solo' && !m.winners.some((i) => !this.isBot(i))) this.sfx.miss();
    else this.sfx.fanfare();
    this.hud.showEnd(m, title);
  }

  // ---- aiming helpers -------------------------------------------------------

  /** Where a ball should be drawn right now. */
  private shooterPos(p: number): THREE.Vector3 | null {
    const sim = this.sim!;
    const i = sim.shooterIndex(p);
    const s = this.curr[i]!;
    if (s.status === 'ground') return new THREE.Vector3(s.pos.x, s.pos.y, s.pos.z);
    if (s.status !== 'hand') return null;
    let a = this.places[p]!;
    if (this.placeAnim?.player === p) {
      const t = Math.min(1, (performance.now() - this.placeAnim.t0) / this.placeAnim.dur);
      a = this.placeAnim.from + (this.placeAnim.to - this.placeAnim.from) * ease(t);
    }
    const r = launchRadius(this.config!.variant);
    return new THREE.Vector3(Math.cos(a) * r, SHOOTER.radius, Math.sin(a) * r);
  }

  private target(p: number): AimTarget | null {
    const pos = this.shooterPos(p);
    if (!pos) return null;
    return { pos, radius: SHOOTER.radius, inHand: this.sim!.shooterInHand(p), launchRadius: launchRadius(this.config!.variant) };
  }

  private humanTarget(): AimTarget | null {
    if (this.phase !== 'aim' || !this.match || this.isBot(this.match.turn)) return null;
    return this.target(this.match.turn);
  }

  private obstacles(): Obstacle[] {
    if (!this.sim || !this.match) return [];
    const me = this.sim.shooterIndex(this.match.turn);
    return this.curr.flatMap((s, i) =>
      s.status === 'ground' && i !== me ? [{ x: s.pos.x, z: s.pos.z, r: i < this.sim!.marbles ? MARBLE.radius : SHOOTER.radius }] : [],
    );
  }

  // ---- loop -----------------------------------------------------------------

  private frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;

    if (this.phase === 'moving' && this.sim) {
      this.acc += dt;
      while (this.acc >= DT) {
        this.prev = this.curr;
        const ev = this.sim.step();
        for (const h of ev.hits) this.sfx.click(h.speed);
        for (const b of ev.bank) this.sfx.thud(b.speed);
        if (ev.drops.length) this.sfx.drop();
        this.curr = this.sim.states();
        this.acc -= DT;
        if (!this.sim.moving) {
          this.settle();
          break;
        }
      }
    }
    if (this.sim) this.drawBalls(this.phase === 'moving' ? this.acc / DT : 1, now);
    this.updateCamera(dt);
    this.aimer.tick();
    this.renderer.render(this.scene, this.camera);
  }

  private drawBalls(alpha: number, now: number) {
    const sim = this.sim!;
    const m = this.match!;
    const qa = new THREE.Quaternion();
    const qb = new THREE.Quaternion();
    const showHand = this.phase === 'aim' || this.phase === 'bot';
    this.views.forEach((v, i) => {
      const s = this.curr[i]!;
      const fade = this.fading.get(i);
      if (fade) {
        const t = (now - fade.t0) / FADE_MS;
        if (t >= 1) {
          this.fading.delete(i);
        } else {
          v.root.visible = true;
          v.root.position.copy(fade.pos).setY(fade.pos.y + t * 1.5);
          v.root.scale.setScalar(1 - ease(t));
          return;
        }
      }
      v.root.scale.setScalar(1);
      if (s.status === 'ground') {
        const p = this.prev[i]!;
        v.root.visible = true;
        v.root.position.set(
          p.pos.x + (s.pos.x - p.pos.x) * alpha,
          p.pos.y + (s.pos.y - p.pos.y) * alpha,
          p.pos.z + (s.pos.z - p.pos.z) * alpha,
        );
        qa.set(p.rot.x, p.rot.y, p.rot.z, p.rot.w);
        qb.set(s.rot.x, s.rot.y, s.rot.z, s.rot.w);
        v.root.quaternion.copy(qa.slerp(qb, alpha));
      } else if (s.status === 'hand' && showHand && i === sim.shooterIndex(m.turn)) {
        v.root.visible = true;
        v.root.position.copy(this.shooterPos(m.turn)!);
      } else {
        v.root.visible = false;
      }
    });

    // Turn marker and bot ghost aim.
    const ring = this.world.turnRing;
    const t = showHand ? this.target(m.turn) : null;
    ring.visible = !!t && !this.aimer.active;
    if (t) {
      ring.position.set(t.pos.x, 0.05, t.pos.z);
      const pulse = 1 + Math.sin(now / 220) * 0.08;
      ring.scale.setScalar(pulse);
      (ring.material as THREE.MeshBasicMaterial).color.set(this.seat(m.turn).color);
    }
    if (this.botAim && t) {
      const d = this.botAim.decision.shot;
      const k = (now - this.botAim.t0) / BOT_AIM_MS;
      this.aimer.showGhostAim(t, d.angle / SHOT.angleScale, d.power / SHOT.powerScale, ease(Math.min(1, k * 1.25)));
    }
  }

  private updateCamera(dt: number) {
    const target = this.overhead ? 89 : 58;
    this.camAngle += (target - this.camAngle) * Math.min(1, dt * 6);
    const variant = this.config?.variant ?? 'ring';
    const R = launchRadius(variant) + 2.5;
    const elev = THREE.MathUtils.degToRad(this.camAngle);
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const aspect = this.camera.aspect;
    // Fit the circle across, and into the part of the screen between the HUD
    // at the top and some room at the bottom for dragging back.
    const usable = 1 - TOP_MARGIN - BOTTOM_MARGIN;
    const dW = R / (tanV * aspect);
    const dH = (R * (Math.sin(elev) + 0.3 * Math.cos(elev))) / (tanV * usable);
    const d = Math.max(dW, dH);
    this.camera.position.set(0, d * Math.sin(elev), d * Math.cos(elev));
    this.camera.lookAt(0, 0, 0);
    // Shift the picture so the circle's centre sits in the middle of the usable band.
    const h = innerHeight;
    const shift = ((BOTTOM_MARGIN - TOP_MARGIN) / 2) * h;
    this.camera.setViewOffset(innerWidth, h, 0, shift, innerWidth, h);
  }

  private resize() {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Dev/QA: current state for console poking. */
  debugState() {
    return { phase: this.phase, match: this.match, hash: this.sim?.hash() };
  }
}
