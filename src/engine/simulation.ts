import {
  applyDawnCampRecovery,
  createInitialCamp,
  damageCamp,
  getWatchtowerStats,
  purchaseCampUpgrade,
  repairCampWithResources
} from './camp';
import { applyDraftCard, generateMorningDraft } from './cards';
import { computeCompanionStats, getSpeciesById } from './companions';
import { ELEMENT_INFO, getEffectivenessLabel, getElementMultiplier } from './elements';
import { ENEMY_ARCHETYPES, createEnemyInstance, generateNightWave } from './enemies';
import { generateDynamicMap, sampleFlowField } from './mapGen';
import { hashSeed, mulberry32, randRange } from './rng';
import type {
  CampUpgradeId,
  CompanionInstance,
  ElementType,
  EnemyInstance,
  GameState,
  InputState,
  Pickup,
  Vec2
} from './types';

export const FIXED_DT = 1 / 60;
export const DAY_DURATION = 35;
export const DUSK_DURATION = 2.5;
export const DAWN_DURATION = 2.0;
export const PICKUP_COLLECT_PADDING = 10;
export const COMPANION_PICKUP_ANCHOR_RADIUS = 240;
export const COMPANION_PICKUP_SELF_RADIUS = 135;
const GRAVITY = 480;

export function createEmptyInput(): InputState {
  return {
    moveX: 0,
    moveY: 0,
    rallyWorldPos: null,
    recallPressed: false,
    burstPressed: false,
    startNightPressed: false
  };
}

export function createNewGame(seed?: number): GameState {
  const runSeed =
    seed !== undefined ? seed >>> 0 : (Math.floor(Math.random() * 0xffffffff) >>> 0) || 12345;
  const map = generateDynamicMap(runSeed, 1);

  return {
    runSeed,
    day: 1,
    phase: 'TITLE',
    phaseTimer: 0,
    phaseDuration: 0,
    time: 0,
    camp: createInitialCamp(),
    player: {
      x: 0,
      y: 95,
      z: 0,
      vx: 0,
      vy: 0,
      radius: 15,
      height: 36,
      hp: 100,
      maxHp: 100,
      speed: 215,
      facing: 0,
      walkPhase: 0,
      invulnTimer: 0,
      hitFlash: 0
    },
    companions: [],
    enemies: [],
    projectiles: [],
    zones: [],
    effects: [],
    floatingTexts: [],
    map,
    wave: {
      waveNumber: 1,
      totalEnemies: 0,
      spawnedCount: 0,
      killedCount: 0,
      spawnQueue: [],
      spawnTimer: 0,
      activeBuffs: []
    },
    draftCards: [],
    rallyPoint: null,
    resources: {
      timber: 15,
      essence: 10
    },
    burstCharge: 0,
    burstMax: 100,
    stats: {
      nightsSurvived: 0,
      enemiesDefeated: 0,
      cardsPicked: 0,
      evolutionsTriggered: 0
    },
    gameOverReason: null,
    nextEntityId: 1,
    shakeTimer: 0,
    shakeIntensity: 0
  };
}

export function startRun(state: GameState): void {
  const rng = mulberry32(hashSeed(state.runSeed, state.day * 997 + 3));
  state.draftCards = generateMorningDraft(state, rng);
  state.phase = 'MORNING_DRAFT';
  state.phaseTimer = 0;
  state.phaseDuration = 0;
}

export function pickDraftCard(state: GameState, cardId: string): boolean {
  if (state.phase !== 'MORNING_DRAFT') return false;
  return applyDraftCard(state, cardId, DAY_DURATION);
}

export function buyCampUpgrade(state: GameState, id: CampUpgradeId): boolean {
  if (state.phase !== 'DAY') return false;
  const res = purchaseCampUpgrade(state.camp, state.resources, id);
  if (!res.ok) return false;
  state.effects.push({
    id: `fx-${state.nextEntityId++}`,
    kind: 'levelup',
    x: state.camp.x,
    y: state.camp.y,
    z: 0,
    color: '#ffe066',
    radius: 145,
    life: 0.75,
    maxLife: 0.75
  });
  const labels: Record<CampUpgradeId, string> = {
    palisade: 'PALISADE',
    watchtower: 'WATCHTOWER',
    hearth: 'HEARTH',
    totem: 'TOTEM'
  };
  addFloatingText(
    state,
    `${labels[id]} Lv.${res.newLevel}!`,
    state.camp.x,
    state.camp.y,
    72,
    '#ffe066',
    1.3,
    1.35
  );
  return true;
}

export function repairCamp(state: GameState): boolean {
  if (state.phase !== 'DAY') return false;
  const res = repairCampWithResources(state.camp, state.resources);
  if (!res.ok) return false;
  state.effects.push({
    id: `fx-${state.nextEntityId++}`,
    kind: 'ring',
    x: state.camp.x,
    y: state.camp.y,
    z: 0,
    color: '#7df0a4',
    radius: 95,
    life: 0.45,
    maxLife: 0.45
  });
  addFloatingText(
    state,
    `+${Math.round(res.healed)} CAMP HP`,
    state.camp.x,
    state.camp.y,
    60,
    '#8ff0a4',
    1.15,
    1.1
  );
  return true;
}

function addFloatingText(
  state: GameState,
  text: string,
  x: number,
  y: number,
  z: number,
  color: string,
  scale = 1,
  life = 0.75
): void {
  if (state.floatingTexts.length > 70) {
    state.floatingTexts.shift();
  }
  state.floatingTexts.push({
    id: `ft-${state.nextEntityId++}`,
    text,
    x,
    y,
    z,
    color,
    scale,
    life,
    maxLife: life
  });
}

function addShake(state: GameState, intensity: number, duration: number): void {
  if (intensity > state.shakeIntensity || state.shakeTimer <= 0) {
    state.shakeIntensity = intensity;
  }
  state.shakeTimer = Math.max(state.shakeTimer, duration);
}

function resolveCircleCollisions(
  state: GameState,
  pos: { x: number; y: number },
  radius: number,
  ignorePonds = false
): void {
  const maxR = state.map.worldRadius - radius - 14;
  const distC = Math.hypot(pos.x, pos.y);
  if (distC > maxR && distC > 1e-4) {
    pos.x = (pos.x / distC) * maxR;
    pos.y = (pos.y / distC) * maxR;
  }

  for (const s of state.camp.structures) {
    if (!s.solid) continue;
    const dx = pos.x - s.x;
    const dy = pos.y - s.y;
    const dist = Math.hypot(dx, dy);
    const minDist = radius + s.radius;
    if (dist < minDist) {
      if (dist > 1e-4) {
        pos.x = s.x + (dx / dist) * minDist;
        pos.y = s.y + (dy / dist) * minDist;
      } else {
        pos.y = s.y + minDist;
      }
    }
  }

  for (const obs of state.map.obstacles) {
    if (ignorePonds && obs.kind === 'pond') continue;
    const dx = pos.x - obs.x;
    const dy = pos.y - obs.y;
    const dist = Math.hypot(dx, dy);
    const minDist = radius + obs.radius;
    if (dist < minDist) {
      if (dist > 1e-4) {
        pos.x = obs.x + (dx / dist) * minDist;
        pos.y = obs.y + (dy / dist) * minDist;
      } else {
        pos.x = obs.x + minDist;
      }
    }
  }
}

