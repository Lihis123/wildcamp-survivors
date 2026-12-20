import { getRelicDef } from '../content/index';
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
import {
  getCoreElements,
  getElementMatchupSummary,
  getElementMeta
} from '../engine/elements';
import type { SaveSummary } from '../engine/save';
import type { CampUpgradeId, DayEvent, DraftCard, GameState, RelicId } from '../engine/types';

export interface DialogCallbacks {
  onStartNewRun: () => void;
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
}

export class DialogsController {
  private btnContinueRun = document.getElementById('btn-continue-run') as HTMLButtonElement | null;
  private titleDialog = document.getElementById('dialog-title') as HTMLDialogElement;
  private draftDialog = document.getElementById('dialog-draft') as HTMLDialogElement;
  private eventDialog = document.getElementById('dialog-event') as HTMLDialogElement | null;
  private campDialog = document.getElementById('dialog-camp') as HTMLDialogElement;
  private pauseDialog = document.getElementById('dialog-pause') as HTMLDialogElement;
  private gameOverDialog = document.getElementById('dialog-gameover') as HTMLDialogElement;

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
      this.callbacks.onStartNewRun();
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
      } else {
        this.callbacks.onResume();
      }
    });

    this.gameOverDialog.addEventListener('close', () => {
      const value = this.gameOverDialog.returnValue;
      this.gameOverDialog.returnValue = '';
      if (value === 'restart') {
        this.callbacks.onRestart();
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
      chip.textContent = meta.name;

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
      this.gameOverDialog.open
    );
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

  showTitle(savedSummary?: SaveSummary | null): void {
    this.closeAll();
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

  showDraft(state: GameState): void {
    this.closeAll();
    this.refreshDraft(state);
    if (!this.draftDialog.open) this.draftDialog.showModal();
  }

  refreshDraft(state: GameState): void {
    this.currentCards = state.draftCards;
    this.draftEyebrow.textContent =
      state.day === 1
        ? 'Morning · Day 1 · Choose Your Starter'
        : `Morning · Day ${state.day} · Map Regenerated (${state.map.biomeName})`;

    const banishesLeft = Math.max(0, MAX_BANISHES_PER_RUN - state.banishedSpeciesIds.length);
    if (this.btnDraftReroll) {
      const cost = getDraftRerollCost(state);
      this.btnDraftReroll.textContent = `Reroll (${cost} Essence)`;
      this.btnDraftReroll.disabled = state.resources.essence < cost;
    }
    if (this.btnDraftSkip) {
      this.btnDraftSkip.textContent = `Skip (+${DRAFT_SKIP_TIMBER}T +${DRAFT_SKIP_ESSENCE}E)`;
      this.btnDraftSkip.disabled = state.companions.length === 0;
    }
    if (this.draftBanishInfo) {
      this.draftBanishInfo.textContent = `Banishes left: ${banishesLeft}/${MAX_BANISHES_PER_RUN}`;
    }

    this.draftCardsContainer.replaceChildren();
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
      elChip.textContent = `${meta.name} · ${card.role.toUpperCase()}`;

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

      btn.append(badgeRow, title, stars, desc, burst);
      btn.addEventListener('click', () => {
        if (this.draftDialog.open) this.draftDialog.close('picked');
        this.callbacks.onPickCard(card.id);
      });
      wrap.appendChild(btn);

      if (!card.isUpgrade && state.companions.length > 0 && banishesLeft > 0) {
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
          const rTitle = document.createElement('strong');
          rTitle.textContent = `${def.name} (${def.rarity.toUpperCase()})`;
          const rDesc = document.createElement('span');
          rDesc.className = 'small-copy';
          rDesc.textContent = def.description;
          rBtn.append(rTitle, rDesc);
          rBtn.addEventListener('click', () => {
            if (this.draftDialog.open) this.draftDialog.close('relic');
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
    this.draftDialog.close('picked');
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
      const title = document.createElement('h2');
      title.textContent = def.name;
      const pips = document.createElement('span');
      pips.className = 'camp-pips';
      pips.textContent = `${'●'.repeat(lv)}${'○'.repeat(def.maxLevel - lv)}`;
      top.append(title, pips);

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

  showPause(): void {
    if (this.titleDialog.open || this.draftDialog.open || this.campDialog.open || this.gameOverDialog.open) return;
    this.renderTypeChart();
    if (!this.pauseDialog.open) this.pauseDialog.showModal();
  }

  closePause(): void {
    if (this.pauseDialog.open) this.pauseDialog.close('resume');
  }

  showGameOver(state: GameState): void {
    this.closeAll();
    const isCamp = state.gameOverReason === 'camp';
    this.gameOverHeading.textContent = isCamp ? 'Camp Destroyed' : 'Trainer Defeated';
    this.gameOverReason.textContent = isCamp
      ? 'The central Main Camp fell during the night wave.'
      : 'Your trainer ran out of HP before dawn.';

    this.statNights.textContent = String(state.stats.nightsSurvived);
    this.statKills.textContent = String(state.stats.enemiesDefeated);
    this.statCards.textContent = String(state.stats.cardsPicked);
    this.statEvolutions.textContent = String(state.stats.evolutionsTriggered);
    this.statCampLevel.textContent = `Lv.${state.camp.level}`;
    this.statSeed.textContent = String(state.runSeed);

    this.gameOverRoster.replaceChildren();
    for (const c of state.companions) {
      const meta = getElementMeta(c.element);
      const chip = document.createElement('span');
      chip.className = 'roster-chip';
      chip.style.borderColor = meta.color;
      chip.textContent = `${c.formName} Lv.${c.level} ${'★'.repeat(c.stage)}`;
      this.gameOverRoster.appendChild(chip);
    }

    if (!this.gameOverDialog.open) this.gameOverDialog.showModal();
  }

  private closeAll(): void {
    if (this.titleDialog.open) this.titleDialog.close();
    if (this.draftDialog.open) this.draftDialog.close();
    if (this.eventDialog?.open) this.eventDialog.close();
    if (this.campDialog.open) this.campDialog.close();
    if (this.pauseDialog.open) this.pauseDialog.close();
    if (this.gameOverDialog.open) this.gameOverDialog.close();
  }
}
