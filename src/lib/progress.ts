/*
 * Long-term progression: pilots, skins, achievements, personal bests, lifetime
 * statistics and daily challenges. Everything is stored in localStorage next to
 * the existing settings / records / wallet stores, so progress survives reloads
 * and browser restarts on the same device.
 */
import { useSyncExternalStore } from 'react';
import { CHARACTERS, CHARACTER_IDS, SKINS, SKIN_IDS, type CharacterId, type SkinId } from '../game/characters';
import { ENEMIES, POWERS, type EnemyKind, type PowerKind, type WeaponKind } from '../game/config';
import { UPGRADES, UPGRADE_IDS } from '../game/upgrades';
import { earnCredits, getRecords, getWallet, spendCredits, type Difficulty, type RunResult, type Wallet } from './storage';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface LifetimeStats {
  runs: number;
  timePlayed: number;
  kills: number;
  bossKills: number;
  score: number;
  coinsEarned: number;
  shards: number;
  powerups: number;
  weapons: number;
  dashes: number;
  damageTaken: number;
  dailyCompleted: number;
  killsByKind: Partial<Record<EnemyKind, number>>;
  weaponKinds: WeaponKind[];
  runsByCharacter: Partial<Record<CharacterId, number>>;
}

export interface PersonalBests {
  score: number;
  wave: number;
  time: number;
  kills: number;
  combo: number;
  cleanWave: number;
  coins: number;
  scoreByDifficulty: Partial<Record<Difficulty, number>>;
  timeByDifficulty: Partial<Record<Difficulty, number>>;
  scoreByCharacter: Partial<Record<CharacterId, number>>;
}

export interface DailyState {
  date: string;
  progress: Record<string, number>;
  done: string[];
  bonus: boolean;
}

export interface Progress {
  character: CharacterId;
  skin: SkinId;
  characters: CharacterId[];
  skins: SkinId[];
  achievements: Record<string, number>; // id -> unlocked at (epoch ms)
  life: LifetimeStats;
  bests: PersonalBests;
  daily: DailyState;
  streak: { count: number; last: string };
}

/* ------------------------------------------------------------------ */
/* Daily challenges                                                    */
/* ------------------------------------------------------------------ */

type Metric = (r: RunResult) => number;

interface ChallengeTemplate {
  key: string;
  /** 'day' adds up across every run today; 'run' needs to be hit in a single run. */
  scope: 'day' | 'run';
  tiers: [number, number, number];
  label: (n: number) => string;
  metric: Metric;
  minSlot?: number;
}

const mins = (s: number) => (s % 60 === 0 ? `${s / 60} minute${s === 60 ? '' : 's'}` : `${(s / 60).toFixed(1)} minutes`);

const TEMPLATES: ChallengeTemplate[] = [
  { key: 'kills', scope: 'day', tiers: [200, 450, 800], label: (n) => `Destroy ${n.toLocaleString('en-US')} enemies`, metric: (r) => r.kills },
  { key: 'wave', scope: 'run', tiers: [4, 6, 9], label: (n) => `Reach wave ${n} in a single run`, metric: (r) => r.wave },
  { key: 'time', scope: 'run', tiers: [120, 180, 270], label: (n) => `Survive ${mins(n)} in a single run`, metric: (r) => r.time },
  { key: 'combo', scope: 'run', tiers: [15, 30, 50], label: (n) => `Build a ${n}-kill combo`, metric: (r) => r.maxCombo },
  { key: 'score', scope: 'run', tiers: [6000, 15000, 30000], label: (n) => `Score ${n.toLocaleString('en-US')} in a single run`, metric: (r) => r.score },
  { key: 'powerups', scope: 'day', tiers: [6, 12, 20], label: (n) => `Collect ${n} power-ups`, metric: (r) => r.powerups ?? 0 },
  { key: 'shards', scope: 'day', tiers: [120, 260, 450], label: (n) => `Collect ${n} data shards`, metric: (r) => r.shards ?? 0 },
  { key: 'runs', scope: 'day', tiers: [2, 4, 6], label: (n) => `Play ${n} runs`, metric: () => 1 },
  { key: 'weapons', scope: 'day', tiers: [2, 4, 7], label: (n) => `Pick up ${n} weapon crates`, metric: (r) => r.weapons ?? 0 },
  { key: 'dashes', scope: 'day', tiers: [40, 90, 160], label: (n) => `Dash ${n} times`, metric: (r) => r.dashes ?? 0 },
  { key: 'boss', scope: 'day', tiers: [1, 1, 2], label: (n) => (n === 1 ? 'Defeat the Overseer' : `Defeat the Overseer ${n} times`), metric: (r) => r.bossKills ?? 0, minSlot: 1 },
  {
    key: 'hard', scope: 'run', tiers: [60, 90, 150], minSlot: 1,
    label: (n) => `Survive ${mins(n)} on Hard or Nightmare`,
    metric: (r) => (r.difficulty === 'hard' || r.difficulty === 'nightmare' ? r.time : 0),
  },
];