function getCompanionBuffMultipliers(
  state: GameState,
  element: ElementType
): { dmgMult: number; spdMult: number } {
  let dmgMult = 1 + state.camp.upgrades.totem * 0.12;
  let spdMult = 1 + state.camp.upgrades.totem * 0.08;
  for (const b of state.wave.activeBuffs) {
    if (!b.element || b.element === element) {
      dmgMult *= b.damageMult;
      spdMult *= b.speedMult;
    }
  }
  return { dmgMult, spdMult };
}

function dealDamageToEnemy(
  state: GameState,
  enemy: EnemyInstance,
  rawDamage: number,
  attackerElement: ElementType,
  status?: 'burn' | 'slow' | 'stun'
): void {
  if (enemy.hp <= 0) return;
  const mult = getElementMultiplier(attackerElement, enemy.element);
  const finalDmg = Math.max(1, Math.round(rawDamage * mult));
  enemy.hp -= finalDmg;
  enemy.hitFlash = 0.14;

  const eff = getEffectivenessLabel(mult);
  const color =
    eff === 'super' ? '#ffe066' : eff === 'resist' ? '#b0bac9' : ELEMENT_INFO[attackerElement].light;
  const text = eff === 'super' ? `${finalDmg}!` : `${finalDmg}`;
  addFloatingText(
    state,
    text,
    enemy.x + (Math.random() - 0.5) * 14,
    enemy.y,
    enemy.height + 14,
    color,
    eff === 'super' ? 1.22 : eff === 'resist' ? 0.85 : 1.0,
    0.65
  );

  if (status === 'burn') {
    enemy.burnTimer = Math.max(enemy.burnTimer, 3.0);
    enemy.burnDps = Math.max(enemy.burnDps, Math.max(4, Math.round(rawDamage * 0.28)));
  } else if (status === 'slow') {
    enemy.slowTimer = Math.max(enemy.slowTimer, 2.4);
  } else if (status === 'stun') {
    const stunScale = enemy.isBoss ? 0.3 : 1.0;
    enemy.stunTimer = Math.max(enemy.stunTimer, 0.7 * stunScale);
  }
}

function applyDamageToPlayer(state: GameState, rawDamage: number): void {
  if (state.player.invulnTimer > 0 || state.player.hp <= 0) return;
  const applied = Math.max(1, Math.round(rawDamage));
  state.player.hp = Math.max(0, state.player.hp - applied);
  state.player.invulnTimer = 0.55;
  state.player.hitFlash = 0.22;
  addShake(state, 6, 0.18);
  addFloatingText(state, `-${applied}`, state.player.x, state.player.y, state.player.height + 18, '#ff7b7b', 1.15, 0.8);
}

function applyDamageToCompanion(state: GameState, comp: CompanionInstance, rawDamage: number, attackerElement: ElementType): void {
  if (comp.fainted) return;
  const mult = getElementMultiplier(attackerElement, comp.element);
  const applied = Math.max(1, Math.round(rawDamage * mult * 0.85));
  comp.hp = Math.max(0, comp.hp - applied);
  comp.hitFlash = 0.16;
  if (comp.hp <= 0) {
    comp.fainted = true;
    comp.reviveTimer = 0;
    addFloatingText(state, 'FAINTED!', comp.x, comp.y, comp.height + 16, '#ff9c9c', 1.05, 1.1);
  }
}

function executeCompanionAttack(
  state: GameState,
  comp: CompanionInstance,
  target: EnemyInstance
): void {
  const species = getSpeciesById(comp.speciesId);
  const stats = computeCompanionStats(species, comp.level);
  const buffs = getCompanionBuffMultipliers(state, comp.element);
  const dmg = stats.damage * buffs.dmgMult;
  const stage = comp.stage;
  const color = ELEMENT_INFO[comp.element].color;

  comp.attackCooldown = stats.cooldown / buffs.spdMult;
  comp.attackAnim = 0.22;
  comp.facing = Math.atan2(target.y - comp.y, target.x - comp.x);

  const dx = target.x - comp.x;
  const dy = target.y - comp.y;
  const baseAngle = Math.atan2(dy, dx);

  switch (species.attackStyle) {
    case 'fireball': {
      const count = stage === 3 ? 3 : stage === 2 ? 2 : 1;
      const spread = 0.2;
      for (let i = 0; i < count; i++) {
        const offset = (i - (count - 1) / 2) * spread;
        const a = baseAngle + offset;
        state.projectiles.push({
          id: `proj-${state.nextEntityId++}`,
          owner: 'companion',
          element: comp.element,
          x: comp.x,
          y: comp.y,
          z: comp.z + 18,
          vx: Math.cos(a) * 440,
          vy: Math.sin(a) * 440,
          vz: 0,
          gravity: 0,
          radius: 8 + stage * 1.5,
          damage: count > 1 ? dmg * 0.78 : dmg,
          pierce: stage === 3 ? 1 : 0,
          hitIds: [],
          life: 0.85,
          maxLife: 0.85,
          splashRadius: stage >= 2 ? 42 : 0,
          statusEffect: 'burn',
          color
        });
      }
      break;
    }
    case 'hydro_wave': {
      const count = stage === 3 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const a = baseAngle + (i - (count - 1) / 2) * 0.16;
        state.projectiles.push({
          id: `proj-${state.nextEntityId++}`,
          owner: 'companion',
          element: comp.element,
          x: comp.x,
          y: comp.y,
          z: 14,
          vx: Math.cos(a) * 390,
          vy: Math.sin(a) * 390,
          vz: 0,
          gravity: 0,
          radius: 11 + stage * 2,
          damage: dmg,
          pierce: 2 + stage,
          hitIds: [],
          life: 0.68,
          maxLife: 0.68,
          splashRadius: 0,
          statusEffect: 'slow',
          color
        });
      }
      break;
    }
    case 'vine_bloom': {
      // Direct whip + occasional healing bloom zone
      state.effects.push({
        id: `fx-${state.nextEntityId++}`,
        kind: 'slash',
        x: target.x,
        y: target.y,
        z: 14,
        targetX: comp.x,
        targetY: comp.y,
        color: ELEMENT_INFO.grass.light,
        radius: 36 + stage * 8,
        life: 0.24,
        maxLife: 0.24
      });
      dealDamageToEnemy(state, target, dmg, comp.element, 'slow');
      // Heal nearest injured ally or spawn bloom
      state.zones.push({
        id: `zone-${state.nextEntityId++}`,
        kind: 'heal',
        owner: 'companion',
        element: 'grass',
        x: comp.x,
        y: comp.y,
        radius: 62 + stage * 14,
        tickTimer: 0.4,
        life: 2.8,
        maxLife: 2.8,
        power: 3 + stage * 2
      });
      break;
    }
    case 'chain_lightning': {
      const bounces = 2 + stage;
      const visited = new Set<string>();
      let currX = comp.x;
      let currY = comp.y;
      let currTarget: EnemyInstance | null = target;
      let currDmg = dmg;
      for (let b = 0; b < bounces && currTarget; b++) {
        visited.add(currTarget.id);
        state.effects.push({
          id: `fx-${state.nextEntityId++}`,
          kind: 'lightning',
          x: currX,
          y: currY,
          z: 20,
          targetX: currTarget.x,
          targetY: currTarget.y,
          color: ELEMENT_INFO.electric.light,
          radius: 10,
          life: 0.2,
          maxLife: 0.2
        });
        dealDamageToEnemy(state, currTarget, currDmg, comp.element, b === 0 ? 'stun' : undefined);
        currX = currTarget.x;
        currY = currTarget.y;
        currDmg *= 0.8;
        // Find next nearest unvisited enemy
        let next: EnemyInstance | null = null;
        let bestD = 185;
        for (const e of state.enemies) {
          if (e.hp <= 0 || visited.has(e.id)) continue;
          const d = Math.hypot(e.x - currX, e.y - currY);
          if (d < bestD) {
            bestD = d;
            next = e;
          }
        }
        currTarget = next;
      }
      break;
    }
    case 'quake_slam': {
      const slamRadius = 92 + stage * 20;
      state.effects.push({
        id: `fx-${state.nextEntityId++}`,
        kind: 'ring',
        x: comp.x,
        y: comp.y,
        z: 0,
        color: ELEMENT_INFO.earth.light,
        radius: slamRadius,
        life: 0.35,
        maxLife: 0.35
      });
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const d = Math.hypot(e.x - comp.x, e.y - comp.y);
        if (d <= slamRadius + e.radius) {
          dealDamageToEnemy(state, e, dmg, comp.element, stage >= 2 ? 'stun' : undefined);
          if (d > 1) {
            e.x += ((e.x - comp.x) / d) * 18;
            e.y += ((e.y - comp.y) / d) * 18;
          }
        }
      }
      break;
    }
    case 'feather_burst': {
      const flight = 0.52;
      const dist = Math.hypot(dx, dy);
      const speed = dist / flight;
      state.projectiles.push({
        id: `proj-${state.nextEntityId++}`,
        owner: 'companion',
        element: comp.element,
        x: comp.x,
        y: comp.y,
        z: comp.z + 20,
        vx: Math.cos(baseAngle) * speed,
        vy: Math.sin(baseAngle) * speed,
        vz: 0.5 * GRAVITY * flight - 20,
        gravity: GRAVITY,
        radius: 10 + stage * 1.5,
        damage: dmg,
        pierce: 0,
        hitIds: [],
        life: flight + 0.08,
        maxLife: flight + 0.08,
        splashRadius: 68 + stage * 16,
        statusEffect: 'burn',
        color
      });
      break;
    }
    case 'cryo_lob': {
      const flight = 0.58;
      const dist = Math.hypot(dx, dy);
      const speed = dist / flight;
      state.projectiles.push({
        id: `proj-${state.nextEntityId++}`,
        owner: 'companion',
        element: comp.element,
        x: comp.x,
        y: comp.y,
        z: 18,
        vx: Math.cos(baseAngle) * speed,
        vy: Math.sin(baseAngle) * speed,
        vz: 0.5 * GRAVITY * flight,
        gravity: GRAVITY,
        radius: 10 + stage * 1.5,
        damage: dmg,
        pierce: 0,
        hitIds: [],
        life: flight + 0.08,
        maxLife: flight + 0.08,
        splashRadius: 62 + stage * 14,
        statusEffect: 'slow',
        color: ELEMENT_INFO.water.light
      });
      break;
    }
    case 'root_cleave': {
      const cleaveRadius = 96 + stage * 18;
      state.effects.push({
        id: `fx-${state.nextEntityId++}`,
        kind: 'ring',
        x: comp.x,
        y: comp.y,
        z: 0,
        color: ELEMENT_INFO.grass.color,
        radius: cleaveRadius,
        life: 0.34,
        maxLife: 0.34
      });
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - comp.x, e.y - comp.y) <= cleaveRadius + e.radius) {
          dealDamageToEnemy(state, e, dmg, comp.element, 'slow');
        }
      }
      state.zones.push({
        id: `zone-${state.nextEntityId++}`,
        kind: 'thorn',
        owner: 'companion',
        element: 'grass',
        x: comp.x,
        y: comp.y,
        radius: cleaveRadius * 0.85,
        tickTimer: 0.35,
        life: 2.2,
        maxLife: 2.2,
        power: Math.max(4, Math.round(dmg * 0.32))
      });
      break;
    }
  }
}

