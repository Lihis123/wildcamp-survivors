import { getAllSpecies } from '../content/index';
import {
  MAX_PARTY_SIZE,
  computeCompanionStats,
  getSpeciesById,
  getStageForLevel
} from './companions';
import { emitGameEvent } from './events';
import { pick, shuffle } from './rng';
import type { CompanionInstance, DraftCard, GameState } from './types';

function makeCard(state: GameState, speciesId: string, cardIdx: number): DraftCard {
  const species = getSpeciesById(speciesId);
  const owned = state.companions.find((c) => c.speciesId === speciesId);

  if (owned) {
    const nextLevel = owned.level + 1;
    const nextStats = computeCompanionStats(species, nextLevel);
    const willEvolve = nextStats.stage > owned.stage;
    return {
      id: `card-d${state.day}-${cardIdx}-${speciesId}`,
      speciesId,
      isUpgrade: true,
      currentLevel: owned.level,
      nextLevel,
      willEvolve,
      currentFormName: owned.formName,
      nextFormName: nextStats.formName,
      nextStage: nextStats.stage,
      element: species.element,
      role: species.role,
      summary: willEvolve
        ? `Evolves to ${nextStats.formName}! HP ${nextStats.maxHp}, DMG ${nextStats.damage}, upgraded attack.`
        : `Lv.${owned.level} → Lv.${nextLevel}: HP ${nextStats.maxHp}, DMG ${nextStats.damage}.`,
      burstName: species.burstName
    };
  }

  const baseStats = computeCompanionStats(species, 1);
  return {
    id: `card-d${state.day}-${cardIdx}-${speciesId}`,
    speciesId,
    isUpgrade: false,
    currentLevel: 0,
    nextLevel: 1,
    willEvolve: false,
    currentFormName: null,
    nextFormName: baseStats.formName,
    nextStage: getStageForLevel(1),
    element: species.element,
    role: species.role,
    summary: `${species.summary} HP ${baseStats.maxHp}, DMG ${baseStats.damage}.`,
    burstName: species.burstName
  };
}

export function generateMorningDraft(state: GameState, rng: () => number): DraftCard[] {
  const allSpecies = getAllSpecies();
  const ownedIds = state.companions.map((c) => c.speciesId);
  const unownedIds = allSpecies
    .map((s) => s.id)
    .filter((id) => !ownedIds.includes(id));

  let chosenIds: string[] = [];

  if (ownedIds.length === 0) {
    // Day 1 starter draft: pick 3 distinct elements for variety
    const shuffled = shuffle(rng, allSpecies);
    const usedElements = new Set<string>();
    for (const s of shuffled) {
      if (chosenIds.length >= 3) break;
      if (!usedElements.has(s.element)) {
        usedElements.add(s.element);
        chosenIds.push(s.id);
      }
    }
    for (const s of shuffled) {
      if (chosenIds.length >= 3) break;
      if (!chosenIds.includes(s.id)) chosenIds.push(s.id);
    }
  } else if (ownedIds.length >= MAX_PARTY_SIZE) {
    chosenIds = shuffle(rng, ownedIds).slice(0, 3);
  } else {
    const weightedOwned: string[] = [];
    for (const comp of state.companions) {
      const weight = comp.level === 2 || comp.level === 4 ? 3 : 1;
      for (let w = 0; w < weight; w++) weightedOwned.push(comp.speciesId);
    }
    const guaranteedUpgrade = pick(rng, weightedOwned);
    chosenIds.push(guaranteedUpgrade);

    const remainingPool = shuffle(
      rng,
      [...unownedIds, ...ownedIds.filter((id) => id !== guaranteedUpgrade)]
    );
    for (const id of remainingPool) {
      if (chosenIds.length >= 3) break;
      if (!chosenIds.includes(id)) chosenIds.push(id);
    }
  }

  return chosenIds.map((id, i) => makeCard(state, id, i));
}

