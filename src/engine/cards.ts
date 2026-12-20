import { getAllRelics, getAllSpecies, getRelicDef } from '../content/index';
import {
  MAX_PARTY_SIZE,
  computeCompanionStats,
  getSpeciesById,
  getStageForLevel
} from './companions';
import { emitGameEvent } from './events';
import { acquireEffect, acquireFloatingText } from './pool';
import { hashSeed, mulberry32, pick, shuffle } from './rng';
import type {
  CompanionInstance,
  DraftCard,
  EvolutionBranch,
  GameState,
  RelicId
} from './types';

export const DRAFT_REROLL_BASE_COST = 12;
export const DRAFT_REROLL_STEP = 8;
export const MAX_BANISHES_PER_RUN = 3;
export const DRAFT_SKIP_TIMBER = 20;
export const DRAFT_SKIP_ESSENCE = 15;

export function getDraftRerollCost(state: GameState): number {
  return DRAFT_REROLL_BASE_COST + state.draftRerollsUsed * DRAFT_REROLL_STEP;
}

function makeCard(
  state: GameState,
  speciesId: string,
  cardIdx: number,
  branchOverride?: EvolutionBranch
): DraftCard {
  const species = getSpeciesById(speciesId);
  const owned = state.companions.find((c) => c.speciesId === speciesId);

  if (owned) {
    const nextLevel = owned.level + 1;
    const isBranching = nextLevel === 5 && Boolean(species.altStage3);
    const branch: EvolutionBranch | undefined =
      branchOverride ?? (isBranching ? 'a' : owned.evolutionBranch);
    const nextStats = computeCompanionStats(species, nextLevel, branch);
    const willEvolve = nextStats.stage > owned.stage;
    const alt = branch === 'b' && species.altStage3 ? species.altStage3 : undefined;
    return {
      id: `card-d${state.day}-${cardIdx}-${speciesId}${branch ? `-${branch}` : ''}`,
      speciesId,
      isUpgrade: true,
      currentLevel: owned.level,
      nextLevel,
      willEvolve,
      currentFormName: owned.formName,
      nextFormName: nextStats.formName,
      nextStage: nextStats.stage,
      evolutionBranch: branch,
      element: species.element,
      role: species.role,
      summary: willEvolve
        ? alt
          ? `Branch B → ${alt.formName}! ${alt.summary} HP ${nextStats.maxHp}, DMG ${nextStats.damage}.`
          : `Evolves to ${nextStats.formName}! HP ${nextStats.maxHp}, DMG ${nextStats.damage}, upgraded attack.`
        : `Lv.${owned.level} → Lv.${nextLevel}: HP ${nextStats.maxHp}, DMG ${nextStats.damage}.`,
      burstName: alt ? alt.burstName : species.burstName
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

export function generateDraftRelics(state: GameState, rng: () => number): RelicId[] {
  const shouldOffer =
    state.companions.length >= MAX_PARTY_SIZE || (state.day >= 2 && state.day % 2 === 0);
  if (!shouldOffer) return [];
  const owned = new Set(state.relics);
  const allowed = state.unlockedRelicIds ? new Set(state.unlockedRelicIds) : null;
  const unowned = getAllRelics().filter(
    (r) => !owned.has(r.id) && (!allowed || allowed.has(r.id))
  );
  if (unowned.length === 0) return [];
  return shuffle(rng, unowned)
    .slice(0, 2)
    .map((r) => r.id);
}

export function generateMorningDraft(state: GameState, rng: () => number): DraftCard[] {
  const registered = getAllSpecies();
  const allowed = state.unlockedSpeciesIds ? new Set(state.unlockedSpeciesIds) : null;
  const eligible = allowed ? registered.filter((s) => allowed.has(s.id)) : registered;
  const allSpecies = eligible.length >= 3 ? eligible : registered;
  const ownedIds = state.companions.map((c) => c.speciesId);
  const banished = new Set(state.banishedSpeciesIds ?? []);
  const filteredUnowned = allSpecies
    .map((s) => s.id)
    .filter((id) => !ownedIds.includes(id) && !banished.has(id));
  // Fallback if every unowned species was banished
  const unownedIds =
    filteredUnowned.length > 0
      ? filteredUnowned
      : allSpecies.map((s) => s.id).filter((id) => !ownedIds.includes(id));

  let chosenIds: string[] = [];

  if (ownedIds.length === 0) {
    const starterPool = allSpecies.filter((s) => !banished.has(s.id));
    const pool = starterPool.length >= 3 ? starterPool : allSpecies;
    const shuffled = shuffle(rng, pool);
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

  // Branching Stage-3 evolution offer: if an offered owned companion is at Lv.4 with altStage3,
  // present BOTH Path A and Path B in the 3-card draft!
  const cards: DraftCard[] = [];
  const branchComp = state.companions.find(
    (c) =>
      c.level === 4 &&
      chosenIds.includes(c.speciesId) &&
      Boolean(getSpeciesById(c.speciesId).altStage3)
  );
  if (branchComp) {
    cards.push(makeCard(state, branchComp.speciesId, 0, 'a'));
    cards.push(makeCard(state, branchComp.speciesId, 1, 'b'));
    const otherId = chosenIds.find((id) => id !== branchComp.speciesId);
    if (otherId) {
      cards.push(makeCard(state, otherId, 2));
    }
    return cards;
  }

  return chosenIds.map((id, i) => makeCard(state, id, i));
}

export function createCompanionInstance(
  id: string,
  speciesId: string,
  level: number,
  x: number,
  y: number,
  evolutionBranch?: EvolutionBranch
): CompanionInstance {
  const species = getSpeciesById(speciesId);
  const stats = computeCompanionStats(species, level, evolutionBranch);
  return {
    id,
    speciesId,
    element: species.element,
    role: species.role,
    level,
    stage: stats.stage,
    evolutionBranch,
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
    targetId: null,
    statuses: []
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
    if (existing.level >= 5 && card.evolutionBranch) {
      existing.evolutionBranch = card.evolutionBranch;
    }
    const stats = computeCompanionStats(species, existing.level, existing.evolutionBranch);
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
      state.effects.push(
        acquireEffect({
          id: `fx-${state.nextEntityId++}`,
          kind: 'levelup',
          x: existing.x,
          y: existing.y,
          z: 0,
          color: '#ffe066',
          radius: 90,
          life: 0.9,
          maxLife: 0.9
        })
      );
      state.floatingTexts.push(
        acquireFloatingText({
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
        })
      );
    } else {
      state.floatingTexts.push(
        acquireFloatingText({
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
        })
      );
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
    state.floatingTexts.push(
      acquireFloatingText({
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
      })
    );
  }

  state.stats.cardsPicked += 1;
  state.draftCards = [];
  state.draftRelics = [];
  state.draftRerollsUsed = 0;
  state.phase = 'DAY';
  state.phaseTimer = dayDuration;
  state.phaseDuration = dayDuration;
  emitGameEvent(state, 'onDayStart', { day: state.day, biome: state.map.biome });
  return true;
}

export function rerollMorningDraft(state: GameState): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  const cost = getDraftRerollCost(state);
  if (state.resources.essence < cost) return false;

  state.resources.essence -= cost;
  state.draftRerollsUsed += 1;
  const rng = mulberry32(
    hashSeed(state.runSeed, state.day * 997 + state.draftRerollsUsed * 313 + 7)
  );
  state.draftCards = generateMorningDraft(state, rng);
  state.draftRelics = generateDraftRelics(state, rng);
  return true;
}

export function banishDraftSpecies(state: GameState, speciesId: string): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  if (state.banishedSpeciesIds.length >= MAX_BANISHES_PER_RUN) return false;
  if (state.companions.some((c) => c.speciesId === speciesId)) return false;
  if (state.banishedSpeciesIds.includes(speciesId)) return false;

  state.banishedSpeciesIds.push(speciesId);
  const idx = state.draftCards.findIndex((c) => c.speciesId === speciesId && !c.isUpgrade);
  if (idx !== -1) {
    const existingIds = new Set(state.draftCards.map((c) => c.speciesId));
    const banished = new Set(state.banishedSpeciesIds);
    const replacement = getAllSpecies().find(
      (s) => !existingIds.has(s.id) && !banished.has(s.id)
    );
    if (replacement) {
      state.draftCards[idx] = makeCard(state, replacement.id, idx + 10);
    } else {
      state.draftCards.splice(idx, 1);
    }
  }
  return true;
}

export function skipMorningDraft(state: GameState, dayDuration = 35): boolean {
  if (state.phase !== 'MORNING_DRAFT' || state.companions.length === 0) return false;
  state.resources.timber += DRAFT_SKIP_TIMBER;
  state.resources.essence += DRAFT_SKIP_ESSENCE;
  state.draftCards = [];
  state.draftRelics = [];
  state.draftRerollsUsed = 0;
  state.phase = 'DAY';
  state.phaseTimer = dayDuration;
  state.phaseDuration = dayDuration;
  state.floatingTexts.push(
    acquireFloatingText({
      id: `ft-${state.nextEntityId++}`,
      text: `SKIPPED! +${DRAFT_SKIP_TIMBER}T +${DRAFT_SKIP_ESSENCE}E`,
      x: state.player.x,
      y: state.player.y,
      z: state.player.height + 24,
      color: '#ffe066',
      scale: 1.18,
      life: 1.3,
      maxLife: 1.3,
      priority: 'high'
    })
  );
  emitGameEvent(state, 'onDayStart', { day: state.day, biome: state.map.biome });
  return true;
}

export function pickDraftRelic(state: GameState, relicId: RelicId, dayDuration = 35): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  if (!state.draftRelics.includes(relicId)) return false;
  const def = getRelicDef(relicId);
  if (!def) return false;
  if (!state.relics.includes(relicId)) {
    state.relics.push(relicId);
  }
  state.draftCards = [];
  state.draftRelics = [];
  state.draftRerollsUsed = 0;
  state.phase = 'DAY';
  state.phaseTimer = dayDuration;
  state.phaseDuration = dayDuration;
  state.floatingTexts.push(
    acquireFloatingText({
      id: `ft-${state.nextEntityId++}`,
      text: `RELIC: ${def.name}!`,
      x: state.player.x,
      y: state.player.y,
      z: state.player.height + 24,
      color: '#ffe066',
      scale: 1.25,
      life: 1.4,
      maxLife: 1.4,
      priority: 'high'
    })
  );
  emitGameEvent(state, 'onDayStart', { day: state.day, biome: state.map.biome });
  return true;
}