export function triggerSynergyBurst(state: GameState): boolean {
  const active = state.companions.filter((c) => !c.fainted);
  if (state.burstCharge < state.burstMax || active.length === 0) return false;

  state.burstCharge = 0;
  addShake(state, 10, 0.4);
  addFloatingText(
    state,
    'SYNERGY BURST!',
    state.player.x,
    state.player.y,
    state.player.height + 34,
    '#ffe066',
    1.45,
    1.4
  );

  for (const comp of active) {
    const species = getSpeciesById(comp.speciesId);
    const stats = computeCompanionStats(species, comp.level);
    const buffs = getCompanionBuffMultipliers(state, comp.element);
    const ultDmg = stats.damage * 2.6 * buffs.dmgMult;
    const elColor = ELEMENT_INFO[comp.element].light;

    state.effects.push({
      id: `fx-${state.nextEntityId++}`,
      kind: 'burst',
      x: comp.x,
      y: comp.y,
      z: comp.z,
      color: elColor,
      radius: 210 + comp.stage * 35,
      life: 0.65,
      maxLife: 0.65
    });

    if (species.element === 'fire') {
      state.zones.push({
        id: `zone-${state.nextEntityId++}`,
        kind: 'burn',
        owner: 'companion',
        element: 'fire',
        x: comp.x,
        y: comp.y,
        radius: 175,
        tickTimer: 0.25,
        life: 4.0,
        maxLife: 4.0,
        power: Math.round(ultDmg * 0.32)
      });
      for (const e of state.enemies) {
        if (Math.hypot(e.x - comp.x, e.y - comp.y) <= 230) {
          dealDamageToEnemy(state, e, ultDmg, 'fire', 'burn');
        }
      }
    } else if (species.element === 'water') {
      state.zones.push({
        id: `zone-${state.nextEntityId++}`,
        kind: 'chill',
        owner: 'companion',
        element: 'water',
        x: comp.x,
        y: comp.y,
        radius: 195,
        tickTimer: 0.25,
        life: 4.5,
        maxLife: 4.5,
        power: Math.round(ultDmg * 0.24)
      });
      for (const e of state.enemies) {
        const d = Math.hypot(e.x - comp.x, e.y - comp.y);
        if (d <= 250) {
          dealDamageToEnemy(state, e, ultDmg * 0.9, 'water', 'slow');
          if (d > 1) {
            e.x += ((e.x - comp.x) / d) * 65;
            e.y += ((e.y - comp.y) / d) * 65;
          }
        }
      }
    } else if (species.element === 'grass') {
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 28);
      for (const ally of active) {
        ally.hp = Math.min(ally.maxHp, ally.hp + Math.round(ally.maxHp * 0.35));
      }
      state.zones.push({
        id: `zone-${state.nextEntityId++}`,
        kind: 'thorn',
        owner: 'companion',
        element: 'grass',
        x: comp.x,
        y: comp.y,
        radius: 185,
        tickTimer: 0.25,
        life: 4.5,
        maxLife: 4.5,
        power: Math.round(ultDmg * 0.3)
      });
    } else if (species.element === 'electric') {
      const sorted = state.enemies
        .filter((e) => e.hp > 0)
        .sort((a, b) => Math.hypot(a.x - comp.x, a.y - comp.y) - Math.hypot(b.x - comp.x, b.y - comp.y))
        .slice(0, 7 + comp.stage);
      for (const e of sorted) {
        state.effects.push({
          id: `fx-${state.nextEntityId++}`,
          kind: 'lightning',
          x: comp.x,
          y: comp.y,
          z: 60,
          targetX: e.x,
          targetY: e.y,
          color: '#fff08a',
          radius: 16,
          life: 0.38,
          maxLife: 0.38
        });
        dealDamageToEnemy(state, e, ultDmg * 1.15, 'electric', 'stun');
      }
    } else if (species.element === 'earth') {
      state.camp.shield = Math.min(state.camp.maxHp * 0.5, state.camp.shield + 28);
      for (const e of state.enemies) {
        const d = Math.hypot(e.x - comp.x, e.y - comp.y);
        if (d <= 260) {
          dealDamageToEnemy(state, e, ultDmg * 1.1, 'earth', 'stun');
          if (d > 1) {
            e.x += ((e.x - comp.x) / d) * 55;
            e.y += ((e.y - comp.y) / d) * 55;
          }
        }
      }
    }
  }
  return true;
}

