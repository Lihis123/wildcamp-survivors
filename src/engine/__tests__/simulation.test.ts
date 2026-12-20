import { describe, expect, it } from 'vitest';
import { createEnemyInstance } from '../enemies';
import type { CompanionInstance, GamePhase, Pickup } from '../types';
import {
  COMPANION_PICKUP_ANCHOR_RADIUS,
  COMPANION_PICKUP_SELF_RADIUS,
  FIXED_DT,
  buyCampUpgrade,
  createEmptyInput,
  createNewGame,
  pickDraftCard,
  repairCamp,
  startRun,
  stepSimulation
} from '../simulation';

describe('full game loop simulation', () => {
  it('runs Morning Draft → Day (pickups & shrine) → Dusk → Night (Rally, Burst, combat) → Dawn → Day 2 regenerated map with persistent Camp', () => {
    const state = createNewGame(777);
    expect(state.phase).toBe('TITLE');

    startRun(state);
    expect(state.phase).toBe('MORNING_DRAFT');
    expect(state.draftCards).toHaveLength(3);

    const day1Seed = state.map.seed;
    const day1Biome = state.map.biome;

    // Pick starter card
    expect(pickDraftCard(state, state.draftCards[0].id)).toBe(true);
    expect(state.phase).toBe('DAY');
    expect(state.companions).toHaveLength(1);

    // Collect a timber pickup to gather resources, then repair & upgrade camp
    const timber = state.map.pickups.find((p) => p.kind === 'timber')!;
    const startTimber = state.resources.timber;
    state.camp.hp = 180;
    state.player.x = timber.x;
    state.player.y = timber.y;
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(timber.collected).toBe(true);
    expect(state.resources.timber).toBe(startTimber + 15);
    expect(repairCamp(state)).toBe(true);
    expect(state.camp.hp).toBeGreaterThan(180);
    state.resources.timber += 15;
    expect(buyCampUpgrade(state, 'palisade')).toBe(true);
    expect(state.camp.upgrades.palisade).toBe(1);

    // Capture a shrine for a wave buff
    const shrine = state.map.shrines[0];
    state.player.x = shrine.x;
    state.player.y = shrine.y;
    for (let i = 0; i < 120; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(shrine.captured).toBe(true);
    expect(state.wave.activeBuffs.length).toBeGreaterThanOrEqual(1);

    // Trigger Start Night early
    const startNightInput = createEmptyInput();
    startNightInput.startNightPressed = true;
    stepSimulation(state, startNightInput, FIXED_DT);
    expect(state.phase).toBe('DUSK');

    // Advance Dusk → Night
    for (let i = 0; i < 200; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(state.phase).toBe('NIGHT');

    // Rally beacon redirects companion position
    const rallyInput = createEmptyInput();
    rallyInput.rallyWorldPos = { x: 260, y: 0 };
    stepSimulation(state, rallyInput, FIXED_DT);
    expect(state.rallyPoint).toEqual({ x: 260, y: 0 });

    // Trigger Synergy Burst when charged
    state.burstCharge = state.burstMax;
    state.enemies.push(createEnemyInstance('burst-target', 'swarmer', 'neutral', 1, 240, 0));
    const burstInput = createEmptyInput();
    burstInput.burstPressed = true;
    stepSimulation(state, burstInput, FIXED_DT);
    expect(state.burstCharge).toBe(0);

    // Clear wave to trigger Dawn → Day 2 Morning Draft
    state.wave.spawnQueue = [];
    state.enemies = [];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.phase).toBe('DAWN');
    expect(state.stats.nightsSurvived).toBe(1);

    const persistentCampX = state.camp.x;
    const persistentCampY = state.camp.y;
    const persistentCampLevel = state.camp.level;

    // Advance Dawn → Day 2 Morning Draft
    for (let i = 0; i < 160; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(state.phase).toBe('MORNING_DRAFT');
    expect(state.day).toBe(2);
    expect(state.draftCards).toHaveLength(3);
    // Map regenerated dynamically with new seed & different biome
    expect(state.map.seed).not.toBe(day1Seed);
    expect(state.map.biome).not.toBe(day1Biome);
    // Persistent camp preserved
    expect(state.camp.x).toBe(persistentCampX);
    expect(state.camp.y).toBe(persistentCampY);
    expect(state.camp.level).toBe(persistentCampLevel);
  });

  it('ends the run with gameOverReason="player" when trainer HP hits 0', () => {
    const state = createNewGame(55);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);
    state.phase = 'NIGHT';
    state.player.hp = 1;
    state.player.invulnTimer = 0;
    state.enemies.push(createEnemyInstance('killer', 'skirmisher', 'fire', 1, state.player.x + 12, state.player.y));
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    // Wait for attack cooldown
    for (let i = 0; i < 40; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if ((state.phase as GamePhase) === 'GAME_OVER') break;
    }
    expect(state.phase).toBe('GAME_OVER');
    expect(state.gameOverReason).toBe('player');
  });

  it('ends the run with gameOverReason="camp" when Main Camp HP hits 0', () => {
    const state = createNewGame(66);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);
    state.phase = 'NIGHT';
    state.player.x = 650;
    state.player.y = 650;
    state.camp.hp = 1;
    state.camp.shield = 0;
    state.enemies.push(createEnemyInstance('sieger', 'brute', 'earth', 1, 20, 20));
    for (let i = 0; i < 40; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if ((state.phase as GamePhase) === 'GAME_OVER') break;
    }
    expect(state.phase).toBe('GAME_OVER');
    expect(state.gameOverReason).toBe('camp');
  });
});

