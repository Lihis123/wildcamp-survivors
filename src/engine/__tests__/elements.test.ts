import { describe, expect, it } from 'vitest';
import { getEffectivenessLabel, getElementMultiplier } from '../elements';
import type { ElementType } from '../types';

const ALL_ELEMENTS: ElementType[] = ['fire', 'water', 'grass', 'electric', 'earth', 'neutral'];

describe('elemental type chart', () => {
  it('returns super-effective multipliers (1.5x) for expected counters', () => {
    expect(getElementMultiplier('fire', 'grass')).toBe(1.5);
    expect(getElementMultiplier('water', 'fire')).toBe(1.5);
    expect(getElementMultiplier('water', 'earth')).toBe(1.5);
    expect(getElementMultiplier('grass', 'water')).toBe(1.5);
    expect(getElementMultiplier('grass', 'earth')).toBe(1.5);
    expect(getElementMultiplier('electric', 'water')).toBe(1.5);
    expect(getElementMultiplier('earth', 'fire')).toBe(1.5);
    expect(getElementMultiplier('earth', 'electric')).toBe(1.5);
    expect(getEffectivenessLabel(1.5)).toBe('super');
  });

  it('returns resisted multipliers (0.65x) for weak matchups', () => {
    expect(getElementMultiplier('fire', 'water')).toBe(0.65);
    expect(getElementMultiplier('fire', 'earth')).toBe(0.65);
    expect(getElementMultiplier('water', 'grass')).toBe(0.65);
    expect(getElementMultiplier('electric', 'earth')).toBe(0.65);
    expect(getElementMultiplier('grass', 'fire')).toBe(0.65);
    expect(getEffectivenessLabel(0.65)).toBe('resist');
  });

  it('returns neutral (1.0x) whenever neutral is involved', () => {
    for (const el of ALL_ELEMENTS) {
      expect(getElementMultiplier('neutral', el)).toBe(1.0);
      expect(getElementMultiplier(el, 'neutral')).toBe(1.0);
    }
    expect(getEffectivenessLabel(1.0)).toBe('neutral');
  });
});
