import { computeCompanionStats, getSpeciesById } from '../companions';
import { getAlivePlayers, getAllPlayers, getPlayerById } from '../coop';
import { getElementMultiplier } from '../elements';
import { emitGameEvent } from '../events';
import { computeStat } from '../modifiers';
import {
  getStatusMoveSpeedMultiplier,
  isActionPrevented,
  tickStatuses
} from '../statuses';
import type { CompanionInstance, EnemyInstance, GameState, Pickup, PlayerState, Vec2 } from '../types';
import { applyObstacleAvoidance, resolveCircleCollisions } from './collision';
import { addFloatingText, executeCompanionAttack } from './combat';
import type { SimulationSystem } from './types';

export const COMPANION_PICKUP_ANCHOR_RADIUS = 240;
export const COMPANION_PICKUP_SELF_RADIUS = 135;

function getCompanionOwner(state: GameState, comp: CompanionInstance): PlayerState {
  if (state.coopMode && comp.ownerId) {
    return getPlayerById(state, comp.ownerId) ?? state.player;
  }
  return state.player;
}

function getCompanionAnchor(state: GameState, comp: CompanionInstance): { anchor: Vec2; hasRally: boolean } {
  const owner = getCompanionOwner(state, comp);
  if (state.coopMode) {
    if (owner.rallyPoint) return { anchor: owner.rallyPoint, hasRally: true };
    return { anchor: { x: owner.x, y: owner.y }, hasRally: false };
  }
  if (state.rallyPoint) return { anchor: state.rallyPoint, hasRally: true };
  return { anchor: { x: state.player.x, y: state.player.y }, hasRally: false };
}

function assignCompanionPickupTargets(
  state: GameState,
  anchors: Vec2[],
  combatTargets: (EnemyInstance | null)[]
): (Pickup | null)[] {
  const activeCount = state.companions.length;
  const pickupTargets: (Pickup | null)[] = new Array(activeCount).fill(null);

  interface Pair {
    compIdx: number;
    pickupIdx: number;
    dist: number;
  }
  const pairs: Pair[] = [];

  for (let i = 0; i < activeCount; i++) {
    const comp = state.companions[i];
    if (comp.fainted || combatTargets[i] !== null) continue;
    const anchor = anchors[i];
    for (let j = 0; j < state.map.pickups.length; j++) {
      const p = state.map.pickups[j];
      if (p.collected) continue;
      const dAnchor = Math.hypot(p.x - anchor.x, p.y - anchor.y);
      const dComp = Math.hypot(p.x - comp.x, p.y - comp.y);
      if (dAnchor <= COMPANION_PICKUP_ANCHOR_RADIUS || dComp <= COMPANION_PICKUP_SELF_RADIUS) {
        pairs.push({ compIdx: i, pickupIdx: j, dist: dComp });
      }
    }
  }

  pairs.sort((a, b) => a.dist - b.dist);
  const usedPickups = new Set<number>();
  for (const pair of pairs) {
    if (pickupTargets[pair.compIdx] !== null || usedPickups.has(pair.pickupIdx)) continue;
    pickupTargets[pair.compIdx] = state.map.pickups[pair.pickupIdx];
    usedPickups.add(pair.pickupIdx);
  }

  return pickupTargets;
}

