import {
  getAllAchievements,
  getMetaPerkDef,
  getTrainerDef
} from '../content/index';
import type { StorageLike } from './save';
import type { GameState, MetaPerkId, TrainerId } from './types';

export const META_STORAGE_KEY = 'wildcamp_survivors_meta_v1';
export const MAX_RUN_HISTORY = 20;

export interface RunHistoryEntry {
  seed: number;
  trainerId: TrainerId;
  nightsSurvived: number;
  enemiesDefeated: number;
  bossesDefeated: number;
  score: number;
  heatLevel: number;
  victory: boolean;
  isDailyRun: boolean;
  starshardsEarned: number;
  playedAt: number;
}

export interface MetaProfile {
  version: 1;
  starshards: number;
  unlockedTrainers: TrainerId[];
  unlockedPerks: MetaPerkId[];
  unlockedAchievements: string[];
  selectedTrainerId: TrainerId;
  selectedHeatLevel: number;
  bestScore: number;
  bestNight: number;
  totalRuns: number;
  totalVictories: number;
  runHistory: RunHistoryEntry[];
}

export interface RecordRunResult {
  baseShards: number;
  achievementReward: number;
  starshardsEarned: number;
  newlyUnlockedAchievements: { id: string; name: string; reward: number }[];
  entry: RunHistoryEntry;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function createDefaultMetaProfile(): MetaProfile {
  return {
    version: 1,
    starshards: 0,
    unlockedTrainers: ['ranger'],
    unlockedPerks: [],
    unlockedAchievements: [],
    selectedTrainerId: 'ranger',
    selectedHeatLevel: 0,
    bestScore: 0,
    bestNight: 0,
    totalRuns: 0,
    totalVictories: 0,
    runHistory: []
  };
}

export function loadMetaProfile(storage?: StorageLike | null): MetaProfile {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return createDefaultMetaProfile();
  try {
    const raw = store.getItem(META_STORAGE_KEY);
    if (!raw) return createDefaultMetaProfile();
    const parsed = JSON.parse(raw) as Partial<MetaProfile>;
    if (!parsed || typeof parsed !== 'object') return createDefaultMetaProfile();

    const base = createDefaultMetaProfile();
    const unlockedTrainers = Array.isArray(parsed.unlockedTrainers)
      ? Array.from(new Set(['ranger', ...parsed.unlockedTrainers.filter((t) => typeof t === 'string')]))
      : base.unlockedTrainers;

    const selectedTrainerId =
      typeof parsed.selectedTrainerId === 'string' &&
      unlockedTrainers.includes(parsed.selectedTrainerId)
        ? parsed.selectedTrainerId
        : 'ranger';

    return {
      version: 1,
      starshards: typeof parsed.starshards === 'number' && parsed.starshards >= 0 ? Math.floor(parsed.starshards) : 0,
      unlockedTrainers,
      unlockedPerks: Array.isArray(parsed.unlockedPerks)
        ? Array.from(new Set(parsed.unlockedPerks.filter((p) => typeof p === 'string')))
        : [],
      unlockedAchievements: Array.isArray(parsed.unlockedAchievements)
        ? Array.from(new Set(parsed.unlockedAchievements.filter((a) => typeof a === 'string')))
        : [],
      selectedTrainerId,
      selectedHeatLevel:
        typeof parsed.selectedHeatLevel === 'number' && parsed.selectedHeatLevel >= 0
          ? Math.min(10, Math.floor(parsed.selectedHeatLevel))
          : 0,
      bestScore: typeof parsed.bestScore === 'number' && parsed.bestScore >= 0 ? Math.floor(parsed.bestScore) : 0,
      bestNight: typeof parsed.bestNight === 'number' && parsed.bestNight >= 0 ? Math.floor(parsed.bestNight) : 0,
      totalRuns: typeof parsed.totalRuns === 'number' && parsed.totalRuns >= 0 ? Math.floor(parsed.totalRuns) : 0,
      totalVictories:
        typeof parsed.totalVictories === 'number' && parsed.totalVictories >= 0
          ? Math.floor(parsed.totalVictories)
          : 0,
      runHistory: Array.isArray(parsed.runHistory)
        ? parsed.runHistory.slice(0, MAX_RUN_HISTORY)
        : []
    };
  } catch {
    return createDefaultMetaProfile();
  }
}

export function saveMetaProfile(profile: MetaProfile, storage?: StorageLike | null): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return false;
  try {
    store.setItem(META_STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

function hashStringToUint32(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h === 0 ? 1 : h;
}

export function parseSeedInput(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed) >>> 0;
    return n === 0 ? 1 : n;
  }
  return hashStringToUint32(trimmed.toLowerCase());
}

export function getDailySeed(date: Date = new Date()): number {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return hashStringToUint32(`wildcamp-daily-${y}-${m}-${d}`);
}

export function computeRunScore(state: GameState): number {
  const nightsPts = state.stats.nightsSurvived * 250;
  const killsPts = state.stats.enemiesDefeated * 6;
  const bossPts = state.stats.bossesDefeated * 450;
  const evoPts = state.stats.evolutionsTriggered * 180;
  const campPts = state.camp.level * 100;
  const victoryBonus = state.victoryReached ? 1200 : 0;
  const raw = nightsPts + killsPts + bossPts + evoPts + campPts + victoryBonus;
  const heatMult = 1 + Math.max(0, state.heatLevel) * 0.2;
  return Math.round(raw * heatMult);
}

export function computeRunStarshards(state: GameState): number {
  const base =
    state.stats.nightsSurvived * 5 +
    state.stats.bossesDefeated * 12 +
    Math.floor(state.stats.enemiesDefeated / 25) +
    (state.victoryReached ? 25 : 0);
  const heatMult = 1 + Math.max(0, state.heatLevel) * 0.15;
  return Math.max(1, Math.round(base * heatMult));
}

export function recordRunToMeta(
  profile: MetaProfile,
  state: GameState,
  playedAt = Date.now()
): RecordRunResult {
  const score = computeRunScore(state);
  state.stats.score = score;

  const baseShards = computeRunStarshards(state);
  const newlyUnlockedAchievements: { id: string; name: string; reward: number }[] = [];
  let achievementReward = 0;

  for (const ach of getAllAchievements()) {
    if (profile.unlockedAchievements.includes(ach.id)) continue;
    let earned = false;
    try {
      earned = ach.check(state);
    } catch {
      earned = false;
    }
    if (earned) {
      profile.unlockedAchievements.push(ach.id);
      achievementReward += ach.reward;
      newlyUnlockedAchievements.push({ id: ach.id, name: ach.name, reward: ach.reward });
    }
  }

  const starshardsEarned = baseShards + achievementReward;
  profile.starshards += starshardsEarned;
  profile.totalRuns += 1;
  if (state.victoryReached) profile.totalVictories += 1;
  if (score > profile.bestScore) profile.bestScore = score;
  if (state.stats.nightsSurvived > profile.bestNight) {
    profile.bestNight = state.stats.nightsSurvived;
  }

  const entry: RunHistoryEntry = {
    seed: state.runSeed,
    trainerId: state.trainerId,
    nightsSurvived: state.stats.nightsSurvived,
    enemiesDefeated: state.stats.enemiesDefeated,
    bossesDefeated: state.stats.bossesDefeated,
    score,
    heatLevel: state.heatLevel,
    victory: state.victoryReached,
    isDailyRun: state.isDailyRun,
    starshardsEarned,
    playedAt
  };

  profile.runHistory.unshift(entry);
  if (profile.runHistory.length > MAX_RUN_HISTORY) {
    profile.runHistory.length = MAX_RUN_HISTORY;
  }

  return {
    baseShards,
    achievementReward,
    starshardsEarned,
    newlyUnlockedAchievements,
    entry
  };
}

export function unlockTrainer(profile: MetaProfile, trainerId: TrainerId): boolean {
  const def = getTrainerDef(trainerId);
  if (!def) return false;
  if (profile.unlockedTrainers.includes(trainerId)) return false;
  if (profile.starshards < def.unlockCost) return false;
  profile.starshards -= def.unlockCost;
  profile.unlockedTrainers.push(trainerId);
  return true;
}

export function unlockMetaPerk(profile: MetaProfile, perkId: MetaPerkId): boolean {
  const def = getMetaPerkDef(perkId);
  if (!def) return false;
  if (profile.unlockedPerks.includes(perkId)) return false;
  if (profile.starshards < def.cost) return false;
  profile.starshards -= def.cost;
  profile.unlockedPerks.push(perkId);
  return true;
}
