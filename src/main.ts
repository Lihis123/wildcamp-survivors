import { SoundEngine } from './audio/soundEngine';
import { assertValidRegistry } from './content/index';
import {
  attachAchievementWatcher,
  loadMetaProfile,
  parseSeedInput,
  recordRunToMeta,
  saveMetaProfile,
  unlockBiome,
  unlockMetaPerk,
  unlockRelic,
  unlockSpecies,
  unlockTrainer
} from './engine/meta';
import {
  clearSavedRun,
  getSavedRunSummary,
  loadRunFromStorage,
  saveRunToStorage
} from './engine/save';
import {
  dismissTip,
  loadSettings,
  resetDismissedTips,
  saveSettings,
  type UserSettings
} from './engine/settings';
import {
  FIXED_DT,
  banishDraftSpecies,
  buyCampUpgrade,
  continueIntoEndless,
  createNewGame,
  pickDraftCard,
  pickDraftRelic,
  repairCamp,
  rerollMorningDraft,
  resolveDayEventOption,
  skipMorningDraft,
  startRun,
  stepSimulation
} from './engine/simulation';
import type { GamePhase } from './engine/types';
import { InputManager } from './input/inputManager';
import { assetManager } from './render/assets';
import { Renderer } from './render/renderer';
import './styles.css';
import { DialogsController } from './ui/dialogs';
import { HudController } from './ui/hud';
import { selectNextTip } from './ui/tips';

assertValidRegistry();

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
const metaProfile = loadMetaProfile();
const settings: UserSettings = loadSettings();
const soundEngine = new SoundEngine();
soundEngine.applySettings(settings);

function applyReducedMotionClass(): void {
  document.body.classList.toggle('reduced-motion', settings.reducedMotion);
}
applyReducedMotionClass();

function makeRunOptions(isDailyRun = false) {
  return {
    trainerId: metaProfile.selectedTrainerId,
    heatLevel: metaProfile.selectedHeatLevel,
    isDailyRun,
    unlockedPerks: metaProfile.unlockedPerks,
    unlockedSpeciesIds: metaProfile.unlockedSpecies,
    unlockedRelicIds: metaProfile.unlockedRelics,
    unlockedBiomeIds: metaProfile.unlockedBiomes
  };
}

let state = createNewGame(undefined, makeRunOptions());
let detachAudio = soundEngine.attachToState(state);
let detachAchievements = attachAchievementWatcher(state, metaProfile, () => {
  saveMetaProfile(metaProfile);
  soundEngine.playUpgrade();
});
let paused = false;
let lastObservedPhase: GamePhase = state.phase;
let runRecordedToMeta = false;

function reattachWatchers(): void {
  detachAudio();
  detachAchievements();
  detachAudio = soundEngine.attachToState(state);
  detachAchievements = attachAchievementWatcher(state, metaProfile, () => {
    saveMetaProfile(metaProfile);
    soundEngine.playUpgrade();
  });
}

const unlockAudioOnce = () => {
  soundEngine.unlock();
};
document.addEventListener('pointerdown', unlockAudioOnce, { once: true });
document.addEventListener('keydown', unlockAudioOnce, { once: true });

function startFreshRun(seed?: number, isDailyRun = false): void {
  clearSavedRun();
  state = createNewGame(seed, makeRunOptions(isDailyRun));
  reattachWatchers();
  runRecordedToMeta = false;
  paused = false;
  input.reset();
  startRun(state);
  syncPhaseDialogs();
}

