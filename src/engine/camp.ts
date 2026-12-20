import {
  CAMP_UPGRADE_DEFS_LIVE,
  DEFAULT_MAX_CAMP_UPGRADE_LEVEL,
  getAllCampUpgrades,
  getCampUpgradeDef,
  type CampUpgradeDef
} from '../content/index';
import { computeStat } from './modifiers';
import type { CampState, CampStructure, CampUpgradeId, ResourceStock } from './types';

export const CAMP_SAFE_RADIUS = 230;
export const CAMP_CORE_RADIUS = 34;
export const MAX_CAMP_UPGRADE_LEVEL = DEFAULT_MAX_CAMP_UPGRADE_LEVEL;
export const CAMP_REPAIR_COST: ResourceStock = { timber: 10, essence: 0 };
export const CAMP_REPAIR_AMOUNT = 65;

export type { CampUpgradeDef };
export const CAMP_UPGRADE_DEFS: readonly CampUpgradeDef[] = CAMP_UPGRADE_DEFS_LIVE;

const BASE_STRUCTURES: readonly CampStructure[] = [
  { id: 'camp-fire', kind: 'campfire', x: 0, y: 0, radius: 26, height: 36, solid: true },
  { id: 'camp-tent', kind: 'tent', x: -98, y: -68, radius: 32, height: 56, solid: true },
  { id: 'camp-crates', kind: 'crates', x: 106, y: -54, radius: 22, height: 30, solid: true },
  { id: 'camp-banner', kind: 'banner', x: 0, y: -118, radius: 10, height: 82, solid: false },
  { id: 'camp-lantern-nw', kind: 'lantern', x: -145, y: -110, radius: 9, height: 54, solid: false },
  { id: 'camp-lantern-ne', kind: 'lantern', x: 145, y: -110, radius: 9, height: 54, solid: false },
  { id: 'camp-lantern-sw', kind: 'lantern', x: -145, y: 110, radius: 9, height: 54, solid: false },
  { id: 'camp-lantern-se', kind: 'lantern', x: 145, y: 110, radius: 9, height: 54, solid: false }
];

const PALISADE_SLOTS: readonly CampStructure[] = [
  { id: 'camp-palisade-nw', kind: 'palisade', x: -155, y: -128, radius: 24, height: 42, solid: false },
  { id: 'camp-palisade-ne', kind: 'palisade', x: 155, y: -128, radius: 24, height: 42, solid: false },
  { id: 'camp-palisade-sw', kind: 'palisade', x: -155, y: 128, radius: 24, height: 42, solid: false },
  { id: 'camp-palisade-se', kind: 'palisade', x: 155, y: 128, radius: 24, height: 42, solid: false }
];

const WATCHTOWER_SLOTS: readonly CampStructure[] = [
  { id: 'camp-tower-1', kind: 'watchtower', x: 88, y: 72, radius: 18, height: 78, solid: false },
  { id: 'camp-tower-2', kind: 'watchtower', x: -94, y: 72, radius: 18, height: 78, solid: false },
  { id: 'camp-tower-3', kind: 'watchtower', x: 0, y: -148, radius: 18, height: 78, solid: false }
];

const TOTEM_STRUCTURE: CampStructure = {
  id: 'camp-totem',
  kind: 'totem',
  x: 96,
  y: -112,
  radius: 14,
  height: 66,
  solid: false
};

export function createInitialCamp(): CampState {
  const upgrades: CampState['upgrades'] = {
    palisade: 0,
    watchtower: 0,
    hearth: 0,
    totem: 0
  };
  for (const def of getAllCampUpgrades()) {
    if (upgrades[def.id] === undefined) upgrades[def.id] = 0;
  }
  return {
    x: 0,
    y: 0,
    radius: CAMP_CORE_RADIUS,
    safeRadius: CAMP_SAFE_RADIUS,
    hp: 250,
    maxHp: 250,
    shield: 0,
    level: 1,
    upgrades,
    turretCooldowns: [],
    structures: BASE_STRUCTURES.map((s) => ({ ...s }))
  };
}

export function getWatchtowerCount(level: number): number {
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  if (level >= 1) return 1;
  return 0;
}

export interface WatchtowerStats {
  count: number;
  damage: number;
  range: number;
  cooldown: number;
  splashRadius: number;
}

export function getWatchtowerStats(level: number): WatchtowerStats {
  const lv = Math.max(0, Math.min(MAX_CAMP_UPGRADE_LEVEL, level));
  return {
    count: getWatchtowerCount(lv),
    damage: 16 + lv * 7,
    range: 340 + lv * 25,
    cooldown: Math.max(0.42, 1.15 - lv * 0.14),
    splashRadius: lv >= 4 ? 42 : 0
  };
}