export const companionSystem: SimulationSystem = {
  name: 'companion',
  phases: ['DAY', 'DUSK', 'NIGHT', 'DAWN'],
  run(state, ctx) {
    const { dt, mods, enemyGrid } = ctx;
    const activeCount = state.companions.length;
    const reviveRate = Math.max(0.1, computeStat(1, 'reviveSpeed', mods));
    const alivePlayers = getAlivePlayers(state);

    // Clear stale focus targets if dead or missing
    if (state.focusTargetId) {
      const aliveFocus = state.enemies.some((e) => e.id === state.focusTargetId && e.hp > 0);
      if (!aliveFocus) state.focusTargetId = null;
    }
    if (state.coopMode) {
      for (const pl of getAllPlayers(state)) {
        if (pl.focusTargetId) {
          const aliveFocus = state.enemies.some((e) => e.id === pl.focusTargetId && e.hp > 0);
          if (!aliveFocus) pl.focusTargetId = null;
        }
      }
    }

    const anchors: Vec2[] = new Array(activeCount);
    const hasRallyFlags: boolean[] = new Array(activeCount);
    for (let i = 0; i < activeCount; i++) {
      const info = getCompanionAnchor(state, state.companions[i]);
      anchors[i] = info.anchor;
      hasRallyFlags[i] = info.hasRally;
    }

    const combatTargets: (EnemyInstance | null)[] = new Array(activeCount).fill(null);
    if ((state.phase === 'NIGHT' || state.phase === 'DAY') && state.enemies.length > 0) {
      const packBuf: EnemyInstance[] = [];
      for (let i = 0; i < activeCount; i++) {
        const comp = state.companions[i];
        if (comp.fainted) continue;
        const anchor = anchors[i];
        const engageRadius = hasRallyFlags[i] ? 340 : 410;
        const nearby = enemyGrid.queryRadius(anchor.x, anchor.y, engageRadius);
        const owner = getCompanionOwner(state, comp);
        const focusId = state.coopMode ? owner.focusTargetId : state.focusTargetId;
        let bestScore = Infinity;
        let bestTarget: EnemyInstance | null = null;
        for (const e of nearby) {
          if (e.hp <= 0) continue;
          const dAnchor = Math.hypot(e.x - anchor.x, e.y - anchor.y);
          if (dAnchor > engageRadius) continue;
          const mult = getElementMultiplier(comp.element, e.element);
          const typeBias = mult > 1.1 ? 0.72 : mult < 0.9 ? 1.25 : 1.0;
          const dCamp = Math.hypot(e.x, e.y);
          const campUrgency = dCamp < 240 ? 0.78 : 1.0;
          const focusBias = focusId === e.id ? 0.1 : 1.0;
          let packBias = 1.0;
          if (comp.role === 'aoe') {
            const pack = enemyGrid.queryRadius(e.x, e.y, 90, packBuf);
            let aliveCount = 0;
            for (let p = 0; p < pack.length; p++) {
              if (pack[p].hp > 0) aliveCount++;
            }
            if (aliveCount > 1) {
              packBias = 1 / (1 + Math.min(4, aliveCount - 1) * 0.22);
            }
          }
          const score = dAnchor * typeBias * campUrgency * focusBias * packBias;
          if (score < bestScore) {
            bestScore = score;
            bestTarget = e;
          }
        }
        combatTargets[i] = bestTarget;
      }
    }

    const pickupTargets = assignCompanionPickupTargets(state, anchors, combatTargets);

    // Count companions per owner for tidy formation slots
    const ownerSlotIndex = new Array<number>(activeCount).fill(0);
    const ownerSlotCount = new Map<string, number>();
    for (let i = 0; i < activeCount; i++) {
      const key = state.coopMode ? (state.companions[i].ownerId ?? 'solo') : 'solo';
      const idx = ownerSlotCount.get(key) ?? 0;
      ownerSlotIndex[i] = idx;
      ownerSlotCount.set(key, idx + 1);
    }

    for (let i = 0; i < activeCount; i++) {
      const comp = state.companions[i];
      const species = getSpeciesById(comp.speciesId);
      const stats = computeCompanionStats(species, comp.level);
      const modCtx = {
        element: comp.element,
        role: comp.role,
        speciesId: comp.speciesId,
        tags: species.tags
      };

      if (comp.hitFlash > 0) comp.hitFlash = Math.max(0, comp.hitFlash - dt);
      if (comp.attackAnim > 0) comp.attackAnim = Math.max(0, comp.attackAnim - dt);
      if (comp.attackCooldown > 0) comp.attackCooldown = Math.max(0, comp.attackCooldown - dt);

      if (comp.fainted) {
        if (comp.statuses.length > 0) comp.statuses.length = 0;
        const reviverNear = alivePlayers.some((pl) => Math.hypot(pl.x - comp.x, pl.y - comp.y) < 64);
        if (reviverNear) {
          comp.reviveTimer += dt * reviveRate;
          if (comp.reviveTimer >= 1.8) {
            comp.fainted = false;
            comp.reviveTimer = 0;
            comp.hp = Math.round(comp.maxHp * 0.55);
            addFloatingText(
              state,
              'REVIVED!',
              comp.x,
              comp.y,
              comp.height + 16,
              '#9effa8',
              1.1,
              1.0,
              { priority: 'high' }
            );
            emitGameEvent(state, 'onRevive', { companion: comp, method: 'trainer' });
          }
        } else {
          comp.reviveTimer = Math.max(0, comp.reviveTimer - dt * 0.4);
        }
        continue;
      }

      if (comp.statuses.length > 0) {
        tickStatuses(comp, dt, (_st, stDef, tickDmg) => {
          const applied = Math.max(1, Math.round(tickDmg));
          comp.hp = Math.max(1, comp.hp - applied);
          comp.hitFlash = 0.08;
          addFloatingText(state, `-${applied}`, comp.x, comp.y, comp.height + 14, stDef.color, 0.78, 0.55, {
            priority: 'low',
            sourceKey: `cdot:${comp.id}:${stDef.id}`,
            amount: applied
          });
        });
      }
      if (isActionPrevented(comp)) {
        comp.vx = 0;
        comp.vy = 0;
        continue;
      }

      const ownerKey = state.coopMode ? (comp.ownerId ?? 'solo') : 'solo';
      const groupCount = ownerSlotCount.get(ownerKey) ?? 1;
      const slotAngle = (ownerSlotIndex[i] / Math.max(1, groupCount)) * Math.PI * 2 + 0.6;
      const slotDist = hasRallyFlags[i] ? 44 : 58;
      const homeX = anchors[i].x + Math.cos(slotAngle) * slotDist;
      const homeY = anchors[i].y + Math.sin(slotAngle) * slotDist;

      const target = combatTargets[i];
      const pickupTarget = pickupTargets[i];

      comp.targetId = target ? target.id : null;
      let moveX = 0;
      let moveY = 0;
      const moveSpeed =
        Math.max(40, computeStat(stats.moveSpeed, 'moveSpeed', mods, modCtx)) *
        getStatusMoveSpeedMultiplier(comp);
      const effectiveRange = Math.max(40, computeStat(stats.range, 'range', mods, modCtx));

      if (target) {
        const dx = target.x - comp.x;
        const dy = target.y - comp.y;
        const dist = Math.hypot(dx, dy);
        const isRanged = species.range > 140;

        if (dist <= effectiveRange + target.radius) {
          if (comp.attackCooldown <= 0) {
            executeCompanionAttack(state, comp, target, mods, enemyGrid);
          }
          if (isRanged && dist < 95 && dist > 1) {
            moveX = (-dx / dist) * 0.75;
            moveY = (-dy / dist) * 0.75;
          }
        } else if (dist > 1) {
          moveX = dx / dist;
          moveY = dy / dist;
        }
      } else if (pickupTarget) {
        const dx = pickupTarget.x - comp.x;
        const dy = pickupTarget.y - comp.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1) {
          const steered = applyObstacleAvoidance(
            state,
            comp,
            dx / dist,
            dy / dist,
            species.hoverZ > 0
          );
          moveX = steered.x;
          moveY = steered.y;
        }
      } else {
        const dx = homeX - comp.x;
        const dy = homeY - comp.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 14) {
          const pull = Math.min(1, dist / 60);
          moveX = (dx / dist) * pull;
          moveY = (dy / dist) * pull;
        }
      }

      for (let j = 0; j < activeCount; j++) {
        if (i === j || state.companions[j].fainted) continue;
        const other = state.companions[j];
        const sdx = comp.x - other.x;
        const sdy = comp.y - other.y;
        const sDist = Math.hypot(sdx, sdy);
        const minSep = comp.radius + other.radius + 8;
        if (sDist < minSep && sDist > 1e-3) {
          const push = (minSep - sDist) / minSep;
          moveX += (sdx / sDist) * push * 1.4;
          moveY += (sdy / sDist) * push * 1.4;
        }
      }

      const mLen = Math.hypot(moveX, moveY);
      if (mLen > 0.05) {
        const norm = mLen > 1 ? 1 / mLen : 1;
        comp.vx = moveX * norm * moveSpeed;
        comp.vy = moveY * norm * moveSpeed;
        comp.x += comp.vx * dt;
        comp.y += comp.vy * dt;
        comp.facing = Math.atan2(comp.vy, comp.vx);
        comp.walkPhase += dt * 11;
      } else {
        comp.vx = 0;
        comp.vy = 0;
      }

      comp.z =
        species.hoverZ > 0
          ? species.hoverZ + Math.sin(state.time * 5 + i) * 4
          : Math.abs(Math.sin(comp.walkPhase)) * (mLen > 0.15 ? 5 : 0);

      resolveCircleCollisions(state, comp, comp.radius, species.hoverZ > 0);
    }
  }
};
