import type { GameState, Vec2 } from '../types';

export function resolveCircleCollisions(
  state: GameState,
  pos: { x: number; y: number },
  radius: number,
  ignorePonds = false
): void {
  const maxR = state.map.worldRadius - radius - 14;
  const distC = Math.hypot(pos.x, pos.y);
  if (distC > maxR && distC > 1e-4) {
    pos.x = (pos.x / distC) * maxR;
    pos.y = (pos.y / distC) * maxR;
  }

  for (const s of state.camp.structures) {
    if (!s.solid) continue;
    const dx = pos.x - s.x;
    const dy = pos.y - s.y;
    const dist = Math.hypot(dx, dy);
    const minDist = radius + s.radius;
    if (dist < minDist) {
      if (dist > 1e-4) {
        pos.x = s.x + (dx / dist) * minDist;
        pos.y = s.y + (dy / dist) * minDist;
      } else {
        pos.y = s.y + minDist;
      }
    }
  }

  for (const obs of state.map.obstacles) {
    if (ignorePonds && obs.kind === 'pond') continue;
    const dx = pos.x - obs.x;
    const dy = pos.y - obs.y;
    const dist = Math.hypot(dx, dy);
    const minDist = radius + obs.radius;
    if (dist < minDist) {
      if (dist > 1e-4) {
        pos.x = obs.x + (dx / dist) * minDist;
        pos.y = obs.y + (dy / dist) * minDist;
      } else {
        pos.x = obs.x + minDist;
      }
    }
  }
}

export function applyObstacleAvoidance(
  state: GameState,
  entity: { x: number; y: number; radius: number },
  moveX: number,
  moveY: number,
  ignorePonds: boolean,
  clearance = 18
): Vec2 {
  let steerX = moveX;
  let steerY = moveY;

  const avoidCircle = (oxPos: number, oyPos: number, oRadius: number): void => {
    const ox = oxPos - entity.x;
    const oy = oyPos - entity.y;
    const oDist = Math.hypot(ox, oy);
    const avoidDist = entity.radius + oRadius + clearance;
    if (oDist >= avoidDist || oDist <= 1e-3) return;
    if (ox * moveX + oy * moveY <= 0) return;

    const weight = Math.min(1, (avoidDist - oDist) / clearance);
    const cross = moveX * oy - moveY * ox;
    const perpX = cross >= 0 ? moveY : -moveY;
    const perpY = cross >= 0 ? -moveX : moveX;
    steerX += perpX * weight * 1.4;
    steerY += perpY * weight * 1.4;
  };

  for (const s of state.camp.structures) {
    if (!s.solid) continue;
    avoidCircle(s.x, s.y, s.radius);
  }
  for (const obs of state.map.obstacles) {
    if (ignorePonds && obs.kind === 'pond') continue;
    avoidCircle(obs.x, obs.y, obs.radius);
  }

  return { x: steerX, y: steerY };
}