export function getCampUpgradeCost(id: CampUpgradeId, currentLevel: number): ResourceStock {
  const def = getCampUpgradeDef(id);
  if (!def) {
    throw new Error(`Unknown camp upgrade: ${id}`);
  }
  return def.costFormula(currentLevel);
}

export function getCampUpgradePreview(
  id: CampUpgradeId,
  currentLevel: number
): { currentText: string; nextText: string } {
  const def = getCampUpgradeDef(id);
  if (!def) {
    throw new Error(`Unknown camp upgrade: ${id}`);
  }
  return def.preview(currentLevel);
}

export function canAfford(resources: ResourceStock, cost: ResourceStock): boolean {
  return resources.timber >= cost.timber && resources.essence >= cost.essence;
}

export function hasAnyAffordableCampAction(
  camp: CampState,
  resources: ResourceStock
): boolean {
  if (camp.hp < camp.maxHp && canAfford(resources, CAMP_REPAIR_COST)) {
    return true;
  }
  for (const def of getAllCampUpgrades()) {
    const lv = camp.upgrades[def.id] ?? 0;
    if (lv >= def.maxLevel) continue;
    if (canAfford(resources, getCampUpgradeCost(def.id, lv))) {
      return true;
    }
  }
  return false;
}

export function syncCampStructures(camp: CampState): void {
  const structures: CampStructure[] = BASE_STRUCTURES.map((s) => ({ ...s }));

  if ((camp.upgrades.palisade ?? 0) >= 1) {
    for (const p of PALISADE_SLOTS) {
      structures.push({ ...p });
    }
  }

  const towerCount = getWatchtowerCount(camp.upgrades.watchtower ?? 0);
  for (let i = 0; i < towerCount; i++) {
    structures.push({ ...WATCHTOWER_SLOTS[i] });
  }

  if ((camp.upgrades.totem ?? 0) >= 1) {
    structures.push({ ...TOTEM_STRUCTURE });
  }

  camp.structures = structures;

  while (camp.turretCooldowns.length < towerCount) {
    camp.turretCooldowns.push(0.2);
  }
  if (camp.turretCooldowns.length > towerCount) {
    camp.turretCooldowns.length = towerCount;
  }
}

function recomputeCampLevel(camp: CampState): void {
  let total = 1;
  for (const def of getAllCampUpgrades()) {
    total += camp.upgrades[def.id] ?? 0;
  }
  camp.level = total;
}

export function purchaseCampUpgrade(
  camp: CampState,
  resources: ResourceStock,
  id: CampUpgradeId
): { ok: boolean; newLevel: number } {
  const def = getCampUpgradeDef(id);
  const current = camp.upgrades[id] ?? 0;
  if (!def || current >= def.maxLevel) {
    return { ok: false, newLevel: current };
  }
  const cost = getCampUpgradeCost(id, current);
  if (!canAfford(resources, cost)) {
    return { ok: false, newLevel: current };
  }

  resources.timber -= cost.timber;
  resources.essence -= cost.essence;
  camp.upgrades[id] = current + 1;
  recomputeCampLevel(camp);

  if (id === 'palisade') {
    camp.maxHp += 60;
    camp.hp = Math.min(camp.maxHp, camp.hp + 60);
    camp.shield = Math.max(camp.shield, camp.upgrades.palisade * 35);
  }

  syncCampStructures(camp);
  return { ok: true, newLevel: camp.upgrades[id] };
}

export function repairCampWithResources(
  camp: CampState,
  resources: ResourceStock
): { ok: boolean; healed: number } {
  if (camp.hp >= camp.maxHp || !canAfford(resources, CAMP_REPAIR_COST)) {
    return { ok: false, healed: 0 };
  }
  resources.timber -= CAMP_REPAIR_COST.timber;
  const missing = camp.maxHp - camp.hp;
  const healed = Math.min(missing, CAMP_REPAIR_AMOUNT);
  camp.hp += healed;
  return { ok: true, healed };
}

export function applyDawnCampRecovery(camp: CampState): void {
  const mods = getAllCampUpgrades().flatMap((def) =>
    def.modifiers ? def.modifiers(camp.upgrades[def.id] ?? 0) : []
  );
  const pct = computeStat(0.1, 'dawnCampRecoveryPct', mods);
  const heal = Math.round(camp.maxHp * pct);
  camp.hp = Math.min(camp.maxHp, camp.hp + heal);
}

export function damageCamp(camp: CampState, rawDamage: number): number {
  let remaining = Math.max(0, rawDamage);
  if (camp.shield > 0) {
    const absorbed = Math.min(camp.shield, remaining);
    camp.shield -= absorbed;
    remaining -= absorbed;
  }
  const applied = Math.min(camp.hp, remaining);
  camp.hp = Math.max(0, camp.hp - applied);
  return applied;
}