function applyPickupObstacleAvoidance(
  state: GameState,
  comp: CompanionInstance,
  moveX: number,
  moveY: number,
  ignorePonds: boolean
): Vec2 {
  let steerX = moveX;
  let steerY = moveY;
  const clearance = 18;

  const avoidCircle = (oxPos: number, oyPos: number, oRadius: number): void => {
    const ox = oxPos - comp.x;
    const oy = oyPos - comp.y;
    const oDist = Math.hypot(ox, oy);
    const avoidDist = comp.radius + oRadius + clearance;
    if (oDist >= avoidDist || oDist <= 1e-3) return;
    if (ox * moveX + oy * moveY <= 0) return;

    const weight = Math.min(1, (avoidDist - oDist) / clearance);
    const cross = moveX * oy - moveY * ox;
    const perpX = cross >= 0 ? moveY : -moveY;
    const perpY = cross >= 0 ? -moveX : moveX;
    steerX += perpX * weight * 1.4;
    steerY += perpY * weight * 1.4;
  };

  for (const s of state.camp.structures) {
    if (!s.solid) continue;
    avoidCircle(s.x, s.y, s.radius);
  }
  for (const obs of state.map.obstacles) {
    if (ignorePonds && obs.kind === 'pond') continue;
    avoidCircle(obs.x, obs.y, obs.radius);
  }

  return { x: steerX, y: steerY };
}

function assignCompanionPickupTargets(
  state: GameState,
  anchor: Vec2,
  combatTargets: (EnemyInstance | null)[]
): (Pickup | null)[] {
  const activeCount = state.companions.length;
  const pickupTargets: (Pickup | null)[] = new Array(activeCount).fill(null);

  interface Pair {
    compIdx: number;
    pickupIdx: number;
    dist: number;
  }
  const pairs: Pair[] = [];

  for (let i = 0; i < activeCount; i++) {
    const comp = state.companions[i];
    if (comp.fainted || combatTargets[i] !== null) continue;
    for (let j = 0; j < state.map.pickups.length; j++) {
      const p = state.map.pickups[j];
      if (p.collected) continue;
      const dAnchor = Math.hypot(p.x - anchor.x, p.y - anchor.y);
      const dComp = Math.hypot(p.x - comp.x, p.y - comp.y);
      if (dAnchor <= COMPANION_PICKUP_ANCHOR_RADIUS || dComp <= COMPANION_PICKUP_SELF_RADIUS) {
        pairs.push({ compIdx: i, pickupIdx: j, dist: dComp });
      }
    }
  }

  pairs.sort((a, b) => a.dist - b.dist);
  const usedPickups = new Set<number>();
  for (const pair of pairs) {
    if (pickupTargets[pair.compIdx] !== null || usedPickups.has(pair.pickupIdx)) continue;
    pickupTargets[pair.compIdx] = state.map.pickups[pair.pickupIdx];
    usedPickups.add(pair.pickupIdx);
  }

  return pickupTargets;
}

function updateCompanions(state: GameState, dt: number): void {
  const activeCount = state.companions.length;
  const anchor: Vec2 = state.rallyPoint ?? { x: state.player.x, y: state.player.y };

  // First pass: evaluate combat targets for all non-fainted companions
  const combatTargets: (EnemyInstance | null)[] = new Array(activeCount).fill(null);
  if (state.phase === 'NIGHT' && state.enemies.length > 0) {
    const engageRadius = state.rallyPoint ? 340 : 410;
    for (let i = 0; i < activeCount; i++) {
      const comp = state.companions[i];
      if (comp.fainted) continue;
      let bestScore = Infinity;
      let bestTarget: EnemyInstance | null = null;
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const dAnchor = Math.hypot(e.x - anchor.x, e.y - anchor.y);
        if (dAnchor > engageRadius) continue;
        const mult = getElementMultiplier(comp.element, e.element);
        const typeBias = mult > 1.1 ? 0.72 : mult < 0.9 ? 1.25 : 1.0;
        const dCamp = Math.hypot(e.x, e.y);
        const campUrgency = dCamp < 240 ? 0.78 : 1.0;
        const score = dAnchor * typeBias * campUrgency;
        if (score < bestScore) {
          bestScore = score;
          bestTarget = e;
        }
      }
      combatTargets[i] = bestTarget;
    }
  }

  // Greedy nearest-pair assignment of nearby uncollected pickups to idle companions
  const pickupTargets = assignCompanionPickupTargets(state, anchor, combatTargets);

  for (let i = 0; i < activeCount; i++) {
    const comp = state.companions[i];
    const species = getSpeciesById(comp.speciesId);
    const stats = computeCompanionStats(species, comp.level);
    const buffs = getCompanionBuffMultipliers(state, comp.element);

    if (comp.hitFlash > 0) comp.hitFlash = Math.max(0, comp.hitFlash - dt);
    if (comp.attackAnim > 0) comp.attackAnim = Math.max(0, comp.attackAnim - dt);
    if (comp.attackCooldown > 0) comp.attackCooldown = Math.max(0, comp.attackCooldown - dt);

    if (comp.fainted) {
      // Trainer standing near fainted companion revives it (faster with Hearth upgrade)
      if (Math.hypot(state.player.x - comp.x, state.player.y - comp.y) < 64) {
        const reviveRate = 1 + state.camp.upgrades.hearth * 0.25;
        comp.reviveTimer += dt * reviveRate;
        if (comp.reviveTimer >= 1.8) {
          comp.fainted = false;
          comp.reviveTimer = 0;
          comp.hp = Math.round(comp.maxHp * 0.55);
          addFloatingText(state, 'REVIVED!', comp.x, comp.y, comp.height + 16, '#9effa8', 1.1, 1.0);
        }
      } else {
        comp.reviveTimer = Math.max(0, comp.reviveTimer - dt * 0.4);
      }
      continue;
    }

    // Slot offset around anchor so companions form a readable ring
    const slotAngle = (i / Math.max(1, activeCount)) * Math.PI * 2 + 0.6;
    const slotDist = state.rallyPoint ? 44 : 58;
    const homeX = anchor.x + Math.cos(slotAngle) * slotDist;
    const homeY = anchor.y + Math.sin(slotAngle) * slotDist;

    const target = combatTargets[i];
    const pickupTarget = pickupTargets[i];

    comp.targetId = target ? target.id : null;
    let moveX = 0;
    let moveY = 0;
    const moveSpeed = stats.moveSpeed * buffs.spdMult;

    if (target) {
      const dx = target.x - comp.x;
      const dy = target.y - comp.y;
      const dist = Math.hypot(dx, dy);
      const isRanged = species.range > 140;

      if (dist <= stats.range + target.radius) {
        if (comp.attackCooldown <= 0) {
          executeCompanionAttack(state, comp, target);
        }
        if (isRanged && dist < 95 && dist > 1) {
          moveX = -dx / dist * 0.75;
          moveY = -dy / dist * 0.75;
        }
      } else if (dist > 1) {
        moveX = dx / dist;
        moveY = dy / dist;
      }
    } else if (pickupTarget) {
      const dx = pickupTarget.x - comp.x;
      const dy = pickupTarget.y - comp.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1) {
        const steered = applyPickupObstacleAvoidance(
          state,
          comp,
          dx / dist,
          dy / dist,
          species.hoverZ > 0
        );
        moveX = steered.x;
        moveY = steered.y;
      }
    } else {
      const dx = homeX - comp.x;
      const dy = homeY - comp.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 14) {
        const pull = Math.min(1, dist / 60);
        moveX = (dx / dist) * pull;
        moveY = (dy / dist) * pull;
      }
    }

    // Soft separation between companions
    for (let j = 0; j < activeCount; j++) {
      if (i === j || state.companions[j].fainted) continue;
      const other = state.companions[j];
      const sdx = comp.x - other.x;
      const sdy = comp.y - other.y;
      const sDist = Math.hypot(sdx, sdy);
      const minSep = comp.radius + other.radius + 8;
      if (sDist < minSep && sDist > 1e-3) {
        const push = (minSep - sDist) / minSep;
        moveX += (sdx / sDist) * push * 1.4;
        moveY += (sdy / sDist) * push * 1.4;
      }
    }

    const mLen = Math.hypot(moveX, moveY);
    if (mLen > 0.05) {
      const norm = mLen > 1 ? 1 / mLen : 1;
      comp.vx = moveX * norm * moveSpeed;
      comp.vy = moveY * norm * moveSpeed;
      comp.x += comp.vx * dt;
      comp.y += comp.vy * dt;
      comp.facing = Math.atan2(comp.vy, comp.vx);
      comp.walkPhase += dt * 11;
    } else {
      comp.vx = 0;
      comp.vy = 0;
    }

    comp.z =
      species.hoverZ > 0
        ? species.hoverZ + Math.sin(state.time * 5 + i) * 4
        : Math.abs(Math.sin(comp.walkPhase)) * (mLen > 0.15 ? 5 : 0);

    resolveCircleCollisions(state, comp, comp.radius, species.hoverZ > 0);
  }
}

