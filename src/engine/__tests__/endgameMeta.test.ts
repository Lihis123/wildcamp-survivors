import { describe, expect, it } from 'vitest';
import { createEnemyInstance, generateNightWave } from '../enemies';
import {
  MAX_RUN_HISTORY,
  createDefaultMetaProfile,
  getDailySeed,
  loadMetaProfile,
  parseSeedInput,
  recordRunToMeta,
  saveMetaProfile,
  unlockMetaPerk,
  unlockTrainer
} from '../meta';
import { mulberry32 } from '../rng';
import { deserializeRun, serializeRun, type StorageLike } from '../save';
import {
  FIXED_DT,
  continueIntoEndless,
  createEmptyInput,
  createNewGame,
  stepSimulation
} from '../simulation';
import { enterDawn } from '../systems/phaseSystem';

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

describe('Endgame, Endless Heat, Meta-Progression & Seeds (Batch 4)', () => {
  it('#32 spawns Apex Overlord on Night 10 without altering Night 3/6/9 boss rotation', () => {
    const state = createNewGame(303);
    const rng = () => 0.25;

    const w3 = generateNightWave(3, state.map, rng);
    const w6 = generateNightWave(6, state.map, rng);
    const w9 = generateNightWave(9, state.map, rng);
    const w10 = generateNightWave(10, state.map, rng);

    expect(w3.spawnQueue.find((e) => e.archetype === 'boss')).toBeDefined();
    expect(w3.spawnQueue.find((e) => e.archetype === 'apex_overlord')).toBeUndefined();
    expect(w6.spawnQueue.find((e) => e.archetype === 'broodmother')).toBeDefined();
    expect(w9.spawnQueue.find((e) => e.archetype === 'storm_colossus')).toBeDefined();
    expect(w10.spawnQueue.find((e) => e.archetype === 'apex_overlord')).toBeDefined();
  });

  it('#32 enters VICTORY on clearing Night 10, continues into Endless, and escalates Heat every 3 nights', () => {
    const state = createNewGame(404);
    state.day = 10;
    state.phase = 'NIGHT';
    state.stats.nightsSurvived = 9;
    state.stats.enemiesDefeated = 80;
    state.stats.bossesDefeated = 2;

    enterDawn(state);
    expect(state.phase).toBe('VICTORY');
    expect(state.victoryReached).toBe(true);
    expect(state.stats.nightsSurvived).toBe(10);
    expect(state.stats.score).toBeGreaterThan(0);

    expect(continueIntoEndless(state)).toBe(true);
    expect(state.endlessMode).toBe(true);
    expect(state.heatLevel).toBe(1);
    expect(state.day).toBe(11);
    expect(state.phase).toBe('MORNING_DRAFT');

    // Surviving Night 13 (3 nights after Night 10) bumps Heat again
    state.day = 13;
    state.phase = 'NIGHT';
    enterDawn(state);
    expect(state.phase).toBe('DAWN');
    expect(state.heatLevel).toBe(2);
  });

  it('#32 scales enemy HP/DMG with Heat and allows triple affixes at Heat >= 3', () => {
    const baseEnemy = createEnemyInstance('e1', 'skirmisher', 'fire', 5, 0, 0, [], 0);
    const heatEnemy = createEnemyInstance('e2', 'skirmisher', 'fire', 5, 0, 0, [], 3);
    expect(heatEnemy.maxHp).toBeGreaterThan(baseEnemy.maxHp);
    expect(heatEnemy.damage).toBeGreaterThan(baseEnemy.damage);

    const state = createNewGame(505);
    let sawTripleAffix = false;
    for (let s = 1; s <= 15; s++) {
      const wave = generateNightWave(8, state.map, mulberry32(s * 97), [], 3);
      if (wave.spawnQueue.some((e) => (e.affixes?.length ?? 0) === 3)) {
        sawTripleAffix = true;
        break;
      }
    }
    expect(sawTripleAffix).toBe(true);
  });

  it('#32 increments bossesDefeated when a boss dies in simulation', () => {
    const state = createNewGame(606);
    state.phase = 'NIGHT';
    state.wave.spawnQueue = [{ delay: 99, archetype: 'swarmer', element: 'fire', portalIndex: 0 }];
    const boss = createEnemyInstance('b1', 'boss', 'earth', 3, 120, 0);
    boss.hp = 0;
    state.enemies.push(boss);

    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.stats.bossesDefeated).toBe(1);
    expect(state.stats.enemiesDefeated).toBe(1);
  });

  it('#33 applies trainer and meta perk bonuses while keeping default ranger camp HP at 250', () => {
    const rangerState = createNewGame(111);
    expect(rangerState.trainerId).toBe('ranger');
    expect(rangerState.camp.maxHp).toBe(250);
    expect(rangerState.resources.timber).toBe(25);

    const pyroState = createNewGame(222, {
      trainerId: 'pyromancer',
      heatLevel: 2,
      unlockedPerks: ['perk_timber', 'perk_essence', 'perk_camp_hull', 'perk_trainer_vitality']
    });
    expect(pyroState.trainerId).toBe('pyromancer');
    expect(pyroState.heatLevel).toBe(2);
    expect(pyroState.relics).toContain('ember_charm');
    expect(pyroState.resources.timber).toBe(35);
    expect(pyroState.resources.essence).toBe(45);
    expect(pyroState.camp.maxHp).toBe(300);
    expect(pyroState.player.maxHp).toBe(125);
  });

  it('#33 records runs, awards achievements once, unlocks trainers/perks, and persists', () => {
    const storage = createMemoryStorage();
    const profile = createDefaultMetaProfile();

    const state = createNewGame(707);
    state.stats.nightsSurvived = 10;
    state.stats.enemiesDefeated = 120;
    state.stats.bossesDefeated = 3;
    state.stats.evolutionsTriggered = 3;
    state.camp.level = 6;
    state.victoryReached = true;

    const r1 = recordRunToMeta(profile, state, 1000);
    expect(r1.baseShards).toBeGreaterThan(0);
    expect(r1.achievementReward).toBeGreaterThan(0);
    expect(r1.newlyUnlockedAchievements.length).toBeGreaterThanOrEqual(5);
    expect(profile.totalVictories).toBe(1);
    expect(profile.bestNight).toBe(10);

    // Second recording of same state must not double-grant already-earned achievements
    const r2 = recordRunToMeta(profile, state, 2000);
    expect(r2.newlyUnlockedAchievements.length).toBe(0);
    expect(r2.achievementReward).toBe(0);

    expect(unlockTrainer(profile, 'pyromancer')).toBe(true);
    expect(unlockTrainer(profile, 'pyromancer')).toBe(false);
    expect(unlockMetaPerk(profile, 'perk_timber')).toBe(true);
    expect(unlockMetaPerk(profile, 'perk_timber')).toBe(false);

    expect(saveMetaProfile(profile, storage)).toBe(true);
    const loaded = loadMetaProfile(storage);
    expect(loaded.unlockedTrainers).toContain('pyromancer');
    expect(loaded.unlockedPerks).toContain('perk_timber');
    expect(loaded.totalRuns).toBe(2);
    expect(loaded.runHistory.length).toBe(2);
  });

  it('#34 parses numeric/string seeds, generates deterministic daily seeds, and caps history at 20', () => {
    expect(parseSeedInput('')).toBeUndefined();
    expect(parseSeedInput('   ')).toBeUndefined();
    expect(parseSeedInput('12345')).toBe(12345);
    expect(parseSeedInput('AlphaSeed')).toBe(parseSeedInput('alphaseed'));
    expect(parseSeedInput('AlphaSeed')).not.toBe(parseSeedInput('BetaSeed'));

    const d1 = getDailySeed(new Date('2026-12-20T01:00:00Z'));
    const d2 = getDailySeed(new Date('2026-12-20T23:59:59Z'));
    const d3 = getDailySeed(new Date('2026-12-21T00:00:00Z'));
    expect(d1).toBe(d2);
    expect(d1).not.toBe(d3);

    const profile = createDefaultMetaProfile();
    const state = createNewGame(808);
    for (let i = 0; i < MAX_RUN_HISTORY + 5; i++) {
      state.runSeed = 1000 + i;
      recordRunToMeta(profile, state, 1000 + i);
    }
    expect(profile.runHistory.length).toBe(MAX_RUN_HISTORY);
    expect(profile.runHistory[0].seed).toBe(1000 + MAX_RUN_HISTORY + 4);
  });

  it('save/load preserves Batch 4 fields and defaults legacy payloads safely', () => {
    const state = createNewGame(909, {
      trainerId: 'warden',
      heatLevel: 2,
      isDailyRun: true
    });
    state.endlessMode = true;
    state.victoryReached = true;
    state.stats.bossesDefeated = 2;
    state.stats.score = 4567;

    const roundTripped = deserializeRun(serializeRun(state));
    expect(roundTripped).not.toBeNull();
    expect(roundTripped?.trainerId).toBe('warden');
    expect(roundTripped?.heatLevel).toBe(2);
    expect(roundTripped?.isDailyRun).toBe(true);
    expect(roundTripped?.endlessMode).toBe(true);
    expect(roundTripped?.victoryReached).toBe(true);
    expect(roundTripped?.stats.bossesDefeated).toBe(2);
    expect(roundTripped?.stats.score).toBe(4567);

    // Strip Batch 4 fields to simulate legacy save
    const raw = JSON.parse(serializeRun(state));
    delete raw.state.trainerId;
    delete raw.state.heatLevel;
    delete raw.state.endlessMode;
    delete raw.state.victoryReached;
    delete raw.state.isDailyRun;
    delete raw.state.stats.bossesDefeated;
    delete raw.state.stats.score;

    const legacy = deserializeRun(JSON.stringify(raw));
    expect(legacy).not.toBeNull();
    expect(legacy?.trainerId).toBe('ranger');
    expect(legacy?.heatLevel).toBe(0);
    expect(legacy?.endlessMode).toBe(false);
    expect(legacy?.victoryReached).toBe(false);
    expect(legacy?.isDailyRun).toBe(false);
    expect(legacy?.stats.bossesDefeated).toBe(0);
    expect(legacy?.stats.score).toBe(0);
  });
});