export const DAILY_REWARDS = [80, 140, 220];
export const DAILY_BONUS = 150;
export const STREAK_STEP = 25;
export const STREAK_CAP = 6;

export interface DailyChallenge {
  id: string;
  slot: number;
  label: string;
  target: number;
  reward: number;
  scope: 'day' | 'run';
  tier: 'Easy' | 'Medium' | 'Hard';
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayBefore(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return todayKey(new Date(y, m - 1, d - 1));
}

const challengeCache = new Map<string, DailyChallenge[]>();

/** The three challenges for a given day. Same for every player on that date. */
export function dailyChallenges(date = todayKey()): DailyChallenge[] {
  const cached = challengeCache.get(date);
  if (cached) return cached;
  const rnd = seeded(hashString(`neon-daily-${date}`));
  const used = new Set<string>();
  const list: DailyChallenge[] = [];
  for (let slot = 0; slot < 3; slot++) {
    const pool = TEMPLATES.filter((t) => !used.has(t.key) && (t.minSlot ?? 0) <= slot);
    const t = pool[Math.floor(rnd() * pool.length)];
    used.add(t.key);
    const target = t.tiers[slot];
    list.push({
      id: `${t.key}-${slot}`,
      slot,
      label: t.label(target),
      target,
      reward: DAILY_REWARDS[slot],
      scope: t.scope,
      tier: (['Easy', 'Medium', 'Hard'] as const)[slot],
    });
  }
  challengeCache.set(date, list);
  return list;
}

function templateFor(id: string): ChallengeTemplate | undefined {
  return TEMPLATES.find((t) => t.key === id.split('-')[0]);
}

export function msUntilReset(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

/* ------------------------------------------------------------------ */
/* Achievements                                                        */
/* ------------------------------------------------------------------ */

export type AchievementCategory = 'Combat' | 'Survival' | 'Mastery' | 'Collection' | 'Dedication';

interface AchCtx {
  p: Progress;
  wallet: Wallet;
}

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  reward: number;
  category: AchievementCategory;
  /** current / target, used for the check and the progress bar. */
  progress: (c: AchCtx) => [number, number];
  /** Text for an extra unlock tied to this achievement. */
  unlocks?: string;
}

const weaponCount = Object.values(POWERS).filter((p) => p.weapon).length;
const upgradeLevels = (w: Wallet) => UPGRADE_IDS.reduce((s, id) => s + w.levels[id], 0);
const ownedSkins = (p: Progress) => SKIN_IDS.filter((id) => ownsSkinIn(p, id)).length;

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_run', name: 'Booted Up', description: 'Finish your first run.', reward: 25, category: 'Dedication', progress: ({ p }) => [p.life.runs, 1] },
  { id: 'kills_500', name: 'Pest Control', description: 'Destroy 500 enemies in total.', reward: 100, category: 'Combat', progress: ({ p }) => [p.life.kills, 500] },
  { id: 'kills_2500', name: 'Exterminator', description: 'Destroy 2,500 enemies in total.', reward: 300, category: 'Combat', progress: ({ p }) => [p.life.kills, 2500] },
  { id: 'kills_10000', name: 'Grid Purifier', description: 'Destroy 10,000 enemies in total.', reward: 800, category: 'Combat', progress: ({ p }) => [p.life.kills, 10000] },
  { id: 'boss_1', name: 'Overseer Down', description: 'Defeat the Overseer.', reward: 150, category: 'Combat', progress: ({ p }) => [p.life.bossKills, 1] },
  { id: 'boss_5', name: 'Reaper', description: 'Defeat the Overseer 5 times.', reward: 400, category: 'Combat', progress: ({ p }) => [p.life.bossKills, 5], unlocks: 'Crimson Reaper skin' },
  { id: 'combo_25', name: 'Chain Reaction', description: 'Build a 25-kill combo.', reward: 75, category: 'Mastery', progress: ({ p }) => [p.bests.combo, 25] },
  { id: 'combo_50', name: 'Overdrive', description: 'Build a 50-kill combo.', reward: 200, category: 'Mastery', progress: ({ p }) => [p.bests.combo, 50] },
  { id: 'combo_100', name: 'Unstoppable', description: 'Build a 100-kill combo.', reward: 500, category: 'Mastery', progress: ({ p }) => [p.bests.combo, 100] },
  { id: 'wave_5', name: 'Wave Rider', description: 'Reach wave 5.', reward: 75, category: 'Survival', progress: ({ p }) => [p.bests.wave, 5] },
  { id: 'wave_10', name: 'Deep Signal', description: 'Reach wave 10.', reward: 200, category: 'Survival', progress: ({ p }) => [p.bests.wave, 10] },
  { id: 'wave_15', name: 'Into the Static', description: 'Reach wave 15.', reward: 450, category: 'Survival', progress: ({ p }) => [p.bests.wave, 15] },
  { id: 'wave_20', name: 'Grid Legend', description: 'Reach wave 20.', reward: 1000, category: 'Survival', progress: ({ p }) => [p.bests.wave, 20] },
  { id: 'time_180', name: 'Three Minute Warning', description: 'Survive 3 minutes in one run.', reward: 75, category: 'Survival', progress: ({ p }) => [Math.floor(p.bests.time), 180] },
  { id: 'time_360', name: 'Endurance', description: 'Survive 6 minutes in one run.', reward: 200, category: 'Survival', progress: ({ p }) => [Math.floor(p.bests.time), 360] },
  { id: 'time_600', name: 'Ghost in the Grid', description: 'Survive 10 minutes in one run.', reward: 500, category: 'Survival', progress: ({ p }) => [Math.floor(p.bests.time), 600], unlocks: 'Ghost Protocol skin' },
  { id: 'nightmare', name: 'Nightmare Fuel', description: 'Survive 2 minutes on Nightmare.', reward: 400, category: 'Survival', progress: ({ p }) => [Math.floor(p.bests.timeByDifficulty.nightmare ?? 0), 120] },
  { id: 'score_10k', name: 'Five Figures', description: 'Score 10,000 in one run.', reward: 75, category: 'Mastery', progress: ({ p }) => [p.bests.score, 10000] },
  { id: 'score_50k', name: 'High Roller', description: 'Score 50,000 in one run.', reward: 250, category: 'Mastery', progress: ({ p }) => [p.bests.score, 50000] },
  { id: 'score_150k', name: 'Neon Royalty', description: 'Score 150,000 in one run.', reward: 750, category: 'Mastery', progress: ({ p }) => [p.bests.score, 150000] },
  { id: 'clean_3', name: 'Untouchable', description: 'Reach wave 3 without taking any damage.', reward: 200, category: 'Mastery', progress: ({ p }) => [p.bests.cleanWave, 3] },
  { id: 'arsenal', name: 'Arms Dealer', description: 'Use every special weapon at least once.', reward: 250, category: 'Collection', progress: ({ p }) => [p.life.weaponKinds.length, weaponCount] },
  { id: 'shards_2000', name: 'Data Hoarder', description: 'Collect 2,000 data shards in total.', reward: 200, category: 'Collection', progress: ({ p }) => [p.life.shards, 2000] },
  { id: 'upgrades_10', name: 'Tinkerer', description: 'Buy 10 upgrade levels.', reward: 100, category: 'Collection', progress: ({ wallet }) => [upgradeLevels(wallet), 10] },
  { id: 'upgrades_max', name: 'Fully Loaded', description: 'Max out any upgrade.', reward: 300, category: 'Collection', progress: ({ wallet }) => [UPGRADE_IDS.some((id) => wallet.levels[id] >= UPGRADES[id].max) ? 1 : 0, 1] },
  { id: 'pilot_2', name: 'New Recruit', description: 'Unlock a second pilot.', reward: 100, category: 'Collection', progress: ({ p }) => [p.characters.length, 2] },
  { id: 'pilots_all', name: 'Full Squadron', description: 'Unlock every pilot.', reward: 1000, category: 'Collection', progress: ({ p }) => [p.characters.length, CHARACTER_IDS.length] },
  { id: 'skins_4', name: 'Fashion Forward', description: 'Own 4 ship skins.', reward: 200, category: 'Collection', progress: ({ p }) => [ownedSkins(p), 4] },
  { id: 'runs_25', name: 'Regular', description: 'Play 25 runs.', reward: 150, category: 'Dedication', progress: ({ p }) => [p.life.runs, 25] },
  { id: 'runs_100', name: 'Veteran', description: 'Play 100 runs.', reward: 500, category: 'Dedication', progress: ({ p }) => [p.life.runs, 100] },
  { id: 'daily_5', name: 'Daily Grinder', description: 'Complete 5 daily challenges.', reward: 250, category: 'Dedication', progress: ({ p }) => [p.life.dailyCompleted, 5] },
  { id: 'daily_25', name: 'Creature of Habit', description: 'Complete 25 daily challenges.', reward: 750, category: 'Dedication', progress: ({ p }) => [p.life.dailyCompleted, 25] },
];

