import { getAlivePlayers } from './coop';
import { getElementMeta } from './elements';
import { createEnemyInstance } from './enemies';
import { acquireEffect, acquireProjectile } from './pool';
import type { SpatialHash } from './spatialHash';
import { applyStatus } from './statuses';
import type {
  AbilityEffect,
  ElementType,
  EnemyInstance,
  GameState,
  ProjectileLandZone,
  StageValue,
  StatusSpec,
  ZoneSpawnSpec
} from './types';

export const ABILITY_GRAVITY = 480;

export function resolveStageValue(val: StageValue | undefined, stage: 1 | 2 | 3, fallback = 0): number {
  if (val === undefined) return fallback;
  if (typeof val === 'number') return val;
  return val[stage - 1] ?? val[val.length - 1] ?? fallback;
}

export interface AbilityExecutionContext {
  casterId: string;
  speciesId: string;
  element: ElementType;
  stage: 1 | 2 | 3;
  x: number;
  y: number;
  z: number;
  baseDamage: number;
  target: EnemyInstance | null;
  enemyGrid?: SpatialHash<EnemyInstance>;
}

export interface AbilityRuntimeOps {
  dealDamageToEnemy: (
    state: GameState,
    enemy: EnemyInstance,
    rawDamage: number,
    attackerElement: ElementType,
    status?: StatusSpec,
    meta?: { sourceId?: string; sourceSpeciesId?: string }
  ) => void;
}

function activeStatusForStage(status: StatusSpec | undefined, stage: 1 | 2 | 3): StatusSpec | undefined {
  if (!status) return undefined;
  if (status.minStage && stage < status.minStage) return undefined;
  return status;
}

function computeZonePower(spec: Omit<ZoneSpawnSpec, 'radius'>, stage: 1 | 2 | 3, baseDamage: number): number {
  const flat = resolveStageValue(spec.powerFlat, stage, 0);
  const mult = resolveStageValue(spec.powerMult, stage, 0);
  const raw = flat + baseDamage * mult;
  const rounded = Math.round(raw);
  return spec.powerMin !== undefined ? Math.max(spec.powerMin, rounded) : rounded;
}

function spawnOrRefreshZone(
  state: GameState,
  spec: ZoneSpawnSpec,
  x: number,
  y: number,
  ctx: AbilityExecutionContext
): void {
  const radius = resolveStageValue(spec.radius, ctx.stage, 60);
  const duration = resolveStageValue(spec.duration, ctx.stage, 2.5);
  const tickInterval = spec.tickInterval ?? 0.5;
  const initialTick = spec.initialTick ?? tickInterval;
  const power = computeZonePower(spec, ctx.stage, ctx.baseDamage);
  const element = spec.elementOverride ?? ctx.element;
  const statusId = activeStatusForStage(spec.status, ctx.stage)?.id;
  const sourceKey = `${ctx.casterId}:${spec.kind}`;

  if (spec.uniquePerSource) {
    const existing = state.zones.find((z) => z.kind === spec.kind && z.sourceId === sourceKey);
    if (existing) {
      existing.x = x;
      existing.y = y;
      existing.radius = radius;
      existing.power = power;
      existing.life = duration;
      existing.maxLife = duration;
      existing.tickInterval = tickInterval;
      existing.statusId = statusId;
      existing.element = element;
      return;
    }
  }

  state.zones.push({
    id: `zone-${state.nextEntityId++}`,
    kind: spec.kind,
    owner: 'companion',
    sourceId: spec.uniquePerSource ? sourceKey : ctx.casterId,
    sourceSpeciesId: ctx.speciesId,
    element,
    x,
    y,
    radius,
    tickTimer: initialTick,
    tickInterval,
    life: duration,
    maxLife: duration,
    power,
    statusId
  });
}

function buildLandZone(
  spec: Omit<ZoneSpawnSpec, 'radius'> & { radiusMult: number },
  splashRadius: number,
  ctx: AbilityExecutionContext
): ProjectileLandZone {
  return {
    kind: spec.kind,
    radius: splashRadius * spec.radiusMult,
    tickInterval: spec.tickInterval ?? 0.5,
    initialTick: spec.initialTick ?? 0.35,
    duration: resolveStageValue(spec.duration, ctx.stage, 2.5),
    power: computeZonePower(spec, ctx.stage, ctx.baseDamage),
    statusId: activeStatusForStage(spec.status, ctx.stage)?.id,
    element: spec.elementOverride ?? ctx.element
  };
}

