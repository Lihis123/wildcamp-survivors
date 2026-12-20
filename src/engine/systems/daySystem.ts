import { getAllRelics } from '../../content/index';
import { getElementMeta } from '../elements';
import { createEnemyInstance } from '../enemies';
import { emitGameEvent } from '../events';
import { computeStat } from '../modifiers';
import type { GameState } from '../types';
import { addFloatingText } from './combat';
import type { SimulationSystem } from './types';

export function resolveDayEventOption(state: GameState, optionId: string): boolean {
  if (!state.activeDayEventId) return false;
  const ev = state.map.dayEvents.find((d) => d.id === state.activeDayEventId && !d.resolved);
  if (!ev) {
    state.activeDayEventId = null;
    return false;
  }
  const opt = ev.options.find((o) => o.id === optionId);
  if (!opt) return false;

  const costT = opt.costTimber ?? 0;
  const costE = opt.costEssence ?? 0;
  if (state.resources.timber < costT || state.resources.essence < costE) {
    return false;
  }

  state.resources.timber -= costT;
  state.resources.essence -= costE;

  if (ev.kind === 'merchant') {
    if (optionId === 'buy_relic') {
      const owned = new Set(state.relics);
      const avail = getAllRelics().filter((r) => !owned.has(r.id));
      if (avail.length > 0) {
        const picked = avail[(state.runSeed + state.day) % avail.length];
        state.relics.push(picked.id);
        addFloatingText(state, `RELIC: ${picked.name}!`, ev.x, ev.y, 58, '#ffe066', 1.2, 1.35, {
          priority: 'high'
        });
      } else {
        state.burstCharge = Math.min(state.burstMax, state.burstCharge + 50);
        addFloatingText(state, '+50% BURST!', ev.x, ev.y, 58, '#ffe066', 1.15, 1.2, {
          priority: 'high'
        });
      }
    } else if (optionId === 'trade_essence') {
      state.resources.essence += 30;
      addFloatingText(state, '+30 ESSENCE', ev.x, ev.y, 58, '#9ad8ff', 1.15, 1.2, {
        priority: 'high'
      });
    }
  } else if (ev.kind === 'blessing_altar') {
    if (optionId === 'wrath') {
      state.wave.activeBuffs.push({
        damageMult: 1.2,
        speedMult: 1.0,
        label: 'Altar of Wrath',
        modifiers: [{ source: 'event:wrath', stat: 'damage', mult: 1.2 }]
      });
      addFloatingText(state, '+20% SQUAD DMG!', ev.x, ev.y, 58, '#ff9c6e', 1.2, 1.3, {
        priority: 'high'
      });
    } else if (optionId === 'aegis') {
      state.camp.shield = Math.min(state.camp.maxHp * 0.6, state.camp.shield + 45);
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 35);
      addFloatingText(state, '+45 SHIELD · +35 HP', ev.x, ev.y, 58, '#8fd2ff', 1.2, 1.3, {
        priority: 'high'
      });
    }
  } else if (ev.kind === 'wounded_ally') {
    if (optionId === 'aid') {
      state.burstCharge = Math.min(state.burstMax, state.burstCharge + 40);
      state.player.hp = state.player.maxHp;
      for (const c of state.companions) {
        c.fainted = false;
        c.hp = c.maxHp;
      }
      addFloatingText(state, 'FULL HEAL · +40% BURST!', ev.x, ev.y, 58, '#9ee899', 1.2, 1.35, {
        priority: 'high'
      });
    } else if (optionId === 'salvage') {
      state.resources.timber += 25;
      state.resources.essence += 15;
      addFloatingText(state, '+25T +15E', ev.x, ev.y, 58, '#f2c17d', 1.15, 1.2, {
        priority: 'high'
      });
    }
  }

  ev.resolved = true;
  state.activeDayEventId = null;
  state.effects.push({
    id: `fx-${state.nextEntityId++}`,
    kind: 'ring',
    x: ev.x,
    y: ev.y,
    z: 0,
    color: '#ffe066',
    radius: 95,
    life: 0.45,
    maxLife: 0.45
  });
  return true;
}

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

      // Guarded shrine spawns 2 Day guardians when approached
      if (
        shrine.guarded &&
        !shrine.guardiansSpawned &&
        Math.hypot(state.player.x - shrine.x, state.player.y - shrine.y) <= shrine.radius + 90
      ) {
        shrine.guardiansSpawned = true;
        for (let g = 0; g < 2; g++) {
          const a = g * Math.PI + 0.4;
          const enemy = createEnemyInstance(
            `en-${state.nextEntityId++}`,
            'skirmisher',
            shrine.element,
            state.day,
            shrine.x + Math.cos(a) * 58,
            shrine.y + Math.sin(a) * 58
          );
          state.enemies.push(enemy);
          ctx.enemyGrid.insert(enemy);
        }
        addFloatingText(state, 'SHRINE GUARDIANS!', shrine.x, shrine.y, 70, '#ff8a8a', 1.15, 1.25, {
          priority: 'high'
        });
      }

      const inside =
        Math.hypot(state.player.x - shrine.x, state.player.y - shrine.y) <= shrine.radius + 26;
      if (inside) {
        shrine.progress = Math.min(1, shrine.progress + dt / 1.5);
        if (shrine.progress >= 1) {
          shrine.captured = true;
          state.resources.essence += 20;
          if (shrine.guarded) {
            state.resources.timber += 15;
            state.resources.essence += 15;
          }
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
            shrine.guarded
              ? `${elMeta.name} Shrine! +15T +35 ESS`
              : `${elMeta.name} Shrine! +20 ESS`,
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

    // Day Events
    if (!state.activeDayEventId && state.map.dayEvents) {
      for (const ev of state.map.dayEvents) {
        if (ev.resolved) continue;
        if (Math.hypot(state.player.x - ev.x, state.player.y - ev.y) <= ev.radius + 18) {
          if (ev.kind === 'elite_cache') {
            ev.resolved = true;
            state.resources.timber += 30;
            state.resources.essence += 25;
            for (let g = 0; g < 2; g++) {
              const a = g * Math.PI + 0.8;
              const enemy = createEnemyInstance(
                `en-${state.nextEntityId++}`,
                'skirmisher',
                'earth',
                state.day,
                ev.x + Math.cos(a) * 56,
                ev.y + Math.sin(a) * 56
              );
              state.enemies.push(enemy);
              ctx.enemyGrid.insert(enemy);
            }
            addFloatingText(state, 'AMBUSH! +30T +25E', ev.x, ev.y, 64, '#ffe066', 1.2, 1.4, {
              priority: 'high'
            });
          } else {
            state.activeDayEventId = ev.id;
          }
          break;
        }
      }
    }
  }
};
