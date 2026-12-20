import {
  CORE_ELEMENTS_LIVE,
  ELEMENT_INFO_LIVE,
  getCoreElements,
  getElementDef,
  getElementMeta,
  type ElementMeta
} from '../content/index';
import type { ElementType } from './types';

export type { ElementMeta };

export const ELEMENT_INFO: Record<string, ElementMeta> = ELEMENT_INFO_LIVE;
export const CORE_ELEMENTS: readonly ElementType[] = CORE_ELEMENTS_LIVE;
export { getCoreElements, getElementMeta };

export function getElementMultiplier(attacker: ElementType, defender: ElementType): number {
  const atkDef = getElementDef(attacker);
  if (!atkDef) return 1.0;
  return atkDef.matchups[defender] ?? 1.0;
}

export function getEffectivenessLabel(mult: number): 'super' | 'resist' | 'neutral' {
  if (mult > 1.1) return 'super';
  if (mult < 0.9) return 'resist';
  return 'neutral';
}

export interface ElementMatchupSummary {
  beats: ElementType[];
  weakTo: ElementType[];
  resistedBy: ElementType[];
}

export function getElementMatchupSummary(id: ElementType): ElementMatchupSummary {
  const beats: ElementType[] = [];
  const weakTo: ElementType[] = [];
  const resistedBy: ElementType[] = [];

  for (const other of getCoreElements()) {
    if (other === id) continue;
    const atkMult = getElementMultiplier(id, other);
    if (atkMult > 1.1) beats.push(other);
    else if (atkMult < 0.9) resistedBy.push(other);

    const defMult = getElementMultiplier(other, id);
    if (defMult > 1.1) weakTo.push(other);
  }

  return { beats, weakTo, resistedBy };
}
