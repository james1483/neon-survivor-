/* ================================================================== */
/* Pilots (playable characters) and ship skins                         */
/* ================================================================== */

export type ShipShape = 'arrow' | 'dart' | 'stealth' | 'heavy' | 'trident' | 'ring';

export type CharacterId = 'vanguard' | 'striker' | 'phantom' | 'juggernaut' | 'tempest' | 'prospector';

export interface CharacterStats {
  /** Flat change to max health. */
  hp: number;
  /** Multiplier on fire rate. */
  fireRate: number;
  /** Multiplier on move speed. */
  speed: number;
  /** Multiplier on dash cooldown (lower is better). */
  dashCd: number;
  /** Multiplier on damage taken (lower is better). */
  damageTaken: number;
  /** Multiplier on bullet damage. */
  damage: number;
  /** Extra blaster barrels. */
  barrels: number;
  /** Multiplier on shard pickup range. */
  magnet: number;
  /** Multiplier on coins earned during a run. */
  coins: number;
}

export interface UnlockRequirement {
  coins: number;
  /** Optional gate on top of the price. */
  bestWave?: number;
  runs?: number;
  bosses?: number;
}

export interface CharacterConfig {
  name: string;
  role: string;
  description: string;
  shape: ShipShape;
  stats: CharacterStats;
  /** Short bullet points shown in the hangar. */
  perks: [text: string, good: boolean | null][];
  unlock: UnlockRequirement;
}

const BASE: CharacterStats = { hp: 0, fireRate: 1, speed: 1, dashCd: 1, damageTaken: 1, damage: 1, barrels: 0, magnet: 1, coins: 1 };

export const CHARACTERS: Record<CharacterId, CharacterConfig> = {
  vanguard: {
    name: 'Vanguard',
    role: 'All-rounder',
    description: 'The standard-issue interceptor. Reliable, forgiving and good at everything.',
    shape: 'arrow',
    stats: { ...BASE },
    perks: [['Balanced stats', null], ['No weaknesses', null]],
    unlock: { coins: 0 },
  },
  striker: {
    name: 'Striker',
    role: 'Glass cannon',
    description: 'A stripped-down gunship that trades armour for a faster trigger.',
    shape: 'dart',
    stats: { ...BASE, hp: -20, fireRate: 1.2 },
    perks: [['+20% fire rate', true], ['−20 max health', false]],
    unlock: { coins: 1200 },
  },
  phantom: {
    name: 'Phantom',
    role: 'Evasion',
    description: 'A stealth frame built around its dash drive. Hard to pin down, easy to break.',
    shape: 'stealth',
    stats: { ...BASE, hp: -10, speed: 1.12, dashCd: 0.7 },
    perks: [['+12% move speed', true], ['30% faster dash recharge', true], ['−10 max health', false]],
    unlock: { coins: 2000, runs: 5 },
  },
  prospector: {
    name: 'Prospector',
    role: 'Collector',
    description: 'A salvage rig with a long-range tractor field and a nose for profit.',
    shape: 'ring',
    stats: { ...BASE, magnet: 1.6, coins: 1.1, damage: 0.9 },
    perks: [['+60% pickup range', true], ['+10% coins earned', true], ['−10% bullet damage', false]],
    unlock: { coins: 2500, runs: 10 },
  },
  juggernaut: {
    name: 'Juggernaut',
    role: 'Tank',
    description: 'Heavy plating and a reinforced core. Slow to turn, slower to die.',
    shape: 'heavy',
    stats: { ...BASE, hp: 50, speed: 0.9, damageTaken: 0.9 },
    perks: [['+50 max health', true], ['10% less damage taken', true], ['−10% move speed', false]],
    unlock: { coins: 3500, bestWave: 8 },
  },
  tempest: {
    name: 'Tempest',
    role: 'Firestorm',
    description: 'A tri-barrel assault frame that floods the arena with bolts.',
    shape: 'trident',
    stats: { ...BASE, barrels: 1, damage: 0.8, hp: -10 },
    perks: [['+1 blaster barrel', true], ['−20% bullet damage', false], ['−10 max health', false]],
    unlock: { coins: 6000, bestWave: 12, bosses: 2 },
  },
};

