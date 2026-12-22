import { getAlivePlayers } from '../coop';
import { acquireEffect, releaseProjectile } from '../pool';
import type { EnemyInstance, GameState, Projectile } from '../types';
import type { SpatialHash } from '../spatialHash';
import {
  addFloatingText,
  applyCampHit,
  applyDamageToCompanion,
  applyDamageToPlayer,
  dealDamageToEnemy
} from './combat';
import type { SimulationSystem } from './types';

function detonateProjectileSplash(
  state: GameState,
  p: Projectile,
  enemyGrid: SpatialHash<EnemyInstance>,
  z = 0
): void {
  state.effects.push(
    acquireEffect({
      id: `fx-${state.nextEntityId++}`,
      kind: 'ring',
      x: p.x,
      y: p.y,
      z,
      color: p.color,
      radius: p.splashRadius,
      life: 0.28,
      maxLife: 0.28
    })
  );
  const victims = enemyGrid.queryRadius(p.x, p.y, p.splashRadius);
  for (const e of victims) {
    if (e.hp <= 0) continue;
    dealDamageToEnemy(state, e, p.damage, p.element, p.statusSpec, {
      sourceId: p.sourceId,
      sourceSpeciesId: p.sourceSpeciesId
    });
  }
  if (p.onLandZone) {
    const lz = p.onLandZone;
    state.zones.push({
      id: `zone-${state.nextEntityId++}`,
      kind: lz.kind,
      owner: 'companion',
      sourceId: p.sourceId,
      sourceSpeciesId: p.sourceSpeciesId,
      element: lz.element,
      x: p.x,
      y: p.y,
      radius: lz.radius,
      tickTimer: lz.initialTick,
      tickInterval: lz.tickInterval,
      life: lz.duration,
      maxLife: lz.duration,
      power: lz.power,
      statusId: lz.statusId
    });
  }
}

export const projectileSystem: SimulationSystem = {
  name: 'projectile',
  phases: ['DAY', 'NIGHT'],
  run(state, ctx) {
    if (state.projectiles.length === 0) return;
    const { dt, mods, enemyGrid } = ctx;
    const hitBuf: EnemyInstance[] = [];

    for (let i = state.projectiles.length - 1; i >= 0; i--) {
      const p = state.projectiles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.gravity > 0) {
        p.vz -= p.gravity * dt;
      }

      const landed = p.gravity > 0 && p.z <= 0;
      if (landed || p.life <= 0) {
        if (
          p.splashRadius > 0 &&
          (p.owner === 'companion' || p.owner === 'camp' || p.owner === 'player')
        ) {
          detonateProjectileSplash(state, p, enemyGrid, 0);
        }
        state.projectiles.splice(i, 1);
        releaseProjectile(p);
        continue;
      }

      let hitWall = false;
      for (const obs of state.map.obstacles) {
        if (obs.kind === 'pond') continue;
        if (p.gravity > 0 && p.z > 28) continue;
        if (Math.hypot(p.x - obs.x, p.y - obs.y) < obs.radius + p.radius * 0.5) {
          hitWall = true;
          break;
        }
      }
      if (hitWall) {
        state.projectiles.splice(i, 1);
        releaseProjectile(p);
        continue;
      }

      if (p.owner === 'companion' || p.owner === 'camp' || p.owner === 'player') {
        if (p.gravity > 0 && p.z > 24) continue;

        let consumed = false;
        const candidates = enemyGrid.queryRadius(p.x, p.y, p.radius, hitBuf);
        for (const e of candidates) {
          if (e.hp <= 0 || p.hitIds.includes(e.id)) continue;
          p.hitIds.push(e.id);
          if (p.splashRadius > 0) {
            detonateProjectileSplash(state, p, enemyGrid, 4);
            consumed = true;
            break;
          } else {
            dealDamageToEnemy(state, e, p.damage, p.element, p.statusSpec, {
              sourceId: p.sourceId,
              sourceSpeciesId: p.sourceSpeciesId
            });
            if (p.pierce > 0) {
              p.pierce -= 1;
            } else {
              consumed = true;
              break;
            }
          }
        }
        if (consumed) {
          state.projectiles.splice(i, 1);
          releaseProjectile(p);
        }
      } else {
        let hitPlayer = false;
        for (const pl of getAlivePlayers(state)) {
          if (Math.hypot(pl.x - p.x, pl.y - p.y) <= pl.radius + p.radius) {
            applyDamageToPlayer(state, p.damage, p.element, p.sourceId, p.statusSpec, pl);
            hitPlayer = true;
            break;
          }
        }
        if (hitPlayer) {
          state.projectiles.splice(i, 1);
          releaseProjectile(p);
          continue;
        }
        let hitAlly = false;
        for (const comp of state.companions) {
          if (comp.fainted) continue;
          if (Math.hypot(p.x - comp.x, p.y - comp.y) <= comp.radius + p.radius) {
            applyDamageToCompanion(state, comp, p.damage, p.element, p.sourceId, p.statusSpec);
            hitAlly = true;
            break;
          }
        }
        if (hitAlly) {
          state.projectiles.splice(i, 1);
          releaseProjectile(p);
          continue;
        }
        if (Math.hypot(p.x - state.camp.x, p.y - state.camp.y) <= state.camp.radius + p.radius) {
          applyCampHit(state, p.damage, p.element, p.sourceId, mods);
          addFloatingText(
            state,
            `-${Math.round(p.damage)} CAMP`,
            state.camp.x,
            state.camp.y,
            50,
            '#ff9966',
            0.95,
            0.7,
            { priority: 'normal' }
          );
          state.projectiles.splice(i, 1);
          releaseProjectile(p);
        }
      }
    }
  }
};
