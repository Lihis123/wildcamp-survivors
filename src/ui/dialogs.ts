import {
  getAllAchievements,
  getAllBiomes,
  getAllMetaPerks,
  getAllRelics,
  getAllSpecies,
  getAllTrainers,
  getRelicDef,
  getTrainerDef
} from '../content/index';
import {
  CAMP_REPAIR_COST,
  CAMP_UPGRADE_DEFS,
  canAfford,
  getCampUpgradeCost,
  getCampUpgradePreview
} from '../engine/camp';
import {
  DRAFT_SKIP_ESSENCE,
  DRAFT_SKIP_TIMBER,
  MAX_BANISHES_PER_RUN,
  getDraftRerollCost
} from '../engine/cards';
import { getDraftReadyCounts, getLocalPlayer, getPlayerCompanions } from '../engine/coop';
import type { LobbyState } from '../net/protocol';
import {
  getCoreElements,
  getElementMatchupSummary,
  getElementMeta
} from '../engine/elements';
import {
  getDailySeed,
  type MetaProfile,
  type RecordRunResult
} from '../engine/meta';
import type { SaveSummary } from '../engine/save';
import type { UserSettings } from '../engine/settings';
import { assetManager } from '../render/assets';
import type {
  BiomeId,
  CampUpgradeId,
  DayEvent,
  DraftCard,
  GameState,
  MetaPerkId,
  RelicId,
  TrainerId
} from '../engine/types';

export interface RunStartParams {
  trainerId: TrainerId;
  heatLevel: number;
  seedRaw: string;
  isDailyRun: boolean;
}

export interface DialogCallbacks {
  onStartNewRun: (params: RunStartParams) => void;
  onContinueRun: () => void;
  onPickCard: (cardId: string) => void;
  onPickRelic: (relicId: RelicId) => void;
  onRerollDraft: () => void;
  onBanishSpecies: (speciesId: string) => void;
  onSkipDraft: () => void;
  onResolveEvent: (optionId: string) => void;
  onBuyCampUpgrade: (id: CampUpgradeId) => void;
  onRepairCamp: () => void;
  onCloseCamp: () => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnToTitle: () => void;
  onContinueEndless: () => void;
  onFinishVictory: () => void;
  onUnlockTrainer: (trainerId: TrainerId) => void;
  onUnlockSpecies: (speciesId: string) => void;
  onUnlockRelic: (relicId: RelicId) => void;
  onUnlockBiome: (biomeId: BiomeId) => void;
  onUnlockPerk: (perkId: MetaPerkId) => void;
  onSelectTrainer: (trainerId: TrainerId) => void;
  onSelectHeat: (heat: number) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onResetTips: () => void;
  onOpenCoop: () => void;
  onCoopCreateRoom: (name: string, trainerId: TrainerId, serverUrl?: string) => void;
  onCoopJoinRoom: (code: string, name: string, trainerId: TrainerId, serverUrl?: string) => void;
  onCoopUpdateLobby: (patch: {
    name?: string;
    trainerId?: TrainerId;
    ready?: boolean;
    heatLevel?: number;
    seedRaw?: string;
  }) => void;
  onCoopStartGame: () => void;
  onCoopLeaveRoom: () => void;
  onCoopReturnToLobby: () => void;
}

export class DialogsController {
  private btnContinueRun = document.getElementById('btn-continue-run') as HTMLButtonElement | null;
  private titleDialog = document.getElementById('dialog-title') as HTMLDialogElement;
  private draftDialog = document.getElementById('dialog-draft') as HTMLDialogElement;
  private eventDialog = document.getElementById('dialog-event') as HTMLDialogElement | null;
  private campDialog = document.getElementById('dialog-camp') as HTMLDialogElement;
  private pauseDialog = document.getElementById('dialog-pause') as HTMLDialogElement;
  private gameOverDialog = document.getElementById('dialog-gameover') as HTMLDialogElement;
  private victoryDialog = document.getElementById('dialog-victory') as HTMLDialogElement | null;
  private metaDialog = document.getElementById('dialog-meta') as HTMLDialogElement | null;
  private settingsDialog = document.getElementById('dialog-settings') as HTMLDialogElement | null;
  private coopDialog = document.getElementById('dialog-coop') as HTMLDialogElement | null;
  private btnOpenCoop = document.getElementById('btn-open-coop') as HTMLButtonElement | null;
  private coopRoomBadge = document.getElementById('coop-room-badge') as HTMLElement | null;
  private coopError = document.getElementById('coop-error') as HTMLElement | null;
  private coopLanding = document.getElementById('coop-landing') as HTMLElement | null;
  private coopRoomView = document.getElementById('coop-room-view') as HTMLElement | null;
  private coopName = document.getElementById('coop-name') as HTMLInputElement | null;
  private coopTrainerSelect = document.getElementById('coop-trainer-select') as HTMLSelectElement | null;
  private coopServerNote = document.getElementById('coop-server-note') as HTMLElement | null;
  private coopServerUrl = document.getElementById('coop-server-url') as HTMLInputElement | null;
  private btnCoopCreate = document.getElementById('btn-coop-create') as HTMLButtonElement | null;
  private coopJoinCode = document.getElementById('coop-join-code') as HTMLInputElement | null;
  private btnCoopJoin = document.getElementById('btn-coop-join') as HTMLButtonElement | null;
  private btnCoopBack = document.getElementById('btn-coop-back') as HTMLButtonElement | null;
  private coopCodeDisplay = document.getElementById('coop-code-display') as HTMLElement | null;
  private btnCoopCopy = document.getElementById('btn-coop-copy') as HTMLButtonElement | null;
  private btnCoopShare = document.getElementById('btn-coop-share') as HTMLButtonElement | null;
  private coopHeat = document.getElementById('coop-heat') as HTMLSelectElement | null;
  private coopSeed = document.getElementById('coop-seed') as HTMLInputElement | null;
  private coopRoomTrainer = document.getElementById('coop-room-trainer') as HTMLSelectElement | null;
  private coopPlayerList = document.getElementById('coop-player-list') as HTMLElement | null;
  private btnCoopStart = document.getElementById('btn-coop-start') as HTMLButtonElement | null;
  private btnCoopReady = document.getElementById('btn-coop-ready') as HTMLButtonElement | null;
  private btnCoopLeave = document.getElementById('btn-coop-leave') as HTMLButtonElement | null;
  private draftWaiting = document.getElementById('draft-waiting') as HTMLElement | null;
  private draftWaitingText = document.getElementById('draft-waiting-text') as HTMLElement | null;
  private draftWaitingCountdown = document.getElementById('draft-waiting-countdown') as HTMLElement | null;
  private lastCoopLobby: LobbyState | null = null;
  private localCoopId: string | null = null;
  private isCoopDraft = false;

  private btnOpenSettings = document.getElementById('btn-open-settings') as HTMLButtonElement | null;
  private btnPauseSettings = document.getElementById('btn-pause-settings') as HTMLButtonElement | null;
  private settingMasterVol = document.getElementById('setting-master-vol') as HTMLInputElement | null;
  private settingMasterVal = document.getElementById('setting-master-val') as HTMLElement | null;
  private settingSfxVol = document.getElementById('setting-sfx-vol') as HTMLInputElement | null;
  private settingSfxVal = document.getElementById('setting-sfx-val') as HTMLElement | null;
  private settingMusicVol = document.getElementById('setting-music-vol') as HTMLInputElement | null;
  private settingMusicVal = document.getElementById('setting-music-val') as HTMLElement | null;
  private settingMuted = document.getElementById('setting-muted') as HTMLInputElement | null;
  private settingShake = document.getElementById('setting-shake') as HTMLInputElement | null;
  private settingReducedMotion = document.getElementById('setting-reduced-motion') as HTMLInputElement | null;
  private settingColorBlind = document.getElementById('setting-colorblind') as HTMLInputElement | null;
  private settingTips = document.getElementById('setting-tips') as HTMLInputElement | null;
  private btnResetTips = document.getElementById('btn-reset-tips') as HTMLButtonElement | null;
  private lastSettings: UserSettings | null = null;