export const ACHIEVEMENT_TOTAL_REWARD = ACHIEVEMENTS.reduce((s, a) => s + a.reward, 0);

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

const PROGRESS_KEY = 'neon-survivor.progress.v1';

function emptyLife(): LifetimeStats {
  return {
    runs: 0, timePlayed: 0, kills: 0, bossKills: 0, score: 0, coinsEarned: 0, shards: 0, powerups: 0, weapons: 0,
    dashes: 0, damageTaken: 0, dailyCompleted: 0, killsByKind: {}, weaponKinds: [], runsByCharacter: {},
  };
}

function emptyBests(): PersonalBests {
  return { score: 0, wave: 0, time: 0, kills: 0, combo: 0, cleanWave: 0, coins: 0, scoreByDifficulty: {}, timeByDifficulty: {}, scoreByCharacter: {} };
}

function freshDaily(date = todayKey()): DailyState {
  return { date, progress: {}, done: [], bonus: false };
}

/** Seed lifetime stats and bests from the older records store so existing players keep their history. */
function migrateFromRecords(): Pick<Progress, 'life' | 'bests'> {
  const life = emptyLife();
  const bests = emptyBests();
  const r = getRecords();
  life.runs = r.stats.gamesPlayed;
  life.timePlayed = r.stats.totalTime;
  life.kills = r.stats.totalKills;
  life.coinsEarned = getWallet().totalEarned;
  bests.wave = r.stats.bestWave;
  for (const s of r.scores) {
    bests.score = Math.max(bests.score, s.score);
    bests.time = Math.max(bests.time, s.time);
    bests.kills = Math.max(bests.kills, s.kills);
    bests.scoreByDifficulty[s.difficulty] = Math.max(bests.scoreByDifficulty[s.difficulty] ?? 0, s.score);
    bests.timeByDifficulty[s.difficulty] = Math.max(bests.timeByDifficulty[s.difficulty] ?? 0, s.time);
  }
  if (r.best) bests.score = Math.max(bests.score, r.best.score);
  return { life, bests };
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function loadProgress(): Progress {
  let stored: Partial<Progress> | null = null;
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    stored = raw ? (JSON.parse(raw) as Partial<Progress>) : null;
  } catch {
    stored = null;
  }
  const base = stored ? { life: emptyLife(), bests: emptyBests() } : migrateFromRecords();
  const life: LifetimeStats = { ...base.life, ...(stored?.life ?? {}) };
  const bests: PersonalBests = { ...base.bests, ...(stored?.bests ?? {}) };
  for (const k of Object.keys(emptyLife()) as (keyof LifetimeStats)[]) {
    if (typeof emptyLife()[k] === 'number') (life as unknown as Record<string, number>)[k] = num(life[k]);
  }
  life.weaponKinds = Array.isArray(life.weaponKinds) ? life.weaponKinds.filter((k) => POWERS[k as PowerKind]?.weapon) : [];
  life.killsByKind = life.killsByKind && typeof life.killsByKind === 'object' ? life.killsByKind : {};
  life.runsByCharacter = life.runsByCharacter && typeof life.runsByCharacter === 'object' ? life.runsByCharacter : {};

  const characters = (Array.isArray(stored?.characters) ? stored.characters : []).filter((c): c is CharacterId => c in CHARACTERS);
  if (!characters.includes('vanguard')) characters.unshift('vanguard');
  const skins = (Array.isArray(stored?.skins) ? stored.skins : []).filter((s): s is SkinId => s in SKINS);
  if (!skins.includes('neon')) skins.unshift('neon');

  const p: Progress = {
    character: stored?.character && characters.includes(stored.character) ? stored.character : 'vanguard',
    skin: stored?.skin && stored.skin in SKINS ? stored.skin : 'neon',
    characters,
    skins,
    achievements: stored?.achievements && typeof stored.achievements === 'object' ? stored.achievements : {},
    life,
    bests,
    daily: stored?.daily && stored.daily.date === todayKey() ? { ...freshDaily(), ...stored.daily } : freshDaily(),
    streak: { count: num(stored?.streak?.count), last: String(stored?.streak?.last ?? '') },
  };
  if (!ownsSkinIn(p, p.skin)) p.skin = 'neon';
  return p;
}