function updateEnemies(state: GameState, dt: number): void {
  const enemies = state.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.hp <= 0) continue;

    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
    if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);
    if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);
    if (e.stunTimer > 0) e.stunTimer = Math.max(0, e.stunTimer - dt);

    if (e.burnTimer > 0) {
      const prevSec = Math.floor(e.burnTimer * 2);
      e.burnTimer = Math.max(0, e.burnTimer - dt);
      const nextSec = Math.floor(e.burnTimer * 2);
      if (nextSec !== prevSec) {
        dealDamageToEnemy(state, e, e.burnDps * 0.5, 'fire');
      }
    }

    if (e.hp <= 0 || e.stunTimer > 0) continue;

    const slowMult = e.slowTimer > 0 ? 0.58 : 1.0;

    // Select target: brute focuses camp; others engage nearby player/companions else camp
    let targetKind: 'camp' | 'player' | 'companion' = 'camp';
    let targetX = state.camp.x;
    let targetY = state.camp.y;
    let targetRadius = state.camp.radius;
    let targetComp: CompanionInstance | null = null;

    if (e.archetype !== 'brute') {
      const dPlayer = Math.hypot(state.player.x - e.x, state.player.y - e.y);
      let bestDist = e.archetype === 'boss' ? 320 : 240;
      if (dPlayer < bestDist && state.player.hp > 0) {
        bestDist = dPlayer;
        targetKind = 'player';
        targetX = state.player.x;
        targetY = state.player.y;
        targetRadius = state.player.radius;
      }
      for (const comp of state.companions) {
        if (comp.fainted) continue;
        const dc = Math.hypot(comp.x - e.x, comp.y - e.y);
        if (dc < bestDist) {
          bestDist = dc;
          targetKind = 'companion';
          targetX = comp.x;
          targetY = comp.y;
          targetRadius = comp.radius;
          targetComp = comp;
        }
      }
    }

    const dx = targetX - e.x;
    const dy = targetY - e.y;
    const dist = Math.hypot(dx, dy);

    // Special charger telegraph & lunge
    if (e.archetype === 'charger') {
      e.stateTimer -= dt;
      if (e.chargeDir) {
        e.x += e.chargeDir.x * e.speed * 2.9 * slowMult * dt;
        e.y += e.chargeDir.y * e.speed * 2.9 * slowMult * dt;
        e.walkPhase += dt * 16;
        if (e.stateTimer <= 0) {
          e.chargeDir = null;
          e.stateTimer = 2.6;
        }
      } else if (dist > 90 && dist < 300 && e.stateTimer <= 0) {
        e.chargeDir = { x: dx / dist, y: dy / dist };
        e.stateTimer = 0.55;
      }
    }

    if (!e.chargeDir) {
      if (dist <= e.attackRange + targetRadius) {
        // Attack!
        if (e.attackCooldown <= 0) {
          e.attackCooldown = ENEMY_ARCHETYPES[e.archetype].attackCooldown;
          if (e.archetype === 'spitter') {
            const angle = Math.atan2(dy, dx);
            state.projectiles.push({
              id: `proj-${state.nextEntityId++}`,
              owner: 'enemy',
              element: e.element,
              x: e.x,
              y: e.y,
              z: 18,
              vx: Math.cos(angle) * 265,
              vy: Math.sin(angle) * 265,
              vz: 0,
              gravity: 0,
              radius: 7,
              damage: e.damage,
              pierce: 0,
              hitIds: [],
              life: 1.25,
              maxLife: 1.25,
              splashRadius: 0,
              color: ELEMENT_INFO[e.element].color
            });
          } else if (targetKind === 'player') {
            applyDamageToPlayer(state, e.damage);
          } else if (targetKind === 'companion' && targetComp) {
            applyDamageToCompanion(state, targetComp, e.damage, e.element);
          } else {
            const applied = damageCamp(state.camp, e.damage);
            addShake(state, 4, 0.14);
            addFloatingText(
              state,
              applied > 0 ? `-${Math.round(applied)} CAMP` : 'SHIELD!',
              state.camp.x + (Math.random() - 0.5) * 26,
              state.camp.y,
              52,
              applied > 0 ? '#ff9966' : '#80d8ff',
              1.05,
              0.75
            );
            // Palisade melee thorns reflect damage back to attacker
            if (state.camp.upgrades.palisade > 0) {
              dealDamageToEnemy(state, e, state.camp.upgrades.palisade * 6, 'earth');
            }
          }
        }
      } else {
        // Move using direct vector when targeting player/comp, flow field when marching to camp
        let dirX = 0;
        let dirY = 0;
        if (targetKind === 'camp') {
          const flow = sampleFlowField(state.map.navGrid, e.x, e.y);
          dirX = flow.x;
          dirY = flow.y;
        } else if (dist > 1) {
          dirX = dx / dist;
          dirY = dy / dist;
        }

        // Soft separation from neighboring enemies
        for (let j = 0; j < enemies.length; j++) {
          if (i === j) continue;
          const other = enemies[j];
          if (other.hp <= 0) continue;
          const sdx = e.x - other.x;
          const sdy = e.y - other.y;
          const minSep = e.radius + other.radius + 4;
          if (Math.abs(sdx) > minSep || Math.abs(sdy) > minSep) continue;
          const sDist = Math.hypot(sdx, sdy);
          if (sDist < minSep && sDist > 1e-3) {
            const push = (minSep - sDist) / minSep;
            dirX += (sdx / sDist) * push * 0.9;
            dirY += (sdy / sDist) * push * 0.9;
          }
        }

        const len = Math.hypot(dirX, dirY);
        if (len > 0.01) {
          e.vx = (dirX / len) * e.speed * slowMult;
          e.vy = (dirY / len) * e.speed * slowMult;
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          e.facing = Math.atan2(e.vy, e.vx);
          e.walkPhase += dt * (e.isBoss ? 6 : 10);
          e.z = Math.abs(Math.sin(e.walkPhase)) * 4;
        }
      }
    }

    resolveCircleCollisions(state, e, e.radius, false);
  }

  // Sweep defeated enemies and grant burst charge + essence
  const burstMult = 1 + state.camp.upgrades.totem * 0.15;
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];
    if (e.hp <= 0) {
      const def = ENEMY_ARCHETYPES[e.archetype];
      state.burstCharge = Math.min(state.burstMax, state.burstCharge + def.burstReward * burstMult);
      state.resources.essence += def.essenceReward;
      state.stats.enemiesDefeated += 1;
      state.wave.killedCount += 1;
      state.effects.push({
        id: `fx-${state.nextEntityId++}`,
        kind: 'ring',
        x: e.x,
        y: e.y,
        z: 6,
        color: ELEMENT_INFO[e.element].light,
        radius: e.radius * 2.2,
        life: 0.25,
        maxLife: 0.25
      });
      state.enemies.splice(i, 1);
    }
  }
}

