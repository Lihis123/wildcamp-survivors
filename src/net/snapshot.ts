import { generateDynamicMap } from '../engine/mapGen';
import { createNewGame } from '../engine/simulation';
import { MAX_PARTICLES } from '../engine/systems/combat';
import { acquireParticle, releaseParticle } from '../engine/pool';
import type {
  CompanionInstance,
  EnemyInstance,
  FloatingText,
  GameState,
  PlayerState,
  Projectile,
  VisualEffect
} from '../engine/types';
import type {
  NetDynamicSnapshot,
  NetMapInitPayload,
  NetPlayerSnapshot
} from './protocol';

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface InterpTarget {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
}

export interface ClientInterpState {
  players: Map<string, InterpTarget>;
  companions: Map<string, InterpTarget>;
  enemies: Map<string, InterpTarget>;
  projectiles: Map<string, InterpTarget>;
}

export function createClientInterpState(): ClientInterpState {
  return {
    players: new Map(),
    companions: new Map(),
    enemies: new Map(),
    projectiles: new Map()
  };
}

export function buildMapInitPayload(state: GameState, prevBiome?: string): NetMapInitPayload {
  const coopPlayers = (state.players ?? [state.player]).map((pl, i) => ({
    id: pl.id ?? `p-${i}`,
    name: pl.name ?? `Player ${i + 1}`,
    trainerId: pl.trainerId ?? state.trainerId,
    color: pl.color ?? '#63e6be'
  }));
  return {
    runSeed: state.runSeed,
    day: state.day,
    prevBiome: prevBiome as NetMapInitPayload['prevBiome'],
    heatLevel: state.heatLevel,
    endlessMode: state.endlessMode,
    unlockedBiomeIds: state.unlockedBiomeIds,
    coopPlayers
  };
}

