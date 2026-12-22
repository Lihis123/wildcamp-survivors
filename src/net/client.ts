import type { InputState, TrainerId } from '../engine/types';
import {
  normalizeRoomCode,
  type ClientMessage,
  type CoopAction,
  type LobbyState,
  type NetDynamicSnapshot,
  type NetMapInitPayload,
  type ServerMessage
} from './protocol';

export interface CoopClientCallbacks {
  onWelcome?: (playerId: string, roomCode: string) => void;
  onLobby?: (lobby: LobbyState) => void;
  onMapInit?: (payload: NetMapInitPayload) => void;
  onSnapshot?: (snapshot: NetDynamicSnapshot) => void;
  onError?: (message: string) => void;
  onDisconnect?: (reason: string) => void;
  onPingUpdate?: (rttMs: number) => void;
}

const SESSION_KEY_PREFIX = 'wildcamp_coop_session_';

export function resolveCoopServerUrl(): string | null {
  if (typeof window === 'undefined') return null;

  const params = new URLSearchParams(window.location.search);
  const queryOverride = params.get('server')?.trim();
  if (queryOverride) {
    return queryOverride.replace(/\/+$/, '');
  }

  const envUrl = (import.meta.env.VITE_COOP_SERVER_URL as string | undefined)?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }

  const host = window.location.hostname;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    /^192\.168\.\d+\.\d+$/.test(host) ||
    /^10\.\d+\.\d+\.\d+$/.test(host)
  ) {
    return `http://${host}:8787`;
  }

  return null;
}

function toWsUrl(httpUrl: string): string {
  if (httpUrl.startsWith('https://')) return `wss://${httpUrl.slice('https://'.length)}`;
  if (httpUrl.startsWith('http://')) return `ws://${httpUrl.slice('http://'.length)}`;
  return httpUrl;
}

export class CoopClient {
  private ws: WebSocket | null = null;
  private serverUrl: string | null = null;
  private callbacks: CoopClientCallbacks;
  private seq = 0;
  private lastInputSendTime = 0;
  private pingTimer: number | null = null;
  private pingSentAt = 0;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private intentionalClose = false;

  roomCode: string | null = null;
  playerId: string | null = null;
  reconnectToken: string | null = null;
  lastName = 'Trainer';
  lastTrainerId: TrainerId = 'ranger';
  rttMs = 0;
  connected = false;

  constructor(callbacks: CoopClientCallbacks) {
    this.callbacks = callbacks;
    this.serverUrl = resolveCoopServerUrl();
  }

  getServerUrl(): string | null {
    return this.serverUrl;
  }

  setServerUrl(url: string): void {
    this.serverUrl = url.trim().replace(/\/+$/, '') || null;
  }

  isConfigured(): boolean {
    return Boolean(this.serverUrl);
  }

