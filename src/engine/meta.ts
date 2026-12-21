import {
  getAllAchievements,
  getAllBiomes,
  getAllRelics,
  getAllSpecies,
  getAllTrainers,
  getBiomeDef,
  getMetaPerkDef,
  getRelicDef,
  getSpeciesDef,
  getTrainerDef
} from '../content/index';
import { emitGameEvent, onGameEvent } from './events';
import type { StorageLike } from './save';
import { addFloatingText } from './systems/combat';
import type { BiomeId, GameState, MetaPerkId, RelicId, TrainerId } from './types';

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
  unlockedSpecies: string[];
  unlockedRelics: RelicId[];
  unlockedBiomes: BiomeId[];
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

export interface UnlockedAchievementInfo {
  id: string;
  name: string;
  reward: number;
}

export interface RecordRunResult {
  baseShards: number;
  achievementReward: number;
  starshardsEarned: number;
  newlyUnlockedAchievements: UnlockedAchievementInfo[];
  entry: RunHistoryEntry;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined') {
      const storage = (globalThis as { localStorage?: StorageLike }).localStorage;
      if (storage) {
        return storage;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function getFreeTrainerIds(): TrainerId[] {
  const free = getAllTrainers()
    .filter((t) => (t.unlockCost ?? 0) <= 0)
    .map((t) => t.id);
  return free.length > 0 ? free : ['ranger'];
}

function getFreeSpeciesIds(): string[] {
  return getAllSpecies()
    .filter((s) => (s.unlockCost ?? 0) <= 0)
    .map((s) => s.id);
}

function getFreeRelicIds(): RelicId[] {
  return getAllRelics()
    .filter((r) => (r.unlockCost ?? 0) <= 0)
    .map((r) => r.id);
}

function getFreeBiomeIds(): BiomeId[] {
  return getAllBiomes()
    .filter((b) => (b.unlockCost ?? 0) <= 0)
    .map((b) => b.id);
}

export function createDefaultMetaProfile(): MetaProfile {
  const freeTrainers = getFreeTrainerIds();
  return {
    version: 1,
    starshards: 0,
    unlockedTrainers: freeTrainers,
    unlockedSpecies: getFreeSpeciesIds(),
    unlockedRelics: getFreeRelicIds(),
    unlockedBiomes: getFreeBiomeIds(),
    unlockedPerks: [],
    unlockedAchievements: [],
    selectedTrainerId: freeTrainers[0] ?? 'ranger',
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

    const freeTrainers = getFreeTrainerIds();
    const freeSpecies = getFreeSpeciesIds();
    const freeRelics = getFreeRelicIds();
    const freeBiomes = getFreeBiomeIds();

    const mergeStrings = (free: string[], saved: unknown): string[] => {
      const list = Array.isArray(saved) ? saved.filter((v): v is string => typeof v === 'string') : [];
      return Array.from(new Set([...free, ...list]));
    };

    const unlockedTrainers = mergeStrings(freeTrainers, parsed.unlockedTrainers);
    const unlockedSpecies = mergeStrings(freeSpecies, parsed.unlockedSpecies);
    const unlockedRelics = mergeStrings(freeRelics, parsed.unlockedRelics);
    const unlockedBiomes = mergeStrings(freeBiomes, parsed.unlockedBiomes);

    const selectedTrainerId =
      typeof parsed.selectedTrainerId === 'string' &&
      unlockedTrainers.includes(parsed.selectedTrainerId)
        ? parsed.selectedTrainerId
        : freeTrainers[0] ?? 'ranger';

    return {
      version: 1,
      starshards:
        typeof parsed.starshards === 'number' && parsed.starshards >= 0
          ? Math.floor(parsed.starshards)
          : 0,
      unlockedTrainers,
      unlockedSpecies,
      unlockedRelics,
      unlockedBiomes,
      unlockedPerks: Array.isArray(parsed.unlockedPerks)
        ? Array.from(new Set(parsed.unlockedPerks.filter((p): p is string => typeof p === 'string')))
        : [],
      unlockedAchievements: Array.isArray(parsed.unlockedAchievements)
        ? Array.from(
            new Set(parsed.unlockedAchievements.filter((a): a is string => typeof a === 'string'))
          )
        : [],
      selectedTrainerId,
      selectedHeatLevel:
        typeof parsed.selectedHeatLevel === 'number' && parsed.selectedHeatLevel >= 0
          ? Math.min(10, Math.floor(parsed.selectedHeatLevel))
          : 0,
      bestScore:
        typeof parsed.bestScore === 'number' && parsed.bestScore >= 0
          ? Math.floor(parsed.bestScore)
          : 0,
      bestNight:
        typeof parsed.bestNight === 'number' && parsed.bestNight >= 0
          ? Math.floor(parsed.bestNight)
          : 0,
      totalRuns:
        typeof parsed.totalRuns === 'number' && parsed.totalRuns >= 0
          ? Math.floor(parsed.totalRuns)
          : 0,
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

export function evaluateAchievements(
  profile: MetaProfile,
  state: GameState
): { newlyUnlocked: UnlockedAchievementInfo[]; reward: number } {
  const newlyUnlocked: UnlockedAchievementInfo[] = [];
  let reward = 0;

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
      profile.starshards += ach.reward;
      reward += ach.reward;
      const info = { id: ach.id, name: ach.name, reward: ach.reward };
      newlyUnlocked.push(info);
    }
  }

  return { newlyUnlocked, reward };
}

export function attachAchievementWatcher(
  state: GameState,
  profile: MetaProfile,
  onUnlock?: (info: UnlockedAchievementInfo) => void
): () => void {
  const checkNow = () => {
    const { newlyUnlocked } = evaluateAchievements(profile, state);
    for (let i = 0; i < newlyUnlocked.length; i++) {
      const info = newlyUnlocked[i];
      addFloatingText(
        state,
        `ACHIEVEMENT: ${info.name} (+${info.reward}★)`,
        state.player.x,
        state.player.y,
        state.player.height + 44,
        '#ffe066',
        1.22,
        2.0,
        { priority: 'high' }
      );
      emitGameEvent(state, 'onAchievementUnlock', info);
      onUnlock?.(info);
    }
  };

  const unsubs = [
    onGameEvent(state, 'onKill', checkNow),
    onGameEvent(state, 'onWaveStart', checkNow),
    onGameEvent(state, 'onDayStart', checkNow),
    onGameEvent(state, 'onPickup', checkNow),
    onGameEvent(state, 'onBurst', checkNow),
    onGameEvent(state, 'onRevive', checkNow)
  ];

  return () => {
    for (const unsub of unsubs) unsub();
  };
}

export function recordRunToMeta(
  profile: MetaProfile,
  state: GameState,
  playedAt = Date.now()
): RecordRunResult {
  const score = computeRunScore(state);
  state.stats.score = score;

  const baseShards = computeRunStarshards(state);
  const { newlyUnlocked, reward: achievementReward } = evaluateAchievements(profile, state);

  const starshardsEarned = baseShards + achievementReward;
  profile.starshards += baseShards;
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
    newlyUnlockedAchievements: newlyUnlocked,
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

export function unlockSpecies(profile: MetaProfile, speciesId: string): boolean {
  let def;
  try {
    def = getSpeciesDef(speciesId);
  } catch {
    return false;
  }
  const cost = def.unlockCost ?? 0;
  if (profile.unlockedSpecies.includes(speciesId)) return false;
  if (profile.starshards < cost) return false;
  profile.starshards -= cost;
  profile.unlockedSpecies.push(speciesId);
  return true;
}

export function unlockRelic(profile: MetaProfile, relicId: RelicId): boolean {
  const def = getRelicDef(relicId);
  if (!def) return false;
  const cost = def.unlockCost ?? 0;
  if (profile.unlockedRelics.includes(relicId)) return false;
  if (profile.starshards < cost) return false;
  profile.starshards -= cost;
  profile.unlockedRelics.push(relicId);
  return true;
}

export function unlockBiome(profile: MetaProfile, biomeId: BiomeId): boolean {
  const def = getBiomeDef(biomeId);
  if (!def || def.id !== biomeId) return false;
  const cost = def.unlockCost ?? 0;
  if (profile.unlockedBiomes.includes(biomeId)) return false;
  if (profile.starshards < cost) return false;
  profile.starshards -= cost;
  profile.unlockedBiomes.push(biomeId);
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