export function buildDynamicSnapshot(
  state: GameState,
  tick: number,
  newEffects: VisualEffect[],
  newFloatingTexts: FloatingText[],
  draftCountdown: number | null
): NetDynamicSnapshot {
  const players: NetPlayerSnapshot[] = (state.players ?? [state.player]).map((p) => ({
    id: p.id ?? 'player',
    name: p.name ?? 'Trainer',
    trainerId: p.trainerId ?? state.trainerId,
    color: p.color ?? '#63e6be',
    x: r1(p.x),
    y: r1(p.y),
    z: r1(p.z),
    vx: r1(p.vx),
    vy: r1(p.vy),
    hp: r1(p.hp),
    maxHp: Math.round(p.maxHp),
    speed: r1(p.speed),
    facing: r2(p.facing),
    walkPhase: r2(p.walkPhase),
    invulnTimer: r2(p.invulnTimer),
    hitFlash: r2(p.hitFlash),
    dashTimer: r2(p.dashTimer),
    dashCooldown: r2(p.dashCooldown),
    dashMaxCooldown: r2(p.dashMaxCooldown),
    attackAnim: r2(p.attackAnim ?? 0),
    downed: Boolean(p.downed),
    reviveProgress: r2(p.reviveProgress ?? 0),
    connected: p.connected !== false,
    rallyPoint: p.rallyPoint ? { x: r1(p.rallyPoint.x), y: r1(p.rallyPoint.y) } : null,
    focusTargetId: p.focusTargetId ?? null,
    burstCharge: r1(p.burstCharge ?? 0),
    burstMax: p.burstMax ?? state.burstMax,
    draftCards: p.draftCards ?? [],
    draftRelics: p.draftRelics ?? [],
    draftRerollsUsed: p.draftRerollsUsed ?? 0,
    banishedSpeciesIds: p.banishedSpeciesIds ?? [],
    draftReady: Boolean(p.draftReady),
    statuses: p.statuses.map((s) => ({ ...s, remaining: r2(s.remaining) }))
  }));

  const companions: CompanionInstance[] = state.companions.map((c) => ({
    ...c,
    x: r1(c.x),
    y: r1(c.y),
    z: r1(c.z),
    vx: r1(c.vx),
    vy: r1(c.vy),
    hp: r1(c.hp),
    facing: r2(c.facing),
    walkPhase: r2(c.walkPhase),
    hitFlash: r2(c.hitFlash),
    attackAnim: r2(c.attackAnim),
    reviveTimer: r2(c.reviveTimer),
    gathering: Boolean(c.gathering),
    statuses: c.statuses.map((s) => ({ ...s, remaining: r2(s.remaining) }))
  }));

  const enemies: EnemyInstance[] = state.enemies.map((e) => ({
    ...e,
    x: r1(e.x),
    y: r1(e.y),
    z: r1(e.z),
    vx: r1(e.vx),
    vy: r1(e.vy),
    hp: r1(e.hp),
    shield: r1(e.shield),
    facing: r2(e.facing),
    walkPhase: r2(e.walkPhase),
    hitFlash: r2(e.hitFlash),
    attackWindupTimer: r2(e.attackWindupTimer),
    attackWindupDuration: r2(e.attackWindupDuration),
    chargeWindup: r2(e.chargeWindup),
    windupOriginX: r1(e.windupOriginX),
    windupOriginY: r1(e.windupOriginY),
    statuses: e.statuses.map((s) => ({ ...s, remaining: r2(s.remaining) }))
  }));

  const projectiles: Projectile[] = state.projectiles.map((p) => ({
    ...p,
    x: r1(p.x),
    y: r1(p.y),
    z: r1(p.z),
    vx: r1(p.vx),
    vy: r1(p.vy),
    vz: r1(p.vz),
    life: r2(p.life)
  }));

  return {
    tick,
    phase: state.phase,
    day: state.day,
    phaseTimer: r2(state.phaseTimer),
    phaseDuration: r2(state.phaseDuration),
    time: r2(state.time),
    heatLevel: state.heatLevel,
    endlessMode: state.endlessMode,
    victoryReached: state.victoryReached,
    gameOverReason: state.gameOverReason,
    resources: {
      timber: Math.round(state.resources.timber),
      essence: Math.round(state.resources.essence)
    },
    camp: {
      ...state.camp,
      hp: r1(state.camp.hp),
      shield: r1(state.camp.shield),
      upgrades: { ...state.camp.upgrades },
      structures: state.camp.structures.map((s) => ({ ...s })),
      turretCooldowns: []
    },
    players,
    companions,
    enemies,
    projectiles,
    zones: state.zones.map((z) => ({
      ...z,
      x: r1(z.x),
      y: r1(z.y),
      life: r2(z.life)
    })),
    portalsActive: state.map.portals.map((p) => p.active),
    pickupsCollected: state.map.pickups.map((p) => p.collected),
    shrines: state.map.shrines.map((s) => ({
      progress: r2(s.progress),
      captured: s.captured,
      guardiansSpawned: s.guardiansSpawned
    })),
    dayEventsResolved: (state.map.dayEvents ?? []).map((ev) => ev.resolved),
    activeDayEventId: state.activeDayEventId,
    activeDayEventOwnerId: state.activeDayEventOwnerId ?? null,
    startNightVotes: state.startNightVotes ? state.startNightVotes.slice() : [],
    wave: {
      waveNumber: state.wave.waveNumber,
      totalEnemies: state.wave.totalEnemies,
      spawnedCount: state.wave.spawnedCount,
      killedCount: state.wave.killedCount,
      activeBuffs: state.wave.activeBuffs.map((b) => ({
        element: b.element,
        damageMult: b.damageMult,
        speedMult: b.speedMult,
        label: b.label
      }))
    },
    relics: state.relics.slice(),
    stats: { ...state.stats },
    shakeTimer: r2(state.shakeTimer),
    shakeIntensity: r1(state.shakeIntensity),
    newEffects: newEffects.map((fx) => ({
      ...fx,
      x: r1(fx.x),
      y: r1(fx.y),
      z: r1(fx.z),
      targetX: fx.targetX !== undefined ? r1(fx.targetX) : undefined,
      targetY: fx.targetY !== undefined ? r1(fx.targetY) : undefined,
      life: r2(fx.life),
      maxLife: r2(fx.maxLife)
    })),
    newFloatingTexts: newFloatingTexts.map((ft) => ({
      ...ft,
      x: r1(ft.x),
      y: r1(ft.y),
      z: r1(ft.z),
      life: r2(ft.life),
      maxLife: r2(ft.maxLife)
    })),
    draftCountdown: draftCountdown !== null ? r1(draftCountdown) : null
  };
}

