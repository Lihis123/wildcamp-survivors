import { getAllRelics, getAllSpecies, getRelicDef } from '../content/index';
import {
  MAX_PARTY_SIZE,
  computeCompanionStats,
  getSpeciesById,
  getStageForLevel
} from './companions';
import {
  areAllConnectedPlayersDraftReady,
  getMaxPartySizeForPlayer,
  getPlayerById,
  getPlayerCompanions
} from './coop';
import { emitGameEvent } from './events';
import { acquireEffect, acquireFloatingText } from './pool';
import { hashSeed, mulberry32, pick, shuffle } from './rng';
import type {
  CompanionInstance,
  DraftCard,
  EvolutionBranch,
  GameState,
  PlayerState,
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

export function getDraftRerollCostForPlayer(state: GameState, playerId: string): number {
  const player = getPlayerById(state, playerId);
  const used = player ? (player.draftRerollsUsed ?? 0) : state.draftRerollsUsed;
  return DRAFT_REROLL_BASE_COST + used * DRAFT_REROLL_STEP;
}

function makeCard(
  state: GameState,
  speciesId: string,
  cardIdx: number,
  branchOverride?: EvolutionBranch,
  ownerId?: string
): DraftCard {
  const species = getSpeciesById(speciesId);
  const ownedList = state.coopMode && ownerId ? getPlayerCompanions(state, ownerId) : state.companions;
  const owned = ownedList.find((c) => c.speciesId === speciesId);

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

export function generateDraftRelics(
  state: GameState,
  rng: () => number,
  ownedCountOverride?: number
): RelicId[] {
  const count = ownedCountOverride ?? state.companions.length;
  const maxParty = state.coopMode ? getMaxPartySizeForPlayer(state) : MAX_PARTY_SIZE;
  const shouldOffer = count >= maxParty || (state.day >= 2 && state.day % 2 === 0);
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

export function generateDraftRelicsForPlayer(
  state: GameState,
  playerId: string,
  rng: () => number
): RelicId[] {
  const ownedCount = getPlayerCompanions(state, playerId).length;
  return generateDraftRelics(state, rng, ownedCount);
}

function generateDraftForRoster(
  state: GameState,
  roster: readonly CompanionInstance[],
  banishedList: readonly string[],
  maxPartySize: number,
  rng: () => number,
  ownerId?: string
): DraftCard[] {
  const registered = getAllSpecies();
  const allowed = state.unlockedSpeciesIds ? new Set(state.unlockedSpeciesIds) : null;
  const eligible = allowed ? registered.filter((s) => allowed.has(s.id)) : registered;
  const allSpecies = eligible.length >= 3 ? eligible : registered;
  const ownedIds = roster.map((c) => c.speciesId);
  const banished = new Set(banishedList);
  const filteredUnowned = allSpecies
    .map((s) => s.id)
    .filter((id) => !ownedIds.includes(id) && !banished.has(id));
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
  } else if (ownedIds.length >= maxPartySize) {
    chosenIds = shuffle(rng, ownedIds).slice(0, 3);
  } else {
    const weightedOwned: string[] = [];
    for (const comp of roster) {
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

  const cards: DraftCard[] = [];
  const branchComp = roster.find(
    (c) =>
      c.level === 4 &&
      chosenIds.includes(c.speciesId) &&
      Boolean(getSpeciesById(c.speciesId).altStage3)
  );
  if (branchComp) {
    cards.push(makeCard(state, branchComp.speciesId, 0, 'a', ownerId));
    cards.push(makeCard(state, branchComp.speciesId, 1, 'b', ownerId));
    const otherId = chosenIds.find((id) => id !== branchComp.speciesId);
    if (otherId) {
      cards.push(makeCard(state, otherId, 2, undefined, ownerId));
    }
    return cards;
  }

  return chosenIds.map((id, i) => makeCard(state, id, i, undefined, ownerId));
}

export function generateMorningDraft(state: GameState, rng: () => number): DraftCard[] {
  return generateDraftForRoster(
    state,
    state.companions,
    state.banishedSpeciesIds ?? [],
    MAX_PARTY_SIZE,
    rng
  );
}

export function generateMorningDraftForPlayer(
  state: GameState,
  playerId: string,
  rng: () => number
): DraftCard[] {
  const player = getPlayerById(state, playerId);
  const roster = getPlayerCompanions(state, playerId);
  const banished = player?.banishedSpeciesIds ?? [];
  return generateDraftForRoster(
    state,
    roster,
    banished,
    getMaxPartySizeForPlayer(state),
    rng,
    playerId
  );
}

export function createCompanionInstance(
  id: string,
  speciesId: string,
  level: number,
  x: number,
  y: number,
  evolutionBranch?: EvolutionBranch,
  ownerId?: string
): CompanionInstance {
  const species = getSpeciesById(speciesId);
  const stats = computeCompanionStats(species, level, evolutionBranch);
  return {
    id,
    ownerId,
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
    gathering: false,
    statuses: []
  };
}

function finalizeDayIfReady(state: GameState, dayDuration: number): void {
  if (!state.coopMode) {
    state.draftCards = [];
    state.draftRelics = [];
    state.draftRerollsUsed = 0;
    state.phase = 'DAY';
    state.phaseTimer = dayDuration;
    state.phaseDuration = dayDuration;
    emitGameEvent(state, 'onDayStart', { day: state.day, biome: state.map.biome });
    return;
  }

  state.draftCards = state.player.draftCards ?? [];
  state.draftRelics = state.player.draftRelics ?? [];
  state.draftRerollsUsed = state.player.draftRerollsUsed ?? 0;

  if (areAllConnectedPlayersDraftReady(state)) {
    for (const pl of state.players ?? []) {
      pl.draftCards = [];
      pl.draftRelics = [];
      pl.draftRerollsUsed = 0;
      pl.draftReady = false;
    }
    state.draftCards = [];
    state.draftRelics = [];
    state.draftRerollsUsed = 0;
    state.startNightVotes = [];
    state.phase = 'DAY';
    state.phaseTimer = dayDuration;
    state.phaseDuration = dayDuration;
    emitGameEvent(state, 'onDayStart', { day: state.day, biome: state.map.biome });
  }
}

function applyCardToOwner(
  state: GameState,
  card: DraftCard,
  owner: PlayerState,
  dayDuration: number
): boolean {
  const isCoop = Boolean(state.coopMode);
  const ownerId = isCoop ? owner.id : undefined;
  const maxParty = isCoop ? getMaxPartySizeForPlayer(state) : MAX_PARTY_SIZE;
  const roster = isCoop && ownerId ? getPlayerCompanions(state, ownerId) : state.companions;
  const existing = roster.find((c) => c.speciesId === card.speciesId);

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
    if (roster.length >= maxParty) return false;
    const slot = roster.length;
    const angle = (slot / Math.max(1, maxParty)) * Math.PI * 2 + 0.5;
    const spawnX = owner.x + Math.cos(angle) * 58;
    const spawnY = owner.y + Math.sin(angle) * 48;
    const comp = createCompanionInstance(
      `comp-${state.nextEntityId++}`,
      card.speciesId,
      1,
      spawnX,
      spawnY,
      undefined,
      ownerId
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
  if (isCoop) {
    owner.draftCards = [];
    owner.draftRelics = [];
    owner.draftRerollsUsed = 0;
    owner.draftReady = true;
  }
  finalizeDayIfReady(state, dayDuration);
  return true;
}

export function applyDraftCard(
  state: GameState,
  cardId: string,
  dayDuration = 35
): boolean {
  const card = state.draftCards.find((c) => c.id === cardId);
  if (!card) return false;
  return applyCardToOwner(state, card, state.player, dayDuration);
}

export function pickDraftCardForPlayer(
  state: GameState,
  playerId: string,
  cardId: string,
  dayDuration = 35
): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  if (!state.coopMode) return applyDraftCard(state, cardId, dayDuration);
  const player = getPlayerById(state, playerId);
  if (!player || player.draftReady) return false;
  const card = (player.draftCards ?? []).find((c) => c.id === cardId);
  if (!card) return false;
  return applyCardToOwner(state, card, player, dayDuration);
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

export function rerollMorningDraftForPlayer(state: GameState, playerId: string): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  if (!state.coopMode) return rerollMorningDraft(state);
  const player = getPlayerById(state, playerId);
  if (!player || player.draftReady) return false;
  const cost = getDraftRerollCostForPlayer(state, playerId);
  if (state.resources.essence < cost) return false;

  state.resources.essence -= cost;
  const nextUsed = (player.draftRerollsUsed ?? 0) + 1;
  player.draftRerollsUsed = nextUsed;
  const playerIdx = (state.players ?? []).indexOf(player);
  const rng = mulberry32(
    hashSeed(state.runSeed, state.day * 997 + Math.max(0, playerIdx) * 131 + nextUsed * 313 + 7)
  );
  player.draftCards = generateMorningDraftForPlayer(state, playerId, rng);
  player.draftRelics = generateDraftRelicsForPlayer(state, playerId, rng);
  if (player === state.player) {
    state.draftCards = player.draftCards;
    state.draftRelics = player.draftRelics;
    state.draftRerollsUsed = nextUsed;
  }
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

export function banishDraftSpeciesForPlayer(
  state: GameState,
  playerId: string,
  speciesId: string
): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  if (!state.coopMode) return banishDraftSpecies(state, speciesId);
  const player = getPlayerById(state, playerId);
  if (!player || player.draftReady) return false;
  if (!player.banishedSpeciesIds) player.banishedSpeciesIds = [];
  if (player.banishedSpeciesIds.length >= MAX_BANISHES_PER_RUN) return false;
  if (getPlayerCompanions(state, playerId).some((c) => c.speciesId === speciesId)) return false;
  if (player.banishedSpeciesIds.includes(speciesId)) return false;

  player.banishedSpeciesIds.push(speciesId);
  const cards = player.draftCards ?? [];
  const idx = cards.findIndex((c) => c.speciesId === speciesId && !c.isUpgrade);
  if (idx !== -1) {
    const existingIds = new Set(cards.map((c) => c.speciesId));
    const banished = new Set(player.banishedSpeciesIds);
    const replacement = getAllSpecies().find(
      (s) => !existingIds.has(s.id) && !banished.has(s.id)
    );
    if (replacement) {
      cards[idx] = makeCard(state, replacement.id, idx + 10, undefined, playerId);
    } else {
      cards.splice(idx, 1);
    }
  }
  if (player === state.player) {
    state.draftCards = cards;
  }
  return true;
}

export function skipMorningDraft(state: GameState, dayDuration = 35): boolean {
  if (state.phase !== 'MORNING_DRAFT' || state.companions.length === 0) return false;
  state.resources.timber += DRAFT_SKIP_TIMBER;
  state.resources.essence += DRAFT_SKIP_ESSENCE;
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
  finalizeDayIfReady(state, dayDuration);
  return true;
}

export function skipMorningDraftForPlayer(
  state: GameState,
  playerId: string,
  dayDuration = 35
): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  if (!state.coopMode) return skipMorningDraft(state, dayDuration);
  const player = getPlayerById(state, playerId);
  if (!player || player.draftReady) return false;
  if (getPlayerCompanions(state, playerId).length === 0) return false;

  state.resources.timber += DRAFT_SKIP_TIMBER;
  state.resources.essence += DRAFT_SKIP_ESSENCE;
  player.draftCards = [];
  player.draftRelics = [];
  player.draftRerollsUsed = 0;
  player.draftReady = true;
  state.floatingTexts.push(
    acquireFloatingText({
      id: `ft-${state.nextEntityId++}`,
      text: `SKIPPED! +${DRAFT_SKIP_TIMBER}T +${DRAFT_SKIP_ESSENCE}E`,
      x: player.x,
      y: player.y,
      z: player.height + 24,
      color: '#ffe066',
      scale: 1.18,
      life: 1.3,
      maxLife: 1.3,
      priority: 'high'
    })
  );
  finalizeDayIfReady(state, dayDuration);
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
  finalizeDayIfReady(state, dayDuration);
  return true;
}

export function pickDraftRelicForPlayer(
  state: GameState,
  playerId: string,
  relicId: RelicId,
  dayDuration = 35
): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  if (!state.coopMode) return pickDraftRelic(state, relicId, dayDuration);
  const player = getPlayerById(state, playerId);
  if (!player || player.draftReady) return false;
  if (!(player.draftRelics ?? []).includes(relicId)) return false;
  const def = getRelicDef(relicId);
  if (!def) return false;
  if (!state.relics.includes(relicId)) {
    state.relics.push(relicId);
  }
  player.draftCards = [];
  player.draftRelics = [];
  player.draftRerollsUsed = 0;
  player.draftReady = true;
  state.floatingTexts.push(
    acquireFloatingText({
      id: `ft-${state.nextEntityId++}`,
      text: `RELIC: ${def.name}!`,
      x: player.x,
      y: player.y,
      z: player.height + 24,
      color: '#ffe066',
      scale: 1.25,
      life: 1.4,
      maxLife: 1.4,
      priority: 'high'
    })
  );
  finalizeDayIfReady(state, dayDuration);
  return true;
}

export function autoCompletePendingDrafts(state: GameState, dayDuration = 35): boolean {
  if (!state.coopMode || state.phase !== 'MORNING_DRAFT' || !state.players) return false;
  let progressed = false;
  for (const pl of state.players) {
    if (pl.draftReady || !pl.id) continue;
    const firstCard = pl.draftCards?.[0];
    if (firstCard) {
      if (pickDraftCardForPlayer(state, pl.id, firstCard.id, dayDuration)) {
        progressed = true;
      }
    } else {
      pl.draftReady = true;
      progressed = true;
    }
    if (state.phase !== 'MORNING_DRAFT') break;
  }
  if (state.phase === 'MORNING_DRAFT') {
    finalizeDayIfReady(state, dayDuration);
  }
  return progressed;
}

