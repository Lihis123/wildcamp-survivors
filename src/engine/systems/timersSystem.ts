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
      state.effects[i].life -= dt;
      if (state.effects[i].life <= 0) state.effects.splice(i, 1);
    }
    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = state.floatingTexts[i];
      ft.life -= dt;
      ft.z += dt * 32;
      if (ft.life <= 0) state.floatingTexts.splice(i, 1);
    }
  }
};