export function applyMapInitToState(
  existingState: GameState | null,
  payload: NetMapInitPayload,
  localPlayerId: string
): GameState {
  if (!existingState || existingState.runSeed !== payload.runSeed || !existingState.coopMode) {
    const fresh = createNewGame(payload.runSeed, {
      heatLevel: payload.heatLevel,
      coopPlayers: payload.coopPlayers,
      unlockedBiomeIds: payload.unlockedBiomeIds
    });
    fresh.day = payload.day;
    fresh.endlessMode = payload.endlessMode;
    fresh.map = generateDynamicMap(
      payload.runSeed,
      payload.day,
      payload.prevBiome,
      payload.unlockedBiomeIds
    );
    fresh.localPlayerId = localPlayerId;
    const local = fresh.players?.find((p) => p.id === localPlayerId);
    if (local) fresh.player = local;
    return fresh;
  }

  existingState.day = payload.day;
  existingState.heatLevel = payload.heatLevel;
  existingState.endlessMode = payload.endlessMode;
  existingState.localPlayerId = localPlayerId;
  existingState.map = generateDynamicMap(
    payload.runSeed,
    payload.day,
    payload.prevBiome,
    payload.unlockedBiomeIds
  );
  return existingState;
}

function updateEntityMap<T extends { id?: string; x: number; y: number; vx: number; vy: number; facing: number }>(
  existingList: T[],
  incomingList: T[],
  targets: Map<string, InterpTarget>,
  getId: (item: T) => string
): T[] {
  const existingById = new Map<string, T>();
  for (const item of existingList) {
    existingById.set(getId(item), item);
  }
  const activeIds = new Set<string>();
  const out: T[] = new Array(incomingList.length);
  for (let i = 0; i < incomingList.length; i++) {
    const inc = incomingList[i];
    const id = getId(inc);
    activeIds.add(id);
    targets.set(id, { x: inc.x, y: inc.y, vx: inc.vx, vy: inc.vy, facing: inc.facing });
    const prev = existingById.get(id);
    if (prev && Math.hypot(inc.x - prev.x, inc.y - prev.y) < 120) {
      out[i] = { ...inc, x: prev.x, y: prev.y, facing: prev.facing };
    } else {
      out[i] = { ...inc };
    }
  }
  for (const key of targets.keys()) {
    if (!activeIds.has(key)) targets.delete(key);
  }
  return out;
}

function spawnClientImpactParticles(state: GameState, fx: VisualEffect): void {
  if (fx.kind !== 'ring' && fx.kind !== 'burst' && fx.kind !== 'levelup') return;
  const count = fx.kind === 'levelup' ? 14 : fx.kind === 'burst' ? 12 : 5;
  for (let i = 0; i < count; i++) {
    if (state.particles.length >= MAX_PARTICLES) {
      const old = state.particles.shift();
      if (old) releaseParticle(old);
    }
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    const spd = 45 + Math.random() * 95;
    const vz = 65 + Math.random() * 110;
    state.particles.push(
      acquireParticle(
        fx.x,
        fx.y,
        fx.z + 6,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        vz,
        2.5 + Math.random() * 2.5,
        fx.color,
        0.28 + Math.random() * 0.25
      )
    );
  }
}

