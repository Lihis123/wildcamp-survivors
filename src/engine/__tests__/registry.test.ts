import { afterEach, describe, expect, it } from 'vitest';
import {
  createRegistrySnapshot,
  defineElement,
  defineEnemy,
  defineRelic,
  defineSpecies,
  defineStatus,
  getAllEnemies,
  getAllRelics,
  getAllSpecies,
  getLoadedPackNames,
  restoreRegistrySnapshot,
  validateRegistry
} from '../../content/index';
import { getElementMultiplier } from '../elements';
import { createEnemyInstance, generateNightWave } from '../enemies';
import { collectActiveModifiers, computeStat } from '../modifiers';
import { mulberry32 } from '../rng';
import {
  FIXED_DT,
  createEmptyInput,
  createNewGame,
  stepSimulation
} from '../simulation';
import { createCompanionInstance } from '../cards';

describe('content registry & limitless extensibility', () => {
  const baseline = createRegistrySnapshot();

  afterEach(() => {
    restoreRegistrySnapshot(baseline);
  });

  it('validates default content with zero errors', () => {
    const res = validateRegistry();
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('auto-loads content packs from src/content/packs/*.ts', () => {
    expect(getLoadedPackNames().length).toBeGreaterThanOrEqual(1);
    const speciesIds = new Set(getAllSpecies().map((s) => s.id));
    expect(speciesIds.has('voltwisp')).toBe(true);
    expect(speciesIds.has('terramaw')).toBe(true);
    const enemyIds = new Set(getAllEnemies().map((e) => e.id));
    expect(enemyIds.has('storm_wisp')).toBe(true);
    const relicIds = new Set(getAllRelics().map((r) => r.id));
    expect(relicIds.has('iron_bark')).toBe(true);
    expect(validateRegistry().ok).toBe(true);
  });

  it('reports invalid cross-references and negative costs during validation', () => {
    defineSpecies({
      id: 'bad_species',
      element: 'nonexistent_element',
      role: 'ranged',
      forms: ['A', 'B', 'C'],
      burstName: 'Boom',
      summary: 'Broken test species',
      baseHp: 50,
      baseDamage: 10,
      baseCooldown: 1,
      range: 150,
      moveSpeed: 100,
      radius: 12,
      baseHeight: 24,
      hoverZ: 0,
      attack: {
        effects: [{ type: 'strike', status: { id: 'nonexistent_status' } }]
      },
      burst: { effects: [] }
    });

    const res = validateRegistry();
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('nonexistent_element'))).toBe(true);
    expect(res.errors.some((e) => e.includes('nonexistent_status'))).toBe(true);
  });

  it('runs a brand-new element, stacking status, species, enemy, and relic with zero engine changes', () => {
    // 1. New element
    defineElement({
      id: 'void',
      name: 'Void',
      glyph: 'V',
      color: '#9b59b6',
      light: '#d6a4f0',
      dark: '#4a235a',
      isCore: true,
      emitsLight: true,
      matchups: { earth: 1.5, fire: 0.65 }
    });

    // 2. New stacking DoT status
    defineStatus({
      id: 'corrosion',
      name: 'Corrosion',
      color: '#c3ff68',
      defaultDuration: 3.0,
      stackRule: 'stack_intensity',
      maxStacks: 3,
      tickInterval: 0.25,
      dotElement: 'void'
    });

    // 3. New companion species using void + corrosion
    defineSpecies({
      id: 'voidling',
      element: 'void',
      role: 'ranged',
      forms: ['Voidling', 'Riftclaw', 'Abyssar'],
      burstName: 'Null Collapse',
      summary: 'Strikes enemies with stacking void corrosion.',
      baseHp: 110,
      baseDamage: 20,
      baseCooldown: 0.4,
      range: 240,
      moveSpeed: 180,
      radius: 14,
      baseHeight: 28,
      hoverZ: 0,
      tags: ['void', 'dot'],
      attack: {
        effects: [
          {
            type: 'strike',
            damageMult: 1,
            status: { id: 'corrosion', potencyFlat: 12 },
            vfxKind: 'slash'
          }
        ]
      },
      burst: {
        effects: [
          {
            type: 'nova',
            radius: 200,
            damageMult: 2,
            status: { id: 'corrosion', potencyFlat: 16 }
          }
        ]
      }
    });

    // 4. New enemy eligible on Night 1
    defineEnemy({
      id: 'void_shade',
      archetype: 'void_shade',
      name: 'Void Shade',
      baseHp: 120,
      speed: 70,
      damage: 9,
      radius: 14,
      height: 30,
      attackRange: 28,
      attackCooldown: 1.2,
      burstReward: 8,
      essenceReward: 11,
      cost: 1.0,
      minNight: 1,
      weight: 500, // overwhelmingly likely to appear in test wave
      tags: ['void'],
      targetPriority: 'nearest_ally_or_camp',
      aggroRadius: 200,
      attackMode: 'melee',
      visual: { shape: 'wedge' }
    });

    // 5. New relic with modifier + onKill hook
    let customKills = 0;
    defineRelic({
      id: 'void_sigil',
      name: 'Void Sigil',
      description: '+25% Void damage and +5 Timber on kill.',
      rarity: 'epic',
      modifiers: [
        { source: 'relic:void_sigil', stat: 'damage', mult: 1.25, filter: { element: 'void' } }
      ],
      hooks: {
        onKill: (s) => {
          customKills += 1;
          s.resources.timber += 5;
        }
      }
    });

    // Validate the expanded registry passes!
    expect(validateRegistry().ok).toBe(true);
    expect(getElementMultiplier('void', 'earth')).toBe(1.5);

    const state = createNewGame(321);
    state.phase = 'NIGHT';
    state.relics.push('void_sigil');
    state.map.obstacles = [];

    // Confirm modifier applies to void species
    const mods = collectActiveModifiers(state);
    expect(computeStat(20, 'damage', mods, { element: 'void', speciesId: 'voidling', role: 'ranged', tags: ['void'] })).toBeCloseTo(25);

    // Confirm wave director can spawn the custom enemy
    const wave = generateNightWave(1, state.map, mulberry32(42));
    expect(wave.spawnQueue.some((e) => e.archetype === 'void_shade')).toBe(true);

    // Confirm combat applies & stacks custom DoT status and triggers onKill hook
    const comp = createCompanionInstance('c-void', 'voidling', 1, 0, 120);
    comp.attackCooldown = 0;
    state.companions.push(comp);
    const enemy = createEnemyInstance('e-void', 'void_shade', 'earth', 1, 90, 120);
    const startTimber = state.resources.timber;
    state.enemies.push(enemy);
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }];

    let sawCorrosion = false;
    for (let i = 0; i < 300; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (enemy.statuses.some((s) => s.id === 'corrosion')) sawCorrosion = true;
      if (state.stats.enemiesDefeated >= 1) break;
    }

    expect(sawCorrosion).toBe(true);
    expect(state.stats.enemiesDefeated).toBeGreaterThanOrEqual(1);
    expect(customKills).toBeGreaterThanOrEqual(1);
    expect(state.resources.timber).toBeGreaterThanOrEqual(startTimber + 5);
  });
});
