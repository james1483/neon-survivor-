import type { Difficulty } from '../lib/storage';

export const WAVE_DURATION = 30; // seconds per wave
export const BOSS_EVERY = 5; // a boss arrives on every 5th wave
export const ARENA_SHORT_SIDE = 780; // world units along the shorter screen side
export const MAX_ENEMIES = 150;

export interface DifficultyConfig {
  label: string;
  description: string;
  enemySpeed: number;
  spawnRate: number;
  damageTaken: number;
  enemyHealth: number;
  scoreMultiplier: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyConfig> = {
  easy: {
    label: 'Easy',
    description: 'Slower enemies, gentler hits. Great for learning the patterns.',
    enemySpeed: 0.85,
    spawnRate: 0.75,
    damageTaken: 0.6,
    enemyHealth: 0.85,
    scoreMultiplier: 0.75,
  },
  normal: {
    label: 'Normal',
    description: 'The intended experience. Balanced pressure and rewards.',
    enemySpeed: 1,
    spawnRate: 1,
    damageTaken: 1,
    enemyHealth: 1,
    scoreMultiplier: 1,
  },
  hard: {
    label: 'Hard',
    description: 'Faster swarms and heavier hits. 1.4× score.',
    enemySpeed: 1.12,
    spawnRate: 1.3,
    damageTaken: 1.35,
    enemyHealth: 1.15,
    scoreMultiplier: 1.4,
  },
  nightmare: {
    label: 'Nightmare',
    description: 'Relentless. Every mistake is punished. 2× score.',
    enemySpeed: 1.25,
    spawnRate: 1.6,
    damageTaken: 1.8,
    enemyHealth: 1.3,
    scoreMultiplier: 2,
  },
};

export type EnemyKind = 'drone' | 'swarm' | 'weaver' | 'dart' | 'tank' | 'sniper' | 'spinner' | 'orbiter' | 'splitter' | 'pulsar' | 'boss';

export interface EnemyConfig {
  name: string;
  description: string;
  radius: number;
  hp: number;
  speed: number;
  damage: number;
  score: number;
  color: string;
  fromWave: number;
  weight: number;
}

export const ENEMIES: Record<EnemyKind, EnemyConfig> = {
  drone: {
    name: 'Seeker Drone',
    description: 'A basic hunter pod. It flanks in wide arcs from both sides, so you get pinched, not followed in a line.',
    radius: 12, hp: 2, speed: 105, damage: 10, score: 10, color: '#ff3df2', fromWave: 1, weight: 3,
  },
  swarm: {
    name: 'Swarmlings',
    description: 'Tiny, fast and never alone. They arrive in packs from one edge.',
    radius: 7, hp: 1, speed: 170, damage: 6, score: 5, color: '#ffe14d', fromWave: 2, weight: 4,
  },
  weaver: {
    name: 'Weaver',
    description: 'Snakes towards you in a zig-zag that is hard to predict.',
    radius: 11, hp: 2, speed: 125, damage: 10, score: 15, color: '#3dff9e', fromWave: 1, weight: 5,
  },
  dart: {
    name: 'Lancer',
    description: 'Stops, aims, then charges in a straight line. Watch the red warning beam.',
    radius: 13, hp: 3, speed: 70, damage: 18, score: 25, color: '#ff8a3d', fromWave: 3, weight: 4,
  },
  tank: {
    name: 'Bulwark',
    description: 'A slow, armoured hexagon that soaks up fire and hits hard.',
    radius: 26, hp: 14, speed: 52, damage: 25, score: 60, color: '#a35bff', fromWave: 5, weight: 3,
  },
  sniper: {
    name: 'Sentinel',
    description: 'Keeps its distance and fires plasma bolts. Close the gap or keep moving.',
    radius: 13, hp: 4, speed: 90, damage: 10, score: 40, color: '#ff4d5e', fromWave: 6, weight: 3,
  },
  spinner: {
    name: 'Fidget Spinner',
    description: 'Spins like a fidget spinner and ricochets off every wall, faster each bounce. It ignores you: just stay out of its path.',
    radius: 19, hp: 6, speed: 190, damage: 16, score: 35, color: '#4da6ff', fromWave: 2, weight: 3,
  },
  orbiter: {
    name: 'Orbiter',
    description: 'Circles you from a distance, tightening its orbit, then dives in for a strike before pulling back.',
    radius: 11, hp: 3, speed: 150, damage: 12, score: 20, color: '#c8ff3d', fromWave: 1, weight: 4,
  },
  splitter: {
    name: 'Splitter',
    description: 'A tough core that bursts into a pack of fast swarmlings when destroyed. Shoot it from a distance.',
    radius: 18, hp: 6, speed: 72, damage: 14, score: 30, color: '#ff9ecb', fromWave: 3, weight: 3,
  },
  pulsar: {
    name: 'Pulsar',
    description: 'Drifts between positions and fires rotating rings of plasma. Find the gaps and slip through.',
    radius: 15, hp: 5, speed: 60, damage: 10, score: 45, color: '#d9d4ff', fromWave: 4, weight: 3,
  },
  boss: {
    name: 'The Overseer',
    description: 'Arrives every fifth wave. Fires radial bursts and summons drones.',
    radius: 46, hp: 110, speed: 42, damage: 30, score: 1000, color: '#00e5ff', fromWave: 5, weight: 0,
  },
};

export type WeaponKind = 'rail' | 'scatter' | 'minigun' | 'missile' | 'arc';
export type PowerKind = 'health' | 'shield' | 'rapid' | 'spread' | 'speed' | 'nova' | 'magnet' | 'multi' | 'freeze' | 'blades' | WeaponKind;
export type TimedPower = 'shield' | 'rapid' | 'spread' | 'speed' | 'magnet' | 'multi' | 'freeze' | 'blades';

export interface PowerConfig {
  label: string;
  description: string;
  color: string;
  duration: number;
  glyph: string;
  weight: number;
  /** Weapon crates swap your gun for a limited time instead of adding a boost. */
  weapon?: boolean;
}

export const POWERS: Record<PowerKind, PowerConfig> = {
  health: { label: 'Repair Kit', description: 'Restores 30 health.', color: '#3dff9e', duration: 0, glyph: '+', weight: 3 },
  shield: { label: 'Shield', description: 'Six seconds of invulnerability. Rammed enemies take damage.', color: '#00e5ff', duration: 6, glyph: 'S', weight: 2 },
  rapid: { label: 'Rapid Fire', description: 'Triples your fire rate for 8 seconds.', color: '#ffe14d', duration: 8, glyph: 'R', weight: 2.5 },
  spread: { label: 'Spread Shot', description: 'Adds two extra angled shots for 10 seconds.', color: '#ff8a3d', duration: 10, glyph: 'W', weight: 2.5 },
  speed: { label: 'Overdrive', description: 'Move 45% faster and recharge dash quicker for 8 seconds.', color: '#7c7bff', duration: 8, glyph: '»', weight: 2 },
  nova: { label: 'Nova Blast', description: 'A shockwave that damages every enemy and clears bullets.', color: '#ff3df2', duration: 0, glyph: 'N', weight: 1.2 },
  magnet: { label: 'Magnet', description: 'Pulls data shards from across the arena for 12 seconds.', color: '#4da6ff', duration: 12, glyph: 'M', weight: 1.8 },
  multi: { label: 'Score ×2', description: 'Doubles every point you earn for 12 seconds.', color: '#ffffff', duration: 12, glyph: '×2', weight: 1.5 },
  freeze: { label: 'Time Warp', description: 'Slows every enemy and bullet to a crawl for 6 seconds.', color: '#8fd3ff', duration: 6, glyph: 'TW', weight: 1.2 },
  blades: { label: 'Orbit Blades', description: 'Three spinning blades circle you, shredding enemies and blocking bullets for 10 seconds.', color: '#ff6ad5', duration: 10, glyph: 'OB', weight: 1.5 },
  rail: { label: 'Railgun', description: 'A piercing beam that one-shots almost anything and cuts through whole lines of enemies. Slow reload: make every shot count.', color: '#ff5c8a', duration: 12, glyph: 'RG', weight: 1.4, weapon: true },
  scatter: { label: 'Scatter Cannon', description: 'A close-range shotgun blast of eight pellets. Devastating up close.', color: '#ffb347', duration: 12, glyph: 'SC', weight: 1.4, weapon: true },
  minigun: { label: 'Minigun', description: 'A hail of rapid-fire bullets with a little spread. Melts crowds.', color: '#ffe14d', duration: 10, glyph: 'MG', weight: 1.4, weapon: true },
  missile: { label: 'Homing Missiles', description: 'Seeking missiles that explode on impact and damage everything nearby.', color: '#ff8a3d', duration: 12, glyph: 'MS', weight: 1.4, weapon: true },
  arc: { label: 'Arc Lightning', description: 'Instant lightning that chains from your target through up to four more enemies.', color: '#9fe8ff', duration: 12, glyph: 'AR', weight: 1.4, weapon: true },
};

export const TIMED_POWERS: TimedPower[] = ['shield', 'rapid', 'spread', 'speed', 'magnet', 'multi', 'freeze', 'blades'];
