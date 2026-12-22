import { executeEffects, type AbilityRuntimeOps } from '../abilities';
import { getTrainerDef, type TrainerAttackDef } from '../../content/index';
import { damageCamp } from '../camp';
import { computeCompanionStats, getSpeciesById } from '../companions';
import { getAlivePlayers, getPlayerCompanions, syncPrimaryPlayerBurst } from '../coop';
import { getEffectivenessLabel, getElementMeta, getElementMultiplier } from '../elements';
import { emitGameEvent } from '../events';
import { collectActiveModifiers, computeStat, getStatValue } from '../modifiers';
import {
  acquireEffect,
  acquireFloatingText,
  acquireParticle,
  acquireProjectile,
  releaseFloatingText,
  releaseParticle
} from '../pool';
import { hashSeed, mulberry32 } from '../rng';
import type { SpatialHash } from '../spatialHash';
import { applyStatus, cleanseStatuses } from '../statuses';
import type {
  CompanionInstance,
  ElementType,
  EnemyInstance,
  GameState,
  Modifier,
  PlayerState,
  StatusSpec
} from '../types';

export const MAX_FLOATING_TEXTS = 70;
export const MAX_PARTICLES = 180;
export const MAX_HITSTOP = 0.09;
export const PLAYER_ATTACK_ANIM_DURATION = 0.18;

export const DEFAULT_TRAINER_ATTACK: TrainerAttackDef = {
  name: 'Hunting Arrow',
  element: 'neutral',
  damage: 11,
  cooldown: 0.68,
  range: 260,
  projectileSpeed: 580,
  projectileRadius: 6,
  pierce: 1,
  projectileColor: '#c8f09c',
  muzzleColor: '#9ee899'
};

export interface FloatingTextOptions {
  priority?: 'low' | 'normal' | 'high';
  sourceKey?: string;
  amount?: number;
}

export function detRand(state: GameState): number {
  return mulberry32(hashSeed(state.runSeed, state.nextEntityId++))();
}

export function addHitstop(state: GameState, duration: number): void {
  if (duration <= 0) return;
  state.hitstopTimer = Math.min(MAX_HITSTOP, Math.max(state.hitstopTimer, duration));
}

export function spawnBurstParticles(
  state: GameState,
  x: number,
  y: number,
  z: number,
  color: string,
  count: number,
  speedScale = 1
): void {
  if (count <= 0) return;
  for (let i = 0; i < count; i++) {
    if (state.particles.length >= MAX_PARTICLES) {
      const oldest = state.particles.shift();
      if (oldest) releaseParticle(oldest);
    }
    const angle = (i / Math.max(1, count)) * Math.PI * 2 + (detRand(state) - 0.5) * 0.55;
    const spd = (55 + detRand(state) * 115) * speedScale;
    const vz = (75 + detRand(state) * 120) * speedScale;
    const size = 2.4 + detRand(state) * 3.2;
    const life = 0.28 + detRand(state) * 0.28;
    state.particles.push(
      acquireParticle(x, y, z, Math.cos(angle) * spd, Math.sin(angle) * spd, vz, size, color, life)
    );
  }
}

export function addFloatingText(
  state: GameState,
  text: string,
  x: number,
  y: number,
  z: number,
  color: string,
  scale = 1,
  life = 0.75,
  opts?: FloatingTextOptions
): void {
  const priority = opts?.priority ?? 'normal';

  if (opts?.sourceKey && opts.amount !== undefined) {
    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = state.floatingTexts[i];
      if (ft.sourceKey === opts.sourceKey && ft.maxLife - ft.life < 0.5) {
        ft.accumulatedAmount = (ft.accumulatedAmount ?? 0) + opts.amount;
        ft.text = `${Math.round(ft.accumulatedAmount)}`;
        ft.x = x;
        ft.y = y;
        ft.life = Math.min(ft.maxLife, ft.life + 0.25);
        return;
      }
    }
  }

  if (state.floatingTexts.length >= MAX_FLOATING_TEXTS) {
    const lowIdx = state.floatingTexts.findIndex((ft) => (ft.priority ?? 'normal') === 'low');
    if (lowIdx !== -1) {
      releaseFloatingText(state.floatingTexts.splice(lowIdx, 1)[0]);
    } else {
      const normIdx = state.floatingTexts.findIndex((ft) => (ft.priority ?? 'normal') === 'normal');
      if (normIdx !== -1) {
        releaseFloatingText(state.floatingTexts.splice(normIdx, 1)[0]);
      } else if (priority !== 'high') {
        return;
      } else {
        const shifted = state.floatingTexts.shift();
        if (shifted) releaseFloatingText(shifted);
      }
    }
  }

  state.floatingTexts.push(
    acquireFloatingText({
      id: `ft-${state.nextEntityId++}`,
      text,
      x,
      y,
      z,
      color,
      scale,
      life,
      maxLife: life,
      priority,
      sourceKey: opts?.sourceKey,
      accumulatedAmount: opts?.amount
    })
  );
}