export function applySnapshotToClientState(
  state: GameState,
  snap: NetDynamicSnapshot,
  interp: ClientInterpState,
  localPlayerId: string
): void {
  state.coopMode = true;
  state.localPlayerId = localPlayerId;
  state.phase = snap.phase;
  state.day = snap.day;
  state.phaseTimer = snap.phaseTimer;
  state.phaseDuration = snap.phaseDuration;
  state.time = snap.time;
  state.heatLevel = snap.heatLevel;
  state.endlessMode = snap.endlessMode;
  state.victoryReached = snap.victoryReached;
  state.gameOverReason = snap.gameOverReason;
  state.resources = snap.resources;
  state.camp = snap.camp;
  state.zones = snap.zones;
  state.activeDayEventId = snap.activeDayEventId;
  state.activeDayEventOwnerId = snap.activeDayEventOwnerId;
  state.startNightVotes = snap.startNightVotes;
  state.wave.waveNumber = snap.wave.waveNumber;
  state.wave.totalEnemies = snap.wave.totalEnemies;
  state.wave.spawnedCount = snap.wave.spawnedCount;
  state.wave.killedCount = snap.wave.killedCount;
  state.wave.activeBuffs = snap.wave.activeBuffs;
  state.relics = snap.relics;
  state.stats = snap.stats;

  if (snap.shakeTimer > state.shakeTimer) {
    state.shakeTimer = snap.shakeTimer;
    state.shakeIntensity = snap.shakeIntensity;
  }

  for (let i = 0; i < state.map.portals.length && i < snap.portalsActive.length; i++) {
    state.map.portals[i].active = snap.portalsActive[i];
  }
  for (let i = 0; i < state.map.pickups.length && i < snap.pickupsCollected.length; i++) {
    state.map.pickups[i].collected = snap.pickupsCollected[i];
  }
  for (let i = 0; i < state.map.shrines.length && i < snap.shrines.length; i++) {
    state.map.shrines[i].progress = snap.shrines[i].progress;
    state.map.shrines[i].captured = snap.shrines[i].captured;
    state.map.shrines[i].guardiansSpawned = snap.shrines[i].guardiansSpawned;
  }
  if (state.map.dayEvents) {
    for (let i = 0; i < state.map.dayEvents.length && i < snap.dayEventsResolved.length; i++) {
      state.map.dayEvents[i].resolved = snap.dayEventsResolved[i];
    }
  }

  // Merge players with interpolation
  const existingPlayers = state.players ?? [];
  const incomingPlayers: PlayerState[] = snap.players.map((np) => ({
    ...np,
    radius: 15,
    height: 36,
    dashDirX: 1,
    dashDirY: 0
  }));
  state.players = updateEntityMap(existingPlayers, incomingPlayers, interp.players, (p) => p.id ?? 'player');

  const localPlayer = state.players.find((p) => p.id === localPlayerId) ?? state.players[0];
  if (localPlayer) {
    state.player = localPlayer;
    state.trainerId = localPlayer.trainerId ?? state.trainerId;
    state.rallyPoint = localPlayer.rallyPoint ?? null;
    state.focusTargetId = localPlayer.focusTargetId ?? null;
    state.burstCharge = localPlayer.burstCharge ?? 0;
    state.burstMax = localPlayer.burstMax ?? state.burstMax;
    state.draftCards = localPlayer.draftCards ?? [];
    state.draftRelics = localPlayer.draftRelics ?? [];
    state.draftRerollsUsed = localPlayer.draftRerollsUsed ?? 0;
    state.banishedSpeciesIds = localPlayer.banishedSpeciesIds ?? [];
  }

  state.companions = updateEntityMap(state.companions, snap.companions, interp.companions, (c) => c.id);
  state.enemies = updateEntityMap(state.enemies, snap.enemies, interp.enemies, (e) => e.id);

  // Projectiles: extrapolate cleanly
  const prevProjs = new Map<string, Projectile>();
  for (const pr of state.projectiles) prevProjs.set(pr.id, pr);
  const nextProjs: Projectile[] = [];
  const activeProjIds = new Set<string>();
  for (const inc of snap.projectiles) {
    activeProjIds.add(inc.id);
    interp.projectiles.set(inc.id, { x: inc.x, y: inc.y, vx: inc.vx, vy: inc.vy, facing: 0 });
    const prev = prevProjs.get(inc.id);
    if (prev && Math.hypot(inc.x - prev.x, inc.y - prev.y) < 90) {
      nextProjs.push({ ...inc, x: prev.x, y: prev.y });
    } else {
      nextProjs.push({ ...inc });
    }
  }
  for (const k of interp.projectiles.keys()) {
    if (!activeProjIds.has(k)) interp.projectiles.delete(k);
  }
  state.projectiles = nextProjs;

  for (const fx of snap.newEffects) {
    state.effects.push(fx);
    spawnClientImpactParticles(state, fx);
  }
  for (const ft of snap.newFloatingTexts) {
    state.floatingTexts.push(ft);
  }
}

