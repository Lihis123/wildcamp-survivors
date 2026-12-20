import { getAllSynergies, type SynergyDef } from '../content/index';
import type { GameState } from './types';

export interface ActiveSynergy {
  def: SynergyDef;
  count: number;
}

export function computeActiveSynergies(state: GameState): ActiveSynergy[] {
  const active: ActiveSynergy[] = [];
  if (state.companions.length === 0) return active;

  const all = getAllSynergies();
  for (let i = 0; i < all.length; i++) {
    const def = all[i];
    let count = 0;
    for (let j = 0; j < state.companions.length; j++) {
      const c = state.companions[j];
      if (def.match.element !== undefined && c.element !== def.match.element) continue;
      if (def.match.role !== undefined && c.role !== def.match.role) continue;
      count++;
    }
    if (count >= def.threshold) {
      active.push({ def, count });
    }
  }
  return active;
}