function updateWatchtowers(state: GameState, dt: number): void {
  const towerLv = state.camp.upgrades.watchtower;
  if (towerLv <= 0 || state.enemies.length === 0) return;

  const stats = getWatchtowerStats(towerLv);
  const towers = state.camp.structures.filter((s) => s.kind === 'watchtower');

  for (let i = 0; i < towers.length; i++) {
    const prevCd = state.camp.turretCooldowns[i] ?? 0;
    const cd = Math.max(0, prevCd - dt);
    state.camp.turretCooldowns[i] = cd;
    if (cd > 0) continue;

    const tower = towers[i];
    // Pick enemy within range that is closest to the camp core
    let best: EnemyInstance | null = null;
    let bestCampDist = Infinity;
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - tower.x, e.y - tower.y) > stats.range) continue;
      const dCamp = Math.hypot(e.x, e.y);
      if (dCamp < bestCampDist) {
        bestCampDist = dCamp;
        best = e;
      }
    }
    if (!best) continue;

    state.camp.turretCooldowns[i] = stats.cooldown;
    const angle = Math.atan2(best.y - tower.y, best.x - tower.x);
    state.projectiles.push({
      id: `proj-${state.nextEntityId++}`,
      owner: 'camp',
      element: 'neutral',
      x: tower.x,
      y: tower.y,
      z: tower.height - 6,
      vx: Math.cos(angle) * 520,
      vy: Math.sin(angle) * 520,
      vz: 0,
      gravity: 0,
      radius: stats.splashRadius > 0 ? 9 : 7,
      damage: stats.damage,
      pierce: 0,
      hitIds: [],
      life: 0.9,
      maxLife: 0.9,
      splashRadius: stats.splashRadius,
      color: '#ffcf6e'
    });
    state.effects.push({
      id: `fx-${state.nextEntityId++}`,
      kind: 'ring',
      x: tower.x,
      y: tower.y,
      z: tower.height - 6,
      color: '#ffe08a',
      radius: 20,
      life: 0.16,
      maxLife: 0.16
    });
  }
}

function updateProjectiles(state: GameState, dt: number): void {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.gravity > 0) {
      p.vz -= p.gravity * dt;
    }

    // Arcing projectile hits ground
    const landed = p.gravity > 0 && p.z <= 0;
    if (landed || p.life <= 0) {
      if (p.splashRadius > 0 && (p.owner === 'companion' || p.owner === 'camp')) {
        state.effects.push({
          id: `fx-${state.nextEntityId++}`,
          kind: 'ring',
          x: p.x,
          y: p.y,
          z: 0,
          color: p.color,
          radius: p.splashRadius,
          life: 0.3,
          maxLife: 0.3
        });
        for (const e of state.enemies) {
          if (e.hp <= 0) continue;
          if (Math.hypot(e.x - p.x, e.y - p.y) <= p.splashRadius + e.radius) {
            dealDamageToEnemy(state, e, p.damage, p.element, p.statusEffect);
          }
        }
        if (p.statusEffect === 'slow') {
          state.zones.push({
            id: `zone-${state.nextEntityId++}`,
            kind: 'chill',
            owner: 'companion',
            element: 'water',
            x: p.x,
            y: p.y,
            radius: p.splashRadius * 0.9,
            tickTimer: 0.35,
            life: 2.6,
            maxLife: 2.6,
            power: Math.max(3, Math.round(p.damage * 0.2))
          });
        }
      }
      state.projectiles.splice(i, 1);
      continue;
    }

    // Solid obstacle check (projectiles fly over ponds)
    let hitWall = false;
    for (const obs of state.map.obstacles) {
      if (obs.kind === 'pond') continue;
      if (p.gravity > 0 && p.z > 28) continue;
      if (Math.hypot(p.x - obs.x, p.y - obs.y) < obs.radius + p.radius * 0.5) {
        hitWall = true;
        break;
      }
    }
    if (hitWall) {
      state.projectiles.splice(i, 1);
      continue;
    }

    if (p.owner === 'companion' || p.owner === 'camp') {
      let consumed = false;
      for (const e of state.enemies) {
        if (e.hp <= 0 || p.hitIds.includes(e.id)) continue;
        if (Math.hypot(e.x - p.x, e.y - p.y) <= e.radius + p.radius) {
          p.hitIds.push(e.id);
          if (p.splashRadius > 0) {
            state.effects.push({
              id: `fx-${state.nextEntityId++}`,
              kind: 'ring',
              x: p.x,
              y: p.y,
              z: 4,
              color: p.color,
              radius: p.splashRadius,
              life: 0.26,
              maxLife: 0.26
            });
            for (const other of state.enemies) {
              if (other.hp <= 0) continue;
              if (Math.hypot(other.x - p.x, other.y - p.y) <= p.splashRadius + other.radius) {
                dealDamageToEnemy(state, other, p.damage, p.element, p.statusEffect);
              }
            }
            consumed = true;
            break;
          } else {
            dealDamageToEnemy(state, e, p.damage, p.element, p.statusEffect);
            if (p.pierce > 0) {
              p.pierce -= 1;
            } else {
              consumed = true;
              break;
            }
          }
        }
      }
      if (consumed) state.projectiles.splice(i, 1);
    } else {
      // Enemy projectile hits player, companion, or camp
      if (Math.hypot(p.x - state.player.x, p.y - state.player.y) <= state.player.radius + p.radius) {
        applyDamageToPlayer(state, p.damage);
        state.projectiles.splice(i, 1);
        continue;
      }
      let hitAlly = false;
      for (const comp of state.companions) {
        if (comp.fainted) continue;
        if (Math.hypot(p.x - comp.x, p.y - comp.y) <= comp.radius + p.radius) {
          applyDamageToCompanion(state, comp, p.damage, p.element);
          hitAlly = true;
          break;
        }
      }
      if (hitAlly) {
        state.projectiles.splice(i, 1);
        continue;
      }
      if (Math.hypot(p.x - state.camp.x, p.y - state.camp.y) <= state.camp.radius + p.radius) {
        damageCamp(state.camp, p.damage);
        addFloatingText(state, `-${Math.round(p.damage)} CAMP`, state.camp.x, state.camp.y, 50, '#ff9966', 0.95, 0.7);
        state.projectiles.splice(i, 1);
      }
    }
  }
}

