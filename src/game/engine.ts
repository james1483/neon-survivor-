import { audio } from './audio';
import {
  ARENA_SHORT_SIDE,
  BOSS_EVERY,
  DIFFICULTY,
  ENEMIES,
  MAX_ENEMIES,
  POWERS,
  TIMED_POWERS,
  WAVE_DURATION,
  type DifficultyConfig,
  type EnemyKind,
  type PowerKind,
  type TimedPower,
  type WeaponKind,
} from './config';
import type { Difficulty, Quality, RunResult } from '../lib/storage';
import type { UpgradeId } from './upgrades';
import { CHARACTERS, SKINS, skinPalette, type CharacterId, type CharacterStats, type SkinId, type SkinPalette } from './characters';
import { drawShip, hexRgb } from './ship';

/* ================================================================== */
/* Public types                                                       */
/* ================================================================== */

export interface ActiveEffect {
  kind: TimedPower;
  remaining: number;
  duration: number;
}

export type Phase = 'countdown' | 'playing' | 'dying' | 'over';

export interface HudState {
  phase: Phase;
  score: number;
  hp: number;
  maxHp: number;
  time: number;
  wave: number;
  waveProgress: number;
  kills: number;
  credits: number;
  weapon: { kind: WeaponKind; remaining: number; duration: number } | null;
  combo: number;
  comboMul: number;
  dashReady: number; // 0..1
  effects: ActiveEffect[];
  bossHp: number | null; // 0..1 when a boss is alive
  fps: number;
}

export interface GameOptions {
  difficulty: Difficulty;
  quality: Quality;
  screenShake: boolean;
  upgrades: Record<UpgradeId, number>;
  character?: CharacterId;
  skin?: SkinId;
}

export interface GameCallbacks {
  onHud: (hud: HudState) => void;
  onGameOver: (result: RunResult) => void;
}

/* ================================================================== */
/* Internal entity types                                              */
/* ================================================================== */

interface Player {
  x: number; y: number; vx: number; vy: number; r: number;
  hp: number; maxHp: number;
  invuln: number;
  dashTime: number; dashCd: number; dashX: number; dashY: number;
  facing: number;
  fireCd: number;
  hurtFlash: number;
}

interface Enemy {
  kind: EnemyKind;
  x: number; y: number; vx: number; vy: number; r: number;
  hp: number; maxHp: number; speed: number; damage: number; score: number; color: string;
  age: number; state: number; stateT: number;
  aimX: number; aimY: number;
  seed: number; side: number;
  hitFlash: number; contactCd: number; bladeCd: number;
  shootT: number; summonT: number; burstT: number;
  angle: number;
  dead: boolean;
}

interface Bullet {
  x: number; y: number; vx: number; vy: number; r: number; life: number; damage: number; dead: boolean;
  pierce: number; homing: boolean; blast: number; color: string; w: number; trail: number; hit: Enemy[];
}
interface Bolt { pts: number[][]; life: number; maxLife: number; color: string; dead: boolean }
interface EnemyBullet { x: number; y: number; vx: number; vy: number; r: number; life: number; damage: number; dead: boolean }
interface Pickup { kind: PowerKind | 'shard'; x: number; y: number; vx: number; vy: number; r: number; life: number; value: number; age: number; dead: boolean }
/** kind: 0 = glowing dot, 1 = spark streak, 2 = spinning debris shard */
interface Particle { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: string; drag: number; dead: boolean; kind: number; rot: number; vr: number }
interface FloatText { x: number; y: number; text: string; color: string; life: number; size: number; dead: boolean }
interface Ring { x: number; y: number; r: number; maxR: number; life: number; maxLife: number; color: string; width: number; dead: boolean }
interface Banner { text: string; sub: string; color: string; t: number; dur: number }

/* ================================================================== */
/* Helpers                                                            */
/* ================================================================== */

const TAU = Math.PI * 2;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

function compact<T extends { dead: boolean }>(arr: T[]): void {
  let j = 0;
  for (let i = 0; i < arr.length; i++) if (!arr[i].dead) arr[j++] = arr[i];
  arr.length = j;
}

function pickWeighted<T>(items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [item, w] of items) {
    r -= w;
    if (r <= 0) return item;
  }
  return items[items.length - 1][0];
}

const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};
const DASH_KEYS = new Set(['Space', 'ShiftLeft', 'ShiftRight']);