let progress: Progress = loadProgress();
const listeners = new Set<() => void>();

function commit(next: Progress): void {
  progress = next;
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    /* storage unavailable: keep working in memory */
  }
  listeners.forEach((l) => l());
}

export function getProgress(): Progress {
  return progress;
}

/** Roll the daily challenges over at local midnight. */
function rolloverDaily(): void {
  if (progress.daily.date !== todayKey()) commit({ ...progress, daily: freshDaily() });
}
if (typeof window !== 'undefined') {
  window.setInterval(rolloverDaily, 30_000);
  document.addEventListener('visibilitychange', () => !document.hidden && rolloverDaily());
}

export function subscribeProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useProgress(): Progress {
  return useSyncExternalStore(subscribeProgress, getProgress, getProgress);
}

/* ------------------------------------------------------------------ */
/* Unlocks                                                             */
/* ------------------------------------------------------------------ */

function ownsSkinIn(p: Progress, id: SkinId): boolean {
  const cfg = SKINS[id];
  if (!cfg) return false;
  if (cfg.coins === 0 && !cfg.achievement) return true;
  if (cfg.achievement && p.achievements[cfg.achievement]) return true;
  return p.skins.includes(id);
}

export function ownsSkin(id: SkinId): boolean {
  return ownsSkinIn(progress, id);
}

