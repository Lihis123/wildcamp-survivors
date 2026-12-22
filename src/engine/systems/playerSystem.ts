import { getTrainerDef } from '../../content/index';
import {
  COOP_REVIVE_DURATION,
  COOP_REVIVE_RADIUS,
  getAlivePlayers,
  getAllPlayers,
  getConnectedPlayers,
  getPlayerCompanions,
  grantBurstToPlayers
} from '../coop';
import { emitGameEvent } from '../events';
import { computeStat } from '../modifiers';
import { acquireEffect } from '../pool';
import { getStatusMoveSpeedMultiplier, isActionPrevented, tickStatuses } from '../statuses';
import type { EnemyInstance, InputState } from '../types';
import { resolveCircleCollisions } from './collision';
import {
  DEFAULT_TRAINER_ATTACK,
  addFloatingText,
  executePlayerAutoAttack,
  spawnBurstParticles,
  triggerSynergyBurst
} from './combat';
import { toggleAllCompanionsGather } from './companionSystem';
import { enterDusk } from './phaseSystem';
import type { SimulationSystem } from './types';

const DASH_DURATION = 0.18;
const DASH_SPEED_MULT = 3.1;
const DASH_INVULN_DURATION = 0.24;
const DASH_BASE_COOLDOWN = 2.4;

const EMPTY_PLAYER_INPUT: InputState = {
  moveX: 0,
  moveY: 0,
  rallyWorldPos: null,
  recallPressed: false,
  burstPressed: false,
  dashPressed: false,
  gatherPressed: false,
  startNightPressed: false
};

