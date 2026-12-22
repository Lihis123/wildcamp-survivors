import { DurableObject } from 'cloudflare:workers';
import { assertValidRegistry } from '../src/content/index';
import { areAllConnectedPlayersDraftReady, PLAYER_COLORS } from '../src/engine/coop';
import { parseSeedInput } from '../src/engine/meta';
import { releaseEffect, releaseFloatingText, releaseParticle } from '../src/engine/pool';
import {
  DEFAULT_SIMULATION_SYSTEMS,
  FIXED_DT,
  autoCompletePendingDrafts,
  banishDraftSpeciesForPlayer,
  buyCampUpgrade,
  continueIntoEndless,
  createEmptyInput,
  createNewGame,
  pickDraftCardForPlayer,
  pickDraftRelicForPlayer,
  repairCamp,
  rerollMorningDraftForPlayer,
  resolveDayEventOption,
  skipMorningDraftForPlayer,
  startRun,
  stepSimulation,
  toggleAllCompanionsGather,
  toggleCompanionGather
} from '../src/engine/simulation';
import type { FloatingText, GameState, InputState, VisualEffect } from '../src/engine/types';
import {
  MAX_ROOM_PLAYERS,
  generateRoomCode,
  normalizeRoomCode,
  type ClientMessage,
  type CoopAction,
  type LobbyPlayerInfo,
  type LobbyState,
  type ServerMessage
} from '../src/net/protocol';
import { buildDynamicSnapshot, buildMapInitPayload } from '../src/net/snapshot';

assertValidRegistry();

export interface Env {
  GAME_ROOMS: DurableObjectNamespace<GameRoom>;
}

interface SocketAttachment {
  playerId: string;
  reconnectToken: string;
}

interface StoredPlayerRecord extends LobbyPlayerInfo {
  reconnectToken: string;
}

interface StoredRoomData {
  roomCode: string;
  status: 'LOBBY' | 'IN_GAME';
  hostId: string;
  heatLevel: number;
  seedRaw: string;
  players: StoredPlayerRecord[];
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

const TICK_INTERVAL_MS = 50; // 20 Hz snapshots
const SUBSTEPS_PER_TICK = 3; // 3 x (1/60s) = 50ms simulated per tick
const DRAFT_FAILSAFE_SECONDS = 45;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS }
  });
}

function makeId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}-${hex}`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'wildcamp-survivors-coop' });
    }

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      const roomCode = generateRoomCode();
      const stub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomCode));
      await stub.fetch(`https://room.internal/init?code=${roomCode}`, { method: 'POST' });
      return jsonResponse({ roomCode }, 201);
    }

    const roomMatch = url.pathname.match(/^\/api\/room\/([A-Za-z0-9]{4})$/);
    if (roomMatch) {
      const code = normalizeRoomCode(roomMatch[1]);
      if (!code) return jsonResponse({ error: 'Invalid room code' }, 400);
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return jsonResponse({ error: 'Expected WebSocket upgrade' }, 426);
      }
      const stub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(code));
      const fwdUrl = new URL(request.url);
      fwdUrl.pathname = '/ws';
      fwdUrl.searchParams.set('code', code);
      return stub.fetch(new Request(fwdUrl.toString(), request));
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }
};

export class GameRoom extends DurableObject<Env> {
  private room: StoredRoomData | null = null;
  private state: GameState | null = null;
  private lastKnownDay = 0;
  private lastKnownBiome: string | undefined;
  private tickCounter = 0;
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private pendingInputs = new Map<string, InputState>();
  private draftCountdown: number | null = null;
  private pendingEffects: VisualEffect[] = [];
  private pendingTexts: FloatingText[] = [];

  private async ensureRoom(codeHint?: string): Promise<StoredRoomData> {
    if (this.room) return this.room;
    const saved = await this.ctx.storage.get<StoredRoomData>('room');
    if (saved) {
      this.room = saved;
      return saved;
    }
    const roomCode = normalizeRoomCode(codeHint ?? '') ?? generateRoomCode();
    this.room = {
      roomCode,
      status: 'LOBBY',
      hostId: '',
      heatLevel: 0,
      seedRaw: '',
      players: []
    };
    await this.ctx.storage.put('room', this.room);
    return this.room;
  }

  private async saveRoom(): Promise<void> {
    if (this.room) {
      await this.ctx.storage.put('room', this.room);
    }
  }

