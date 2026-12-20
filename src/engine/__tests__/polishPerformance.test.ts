import { describe, expect, it } from 'vitest';
import { SoundEngine } from '../../audio/soundEngine';
import { selectNextTip } from '../../ui/tips';
import { createEnemyInstance } from '../enemies';
import { emitGameEvent } from '../events';
import {
  ObjectPool,
  acquireProjectile,
  getPoolStats,
  releaseProjectile
} from '../pool';
import { deserializeRun, serializeRun, type StorageLike } from '../save';
import {
  createDefaultSettings,
  dismissTip,
  loadSettings,
  resetDismissedTips,
  saveSettings
} from '../settings';
import {
  FIXED_DT,
  MAX_PARTICLES,
  addFloatingText,
  addHitstop,
  createEmptyInput,
  createNewGame,
  spawnBurstParticles,
  stepSimulation
} from '../simulation';
import { MAX_HITSTOP, applyDamageToPlayer, triggerSynergyBurst } from '../systems/combat';
import { computeCompanionStats, getSpeciesById } from '../companions';
import type { CompanionInstance } from '../types';

function makeCompanion(id: string, speciesId: string, x: number, y: number): CompanionInstance {
  const sp = getSpeciesById(speciesId);
  const stats = computeCompanionStats(sp, 1);
  return {
    id,
    speciesId,
    element: sp.element,
    role: sp.role,
    level: 1,
    stage: 1,
    formName: sp.forms[0],
    x,
    y,
    z: sp.hoverZ,
    vx: 0,
    vy: 0,
    radius: sp.radius,
    height: stats.height,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    attackCooldown: 0,
    fainted: false,
    reviveTimer: 0,
    facing: 0,
    walkPhase: 0,
    hitFlash: 0,
    attackAnim: 0,
    targetId: null,
    statuses: []
  };
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    }
  };
}

