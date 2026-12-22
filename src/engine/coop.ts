import type { CompanionInstance, GameState, PlayerState, TrainerId } from './types';

export const PLAYER_COLORS = ['#63e6be', '#74c0fc', '#ffa94d', '#f783ac'] as const;
export const COOP_REVIVE_RADIUS = 72;
export const COOP_REVIVE_DURATION = 2.2;
const DEFAULT_MAX_PARTY_SIZE = 6;

export interface CoopPlayerInit {
  id: string;
  name: string;
  trainerId: TrainerId;
  color?: string;
}

export function createCoopPlayerState(
  id: string,
  name: string,
  trainerId: TrainerId,
  color: string,
  maxHp: number,
  x: number,
  y: number
): PlayerState {
  return {
    id,
    name,
    trainerId,
    color,
    x,
    y,
    z: 0,
    vx: 0,
    vy: 0,
    radius: 15,
    height: 36,
    hp: maxHp,
    maxHp,
    speed: 215,
    facing: 0,
    walkPhase: 0,
    invulnTimer: 0,
    hitFlash: 0,
    dashTimer: 0,
    dashCooldown: 0,
    dashMaxCooldown: 2.4,
    dashDirX: 1,
    dashDirY: 0,
    attackCooldown: 0.25,
    attackAnim: 0,
    statuses: [],
    downed: false,
    reviveProgress: 0,
    connected: true,
    rallyPoint: null,
    focusTargetId: null,
    burstCharge: 0,
    burstMax: 100,
    draftCards: [],
    draftRelics: [],
    draftRerollsUsed: 0,
    banishedSpeciesIds: [],
    draftReady: false
  };
}

export function getAllPlayers(state: GameState): PlayerState[] {
  if (state.players && state.players.length > 0) {
    return state.players;
  }
  return [state.player];
}

export function getAlivePlayers(state: GameState): PlayerState[] {
  return getAllPlayers(state).filter((p) => !p.downed && p.hp > 0);
}

export function getConnectedPlayers(state: GameState): PlayerState[] {
  return getAllPlayers(state).filter((p) => p.connected !== false);
}

export function getPlayerById(state: GameState, id?: string | null): PlayerState | undefined {
  if (!id) return undefined;
  return getAllPlayers(state).find((p) => p.id === id);
}

export function getLocalPlayer(state: GameState): PlayerState {
  if (state.localPlayerId) {
    const found = getPlayerById(state, state.localPlayerId);
    if (found) return found;
  }
  return state.player;
}

export function getPlayerCompanions(state: GameState, playerId?: string): CompanionInstance[] {
  if (!state.coopMode) return state.companions;
  const targetId = playerId ?? state.localPlayerId ?? state.player.id;
  if (!targetId) return state.companions;
  return state.companions.filter((c) => c.ownerId === targetId);
}

export function getMaxPartySizeForPlayer(state: GameState): number {
  if (!state.coopMode) return DEFAULT_MAX_PARTY_SIZE;
  const count = getAllPlayers(state).length;
  if (count <= 2) return 5;
  return 4;
}

export function healAllAlivePlayers(state: GameState, amount: number): void {
  if (amount <= 0) return;
  for (const p of getAlivePlayers(state)) {
    p.hp = Math.min(p.maxHp, p.hp + amount);
  }
}

export function grantBurstToPlayers(
  state: GameState,
  amount: number,
  targetPlayer?: PlayerState
): void {
  if (amount <= 0) return;
  if (!state.coopMode) {
    state.burstCharge = Math.min(state.burstMax, state.burstCharge + amount);
    return;
  }
  const targets = targetPlayer ? [targetPlayer] : getAlivePlayers(state);
  for (const p of targets) {
    const maxB = p.burstMax ?? state.burstMax;
    p.burstCharge = Math.min(maxB, (p.burstCharge ?? 0) + amount);
  }
  state.burstCharge = state.player.burstCharge ?? 0;
}

export function syncPrimaryPlayerBurst(state: GameState): void {
  if (state.coopMode) {
    state.burstCharge = state.player.burstCharge ?? 0;
  }
}

export function areAllConnectedPlayersDraftReady(state: GameState): boolean {
  const connected = getConnectedPlayers(state);
  if (connected.length === 0) {
    return getAllPlayers(state).every((p) => Boolean(p.draftReady));
  }
  return connected.every((p) => Boolean(p.draftReady));
}

export function getDraftReadyCounts(state: GameState): { ready: number; total: number } {
  const connected = getConnectedPlayers(state);
  const list = connected.length > 0 ? connected : getAllPlayers(state);
  const ready = list.filter((p) => Boolean(p.draftReady)).length;
  return { ready, total: list.length };
}

export function getStartNightVoteCounts(state: GameState): { votes: number; total: number } {
  const connected = getConnectedPlayers(state);
  const list = connected.length > 0 ? connected : getAllPlayers(state);
  const voteSet = new Set(state.startNightVotes ?? []);
  const votes = list.filter((p) => p.id && voteSet.has(p.id)).length;
  return { votes, total: list.length };
}