export function interpolateClientState(
  state: GameState,
  interp: ClientInterpState,
  dt: number
): void {
  const blend = 1 - Math.exp(-18 * dt);

  const smoothList = <T extends { id?: string; x: number; y: number; vx: number; vy: number; facing?: number }>(
    list: T[],
    targets: Map<string, InterpTarget>,
    getId: (item: T) => string
  ) => {
    for (let i = 0; i < list.length; i++) {
      const ent = list[i];
      const tgt = targets.get(getId(ent));
      if (!tgt) continue;
      tgt.x += tgt.vx * dt * 0.5;
      tgt.y += tgt.vy * dt * 0.5;
      const err = Math.hypot(tgt.x - ent.x, tgt.y - ent.y);
      if (err > 120) {
        ent.x = tgt.x;
        ent.y = tgt.y;
      } else {
        ent.x += (tgt.x - ent.x) * blend;
        ent.y += (tgt.y - ent.y) * blend;
      }
      if (ent.facing !== undefined) {
        ent.facing = tgt.facing;
      }
    }
  };

  if (state.players) smoothList(state.players, interp.players, (p) => p.id ?? 'player');
  smoothList(state.companions, interp.companions, (c) => c.id);
  smoothList(state.enemies, interp.enemies, (e) => e.id);
  for (const pr of state.projectiles) {
    const tgt = interp.projectiles.get(pr.id);
    if (!tgt) continue;
    tgt.x += tgt.vx * dt;
    tgt.y += tgt.vy * dt;
    pr.x += (tgt.x - pr.x) * blend;
    pr.y += (tgt.y - pr.y) * blend;
    pr.z = Math.max(0, pr.z + pr.vz * dt);
    if (pr.gravity > 0) pr.vz -= pr.gravity * dt;
  }

  for (const p of state.map.pickups) {
    if (!p.collected) p.bobPhase += dt * 3;
  }
  if (state.shakeTimer > 0) {
    state.shakeTimer = Math.max(0, state.shakeTimer - dt);
  }
  for (let i = state.effects.length - 1; i >= 0; i--) {
    state.effects[i].life -= dt;
    if (state.effects[i].life <= 0) state.effects.splice(i, 1);
  }
  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const ft = state.floatingTexts[i];
    ft.life -= dt;
    ft.z += dt * 34;
    if (ft.life <= 0) state.floatingTexts.splice(i, 1);
  }
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.life -= dt;
    if (pt.life <= 0) {
      releaseParticle(pt);
      state.particles.splice(i, 1);
      continue;
    }
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.z += pt.vz * dt;
    pt.vz -= 420 * dt;
    if (pt.z < 0) {
      pt.z = 0;
      pt.vz *= -0.35;
      pt.vx *= 0.65;
      pt.vy *= 0.65;
    }
  }
}
