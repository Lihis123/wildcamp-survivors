import { getCampUpgradeDef, getMetaPerkDef, getTrainerDef } from '../content/index';
import { createInitialCamp, purchaseCampUpgrade, repairCampWithResources } from './camp';
import {
  DRAFT_REROLL_BASE_COST,
  DRAFT_REROLL_STEP,
  DRAFT_SKIP_ESSENCE,
  DRAFT_SKIP_TIMBER,
  MAX_BANISHES_PER_RUN,
  applyDraftCard,
  autoCompletePendingDrafts,
  banishDraftSpecies,
  banishDraftSpeciesForPlayer,
  generateDraftRelics,
  generateDraftRelicsForPlayer,
  generateMorningDraft,
  generateMorningDraftForPlayer,
  getDraftRerollCost,
  getDraftRerollCostForPlayer,
  pickDraftCardForPlayer,
  pickDraftRelic,
  pickDraftRelicForPlayer,
  rerollMorningDraft,
  rerollMorningDraftForPlayer,
  skipMorningDraft,
  skipMorningDraftForPlayer
} from './cards';
import { PLAYER_COLORS, createCoopPlayerState, type CoopPlayerInit } from './coop';
import { generateDynamicMap } from './mapGen';
import { collectActiveModifiers } from './modifiers';
import { acquireEffect } from './pool';
import { hashSeed, mulberry32 } from './rng';
import { SpatialHash } from './spatialHash';
import {
  DEFAULT_SIMULATION_SYSTEMS,
  type SimulationSystem
} from './systems/index';
import {
  MAX_FLOATING_TEXTS,
  MAX_PARTICLES,
  addFloatingText,
  addHitstop,
  spawnBurstParticles,
  triggerSynergyBurst,
  type FloatingTextOptions
} from './systems/combat';
import {
  COMPANION_PICKUP_ANCHOR_RADIUS,
  COMPANION_PICKUP_SELF_RADIUS,
  toggleAllCompanionsGather,
  toggleCompanionGather
} from './systems/companionSystem';
import { resolveDayEventOption } from './systems/daySystem';
import {
  DAWN_DURATION,
  DAY_DURATION,
  DUSK_DURATION,
  FINAL_ACT_NIGHT,
  continueIntoEndless
} from './systems/phaseSystem';
import { PICKUP_COLLECT_PADDING } from './systems/pickupSystem';
import type {
  BiomeId,
  CampUpgradeId,
  EnemyInstance,
  GameState,
  InputState,
  MetaPerkId,
  Modifier,
  PlayerState,
  RelicId,
  TrainerId
} from './types';

export interface NewGameOptions {
  trainerId?: TrainerId;
  heatLevel?: number;
  isDailyRun?: boolean;
  coopPlayers?: CoopPlayerInit[];
  unlockedPerks?: readonly MetaPerkId[];
  unlockedSpeciesIds?: readonly string[];
  unlockedRelicIds?: readonly RelicId[];
  unlockedBiomeIds?: readonly BiomeId[];
}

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
  FINAL_ACT_NIGHT,
  MAX_BANISHES_PER_RUN,
  MAX_FLOATING_TEXTS,
  MAX_PARTICLES,
  PICKUP_COLLECT_PADDING,
  addFloatingText,
  addHitstop,
  autoCompletePendingDrafts,
  banishDraftSpecies,
  banishDraftSpeciesForPlayer,
  continueIntoEndless,
  getDraftRerollCost,
  getDraftRerollCostForPlayer,
  pickDraftCardForPlayer,
  pickDraftRelic,
  pickDraftRelicForPlayer,
  rerollMorningDraft,
  rerollMorningDraftForPlayer,
  resolveDayEventOption,
  skipMorningDraft,
  skipMorningDraftForPlayer,
  spawnBurstParticles,
  toggleAllCompanionsGather,
  toggleCompanionGather,
  triggerSynergyBurst
};
export type { CoopPlayerInit, FloatingTextOptions, SimulationSystem };