  private toPublicLobby(room: StoredRoomData): LobbyState {
    return {
      roomCode: room.roomCode,
      status: room.status,
      hostId: room.hostId,
      heatLevel: room.heatLevel,
      seedRaw: room.seedRaw,
      maxPlayers: MAX_ROOM_PLAYERS,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        trainerId: p.trainerId,
        color: p.color,
        ready: p.ready,
        connected: p.connected,
        isHost: p.id === room.hostId
      }))
    };
  }

  private sendToSocket(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore closed sockets; close handler cleans up
    }
  }

  private broadcast(msg: ServerMessage): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(raw);
      } catch {
        // Ignore stale socket
      }
    }
  }

  private syncConnectedFlags(): void {
    if (!this.room) return;
    const connectedIds = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att?.playerId) connectedIds.add(att.playerId);
    }
    for (const p of this.room.players) {
      p.connected = connectedIds.has(p.id);
    }
    if (this.state?.players) {
      for (const p of this.state.players) {
        if (p.id) p.connected = connectedIds.has(p.id);
      }
    }
  }

  private startTickLoop(): void {
    if (this.tickHandle !== null) return;
    if (!this.state) return;
    if (this.ctx.getWebSockets().length === 0) return;

    this.tickHandle = setInterval(() => {
      this.onTick();
    }, TICK_INTERVAL_MS);
  }

  private stopTickLoop(): void {
    if (this.tickHandle !== null) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
  }

  private shouldTickRun(): boolean {
    if (!this.state) return false;
    if (this.ctx.getWebSockets().length === 0) return false;
    const ph = this.state.phase;
    if (ph === 'DAY' || ph === 'DUSK' || ph === 'NIGHT' || ph === 'DAWN') return true;
    if (ph === 'MORNING_DRAFT' && this.draftCountdown !== null) return true;
    return false;
  }

  private drainServerVisuals(): { effects: VisualEffect[]; texts: FloatingText[] } {
    if (!this.state) return { effects: [], texts: [] };
    if (this.state.effects.length > 0) {
      for (let i = 0; i < this.state.effects.length; i++) {
        const fx = this.state.effects[i];
        this.pendingEffects.push({ ...fx });
        releaseEffect(fx);
      }
      this.state.effects.length = 0;
    }
    if (this.state.floatingTexts.length > 0) {
      for (let i = 0; i < this.state.floatingTexts.length; i++) {
        const ft = this.state.floatingTexts[i];
        this.pendingTexts.push({ ...ft });
        releaseFloatingText(ft);
      }
      this.state.floatingTexts.length = 0;
    }
    if (this.state.particles.length > 0) {
      for (let i = 0; i < this.state.particles.length; i++) {
        releaseParticle(this.state.particles[i]);
      }
      this.state.particles.length = 0;
    }
    const effects = this.pendingEffects;
    const texts = this.pendingTexts;
    this.pendingEffects = [];
    this.pendingTexts = [];
    return { effects, texts };
  }

  private broadcastStateSnapshot(includeMapIfDayChanged = true): void {
    if (!this.state) return;
    if (includeMapIfDayChanged && this.state.day !== this.lastKnownDay) {
      const prevBiome = this.lastKnownBiome;
      this.lastKnownDay = this.state.day;
      this.lastKnownBiome = this.state.map.biome;
      this.broadcast({
        type: 'map_init',
        payload: buildMapInitPayload(this.state, prevBiome)
      });
    }
    const { effects, texts } = this.drainServerVisuals();
    this.tickCounter += 1;
    const snapshot = buildDynamicSnapshot(
      this.state,
      this.tickCounter,
      effects,
      texts,
      this.draftCountdown
    );
    this.broadcast({ type: 'snapshot', snapshot });
  }

  private updateDraftCountdown(): void {
    if (!this.state || this.state.phase !== 'MORNING_DRAFT') {
      this.draftCountdown = null;
      return;
    }
    const players = this.state.players ?? [];
    const anyReady = players.some((p) => Boolean(p.draftReady));
    if (anyReady && !areAllConnectedPlayersDraftReady(this.state)) {
      if (this.draftCountdown === null) {
        this.draftCountdown = DRAFT_FAILSAFE_SECONDS;
      }
    } else {
      this.draftCountdown = null;
    }
  }

  private onTick(): void {
    if (!this.state || !this.shouldTickRun()) {
      this.stopTickLoop();
      return;
    }

    if (this.state.phase === 'MORNING_DRAFT') {
      if (this.draftCountdown !== null) {
        this.draftCountdown = Math.max(0, this.draftCountdown - TICK_INTERVAL_MS / 1000);
        if (this.draftCountdown <= 0) {
          this.draftCountdown = null;
          autoCompletePendingDrafts(this.state);
        }
      }
      this.broadcastStateSnapshot(true);
      if (!this.shouldTickRun()) this.stopTickLoop();
      return;
    }

    // Run 3 fixed 60Hz substeps per 50ms tick
    const empty = createEmptyInput();
    for (let step = 0; step < SUBSTEPS_PER_TICK; step++) {
      const inputsByPlayer: Record<string, InputState> = {};
      for (const [pid, inp] of this.pendingInputs.entries()) {
        if (step === 0) {
          inputsByPlayer[pid] = {
            moveX: inp.moveX,
            moveY: inp.moveY,
            rallyWorldPos: inp.rallyWorldPos,
            recallPressed: inp.recallPressed,
            burstPressed: inp.burstPressed,
            dashPressed: inp.dashPressed,
            gatherPressed: inp.gatherPressed,
            startNightPressed: inp.startNightPressed
          };
          // Clear one-shot edge triggers after first substep
          inp.rallyWorldPos = null;
          inp.recallPressed = false;
          inp.burstPressed = false;
          inp.dashPressed = false;
          inp.gatherPressed = false;
          inp.startNightPressed = false;
        } else {
          inputsByPlayer[pid] = {
            moveX: inp.moveX,
            moveY: inp.moveY,
            rallyWorldPos: null,
            recallPressed: false,
            burstPressed: false,
            dashPressed: false,
            gatherPressed: false,
            startNightPressed: false
          };
        }
      }
      stepSimulation(this.state, empty, FIXED_DT, DEFAULT_SIMULATION_SYSTEMS, inputsByPlayer);
      const phaseAfter = this.state.phase as GameState['phase'];
      if (
        phaseAfter === 'MORNING_DRAFT' ||
        phaseAfter === 'VICTORY' ||
        phaseAfter === 'GAME_OVER'
      ) {
        break;
      }
    }

    this.updateDraftCountdown();
    this.broadcastStateSnapshot(true);
    if (!this.shouldTickRun()) {
      this.stopTickLoop();
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const code = url.searchParams.get('code') ?? undefined;
    await this.ensureRoom(code);

    if (url.pathname === '/init' && request.method === 'POST') {
      return jsonResponse({ ok: true, roomCode: this.room!.roomCode });
    }

    if (url.pathname === '/ws') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    let parsed: ClientMessage;
    try {
      parsed = JSON.parse(message) as ClientMessage;
    } catch {
      this.sendToSocket(ws, { type: 'error', message: 'Invalid JSON message' });
      return;
    }

    const room = await this.ensureRoom();

    if (parsed.type === 'ping') {
      this.sendToSocket(ws, { type: 'pong', t: parsed.t });
      return;
    }

    if (parsed.type === 'join') {
      const cleanName = (parsed.name || 'Trainer').trim().slice(0, 16) || 'Trainer';
      const trainerId = parsed.trainerId || 'ranger';

      // Reconnect check
      if (parsed.reconnectToken) {
        const existing = room.players.find((p) => p.reconnectToken === parsed.reconnectToken);
        if (existing) {
          existing.connected = true;
          existing.name = cleanName;
          existing.trainerId = trainerId;
          ws.serializeAttachment({
            playerId: existing.id,
            reconnectToken: existing.reconnectToken
          } satisfies SocketAttachment);
          this.syncConnectedFlags();
          await this.saveRoom();
          this.sendToSocket(ws, {
            type: 'welcome',
            playerId: existing.id,
            reconnectToken: existing.reconnectToken,
            roomCode: room.roomCode
          });
          this.broadcast({ type: 'lobby', lobby: this.toPublicLobby(room) });
          if (room.status === 'IN_GAME' && this.state) {
            this.sendToSocket(ws, {
              type: 'map_init',
              payload: buildMapInitPayload(this.state)
            });
            const snapshot = buildDynamicSnapshot(
              this.state,
              this.tickCounter,
              [],
              [],
              this.draftCountdown
            );
            this.sendToSocket(ws, { type: 'snapshot', snapshot });
            if (this.shouldTickRun()) this.startTickLoop();
          }
          return;
        }
      }

      if (room.status === 'IN_GAME') {
        this.sendToSocket(ws, {
          type: 'error',
          message: 'Match already in progress. Wait for the host to return to the lobby.'
        });
        return;
      }
      if (room.players.length >= MAX_ROOM_PLAYERS) {
        this.sendToSocket(ws, { type: 'error', message: 'Room is full (4/4 players).' });
        return;
      }

      const playerId = makeId('p');
      const reconnectToken = makeId('rt');
      const usedColors = new Set(room.players.map((p) => p.color));
      const color = PLAYER_COLORS.find((c) => !usedColors.has(c)) ?? PLAYER_COLORS[0];
      const isFirst = room.players.length === 0 || !room.hostId;
      if (isFirst) room.hostId = playerId;

      const record: StoredPlayerRecord = {
        id: playerId,
        name: cleanName,
        trainerId,
        color,
        ready: isFirst,
        connected: true,
        isHost: isFirst,
        reconnectToken
      };
      room.players.push(record);
      ws.serializeAttachment({ playerId, reconnectToken } satisfies SocketAttachment);
      await this.saveRoom();

      this.sendToSocket(ws, {
        type: 'welcome',
        playerId,
        reconnectToken,
        roomCode: room.roomCode
      });
      this.broadcast({ type: 'lobby', lobby: this.toPublicLobby(room) });
      return;
    }

    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att?.playerId) {
      this.sendToSocket(ws, { type: 'error', message: 'Not joined to room yet.' });
      return;
    }
    const playerRec = room.players.find((p) => p.id === att.playerId);
    if (!playerRec) {
      this.sendToSocket(ws, { type: 'error', message: 'Unknown player session.' });
      return;
    }

    if (parsed.type === 'update_lobby' && room.status === 'LOBBY') {
      if (parsed.name !== undefined) {
        playerRec.name = parsed.name.trim().slice(0, 16) || playerRec.name;
      }
      if (parsed.trainerId !== undefined) {
        playerRec.trainerId = parsed.trainerId;
      }
      if (parsed.ready !== undefined) {
        playerRec.ready = Boolean(parsed.ready);
      }
      if (att.playerId === room.hostId) {
        if (parsed.heatLevel !== undefined) {
          room.heatLevel = Math.max(0, Math.min(10, Math.floor(parsed.heatLevel)));
        }
        if (parsed.seedRaw !== undefined) {
          room.seedRaw = parsed.seedRaw.slice(0, 32);
        }
      }
      await this.saveRoom();
      this.broadcast({ type: 'lobby', lobby: this.toPublicLobby(room) });
      return;
    }

    if (parsed.type === 'start_game' && room.status === 'LOBBY') {
      if (att.playerId !== room.hostId) {
        this.sendToSocket(ws, { type: 'error', message: 'Only the host can start the run.' });
        return;
      }
      const activePlayers = room.players.filter((p) => p.connected);
      if (activePlayers.length === 0) return;

      const seed = parseSeedInput(room.seedRaw);
      const coopPlayers = activePlayers.map((p) => ({
        id: p.id,
        name: p.name,
        trainerId: p.trainerId,
        color: p.color
      }));
      this.state = createNewGame(seed, {
        heatLevel: room.heatLevel,
        coopPlayers
      });
      startRun(this.state);
      this.lastKnownDay = this.state.day;
      this.lastKnownBiome = this.state.map.biome;
      this.pendingInputs.clear();
      this.draftCountdown = null;
      this.pendingEffects = [];
      this.pendingTexts = [];
      room.status = 'IN_GAME';
      await this.saveRoom();

      this.broadcast({ type: 'lobby', lobby: this.toPublicLobby(room) });
      this.broadcast({
        type: 'map_init',
        payload: buildMapInitPayload(this.state)
      });
      this.broadcastStateSnapshot(false);
      return;
    }

    if (parsed.type === 'input' && this.state && room.status === 'IN_GAME') {
      const prev = this.pendingInputs.get(att.playerId) ?? createEmptyInput();
      const inc = parsed.input;
      this.pendingInputs.set(att.playerId, {
        moveX: Number.isFinite(inc.moveX) ? Math.max(-1, Math.min(1, inc.moveX)) : 0,
        moveY: Number.isFinite(inc.moveY) ? Math.max(-1, Math.min(1, inc.moveY)) : 0,
        rallyWorldPos: inc.rallyWorldPos ?? prev.rallyWorldPos,
        recallPressed: prev.recallPressed || Boolean(inc.recallPressed),
        burstPressed: prev.burstPressed || Boolean(inc.burstPressed),
        dashPressed: prev.dashPressed || Boolean(inc.dashPressed),
        gatherPressed: prev.gatherPressed || Boolean(inc.gatherPressed),
        startNightPressed: prev.startNightPressed || Boolean(inc.startNightPressed)
      });
      return;
    }

    if (parsed.type === 'action' && this.state && room.status === 'IN_GAME') {
      await this.handleCoopAction(room, att.playerId, parsed.action);
    }
  }

  private async handleCoopAction(
    room: StoredRoomData,
    playerId: string,
    action: CoopAction
  ): Promise<void> {
    const state = this.state;
    if (!state) return;

    let changed = false;
    switch (action.type) {
      case 'pick_card':
        changed = pickDraftCardForPlayer(state, playerId, action.cardId);
        this.updateDraftCountdown();
        break;
      case 'pick_relic':
        changed = pickDraftRelicForPlayer(state, playerId, action.relicId);
        this.updateDraftCountdown();
        break;
      case 'reroll_draft':
        changed = rerollMorningDraftForPlayer(state, playerId);
        break;
      case 'banish_species':
        changed = banishDraftSpeciesForPlayer(state, playerId, action.speciesId);
        break;
      case 'skip_draft':
        changed = skipMorningDraftForPlayer(state, playerId);
        this.updateDraftCountdown();
        break;
      case 'buy_camp':
        changed = buyCampUpgrade(state, action.id);
        break;
      case 'repair_camp':
        changed = repairCamp(state);
        break;
      case 'resolve_event':
        if (
          !state.activeDayEventOwnerId ||
          state.activeDayEventOwnerId === playerId ||
          playerId === room.hostId
        ) {
          changed = resolveDayEventOption(state, action.optionId);
        }
        break;
      case 'toggle_gather':
        changed = action.companionId
          ? toggleCompanionGather(state, action.companionId, playerId)
          : toggleAllCompanionsGather(state, playerId);
        break;
      case 'continue_endless':
        if (playerId === room.hostId) {
          changed = continueIntoEndless(state);
          this.draftCountdown = null;
        }
        break;
      case 'return_to_lobby':
        if (playerId === room.hostId) {
          this.stopTickLoop();
          this.state = null;
          this.draftCountdown = null;
          this.pendingInputs.clear();
          room.status = 'LOBBY';
          for (const p of room.players) {
            p.ready = p.id === room.hostId;
          }
          // Prune disconnected players when returning to lobby
          room.players = room.players.filter((p) => p.connected);
          if (room.players.length > 0 && !room.players.some((p) => p.id === room.hostId)) {
            room.hostId = room.players[0].id;
            room.players[0].ready = true;
          }
          await this.saveRoom();
          this.broadcast({ type: 'lobby', lobby: this.toPublicLobby(room) });
          return;
        }
        break;
    }

    if (changed) {
      this.broadcastStateSnapshot(true);
      if (this.shouldTickRun()) {
        this.startTickLoop();
      } else {
        this.stopTickLoop();
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const room = await this.ensureRoom();
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (att?.playerId) {
      this.pendingInputs.delete(att.playerId);
      const rec = room.players.find((p) => p.id === att.playerId);
      if (rec) {
        rec.connected = false;
        if (room.status === 'LOBBY') {
          room.players = room.players.filter((p) => p.id !== att.playerId);
          if (room.hostId === att.playerId) {
            room.hostId = room.players[0]?.id ?? '';
            if (room.players[0]) room.players[0].ready = true;
          }
        }
      }
    }

    this.syncConnectedFlags();
    await this.saveRoom();

    if (this.ctx.getWebSockets().length === 0) {
      this.stopTickLoop();
      return;
    }

    if (this.state && this.state.phase === 'MORNING_DRAFT') {
      if (areAllConnectedPlayersDraftReady(this.state)) {
        autoCompletePendingDrafts(this.state);
        this.draftCountdown = null;
        this.broadcastStateSnapshot(true);
        if (this.shouldTickRun()) this.startTickLoop();
      }
    }
    this.broadcast({ type: 'lobby', lobby: this.toPublicLobby(room) });
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}
