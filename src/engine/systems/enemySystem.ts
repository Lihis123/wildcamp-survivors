import { getEnemyDef } from '../../content/index';
import { getSpeciesById } from '../companions';
import { getElementMeta } from '../elements';
import { emitGameEvent } from '../events';
import { sampleFlowField } from '../mapGen';
import { computeStat } from '../modifiers';
import {
  getStatusMoveSpeedMultiplier,
  isActionPrevented,
  tickStatuses
} from '../statuses';
import type { CompanionInstance, EnemyInstance } from '../types';
import { resolveCircleCollisions } from './collision';
import {
  addFloatingText,
  addShake,
  applyCampHit,
  applyDamageToCompanion,
  applyDamageToPlayer,
  dealDamageToEnemy
} from './combat';
import type { SimulationSystem } from './types';

function resolveWindupAttack(
  state: Parameters<SimulationSystem['run']>[0],
  e: EnemyInstance,
  def: ReturnType<typeof getEnemyDef>,
  mods: Parameters<SimulationSystem['run']>[1]['mods'],
  campThorns: number
): void {
  e.attackCooldown = def.attackCooldown;
  const targetKind = e.windupTargetKind;
  const targetId = e.windupTargetId;
  const ox = e.windupOriginX;
  const oy = e.windupOriginY;
  e.windupTargetKind = null;
  e.windupTargetId = null;

  // AoE Slam attack (e.g. Brute, Boss)
  if (def.aoeSlamRadius && def.aoeSlamRadius > 0) {
    const r = def.aoeSlamRadius;
    state.effects.push({
      id: `fx-${state.nextEntityId++}`,
      kind: 'ring',
      x: ox,
      y: oy,
      z: 0,
      color: '#ff6b6b',
      radius: r,
      life: 0.35,
      maxLife: 0.35
    });
    addShake(state, e.isBoss ? 7 : 4.5, 0.2);

    const playerDist = Math.hypot(state.player.x - ox, state.player.y - oy);
    if (state.player.hp > 0) {
      if (playerDist <= r + state.player.radius) {
        applyDamageToPlayer(state, e.damage, e.element, e.id);
      } else if (targetKind === 'player') {
        addFloatingText(
          state,
          'DODGED!',
          state.player.x,
          state.player.y,
          state.player.height + 20,
          '#8fd2ff',
          0.95,
          0.65,
          { priority: 'low' }
        );
      }
    }

    for (const comp of state.companions) {
      if (comp.fainted) continue;
      if (Math.hypot(comp.x - ox, comp.y - oy) <= r + comp.radius) {
        applyDamageToCompanion(state, comp, e.damage, e.element, e.id);
      }
    }

    if (Math.hypot(state.camp.x - ox, state.camp.y - oy) <= r + state.camp.radius) {
      const applied = applyCampHit(state, e.damage, e.element, e.id, mods);
      addFloatingText(
        state,
        applied > 0 ? `-${Math.round(applied)} CAMP` : 'SHIELD!',
        state.camp.x + (Math.random() - 0.5) * 26,
        state.camp.y,
        52,
        applied > 0 ? '#ff9966' : '#80d8ff',
        1.05,
        0.75,
        { priority: 'normal' }
      );
      if (campThorns > 0) {
        dealDamageToEnemy(state, e, campThorns, 'earth', undefined, { sourceId: 'camp' });
      }
    }
    return;
  }

  // Ranged projectile attack
  if (def.attackMode === 'projectile') {
    const angle = Math.atan2(oy - e.y, ox - e.x);
    const pSpeed = def.projectileSpeed ?? 265;
    const pLife = def.projectileLife ?? 1.25;
    state.projectiles.push({
      id: `proj-${state.nextEntityId++}`,
      owner: 'enemy',
      sourceId: e.id,
      element: e.element,
      x: e.x,
      y: e.y,
      z: 18,
      vx: Math.cos(angle) * pSpeed,
      vy: Math.sin(angle) * pSpeed,
      vz: 0,
      gravity: 0,
      radius: def.projectileRadius ?? 7,
      damage: e.damage,
      pierce: 0,
      hitIds: [],
      life: pLife,
      maxLife: pLife,
      splashRadius: 0,
      color: getElementMeta(e.element).color
    });
    return;
  }

  // Single-target melee attack (dodgeable by moving/dashing out before windup finishes)
  const hitPad = 16;
  if (targetKind === 'player') {
    if (state.player.hp <= 0) return;
    const d = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    if (d <= e.attackRange + state.player.radius + hitPad) {
      applyDamageToPlayer(state, e.damage, e.element, e.id);
    } else {
      addFloatingText(
        state,
        'DODGED!',
        state.player.x,
        state.player.y,
        state.player.height + 20,
        '#8fd2ff',
        0.95,
        0.65,
        { priority: 'low' }
      );
    }
  } else if (targetKind === 'companion' && targetId) {
    const comp = state.companions.find((c) => c.id === targetId && !c.fainted);
    if (!comp) return;
    const d = Math.hypot(comp.x - e.x, comp.y - e.y);
    if (d <= e.attackRange + comp.radius + hitPad) {
      applyDamageToCompanion(state, comp, e.damage, e.element, e.id);
    }
  } else {
    const d = Math.hypot(state.camp.x - e.x, state.camp.y - e.y);
    if (d <= e.attackRange + state.camp.radius + hitPad) {
      const applied = applyCampHit(state, e.damage, e.element, e.id, mods);
      addShake(state, 4, 0.14);
      addFloatingText(
        state,
        applied > 0 ? `-${Math.round(applied)} CAMP` : 'SHIELD!',
        state.camp.x + (Math.random() - 0.5) * 26,
        state.camp.y,
        52,
        applied > 0 ? '#ff9966' : '#80d8ff',
        1.05,
        0.75,
        { priority: 'normal' }
      );
      if (campThorns > 0) {
        dealDamageToEnemy(state, e, campThorns, 'earth', undefined, { sourceId: 'camp' });
      }
    }
  }
}

