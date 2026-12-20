import type { StorageLike } from './save';

export const SETTINGS_STORAGE_KEY = 'wildcamp_survivors_settings_v1';

export interface UserSettings {
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  muted: boolean;
  screenShake: boolean;
  reducedMotion: boolean;
  colorBlindGlyphs: boolean;
  showTips: boolean;
  dismissedTips: string[];
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function detectPrefersReducedMotion(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch {
    return false;
  }
  return false;
}

function clamp01(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(1, val));
}

export function createDefaultSettings(): UserSettings {
  const reduced = detectPrefersReducedMotion();
  return {
    masterVolume: 0.7,
    sfxVolume: 0.8,
    musicVolume: 0.45,
    muted: false,
    screenShake: !reduced,
    reducedMotion: reduced,
    colorBlindGlyphs: false,
    showTips: true,
    dismissedTips: []
  };
}

export function loadSettings(storage?: StorageLike | null): UserSettings {
  const base = createDefaultSettings();
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return base;
  try {
    const raw = store.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    if (!parsed || typeof parsed !== 'object') return base;

    return {
      masterVolume: clamp01(parsed.masterVolume, base.masterVolume),
      sfxVolume: clamp01(parsed.sfxVolume, base.sfxVolume),
      musicVolume: clamp01(parsed.musicVolume, base.musicVolume),
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : base.muted,
      screenShake: typeof parsed.screenShake === 'boolean' ? parsed.screenShake : base.screenShake,
      reducedMotion:
        typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : base.reducedMotion,
      colorBlindGlyphs:
        typeof parsed.colorBlindGlyphs === 'boolean'
          ? parsed.colorBlindGlyphs
          : base.colorBlindGlyphs,
      showTips: typeof parsed.showTips === 'boolean' ? parsed.showTips : base.showTips,
      dismissedTips: Array.isArray(parsed.dismissedTips)
        ? Array.from(new Set(parsed.dismissedTips.filter((t): t is string => typeof t === 'string')))
        : []
    };
  } catch {
    return base;
  }
}

export function saveSettings(settings: UserSettings, storage?: StorageLike | null): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return false;
  try {
    const normalized: UserSettings = {
      ...settings,
      masterVolume: clamp01(settings.masterVolume, 0.7),
      sfxVolume: clamp01(settings.sfxVolume, 0.8),
      musicVolume: clamp01(settings.musicVolume, 0.45),
      dismissedTips: Array.from(new Set(settings.dismissedTips))
    };
    store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function dismissTip(settings: UserSettings, tipId: string): void {
  if (!settings.dismissedTips.includes(tipId)) {
    settings.dismissedTips.push(tipId);
  }
}

export function resetDismissedTips(settings: UserSettings): void {
  settings.dismissedTips = [];
  settings.showTips = true;
}
