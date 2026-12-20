import type { AttackStyle, CompanionRole, ElementType } from './types';

export const MAX_PARTY_SIZE = 6;

export interface CompanionSpecies {
  id: string;
  element: ElementType;
  role: CompanionRole;
  attackStyle: AttackStyle;
  forms: readonly [string, string, string];
  burstName: string;
  summary: string;
  baseHp: number;
  baseDamage: number;
  baseCooldown: number;
  range: number;
  moveSpeed: number;
  radius: number;
  baseHeight: number;
  hoverZ: number;
}

export const COMPANION_SPECIES: readonly CompanionSpecies[] = [
  {
    id: 'emberkit',
    element: 'fire',
    role: 'ranged',
    attackStyle: 'fireball',
    forms: ['Emberkit', 'Flarelynx', 'Solarion'],
    burstName: 'Solar Nova',
    summary: 'Fires burning embers that ignite enemies on hit.',
    baseHp: 95,
    baseDamage: 18,
    baseCooldown: 0.78,
    range: 250,
    moveSpeed: 175,
    radius: 14,
    baseHeight: 30,
    hoverZ: 0
  },
  {
    id: 'pebblefin',
    element: 'water',
    role: 'striker',
    attackStyle: 'hydro_wave',
    forms: ['Pebblefin', 'Tideclaw', 'Leviadon'],
    burstName: 'Tidal Surge',
    summary: 'Launches piercing water arcs that push and slow foes.',
    baseHp: 120,
    baseDamage: 16,
    baseCooldown: 0.72,
    range: 190,
    moveSpeed: 182,
    radius: 15,
    baseHeight: 28,
    hoverZ: 0
  },
  {
    id: 'sproutling',
    element: 'grass',
    role: 'support',
    attackStyle: 'vine_bloom',
    forms: ['Sproutling', 'Thornback', 'Verdantaur'],
    burstName: 'Wild Grove',
    summary: 'Whips foes with vines and drops healing blooms.',
    baseHp: 115,
    baseDamage: 13,
    baseCooldown: 0.95,
    range: 205,
    moveSpeed: 165,
    radius: 14,
    baseHeight: 32,
    hoverZ: 0
  },
  {
    id: 'sparkip',
    element: 'electric',
    role: 'striker',
    attackStyle: 'chain_lightning',
    forms: ['Sparkip', 'Voltfox', 'Raijinn'],
    burstName: 'Thunderstorm',
    summary: 'Fast bolt striker whose lightning chains between enemies.',
    baseHp: 88,
    baseDamage: 15,
    baseCooldown: 0.62,
    range: 235,
    moveSpeed: 215,
    radius: 13,
    baseHeight: 29,
    hoverZ: 0
  },
  {
    id: 'cragpup',
    element: 'earth',
    role: 'tank',
    attackStyle: 'quake_slam',
    forms: ['Cragpup', 'Bouldermane', 'Terragolem'],
    burstName: 'Earthshatter',
    summary: 'Sturdy bruiser that slams the ground with shockwaves.',
    baseHp: 185,
    baseDamage: 20,
    baseCooldown: 1.05,
    range: 86,
    moveSpeed: 148,
    radius: 17,
    baseHeight: 34,
    hoverZ: 0
  },
  {
    id: 'cinderwing',
    element: 'fire',
    role: 'aoe',
    attackStyle: 'feather_burst',
    forms: ['Cinderwing', 'Pyrohawk', 'Phoenixis'],
    burstName: 'Inferno Dive',
    summary: 'Hovering firebird raining splash flames over packs.',
    baseHp: 90,
    baseDamage: 16,
    baseCooldown: 0.9,
    range: 265,
    moveSpeed: 200,
    radius: 13,
    baseHeight: 26,
    hoverZ: 22
  },
  {
    id: 'dewdrop',
    element: 'water',
    role: 'aoe',
    attackStyle: 'cryo_lob',
    forms: ['Dewdrop', 'Frostshell', 'Glaciarch'],
    burstName: 'Blizzard Ring',
    summary: 'Lobs chilling globes that leave slowing frost zones.',
    baseHp: 112,
    baseDamage: 15,
    baseCooldown: 1.08,
    range: 260,
    moveSpeed: 158,
    radius: 14,
    baseHeight: 27,
    hoverZ: 0
  },
  {
    id: 'mossmite',
    element: 'grass',
    role: 'tank',
    attackStyle: 'root_cleave',
    forms: ['Mossmite', 'Brambletusk', 'Elderoot'],
    burstName: 'Root Prison',
    summary: 'Thick sentinel whose cleaves snare packs in thorns.',
    baseHp: 170,
    baseDamage: 17,
    baseCooldown: 0.98,
    range: 92,
    moveSpeed: 142,
    radius: 16,
    baseHeight: 33,
    hoverZ: 0
  }
];

const SPECIES_MAP = new Map<string, CompanionSpecies>(
  COMPANION_SPECIES.map((s) => [s.id, s])
);

export function getSpeciesById(id: string): CompanionSpecies {
  const species = SPECIES_MAP.get(id);
  if (!species) {
    throw new Error(`Unknown companion species: ${id}`);
  }
  return species;
}

export function getStageForLevel(level: number): 1 | 2 | 3 {
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  return 1;
}

export function getFormName(species: CompanionSpecies, level: number): string {
  const stage = getStageForLevel(level);
  return species.forms[stage - 1];
}

export interface ComputedCompanionStats {
  stage: 1 | 2 | 3;
  formName: string;
  maxHp: number;
  damage: number;
  cooldown: number;
  range: number;
  moveSpeed: number;
  radius: number;
  height: number;
}

export function computeCompanionStats(
  species: CompanionSpecies,
  level: number
): ComputedCompanionStats {
  const safeLevel = Math.max(1, Math.floor(level));
  const stage = getStageForLevel(safeLevel);
  const stageMult = stage === 3 ? 1.45 : stage === 2 ? 1.2 : 1.0;
  const levelStep = safeLevel - 1;

  const maxHp = Math.round((species.baseHp + levelStep * 28) * stageMult);
  const damage = Math.round((species.baseDamage + levelStep * 5.5) * stageMult);
  const cooldown = Math.max(0.32, species.baseCooldown * Math.pow(0.95, levelStep) * (stage === 3 ? 0.9 : 1));
  const range = species.range + (stage - 1) * 20;
  const moveSpeed = species.moveSpeed + (stage - 1) * 14;
  const radius = species.radius + (stage - 1) * 2.5;
  const height = species.baseHeight + (stage - 1) * 10;

  return {
    stage,
    formName: species.forms[stage - 1],
    maxHp,
    damage,
    cooldown,
    range,
    moveSpeed,
    radius,
    height
  };
}