export const playerSystem: SimulationSystem = {
  name: 'player',
  phases: ['DAY', 'DUSK', 'NIGHT', 'DAWN'],
  run(state, ctx) {
    const { dt, mods, enemyGrid } = ctx;
    const players = getAllPlayers(state);

    for (let pi = 0; pi < players.length; pi++) {
      const p = players[pi];
      const input: InputState =
        (p.id ? ctx.inputsByPlayer?.[p.id] : undefined) ??
        (p === state.player ? ctx.input : EMPTY_PLAYER_INPUT);

      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
      if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);
      if (p.dashTimer > 0) p.dashTimer = Math.max(0, p.dashTimer - dt);
      if ((p.attackCooldown ?? 0) > 0) p.attackCooldown = Math.max(0, (p.attackCooldown ?? 0) - dt);
      if ((p.attackAnim ?? 0) > 0) p.attackAnim = Math.max(0, (p.attackAnim ?? 0) - dt);

      // Co-op downed & teammate revive mechanic
      if (state.coopMode && (p.downed || p.hp <= 0)) {
        p.downed = true;
        p.hp = 0;
        p.vx = 0;
        p.vy = 0;
        p.z = 0;
        if (p.statuses.length > 0) p.statuses.length = 0;

        let helpers = 0;
        for (const other of getAlivePlayers(state)) {
          if (other === p) continue;
          if (Math.hypot(other.x - p.x, other.y - p.y) <= COOP_REVIVE_RADIUS) {
            helpers += 1;
          }
        }
        if (helpers > 0) {
          const speed = Math.min(2, helpers) / COOP_REVIVE_DURATION;
          p.reviveProgress = Math.min(1, (p.reviveProgress ?? 0) + dt * speed);
          if (p.reviveProgress >= 1) {
            p.downed = false;
            p.reviveProgress = 0;
            p.hp = Math.round(p.maxHp * 0.5);
            p.invulnTimer = 1.6;
            spawnBurstParticles(state, p.x, p.y, 18, '#8ff0a4', 12, 0.9);
            state.effects.push(
              acquireEffect({
                id: `fx-${state.nextEntityId++}`,
                kind: 'ring',
                x: p.x,
                y: p.y,
                z: 0,
                color: '#8ff0a4',
                radius: 68,
                life: 0.45,
                maxLife: 0.45
              })
            );
            addFloatingText(state, 'REVIVED!', p.x, p.y, p.height + 24, '#9effa8', 1.25, 1.3, {
              priority: 'high'
            });
          }
        } else if ((p.reviveProgress ?? 0) > 0) {
          p.reviveProgress = Math.max(0, (p.reviveProgress ?? 0) - dt * 0.35);
        }
        continue;
      }

      // Tick statuses on trainer (DoT bypasses invuln frames so it doesn't grant free i-frames)
      if (p.statuses.length > 0 && p.hp > 0) {
        tickStatuses(p, dt, (_st, stDef, tickDmg) => {
          const applied = Math.max(1, Math.round(tickDmg));
          p.hp = Math.max(0, p.hp - applied);
          p.hitFlash = 0.1;
          addFloatingText(state, `-${applied}`, p.x, p.y, p.height + 16, stDef.color, 0.85, 0.6, {
            priority: 'low',
            sourceKey: `pdot:${p.id ?? 'player'}:${stDef.id}`,
            amount: applied
          });
          if (state.coopMode && p.hp <= 0) {
            p.downed = true;
            p.reviveProgress = 0;
            p.statuses.length = 0;
            addFloatingText(state, 'DOWNED!', p.x, p.y, p.height + 28, '#ff6b6b', 1.3, 1.6, {
              priority: 'high'
            });
          }
        });
      }
      if (state.coopMode && p.downed) continue;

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
          if (state.coopMode) {
            p.focusTargetId = focused.id;
            if (p === state.player) state.focusTargetId = focused.id;
          } else {
            state.focusTargetId = focused.id;
          }
          state.effects.push(
            acquireEffect({
              id: `fx-${state.nextEntityId++}`,
              kind: 'ring',
              x: focused.x,
              y: focused.y,
              z: 0,
              color: p.color ?? '#ff5f6d',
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
          if (state.coopMode) {
            p.rallyPoint = rp;
            if (p === state.player) state.rallyPoint = rp;
          } else {
            state.rallyPoint = rp;
          }
          state.effects.push(
            acquireEffect({
              id: `fx-${state.nextEntityId++}`,
              kind: 'ring',
              x: rp.x,
              y: rp.y,
              z: 0,
              color: p.color ?? '#ffd166',
              radius: 52,
              life: 0.35,
              maxLife: 0.35
            })
          );
        }
      }

      if (input.gatherPressed && state.phase === 'DAY' && p.hp > 0 && !p.downed) {
        toggleAllCompanionsGather(state, p.id);
      }

      if (input.recallPressed) {
        const ownedComps = getPlayerCompanions(state, p.id);
        const anyGathering = ownedComps.some((c) => !c.fainted && Boolean(c.gathering));
        const hasTarget = state.coopMode
          ? Boolean(p.rallyPoint || p.focusTargetId || anyGathering)
          : state.rallyPoint !== null || state.focusTargetId !== null || anyGathering;
        if (hasTarget) {
          if (anyGathering) {
            for (const c of ownedComps) {
              c.gathering = false;
            }
          }
          if (state.coopMode) {
            p.rallyPoint = null;
            p.focusTargetId = null;
            if (p === state.player) {
              state.rallyPoint = null;
              state.focusTargetId = null;
            }
          } else {
            state.rallyPoint = null;
            state.focusTargetId = null;
          }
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
      }

      // Class-flavored Trainer auto-attack
      if (
        (state.phase === 'DAY' || state.phase === 'NIGHT') &&
        state.enemies.length > 0 &&
        p.hp > 0 &&
        !p.downed &&
        p.dashTimer <= 0 &&
        !isActionPrevented(p) &&
        (p.attackCooldown ?? 0) <= 0
      ) {
        const atk = getTrainerDef(p.trainerId ?? state.trainerId)?.autoAttack ?? DEFAULT_TRAINER_ATTACK;
        const effectiveRange = Math.max(
          80,
          computeStat(atk.range, 'range', mods, { element: atk.element, tags: ['trainer', atk.element] })
        );
        const focusId = state.coopMode ? p.focusTargetId : state.focusTargetId;
        const candidates = enemyGrid.queryRadius(p.x, p.y, effectiveRange + 40);
        let bestTarget: EnemyInstance | null = null;
        let bestDist = Infinity;
        for (const e of candidates) {
          if (e.hp <= 0) continue;
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if (d > effectiveRange + e.radius) continue;
          if (focusId && e.id === focusId) {
            bestTarget = e;
            break;
          }
          if (d < bestDist) {
            bestDist = d;
            bestTarget = e;
          }
        }
        if (bestTarget) {
          executePlayerAutoAttack(state, p, bestTarget, mods);
        }
      }

      if (input.burstPressed) {
        triggerSynergyBurst(state, mods, enemyGrid, p);
      }

      if (input.startNightPressed && state.phase === 'DAY') {
        if (state.coopMode && p.id) {
          if (!state.startNightVotes) state.startNightVotes = [];
          if (!state.startNightVotes.includes(p.id)) {
            state.startNightVotes.push(p.id);
          }
          const connected = getConnectedPlayers(state);
          const allVoted =
            connected.length > 0 && connected.every((pl) => pl.id && state.startNightVotes!.includes(pl.id));
          if (allVoted) {
            grantBurstToPlayers(state, 15);
            addFloatingText(state, '+15% BURST', state.camp.x, state.camp.y, 70, '#fff08a', 1.15, 1.0, {
              priority: 'normal'
            });
            enterDusk(state);
            break;
          }
        } else {
          state.burstCharge = Math.min(state.burstMax, state.burstCharge + 15);
          addFloatingText(state, '+15% BURST', p.x, p.y, 60, '#fff08a', 1.1, 1.0, {
            priority: 'normal'
          });
          enterDusk(state);
          break;
        }
      }
    }
  }
};
