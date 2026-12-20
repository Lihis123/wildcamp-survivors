import { getWatchtowerStats } from '../camp';
import type { EnemyInstance } from '../types';
import type { SimulationSystem } from './types';

export const watchtowerSystem: SimulationSystem = {
  name: 'watchtower',
  phases: ['DAY', 'NIGHT'],
  run(state, ctx) {
    const towerLv = state.camp.upgrades.watchtower ?? 0;
    if (towerLv <= 0 || state.enemies.length === 0) return;

    const stats = getWatchtowerStats(towerLv);
    const towers = state.camp.structures.filter((s) => s.kind === 'watchtower');

    for (let i = 0; i < towers.length; i++) {
      const prevCd = state.camp.turretCooldowns[i] ?? 0;
      const cd = Math.max(0, prevCd - ctx.dt);
      state.camp.turretCooldowns[i] = cd;
      if (cd > 0) continue;

      const tower = towers[i];
      const candidates = ctx.enemyGrid.queryRadius(tower.x, tower.y, stats.range);
      let best: EnemyInstance | null = null;
      let bestCampDist = Infinity;
      for (const e of candidates) {
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - tower.x, e.y - tower.y) > stats.range) continue;
        const dCamp = Math.hypot(e.x, e.y);
        if (dCamp < bestCampDist) {
          bestCampDist = dCamp;
          best = e;
        }
      }
      if (!best) continue;

      state.camp.turretCooldowns[i] = stats.cooldown;
      const angle = Math.atan2(best.y - tower.y, best.x - tower.x);
      state.projectiles.push({
        id: `proj-${state.nextEntityId++}`,
        owner: 'camp',
        sourceId: tower.id,
        element: 'neutral',
        x: tower.x,
        y: tower.y,
        z: tower.height - 6,
        vx: Math.cos(angle) * 520,
        vy: Math.sin(angle) * 520,
        vz: 0,
        gravity: 0,
        radius: stats.splashRadius > 0 ? 9 : 7,
        damage: stats.damage,
        pierce: 0,
        hitIds: [],
        life: 0.9,
        maxLife: 0.9,
        splashRadius: stats.splashRadius,
        color: '#ffcf6e'
      });
      state.effects.push({
        id: `fx-${state.nextEntityId++}`,
        kind: 'ring',
        x: tower.x,
        y: tower.y,
        z: tower.height - 6,
        color: '#ffe08a',
        radius: 20,
        life: 0.16,
        maxLife: 0.16
      });
    }
  }
};