function getOrigin(origin: 'caster' | 'target' | undefined, ctx: AbilityExecutionContext): { x: number; y: number } {
  if (origin === 'target' && ctx.target) {
    return { x: ctx.target.x, y: ctx.target.y };
  }
  return { x: ctx.x, y: ctx.y };
}

export function executeEffects(
  state: GameState,
  effects: readonly AbilityEffect[],
  ctx: AbilityExecutionContext,
  ops: AbilityRuntimeOps
): void {
  const elMeta = getElementMeta(ctx.element);
  const dmgMeta = { sourceId: ctx.casterId, sourceSpeciesId: ctx.speciesId };

  for (let i = 0; i < effects.length; i++) {
    const eff = effects[i];

    switch (eff.type) {
      case 'projectile': {
        if (!ctx.target) break;
        const count = Math.max(1, Math.round(resolveStageValue(eff.count, ctx.stage, 1)));
        const spread = eff.spread ?? 0.18;
        const baseAngle = Math.atan2(ctx.target.y - ctx.y, ctx.target.x - ctx.x);
        const dmg = ctx.baseDamage * resolveStageValue(eff.damageMult, ctx.stage, 1);
        const radius = resolveStageValue(eff.radius, ctx.stage, 8);
        const pierce = Math.max(0, Math.round(resolveStageValue(eff.pierce, ctx.stage, 0)));
        const splashRadius = resolveStageValue(eff.splashRadius, ctx.stage, 0);
        const statusSpec = activeStatusForStage(eff.status, ctx.stage);
        const spawnZ = eff.spawnZ ?? 16;
        const color = eff.colorOverride ?? elMeta.color;

        for (let k = 0; k < count; k++) {
          const offset = (k - (count - 1) / 2) * spread;
          const a = baseAngle + offset;
          state.projectiles.push(
            acquireProjectile({
              id: `proj-${state.nextEntityId++}`,
              owner: 'companion',
              sourceId: ctx.casterId,
              sourceSpeciesId: ctx.speciesId,
              element: ctx.element,
              x: ctx.x,
              y: ctx.y,
              z: ctx.z + spawnZ,
              vx: Math.cos(a) * eff.speed,
              vy: Math.sin(a) * eff.speed,
              vz: 0,
              gravity: 0,
              radius,
              damage: dmg,
              pierce,
              hitIds: [],
              life: eff.life,
              maxLife: eff.life,
              splashRadius,
              statusSpec,
              onLandZone:
                eff.onLandZone && splashRadius > 0
                  ? buildLandZone(eff.onLandZone, splashRadius, ctx)
                  : undefined,
              color
            })
          );
        }
        break;
      }

      case 'lob': {
        if (!ctx.target) break;
        const count = Math.max(1, Math.round(resolveStageValue(eff.count, ctx.stage, 1)));
        const spread = eff.spread ?? 0.22;
        const dx = ctx.target.x - ctx.x;
        const dy = ctx.target.y - ctx.y;
        const dist = Math.hypot(dx, dy);
        const baseAngle = Math.atan2(dy, dx);
        const speed = dist / eff.flightTime;
        const dmg = ctx.baseDamage * resolveStageValue(eff.damageMult, ctx.stage, 1);
        const radius = resolveStageValue(eff.radius, ctx.stage, 10);
        const splashRadius = resolveStageValue(eff.splashRadius, ctx.stage, 60);
        const statusSpec = activeStatusForStage(eff.status, ctx.stage);
        const spawnZ = eff.spawnZ ?? 18;
        const vz = 0.5 * ABILITY_GRAVITY * eff.flightTime + (eff.vzAdjust ?? 0);
        const color = eff.colorOverride ?? elMeta.light;

        for (let k = 0; k < count; k++) {
          const offset = (k - (count - 1) / 2) * spread;
          const a = baseAngle + offset;
          state.projectiles.push(
            acquireProjectile({
              id: `proj-${state.nextEntityId++}`,
              owner: 'companion',
              sourceId: ctx.casterId,
              sourceSpeciesId: ctx.speciesId,
              element: ctx.element,
              x: ctx.x,
              y: ctx.y,
              z: ctx.z + spawnZ,
              vx: Math.cos(a) * speed,
              vy: Math.sin(a) * speed,
              vz,
              gravity: ABILITY_GRAVITY,
              radius,
              damage: dmg,
              pierce: 0,
              hitIds: [],
              life: eff.flightTime + 0.08,
              maxLife: eff.flightTime + 0.08,
              splashRadius,
              statusSpec,
              onLandZone: eff.onLandZone
                ? buildLandZone(eff.onLandZone, splashRadius, ctx)
                : undefined,
              color
            })
          );
        }
        break;
      }

      case 'strike': {
        if (!ctx.target) break;
        const dmg = ctx.baseDamage * resolveStageValue(eff.damageMult, ctx.stage, 1);
        const statusSpec = activeStatusForStage(eff.status, ctx.stage);
        const vfxRadius = resolveStageValue(eff.vfxRadius, ctx.stage, 40);
        const vfxLife = eff.vfxLife ?? 0.24;
        state.effects.push(
          acquireEffect({
            id: `fx-${state.nextEntityId++}`,
            kind: eff.vfxKind ?? 'slash',
            x: ctx.target.x,
            y: ctx.target.y,
            z: 14,
            targetX: ctx.x,
            targetY: ctx.y,
            color: eff.vfxColor ?? elMeta.light,
            radius: vfxRadius,
            life: vfxLife,
            maxLife: vfxLife
          })
        );
        ops.dealDamageToEnemy(state, ctx.target, dmg, ctx.element, statusSpec, dmgMeta);
        break;
      }

      case 'chain': {
        const mode = eff.mode ?? 'hop';
        const bounces = Math.max(1, Math.round(resolveStageValue(eff.bounces, ctx.stage, 3)));
        const baseDmg = ctx.baseDamage * resolveStageValue(eff.damageMult, ctx.stage, 1);
        const startZ = eff.startZ ?? 20;
        const vfxLife = eff.vfxLife ?? 0.2;
        const vfxColor = eff.vfxColor ?? elMeta.light;
        const vfxRadius = eff.vfxRadius ?? 10;
        const firstStatus = activeStatusForStage(eff.firstTargetStatus, ctx.stage);
        const allStatus = activeStatusForStage(eff.allTargetsStatus, ctx.stage);

        if (mode === 'fan_nearest') {
          const sorted = state.enemies
            .filter((e) => e.hp > 0)
            .sort(
              (a, b) =>
                Math.hypot(a.x - ctx.x, a.y - ctx.y) - Math.hypot(b.x - ctx.x, b.y - ctx.y)
            )
            .slice(0, bounces);
          for (let b = 0; b < sorted.length; b++) {
            const e = sorted[b];
            state.effects.push(
              acquireEffect({
                id: `fx-${state.nextEntityId++}`,
                kind: 'lightning',
                x: ctx.x,
                y: ctx.y,
                z: startZ,
                targetX: e.x,
                targetY: e.y,
                color: vfxColor,
                radius: vfxRadius,
                life: vfxLife,
                maxLife: vfxLife
              })
            );
            ops.dealDamageToEnemy(
              state,
              e,
              baseDmg,
              ctx.element,
              b === 0 ? (firstStatus ?? allStatus) : allStatus,
              dmgMeta
            );
          }
        } else {
          if (!ctx.target) break;
          const jumpRadius = eff.jumpRadius ?? 185;
          const falloff = eff.falloff ?? 0.8;
          const visited = new Set<string>();
          let currX = ctx.x;
          let currY = ctx.y;
          let currTarget: EnemyInstance | null = ctx.target;
          let currDmg = baseDmg;
          for (let b = 0; b < bounces && currTarget; b++) {
            visited.add(currTarget.id);
            state.effects.push(
              acquireEffect({
                id: `fx-${state.nextEntityId++}`,
                kind: 'lightning',
                x: currX,
                y: currY,
                z: startZ,
                targetX: currTarget.x,
                targetY: currTarget.y,
                color: vfxColor,
                radius: vfxRadius,
                life: vfxLife,
                maxLife: vfxLife
              })
            );
            ops.dealDamageToEnemy(
              state,
              currTarget,
              currDmg,
              ctx.element,
              b === 0 ? (firstStatus ?? allStatus) : allStatus,
              dmgMeta
            );
            currX = currTarget.x;
            currY = currTarget.y;
            currDmg *= falloff;
            let next: EnemyInstance | null = null;
            let bestD = jumpRadius;
            const candidates = ctx.enemyGrid
              ? ctx.enemyGrid.queryRadius(currX, currY, jumpRadius)
              : state.enemies;
            for (const e of candidates) {
              if (e.hp <= 0 || visited.has(e.id)) continue;
              const d = Math.hypot(e.x - currX, e.y - currY);
              if (d < bestD) {
                bestD = d;
                next = e;
              }
            }
            currTarget = next;
          }
        }
        break;
      }

      case 'nova': {
        const origin = getOrigin(eff.origin, ctx);
        const radius = resolveStageValue(eff.radius, ctx.stage, 100);
        const vfxRadius = resolveStageValue(eff.vfxRadius, ctx.stage, radius);
        const vfxLife = eff.vfxLife ?? (eff.vfxKind === 'burst' ? 0.65 : 0.35);
        state.effects.push(
          acquireEffect({
            id: `fx-${state.nextEntityId++}`,
            kind: eff.vfxKind ?? 'ring',
            x: origin.x,
            y: origin.y,
            z: eff.vfxKind === 'burst' ? ctx.z : 0,
            color: eff.vfxColor ?? elMeta.light,
            radius: vfxRadius,
            life: vfxLife,
            maxLife: vfxLife
          })
        );

        const dmgMult = resolveStageValue(eff.damageMult, ctx.stage, 1);
        const knockback = resolveStageValue(eff.knockback, ctx.stage, 0);
        const statusSpec = activeStatusForStage(eff.status, ctx.stage);
        if (radius > 0 && (dmgMult > 0 || knockback > 0 || statusSpec)) {
          const dmg = ctx.baseDamage * dmgMult;
          const candidates = ctx.enemyGrid
            ? ctx.enemyGrid.queryRadius(origin.x, origin.y, radius)
            : state.enemies;
          for (const e of candidates) {
            if (e.hp <= 0) continue;
            const d = Math.hypot(e.x - origin.x, e.y - origin.y);
            if (d <= radius + (eff.vfxKind === 'burst' ? 0 : e.radius)) {
              if (dmgMult > 0) {
                ops.dealDamageToEnemy(state, e, dmg, ctx.element, statusSpec, dmgMeta);
              } else if (statusSpec) {
                applyStatus(e, statusSpec.id, {
                  duration: statusSpec.duration,
                  potency: statusSpec.potencyFlat ?? 0,
                  sourceId: ctx.casterId,
                  sourceSpeciesId: ctx.speciesId
                });
              }
              if (knockback > 0 && d > 1) {
                e.x += ((e.x - origin.x) / d) * knockback;
                e.y += ((e.y - origin.y) / d) * knockback;
              }
            }
          }
        }
        break;
      }

      case 'zone': {
        const origin = getOrigin(eff.origin, ctx);
        spawnOrRefreshZone(state, eff.zone, origin.x, origin.y, ctx);
        break;
      }

      case 'heal': {
        const pFlat = resolveStageValue(eff.playerFlat, ctx.stage, 0);
        const pPct = resolveStageValue(eff.playerPct, ctx.stage, 0);
        if (pFlat > 0 || pPct > 0) {
          for (const p of getAlivePlayers(state)) {
            p.hp = Math.min(p.maxHp, p.hp + pFlat + Math.round(p.maxHp * pPct));
          }
        }
        const aFlat = resolveStageValue(eff.allyFlat, ctx.stage, 0);
        const aPct = resolveStageValue(eff.allyPct, ctx.stage, 0);
        if (aFlat > 0 || aPct > 0) {
          for (const ally of state.companions) {
            if (ally.fainted) continue;
            ally.hp = Math.min(
              ally.maxHp,
              ally.hp + aFlat + Math.round(ally.maxHp * aPct)
            );
          }
        }
        break;
      }

      case 'shield': {
        const flat = resolveStageValue(eff.campFlat, ctx.stage, 0);
        const cap = state.camp.maxHp * (eff.maxPctOfCampMaxHp ?? 0.5);
        state.camp.shield = Math.min(cap, state.camp.shield + flat);
        break;
      }

      case 'knockback': {
        const origin = getOrigin(eff.origin, ctx);
        const radius = resolveStageValue(eff.radius, ctx.stage, 120);
        const force = resolveStageValue(eff.force, ctx.stage, 40);
        const candidates = ctx.enemyGrid
          ? ctx.enemyGrid.queryRadius(origin.x, origin.y, radius)
          : state.enemies;
        for (const e of candidates) {
          if (e.hp <= 0) continue;
          const d = Math.hypot(e.x - origin.x, e.y - origin.y);
          if (d <= radius + e.radius && d > 1) {
            e.x += ((e.x - origin.x) / d) * force;
            e.y += ((e.y - origin.y) / d) * force;
          }
        }
        break;
      }

      case 'applyStatus': {
        const statusSpec = activeStatusForStage(eff.status, ctx.stage);
        if (!statusSpec) break;
        const potency =
          statusSpec.potencyFlat !== undefined
            ? statusSpec.potencyFlat
            : statusSpec.potencyMult !== undefined
              ? Math.max(1, Math.round(ctx.baseDamage * statusSpec.potencyMult))
              : 0;
        if (eff.radius !== undefined) {
          const origin = getOrigin(eff.origin, ctx);
          const radius = resolveStageValue(eff.radius, ctx.stage, 100);
          const candidates = ctx.enemyGrid
            ? ctx.enemyGrid.queryRadius(origin.x, origin.y, radius)
            : state.enemies;
          for (const e of candidates) {
            if (e.hp <= 0) continue;
            if (Math.hypot(e.x - origin.x, e.y - origin.y) <= radius + e.radius) {
              applyStatus(e, statusSpec.id, {
                duration: statusSpec.duration,
                potency,
                sourceId: ctx.casterId,
                sourceSpeciesId: ctx.speciesId
              });
            }
          }
        } else if (ctx.target && ctx.target.hp > 0) {
          applyStatus(ctx.target, statusSpec.id, {
            duration: statusSpec.duration,
            potency,
            sourceId: ctx.casterId,
            sourceSpeciesId: ctx.speciesId
          });
        }
        break;
      }

      case 'summon': {
        if (eff.kind === 'turret_zone') {
          const radius = resolveStageValue(eff.radius, ctx.stage, 90);
          const duration = resolveStageValue(eff.duration, ctx.stage, 4.0);
          const powerMult = resolveStageValue(eff.powerMult, ctx.stage, 0.3);
          state.zones.push({
            id: `zone-${state.nextEntityId++}`,
            kind: 'shock',
            owner: 'companion',
            sourceId: ctx.casterId,
            sourceSpeciesId: ctx.speciesId,
            element: ctx.element,
            x: ctx.x,
            y: ctx.y,
            radius,
            tickTimer: 0.35,
            tickInterval: 0.5,
            life: duration,
            maxLife: duration,
            power: Math.max(1, Math.round(ctx.baseDamage * powerMult))
          });
        } else if (eff.kind === 'enemy' && eff.id) {
          const count = Math.max(1, Math.round(resolveStageValue(eff.count, ctx.stage, 1)));
          for (let k = 0; k < count; k++) {
            const a = (k / count) * Math.PI * 2;
            state.enemies.push(
              createEnemyInstance(
                `en-${state.nextEntityId++}`,
                eff.id,
                ctx.element,
                state.day,
                ctx.x + Math.cos(a) * 32,
                ctx.y + Math.sin(a) * 32
              )
            );
          }
        }
        break;
      }
    }
  }
}
