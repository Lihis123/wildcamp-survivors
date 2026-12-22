import type { SpriteAnimState } from '../content/index';
import type { CompanionInstance, EnemyInstance, PlayerState } from '../engine/types';

export interface UnitAnimPose {
  state: SpriteAnimState;
  animTime: number;
  animProgress?: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  offsetX: number;
  offsetY: number;
}

const TWO_PI = Math.PI * 2;
const PLAYER_DASH_DURATION = 0.18;
const PLAYER_ATTACK_ANIM_MAX = 0.18;
const PLAYER_HIT_FLASH_MAX = 0.22;
const COMPANION_ATTACK_ANIM_MAX = 0.22;
const COMPANION_HIT_FLASH_MAX = 0.16;
const ENEMY_CHARGE_WINDUP_FALLBACK = 0.55;
const ENEMY_HIT_FLASH_MAX = 0.14;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/**
 * Deterministic phase offset in `[0, 2π)` derived from an entity id
 * so crowds of enemies/companions do not breathe or sway in unison.
 */
export function hashEntityPhase(id: string | undefined): number {
  if (!id) return 0;
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 10000) * (TWO_PI / 10000);
}

export function computePlayerAnimPose(
  player: PlayerState,
  time: number,
  flip: 1 | -1,
  reducedMotion = false
): UnitAnimPose {
  if (player.downed) {
    return {
      state: 'idle',
      animTime: time,
      scaleX: 1.04,
      scaleY: 0.94,
      rotation: reducedMotion ? 0 : flip * 0.14,
      offsetX: 0,
      offsetY: 0
    };
  }

  let state: SpriteAnimState = 'idle';
  let animTime = time;
  let animProgress: number | undefined;
  let scaleX = 1;
  let scaleY = 1;
  let rotation = 0;
  let offsetX = 0;
  const offsetY = 0;

  const phase = hashEntityPhase(player.id);
  const speed = Math.hypot(player.vx, player.vy);
  const attackAnim = player.attackAnim ?? 0;

  if (player.dashTimer > 0) {
    state = 'dash';
    animProgress = clamp01(1 - player.dashTimer / PLAYER_DASH_DURATION);
    animTime = animProgress * PLAYER_DASH_DURATION;
    if (reducedMotion) {
      scaleX = 1.06;
      scaleY = 0.95;
    } else {
      scaleX = 1.18;
      scaleY = 0.86;
      rotation = flip * 0.16;
    }
  } else if (attackAnim > 0 && speed <= 8) {
    state = 'attack';
    const prog = clamp01(1 - attackAnim / PLAYER_ATTACK_ANIM_MAX);
    animProgress = prog;
    animTime = prog * PLAYER_ATTACK_ANIM_MAX;
    const snap = Math.sin(prog * Math.PI);
    if (reducedMotion) {
      scaleX = 1 + 0.05 * snap;
    } else {
      scaleX = 1 + 0.12 * snap;
      scaleY = 1 - 0.06 * snap;
      offsetX = flip * 3.5 * snap;
    }
  } else if (speed > 8) {
    state = 'walk';
    animTime = player.walkPhase / 11;
    if (!reducedMotion) {
      const hop = Math.abs(Math.sin(player.walkPhase));
      const stretch = (hop - 0.5) * 0.08;
      scaleX = 1 - stretch;
      scaleY = 1 + stretch;
      rotation = Math.sin(player.walkPhase) * 0.085;
      if (attackAnim > 0) {
        const prog = clamp01(1 - attackAnim / PLAYER_ATTACK_ANIM_MAX);
        const snap = Math.sin(prog * Math.PI);
        scaleX *= 1 + 0.08 * snap;
        offsetX = flip * 2.5 * snap;
      }
    }
  } else {
    state = 'idle';
    animTime = time + phase;
    if (!reducedMotion) {
      const breath = Math.sin(time * 3.4 + phase);
      scaleX = 1 + breath * 0.025;
      scaleY = 1 - breath * 0.025;
    }
  }

  if (player.hitFlash > 0 && !reducedMotion) {
    const hitT = clamp01(player.hitFlash / PLAYER_HIT_FLASH_MAX);
    rotation -= flip * 0.14 * hitT;
    scaleX *= 1 + 0.12 * hitT;
    scaleY *= 1 - 0.1 * hitT;
  }

  const pose: UnitAnimPose = {
    state,
    animTime,
    scaleX,
    scaleY,
    rotation,
    offsetX,
    offsetY
  };
  if (animProgress !== undefined) {
    pose.animProgress = animProgress;
  }
  return pose;
}

