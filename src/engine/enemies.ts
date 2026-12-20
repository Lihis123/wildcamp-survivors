import { ELEMENT_INFO } from './elements';
import { pick, randInt } from './rng';
import type {
  EnemyArchetype,
  EnemyInstance,
  ElementType,
  MapData,
  WaveSpawnEntry,
  WaveState
} from './types';

export interface EnemyArchetypeDef {
  archetype: EnemyArchetype;
  name: string;
  baseHp: number;
  speed: number;
  damage: number;
  radius: number;
  height: number;
  attackRange: number;
  attackCooldown: number;
  burstReward: number;
  essenceReward: number;
}

export const ENEMY_ARCHETYPES: Record<EnemyArchetype, EnemyArchetypeDef> = {
  swarmer: {
    archetype: 'swarmer',
    name: 'Mite',
    baseHp: 34,
    speed: 108,
    damage: 8,
    radius: 12,
    height: 22,
    attackRange: 26,
    attackCooldown: 1.0,
    burstReward: 4,
    essenceReward: 4
  },
  skirmisher: {
    archetype: 'skirmisher',
    name: 'Stalker',
    baseHp: 62,
    speed: 96,
    damage: 13,
    radius: 15,
    height: 32,
    attackRange: 30,
    attackCooldown: 1.15,
    burstReward: 6,
    essenceReward: 6
  },
  spitter: {
    archetype: 'spitter',
    name: 'Spitter',
    baseHp: 52,
    speed: 82,
    damage: 12,
    radius: 15,
    height: 30,
    attackRange: 225,
    attackCooldown: 2.0,
    burstReward: 7,
    essenceReward: 7
  },
  charger: {
    archetype: 'charger',
    name: 'Rammer',
    baseHp: 90,
    speed: 90,
    damage: 19,
    radius: 18,
    height: 34,
    attackRange: 34,
    attackCooldown: 1.35,
    burstReward: 9,
    essenceReward: 9
  },
  brute: {
    archetype: 'brute',
    name: 'Siege Brute',
    baseHp: 175,
    speed: 62,
    damage: 24,
    radius: 24,
    height: 50,
    attackRange: 44,
    attackCooldown: 1.65,
    burstReward: 12,
    essenceReward: 14
  },
  boss: {
    archetype: 'boss',
    name: 'Alpha Warden',
    baseHp: 560,
    speed: 68,
    damage: 32,
    radius: 34,
    height: 76,
    attackRange: 62,
    attackCooldown: 1.5,
    burstReward: 30,
    essenceReward: 45
  }
};

export function createEnemyInstance(
  id: string,
  archetype: EnemyArchetype,
  element: ElementType,
  day: number,
  x: number,
  y: number
): EnemyInstance {
  const def = ENEMY_ARCHETYPES[archetype];
  const hpScale = 1 + (day - 1) * 0.24;
  const dmgScale = 1 + (day - 1) * 0.14;
  const spdScale = 1 + Math.min(0.32, (day - 1) * 0.03);
  const elLabel = ELEMENT_INFO[element].name;

  return {
    id,
    archetype,
    element,
    name: archetype === 'boss' ? `${elLabel} ${def.name}` : def.name,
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
    attackCooldown: 0.4,
    facing: 0,
    walkPhase: 0,
    hitFlash: 0,
    burnTimer: 0,
    burnDps: 0,
    slowTimer: 0,
    stunTimer: 0,
    stateTimer: 1.6,
    chargeDir: null,
    isBoss: archetype === 'boss'
  };
}

export function generateNightWave(
  day: number,
  map: MapData,
  rng: () => number,
  existingBuffs: WaveState['activeBuffs'] = []
): WaveState {
  const portalCount = Math.max(1, map.portals.length);
  const totalBase = 12 + (day - 1) * 6;
  const hasBoss = day >= 3 && day % 3 === 0;
  const queue: WaveSpawnEntry[] = [];

  for (let i = 0; i < totalBase; i++) {
    const portalIndex = i % portalCount;
    const portal = map.portals[portalIndex];
    const element = portal.elements.length > 0 ? pick(rng, portal.elements) : 'neutral';

    const roll = rng();
    let archetype: EnemyArchetype = 'swarmer';
    if (day === 1) {
      archetype = roll < 0.72 ? 'swarmer' : 'skirmisher';
    } else if (day === 2) {
      if (roll < 0.48) archetype = 'swarmer';
      else if (roll < 0.72) archetype = 'skirmisher';
      else if (roll < 0.86) archetype = 'spitter';
      else archetype = 'charger';
    } else {
      if (roll < 0.36) archetype = 'swarmer';
      else if (roll < 0.56) archetype = 'skirmisher';
      else if (roll < 0.72) archetype = 'spitter';
      else if (roll < 0.86) archetype = 'charger';
      else archetype = 'brute';
    }

    // Small pacing breather every 6 enemies
    const isSurgeStart = i > 0 && i % 6 === 0;
    const baseDelay = isSurgeStart ? 2.6 : Math.max(0.32, 0.95 - (day - 1) * 0.06);
    const delay = i === 0 ? 0.35 : baseDelay;
    queue.push({ delay, archetype, element, portalIndex });
  }

  if (hasBoss) {
    const bossPortalIndex = randInt(rng, 0, portalCount - 1);
    const bossPortal = map.portals[bossPortalIndex];
    const bossElement =
      bossPortal.elements.length > 0 ? pick(rng, bossPortal.elements) : 'earth';
    queue.push({
      delay: 1.8,
      archetype: 'boss',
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