export interface RequirementStatus {
  label: string;
  met: boolean;
}

/** Non-coin requirements for a pilot, with whether each one is met. */
export function characterRequirements(id: CharacterId, p: Progress = progress): RequirementStatus[] {
  const u = CHARACTERS[id].unlock;
  const out: RequirementStatus[] = [];
  if (u.runs) out.push({ label: `Play ${u.runs} runs`, met: p.life.runs >= u.runs });
  if (u.bestWave) out.push({ label: `Reach wave ${u.bestWave}`, met: p.bests.wave >= u.bestWave });
  if (u.bosses) out.push({ label: `Defeat the Overseer ${u.bosses}×`, met: p.life.bossKills >= u.bosses });
  return out;
}

export function buyCharacter(id: CharacterId): boolean {
  if (progress.characters.includes(id)) return false;
  if (characterRequirements(id).some((r) => !r.met)) return false;
  if (!spendCredits(CHARACTERS[id].unlock.coins)) return false;
  commit({ ...progress, characters: [...progress.characters, id], character: id });
  return true;
}

export function selectCharacter(id: CharacterId): void {
  if (progress.characters.includes(id)) commit({ ...progress, character: id });
}

export function buySkin(id: SkinId): boolean {
  const cfg = SKINS[id];
  if (!cfg || cfg.achievement || ownsSkin(id)) return false;
  if (!spendCredits(cfg.coins)) return false;
  commit({ ...progress, skins: [...progress.skins, id], skin: id });
  return true;
}

