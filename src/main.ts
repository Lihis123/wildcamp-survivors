import { assertValidRegistry } from './content/index';
import {
  clearSavedRun,
  getSavedRunSummary,
  loadRunFromStorage,
  saveRunToStorage
} from './engine/save';
import {
  FIXED_DT,
  banishDraftSpecies,
  buyCampUpgrade,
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
import { Renderer } from './render/renderer';
import './styles.css';
import { DialogsController } from './ui/dialogs';
import { HudController } from './ui/hud';

assertValidRegistry();

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
let state = createNewGame();
let paused = false;
let lastObservedPhase: GamePhase = state.phase;

const dialogs = new DialogsController({
  onStartNewRun: () => {
    clearSavedRun();
    paused = false;
    input.reset();
    startRun(state);
    syncPhaseDialogs();
  },
  onContinueRun: () => {
    const loaded = loadRunFromStorage();
    if (!loaded) {
      dialogs.showTitle(null);
      return;
    }
    state = loaded;
    paused = false;
    input.reset();
    lastObservedPhase = 'TITLE';
    syncPhaseDialogs();
  },
  onPickCard: (cardId) => {
    paused = false;
    input.reset();
    pickDraftCard(state, cardId);
    syncPhaseDialogs();
  },
  onPickRelic: (relicId) => {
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
      dialogs.refreshCamp(state);
      hud.update(state);
    }
  },
  onRepairCamp: () => {
    if (repairCamp(state)) {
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
    clearSavedRun();
    state = createNewGame();
    paused = false;
    input.reset();
    startRun(state);
    syncPhaseDialogs();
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
  onBurst: () => input.triggerBurst()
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
  } else if (state.phase === 'GAME_OVER') {
    paused = false;
    clearSavedRun();
    dialogs.showGameOver(state);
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
dialogs.showTitle(getSavedRunSummary());

let lastTime = performance.now();
let accumulator = 0;

function frame(now: number): void {
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const clampedDt = Math.min(0.05, Math.max(0, rawDt));

  if (!paused && !dialogs.isPauseOpen && !dialogs.isCampOpen && !dialogs.isEventOpen) {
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
  } else {
    // Advance ambient time slightly so campfire keeps breathing behind pause
    state.time += clampedDt * 0.15;
  }

  renderer.render(state, clampedDt, input.getJoystickVisual());
  hud.update(state);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
