import { emitGameEvent } from '../events';
import { computeStat } from '../modifiers';
import { acquireEffect } from '../pool';
import { getStatusMoveSpeedMultiplier, tickStatuses } from '../statuses';
import type { EnemyInstance } from '../types';
import { resolveCircleCollisions } from './collision';
import { addFloatingText, spawnBurstParticles, triggerSynergyBurst } from './combat';
import { enterDusk } from './phaseSystem';
import type { SimulationSystem } from './types';

const DASH_DURATION = 0.18;
const DASH_SPEED_MULT = 3.1;
const DASH_INVULN_DURATION = 0.24;
const DASH_BASE_COOLDOWN = 2.4;

export const playerSystem: SimulationSystem = {
  name: 'player',
  phases: ['DAY', 'DUSK', 'NIGHT', 'DAWN'],
  run(state, ctx) {
    const { input, dt, mods, enemyGrid } = ctx;
    const p = state.player;

    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
    if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    if (p.dashTimer > 0) p.dashTimer = Math.max(0, p.dashTimer - dt);

    // Tick statuses on trainer (DoT bypasses invuln frames so it doesn't grant free i-frames)
    if (p.statuses.length > 0 && p.hp > 0) {
      tickStatuses(p, dt, (_st, stDef, tickDmg) => {
        const applied = Math.max(1, Math.round(tickDmg));
        p.hp = Math.max(0, p.hp - applied);
        p.hitFlash = 0.1;
        addFloatingText(state, `-${applied}`, p.x, p.y, p.height + 16, stDef.color, 0.85, 0.6, {
          priority: 'low',
          sourceKey: `pdot:${stDef.id}`,
          amount: applied
        });
      });
    }
    const slowMult = getStatusMoveSpeedMultiplier(p);

    const mMag = Math.hypot(input.moveX, input.moveY);

    // Trainer Dash (brief invulnerability + high-speed burst)
    if (input.dashPressed && p.dashCooldown <= 0 && p.dashTimer <= 0 && p.hp > 0) {
      let dirX = Math.cos(p.facing);
      let dirY = Math.sin(p.facing);
      if (mMag > 0.01) {
        dirX = input.moveX / mMag;
        dirY = input.moveY / mMag;
      }
      p.dashDirX = dirX;
      p.dashDirY = dirY;
      p.dashTimer = DASH_DURATION;
      p.dashMaxCooldown = Math.max(0.6, computeStat(DASH_BASE_COOLDOWN, 'dashCooldown', mods));
      p.dashCooldown = p.dashMaxCooldown;
      p.invulnTimer = Math.max(p.invulnTimer, DASH_INVULN_DURATION);
      p.facing = Math.atan2(dirY, dirX);
      spawnBurstParticles(state, p.x, p.y, 12, '#8fd2ff', 6, 0.75);
      state.effects.push(
        acquireEffect({
          id: `fx-${state.nextEntityId++}`,
          kind: 'ring',
          x: p.x,
          y: p.y,
          z: 0,
          color: '#8fd2ff',
          radius: 38,
          life: 0.25,
          maxLife: 0.25
        })
      );
      emitGameEvent(state, 'onDash', { x: p.x, y: p.y, dirX, dirY });
    }

    if (p.dashTimer > 0) {
      const dashSpeed = p.speed * DASH_SPEED_MULT;
      p.vx = p.dashDirX * dashSpeed;
      p.vy = p.dashDirY * dashSpeed;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = 8;
    } else if (mMag > 0.01) {
      const scale = mMag > 1 ? 1 / mMag : 1;
      p.vx = input.moveX * scale * p.speed * slowMult;
      p.vy = input.moveY * scale * p.speed * slowMult;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.facing = Math.atan2(p.vy, p.vx);
      p.walkPhase += dt * 11;
      p.z = Math.abs(Math.sin(p.walkPhase)) * 4.5;
    } else {
      p.vx = 0;
      p.vy = 0;
      p.z = 0;
    }
    resolveCircleCollisions(state, p, p.radius, false);

    // Click-to-Focus enemy during NIGHT, otherwise drop Rally Beacon
    if (input.rallyWorldPos) {
      const rp = { x: input.rallyWorldPos.x, y: input.rallyWorldPos.y };
      let focused: EnemyInstance | null = null;
      if (state.phase === 'NIGHT') {
        const candidates = enemyGrid.queryRadius(rp.x, rp.y, 44);
        let bestD = Infinity;
        for (const e of candidates) {
          if (e.hp <= 0) continue;
          const d = Math.hypot(e.x - rp.x, e.y - rp.y);
          const pickRadius = Math.max(36, e.radius + 22);
          if (d <= pickRadius && d < bestD) {
            bestD = d;
            focused = e;
          }
        }
      }

      if (focused) {
        state.focusTargetId = focused.id;
        state.effects.push(
          acquireEffect({
            id: `fx-${state.nextEntityId++}`,
            kind: 'ring',
            x: focused.x,
            y: focused.y,
            z: 0,
            color: '#ff5f6d',
            radius: focused.radius + 20,
            life: 0.35,
            maxLife: 0.35
          })
        );
        addFloatingText(
          state,
          'FOCUS!',
          focused.x,
          focused.y,
          focused.height + 24,
          '#ff8a96',
          1.0,
          0.75,
          { priority: 'normal' }
        );
      } else {
        const maxR = state.map.worldRadius - 42;
        const d = Math.hypot(rp.x, rp.y);
        if (d > maxR && d > 1e-4) {
          rp.x = (rp.x / d) * maxR;
          rp.y = (rp.y / d) * maxR;
        }
        state.rallyPoint = rp;
        state.effects.push(
          acquireEffect({
            id: `fx-${state.nextEntityId++}`,
            kind: 'ring',
            x: rp.x,
            y: rp.y,
            z: 0,
            color: '#ffd166',
            radius: 52,
            life: 0.35,
            maxLife: 0.35
          })
        );
      }
    }

    if (input.recallPressed && (state.rallyPoint !== null || state.focusTargetId !== null)) {
      state.rallyPoint = null;
      state.focusTargetId = null;
      state.effects.push(
        acquireEffect({
          id: `fx-${state.nextEntityId++}`,
          kind: 'ring',
          x: p.x,
          y: p.y,
          z: 0,
          color: '#80d8ff',
          radius: 68,
          life: 0.35,
          maxLife: 0.35
        })
      );
    }

    if (input.burstPressed) {
      triggerSynergyBurst(state, mods, enemyGrid);
    }

    if (input.startNightPressed && state.phase === 'DAY') {
      state.burstCharge = Math.min(state.burstMax, state.burstCharge + 15);
      addFloatingText(state, '+15% BURST', p.x, p.y, 60, '#fff08a', 1.1, 1.0, {
        priority: 'normal'
      });
      enterDusk(state);
    }
  }
};
