import { applyDawnCampRecovery, applyDuskCampEffects } from '../camp';
import {
  generateDraftRelics,
  generateMorningDraft,
  generateMorningDraftForPlayer,
  generateDraftRelicsForPlayer
} from '../cards';
import { getAlivePlayers, getAllPlayers } from '../coop';
import { generateNightWave } from '../enemies';
import { emitGameEvent } from '../events';
import { generateDynamicMap } from '../mapGen';
import { computeRunScore } from '../meta';
import { releaseProjectile } from '../pool';
import { hashSeed, mulberry32 } from '../rng';
import type { GameState } from '../types';
import { addFloatingText } from './combat';
import { clearAllCompanionGathering } from './companionSystem';
import type { SimulationSystem } from './types';

export const DAY_DURATION = 35;
export const DUSK_DURATION = 2.5;
export const DAWN_DURATION = 2.0;
export const FINAL_ACT_NIGHT = 10;

export function enterDusk(state: GameState): void {
  state.phase = 'DUSK';
  state.phaseTimer = DUSK_DURATION;
  state.phaseDuration = DUSK_DURATION;
  state.activeDayEventId = null;
  state.activeDayEventOwnerId = null;
  state.startNightVotes = [];
  clearAllCompanionGathering(state);
  applyDuskCampEffects(state.camp);
  for (const p of state.map.portals) {
    p.active = true;
  }
  const waveRng = mulberry32(hashSeed(state.runSeed, state.day * 4099 + 91));
  state.wave = generateNightWave(
    state.day,
    state.map,
    waveRng,
    state.wave.activeBuffs,
    state.heatLevel,
    getAllPlayers(state).length
  );
}

export function enterNight(state: GameState): void {
  state.phase = 'NIGHT';
  state.phaseTimer = 0;
  state.phaseDuration = 0;
  emitGameEvent(state, 'onWaveStart', {
    day: state.day,
    waveNumber: state.wave.waveNumber,
    totalEnemies: state.wave.totalEnemies
  });
}

export function enterDawn(state: GameState): void {
  state.stats.nightsSurvived += 1;
  state.phase = 'DAWN';
  state.phaseTimer = DAWN_DURATION;
  state.phaseDuration = DAWN_DURATION;
  for (let i = 0; i < state.projectiles.length; i++) {
    releaseProjectile(state.projectiles[i]);
  }
  state.projectiles = [];
  state.zones = [];
  state.rallyPoint = null;
  state.focusTargetId = null;
  clearAllCompanionGathering(state);

  const bonusTimber = 15;
  const bonusEssence = 10 + state.day * 5;
  state.resources.timber += bonusTimber;
  state.resources.essence += bonusEssence;

  for (const pl of getAllPlayers(state)) {
    pl.rallyPoint = null;
    pl.focusTargetId = null;
    if (state.coopMode && (pl.downed || pl.hp <= 0)) {
      pl.downed = false;
      pl.reviveProgress = 0;
      pl.hp = Math.round(pl.maxHp * 0.5);
    } else {
      pl.hp = Math.min(pl.maxHp, pl.hp + Math.round(pl.maxHp * 0.25));
    }
  }
  for (const c of state.companions) {
    const wasFainted = c.fainted;
    c.fainted = false;
    c.reviveTimer = 0;
    c.hp = c.maxHp;
    if (wasFainted) {
      emitGameEvent(state, 'onRevive', { companion: c, method: 'dawn' });
    }
  }
  if (state.day === FINAL_ACT_NIGHT && !state.endlessMode) {
    state.victoryReached = true;
    state.stats.score = computeRunScore(state);
    state.phase = 'VICTORY';
    state.phaseTimer = 0;
    state.phaseDuration = 0;
    addFloatingText(
      state,
      'ACT 1 CLEARED! VICTORY!',
      state.player.x,
      state.player.y,
      78,
      '#ffe066',
      1.4,
      2.2,
      { priority: 'high' }
    );
    return;
  }

  if (state.endlessMode && state.day > FINAL_ACT_NIGHT && (state.day - FINAL_ACT_NIGHT) % 3 === 0) {
    state.heatLevel += 1;
    addFloatingText(
      state,
      `ENDLESS HEAT UP! (Heat ${state.heatLevel})`,
      state.player.x,
      state.player.y,
      96,
      '#ff9b6b',
      1.28,
      2.0,
      { priority: 'high' }
    );
  }

  addFloatingText(
    state,
    `NIGHT ${state.day} SURVIVED! +${bonusTimber}T +${bonusEssence}E`,
    state.player.x,
    state.player.y,
    70,
    '#ffe066',
    1.32,
    1.8,
    { priority: 'high' }
  );
}

