import { hasAnyAffordableCampAction } from '../engine/camp';
import { ELEMENT_INFO } from '../engine/elements';
import type { GameState } from '../engine/types';

export interface HudActions {
  onOpenCamp: () => void;
  onStartNight: () => void;
  onPause: () => void;
  onRecall: () => void;
  onBurst: () => void;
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
  private biomeEl = document.getElementById('hud-biome') as HTMLElement;
  private btnCampUpgrades = document.getElementById('btn-camp-upgrades') as HTMLButtonElement;
  private campBadge = document.getElementById('hud-camp-badge') as HTMLElement;
  private btnStartNight = document.getElementById('btn-start-night') as HTMLButtonElement;
  private btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
  private bossWrap = document.getElementById('hud-boss') as HTMLElement;
  private bossName = document.getElementById('hud-boss-name') as HTMLElement;
  private bossBar = document.getElementById('hud-boss-bar') as HTMLElement;
  private buffRow = document.getElementById('hud-buffs') as HTMLElement;
  private partyStrip = document.getElementById('hud-party') as HTMLElement;
  private btnRecall = document.getElementById('btn-recall') as HTMLButtonElement;
  private btnBurst = document.getElementById('btn-burst') as HTMLButtonElement;
  private burstFill = document.getElementById('hud-burst-fill') as HTMLElement;
  private burstText = document.getElementById('hud-burst-text') as HTMLElement;

  private lastPartySig = '';
  private lastBuffSig = '';

  constructor(actions: HudActions) {
    this.btnCampUpgrades.addEventListener('click', () => actions.onOpenCamp());
    this.btnStartNight.addEventListener('click', () => actions.onStartNight());
    this.btnPause.addEventListener('click', () => actions.onPause());
    this.btnRecall.addEventListener('click', () => actions.onRecall());
    this.btnBurst.addEventListener('click', () => actions.onBurst());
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

    // Boss bar
    const boss = state.enemies.find((e) => e.isBoss);
    if (boss) {
      this.bossWrap.hidden = false;
      this.bossName.textContent = boss.name;
      this.bossBar.style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
    } else {
      this.bossWrap.hidden = true;
    }

    // Active shrine buffs
    const buffSig = state.wave.activeBuffs.map((b) => b.label).join('|');
    if (buffSig !== this.lastBuffSig) {
      this.lastBuffSig = buffSig;
      this.buffRow.replaceChildren();
      for (const b of state.wave.activeBuffs) {
        const chip = document.createElement('span');
        chip.className = 'buff-chip';
        chip.textContent = b.label;
        if (b.element) {
          chip.style.borderColor = ELEMENT_INFO[b.element].color;
          chip.style.color = ELEMENT_INFO[b.element].light;
        }
        this.buffRow.appendChild(chip);
      }
    }

    // Companion party strip
    const partySig = state.companions
      .map((c) => `${c.id}:${c.level}:${c.stage}:${Math.ceil(c.hp)}:${c.fainted ? 1 : 0}`)
      .join('|');
    if (partySig !== this.lastPartySig) {
      this.lastPartySig = partySig;
      this.partyStrip.replaceChildren();
      for (const c of state.companions) {
        const meta = ELEMENT_INFO[c.element];
        const slot = document.createElement('div');
        slot.className = c.fainted ? 'party-slot is-fainted' : 'party-slot';
        slot.style.borderColor = meta.color;

        const top = document.createElement('div');
        top.className = 'party-top';
        const dot = document.createElement('span');
        dot.className = 'party-dot';
        dot.style.backgroundColor = meta.color;
        dot.textContent = meta.glyph;
        const name = document.createElement('span');
        name.className = 'party-name';
        name.textContent = c.formName;
        top.append(dot, name);

        const metaRow = document.createElement('div');
        metaRow.className = 'party-meta';
        metaRow.textContent = `Lv.${c.level} ${'★'.repeat(c.stage)}`;

        const track = document.createElement('div');
        track.className = 'party-hp-track';
        const fill = document.createElement('div');
        fill.className = 'party-hp-fill';
        fill.style.backgroundColor = c.fainted ? '#7a7a7a' : meta.light;
        fill.style.width = `${Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100))}%`;
        track.appendChild(fill);

        slot.append(top, metaRow, track);
        this.partyStrip.appendChild(slot);
      }
    }

    // Trainer command buttons
    this.btnRecall.classList.toggle('is-active', state.rallyPoint !== null);
    const pct = Math.floor((state.burstCharge / state.burstMax) * 100);
    const ready = pct >= 100 && state.companions.some((c) => !c.fainted);
    this.burstFill.style.height = `${Math.min(100, pct)}%`;
    this.burstText.textContent = ready ? 'READY!' : `${pct}%`;
    this.btnBurst.classList.toggle('is-ready', ready);
    this.btnBurst.disabled = !ready;
  }
}
