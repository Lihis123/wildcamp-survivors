import { getRelicDef } from '../content/index';
import type { GameEventHandler, GameEventMap, GameEventName, GameState } from './types';

export class GameEventBus {
  private listeners = new Map<GameEventName, Set<GameEventHandler<never>>>();

  on<K extends GameEventName>(event: K, handler: GameEventHandler<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as GameEventHandler<never>);
    return () => this.off(event, handler);
  }

  off<K extends GameEventName>(event: K, handler: GameEventHandler<K>): void {
    const set = this.listeners.get(event);
    if (set) {
      set.delete(handler as GameEventHandler<never>);
    }
  }

  emit<K extends GameEventName>(state: GameState, event: K, payload: GameEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;
    for (const handler of set) {
      (handler as GameEventHandler<K>)(state, payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

const busMap = new WeakMap<GameState, GameEventBus>();

export function getEventBus(state: GameState): GameEventBus {
  let bus = busMap.get(state);
  if (!bus) {
    bus = new GameEventBus();
    busMap.set(state, bus);
  }
  return bus;
}

export function onGameEvent<K extends GameEventName>(
  state: GameState,
  event: K,
  handler: GameEventHandler<K>
): () => void {
  return getEventBus(state).on(event, handler);
}

export function emitGameEvent<K extends GameEventName>(
  state: GameState,
  event: K,
  payload: GameEventMap[K]
): void {
  if (state.relics && state.relics.length > 0) {
    for (const relicId of state.relics) {
      const def = getRelicDef(relicId);
      const hook = def?.hooks?.[event];
      if (hook) {
        (hook as GameEventHandler<K>)(state, payload);
      }
    }
  }
  getEventBus(state).emit(state, event, payload);
}
