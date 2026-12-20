import type { ElementType } from './types';

export interface ElementMeta {
  id: ElementType;
  name: string;
  glyph: string;
  color: string;
  light: string;
  dark: string;
}

export const ELEMENT_INFO: Record<ElementType, ElementMeta> = {
  fire: {
    id: 'fire',
    name: 'Fire',
    glyph: 'F',
    color: '#ef6c3f',
    light: '#ffb07c',
    dark: '#8f2e17'
  },
  water: {
    id: 'water',
    name: 'Water',
    glyph: 'W',
    color: '#3f9be8',
    light: '#8fd2ff',
    dark: '#184b82'
  },
  grass: {
    id: 'grass',
    name: 'Grass',
    glyph: 'G',
    color: '#57b85f',
    light: '#9ee899',
    dark: '#255c2b'
  },
  electric: {
    id: 'electric',
    name: 'Electric',
    glyph: 'E',
    color: '#f2c938',
    light: '#fff08a',
    dark: '#8c690b'
  },
  earth: {
    id: 'earth',
    name: 'Earth',
    glyph: 'R',
    color: '#c48f5a',
    light: '#e8c499',
    dark: '#694420'
  },
  neutral: {
    id: 'neutral',
    name: 'Neutral',
    glyph: 'N',
    color: '#9aa4b5',
    light: '#d0d7e3',
    dark: '#4c5463'
  }
};

export const CORE_ELEMENTS: readonly ElementType[] = [
  'fire',
  'water',
  'grass',
  'electric',
  'earth'
];

const TYPE_CHART: Record<ElementType, Partial<Record<ElementType, number>>> = {
  fire: {
    grass: 1.5,
    water: 0.65,
    earth: 0.65
  },
  water: {
    fire: 1.5,
    earth: 1.5,
    grass: 0.65,
    electric: 0.65
  },
  grass: {
    water: 1.5,
    earth: 1.5,
    fire: 0.65
  },
  electric: {
    water: 1.5,
    earth: 0.65,
    grass: 0.65
  },
  earth: {
    fire: 1.5,
    electric: 1.5,
    water: 0.65,
    grass: 0.65
  },
  neutral: {}
};

export function getElementMultiplier(attacker: ElementType, defender: ElementType): number {
  if (attacker === 'neutral' || defender === 'neutral') return 1.0;
  return TYPE_CHART[attacker][defender] ?? 1.0;
}

export function getEffectivenessLabel(mult: number): 'super' | 'resist' | 'neutral' {
  if (mult > 1.1) return 'super';
  if (mult < 0.9) return 'resist';
  return 'neutral';
}