export function selectSkin(id: SkinId): void {
  if (ownsSkin(id)) commit({ ...progress, skin: id });
}

/* ------------------------------------------------------------------ */
/* Achievements evaluation                                             */
/* ------------------------------------------------------------------ */

export function achievementProgress(a: AchievementDef, p: Progress = progress): [number, number] {
  const [cur, target] = a.progress({ p, wallet: getWallet() });
  return [Math.min(cur, target), target];
}

function unlockable(p: Progress): AchievementDef[] {
  const ctx = { p, wallet: getWallet() };
  return ACHIEVEMENTS.filter((a) => {
    if (p.achievements[a.id]) return false;
    const [cur, target] = a.progress(ctx);
    return cur >= target;
  });
}

/**
 * Unlock any achievements whose condition is now met and pay out their coins.
 * Call after anything that can change progress (a finished run, a purchase).
 */
export function evaluateAchievements(): AchievementDef[] {
  const found: AchievementDef[] = [];
  let p = progress;
  // unlocking can itself satisfy another achievement (e.g. skins owned), so loop until stable
  for (let guard = 0; guard < 5; guard++) {
    const next = unlockable(p);
    if (next.length === 0) break;
    const ach = { ...p.achievements };
    for (const a of next) ach[a.id] = Date.now();
    p = { ...p, achievements: ach };
    found.push(...next);
  }
  if (found.length === 0) return found;
  const coins = found.reduce((s, a) => s + a.reward, 0);
  p = { ...p, life: { ...p.life, coinsEarned: p.life.coinsEarned + coins } };
  commit(p);
  earnCredits(coins);
  return found;
}

/* ------------------------------------------------------------------ */
/* Finishing a run                                                     */
/* ------------------------------------------------------------------ */

export interface DailyResult {
  challenge: DailyChallenge;
  progress: number;
  justCompleted: boolean;
  done: boolean;
}

