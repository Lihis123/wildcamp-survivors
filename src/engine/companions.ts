import {
  COMPANION_SPECIES_LIVE,
  getSpeciesDef,
  type CompanionSpeciesDef
} from '../content/index';
import type { EvolutionBranch } from './types';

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

export function getFormName(
  species: CompanionSpeciesDef,
  level: number,
  branch?: EvolutionBranch
): string {
  const stage = getStageForLevel(level);
  if (stage === 3 && branch === 'b' && species.altStage3) {
    return species.altStage3.formName;
  }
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
  level: number,
  branch?: EvolutionBranch
): ComputedCompanionStats {
  const safeLevel = Math.max(1, Math.floor(level));
  const stage = getStageForLevel(safeLevel);
  const stageMult = stage === 3 ? 1.45 : stage === 2 ? 1.2 : 1.0;
  const levelStep = safeLevel - 1;
  const alt = stage === 3 && branch === 'b' ? species.altStage3 : undefined;

  const maxHp = Math.round((species.baseHp + levelStep * 28) * stageMult * (alt?.hpMult ?? 1));
  const damage = Math.round((species.baseDamage + levelStep * 5.5) * stageMult * (alt?.damageMult ?? 1));
  const cooldown = Math.max(
    0.32,
    species.baseCooldown *
      Math.pow(0.95, levelStep) *
      (stage === 3 ? 0.9 : 1) *
      (alt?.cooldownMult ?? 1)
  );
  const range = species.range + (stage - 1) * 20 + (alt?.rangeBonus ?? 0);
  const moveSpeed = species.moveSpeed + (stage - 1) * 14;
  const radius = species.radius + (stage - 1) * 2.5;
  const height = species.baseHeight + (stage - 1) * 10;

  return {
    stage,
    formName: alt ? alt.formName : species.forms[stage - 1],
    maxHp,
    damage,
    cooldown,
    range,
    moveSpeed,
    radius,
    height
  };
}
