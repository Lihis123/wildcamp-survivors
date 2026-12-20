import { createEnemyInstance } from '../enemies';
import { computeStat } from '../modifiers';
import { hashSeed, mulberry32, randRange } from '../rng';
import type { SimulationSystem } from './types';

export const nightWaveSystem: SimulationSystem = {
  name: 'nightWave',
  phases: ['NIGHT'],
  run(state, ctx) {
    const dt = ctx.dt;

    if (state.wave.spawnQueue.length > 0) {
      state.wave.spawnTimer += dt;
      while (
        state.wave.spawnQueue.length > 0 &&
        state.wave.spawnTimer >= state.wave.spawnQueue[0].delay
      ) {
        const entry = state.wave.spawnQueue.shift()!;
        state.wave.spawnTimer -= entry.delay;
        const portal =
          state.map.portals[entry.portalIndex % Math.max(1, state.map.portals.length)];
        const jitterRng = mulberry32(hashSeed(state.runSeed, state.wave.spawnedCount * 313 + state.day));
        const sx = portal.x + randRange(jitterRng, -26, 26);
        const sy = portal.y + randRange(jitterRng, -26, 26);
        const enemy = createEnemyInstance(
          `en-${state.nextEntityId++}`,
          entry.archetype,
          entry.element,
          state.day,
          sx,
          sy,
          entry.affixes,
          state.heatLevel
        );
        state.enemies.push(enemy);
        ctx.enemyGrid.insert(enemy);
        state.wave.spawnedCount += 1;
      }
    }

    const nightHeal = computeStat(0, 'nightHealRate', ctx.mods);
    if (nightHeal > 0) {
      const auraR = 165 + (state.camp.upgrades.hearth ?? 0) * 22;
      const heal = nightHeal * dt;
      if (Math.hypot(state.player.x, state.player.y) <= auraR && state.player.hp > 0) {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
      }
      for (const c of state.companions) {
        if (!c.fainted && Math.hypot(c.x, c.y) <= auraR) {
          c.hp = Math.min(c.maxHp, c.hp + heal);
        }
      }
    }
  }
};