export function addShake(state: GameState, intensity: number, duration: number): void {
  if (intensity > state.shakeIntensity || state.shakeTimer <= 0) {
    state.shakeIntensity = intensity;
  }
  state.shakeTimer = Math.max(state.shakeTimer, duration);
}

export interface DamageEnemyMeta {
  sourceId?: string;
  sourceSpeciesId?: string;
  isDot?: boolean;
  dotStatusId?: string;
}

export function dealDamageToEnemy(
  state: GameState,
  enemy: EnemyInstance,
  rawDamage: number,
  attackerElement: ElementType,
  status?: StatusSpec,
  meta?: DamageEnemyMeta
): void {
  if (enemy.hp <= 0) return;
  const mult = getElementMultiplier(attackerElement, enemy.element);
  const finalDmg = Math.max(1, Math.round(rawDamage * mult));
  let hpDmg = finalDmg;
  if (enemy.shield > 0) {
    const absorbed = Math.min(enemy.shield, hpDmg);
    enemy.shield -= absorbed;
    hpDmg -= absorbed;
  }
  enemy.hp -= hpDmg;
  enemy.hitFlash = 0.14;

  const eff = getEffectivenessLabel(mult);
  const elMeta = getElementMeta(attackerElement);
  const color = eff === 'super' ? '#ffe066' : eff === 'resist' ? '#b0bac9' : elMeta.light;
  const text = eff === 'super' ? `${finalDmg}!` : `${finalDmg}`;

  if (meta?.isDot) {
    addFloatingText(
      state,
      text,
      enemy.x + (detRand(state) - 0.5) * 10,
      enemy.y,
      enemy.height + 14,
      color,
      0.86,
      0.6,
      {
        priority: 'low',
        sourceKey: `dot:${enemy.id}:${meta.dotStatusId ?? attackerElement}`,
        amount: finalDmg
      }
    );
  } else {
    addFloatingText(
      state,
      text,
      enemy.x + (detRand(state) - 0.5) * 14,
      enemy.y,
      enemy.height + 14,
      color,
      eff === 'super' ? 1.22 : eff === 'resist' ? 0.85 : 1.0,
      0.65,
      { priority: eff === 'super' ? 'normal' : 'low' }
    );
  }

  emitGameEvent(state, 'onHit', {
    targetKind: 'enemy',
    targetId: enemy.id,
    sourceId: meta?.sourceId,
    sourceSpeciesId: meta?.sourceSpeciesId,
    attackerElement,
    rawDamage,
    finalDamage: finalDmg,
    multiplier: mult,
    isDot: meta?.isDot
  });

  if (status) {
    const potency =
      status.potencyFlat !== undefined
        ? status.potencyFlat
        : status.potencyMult !== undefined
          ? Math.max(4, Math.round(rawDamage * status.potencyMult))
          : 0;
    applyStatus(enemy, status.id, {
      duration: status.duration,
      potency,
      sourceId: meta?.sourceId,
      sourceSpeciesId: meta?.sourceSpeciesId
    });
  }
}

export const ABILITY_RUNTIME_OPS: AbilityRuntimeOps = {
  dealDamageToEnemy: (state, enemy, rawDamage, attackerElement, status, meta) => {
    dealDamageToEnemy(state, enemy, rawDamage, attackerElement, status, meta);
  }
};