/* ================================================================== */
/* Game                                                               */
/* ================================================================== */

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cb: GameCallbacks;
  private opts: GameOptions;
  private diff: DifficultyConfig;

  // viewport
  private W = 960;
  private H = 640;
  private dpr = 1;
  private scale = 1;
  private bg: HTMLCanvasElement | null = null;
  private bgBase: HTMLCanvasElement | null = null;
  private bgAge = 99;
  private lastBgClock = 0;
  private fillCache = new Map<string, string>();
  private glowCache = new Map<string, HTMLCanvasElement>();

  // loop
  private raf = 0;
  private last = 0;
  private running = false;
  private paused = false;
  private destroyed = false;
  private fpsFrames = 0;
  private fpsTime = 0;
  private fps = 60;
  /** Set automatically when the frame rate sags: drops the most expensive cosmetic extras. */
  private lite = false;
  private slowFor = 0;
  private fastFor = 0;
  private hudTimer = 0;
  private clock = 0; // visual time, advances even during countdown

  // input
  private keys = new Set<string>();
  private joyX = 0;
  private joyY = 0;
  private dashQueued = false;

  // state
  private phase: Phase = 'countdown';
  private countdown = 3;
  private player!: Player;
  private enemies: Enemy[] = [];
  private bullets: Bullet[] = [];
  private enemyBullets: EnemyBullet[] = [];
  private pickups: Pickup[] = [];
  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private rings: Ring[] = [];
  private banner: Banner | null = null;
  private effects: Record<TimedPower, number> = { shield: 0, rapid: 0, spread: 0, speed: 0, magnet: 0, multi: 0, freeze: 0, blades: 0 };

  private time = 0;
  private wave = 1;
  private waveTime = 0;
  private score = 0;
  private kills = 0;
  private combo = 0;
  private comboTimer = 0;
  private maxCombo = 0;
  private weapon: { kind: WeaponKind; t: number; dur: number } | null = null;
  private bolts: Bolt[] = [];
  private bladeAngle = 0;
  private slowmo = 0;
  private credits = 0;
  private spawnTimer = 1.2;
  private powerTimer = 12;
  private shake = 0;
  private deathTimer = 0;
  private gameOverSent = false;

  // run statistics for the progression system
  private stat = {
    bossKills: 0, powerups: 0, weapons: 0, shards: 0, dashes: 0, damageTaken: 0, cleanWave: 0,
    weaponKinds: new Set<WeaponKind>(), killsByKind: {} as Partial<Record<EnemyKind, number>>,
  };

  // presentation
  private flash = 0;
  private flashColor = '#ffffff';
  private hitStop = 0;
  private zoom = 0;
  private dust: { x: number; y: number; z: number; p: number }[] = [];
  private trail: { x: number; y: number; life: number }[] = [];

  constructor(canvas: HTMLCanvasElement, opts: GameOptions, cb: GameCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not supported in this browser.');
    this.ctx = ctx;
    this.cb = cb;
    this.opts = { ...opts };
    this.diff = DIFFICULTY[opts.difficulty];
    for (let i = 0; i < 70; i++) this.dust.push({ x: Math.random(), y: Math.random(), z: rand(0.2, 1), p: rand(0, TAU) });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.resize();
    this.reset();
    this.render();
  }

  /* --------------------------- lifecycle --------------------------- */

  start(): void {
    if (this.running || this.destroyed) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    audio.setIntensity(0);
    audio.setMusic(true);
  }

  restart(opts?: Partial<GameOptions>): void {
    if (opts) this.setOptions(opts);
    this.reset();
    this.paused = false;
    this.last = performance.now();
    audio.setIntensity(0);
    audio.setMusic(true);
    if (!this.running) this.start();
  }

  pause(): void {
    if (this.paused || this.phase === 'over') return;
    this.paused = true;
    this.keys.clear();
    this.joyX = this.joyY = 0;
    audio.setMusic(false);
    this.emitHud();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.last = performance.now();
    audio.setMusic(this.phase !== 'over' && this.phase !== 'dying');
  }

  get isPaused(): boolean {
    return this.paused;
  }

  destroy(): void {
    this.destroyed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    audio.setMusic(false);
  }

  setOptions(opts: Partial<GameOptions>): void {
    const qualityChanged = opts.quality && opts.quality !== this.opts.quality;
    this.opts = { ...this.opts, ...opts };
    this.diff = DIFFICULTY[this.opts.difficulty];
    if (qualityChanged) this.resize();
  }

  /* ----------------------------- input ----------------------------- */

  setJoystick(x: number, y: number): void {
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    this.joyX = x;
    this.joyY = y;
  }

  dash(): void {
    this.dashQueued = true;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (MOVE_KEYS[e.code] || DASH_KEYS.has(e.code)) {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      e.preventDefault();
      if (DASH_KEYS.has(e.code) && !e.repeat) this.dashQueued = true;
      this.keys.add(e.code);
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
  };

  /* ------------------------------ setup ---------------------------- */

  resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const cssW = Math.max(1, Math.floor(rect.width));
    const cssH = Math.max(1, Math.floor(rect.height));
    const maxDpr = this.opts.quality === 'high' ? 2 : 1.25;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.canvas.width = Math.floor(cssW * this.dpr);
    this.canvas.height = Math.floor(cssH * this.dpr);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;

    const shortCss = Math.min(cssW, cssH);
    const short = shortCss < 520 ? 600 : ARENA_SHORT_SIDE;
    if (cssW >= cssH) {
      this.H = short;
      this.W = (short * cssW) / cssH;
    } else {
      this.W = short;
      this.H = (short * cssH) / cssW;
    }
    this.scale = (cssW / this.W) * this.dpr;
    this.buildBackground();
    if (this.player) {
      this.player.x = clamp(this.player.x, this.player.r, this.W - this.player.r);
      this.player.y = clamp(this.player.y, this.player.r, this.H - this.player.r);
    }
    if (this.paused || !this.running) this.render();
  }

  private reset(): void {
    const maxHp = Math.max(40, 100 + 10 * this.lvl('hull') + this.cs().hp);
    this.player = {
      x: this.W / 2, y: this.H / 2, vx: 0, vy: 0, r: 13,
      hp: maxHp, maxHp, invuln: 0,
      dashTime: 0, dashCd: 0, dashX: 1, dashY: 0,
      facing: -Math.PI / 2, fireCd: 0.4, hurtFlash: 0,
    };
    this.enemies = [];
    this.bullets = [];
    this.enemyBullets = [];
    this.pickups = [];
    this.particles = [];
    this.texts = [];
    this.rings = [];
    this.banner = null;
    for (const k of TIMED_POWERS) this.effects[k] = 0;
    this.effects.shield = this.lvl('shield') * 2;
    this.credits = 0;
    this.weapon = null;
    this.bolts = [];
    this.bladeAngle = 0;
    this.slowmo = 0;
    this.time = 0;
    this.wave = 1;
    this.waveTime = 0;
    this.score = 0;
    this.kills = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.spawnTimer = 1.0;
    this.powerTimer = 9;
    this.shake = 0;
    this.deathTimer = 0;
    this.gameOverSent = false;
    this.stat = {
      bossKills: 0, powerups: 0, weapons: 0, shards: 0, dashes: 0, damageTaken: 0, cleanWave: 0,
      weaponKinds: new Set<WeaponKind>(), killsByKind: {},
    };
    this.flash = 0;
    this.hitStop = 0;
    this.zoom = 0;
    this.trail = [];
    this.phase = 'countdown';
    this.countdown = 3;
    this.dashQueued = false;
    this.emitHud();
  }

  private buildBackground(): void {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const W = this.W;
    const H = this.H;
    const grad = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H / 2, Math.max(W, H) * 0.75);
    grad.addColorStop(0, '#16103a');
    grad.addColorStop(0.45, '#0c0a26');
    grad.addColorStop(1, '#04030b');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    // fine grid + major lines
    const step = 40;
    const hair = 1 / (this.scale / this.dpr);
    for (let x = 0; x <= W; x += step) {
      const major = x % (step * 4) === 0;
      g.lineWidth = major ? hair * 1.4 : hair;
      g.strokeStyle = major ? 'rgba(140,100,255,0.2)' : 'rgba(124,92,255,0.065)';
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    for (let y = 0; y <= H; y += step) {
      const major = y % (step * 4) === 0;
      g.lineWidth = major ? hair * 1.4 : hair;
      g.strokeStyle = major ? 'rgba(0,229,255,0.15)' : 'rgba(0,229,255,0.05)';
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }

    // neon arena frame: wide soft glow, then a crisp gradient tube
    const frame = g.createLinearGradient(0, 0, W, H);
    frame.addColorStop(0, '#ff3df2');
    frame.addColorStop(0.5, '#7c5cff');
    frame.addColorStop(1, '#00e5ff');
    g.strokeStyle = frame;
    for (const [w, a] of [[18, 0.06], [9, 0.12], [4, 0.35], [1.6, 1]] as const) {
      g.globalAlpha = a;
      g.lineWidth = w;
      g.strokeRect(1, 1, W - 2, H - 2);
    }
    g.globalAlpha = 1;
    // inner edge glow
    for (const [x0, y0, x1, y1, col] of [
      [0, 0, 0, 60, 'rgba(255,61,242,0.14)'],
      [0, H, 0, H - 60, 'rgba(0,229,255,0.12)'],
    ] as const) {
      const eg = g.createLinearGradient(x0, y0, x1, y1);
      eg.addColorStop(0, col);
      eg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = eg;
      g.fillRect(0, Math.min(y0, y1), W, 60);
    }
    // corner brackets
    g.strokeStyle = '#ffffff';
    g.globalAlpha = 0.7;
    g.lineWidth = 2;
    const L = 26;
    const m = 10;
    for (const [cx, cy, dx, dy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
      g.beginPath();
      g.moveTo(cx, cy + dy * L);
      g.lineTo(cx, cy);
      g.lineTo(cx + dx * L, cy);
      g.stroke();
    }
    g.globalAlpha = 1;
    this.bgBase = c;
    const live = document.createElement('canvas');
    live.width = c.width;
    live.height = c.height;
    this.bg = live;
    this.bgAge = 99;
  }

  /**
   * Re-compose the background (static grid + drifting nebulae) a few times a second.
   * The nebulae move slowly, so this keeps them animated for the cost of a single
   * full-screen blit per frame.
   */
  private refreshBackground(dt: number): void {
    if (!this.bg || !this.bgBase) return;
    this.bgAge += dt;
    const high = this.opts.quality === 'high';
    if (this.bgAge < (high ? 0.12 : 0.5)) return;
    this.bgAge = 0;
    const g = this.bg.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.drawImage(this.bgBase, 0, 0);
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const W = this.W;
    const H = this.H;
    const t = this.clock;
    const danger = clamp((this.wave - 1) / 12, 0, 1);
    const boss = this.enemies.some((e) => e.kind === 'boss' && !e.dead);
    const blobs: [string, number, number, number, number][] = [
      ['#7c5cff', 0.22, 0.3, 0.75, 0.13],
      [boss ? '#ff4d5e' : '#ff3df2', 0.78, 0.7, 0.65, 0.1 + danger * 0.05 + (boss ? 0.06 : 0)],
      ['#00b8ff', 0.62, 0.18, 0.55, 0.08],
      ['#3d6bff', 0.25, 0.82, 0.6, 0.08],
    ];
    g.globalCompositeOperation = 'lighter';
    blobs.forEach(([col, bx, by, size, a], i) => {
      const x = W * (bx + Math.sin(t * 0.05 + i * 1.7) * 0.07);
      const y = H * (by + Math.cos(t * 0.04 + i * 2.3) * 0.07);
      const r = Math.max(W, H) * size * (1 + Math.sin(t * 0.3 + i) * 0.05);
      g.globalAlpha = a;
      g.drawImage(this.glow(col), x - r, y - r, r * 2, r * 2);
    });
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  private glow(color: string): HTMLCanvasElement {
    let c = this.glowCache.get(color);
    if (!c) {
      c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, color);
      grad.addColorStop(0.25, color + 'aa');
      grad.addColorStop(1, color + '00');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      this.glowCache.set(color, c);
    }
    return c;
  }

  /* ------------------------------ loop ----------------------------- */

  private loop = (now: number) => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.loop);
    const real = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.paused) return;
    if (this.hitStop > 0) {
      // a few frozen frames sell the impact of big kills
      this.hitStop = Math.max(0, this.hitStop - real);
      this.render();
      return;
    }
    if (this.slowmo > 0) this.slowmo = Math.max(0, this.slowmo - real);
    const frame = real * (this.slowmo > 0 ? 0.35 : 1);

    this.fpsFrames++;
    this.fpsTime += frame;
    if (this.fpsTime >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
      if (this.phase === 'playing') {
        if (this.fps < 50) { this.slowFor += this.fpsTime; this.fastFor = 0; }
        else if (this.fps >= 58) { this.fastFor += this.fpsTime; this.slowFor = 0; }
        if (!this.lite && this.slowFor > 1.5) this.lite = true;
        else if (this.lite && this.fastFor > 6 && this.enemies.length < 60) this.lite = false;
      }
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    // sub-step so fast bullets never tunnel through small enemies
    const steps = Math.max(1, Math.ceil(frame / (1 / 120)));
    const dt = frame / steps;
    for (let i = 0; i < steps; i++) this.update(dt);
    this.render();

    this.hudTimer -= frame;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1 / 15;
      this.emitHud();
    }
  };

  private emitHud(): void {
    const boss = this.enemies.find((e) => e.kind === 'boss' && !e.dead);
    const p = this.player;
    const dashTotal = this.dashTime();
    this.cb.onHud({
      phase: this.phase,
      score: Math.floor(this.score),
      hp: Math.max(0, p.hp),
      maxHp: p.maxHp,
      time: this.time,
      wave: this.wave,
      waveProgress: clamp(this.waveTime / WAVE_DURATION, 0, 1),
      kills: this.kills,
      credits: Math.floor(this.credits),
      weapon: this.weapon ? { kind: this.weapon.kind, remaining: this.weapon.t, duration: this.weapon.dur } : null,
      combo: this.combo,
      comboMul: this.comboMul(),
      dashReady: 1 - clamp(p.dashCd / dashTotal, 0, 1),
      effects: TIMED_POWERS.filter((k) => this.effects[k] > 0).map((k) => ({
        kind: k,
        remaining: this.effects[k],
        duration: POWERS[k].duration,
      })),
      bossHp: boss ? boss.hp / boss.maxHp : null,
      fps: this.fps,
    });
  }

  private comboMul(): number {
    return 1 + Math.min(this.combo, 40) * 0.05;
  }

  /* ----------------------------- update ---------------------------- */

  private update(dt: number): void {
    this.clock += dt;
    this.shake = Math.max(0, this.shake - dt * 30);
    this.flash = Math.max(0, this.flash - dt * 2.8);
    this.zoom *= Math.pow(0.002, dt);
    if (this.zoom < 0.0005) this.zoom = 0;

    if (this.phase === 'countdown') {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before && after > 0) audio.play('countdown');
      if (before > 0 && after <= 0) {
        audio.play('go');
        this.phase = 'playing';
        this.showBanner('WAVE 1', 'Survive. Collect. Overcome.', '#00e5ff');
      }
      this.updatePlayer(dt);
    } else if (this.phase === 'playing') {
      this.time += dt;
      this.waveTime += dt;
      this.addScore(5 * dt, false);
      this.updateWaves(dt);
      this.updatePlayer(dt);
      this.updateFiring(dt);
      this.updateBlades(dt);
      this.updateEnemies(dt);
      this.updateBullets(dt);
      this.updateEnemyBullets(dt);
      this.updatePickups(dt);
      this.updateEffects(dt);
    } else if (this.phase === 'dying') {
      this.deathTimer -= dt;
      this.updateEnemies(dt * 0.25);
      if (this.deathTimer <= 0 && !this.gameOverSent) {
        this.gameOverSent = true;
        this.phase = 'over';
        this.emitHud();
        this.cb.onGameOver({
          score: Math.floor(this.score),
          time: this.time,
          wave: this.wave,
          kills: this.kills,
          maxCombo: this.maxCombo,
          credits: Math.floor(this.credits),
          difficulty: this.opts.difficulty,
          character: this.opts.character ?? 'vanguard',
          bossKills: this.stat.bossKills,
          powerups: this.stat.powerups,
          weapons: this.stat.weapons,
          weaponKinds: [...this.stat.weaponKinds],
          shards: this.stat.shards,
          dashes: this.stat.dashes,
          damageTaken: Math.round(this.stat.damageTaken),
          cleanWave: this.stat.damageTaken > 0 ? this.stat.cleanWave : this.wave,
          killsByKind: { ...this.stat.killsByKind },
        });
      }
    }

    this.updateParticles(dt);
    if (this.banner) {
      this.banner.t += dt;
      if (this.banner.t > this.banner.dur) this.banner = null;
    }
  }

  private updateWaves(dt: number): void {
    const bossAlive = this.enemies.some((e) => e.kind === 'boss' && !e.dead);
    if (this.waveTime >= WAVE_DURATION && !bossAlive) {
      const bonus = 100 * this.wave;
      this.addScore(bonus, false);
      this.addCredits(3 * this.wave);
      this.wave++;
      this.waveTime = 0;
      if (this.stat.damageTaken <= 0) this.stat.cleanWave = this.wave;
      audio.setIntensity(Math.floor((this.wave - 1) / 2));
      if (this.wave % BOSS_EVERY === 0) {
        this.showBanner(`WAVE ${this.wave}`, 'Warning: The Overseer approaches', '#ff4d5e');
        audio.play('boss');
        this.spawnEnemy('boss');
      } else {
        this.showBanner(`WAVE ${this.wave}`, `Wave cleared · +${Math.round(bonus * this.diff.scoreMultiplier)} bonus`, '#00e5ff');
        audio.play('wave');
      }
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const ramp = 1 - 0.3 * (this.waveTime / WAVE_DURATION);
      let interval = Math.max(0.2, 1.05 * Math.pow(0.88, this.wave - 1)) * ramp / this.diff.spawnRate;
      if (bossAlive) interval *= 1.8;
      this.spawnTimer = interval;
      if (this.enemies.length < MAX_ENEMIES) this.spawnWaveEnemy();
    }

    this.powerTimer -= dt;
    if (this.powerTimer <= 0) {
      this.powerTimer = rand(9, 14);
      const x = rand(60, this.W - 60);
      const y = rand(60, this.H - 60);
      this.spawnPower(this.randomPower(), x, y);
    }
  }

  private spawnWaveEnemy(): void {
    const options: [EnemyKind, number][] = [];
    for (const kind of Object.keys(ENEMIES) as EnemyKind[]) {
      const cfg = ENEMIES[kind];
      if (cfg.weight <= 0 || this.wave < cfg.fromWave) continue;
      if (kind === 'spinner' && this.enemies.filter((x) => x.kind === 'spinner').length >= 2 + Math.floor(this.wave / 4)) continue;
      options.push([kind, cfg.weight]);
    }
    const kind = pickWeighted(options);
    if (kind === 'swarm') {
      const count = Math.min(4 + Math.floor(this.wave / 2), 10);
      const edge = Math.floor(Math.random() * 4);
      const pos = this.edgePoint(edge, 20);
      for (let i = 0; i < count; i++) {
        this.spawnEnemy('swarm', pos.x + rand(-40, 40), pos.y + rand(-40, 40));
      }
    } else if (kind === 'spinner') {
      const e = this.spawnEnemy('spinner');
      const a = Math.atan2(rand(this.H * 0.25, this.H * 0.75) - e.y, rand(this.W * 0.25, this.W * 0.75) - e.x);
      e.vx = Math.cos(a) * e.speed;
      e.vy = Math.sin(a) * e.speed;
    } else if (kind === 'orbiter') {
      const e = this.spawnEnemy('orbiter');
      e.angle = Math.atan2(e.y - this.player.y, e.x - this.player.x);
      e.aimX = 260;
      e.stateT = rand(3.5, 5.5);
    } else if (kind === 'pulsar') {
      const e = this.spawnEnemy('pulsar');
      e.aimX = rand(this.W * 0.15, this.W * 0.85);
      e.aimY = rand(this.H * 0.15, this.H * 0.85);
      e.shootT = rand(1.2, 2.2);
    } else {
      this.spawnEnemy(kind);
    }
  }

  private edgePoint(edge: number, margin: number): { x: number; y: number } {
    switch (edge) {
      case 0: return { x: rand(0, this.W), y: -margin };
      case 1: return { x: this.W + margin, y: rand(0, this.H) };
      case 2: return { x: rand(0, this.W), y: this.H + margin };
      default: return { x: -margin, y: rand(0, this.H) };
    }
  }

  private spawnEnemy(kind: EnemyKind, x?: number, y?: number): Enemy {
    const cfg = ENEMIES[kind];
    if (x === undefined || y === undefined) {
      const p = this.edgePoint(Math.floor(Math.random() * 4), cfg.radius + 20);
      x = p.x;
      y = p.y;
    }
    const waveHp = 1 + (this.wave - 1) * 0.12;
    const waveSpeed = 1 + Math.min(0.5, (this.wave - 1) * 0.035);
    let hp = Math.ceil(cfg.hp * waveHp * this.diff.enemyHealth);
    if (kind === 'boss') hp = Math.round(cfg.hp * (1 + (this.wave / BOSS_EVERY - 1) * 0.6) * this.diff.enemyHealth);
    const e: Enemy = {
      kind, x, y, vx: 0, vy: 0, r: cfg.radius,
      hp, maxHp: hp,
      speed: cfg.speed * (kind === 'boss' ? 1 : waveSpeed) * this.diff.enemySpeed,
      damage: cfg.damage, score: cfg.score, color: cfg.color,
      age: 0, state: 0, stateT: rand(1.5, 2.5),
      aimX: 0, aimY: 0, seed: Math.random() * TAU, side: Math.random() < 0.5 ? -1 : 1,
      hitFlash: 0, contactCd: 0, bladeCd: 0,
      shootT: rand(1.5, 2.5), summonT: 6, burstT: 2,
      angle: 0, dead: false,
    };
    this.enemies.push(e);
    return e;
  }

  private randomPower(): PowerKind {
    const p = this.player;
    const opts: [PowerKind, number][] = (Object.keys(POWERS) as PowerKind[]).map((k) => {
      let w = POWERS[k].weight;
      if (k === 'health') w *= p.hp < p.maxHp * 0.4 ? 3 : p.hp >= p.maxHp ? 0.2 : 1;
      if (k === 'nova') w *= this.enemies.length > 25 ? 2.5 : 1;
      return [k, w];
    });
    return pickWeighted(opts);
  }

  private spawnPower(kind: PowerKind, x: number, y: number): void {
    this.pickups.push({ kind, x, y, vx: 0, vy: 0, r: 14, life: 12, value: 0, age: 0, dead: false });
    this.rings.push({ x, y, r: 0, maxR: 36, life: 0.5, maxLife: 0.5, color: POWERS[kind].color, width: 2, dead: false });
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    let ix = 0;
    let iy = 0;
    for (const code of this.keys) {
      const v = MOVE_KEYS[code];
      if (v) {
        ix += v[0];
        iy += v[1];
      }
    }
    const km = Math.hypot(ix, iy);
    if (km > 0) {
      ix /= km;
      iy /= km;
    } else {
      ix = this.joyX;
      iy = this.joyY;
    }
    const mag = Math.hypot(ix, iy);
    if (mag > 0.1) p.facing = Math.atan2(iy, ix);

    p.dashCd = Math.max(0, p.dashCd - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    p.hurtFlash = Math.max(0, p.hurtFlash - dt * 2.5);

    if (this.dashQueued) {
      this.dashQueued = false;
      if (p.dashCd <= 0 && this.phase === 'playing') {
        const dx = mag > 0.1 ? ix / mag : Math.cos(p.facing);
        const dy = mag > 0.1 ? iy / mag : Math.sin(p.facing);
        p.dashX = dx;
        p.dashY = dy;
        p.dashTime = 0.17;
        p.dashCd = this.dashTime();
        audio.play('dash');
        this.stat.dashes++;
        const pal = this.palette();
        this.rings.push({ x: p.x, y: p.y, r: 4, maxR: 46, life: 0.35, maxLife: 0.35, color: pal.primary, width: 2.5, dead: false });
      }
    }

    const speed = 270 * (this.effects.speed > 0 ? 1.45 : 1) * (1 + 0.04 * this.lvl('engine')) * this.cs().speed;
    if (p.dashTime > 0) {
      p.dashTime -= dt;
      p.vx = p.dashX * speed * 3.4;
      p.vy = p.dashY * speed * 3.4;
      if (Math.random() < 0.9) this.particle(p.x, p.y, rand(-30, 30), rand(-30, 30), 0.35, 4, this.palette().primary, 4);
    } else {
      const k = Math.min(1, dt * 14);
      p.vx += (ix * speed - p.vx) * k;
      p.vy += (iy * speed - p.vy) * k;
    }
    p.x = clamp(p.x + p.vx * dt, p.r, this.W - p.r);
    p.y = clamp(p.y + p.vy * dt, p.r, this.H - p.r);

    // engine exhaust
    if (mag > 0.1 && Math.random() < dt * 40 && this.opts.quality === 'high') {
      const bx = p.x - Math.cos(p.facing) * p.r;
      const by = p.y - Math.sin(p.facing) * p.r;
      this.particle(bx, by, -Math.cos(p.facing) * 80 + rand(-20, 20), -Math.sin(p.facing) * 80 + rand(-20, 20), 0.3, 2.5, this.palette().trail, 3);
    }

    // ribbon trail sampled from the ship's path
    for (const t of this.trail) t.life -= dt;
    while (this.trail.length && this.trail[0].life <= 0) this.trail.shift();
    const lastT = this.trail[this.trail.length - 1];
    if (!lastT || Math.hypot(lastT.x - p.x, lastT.y - p.y) > 4) this.trail.push({ x: p.x, y: p.y, life: 0.32 });
    if (this.trail.length > 40) this.trail.shift();
  }

  private newBullet(a: number, speed: number, o: Partial<Bullet> = {}): Bullet {
    const p = this.player;
    const b: Bullet = {
      x: p.x + Math.cos(a) * p.r, y: p.y + Math.sin(a) * p.r,
      vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      r: 4, life: 0.85, damage: 1, dead: false,
      pierce: 0, homing: false, blast: 0, color: this.palette().primary, w: 3.2, trail: 0.022, hit: [],
      ...o,
    };
    b.damage *= this.cs().damage;
    return b;
  }

  private updateFiring(dt: number): void {
    const p = this.player;
    p.fireCd -= dt;
    if (p.fireCd > 0) return;

    const w = this.weapon ? this.weapon.kind : null;
    const range = w === 'scatter' ? 300 : w === 'arc' ? 260 : 520;
    let target: Enemy | null = null;
    let best = range * range;
    for (const e of this.enemies) {
      if (e.dead || e.x < -10 || e.y < -10 || e.x > this.W + 10 || e.y > this.H + 10) continue;
      const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
      if (d < best) {
        best = d;
        target = e;
      }
    }
    if (!target) {
      p.fireCd = 0.05;
      return;
    }
    // lead the target slightly
    const dist = Math.sqrt(best);
    const tt = dist / (w === 'rail' ? 1500 : w === 'missile' ? 520 : 780);
    const ang = Math.atan2(target.y + target.vy * tt - p.y, target.x + target.vx * tt - p.x);
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    let cd = 0.3;

    if (w === 'rail') {
      this.bullets.push(this.newBullet(ang, 1500, { r: 6, life: 0.7, damage: 40, pierce: 999, color: '#ff5c8a', w: 5, trail: 0.05 }));
      this.burst(p.x + cos * p.r * 1.5, p.y + sin * p.r * 1.5, '#ff5c8a', 12, 280);
      p.vx -= cos * 140;
      p.vy -= sin * 140;
      this.shakeBy(5);
      audio.play('rail');
      cd = 0.75;
    } else if (w === 'scatter') {
      for (let i = 0; i < 8; i++) {
        this.bullets.push(this.newBullet(ang + rand(-0.32, 0.32), rand(620, 780), { r: 3.5, life: 0.34, damage: 1.5, color: '#ffb347', w: 2.6, trail: 0.02 }));
      }
      this.shakeBy(3);
      audio.play('scatter');
      cd = 0.55;
    } else if (w === 'minigun') {
      this.bullets.push(this.newBullet(ang + rand(-0.07, 0.07), 900, { r: 3.5, life: 0.7, damage: 1, color: '#ffe14d', w: 2.6 }));
      audio.play('shoot');
      cd = 0.07;
    } else if (w === 'missile') {
      this.bullets.push(this.newBullet(ang + rand(-0.3, 0.3), 420, { r: 6, life: 2.4, damage: 4, homing: true, blast: 75, color: '#ff8a3d', w: 4.5, trail: 0.045 }));
      audio.play('missile');
      cd = 0.8;
    } else if (w === 'arc') {
      this.fireArc(target);
      audio.play('arc');
      cd = 0.32;
    } else {
      const base = 1 + Math.min(2, Math.floor((this.wave - 1) / 4)) + this.cs().barrels;
      const angles: number[] = [];
      for (let i = 0; i < base; i++) angles.push(ang + (i - (base - 1) / 2) * 0.09);
      if (this.effects.spread > 0) angles.push(ang - 0.38, ang + 0.38);
      for (const a of angles) this.bullets.push(this.newBullet(a, 780));
      audio.play('shoot');
    }
    p.fireCd = Math.max(0.035, (cd * (this.effects.rapid > 0 ? 1 / 3 : 1)) / ((1 + 0.1 * this.lvl('rate')) * this.cs().fireRate));
  }

  private fireArc(first: Enemy): void {
    const p = this.player;
    const chain: Enemy[] = [first];
    let cur = first;
    for (let hop = 0; hop < 4; hop++) {
      let next: Enemy | null = null;
      let bd = 170 * 170;
      for (const e of this.enemies) {
        if (e.dead || chain.includes(e)) continue;
        const d = (e.x - cur.x) ** 2 + (e.y - cur.y) ** 2;
        if (d < bd) {
          bd = d;
          next = e;
        }
      }
      if (!next) break;
      chain.push(next);
      cur = next;
    }
    const pts: number[][] = [[p.x, p.y]];
    let px = p.x;
    let py = p.y;
    for (const e of chain) {
      const segs = 5;
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const j = i === segs ? 0 : 9;
        pts.push([px + (e.x - px) * t + rand(-j, j), py + (e.y - py) * t + rand(-j, j)]);
      }
      px = e.x;
      py = e.y;
    }
    this.bolts.push({ pts, life: 0.14, maxLife: 0.14, color: '#9fe8ff', dead: false });
    for (const e of chain) {
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      this.burst(e.x, e.y, '#9fe8ff', 4, 120);
      this.damageEnemy(e, 2.5 * this.cs().damage, dx / d, dy / d);
    }
  }

  private explode(x: number, y: number, radius: number, damage: number, skip: Enemy | null): void {
    audio.play('explode');
    this.shakeBy(6);
    this.burst(x, y, '#ff8a3d', 26, 320);
    this.rings.push({ x, y, r: 0, maxR: radius, life: 0.35, maxLife: 0.35, color: '#ff8a3d', width: 4, dead: false });
    for (const e of [...this.enemies]) {
      if (e.dead || e === skip) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < radius + e.r) this.damageEnemy(e, damage, dx / d, dy / d);
    }
  }

  private bladePositions(): { x: number; y: number }[] {
    const p = this.player;
    return [0, 1, 2].map((i) => {
      const a = this.bladeAngle + (i / 3) * TAU;
      return { x: p.x + Math.cos(a) * 64, y: p.y + Math.sin(a) * 64 };
    });
  }

  private updateBlades(dt: number): void {
    for (const e of this.enemies) e.bladeCd = Math.max(0, e.bladeCd - dt);
    if (this.effects.blades <= 0) return;
    this.bladeAngle += dt * 5.5;
    for (const bl of this.bladePositions()) {
      for (const e of this.enemies) {
        if (e.dead || e.bladeCd > 0) continue;
        const dx = e.x - bl.x;
        const dy = e.y - bl.y;
        if (dx * dx + dy * dy < (e.r + 12) ** 2) {
          e.bladeCd = 0.3;
          const d = Math.hypot(dx, dy) || 1;
          this.damageEnemy(e, 2, dx / d, dy / d);
        }
      }
      for (const b of this.enemyBullets) {
        const dx = b.x - bl.x;
        const dy = b.y - bl.y;
        if (dx * dx + dy * dy < (b.r + 12) ** 2) b.dead = true;
      }
    }
    compact(this.enemyBullets);
  }

  private updateEnemies(dt0: number): void {
    const p = this.player;
    const alivePlayer = this.phase === 'playing';
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dt = this.effects.freeze > 0 && e.kind !== 'boss' ? dt0 * 0.3 : dt0;
      e.age += dt;
      e.hitFlash = Math.max(0, e.hitFlash - dt * 6);
      e.contactCd = Math.max(0, e.contactCd - dt);
      let dx = p.x - e.x;
      let dy = p.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      dx /= dist;
      dy /= dist;

      let steer = 2.5;
      let tx = dx * e.speed;
      let ty = dy * e.speed;

      switch (e.kind) {
        case 'swarm': {
          const w = Math.sin(e.age * 6 + e.seed) * 0.35;
          tx = (dx - dy * w) * e.speed;
          ty = (dy + dx * w) * e.speed;
          steer = 4;
          break;
        }
        case 'weaver': {
          const w = Math.sin(e.age * 4 + e.seed) * 1.15;
          const nx = dx - dy * w;
          const ny = dy + dx * w;
          const m = Math.hypot(nx, ny) || 1;
          tx = (nx / m) * e.speed;
          ty = (ny / m) * e.speed;
          steer = 5;
          break;
        }
        case 'dart': {
          e.stateT -= dt;
          if (e.state === 0) {
            const onScreen = e.x > 0 && e.y > 0 && e.x < this.W && e.y < this.H;
            if ((dist < 340 && onScreen) || e.stateT <= 0) {
              e.state = 1;
              e.stateT = 0.75;
              e.aimX = dx;
              e.aimY = dy;
            }
          } else if (e.state === 1) {
            tx = ty = 0;
            steer = 8;
            // track the player loosely while aiming, lock in the last 0.25s
            if (e.stateT > 0.25) {
              e.aimX += (dx - e.aimX) * Math.min(1, dt * 6);
              e.aimY += (dy - e.aimY) * Math.min(1, dt * 6);
              const m = Math.hypot(e.aimX, e.aimY) || 1;
              e.aimX /= m;
              e.aimY /= m;
            }
            if (e.stateT <= 0) {
              e.state = 2;
              e.stateT = 0.55;
              e.vx = e.aimX * e.speed * 8;
              e.vy = e.aimY * e.speed * 8;
            }
          } else if (e.state === 2) {
            tx = e.vx;
            ty = e.vy;
            steer = 0;
            if (Math.random() < 0.6) this.particle(e.x, e.y, rand(-20, 20), rand(-20, 20), 0.3, 3, e.color, 3);
            if (e.stateT <= 0) {
              e.state = 3;
              e.stateT = 0.8;
            }
          } else {
            tx = ty = 0;
            steer = 3;
            if (e.stateT <= 0) {
              e.state = 0;
              e.stateT = 2.5;
            }
          }
          break;
        }
        case 'drone': {
          // pincer: arc in from opposite sides, converge when close
          const f = clamp(dist / 420, 0, 1);
          const w = e.side * 0.9 * f;
          const nx = dx - dy * w;
          const ny = dy + dx * w;
          const m = Math.hypot(nx, ny) || 1;
          tx = (nx / m) * e.speed;
          ty = (ny / m) * e.speed;
          steer = 3;
          break;
        }
        case 'spinner':
          // keeps its heading; bounces off walls (handled after movement)
          tx = e.vx;
          ty = e.vy;
          steer = 0;
          break;
        case 'orbiter': {
          e.stateT -= dt;
          if (e.state === 0) {
            e.angle += (e.side * (e.speed * 0.9)) / Math.max(120, e.aimX) * dt;
            e.aimX = Math.max(130, e.aimX - 14 * dt);
            const gx = clamp(p.x + Math.cos(e.angle) * e.aimX, 20, this.W - 20);
            const gy = clamp(p.y + Math.sin(e.angle) * e.aimX, 20, this.H - 20);
            let vx = (gx - e.x) * 4;
            let vy = (gy - e.y) * 4;
            const m = Math.hypot(vx, vy);
            const cap = e.speed * 2.2;
            if (m > cap) {
              vx = (vx / m) * cap;
              vy = (vy / m) * cap;
            }
            tx = vx;
            ty = vy;
            steer = 6;
            if (e.stateT <= 0) {
              e.state = 1;
              e.stateT = 0.9;
            }
          } else if (e.state === 1) {
            tx = dx * e.speed * 3.2;
            ty = dy * e.speed * 3.2;
            steer = 5;
            if (Math.random() < 0.5) this.particle(e.x, e.y, rand(-20, 20), rand(-20, 20), 0.3, 3, e.color, 3);
            if (e.stateT <= 0) {
              e.state = 2;
              e.stateT = 1.1;
            }
          } else {
            tx = -dx * e.speed * 1.4;
            ty = -dy * e.speed * 1.4;
            steer = 4;
            if (e.stateT <= 0) {
              e.state = 0;
              e.stateT = rand(3.5, 5.5);
              e.angle = Math.atan2(e.y - p.y, e.x - p.x);
              e.aimX = Math.max(220, dist);
            }
          }
          break;
        }
        case 'pulsar': {
          const gx = e.aimX - e.x;
          const gy = e.aimY - e.y;
          const gd = Math.hypot(gx, gy) || 1;
          if (gd < 24) {
            tx = 0;
            ty = 0;
            e.stateT -= dt;
            if (e.stateT <= 0) {
              e.aimX = rand(this.W * 0.12, this.W * 0.88);
              e.aimY = rand(this.H * 0.12, this.H * 0.88);
              e.stateT = rand(2.5, 4);
            }
          } else {
            tx = (gx / gd) * e.speed;
            ty = (gy / gd) * e.speed;
          }
          steer = 2.5;
          if (alivePlayer && e.x > 0 && e.y > 0 && e.x < this.W && e.y < this.H) {
            e.shootT -= dt;
            if (e.shootT <= 0) {
              e.shootT = 2.6;
              const n = 8;
              const v = 150 * this.diff.enemySpeed;
              for (let i = 0; i < n; i++) {
                const a = e.angle + (i / n) * TAU;
                this.enemyBullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 5, life: 5, damage: 10, dead: false });
              }
              e.angle += TAU / 16;
              audio.play('enemyShot');
              this.rings.push({ x: e.x, y: e.y, r: e.r, maxR: e.r + 30, life: 0.35, maxLife: 0.35, color: e.color, width: 2, dead: false });
            }
          }
          break;
        }
        case 'tank':
          steer = 1.2;
          break;
        case 'sniper': {
          const strafeX = -dy * e.side;
          const strafeY = dx * e.side;
          if (dist > 340) {
            tx = dx * e.speed;
            ty = dy * e.speed;
          } else if (dist < 250) {
            tx = -dx * e.speed;
            ty = -dy * e.speed;
          } else {
            tx = strafeX * e.speed * 0.7;
            ty = strafeY * e.speed * 0.7;
          }
          if (e.x < 30 || e.x > this.W - 30 || e.y < 30 || e.y > this.H - 30) {
            // drift back into the arena so it can always be shot
            tx += (this.W / 2 - e.x) * 0.5;
            ty += (this.H / 2 - e.y) * 0.5;
          }
          if (alivePlayer) {
            e.shootT -= dt;
            if (e.shootT <= 0 && e.x > 0 && e.y > 0 && e.x < this.W && e.y < this.H) {
              e.shootT = rand(2.1, 2.7);
              const v = 260 * this.diff.enemySpeed;
              this.enemyBullets.push({ x: e.x, y: e.y, vx: dx * v, vy: dy * v, r: 6, life: 4, damage: 12, dead: false });
              audio.play('enemyShot');
            }
          }
          break;
        }
        case 'boss': {
          steer = 1;
          e.angle += dt * 0.7;
          if (alivePlayer && e.y > 0 && e.x > 0 && e.x < this.W && e.y < this.H) {
            e.shootT -= dt;
            e.summonT -= dt;
            e.burstT -= dt;
            const enraged = e.hp < e.maxHp * 0.5;
            if (e.shootT <= 0) {
              e.shootT = enraged ? 2.0 : 2.8;
              const n = (enraged ? 20 : 14) + (this.wave >= 10 ? 6 : 0);
              const v = 170 * this.diff.enemySpeed;
              for (let i = 0; i < n; i++) {
                const a = e.angle + (i / n) * TAU;
                this.enemyBullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 6, life: 6, damage: 12, dead: false });
              }
              audio.play('enemyShot');
              this.rings.push({ x: e.x, y: e.y, r: e.r, maxR: e.r + 40, life: 0.4, maxLife: 0.4, color: e.color, width: 3, dead: false });
            }
            if (e.summonT <= 0) {
              e.summonT = 7;
              for (let i = 0; i < 3; i++) {
                const a = e.angle + (i / 3) * TAU;
                this.spawnEnemy('drone', e.x + Math.cos(a) * (e.r + 20), e.y + Math.sin(a) * (e.r + 20));
              }
            }
            if (enraged && e.burstT <= 0) {
              e.burstT = 1.5;
              const v = 300 * this.diff.enemySpeed;
              for (const off of [-0.18, 0, 0.18]) {
                const a = Math.atan2(dy, dx) + off;
                this.enemyBullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 5, life: 4, damage: 10, dead: false });
              }
            }
          }
          break;
        }
        default:
          break;
      }

      if (!alivePlayer) {
        tx *= 0.2;
        ty *= 0.2;
      }
      const k = Math.min(1, dt * steer);
      e.vx += (tx - e.vx) * k;
      e.vy += (ty - e.vy) * k;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (e.kind === 'spinner') this.bounceSpinner(e);
      e.x = clamp(e.x, -120, this.W + 120);
      e.y = clamp(e.y, -120, this.H + 120);
    }

    // separation so enemies don't stack into one blob
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = (a.r + b.r) * 1.3;
        const d2 = dx * dx + dy * dy;
        if (d2 < min * min && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = (min - d) * 0.5;
          const nx = dx / d;
          const ny = dy / d;
          const wa = a.kind === 'boss' ? 0.05 : b.kind === 'boss' ? 0.95 : 0.5;
          a.x -= nx * push * wa * 2;
          a.y -= ny * push * wa * 2;
          b.x += nx * push * (1 - wa) * 2;
          b.y += ny * push * (1 - wa) * 2;
        }
      }
    }

    // contact with the player
    if (alivePlayer) {
      for (const e of this.enemies) {
        if (e.dead) continue;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const min = e.r + p.r - 2;
        if (dx * dx + dy * dy > min * min) continue;
        const d = Math.hypot(dx, dy) || 1;
        const nx = dx / d;
        const ny = dy / d;
        if (this.effects.shield > 0) {
          if (e.contactCd <= 0) {
            e.contactCd = 0.25;
            this.damageEnemy(e, 3, nx, ny);
            if (e.kind !== 'boss' && e.kind !== 'spinner') {
              e.vx = nx * 420;
              e.vy = ny * 420;
            }
          }
          continue;
        }
        if (p.invuln > 0 || p.dashTime > 0) continue;
        this.hurtPlayer(e.damage, e.color);
        const kb = e.kind === 'tank' || e.kind === 'boss' ? 120 : 380;
        if (e.kind !== 'spinner') {
          e.vx = nx * kb;
          e.vy = ny * kb;
        }
        if (e.kind === 'swarm') this.killEnemy(e, false);
        if (e.kind === 'dart' && e.state === 2) {
          e.state = 3;
          e.stateT = 0.8;
        }
      }
    }
    compact(this.enemies);
  }

  private bounceSpinner(e: Enemy): void {
    if (e.state === 0) {
      if (e.x > e.r && e.x < this.W - e.r && e.y > e.r && e.y < this.H - e.r) e.state = 1;
      return;
    }
    let hit = false;
    if (e.x < e.r) { e.x = e.r; e.vx = Math.abs(e.vx); hit = true; }
    else if (e.x > this.W - e.r) { e.x = this.W - e.r; e.vx = -Math.abs(e.vx); hit = true; }
    if (e.y < e.r) { e.y = e.r; e.vy = Math.abs(e.vy); hit = true; }
    else if (e.y > this.H - e.r) { e.y = this.H - e.r; e.vy = -Math.abs(e.vy); hit = true; }
    if (hit) {
      const sp = Math.hypot(e.vx, e.vy) || 1;
      const target = Math.min(e.speed * 1.6, sp * 1.05);
      e.vx = (e.vx / sp) * target;
      e.vy = (e.vy / sp) * target;
      this.burst(e.x, e.y, e.color, 8, 160);
      this.rings.push({ x: e.x, y: e.y, r: 0, maxR: 26, life: 0.25, maxLife: 0.25, color: e.color, width: 2, dead: false });
    }
  }

  private updateBullets(dt: number): void {
    for (const b of this.bullets) {
      if (b.homing) {
        let tgt: Enemy | null = null;
        let bd = 1e12;
        for (const e of this.enemies) {
          if (e.dead) continue;
          const d = (e.x - b.x) ** 2 + (e.y - b.y) ** 2;
          if (d < bd) {
            bd = d;
            tgt = e;
          }
        }
        if (tgt) {
          const cur = Math.atan2(b.vy, b.vx);
          let diff = Math.atan2(tgt.y - b.y, tgt.x - b.x) - cur;
          while (diff > Math.PI) diff -= TAU;
          while (diff < -Math.PI) diff += TAU;
          const na = cur + clamp(diff, -6 * dt, 6 * dt);
          b.vx = Math.cos(na) * 560;
          b.vy = Math.sin(na) * 560;
        }
        if (Math.random() < dt * 90) this.particle(b.x, b.y, rand(-20, 20), rand(-20, 20), 0.3, 3, '#ff8a3d', 4);
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -20 || b.y < -20 || b.x > this.W + 20 || b.y > this.H + 20) {
        b.dead = true;
        continue;
      }
      for (const e of this.enemies) {
        if (e.dead || b.hit.includes(e)) continue;
        const dx = e.x - b.x;
        const dy = e.y - b.y;
        const min = e.r + b.r;
        if (dx * dx + dy * dy < min * min) {
          const s = Math.hypot(b.vx, b.vy) || 1;
          b.hit.push(e);
          this.damageEnemy(e, b.damage, b.vx / s, b.vy / s);
          if (b.blast > 0) {
            this.explode(b.x, b.y, b.blast, b.damage * 0.75, e);
            b.dead = true;
            break;
          }
          if (b.pierce > 0) b.pierce--;
          else {
            b.dead = true;
            break;
          }
        }
      }
    }
    compact(this.bullets);
  }

  private updateEnemyBullets(dt0: number): void {
    const dt = this.effects.freeze > 0 ? dt0 * 0.3 : dt0;
    const p = this.player;
    for (const b of this.enemyBullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -30 || b.y < -30 || b.x > this.W + 30 || b.y > this.H + 30) {
        b.dead = true;
        continue;
      }
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const min = b.r + p.r - 3;
      if (dx * dx + dy * dy < min * min) {
        if (this.effects.shield > 0) {
          b.dead = true;
          this.burst(b.x, b.y, '#00e5ff', 6, 120);
        } else if (p.invuln <= 0 && p.dashTime <= 0) {
          b.dead = true;
          this.hurtPlayer(b.damage, '#ff4d5e');
        }
      }
    }
    compact(this.enemyBullets);
  }

  private updatePickups(dt: number): void {
    const p = this.player;
    const magnet = this.effects.magnet > 0 ? 340 : 80 * (1 + 0.25 * this.lvl('magnet')) * this.cs().magnet;
    for (const u of this.pickups) {
      u.age += dt;
      u.life -= dt;
      if (u.life <= 0) {
        u.dead = true;
        continue;
      }
      const dx = p.x - u.x;
      const dy = p.y - u.y;
      const d = Math.hypot(dx, dy) || 1;
      if (u.kind === 'shard') {
        if (d < magnet) {
          const pull = (1 - d / magnet) * 1400 + 200;
          u.vx += (dx / d) * pull * dt;
          u.vy += (dy / d) * pull * dt;
        }
        u.vx *= Math.pow(0.04, dt);
        u.vy *= Math.pow(0.04, dt);
        u.x += u.vx * dt;
        u.y += u.vy * dt;
        u.x = clamp(u.x, 6, this.W - 6);
        u.y = clamp(u.y, 6, this.H - 6);
      }
      if (d < p.r + u.r + 4) {
        u.dead = true;
        if (u.kind === 'shard') {
          this.addScore(u.value, false);
          this.addCredits(0.5);
          this.stat.shards++;
          audio.play('shard');
          this.particle(u.x, u.y, 0, -40, 0.3, 3, '#00e5ff', 2);
          this.particle(u.x, u.y, rand(-30, 30), rand(-60, -20), 0.25, 2, '#ffffff', 2);
        } else {
          this.applyPower(u.kind);
        }
      }
    }
    compact(this.pickups);
  }

  private updateEffects(dt: number): void {
    if (this.weapon) {
      this.weapon.t -= dt;
      if (this.weapon.t <= 0) {
        this.texts.push({ x: this.player.x, y: this.player.y - 30, text: 'WEAPON DEPLETED', color: '#b9b5e8', life: 1.1, size: 14, dead: false });
        this.weapon = null;
      }
    }
    for (const k of TIMED_POWERS) if (this.effects[k] > 0) this.effects[k] = Math.max(0, this.effects[k] - dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
  }

  private updateParticles(dt: number): void {
    for (const pt of this.particles) {
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.dead = true;
        continue;
      }
      const drag = Math.pow(1 / (1 + pt.drag), dt);
      pt.vx *= drag;
      pt.vy *= drag;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.rot += pt.vr * dt;
    }
    compact(this.particles);
    for (const t of this.texts) {
      t.life -= dt;
      t.y -= 40 * dt;
      if (t.life <= 0) t.dead = true;
    }
    compact(this.texts);
    for (const r of this.rings) {
      r.life -= dt;
      r.r = r.maxR * (1 - r.life / r.maxLife);
      if (r.life <= 0) r.dead = true;
    }
    compact(this.rings);
    for (const b of this.bolts) {
      b.life -= dt;
      if (b.life <= 0) b.dead = true;
    }
    compact(this.bolts);
  }

  /* --------------------------- game events ------------------------- */

  private lvl(id: UpgradeId): number {
    return this.opts.upgrades[id] ?? 0;
  }

  private dashTime(): number {
    return (this.effects.speed > 0 ? 1.2 : 2.2) * (1 - 0.08 * this.lvl('dash')) * this.cs().dashCd;
  }

  /** Stat modifiers of the selected pilot. */
  private cs(): CharacterStats {
    return (CHARACTERS[this.opts.character ?? 'vanguard'] ?? CHARACTERS.vanguard).stats;
  }

  private palette(): SkinPalette {
    return skinPalette(this.opts.skin && SKINS[this.opts.skin] ? this.opts.skin : 'neon', this.clock);
  }

  private addCredits(base: number): void {
    this.credits += base * this.diff.scoreMultiplier * (1 + 0.15 * this.lvl('greed')) * this.cs().coins;
  }

  private addScore(base: number, combo: boolean, x?: number, y?: number): number {
    let amount = base * this.diff.scoreMultiplier * (this.effects.multi > 0 ? 2 : 1);
    if (combo) amount *= this.comboMul();
    this.score += amount;
    if (x !== undefined && y !== undefined) {
      this.texts.push({ x, y, text: `+${Math.round(amount)}`, color: this.effects.multi > 0 ? '#ffffff' : '#bfe9ff', life: 0.8, size: 14, dead: false });
    }
    return amount;
  }

  private damageEnemy(e: Enemy, amount: number, nx: number, ny: number): void {
    e.hp -= amount;
    e.hitFlash = 1;
    const kb = e.kind === 'boss' ? 4 : e.kind === 'tank' ? 25 : e.kind === 'spinner' ? 6 : 90;
    e.vx += nx * kb;
    e.vy += ny * kb;
    this.particle(e.x - nx * e.r, e.y - ny * e.r, -nx * 120 + rand(-60, 60), -ny * 120 + rand(-60, 60), 0.25, 2.5, e.color, 5);
    if (e.hp <= 0) this.killEnemy(e, true);
    else audio.play('hit');
  }

  private killEnemy(e: Enemy, rewarded: boolean): void {
    if (e.dead) return;
    e.dead = true;
    const big = e.kind === 'boss';
    if (e.kind === 'splitter') {
      for (let i = 0; i < 3; i++) {
        const a = rand(0, TAU);
        const m = this.spawnEnemy('swarm', e.x + Math.cos(a) * 8, e.y + Math.sin(a) * 8);
        m.vx = Math.cos(a) * 260;
        m.vy = Math.sin(a) * 260;
      }
    }
    const heavy = e.kind === 'tank' || e.kind === 'splitter' || e.kind === 'pulsar';
    this.burst(e.x, e.y, e.color, big ? 110 : heavy ? 38 : e.kind === 'swarm' ? 10 : 20, big ? 440 : 260);
    this.debris(e.x, e.y, e.color, big ? 18 : heavy ? 7 : e.kind === 'swarm' ? 1 : 3, big ? 360 : 200);
    this.rings.push({ x: e.x, y: e.y, r: 0, maxR: e.r * (big ? 6 : 2.8), life: big ? 0.9 : 0.4, maxLife: big ? 0.9 : 0.4, color: e.color, width: big ? 6 : 2.5, dead: false });
    this.rings.push({ x: e.x, y: e.y, r: 0, maxR: e.r * (big ? 3 : 1.5), life: big ? 0.5 : 0.18, maxLife: big ? 0.5 : 0.18, color: '#ffffff', width: big ? 4 : 1.5, dead: false });
    if (this.opts.quality === 'high') this.particle(e.x, e.y, 0, 0, big ? 0.5 : 0.18, e.r * (big ? 3 : 1.6), e.color, 0);
    if (heavy) {
      this.flashScreen(e.color, 0.07);
      this.hitStop = Math.max(this.hitStop, 0.025);
    }
    if (big) {
      this.flashScreen('#ffffff', 0.55);
      this.hitStop = 0.14;
      this.zoom = Math.max(this.zoom, 0.06);
      for (let i = 0; i < 3; i++) this.rings.push({ x: e.x, y: e.y, r: 0, maxR: 180 + i * 140, life: 0.7 + i * 0.25, maxLife: 0.7 + i * 0.25, color: i === 1 ? '#ff3df2' : e.color, width: 4, dead: false });
      audio.play('bigExplode');
      this.slowmo = 0.8;
      this.shakeBy(22);
      this.enemyBullets.length = 0;
      this.showBanner('OVERSEER DESTROYED', `+${Math.round(e.score * this.diff.scoreMultiplier)} · Next wave incoming`, '#3dff9e');
      for (let i = 0; i < 3; i++) this.spawnPower(this.randomPower(), clamp(e.x + rand(-70, 70), 40, this.W - 40), clamp(e.y + rand(-70, 70), 40, this.H - 40));
      this.waveTime = Math.max(this.waveTime, WAVE_DURATION - 3);
    } else {
      audio.play('explode');
      this.shakeBy(e.kind === 'tank' ? 7 : 2.5);
    }
    if (!rewarded) return;

    this.kills++;
    this.stat.killsByKind[e.kind] = (this.stat.killsByKind[e.kind] ?? 0) + 1;
    if (big) this.stat.bossKills++;
    this.combo++;
    this.comboTimer = 1.8;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    if ([10, 25, 50, 100].includes(this.combo)) {
      const bonus = this.combo * 10;
      this.addScore(bonus, false);
      this.addCredits(this.combo / 5);
      this.showBanner(`${this.combo} KILL STREAK`, `+${Math.round(bonus * this.diff.scoreMultiplier)} bonus`, '#ffe14d');
      this.flashScreen('#ffe14d', 0.12);
      this.zoom = Math.max(this.zoom, 0.025);
      audio.play('wave');
    }
    this.addScore(e.score, true, e.x, e.y - e.r);
    this.addCredits(e.score / 10);

    const shards = big ? 20 : e.kind === 'tank' ? 5 : e.kind === 'swarm' ? (Math.random() < 0.4 ? 1 : 0) : 1 + (Math.random() < 0.35 ? 1 : 0);
    for (let i = 0; i < shards; i++) {
      const a = rand(0, TAU);
      const s = rand(40, big ? 260 : 120);
      this.pickups.push({ kind: 'shard', x: e.x, y: e.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: 6, life: 14, value: 4 + this.wave, age: 0, dead: false });
    }
    if (!big && Math.random() < 0.04) this.spawnPower(this.randomPower(), e.x, e.y);
  }

  private hurtPlayer(amount: number, color: string): void {
    const p = this.player;
    const dmg = Math.max(1, Math.round(amount * this.diff.damageTaken * (1 - 0.05 * this.lvl('armor')) * this.cs().damageTaken));
    this.stat.damageTaken += Math.min(dmg, Math.max(0, p.hp));
    p.hp -= dmg;
    p.invuln = 0.8;
    p.hurtFlash = 1;
    this.combo = 0;
    this.comboTimer = 0;
    this.shakeBy(10);
    this.flashScreen('#ff2a55', 0.16);
    this.zoom = Math.max(this.zoom, 0.015);
    this.burst(p.x, p.y, color, 14, 220);
    this.texts.push({ x: p.x, y: p.y - 24, text: `-${dmg}`, color: '#ff4d5e', life: 0.9, size: 18, dead: false });
    if (p.hp <= 0) {
      p.hp = 0;
      this.phase = 'dying';
      this.deathTimer = 1.6;
      this.burst(p.x, p.y, '#00e5ff', 80, 380);
      this.burst(p.x, p.y, '#ff3df2', 50, 300);
      const pal = this.palette();
      this.burst(p.x, p.y, pal.primary, 60, 420);
      this.debris(p.x, p.y, pal.primary, 16, 320);
      this.rings.push({ x: p.x, y: p.y, r: 0, maxR: 220, life: 1, maxLife: 1, color: pal.primary, width: 5, dead: false });
      this.rings.push({ x: p.x, y: p.y, r: 0, maxR: 420, life: 1.4, maxLife: 1.4, color: '#ff3df2', width: 3, dead: false });
      this.flashScreen('#ffffff', 0.6);
      this.zoom = 0.08;
      this.shakeBy(24);
      audio.play('bigExplode');
      audio.play('gameover');
      audio.setMusic(false);
      this.emitHud();
    } else {
      audio.play('hurt');
    }
  }

  private applyPower(kind: PowerKind): void {
    const cfg = POWERS[kind];
    const p = this.player;
    this.stat.powerups++;
    if (cfg.weapon) {
      this.stat.weapons++;
      this.stat.weaponKinds.add(kind as WeaponKind);
    }
    this.flashScreen(cfg.color, 0.12);
    audio.play('power');
    this.rings.push({ x: p.x, y: p.y, r: 0, maxR: 60, life: 0.45, maxLife: 0.45, color: cfg.color, width: 3, dead: false });
    this.texts.push({ x: p.x, y: p.y - 30, text: cfg.label.toUpperCase(), color: cfg.color, life: 1.2, size: 16, dead: false });
    if (kind === 'health') {
      p.hp = Math.min(p.maxHp, p.hp + 30);
    } else if (kind === 'nova') {
      audio.play('nova');
      this.shakeBy(16);
      this.flashScreen('#ff3df2', 0.35);
      this.zoom = Math.max(this.zoom, 0.04);
      this.rings.push({ x: p.x, y: p.y, r: 0, maxR: Math.max(this.W, this.H), life: 0.8, maxLife: 0.8, color: '#ff3df2', width: 8, dead: false });
      for (const b of this.enemyBullets) b.dead = true;
      compact(this.enemyBullets);
      for (const e of [...this.enemies]) {
        if (e.dead) continue;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        this.damageEnemy(e, e.kind === 'boss' ? 25 : 12, dx / d, dy / d);
      }
    } else if (cfg.weapon) {
      const dur = cfg.duration + 2.5 * this.lvl('arsenal');
      this.weapon = { kind: kind as WeaponKind, t: dur, dur };
      this.player.fireCd = 0.12;
      this.showBanner(cfg.label.toUpperCase(), `Equipped for ${Math.round(dur)} seconds`, cfg.color);
    } else {
      this.effects[kind as TimedPower] = cfg.duration;
    }
  }

  private showBanner(text: string, sub: string, color: string): void {
    this.banner = { text, sub, color, t: 0, dur: 2.6 };
  }

  private shakeBy(amount: number): void {
    if (this.opts.screenShake) this.shake = Math.min(28, Math.max(this.shake, amount));
  }

  private particle(x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, drag: number, kind = 0): void {
    const cap = this.opts.quality === 'high' ? 1100 : 300;
    if (this.particles.length >= cap) return;
    this.particles.push({ x, y, vx, vy, life, maxLife: life, size, color, drag, dead: false, kind, rot: rand(0, TAU), vr: rand(-12, 12) });
  }

  private burst(x: number, y: number, color: string, count: number, speed: number): void {
    const high = this.opts.quality === 'high';
    const n = high ? count : Math.ceil(count / 2);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const s = rand(speed * 0.2, speed);
      const spark = i % 3 === 0;
      this.particle(x, y, Math.cos(a) * s * (spark ? 1.5 : 1), Math.sin(a) * s * (spark ? 1.5 : 1), rand(0.35, 0.8), spark ? rand(1.2, 2.2) : rand(1.5, 3.8), i % 5 === 0 ? '#ffffff' : color, 3, spark ? 1 : 0);
    }
  }

  /** Spinning wreckage pieces for enemy deaths. */
  private debris(x: number, y: number, color: string, count: number, speed: number): void {
    if (this.opts.quality !== 'high') return;
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU);
      const s = rand(speed * 0.3, speed);
      this.particle(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.5, 1), rand(3, 6), color, 2.2, 2);
    }
  }

  private flashScreen(color: string, amount: number): void {
    if (this.flash > amount && this.flashColor !== color) return;
    this.flashColor = color;
    this.flash = Math.max(this.flash, amount);
  }

  /* ----------------------------- render ---------------------------- */

  private render(): void {
    if (!this.player) return;
    const ctx = this.ctx;
    const high = this.opts.quality === 'high';
    const fx = high && !this.lite;
    const W = this.W;
    const H = this.H;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    this.refreshBackground(this.clock - this.lastBgClock);
    this.lastBgClock = this.clock;
    if (this.bg) ctx.drawImage(this.bg, 0, 0);
    else {
      ctx.fillStyle = '#05040d';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    // --- animated background (screen-locked, no shake)
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.drawAmbient(fx);

    let sx = 0;
    let sy = 0;
    if (this.shake > 0) {
      sx = rand(-this.shake, this.shake) * 0.5;
      sy = rand(-this.shake, this.shake) * 0.5;
    }
    const z = 1 + this.zoom;
    const s = this.scale * z;
    ctx.setTransform(s, 0, 0, s, (sx + (W / 2) * (1 - z)) * this.scale, (sy + (H / 2) * (1 - z)) * this.scale);

    // --- pickups
    for (const u of this.pickups) {
      const blink = u.life < 3 && Math.floor(u.life * 8) % 2 === 0;
      if (blink) continue;
      if (u.kind === 'shard') {
        const a = u.age * 4;
        const tw = 0.8 + Math.sin(u.age * 9 + u.x) * 0.2;
        if (high) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.7 * tw;
          ctx.drawImage(this.glow('#00e5ff'), u.x - 14, u.y - 14, 28, 28);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.save();
        ctx.translate(u.x, u.y);
        ctx.rotate(a);
        ctx.fillStyle = '#7ff3ff';
        ctx.beginPath();
        ctx.moveTo(0, -6.5);
        ctx.lineTo(4.2, 0);
        ctx.lineTo(0, 6.5);
        ctx.lineTo(-4.2, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(0, -3.5);
        ctx.lineTo(1.8, 0);
        ctx.lineTo(0, 3.5);
        ctx.lineTo(-1.8, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        const cfg = POWERS[u.kind];
        const pulse = 1 + Math.sin(u.age * 5) * 0.08;
        const r = u.r * pulse;
        const bob = Math.sin(u.age * 3) * 2;
        const y = u.y + bob;
        if (high) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.85;
          ctx.drawImage(this.glow(cfg.color), u.x - r * 2.8, y - r * 2.8, r * 5.6, r * 5.6);
          // beacon column
          const g = ctx.createLinearGradient(0, y - 70, 0, y);
          g.addColorStop(0, 'rgba(0,0,0,0)');
          g.addColorStop(1, cfg.color + '55');
          ctx.fillStyle = g;
          ctx.fillRect(u.x - 2, y - 70, 4, 70);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.fillStyle = 'rgba(8,6,24,0.92)';
        ctx.strokeStyle = cfg.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        if (cfg.weapon) {
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * TAU + Math.PI / 6 + u.age * 0.6;
            const hx = u.x + Math.cos(a) * r * 1.15;
            const hy = y + Math.sin(a) * r * 1.15;
            if (i === 0) ctx.moveTo(hx, hy);
            else ctx.lineTo(hx, hy);
          }
          ctx.closePath();
        } else {
          ctx.arc(u.x, y, r, 0, TAU);
        }
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = cfg.color;
        ctx.fill();
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(u.x, y, r + 6 + Math.sin(u.age * 5) * 2, u.age * 2, u.age * 2 + Math.PI * 0.8);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(u.x, y, r + 6 + Math.sin(u.age * 5) * 2, u.age * 2 + Math.PI, u.age * 2 + Math.PI * 1.8);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${cfg.glyph.length > 1 ? 11 : 14}px Orbitron, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cfg.glyph, u.x, y + 1);
      }
    }

    // --- enemies
    for (const e of this.enemies) this.drawEnemy(e, high, fx);

    // --- player bullets
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const b of this.bullets) {
      const tx = b.x - b.vx * b.trail;
      const ty = b.y - b.vy * b.trail;
      if (high) {
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.w * 3.2;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (fx) {
        ctx.globalAlpha = 0.9;
        const gs = b.w * 4.5;
        ctx.drawImage(this.glow(b.color), b.x - gs, b.y - gs, gs * 2, gs * 2);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.w;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, b.w * 0.4);
      ctx.beginPath();
      ctx.moveTo(b.x - b.vx * b.trail * 0.45, b.y - b.vy * b.trail * 0.45);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const bl of this.bolts) {
      const t = Math.max(0, bl.life / bl.maxLife);
      ctx.globalAlpha = t * 0.3;
      ctx.strokeStyle = bl.color;
      ctx.lineWidth = 10;
      ctx.beginPath();
      bl.pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])));
      ctx.stroke();
      ctx.globalAlpha = t;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // --- enemy bullets
    const ebPulse = 1 + Math.sin(this.clock * 14) * 0.15;
    if (high) {
      for (const b of this.enemyBullets) {
        const g = b.r * 3.4 * ebPulse;
        ctx.drawImage(this.glow('#ff4d5e'), b.x - g, b.y - g, g * 2, g * 2);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ff4d5e';
    for (const b of this.enemyBullets) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 1.05, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#fff1f3';
    for (const b of this.enemyBullets) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 0.55, 0, TAU);
      ctx.fill();
    }

    // --- orbit blades
    if (this.phase === 'playing' && this.effects.blades > 0) {
      const col = POWERS.blades.color;
      const pl = this.player;
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 10]);
      ctx.beginPath();
      ctx.arc(pl.x, pl.y, 64, this.bladeAngle * 0.3, this.bladeAngle * 0.3 + TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      for (const bl of this.bladePositions()) {
        if (high) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(this.glow(col), bl.x - 24, bl.y - 24, 48, 48);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.save();
        ctx.translate(bl.x, bl.y);
        ctx.rotate(this.bladeAngle * 3);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -14);
        ctx.lineTo(6, 0);
        ctx.lineTo(0, 14);
        ctx.lineTo(-6, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // --- player
    if (this.phase !== 'dying' && this.phase !== 'over') this.drawPlayer(high);

    // --- particles & rings
    ctx.globalCompositeOperation = 'lighter';
    for (const pt of this.particles) {
      const t = pt.life / pt.maxLife;
      ctx.globalAlpha = t;
      if (pt.kind === 1) {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = pt.size * (0.4 + t * 0.6);
        ctx.beginPath();
        ctx.moveTo(pt.x - pt.vx * 0.045, pt.y - pt.vy * 0.045);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      } else if (pt.kind === 2) {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-pt.size, -pt.size * 0.4);
        ctx.lineTo(pt.size, 0);
        ctx.lineTo(-pt.size * 0.5, pt.size * 0.6);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      } else if (fx && pt.size > 2.2) {
        const g = pt.size * (1.4 + t * 1.6);
        ctx.drawImage(this.glow(pt.color), pt.x - g, pt.y - g, g * 2, g * 2);
      } else {
        ctx.fillStyle = pt.color;
        const sz = pt.size * (0.5 + t * 0.5);
        ctx.fillRect(pt.x - sz / 2, pt.y - sz / 2, sz, sz);
      }
    }
    ctx.lineCap = 'round';
    for (const r of this.rings) {
      const t = Math.max(0, r.life / r.maxLife);
      const rad = Math.max(0, r.r);
      ctx.strokeStyle = r.color;
      if (high && r.width >= 2) {
        ctx.globalAlpha = t * 0.25;
        ctx.lineWidth = r.width * 3.5 * t + 1;
        ctx.beginPath();
        ctx.arc(r.x, r.y, rad, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = t;
      ctx.lineWidth = r.width * (0.4 + t * 0.6);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // --- floating texts
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const t of this.texts) {
      ctx.globalAlpha = Math.min(1, t.life * 2);
      ctx.font = `800 ${t.size}px Orbitron, system-ui, sans-serif`;
      ctx.strokeStyle = 'rgba(5,4,13,0.85)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;

    // --- screen-space overlays
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.drawOverlays();
  }

  /** Slowly drifting nebulae, floating dust and a scanning sweep over the grid. */
  private drawAmbient(high: boolean): void {
    const ctx = this.ctx;
    const W = this.W;
    const H = this.H;
    const t = this.clock;

    ctx.globalCompositeOperation = 'lighter';
    if (high) {
      // floating dust with parallax drift
      for (const d of this.dust) {
        const px = ((d.x * W + t * 6 * d.z + Math.sin(t * 0.3 + d.p) * 10) % W + W) % W;
        const py = ((d.y * H - t * 10 * d.z) % H + H) % H;
        ctx.globalAlpha = (0.25 + Math.sin(t * 2 + d.p) * 0.2) * d.z;
        ctx.fillStyle = d.z > 0.7 ? '#bfe9ff' : '#b39bff';
        const sz = 1 + d.z * 1.4;
        ctx.fillRect(px, py, sz, sz);
      }
    }

    // scan sweep
    const period = 7;
    const sweep = (t % period) / period;
    const sy = sweep * (H + 160) - 80;
    const g = ctx.createLinearGradient(0, sy - 80, 0, sy + 4);
    g.addColorStop(0, 'rgba(0,229,255,0)');
    g.addColorStop(0.9, 'rgba(0,229,255,0.05)');
    g.addColorStop(1, 'rgba(0,229,255,0.16)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(0, sy - 80, W, 84);

    // breathing grid intersections
    if (high) {
      ctx.fillStyle = '#a35bff';
      const step = 160;
      for (let x = 0; x <= W; x += step) {
        for (let y = 0; y <= H; y += step) {
          ctx.globalAlpha = 0.18 + Math.sin(t * 1.6 + x * 0.013 + y * 0.021) * 0.14;
          ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawEnemy(e: Enemy, high: boolean, fx: boolean): void {
    const ctx = this.ctx;
    const flash = e.hitFlash > 0.5;
    const stroke = flash ? '#ffffff' : e.color;
    const tint = this.enemyFill(e.color, flash);
    // spawn-in: scale up with a little overshoot
    const sp = clamp(e.age / 0.35, 0, 1);
    const spawn = sp >= 1 ? 1 : 1 + 2.2 * Math.pow(sp - 1, 3) + 1.2 * Math.pow(sp - 1, 2);
    const pop = spawn * (1 + e.hitFlash * 0.1);

    if (high) {
      ctx.globalCompositeOperation = 'lighter';
      const g = e.r * (e.kind === 'boss' ? 3.4 : 2.7) * pop;
      ctx.globalAlpha = (e.kind === 'boss' ? 0.75 : 0.5) + e.hitFlash * 0.3;
      ctx.drawImage(this.glow(e.color), e.x - g, e.y - g, g * 2, g * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (sp < 1) {
      ctx.globalAlpha = 1 - sp;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * (1 + (1 - sp) * 2.2), 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke;
    const ang = Math.atan2(this.player.y - e.y, this.player.x - e.x);
    /** Fill the current path with the tinted hull colour, then stroke. */
    const body = (lw = 2.5) => {
      ctx.fillStyle = tint;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    const core = (x: number, y: number, r: number, color = stroke) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    };

    ctx.save();
    ctx.translate(e.x, e.y);
    if (pop !== 1) ctx.scale(pop, pop);
    switch (e.kind) {
      case 'drone': {
        ctx.rotate(ang);
        // twin fins
        ctx.beginPath();
        ctx.moveTo(-e.r * 0.1, e.r * 0.7);
        ctx.lineTo(-e.r * 1.15, e.r * 1.25);
        ctx.lineTo(-e.r * 0.7, e.r * 0.35);
        ctx.moveTo(-e.r * 0.1, -e.r * 0.7);
        ctx.lineTo(-e.r * 1.15, -e.r * 1.25);
        ctx.lineTo(-e.r * 0.7, -e.r * 0.35);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, e.r * 0.85, 0, TAU);
        body();
        // visor
        ctx.fillStyle = stroke;
        ctx.beginPath();
        ctx.ellipse(e.r * 0.38, 0, e.r * 0.34, e.r * 0.2, 0, 0, TAU);
        ctx.fill();
        core(e.r * 0.45, 0, e.r * 0.1 + Math.sin(e.age * 10) * 0.6, '#ffffff');
        break;
      }
      case 'swarm': {
        ctx.rotate(Math.atan2(e.vy, e.vx));
        ctx.beginPath();
        ctx.moveTo(e.r * 1.4, 0);
        ctx.lineTo(-e.r, e.r * 0.95);
        ctx.lineTo(-e.r * 0.45, 0);
        ctx.lineTo(-e.r, -e.r * 0.95);
        ctx.closePath();
        ctx.fillStyle = stroke;
        ctx.fill();
        core(e.r * 0.35, 0, e.r * 0.22, '#ffffff');
        break;
      }
      case 'weaver': {
        ctx.rotate(e.age * 3);
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const rr = i % 2 === 0 ? e.r * 1.28 : e.r * 0.5;
          const a = (i / 8) * TAU;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        body();
        ctx.rotate(-e.age * 6);
        ctx.globalAlpha = 0.8;
        this.poly(4, e.r * 0.42);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
        core(0, 0, e.r * 0.16, '#ffffff');
        break;
      }
      case 'dart': {
        const a = e.state === 1 || e.state === 2 ? Math.atan2(e.aimY, e.aimX) : ang;
        if (e.state === 1) {
          // telegraph beam
          ctx.save();
          if (pop !== 1) ctx.scale(1 / pop, 1 / pop);
          ctx.rotate(a);
          const t = 1 - e.stateT / 0.75;
          ctx.globalAlpha = 0.12 + t * 0.25;
          ctx.fillStyle = '#ff4d5e';
          ctx.fillRect(e.r, -(2 + t * 6), 560, (2 + t * 6) * 2);
          ctx.globalAlpha = 0.25 + t * 0.55;
          ctx.strokeStyle = '#ff4d5e';
          ctx.lineWidth = 1.5 + t * 2;
          ctx.setLineDash([10, 8]);
          ctx.lineDashOffset = -this.clock * 120;
          ctx.beginPath();
          ctx.moveTo(e.r, 0);
          ctx.lineTo(560, 0);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
          ctx.globalAlpha = 1;
          ctx.strokeStyle = Math.floor(e.stateT * 16) % 2 ? '#ffffff' : stroke;
        }
        ctx.rotate(a);
        if (e.state === 2 && high) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.6;
          ctx.drawImage(this.glow('#ff8a3d'), -e.r * 2.6, -e.r * 0.9, e.r * 2, e.r * 1.8);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.beginPath();
        ctx.moveTo(e.r * 1.7, 0);
        ctx.lineTo(-e.r, e.r * 0.85);
        ctx.lineTo(-e.r * 0.4, 0);
        ctx.lineTo(-e.r, -e.r * 0.85);
        ctx.closePath();
        body();
        ctx.beginPath();
        ctx.moveTo(e.r * 1.1, 0);
        ctx.lineTo(-e.r * 0.2, 0);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        core(e.r * 0.35, 0, e.r * 0.16, e.state === 1 ? '#ff4d5e' : '#ffffff');
        break;
      }
      case 'splitter': {
        ctx.rotate(e.age * 0.8);
        this.poly(5, e.r);
        body();
        ctx.globalAlpha = 0.5;
        this.poly(5, e.r * 0.66);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.globalAlpha = 1;
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * TAU - e.age * 2;
          const pr = e.r * (0.18 + Math.sin(e.age * 6 + i) * 0.03);
          core(Math.cos(a) * e.r * 0.4, Math.sin(a) * e.r * 0.4, pr);
        }
        break;
      }
      case 'pulsar': {
        const charge = e.shootT < 0.6 ? 1 - e.shootT / 0.6 : 0;
        ctx.save();
        ctx.rotate(e.age * 1.2);
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const rr = i % 2 === 0 ? e.r * (1.15 + charge * 0.3) : e.r * 0.6;
          const a = (i / 16) * TAU;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        body();
        ctx.restore();
        const ph = (e.age * 0.8) % 1;
        ctx.globalAlpha = (1 - ph) * 0.6;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, e.r * (0.3 + ph * 0.9), 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
        core(0, 0, 3 + charge * 5, charge > 0 ? '#ffffff' : stroke);
        break;
      }
      case 'spinner': {
        const spin = e.age * (6 + Math.hypot(e.vx, e.vy) / 60);
        if (fx) {
          // motion ghosts
          for (let gI = 1; gI <= 2; gI++) {
            ctx.save();
            ctx.rotate(spin - gI * 0.35);
            ctx.globalAlpha = 0.18 / gI;
            for (let i = 0; i < 3; i++) {
              const a = (i / 3) * TAU;
              ctx.beginPath();
              ctx.arc(Math.cos(a) * e.r * 0.62, Math.sin(a) * e.r * 0.62, e.r * 0.42, 0, TAU);
              ctx.stroke();
            }
            ctx.restore();
          }
          ctx.globalAlpha = 1;
        }
        ctx.rotate(spin);
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * TAU;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * e.r * 0.62, Math.sin(a) * e.r * 0.62, e.r * 0.42, 0, TAU);
          body();
          core(Math.cos(a) * e.r * 0.62, Math.sin(a) * e.r * 0.62, e.r * 0.12);
        }
        ctx.beginPath();
        ctx.arc(0, 0, e.r * 0.32, 0, TAU);
        ctx.fillStyle = stroke;
        ctx.fill();
        core(0, 0, e.r * 0.14, '#ffffff');
        break;
      }
      case 'orbiter': {
        ctx.rotate(Math.atan2(e.vy, e.vx));
        ctx.strokeStyle = e.state === 1 && Math.floor(e.age * 20) % 2 ? '#ffffff' : stroke;
        ctx.beginPath();
        ctx.moveTo(e.r * 1.35, 0);
        ctx.lineTo(-e.r, e.r);
        ctx.lineTo(-e.r * 0.4, 0);
        ctx.lineTo(-e.r, -e.r);
        ctx.closePath();
        body();
        core(e.r * 0.25, 0, e.r * 0.2, '#ffffff');
        for (let i = 0; i < 2; i++) {
          const a = e.age * 7 + i * Math.PI;
          core(Math.cos(a) * e.r * 1.6, Math.sin(a) * e.r * 1.6, 2.6);
        }
        break;
      }
      case 'tank': {
        ctx.rotate(e.age * 0.5);
        this.poly(6, e.r);
        body(3);
        ctx.fillStyle = stroke;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          ctx.fillRect(Math.cos(a) * e.r * 0.8 - 1.5, Math.sin(a) * e.r * 0.8 - 1.5, 3, 3);
        }
        ctx.rotate(-e.age * 1.4);
        ctx.globalAlpha = 0.7;
        this.poly(6, e.r * 0.55);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.globalAlpha = 1;
        core(0, 0, e.r * 0.2 + Math.sin(e.age * 3) * 1.2, stroke);
        core(0, 0, e.r * 0.09, '#ffffff');
        break;
      }
      case 'sniper': {
        const charge = e.shootT < 0.6 ? 1 - e.shootT / 0.6 : 0;
        if (charge > 0) {
          ctx.save();
          if (pop !== 1) ctx.scale(1 / pop, 1 / pop);
          ctx.rotate(ang);
          ctx.globalAlpha = charge * 0.55;
          ctx.strokeStyle = '#ff4d5e';
          ctx.lineWidth = 1 + charge;
          ctx.beginPath();
          ctx.moveTo(e.r, 0);
          ctx.lineTo(Math.hypot(this.player.x - e.x, this.player.y - e.y), 0);
          ctx.stroke();
          ctx.restore();
          ctx.globalAlpha = 1;
        }
        ctx.save();
        ctx.rotate(ang);
        ctx.fillStyle = stroke;
        ctx.fillRect(e.r * 0.4, -1.5, e.r * 0.9, 3);
        ctx.restore();
        ctx.rotate(Math.PI / 4 + e.age);
        ctx.beginPath();
        ctx.rect(-e.r * 0.8, -e.r * 0.8, e.r * 1.6, e.r * 1.6);
        body();
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, e.r * 0.5, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
        core(0, 0, 3 + charge * 4, charge > 0 ? '#ffffff' : stroke);
        break;
      }
      case 'boss': {
        const enraged = e.hp < e.maxHp * 0.5;
        // outer rotating segments
        ctx.save();
        ctx.rotate(-e.angle * 1.6);
        ctx.lineWidth = 3;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          ctx.beginPath();
          ctx.arc(0, 0, e.r * 1.32, a, a + 0.6);
          ctx.stroke();
        }
        ctx.restore();
        ctx.rotate(e.angle);
        // spikes
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU + TAU / 16;
          ctx.moveTo(Math.cos(a) * e.r * 0.92, Math.sin(a) * e.r * 0.92);
          ctx.lineTo(Math.cos(a) * e.r * 1.18, Math.sin(a) * e.r * 1.18);
        }
        ctx.lineWidth = 3;
        ctx.stroke();
        this.poly(8, e.r);
        body(4);
        ctx.globalAlpha = 0.45;
        this.poly(8, e.r * 0.8);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.rotate(-e.angle * 2.4);
        ctx.lineWidth = 3;
        ctx.strokeStyle = flash ? '#ffffff' : '#ff3df2';
        this.poly(3, e.r * 0.62);
        ctx.stroke();
        const eye = flash ? '#ffffff' : enraged ? '#ff4d5e' : '#00e5ff';
        if (high) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(this.glow(eye), -e.r * 0.7, -e.r * 0.7, e.r * 1.4, e.r * 1.4);
          ctx.globalCompositeOperation = 'source-over';
        }
        core(0, 0, e.r * 0.24 + Math.sin(e.age * 6) * 2, eye);
        core(0, 0, e.r * 0.1, '#ffffff');
        break;
      }
    }
    ctx.restore();

    // health bar for armoured enemies
    if ((e.kind === 'tank' || e.kind === 'sniper' || e.kind === 'splitter') && e.hp < e.maxHp) {
      const w = e.r * 2;
      const y = e.y + e.r + 7;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(e.x - w / 2 - 1, y - 1, w + 2, 5);
      ctx.fillStyle = e.color;
      ctx.fillRect(e.x - w / 2, y, w * clamp(e.hp / e.maxHp, 0, 1), 3);
    }
  }

  /** Dark hull tinted with the enemy colour, pre-mixed into one opaque-ish colour (one fill instead of two). */
  private enemyFill(color: string, flash: boolean): string {
    const key = flash ? color + '!' : color;
    let v = this.fillCache.get(key);
    if (!v) {
      const [r, g, b] = hexRgb(color);
      const k = flash ? 0.6 : 0.2;
      const mix = (c: number, base: number) => Math.round(base + (c - base) * k);
      v = `rgba(${mix(r, 10)},${mix(g, 6)},${mix(b, 28)},0.9)`;
      this.fillCache.set(key, v);
    }
    return v;
  }

  private poly(sides: number, r: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  }

  private drawPlayer(high: boolean): void {
    const ctx = this.ctx;
    const p = this.player;
    const pal = this.palette();
    const shape = (CHARACTERS[this.opts.character ?? 'vanguard'] ?? CHARACTERS.vanguard).shape;

    // ribbon trail
    if (this.trail.length > 1) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = pal.trail;
      for (let i = 1; i < this.trail.length; i++) {
        const a = this.trail[i - 1];
        const b = this.trail[i];
        const t = clamp(b.life / 0.32, 0, 1);
        ctx.globalAlpha = t * (high ? 0.5 : 0.35);
        ctx.lineWidth = 1 + t * (p.dashTime > 0 ? 10 : 6);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    if (p.invuln > 0 && Math.floor(p.invuln * 20) % 2 === 0) return;
    if (high) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.85 + Math.sin(this.clock * 4) * 0.1;
      ctx.drawImage(this.glow(pal.primary), p.x - 46, p.y - 46, 92, 92);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (this.effects.shield > 0) {
      const t = this.effects.shield;
      const blink = t < 1.5 && Math.floor(t * 10) % 2 === 0;
      if (!blink) {
        const rad = p.r + 12 + Math.sin(this.clock * 8) * 1.5;
        const g = ctx.createRadialGradient(p.x, p.y, rad * 0.5, p.x, p.y, rad);
        g.addColorStop(0, 'rgba(0,229,255,0)');
        g.addColorStop(1, 'rgba(0,229,255,0.22)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,229,255,0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 2.5;
        for (let i = 0; i < 3; i++) {
          const a = this.clock * 3 + (i / 3) * TAU;
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, a, a + 0.5);
          ctx.stroke();
        }
      }
    }
    const thrust = clamp(Math.hypot(p.vx, p.vy) / 270, 0, 1.4) + (p.dashTime > 0 ? 0.6 : 0);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.facing);
    drawShip(ctx, shape, this.effects.speed > 0 ? { ...pal, primary: '#a9a8ff' } : pal, p.r, { time: this.clock, thrust, flash: p.hurtFlash, high });
    ctx.restore();
  }

  private drawOverlays(): void {
    const ctx = this.ctx;
    const W = this.W;
    const H = this.H;
    const p = this.player;

    if (this.flash > 0.005) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.6, this.flash);
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // hurt flash & low health pulse
    const lowHp = this.phase === 'playing' && p.hp < p.maxHp * 0.3;
    const pulse = lowHp ? 0.25 + Math.sin(this.clock * 6) * 0.12 : 0;
    const intensity = Math.max(p.hurtFlash * 0.5, pulse);
    if (intensity > 0.01) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(255,40,80,0)');
      g.addColorStop(1, `rgba(255,40,80,${intensity})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    if (this.effects.freeze > 0 && this.phase === 'playing') {
      ctx.fillStyle = 'rgba(143,211,255,0.09)';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(143,211,255,0.35)';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, W - 6, H - 6);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // countdown
    if (this.phase === 'countdown') {
      const n = Math.ceil(this.countdown);
      const frac = this.countdown - Math.floor(this.countdown);
      ctx.globalAlpha = Math.min(1, frac * 2 + 0.2);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${110 + (1 - frac) * 30}px Orbitron, system-ui, sans-serif`;
      ctx.shadowColor = '#a35bff';
      ctx.shadowBlur = 30;
      ctx.fillText(n > 0 ? String(n) : 'GO', W / 2, H / 2 - 30);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      ctx.font = '600 16px Inter Variable, system-ui, sans-serif';
      ctx.fillStyle = '#b9b5e8';
      ctx.fillText('Get ready — your blaster fires automatically', W / 2, H / 2 + 50);
    }

    // banner
    if (this.banner) {
      const b = this.banner;
      const inT = Math.min(1, b.t / 0.3);
      const outT = Math.min(1, (b.dur - b.t) / 0.5);
      ctx.globalAlpha = Math.max(0, Math.min(inT, outT));
      const y = H * 0.28 - (1 - inT) * 20;
      const size = Math.min(54, W / 9);
      ctx.font = `900 ${size}px Orbitron, system-ui, sans-serif`;
      // decorative light bars that sweep out from the centre
      const tw = Math.min(ctx.measureText(b.text).width, W * 0.9);
      const span = (tw / 2 + 40) * inT;
      const bar = ctx.createLinearGradient(W / 2 - span - 120, 0, W / 2 + span + 120, 0);
      bar.addColorStop(0, 'rgba(0,0,0,0)');
      bar.addColorStop(0.5, b.color);
      bar.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bar;
      ctx.fillRect(W / 2 - span - 120, y - size * 0.72, (span + 120) * 2, 2);
      ctx.fillRect(W / 2 - span - 120, y + size * 0.52, (span + 120) * 2, 2);
      ctx.fillStyle = 'rgba(5,4,13,0.22)';
      ctx.fillRect(0, y - size * 0.7, W, size * 1.2);
      ctx.fillStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 28;
      ctx.fillText(b.text, W / 2, y);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha *= 0.55;
      ctx.fillText(b.text, W / 2, y);
      ctx.globalAlpha = Math.max(0, Math.min(inT, outT));
      ctx.font = `600 ${Math.min(17, W / 30)}px Inter Variable, system-ui, sans-serif`;
      ctx.fillStyle = '#e9e7ff';
      ctx.fillText(b.sub, W / 2, y + size * 0.85);
      ctx.globalAlpha = 1;
    }

    // boss health bar
    const boss = this.enemies.find((e) => e.kind === 'boss' && !e.dead);
    if (boss && this.phase === 'playing') {
      const w = Math.min(420, W * 0.6);
      const x = (W - w) / 2;
      const y = 18;
      ctx.font = '700 11px Orbitron, system-ui, sans-serif';
      ctx.fillStyle = '#ff9fb0';
      ctx.fillText('THE OVERSEER', W / 2, y);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(x, y + 10, w, 8);
      const grad = ctx.createLinearGradient(x, 0, x + w, 0);
      grad.addColorStop(0, '#ff3df2');
      grad.addColorStop(1, '#00e5ff');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y + 10, w * (boss.hp / boss.maxHp), 8);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y + 10, w, 8);
    }
  }
}
