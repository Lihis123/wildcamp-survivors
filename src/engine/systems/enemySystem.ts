import { getEnemyDef, type BossDef } from '../../content/index';
import { getSpeciesById } from '../companions';
import { getCoreElements, getElementMeta } from '../elements';
import { createEnemyInstance } from '../enemies';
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
  addHitstop,
  addShake,
  applyCampHit,
  applyDamageToCompanion,
  applyDamageToPlayer,
  dealDamageToEnemy,
  spawnBurstParticles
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

  const applied = targetKind === 'player' ? state.player.hp : 0;
  // Single-target melee attack (dodgeable by moving/dashing out before windup finishes)
  const hitPad = 16;
  const hasVampiric = e.affixes.includes('vampiric');
  if (targetKind === 'player') {
    if (state.player.hp <= 0) return;
    const d = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    if (d <= e.attackRange + state.player.radius + hitPad) {
      applyDamageToPlayer(state, e.damage, e.element, e.id);
      if (hasVampiric && state.player.hp < applied) {
        e.hp = Math.min(e.maxHp, e.hp + Math.round(e.damage * 0.3));
      }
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
      if (hasVampiric) {
        e.hp = Math.min(e.maxHp, e.hp + Math.round(e.damage * 0.3));
      }
    }
  } else {
    const d = Math.hypot(state.camp.x - e.x, state.camp.y - e.y);
    if (d <= e.attackRange + state.camp.radius + hitPad) {
      const campApplied = applyCampHit(state, e.damage, e.element, e.id, mods);
      if (hasVampiric && campApplied > 0) {
        e.hp = Math.min(e.maxHp, e.hp + Math.round(campApplied * 0.3));
      }
      addShake(state, 4, 0.14);
      addFloatingText(
        state,
        campApplied > 0 ? `-${Math.round(campApplied)} CAMP` : 'SHIELD!',
        state.camp.x + (Math.random() - 0.5) * 26,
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

      // Shifting affix cycles enemy element every 4 seconds
      if (e.affixes.includes('shifting')) {
        e.shiftTimer -= dt;
        if (e.shiftTimer <= 0) {
          e.shiftTimer = 4.0;
          const cores = getCoreElements();
          if (cores.length > 0) {
            const idx = cores.indexOf(e.element);
            e.element = cores[(idx + 1) % cores.length];
            state.effects.push({
              id: `fx-${state.nextEntityId++}`,
              kind: 'ring',
              x: e.x,
              y: e.y,
              z: 10,
              color: getElementMeta(e.element).light,
              radius: e.radius + 18,
              life: 0.3,
              maxLife: 0.3
            });
          }
        }
      }

      // Multi-phase Boss logic & signature special abilities
      if (e.isBoss) {
        const bDef = def as BossDef;
        if (e.bossPhase === 1 && e.hp / e.maxHp <= (bDef.phase2Threshold ?? 0.5)) {
          e.bossPhase = 2;
          e.speed *= 1.25;
          addHitstop(state, 0.05);
          spawnBurstParticles(state, e.x, e.y, e.height * 0.5, '#ff5f6d', 16, 1.3);
          state.effects.push({
            id: `fx-${state.nextEntityId++}`,
            kind: 'burst',
            x: e.x,
            y: e.y,
            z: 8,
            color: '#ff5f6d',
            radius: 170,
            life: 0.6,
            maxLife: 0.6
          });
          addFloatingText(state, 'ENRAGED!', e.x, e.y, e.height + 28, '#ff7b7b', 1.35, 1.3, {
            priority: 'high'
          });
        }

        if (bDef.specialKind) {
          e.specialTimer -= dt * (e.bossPhase === 2 ? 1.25 : 1.0);
          if (e.specialTimer <= 0 && e.attackWindupTimer <= 0) {
            e.specialTimer = (bDef.specialCooldown ?? 5.5) * (e.bossPhase === 2 ? 0.8 : 1.0);
            if (bDef.specialKind === 'nova_slam') {
              e.attackWindupTimer = 0.55;
              e.attackWindupDuration = 0.55;
              e.windupTargetKind = 'player';
              e.windupTargetId = 'player';
              e.windupOriginX = e.x;
              e.windupOriginY = e.y;
            } else if (bDef.specialKind === 'summon_pack') {
              const count = 2 + e.bossPhase;
              for (let s = 0; s < count; s++) {
                const a = (s / count) * Math.PI * 2;
                const minion = createEnemyInstance(
                  `en-${state.nextEntityId++}`,
                  'swarmer',
                  e.element,
                  state.day,
                  e.x + Math.cos(a) * 58,
                  e.y + Math.sin(a) * 58,
                  [],
                  state.heatLevel
                );
                state.enemies.push(minion);
                enemyGrid.insert(minion);
              }
              state.effects.push({
                id: `fx-${state.nextEntityId++}`,
                kind: 'ring',
                x: e.x,
                y: e.y,
                z: 0,
                color: getElementMeta(e.element).light,
                radius: 85,
                life: 0.35,
                maxLife: 0.35
              });
            } else if (bDef.specialKind === 'elemental_barrage') {
              const count = 6 + e.bossPhase * 2;
              for (let b = 0; b < count; b++) {
                const a = (b / count) * Math.PI * 2 + state.time;
                state.projectiles.push({
                  id: `proj-${state.nextEntityId++}`,
                  owner: 'enemy',
                  sourceId: e.id,
                  element: e.element,
                  x: e.x,
                  y: e.y,
                  z: 24,
                  vx: Math.cos(a) * 240,
                  vy: Math.sin(a) * 240,
                  vz: 0,
                  gravity: 0,
                  radius: 8,
                  damage: Math.round(e.damage * 0.72),
                  pierce: 0,
                  hitIds: [],
                  life: 1.45,
                  maxLife: 1.45,
                  splashRadius: 0,
                  color: getElementMeta(e.element).color
                });
              }
            }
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

    // Sweep defeated enemies and grant burst charge + essence (and handle splitting affix)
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
        if (e.isBoss) {
          state.stats.bossesDefeated += 1;
        }
        state.wave.killedCount += 1;
        emitGameEvent(state, 'onKill', { enemy: e });

        if (e.affixes.includes('splitting')) {
          for (let s = 0; s < 2; s++) {
            const ox = s === 0 ? -22 : 22;
            const mini = createEnemyInstance(
              `en-${state.nextEntityId++}`,
              'swarmer',
              e.element,
              state.day,
              e.x + ox,
              e.y,
              [],
              state.heatLevel
            );
            mini.maxHp = Math.max(12, Math.round(mini.maxHp * 0.5));
            mini.hp = mini.maxHp;
            mini.radius = Math.max(9, mini.radius * 0.85);
            state.enemies.push(mini);
            enemyGrid.insert(mini);
          }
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