function makeTestPickup(id: string, kind: Pickup['kind'], x: number, y: number): Pickup {
  return {
    id,
    kind,
    x,
    y,
    radius: 20,
    collected: false,
    bobPhase: 0
  };
}

function makeSecondCompanion(base: CompanionInstance, id: string, x: number, y: number): CompanionInstance {
  return {
    ...base,
    id,
    x,
    y,
    vx: 0,
    vy: 0,
    attackCooldown: 0,
    fainted: false,
    reviveTimer: 0,
    targetId: null
  };
}

describe('companion automatic pickup collection', () => {
  it('automatically moves to and collects nearby timber, berry, and charge pickups with player-identical rewards', () => {
    const state = createNewGame(101);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);

    state.map.obstacles = [];
    state.player.x = 500;
    state.player.y = 500;
    state.player.hp = 50;
    state.burstCharge = 0;
    const comp = state.companions[0];
    comp.x = 500;
    comp.y = 520;
    comp.hp = 40;
    const startTimber = state.resources.timber;
    const startEssence = state.resources.essence;

    const timber = makeTestPickup('t1', 'timber', 500 + 180, 500);
    const berry = makeTestPickup('b1', 'berry', 500, 500 + 180);
    const charge = makeTestPickup('c1', 'charge', 500 - 180, 500);
    state.map.pickups = [timber, berry, charge];

    for (let i = 0; i < 360; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (timber.collected && berry.collected && charge.collected) break;
    }

    expect(timber.collected).toBe(true);
    expect(berry.collected).toBe(true);
    expect(charge.collected).toBe(true);
    expect(state.resources.timber).toBe(startTimber + 15);
    expect(state.resources.essence).toBe(startEssence + 10);
    expect(state.burstCharge).toBe(25);
    expect(state.player.hp).toBe(75);
    expect(comp.hp).toBe(Math.min(comp.maxHp, 40 + Math.round(comp.maxHp * 0.3)));
  });

  it('ignores pickups far outside anchor and self pickup radii', () => {
    const state = createNewGame(102);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);

    state.map.obstacles = [];
    state.player.x = 400;
    state.player.y = 400;
    const comp = state.companions[0];
    comp.x = 420;
    comp.y = 400;

    const farDist = Math.max(COMPANION_PICKUP_ANCHOR_RADIUS, COMPANION_PICKUP_SELF_RADIUS) + 180;
    const farPickup = makeTestPickup('far', 'timber', 400 + farDist, 400);
    state.map.pickups = [farPickup];

    for (let i = 0; i < 120; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }

    expect(farPickup.collected).toBe(false);
    expect(Math.hypot(comp.x - state.player.x, comp.y - state.player.y)).toBeLessThan(120);
  });

  it('collects pickups near a rally point when sent there', () => {
    const state = createNewGame(103);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);

    state.map.obstacles = [];
    state.player.x = 0;
    state.player.y = 100;
    const comp = state.companions[0];
    comp.x = 0;
    comp.y = 140;

    const rallyPickup = makeTestPickup('rp1', 'timber', 580, 0);
    state.map.pickups = [rallyPickup];

    const rallyInput = createEmptyInput();
    rallyInput.rallyWorldPos = { x: 480, y: 0 };
    stepSimulation(state, rallyInput, FIXED_DT);

    for (let i = 0; i < 360; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (rallyPickup.collected) break;
    }

    expect(rallyPickup.collected).toBe(true);
  });

  it('assigns multiple pets to different nearby pickups instead of stacking on one', () => {
    const state = createNewGame(104);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);

    state.map.obstacles = [];
    state.player.x = 400;
    state.player.y = 400;
    const compA = state.companions[0];
    compA.x = 400;
    compA.y = 400;
    const compB = makeSecondCompanion(compA, 'comp-b', 410, 400);
    state.companions.push(compB);

    const west = makeTestPickup('west', 'timber', 400 - 170, 400);
    const east = makeTestPickup('east', 'charge', 400 + 170, 400);
    state.map.pickups = [west, east];

    // Step a couple frames so both pets commit to their assigned pickups
    for (let i = 0; i < 10; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }

    expect(Math.sign(compA.vx)).not.toBe(0);
    expect(Math.sign(compB.vx)).not.toBe(0);
    expect(Math.sign(compA.vx)).toBe(-Math.sign(compB.vx));
  });

  it('prevents a fainted pet from moving toward or collecting a pickup even on top of it', () => {
    const state = createNewGame(105);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);

    state.map.obstacles = [];
    state.player.x = 0;
    state.player.y = 200;
    const comp = state.companions[0];
    comp.x = 600;
    comp.y = 600;
    comp.hp = 0;
    comp.fainted = true;

    const p = makeTestPickup('faint-p', 'berry', 600, 600);
    state.map.pickups = [p];
    const startTimber = state.resources.timber;
    state.player.hp = 50;

    for (let i = 0; i < 60; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }

    expect(p.collected).toBe(false);
    expect(comp.x).toBe(600);
    expect(comp.y).toBe(600);
    expect(state.player.hp).toBe(50);
    expect(state.resources.timber).toBe(startTimber);
  });

  it('prioritizes combat over pickups during NIGHT while idle pets still collect nearby pickups', () => {
    const state = createNewGame(106);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);

    state.phase = 'NIGHT';
    state.map.obstacles = [];
    state.wave.spawnQueue = [
      { delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }
    ];
    state.player.x = 400;
    state.player.y = 400;

    const fighter = state.companions[0];
    fighter.x = 400;
    fighter.y = 400;
    const enemy = createEnemyInstance('e1', 'swarmer', 'neutral', 1, 520, 400);
    state.enemies = [enemy];

    const behindPickup = makeTestPickup('p-behind', 'timber', 270, 400);
    state.map.pickups = [behindPickup];

    // Single pet with enemy in engage range fights instead of turning back for the pickup
    for (let i = 0; i < 15; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(fighter.targetId).toBe(enemy.id);
    expect(behindPickup.collected).toBe(false);

    // Clear enemy and add a second pet scenario: non-engaged pet collects even during NIGHT
    // when outside enemy engage range of its anchor (via rally point)
    state.enemies = [];
    state.map.pickups = [makeTestPickup('p-night', 'charge', 400 + 160, 400)];
    for (let i = 0; i < 180; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (state.map.pickups[0].collected) break;
    }
    expect(state.map.pickups[0].collected).toBe(true);
  });
});
