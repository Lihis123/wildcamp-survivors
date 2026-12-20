import { emitGameEvent } from '../events';
import { computeStat } from '../modifiers';
import type { GameState, Modifier, Pickup } from '../types';
import { addFloatingText } from './combat';
import type { SimulationSystem } from './types';

export const PICKUP_COLLECT_PADDING = 10;

function collectPickup(
  state: GameState,
  p: Pickup,
  collector: 'player' | 'companion',
  mods: readonly Modifier[],
  companionId?: string
): void {
  p.collected = true;
  let ringColor = '#fff08a';
  if (p.kind === 'timber') {
    const gain = Math.round(15 * Math.max(0, computeStat(1, 'timberGain', mods)));
    state.resources.timber += gain;
    ringColor = '#f2c17d';
    addFloatingText(state, `+${gain} TIMBER`, p.x, p.y, 36, ringColor, 1.1, 1.05);
  } else if (p.kind === 'berry') {
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + 25);
    for (const c of state.companions) {
      if (c.fainted) continue;
      c.hp = Math.min(c.maxHp, c.hp + Math.round(c.maxHp * 0.3));
    }
    ringColor = '#8ff0a4';
    addFloatingText(state, '+25 HP', p.x, p.y, 36, ringColor, 1.1, 1.0);
  } else if (p.kind === 'charge') {
    const essGain = Math.round(10 * Math.max(0, computeStat(1, 'essenceGain', mods)));
    state.burstCharge = Math.min(state.burstMax, state.burstCharge + 25);
    state.resources.essence += essGain;
    ringColor = '#fff08a';
    addFloatingText(state, `+25% BURST · +${essGain} ESS`, p.x, p.y, 36, ringColor, 1.08, 1.1);
  }
  state.effects.push({
    id: `fx-${state.nextEntityId++}`,
    kind: 'ring',
    x: p.x,
    y: p.y,
    z: 6,
    color: ringColor,
    radius: 38,
    life: 0.28,
    maxLife: 0.28
  });
  emitGameEvent(state, 'onPickup', { pickup: p, collector, companionId });
}

export const pickupSystem: SimulationSystem = {
  name: 'pickup',
  phases: ['DAY', 'DUSK', 'NIGHT', 'DAWN'],
  run(state, ctx) {
    for (const p of state.map.pickups) {
      if (p.collected) continue;
      p.bobPhase += ctx.dt * 3;
      if (
        Math.hypot(state.player.x - p.x, state.player.y - p.y) <=
        state.player.radius + p.radius + PICKUP_COLLECT_PADDING
      ) {
        collectPickup(state, p, 'player', ctx.mods);
        continue;
      }
      for (const comp of state.companions) {
        if (comp.fainted) continue;
        if (
          Math.hypot(comp.x - p.x, comp.y - p.y) <=
          comp.radius + p.radius + PICKUP_COLLECT_PADDING
        ) {
          collectPickup(state, p, 'companion', ctx.mods, comp.id);
          break;
        }
      }
    }
  }
};
