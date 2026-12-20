import {
  ENEMY_ARCHETYPES_LIVE,
  getAllBosses,
  getAllEnemies,
  getEnemyDef,
  type EnemyDef
} from '../content/index';
import { getElementMeta } from './elements';
import { pick, randInt } from './rng';
import type {
  EnemyArchetype,
  EnemyInstance,
  ElementType,
  MapData,
  WaveSpawnEntry,
  WaveState
} from './types';

export type EnemyArchetypeDef = EnemyDef;
export const ENEMY_ARCHETYPES: Record<string, EnemyDef> = ENEMY_ARCHETYPES_LIVE;

export function computeWaveThreatBudget(day: number): number {
  const safeDay = Math.max(1, day);
  return Math.round(15 + (safeDay - 1) * 12 + Math.pow(safeDay - 1, 1.35) * 3.5);
}

export function createEnemyInstance(
  id: string,
  archetype: EnemyArchetype,
  element: ElementType,
  day: number,
  x: number,
  y: number
): EnemyInstance {
  const def = getEnemyDef(archetype);
  const hpScale = 1 + (day - 1) * 0.24;
  const dmgScale = 1 + (day - 1) * 0.14;
  const spdScale = 1 + Math.min(0.32, (day - 1) * 0.03);
  const elLabel = getElementMeta(element).name;
  const isBoss = Boolean(def.isBoss);

  return {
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
    hp: Math.round(def.baseHp * hpScale),
    maxHp: Math.round(def.baseHp * hpScale),
    speed: def.speed * spdScale,
    damage: Math.round(def.damage * dmgScale),
    attackRange: def.attackRange,
    attackCooldown: 0.2,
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
    isBoss
  };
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

export function generateNightWave(
  day: number,
  map: MapData,
  rng: () => number,
  existingBuffs: WaveState['activeBuffs'] = []
): WaveState {
  const portalCount = Math.max(1, map.portals.length);
  const regularPool = getAllEnemies().filter(
    (d) => !d.isBoss && d.minNight <= day && d.weight > 0
  );
  const cheapestCost = regularPool.reduce((min, d) => Math.min(min, d.cost), Infinity);
  const maxRegularSpawns = 160;

  let budget = computeWaveThreatBudget(day);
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

      const isSurgeStart = spawnIdx > 0 && spawnIdx % 6 === 0;
      const baseDelay = isSurgeStart ? 2.6 : Math.max(0.28, 0.95 - (day - 1) * 0.06);
      const delay = spawnIdx === 0 ? 0.35 : baseDelay;
      queue.push({ delay, archetype: chosen.id, element, portalIndex });
      spawnIdx++;
    }
  }

  // Boss director: spawn eligible bosses whose cadence matches this night
  const eligibleBosses = getAllBosses().filter(
    (b) => b.minNight <= day && day % b.bossCadence === 0
  );
  for (const boss of eligibleBosses) {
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
