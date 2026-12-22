import { getRelicDef } from '../content/index';
import { hasAnyAffordableCampAction } from '../engine/camp';
import {
  getAllPlayers,
  getLocalPlayer,
  getPlayerCompanions,
  getStartNightVoteCounts
} from '../engine/coop';
import { getElementMeta } from '../engine/elements';
import { computeActiveSynergies } from '../engine/synergies';
import type { GameState } from '../engine/types';
import { assetManager } from '../render/assets';

interface PartySlotRefs {
  root: HTMLButtonElement;
  dot: HTMLElement;
  name: HTMLElement;
  meta: HTMLElement;
  gatherBadge: HTMLElement;
  fill: HTMLElement;
}

export interface HudActions {
  onOpenCamp: () => void;
  onStartNight: () => void;
  onPause: () => void;
  onDash: () => void;
  onRecall: () => void;
  onBurst: () => void;
  onGatherAll: () => void;
  onTogglePetGather: (companionId: string) => void;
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
  private btnGather = document.getElementById('btn-gather') as HTMLButtonElement | null;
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
  private coopSquadStrip = document.getElementById('hud-coop-squad') as HTMLElement | null;
  private activeTipId: string | null = null;

  private partySlots = new Map<string, PartySlotRefs>();
  private lastPartyIdsSig = '';
  private lastBuffSig = '';
  private lastGatherBtnSig = '';
  private actions: HudActions;

