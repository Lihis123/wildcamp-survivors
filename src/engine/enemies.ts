import {
  ENEMY_ARCHETYPES_LIVE,
  getAffixDef,
  getAllAffixes,
  getAllBosses,
  getAllEnemies,
  getEnemyDef,
  type AffixDef,
  type EnemyDef
} from '../content/index';
import { getElementMeta } from './elements';
import { pick, randInt } from './rng';
import type {
  AffixId,
  EnemyArchetype,
  EnemyInstance,
  ElementType,
  MapData,
  WaveSpawnEntry,
  WaveState
} from './types';

export type EnemyArchetypeDef = EnemyDef;
export const ENEMY_ARCHETYPES: Record<string, EnemyDef> = ENEMY_ARCHETYPES_LIVE;

export function computeWaveThreatBudget(day: number, playerCount = 1): number {
  const safeDay = Math.max(1, day);
  const safePlayers = Math.max(1, playerCount);
  const base = 15 + (safeDay - 1) * 12 + Math.pow(safeDay - 1, 1.35) * 3.5;
  return Math.round(base * (1 + (safePlayers - 1) * 0.55));
}

export function createEnemyInstance(
  id: string,
  archetype: EnemyArchetype,
  element: ElementType,
  day: number,
  x: number,
  y: number,
  affixes: AffixId[] = [],
  heatLevel = 0,
  playerCount = 1
): EnemyInstance {
  const def = getEnemyDef(archetype);
  const safeHeat = Math.max(0, heatLevel);
  const safePlayers = Math.max(1, playerCount);
  const hpScale =
    (1 + (day - 1) * 0.24) * (1 + safeHeat * 0.18) * (1 + (safePlayers - 1) * 0.25);
  const dmgScale = (1 + (day - 1) * 0.14) * (1 + safeHeat * 0.12);
  const spdScale = 1 + Math.min(0.32, (day - 1) * 0.03);
  const elLabel = getElementMeta(element).name;
  const isBoss = Boolean(def.isBoss);
  const bossDef = isBoss ? (def as EnemyDef & { specialCooldown?: number }) : undefined;

  const baseMaxHp = Math.round(def.baseHp * hpScale);
  let shieldPct = 0;
  let affixSpeedMult = 1;
  let affixCdMult = 1;
  for (let i = 0; i < affixes.length; i++) {
    const af = getAffixDef(affixes[i]);
    if (!af) continue;
    if (af.shieldPctOfMaxHp) shieldPct += af.shieldPctOfMaxHp;
    if (af.speedMult) affixSpeedMult *= af.speedMult;
    if (af.attackCooldownMult) affixCdMult *= af.attackCooldownMult;
  }
  const maxShield = shieldPct > 0 ? Math.round(baseMaxHp * shieldPct) : 0;

  const enemy: EnemyInstance = {
    id,
    archetype,
    element,
    name: isBoss ? `${elLabel} ${def.name}` : def.name,
    x,
    y,
    z: 0,
    vx: 0,
    vy: 0,
    radius: def.radius,
    height: def.height,
    hp: baseMaxHp,
    maxHp: baseMaxHp,
    speed: def.speed * spdScale * affixSpeedMult,
    damage: Math.round(def.damage * dmgScale),
    attackRange: def.attackRange,
    attackCooldown: Math.max(0.05, 0.2 * affixCdMult),
    attackWindupTimer: 0,
    attackWindupDuration: 0,
    windupTargetKind: null,
    windupTargetId: null,
    windupOriginX: x,
    windupOriginY: y,
    facing: 0,
    walkPhase: 0,
    hitFlash: 0,
    statuses: [],
    stateTimer: 1.6,
    chargeDir: null,
    chargeWindup: 0,
    chargeHitIds: [],
    affixes: affixes.slice(),
    shield: maxShield,
    maxShield,
    shiftTimer: 0,
    bossPhase: 1,
    specialTimer: bossDef?.specialCooldown ?? 5.5,
    isBoss
  };

  for (let i = 0; i < affixes.length; i++) {
    getAffixDef(affixes[i])?.onSpawn?.(enemy, day, safeHeat);
  }
  return enemy;
}

function pickWeightedEnemy(rng: () => number, pool: readonly EnemyDef[]): EnemyDef {
  let total = 0;
  for (let i = 0; i < pool.length; i++) total += pool[i].weight;
  let roll = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    roll -= pool[i].weight;
    if (roll <= 0) return pool[i];
  }
  return pool[0];
}

function pickWeightedAffix(rng: () => number, pool: readonly AffixDef[]): AffixDef {
  let total = 0;
  for (let i = 0; i < pool.length; i++) total += pool[i].weight;
  let roll = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    roll -= pool[i].weight;
    if (roll <= 0) return pool[i];
  }
  return pool[0];
}

