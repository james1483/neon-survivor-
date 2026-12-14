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
interface Particle { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: string; drag: number; dead: boolean }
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

  constructor(canvas: HTMLCanvasElement, opts: GameOptions, cb: GameCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not supported in this browser.');
    this.ctx = ctx;
    this.cb = cb;
    this.opts = { ...opts };
    this.diff = DIFFICULTY[opts.difficulty];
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
    this.player = {
      x: this.W / 2, y: this.H / 2, vx: 0, vy: 0, r: 13,
      hp: 100 + 10 * this.lvl('hull'), maxHp: 100 + 10 * this.lvl('hull'), invuln: 0,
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
    const grad = g.createRadialGradient(this.W / 2, this.H / 2, 0, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.7);
    grad.addColorStop(0, '#120d2e');
    grad.addColorStop(0.6, '#0a0820');
    grad.addColorStop(1, '#05040d');
    g.fillStyle = grad;
    g.fillRect(0, 0, this.W, this.H);

    const step = 40;
    g.lineWidth = 1 / (this.scale / this.dpr);
    for (let x = 0; x <= this.W; x += step) {
      g.strokeStyle = x % (step * 4) === 0 ? 'rgba(124,92,255,0.16)' : 'rgba(124,92,255,0.06)';
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, this.H);
      g.stroke();
    }
    for (let y = 0; y <= this.H; y += step) {
      g.strokeStyle = y % (step * 4) === 0 ? 'rgba(0,229,255,0.12)' : 'rgba(0,229,255,0.045)';
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(this.W, y);
      g.stroke();
    }
    // arena edge glow
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(163,91,255,0.55)';
    g.strokeRect(1.5, 1.5, this.W - 3, this.H - 3);
    const edge = g.createLinearGradient(0, 0, 0, 40);
    edge.addColorStop(0, 'rgba(163,91,255,0.18)');
    edge.addColorStop(1, 'rgba(163,91,255,0)');
    g.fillStyle = edge;
    g.fillRect(0, 0, this.W, 40);
    this.bg = c;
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
    if (this.slowmo > 0) this.slowmo = Math.max(0, this.slowmo - real);
    const frame = real * (this.slowmo > 0 ? 0.35 : 1);

    this.fpsFrames++;
    this.fpsTime += frame;
    if (this.fpsTime >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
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
        this.rings.push({ x: p.x, y: p.y, r: 4, maxR: 40, life: 0.3, maxLife: 0.3, color: '#00e5ff', width: 2, dead: false });
      }
    }

    const speed = 270 * (this.effects.speed > 0 ? 1.45 : 1) * (1 + 0.04 * this.lvl('engine'));
    if (p.dashTime > 0) {
      p.dashTime -= dt;
      p.vx = p.dashX * speed * 3.4;
      p.vy = p.dashY * speed * 3.4;
      if (Math.random() < 0.9) this.particle(p.x, p.y, rand(-30, 30), rand(-30, 30), 0.35, 4, '#00e5ff', 4);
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
      this.particle(bx, by, -Math.cos(p.facing) * 80 + rand(-20, 20), -Math.sin(p.facing) * 80 + rand(-20, 20), 0.3, 2.5, '#7c7bff', 3);
    }
  }

  private newBullet(a: number, speed: number, o: Partial<Bullet> = {}): Bullet {
    const p = this.player;
    return {
      x: p.x + Math.cos(a) * p.r, y: p.y + Math.sin(a) * p.r,
      vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      r: 4, life: 0.85, damage: 1, dead: false,
      pierce: 0, homing: false, blast: 0, color: '#6ff6ff', w: 3.2, trail: 0.022, hit: [],
      ...o,
    };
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
      const base = 1 + Math.min(2, Math.floor((this.wave - 1) / 4));
      const angles: number[] = [];
      for (let i = 0; i < base; i++) angles.push(ang + (i - (base - 1) / 2) * 0.09);
      if (this.effects.spread > 0) angles.push(ang - 0.38, ang + 0.38);
      for (const a of angles) this.bullets.push(this.newBullet(a, 780));
      audio.play('shoot');
    }
    p.fireCd = Math.max(0.035, (cd * (this.effects.rapid > 0 ? 1 / 3 : 1)) / (1 + 0.1 * this.lvl('rate')));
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
      this.damageEnemy(e, 2.5, dx / d, dy / d);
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
    const magnet = this.effects.magnet > 0 ? 340 : 80 * (1 + 0.25 * this.lvl('magnet'));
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
          audio.play('shard');
          this.particle(u.x, u.y, 0, -40, 0.3, 3, '#00e5ff', 2);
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
    return (this.effects.speed > 0 ? 1.2 : 2.2) * (1 - 0.08 * this.lvl('dash'));
  }

  private addCredits(base: number): void {
    this.credits += base * this.diff.scoreMultiplier * (1 + 0.15 * this.lvl('greed'));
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
    this.burst(e.x, e.y, e.color, big ? 90 : e.kind === 'tank' ? 34 : 16, big ? 420 : 240);
    this.rings.push({ x: e.x, y: e.y, r: 0, maxR: e.r * (big ? 6 : 2.6), life: big ? 0.9 : 0.35, maxLife: big ? 0.9 : 0.35, color: e.color, width: big ? 5 : 2, dead: false });
    if (big) {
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
    this.combo++;
    this.comboTimer = 1.8;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    if ([10, 25, 50, 100].includes(this.combo)) {
      const bonus = this.combo * 10;
      this.addScore(bonus, false);
      this.addCredits(this.combo / 5);
      this.showBanner(`${this.combo} KILL STREAK`, `+${Math.round(bonus * this.diff.scoreMultiplier)} bonus`, '#ffe14d');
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
    const dmg = Math.max(1, Math.round(amount * this.diff.damageTaken * (1 - 0.05 * this.lvl('armor'))));
    p.hp -= dmg;
    p.invuln = 0.8;
    p.hurtFlash = 1;
    this.combo = 0;
    this.comboTimer = 0;
    this.shakeBy(10);
    this.burst(p.x, p.y, color, 14, 220);
    this.texts.push({ x: p.x, y: p.y - 24, text: `-${dmg}`, color: '#ff4d5e', life: 0.9, size: 18, dead: false });
    if (p.hp <= 0) {
      p.hp = 0;
      this.phase = 'dying';
      this.deathTimer = 1.6;
      this.burst(p.x, p.y, '#00e5ff', 80, 380);
      this.burst(p.x, p.y, '#ff3df2', 50, 300);
      this.rings.push({ x: p.x, y: p.y, r: 0, maxR: 220, life: 1, maxLife: 1, color: '#00e5ff', width: 4, dead: false });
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
    audio.play('power');
    this.rings.push({ x: p.x, y: p.y, r: 0, maxR: 60, life: 0.45, maxLife: 0.45, color: cfg.color, width: 3, dead: false });
    this.texts.push({ x: p.x, y: p.y - 30, text: cfg.label.toUpperCase(), color: cfg.color, life: 1.2, size: 16, dead: false });
    if (kind === 'health') {
      p.hp = Math.min(p.maxHp, p.hp + 30);
    } else if (kind === 'nova') {
      audio.play('nova');
      this.shakeBy(16);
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

  private particle(x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, drag: number): void {
    const cap = this.opts.quality === 'high' ? 900 : 300;
    if (this.particles.length >= cap) return;
    this.particles.push({ x, y, vx, vy, life, maxLife: life, size, color, drag, dead: false });
  }

  private burst(x: number, y: number, color: string, count: number, speed: number): void {
    const n = this.opts.quality === 'high' ? count : Math.ceil(count / 2);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const s = rand(speed * 0.2, speed);
      this.particle(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.35, 0.8), rand(1.5, 3.5), color, 3);
    }
  }

  /* ----------------------------- render ---------------------------- */

  private render(): void {
    if (!this.player) return;
    const ctx = this.ctx;
    const high = this.opts.quality === 'high';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (this.bg) ctx.drawImage(this.bg, 0, 0);
    else {
      ctx.fillStyle = '#05040d';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    let sx = 0;
    let sy = 0;
    if (this.shake > 0) {
      sx = rand(-this.shake, this.shake) * 0.5;
      sy = rand(-this.shake, this.shake) * 0.5;
    }
    ctx.setTransform(this.scale, 0, 0, this.scale, sx * this.scale, sy * this.scale);

    // --- pickups
    for (const u of this.pickups) {
      const blink = u.life < 3 && Math.floor(u.life * 8) % 2 === 0;
      if (blink) continue;
      if (u.kind === 'shard') {
        const a = u.age * 4;
        ctx.save();
        ctx.translate(u.x, u.y);
        ctx.rotate(a);
        if (high) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(this.glow('#00e5ff'), -12, -12, 24, 24);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.fillStyle = '#7ff3ff';
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(4, 0);
        ctx.lineTo(0, 6);
        ctx.lineTo(-4, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        const cfg = POWERS[u.kind];
        const pulse = 1 + Math.sin(u.age * 5) * 0.08;
        const r = u.r * pulse;
        if (high) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(this.glow(cfg.color), u.x - r * 2.6, u.y - r * 2.6, r * 5.2, r * 5.2);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.fillStyle = 'rgba(8,6,24,0.9)';
        ctx.strokeStyle = cfg.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        if (cfg.weapon) {
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * TAU + Math.PI / 6;
            const hx = u.x + Math.cos(a) * r * 1.15;
            const hy = u.y + Math.sin(a) * r * 1.15;
            if (i === 0) ctx.moveTo(hx, hy);
            else ctx.lineTo(hx, hy);
          }
          ctx.closePath();
        } else {
          ctx.arc(u.x, u.y, r, 0, TAU);
        }
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(u.x, u.y, r + 5 + Math.sin(u.age * 5) * 2, u.age * 2, u.age * 2 + Math.PI * 1.2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = cfg.color;
        ctx.font = `700 ${cfg.glyph.length > 1 ? 11 : 14}px Orbitron, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cfg.glyph, u.x, u.y + 1);
      }
    }

    // --- enemies
    for (const e of this.enemies) this.drawEnemy(e, high);

    // --- player bullets
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const b of this.bullets) {
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.w;
      ctx.beginPath();
      ctx.moveTo(b.x - b.vx * b.trail, b.y - b.vy * b.trail);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (high) {
        ctx.globalAlpha = 0.25;
        ctx.lineWidth = b.w * 2.8;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    for (const bl of this.bolts) {
      ctx.globalAlpha = Math.max(0, bl.life / bl.maxLife);
      ctx.strokeStyle = bl.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      bl.pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])));
      ctx.stroke();
      ctx.globalAlpha *= 0.3;
      ctx.lineWidth = 8;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // --- enemy bullets
    for (const b of this.enemyBullets) {
      if (high) ctx.drawImage(this.glow('#ff4d5e'), b.x - b.r * 3, b.y - b.r * 3, b.r * 6, b.r * 6);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffd0d6';
    ctx.strokeStyle = '#ff4d5e';
    ctx.lineWidth = 2;
    for (const b of this.enemyBullets) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    // --- orbit blades
    if (this.phase === 'playing' && this.effects.blades > 0) {
      const col = POWERS.blades.color;
      const pl = this.player;
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pl.x, pl.y, 64, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
      for (const bl of this.bladePositions()) {
        if (high) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(this.glow(col), bl.x - 22, bl.y - 22, 44, 44);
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
      ctx.fillStyle = pt.color;
      const s = pt.size * (0.5 + t * 0.5);
      ctx.fillRect(pt.x - s / 2, pt.y - s / 2, s, s);
    }
    for (const r of this.rings) {
      ctx.globalAlpha = Math.max(0, r.life / r.maxLife);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width;
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(0, r.r), 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // --- floating texts
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      ctx.globalAlpha = Math.min(1, t.life * 2);
      ctx.fillStyle = t.color;
      ctx.font = `700 ${t.size}px Orbitron, system-ui, sans-serif`;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;

    // --- screen-space overlays
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.drawOverlays();
  }

  private drawEnemy(e: Enemy, high: boolean): void {
    const ctx = this.ctx;
    const flash = e.hitFlash > 0.5;
    const stroke = flash ? '#ffffff' : e.color;
    if (high) {
      ctx.globalCompositeOperation = 'lighter';
      const g = e.r * (e.kind === 'boss' ? 3.2 : 2.6);
      ctx.globalAlpha = e.kind === 'boss' ? 0.7 : 0.55;
      ctx.drawImage(this.glow(e.color), e.x - g, e.y - g, g * 2, g * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = stroke;
    ctx.fillStyle = flash ? 'rgba(255,255,255,0.6)' : 'rgba(10,6,28,0.85)';
    const ang = Math.atan2(this.player.y - e.y, this.player.x - e.x);

    ctx.save();
    ctx.translate(e.x, e.y);
    switch (e.kind) {
      case 'drone': {
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.arc(0, 0, e.r * 0.85, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-e.r * 0.2, e.r * 0.8);
        ctx.lineTo(-e.r * 1.1, e.r * 1.2);
        ctx.moveTo(-e.r * 0.2, -e.r * 0.8);
        ctx.lineTo(-e.r * 1.1, -e.r * 1.2);
        ctx.stroke();
        ctx.fillStyle = stroke;
        ctx.fillRect(e.r * 0.05, -e.r * 0.18, e.r * 0.7, e.r * 0.36);
        break;
      }
      case 'swarm': {
        ctx.rotate(Math.atan2(e.vy, e.vx));
        ctx.fillStyle = stroke;
        ctx.beginPath();
        ctx.moveTo(e.r * 1.3, 0);
        ctx.lineTo(-e.r, e.r * 0.9);
        ctx.lineTo(-e.r * 0.5, 0);
        ctx.lineTo(-e.r, -e.r * 0.9);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'weaver': {
        ctx.rotate(e.age * 3);
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const rr = i % 2 === 0 ? e.r * 1.25 : e.r * 0.5;
          const a = (i / 8) * TAU;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'dart': {
        const a = e.state === 1 || e.state === 2 ? Math.atan2(e.aimY, e.aimX) : ang;
        if (e.state === 1) {
          // telegraph beam
          ctx.save();
          ctx.rotate(a);
          const t = 1 - e.stateT / 0.75;
          ctx.globalAlpha = 0.15 + t * 0.5;
          ctx.strokeStyle = '#ff4d5e';
          ctx.lineWidth = 2 + t * 4;
          ctx.setLineDash([10, 8]);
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
        ctx.beginPath();
        ctx.moveTo(e.r * 1.6, 0);
        ctx.lineTo(-e.r, e.r * 0.8);
        ctx.lineTo(-e.r * 0.4, 0);
        ctx.lineTo(-e.r, -e.r * 0.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'splitter': {
        ctx.rotate(e.age * 0.8);
        this.poly(5, e.r);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = stroke;
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * TAU;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * e.r * 0.4, Math.sin(a) * e.r * 0.4, e.r * 0.18, 0, TAU);
          ctx.fill();
        }
        break;
      }
      case 'pulsar': {
        const charge = e.shootT < 0.6 ? 1 - e.shootT / 0.6 : 0;
        ctx.rotate(e.age * 1.2);
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const rr = i % 2 === 0 ? e.r * (1.15 + charge * 0.3) : e.r * 0.6;
          const a = (i / 16) * TAU;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = charge > 0 ? '#ffffff' : stroke;
        ctx.beginPath();
        ctx.arc(0, 0, 3 + charge * 4, 0, TAU);
        ctx.fill();
        break;
      }
      case 'spinner': {
        ctx.rotate(e.age * (6 + Math.hypot(e.vx, e.vy) / 60));
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * TAU;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * e.r * 0.62, Math.sin(a) * e.r * 0.62, e.r * 0.42, 0, TAU);
          ctx.fill();
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(0, 0, e.r * 0.3, 0, TAU);
        ctx.fillStyle = stroke;
        ctx.fill();
        break;
      }
      case 'orbiter': {
        ctx.rotate(Math.atan2(e.vy, e.vx));
        ctx.strokeStyle = e.state === 1 && Math.floor(e.age * 20) % 2 ? '#ffffff' : stroke;
        ctx.beginPath();
        ctx.moveTo(e.r * 1.3, 0);
        ctx.lineTo(-e.r, e.r);
        ctx.lineTo(-e.r * 0.4, 0);
        ctx.lineTo(-e.r, -e.r);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = stroke;
        ctx.beginPath();
        ctx.arc(Math.cos(e.age * 7) * e.r * 1.6, Math.sin(e.age * 7) * e.r * 1.6, 2.5, 0, TAU);
        ctx.fill();
        break;
      }
      case 'tank': {
        ctx.rotate(e.age * 0.5);
        this.poly(6, e.r);
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = 0.6;
        this.poly(6, e.r * 0.55);
        ctx.stroke();
        ctx.globalAlpha = 1;
        break;
      }
      case 'sniper': {
        const charge = e.shootT < 0.6 ? 1 - e.shootT / 0.6 : 0;
        if (charge > 0) {
          ctx.save();
          ctx.rotate(ang);
          ctx.globalAlpha = charge * 0.45;
          ctx.strokeStyle = '#ff4d5e';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(e.r, 0);
          ctx.lineTo(Math.hypot(this.player.x - e.x, this.player.y - e.y), 0);
          ctx.stroke();
          ctx.restore();
          ctx.globalAlpha = 1;
        }
        ctx.rotate(Math.PI / 4 + e.age);
        ctx.beginPath();
        ctx.rect(-e.r * 0.8, -e.r * 0.8, e.r * 1.6, e.r * 1.6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = stroke;
        ctx.beginPath();
        ctx.arc(0, 0, 3 + charge * 4, 0, TAU);
        ctx.fill();
        break;
      }
      case 'boss': {
        ctx.rotate(e.angle);
        this.poly(8, e.r);
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.rotate(-e.angle * 2.4);
        ctx.lineWidth = 3;
        ctx.strokeStyle = flash ? '#ffffff' : '#ff3df2';
        this.poly(3, e.r * 0.62);
        ctx.stroke();
        ctx.fillStyle = flash ? '#ffffff' : e.hp < e.maxHp * 0.5 ? '#ff4d5e' : '#00e5ff';
        ctx.beginPath();
        ctx.arc(0, 0, e.r * 0.22 + Math.sin(e.age * 6) * 2, 0, TAU);
        ctx.fill();
        break;
      }
    }
    ctx.restore();

    // health bar for armoured enemies
    if ((e.kind === 'tank' || e.kind === 'sniper') && e.hp < e.maxHp) {
      const w = e.r * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(e.x - w / 2, e.y + e.r + 6, w, 3);
      ctx.fillStyle = e.color;
      ctx.fillRect(e.x - w / 2, e.y + e.r + 6, w * (e.hp / e.maxHp), 3);
    }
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
    if (p.invuln > 0 && Math.floor(p.invuln * 20) % 2 === 0) return;
    if (high) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(this.glow('#00e5ff'), p.x - 42, p.y - 42, 84, 84);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (this.effects.shield > 0) {
      const t = this.effects.shield;
      const blink = t < 1.5 && Math.floor(t * 10) % 2 === 0;
      if (!blink) {
        ctx.strokeStyle = 'rgba(0,229,255,0.85)';
        ctx.fillStyle = 'rgba(0,229,255,0.08)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r + 11 + Math.sin(this.clock * 8) * 1.5, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.facing);
    ctx.fillStyle = '#0b1030';
    ctx.strokeStyle = this.effects.speed > 0 ? '#a9a8ff' : '#00e5ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(p.r * 1.4, 0);
    ctx.lineTo(-p.r * 0.9, p.r * 0.95);
    ctx.lineTo(-p.r * 0.45, 0);
    ctx.lineTo(-p.r * 0.9, -p.r * 0.95);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.r * 0.15, 0, 3.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  private drawOverlays(): void {
    const ctx = this.ctx;
    const W = this.W;
    const H = this.H;
    const p = this.player;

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
      ctx.fillStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 24;
      ctx.fillText(b.text, W / 2, y);
      ctx.shadowBlur = 0;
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