export function applyDamageToPlayer(
  state: GameState,
  rawDamage: number,
  attackerElement: ElementType = 'neutral',
  sourceId?: string,
  status?: StatusSpec,
  targetPlayer?: PlayerState
): void {
  const player = targetPlayer ?? state.player;
  if (player.invulnTimer > 0 || player.downed || player.hp <= 0) return;
  const applied = Math.max(1, Math.round(rawDamage));
  player.hp = Math.max(0, player.hp - applied);
  player.invulnTimer = 0.55;
  player.hitFlash = 0.22;
  addShake(state, 6, 0.18);
  addHitstop(state, 0.04);
  spawnBurstParticles(state, player.x, player.y, 18, '#ff7b7b', 8, 0.9);
  addFloatingText(
    state,
    `-${applied}`,
    player.x,
    player.y,
    player.height + 18,
    '#ff7b7b',
    1.15,
    0.8,
    { priority: 'normal' }
  );
  if (status && player.hp > 0) {
    const potency =
      status.potencyFlat !== undefined
        ? status.potencyFlat
        : status.potencyMult !== undefined
          ? Math.max(2, Math.round(rawDamage * status.potencyMult))
          : 0;
    applyStatus(player, status.id, {
      duration: status.duration,
      potency,
      sourceId
    });
  }
  if (state.coopMode && player.hp <= 0) {
    player.downed = true;
    player.reviveProgress = 0;
    player.statuses.length = 0;
    addFloatingText(
      state,
      'DOWNED!',
      player.x,
      player.y,
      player.height + 28,
      '#ff6b6b',
      1.3,
      1.6,
      { priority: 'high' }
    );
  }
  emitGameEvent(state, 'onHit', {
    targetKind: 'player',
    targetId: player.id ?? 'player',
    sourceId,
    attackerElement,
    rawDamage,
    finalDamage: applied,
    multiplier: 1
  });
}

export function applyDamageToCompanion(
  state: GameState,
  comp: CompanionInstance,
  rawDamage: number,
  attackerElement: ElementType,
  sourceId?: string,
  status?: StatusSpec
): void {
  if (comp.fainted) return;
  const mult = getElementMultiplier(attackerElement, comp.element);
  const roleMult = comp.role === 'tank' ? 0.8 : 1.0;
  const applied = Math.max(1, Math.round(rawDamage * mult * 0.85 * roleMult));
  comp.hp = Math.max(0, comp.hp - applied);
  comp.hitFlash = 0.16;
  if (status && comp.hp > 0) {
    const potency =
      status.potencyFlat !== undefined
        ? status.potencyFlat
        : status.potencyMult !== undefined
          ? Math.max(2, Math.round(rawDamage * status.potencyMult))
          : 0;
    applyStatus(comp, status.id, {
      duration: status.duration,
      potency,
      sourceId
    });
  }
  emitGameEvent(state, 'onHit', {
    targetKind: 'companion',
    targetId: comp.id,
    sourceId,
    attackerElement,
    rawDamage,
    finalDamage: applied,
    multiplier: mult
  });
  if (comp.hp <= 0) {
    comp.fainted = true;
    comp.reviveTimer = 0;
    addFloatingText(
      state,
      'FAINTED!',
      comp.x,
      comp.y,
      comp.height + 16,
      '#ff9c9c',
      1.05,
      1.1,
      { priority: 'high' }
    );
    emitGameEvent(state, 'onFaint', { companion: comp, attackerElement });
  }
}

export function applyCampHit(
  state: GameState,
  rawDamage: number,
  attackerElement: ElementType,
  sourceId?: string,
  mods?: readonly Modifier[]
): number {
  const takenMult = Math.max(
    0,
    mods ? computeStat(1, 'campDamageTaken', mods) : getStatValue(state, 1, 'campDamageTaken')
  );
  const scaled = rawDamage * takenMult;
  const applied = damageCamp(state.camp, scaled);
  emitGameEvent(state, 'onHit', {
    targetKind: 'camp',
    targetId: 'camp',
    sourceId,
    attackerElement,
    rawDamage,
    finalDamage: applied,
    multiplier: takenMult
  });
  return applied;
}

