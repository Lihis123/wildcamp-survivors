import { getBiomeDef, getRelicDef, getSpeciesDef } from '../content/index';
import { buildNavGrid } from './mapGen';
import type { GamePhase, GameState, NavGrid } from './types';

export const SAVE_STORAGE_KEY = 'wildcamp_survivors_save';
export const CURRENT_SAVE_VERSION = 1;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SaveSummary {
  day: number;
  phase: GamePhase;
  biomeName: string;
  campLevel: number;
  companionCount: number;
  savedAt: number;
}

interface SaveEnvelope {
  version: number;
  savedAt: number;
  state: Record<string, unknown>;
}

export const SAVE_MIGRATIONS: Record<
  number,
  (raw: Record<string, unknown>) => Record<string, unknown>
> = {
  // v0 -> v1: ensure modifiers, relics, and companion/enemy extensible fields exist
  0: (raw) => {
    const next = { ...raw };
    if (!Array.isArray(next.modifiers)) next.modifiers = [];
    if (!Array.isArray(next.relics)) next.relics = [];
    if (!next.resources || typeof next.resources !== 'object') {
      next.resources = { timber: 15, essence: 10 };
    }
    if (Array.isArray(next.enemies)) {
      next.enemies = (next.enemies as Record<string, unknown>[]).map((e) => ({
        ...e,
        statuses: Array.isArray(e.statuses) ? e.statuses : [],
        chargeWindup: typeof e.chargeWindup === 'number' ? e.chargeWindup : 0,
        chargeHitIds: Array.isArray(e.chargeHitIds) ? e.chargeHitIds : []
      }));
    }
    return next;
  }
};

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined') {
      const storage = (globalThis as { localStorage?: StorageLike }).localStorage;
      if (storage) return storage;
    }
  } catch {
    return null;
  }
  return null;
}

function emptyNavGrid(): NavGrid {
  return {
    cols: 0,
    rows: 0,
    cellSize: 50,
    originX: 0,
    originY: 0,
    blocked: new Uint8Array(0),
    dist: new Int16Array(0),
    flowX: new Float32Array(0),
    flowY: new Float32Array(0)
  };
}

export function serializeRun(state: GameState, savedAt = Date.now()): string {
  const { navGrid: _omitNavGrid, ...serializableMap } = state.map;
  void _omitNavGrid;
  const envelope: SaveEnvelope = {
    version: CURRENT_SAVE_VERSION,
    savedAt,
    state: {
      ...state,
      map: serializableMap
    } as unknown as Record<string, unknown>
  };
  return JSON.stringify(envelope);
}

