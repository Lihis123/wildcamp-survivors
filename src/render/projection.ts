import { getLocalPlayer } from '../engine/coop';
import type { GameState, Vec2 } from '../engine/types';

export const GROUND_TILT = 0.72;

export interface Camera {
  x: number;
  y: number;
  zoom: number;
  shakeX: number;
  shakeY: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export function createCamera(): Camera {
  return {
    x: 0,
    y: 70,
    zoom: 1,
    shakeX: 0,
    shakeY: 0
  };
}

export function computeTargetZoom(width: number, height: number): number {
  const minDim = Math.min(width, height);
  return Math.max(0.58, Math.min(1.12, minDim / 720));
}

export function updateCamera(
  cam: Camera,
  state: GameState,
  vp: Viewport,
  dt: number,
  allowShake = true
): void {
  const targetZoom = computeTargetZoom(vp.width, vp.height);
  cam.zoom += (targetZoom - cam.zoom) * Math.min(1, dt * 6);

  const focusPlayer = getLocalPlayer(state);
  let targetX = focusPlayer.x;
  let targetY = focusPlayer.y;

  if (state.phase === 'TITLE' || state.phase === 'MORNING_DRAFT') {
    targetX = 0;
    targetY = 30;
  } else {
    // Gently pull camera toward camp when trainer is close so camp stays framed
    const distCamp = Math.hypot(focusPlayer.x, focusPlayer.y);
    if (distCamp < 320) {
      const bias = 0.22 * (1 - distCamp / 320);
      targetX *= 1 - bias;
      targetY *= 1 - bias;
    }
  }

  const follow = 1 - Math.exp(-8 * dt);
  cam.x += (targetX - cam.x) * follow;
  cam.y += (targetY - cam.y) * follow;

  if (allowShake && state.shakeTimer > 0 && state.shakeIntensity > 0) {
    const s = state.shakeIntensity * (state.shakeTimer > 0.2 ? 1 : state.shakeTimer / 0.2);
    cam.shakeX = (Math.random() - 0.5) * 2 * s;
    cam.shakeY = (Math.random() - 0.5) * 2 * s;
  } else {
    cam.shakeX = 0;
    cam.shakeY = 0;
  }
}

export function worldToScreen(
  wx: number,
  wy: number,
  wz: number,
  cam: Camera,
  vp: Viewport
): Vec2 {
  const sx = (wx - cam.x) * cam.zoom + vp.width * 0.5 + cam.shakeX;
  const sy = (wy - cam.y) * GROUND_TILT * cam.zoom - wz * cam.zoom + vp.height * 0.5 + cam.shakeY;
  return { x: sx, y: sy };
}

export function screenToWorldGround(
  sx: number,
  sy: number,
  cam: Camera,
  vp: Viewport
): Vec2 {
  const wx = (sx - vp.width * 0.5 - cam.shakeX) / cam.zoom + cam.x;
  const wy = (sy - vp.height * 0.5 - cam.shakeY) / (cam.zoom * GROUND_TILT) + cam.y;
  return { x: wx, y: wy };
}
