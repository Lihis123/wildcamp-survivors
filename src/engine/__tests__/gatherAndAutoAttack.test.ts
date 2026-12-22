import { describe, expect, it } from 'vitest';
import { computePlayerAnimPose } from '../../render/animation';
import {
  applyMapInitToState,
  applySnapshotToClientState,
  buildDynamicSnapshot,
  buildMapInitPayload,
  createClientInterpState
} from '../../net/snapshot';
import { createCompanionInstance } from '../cards';
import { createEnemyInstance } from '../enemies';
import { onGameEvent } from '../events';
import { generateDynamicMap } from '../mapGen';
import { deserializeRun, serializeRun } from '../save';
import {
  COMPANION_PICKUP_ANCHOR_RADIUS,
  FIXED_DT,
  autoCompletePendingDrafts,
  createEmptyInput,
  createNewGame,
  pickDraftCard,
  startRun,
  stepSimulation,
  toggleAllCompanionsGather,
  toggleCompanionGather
} from '../simulation';
import { enterDusk } from '../systems/phaseSystem';
import type { Pickup } from '../types';

function makePickup(id: string, kind: Pickup['kind'], x: number, y: number): Pickup {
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

function startDayState(seed = 303, trainerId = 'ranger') {
  const state = createNewGame(seed, { trainerId });
  startRun(state);
  pickDraftCard(state, state.draftCards[0].id);
  return state;
}

describe('daytime pet resource gathering', () => {
  it('sends a single pet to collect distant pickups while idle pets stay near the trainer', () => {
    const state = startDayState(401);
    state.map.obstacles = [];
    state.player.x = 0;
    state.player.y = 100;

    const scout = state.companions[0];
    scout.x = 0;
    scout.y = 120;
    const guard = createCompanionInstance('guard-1', 'cragpup', 1, 20, 120);
    state.companions.push(guard);

    const farDist = COMPANION_PICKUP_ANCHOR_RADIUS + 420;
    const farPickup = makePickup('far-t', 'timber', farDist, 100);
    state.map.pickups = [farPickup];

    const startTimber = state.resources.timber;
    expect(toggleCompanionGather(state, scout.id)).toBe(true);
    expect(scout.gathering).toBe(true);
    expect(guard.gathering).toBe(false);

    for (let i = 0; i < 420; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (farPickup.collected) break;
    }
    // Advance one tick so companionSystem observes all pickups collected and clears gathering
    stepSimulation(state, createEmptyInput(), FIXED_DT);

    expect(farPickup.collected).toBe(true);
    expect(state.resources.timber).toBe(startTimber + 15);
    expect(Math.hypot(guard.x - state.player.x, guard.y - state.player.y)).toBeLessThan(120);
    // Auto-clears gathering when no uncollected pickups remain
    expect(scout.gathering).toBe(false);
  });

  it('toggles all pets via gatherPressed, fans them across pickups, and recalls via toggle or Recall', () => {
    const state = startDayState(402);
    state.map.obstacles = [];
    state.player.x = 0;
    state.player.y = 0;

    const a = state.companions[0];
    a.x = -20;
    a.y = 0;
    const b = createCompanionInstance('b', 'pebblefin', 1, 20, 0);
    state.companions.push(b);

    const west = makePickup('w', 'timber', -560, 0);
    const east = makePickup('e', 'charge', 560, 0);
    state.map.pickups = [west, east];

    const gatherIn = createEmptyInput();
    gatherIn.gatherPressed = true;
    stepSimulation(state, gatherIn, FIXED_DT);
    expect(a.gathering).toBe(true);
    expect(b.gathering).toBe(true);

    for (let i = 0; i < 12; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(Math.sign(a.vx)).toBe(-Math.sign(b.vx));

    // Pressing G again while all pets are gathering recalls them
    const toggleOff = createEmptyInput();
    toggleOff.gatherPressed = true;
    stepSimulation(state, toggleOff, FIXED_DT);
    expect(a.gathering).toBe(false);
    expect(b.gathering).toBe(false);

    // Re-send and test Recall (R) clears gathering
    expect(toggleAllCompanionsGather(state)).toBe(true);
    expect(a.gathering).toBe(true);
    const recallIn = createEmptyInput();
    recallIn.recallPressed = true;
    stepSimulation(state, recallIn, FIXED_DT);
    expect(a.gathering).toBe(false);
    expect(b.gathering).toBe(false);
  });

  it('clears gathering at Dusk and rejects gathering when fainted, empty, or outside DAY', () => {
    const state = startDayState(403);
    const comp = state.companions[0];
    state.map.pickups = [makePickup('p1', 'timber', 600, 0)];

    expect(toggleCompanionGather(state, comp.id)).toBe(true);
    enterDusk(state);
    expect(comp.gathering).toBe(false);
    expect(toggleCompanionGather(state, comp.id)).toBe(false);
    expect(toggleAllCompanionsGather(state)).toBe(false);

    state.phase = 'DAY';
    comp.fainted = true;
    expect(toggleCompanionGather(state, comp.id)).toBe(false);
    expect(toggleAllCompanionsGather(state)).toBe(false);

    comp.fainted = false;
    state.map.pickups[0].collected = true;
    expect(toggleCompanionGather(state, comp.id)).toBe(false);
    expect(toggleAllCompanionsGather(state)).toBe(false);
  });

  it('navigates around obstacles on a generated map to gather distant pickups', () => {
    const state = createNewGame(90210);
    state.map = generateDynamicMap(90210, 1);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);

    const comp = state.companions[0];
    const farPickup = state.map.pickups.reduce((best, p) => {
      const bd = Math.hypot(best.x - comp.x, best.y - comp.y);
      const pd = Math.hypot(p.x - comp.x, p.y - comp.y);
      return pd > bd ? p : best;
    }, state.map.pickups[0]);
    state.map.pickups = [farPickup];

    expect(toggleCompanionGather(state, comp.id)).toBe(true);
    for (let i = 0; i < 900; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
      if (farPickup.collected) break;
    }
    expect(farPickup.collected).toBe(true);
  });

  it('scopes co-op gathering per owner and round-trips gathering + attackAnim in snapshots', () => {
    const serverState = createNewGame(777, {
      coopPlayers: [
        { id: 'p1', name: 'Alice', trainerId: 'ranger' },
        { id: 'p2', name: 'Bob', trainerId: 'pyromancer' }
      ]
    });
    startRun(serverState);
    autoCompletePendingDrafts(serverState);
    serverState.map.pickups = [makePickup('coop-p', 'timber', 550, 0)];
    serverState.players![0].attackAnim = 0.12;

    expect(toggleAllCompanionsGather(serverState, 'p1')).toBe(true);
    const p1Pet = serverState.companions.find((c) => c.ownerId === 'p1')!;
    const p2Pet = serverState.companions.find((c) => c.ownerId === 'p2')!;
    expect(p1Pet.gathering).toBe(true);
    expect(p2Pet.gathering).toBe(false);

    // P2 cannot toggle P1's pet directly
    expect(toggleCompanionGather(serverState, p1Pet.id, 'p2')).toBe(false);

    const mapInit = buildMapInitPayload(serverState);
    const clientState = applyMapInitToState(null, mapInit, 'p1');
    const interp = createClientInterpState();
    const snap = buildDynamicSnapshot(serverState, 5, [], [], null);
    applySnapshotToClientState(clientState, snap, interp, 'p1');

    expect(clientState.companions.find((c) => c.id === p1Pet.id)?.gathering).toBe(true);
    expect(clientState.companions.find((c) => c.id === p2Pet.id)?.gathering).toBe(false);
    expect(clientState.players![0].attackAnim).toBeCloseTo(0.12, 2);
  });
});

describe('class-flavored player auto-attack', () => {
  it('damages and defeats enemies during both DAY and NIGHT with zero companions', () => {
    for (const phase of ['DAY', 'NIGHT'] as const) {
      const state = createNewGame(501, { trainerId: 'ranger' });
      state.phase = phase;
      state.phaseTimer = phase === 'DAY' ? 35 : 0;
      state.phaseDuration = phase === 'DAY' ? 35 : 0;
      state.map.obstacles = [];
      state.map.shrines = [];
      state.map.dayEvents = [];
      state.companions = [];
      state.player.x = 0;
      state.player.y = 0;
      state.player.attackCooldown = 0;
      state.wave.spawnQueue = [
        { delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }
      ];

      const enemy = createEnemyInstance('solo-e', 'swarmer', 'neutral', 1, 140, 0);
      enemy.attackCooldown = 99;
      state.enemies = [enemy];

      for (let i = 0; i < 240; i++) {
        stepSimulation(state, createEmptyInput(), FIXED_DT);
        if (state.enemies.length === 0) break;
      }

      expect(state.enemies.length).toBe(0);
      expect(state.stats.enemiesDefeated).toBeGreaterThanOrEqual(1);
    }
  });

  it('prioritizes focusTargetId and does not fire when downed or stunned', () => {
    const state = createNewGame(502, { trainerId: 'ranger' });
    state.phase = 'NIGHT';
    state.map.obstacles = [];
    state.companions = [];
    state.player.x = 0;
    state.player.y = 0;
    state.player.attackCooldown = 0;
    state.wave.spawnQueue = [
      { delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }
    ];

    const near = createEnemyInstance('near', 'brute', 'neutral', 5, 90, 0);
    const focused = createEnemyInstance('focus', 'brute', 'neutral', 5, -170, 0);
    near.attackCooldown = 99;
    focused.attackCooldown = 99;
    state.enemies = [near, focused];
    state.focusTargetId = 'focus';

    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.projectiles.length).toBe(1);
    expect(state.projectiles[0].owner).toBe('player');
    expect(state.projectiles[0].vx).toBeLessThan(0);

    // Downed player cannot auto-attack
    state.projectiles = [];
    state.player.downed = true;
    state.player.attackCooldown = 0;
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.projectiles.length).toBe(0);

    // Stunned player cannot auto-attack
    state.player.downed = false;
    state.player.statuses = [
      { id: 'stun', remaining: 1, duration: 1, potency: 0, stacks: 1, tickTimer: 0 }
    ];
    state.player.attackCooldown = 0;
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.projectiles.length).toBe(0);
  });

  it('fires distinct class-flavored attacks and scales with damage modifiers', () => {
    const measureTrainer = (trainerId: string, extraRelics: string[] = []) => {
      const state = createNewGame(600, { trainerId });
      state.phase = 'NIGHT';
      state.map.obstacles = [];
      state.map.shrines = [];
      state.map.dayEvents = [];
      state.companions = [];
      state.relics.push(...extraRelics);
      state.player.x = 0;
      state.player.y = 0;
      state.player.attackCooldown = 0;
      state.wave.spawnQueue = [
        { delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }
      ];

      const target = createEnemyInstance('tgt', 'brute', 'neutral', 5, 130, 0);
      target.attackCooldown = 99;
      state.enemies = [target];

      let hitDamage = 0;
      onGameEvent(state, 'onHit', (_s, p) => {
        if (p.targetKind === 'enemy' && !p.isDot) hitDamage += p.finalDamage;
      });

      stepSimulation(state, createEmptyInput(), FIXED_DT);
      const proj = state.projectiles[0];
      const initialElement = proj.element;
      const initialPierce = proj.pierce;
      for (let i = 0; i < 40; i++) {
        stepSimulation(state, createEmptyInput(), FIXED_DT);
        if (hitDamage > 0) break;
      }

      return { initialElement, initialPierce, target, hitDamage };
    };

    const ranger = measureTrainer('ranger');
    const rangerBuffed = measureTrainer('ranger', ['war_banner']);
    const pyro = measureTrainer('pyromancer');
    const warden = measureTrainer('warden');
    const tempest = measureTrainer('tempest');

    expect(ranger.initialElement).toBe('neutral');
    expect(ranger.initialPierce).toBeGreaterThanOrEqual(1);
    expect(rangerBuffed.hitDamage).toBeGreaterThan(ranger.hitDamage);

    expect(pyro.initialElement).toBe('fire');
    expect(pyro.target.statuses.some((s) => s.id === 'burn')).toBe(true);

    expect(warden.initialElement).toBe('earth');
    expect(warden.target.statuses.some((s) => s.id === 'slow')).toBe(true);

    expect(tempest.initialElement).toBe('electric');
  });

  it('animates player attack pose and defaults new fields in legacy saves', () => {
    const state = startDayState(701);
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.attackAnim = 0.09;
    const pose = computePlayerAnimPose(state.player, 1.0, 1, false);
    expect(pose.state).toBe('attack');
    expect(pose.animProgress).toBeCloseTo(0.5, 2);
    expect(pose.offsetX).toBeGreaterThan(0);

    const raw = JSON.parse(serializeRun(state));
    delete raw.state.player.attackCooldown;
    delete raw.state.player.attackAnim;
    delete raw.state.companions[0].gathering;
    const loaded = deserializeRun(JSON.stringify(raw));
    expect(loaded).not.toBeNull();
    expect(loaded!.player.attackCooldown).toBe(0);
    expect(loaded!.player.attackAnim).toBe(0);
    expect(loaded!.companions[0].gathering).toBe(false);
  });
});