export function createCompanionInstance(
  id: string,
  speciesId: string,
  level: number,
  x: number,
  y: number
): CompanionInstance {
  const species = getSpeciesById(speciesId);
  const stats = computeCompanionStats(species, level);
  return {
    id,
    speciesId,
    element: species.element,
    role: species.role,
    level,
    stage: stats.stage,
    formName: stats.formName,
    x,
    y,
    z: species.hoverZ,
    vx: 0,
    vy: 0,
    radius: stats.radius,
    height: stats.height,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    attackCooldown: 0.25,
    fainted: false,
    reviveTimer: 0,
    facing: 0,
    walkPhase: 0,
    hitFlash: 0,
    attackAnim: 0,
    targetId: null
  };
}

export function applyDraftCard(
  state: GameState,
  cardId: string,
  dayDuration = 35
): boolean {
  const card = state.draftCards.find((c) => c.id === cardId);
  if (!card) return false;

  const existing = state.companions.find((c) => c.speciesId === card.speciesId);
  if (existing) {
    const species = getSpeciesById(existing.speciesId);
    const prevStage = existing.stage;
    const wasFainted = existing.fainted;
    existing.level += 1;
    const stats = computeCompanionStats(species, existing.level);
    existing.stage = stats.stage;
    existing.formName = stats.formName;
    existing.maxHp = stats.maxHp;
    existing.hp = stats.maxHp;
    existing.radius = stats.radius;
    existing.height = stats.height;
    existing.fainted = false;
    existing.reviveTimer = 0;

    if (wasFainted) {
      emitGameEvent(state, 'onRevive', { companion: existing, method: 'upgrade' });
    }

    if (stats.stage > prevStage) {
      state.stats.evolutionsTriggered += 1;
      state.effects.push({
        id: `fx-${state.nextEntityId++}`,
        kind: 'levelup',
        x: existing.x,
        y: existing.y,
        z: 0,
        color: '#ffe066',
        radius: 90,
        life: 0.9,
        maxLife: 0.9
      });
      state.floatingTexts.push({
        id: `ft-${state.nextEntityId++}`,
        text: `EVOLVED! ${existing.formName}`,
        x: existing.x,
        y: existing.y,
        z: existing.height + 24,
        color: '#ffe066',
        scale: 1.35,
        life: 1.6,
        maxLife: 1.6,
        priority: 'high'
      });
    } else {
      state.floatingTexts.push({
        id: `ft-${state.nextEntityId++}`,
        text: `${existing.formName} Lv.${existing.level}!`,
        x: existing.x,
        y: existing.y,
        z: existing.height + 18,
        color: '#b8f2ff',
        scale: 1.15,
        life: 1.25,
        maxLife: 1.25,
        priority: 'high'
      });
    }
  } else {
    if (state.companions.length >= MAX_PARTY_SIZE) return false;
    const slot = state.companions.length;
    const angle = (slot / Math.max(1, MAX_PARTY_SIZE)) * Math.PI * 2 + 0.5;
    const spawnX = state.player.x + Math.cos(angle) * 58;
    const spawnY = state.player.y + Math.sin(angle) * 48;
    const comp = createCompanionInstance(
      `comp-${state.nextEntityId++}`,
      card.speciesId,
      1,
      spawnX,
      spawnY
    );
    state.companions.push(comp);
    state.floatingTexts.push({
      id: `ft-${state.nextEntityId++}`,
      text: `${comp.formName} joined!`,
      x: comp.x,
      y: comp.y,
      z: comp.height + 18,
      color: '#d9ffd0',
      scale: 1.15,
      life: 1.3,
      maxLife: 1.3,
      priority: 'high'
    });
  }

  state.stats.cardsPicked += 1;
  state.draftCards = [];
  state.phase = 'DAY';
  state.phaseTimer = dayDuration;
  state.phaseDuration = dayDuration;
  emitGameEvent(state, 'onDayStart', { day: state.day, biome: state.map.biome });
  return true;
}