export function createEmptyInput(): InputState {
  return {
    moveX: 0,
    moveY: 0,
    rallyWorldPos: null,
    recallPressed: false,
    burstPressed: false,
    dashPressed: false,
    gatherPressed: false,
    startNightPressed: false
  };
}

export function createNewGame(seed?: number, options: NewGameOptions = {}): GameState {
  const runSeed =
    seed !== undefined ? seed >>> 0 : (Math.floor(Math.random() * 0xffffffff) >>> 0) || 12345;
  const map = generateDynamicMap(runSeed, 1, undefined, options.unlockedBiomeIds);

  const requestedTrainerId = options.trainerId ?? 'ranger';
  const trainerDef = getTrainerDef(requestedTrainerId) ?? getTrainerDef('ranger');
  const trainerId: TrainerId = trainerDef?.id ?? 'ranger';
  const heatLevel = Math.max(0, Math.min(10, Math.floor(options.heatLevel ?? 0)));
  const isDailyRun = Boolean(options.isDailyRun);

  let timber = 15 + (trainerDef?.startingTimber ?? 0);
  let essence = 10 + (trainerDef?.startingEssence ?? 0);
  const camp = createInitialCamp();
  if (trainerDef?.startingCampMaxHp) {
    camp.maxHp += trainerDef.startingCampMaxHp;
    camp.hp = camp.maxHp;
  }
  if (trainerDef?.startingCampShield) {
    camp.shield += trainerDef.startingCampShield;
  }
  let playerMaxHp = 100 + (trainerDef?.startingPlayerMaxHp ?? 0);

  const modifiers: Modifier[] = trainerDef?.modifiers ? trainerDef.modifiers.map((m) => ({ ...m })) : [];
  const relics: RelicId[] = trainerDef?.startingRelics ? [...trainerDef.startingRelics] : [];

  if (options.unlockedPerks) {
    for (const perkId of options.unlockedPerks) {
      const perk = getMetaPerkDef(perkId);
      if (!perk) continue;
      if (perk.startingTimber) timber += perk.startingTimber;
      if (perk.startingEssence) essence += perk.startingEssence;
      if (perk.startingCampMaxHp) {
        camp.maxHp += perk.startingCampMaxHp;
        camp.hp = camp.maxHp;
      }
      if (perk.startingPlayerMaxHp) playerMaxHp += perk.startingPlayerMaxHp;
    }
  }

  const coopList = options.coopPlayers && options.coopPlayers.length > 0 ? options.coopPlayers : null;
  let coopMode = false;
  let players: PlayerState[] | undefined;
  let primaryPlayer: PlayerState;

  if (coopList) {
    coopMode = true;
    players = [];
    const seenRelics = new Set(relics);
    for (let i = 0; i < coopList.length; i++) {
      const init = coopList[i];
      const def = getTrainerDef(init.trainerId) ?? trainerDef;
      if (i > 0 && def) {
        timber += Math.round((def.startingTimber ?? 0) * 0.5);
        essence += Math.round((def.startingEssence ?? 0) * 0.5);
        if (def.startingCampMaxHp) {
          camp.maxHp += Math.round(def.startingCampMaxHp * 0.5);
          camp.hp = camp.maxHp;
        }
        if (def.startingCampShield) {
          camp.shield += Math.round(def.startingCampShield * 0.5);
        }
        if (def.startingRelics) {
          for (const r of def.startingRelics) {
            if (!seenRelics.has(r)) {
              seenRelics.add(r);
              relics.push(r);
            }
          }
        }
        if (def.modifiers) {
          for (const m of def.modifiers) {
            modifiers.push({ ...m });
          }
        }
      }
      const pMaxHp = 100 + (def?.startingPlayerMaxHp ?? 0);
      const spread =
        coopList.length === 1 ? 0 : (i / (coopList.length - 1) - 0.5) * Math.PI * 0.7;
      const px = Math.sin(spread) * (coopList.length === 1 ? 0 : 68);
      const py = 95 + (coopList.length === 1 ? 0 : Math.cos(spread) * 26);
      const color = init.color ?? PLAYER_COLORS[i % PLAYER_COLORS.length];
      players.push(createCoopPlayerState(init.id, init.name, def?.id ?? 'ranger', color, pMaxHp, px, py));
    }
    primaryPlayer = players[0];
  } else {
    primaryPlayer = {
      x: 0,
      y: 95,
      z: 0,
      vx: 0,
      vy: 0,
      radius: 15,
      height: 36,
      hp: playerMaxHp,
      maxHp: playerMaxHp,
      speed: 215,
      facing: 0,
      walkPhase: 0,
      invulnTimer: 0,
      hitFlash: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashMaxCooldown: 2.4,
      dashDirX: 1,
      dashDirY: 0,
      attackCooldown: 0.25,
      attackAnim: 0,
      statuses: []
    };
  }

  return {
    runSeed,
    trainerId,
    heatLevel,
    endlessMode: false,
    victoryReached: false,
    isDailyRun,
    coopMode: coopMode || undefined,
    players,
    activeDayEventOwnerId: null,
    startNightVotes: coopMode ? [] : undefined,
    unlockedSpeciesIds: options.unlockedSpeciesIds ? [...options.unlockedSpeciesIds] : undefined,
    unlockedRelicIds: options.unlockedRelicIds ? [...options.unlockedRelicIds] : undefined,
    unlockedBiomeIds: options.unlockedBiomeIds ? [...options.unlockedBiomeIds] : undefined,
    day: 1,
    phase: 'TITLE',
    phaseTimer: 0,
    phaseDuration: 0,
    time: 0,
    camp,
    player: primaryPlayer,
    companions: [],
    enemies: [],
    projectiles: [],
    zones: [],
    effects: [],
    floatingTexts: [],
    particles: [],
    hitstopTimer: 0,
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
      timber,
      essence
    },
    modifiers,
    relics,
    burstCharge: 0,
    burstMax: 100,
    stats: {
      nightsSurvived: 0,
      enemiesDefeated: 0,
      cardsPicked: 0,
      evolutionsTriggered: 0,
      bossesDefeated: 0,
      score: 0
    },
    gameOverReason: null,
    nextEntityId: 1,
    shakeTimer: 0,
    shakeIntensity: 0
  };
}

