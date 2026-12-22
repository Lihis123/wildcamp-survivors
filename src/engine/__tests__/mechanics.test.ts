import { describe, expect, it } from 'vitest';
import { createCompanionInstance } from '../cards';
import { getElementMatchupSummary } from '../elements';
import { computeWaveThreatBudget, createEnemyInstance, generateNightWave } from '../enemies';
import { onGameEvent } from '../events';
import { computeStat } from '../modifiers';
import { mulberry32 } from '../rng';
import {
  FIXED_DT,
  MAX_FLOATING_TEXTS,
  addFloatingText,
  createEmptyInput,
  createNewGame,
  pickDraftCard,
  startRun,
  stepSimulation,
  triggerSynergyBurst
} from '../simulation';
import type { Modifier } from '../types';

describe('Phase 0 bug fixes & extensible core mechanics', () => {
  it('Bug #1: Sproutling only maintains 1 heal zone (uniquePerSource) instead of stacking', () => {
    const state = createNewGame(11);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);
    state.phase = 'NIGHT';
    state.map.obstacles = [];
    state.companions = [createCompanionInstance('sp-1', 'sproutling', 1, 0, 120)];
    state.companions[0].attackCooldown = 0;
    state.enemies = [createEnemyInstance('dummy', 'brute', 'neutral', 5, 110, 120)];
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }];

    // Let sproutling attack multiple times (~5 seconds)
    for (let i = 0; i < 300; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (state.enemies.length === 0) break;
    }

    const healZones = state.zones.filter((z) => z.kind === 'heal');
    expect(healZones.length).toBeLessThanOrEqual(1);
    expect(healZones.length).toBe(1);
  });

  it('Bug #2: triggerSynergyBurst is blocked during DAY and DUSK, allowed during NIGHT', () => {
    const state = createNewGame(22);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);
    state.burstCharge = state.burstMax;

    expect(state.phase).toBe('DAY');
    expect(triggerSynergyBurst(state)).toBe(false);
    expect(state.burstCharge).toBe(state.burstMax);

    state.phase = 'DUSK';
    expect(triggerSynergyBurst(state)).toBe(false);
    expect(state.burstCharge).toBe(state.burstMax);

    state.phase = 'NIGHT';
    expect(triggerSynergyBurst(state)).toBe(true);
    expect(state.burstCharge).toBe(0);
  });

  it('Bug #3: electric matchup summary derives directly from type chart (not weak to grass)', () => {
    const summary = getElementMatchupSummary('electric');
    expect(summary.beats).toContain('water');
    expect(summary.weakTo).toContain('earth');
    expect(summary.weakTo).not.toContain('grass');
  });

  it('Bug #4: charger telegraphs windup then deals lunge contact damage and knockback', () => {
    const state = createNewGame(33);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);
    state.phase = 'NIGHT';
    state.map.obstacles = [];
    // Move companion far away so it doesn't kill the charger
    state.companions[0].x = -800;
    state.companions[0].y = -800;
    state.player.x = 300;
    state.player.y = 300;
    state.player.invulnTimer = 0;

    const charger = createEnemyInstance('ch-1', 'charger', 'neutral', 1, 140, 300);
    charger.stateTimer = 0; // immediately trigger windup on first tick
    state.enemies.push(charger);
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }];

    // Tick once -> should enter windup with chargeDir set
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(charger.chargeDir).not.toBeNull();
    expect(charger.chargeWindup).toBeGreaterThan(0);

    const startHp = state.player.hp;
    const startX = state.player.x;
    for (let i = 0; i < 80; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }

    expect(state.player.hp).toBeLessThan(startHp);
    expect(state.player.x).toBeGreaterThan(startX);
  });

  it('Bug #6: consolidates repeated DoT ticks and never evicts high-priority floating texts', () => {
    const state = createNewGame(44);
    addFloatingText(state, 'FAINTED!', 0, 0, 40, '#ff9c9c', 1.1, 2.0, { priority: 'high' });
    addFloatingText(state, '5', 10, 0, 30, '#ff9944', 0.9, 0.7, {
      priority: 'low',
      sourceKey: 'dot:e1:burn',
      amount: 5
    });
    addFloatingText(state, '6', 10, 0, 30, '#ff9944', 0.9, 0.7, {
      priority: 'low',
      sourceKey: 'dot:e1:burn',
      amount: 6
    });
    const dotTexts = state.floatingTexts.filter((ft) => ft.sourceKey === 'dot:e1:burn');
    expect(dotTexts).toHaveLength(1);
    expect(dotTexts[0].text).toBe('11');

    // Flood with low-priority texts past cap
    for (let i = 0; i < MAX_FLOATING_TEXTS + 25; i++) {
      addFloatingText(state, `${i}`, i, 0, 20, '#fff', 1, 1.0, { priority: 'low' });
    }
    expect(state.floatingTexts.length).toBeLessThanOrEqual(MAX_FLOATING_TEXTS);
    expect(state.floatingTexts.some((ft) => ft.text === 'FAINTED!')).toBe(true);
  });

  it('Modifier system stacks additive and multiplicative bonuses with filters', () => {
    const mods: Modifier[] = [
      { source: 'a', stat: 'damage', add: 10 },
      { source: 'b', stat: 'damage', mult: 1.5 },
      { source: 'c', stat: 'damage', mult: 1.2, filter: { element: 'fire' } },
      { source: 'd', stat: 'damage', mult: 2.0, filter: { role: 'tank' } }
    ];
    expect(computeStat(20, 'damage', mods, { element: 'fire', role: 'ranged' })).toBeCloseTo(54);
    expect(computeStat(20, 'damage', mods, { element: 'water', role: 'tank' })).toBeCloseTo(90);
    expect(computeStat(20, 'damage', mods)).toBeCloseTo(45);
  });

  it('EventBus fires lifecycle hooks (onDayStart, onPickup, onWaveStart, onHit, onBurst, onFaint, onRevive, onKill)', () => {
    const state = createNewGame(55);
    const seen: string[] = [];
    for (const evt of [
      'onDayStart',
      'onPickup',
      'onWaveStart',
      'onHit',
      'onBurst',
      'onFaint',
      'onRevive',
      'onKill'
    ] as const) {
      onGameEvent(state, evt, () => {
        seen.push(evt);
      });
    }

    startRun(state);
    pickDraftCard(state, state.draftCards[0].id); // onDayStart

    // Pickup
    const p = state.map.pickups[0];
    state.player.x = p.x;
    state.player.y = p.y;
    stepSimulation(state, createEmptyInput(), FIXED_DT); // onPickup

    // Start night -> Dusk -> Night (onWaveStart)
    const startNight = createEmptyInput();
    startNight.startNightPressed = true;
    stepSimulation(state, startNight, FIXED_DT);
    for (let i = 0; i < 200; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (state.phase === 'NIGHT') break;
    }

    // Burst + Hit + Kill
    state.burstCharge = state.burstMax;
    const victim = createEnemyInstance('v1', 'swarmer', 'neutral', 1, state.companions[0].x + 20, state.companions[0].y);
    victim.hp = 1;
    state.enemies.push(victim);
    const burst = createEmptyInput();
    burst.burstPressed = true;
    stepSimulation(state, burst, FIXED_DT);

    // Faint + Dawn Revive (clear zones and stun companion so killer swings cleanly)
    state.zones = [];
    state.projectiles = [];
    state.companions[0].attackCooldown = 99;
    state.companions[0].statuses = [
      { id: 'stun', remaining: 1, duration: 1, potency: 0, stacks: 1, tickTimer: 0 }
    ];
    state.player.x = 600;
    state.player.y = 600;
    state.player.attackCooldown = 99;
    const killer = createEnemyInstance('k1', 'skirmisher', 'fire', 5, state.companions[0].x + 10, state.companions[0].y);
    killer.damage = 9999;
    killer.attackCooldown = 0;
    state.companions[0].hp = 1;
    state.enemies = [killer];
    for (let i = 0; i < 60; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (state.companions[0].fainted) break;
    }
    state.wave.spawnQueue = [];
    state.enemies = [];
    stepSimulation(state, createEmptyInput(), FIXED_DT); // Dawn -> onRevive

    for (const evt of [
      'onDayStart',
      'onPickup',
      'onWaveStart',
      'onHit',
      'onBurst',
      'onFaint',
      'onRevive',
      'onKill'
    ]) {
      expect(seen).toContain(evt);
    }
  });

  it('Wave director scales threat budget monotonically, respects minNight, and spawns bosses on cadence', () => {
    const state = createNewGame(77);
    let prevBudget = 0;
    for (let day = 1; day <= 20; day++) {
      const b = computeWaveThreatBudget(day);
      expect(b).toBeGreaterThan(prevBudget);
      prevBudget = b;
    }

    const wave1 = generateNightWave(1, state.map, mulberry32(1));
    expect(wave1.spawnQueue.every((e) => e.archetype === 'swarmer' || e.archetype === 'skirmisher')).toBe(true);
    expect(wave1.spawnQueue.some((e) => e.archetype === 'boss')).toBe(false);

    const wave3 = generateNightWave(3, state.map, mulberry32(3));
    expect(wave3.spawnQueue.some((e) => e.archetype === 'boss')).toBe(true);
  });
});