export function executeCompanionAttack(
  state: GameState,
  comp: CompanionInstance,
  target: EnemyInstance,
  mods?: readonly Modifier[],
  enemyGrid?: SpatialHash<EnemyInstance>
): void {
  const species = getSpeciesById(comp.speciesId);
  const stats = computeCompanionStats(species, comp.level, comp.evolutionBranch);
  const alt = comp.stage === 3 && comp.evolutionBranch === 'b' ? species.altStage3 : undefined;
  const activeMods = mods ?? collectActiveModifiers(state);
  const ctx = {
    element: comp.element,
    role: comp.role,
    speciesId: comp.speciesId,
    tags: species.tags
  };
  let dmg = Math.max(1, computeStat(stats.damage, 'damage', activeMods, ctx));
  const targetDist = Math.hypot(target.x - comp.x, target.y - comp.y);
  // Role combat perks: Striker executes focused/low-HP targets; Ranged deals bonus at distance
  const ownerFocusId = state.coopMode
    ? state.players?.find((p) => p.id === comp.ownerId)?.focusTargetId
    : state.focusTargetId;
  if (comp.role === 'striker' && (ownerFocusId === target.id || target.hp / target.maxHp <= 0.4)) {
    dmg *= 1.25;
  } else if (comp.role === 'ranged' && targetDist >= 140) {
    dmg *= 1.15;
  }
  const atkSpd = Math.max(0.25, computeStat(1, 'attackSpeed', activeMods, ctx));
  const baseCd = computeStat(stats.cooldown, 'cooldown', activeMods, ctx);

  comp.attackCooldown = Math.max(0.2, baseCd / atkSpd);
  comp.attackAnim = 0.22;
  comp.facing = Math.atan2(target.y - comp.y, target.x - comp.x);

  executeEffects(
    state,
    alt ? alt.attack.effects : species.attack.effects,
    {
      casterId: comp.id,
      speciesId: comp.speciesId,
      element: comp.element,
      stage: comp.stage,
      x: comp.x,
      y: comp.y,
      z: comp.z,
      baseDamage: dmg,
      target,
      enemyGrid
    },
    ABILITY_RUNTIME_OPS
  );

  // Support role perk: cleanse 1 status from a debuffed ally, then triage-heal lowest HP below 75%
  if (comp.role === 'support') {
    const alivePlayers = getAlivePlayers(state);
    let cleansed = false;
    for (const pl of alivePlayers) {
      if (pl.statuses.length > 0 && Math.hypot(pl.x - comp.x, pl.y - comp.y) <= 240) {
        cleanseStatuses(pl, 1);
        addFloatingText(state, 'CLEANSED!', pl.x, pl.y, pl.height + 20, '#9ad8ff', 0.95, 0.8);
        cleansed = true;
        break;
      }
    }
    if (!cleansed) {
      for (const ally of state.companions) {
        if (ally.fainted || ally.statuses.length === 0) continue;
        if (Math.hypot(ally.x - comp.x, ally.y - comp.y) <= 240) {
          cleanseStatuses(ally, 1);
          addFloatingText(state, 'CLEANSED!', ally.x, ally.y, ally.height + 18, '#9ad8ff', 0.9, 0.75);
          break;
        }
      }
    }

    const healAmt = 4 + comp.stage * 2;
    let lowestRatio = 0.75;
    let healTarget: { x: number; y: number; apply: () => void } | null = null;

    for (const pl of alivePlayers) {
      const pDist = Math.hypot(pl.x - comp.x, pl.y - comp.y);
      const pRatio = pl.hp / pl.maxHp;
      if (pDist <= 240 && pRatio < lowestRatio) {
        lowestRatio = pRatio;
        healTarget = {
          x: pl.x,
          y: pl.y,
          apply: () => {
            pl.hp = Math.min(pl.maxHp, pl.hp + healAmt);
          }
        };
      }
    }

    for (const ally of state.companions) {
      if (ally.fainted) continue;
      const aDist = Math.hypot(ally.x - comp.x, ally.y - comp.y);
      const aRatio = ally.hp / ally.maxHp;
      if (aDist <= 240 && aRatio < lowestRatio) {
        lowestRatio = aRatio;
        healTarget = {
          x: ally.x,
          y: ally.y,
          apply: () => {
            ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
          }
        };
      }
    }

    if (healTarget) {
      healTarget.apply();
      state.effects.push(
        acquireEffect({
          id: `fx-${state.nextEntityId++}`,
          kind: 'ring',
          x: healTarget.x,
          y: healTarget.y,
          z: 4,
          color: '#7df0a4',
          radius: 26,
          life: 0.25,
          maxLife: 0.25
        })
      );
    }
  }
}