export function computeCompanionAnimPose(
  comp: CompanionInstance,
  time: number,
  flip: 1 | -1,
  reducedMotion = false
): UnitAnimPose {
  if (comp.fainted) {
    return {
      state: 'idle',
      animTime: time,
      scaleX: 1.05,
      scaleY: 0.93,
      rotation: reducedMotion ? 0 : flip * 0.15,
      offsetX: 0,
      offsetY: 0
    };
  }

  let state: SpriteAnimState = 'idle';
  let animTime = time;
  let animProgress: number | undefined;
  let scaleX = 1;
  let scaleY = 1;
  let rotation = 0;
  let offsetX = 0;
  const offsetY = 0;

  const phase = hashEntityPhase(comp.id);
  const speed = Math.hypot(comp.vx, comp.vy);

  if (comp.attackAnim > 0) {
    state = 'attack';
    const prog = clamp01(1 - comp.attackAnim / COMPANION_ATTACK_ANIM_MAX);
    animProgress = prog;
    animTime = prog * COMPANION_ATTACK_ANIM_MAX;
    const snap = Math.sin(prog * Math.PI);
    if (reducedMotion) {
      scaleX = 1 + 0.06 * snap;
      scaleY = 1 + 0.06 * snap;
    } else {
      scaleX = 1 + 0.16 * snap;
      scaleY = 1 + 0.1 * snap;
      rotation = flip * 0.16 * snap;
      offsetX = flip * 5.5 * snap;
    }
  } else if (speed > 8) {
    state = 'walk';
    animTime = comp.walkPhase / 11;
    if (!reducedMotion) {
      const hop = Math.abs(Math.sin(comp.walkPhase));
      const stretch = (hop - 0.5) * 0.09;
      scaleX = 1 - stretch;
      scaleY = 1 + stretch;
      rotation = Math.sin(comp.walkPhase) * 0.095;
    }
  } else {
    state = 'idle';
    animTime = time + phase;
    if (!reducedMotion) {
      const breath = Math.sin(time * 3.8 + phase);
      scaleX = 1 + breath * 0.03;
      scaleY = 1 - breath * 0.03;
    }
  }

  if (comp.hitFlash > 0 && !reducedMotion) {
    const hitT = clamp01(comp.hitFlash / COMPANION_HIT_FLASH_MAX);
    rotation -= flip * 0.13 * hitT;
    scaleX *= 1 + 0.1 * hitT;
    scaleY *= 1 - 0.08 * hitT;
  }

  const pose: UnitAnimPose = {
    state,
    animTime,
    scaleX,
    scaleY,
    rotation,
    offsetX,
    offsetY
  };
  if (animProgress !== undefined) {
    pose.animProgress = animProgress;
  }
  return pose;
}

export function computeEnemyAnimPose(
  e: EnemyInstance,
  time: number,
  flip: 1 | -1,
  reducedMotion = false
): UnitAnimPose {
  let state: SpriteAnimState = 'idle';
  let animTime = time;
  let animProgress: number | undefined;
  let scaleX = 1;
  let scaleY = 1;
  let rotation = 0;
  const offsetX = 0;
  const offsetY = 0;

  const phase = hashEntityPhase(e.id);
  const speed = Math.hypot(e.vx, e.vy);

  if (e.attackWindupTimer > 0 || e.chargeWindup > 0) {
    state = 'attack';
    const hasAttackDur = e.attackWindupTimer > 0 && e.attackWindupDuration > 0;
    const duration = hasAttackDur ? e.attackWindupDuration : ENEMY_CHARGE_WINDUP_FALLBACK;
    const prog = hasAttackDur
      ? clamp01(1 - e.attackWindupTimer / e.attackWindupDuration)
      : clamp01(1 - e.chargeWindup / ENEMY_CHARGE_WINDUP_FALLBACK);
    animProgress = prog;
    animTime = prog * duration;
    if (reducedMotion) {
      scaleX = 1 + 0.05 * prog;
      scaleY = 1 - 0.05 * prog;
    } else {
      const coil = 0.35 + 0.65 * prog;
      scaleX = 1 + 0.14 * coil;
      scaleY = 1 - 0.14 * coil;
      rotation = -flip * 0.11 * coil + Math.sin(time * 42 + phase) * 0.035 * prog;
    }
  } else if (e.chargeDir !== null && e.chargeWindup <= 0) {
    state = 'dash';
    animTime = e.walkPhase / 16;
    if (reducedMotion) {
      scaleX = 1.06;
      scaleY = 0.95;
    } else {
      scaleX = 1.18;
      scaleY = 0.86;
      rotation = flip * 0.18;
    }
  } else if (speed > 8) {
    state = 'walk';
    animTime = e.walkPhase / (e.isBoss ? 6 : 10);
    if (!reducedMotion) {
      const tiltAmp = e.isBoss ? 0.055 : 0.09;
      const stretchAmp = e.isBoss ? 0.06 : 0.09;
      const hop = Math.abs(Math.sin(e.walkPhase));
      const stretch = (hop - 0.5) * stretchAmp;
      scaleX = 1 - stretch;
      scaleY = 1 + stretch;
      rotation = Math.sin(e.walkPhase) * tiltAmp;
    }
  } else {
    state = 'idle';
    animTime = time + phase;
    if (!reducedMotion) {
      const breath = Math.sin(time * (e.isBoss ? 2.4 : 3.6) + phase);
      scaleX = 1 + breath * 0.025;
      scaleY = 1 - breath * 0.025;
    }
  }

  if (e.hitFlash > 0 && !reducedMotion) {
    const hitT = clamp01(e.hitFlash / ENEMY_HIT_FLASH_MAX);
    const bossDamp = e.isBoss ? 0.45 : 1;
    rotation -= flip * 0.14 * hitT * bossDamp;
    scaleX *= 1 + 0.12 * hitT * bossDamp;
    scaleY *= 1 - 0.1 * hitT * bossDamp;
  }

  const pose: UnitAnimPose = {
    state,
    animTime,
    scaleX,
    scaleY,
    rotation,
    offsetX,
    offsetY
  };
  if (animProgress !== undefined) {
    pose.animProgress = animProgress;
  }
  return pose;
}
