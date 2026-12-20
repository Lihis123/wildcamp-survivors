import { afterEach, describe, expect, it } from 'vitest';
import {
  createRegistrySnapshot,
  defineAffix,
  defineBoss,
  defineBossSpecial,
  defineCampUpgrade,
  defineDayEvent,
  definePickup,
  restoreRegistrySnapshot,
  validateRegistry
} from '../../content/index';
import { createCompanionInstance, generateDraftRelics, generateMorningDraft } from '../cards';
import { createEnemyInstance } from '../enemies';
import { emitGameEvent, onGameEvent } from '../events';
import { generateDynamicMap } from '../mapGen';
import {
  attachAchievementWatcher,
  createDefaultMetaProfile,
  recordRunToMeta,
  unlockBiome,
  unlockRelic,
  unlockSpecies
} from '../meta';
import { mulberry32 } from '../rng';
import { deserializeRun, serializeRun } from '../save';
import {
  FIXED_DT,
  buyCampUpgrade,
  createEmptyInput,
  createNewGame,
  resolveDayEventOption,
  stepSimulation
} from '../simulation';
import { applyStatus, cleanseStatuses } from '../statuses';
import { applyDamageToPlayer, executeCompanionAttack } from '../systems/combat';

describe('Expandable core mechanics (data-driven hooks, ally statuses, full unlocks, live achievements)', () => {
  const baseline = createRegistrySnapshot();

  afterEach(() => {
    restoreRegistrySnapshot(baseline);
  });

  it('supports custom defineAffix with shield, speed, onTick, onDealDamage, and onDeath hooks', () => {
    let ticks = 0;
    let damageDealtHook = 0;
    let deathHook = 0;

    defineAffix({
      id: 'ember_shell',
      name: 'Ember Shell',
      color: '#ff9044',
      description: 'Test affix with custom hooks.',
      minNight: 1,
      weight: 10,
      shieldPctOfMaxHp: 0.5,
      speedMult: 1.5,
      attackCooldownMult: 0.5,
      onSpawn: (enemy) => {
        enemy.shiftTimer = 77;
      },
      onTick: () => {
        ticks += 1;
      },
      onDealDamage: (_s, _e, dealt) => {
        damageDealtHook += dealt;
      },
      onDeath: () => {
        deathHook += 1;
      }
    });

    expect(validateRegistry().ok).toBe(true);

    const state = createNewGame(101);
    state.phase = 'NIGHT';
    state.map.obstacles = [];
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'fire', portalIndex: 0 }];

    const baseEnemy = createEnemyInstance('b', 'skirmisher', 'fire', 1, 0, 0);
    const affixed = createEnemyInstance('a', 'skirmisher', 'fire', 1, state.player.x + 10, state.player.y, ['ember_shell']);
    expect(affixed.maxShield).toBe(Math.round(affixed.maxHp * 0.5));
    expect(affixed.speed).toBeCloseTo(baseEnemy.speed * 1.5);
    expect(affixed.attackCooldown).toBeCloseTo(baseEnemy.attackCooldown * 0.5);
    expect(affixed.shiftTimer).toBe(77);

    affixed.attackCooldown = 0;
    state.enemies = [affixed];
    state.player.invulnTimer = 0;
    for (let i = 0; i < 25; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(ticks).toBeGreaterThan(0);
    expect(damageDealtHook).toBeGreaterThan(0);

    affixed.hp = 0;
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(deathHook).toBe(1);
  });

  it('supports custom defineDayEvent for both modal options and immediate onTrigger', () => {
    defineDayEvent({
      id: 'test_shrine_trader',
      title: 'Test Trader',
      description: 'Test modal event',
      weight: 5000,
      options: [{ id: 'gift', label: 'Take Gift', desc: '+42 Timber' }],
      onResolveOption: (state) => {
        state.resources.timber += 42;
      }
    });

    defineDayEvent({
      id: 'test_instant_boon',
      title: 'Instant Boon',
      description: 'Auto-triggers',
      weight: 10,
      options: [],
      onTrigger: (state, ev) => {
        ev.resolved = true;
        state.resources.essence += 33;
        return true;
      }
    });

    expect(validateRegistry().ok).toBe(true);
    const state = createNewGame(202);
    state.phase = 'DAY';
    state.phaseTimer = 35;
    state.phaseDuration = 35;
    state.map.obstacles = [];
    const preT = state.resources.timber;
    const preE = state.resources.essence;

    state.map.dayEvents = [
      {
        id: 'ev-modal',
        kind: 'test_shrine_trader',
        x: state.player.x,
        y: state.player.y,
        radius: 30,
        title: 'Test Trader',
        description: 'Test',
        options: [{ id: 'gift', label: 'Take Gift', desc: '+42T' }],
        resolved: false
      }
    ];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.activeDayEventId).toBe('ev-modal');
    expect(resolveDayEventOption(state, 'gift')).toBe(true);
    expect(state.resources.timber).toBe(preT + 42);

    state.map.dayEvents = [
      {
        id: 'ev-inst',
        kind: 'test_instant_boon',
        x: state.player.x,
        y: state.player.y,
        radius: 30,
        title: 'Instant Boon',
        description: 'Instant',
        options: [],
        resolved: false
      }
    ];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.resources.essence).toBe(preE + 33);
    expect(state.activeDayEventId).toBeNull();
  });

  it('supports custom defineBossSpecial and inline BossDef.onSpecial', () => {
    let customSpecialCalls = 0;
    defineBossSpecial('test_pulse', (state, boss) => {
      customSpecialCalls += 1;
      boss.shield += 50;
      state.resources.essence += 5;
    });

    defineBoss({
      id: 'test_boss',
      archetype: 'test_boss',
      name: 'Pulse Titan',
      baseHp: 300,
      speed: 50,
      damage: 10,
      radius: 30,
      height: 60,
      attackRange: 50,
      attackCooldown: 1.5,
      burstReward: 20,
      essenceReward: 30,
      cost: 15,
      minNight: 1,
      bossCadence: 5,
      specialKind: 'test_pulse',
      specialCooldown: 4,
      weight: 1,
      tags: ['boss'],
      targetPriority: 'camp_only',
      aggroRadius: 0,
      attackMode: 'melee',
      visual: { shape: 'brute', crown: true }
    });

    expect(validateRegistry().ok).toBe(true);
    const state = createNewGame(303);
    state.phase = 'NIGHT';
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'fire', portalIndex: 0 }];
    const boss = createEnemyInstance('tb', 'test_boss', 'electric', 1, 200, 200);
    boss.specialTimer = 0.01;
    state.enemies = [boss];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(customSpecialCalls).toBe(1);
    expect(boss.shield).toBe(50);
  });

  it('supports custom definePickup and custom turret defineCampUpgrade', () => {
    definePickup({
      id: 'star_dust',
      name: 'Star Dust',
      spawnWeight: 4,
      ringColor: '#d6a4f0',
      onCollect: (state) => {
        state.resources.essence += 50;
      }
    });

    defineCampUpgrade({
      id: 'ballista',
      name: 'Arcane Ballista',
      label: 'BALLISTA',
      shortDesc: 'Custom turret',
      maxLevel: 3,
      costFormula: () => ({ timber: 10, essence: 0 }),
      preview: (lv) => ({ currentText: `Lv.${lv}`, nextText: `Lv.${lv + 1}` }),
      structureSlots: [
        { id: 'camp-ballista-1', kind: 'watchtower', x: 0, y: 120, radius: 16, height: 60, solid: false }
      ],
      structureCountForLevel: (lv) => (lv >= 1 ? 1 : 0),
      turretConfig: (lv) => ({
        damage: 25 * lv,
        range: 420,
        cooldown: 0.5,
        splashRadius: 0,
        projectileSpeed: 600,
        projectileColor: '#8fd2ff',
        element: 'water'
      })
    });

    expect(validateRegistry().ok).toBe(true);
    const state = createNewGame(404);
    state.phase = 'DAY';
    state.resources.timber = 50;
    const preE = state.resources.essence;
    state.map.pickups = [
      {
        id: 'pk-custom',
        kind: 'star_dust',
        x: state.player.x,
        y: state.player.y,
        radius: 20,
        collected: false,
        bobPhase: 0
      }
    ];
    expect(buyCampUpgrade(state, 'ballista')).toBe(true);
    state.enemies = [createEnemyInstance('target-1', 'brute', 'fire', 1, 0, 260)];
    state.camp.turretCooldowns = [0];

    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.resources.essence).toBe(preE + 50);
    expect(state.projectiles.some((p) => p.sourceId === 'camp-ballista-1' && p.element === 'water')).toBe(true);
  });

  it('applies statuses to player & companions and Support role cleanses debuffs', () => {
    const state = createNewGame(505);
    state.phase = 'NIGHT';
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'fire', portalIndex: 0 }];

    // Player slow reduces move speed
    applyDamageToPlayer(state, 5, 'water', 'spitter-1', { id: 'slow', duration: 2.0 });
    expect(state.player.statuses.some((s) => s.id === 'slow')).toBe(true);

    const slowedIn = createEmptyInput();
    slowedIn.moveX = 1;
    stepSimulation(state, slowedIn, FIXED_DT);
    expect(Math.abs(state.player.vx)).toBeLessThan(state.player.speed * 0.7);

    // Support companion cleanses 1 status from nearby player
    const sup = createCompanionInstance('sup-1', 'sproutling', 1, state.player.x + 20, state.player.y);
    const enemy = createEnemyInstance('e-1', 'swarmer', 'neutral', 1, state.player.x + 90, state.player.y);
    state.companions = [sup];
    state.enemies = [enemy];
    executeCompanionAttack(state, sup, enemy);
    expect(state.player.statuses.length).toBe(0);

    // Direct cleanse helper on companion
    applyStatus(sup, 'burn', { duration: 3, potency: 5 });
    expect(cleanseStatuses(sup, 1)).toBe(1);
    expect(sup.statuses.length).toBe(0);
  });

  it('gates species/relics/biomes via meta unlocks and triggers live mid-run achievements without double payout', () => {
    const profile = createDefaultMetaProfile();
    expect(profile.unlockedSpecies).not.toContain('voltwisp');
    expect(profile.unlockedRelics).not.toContain('war_banner');
    expect(profile.unlockedBiomes).not.toContain('ruins');

    // Draft & map generation honor unlocked lists
    const state = createNewGame(606, {
      unlockedSpeciesIds: profile.unlockedSpecies,
      unlockedRelicIds: profile.unlockedRelics,
      unlockedBiomeIds: profile.unlockedBiomes
    });
    state.day = 2;
    const draft = generateMorningDraft(state, mulberry32(1));
    expect(draft.every((c) => c.speciesId !== 'voltwisp')).toBe(true);
    const relics = generateDraftRelics(state, mulberry32(2));
    expect(relics.every((r) => r !== 'war_banner')).toBe(true);
    const m = generateDynamicMap(606, 2, undefined, profile.unlockedBiomes);
    expect(m.biome).not.toBe('ruins');

    // Live achievement unlock fires mid-run on event bus
    const unlockedLive: string[] = [];
    const unsubEvent = onGameEvent(state, 'onAchievementUnlock', (_s, p) => {
      unlockedLive.push(p.id);
    });
    const detachAch = attachAchievementWatcher(state, profile);

    state.stats.nightsSurvived = 1;
    emitGameEvent(state, 'onDayStart', { day: 2, biome: state.map.biome });
    expect(unlockedLive).toContain('ach_first_night');
    const shardsAfterLive = profile.starshards;
    expect(shardsAfterLive).toBe(15);

    // recordRunToMeta must not double-grant ach_first_night
    const rec = recordRunToMeta(profile, state, 1000);
    expect(rec.newlyUnlockedAchievements.some((a) => a.id === 'ach_first_night')).toBe(false);
    expect(profile.starshards).toBe(shardsAfterLive + rec.baseShards);

    // Unlocking bonus species/relic/biome spends Starshards once
    profile.starshards = 200;
    expect(unlockSpecies(profile, 'voltwisp')).toBe(true);
    expect(unlockSpecies(profile, 'voltwisp')).toBe(false);
    expect(unlockRelic(profile, 'war_banner')).toBe(true);
    expect(unlockBiome(profile, 'ruins')).toBe(true);
    expect(profile.unlockedSpecies).toContain('voltwisp');
    expect(profile.unlockedRelics).toContain('war_banner');
    expect(profile.unlockedBiomes).toContain('ruins');

    detachAch();
    unsubEvent();
  });

  it('produces identical combat particle/text state deterministically for identical seeds and defaults ally statuses on load', () => {
    const runOnce = (seed: number) => {
      const s = createNewGame(seed);
      s.phase = 'NIGHT';
      s.map.obstacles = [];
      s.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'fire', portalIndex: 0 }];
      const c = createCompanionInstance('c1', 'emberkit', 1, 0, 100);
      c.attackCooldown = 0;
      s.companions = [c];
      const e = createEnemyInstance('e1', 'swarmer', 'grass', 1, 120, 100);
      s.enemies = [e];
      for (let i = 0; i < 40; i++) stepSimulation(s, createEmptyInput(), FIXED_DT);
      return {
        particles: s.particles.map((p) => ({ x: p.x, y: p.y, vx: p.vx })),
        texts: s.floatingTexts.map((t) => ({ text: t.text, x: t.x, y: t.y }))
      };
    };

    expect(runOnce(777)).toEqual(runOnce(777));

    // Legacy save defaults player.statuses & companion.statuses
    const s = createNewGame(888);
    s.companions = [createCompanionInstance('c1', 'emberkit', 1, 0, 0)];
    const raw = JSON.parse(serializeRun(s));
    delete raw.state.player.statuses;
    delete raw.state.companions[0].statuses;
    const loaded = deserializeRun(JSON.stringify(raw));
    expect(loaded?.player.statuses).toEqual([]);
    expect(loaded?.companions[0].statuses).toEqual([]);
  });
});
