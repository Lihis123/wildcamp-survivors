import { describe, expect, it } from 'vitest';
import { isCellReachable } from '../mapGen';
import {
  clearSavedRun,
  deserializeRun,
  getSavedRunSummary,
  loadRunFromStorage,
  saveRunToStorage,
  serializeRun,
  type StorageLike
} from '../save';
import { buyCampUpgrade, createNewGame, pickDraftCard, startRun } from '../simulation';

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

describe('versioned save and load', () => {
  it('round-trips full run state and reconstructs a working navGrid', () => {
    const state = createNewGame(909);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);
    state.resources.timber = 200;
    state.resources.essence = 200;
    state.relics.push('ember_charm', 'iron_bark');
    expect(buyCampUpgrade(state, 'palisade')).toBe(true);
    expect(buyCampUpgrade(state, 'watchtower')).toBe(true);

    const json = serializeRun(state, 123456);
    expect(json).not.toContain('flowX');

    const loaded = deserializeRun(json);
    expect(loaded).not.toBeNull();
    expect(loaded!.day).toBe(state.day);
    expect(loaded!.camp.level).toBe(state.camp.level);
    expect(loaded!.camp.upgrades.palisade).toBe(1);
    expect(loaded!.camp.upgrades.watchtower).toBe(1);
    expect(loaded!.resources).toEqual(state.resources);
    expect(loaded!.companions).toHaveLength(1);
    expect(loaded!.relics).toEqual(['ember_charm', 'iron_bark']);
    expect(loaded!.map.biome).toBe(state.map.biome);
    expect(loaded!.map.navGrid.cols).toBeGreaterThan(0);
    expect(isCellReachable(loaded!.map.navGrid, 0, 0)).toBe(true);
  });

  it('migrates v0 saves cleanly to current version and strips unknown relics', () => {
    const state = createNewGame(77);
    const v1 = JSON.parse(serializeRun(state)) as { version: number; state: Record<string, unknown> };
    v1.version = 0;
    delete v1.state.modifiers;
    v1.state.relics = ['ember_charm', 'deleted_mod_relic'];

    const loaded = deserializeRun(JSON.stringify(v1));
    expect(loaded).not.toBeNull();
    expect(loaded!.modifiers).toEqual([]);
    expect(loaded!.relics).toEqual(['ember_charm']);
  });

  it('handles corrupted JSON and storage lifecycle safely', () => {
    expect(deserializeRun('{not valid json')).toBeNull();
    expect(deserializeRun(JSON.stringify({ version: 999, state: {} }))).toBeNull();

    const store = createMemoryStorage();
    const state = createNewGame(515);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);

    expect(saveRunToStorage(state, store)).toBe(true);
    const summary = getSavedRunSummary(store);
    expect(summary?.day).toBe(1);
    expect(summary?.biomeName).toBe(state.map.biomeName);
    expect(summary?.companionCount).toBe(1);

    const loaded = loadRunFromStorage(store);
    expect(loaded?.runSeed).toBe(515);

    clearSavedRun(store);
    expect(getSavedRunSummary(store)).toBeNull();
    expect(loadRunFromStorage(store)).toBeNull();
  });
});