describe('Polish, Audio, Juice, Settings, Tips & Performance (Batch 5)', () => {
  it('#39 ObjectPool enforces maxSize cap and resets recycled projectiles cleanly', () => {
    let created = 0;
    const pool = new ObjectPool(() => ({ id: ++created }), 2);
    const a = pool.acquire();
    const b = pool.acquire();
    const c = pool.acquire();
    expect(created).toBe(3);

    pool.release(a);
    pool.release(b);
    pool.release(c);
    expect(pool.size).toBe(2);

    const d = pool.acquire();
    expect(d).toBe(b);
    expect(created).toBe(3);

    const p1 = acquireProjectile({
      id: 'p1',
      owner: 'companion',
      sourceId: 'c1',
      sourceSpeciesId: 'emberkit',
      element: 'fire',
      x: 10,
      y: 20,
      z: 5,
      vx: 100,
      vy: 0,
      vz: 0,
      gravity: 0,
      radius: 9,
      damage: 25,
      pierce: 2,
      hitIds: ['e1', 'e2'],
      life: 1,
      maxLife: 1,
      splashRadius: 40,
      color: '#ef6c3f'
    });
    p1.hitIds.push('e3');
    releaseProjectile(p1);

    const p2 = acquireProjectile({
      id: 'p2',
      owner: 'enemy',
      element: 'water',
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      gravity: 0,
      radius: 6,
      damage: 5,
      pierce: 0,
      hitIds: [],
      life: 0.5,
      maxLife: 0.5,
      splashRadius: 0,
      color: '#3f9be8'
    });
    expect(p2.id).toBe('p2');
    expect(p2.hitIds.length).toBe(0);
    expect(p2.sourceId).toBeUndefined();
    releaseProjectile(p2);
    expect(getPoolStats().projectiles).toBeGreaterThanOrEqual(1);
  });

  it('#36 spawns death particles, caps at MAX_PARTICLES, integrates gravity, and recycles', () => {
    const state = createNewGame(101);
    state.phase = 'NIGHT';
    state.wave.spawnQueue = [{ delay: 99, archetype: 'swarmer', element: 'fire', portalIndex: 0 }];

    spawnBurstParticles(state, 0, 0, 10, '#ffe066', MAX_PARTICLES + 40, 1);
    expect(state.particles.length).toBe(MAX_PARTICLES);

    const enemy = createEnemyInstance('dead-1', 'swarmer', 'electric', 1, 50, 0);
    enemy.hp = 0;
    state.enemies.push(enemy);
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.particles.length).toBeLessThanOrEqual(MAX_PARTICLES);

    for (let i = 0; i < 60; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(state.particles.length).toBe(0);
    expect(getPoolStats().particles).toBeGreaterThan(0);

    addFloatingText(state, 'TEST', 0, 0, 20, '#fff', 1, 0.05);
    for (let i = 0; i < 10; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(state.floatingTexts.length).toBe(0);
    expect(getPoolStats().floatingTexts).toBeGreaterThan(0);
  });

  it('#36 triggers and caps hitstop on player damage, Synergy Burst, and boss kills', () => {
    const state = createNewGame(202);
    state.phase = 'NIGHT';
    state.wave.spawnQueue = [{ delay: 99, archetype: 'swarmer', element: 'fire', portalIndex: 0 }];

    addHitstop(state, 5);
    expect(state.hitstopTimer).toBe(MAX_HITSTOP);

    state.hitstopTimer = 0;
    applyDamageToPlayer(state, 10, 'fire', 'e1');
    expect(state.hitstopTimer).toBeGreaterThan(0);

    state.hitstopTimer = 0;
    state.burstCharge = state.burstMax;
    state.companions.push(makeCompanion('c1', 'emberkit', 0, 0));
    expect(triggerSynergyBurst(state)).toBe(true);
    expect(state.hitstopTimer).toBeGreaterThan(0);

    state.hitstopTimer = 0;
    const boss = createEnemyInstance('b1', 'boss', 'earth', 3, 120, 0);
    boss.hp = 0;
    state.enemies.push(boss);
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.hitstopTimer).toBeGreaterThan(0.05);
  });

  it('#38 persists settings, clamps volumes, and resets dismissed tips', () => {
    const storage = createMemoryStorage();
    const s = createDefaultSettings();
    s.masterVolume = 2.5;
    s.sfxVolume = -0.3;
    s.musicVolume = 0.25;
    s.muted = true;
    s.screenShake = false;
    s.reducedMotion = true;
    s.colorBlindGlyphs = true;
    dismissTip(s, 'day1_explore');
    dismissTip(s, 'day1_explore');

    expect(saveSettings(s, storage)).toBe(true);
    const loaded = loadSettings(storage);
    expect(loaded.masterVolume).toBe(1);
    expect(loaded.sfxVolume).toBe(0);
    expect(loaded.musicVolume).toBe(0.25);
    expect(loaded.muted).toBe(true);
    expect(loaded.screenShake).toBe(false);
    expect(loaded.reducedMotion).toBe(true);
    expect(loaded.colorBlindGlyphs).toBe(true);
    expect(loaded.dismissedTips).toEqual(['day1_explore']);

    resetDismissedTips(loaded);
    expect(loaded.dismissedTips).toEqual([]);
    expect(loaded.showTips).toBe(true);
  });

  it('#37 selects contextual onboarding tips and respects dismissal', () => {
    const state = createNewGame(303);
    const settings = createDefaultSettings();
    state.phase = 'DAY';
    state.day = 1;
    expect(selectNextTip(state, settings)?.id).toBe('day1_explore');

    dismissTip(settings, 'day1_explore');
    state.resources.timber = 100;
    expect(selectNextTip(state, settings)?.id).toBe('camp_upgrade');

    dismissTip(settings, 'camp_upgrade');
    state.phase = 'NIGHT';
    expect(selectNextTip(state, settings)?.id).toBe('first_night');

    dismissTip(settings, 'first_night');
    state.burstCharge = state.burstMax;
    state.companions.push(makeCompanion('c1', 'emberkit', 0, 0));
    expect(selectNextTip(state, settings)?.id).toBe('burst_ready');

    dismissTip(settings, 'burst_ready');
    state.enemies.push(createEnemyInstance('b1', 'boss', 'earth', 3, 100, 0));
    expect(selectNextTip(state, settings)?.id).toBe('first_boss');

    settings.showTips = false;
    expect(selectNextTip(state, settings)).toBeNull();
  });

  it('#35 SoundEngine attaches to event bus and executes safely in headless Node', () => {
    const state = createNewGame(404);
    const engine = new SoundEngine();
    const detach = engine.attachToState(state);
    const comp = makeCompanion('c1', 'emberkit', 0, 0);
    const enemy = createEnemyInstance('e1', 'boss', 'earth', 3, 0, 0);

    expect(() => {
      engine.unlock();
      engine.setMusicPhase('NIGHT', false);
      emitGameEvent(state, 'onHit', {
        targetKind: 'enemy',
        targetId: 'e1',
        attackerElement: 'fire',
        rawDamage: 20,
        finalDamage: 30,
        multiplier: 1.5
      });
      emitGameEvent(state, 'onKill', { enemy });
      emitGameEvent(state, 'onFaint', { companion: comp, attackerElement: 'water' });
      emitGameEvent(state, 'onRevive', { companion: comp, method: 'trainer' });
      emitGameEvent(state, 'onWaveStart', { day: 1, waveNumber: 1, totalEnemies: 5 });
      emitGameEvent(state, 'onDayStart', { day: 2, biome: 'ashen' });
      emitGameEvent(state, 'onBurst', { day: 1, companions: [comp] });
      emitGameEvent(state, 'onDash', { x: 0, y: 0, dirX: 1, dirY: 0 });
      engine.playUiClick();
      engine.playUpgrade();
      engine.playVictory();
      engine.playGameOver();
      detach();
      engine.dispose();
    }).not.toThrow();
  });

  it('save/load defaults particles and hitstopTimer safely for legacy payloads', () => {
    const state = createNewGame(505);
    const raw = JSON.parse(serializeRun(state));
    delete raw.state.particles;
    delete raw.state.hitstopTimer;
    const loaded = deserializeRun(JSON.stringify(raw));
    expect(loaded).not.toBeNull();
    expect(Array.isArray(loaded?.particles)).toBe(true);
    expect(loaded?.hitstopTimer).toBe(0);
  });
});