export function deserializeRun(rawJson: string): GameState | null {
  try {
    const parsed = JSON.parse(rawJson) as Partial<SaveEnvelope>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.version !== 'number' || !Number.isInteger(parsed.version)) return null;
    if (parsed.version > CURRENT_SAVE_VERSION || parsed.version < 0) return null;
    if (!parsed.state || typeof parsed.state !== 'object') return null;

    let version = parsed.version;
    let stateObj: Record<string, unknown> = { ...(parsed.state as Record<string, unknown>) };

    while (version < CURRENT_SAVE_VERSION) {
      const migrate = SAVE_MIGRATIONS[version];
      if (!migrate) return null;
      stateObj = migrate(stateObj);
      version += 1;
    }

    const candidate = stateObj as unknown as GameState;
    if (
      !candidate.camp ||
      !candidate.player ||
      !candidate.map ||
      !Array.isArray(candidate.companions) ||
      !candidate.wave ||
      !Array.isArray(candidate.map.obstacles) ||
      typeof candidate.map.worldRadius !== 'number'
    ) {
      return null;
    }

    // Validate species still exist in registry & default statuses
    for (const c of candidate.companions) {
      try {
        getSpeciesDef(c.speciesId);
      } catch {
        return null;
      }
      if (!Array.isArray(c.statuses)) c.statuses = [];
      if (typeof c.gathering !== 'boolean') c.gathering = false;
    }

    // Filter out any unknown relics gracefully (supports removing deprecated packs)
    if (Array.isArray(candidate.relics)) {
      candidate.relics = candidate.relics.filter((id) => Boolean(getRelicDef(id)));
    } else {
      candidate.relics = [];
    }

    if (!Array.isArray(candidate.modifiers)) {
      candidate.modifiers = [];
    }
    if (!Array.isArray(candidate.particles)) {
      candidate.particles = [];
    }
    if (typeof candidate.hitstopTimer !== 'number') {
      candidate.hitstopTimer = 0;
    }
    if (!Array.isArray(candidate.draftRelics)) {
      candidate.draftRelics = [];
    }
    if (!Array.isArray(candidate.banishedSpeciesIds)) {
      candidate.banishedSpeciesIds = [];
    }
    if (typeof candidate.trainerId !== 'string') candidate.trainerId = 'ranger';
    if (typeof candidate.heatLevel !== 'number') candidate.heatLevel = 0;
    if (typeof candidate.endlessMode !== 'boolean') candidate.endlessMode = false;
    if (typeof candidate.victoryReached !== 'boolean') candidate.victoryReached = false;
    if (typeof candidate.isDailyRun !== 'boolean') candidate.isDailyRun = false;
    if (candidate.stats) {
      if (typeof candidate.stats.bossesDefeated !== 'number') candidate.stats.bossesDefeated = 0;
      if (typeof candidate.stats.score !== 'number') candidate.stats.score = 0;
    }
    if (typeof candidate.draftRerollsUsed !== 'number') {
      candidate.draftRerollsUsed = 0;
    }
    if (candidate.activeDayEventId === undefined) {
      candidate.activeDayEventId = null;
    }
    if (!Array.isArray(candidate.map.dayEvents)) {
      candidate.map.dayEvents = [];
    }
    if (candidate.focusTargetId === undefined) {
      candidate.focusTargetId = null;
    }
    if (typeof candidate.player.dashTimer !== 'number') candidate.player.dashTimer = 0;
    if (typeof candidate.player.dashCooldown !== 'number') candidate.player.dashCooldown = 0;
    if (typeof candidate.player.dashMaxCooldown !== 'number') candidate.player.dashMaxCooldown = 2.4;
    if (typeof candidate.player.dashDirX !== 'number') candidate.player.dashDirX = 1;
    if (typeof candidate.player.dashDirY !== 'number') candidate.player.dashDirY = 0;
    if (typeof candidate.player.attackCooldown !== 'number') candidate.player.attackCooldown = 0;
    if (typeof candidate.player.attackAnim !== 'number') candidate.player.attackAnim = 0;
    if (!Array.isArray(candidate.player.statuses)) candidate.player.statuses = [];
    if (Array.isArray(candidate.players)) {
      for (const pl of candidate.players) {
        if (typeof pl.attackCooldown !== 'number') pl.attackCooldown = 0;
        if (typeof pl.attackAnim !== 'number') pl.attackAnim = 0;
      }
    }

    // Ensure biome exists (fallback to default biome def if removed)
    const biome = getBiomeDef(candidate.map.biome);
    candidate.map.biome = biome.id;
    candidate.map.biomeName = candidate.map.biomeName || biome.name;

    // Reconstruct navGrid typed arrays deterministically
    candidate.map.navGrid =
      candidate.map.worldRadius > 0
        ? buildNavGrid(candidate.map.obstacles, candidate.map.worldRadius)
        : emptyNavGrid();

    // Ensure statuses array on any saved enemies
    if (Array.isArray(candidate.enemies)) {
      for (const e of candidate.enemies) {
        if (!Array.isArray(e.statuses)) e.statuses = [];
        if (typeof e.chargeWindup !== 'number') e.chargeWindup = 0;
        if (!Array.isArray(e.chargeHitIds)) e.chargeHitIds = [];
        if (typeof e.attackWindupTimer !== 'number') e.attackWindupTimer = 0;
        if (typeof e.attackWindupDuration !== 'number') e.attackWindupDuration = 0;
        if (e.windupTargetKind === undefined) e.windupTargetKind = null;
        if (e.windupTargetId === undefined) e.windupTargetId = null;
        if (typeof e.windupOriginX !== 'number') e.windupOriginX = e.x;
        if (typeof e.windupOriginY !== 'number') e.windupOriginY = e.y;
        if (!Array.isArray(e.affixes)) e.affixes = [];
        if (typeof e.shield !== 'number') e.shield = 0;
        if (typeof e.maxShield !== 'number') e.maxShield = 0;
        if (typeof e.shiftTimer !== 'number') e.shiftTimer = 0;
        if (e.bossPhase !== 1 && e.bossPhase !== 2) e.bossPhase = 1;
        if (typeof e.specialTimer !== 'number') e.specialTimer = 5.5;
      }
    } else {
      candidate.enemies = [];
    }

    return candidate;
  } catch {
    return null;
  }
}

export function saveRunToStorage(state: GameState, storage?: StorageLike | null): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return false;
  if (state.phase === 'TITLE' || state.phase === 'GAME_OVER' || state.phase === 'VICTORY') return false;
  try {
    store.setItem(SAVE_STORAGE_KEY, serializeRun(state));
    return true;
  } catch {
    return false;
  }
}

export function loadRunFromStorage(storage?: StorageLike | null): GameState | null {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return null;
  try {
    const raw = store.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    return deserializeRun(raw);
  } catch {
    return null;
  }
}

export function getSavedRunSummary(storage?: StorageLike | null): SaveSummary | null {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return null;
  try {
    const raw = store.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as Partial<SaveEnvelope>;
    const state = deserializeRun(raw);
    if (!state) return null;
    return {
      day: state.day,
      phase: state.phase,
      biomeName: state.map.biomeName,
      campLevel: state.camp.level,
      companionCount: state.companions.length,
      savedAt: typeof envelope.savedAt === 'number' ? envelope.savedAt : Date.now()
    };
  } catch {
    return null;
  }
}

export function clearSavedRun(storage?: StorageLike | null): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