export function startRun(state: GameState): void {
  if (state.coopMode && state.players && state.players.length > 0) {
    for (let i = 0; i < state.players.length; i++) {
      const pl = state.players[i];
      const rng = mulberry32(hashSeed(state.runSeed, state.day * 997 + i * 131 + 3));
      pl.draftCards = generateMorningDraftForPlayer(state, pl.id ?? '', rng);
      pl.draftRelics = generateDraftRelicsForPlayer(state, pl.id ?? '', rng);
      pl.draftRerollsUsed = 0;
      pl.draftReady = false;
    }
    state.draftCards = state.player.draftCards ?? [];
    state.draftRelics = state.player.draftRelics ?? [];
    state.draftRerollsUsed = 0;
    state.startNightVotes = [];
  } else {
    const rng = mulberry32(hashSeed(state.runSeed, state.day * 997 + 3));
    state.draftCards = generateMorningDraft(state, rng);
    state.draftRelics = generateDraftRelics(state, rng);
    state.draftRerollsUsed = 0;
  }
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
  state.effects.push(
    acquireEffect({
      id: `fx-${state.nextEntityId++}`,
      kind: 'levelup',
      x: state.camp.x,
      y: state.camp.y,
      z: 0,
      color: '#ffe066',
      radius: 145,
      life: 0.75,
      maxLife: 0.75
    })
  );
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
  state.effects.push(
    acquireEffect({
      id: `fx-${state.nextEntityId++}`,
      kind: 'ring',
      x: state.camp.x,
      y: state.camp.y,
      z: 0,
      color: '#7df0a4',
      radius: 95,
      life: 0.45,
      maxLife: 0.45
    })
  );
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
  systems: readonly SimulationSystem[] = DEFAULT_SIMULATION_SYSTEMS,
  inputsByPlayer?: Record<string, InputState>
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
    inputsByPlayer,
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
