export type UpgradeId = 'hull' | 'rate' | 'engine' | 'dash' | 'magnet' | 'armor' | 'shield' | 'greed' | 'arsenal';

export interface UpgradeConfig {
  name: string;
  description: string;
  max: number;
  baseCost: number;
  growth: number;
  color: string;
  /** Text describing the bonus at a given level. */
  effect: (level: number) => string;
}

export const UPGRADES: Record<UpgradeId, UpgradeConfig> = {
  hull: {
    name: 'Hull Plating', description: 'Reinforce your ship with extra maximum health.',
    max: 10, baseCost: 60, growth: 1.45, color: '#3dff9e',
    effect: (l) => `+${l * 10} max health`,
  },
  rate: {
    name: 'Overcharged Blaster', description: 'Your blaster fires faster.',
    max: 10, baseCost: 80, growth: 1.45, color: '#ffe14d',
    effect: (l) => `+${l * 10}% fire rate`,
  },
  engine: {
    name: 'Ion Thrusters', description: 'Move faster around the arena.',
    max: 8, baseCost: 60, growth: 1.45, color: '#7c7bff',
    effect: (l) => `+${l * 4}% move speed`,
  },
  dash: {
    name: 'Dash Capacitor', description: 'Your dash recharges sooner.',
    max: 6, baseCost: 50, growth: 1.5, color: '#00e5ff',
    effect: (l) => `-${l * 8}% dash cooldown`,
  },
  magnet: {
    name: 'Shard Magnet', description: 'Data shards are pulled in from farther away.',
    max: 6, baseCost: 40, growth: 1.45, color: '#4da6ff',
    effect: (l) => `+${l * 25}% pickup range`,
  },
  armor: {
    name: 'Armour Weave', description: 'Take less damage from every hit.',
    max: 6, baseCost: 80, growth: 1.5, color: '#ff8a3d',
    effect: (l) => `-${l * 5}% damage taken`,
  },
  shield: {
    name: 'Launch Shield', description: 'Start every run protected by a shield.',
    max: 5, baseCost: 100, growth: 1.55, color: '#a35bff',
    effect: (l) => (l === 0 ? 'no starting shield' : `${l * 2}s starting shield`),
  },
  greed: {
    name: 'Credit Scanner', description: 'Earn more credits from every run.',
    max: 8, baseCost: 120, growth: 1.5, color: '#ffffff',
    effect: (l) => `+${l * 15}% credits earned`,
  },
  arsenal: {
    name: 'Weapon Cache', description: 'Special weapons stay active longer once you pick them up.',
    max: 5, baseCost: 90, growth: 1.5, color: '#ff5c8a',
    effect: (l) => `+${l * 2.5}s weapon time`,
  },
};

export const UPGRADE_IDS = Object.keys(UPGRADES) as UpgradeId[];

export function upgradeCost(id: UpgradeId, level: number): number {
  const u = UPGRADES[id];
  return Math.round((u.baseCost * Math.pow(u.growth, level)) / 5) * 5;
}

export function emptyLevels(): Record<UpgradeId, number> {
  return { hull: 0, rate: 0, engine: 0, dash: 0, magnet: 0, armor: 0, shield: 0, greed: 0, arsenal: 0 };
}