  constructor(actions: HudActions) {
    this.actions = actions;
    this.btnGather?.addEventListener('click', (e) => {
      if (e.detail > 0) this.btnGather?.blur();
      actions.onGatherAll();
    });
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

  update(state: GameState, coopMeta?: { roomCode: string | null; rttMs: number }): void {
    const showHud =
      state.phase === 'DAY' ||
      state.phase === 'DUSK' ||
      state.phase === 'NIGHT' ||
      state.phase === 'DAWN';
    this.root.hidden = !showHud;
    if (!showHud) return;

    const localPlayer = getLocalPlayer(state);

    // Player & Camp bars
    const pRatio = Math.max(0, Math.min(1, localPlayer.hp / localPlayer.maxHp));
    this.playerBar.style.width = `${pRatio * 100}%`;
    this.playerText.textContent = localPlayer.downed
      ? 'DOWNED!'
      : `${Math.ceil(localPlayer.hp)}/${localPlayer.maxHp}`;

    // Co-op teammate squad strip
    if (this.coopSquadStrip) {
      if (state.coopMode) {
        this.coopSquadStrip.hidden = false;
        this.coopSquadStrip.replaceChildren();
        for (const pl of getAllPlayers(state)) {
          const pill = document.createElement('div');
          pill.className = 'coop-pill';
          if (pl.downed) pill.classList.add('is-downed');
          if (pl.connected === false) pill.classList.add('is-offline');
          const dot = document.createElement('span');
          dot.className = 'coop-pill-dot';
          dot.style.backgroundColor = pl.color ?? '#63e6be';
          const name = document.createElement('span');
          name.textContent = pl.downed
            ? `${pl.name ?? 'Trainer'} (DOWN)`
            : (pl.name ?? 'Trainer');
          const bar = document.createElement('div');
          bar.className = 'coop-pill-bar';
          const fill = document.createElement('div');
          fill.className = 'coop-pill-fill';
          fill.style.backgroundColor = pl.downed ? '#ff6b6b' : (pl.color ?? '#63e6be');
          fill.style.width = `${Math.max(0, Math.min(100, (pl.hp / pl.maxHp) * 100))}%`;
          bar.appendChild(fill);
          pill.append(dot, name, bar);
          this.coopSquadStrip.appendChild(pill);
        }
        if (coopMeta?.roomCode) {
          const meta = document.createElement('span');
          meta.className = 'coop-meta-badge';
          meta.textContent = coopMeta.rttMs > 0
            ? `ROOM ${coopMeta.roomCode} · ${coopMeta.rttMs}ms`
            : `ROOM ${coopMeta.roomCode}`;
          this.coopSquadStrip.appendChild(meta);
        }
      } else {
        this.coopSquadStrip.hidden = true;
      }
    }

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

    const visibleCompanions = getPlayerCompanions(state, localPlayer.id);
    const activeEligible = visibleCompanions.filter((c) => !c.fainted);
    const gatheringCount = activeEligible.filter((c) => Boolean(c.gathering)).length;
    const pickupsLeft = state.map.pickups.reduce((n, p) => n + (p.collected ? 0 : 1), 0);

    // Phase pill
    if (state.phase === 'DAY') {
      this.phaseBadge.textContent = `DAY ${state.day}`;
      this.phaseBadge.dataset.phase = 'day';
      this.phaseTimer.textContent = formatTimer(state.phaseTimer);
      if (this.btnGather) {
        this.btnGather.hidden = false;
        const allGathering = activeEligible.length > 0 && gatheringCount === activeEligible.length;
        const gatherDisabled =
          localPlayer.downed ||
          activeEligible.length === 0 ||
          (!allGathering && pickupsLeft === 0);
        const label = allGathering
          ? `Recall Pets (${gatheringCount}/${activeEligible.length})`
          : gatheringCount > 0
            ? `Gather All (${pickupsLeft})`
            : pickupsLeft > 0
              ? `Gather (${pickupsLeft})`
              : 'Gathered';
        const sig = `${label}|${allGathering ? 1 : 0}|${gatherDisabled ? 1 : 0}`;
        if (sig !== this.lastGatherBtnSig) {
          this.lastGatherBtnSig = sig;
          this.btnGather.innerHTML = `${label} <span class="kbd-hint">G</span>`;
          this.btnGather.classList.toggle('is-active', gatheringCount > 0);
          this.btnGather.setAttribute('aria-pressed', gatheringCount > 0 ? 'true' : 'false');
          this.btnGather.disabled = gatherDisabled;
        }
      }
      this.btnStartNight.hidden = false;
      if (state.coopMode) {
        const { votes, total } = getStartNightVoteCounts(state);
        const label = votes > 0 ? `Start Night (${votes}/${total})` : 'Start Night';
        this.btnStartNight.innerHTML = `${label} <span class="kbd-hint">N</span>`;
      } else {
        this.btnStartNight.innerHTML = `Start Night <span class="kbd-hint">N</span>`;
      }
      this.btnCampUpgrades.hidden = false;
      const canUpgrade = hasAnyAffordableCampAction(state.camp, state.resources);
      this.btnCampUpgrades.classList.toggle('has-upgrade', canUpgrade);
      this.campBadge.hidden = !canUpgrade;
    } else if (state.phase === 'DUSK') {
      this.phaseBadge.textContent = `DUSK ${state.day}`;
      this.phaseBadge.dataset.phase = 'dusk';
      this.phaseTimer.textContent = formatTimer(state.phaseTimer);
      if (this.btnGather) this.btnGather.hidden = true;
      this.btnStartNight.hidden = true;
      this.btnCampUpgrades.hidden = true;
    } else if (state.phase === 'NIGHT') {
      const remaining = Math.max(0, state.wave.totalEnemies - state.wave.killedCount);
      this.phaseBadge.textContent = `NIGHT ${state.day}`;
      this.phaseBadge.dataset.phase = 'night';
      this.phaseTimer.textContent = `${remaining} left`;
      if (this.btnGather) this.btnGather.hidden = true;
      this.btnStartNight.hidden = true;
      this.btnCampUpgrades.hidden = true;
    } else {
      this.phaseBadge.textContent = `DAWN`;
      this.phaseBadge.dataset.phase = 'day';
      this.phaseTimer.textContent = 'Safe!';
      if (this.btnGather) this.btnGather.hidden = true;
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
    const partyIdsSig = visibleCompanions.map((c) => c.id).join('|');
    if (partyIdsSig !== this.lastPartyIdsSig) {
      this.lastPartyIdsSig = partyIdsSig;
      this.partySlots.clear();
      this.partyStrip.replaceChildren();
      for (const c of visibleCompanions) {
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = 'party-slot';
        const compId = c.id;
        slot.addEventListener('click', (e) => {
          if (e.detail > 0) slot.blur();
          this.actions.onTogglePetGather(compId);
        });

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

        const gatherBadge = document.createElement('span');
        gatherBadge.className = 'party-gather-badge';
        gatherBadge.textContent = 'FORAGE';
        gatherBadge.hidden = true;

        const track = document.createElement('div');
        track.className = 'party-hp-track';
        const fill = document.createElement('div');
        fill.className = 'party-hp-fill';
        track.appendChild(fill);

        slot.append(top, metaRow, gatherBadge, track);
        this.partyStrip.appendChild(slot);
        this.partySlots.set(c.id, { root: slot, dot, name, meta: metaRow, gatherBadge, fill });
      }
    }

    const isDay = state.phase === 'DAY';
    for (const c of visibleCompanions) {
      const refs = this.partySlots.get(c.id);
      if (!refs) continue;
      const meta = getElementMeta(c.element);
      const isGathering = Boolean(isDay && c.gathering && !c.fainted);
      const canToggleGather = Boolean(
        isDay && !c.fainted && !localPlayer.downed && (isGathering || pickupsLeft > 0)
      );
      refs.root.classList.toggle('is-fainted', c.fainted);
      refs.root.classList.toggle('can-gather', canToggleGather);
      refs.root.classList.toggle('is-gathering', isGathering);
      refs.root.disabled = !canToggleGather;
      refs.root.setAttribute('aria-pressed', isGathering ? 'true' : 'false');
      const ariaLabel = isGathering
        ? `${c.formName} — foraging resources, click to recall`
        : canToggleGather
          ? `${c.formName} — click to send foraging for resources`
          : `${c.formName} Lv.${c.level}`;
      if (refs.root.getAttribute('aria-label') !== ariaLabel) {
        refs.root.setAttribute('aria-label', ariaLabel);
      }
      refs.root.style.borderColor = isGathering ? '#8ff0a4' : meta.color;
      refs.dot.style.backgroundColor = meta.color;
      refs.dot.textContent = meta.glyph;
      if (refs.name.textContent !== c.formName) refs.name.textContent = c.formName;
      const levelText = `Lv.${c.level} ${'★'.repeat(c.stage)}`;
      if (refs.meta.textContent !== levelText) refs.meta.textContent = levelText;
      refs.gatherBadge.hidden = !isGathering;
      refs.fill.style.backgroundColor = c.fainted ? '#7a7a7a' : meta.light;
      refs.fill.style.width = `${Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100))}%`;
    }

    // Trainer command buttons (Dash cooldown, Recall/Focus active, Burst gated on NIGHT)
    if (this.btnDash && this.dashFill && this.dashText) {
      const cd = localPlayer.dashCooldown;
      const maxCd = Math.max(0.01, localPlayer.dashMaxCooldown);
      const dashReady = cd <= 0 && !localPlayer.downed;
      const fillPct = dashReady ? 100 : Math.max(0, Math.min(100, (1 - cd / maxCd) * 100));
      this.dashFill.style.height = `${fillPct}%`;
      this.dashText.textContent = dashReady ? 'Shift' : `${cd.toFixed(1)}s`;
      this.btnDash.classList.toggle('is-ready', dashReady);
      this.btnDash.disabled = !dashReady;
    }
    const rallyActive = state.coopMode
      ? Boolean(localPlayer.rallyPoint || localPlayer.focusTargetId)
      : state.rallyPoint !== null || state.focusTargetId !== null;
    this.btnRecall.classList.toggle('is-active', rallyActive || gatheringCount > 0);
    const curBurst = state.coopMode ? (localPlayer.burstCharge ?? 0) : state.burstCharge;
    const maxBurst = state.coopMode ? (localPlayer.burstMax ?? state.burstMax) : state.burstMax;
    const pct = Math.floor((curBurst / maxBurst) * 100);
    const full = pct >= 100;
    const ready =
      state.phase === 'NIGHT' && full && !localPlayer.downed && visibleCompanions.some((c) => !c.fainted);
    this.burstFill.style.height = `${Math.min(100, pct)}%`;
    this.burstText.textContent = ready ? 'READY!' : full ? 'NIGHT' : `${pct}%`;
    this.btnBurst.classList.toggle('is-ready', ready);
    this.btnBurst.disabled = !ready;
  }
}
