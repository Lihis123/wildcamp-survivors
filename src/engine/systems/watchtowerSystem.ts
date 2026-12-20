import { getAllCampUpgrades } from '../../content/index';
import { acquireEffect, acquireProjectile } from '../pool';
import type { EnemyInstance } from '../types';
import type { SimulationSystem } from './types';

export const watchtowerSystem: SimulationSystem = {
  name: 'watchtower',
  phases: ['DAY', 'NIGHT'],
  run(state, ctx) {
    if (state.enemies.length === 0) return;

    const upgrades = getAllCampUpgrades();
    let cdSlot = 0;

    for (let u = 0; u < upgrades.length; u++) {
      const def = upgrades[u];
      if (!def.turretConfig || !def.structureSlots || def.structureSlots.length === 0) continue;
      const lv = state.camp.upgrades[def.id] ?? 0;
      if (lv <= 0) continue;

      const slotIds = new Set(def.structureSlots.map((s) => s.id));
      const turrets = state.camp.structures.filter((s) => slotIds.has(s.id));
      if (turrets.length === 0) continue;

      const stats = def.turretConfig(lv);
      const projSpeed = stats.projectileSpeed ?? 520;
      const projColor = stats.projectileColor ?? '#ffcf6e';
      const element = stats.element ?? 'neutral';

      for (let i = 0; i < turrets.length; i++) {
        const idx = cdSlot++;
        const prevCd = state.camp.turretCooldowns[idx] ?? 0;
        const cd = Math.max(0, prevCd - ctx.dt);
        state.camp.turretCooldowns[idx] = cd;
        if (cd > 0) continue;

        const tower = turrets[i];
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

        state.camp.turretCooldowns[idx] = stats.cooldown;
        const angle = Math.atan2(best.y - tower.y, best.x - tower.x);
        state.projectiles.push(
          acquireProjectile({
            id: `proj-${state.nextEntityId++}`,
            owner: 'camp',
            sourceId: tower.id,
            element,
            x: tower.x,
            y: tower.y,
            z: tower.height - 6,
            vx: Math.cos(angle) * projSpeed,
            vy: Math.sin(angle) * projSpeed,
            vz: 0,
            gravity: 0,
            radius: stats.splashRadius > 0 ? 9 : 7,
            damage: stats.damage,
            pierce: 0,
            hitIds: [],
            life: 0.9,
            maxLife: 0.9,
            splashRadius: stats.splashRadius,
            color: projColor
          })
        );
        state.effects.push(
          acquireEffect({
            id: `fx-${state.nextEntityId++}`,
            kind: 'ring',
            x: tower.x,
            y: tower.y,
            z: tower.height - 6,
            color: '#ffe08a',
            radius: 20,
            life: 0.16,
            maxLife: 0.16
          })
        );
      }
    }
  }
};
