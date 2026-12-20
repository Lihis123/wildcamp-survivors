import { onGameEvent } from '../engine/events';
import { createDefaultSettings, type UserSettings } from '../engine/settings';
import type { GamePhase, GameState } from '../engine/types';

const DAY_NOTES = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
const NIGHT_NOTES = [110.0, 130.81, 146.83, 164.81, 196.0];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private settings: UserSettings = createDefaultSettings();
  private lastPlayed = new Map<string, number>();
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicPhase: GamePhase = 'TITLE';
  private musicPaused = false;
  private musicStep = 0;

  applySettings(settings: UserSettings): void {
    this.settings = settings;
    this.syncMusicTimer();
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    try {
      if (!this.ctx) {
        this.ctx = new AudioCtor();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.syncMusicTimer();
    } catch {
      // Ignore audio initialization failures (e.g. restricted environments)
    }
  }

  attachToState(state: GameState): () => void {
    const unsubs = [
      onGameEvent(state, 'onHit', (_s, p) => {
        if (p.targetKind === 'player' || p.targetKind === 'camp') {
          this.playToneRateLimited('hit_ally', 130, 80, 0.14, 'sawtooth', 0.16, 120);
        } else {
          const superHit = p.multiplier > 1.2;
          this.playToneRateLimited(
            'hit_enemy',
            superHit ? 520 : 320,
            superHit ? 280 : 180,
            0.06,
            superHit ? 'triangle' : 'square',
            superHit ? 0.085 : 0.045,
            55
          );
        }
      }),
      onGameEvent(state, 'onKill', (_s, p) => {
        if (p.enemy.isBoss) {
          this.playChord([196, 293.66, 392, 587.33], 0.45, 'triangle', 0.14);
        } else {
          this.playToneRateLimited('kill', 260, 560, 0.11, 'triangle', 0.09, 45);
        }
      }),
      onGameEvent(state, 'onFaint', () => {
        this.playTone(300, 120, 0.28, 'sawtooth', 0.12);
      }),
      onGameEvent(state, 'onRevive', () => {
        this.playChord([392, 493.88, 587.33], 0.24, 'sine', 0.1);
      }),
      onGameEvent(state, 'onWaveStart', () => {
        this.playChord([110, 164.81, 220], 0.55, 'sawtooth', 0.09);
      }),
      onGameEvent(state, 'onDayStart', () => {
        this.playChord([293.66, 369.99, 440], 0.45, 'sine', 0.09);
      }),
      onGameEvent(state, 'onPickup', () => {
        this.playToneRateLimited('pickup', 587.33, 880, 0.09, 'sine', 0.09, 50);
      }),
      onGameEvent(state, 'onBurst', () => {
        this.playChord([261.63, 329.63, 392, 523.25], 0.42, 'triangle', 0.13);
      }),
      onGameEvent(state, 'onDash', () => {
        this.playTone(220, 520, 0.12, 'triangle', 0.1);
      })
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }

  playUiClick(): void {
    this.playTone(460, 620, 0.05, 'sine', 0.06);
  }

  playUpgrade(): void {
    this.playChord([392, 523.25, 659.25], 0.26, 'triangle', 0.1);
  }

  playVictory(): void {
    this.playChord([261.63, 329.63, 392, 523.25, 659.25], 0.7, 'triangle', 0.13);
  }

  playGameOver(): void {
    this.playChord([220, 196, 164.81, 130.81], 0.65, 'sawtooth', 0.08);
  }

  setMusicPhase(phase: GamePhase, isPaused: boolean): void {
    if (phase === this.musicPhase && isPaused === this.musicPaused) return;
    this.musicPhase = phase;
    this.musicPaused = isPaused;
    this.syncMusicTimer();
  }

  dispose(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ctx) {
      try {
        void this.ctx.close();
      } catch {
        // ignore close error
      }
      this.ctx = null;
    }
  }

  private effectiveSfxGain(base: number): number {
    if (this.settings.muted) return 0;
    return base * this.settings.masterVolume * this.settings.sfxVolume;
  }

  private effectiveMusicGain(base: number): number {
    if (this.settings.muted) return 0;
    return base * this.settings.masterVolume * this.settings.musicVolume;
  }

  private playToneRateLimited(
    key: string,
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gain: number,
    minIntervalMs: number
  ): void {
    const now = Date.now();
    const prev = this.lastPlayed.get(key) ?? 0;
    if (now - prev < minIntervalMs) return;
    this.lastPlayed.set(key, now);
    this.playTone(startFreq, endFreq, duration, type, gain);
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gain: number
  ): void {
    const vol = this.effectiveSfxGain(gain);
    if (!this.ctx || this.ctx.state !== 'running' || vol <= 0.001) return;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, startFreq), t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + duration);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    } catch {
      // ignore transient audio errors
    }
  }

  private playChord(
    freqs: readonly number[],
    duration: number,
    type: OscillatorType,
    gain: number
  ): void {
    const perVoice = gain / Math.max(1, freqs.length * 0.7);
    for (const f of freqs) {
      this.playTone(f, f * 1.005, duration, type, perVoice);
    }
  }

  private syncMusicTimer(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    const activePhase =
      this.musicPhase === 'DAY' ||
      this.musicPhase === 'DUSK' ||
      this.musicPhase === 'NIGHT' ||
      this.musicPhase === 'DAWN';
    if (
      !activePhase ||
      this.musicPaused ||
      this.settings.muted ||
      this.settings.musicVolume <= 0.01 ||
      this.settings.masterVolume <= 0.01 ||
      typeof setInterval !== 'function'
    ) {
      return;
    }
    const intervalMs = this.musicPhase === 'NIGHT' ? 480 : 920;
    this.musicTimer = setInterval(() => this.tickMusic(), intervalMs);
  }

  private tickMusic(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const isNight = this.musicPhase === 'NIGHT' || this.musicPhase === 'DUSK';
    const scale = isNight ? NIGHT_NOTES : DAY_NOTES;
    const note = scale[(this.musicStep * 2 + (isNight ? 0 : this.musicStep % 3)) % scale.length];
    this.musicStep += 1;
    const vol = this.effectiveMusicGain(isNight ? 0.075 : 0.06);
    if (vol <= 0.001) return;
    try {
      const t = this.ctx.currentTime;
      const dur = isNight ? 0.36 : 0.7;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = isNight ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(note, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    } catch {
      // ignore music tick errors
    }
  }
}
