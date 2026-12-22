import type {
  BiomeId,
  CampState,
  CampUpgradeId,
  CompanionInstance,
  DraftCard,
  EnemyInstance,
  FloatingText,
  GamePhase,
  GameState,
  GroundZone,
  InputState,
  PlayerState,
  Projectile,
  RelicId,
  ResourceStock,
  RunStats,
  TrainerId,
  Vec2,
  VisualEffect,
  WaveBuff
} from '../engine/types';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;
export const MAX_ROOM_PLAYERS = 4;

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const idx = Math.floor(Math.random() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET[idx];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length !== ROOM_CODE_LENGTH) return null;
  return cleaned;
}

export interface LobbyPlayerInfo {
  id: string;
  name: string;
  trainerId: TrainerId;
  color: string;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
}

export interface LobbyState {
  roomCode: string;
  status: 'LOBBY' | 'IN_GAME';
  hostId: string;
  heatLevel: number;
  seedRaw: string;
  players: LobbyPlayerInfo[];
  maxPlayers: number;
}

export type CoopAction =
  | { type: 'pick_card'; cardId: string }
  | { type: 'pick_relic'; relicId: RelicId }
  | { type: 'reroll_draft' }
  | { type: 'banish_species'; speciesId: string }
  | { type: 'skip_draft' }
  | { type: 'buy_camp'; id: CampUpgradeId }
  | { type: 'repair_camp' }
  | { type: 'resolve_event'; optionId: string }
  | { type: 'toggle_gather'; companionId?: string }
  | { type: 'continue_endless' }
  | { type: 'return_to_lobby' };

export type ClientMessage =
  | {
      type: 'join';
      name: string;
      trainerId: TrainerId;
      reconnectToken?: string;
    }
  | {
      type: 'update_lobby';
      name?: string;
      trainerId?: TrainerId;
      ready?: boolean;
      heatLevel?: number;
      seedRaw?: string;
    }
  | { type: 'start_game' }
  | { type: 'input'; input: InputState; seq: number }
  | { type: 'action'; action: CoopAction }
  | { type: 'ping'; t: number };

export interface NetMapInitPayload {
  runSeed: number;
  day: number;
  prevBiome?: BiomeId;
  heatLevel: number;
  endlessMode: boolean;
  unlockedBiomeIds?: BiomeId[];
  coopPlayers: Array<{
    id: string;
    name: string;
    trainerId: TrainerId;
    color: string;
  }>;
}

export interface NetPlayerSnapshot {
  id: string;
  name: string;
  trainerId: TrainerId;
  color: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  speed: number;
  facing: number;
  walkPhase: number;
  invulnTimer: number;
  hitFlash: number;
  dashTimer: number;
  dashCooldown: number;
  dashMaxCooldown: number;
  attackAnim: number;
  downed: boolean;
  reviveProgress: number;
  connected: boolean;
  rallyPoint: Vec2 | null;
  focusTargetId: string | null;
  burstCharge: number;
  burstMax: number;
  draftCards: DraftCard[];
  draftRelics: RelicId[];
  draftRerollsUsed: number;
  banishedSpeciesIds: string[];
  draftReady: boolean;
  statuses: PlayerState['statuses'];
}

export interface NetDynamicSnapshot {
  tick: number;
  phase: GamePhase;
  day: number;
  phaseTimer: number;
  phaseDuration: number;
  time: number;
  heatLevel: number;
  endlessMode: boolean;
  victoryReached: boolean;
  gameOverReason: GameState['gameOverReason'];
  resources: ResourceStock;
  camp: CampState;
  players: NetPlayerSnapshot[];
  companions: CompanionInstance[];
  enemies: EnemyInstance[];
  projectiles: Projectile[];
  zones: GroundZone[];
  portalsActive: boolean[];
  pickupsCollected: boolean[];
  shrines: Array<{ progress: number; captured: boolean; guardiansSpawned?: boolean }>;
  dayEventsResolved: boolean[];
  activeDayEventId: string | null;
  activeDayEventOwnerId: string | null;
  startNightVotes: string[];
  wave: {
    waveNumber: number;
    totalEnemies: number;
    spawnedCount: number;
    killedCount: number;
    activeBuffs: WaveBuff[];
  };
  relics: RelicId[];
  stats: RunStats;
  shakeTimer: number;
  shakeIntensity: number;
  newEffects: VisualEffect[];
  newFloatingTexts: FloatingText[];
  draftCountdown: number | null;
}

export type ServerMessage =
  | { type: 'welcome'; playerId: string; reconnectToken: string; roomCode: string }
  | { type: 'lobby'; lobby: LobbyState }
  | { type: 'map_init'; payload: NetMapInitPayload }
  | { type: 'snapshot'; snapshot: NetDynamicSnapshot }
  | { type: 'pong'; t: number }
  | { type: 'error'; message: string };
