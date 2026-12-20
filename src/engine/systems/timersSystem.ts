import { releaseEffect, releaseFloatingText, releaseParticle } from '../pool';
import type { SimulationSystem } from './types';

export const timersSystem: SimulationSystem = {
  name: 'timers',
  run(state, ctx) {
    const dt = ctx.dt;
    if (state.shakeTimer > 0) {
      state.shakeTimer = Math.max(0, state.shakeTimer - dt);
      if (state.shakeTimer === 0) state.shakeIntensity = 0;
    }

    for (let i = state.effects.length - 1; i >= 0; i--) {
      const fx = state.effects[i];
      fx.life -= dt;
      if (fx.life <= 0) {
        state.effects.splice(i, 1);
        releaseEffect(fx);
      }
    }
    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = state.floatingTexts[i];
      ft.life -= dt;
      ft.z += dt * 32;
      if (ft.life <= 0) {
        state.floatingTexts.splice(i, 1);
        releaseFloatingText(ft);
      }
    }
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        state.particles.splice(i, 1);
        releaseParticle(pt);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      pt.vz -= 340 * dt;
      if (pt.z < 0) {
        pt.z = 0;
        pt.vz *= -0.3;
        pt.vx *= 0.7;
        pt.vy *= 0.7;
      }
    }
  }
};
