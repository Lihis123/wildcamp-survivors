import { describe, expect, it } from 'vitest';
import {
  COOP_REVIVE_DURATION,
  getAlivePlayers,
  getAllPlayers,
  getPlayerCompanions
} from '../coop';
import {
  FIXED_DT,
  autoCompletePendingDrafts,
  createEmptyInput,
  createNewGame,
  pickDraftCardForPlayer,
  startRun,
  stepSimulation
} from '../simulation';
import { applyDamageToPlayer } from '../systems/combat';
import { enterDawn, enterDusk, enterNight } from '../systems/phaseSystem';
import {
  applyMapInitToState,
  applySnapshotToClientState,
  buildDynamicSnapshot,
  buildMapInitPayload,
  createClientInterpState
} from '../../net/snapshot';

describe('co-op multiplayer simulation', () => {
  it('creates 2-player and 4-player co-op runs with independent trainers', () => {
    const state2 = createNewGame(1234, {
      coopPlayers: [
        { id: 'p1', name: 'Alice', trainerId: 'ranger' },
        { id: 'p2', name: 'Bob', trainerId: 'ranger' }
      ]
    });
    expect(state2.coopMode).toBe(true);
    expect(getAllPlayers(state2)).toHaveLength(2);
    expect(state2.player).toBe(state2.players![0]);
    expect(state2.players![0].color).not.toBe(state2.players![1].color);

    const state4 = createNewGame(5678, {
      coopPlayers: [
        { id: 'p1', name: 'A', trainerId: 'ranger' },
        { id: 'p2', name: 'B', trainerId: 'ranger' },
        { id: 'p3', name: 'C', trainerId: 'ranger' },
        { id: 'p4', name: 'D', trainerId: 'ranger' }
      ]
    });
    expect(getAllPlayers(state4)).toHaveLength(4);
    expect(new Set(getAllPlayers(state4).map((p) => p.color)).size).toBe(4);
  });

  it('requires all connected players to draft before starting DAY and assigns ownerId', () => {
    const state = createNewGame(42, {
      coopPlayers: [
        { id: 'p1', name: 'Alice', trainerId: 'ranger' },
        { id: 'p2', name: 'Bob', trainerId: 'ranger' }
      ]
    });
    startRun(state);
    expect(state.phase).toBe('MORNING_DRAFT');

    const p1Card = state.players![0].draftCards![0];
    const p2Card = state.players![1].draftCards![0];
    expect(pickDraftCardForPlayer(state, 'p1', p1Card.id)).toBe(true);
    expect(state.phase).toBe('MORNING_DRAFT');
    expect(state.players![0].draftReady).toBe(true);
    expect(getPlayerCompanions(state, 'p1')).toHaveLength(1);
    expect(getPlayerCompanions(state, 'p2')).toHaveLength(0);

    expect(pickDraftCardForPlayer(state, 'p2', p2Card.id)).toBe(true);
    expect(state.phase).toBe('DAY');
    expect(getPlayerCompanions(state, 'p1')).toHaveLength(1);
    expect(getPlayerCompanions(state, 'p2')).toHaveLength(1);
  });

  it('auto-completes pending drafts for AFK players', () => {
    const state = createNewGame(77, {
      coopPlayers: [
        { id: 'p1', name: 'Alice', trainerId: 'ranger' },
        { id: 'p2', name: 'Bob', trainerId: 'ranger' }
      ]
    });
    startRun(state);
    pickDraftCardForPlayer(state, 'p1', state.players![0].draftCards![0].id);
    expect(state.phase).toBe('MORNING_DRAFT');
    expect(autoCompletePendingDrafts(state)).toBe(true);
    expect(state.phase).toBe('DAY');
    expect(getPlayerCompanions(state, 'p2')).toHaveLength(1);
  });

  it('supports independent movement inputs per player', () => {
    const state = createNewGame(99, {
      coopPlayers: [
        { id: 'p1', name: 'Alice', trainerId: 'ranger' },
        { id: 'p2', name: 'Bob', trainerId: 'ranger' }
      ]
    });
    startRun(state);
    autoCompletePendingDrafts(state);

    const p1StartX = state.players![0].x;
    const p2StartX = state.players![1].x;
    const inputs = {
      p1: { ...createEmptyInput(), moveX: 1 },
      p2: { ...createEmptyInput(), moveX: -1 }
    };
    for (let i = 0; i < 15; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT, undefined, inputs);
    }
    expect(state.players![0].x).toBeGreaterThan(p1StartX + 20);
    expect(state.players![1].x).toBeLessThan(p2StartX - 20);
  });

  it('downs trainers instead of ending run while another lives, supports revive and wipe', () => {
    const state = createNewGame(555, {
      coopPlayers: [
        { id: 'p1', name: 'Alice', trainerId: 'ranger' },
        { id: 'p2', name: 'Bob', trainerId: 'ranger' }
      ]
    });
    startRun(state);
    autoCompletePendingDrafts(state);
    enterDusk(state);
    enterNight(state);

    const p1 = state.players![0];
    const p2 = state.players![1];
    p1.x = 220;
    p1.y = 220;
    p2.x = 240;
    p2.y = 220;

    // Down player 1
    applyDamageToPlayer(state, 9999, 'neutral', 'test', undefined, p1);
    expect(p1.downed).toBe(true);
    expect(p1.hp).toBe(0);
    expect(getAlivePlayers(state)).toHaveLength(1);

    // Step simulation — should NOT game over while p2 lives, and p2 revives p1
    const totalSteps = Math.ceil((COOP_REVIVE_DURATION + 0.5) / FIXED_DT);
    for (let i = 0; i < totalSteps; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(state.phase).toBe('NIGHT');
    expect(p1.downed).toBe(false);
    expect(p1.hp).toBeGreaterThan(0);

    // Wipe both trainers -> GAME_OVER
    p1.invulnTimer = 0;
    p2.invulnTimer = 0;
    applyDamageToPlayer(state, 9999, 'neutral', 'test', undefined, p1);
    applyDamageToPlayer(state, 9999, 'neutral', 'test', undefined, p2);
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.phase).toBe('GAME_OVER');
    expect(state.gameOverReason).toBe('player');
  });

  it('auto-revives downed players at Dawn', () => {
    const state = createNewGame(888, {
      coopPlayers: [
        { id: 'p1', name: 'Alice', trainerId: 'ranger' },
        { id: 'p2', name: 'Bob', trainerId: 'ranger' }
      ]
    });
    startRun(state);
    autoCompletePendingDrafts(state);
    enterDusk(state);
    enterNight(state);

    const p1 = state.players![0];
    applyDamageToPlayer(state, 9999, 'neutral', 'test', undefined, p1);
    expect(p1.downed).toBe(true);
    enterDawn(state);
    expect(p1.downed).toBe(false);
    expect(p1.hp).toBeGreaterThan(0);
  });

  it('requires all connected players to vote Start Night during DAY', () => {
    const state = createNewGame(999, {
      coopPlayers: [
        { id: 'p1', name: 'Alice', trainerId: 'ranger' },
        { id: 'p2', name: 'Bob', trainerId: 'ranger' }
      ]
    });
    startRun(state);
    autoCompletePendingDrafts(state);

    stepSimulation(state, createEmptyInput(), FIXED_DT, undefined, {
      p1: { ...createEmptyInput(), startNightPressed: true }
    });
    expect(state.phase).toBe('DAY');
    expect(state.startNightVotes).toEqual(['p1']);

    stepSimulation(state, createEmptyInput(), FIXED_DT, undefined, {
      p2: { ...createEmptyInput(), startNightPressed: true }
    });
    expect(state.phase).toBe('DUSK');
  });

  it('round-trips map_init and dynamic snapshot accurately', () => {
    const serverState = createNewGame(2026, {
      coopPlayers: [
        { id: 'p1', name: 'Alice', trainerId: 'ranger' },
        { id: 'p2', name: 'Bob', trainerId: 'ranger' }
      ]
    });
    startRun(serverState);
    autoCompletePendingDrafts(serverState);
    serverState.players![1].x = 123.4;
    serverState.players![1].y = -45.6;
    serverState.resources.timber = 99;

    const mapInit = buildMapInitPayload(serverState);
    const clientState = applyMapInitToState(null, mapInit, 'p2');
    const interp = createClientInterpState();
    const snap = buildDynamicSnapshot(serverState, 10, [], [], null);
    applySnapshotToClientState(clientState, snap, interp, 'p2');

    expect(clientState.localPlayerId).toBe('p2');
    expect(clientState.player.id).toBe('p2');
    expect(clientState.player.x).toBeCloseTo(123.4, 1);
    expect(clientState.player.y).toBeCloseTo(-45.6, 1);
    expect(clientState.resources.timber).toBe(99);
    expect(clientState.companions).toHaveLength(2);
    expect(clientState.map.seed).toBe(serverState.map.seed);
  });
});