export function continueIntoEndless(state: GameState): boolean {
  if (state.phase !== 'VICTORY') return false;
  state.endlessMode = true;
  state.heatLevel += 1;
  beginNextMorning(state);
  return true;
}

export function beginNextMorning(state: GameState): void {
  state.day += 1;
  applyDawnCampRecovery(state.camp);
  state.map = generateDynamicMap(
    state.runSeed,
    state.day,
    state.map.biome,
    state.unlockedBiomeIds
  );
  state.wave.activeBuffs = [];
  state.startNightVotes = [];
  state.activeDayEventId = null;
  state.activeDayEventOwnerId = null;

  const players = getAllPlayers(state);
  for (let pi = 0; pi < players.length; pi++) {
    const pl = players[pi];
    if (players.length === 1) {
      pl.x = 0;
      pl.y = 95;
    } else {
      const spread = (pi / (players.length - 1) - 0.5) * Math.PI * 0.7;
      pl.x = Math.sin(spread) * 68;
      pl.y = 95 + Math.cos(spread) * 26;
    }
    pl.vx = 0;
    pl.vy = 0;
    pl.rallyPoint = null;
    pl.focusTargetId = null;
    pl.downed = false;
    pl.reviveProgress = 0;
  }
  state.rallyPoint = null;
  state.focusTargetId = null;
  clearAllCompanionGathering(state);

  const count = state.companions.length;
  for (let i = 0; i < count; i++) {
    const c = state.companions[i];
    const owner =
      state.coopMode && c.ownerId ? players.find((pl) => pl.id === c.ownerId) ?? state.player : state.player;
    const angle = (i / Math.max(1, count)) * Math.PI * 2 + 0.4;
    c.x = owner.x + Math.cos(angle) * 60;
    c.y = owner.y + Math.sin(angle) * 44;
    c.fainted = false;
    c.hp = c.maxHp;
  }

  if (state.coopMode && state.players) {
    for (let pi = 0; pi < state.players.length; pi++) {
      const pl = state.players[pi];
      const draftRng = mulberry32(hashSeed(state.runSeed, state.day * 997 + pi * 131 + 3));
      pl.draftCards = generateMorningDraftForPlayer(state, pl.id ?? '', draftRng);
      pl.draftRelics = generateDraftRelicsForPlayer(state, pl.id ?? '', draftRng);
      pl.draftRerollsUsed = 0;
      pl.draftReady = false;
    }
    state.draftCards = state.player.draftCards ?? [];
    state.draftRelics = state.player.draftRelics ?? [];
    state.draftRerollsUsed = 0;
  } else {
    const draftRng = mulberry32(hashSeed(state.runSeed, state.day * 997 + 3));
    state.draftCards = generateMorningDraft(state, draftRng);
    state.draftRelics = generateDraftRelics(state, draftRng);
    state.draftRerollsUsed = 0;
  }

  state.phase = 'MORNING_DRAFT';
  state.phaseTimer = 0;
  state.phaseDuration = 0;
}

export const phaseSystem: SimulationSystem = {
  name: 'phase',
  phases: ['DAY', 'DUSK', 'NIGHT', 'DAWN'],
  run(state, ctx) {
    if (state.phase === 'DAY') {
      const allDown = state.coopMode
        ? getAlivePlayers(state).length === 0
        : state.player.hp <= 0;
      if (allDown) {
        state.phase = 'GAME_OVER';
        state.gameOverReason = 'player';
        state.stats.score = computeRunScore(state);
        return;
      }
      state.phaseTimer -= ctx.dt;
      if (state.phaseTimer <= 0) {
        enterDusk(state);
      }
    } else if (state.phase === 'DUSK') {
      state.phaseTimer -= ctx.dt;
      if (state.phaseTimer <= 0) {
        enterNight(state);
      }
    } else if (state.phase === 'NIGHT') {
      const allDown = state.coopMode
        ? getAlivePlayers(state).length === 0
        : state.player.hp <= 0;
      if (allDown) {
        state.phase = 'GAME_OVER';
        state.gameOverReason = 'player';
        state.stats.score = computeRunScore(state);
        return;
      }
      if (state.camp.hp <= 0) {
        state.phase = 'GAME_OVER';
        state.gameOverReason = 'camp';
        state.stats.score = computeRunScore(state);
        return;
      }
      if (state.wave.spawnQueue.length === 0 && state.enemies.length === 0) {
        enterDawn(state);
      }
    } else if (state.phase === 'DAWN') {
      state.phaseTimer -= ctx.dt;
      if (state.phaseTimer <= 0) {
        beginNextMorning(state);
      }
    }
  }
};
