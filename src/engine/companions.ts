import {
  COMPANION_SPECIES_LIVE,
  getSpeciesDef,
  type CompanionSpeciesDef
} from '../content/index';

export const MAX_PARTY_SIZE = 6;

export type CompanionSpecies = CompanionSpeciesDef;
export const COMPANION_SPECIES: readonly CompanionSpeciesDef[] = COMPANION_SPECIES_LIVE;

export function getSpeciesById(id: string): CompanionSpeciesDef {
  return getSpeciesDef(id);
}

export function getStageForLevel(level: number): 1 | 2 | 3 {
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  return 1;
}

export function getFormName(species: CompanionSpeciesDef, level: number): string {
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
  species: CompanionSpeciesDef,
  level: number
): ComputedCompanionStats {
  const safeLevel = Math.max(1, Math.floor(level));
  const stage = getStageForLevel(safeLevel);
  const stageMult = stage === 3 ? 1.45 : stage === 2 ? 1.2 : 1.0;
  const levelStep = safeLevel - 1;

  const maxHp = Math.round((species.baseHp + levelStep * 28) * stageMult);
  const damage = Math.round((species.baseDamage + levelStep * 5.5) * stageMult);
  const cooldown = Math.max(
    0.32,
    species.baseCooldown * Math.pow(0.95, levelStep) * (stage === 3 ? 0.9 : 1)
  );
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
