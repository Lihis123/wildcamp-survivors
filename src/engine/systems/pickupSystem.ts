import { getPickupDef } from '../../content/index';
import { getAlivePlayers } from '../coop';
import { emitGameEvent } from '../events';
import { acquireEffect } from '../pool';
import type { GameState, Modifier, Pickup } from '../types';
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
  const def = getPickupDef(p.kind);
  const ringColor = def?.ringColor ?? '#fff08a';
  def?.onCollect(state, p, mods);
  state.effects.push(
    acquireEffect({
      id: `fx-${state.nextEntityId++}`,
      kind: 'ring',
      x: p.x,
      y: p.y,
      z: 6,
      color: ringColor,
      radius: 38,
      life: 0.28,
      maxLife: 0.28
    })
  );
  emitGameEvent(state, 'onPickup', { pickup: p, collector, companionId });
}

export const pickupSystem: SimulationSystem = {
  name: 'pickup',
  phases: ['DAY', 'DUSK', 'NIGHT', 'DAWN'],
  run(state, ctx) {
    for (const p of state.map.pickups) {
      if (p.collected) continue;
      p.bobPhase += ctx.dt * 3;
      let pickedByPlayer = false;
      for (const pl of getAlivePlayers(state)) {
        if (Math.hypot(pl.x - p.x, pl.y - p.y) <= pl.radius + p.radius + PICKUP_COLLECT_PADDING) {
          collectPickup(state, p, 'player', ctx.mods);
          pickedByPlayer = true;
          break;
        }
      }
      if (pickedByPlayer) continue;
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
