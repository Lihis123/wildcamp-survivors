import { applyDawnCampRecovery, applyDuskCampEffects } from '../camp';
import { generateDraftRelics, generateMorningDraft } from '../cards';
import { generateNightWave } from '../enemies';
import { emitGameEvent } from '../events';
import { generateDynamicMap } from '../mapGen';
import { computeRunScore } from '../meta';
import { releaseProjectile } from '../pool';
import { hashSeed, mulberry32 } from '../rng';
import type { GameState } from '../types';
import { addFloatingText } from './combat';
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
    state.heatLevel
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

  const bonusTimber = 15;
  const bonusEssence = 10 + state.day * 5;
  state.resources.timber += bonusTimber;
  state.resources.essence += bonusEssence;

  state.player.hp = Math.min(state.player.maxHp, state.player.hp + Math.round(state.player.maxHp * 0.25));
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

  state.player.x = 0;
  state.player.y = 95;
  state.player.vx = 0;
  state.player.vy = 0;
  state.rallyPoint = null;
  state.focusTargetId = null;

  const count = state.companions.length;
  for (let i = 0; i < count; i++) {
    const c = state.companions[i];
    const angle = (i / Math.max(1, count)) * Math.PI * 2 + 0.4;
    c.x = Math.cos(angle) * 68;
    c.y = 95 + Math.sin(angle) * 52;
    c.fainted = false;
    c.hp = c.maxHp;
  }

  const draftRng = mulberry32(hashSeed(state.runSeed, state.day * 997 + 3));
  state.draftCards = generateMorningDraft(state, draftRng);
  state.draftRelics = generateDraftRelics(state, draftRng);
  state.draftRerollsUsed = 0;
  state.phase = 'MORNING_DRAFT';
  state.phaseTimer = 0;
  state.phaseDuration = 0;
}

export const phaseSystem: SimulationSystem = {
  name: 'phase',
  phases: ['DAY', 'DUSK', 'NIGHT', 'DAWN'],
  run(state, ctx) {
    if (state.phase === 'DAY') {
      if (state.player.hp <= 0) {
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
      if (state.player.hp <= 0) {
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