export interface RunReport {
  runCoins: number;
  dailyCoins: number;
  bonusCoins: number;
  achievementCoins: number;
  totalCoins: number;
  achievements: AchievementDef[];
  dailies: DailyResult[];
  allDailiesJustDone: boolean;
  streak: number;
  records: { label: string; value: string }[];
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Fold a finished run into lifetime stats, personal bests, daily challenges and achievements. */
export function processRun(run: RunResult): RunReport {
  rolloverDaily();
  const p0 = progress;
  const char = run.character ?? p0.character;

  /* lifetime stats */
  const killsByKind = { ...p0.life.killsByKind };
  for (const [k, v] of Object.entries(run.killsByKind ?? {})) killsByKind[k as EnemyKind] = (killsByKind[k as EnemyKind] ?? 0) + (v ?? 0);
  const weaponKinds = [...new Set([...p0.life.weaponKinds, ...(run.weaponKinds ?? [])])];
  const life: LifetimeStats = {
    ...p0.life,
    runs: p0.life.runs + 1,
    timePlayed: p0.life.timePlayed + run.time,
    kills: p0.life.kills + run.kills,
    bossKills: p0.life.bossKills + (run.bossKills ?? 0),
    score: p0.life.score + run.score,
    coinsEarned: p0.life.coinsEarned + run.credits,
    shards: p0.life.shards + (run.shards ?? 0),
    powerups: p0.life.powerups + (run.powerups ?? 0),
    weapons: p0.life.weapons + (run.weapons ?? 0),
    dashes: p0.life.dashes + (run.dashes ?? 0),
    damageTaken: p0.life.damageTaken + (run.damageTaken ?? 0),
    killsByKind,
    weaponKinds,
    runsByCharacter: { ...p0.life.runsByCharacter, [char]: (p0.life.runsByCharacter[char] ?? 0) + 1 },
  };

  /* personal bests */
  const b = p0.bests;
  const records: RunReport['records'] = [];
  const better = (label: string, prev: number, cur: number, show: (n: number) => string) => {
    if (cur > prev && prev > 0) records.push({ label, value: show(cur) });
    return Math.max(prev, cur);
  };
  const bests: PersonalBests = {
    score: better('Score', b.score, run.score, fmt),
    wave: better('Wave', b.wave, run.wave, String),
    time: better('Survival time', b.time, run.time, fmtTime),
    kills: better('Kills', b.kills, run.kills, fmt),
    combo: better('Combo', b.combo, run.maxCombo, String),
    cleanWave: Math.max(b.cleanWave, run.cleanWave ?? 0),
    coins: better('Coins in a run', b.coins, run.credits, fmt),
    scoreByDifficulty: { ...b.scoreByDifficulty, [run.difficulty]: Math.max(b.scoreByDifficulty[run.difficulty] ?? 0, run.score) },
    timeByDifficulty: { ...b.timeByDifficulty, [run.difficulty]: Math.max(b.timeByDifficulty[run.difficulty] ?? 0, run.time) },
    scoreByCharacter: { ...b.scoreByCharacter, [char]: Math.max(b.scoreByCharacter[char] ?? 0, run.score) },
  };

  /* daily challenges */
  const daily: DailyState = { ...p0.daily, progress: { ...p0.daily.progress }, done: [...p0.daily.done] };
  const dailies: DailyResult[] = [];
  let dailyCoins = 0;
  for (const c of dailyChallenges(daily.date)) {
    const t = templateFor(c.id);
    if (!t) continue;
    const before = daily.progress[c.id] ?? 0;
    const value = t.metric(run);
    const after = c.scope === 'day' ? before + value : Math.max(before, value);
    daily.progress[c.id] = after;
    const wasDone = daily.done.includes(c.id);
    const justCompleted = !wasDone && after >= c.target;
    if (justCompleted) {
      daily.done.push(c.id);
      dailyCoins += c.reward;
      life.dailyCompleted += 1;
    }
    dailies.push({ challenge: c, progress: Math.min(after, c.target), justCompleted, done: wasDone || justCompleted });
  }
  let bonusCoins = 0;
  let streak = p0.streak;
  let allDailiesJustDone = false;
  if (!daily.bonus && dailies.length > 0 && dailies.every((d) => d.done)) {
    daily.bonus = true;
    allDailiesJustDone = true;
    const count = streak.last === dayBefore(daily.date) ? streak.count + 1 : 1;
    streak = { count, last: daily.date };
    bonusCoins = DAILY_BONUS + STREAK_STEP * Math.min(count - 1, STREAK_CAP);
  }
  life.coinsEarned += dailyCoins + bonusCoins;

  commit({ ...p0, life, bests, daily, streak });
  if (dailyCoins + bonusCoins > 0) earnCredits(dailyCoins + bonusCoins);

  const achievements = evaluateAchievements();
  const achievementCoins = achievements.reduce((s, a) => s + a.reward, 0);

  return {
    runCoins: run.credits,
    dailyCoins,
    bonusCoins,
    achievementCoins,
    totalCoins: run.credits + dailyCoins + bonusCoins + achievementCoins,
    achievements,
    dailies,
    allDailiesJustDone,
    streak: streak.count,
    records,
  };
}

/** Wipe lifetime stats and personal bests (used by Settings → erase data). Keeps unlocks and achievements. */
export function resetProgressStats(): void {
  commit({ ...progress, life: { ...emptyLife(), dailyCompleted: progress.life.dailyCompleted }, bests: emptyBests() });
}

/** Today's challenges with their stored progress, for menus. */
export function dailyStatus(p: Progress = progress): DailyResult[] {
  return dailyChallenges(p.daily.date).map((c) => {
    const v = p.daily.progress[c.id] ?? 0;
    const done = p.daily.done.includes(c.id);
    return { challenge: c, progress: Math.min(v, c.target), justCompleted: false, done };
  });
}

export function streakAlive(p: Progress = progress): number {
  const today = todayKey();
  return p.streak.last === today || p.streak.last === dayBefore(today) ? p.streak.count : 0;
}

export const ENEMY_KINDS = Object.keys(ENEMIES) as EnemyKind[];
