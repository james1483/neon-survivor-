import { useSyncExternalStore } from 'react';
import { UPGRADES, UPGRADE_IDS, emptyLevels, upgradeCost, type UpgradeId } from '../game/upgrades';
import type { EnemyKind, WeaponKind } from '../game/config';
import type { CharacterId } from '../game/characters';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type Difficulty = 'easy' | 'normal' | 'hard' | 'nightmare';
export type Quality = 'high' | 'low';
export type TouchMode = 'auto' | 'on' | 'off';

export interface Settings {
  playerName: string;
  sound: boolean;
  music: boolean;
  sfxVolume: number; // 0..1
  musicVolume: number; // 0..1
  difficulty: Difficulty;
  screenShake: boolean;
  quality: Quality;
  touchControls: TouchMode;
  joystickSide: 'left' | 'right';
  showFps: boolean;
}

export interface ScoreEntry {
  id: string;
  name: string;
  score: number;
  time: number; // seconds survived
  wave: number;
  kills: number;
  difficulty: Difficulty;
  date: number; // epoch ms
}

export interface Stats {
  gamesPlayed: number;
  totalTime: number;
  totalKills: number;
  bestWave: number;
}

export interface Records {
  scores: ScoreEntry[];
  best: ScoreEntry | null;
  stats: Stats;
}

export interface RunResult {
  score: number;
  time: number;
  wave: number;
  kills: number;
  maxCombo: number;
  credits: number;
  difficulty: Difficulty;
  /* Extra run statistics used by the progression system (optional for older callers). */
  character?: CharacterId;
  bossKills?: number;
  powerups?: number;
  weapons?: number;
  weaponKinds?: WeaponKind[];
  shards?: number;
  dashes?: number;
  damageTaken?: number;
  /** Highest wave reached before taking any damage. */
  cleanWave?: number;
  killsByKind?: Partial<Record<EnemyKind, number>>;
}

export interface RecordOutcome {
  entry: ScoreEntry;
  rank: number | null; // 1-based rank on the local leaderboard, or null if it did not place
  isNewBest: boolean;
  previousBest: number;
}

/* ------------------------------------------------------------------ */
/* Safe localStorage helpers (private browsing can throw)              */
/* ------------------------------------------------------------------ */

const SETTINGS_KEY = 'neon-survivor.settings.v1';
const RECORDS_KEY = 'neon-survivor.records.v1';
export const LEADERBOARD_SIZE = 50;

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or disabled — the game keeps working in memory */
  }
}

export function sanitizeName(name: string): string {
  return name.replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16);
}

function randomName(): string {
  return `Survivor${Math.floor(1000 + Math.random() * 9000)}`;
}

/* ------------------------------------------------------------------ */
/* Settings store                                                      */
/* ------------------------------------------------------------------ */

const DIFFICULTY_VALUES: Difficulty[] = ['easy', 'normal', 'hard', 'nightmare'];

function defaultSettings(): Settings {
  return {
    playerName: randomName(),
    sound: true,
    music: true,
    sfxVolume: 0.7,
    musicVolume: 0.5,
    difficulty: 'normal',
    screenShake: true,
    quality: 'high',
    touchControls: 'auto',
    joystickSide: 'left',
    showFps: false,
  };
}

function loadSettings(): Settings {
  const defaults = defaultSettings();
  const stored = read<Partial<Settings>>(SETTINGS_KEY) ?? {};
  const merged: Settings = { ...defaults, ...stored };
  if (!DIFFICULTY_VALUES.includes(merged.difficulty)) merged.difficulty = 'normal';
  merged.playerName = sanitizeName(merged.playerName) || defaults.playerName;
  merged.sfxVolume = clamp01(Number(merged.sfxVolume));
  merged.musicVolume = clamp01(Number(merged.musicVolume));
  write(SETTINGS_KEY, merged);
  return merged;
}

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5;
}

let settings: Settings = loadSettings();
const settingsListeners = new Set<() => void>();

export function getSettings(): Settings {
  return settings;
}

export function updateSettings(patch: Partial<Settings>): void {
  settings = { ...settings, ...patch };
  write(SETTINGS_KEY, settings);
  settingsListeners.forEach((l) => l());
}

export function resetSettings(): void {
  const name = settings.playerName;
  settings = { ...defaultSettings(), playerName: name };
  write(SETTINGS_KEY, settings);
  settingsListeners.forEach((l) => l());
}

export function subscribeSettings(listener: () => void): () => void {
  settingsListeners.add(listener);
  return () => settingsListeners.delete(listener);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings);
}

/* ------------------------------------------------------------------ */
/* Records store (leaderboard, personal best, lifetime stats)          */
/* ------------------------------------------------------------------ */

function emptyRecords(): Records {
  return { scores: [], best: null, stats: { gamesPlayed: 0, totalTime: 0, totalKills: 0, bestWave: 0 } };
}