export function executePlayerAutoAttack(
  state: GameState,
  player: PlayerState,
  target: EnemyInstance,
  mods?: readonly Modifier[]
): void {
  const trainerDef = getTrainerDef(player.trainerId ?? state.trainerId);
  const atk = trainerDef?.autoAttack ?? DEFAULT_TRAINER_ATTACK;
  const activeMods = mods ?? collectActiveModifiers(state);
  const modCtx = { element: atk.element, tags: ['trainer', atk.element] };
  const dayScale = 1 + (Math.max(1, state.day) - 1) * 0.08;
  const dmg = Math.max(1, computeStat(atk.damage * dayScale, 'damage', activeMods, modCtx));
  const atkSpd = Math.max(0.25, computeStat(1, 'attackSpeed', activeMods, modCtx));
  const baseCd = computeStat(atk.cooldown, 'cooldown', activeMods, modCtx);
  const effectiveRange = Math.max(80, computeStat(atk.range, 'range', activeMods, modCtx));

  player.attackCooldown = Math.max(0.22, baseCd / atkSpd);
  player.attackAnim = PLAYER_ATTACK_ANIM_DURATION;

  const angle = Math.atan2(target.y - player.y, target.x - player.x);
  if (Math.hypot(player.vx, player.vy) <= 8) {
    player.facing = angle;
  }

  const spawnX = player.x + Math.cos(angle) * player.radius * 0.7;
  const spawnY = player.y + Math.sin(angle) * player.radius * 0.7;
  const spawnZ = player.z + 20;
  const life = Math.max(0.35, (effectiveRange + 70) / atk.projectileSpeed);

  state.projectiles.push(
    acquireProjectile({
      id: `proj-${state.nextEntityId++}`,
      owner: 'player',
      sourceId: player.id ?? 'player',
      element: atk.element,
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      vx: Math.cos(angle) * atk.projectileSpeed,
      vy: Math.sin(angle) * atk.projectileSpeed,
      vz: 0,
      gravity: 0,
      radius: atk.projectileRadius,
      damage: dmg,
      pierce: atk.pierce ?? 0,
      hitIds: [],
      life,
      maxLife: life,
      splashRadius: atk.splashRadius ?? 0,
      statusSpec: atk.status,
      color: atk.projectileColor
    })
  );

  state.effects.push(
    acquireEffect({
      id: `fx-${state.nextEntityId++}`,
      kind: 'ring',
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      color: atk.muzzleColor ?? atk.projectileColor,
      radius: 14,
      life: 0.14,
      maxLife: 0.14
    })
  );
}

export function triggerSynergyBurst(
  state: GameState,
  mods?: readonly Modifier[],
  enemyGrid?: SpatialHash<EnemyInstance>,
  casterPlayer?: PlayerState
): boolean {
  if (state.phase !== 'NIGHT') return false;
  const caster = casterPlayer ?? state.player;
  const active = getPlayerCompanions(state, caster.id).filter((c) => !c.fainted);
  const charge = state.coopMode ? (caster.burstCharge ?? 0) : state.burstCharge;
  const maxCharge = state.coopMode ? (caster.burstMax ?? state.burstMax) : state.burstMax;
  if (charge < maxCharge || active.length === 0) return false;

  if (state.coopMode) {
    caster.burstCharge = 0;
    syncPrimaryPlayerBurst(state);
  } else {
    state.burstCharge = 0;
  }
  addShake(state, 10, 0.4);
  addHitstop(state, 0.055);
  spawnBurstParticles(state, caster.x, caster.y, 24, '#ffe066', 18, 1.4);
  addFloatingText(
    state,
    'SYNERGY BURST!',
    caster.x,
    caster.y,
    caster.height + 34,
    '#ffe066',
    1.45,
    1.4,
    { priority: 'high' }
  );

  emitGameEvent(state, 'onBurst', { day: state.day, companions: active });

  const activeMods = mods ?? collectActiveModifiers(state);
  for (const comp of active) {
    const species = getSpeciesById(comp.speciesId);
    const stats = computeCompanionStats(species, comp.level, comp.evolutionBranch);
    const alt = comp.stage === 3 && comp.evolutionBranch === 'b' ? species.altStage3 : undefined;
    const ctx = {
      element: comp.element,
      role: comp.role,
      speciesId: comp.speciesId,
      tags: species.tags
    };
    const dmg = Math.max(1, computeStat(stats.damage, 'damage', activeMods, ctx));

    executeEffects(
      state,
      alt ? alt.burst.effects : species.burst.effects,
      {
        casterId: comp.id,
        speciesId: comp.speciesId,
        element: comp.element,
        stage: comp.stage,
        x: comp.x,
        y: comp.y,
        z: comp.z,
        baseDamage: dmg,
        target: null,
        enemyGrid
      },
      ABILITY_RUNTIME_OPS
    );
  }
  return true;
}
