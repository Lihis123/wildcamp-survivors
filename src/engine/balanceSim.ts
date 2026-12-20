import { MAX_PARTY_SIZE } from './companions';
import { onGameEvent } from './events';
import {
  FIXED_DT,
  buyCampUpgrade,
  continueIntoEndless,
  createEmptyInput,
  createNewGame,
  pickDraftCard,
  pickDraftRelic,
  repairCamp,
  resolveDayEventOption,
  startRun,
  stepSimulation
} from './simulation';
import { applyObstacleAvoidance } from './systems/collision';
import type { CampUpgradeId, DraftCard, GameState, InputState } from './types';

export interface SimRunOptions {
  maxNights?: number;
  maxTicks?: number;
}

export interface SimRunResult {
  seed: number;
  nightsSurvived: number;
  enemiesDefeated: number;
  campLevel: number;
  reason: 'player' | 'camp' | 'survivedMax' | 'timeout';
  damageBySpecies: Record<string, number>;
  damageByElement: Record<string, number>;
  campDamageDealt: number;
  pickedSpecies: string[];
  evolutionsTriggered: number;
}

export interface SpeciesBalanceRow {
  speciesId: string;
  picks: number;
  totalDamage: number;
  avgDamagePerPick: number;
  avgNightsWhenPicked: number;
}

export interface ElementBalanceRow {
  element: string;
  totalDamage: number;
  sharePct: number;
}

export interface SimBatchOptions {
  seeds: number;
  startSeed?: number;
  maxNights?: number;
  maxTicksPerRun?: number;
}

export interface SimBatchReport {
  seedsRun: number;
  startSeed: number;
  maxNights: number;
  nights: {
    min: number;
    median: number;
    mean: number;
    p90: number;
    max: number;
  };
  lossReasons: {
    player: number;
    camp: number;
    survivedMax: number;
    timeout: number;
  };
  avgKills: number;
  avgCampLevel: number;
  avgEvolutions: number;
  campDamageDealtTotal: number;
  speciesRows: SpeciesBalanceRow[];
  elementRows: ElementBalanceRow[];
  runs: SimRunResult[];
}

function chooseDraftCard(state: GameState): DraftCard {
  const ownedElements = new Set(state.companions.map((c) => c.element));
  const partyFull = state.companions.length >= MAX_PARTY_SIZE;

  let best = state.draftCards[0];
  let bestScore = -Infinity;

  for (const card of state.draftCards) {
    let score = 0;
    if (card.willEvolve) score += 100;
    if (!card.isUpgrade && !partyFull) {
      score += ownedElements.has(card.element) ? 35 : 65;
    } else if (card.isUpgrade) {
      score += 40 + card.nextLevel * 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = card;
    }
  }
  return best;
}

const UPGRADE_ORDER: readonly CampUpgradeId[] = [
  'watchtower',
  'palisade',
  'totem',
  'hearth'
];

function runDayCampManagement(state: GameState): void {
  if (state.camp.hp < state.camp.maxHp * 0.7) {
    repairCamp(state);
  }
  // Buy affordable upgrades following balanced priority order
  for (let pass = 0; pass < 3; pass++) {
    let bought = false;
    for (const id of UPGRADE_ORDER) {
      if (buyCampUpgrade(state, id)) {
        bought = true;
      }
    }
    if (!bought) break;
  }
}

function steerToward(
  state: GameState,
  input: InputState,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  avoidObstacles = false
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const d = Math.hypot(dx, dy);
  if (d > 10) {
    let mx = dx / d;
    let my = dy / d;
    if (avoidObstacles) {
      const steered = applyObstacleAvoidance(state, state.player, mx, my, false, 24);
      const sLen = Math.hypot(steered.x, steered.y);
      if (sLen > 1e-3) {
        mx = steered.x / sLen;
        my = steered.y / sLen;
      }
    }
    input.moveX = mx;
    input.moveY = my;
  }
}