function loadRecords(): Records {
  const stored = read<Records>(RECORDS_KEY);
  if (!stored || !Array.isArray(stored.scores)) return emptyRecords();
  return {
    scores: stored.scores.filter((s) => s && typeof s.score === 'number'),
    best: stored.best ?? null,
    stats: { ...emptyRecords().stats, ...stored.stats },
  };
}

let records: Records = loadRecords();
const recordListeners = new Set<() => void>();

function commitRecords(next: Records): void {
  records = next;
  write(RECORDS_KEY, records);
  recordListeners.forEach((l) => l());
}

export function getRecords(): Records {
  return records;
}

export function subscribeRecords(listener: () => void): () => void {
  recordListeners.add(listener);
  return () => recordListeners.delete(listener);
}

export function useRecords(): Records {
  return useSyncExternalStore(subscribeRecords, getRecords, getRecords);
}

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Store a finished run: updates stats, personal best and the local leaderboard. */
export function recordRun(run: RunResult): RecordOutcome {
  const entry: ScoreEntry = {
    id: makeId(),
    name: settings.playerName,
    score: Math.round(run.score),
    time: Math.round(run.time * 10) / 10,
    wave: run.wave,
    kills: run.kills,
    difficulty: run.difficulty,
    date: Date.now(),
  };

  earnCredits(run.credits);
  const previousBest = records.best?.score ?? 0;
  const isNewBest = entry.score > previousBest;

  const scores = [...records.scores, entry]
    .sort((a, b) => b.score - a.score || a.date - b.date)
    .slice(0, LEADERBOARD_SIZE);
  const index = scores.findIndex((s) => s.id === entry.id);

  commitRecords({
    scores,
    best: isNewBest ? entry : records.best,
    stats: {
      gamesPlayed: records.stats.gamesPlayed + 1,
      totalTime: records.stats.totalTime + run.time,
      totalKills: records.stats.totalKills + run.kills,
      bestWave: Math.max(records.stats.bestWave, run.wave),
    },
  });

  return { entry, rank: index >= 0 ? index + 1 : null, isNewBest, previousBest };
}

export function renameEntry(id: string, rawName: string): void {
  const name = sanitizeName(rawName);
  if (!name) return;
  commitRecords({
    ...records,
    scores: records.scores.map((s) => (s.id === id ? { ...s, name } : s)),
    best: records.best?.id === id ? { ...records.best, name } : records.best,
  });
}

export function clearLeaderboard(): void {
  commitRecords({ ...records, scores: [] });
}

export function resetAllRecords(): void {
  commitRecords(emptyRecords());
}

/* ------------------------------------------------------------------ */
/* Wallet store (credits and permanent upgrades)                       */
/* ------------------------------------------------------------------ */

const WALLET_KEY = 'neon-survivor.wallet.v1';

export interface Wallet {
  credits: number;
  totalEarned: number;
  levels: Record<UpgradeId, number>;
}

function loadWallet(): Wallet {
  const stored = read<Partial<Wallet>>(WALLET_KEY) ?? {};
  const levels = emptyLevels();
  for (const id of UPGRADE_IDS) {
    const v = Math.floor(Number(stored.levels?.[id] ?? 0));
    levels[id] = Number.isFinite(v) ? Math.min(UPGRADES[id].max, Math.max(0, v)) : 0;
  }
  const credits = Math.floor(Number(stored.credits));
  const totalEarned = Math.floor(Number(stored.totalEarned));
  return {
    credits: Number.isFinite(credits) && credits > 0 ? credits : 0,
    totalEarned: Number.isFinite(totalEarned) && totalEarned > 0 ? totalEarned : 0,
    levels,
  };
}

let wallet: Wallet = loadWallet();
const walletListeners = new Set<() => void>();

function commitWallet(next: Wallet): void {
  wallet = next;
  write(WALLET_KEY, wallet);
  walletListeners.forEach((l) => l());
}

export function getWallet(): Wallet {
  return wallet;
}

export function subscribeWallet(listener: () => void): () => void {
  walletListeners.add(listener);
  return () => walletListeners.delete(listener);
}

export function useWallet(): Wallet {
  return useSyncExternalStore(subscribeWallet, getWallet, getWallet);
}

export function earnCredits(amount: number): void {
  const n = Math.floor(amount);
  if (!(n > 0)) return;
  commitWallet({ ...wallet, credits: wallet.credits + n, totalEarned: wallet.totalEarned + n });
}

/** Spend coins on something other than an upgrade (pilots, skins). */
export function spendCredits(amount: number): boolean {
  const n = Math.floor(amount);
  if (!(n >= 0) || wallet.credits < n) return false;
  commitWallet({ ...wallet, credits: wallet.credits - n });
  return true;
}

/** Spend credits on the next level of an upgrade. Returns false if it can't be bought. */
export function buyUpgrade(id: UpgradeId): boolean {
  const level = wallet.levels[id];
  if (level >= UPGRADES[id].max) return false;
  const cost = upgradeCost(id, level);
  if (wallet.credits < cost) return false;
  commitWallet({ ...wallet, credits: wallet.credits - cost, levels: { ...wallet.levels, [id]: level + 1 } });
  return true;
}