  private titleStarshards = document.getElementById('title-starshards') as HTMLElement | null;
  private titleBest = document.getElementById('title-best') as HTMLElement | null;
  private selectTrainer = document.getElementById('select-trainer') as HTMLSelectElement | null;
  private selectHeat = document.getElementById('select-heat') as HTMLSelectElement | null;
  private inputSeed = document.getElementById('input-seed') as HTMLInputElement | null;
  private btnDailySeed = document.getElementById('btn-daily-seed') as HTMLButtonElement | null;
  private btnOpenMeta = document.getElementById('btn-open-meta') as HTMLButtonElement | null;
  private titleTrainerDesc = document.getElementById('title-trainer-desc') as HTMLElement | null;
  private titleTrainerPortrait = document.getElementById('title-trainer-portrait') as HTMLImageElement | null;
  private victorySummary = document.getElementById('victory-summary') as HTMLElement | null;
  private victoryRewards = document.getElementById('victory-rewards') as HTMLElement | null;
  private victoryRoster = document.getElementById('victory-roster') as HTMLElement | null;
  private metaStarshards = document.getElementById('meta-starshards') as HTMLElement | null;
  private metaTrainers = document.getElementById('meta-trainers') as HTMLElement | null;
  private metaSpecies = document.getElementById('meta-species') as HTMLElement | null;
  private metaRelics = document.getElementById('meta-relics') as HTMLElement | null;
  private metaBiomes = document.getElementById('meta-biomes') as HTMLElement | null;
  private metaPerks = document.getElementById('meta-perks') as HTMLElement | null;
  private metaAchievements = document.getElementById('meta-achievements') as HTMLElement | null;
  private metaHistory = document.getElementById('meta-history') as HTMLElement | null;
  private gameOverRewards = document.getElementById('gameover-rewards') as HTMLElement | null;
  private statBosses = document.getElementById('stat-bosses') as HTMLElement | null;
  private statScore = document.getElementById('stat-score') as HTMLElement | null;
  private pendingDailySeed: number | null = null;
  private lastMetaProfile: MetaProfile | null = null;

  private campEyebrow = document.getElementById('camp-eyebrow') as HTMLElement;
  private campModalTimber = document.getElementById('camp-modal-timber') as HTMLElement;
  private campModalEssence = document.getElementById('camp-modal-essence') as HTMLElement;
  private campModalHp = document.getElementById('camp-modal-hp') as HTMLElement;
  private btnCampRepair = document.getElementById('btn-camp-repair') as HTMLButtonElement;
  private campUpgradeGrid = document.getElementById('camp-upgrade-grid') as HTMLElement;

  private draftEyebrow = document.getElementById('draft-eyebrow') as HTMLElement;
  private draftCardsContainer = document.getElementById('draft-cards') as HTMLElement;
  private draftRelicsWrap = document.getElementById('draft-relics-wrap') as HTMLElement | null;
  private draftRelicsContainer = document.getElementById('draft-relics') as HTMLElement | null;
  private btnDraftReroll = document.getElementById('btn-draft-reroll') as HTMLButtonElement | null;
  private btnDraftSkip = document.getElementById('btn-draft-skip') as HTMLButtonElement | null;
  private draftBanishInfo = document.getElementById('draft-banish-info') as HTMLElement | null;
  private eventHeading = document.getElementById('event-heading') as HTMLElement | null;
  private eventPortrait = document.getElementById('event-portrait') as HTMLImageElement | null;
  private eventDesc = document.getElementById('event-desc') as HTMLElement | null;
  private eventOptions = document.getElementById('event-options') as HTMLElement | null;
  private pauseTypeChart = document.getElementById('pause-type-chart') as HTMLElement | null;
  private gameOverHeading = document.getElementById('gameover-heading') as HTMLElement;
  private gameOverReason = document.getElementById('gameover-reason') as HTMLElement;
  private statNights = document.getElementById('stat-nights') as HTMLElement;
  private statKills = document.getElementById('stat-kills') as HTMLElement;
  private statCards = document.getElementById('stat-cards') as HTMLElement;
  private statEvolutions = document.getElementById('stat-evolutions') as HTMLElement;
  private statCampLevel = document.getElementById('stat-camp-level') as HTMLElement;
  private statSeed = document.getElementById('stat-seed') as HTMLElement;
  private gameOverRoster = document.getElementById('gameover-roster') as HTMLElement;

  private currentCards: DraftCard[] = [];
  private callbacks: DialogCallbacks;