function updateZones(state: GameState, dt: number): void {
  for (let i = state.zones.length - 1; i >= 0; i--) {
    const z = state.zones[i];
    z.life -= dt;
    if (z.life <= 0) {
      state.zones.splice(i, 1);
      continue;
    }
    z.tickTimer -= dt;
    if (z.tickTimer > 0) continue;
    z.tickTimer = 0.5;

    if (z.kind === 'heal') {
      if (Math.hypot(state.player.x - z.x, state.player.y - z.y) <= z.radius + state.player.radius) {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + z.power);
      }
      for (const comp of state.companions) {
        if (comp.fainted) continue;
        if (Math.hypot(comp.x - z.x, comp.y - z.y) <= z.radius + comp.radius) {
          comp.hp = Math.min(comp.maxHp, comp.hp + z.power);
        }
      }
    } else if (z.owner === 'companion') {
      const status = z.kind === 'burn' ? 'burn' : z.kind === 'chill' || z.kind === 'thorn' ? 'slow' : 'stun';
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - z.x, e.y - z.y) <= z.radius + e.radius) {
          dealDamageToEnemy(state, e, z.power, z.element, status);
        }
      }
    }
  }
}

function collectPickup(state: GameState, p: Pickup): void {
  p.collected = true;
  let ringColor = '#fff08a';
  if (p.kind === 'timber') {
    state.resources.timber += 15;
    ringColor = '#f2c17d';
    addFloatingText(state, '+15 TIMBER', p.x, p.y, 36, ringColor, 1.1, 1.05);
  } else if (p.kind === 'berry') {
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + 25);
    for (const c of state.companions) {
      if (c.fainted) continue;
      c.hp = Math.min(c.maxHp, c.hp + Math.round(c.maxHp * 0.3));
    }
    ringColor = '#8ff0a4';
    addFloatingText(state, '+25 HP', p.x, p.y, 36, ringColor, 1.1, 1.0);
  } else if (p.kind === 'charge') {
    state.burstCharge = Math.min(state.burstMax, state.burstCharge + 25);
    state.resources.essence += 10;
    ringColor = '#fff08a';
    addFloatingText(state, '+25% BURST · +10 ESS', p.x, p.y, 36, ringColor, 1.08, 1.1);
  }
  state.effects.push({
    id: `fx-${state.nextEntityId++}`,
    kind: 'ring',
    x: p.x,
    y: p.y,
    z: 6,
    color: ringColor,
    radius: 38,
    life: 0.28,
    maxLife: 0.28
  });
}

function updatePickups(state: GameState, dt: number): void {
  for (const p of state.map.pickups) {
    if (p.collected) continue;
    p.bobPhase += dt * 3;
    if (
      Math.hypot(state.player.x - p.x, state.player.y - p.y) <=
      state.player.radius + p.radius + PICKUP_COLLECT_PADDING
    ) {
      collectPickup(state, p);
      continue;
    }
    for (const comp of state.companions) {
      if (comp.fainted) continue;
      if (
        Math.hypot(comp.x - p.x, comp.y - p.y) <=
        comp.radius + p.radius + PICKUP_COLLECT_PADDING
      ) {
        collectPickup(state, p);
        break;
      }
    }
  }
}

function updateDayInteractables(state: GameState, dt: number): void {
  // Campfire healing aura during Day (scales with Hearth upgrade)
  const hearthLv = state.camp.upgrades.hearth;
  const auraRadius = 165 + hearthLv * 22;
  const distCamp = Math.hypot(state.player.x, state.player.y);
  if (distCamp <= auraRadius) {
    const healRate = 8 + hearthLv * 3.5;
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + healRate * dt);
    for (const c of state.companions) {
      if (c.fainted) {
        c.fainted = false;
        c.hp = Math.round(c.maxHp * 0.6);
      } else {
        c.hp = Math.min(c.maxHp, c.hp + healRate * 1.4 * dt);
      }
    }
  }

  // Elemental Shrines
  for (const shrine of state.map.shrines) {
    if (shrine.captured) continue;
    const inside =
      Math.hypot(state.player.x - shrine.x, state.player.y - shrine.y) <= shrine.radius + 26;
    if (inside) {
      shrine.progress = Math.min(1, shrine.progress + dt / 1.5);
      if (shrine.progress >= 1) {
        shrine.captured = true;
        state.resources.essence += 20;
        const elName = ELEMENT_INFO[shrine.element].name;
        state.wave.activeBuffs.push({
          element: shrine.element,
          damageMult: 1.25,
          speedMult: 1.1,
          label: `${elName} Shrine`
        });
        state.effects.push({
          id: `fx-${state.nextEntityId++}`,
          kind: 'ring',
          x: shrine.x,
          y: shrine.y,
          z: 0,
          color: ELEMENT_INFO[shrine.element].light,
          radius: 120,
          life: 0.55,
          maxLife: 0.55
        });
        addFloatingText(
          state,
          `${elName} Shrine! +20 ESS`,
          shrine.x,
          shrine.y,
          60,
          ELEMENT_INFO[shrine.element].light,
          1.25,
          1.45
        );
      }
    } else if (shrine.progress > 0) {
      shrine.progress = Math.max(0, shrine.progress - dt * 0.25);
    }
  }
}

function enterDusk(state: GameState): void {
  state.phase = 'DUSK';
  state.phaseTimer = DUSK_DURATION;
  state.phaseDuration = DUSK_DURATION;
  if (state.camp.upgrades.palisade > 0) {
    state.camp.shield = Math.max(state.camp.shield, state.camp.upgrades.palisade * 35);
  }
  for (const p of state.map.portals) {
    p.active = true;
  }
  const waveRng = mulberry32(hashSeed(state.runSeed, state.day * 4099 + 91));
  state.wave = generateNightWave(state.day, state.map, waveRng, state.wave.activeBuffs);
}

function enterNight(state: GameState): void {
  state.phase = 'NIGHT';
  state.phaseTimer = 0;
  state.phaseDuration = 0;
}

function enterDawn(state: GameState): void {
  state.stats.nightsSurvived += 1;
  state.phase = 'DAWN';
  state.phaseTimer = DAWN_DURATION;
  state.phaseDuration = DAWN_DURATION;
  state.projectiles = [];
  state.zones = [];
  state.rallyPoint = null;

  const bonusTimber = 15;
  const bonusEssence = 10 + state.day * 5;
  state.resources.timber += bonusTimber;
  state.resources.essence += bonusEssence;

  state.player.hp = Math.min(state.player.maxHp, state.player.hp + Math.round(state.player.maxHp * 0.25));
  for (const c of state.companions) {
    c.fainted = false;
    c.reviveTimer = 0;
    c.hp = c.maxHp;
  }
  addFloatingText(
    state,
    `NIGHT ${state.day} SURVIVED! +${bonusTimber}T +${bonusEssence}E`,
    state.player.x,
    state.player.y,
    70,
    '#ffe066',
    1.32,
    1.8
  );
}

