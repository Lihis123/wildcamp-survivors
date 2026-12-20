import { getStatusDef, type StatusDef } from '../content/index';
import type { StatusId, StatusInstance } from './types';

export interface StatusTarget {
  statuses: StatusInstance[];
  isBoss?: boolean;
}

export interface ApplyStatusOptions {
  duration?: number;
  potency?: number;
  sourceId?: string;
  sourceSpeciesId?: string;
}

export function applyStatus(
  target: StatusTarget,
  statusId: StatusId,
  options?: ApplyStatusOptions
): StatusInstance | null {
  const def = getStatusDef(statusId);
  if (!def) return null;

  const baseDuration = options?.duration ?? def.defaultDuration;
  const durationScale = target.isBoss && def.bossDurationMult !== undefined ? def.bossDurationMult : 1;
  const duration = Math.max(0.05, baseDuration * durationScale);
  const potency = options?.potency ?? 0;

  const existing = target.statuses.find((s) => s.id === statusId);
  if (existing) {
    switch (def.stackRule) {
      case 'ignore_if_active':
        return existing;
      case 'refresh':
        existing.remaining = Math.max(existing.remaining, duration);
        existing.duration = Math.max(existing.duration, duration);
        if (options?.sourceId) existing.sourceId = options.sourceId;
        if (options?.sourceSpeciesId) existing.sourceSpeciesId = options.sourceSpeciesId;
        return existing;
      case 'max_potency_refresh':
        existing.remaining = Math.max(existing.remaining, duration);
        existing.duration = Math.max(existing.duration, duration);
        if (potency >= existing.potency) {
          existing.potency = potency;
          if (options?.sourceId) existing.sourceId = options.sourceId;
          if (options?.sourceSpeciesId) existing.sourceSpeciesId = options.sourceSpeciesId;
        }
        return existing;
      case 'stack_intensity': {
        const cap = def.maxStacks ?? 1;
        existing.stacks = Math.min(cap, existing.stacks + 1);
        existing.remaining = Math.max(existing.remaining, duration);
        existing.duration = Math.max(existing.duration, duration);
        existing.potency = Math.max(existing.potency, potency);
        if (options?.sourceId) existing.sourceId = options.sourceId;
        if (options?.sourceSpeciesId) existing.sourceSpeciesId = options.sourceSpeciesId;
        return existing;
      }
    }
  }

  const inst: StatusInstance = {
    id: statusId,
    remaining: duration,
    duration,
    potency,
    stacks: 1,
    tickTimer: def.tickInterval ?? 0,
    sourceId: options?.sourceId,
    sourceSpeciesId: options?.sourceSpeciesId
  };
  target.statuses.push(inst);
  return inst;
}

export function tickStatuses(
  target: StatusTarget,
  dt: number,
  onTick: (status: StatusInstance, def: StatusDef, tickDamage: number) => void
): void {
  for (let i = target.statuses.length - 1; i >= 0; i--) {
    const s = target.statuses[i];
    const def = getStatusDef(s.id);
    if (!def) {
      target.statuses.splice(i, 1);
      continue;
    }

    s.remaining -= dt;
    if (def.tickInterval && def.tickInterval > 0) {
      s.tickTimer -= dt;
      while (s.tickTimer <= 0 && s.remaining > -dt) {
        s.tickTimer += def.tickInterval;
        const tickDamage =
          s.potency > 0
            ? s.potency * s.stacks * def.tickInterval
            : (def.dotDamageScale ?? 0) * s.stacks * def.tickInterval;
        if (tickDamage > 0) {
          onTick(s, def, tickDamage);
        }
      }
    }

    if (s.remaining <= 0) {
      target.statuses.splice(i, 1);
    }
  }
}

export function hasStatus(target: StatusTarget, statusId: StatusId): boolean {
  for (let i = 0; i < target.statuses.length; i++) {
    if (target.statuses[i].id === statusId) return true;
  }
  return false;
}

export function cleanseStatuses(target: StatusTarget, maxCount = 99): number {
  let removed = 0;
  while (removed < maxCount && target.statuses.length > 0) {
    target.statuses.pop();
    removed += 1;
  }
  return removed;
}

export function isActionPrevented(target: StatusTarget): boolean {
  for (let i = 0; i < target.statuses.length; i++) {
    const def = getStatusDef(target.statuses[i].id);
    if (def?.preventsAction) return true;
  }
  return false;
}

export function getStatusMoveSpeedMultiplier(target: StatusTarget): number {
  let mult = 1;
  for (let i = 0; i < target.statuses.length; i++) {
    const def = getStatusDef(target.statuses[i].id);
    if (def?.moveSpeedMult !== undefined) {
      mult *= def.moveSpeedMult;
    }
  }
  return mult;
}

export interface StatusRenderHint {
  tintColor: string | null;
  eyeColor: string | null;
}

export function getStatusRenderHint(target: StatusTarget): StatusRenderHint {
  let tintColor: string | null = null;
  let bestPriority = -Infinity;
  let eyeColor: string | null = null;

  for (let i = 0; i < target.statuses.length; i++) {
    const def = getStatusDef(target.statuses[i].id);
    if (!def) continue;
    if (def.tintColor) {
      const prio = def.tintPriority ?? 0;
      if (prio > bestPriority) {
        bestPriority = prio;
        tintColor = def.tintColor;
      }
    }
    if (def.eyeColor && !eyeColor) {
      eyeColor = def.eyeColor;
    }
  }

  return { tintColor, eyeColor };
}