const dialogs = new DialogsController({
  onStartNewRun: (params) => {
    metaProfile.selectedTrainerId = params.trainerId;
    metaProfile.selectedHeatLevel = params.heatLevel;
    saveMetaProfile(metaProfile);
    const parsedSeed = parseSeedInput(params.seedRaw);
    startFreshRun(parsedSeed, params.isDailyRun);
  },
  onContinueRun: () => {
    const loaded = loadRunFromStorage();
    if (!loaded) {
      dialogs.showTitle(null, metaProfile);
      return;
    }
    state = loaded;
    reattachWatchers();
    runRecordedToMeta = false;
    paused = false;
    input.reset();
    lastObservedPhase = 'TITLE';
    syncPhaseDialogs();
  },
  onPickCard: (cardId) => {
    soundEngine.playUiClick();
    paused = false;
    input.reset();
    pickDraftCard(state, cardId);
    syncPhaseDialogs();
  },
  onPickRelic: (relicId) => {
    soundEngine.playUpgrade();
    paused = false;
    input.reset();
    pickDraftRelic(state, relicId);
    syncPhaseDialogs();
  },
  onRerollDraft: () => {
    if (rerollMorningDraft(state)) {
      dialogs.refreshDraft(state);
    }
  },
  onBanishSpecies: (speciesId) => {
    if (banishDraftSpecies(state, speciesId)) {
      dialogs.refreshDraft(state);
    }
  },
  onSkipDraft: () => {
    if (skipMorningDraft(state)) {
      dialogs.closeDraft();
      paused = false;
      input.reset();
      syncPhaseDialogs();
    }
  },
  onResolveEvent: (optionId) => {
    resolveDayEventOption(state, optionId);
    input.reset();
  },
  onBuyCampUpgrade: (id) => {
    if (buyCampUpgrade(state, id)) {
      soundEngine.playUpgrade();
      dialogs.refreshCamp(state);
      hud.update(state);
    }
  },
  onRepairCamp: () => {
    if (repairCamp(state)) {
      soundEngine.playUpgrade();
      dialogs.refreshCamp(state);
      hud.update(state);
    }
  },
  onCloseCamp: () => {
    input.reset();
  },
  onResume: () => {
    paused = false;
    input.reset();
  },
  onRestart: () => {
    startFreshRun();
  },
  onReturnToTitle: () => {
    paused = false;
    input.reset();
    state = createNewGame(undefined, makeRunOptions());
    reattachWatchers();
    lastObservedPhase = 'TITLE';
    runRecordedToMeta = false;
    dialogs.showTitle(getSavedRunSummary(), metaProfile);
  },
  onContinueEndless: () => {
    if (continueIntoEndless(state)) {
      paused = false;
      input.reset();
      syncPhaseDialogs();
    }
  },
  onFinishVictory: () => {
    clearSavedRun();
    const reward = !runRecordedToMeta ? recordRunToMeta(metaProfile, state) : null;
    if (reward) {
      runRecordedToMeta = true;
      saveMetaProfile(metaProfile);
    }
    state.phase = 'GAME_OVER';
    lastObservedPhase = 'GAME_OVER';
    dialogs.showGameOver(state, reward);
  },
  onUnlockTrainer: (trainerId) => {
    if (unlockTrainer(metaProfile, trainerId)) {
      saveMetaProfile(metaProfile);
      dialogs.refreshMeta(metaProfile);
    }
  },
  onUnlockSpecies: (speciesId) => {
    if (unlockSpecies(metaProfile, speciesId)) {
      saveMetaProfile(metaProfile);
      dialogs.refreshMeta(metaProfile);
    }
  },
  onUnlockRelic: (relicId) => {
    if (unlockRelic(metaProfile, relicId)) {
      saveMetaProfile(metaProfile);
      dialogs.refreshMeta(metaProfile);
    }
  },
  onUnlockBiome: (biomeId) => {
    if (unlockBiome(metaProfile, biomeId)) {
      saveMetaProfile(metaProfile);
      dialogs.refreshMeta(metaProfile);
    }
  },
  onUnlockPerk: (perkId) => {
    if (unlockMetaPerk(metaProfile, perkId)) {
      saveMetaProfile(metaProfile);
      dialogs.refreshMeta(metaProfile);
    }
  },
  onSelectTrainer: (trainerId) => {
    metaProfile.selectedTrainerId = trainerId;
    saveMetaProfile(metaProfile);
  },
  onSelectHeat: (heat) => {
    metaProfile.selectedHeatLevel = heat;
    saveMetaProfile(metaProfile);
  },
  onUpdateSettings: (patch) => {
    Object.assign(settings, patch);
    saveSettings(settings);
    soundEngine.applySettings(settings);
    applyReducedMotionClass();
  },
  onResetTips: () => {
    resetDismissedTips(settings);
    saveSettings(settings);
  }
});

const input = new InputManager(canvas, renderer.camera, renderer.viewport, {
  onTogglePause: () => {
    if (dialogs.isDraftOpen) return;
    if (dialogs.isCampOpen) {
      dialogs.closeCamp();
      return;
    }
    if (
      state.phase === 'TITLE' ||
      state.phase === 'MORNING_DRAFT' ||
      state.phase === 'VICTORY' ||
      state.phase === 'GAME_OVER'
    ) {
      return;
    }
    if (dialogs.isPauseOpen) {
      dialogs.closePause();
    } else {
      paused = true;
      input.reset();
      saveRunToStorage(state);
      dialogs.showPause();
    }
  },
  onToggleCampModal: () => {
    if (state.phase !== 'DAY' || dialogs.isPauseOpen || dialogs.isDraftOpen) return;
    if (dialogs.isCampOpen) {
      dialogs.closeCamp();
    } else {
      input.reset();
      dialogs.showCamp(state);
    }
  },
  onDraftHotkey: (index) => {
    if (dialogs.isDraftOpen) {
      dialogs.pickDraftByIndex(index);
    }
  }
});

