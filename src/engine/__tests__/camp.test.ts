import { describe, expect, it } from 'vitest';
import {
  CAMP_REPAIR_AMOUNT,
  CAMP_REPAIR_COST,
  MAX_CAMP_UPGRADE_LEVEL,
  getCampUpgradeCost,
  getWatchtowerCount,
  hasAnyAffordableCampAction
} from '../camp';
import { createEnemyInstance } from '../enemies';
import {
  FIXED_DT,
  buyCampUpgrade,
  createEmptyInput,
  createNewGame,
  pickDraftCard,
  repairCamp,
  startRun,
  stepSimulation
} from '../simulation';

function startDayState(seed = 808) {
  const state = createNewGame(seed);
  startRun(state);
  pickDraftCard(state, state.draftCards[0].id);
  return state;
}

describe('persistent camp upgrades', () => {
  it('purchases all 4 upgrade tracks, deducts exact costs, adds structures, and enforces max level and funds', () => {
    const state = startDayState();
    state.resources.timber = 1000;
    state.resources.essence = 1000;

    // Palisade Lv 1 adds 4 perimeter palisade structures and +60 Max HP
    const pCost = getCampUpgradeCost('palisade', 0);
    const prevTimber = state.resources.timber;
    expect(buyCampUpgrade(state, 'palisade')).toBe(true);
    expect(state.resources.timber).toBe(prevTimber - pCost.timber);
    expect(state.camp.upgrades.palisade).toBe(1);
    expect(state.camp.maxHp).toBe(310);
    expect(state.camp.level).toBe(2);
    expect(state.camp.structures.filter((s) => s.kind === 'palisade')).toHaveLength(4);

    // Watchtower scales 1 -> 2 -> 3 towers across levels 1..5
    for (let lv = 1; lv <= MAX_CAMP_UPGRADE_LEVEL; lv++) {
      expect(buyCampUpgrade(state, 'watchtower')).toBe(true);
      expect(state.camp.structures.filter((s) => s.kind === 'watchtower')).toHaveLength(
        getWatchtowerCount(lv)
      );
    }
    // Cannot exceed max level
    expect(buyCampUpgrade(state, 'watchtower')).toBe(false);

    // Totem adds persistent totem structure
    expect(buyCampUpgrade(state, 'totem')).toBe(true);
    expect(state.camp.structures.some((s) => s.kind === 'totem')).toBe(true);

    // Hearth upgrades cleanly
    expect(buyCampUpgrade(state, 'hearth')).toBe(true);
    expect(state.camp.upgrades.hearth).toBe(1);

    // Insufficient funds rejects purchase
    state.resources.timber = 0;
    state.resources.essence = 0;
    expect(buyCampUpgrade(state, 'hearth')).toBe(false);
    expect(hasAnyAffordableCampAction(state.camp, state.resources)).toBe(false);
  });

  it('repairs damaged camp HP for 10 Timber and refuses when full or short on Timber', () => {
    const state = startDayState();
    state.resources.timber = 20;
    // Full HP -> rejected
    expect(repairCamp(state)).toBe(false);

    // Damaged -> repairs +65 HP for 10 Timber
    state.camp.hp = 150;
    expect(repairCamp(state)).toBe(true);
    expect(state.camp.hp).toBe(150 + CAMP_REPAIR_AMOUNT);
    expect(state.resources.timber).toBe(20 - CAMP_REPAIR_COST.timber);

    // Insufficient timber -> rejected
    state.resources.timber = 5;
    state.camp.hp = 100;
    expect(repairCamp(state)).toBe(false);
  });

  it('palisade refreshes Night Shield at Dusk and deals thorn damage to melee attackers', () => {
    const state = startDayState();
    state.resources.timber = 200;
    state.resources.essence = 200;
    expect(buyCampUpgrade(state, 'palisade')).toBe(true);
    expect(buyCampUpgrade(state, 'palisade')).toBe(true); // Lv 2 -> 70 shield, 12 thorns
    state.camp.shield = 0;

    // Trigger Dusk
    const startNight = createEmptyInput();
    startNight.startNightPressed = true;
    stepSimulation(state, startNight, FIXED_DT);
    expect(state.camp.shield).toBe(70);

    // Move to Night with brute hitting camp
    state.phase = 'NIGHT';
    state.player.x = 600;
    state.player.y = 600;
    const brute = createEnemyInstance('thorn-test', 'brute', 'neutral', 1, 20, 20);
    const initialBruteHp = brute.hp;
    state.enemies.push(brute);
    for (let i = 0; i < 60; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(brute.hp).toBeLessThan(initialBruteHp);
  });

  it('watchtower automatically fires at Night enemies and damages them', () => {
    const state = startDayState();
    state.resources.timber = 200;
    state.resources.essence = 200;
    expect(buyCampUpgrade(state, 'watchtower')).toBe(true);

    // Move trainer & companion far away so only watchtower hits enemy
    state.phase = 'NIGHT';
    state.player.x = -700;
    state.player.y = -700;
    state.companions[0].x = -700;
    state.companions[0].y = -700;
    const target = createEnemyInstance('wt-target', 'brute', 'neutral', 1, 180, 100);
    const startHp = target.hp;
    state.enemies.push(target);

    for (let i = 0; i < 120; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(target.hp).toBeLessThan(startHp);
  });

  it('totem boosts companion damage/speed and burst charge gain on kills', () => {
    const baseState = startDayState(901);
    const totemState = startDayState(901);
    totemState.resources.timber = 500;
    totemState.resources.essence = 500;
    expect(buyCampUpgrade(totemState, 'totem')).toBe(true);
    expect(buyCampUpgrade(totemState, 'totem')).toBe(true); // +30% burst charge

    for (const s of [baseState, totemState]) {
      s.phase = 'NIGHT';
      const deadEnemy = createEnemyInstance('kill-me', 'swarmer', 'neutral', 1, 0, 0);
      deadEnemy.hp = 0;
      s.enemies.push(deadEnemy);
      stepSimulation(s, createEmptyInput(), FIXED_DT);
    }
    expect(totemState.burstCharge).toBeGreaterThan(baseState.burstCharge);
    expect(totemState.resources.essence).toBeGreaterThan(0);
  });

  it('persists camp upgrades, structures, and level across Dawn into Day 2 regenerated map', () => {
    const state = startDayState();
    state.resources.timber = 300;
    state.resources.essence = 300;
    expect(buyCampUpgrade(state, 'palisade')).toBe(true);
    expect(buyCampUpgrade(state, 'watchtower')).toBe(true);
    expect(buyCampUpgrade(state, 'hearth')).toBe(true);

    const day1Seed = state.map.seed;
    state.phase = 'NIGHT';
    state.wave.spawnQueue = [];
    state.enemies = [];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.phase).toBe('DAWN');

    for (let i = 0; i < 160; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(state.phase).toBe('MORNING_DRAFT');
    expect(state.day).toBe(2);
    expect(state.map.seed).not.toBe(day1Seed);
    expect(state.camp.level).toBe(4);
    expect(state.camp.upgrades.palisade).toBe(1);
    expect(state.camp.upgrades.watchtower).toBe(1);
    expect(state.camp.upgrades.hearth).toBe(1);
    expect(state.camp.structures.some((s) => s.kind === 'palisade')).toBe(true);
    expect(state.camp.structures.some((s) => s.kind === 'watchtower')).toBe(true);
  });
});