  isConnected(): boolean {
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  async createRoom(name: string, trainerId: TrainerId): Promise<string> {
    if (!this.serverUrl) {
      throw new Error('Co-op server URL is not configured yet.');
    }
    const res = await fetch(`${this.serverUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    if (!res.ok) {
      throw new Error(`Could not create room (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as { roomCode?: string };
    const code = data.roomCode ? normalizeRoomCode(data.roomCode) : null;
    if (!code) {
      throw new Error('Server returned an invalid room code.');
    }
    await this.joinRoom(code, name, trainerId);
    return code;
  }

  async joinRoom(rawCode: string, name: string, trainerId: TrainerId): Promise<void> {
    if (!this.serverUrl) {
      throw new Error('Co-op server URL is not configured yet.');
    }
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      throw new Error('Room code must be 4 letters or numbers.');
    }

    this.disconnect(false);
    this.intentionalClose = false;
    this.roomCode = code;
    this.lastName = name.trim().slice(0, 16) || 'Trainer';
    this.lastTrainerId = trainerId;

    // Load saved reconnect token if rejoining same room in this tab
    try {
      const saved = sessionStorage.getItem(SESSION_KEY_PREFIX + code);
      if (saved) this.reconnectToken = saved;
    } catch {
      // Ignore storage errors
    }

    await this.openSocket(code);
  }

  private openSocket(code: string): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.serverUrl) {
        reject(new Error('Co-op server URL is not configured.'));
        return;
      }
      const wsUrl = `${toWsUrl(this.serverUrl)}/api/room/${code}`;
      let settled = false;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error('Connection timed out. Check the server URL and try again.'));
        }
      }, 10000);

      ws.addEventListener('open', () => {
        window.clearTimeout(timeout);
        this.connected = true;
        this.reconnectAttempts = 0;
        this.send({
          type: 'join',
          name: this.lastName,
          trainerId: this.lastTrainerId,
          reconnectToken: this.reconnectToken ?? undefined
        });
        this.startPingLoop();
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      ws.addEventListener('message', (event) => {
        if (typeof event.data !== 'string') return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data) as ServerMessage;
        } catch {
          return;
        }
        this.handleMessage(msg);
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          window.clearTimeout(timeout);
          settled = true;
          reject(new Error('Could not connect to co-op server.'));
        }
      });

      ws.addEventListener('close', () => {
        window.clearTimeout(timeout);
        this.connected = false;
        this.stopPingLoop();
        if (this.ws === ws) this.ws = null;
        if (!this.intentionalClose && this.roomCode && this.reconnectAttempts < 5) {
          const delay = Math.min(4000, 600 * Math.pow(1.6, this.reconnectAttempts));
          this.reconnectAttempts += 1;
          this.reconnectTimer = window.setTimeout(() => {
            if (!this.intentionalClose && this.roomCode) {
              void this.openSocket(this.roomCode).catch(() => {
                // Retry or emit disconnect via close handler
              });
            }
          }, delay);
        } else if (!this.intentionalClose) {
          this.callbacks.onDisconnect?.('Connection lost.');
        }
      });
    });
  }

  private handleMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'welcome':
        this.playerId = msg.playerId;
        this.reconnectToken = msg.reconnectToken;
        this.roomCode = msg.roomCode;
        try {
          sessionStorage.setItem(SESSION_KEY_PREFIX + msg.roomCode, msg.reconnectToken);
        } catch {
          // ignore
        }
        this.callbacks.onWelcome?.(msg.playerId, msg.roomCode);
        break;
      case 'lobby':
        this.callbacks.onLobby?.(msg.lobby);
        break;
      case 'map_init':
        this.callbacks.onMapInit?.(msg.payload);
        break;
      case 'snapshot':
        this.callbacks.onSnapshot?.(msg.snapshot);
        break;
      case 'pong':
        this.rttMs = Math.max(0, Math.round(performance.now() - this.pingSentAt));
        this.callbacks.onPingUpdate?.(this.rttMs);
        break;
      case 'error':
        this.callbacks.onError?.(msg.message);
        break;
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const sendPing = () => {
      if (!this.isConnected()) return;
      this.pingSentAt = performance.now();
      this.send({ type: 'ping', t: Date.now() });
    };
    sendPing();
    this.pingTimer = window.setInterval(sendPing, 5000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  updateLobby(patch: {
    name?: string;
    trainerId?: TrainerId;
    ready?: boolean;
    heatLevel?: number;
    seedRaw?: string;
  }): void {
    if (patch.name !== undefined) this.lastName = patch.name;
    if (patch.trainerId !== undefined) this.lastTrainerId = patch.trainerId;
    this.send({ type: 'update_lobby', ...patch });
  }

  startGame(): void {
    this.send({ type: 'start_game' });
  }

  sendAction(action: CoopAction): void {
    this.send({ type: 'action', action });
  }

  sendInput(input: InputState): void {
    if (!this.isConnected()) return;
    const now = performance.now();
    const hasDiscrete =
      Boolean(input.rallyWorldPos) ||
      input.recallPressed ||
      input.burstPressed ||
      input.dashPressed ||
      input.gatherPressed ||
      input.startNightPressed;
    if (!hasDiscrete && now - this.lastInputSendTime < 50) return;
    this.lastInputSendTime = now;
    this.seq += 1;
    this.send({ type: 'input', input, seq: this.seq });
  }

  disconnect(clearSession = true): void {
    this.intentionalClose = true;
    this.connected = false;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (clearSession && this.roomCode) {
      try {
        sessionStorage.removeItem(SESSION_KEY_PREFIX + this.roomCode);
      } catch {
        // ignore
      }
      this.roomCode = null;
      this.playerId = null;
      this.reconnectToken = null;
    }
  }
}