export const enemySystem: SimulationSystem = {
  name: 'enemy',
  phases: ['NIGHT'],
  run(state, ctx) {
    const { dt, mods, enemyGrid } = ctx;
    const enemies = state.enemies;
    const campThorns = Math.max(0, computeStat(0, 'campThorns', mods));
    const neighborsBuf: EnemyInstance[] = [];

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.hp <= 0) continue;

      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      tickStatuses(e, dt, (status, stDef, tickDmg) => {
        dealDamageToEnemy(state, e, tickDmg, stDef.dotElement ?? 'neutral', undefined, {
          isDot: true,
          dotStatusId: status.id,
          sourceId: status.sourceId,
          sourceSpeciesId: status.sourceSpeciesId
        });
      });

      if (e.hp <= 0) continue;

      if (isActionPrevented(e)) {
        // Stun interrupts windup telegraphs!
        if (e.attackWindupTimer > 0) {
          e.attackWindupTimer = 0;
          e.windupTargetKind = null;
          e.windupTargetId = null;
        }
        continue;
      }

      const slowMult = getStatusMoveSpeedMultiplier(e);
      const def = getEnemyDef(e.archetype);

      // Process active attack windup telegraph
      if (e.attackWindupTimer > 0) {
        e.attackWindupTimer -= dt;
        e.vx = 0;
        e.vy = 0;
        e.facing = Math.atan2(e.windupOriginY - e.y, e.windupOriginX - e.x);
        if (e.attackWindupTimer <= 0) {
          e.attackWindupTimer = 0;
          resolveWindupAttack(state, e, def, mods, campThorns);
        }
        resolveCircleCollisions(state, e, e.radius, false);
        continue;
      }

      // Target selection: Tank taunt overrides normal priority within taunt range
      let targetKind: 'camp' | 'player' | 'companion' = 'camp';
      let targetX = state.camp.x;
      let targetY = state.camp.y;
      let targetRadius = state.camp.radius;
      let targetComp: CompanionInstance | null = null;

      const tauntRange = def.targetPriority === 'camp_only' ? 115 : 185;
      let bestTauntDist = tauntRange;
      for (const comp of state.companions) {
        if (comp.fainted || comp.role !== 'tank') continue;
        const dc = Math.hypot(comp.x - e.x, comp.y - e.y);
        if (dc < bestTauntDist) {
          bestTauntDist = dc;
          targetKind = 'companion';
          targetX = comp.x;
          targetY = comp.y;
          targetRadius = comp.radius;
          targetComp = comp;
        }
      }

      if (!targetComp && def.targetPriority !== 'camp_only' && def.aggroRadius > 0) {
        const dPlayer = Math.hypot(state.player.x - e.x, state.player.y - e.y);
        let bestDist = def.aggroRadius;
        if (dPlayer < bestDist && state.player.hp > 0) {
          bestDist = dPlayer;
          targetKind = 'player';
          targetX = state.player.x;
          targetY = state.player.y;
          targetRadius = state.player.radius;
        }
        for (const comp of state.companions) {
          if (comp.fainted) continue;
          const dc = Math.hypot(comp.x - e.x, comp.y - e.y);
          if (dc < bestDist) {
            bestDist = dc;
            targetKind = 'companion';
            targetX = comp.x;
            targetY = comp.y;
            targetRadius = comp.radius;
            targetComp = comp;
          }
        }
      }

      const dx = targetX - e.x;
      const dy = targetY - e.y;
      const dist = Math.hypot(dx, dy);

      let lungeHandled = false;
      if (def.lunge) {
        const lunge = def.lunge;
        if (e.chargeDir) {
          lungeHandled = true;
          if (e.chargeWindup > 0) {
            e.chargeWindup = Math.max(0, e.chargeWindup - dt);
            e.facing = Math.atan2(e.chargeDir.y, e.chargeDir.x);
            e.vx = 0;
            e.vy = 0;
            if (e.chargeWindup === 0) {
              e.stateTimer = lunge.duration;
              e.chargeHitIds = [];
            }
          } else {
            e.vx = e.chargeDir.x * e.speed * lunge.speedMult * slowMult;
            e.vy = e.chargeDir.y * e.speed * lunge.speedMult * slowMult;
            e.x += e.vx * dt;
            e.y += e.vy * dt;
            e.facing = Math.atan2(e.chargeDir.y, e.chargeDir.x);
            e.walkPhase += dt * 16;
            e.stateTimer -= dt;

            const lungeDmg = Math.max(1, Math.round(e.damage * lunge.damageMult));

            if (
              !e.chargeHitIds.includes('player') &&
              state.player.hp > 0 &&
              Math.hypot(state.player.x - e.x, state.player.y - e.y) <=
                e.radius + state.player.radius + 4
            ) {
              e.chargeHitIds.push('player');
              applyDamageToPlayer(state, lungeDmg, e.element, e.id);
              state.player.x += e.chargeDir.x * lunge.knockback;
              state.player.y += e.chargeDir.y * lunge.knockback;
              resolveCircleCollisions(state, state.player, state.player.radius, false);
            }

            for (const comp of state.companions) {
              if (comp.fainted || e.chargeHitIds.includes(comp.id)) continue;
              if (Math.hypot(comp.x - e.x, comp.y - e.y) <= e.radius + comp.radius + 4) {
                e.chargeHitIds.push(comp.id);
                applyDamageToCompanion(state, comp, lungeDmg, e.element, e.id);
                comp.x += e.chargeDir.x * lunge.knockback;
                comp.y += e.chargeDir.y * lunge.knockback;
                resolveCircleCollisions(state, comp, comp.radius, getSpeciesById(comp.speciesId).hoverZ > 0);
              }
            }

            if (
              !e.chargeHitIds.includes('camp') &&
              Math.hypot(state.camp.x - e.x, state.camp.y - e.y) <= e.radius + state.camp.radius + 4
            ) {
              e.chargeHitIds.push('camp');
              const applied = applyCampHit(state, lungeDmg, e.element, e.id, mods);
              addShake(state, 5, 0.18);
              addFloatingText(
                state,
                applied > 0 ? `-${Math.round(applied)} CAMP` : 'SHIELD!',
                state.camp.x,
                state.camp.y,
                52,
                applied > 0 ? '#ff9966' : '#80d8ff',
                1.1,
                0.8,
                { priority: 'normal' }
              );
              if (campThorns > 0) {
                dealDamageToEnemy(state, e, campThorns, 'earth', undefined, { sourceId: 'camp' });
              }
              e.chargeDir = null;
              e.chargeWindup = 0;
              e.stateTimer = lunge.cooldown;
            } else if (e.stateTimer <= 0) {
              e.chargeDir = null;
              e.chargeWindup = 0;
              e.stateTimer = lunge.cooldown;
            }
          }
        } else {
          e.stateTimer -= dt;
          if (dist > lunge.minDist && dist < lunge.maxDist && e.stateTimer <= 0) {
            e.chargeDir = { x: dx / dist, y: dy / dist };
            e.chargeWindup = lunge.windup;
            e.chargeHitIds = [];
            lungeHandled = true;
          }
        }
      }

      if (!lungeHandled) {
        if (dist <= e.attackRange + targetRadius) {
          if (e.attackCooldown <= 0) {
            const windup = def.attackWindup ?? 0.25;
            e.attackWindupTimer = windup;
            e.attackWindupDuration = windup;
            e.windupTargetKind = targetKind;
            e.windupTargetId = targetComp?.id ?? targetKind;
            e.windupOriginX = def.aoeSlamRadius ? e.x : targetX;
            e.windupOriginY = def.aoeSlamRadius ? e.y : targetY;
            e.vx = 0;
            e.vy = 0;
            e.facing = Math.atan2(dy, dx);
          }
        } else {
          let dirX = 0;
          let dirY = 0;
          if (targetKind === 'camp') {
            const flow = sampleFlowField(state.map.navGrid, e.x, e.y);
            dirX = flow.x;
            dirY = flow.y;
          } else if (dist > 1) {
            dirX = dx / dist;
            dirY = dy / dist;
          }

          const neighbors = enemyGrid.queryRadius(e.x, e.y, e.radius + 16, neighborsBuf);
          for (let j = 0; j < neighbors.length; j++) {
            const other = neighbors[j];
            if (other === e || other.hp <= 0) continue;
            const sdx = e.x - other.x;
            const sdy = e.y - other.y;
            const minSep = e.radius + other.radius + 4;
            const sDist = Math.hypot(sdx, sdy);
            if (sDist < minSep && sDist > 1e-3) {
              const push = (minSep - sDist) / minSep;
              dirX += (sdx / sDist) * push * 0.9;
              dirY += (sdy / sDist) * push * 0.9;
            }
          }

          const len = Math.hypot(dirX, dirY);
          if (len > 0.01) {
            e.vx = (dirX / len) * e.speed * slowMult;
            e.vy = (dirY / len) * e.speed * slowMult;
            e.x += e.vx * dt;
            e.y += e.vy * dt;
            e.facing = Math.atan2(e.vy, e.vx);
            e.walkPhase += dt * (e.isBoss ? 6 : 10);
            e.z = Math.abs(Math.sin(e.walkPhase)) * 4;
          }
        }
      }

      resolveCircleCollisions(state, e, e.radius, false);
    }

    // Sweep defeated enemies and grant burst charge + essence
    const burstMult = Math.max(0, computeStat(1, 'burstGain', mods));
    const essenceMult = Math.max(0, computeStat(1, 'essenceGain', mods));
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      if (e.hp <= 0) {
        if (state.focusTargetId === e.id) {
          state.focusTargetId = null;
        }
        const def = getEnemyDef(e.archetype);
        state.burstCharge = Math.min(state.burstMax, state.burstCharge + def.burstReward * burstMult);
        state.resources.essence += Math.round(def.essenceReward * essenceMult);
        state.stats.enemiesDefeated += 1;
        state.wave.killedCount += 1;
        emitGameEvent(state, 'onKill', { enemy: e });
        state.effects.push({
          id: `fx-${state.nextEntityId++}`,
          kind: 'ring',
          x: e.x,
          y: e.y,
          z: 6,
          color: getElementMeta(e.element).light,
          radius: e.radius * 2.2,
          life: 0.25,
          maxLife: 0.25
        });
        state.enemies.splice(i, 1);
      }
    }
  }
};