const hud = new HudController({
  onOpenCamp: () => {
    if (state.phase === 'DAY' && !dialogs.isPauseOpen) {
      input.reset();
      dialogs.showCamp(state);
    }
  },
  onStartNight: () => input.triggerStartNight(),
  onPause: () => {
    if (state.phase === 'DAY' || state.phase === 'DUSK' || state.phase === 'NIGHT' || state.phase === 'DAWN') {
      paused = true;
      input.reset();
      saveRunToStorage(state);
      dialogs.showPause();
    }
  },
  onDash: () => input.triggerDash(),
  onRecall: () => input.triggerRecall(),
  onBurst: () => input.triggerBurst(),
  onDismissTip: (tipId) => {
    dismissTip(settings, tipId);
    saveSettings(settings);
  }
});

function syncPhaseDialogs(): void {
  if (state.phase === lastObservedPhase) return;
  lastObservedPhase = state.phase;
  input.reset();

  if (state.phase !== 'DAY' && dialogs.isCampOpen) {
    dialogs.closeCamp();
  }
  if (state.phase === 'MORNING_DRAFT') {
    paused = false;
    if (state.day > 1 || state.companions.length > 0) {
      saveRunToStorage(state);
    }
    dialogs.showDraft(state);
  } else if (state.phase === 'VICTORY') {
    paused = false;
    clearSavedRun();
    soundEngine.playVictory();
    dialogs.showVictory(state);
  } else if (state.phase === 'GAME_OVER') {
    paused = false;
    clearSavedRun();
    soundEngine.playGameOver();
    const reward = !runRecordedToMeta ? recordRunToMeta(metaProfile, state) : null;
    if (reward) {
      runRecordedToMeta = true;
      saveMetaProfile(metaProfile);
    }
    dialogs.showGameOver(state, reward);
  }
}

document.addEventListener('visibilitychange', () => {
  if (
    document.visibilityState === 'hidden' &&
    !paused &&
    (state.phase === 'DAY' || state.phase === 'DUSK' || state.phase === 'NIGHT' || state.phase === 'DAWN')
  ) {
    paused = true;
    input.reset();
    saveRunToStorage(state);
    dialogs.showPause();
  }
});

// Show initial title modal (with Continue button if a valid save exists)
dialogs.syncSettings(settings);
dialogs.showTitle(getSavedRunSummary(), metaProfile);

// Load optional external AssetGen manifest (no-op fallback if empty or absent)
void assetManager.loadManifest('./assets/manifest.json').then((manifest) => {
  if (manifest.audio) {
    soundEngine.loadAudioManifest(manifest.audio);
  }
  dialogs.applyUiAssets();
});

let lastTime = performance.now();
let accumulator = 0;

function frame(now: number): void {
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const clampedDt = Math.min(0.05, Math.max(0, rawDt));

  const simPaused =
    paused ||
    dialogs.isPauseOpen ||
    dialogs.isCampOpen ||
    dialogs.isEventOpen ||
    dialogs.isSettingsOpen;

  soundEngine.setMusicPhase(state.phase, simPaused);

  if (!simPaused) {
    if (state.hitstopTimer > 0 && !settings.reducedMotion) {
      state.hitstopTimer = Math.max(0, state.hitstopTimer - clampedDt);
    } else {
      if (settings.reducedMotion && state.hitstopTimer > 0) {
        state.hitstopTimer = 0;
      }
      accumulator += clampedDt;
      while (accumulator >= FIXED_DT) {
        const inp = input.consumeInput();
        stepSimulation(state, inp, FIXED_DT);
        accumulator -= FIXED_DT;
        syncPhaseDialogs();
        if (state.activeDayEventId && !dialogs.isEventOpen) {
          const ev = state.map.dayEvents.find((d) => d.id === state.activeDayEventId);
          if (ev) {
            input.reset();
            dialogs.showDayEvent(state, ev);
            break;
          }
        }
      }
    }
  } else {
    // Advance ambient time slightly so campfire keeps breathing behind pause
    state.time += clampedDt * 0.15;
  }

  renderer.render(state, clampedDt, input.getJoystickVisual(), {
    screenShake: settings.screenShake,
    reducedMotion: settings.reducedMotion,
    colorBlindGlyphs: settings.colorBlindGlyphs
  });
  hud.update(state);
  hud.setTip(
    !simPaused && (state.phase === 'DAY' || state.phase === 'NIGHT')
      ? selectNextTip(state, settings)
      : null
  );
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
