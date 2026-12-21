import { getDayEventDef, type SpawnEnemyFn } from '../../content/index';
import { getAlivePlayers, getAllPlayers } from '../coop';
import { getElementMeta } from '../elements';
import { createEnemyInstance } from '../enemies';
import { emitGameEvent } from '../events';
import { computeStat } from '../modifiers';
import { acquireEffect } from '../pool';
import type { GameState } from '../types';
import { addFloatingText } from './combat';
import type { SimulationSystem } from './types';

export function resolveDayEventOption(state: GameState, optionId: string): boolean {
  if (!state.activeDayEventId) return false;
  const ev = state.map.dayEvents.find((d) => d.id === state.activeDayEventId && !d.resolved);
  if (!ev) {
    state.activeDayEventId = null;
    state.activeDayEventOwnerId = null;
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

  getDayEventDef(ev.kind)?.onResolveOption?.(state, ev, optionId);

  ev.resolved = true;
  state.activeDayEventId = null;
  state.activeDayEventOwnerId = null;
  state.effects.push(
    acquireEffect({
      id: `fx-${state.nextEntityId++}`,
      kind: 'ring',
      x: ev.x,
      y: ev.y,
      z: 0,
      color: '#ffe066',
      radius: 95,
      life: 0.45,
      maxLife: 0.45
    })
  );
  return true;
}

export const daySystem: SimulationSystem = {
  name: 'day',
  phases: ['DAY'],
  run(state, ctx) {
    const dt = ctx.dt;
    const hearthLv = state.camp.upgrades.hearth ?? 0;
    const auraRadius = 165 + hearthLv * 22;
    const healRate = computeStat(8, 'dayHealRate', ctx.mods);

    let anyInCamp = false;
    for (const pl of getAllPlayers(state)) {
      if (Math.hypot(pl.x, pl.y) <= auraRadius) {
        anyInCamp = true;
        if (state.coopMode && pl.downed) {
          pl.downed = false;
          pl.reviveProgress = 0;
          pl.hp = Math.round(pl.maxHp * 0.5);
        } else {
          pl.hp = Math.min(pl.maxHp, pl.hp + healRate * dt);
        }
      }
    }
    if (anyInCamp) {
      for (const c of state.companions) {
        if (state.coopMode && c.ownerId) {
          const owner = state.players?.find((p) => p.id === c.ownerId);
          if (owner && Math.hypot(owner.x, owner.y) > auraRadius) continue;
        }
        if (c.fainted) {
          c.fainted = false;
          c.hp = Math.round(c.maxHp * 0.6);
          emitGameEvent(state, 'onRevive', { companion: c, method: 'camp_aura' });
        } else {
          c.hp = Math.min(c.maxHp, c.hp + healRate * 1.4 * dt);
        }
      }
    }

    const alivePlayers = getAlivePlayers(state);
    const playerCount = getAllPlayers(state).length;

    for (const shrine of state.map.shrines) {
      if (shrine.captured) continue;

      // Guarded shrine spawns 2 Day guardians when approached by any alive player
      if (
        shrine.guarded &&
        !shrine.guardiansSpawned &&
        alivePlayers.some((pl) => Math.hypot(pl.x - shrine.x, pl.y - shrine.y) <= shrine.radius + 90)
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
            shrine.y + Math.sin(a) * 58,
            [],
            state.heatLevel,
            playerCount
          );
          state.enemies.push(enemy);
          ctx.enemyGrid.insert(enemy);
        }
        addFloatingText(state, 'SHRINE GUARDIANS!', shrine.x, shrine.y, 70, '#ff8a8a', 1.15, 1.25, {
          priority: 'high'
        });
      }

      let capturers = 0;
      for (const pl of alivePlayers) {
        if (Math.hypot(pl.x - shrine.x, pl.y - shrine.y) <= shrine.radius + 26) {
          capturers += 1;
        }
      }
      if (capturers > 0) {
        const speedMult = Math.min(1.75, 1 + (capturers - 1) * 0.35);
        shrine.progress = Math.min(1, shrine.progress + (dt * speedMult) / 1.5);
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
          state.effects.push(
            acquireEffect({
              id: `fx-${state.nextEntityId++}`,
              kind: 'ring',
              x: shrine.x,
              y: shrine.y,
              z: 0,
              color: elMeta.light,
              radius: 120,
              life: 0.55,
              maxLife: 0.55
            })
          );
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

    // Day Events (dispatched via registry definitions)
    if (!state.activeDayEventId && state.map.dayEvents) {
      for (const ev of state.map.dayEvents) {
        if (ev.resolved) continue;
        const triggerPlayer = alivePlayers.find(
          (pl) => Math.hypot(pl.x - ev.x, pl.y - ev.y) <= ev.radius + 18
        );
        if (triggerPlayer) {
          const def = getDayEventDef(ev.kind);
          const spawnEnemy: SpawnEnemyFn = (s, archetype, element, x, y, affixes = []) => {
            const enemy = createEnemyInstance(
              `en-${s.nextEntityId++}`,
              archetype,
              element,
              s.day,
              x,
              y,
              affixes,
              s.heatLevel,
              getAllPlayers(s).length
            );
            s.enemies.push(enemy);
            return enemy;
          };
          const handledImmediately =
            def?.onTrigger?.(state, ev, { enemyGrid: ctx.enemyGrid, spawnEnemy }) ?? false;
          if (!handledImmediately && !ev.resolved) {
            state.activeDayEventId = ev.id;
            state.activeDayEventOwnerId = triggerPlayer.id ?? null;
          }
          break;
        }
      }
    }
  }
};