export function generateNightWave(
  day: number,
  map: MapData,
  rng: () => number,
  existingBuffs: WaveState['activeBuffs'] = [],
  heatLevel = 0,
  playerCount = 1
): WaveState {
  const safeHeat = Math.max(0, heatLevel);
  const safePlayers = Math.max(1, playerCount);
  const portalCount = Math.max(1, map.portals.length);
  const regularPool = getAllEnemies().filter(
    (d) => !d.isBoss && d.minNight <= day && d.weight > 0
  );
  const affixPool = day >= 2 ? getAllAffixes().filter((a) => a.minNight <= day && a.weight > 0) : [];
  const eliteChance = day >= 2 ? Math.min(0.75, (day - 1) * 0.08 + safeHeat * 0.08) : 0;
  const maxAffixes = safeHeat >= 3 ? 3 : day >= 6 ? 2 : 1;

  const cheapestCost = regularPool.reduce((min, d) => Math.min(min, d.cost), Infinity);
  const maxRegularSpawns = 160 + (safePlayers - 1) * 35;

  let budget = computeWaveThreatBudget(day, safePlayers);
  const queue: WaveSpawnEntry[] = [];
  let spawnIdx = 0;

  if (regularPool.length > 0 && Number.isFinite(cheapestCost)) {
    while (budget >= cheapestCost && spawnIdx < maxRegularSpawns) {
      const affordable = regularPool.filter((d) => d.cost <= budget);
      if (affordable.length === 0) break;
      const chosen = pickWeightedEnemy(rng, affordable);
      budget -= chosen.cost;

      const portalIndex = spawnIdx % portalCount;
      const portal = map.portals[portalIndex];
      const element = portal.elements.length > 0 ? pick(rng, portal.elements) : 'neutral';

      let affixes: AffixId[] | undefined;
      if (affixPool.length > 0 && rng() < eliteChance) {
        const picked: AffixId[] = [];
        const available = affixPool.slice();
        let count = 1;
        if (maxAffixes >= 2 && rng() < 0.4) count = 2;
        if (maxAffixes >= 3 && count === 2 && rng() < 0.35) count = 3;
        for (let k = 0; k < count && available.length > 0; k++) {
          const af = pickWeightedAffix(rng, available);
          picked.push(af.id);
          const rmIdx = available.indexOf(af);
          if (rmIdx !== -1) available.splice(rmIdx, 1);
        }
        affixes = picked;
      }

      const isSurgeStart = spawnIdx > 0 && spawnIdx % 6 === 0;
      const baseDelay = isSurgeStart ? 2.6 : Math.max(0.28, 0.95 - (day - 1) * 0.06);
      const delay = spawnIdx === 0 ? 0.35 : baseDelay;
      queue.push({ delay, archetype: chosen.id, element, portalIndex, affixes });
      spawnIdx++;
    }
  }

  // Final Boss on Night 10, 20, ...; otherwise rotating non-final Boss Director (Night 3/6/9/12...)
  const allBosses = getAllBosses();
  const finalBosses =
    day >= 10 && day % 10 === 0
      ? allBosses.filter((b) => b.isFinalBoss && b.minNight <= day)
      : [];

  if (finalBosses.length > 0) {
    const boss = finalBosses[(Math.floor(day / 10) - 1) % finalBosses.length];
    const bossPortalIndex = randInt(rng, 0, portalCount - 1);
    const bossPortal = map.portals[bossPortalIndex];
    const bossElement =
      bossPortal.elements.length > 0 ? pick(rng, bossPortal.elements) : 'earth';
    queue.push({
      delay: 1.8,
      archetype: boss.id,
      element: bossElement,
      portalIndex: bossPortalIndex
    });
  } else {
    const eligibleBosses = allBosses.filter(
      (b) => !b.isFinalBoss && b.minNight <= day && day % b.bossCadence === 0
    );
    if (eligibleBosses.length > 0) {
      const bossIdx = (Math.max(1, Math.floor(day / 3)) - 1) % eligibleBosses.length;
      const boss = eligibleBosses[bossIdx];
      const bossPortalIndex = randInt(rng, 0, portalCount - 1);
      const bossPortal = map.portals[bossPortalIndex];
      const bossElement =
        bossPortal.elements.length > 0 ? pick(rng, bossPortal.elements) : 'earth';
      queue.push({
        delay: 1.8,
        archetype: boss.id,
        element: bossElement,
        portalIndex: bossPortalIndex
      });
    }
  }

  return {
    waveNumber: day,
    totalEnemies: queue.length,
    spawnedCount: 0,
    killedCount: 0,
    spawnQueue: queue,
    spawnTimer: 0,
    activeBuffs: existingBuffs.slice()
  };
}
