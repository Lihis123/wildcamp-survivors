import { resolveCircleCollisions } from './collision';
import { addFloatingText, triggerSynergyBurst } from './combat';
import { enterDusk } from './phaseSystem';
import type { SimulationSystem } from './types';

export const playerSystem: SimulationSystem = {
  name: 'player',
  phases: ['DAY', 'DUSK', 'NIGHT', 'DAWN'],
  run(state, ctx) {
    const { input, dt, mods, enemyGrid } = ctx;

    if (state.player.invulnTimer > 0) {
      state.player.invulnTimer = Math.max(0, state.player.invulnTimer - dt);
    }
    if (state.player.hitFlash > 0) {
      state.player.hitFlash = Math.max(0, state.player.hitFlash - dt);
    }

    const mMag = Math.hypot(input.moveX, input.moveY);
    if (mMag > 0.01) {
      const scale = mMag > 1 ? 1 / mMag : 1;
      state.player.vx = input.moveX * scale * state.player.speed;
      state.player.vy = input.moveY * scale * state.player.speed;
      state.player.x += state.player.vx * dt;
      state.player.y += state.player.vy * dt;
      state.player.facing = Math.atan2(state.player.vy, state.player.vx);
      state.player.walkPhase += dt * 11;
      state.player.z = Math.abs(Math.sin(state.player.walkPhase)) * 4.5;
    } else {
      state.player.vx = 0;
      state.player.vy = 0;
      state.player.z = 0;
    }
    resolveCircleCollisions(state, state.player, state.player.radius, false);

    if (input.rallyWorldPos) {
      const rp = { x: input.rallyWorldPos.x, y: input.rallyWorldPos.y };
      const maxR = state.map.worldRadius - 42;
      const d = Math.hypot(rp.x, rp.y);
      if (d > maxR && d > 1e-4) {
        rp.x = (rp.x / d) * maxR;
        rp.y = (rp.y / d) * maxR;
      }
      state.rallyPoint = rp;
      state.effects.push({
        id: `fx-${state.nextEntityId++}`,
        kind: 'ring',
        x: rp.x,
        y: rp.y,
        z: 0,
        color: '#ffd166',
        radius: 52,
        life: 0.35,
        maxLife: 0.35
      });
    }

    if (input.recallPressed && state.rallyPoint !== null) {
      state.rallyPoint = null;
      state.effects.push({
        id: `fx-${state.nextEntityId++}`,
        kind: 'ring',
        x: state.player.x,
        y: state.player.y,
        z: 0,
        color: '#80d8ff',
        radius: 68,
        life: 0.35,
        maxLife: 0.35
      });
    }

    if (input.burstPressed) {
      triggerSynergyBurst(state, mods, enemyGrid);
    }

    if (input.startNightPressed && state.phase === 'DAY') {
      state.burstCharge = Math.min(state.burstMax, state.burstCharge + 15);
      addFloatingText(state, '+15% BURST', state.player.x, state.player.y, 60, '#fff08a', 1.1, 1.0, {
        priority: 'normal'
      });
      enterDusk(state);
    }
  }
};
