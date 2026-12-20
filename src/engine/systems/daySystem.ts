import { getElementMeta } from '../elements';
import { emitGameEvent } from '../events';
import { computeStat } from '../modifiers';
import { addFloatingText } from './combat';
import type { SimulationSystem } from './types';

export const daySystem: SimulationSystem = {
  name: 'day',
  phases: ['DAY'],
  run(state, ctx) {
    const dt = ctx.dt;
    const hearthLv = state.camp.upgrades.hearth ?? 0;
    const auraRadius = 165 + hearthLv * 22;
    const distCamp = Math.hypot(state.player.x, state.player.y);
    if (distCamp <= auraRadius) {
      const healRate = computeStat(8, 'dayHealRate', ctx.mods);
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + healRate * dt);
      for (const c of state.companions) {
        if (c.fainted) {
          c.fainted = false;
          c.hp = Math.round(c.maxHp * 0.6);
          emitGameEvent(state, 'onRevive', { companion: c, method: 'camp_aura' });
        } else {
          c.hp = Math.min(c.maxHp, c.hp + healRate * 1.4 * dt);
        }
      }
    }

    for (const shrine of state.map.shrines) {
      if (shrine.captured) continue;
      const inside =
        Math.hypot(state.player.x - shrine.x, state.player.y - shrine.y) <= shrine.radius + 26;
      if (inside) {
        shrine.progress = Math.min(1, shrine.progress + dt / 1.5);
        if (shrine.progress >= 1) {
          shrine.captured = true;
          state.resources.essence += 20;
          const elMeta = getElementMeta(shrine.element);
          const label = `${elMeta.name} Shrine`;
          state.wave.activeBuffs.push({
            element: shrine.element,
            damageMult: 1.25,
            speedMult: 1.1,
            label,
            modifiers: [
              { source: label, stat: 'damage', mult: 1.25, filter: { element: shrine.element } },
              { source: label, stat: 'attackSpeed', mult: 1.1, filter: { element: shrine.element } },
              { source: label, stat: 'moveSpeed', mult: 1.1, filter: { element: shrine.element } }
            ]
          });
          state.effects.push({
            id: `fx-${state.nextEntityId++}`,
            kind: 'ring',
            x: shrine.x,
            y: shrine.y,
            z: 0,
            color: elMeta.light,
            radius: 120,
            life: 0.55,
            maxLife: 0.55
          });
          addFloatingText(
            state,
            `${elMeta.name} Shrine! +20 ESS`,
            shrine.x,
            shrine.y,
            60,
            elMeta.light,
            1.25,
            1.45,
            { priority: 'high' }
          );
        }
      } else if (shrine.progress > 0) {
        shrine.progress = Math.max(0, shrine.progress - dt * 0.25);
      }
    }
  }
};