function buildBotInput(state: GameState): InputState {
  const input = createEmptyInput();

  if (state.phase === 'DAY') {
    runDayCampManagement(state);

    // 1. Capture uncaptured shrines (prefer ones matching owned companion elements)
    const ownedEls = new Set(state.companions.map((c) => c.element));
    const uncaptured = state.map.shrines.filter((s) => !s.captured);
    if (uncaptured.length > 0) {
      uncaptured.sort((a, b) => {
        const aMatch = ownedEls.has(a.element) ? 0 : 1;
        const bMatch = ownedEls.has(b.element) ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
        return (
          Math.hypot(a.x - state.player.x, a.y - state.player.y) -
          Math.hypot(b.x - state.player.x, b.y - state.player.y)
        );
      });
      const shrine = uncaptured[0];
      steerToward(state, input, state.player.x, state.player.y, shrine.x, shrine.y, true);
      return input;
    }

    // 2. Grab nearby uncollected pickups
    const pickups = state.map.pickups.filter((p) => !p.collected);
    if (pickups.length > 0) {
      pickups.sort(
        (a, b) =>
          Math.hypot(a.x - state.player.x, a.y - state.player.y) -
          Math.hypot(b.x - state.player.x, b.y - state.player.y)
      );
      const nearest = pickups[0];
      const d = Math.hypot(nearest.x - state.player.x, nearest.y - state.player.y);
      if (d < 480) {
        steerToward(state, input, state.player.x, state.player.y, nearest.x, nearest.y, true);
        return input;
      }
    }

    // 3. Done exploring early — start night for bonus Burst charge
    input.startNightPressed = true;
    return input;
  }

  if (state.phase === 'DUSK') {
    steerToward(state, input, state.player.x, state.player.y, 0, 95, true);
    if (state.rallyPoint) input.recallPressed = true;
    return input;
  }

  if (state.phase === 'NIGHT') {
    // Kite away from closest enemy threatening trainer
    let closestEnemy = null;
    let closestPlayerDist = Infinity;
    let campThreat = null;
    let closestCampDist = Infinity;
    let hasBoss = false;

    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      if (e.isBoss) hasBoss = true;
      const dp = Math.hypot(e.x - state.player.x, e.y - state.player.y);
      if (dp < closestPlayerDist) {
        closestPlayerDist = dp;
        closestEnemy = e;
      }
      const dc = Math.hypot(e.x - state.camp.x, e.y - state.camp.y);
      if (dc < closestCampDist) {
        closestCampDist = dc;
        campThreat = e;
      }
    }

    if (closestEnemy && closestPlayerDist < 65) {
      const dx = state.player.x - closestEnemy.x;
      const dy = state.player.y - closestEnemy.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      // Bias slightly back toward camp so the trainer orbits instead of fleeing to border
      input.moveX = dx / d - state.player.x * 0.0015;
      input.moveY = dy / d - state.player.y * 0.0015;
      if (closestPlayerDist < 45 && state.player.dashCooldown <= 0) {
        input.dashPressed = true;
      }
    } else {
      const fainted = state.companions.find((c) => c.fainted);
      if (fainted && closestPlayerDist > 85) {
        steerToward(state, input, state.player.x, state.player.y, fainted.x, fainted.y, true);
      } else {
        steerToward(state, input, state.player.x, state.player.y, 0, 85, true);
      }
    }

    // Rally squad onto closest threat to camp if one gets close
    if (campThreat && closestCampDist < 280) {
      const shouldMoveRally =
        !state.rallyPoint ||
        Math.hypot(state.rallyPoint.x - campThreat.x, state.rallyPoint.y - campThreat.y) > 95;
      if (shouldMoveRally) {
        input.rallyWorldPos = { x: campThreat.x, y: campThreat.y };
      }
    } else if (state.rallyPoint) {
      input.recallPressed = true;
    }

    // Fire Synergy Burst when charged and impactful
    if (
      state.burstCharge >= state.burstMax &&
      (state.enemies.length >= 3 || hasBoss) &&
      state.companions.some((c) => !c.fainted)
    ) {
      input.burstPressed = true;
    }
  }

  return input;
}