function beginNextMorning(state: GameState): void {
  state.day += 1;
  applyDawnCampRecovery(state.camp);
  state.map = generateDynamicMap(state.runSeed, state.day, state.map.biome);
  state.wave.activeBuffs = [];

  // Return trainer and companions safely inside the persistent Main Camp
  state.player.x = 0;
  state.player.y = 95;
  state.player.vx = 0;
  state.player.vy = 0;
  state.rallyPoint = null;

  const count = state.companions.length;
  for (let i = 0; i < count; i++) {
    const c = state.companions[i];
    const angle = (i / Math.max(1, count)) * Math.PI * 2 + 0.4;
    c.x = Math.cos(angle) * 68;
    c.y = 95 + Math.sin(angle) * 52;
    c.fainted = false;
    c.hp = c.maxHp;
  }

  const draftRng = mulberry32(hashSeed(state.runSeed, state.day * 997 + 3));
  state.draftCards = generateMorningDraft(state, draftRng);
  state.phase = 'MORNING_DRAFT';
  state.phaseTimer = 0;
  state.phaseDuration = 0;
}

export function stepSimulation(state: GameState, input: InputState, dt: number): void {
  state.time += dt;

  if (state.shakeTimer > 0) {
    state.shakeTimer = Math.max(0, state.shakeTimer - dt);
    if (state.shakeTimer === 0) state.shakeIntensity = 0;
  }

  // Decay visual FX and floating texts in all non-paused frames
  for (let i = state.effects.length - 1; i >= 0; i--) {
    state.effects[i].life -= dt;
    if (state.effects[i].life <= 0) state.effects.splice(i, 1);
  }
  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const ft = state.floatingTexts[i];
    ft.life -= dt;
    ft.z += dt * 32;
    if (ft.life <= 0) state.floatingTexts.splice(i, 1);
  }

  if (
    state.phase === 'TITLE' ||
    state.phase === 'MORNING_DRAFT' ||
    state.phase === 'GAME_OVER'
  ) {
    return;
  }

  // Player timers
  if (state.player.invulnTimer > 0) state.player.invulnTimer = Math.max(0, state.player.invulnTimer - dt);
  if (state.player.hitFlash > 0) state.player.hitFlash = Math.max(0, state.player.hitFlash - dt);

  // Player movement
  const mMag = Math.hypot(input.moveX, input.moveY);
  if (mMag > 0.01) {
    const scale = mMag > 1 ? 1 / mMag : 1;
    state.player.vx = input.moveX * scale * state.player.speed;
    state.player.vy = input.moveY * scale * state.player.speed;
    state.player.x += state.player.vx * dt;
    state.player.y += state.player.vy * dt;
    state.player.facing = Math.atan2(state.player.vy, state.player.vx);
    state.player.walkPhase += dt * 11;
    state.player.z = Math.abs(Math.sin(state.player.walkPhase)) * 4.5;
  } else {
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.z = 0;
  }
  resolveCircleCollisions(state, state.player, state.player.radius, false);

  // Trainer commands
  if (input.rallyWorldPos) {
    const rp = { x: input.rallyWorldPos.x, y: input.rallyWorldPos.y };
    const maxR = state.map.worldRadius - 42;
    const d = Math.hypot(rp.x, rp.y);
    if (d > maxR && d > 1e-4) {
      rp.x = (rp.x / d) * maxR;
      rp.y = (rp.y / d) * maxR;
    }
    state.rallyPoint = rp;
    state.effects.push({
      id: `fx-${state.nextEntityId++}`,
      kind: 'ring',
      x: rp.x,
      y: rp.y,
      z: 0,
      color: '#ffd166',
      radius: 52,
      life: 0.35,
      maxLife: 0.35
    });
  }

  if (input.recallPressed && state.rallyPoint !== null) {
    state.rallyPoint = null;
    state.effects.push({
      id: `fx-${state.nextEntityId++}`,
      kind: 'ring',
      x: state.player.x,
      y: state.player.y,
      z: 0,
      color: '#80d8ff',
      radius: 68,
      life: 0.35,
      maxLife: 0.35
    });
  }

  if (input.burstPressed) {
    triggerSynergyBurst(state);
  }

  if (input.startNightPressed && state.phase === 'DAY') {
    state.burstCharge = Math.min(state.burstMax, state.burstCharge + 15);
    addFloatingText(state, '+15% BURST', state.player.x, state.player.y, 60, '#fff08a', 1.1, 1.0);
    enterDusk(state);
  }

  // Phase updates
  if (state.phase === 'DAY') {
    updateDayInteractables(state, dt);
    updateCompanions(state, dt);
    updatePickups(state, dt);
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      enterDusk(state);
    }
  } else if (state.phase === 'DUSK') {
    updateCompanions(state, dt);
    updatePickups(state, dt);
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      enterNight(state);
    }
  } else if (state.phase === 'NIGHT') {
    // Spawn enemies from queue
    if (state.wave.spawnQueue.length > 0) {
      state.wave.spawnTimer += dt;
      while (
        state.wave.spawnQueue.length > 0 &&
        state.wave.spawnTimer >= state.wave.spawnQueue[0].delay
      ) {
        const entry = state.wave.spawnQueue.shift()!;
        state.wave.spawnTimer -= entry.delay;
        const portal =
          state.map.portals[entry.portalIndex % Math.max(1, state.map.portals.length)];
        const jitterRng = mulberry32(hashSeed(state.runSeed, state.wave.spawnedCount * 313 + state.day));
        const sx = portal.x + randRange(jitterRng, -26, 26);
        const sy = portal.y + randRange(jitterRng, -26, 26);
        state.enemies.push(
          createEnemyInstance(
            `en-${state.nextEntityId++}`,
            entry.archetype,
            entry.element,
            state.day,
            sx,
            sy
          )
        );
        state.wave.spawnedCount += 1;
      }
    }

    // Hearth Night sanctuary heal aura
    const hearthLv = state.camp.upgrades.hearth;
    if (hearthLv > 0) {
      const auraR = 165 + hearthLv * 22;
      const heal = 2.5 * hearthLv * dt;
      if (Math.hypot(state.player.x, state.player.y) <= auraR && state.player.hp > 0) {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
      }
      for (const c of state.companions) {
        if (!c.fainted && Math.hypot(c.x, c.y) <= auraR) {
          c.hp = Math.min(c.maxHp, c.hp + heal);
        }
      }
    }

    updateWatchtowers(state, dt);
    updateCompanions(state, dt);
    updatePickups(state, dt);
    updateEnemies(state, dt);
    updateProjectiles(state, dt);
    updateZones(state, dt);

    // Check lose conditions
    if (state.player.hp <= 0) {
      state.phase = 'GAME_OVER';
      state.gameOverReason = 'player';
      return;
    }
    if (state.camp.hp <= 0) {
      state.phase = 'GAME_OVER';
      state.gameOverReason = 'camp';
      return;
    }

    // Check victory condition for this night
    if (state.wave.spawnQueue.length === 0 && state.enemies.length === 0) {
      enterDawn(state);
    }
  } else if (state.phase === 'DAWN') {
    updateCompanions(state, dt);
    updatePickups(state, dt);
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      beginNextMorning(state);
    }
  }
}
