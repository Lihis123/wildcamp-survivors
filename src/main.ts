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
  stepSimulation,
  toggleCompanionGather
} from './engine/simulation';
import type { GamePhase } from './engine/types';
import { InputManager } from './input/inputManager';
import { CoopClient } from './net/client';
import {
  applyMapInitToState,
  applySnapshotToClientState,
  createClientInterpState,
  interpolateClientState
} from './net/snapshot';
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
let coopActive = false;
let coopDraftCountdown: number | null = null;
const coopInterp = createClientInterpState();
let lastDraftSig = '';

const coopClient = new CoopClient({
  onWelcome: (playerId, roomCode) => {
    state.localPlayerId = playerId;
    dialogs.setCoopError(null);
    if (window.history?.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.set('room', roomCode);
      window.history.replaceState({}, '', url.toString());
    }
  },
  onLobby: (lobby) => {
    if (lobby.status === 'LOBBY') {
      coopActive = false;
      paused = false;
      coopDraftCountdown = null;
      dialogs.updateCoopLobby(lobby, coopClient.playerId);
    } else {
      coopActive = true;
      dialogs.closeCoopLobby();
    }
  },
  onMapInit: (payload) => {
    coopActive = true;
    state = applyMapInitToState(
      state.coopMode ? state : null,
      payload,
      coopClient.playerId ?? payload.coopPlayers[0]?.id ?? 'p-0'
    );
    reattachWatchers();
    runRecordedToMeta = false;
    paused = false;
    lastDraftSig = '';
    input.reset();
    dialogs.closeCoopLobby();
  },
  onSnapshot: (snapshot) => {
    if (!coopActive || !state.coopMode) return;
    coopDraftCountdown = snapshot.draftCountdown;
    applySnapshotToClientState(
      state,
      snapshot,
      coopInterp,
      coopClient.playerId ?? state.localPlayerId ?? state.player.id ?? 'p-0'
    );
    syncPhaseDialogs();
    if (state.phase === 'MORNING_DRAFT' && dialogs.isDraftOpen) {
      const local = state.player;
      const sig = `${local.draftReady ? 1 : 0}:${state.draftCards.map((c) => c.id).join(',')}:${Math.ceil(coopDraftCountdown ?? -1)}:${(state.players ?? []).filter((p) => p.draftReady).length}`;
      if (sig !== lastDraftSig) {
        lastDraftSig = sig;
        dialogs.refreshDraft(state, coopDraftCountdown);
      }
    }
    if (state.phase === 'DAY' && dialogs.isCampOpen) {
      dialogs.refreshCamp(state);
    }
    if (
      state.activeDayEventId &&
      !dialogs.isEventOpen &&
      (!state.activeDayEventOwnerId || state.activeDayEventOwnerId === coopClient.playerId)
    ) {
      const ev = state.map.dayEvents.find((d) => d.id === state.activeDayEventId);
      if (ev) {
        dialogs.showDayEvent(state, ev);
      }
    } else if (!state.activeDayEventId && dialogs.isEventOpen) {
      dialogs.closeDayEvent();
    }
  },
  onError: (message) => {
    dialogs.setCoopError(message);
  },
  onDisconnect: (reason) => {
    if (coopActive) {
      dialogs.showCoopLobby({
        prefillCode: coopClient.roomCode ?? undefined,
        serverConfigured: coopClient.isConfigured(),
        serverUrl: coopClient.getServerUrl(),
        defaultTrainerId: metaProfile.selectedTrainerId
      });
    }
    dialogs.setCoopError(reason);
    coopActive = false;
  }
});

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
    if (coopActive) {
      coopClient.sendAction({ type: 'pick_card', cardId });
      return;
    }
    pickDraftCard(state, cardId);
    syncPhaseDialogs();
  },
  onPickRelic: (relicId) => {
    soundEngine.playUpgrade();
    paused = false;
    input.reset();
    if (coopActive) {
      coopClient.sendAction({ type: 'pick_relic', relicId });
      return;
    }
    pickDraftRelic(state, relicId);
    syncPhaseDialogs();
  },
  onRerollDraft: () => {
    if (coopActive) {
      coopClient.sendAction({ type: 'reroll_draft' });
      return;
    }
    if (rerollMorningDraft(state)) {
      dialogs.refreshDraft(state);
    }
  },
  onBanishSpecies: (speciesId) => {
    if (coopActive) {
      coopClient.sendAction({ type: 'banish_species', speciesId });
      return;
    }
    if (banishDraftSpecies(state, speciesId)) {
      dialogs.refreshDraft(state);
    }
  },
  onSkipDraft: () => {
    if (coopActive) {
      coopClient.sendAction({ type: 'skip_draft' });
      return;
    }
    if (skipMorningDraft(state)) {
      dialogs.closeDraft();
      paused = false;
      input.reset();
      syncPhaseDialogs();
    }
  },
  onResolveEvent: (optionId) => {
    if (coopActive) {
      coopClient.sendAction({ type: 'resolve_event', optionId });
      input.reset();
      return;
    }
    resolveDayEventOption(state, optionId);
    input.reset();
  },
  onBuyCampUpgrade: (id) => {
    if (coopActive) {
      soundEngine.playUpgrade();
      coopClient.sendAction({ type: 'buy_camp', id });
      return;
    }
    if (buyCampUpgrade(state, id)) {
      soundEngine.playUpgrade();
      dialogs.refreshCamp(state);
      hud.update(state);
    }
  },
  onRepairCamp: () => {
    if (coopActive) {
      soundEngine.playUpgrade();
      coopClient.sendAction({ type: 'repair_camp' });
      return;
    }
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
    if (coopActive) {
      coopClient.disconnect(true);
      coopActive = false;
    }
    paused = false;
    input.reset();
    state = createNewGame(undefined, makeRunOptions());
    reattachWatchers();
    lastObservedPhase = 'TITLE';
    runRecordedToMeta = false;
    dialogs.showTitle(getSavedRunSummary(), metaProfile);
  },
  onContinueEndless: () => {
    if (coopActive) {
      coopClient.sendAction({ type: 'continue_endless' });
      return;
    }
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
  },
  onOpenCoop: () => {
    dialogs.showCoopLobby({
      serverConfigured: coopClient.isConfigured(),
      serverUrl: coopClient.getServerUrl(),
      defaultTrainerId: metaProfile.selectedTrainerId
    });
  },
  onCoopCreateRoom: (name, trainerId, serverUrl) => {
    if (serverUrl) coopClient.setServerUrl(serverUrl);
    void coopClient.createRoom(name, trainerId).catch((err: unknown) => {
      dialogs.setCoopError(err instanceof Error ? err.message : 'Failed to create room.');
    });
  },
  onCoopJoinRoom: (code, name, trainerId, serverUrl) => {
    if (serverUrl) coopClient.setServerUrl(serverUrl);
    void coopClient.joinRoom(code, name, trainerId).catch((err: unknown) => {
      dialogs.setCoopError(err instanceof Error ? err.message : 'Failed to join room.');
    });
  },
  onCoopUpdateLobby: (patch) => {
    coopClient.updateLobby(patch);
  },
  onCoopStartGame: () => {
    coopClient.startGame();
  },
  onCoopLeaveRoom: () => {
    coopClient.disconnect(true);
    coopActive = false;
    paused = false;
    if (window.history?.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }
    state = createNewGame(undefined, makeRunOptions());
    reattachWatchers();
    lastObservedPhase = 'TITLE';
    dialogs.showTitle(getSavedRunSummary(), metaProfile);
  },
  onCoopReturnToLobby: () => {
    if (coopActive) {
      coopClient.sendAction({ type: 'return_to_lobby' });
    }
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
      input.reset();
      if (!coopActive) {
        paused = true;
        saveRunToStorage(state);
      }
      dialogs.showPause(coopActive);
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
      input.reset();
      if (!coopActive) {
        paused = true;
        saveRunToStorage(state);
      }
      dialogs.showPause(coopActive);
    }
  },
  onDash: () => input.triggerDash(),
  onRecall: () => input.triggerRecall(),
  onBurst: () => input.triggerBurst(),
  onGatherAll: () => input.triggerGather(),
  onTogglePetGather: (companionId) => {
    if (state.phase !== 'DAY') return;
    soundEngine.playUiClick();
    if (coopActive) {
      coopClient.sendAction({ type: 'toggle_gather', companionId });
    } else {
      toggleCompanionGather(state, companionId);
    }
  },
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
    if (!coopActive && (state.day > 1 || state.companions.length > 0)) {
      saveRunToStorage(state);
    }
    dialogs.showDraft(state);
  } else if (state.phase === 'DAY' && dialogs.isDraftOpen) {
    dialogs.closeDraft();
  } else if (state.phase === 'VICTORY') {
    paused = false;
    if (!coopActive) clearSavedRun();
    soundEngine.playVictory();
    dialogs.showVictory(state);
  } else if (state.phase === 'GAME_OVER') {
    paused = false;
    if (!coopActive) clearSavedRun();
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
    !coopActive &&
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

// Show initial title modal (or jump straight to Co-op Lobby if opened via ?room=CODE invite link)
dialogs.syncSettings(settings);
const urlRoomCode = new URLSearchParams(window.location.search).get('room');
if (urlRoomCode && /^[A-Za-z0-9]{4}$/.test(urlRoomCode.trim())) {
  dialogs.showCoopLobby({
    prefillCode: urlRoomCode.trim().toUpperCase(),
    serverConfigured: coopClient.isConfigured(),
    serverUrl: coopClient.getServerUrl(),
    defaultTrainerId: metaProfile.selectedTrainerId
  });
} else {
  dialogs.showTitle(getSavedRunSummary(), metaProfile);
}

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
    !coopActive &&
    (paused ||
      dialogs.isPauseOpen ||
      dialogs.isCampOpen ||
      dialogs.isEventOpen ||
      dialogs.isSettingsOpen);

  soundEngine.setMusicPhase(state.phase, simPaused);

  if (coopActive) {
    if (
      state.phase === 'DAY' ||
      state.phase === 'DUSK' ||
      state.phase === 'NIGHT' ||
      state.phase === 'DAWN'
    ) {
      const inp = input.consumeInput();
      coopClient.sendInput(inp);
    }
    interpolateClientState(state, coopInterp, clampedDt);
  } else if (!simPaused) {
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
  hud.update(state, coopActive ? { roomCode: coopClient.roomCode, rttMs: coopClient.rttMs } : undefined);
  hud.setTip(
    !simPaused && (state.phase === 'DAY' || state.phase === 'NIGHT')
      ? selectNextTip(state, settings)
      : null
  );
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