export function runHeadlessRun(seed: number, options: SimRunOptions = {}): SimRunResult {
  const maxNights = options.maxNights ?? 12;
  const maxTicks = options.maxTicks ?? 60 * 60 * 12; // 12 simulated minutes safety cap

  const state = createNewGame(seed);
  const damageBySpecies: Record<string, number> = {};
  const damageByElement: Record<string, number> = {};
  let campDamageDealt = 0;

  const unsubHit = onGameEvent(state, 'onHit', (_s, payload) => {
    if (payload.targetKind !== 'enemy') return;
    damageByElement[payload.attackerElement] =
      (damageByElement[payload.attackerElement] ?? 0) + payload.finalDamage;
    if (payload.sourceSpeciesId) {
      damageBySpecies[payload.sourceSpeciesId] =
        (damageBySpecies[payload.sourceSpeciesId] ?? 0) + payload.finalDamage;
    } else if (payload.sourceId === 'camp' || payload.sourceId?.startsWith('camp-tower')) {
      campDamageDealt += payload.finalDamage;
    }
  });

  startRun(state);
  let ticks = 0;
  let reason: SimRunResult['reason'] = 'timeout';

  try {
    while (ticks < maxTicks) {
      if (state.phase === 'GAME_OVER') {
        reason = state.gameOverReason ?? 'player';
        break;
      }
      if (state.phase === 'VICTORY') {
        if (state.stats.nightsSurvived >= maxNights) {
          reason = 'survivedMax';
          break;
        }
        continueIntoEndless(state);
        continue;
      }
      if (state.stats.nightsSurvived >= maxNights) {
        reason = 'survivedMax';
        break;
      }
      if (state.phase === 'MORNING_DRAFT') {
        if (state.companions.length >= MAX_PARTY_SIZE && state.draftRelics.length > 0) {
          pickDraftRelic(state, state.draftRelics[0]);
        } else {
          const card = chooseDraftCard(state);
          pickDraftCard(state, card.id);
        }
        continue;
      }
      if (state.activeDayEventId) {
        const ev = state.map.dayEvents.find((d) => d.id === state.activeDayEventId);
        if (ev && ev.options.length > 0) {
          const affordable = ev.options.find(
            (o) =>
              state.resources.timber >= (o.costTimber ?? 0) &&
              state.resources.essence >= (o.costEssence ?? 0)
          );
          resolveDayEventOption(state, (affordable ?? ev.options[ev.options.length - 1]).id);
        } else {
          state.activeDayEventId = null;
        }
      }
      const input = buildBotInput(state);
      stepSimulation(state, input, FIXED_DT);
      ticks++;
    }
  } finally {
    unsubHit();
  }

  return {
    seed,
    nightsSurvived: state.stats.nightsSurvived,
    enemiesDefeated: state.stats.enemiesDefeated,
    campLevel: state.camp.level,
    reason,
    damageBySpecies,
    damageByElement,
    campDamageDealt,
    pickedSpecies: state.companions.map((c) => c.speciesId),
    evolutionsTriggered: state.stats.evolutionsTriggered
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

export function runBalanceBatch(options: SimBatchOptions): SimBatchReport {
  const seeds = Math.max(1, Math.floor(options.seeds));
  const startSeed = options.startSeed ?? 1000;
  const maxNights = options.maxNights ?? 12;

  const runs: SimRunResult[] = [];
  for (let i = 0; i < seeds; i++) {
    runs.push(
      runHeadlessRun(startSeed + i * 7919, {
        maxNights,
        maxTicks: options.maxTicksPerRun
      })
    );
  }

  const nightsArr = runs.map((r) => r.nightsSurvived).sort((a, b) => a - b);
  const sumNights = nightsArr.reduce((a, b) => a + b, 0);

  const lossReasons = { player: 0, camp: 0, survivedMax: 0, timeout: 0 };
  let totalKills = 0;
  let totalCampLevel = 0;
  let totalEvolutions = 0;
  let campDamageDealtTotal = 0;

  const speciesStats = new Map<string, { picks: number; totalDmg: number; sumNights: number }>();
  const elementDmg = new Map<string, number>();
  let totalElementDmg = 0;

  for (const r of runs) {
    lossReasons[r.reason] += 1;
    totalKills += r.enemiesDefeated;
    totalCampLevel += r.campLevel;
    totalEvolutions += r.evolutionsTriggered;
    campDamageDealtTotal += r.campDamageDealt;

    for (const sp of r.pickedSpecies) {
      const entry = speciesStats.get(sp) ?? { picks: 0, totalDmg: 0, sumNights: 0 };
      entry.picks += 1;
      entry.sumNights += r.nightsSurvived;
      speciesStats.set(sp, entry);
    }
    for (const [sp, dmg] of Object.entries(r.damageBySpecies)) {
      const entry = speciesStats.get(sp) ?? { picks: 0, totalDmg: 0, sumNights: 0 };
      entry.totalDmg += dmg;
      speciesStats.set(sp, entry);
    }
    for (const [el, dmg] of Object.entries(r.damageByElement)) {
      elementDmg.set(el, (elementDmg.get(el) ?? 0) + dmg);
      totalElementDmg += dmg;
    }
  }

  const speciesRows: SpeciesBalanceRow[] = Array.from(speciesStats.entries())
    .map(([speciesId, st]) => ({
      speciesId,
      picks: st.picks,
      totalDamage: Math.round(st.totalDmg),
      avgDamagePerPick: st.picks > 0 ? Math.round(st.totalDmg / st.picks) : 0,
      avgNightsWhenPicked: st.picks > 0 ? Number((st.sumNights / st.picks).toFixed(2)) : 0
    }))
    .sort((a, b) => b.avgDamagePerPick - a.avgDamagePerPick);

  const elementRows: ElementBalanceRow[] = Array.from(elementDmg.entries())
    .map(([element, dmg]) => ({
      element,
      totalDamage: Math.round(dmg),
      sharePct: totalElementDmg > 0 ? Number(((dmg / totalElementDmg) * 100).toFixed(1)) : 0
    }))
    .sort((a, b) => b.totalDamage - a.totalDamage);

  return {
    seedsRun: runs.length,
    startSeed,
    maxNights,
    nights: {
      min: nightsArr[0] ?? 0,
      median: percentile(nightsArr, 0.5),
      mean: Number((sumNights / runs.length).toFixed(2)),
      p90: percentile(nightsArr, 0.9),
      max: nightsArr[nightsArr.length - 1] ?? 0
    },
    lossReasons,
    avgKills: Number((totalKills / runs.length).toFixed(1)),
    avgCampLevel: Number((totalCampLevel / runs.length).toFixed(2)),
    avgEvolutions: Number((totalEvolutions / runs.length).toFixed(2)),
    campDamageDealtTotal: Math.round(campDamageDealtTotal),
    speciesRows,
    elementRows,
    runs
  };
}

export function formatBalanceReport(report: SimBatchReport): string {
  const lines: string[] = [];
  lines.push(`=== Wildcamp Survivors Balance Report (${report.seedsRun} seeds, cap ${report.maxNights} nights) ===`);
  lines.push(
    `Nights Survived : min=${report.nights.min}  median=${report.nights.median}  mean=${report.nights.mean}  p90=${report.nights.p90}  max=${report.nights.max}`
  );
  lines.push(
    `End Reasons     : player=${report.lossReasons.player}  camp=${report.lossReasons.camp}  survivedMax=${report.lossReasons.survivedMax}  timeout=${report.lossReasons.timeout}`
  );
  lines.push(
    `Averages        : kills=${report.avgKills}  campLv=${report.avgCampLevel}  evolutions=${report.avgEvolutions}  campTotalDmg=${report.campDamageDealtTotal}`
  );
  lines.push('');
  lines.push('Species Performance:');
  lines.push('  species      picks   avgDmg/pick   avgNights');
  for (const row of report.speciesRows) {
    lines.push(
      `  ${row.speciesId.padEnd(12)} ${String(row.picks).padStart(5)}   ${String(row.avgDamagePerPick).padStart(11)}   ${row.avgNightsWhenPicked.toFixed(2).padStart(9)}`
    );
  }
  lines.push('');
  lines.push('Element Damage Share:');
  for (const row of report.elementRows) {
    lines.push(
      `  ${row.element.padEnd(12)} ${String(row.totalDamage).padStart(9)}   ${row.sharePct.toFixed(1).padStart(5)}%`
    );
  }
  return lines.join('\n');
}