export const CHARACTER_IDS = Object.keys(CHARACTERS) as CharacterId[];

/* ------------------------------------------------------------------ */
/* Skins                                                               */
/* ------------------------------------------------------------------ */

export type SkinId = 'neon' | 'magenta' | 'toxic' | 'solar' | 'ultraviolet' | 'crimson' | 'ghost' | 'prism';

export interface SkinPalette {
  /** Main outline / glow colour. Must be #rrggbb (used to build glow sprites). */
  primary: string;
  /** Secondary detail colour. */
  accent: string;
  /** Engine trail colour. */
  trail: string;
  /** Hull fill. */
  hull: string;
  /** Cockpit core. */
  core: string;
}

export interface SkinConfig extends SkinPalette {
  name: string;
  description: string;
  /** Coin price; 0 = free. */
  coins: number;
  /** If set, the skin is earned by unlocking this achievement instead of bought. */
  achievement?: string;
  /** Cycles through the neon spectrum. */
  prism?: boolean;
}

export const SKINS: Record<SkinId, SkinConfig> = {
  neon: { name: 'Neon Classic', description: 'Factory cyan with a violet ion trail.', coins: 0, primary: '#00e5ff', accent: '#a35bff', trail: '#7c7bff', hull: '#0b1030', core: '#ffffff' },
  magenta: { name: 'Magenta Pulse', description: 'Hot pink plating with a cyan wake.', coins: 400, primary: '#ff3df2', accent: '#00e5ff', trail: '#ff6ad5', hull: '#1e0a2a', core: '#ffe6fb' },
  toxic: { name: 'Toxic Bloom', description: 'Radioactive green over deep teal.', coins: 600, primary: '#3dff9e', accent: '#c8ff3d', trail: '#3dffd0', hull: '#06201a', core: '#eafff4' },
  solar: { name: 'Solar Flare', description: 'Molten gold with a burning orange tail.', coins: 900, primary: '#ffd23d', accent: '#ff8a3d', trail: '#ff9d3d', hull: '#221404', core: '#fff7da' },
  ultraviolet: { name: 'Ultraviolet', description: 'Deep violet hull that hums with blacklight.', coins: 1200, primary: '#9d7bff', accent: '#ff3df2', trail: '#7c5cff', hull: '#120a30', core: '#efe8ff' },
  crimson: { name: 'Crimson Reaper', description: 'Awarded for defeating the Overseer five times.', coins: 0, achievement: 'boss_5', primary: '#ff4d5e', accent: '#ffb347', trail: '#ff2a55', hull: '#260810', core: '#ffe3e6' },
  ghost: { name: 'Ghost Protocol', description: 'Awarded for surviving ten minutes in a single run.', coins: 0, achievement: 'time_600', primary: '#e8f3ff', accent: '#8fd3ff', trail: '#b9d8ff', hull: '#10172a', core: '#ffffff' },
  prism: { name: 'Prism', description: 'Shifts through the whole neon spectrum as you fly.', coins: 4000, prism: true, primary: '#00e5ff', accent: '#ff3df2', trail: '#a35bff', hull: '#0c0c24', core: '#ffffff' },
};

export const SKIN_IDS = Object.keys(SKINS) as SkinId[];

/** Neon spectrum used by the Prism skin (hex so glow sprites can be cached). */
export const PRISM_COLORS = ['#00e5ff', '#3d9eff', '#7c5cff', '#a35bff', '#ff3df2', '#ff3d8b', '#ff8a3d', '#ffe14d', '#3dff9e', '#3dffd0'];

export function skinPalette(id: SkinId, time: number): SkinPalette {
  const s = SKINS[id] ?? SKINS.neon;
  if (!s.prism) return s;
  const n = PRISM_COLORS.length;
  const i = ((Math.floor(time * 2.2) % n) + n) % n;
  return {
    ...s,
    primary: PRISM_COLORS[i],
    accent: PRISM_COLORS[(i + 4) % n],
    trail: PRISM_COLORS[(i + 2) % n],
  };
}
