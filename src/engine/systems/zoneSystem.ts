import { getAlivePlayers } from '../coop';
import type { EnemyInstance, StatusSpec } from '../types';
import { dealDamageToEnemy } from './combat';
import type { SimulationSystem } from './types';

export const zoneSystem: SimulationSystem = {
  name: 'zone',
  phases: ['DAY', 'NIGHT'],
  run(state, ctx) {
    if (state.zones.length === 0) return;
    const { dt, enemyGrid } = ctx;
    const hitBuf: EnemyInstance[] = [];

    for (let i = state.zones.length - 1; i >= 0; i--) {
      const z = state.zones[i];
      z.life -= dt;
      if (z.life <= 0) {
        state.zones.splice(i, 1);
        continue;
      }
      z.tickTimer -= dt;
      if (z.tickTimer > 0) continue;
      z.tickTimer = z.tickInterval > 0 ? z.tickInterval : 0.5;

      if (z.kind === 'heal') {
        for (const pl of getAlivePlayers(state)) {
          if (Math.hypot(pl.x - z.x, pl.y - z.y) <= z.radius + pl.radius) {
            pl.hp = Math.min(pl.maxHp, pl.hp + z.power);
          }
        }
        for (const comp of state.companions) {
          if (comp.fainted) continue;
          if (Math.hypot(comp.x - z.x, comp.y - z.y) <= z.radius + comp.radius) {
            comp.hp = Math.min(comp.maxHp, comp.hp + z.power);
          }
        }
      } else if (z.owner === 'companion') {
        const statusSpec: StatusSpec | undefined = z.statusId
          ? { id: z.statusId, potencyMult: 0.28 }
          : undefined;
        const targets = enemyGrid.queryRadius(z.x, z.y, z.radius, hitBuf);
        for (const e of targets) {
          if (e.hp <= 0) continue;
          dealDamageToEnemy(state, e, z.power, z.element, statusSpec, {
            sourceId: z.sourceId,
            sourceSpeciesId: z.sourceSpeciesId
          });
        }
      }
    }
  }
};
