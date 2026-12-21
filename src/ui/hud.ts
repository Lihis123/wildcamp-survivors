import { getRelicDef } from '../content/index';
import { hasAnyAffordableCampAction } from '../engine/camp';
import { getElementMeta } from '../engine/elements';
import { computeActiveSynergies } from '../engine/synergies';
import type { GameState } from '../engine/types';
import { assetManager } from '../render/assets';

interface PartySlotRefs {
  root: HTMLElement;
  dot: HTMLElement;
  name: HTMLElement;
  meta: HTMLElement;
  fill: HTMLElement;
}

export interface HudActions {
  onOpenCamp: () => void;
  onStartNight: () => void;
  onPause: () => void;
  onDash: () => void;
  onRecall: () => void;
  onBurst: () => void;
  onDismissTip: (tipId: string) => void;
}

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export class HudController {
  private root = document.getElementById('hud') as HTMLElement;
  private playerBar = document.getElementById('hud-player-bar') as HTMLElement;
  private playerText = document.getElementById('hud-player-text') as HTMLElement;
  private campLabel = document.getElementById('hud-camp-label') as HTMLElement;
  private campBar = document.getElementById('hud-camp-bar') as HTMLElement;
  private campShield = document.getElementById('hud-camp-shield') as HTMLElement;
  private campText = document.getElementById('hud-camp-text') as HTMLElement;
  private timberEl = document.getElementById('hud-timber') as HTMLElement;
  private essenceEl = document.getElementById('hud-essence') as HTMLElement;
  private phaseBadge = document.getElementById('hud-phase-badge') as HTMLElement;
  private phaseTimer = document.getElementById('hud-phase-timer') as HTMLElement;
  private heatBadge = document.getElementById('hud-heat') as HTMLElement | null;
  private biomeEl = document.getElementById('hud-biome') as HTMLElement;
  private btnCampUpgrades = document.getElementById('btn-camp-upgrades') as HTMLButtonElement;
  private campBadge = document.getElementById('hud-camp-badge') as HTMLElement;
  private btnStartNight = document.getElementById('btn-start-night') as HTMLButtonElement;
  private btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
  private bossWrap = document.getElementById('hud-boss') as HTMLElement;
  private bossPortrait = document.getElementById('hud-boss-portrait') as HTMLImageElement | null;
  private bossName = document.getElementById('hud-boss-name') as HTMLElement;
  private bossBar = document.getElementById('hud-boss-bar') as HTMLElement;
  private lastBossArchetype: string | null = null;
  private buffRow = document.getElementById('hud-buffs') as HTMLElement;
  private partyStrip = document.getElementById('hud-party') as HTMLElement;
  private btnDash = document.getElementById('btn-dash') as HTMLButtonElement | null;
  private dashFill = document.getElementById('hud-dash-fill') as HTMLElement | null;
  private dashText = document.getElementById('hud-dash-text') as HTMLElement | null;
  private btnRecall = document.getElementById('btn-recall') as HTMLButtonElement;
  private btnBurst = document.getElementById('btn-burst') as HTMLButtonElement;
  private burstFill = document.getElementById('hud-burst-fill') as HTMLElement;
  private burstText = document.getElementById('hud-burst-text') as HTMLElement;
  private tipBanner = document.getElementById('hud-tip') as HTMLElement | null;
  private tipText = document.getElementById('hud-tip-text') as HTMLElement | null;
  private btnDismissTip = document.getElementById('btn-dismiss-tip') as HTMLButtonElement | null;
  private activeTipId: string | null = null;

  private partySlots = new Map<string, PartySlotRefs>();
  private lastPartyIdsSig = '';
  private lastBuffSig = '';

  constructor(actions: HudActions) {
    this.btnCampUpgrades.addEventListener('click', () => actions.onOpenCamp());
    this.btnStartNight.addEventListener('click', () => actions.onStartNight());
    this.btnPause.addEventListener('click', () => actions.onPause());
    this.btnDash?.addEventListener('click', () => actions.onDash());
    this.btnRecall.addEventListener('click', () => actions.onRecall());
    this.btnBurst.addEventListener('click', () => actions.onBurst());
    this.btnDismissTip?.addEventListener('click', () => {
      if (this.activeTipId) {
        actions.onDismissTip(this.activeTipId);
        this.setTip(null);
      }
    });
  }

  setTip(tip: { id: string; text: string } | null): void {
    if (!this.tipBanner || !this.tipText) return;
    if (!tip) {
      this.activeTipId = null;
      this.tipBanner.hidden = true;
      return;
    }
    if (this.activeTipId === tip.id && !this.tipBanner.hidden) return;
    this.activeTipId = tip.id;
    this.tipText.textContent = tip.text;
    this.tipBanner.hidden = false;
  }

  update(state: GameState): void {
    const showHud =
      state.phase === 'DAY' ||
      state.phase === 'DUSK' ||
      state.phase === 'NIGHT' ||
      state.phase === 'DAWN';
    this.root.hidden = !showHud;
    if (!showHud) return;

    // Player & Camp bars
    const pRatio = Math.max(0, Math.min(1, state.player.hp / state.player.maxHp));
    this.playerBar.style.width = `${pRatio * 100}%`;
    this.playerText.textContent = `${Math.ceil(state.player.hp)}/${state.player.maxHp}`;

    this.campLabel.textContent = `CAMP Lv.${state.camp.level}`;
    const cRatio = Math.max(0, Math.min(1, state.camp.hp / state.camp.maxHp));
    const shRatio = Math.max(0, Math.min(1, state.camp.shield / state.camp.maxHp));
    this.campBar.style.width = `${cRatio * 100}%`;
    this.campShield.style.width = `${shRatio * 100}%`;
    this.campText.textContent =
      state.camp.shield > 0
        ? `${Math.ceil(state.camp.hp)}+${Math.round(state.camp.shield)}`
        : `${Math.ceil(state.camp.hp)}/${state.camp.maxHp}`;

    this.timberEl.textContent = String(state.resources.timber);
    this.essenceEl.textContent = String(state.resources.essence);

    // Phase pill
    if (state.phase === 'DAY') {
      this.phaseBadge.textContent = `DAY ${state.day}`;
      this.phaseBadge.dataset.phase = 'day';
      this.phaseTimer.textContent = formatTimer(state.phaseTimer);
      this.btnStartNight.hidden = false;
      this.btnCampUpgrades.hidden = false;
      const canUpgrade = hasAnyAffordableCampAction(state.camp, state.resources);
      this.btnCampUpgrades.classList.toggle('has-upgrade', canUpgrade);
      this.campBadge.hidden = !canUpgrade;
    } else if (state.phase === 'DUSK') {
      this.phaseBadge.textContent = `DUSK ${state.day}`;
      this.phaseBadge.dataset.phase = 'dusk';
      this.phaseTimer.textContent = formatTimer(state.phaseTimer);
      this.btnStartNight.hidden = true;
      this.btnCampUpgrades.hidden = true;
    } else if (state.phase === 'NIGHT') {
      const remaining = Math.max(0, state.wave.totalEnemies - state.wave.killedCount);
      this.phaseBadge.textContent = `NIGHT ${state.day}`;
      this.phaseBadge.dataset.phase = 'night';
      this.phaseTimer.textContent = `${remaining} left`;
      this.btnStartNight.hidden = true;
      this.btnCampUpgrades.hidden = true;
    } else {
      this.phaseBadge.textContent = `DAWN`;
      this.phaseBadge.dataset.phase = 'day';
      this.phaseTimer.textContent = 'Safe!';
      this.btnStartNight.hidden = true;
      this.btnCampUpgrades.hidden = true;
    }

    this.biomeEl.textContent = state.map.biomeName;
    if (this.heatBadge) {
      if (state.heatLevel > 0 || state.endlessMode) {
        this.heatBadge.hidden = false;
        this.heatBadge.textContent = state.endlessMode
          ? `ENDLESS H${state.heatLevel}`
          : `H${state.heatLevel}`;
      } else {
        this.heatBadge.hidden = true;
      }
    }

    // Boss bar
    const boss = state.enemies.find((e) => e.isBoss);
    if (boss) {
      this.bossWrap.hidden = false;
      if (boss.archetype !== this.lastBossArchetype) {
        this.lastBossArchetype = boss.archetype;
        const src =
          assetManager.resolvePortrait('enemies', boss.archetype) ??
          assetManager.resolveIcon('enemies', boss.archetype);
        if (this.bossPortrait) {
          if (src) {
            this.bossPortrait.src = src;
            this.bossPortrait.hidden = false;
          } else {
            this.bossPortrait.removeAttribute('src');
            this.bossPortrait.hidden = true;
          }
        }
      }
      this.bossName.textContent =
        boss.bossPhase === 2 ? `${boss.name} · ENRAGED` : boss.name;
      this.bossBar.style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
    } else {
      this.bossWrap.hidden = true;
      this.lastBossArchetype = null;
    }

    // Active shrine buffs, synergies, and relics
    const activeSyns = computeActiveSynergies(state);
    const buffSig = [
      state.wave.activeBuffs.map((b) => b.label).join('|'),
      activeSyns.map((s) => s.def.id).join('|'),
      state.relics.join('|')
    ].join('#');
    if (buffSig !== this.lastBuffSig) {
      this.lastBuffSig = buffSig;
      this.buffRow.replaceChildren();
      for (const b of state.wave.activeBuffs) {
        const chip = document.createElement('span');
        chip.className = 'buff-chip';
        chip.textContent = b.label;
        if (b.element) {
          const elMeta = getElementMeta(b.element);
          chip.style.borderColor = elMeta.color;
          chip.style.color = elMeta.light;
        }
        this.buffRow.appendChild(chip);
      }
      for (const syn of activeSyns) {
        const chip = document.createElement('span');
        chip.className = 'buff-chip buff-synergy';
        chip.textContent = syn.def.name;
        chip.title = syn.def.description;
        this.buffRow.appendChild(chip);
      }
      if (state.relics.length > 0) {
        const chip = document.createElement('span');
        chip.className = 'buff-chip buff-relic';
        chip.textContent = `Relics: ${state.relics.length}`;
        chip.title = state.relics
          .map((id) => getRelicDef(id)?.name ?? id)
          .join(', ');
        this.buffRow.appendChild(chip);
      }
    }

    // Companion party strip: only rebuild DOM when roster IDs/order change; update in place otherwise
    const partyIdsSig = state.companions.map((c) => c.id).join('|');
    if (partyIdsSig !== this.lastPartyIdsSig) {
      this.lastPartyIdsSig = partyIdsSig;
      this.partySlots.clear();
      this.partyStrip.replaceChildren();
      for (const c of state.companions) {
        const slot = document.createElement('div');
        slot.className = 'party-slot';

        const top = document.createElement('div');
        top.className = 'party-top';
        const avatarSrc = assetManager.resolveIcon('species', c.speciesId);
        if (avatarSrc) {
          const av = document.createElement('img');
          av.className = 'party-avatar';
          av.src = avatarSrc;
          av.alt = '';
          av.decoding = 'async';
          top.appendChild(av);
        }
        const dot = document.createElement('span');
        dot.className = 'party-dot';
        const name = document.createElement('span');
        name.className = 'party-name';
        top.append(dot, name);

        const metaRow = document.createElement('div');
        metaRow.className = 'party-meta';

        const track = document.createElement('div');
        track.className = 'party-hp-track';
        const fill = document.createElement('div');
        fill.className = 'party-hp-fill';
        track.appendChild(fill);

        slot.append(top, metaRow, track);
        this.partyStrip.appendChild(slot);
        this.partySlots.set(c.id, { root: slot, dot, name, meta: metaRow, fill });
      }
    }

    for (const c of state.companions) {
      const refs = this.partySlots.get(c.id);
      if (!refs) continue;
      const meta = getElementMeta(c.element);
      refs.root.classList.toggle('is-fainted', c.fainted);
      refs.root.style.borderColor = meta.color;
      refs.dot.style.backgroundColor = meta.color;
      refs.dot.textContent = meta.glyph;
      if (refs.name.textContent !== c.formName) refs.name.textContent = c.formName;
      const levelText = `Lv.${c.level} ${'★'.repeat(c.stage)}`;
      if (refs.meta.textContent !== levelText) refs.meta.textContent = levelText;
      refs.fill.style.backgroundColor = c.fainted ? '#7a7a7a' : meta.light;
      refs.fill.style.width = `${Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100))}%`;
    }

    // Trainer command buttons (Dash cooldown, Recall/Focus active, Burst gated on NIGHT)
    if (this.btnDash && this.dashFill && this.dashText) {
      const cd = state.player.dashCooldown;
      const maxCd = Math.max(0.01, state.player.dashMaxCooldown);
      const dashReady = cd <= 0;
      const fillPct = dashReady ? 100 : Math.max(0, Math.min(100, (1 - cd / maxCd) * 100));
      this.dashFill.style.height = `${fillPct}%`;
      this.dashText.textContent = dashReady ? 'Shift' : `${cd.toFixed(1)}s`;
      this.btnDash.classList.toggle('is-ready', dashReady);
      this.btnDash.disabled = !dashReady;
    }
    this.btnRecall.classList.toggle('is-active', state.rallyPoint !== null || state.focusTargetId !== null);
    const pct = Math.floor((state.burstCharge / state.burstMax) * 100);
    const full = pct >= 100;
    const ready =
      state.phase === 'NIGHT' && full && state.companions.some((c) => !c.fainted);
    this.burstFill.style.height = `${Math.min(100, pct)}%`;
    this.burstText.textContent = ready ? 'READY!' : full ? 'NIGHT' : `${pct}%`;
    this.btnBurst.classList.toggle('is-ready', ready);
    this.btnBurst.disabled = !ready;
  }
}
