import { getCampUpgradeDef } from '../content/index';
import { createInitialCamp, purchaseCampUpgrade, repairCampWithResources } from './camp';
import {
  DRAFT_REROLL_BASE_COST,
  DRAFT_REROLL_STEP,
  DRAFT_SKIP_ESSENCE,
  DRAFT_SKIP_TIMBER,
  MAX_BANISHES_PER_RUN,
  applyDraftCard,
  banishDraftSpecies,
  generateDraftRelics,
  generateMorningDraft,
  getDraftRerollCost,
  pickDraftRelic,
  rerollMorningDraft,
  skipMorningDraft
} from './cards';
import { generateDynamicMap } from './mapGen';
import { collectActiveModifiers } from './modifiers';
import { hashSeed, mulberry32 } from './rng';
import { SpatialHash } from './spatialHash';
import {
  DEFAULT_SIMULATION_SYSTEMS,
  type SimulationSystem
} from './systems/index';
import {
  MAX_FLOATING_TEXTS,
  addFloatingText,
  triggerSynergyBurst,
  type FloatingTextOptions
} from './systems/combat';
import { COMPANION_PICKUP_ANCHOR_RADIUS, COMPANION_PICKUP_SELF_RADIUS } from './systems/companionSystem';
import { resolveDayEventOption } from './systems/daySystem';
import { DAWN_DURATION, DAY_DURATION, DUSK_DURATION } from './systems/phaseSystem';
import { PICKUP_COLLECT_PADDING } from './systems/pickupSystem';
import type { CampUpgradeId, EnemyInstance, GameState, InputState } from './types';

export const FIXED_DT = 1 / 60;
export {
  COMPANION_PICKUP_ANCHOR_RADIUS,
  COMPANION_PICKUP_SELF_RADIUS,
  DAWN_DURATION,
  DAY_DURATION,
  DEFAULT_SIMULATION_SYSTEMS,
  DRAFT_REROLL_BASE_COST,
  DRAFT_REROLL_STEP,
  DRAFT_SKIP_ESSENCE,
  DRAFT_SKIP_TIMBER,
  DUSK_DURATION,
  MAX_BANISHES_PER_RUN,
  MAX_FLOATING_TEXTS,
  PICKUP_COLLECT_PADDING,
  addFloatingText,
  banishDraftSpecies,
  getDraftRerollCost,
  pickDraftRelic,
  rerollMorningDraft,
  resolveDayEventOption,
  skipMorningDraft,
  triggerSynergyBurst
};
export type { FloatingTextOptions, SimulationSystem };

export function createEmptyInput(): InputState {
  return {
    moveX: 0,
    moveY: 0,
    rallyWorldPos: null,
    recallPressed: false,
    burstPressed: false,
    dashPressed: false,
    startNightPressed: false
  };
}

export function createNewGame(seed?: number): GameState {
  const runSeed =
    seed !== undefined ? seed >>> 0 : (Math.floor(Math.random() * 0xffffffff) >>> 0) || 12345;
  const map = generateDynamicMap(runSeed, 1);

  return {
    runSeed,
    day: 1,
    phase: 'TITLE',
    phaseTimer: 0,
    phaseDuration: 0,
    time: 0,
    camp: createInitialCamp(),
    player: {
      x: 0,
      y: 95,
      z: 0,
      vx: 0,
      vy: 0,
      radius: 15,
      height: 36,
      hp: 100,
      maxHp: 100,
      speed: 215,
      facing: 0,
      walkPhase: 0,
      invulnTimer: 0,
      hitFlash: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashMaxCooldown: 2.4,
      dashDirX: 1,
      dashDirY: 0
    },
    companions: [],
    enemies: [],
    projectiles: [],
    zones: [],
    effects: [],
    floatingTexts: [],
    map,
    wave: {
      waveNumber: 1,
      totalEnemies: 0,
      spawnedCount: 0,
      killedCount: 0,
      spawnQueue: [],
      spawnTimer: 0,
      activeBuffs: []
    },
    draftCards: [],
    draftRelics: [],
    banishedSpeciesIds: [],
    draftRerollsUsed: 0,
    activeDayEventId: null,
    rallyPoint: null,
    focusTargetId: null,
    resources: {
      timber: 15,
      essence: 10
    },
    modifiers: [],
    relics: [],
    burstCharge: 0,
    burstMax: 100,
    stats: {
      nightsSurvived: 0,
      enemiesDefeated: 0,
      cardsPicked: 0,
      evolutionsTriggered: 0
    },
    gameOverReason: null,
    nextEntityId: 1,
    shakeTimer: 0,
    shakeIntensity: 0
  };
}

export function startRun(state: GameState): void {
  const rng = mulberry32(hashSeed(state.runSeed, state.day * 997 + 3));
  state.draftCards = generateMorningDraft(state, rng);
  state.draftRelics = generateDraftRelics(state, rng);
  state.draftRerollsUsed = 0;
  state.phase = 'MORNING_DRAFT';
  state.phaseTimer = 0;
  state.phaseDuration = 0;
}

export function pickDraftCard(state: GameState, cardId: string): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  return applyDraftCard(state, cardId, DAY_DURATION);
}

export function buyCampUpgrade(state: GameState, id: CampUpgradeId): boolean {
  if (state.phase !== 'DAY') return false;
  const res = purchaseCampUpgrade(state.camp, state.resources, id);
  if (!res.ok) return false;
  state.effects.push({
    id: `fx-${state.nextEntityId++}`,
    kind: 'levelup',
    x: state.camp.x,
    y: state.camp.y,
    z: 0,
    color: '#ffe066',
    radius: 145,
    life: 0.75,
    maxLife: 0.75
  });
  const label = getCampUpgradeDef(id)?.label ?? id.toUpperCase();
  addFloatingText(
    state,
    `${label} Lv.${res.newLevel}!`,
    state.camp.x,
    state.camp.y,
    72,
    '#ffe066',
    1.3,
    1.35,
    { priority: 'high' }
  );
  return true;
}

export function repairCamp(state: GameState): boolean {
  if (state.phase !== 'DAY') return false;
  const res = repairCampWithResources(state.camp, state.resources);
  if (!res.ok) return false;
  state.effects.push({
    id: `fx-${state.nextEntityId++}`,
    kind: 'ring',
    x: state.camp.x,
    y: state.camp.y,
    z: 0,
    color: '#7df0a4',
    radius: 95,
    life: 0.45,
    maxLife: 0.45
  });
  addFloatingText(
    state,
    `+${Math.round(res.healed)} CAMP HP`,
    state.camp.x,
    state.camp.y,
    60,
    '#8ff0a4',
    1.15,
    1.1,
    { priority: 'high' }
  );
  return true;
}

// Reused across simulation steps to avoid per-tick allocations
const sharedEnemyGrid = new SpatialHash<EnemyInstance>(120);

export function stepSimulation(
  state: GameState,
  input: InputState,
  dt: number,
  systems: readonly SimulationSystem[] = DEFAULT_SIMULATION_SYSTEMS
): void {
  state.time += dt;

  const mods = collectActiveModifiers(state);
  if (state.enemies.length > 0 && (state.phase === 'NIGHT' || state.phase === 'DAY')) {
    sharedEnemyGrid.rebuild(state.enemies);
  } else {
    sharedEnemyGrid.clear();
  }

  const ctx = {
    input,
    dt,
    mods,
    enemyGrid: sharedEnemyGrid
  };

  for (let i = 0; i < systems.length; i++) {
    const sys = systems[i];
    if (sys.phases && !sys.phases.includes(state.phase)) continue;
    sys.run(state, ctx);
  }
}
