import { getAllCampUpgrades, getRelicDef } from '../content/index';
import { computeActiveSynergies } from './synergies';
import type {
  GameState,
  Modifier,
  ModifierContext,
  ModifierFilter,
  StatId
} from './types';

export function matchesModifierFilter(
  filter: ModifierFilter | undefined,
  ctx?: ModifierContext
): boolean {
  if (!filter) return true;
  if (!ctx) {
    // Filtered modifiers don't match an untargeted/global query
    return false;
  }
  if (filter.element !== undefined && filter.element !== ctx.element) {
    return false;
  }
  if (filter.role !== undefined && filter.role !== ctx.role) {
    return false;
  }
  if (filter.speciesId !== undefined && filter.speciesId !== ctx.speciesId) {
    return false;
  }
  if (filter.tag !== undefined) {
    if (!ctx.tags || !ctx.tags.includes(filter.tag)) {
      return false;
    }
  }
  return true;
}

export function computeStat(
  baseValue: number,
  stat: StatId,
  modifiers: readonly Modifier[],
  ctx?: ModifierContext
): number {
  let addSum = 0;
  let multProd = 1;
  for (let i = 0; i < modifiers.length; i++) {
    const m = modifiers[i];
    if (m.stat !== stat) continue;
    if (!matchesModifierFilter(m.filter, ctx)) continue;
    if (m.add !== undefined) addSum += m.add;
    if (m.mult !== undefined) multProd *= m.mult;
  }
  return (baseValue + addSum) * multProd;
}

export function collectActiveModifiers(state: GameState): Modifier[] {
  const result: Modifier[] = [];

  // 1. Camp upgrade modifiers
  const upgrades = getAllCampUpgrades();
  for (let i = 0; i < upgrades.length; i++) {
    const def = upgrades[i];
    if (!def.modifiers) continue;
    const lv = state.camp.upgrades[def.id] ?? 0;
    if (lv <= 0) continue;
    const mods = def.modifiers(lv);
    for (let j = 0; j < mods.length; j++) result.push(mods[j]);
  }

  // 2. Wave buffs (shrines & temporary wave bonuses)
  for (let i = 0; i < state.wave.activeBuffs.length; i++) {
    const b = state.wave.activeBuffs[i];
    if (b.modifiers && b.modifiers.length > 0) {
      for (let j = 0; j < b.modifiers.length; j++) result.push(b.modifiers[j]);
    } else {
      const filter = b.element ? { element: b.element } : undefined;
      if (b.damageMult !== 1) {
        result.push({ source: b.label, stat: 'damage', mult: b.damageMult, filter });
      }
      if (b.speedMult !== 1) {
        result.push({ source: b.label, stat: 'attackSpeed', mult: b.speedMult, filter });
        result.push({ source: b.label, stat: 'moveSpeed', mult: b.speedMult, filter });
      }
    }
  }

  // 3. Owned relics
  if (state.relics) {
    for (let i = 0; i < state.relics.length; i++) {
      const def = getRelicDef(state.relics[i]);
      if (!def?.modifiers) continue;
      for (let j = 0; j < def.modifiers.length; j++) result.push(def.modifiers[j]);
    }
  }

  // 4. Active elemental & role synergies
  const synergies = computeActiveSynergies(state);
  for (let i = 0; i < synergies.length; i++) {
    const mods = synergies[i].def.modifiers;
    for (let j = 0; j < mods.length; j++) result.push(mods[j]);
  }

  // 5. Explicit run modifiers
  if (state.modifiers) {
    for (let i = 0; i < state.modifiers.length; i++) result.push(state.modifiers[i]);
  }

  return result;
}

export function getStatValue(
  state: GameState,
  baseValue: number,
  stat: StatId,
  ctx?: ModifierContext
): number {
  return computeStat(baseValue, stat, collectActiveModifiers(state), ctx);
}