  constructor(callbacks: DialogCallbacks) {
    this.callbacks = callbacks;

    const btnNewRun = document.getElementById('btn-new-run') as HTMLButtonElement;
    btnNewRun.addEventListener('click', () => {
      if (this.titleDialog.open) this.titleDialog.close('start');
      const seedRaw = this.inputSeed?.value ?? '';
      const isDailyRun =
        this.pendingDailySeed !== null && seedRaw.trim() === String(this.pendingDailySeed);
      this.callbacks.onStartNewRun({
        trainerId: this.selectTrainer?.value || 'ranger',
        heatLevel: Number(this.selectHeat?.value ?? 0) || 0,
        seedRaw,
        isDailyRun
      });
    });

    this.selectTrainer?.addEventListener('change', () => {
      const id = this.selectTrainer?.value || 'ranger';
      this.callbacks.onSelectTrainer(id);
      this.updateTrainerDesc(id);
    });

    this.selectHeat?.addEventListener('change', () => {
      this.callbacks.onSelectHeat(Number(this.selectHeat?.value ?? 0) || 0);
    });

    this.btnDailySeed?.addEventListener('click', () => {
      const daily = getDailySeed();
      this.pendingDailySeed = daily;
      if (this.inputSeed) this.inputSeed.value = String(daily);
    });

    this.btnOpenMeta?.addEventListener('click', () => {
      if (this.lastMetaProfile) {
        this.showMeta(this.lastMetaProfile);
      }
    });

    this.btnOpenSettings?.addEventListener('click', () => {
      if (this.lastSettings) this.showSettings(this.lastSettings);
    });

    this.btnOpenCoop?.addEventListener('click', () => {
      this.callbacks.onOpenCoop();
    });

    this.btnCoopBack?.addEventListener('click', () => {
      this.closeCoopLobby();
      this.showTitle(undefined, this.lastMetaProfile ?? undefined);
    });

    this.btnCoopCreate?.addEventListener('click', () => {
      const name = this.coopName?.value.trim() || 'Trainer';
      const trainerId = this.coopTrainerSelect?.value || 'ranger';
      const serverUrl = this.coopServerUrl?.value.trim() || undefined;
      this.setCoopError(null);
      this.callbacks.onCoopCreateRoom(name, trainerId, serverUrl);
    });

    this.btnCoopJoin?.addEventListener('click', () => {
      const code = this.coopJoinCode?.value.trim().toUpperCase() || '';
      const name = this.coopName?.value.trim() || 'Trainer';
      const trainerId = this.coopTrainerSelect?.value || 'ranger';
      const serverUrl = this.coopServerUrl?.value.trim() || undefined;
      this.setCoopError(null);
      this.callbacks.onCoopJoinRoom(code, name, trainerId, serverUrl);
    });

    this.btnCoopCopy?.addEventListener('click', () => {
      if (!this.lastCoopLobby) return;
      const shareUrl = `${window.location.origin}${window.location.pathname}?room=${this.lastCoopLobby.roomCode}`;
      void navigator.clipboard?.writeText(shareUrl).then(() => {
        if (this.btnCoopCopy) {
          this.btnCoopCopy.textContent = 'Copied!';
          window.setTimeout(() => {
            if (this.btnCoopCopy) this.btnCoopCopy.textContent = 'Copy Link';
          }, 1600);
        }
      });
    });

    if (this.btnCoopShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      this.btnCoopShare.hidden = false;
      this.btnCoopShare.addEventListener('click', () => {
        if (!this.lastCoopLobby) return;
        const shareUrl = `${window.location.origin}${window.location.pathname}?room=${this.lastCoopLobby.roomCode}`;
        void navigator.share({
          title: 'Wildcamp Survivors Co-op',
          text: `Join my Wildcamp Survivors room (${this.lastCoopLobby.roomCode})!`,
          url: shareUrl
        }).catch(() => {
          // User canceled share sheet
        });
      });
    }

    this.coopHeat?.addEventListener('change', () => {
      this.callbacks.onCoopUpdateLobby({ heatLevel: Number(this.coopHeat?.value ?? 0) || 0 });
    });

    this.coopSeed?.addEventListener('change', () => {
      this.callbacks.onCoopUpdateLobby({ seedRaw: this.coopSeed?.value ?? '' });
    });

    this.coopRoomTrainer?.addEventListener('change', () => {
      this.callbacks.onCoopUpdateLobby({ trainerId: this.coopRoomTrainer?.value || 'ranger' });
    });

    this.btnCoopStart?.addEventListener('click', () => {
      this.callbacks.onCoopStartGame();
    });

    this.btnCoopReady?.addEventListener('click', () => {
      const me = this.lastCoopLobby?.players.find((p) => p.id === this.localCoopId);
      if (me) {
        this.callbacks.onCoopUpdateLobby({ ready: !me.ready });
      }
    });

    this.btnCoopLeave?.addEventListener('click', () => {
      this.callbacks.onCoopLeaveRoom();
    });

    this.btnPauseSettings?.addEventListener('click', () => {
      if (this.lastSettings) this.showSettings(this.lastSettings);
    });

    this.settingMasterVol?.addEventListener('input', () => {
      const v = Number(this.settingMasterVol?.value ?? 0.7);
      if (this.settingMasterVal) this.settingMasterVal.textContent = `${Math.round(v * 100)}%`;
      this.callbacks.onUpdateSettings({ masterVolume: v });
    });

    this.settingSfxVol?.addEventListener('input', () => {
      const v = Number(this.settingSfxVol?.value ?? 0.8);
      if (this.settingSfxVal) this.settingSfxVal.textContent = `${Math.round(v * 100)}%`;
      this.callbacks.onUpdateSettings({ sfxVolume: v });
    });

    this.settingMusicVol?.addEventListener('input', () => {
      const v = Number(this.settingMusicVol?.value ?? 0.45);
      if (this.settingMusicVal) this.settingMusicVal.textContent = `${Math.round(v * 100)}%`;
      this.callbacks.onUpdateSettings({ musicVolume: v });
    });

    this.settingMuted?.addEventListener('change', () => {
      this.callbacks.onUpdateSettings({ muted: Boolean(this.settingMuted?.checked) });
    });

    this.settingShake?.addEventListener('change', () => {
      this.callbacks.onUpdateSettings({ screenShake: Boolean(this.settingShake?.checked) });
    });

    this.settingReducedMotion?.addEventListener('change', () => {
      this.callbacks.onUpdateSettings({
        reducedMotion: Boolean(this.settingReducedMotion?.checked)
      });
    });

    this.settingColorBlind?.addEventListener('change', () => {
      this.callbacks.onUpdateSettings({
        colorBlindGlyphs: Boolean(this.settingColorBlind?.checked)
      });
    });

    this.settingTips?.addEventListener('change', () => {
      this.callbacks.onUpdateSettings({ showTips: Boolean(this.settingTips?.checked) });
    });

    this.btnResetTips?.addEventListener('click', () => {
      this.callbacks.onResetTips();
      if (this.settingTips) this.settingTips.checked = true;
    });

    const btnVictoryEndless = document.getElementById('btn-victory-endless') as HTMLButtonElement | null;
    btnVictoryEndless?.addEventListener('click', () => {
      if (this.victoryDialog?.open) this.victoryDialog.close('endless');
      this.callbacks.onContinueEndless();
    });

    const btnVictoryFinish = document.getElementById('btn-victory-finish') as HTMLButtonElement | null;
    btnVictoryFinish?.addEventListener('click', () => {
      if (this.victoryDialog?.open) this.victoryDialog.close('finish');
      this.callbacks.onFinishVictory();
    });

    this.victoryDialog?.addEventListener('cancel', (e) => {
      e.preventDefault();
    });

    this.btnContinueRun?.addEventListener('click', () => {
      if (this.titleDialog.open) this.titleDialog.close('continue');
      this.callbacks.onContinueRun();
    });

    // Guard draft modal against Escape/cancel dismissal when closedby="none" is unsupported (e.g. Safari)
    this.draftDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
    });

    this.gameOverDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
    });

    this.titleDialog.addEventListener('close', () => {
      this.titleDialog.returnValue = '';
    });

    this.draftDialog.addEventListener('close', () => {
      this.draftDialog.returnValue = '';
    });

    this.campDialog.addEventListener('close', () => {
      this.campDialog.returnValue = '';
      this.callbacks.onCloseCamp();
    });

    this.btnCampRepair.addEventListener('click', () => {
      this.callbacks.onRepairCamp();
    });

    this.btnDraftReroll?.addEventListener('click', () => {
      this.callbacks.onRerollDraft();
    });

    this.btnDraftSkip?.addEventListener('click', () => {
      this.callbacks.onSkipDraft();
    });

    this.eventDialog?.addEventListener('cancel', (e) => {
      e.preventDefault();
    });

    this.pauseDialog.addEventListener('close', () => {
      const value = this.pauseDialog.returnValue;
      this.pauseDialog.returnValue = '';
      if (value === 'restart') {
        this.callbacks.onRestart();
      } else if (value === 'leave_coop') {
        this.callbacks.onCoopLeaveRoom();
      } else {
        this.callbacks.onResume();
      }
    });

    this.gameOverDialog.addEventListener('close', () => {
      const value = this.gameOverDialog.returnValue;
      this.gameOverDialog.returnValue = '';
      if (value === 'restart') {
        this.callbacks.onRestart();
      } else if (value === 'coop_lobby') {
        this.callbacks.onCoopReturnToLobby();
      } else if (value === 'title') {
        this.callbacks.onReturnToTitle();
      }
    });

    this.renderTypeChart();
  }

  private renderTypeChart(): void {
    if (!this.pauseTypeChart) return;
    this.pauseTypeChart.replaceChildren();
    for (const elId of getCoreElements()) {
      const meta = getElementMeta(elId);
      const summary = getElementMatchupSummary(elId);
      const row = document.createElement('div');
      row.className = 'type-row';

      const chip = document.createElement('span');
      chip.className = `el-chip el-${elId}`;
      chip.style.backgroundColor = meta.color;
      this.populateElementChip(chip, elId, meta.name);

      const beatsText =
        summary.beats.length > 0
          ? summary.beats.map((id) => getElementMeta(id).name).join(', ')
          : 'none';
      const weakText =
        summary.weakTo.length > 0
          ? summary.weakTo.map((id) => getElementMeta(id).name).join(', ')
          : 'none';

      row.append(chip, document.createTextNode(` beats ${beatsText} · weak to ${weakText}`));
      this.pauseTypeChart.appendChild(row);
    }
  }

  get isAnyModalOpen(): boolean {
    return (
      this.titleDialog.open ||
      this.draftDialog.open ||
      Boolean(this.eventDialog?.open) ||
      this.campDialog.open ||
      this.pauseDialog.open ||
      Boolean(this.victoryDialog?.open) ||
      Boolean(this.metaDialog?.open) ||
      Boolean(this.settingsDialog?.open) ||
      this.gameOverDialog.open
    );
  }

  get isSettingsOpen(): boolean {
    return Boolean(this.settingsDialog?.open);
  }

  syncSettings(settings: UserSettings): void {
    this.lastSettings = settings;
    if (this.settingMasterVol) this.settingMasterVol.value = String(settings.masterVolume);
    if (this.settingMasterVal) this.settingMasterVal.textContent = `${Math.round(settings.masterVolume * 100)}%`;
    if (this.settingSfxVol) this.settingSfxVol.value = String(settings.sfxVolume);
    if (this.settingSfxVal) this.settingSfxVal.textContent = `${Math.round(settings.sfxVolume * 100)}%`;
    if (this.settingMusicVol) this.settingMusicVol.value = String(settings.musicVolume);
    if (this.settingMusicVal) this.settingMusicVal.textContent = `${Math.round(settings.musicVolume * 100)}%`;
    if (this.settingMuted) this.settingMuted.checked = settings.muted;
    if (this.settingShake) this.settingShake.checked = settings.screenShake;
    if (this.settingReducedMotion) this.settingReducedMotion.checked = settings.reducedMotion;
    if (this.settingColorBlind) this.settingColorBlind.checked = settings.colorBlindGlyphs;
    if (this.settingTips) this.settingTips.checked = settings.showTips;
  }

  showSettings(settings: UserSettings): void {
    this.syncSettings(settings);
    if (this.settingsDialog && !this.settingsDialog.open) {
      this.settingsDialog.showModal();
    }
  }

  get isEventOpen(): boolean {
    return Boolean(this.eventDialog?.open);
  }

  get isCampOpen(): boolean {
    return this.campDialog.open;
  }

  get isDraftOpen(): boolean {
    return this.draftDialog.open;
  }

  get isPauseOpen(): boolean {
    return this.pauseDialog.open;
  }

  private updateTrainerDesc(trainerId: TrainerId): void {
    if (this.titleTrainerDesc) {
      const def = getTrainerDef(trainerId);
      this.titleTrainerDesc.textContent = def ? `${def.name}: ${def.description}` : '';
    }
    this.setOptionalPortrait(
      this.titleTrainerPortrait,
      assetManager.resolvePortrait('trainers', trainerId) ??
        assetManager.resolveIcon('trainers', trainerId)
    );
  }

  refreshTitleMeta(profile: MetaProfile): void {
    this.lastMetaProfile = profile;
    if (this.titleStarshards) {
      this.titleStarshards.textContent = `★ ${profile.starshards} Starshards`;
    }
    if (this.titleBest) {
      this.titleBest.textContent = `Best: Night ${profile.bestNight} · Score ${profile.bestScore}`;
    }
    if (this.selectTrainer) {
      this.selectTrainer.replaceChildren();
      for (const tr of getAllTrainers()) {
        const unlocked = profile.unlockedTrainers.includes(tr.id);
        const opt = document.createElement('option');
        opt.value = tr.id;
        opt.textContent = unlocked ? tr.name : `${tr.name} (Locked · ★${tr.unlockCost})`;
        opt.disabled = !unlocked;
        if (tr.id === profile.selectedTrainerId && unlocked) opt.selected = true;
        this.selectTrainer.appendChild(opt);
      }
      this.updateTrainerDesc(this.selectTrainer.value || profile.selectedTrainerId);
    }
    if (this.selectHeat) {
      this.selectHeat.value = String(profile.selectedHeatLevel);
    }
  }

  applyUiAssets(): void {
    const logoSrc = assetManager.resolveUiAsset('title_logo');
    const heading = document.getElementById('title-heading');
    if (logoSrc && heading) {
      const existing = heading.parentElement?.querySelector<HTMLImageElement>('img.title-logo');
      if (existing) {
        existing.src = logoSrc;
      } else {
        const img = document.createElement('img');
        img.className = 'title-logo';
        img.src = logoSrc;
        img.alt = heading.textContent ?? 'Wildcamp Survivors';
        img.decoding = 'async';
        heading.parentElement?.insertBefore(img, heading);
        heading.hidden = true;
      }
    }

    const bgSrc = assetManager.resolveUiAsset('title_bg');
    if (bgSrc) {
      this.titleDialog.style.backgroundImage = `linear-gradient(180deg, rgba(16, 22, 34, 0.82), rgba(12, 16, 26, 0.94)), url("${bgSrc}")`;
      this.titleDialog.classList.add('has-title-bg');
    }

    this.updateTrainerDesc(
      this.selectTrainer?.value || this.lastMetaProfile?.selectedTrainerId || 'ranger'
    );
    this.renderTypeChart();
  }

  private setOptionalPortrait(el: HTMLImageElement | null, src: string | undefined): void {
    if (!el) return;
    if (src) {
      el.src = src;
      el.hidden = false;
    } else {
      el.removeAttribute('src');
      el.hidden = true;
    }
  }

  private populateElementChip(chip: HTMLElement, elementId: string, label: string): void {
    chip.replaceChildren();
    const icon = this.createOptionalImg(assetManager.resolveIcon('elements', elementId), 'el-chip-icon');
    if (icon) chip.appendChild(icon);
    chip.appendChild(document.createTextNode(label));
  }

  private createOptionalImg(src: string | undefined, className: string): HTMLImageElement | null {
    if (!src) return null;
    const img = document.createElement('img');
    img.className = className;
    img.src = src;
    img.alt = '';
    img.decoding = 'async';
    return img;
  }

  showTitle(savedSummary?: SaveSummary | null, profile?: MetaProfile): void {
    this.closeAll();
    if (profile) {
      this.refreshTitleMeta(profile);
    }
    if (this.btnContinueRun) {
      if (savedSummary) {
        this.btnContinueRun.hidden = false;
        this.btnContinueRun.textContent = `Continue Day ${savedSummary.day} · ${savedSummary.biomeName}`;
      } else {
        this.btnContinueRun.hidden = true;
      }
    }
    if (!this.titleDialog.open) this.titleDialog.showModal();
  }

  showMeta(profile: MetaProfile): void {
    this.lastMetaProfile = profile;
    if (!this.metaDialog) return;
    this.refreshMeta(profile);
    if (!this.metaDialog.open) this.metaDialog.showModal();
  }

  refreshMeta(profile: MetaProfile): void {
    this.lastMetaProfile = profile;
    this.refreshTitleMeta(profile);
    if (this.metaStarshards) {
      this.metaStarshards.textContent = `★ ${profile.starshards} Starshards`;
    }

    if (this.metaTrainers) {
      this.metaTrainers.replaceChildren();
      for (const tr of getAllTrainers()) {
        const unlocked = profile.unlockedTrainers.includes(tr.id);
        const card = document.createElement('div');
        card.className = unlocked ? 'meta-card is-unlocked' : 'meta-card';
        const head = document.createElement('div');
        head.className = 'meta-card-head';
        const trArt =
          assetManager.resolvePortrait('trainers', tr.id) ??
          assetManager.resolveIcon('trainers', tr.id);
        const trImg = this.createOptionalImg(trArt, 'camp-icon');
        if (trImg) head.appendChild(trImg);
        const name = document.createElement('strong');
        name.textContent = tr.name;
        const tag = document.createElement('span');
        tag.className = 'meta-tag';
        tag.textContent = unlocked ? 'Unlocked' : `★ ${tr.unlockCost}`;
        head.append(name, tag);
        const desc = document.createElement('span');
        desc.className = 'small-copy';
        desc.textContent = tr.description;
        card.append(head, desc);
        if (!unlocked) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-upgrade';
          btn.disabled = profile.starshards < tr.unlockCost;
          btn.textContent = `Unlock (${tr.unlockCost} ★)`;
          btn.addEventListener('click', () => this.callbacks.onUnlockTrainer(tr.id));
          card.appendChild(btn);
        }
        this.metaTrainers.appendChild(card);
      }
    }

    if (this.metaSpecies) {
      this.metaSpecies.replaceChildren();
      const lockable = getAllSpecies().filter((s) => (s.unlockCost ?? 0) > 0);
      for (const sp of lockable) {
        const unlocked = profile.unlockedSpecies.includes(sp.id);
        const cost = sp.unlockCost ?? 0;
        const card = document.createElement('div');
        card.className = unlocked ? 'meta-card is-unlocked' : 'meta-card';
        const head = document.createElement('div');
        head.className = 'meta-card-head';
        const spIcon = this.createOptionalImg(assetManager.resolveIcon('species', sp.id), 'camp-icon');
        if (spIcon) head.appendChild(spIcon);
        const name = document.createElement('strong');
        name.textContent = sp.forms[0];
        const tag = document.createElement('span');
        tag.className = 'meta-tag';
        tag.textContent = unlocked ? 'Unlocked' : `★ ${cost}`;
        head.append(name, tag);
        const desc = document.createElement('span');
        desc.className = 'small-copy';
        desc.textContent = sp.summary;
        card.append(head, desc);
        if (!unlocked) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-upgrade';
          btn.disabled = profile.starshards < cost;
          btn.textContent = `Unlock (${cost} ★)`;
          btn.addEventListener('click', () => this.callbacks.onUnlockSpecies(sp.id));
          card.appendChild(btn);
        }
        this.metaSpecies.appendChild(card);
      }
    }

    if (this.metaRelics) {
      this.metaRelics.replaceChildren();
      const lockable = getAllRelics().filter((r) => (r.unlockCost ?? 0) > 0);
      for (const r of lockable) {
        const unlocked = profile.unlockedRelics.includes(r.id);
        const cost = r.unlockCost ?? 0;
        const card = document.createElement('div');
        card.className = unlocked ? 'meta-card is-unlocked' : 'meta-card';
        const head = document.createElement('div');
        head.className = 'meta-card-head';
        const rIcon = this.createOptionalImg(assetManager.resolveIcon('relics', r.id), 'relic-icon');
        if (rIcon) head.appendChild(rIcon);
        const name = document.createElement('strong');
        name.textContent = r.name;
        const tag = document.createElement('span');
        tag.className = 'meta-tag';
        tag.textContent = unlocked ? 'Unlocked' : `★ ${cost}`;
        head.append(name, tag);
        const desc = document.createElement('span');
        desc.className = 'small-copy';
        desc.textContent = r.description;
        card.append(head, desc);
        if (!unlocked) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-upgrade';
          btn.disabled = profile.starshards < cost;
          btn.textContent = `Unlock (${cost} ★)`;
          btn.addEventListener('click', () => this.callbacks.onUnlockRelic(r.id));
          card.appendChild(btn);
        }
        this.metaRelics.appendChild(card);
      }
    }

    if (this.metaBiomes) {
      this.metaBiomes.replaceChildren();
      const lockable = getAllBiomes().filter((b) => (b.unlockCost ?? 0) > 0);
      for (const b of lockable) {
        const unlocked = profile.unlockedBiomes.includes(b.id);
        const cost = b.unlockCost ?? 0;
        const card = document.createElement('div');
        card.className = unlocked ? 'meta-card is-unlocked' : 'meta-card';
        const head = document.createElement('div');
        head.className = 'meta-card-head';
        const name = document.createElement('strong');
        name.textContent = b.name;
        const tag = document.createElement('span');
        tag.className = 'meta-tag';
        tag.textContent = unlocked ? 'Unlocked' : `★ ${cost}`;
        head.append(name, tag);
        const desc = document.createElement('span');
        desc.className = 'small-copy';
        desc.textContent = `Biome · Preferred: ${b.preferredElements.join(', ')}`;
        card.append(head, desc);
        if (!unlocked) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-upgrade';
          btn.disabled = profile.starshards < cost;
          btn.textContent = `Unlock (${cost} ★)`;
          btn.addEventListener('click', () => this.callbacks.onUnlockBiome(b.id));
          card.appendChild(btn);
        }
        this.metaBiomes.appendChild(card);
      }
    }

    if (this.metaPerks) {
      this.metaPerks.replaceChildren();
      for (const pk of getAllMetaPerks()) {
        const owned = profile.unlockedPerks.includes(pk.id);
        const card = document.createElement('div');
        card.className = owned ? 'meta-card is-unlocked' : 'meta-card';
        const head = document.createElement('div');
        head.className = 'meta-card-head';
        const name = document.createElement('strong');
        name.textContent = pk.name;
        const tag = document.createElement('span');
        tag.className = 'meta-tag';
        tag.textContent = owned ? 'Active' : `★ ${pk.cost}`;
        head.append(name, tag);
        const desc = document.createElement('span');
        desc.className = 'small-copy';
        desc.textContent = pk.description;
        card.append(head, desc);
        if (!owned) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-upgrade';
          btn.disabled = profile.starshards < pk.cost;
          btn.textContent = `Buy (${pk.cost} ★)`;
          btn.addEventListener('click', () => this.callbacks.onUnlockPerk(pk.id));
          card.appendChild(btn);
        }
        this.metaPerks.appendChild(card);
      }
    }

    if (this.metaAchievements) {
      this.metaAchievements.replaceChildren();
      for (const ach of getAllAchievements()) {
        const done = profile.unlockedAchievements.includes(ach.id);
        const card = document.createElement('div');
        card.className = done ? 'meta-card is-unlocked' : 'meta-card';
        const head = document.createElement('div');
        head.className = 'meta-card-head';
        const name = document.createElement('strong');
        name.textContent = ach.name;
        const tag = document.createElement('span');
        tag.className = 'meta-tag';
        tag.textContent = done ? 'Earned' : `+${ach.reward} ★`;
        head.append(name, tag);
        const desc = document.createElement('span');
        desc.className = 'small-copy';
        desc.textContent = ach.description;
        card.append(head, desc);
        this.metaAchievements.appendChild(card);
      }
    }

    if (this.metaHistory) {
      this.metaHistory.replaceChildren();
      if (profile.runHistory.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'small-copy';
        empty.textContent = 'No completed runs recorded yet.';
        this.metaHistory.appendChild(empty);
      } else {
        for (const h of profile.runHistory) {
          const row = document.createElement('div');
          row.className = h.victory ? 'history-row is-victory' : 'history-row';
          const outcome = h.victory ? 'WIN' : 'LOSS';
          const dailyTag = h.isDailyRun ? ' · DAILY' : '';
          row.textContent = `${outcome}${dailyTag} · Night ${h.nightsSurvived} · Kills ${h.enemiesDefeated} · Bosses ${h.bossesDefeated} · Heat ${h.heatLevel} · Score ${h.score} · ★+${h.starshardsEarned} · Seed ${h.seed}`;
          this.metaHistory.appendChild(row);
        }
      }
    }
  }

  showVictory(state: GameState): void {
    this.closeAll();
    if (!this.victoryDialog) return;
    if (this.victorySummary) {
      this.victorySummary.textContent = `Survived Night ${state.stats.nightsSurvived} · ${state.stats.enemiesDefeated} enemies defeated · ${state.stats.bossesDefeated} bosses slain · Score ${state.stats.score}`;
    }
    if (this.victoryRewards) {
      this.victoryRewards.textContent = `Continue into Endless Mode at Heat ${state.heatLevel + 1}, or finish now to bank your Starshards and achievements.`;
    }
    if (this.victoryRoster) {
      this.victoryRoster.replaceChildren();
      for (const c of state.companions) {
        const meta = getElementMeta(c.element);
        const chip = document.createElement('span');
        chip.className = 'roster-chip';
        chip.style.borderColor = meta.color;
        chip.textContent = `${c.formName} Lv.${c.level} ${'★'.repeat(c.stage)}`;
        this.victoryRoster.appendChild(chip);
      }
    }
    if (!this.victoryDialog.open) this.victoryDialog.showModal();
  }

  showDraft(state: GameState): void {
    this.closeAll();
    this.refreshDraft(state);
    if (!this.draftDialog.open) this.draftDialog.showModal();
  }

  refreshDraft(state: GameState, draftCountdown: number | null = null): void {
    this.isCoopDraft = Boolean(state.coopMode);
    const localPlayer = getLocalPlayer(state);
    const localReady = Boolean(state.coopMode && localPlayer.draftReady);
    this.currentCards = state.draftCards;
    this.draftEyebrow.textContent =
      state.day === 1
        ? 'Morning · Day 1 · Choose Your Starter'
        : `Morning · Day ${state.day} · Map Regenerated (${state.map.biomeName})`;

    const localCompCount = getPlayerCompanions(state, localPlayer.id).length;
    const banishesLeft = Math.max(0, MAX_BANISHES_PER_RUN - state.banishedSpeciesIds.length);
    if (this.btnDraftReroll) {
      const cost = getDraftRerollCost(state);
      this.btnDraftReroll.textContent = `Reroll (${cost} Essence)`;
      this.btnDraftReroll.disabled = localReady || state.resources.essence < cost;
    }
    if (this.btnDraftSkip) {
      this.btnDraftSkip.textContent = `Skip (+${DRAFT_SKIP_TIMBER}T +${DRAFT_SKIP_ESSENCE}E)`;
      this.btnDraftSkip.disabled = localReady || localCompCount === 0;
    }
    if (this.draftBanishInfo) {
      this.draftBanishInfo.textContent = `Banishes left: ${banishesLeft}/${MAX_BANISHES_PER_RUN}`;
    }

    if (this.draftWaiting) {
      if (state.coopMode && localReady) {
        const { ready, total } = getDraftReadyCounts(state);
        this.draftWaiting.hidden = false;
        if (this.draftWaitingText) {
          this.draftWaitingText.textContent = `Draft locked in! Waiting for teammates (${ready}/${total} ready)...`;
        }
        if (this.draftWaitingCountdown) {
          this.draftWaitingCountdown.textContent =
            draftCountdown !== null
              ? `Auto-starting in ${Math.ceil(draftCountdown)}s`
              : '';
        }
      } else if (state.coopMode && draftCountdown !== null) {
        const { ready, total } = getDraftReadyCounts(state);
        this.draftWaiting.hidden = false;
        if (this.draftWaitingText) {
          this.draftWaitingText.textContent = `Teammates ready: ${ready}/${total}`;
        }
        if (this.draftWaitingCountdown) {
          this.draftWaitingCountdown.textContent = `Pick soon! Auto-pick in ${Math.ceil(draftCountdown)}s`;
        }
      } else {
        this.draftWaiting.hidden = true;
      }
    }

    this.draftCardsContainer.replaceChildren();
    if (localReady) {
      if (this.draftRelicsWrap) this.draftRelicsWrap.hidden = true;
      return;
    }
    state.draftCards.forEach((card, idx) => {
      const meta = getElementMeta(card.element);
      const wrap = document.createElement('div');
      wrap.className = 'card-wrap';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = card.willEvolve
        ? 'draft-card is-evolve'
        : card.isUpgrade
          ? 'draft-card is-upgrade'
          : 'draft-card';
      btn.style.setProperty('--el-color', meta.color);
      btn.style.setProperty('--el-light', meta.light);
      if (idx === 0) btn.autofocus = true;

      const badgeRow = document.createElement('div');
      badgeRow.className = 'card-badges';
      const elChip = document.createElement('span');
      elChip.className = `el-chip el-${card.element}`;
      elChip.style.backgroundColor = meta.color;
      this.populateElementChip(elChip, card.element, `${meta.name} · ${card.role.toUpperCase()}`);

      const stateTag = document.createElement('span');
      stateTag.className = card.willEvolve
        ? 'card-tag tag-evolve'
        : card.isUpgrade
          ? 'card-tag tag-upgrade'
          : 'card-tag tag-new';
      stateTag.textContent = card.willEvolve
        ? card.evolutionBranch
          ? `EVOLVE ${card.evolutionBranch.toUpperCase()} → Lv.${card.nextLevel}`
          : `EVOLVES → Lv.${card.nextLevel}`
        : card.isUpgrade
          ? `UPGRADE Lv.${card.nextLevel}`
          : 'NEW ALLY';
      badgeRow.append(elChip, stateTag);

      const title = document.createElement('h2');
      title.className = 'card-title';
      title.textContent = card.willEvolve && card.currentFormName
        ? `${card.currentFormName} → ${card.nextFormName}`
        : card.nextFormName;

      const stars = document.createElement('p');
      stars.className = 'card-stars';
      stars.textContent = `Stage ${card.nextStage} ${'★'.repeat(card.nextStage)} · Key [${idx + 1}]`;

      const desc = document.createElement('p');
      desc.className = 'card-desc';
      desc.textContent = card.summary;

      const burst = document.createElement('p');
      burst.className = 'card-burst';
      burst.textContent = `Burst: ${card.burstName}`;

      const cardPortrait =
        assetManager.resolvePortrait('species', card.speciesId) ??
        assetManager.resolveIcon('species', card.speciesId);
      const artEl = this.createOptionalImg(cardPortrait, 'card-art');
      if (artEl) {
        btn.append(badgeRow, artEl, title, stars, desc, burst);
      } else {
        btn.append(badgeRow, title, stars, desc, burst);
      }
      btn.addEventListener('click', () => {
        if (!this.isCoopDraft && this.draftDialog.open) this.draftDialog.close('picked');
        this.callbacks.onPickCard(card.id);
      });
      wrap.appendChild(btn);

      if (!card.isUpgrade && localCompCount > 0 && banishesLeft > 0) {
        const banishBtn = document.createElement('button');
        banishBtn.type = 'button';
        banishBtn.className = 'btn-banish';
        banishBtn.textContent = 'Banish';
        banishBtn.addEventListener('click', () => {
          this.callbacks.onBanishSpecies(card.speciesId);
        });
        wrap.appendChild(banishBtn);
      }

      this.draftCardsContainer.appendChild(wrap);
    });

    if (this.draftRelicsWrap && this.draftRelicsContainer) {
      if (state.draftRelics.length > 0) {
        this.draftRelicsWrap.hidden = false;
        this.draftRelicsContainer.replaceChildren();
        for (const relicId of state.draftRelics) {
          const def = getRelicDef(relicId);
          if (!def) continue;
          const rBtn = document.createElement('button');
          rBtn.type = 'button';
          rBtn.className = 'relic-card';
          const rIcon = this.createOptionalImg(assetManager.resolveIcon('relics', relicId), 'relic-icon');
          const rTitle = document.createElement('strong');
          rTitle.textContent = `${def.name} (${def.rarity.toUpperCase()})`;
          const rDesc = document.createElement('span');
          rDesc.className = 'small-copy';
          rDesc.textContent = def.description;
          if (rIcon) {
            rBtn.append(rIcon, rTitle, rDesc);
          } else {
            rBtn.append(rTitle, rDesc);
          }
          rBtn.addEventListener('click', () => {
            if (!this.isCoopDraft && this.draftDialog.open) this.draftDialog.close('relic');
            this.callbacks.onPickRelic(relicId);
          });
          this.draftRelicsContainer.appendChild(rBtn);
        }
      } else {
        this.draftRelicsWrap.hidden = true;
      }
    }
  }

  closeDraft(): void {
    if (this.draftDialog.open) this.draftDialog.close('closed');
  }

  showDayEvent(state: GameState, ev: DayEvent): void {
    if (!this.eventDialog || !this.eventHeading || !this.eventDesc || !this.eventOptions) return;
    this.eventHeading.textContent = ev.title;
    this.setOptionalPortrait(this.eventPortrait, assetManager.resolvePortrait('dayEvents', ev.kind));
    this.eventDesc.textContent = ev.description;
    this.eventOptions.replaceChildren();
    for (const opt of ev.options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'event-option-btn';
      const costT = opt.costTimber ?? 0;
      const costE = opt.costEssence ?? 0;
      btn.disabled = state.resources.timber < costT || state.resources.essence < costE;
      const title = document.createElement('strong');
      const costs: string[] = [];
      if (costT > 0) costs.push(`${costT}T`);
      if (costE > 0) costs.push(`${costE}E`);
      title.textContent = costs.length > 0 ? `${opt.label} (${costs.join(' + ')})` : opt.label;
      const desc = document.createElement('span');
      desc.className = 'small-copy';
      desc.textContent = opt.desc;
      btn.append(title, desc);
      btn.addEventListener('click', () => {
        if (this.eventDialog?.open) this.eventDialog.close('resolved');
        this.callbacks.onResolveEvent(opt.id);
      });
      this.eventOptions.appendChild(btn);
    }
    if (!this.eventDialog.open) this.eventDialog.showModal();
  }

  closeDayEvent(): void {
    if (this.eventDialog?.open) this.eventDialog.close('closed');
  }

  pickDraftByIndex(index: number): void {
    if (!this.draftDialog.open) return;
    const card = this.currentCards[index];
    if (!card) return;
    if (!this.isCoopDraft) this.draftDialog.close('picked');
    this.callbacks.onPickCard(card.id);
  }

  showCamp(state: GameState): void {
    if (this.titleDialog.open || this.draftDialog.open || this.gameOverDialog.open || this.pauseDialog.open) {
      return;
    }
    this.refreshCamp(state);
    if (!this.campDialog.open) this.campDialog.showModal();
  }

  refreshCamp(state: GameState): void {
    this.campEyebrow.textContent = `Persistent Main Camp · Lv.${state.camp.level}`;
    this.campModalTimber.textContent = String(state.resources.timber);
    this.campModalEssence.textContent = String(state.resources.essence);
    this.campModalHp.textContent =
      state.camp.shield > 0
        ? `Camp HP: ${Math.ceil(state.camp.hp)} / ${state.camp.maxHp} (+${Math.round(state.camp.shield)} Shield)`
        : `Camp HP: ${Math.ceil(state.camp.hp)} / ${state.camp.maxHp}`;

    const needsRepair = state.camp.hp < state.camp.maxHp;
    const canRepair = needsRepair && canAfford(state.resources, CAMP_REPAIR_COST);
    this.btnCampRepair.disabled = !canRepair;
    this.btnCampRepair.textContent = needsRepair
      ? 'Repair +65 HP (10 Timber)'
      : 'Camp HP Full';

    this.campUpgradeGrid.replaceChildren();
    for (const def of CAMP_UPGRADE_DEFS) {
      const lv = state.camp.upgrades[def.id];
      const isMax = lv >= def.maxLevel;
      const cost = getCampUpgradeCost(def.id, lv);
      const affordable = !isMax && canAfford(state.resources, cost);
      const preview = getCampUpgradePreview(def.id, lv);

      const card = document.createElement('div');
      card.className = isMax ? 'camp-card is-max' : 'camp-card';

      const top = document.createElement('div');
      top.className = 'camp-card-top';
      const uIcon = this.createOptionalImg(assetManager.resolveIcon('campUpgrades', def.id), 'camp-icon');
      const title = document.createElement('h2');
      title.textContent = def.name;
      const pips = document.createElement('span');
      pips.className = 'camp-pips';
      pips.textContent = `${'●'.repeat(lv)}${'○'.repeat(def.maxLevel - lv)}`;
      if (uIcon) {
        top.append(uIcon, title, pips);
      } else {
        top.append(title, pips);
      }

      const desc = document.createElement('p');
      desc.className = 'camp-card-desc';
      desc.textContent = def.shortDesc;

      const stats = document.createElement('p');
      stats.className = 'camp-card-stats';
      stats.textContent = isMax
        ? `MAX: ${preview.currentText}`
        : `Now: ${preview.currentText} → Next: ${preview.nextText}`;

      const footer = document.createElement('div');
      footer.className = 'camp-card-footer';

      const costRow = document.createElement('div');
      costRow.className = 'cost-row';
      if (!isMax) {
        if (cost.timber > 0) {
          const tChip = document.createElement('span');
          tChip.className = state.resources.timber >= cost.timber ? 'cost-chip' : 'cost-chip cost-missing';
          tChip.textContent = `${cost.timber} Timber`;
          costRow.appendChild(tChip);
        }
        if (cost.essence > 0) {
          const eChip = document.createElement('span');
          eChip.className = state.resources.essence >= cost.essence ? 'cost-chip' : 'cost-chip cost-missing';
          eChip.textContent = `${cost.essence} Essence`;
          costRow.appendChild(eChip);
        }
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-upgrade';
      btn.disabled = !affordable;
      btn.textContent = isMax ? 'MAXED' : lv === 0 ? 'Build' : `Upgrade Lv.${lv + 1}`;
      btn.addEventListener('click', () => {
        this.callbacks.onBuyCampUpgrade(def.id);
      });

      footer.append(costRow, btn);
      card.append(top, desc, stats, footer);
      this.campUpgradeGrid.appendChild(card);
    }
  }

  closeCamp(): void {
    if (this.campDialog.open) this.campDialog.close('close');
  }

  showPause(isCoop = false): void {
    if (this.titleDialog.open || this.draftDialog.open || this.campDialog.open || this.gameOverDialog.open) return;
    const heading = document.getElementById('pause-heading');
    if (heading) {
      heading.textContent = isCoop ? 'Menu (Co-op Stays Live)' : 'Paused';
    }
    const restartBtn = this.pauseDialog.querySelector<HTMLButtonElement>('button[value="restart"], button[value="leave_coop"]');
    if (restartBtn) {
      if (isCoop) {
        restartBtn.value = 'leave_coop';
        restartBtn.textContent = 'Leave Co-op Room';
      } else {
        restartBtn.value = 'restart';
        restartBtn.textContent = 'Restart Run';
      }
    }
    this.renderTypeChart();
    if (!this.pauseDialog.open) this.pauseDialog.showModal();
  }

  closePause(): void {
    if (this.pauseDialog.open) this.pauseDialog.close('resume');
  }

  showCoopLobby(options: {
    prefillCode?: string;
    serverConfigured: boolean;
    serverUrl?: string | null;
    defaultTrainerId?: TrainerId;
  }): void {
    this.closeAll();
    this.setCoopError(null);
    this.populateCoopTrainerSelects(options.defaultTrainerId);
    if (this.coopLanding) this.coopLanding.hidden = false;
    if (this.coopRoomView) this.coopRoomView.hidden = true;
    if (this.coopRoomBadge) this.coopRoomBadge.hidden = true;
    if (this.coopJoinCode && options.prefillCode) {
      this.coopJoinCode.value = options.prefillCode.toUpperCase().slice(0, 4);
    }
    if (this.coopServerNote) {
      this.coopServerNote.hidden = options.serverConfigured;
    }
    if (this.coopServerUrl && options.serverUrl) {
      this.coopServerUrl.value = options.serverUrl;
    }
    if (this.coopDialog && !this.coopDialog.open) {
      this.coopDialog.showModal();
    }
  }

  private populateCoopTrainerSelects(selectedId?: TrainerId): void {
    const trainers = getAllTrainers();
    for (const sel of [this.coopTrainerSelect, this.coopRoomTrainer]) {
      if (!sel) continue;
      const current = selectedId ?? (sel.value || 'ranger');
      sel.replaceChildren();
      for (const tr of trainers) {
        const opt = document.createElement('option');
        opt.value = tr.id;
        opt.textContent = tr.name;
        if (tr.id === current) opt.selected = true;
        sel.appendChild(opt);
      }
    }
  }

  updateCoopLobby(lobby: LobbyState, localPlayerId: string | null): void {
    this.lastCoopLobby = lobby;
    this.localCoopId = localPlayerId;
    if (!this.coopDialog) return;
    if (lobby.status === 'IN_GAME') {
      if (this.coopDialog.open) this.coopDialog.close();
      return;
    }
    this.closeAll();
    if (this.coopLanding) this.coopLanding.hidden = true;
    if (this.coopRoomView) this.coopRoomView.hidden = false;
    if (this.coopRoomBadge) {
      this.coopRoomBadge.hidden = false;
      this.coopRoomBadge.textContent = `ROOM: ${lobby.roomCode}`;
    }
    if (this.coopCodeDisplay) {
      this.coopCodeDisplay.textContent = lobby.roomCode;
    }

    const isHost = Boolean(localPlayerId && lobby.hostId === localPlayerId);
    if (this.coopHeat) {
      this.coopHeat.value = String(lobby.heatLevel);
      this.coopHeat.disabled = !isHost;
    }
    if (this.coopSeed) {
      this.coopSeed.value = lobby.seedRaw;
      this.coopSeed.disabled = !isHost;
    }

    const me = lobby.players.find((p) => p.id === localPlayerId);
    if (this.coopRoomTrainer && me) {
      this.populateCoopTrainerSelects(me.trainerId);
    }

    if (this.coopPlayerList) {
      this.coopPlayerList.replaceChildren();
      for (const pl of lobby.players) {
        const row = document.createElement('div');
        row.className = 'coop-player-row';
        const left = document.createElement('div');
        left.className = 'coop-player-left';
        const swatch = document.createElement('span');
        swatch.className = 'coop-player-swatch';
        swatch.style.backgroundColor = pl.color;
        const nameEl = document.createElement('strong');
        nameEl.textContent = pl.id === localPlayerId ? `${pl.name} (You)` : pl.name;
        const trDef = getTrainerDef(pl.trainerId);
        const classTag = document.createElement('span');
        classTag.className = 'small-copy';
        classTag.textContent = trDef?.name ?? pl.trainerId;
        left.append(swatch, nameEl, classTag);

        const badges = document.createElement('div');
        badges.className = 'coop-player-badges';
        if (pl.isHost) {
          const b = document.createElement('span');
          b.className = 'meta-tag';
          b.textContent = 'HOST';
          badges.appendChild(b);
        }
        const rBadge = document.createElement('span');
        rBadge.className = 'meta-tag';
        rBadge.textContent = pl.connected ? (pl.ready ? 'READY' : 'WAIT') : 'OFFLINE';
        if (pl.ready && pl.connected) {
          rBadge.style.color = '#96f5b5';
          rBadge.style.background = 'rgba(125, 240, 164, 0.18)';
        }
        badges.appendChild(rBadge);
        row.append(left, badges);
        this.coopPlayerList.appendChild(row);
      }
    }

    if (this.btnCoopStart && this.btnCoopReady) {
      if (isHost) {
        this.btnCoopStart.hidden = false;
        this.btnCoopReady.hidden = true;
        const connectedGuests = lobby.players.filter((p) => !p.isHost && p.connected);
        const allGuestsReady = connectedGuests.every((p) => p.ready);
        this.btnCoopStart.disabled = !allGuestsReady;
        this.btnCoopStart.textContent = allGuestsReady
          ? `Start Co-op Run (${lobby.players.filter((p) => p.connected).length}P)`
          : 'Waiting for Ready...';
      } else {
        this.btnCoopStart.hidden = true;
        this.btnCoopReady.hidden = false;
        this.btnCoopReady.textContent = me?.ready ? 'Unready' : 'Ready';
      }
    }

    if (!this.coopDialog.open) this.coopDialog.showModal();
  }

  setCoopError(message: string | null): void {
    if (!this.coopError) return;
    if (!message) {
      this.coopError.hidden = true;
      this.coopError.textContent = '';
    } else {
      this.coopError.hidden = false;
      this.coopError.textContent = message;
    }
  }

  closeCoopLobby(): void {
    if (this.coopDialog?.open) this.coopDialog.close();
  }

  showGameOver(state: GameState, rewardSummary?: RecordRunResult | null): void {
    this.closeAll();
    const isVictory = state.victoryReached;
    const isCamp = state.gameOverReason === 'camp';
    this.gameOverHeading.textContent = isVictory
      ? 'Run Completed (Victory)'
      : isCamp
        ? 'Camp Destroyed'
        : 'Trainer Defeated';
    this.gameOverReason.textContent = isVictory
      ? `You conquered Act 1${state.endlessMode ? ` and pushed to Night ${state.stats.nightsSurvived} in Endless` : ''}!`
      : isCamp
        ? 'The central Main Camp fell during the night wave.'
        : 'Your trainer ran out of HP before dawn.';

    this.statNights.textContent = String(state.stats.nightsSurvived);
    this.statKills.textContent = String(state.stats.enemiesDefeated);
    if (this.statBosses) this.statBosses.textContent = String(state.stats.bossesDefeated);
    if (this.statScore) this.statScore.textContent = String(state.stats.score);
    this.statCards.textContent = String(state.stats.cardsPicked);
    this.statEvolutions.textContent = String(state.stats.evolutionsTriggered);
    this.statCampLevel.textContent = `Lv.${state.camp.level}`;
    this.statSeed.textContent = String(state.runSeed);

    if (this.gameOverRewards) {
      if (rewardSummary) {
        const achText =
          rewardSummary.newlyUnlockedAchievements.length > 0
            ? ` · Unlocked: ${rewardSummary.newlyUnlockedAchievements.map((a) => a.name).join(', ')}`
            : '';
        this.gameOverRewards.textContent = `Earned ★${rewardSummary.starshardsEarned} Starshards${achText}`;
      } else {
        this.gameOverRewards.textContent = '';
      }
    }

    this.gameOverRoster.replaceChildren();
    for (const c of state.companions) {
      const meta = getElementMeta(c.element);
      const chip = document.createElement('span');
      chip.className = 'roster-chip';
      chip.style.borderColor = meta.color;
      chip.textContent = `${c.formName} Lv.${c.level} ${'★'.repeat(c.stage)}`;
      this.gameOverRoster.appendChild(chip);
    }

    const primaryBtn = this.gameOverDialog.querySelector<HTMLButtonElement>('button[value="restart"], button[value="coop_lobby"]');
    if (primaryBtn) {
      if (state.coopMode) {
        const isHost = Boolean(this.localCoopId && this.lastCoopLobby?.hostId === this.localCoopId);
        primaryBtn.value = 'coop_lobby';
        primaryBtn.textContent = isHost ? 'Back to Lobby' : 'Waiting for Host...';
        primaryBtn.disabled = !isHost;
      } else {
        primaryBtn.value = 'restart';
        primaryBtn.textContent = 'Play Again';
        primaryBtn.disabled = false;
      }
    }

    if (!this.gameOverDialog.open) this.gameOverDialog.showModal();
  }

  private closeAll(): void {
    if (this.titleDialog.open) this.titleDialog.close();
    if (this.draftDialog.open) this.draftDialog.close();
    if (this.eventDialog?.open) this.eventDialog.close();
    if (this.campDialog.open) this.campDialog.close();
    if (this.pauseDialog.open) this.pauseDialog.close();
    if (this.victoryDialog?.open) this.victoryDialog.close();
    if (this.metaDialog?.open) this.metaDialog.close();
    if (this.settingsDialog?.open) this.settingsDialog.close();
    if (this.coopDialog?.open) this.coopDialog.close();
    if (this.gameOverDialog.open) this.gameOverDialog.close();
  }
}
