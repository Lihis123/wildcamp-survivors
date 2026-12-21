import {
  getAffixDef,
  getBossSpecialHandler,
  getEnemyDef,
  type BossDef,
  type SpawnEnemyFn
} from '../../content/index';
import { getSpeciesById } from '../companions';
import { getAlivePlayers, getAllPlayers, getPlayerById, grantBurstToPlayers } from '../coop';
import { getElementMeta } from '../elements';
import { createEnemyInstance } from '../enemies';
import { emitGameEvent } from '../events';
import { sampleFlowField } from '../mapGen';
import { computeStat } from '../modifiers';
import { acquireEffect, acquireProjectile } from '../pool';
import {
  getStatusMoveSpeedMultiplier,
  isActionPrevented,
  tickStatuses
} from '../statuses';
import type { CompanionInstance, EnemyInstance } from '../types';
import { resolveCircleCollisions } from './collision';
import {
  addFloatingText,
  addHitstop,
  addShake,
  applyCampHit,
  applyDamageToCompanion,
  applyDamageToPlayer,
  dealDamageToEnemy,
  detRand,
  spawnBurstParticles
} from './combat';
import type { SimulationSystem } from './types';

const spawnEnemyHelper: SpawnEnemyFn = (s, archetype, element, x, y, affixes = []) => {
  const minion = createEnemyInstance(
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
  s.enemies.push(minion);
  return minion;
};

function notifyAffixDamageDealt(
  state: Parameters<SimulationSystem['run']>[0],
  e: EnemyInstance,
  dealt: number
): void {
  if (dealt <= 0) return;
  for (let i = 0; i < e.affixes.length; i++) {
    getAffixDef(e.affixes[i])?.onDealDamage?.(state, e, dealt);
  }
}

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
    state.effects.push(
      acquireEffect({
        id: `fx-${state.nextEntityId++}`,
        kind: 'ring',
        x: ox,
        y: oy,
        z: 0,
        color: '#ff6b6b',
        radius: r,
        life: 0.35,
        maxLife: 0.35
      })
    );
    addShake(state, e.isBoss ? 7 : 4.5, 0.2);

    let totalDealt = 0;
    for (const pl of getAlivePlayers(state)) {
      const playerDist = Math.hypot(pl.x - ox, pl.y - oy);
      if (playerDist <= r + pl.radius) {
        const pre = pl.hp;
        applyDamageToPlayer(state, e.damage, e.element, e.id, def.attackStatus, pl);
        totalDealt += Math.max(0, pre - pl.hp);
      } else if (targetKind === 'player' && (pl.id ?? 'player') === (targetId ?? 'player')) {
        addFloatingText(
          state,
          'DODGED!',
          pl.x,
          pl.y,
          pl.height + 20,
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
        const pre = comp.hp;
        applyDamageToCompanion(state, comp, e.damage, e.element, e.id, def.attackStatus);
        totalDealt += Math.max(0, pre - comp.hp);
      }
    }

    if (Math.hypot(state.camp.x - ox, state.camp.y - oy) <= r + state.camp.radius) {
      const applied = applyCampHit(state, e.damage, e.element, e.id, mods);
      totalDealt += applied;
      addFloatingText(
        state,
        applied > 0 ? `-${Math.round(applied)} CAMP` : 'SHIELD!',
        state.camp.x + (detRand(state) - 0.5) * 26,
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
    notifyAffixDamageDealt(state, e, totalDealt);
    return;
  }

  // Ranged projectile attack
  if (def.attackMode === 'projectile') {
    const angle = Math.atan2(oy - e.y, ox - e.x);
    const pSpeed = def.projectileSpeed ?? 265;
    const pLife = def.projectileLife ?? 1.25;
    state.projectiles.push(
      acquireProjectile({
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
        statusSpec: def.attackStatus,
        color: getElementMeta(e.element).color
      })
    );
    return;
  }

  // Single-target melee attack (dodgeable by moving/dashing out before windup finishes)
  const hitPad = 16;
  if (targetKind === 'player') {
    const targetPlayer = (targetId && targetId !== 'player' ? getPlayerById(state, targetId) : state.player) ?? state.player;
    if (targetPlayer.downed || targetPlayer.hp <= 0) return;
    const d = Math.hypot(targetPlayer.x - e.x, targetPlayer.y - e.y);
    if (d <= e.attackRange + targetPlayer.radius + hitPad) {
      const pre = targetPlayer.hp;
      applyDamageToPlayer(state, e.damage, e.element, e.id, def.attackStatus, targetPlayer);
      notifyAffixDamageDealt(state, e, Math.max(0, pre - targetPlayer.hp));
    } else {
      addFloatingText(
        state,
        'DODGED!',
        targetPlayer.x,
        targetPlayer.y,
        targetPlayer.height + 20,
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
      const pre = comp.hp;
      applyDamageToCompanion(state, comp, e.damage, e.element, e.id, def.attackStatus);
      notifyAffixDamageDealt(state, e, Math.max(0, pre - comp.hp));
    }
  } else {
    const d = Math.hypot(state.camp.x - e.x, state.camp.y - e.y);
    if (d <= e.attackRange + state.camp.radius + hitPad) {
      const campApplied = applyCampHit(state, e.damage, e.element, e.id, mods);
      notifyAffixDamageDealt(state, e, campApplied);
      addShake(state, 4, 0.14);
      addFloatingText(
        state,
        campApplied > 0 ? `-${Math.round(campApplied)} CAMP` : 'SHIELD!',
        state.camp.x + (detRand(state) - 0.5) * 26,
        state.camp.y,
        52,
        campApplied > 0 ? '#ff9966' : '#80d8ff',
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
  phases: ['DAY', 'NIGHT'],
  run(state, ctx) {
    const { dt, mods, enemyGrid } = ctx;
    const enemies = state.enemies;
    if (enemies.length === 0) return;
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

      // Run data-driven affix tick hooks (e.g., Shifting element cycle)
      for (let a = 0; a < e.affixes.length; a++) {
        getAffixDef(e.affixes[a])?.onTick?.(state, e, dt);
      }

      // Multi-phase Boss logic & data-driven signature special handlers
      if (e.isBoss) {
        const bDef = def as BossDef;
        if (e.bossPhase === 1 && e.hp / e.maxHp <= (bDef.phase2Threshold ?? 0.5)) {
          e.bossPhase = 2;
          e.speed *= 1.25;
          addHitstop(state, 0.05);
          spawnBurstParticles(state, e.x, e.y, e.height * 0.5, '#ff5f6d', 16, 1.3);
          state.effects.push(
            acquireEffect({
              id: `fx-${state.nextEntityId++}`,
              kind: 'burst',
              x: e.x,
              y: e.y,
              z: 8,
              color: '#ff5f6d',
              radius: 170,
              life: 0.6,
              maxLife: 0.6
            })
          );
          addFloatingText(state, 'ENRAGED!', e.x, e.y, e.height + 28, '#ff7b7b', 1.35, 1.3, {
            priority: 'high'
          });
        }

        const specialFn =
          bDef.onSpecial ??
          (bDef.specialKind ? getBossSpecialHandler(bDef.specialKind) : undefined);
        if (specialFn) {
          e.specialTimer -= dt * (e.bossPhase === 2 ? 1.25 : 1.0);
          if (e.specialTimer <= 0 && e.attackWindupTimer <= 0) {
            e.specialTimer = (bDef.specialCooldown ?? 5.5) * (e.bossPhase === 2 ? 0.8 : 1.0);
            specialFn(state, e, { enemyGrid, spawnEnemy: spawnEnemyHelper });
          }
        }
      }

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
      let targetPlayerId: string | null = null;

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
        let bestDist = def.aggroRadius;
        for (const pl of getAlivePlayers(state)) {
          const dPlayer = Math.hypot(pl.x - e.x, pl.y - e.y);
          if (dPlayer < bestDist) {
            bestDist = dPlayer;
            targetKind = 'player';
            targetX = pl.x;
            targetY = pl.y;
            targetRadius = pl.radius;
            targetPlayerId = pl.id ?? 'player';
          }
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
            targetPlayerId = null;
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

            for (const pl of getAlivePlayers(state)) {
              const pid = pl.id ?? 'player';
              if (e.chargeHitIds.includes(pid)) continue;
              if (Math.hypot(pl.x - e.x, pl.y - e.y) <= e.radius + pl.radius + 4) {
                e.chargeHitIds.push(pid);
                applyDamageToPlayer(state, lungeDmg, e.element, e.id, undefined, pl);
                pl.x += e.chargeDir.x * lunge.knockback;
                pl.y += e.chargeDir.y * lunge.knockback;
                resolveCircleCollisions(state, pl, pl.radius, false);
              }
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
            e.windupTargetId = targetComp?.id ?? targetPlayerId ?? targetKind;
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

    // Sweep defeated enemies and grant burst charge + essence (and handle splitting affix)
    const burstMult = Math.max(0, computeStat(1, 'burstGain', mods));
    const essenceMult = Math.max(0, computeStat(1, 'essenceGain', mods));
    const playerCount = getAllPlayers(state).length;
    const perPlayerBurstScale = state.coopMode ? 1 / Math.sqrt(playerCount) : 1;
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      if (e.hp <= 0) {
        if (state.focusTargetId === e.id) {
          state.focusTargetId = null;
        }
        if (state.coopMode) {
          for (const pl of getAllPlayers(state)) {
            if (pl.focusTargetId === e.id) pl.focusTargetId = null;
          }
        }
        const def = getEnemyDef(e.archetype);
        grantBurstToPlayers(state, def.burstReward * burstMult * perPlayerBurstScale);
        state.resources.essence += Math.round(def.essenceReward * essenceMult);
        state.stats.enemiesDefeated += 1;
        if (e.isBoss) {
          state.stats.bossesDefeated += 1;
        }
        state.wave.killedCount += 1;
        emitGameEvent(state, 'onKill', { enemy: e });

        for (let a = 0; a < e.affixes.length; a++) {
          getAffixDef(e.affixes[a])?.onDeath?.(state, e, {
            enemyGrid,
            spawnEnemy: spawnEnemyHelper
          });
        }

        spawnBurstParticles(
          state,
          e.x,
          e.y,
          e.height * 0.45,
          getElementMeta(e.element).light,
          e.isBoss ? 22 : e.affixes.length > 0 ? 12 : 7,
          e.isBoss ? 1.45 : 1
        );
        if (e.isBoss) {
          addHitstop(state, 0.08);
          addShake(state, 9, 0.35);
        }
        state.effects.push(
          acquireEffect({
            id: `fx-${state.nextEntityId++}`,
            kind: 'ring',
            x: e.x,
            y: e.y,
            z: 6,
            color: getElementMeta(e.element).light,
            radius: e.radius * 2.2,
            life: 0.25,
            maxLife: 0.25
          })
        );
        state.enemies.splice(i, 1);
      }
    }
  }
};
