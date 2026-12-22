import {
  defineAchievement,
  defineAffix,
  defineBiome,
  defineBoss,
  defineBossSpecial,
  defineCampUpgrade,
  defineDayEvent,
  defineElement,
  defineEnemy,
  defineMetaPerk,
  definePickup,
  defineRelic,
  defineSpecies,
  defineStatus,
  defineSynergy,
  defineTrainer,
  getAllRelics,
  getAllSynergies,
  getCoreElements,
  getElementMeta
} from './registry';
import { getAlivePlayers, grantBurstToPlayers, healAllAlivePlayers } from '../engine/coop';
import { acquireEffect, acquireFloatingText, acquireProjectile } from '../engine/pool';
import type { AbilitySpec, CampStructure, GameState, Modifier, StatId } from '../engine/types';

function pushText(
  state: GameState,
  text: string,
  x: number,
  y: number,
  z: number,
  color: string,
  scale = 1,
  life = 1.0
): void {
  state.floatingTexts.push(
    acquireFloatingText({
      id: `ft-${state.nextEntityId++}`,
      text,
      x,
      y,
      z,
      color,
      scale,
      life,
      maxLife: life,
      priority: 'high'
    })
  );
}

function evalGlobalStat(base: number, stat: StatId, mods: readonly Modifier[]): number {
  let add = 0;
  let mult = 1;
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    if (m.stat !== stat || m.filter) continue;
    if (m.add !== undefined) add += m.add;
    if (m.mult !== undefined) mult *= m.mult;
  }
  return (base + add) * mult;
}

function countActiveSynergies(state: GameState): number {
  let active = 0;
  const syns = getAllSynergies();
  for (let i = 0; i < syns.length; i++) {
    const syn = syns[i];
    let count = 0;
    for (let j = 0; j < state.companions.length; j++) {
      const c = state.companions[j];
      if (syn.match.element && c.element !== syn.match.element) continue;
      if (syn.match.role && c.role !== syn.match.role) continue;
      count += 1;
    }
    if (count >= syn.threshold) active += 1;
  }
  return active;
}

export const DEFAULT_MAX_CAMP_UPGRADE_LEVEL = 5;

const PALISADE_SLOTS: readonly CampStructure[] = [
  { id: 'camp-palisade-nw', kind: 'palisade', x: -176, y: -116, radius: 24, height: 48, solid: false },
  { id: 'camp-palisade-ne', kind: 'palisade', x: 176, y: -116, radius: 24, height: 48, solid: false },
  { id: 'camp-palisade-sw', kind: 'palisade', x: -176, y: 122, radius: 24, height: 48, solid: false },
  { id: 'camp-palisade-se', kind: 'palisade', x: 176, y: 122, radius: 24, height: 48, solid: false }
];

const WATCHTOWER_SLOTS: readonly CampStructure[] = [
  { id: 'camp-tower-1', kind: 'watchtower', x: 116, y: 78, radius: 18, height: 92, solid: false },
  { id: 'camp-tower-2', kind: 'watchtower', x: -116, y: 78, radius: 18, height: 92, solid: false },
  { id: 'camp-tower-3', kind: 'watchtower', x: 56, y: -138, radius: 18, height: 92, solid: false }
];

const TOTEM_STRUCTURE: CampStructure = {
  id: 'camp-totem',
  kind: 'totem',
  x: -66,
  y: -124,
  radius: 14,
  height: 78,
  solid: false
};

function watchtowerCount(level: number): number {
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  if (level >= 1) return 1;
  return 0;
}

function watchtowerPreviewStats(level: number) {
  const lv = Math.max(0, Math.min(DEFAULT_MAX_CAMP_UPGRADE_LEVEL, level));
  return {
    count: watchtowerCount(lv),
    damage: 16 + lv * 7,
    splashRadius: lv >= 4 ? 42 : 0
  };
}

const FIRE_BURST: AbilitySpec = {
  effects: [
    {
      type: 'nova',
      origin: 'caster',
      radius: 230,
      damageMult: 2.6,
      status: { id: 'burn', potencyMult: 0.28 },
      vfxKind: 'burst',
      vfxRadius: [245, 280, 315],
      vfxLife: 0.65
    },
    {
      type: 'zone',
      origin: 'caster',
      zone: {
        kind: 'burn',
        radius: 175,
        duration: 4.0,
        initialTick: 0.25,
        tickInterval: 0.5,
        powerMult: 2.6 * 0.32,
        status: { id: 'burn', potencyMult: 0.28 }
      }
    }
  ]
};

const WATER_BURST: AbilitySpec = {
  effects: [
    {
      type: 'nova',
      origin: 'caster',
      radius: 250,
      damageMult: 2.6 * 0.9,
      knockback: 65,
      status: { id: 'slow' },
      vfxKind: 'burst',
      vfxRadius: [245, 280, 315],
      vfxLife: 0.65
    },
    {
      type: 'zone',
      origin: 'caster',
      zone: {
        kind: 'chill',
        radius: 195,
        duration: 4.5,
        initialTick: 0.25,
        tickInterval: 0.5,
        powerMult: 2.6 * 0.24,
        status: { id: 'slow' }
      }
    }
  ]
};

const GRASS_BURST: AbilitySpec = {
  effects: [
    {
      type: 'heal',
      playerFlat: 28,
      allyPct: 0.35
    },
    {
      type: 'nova',
      origin: 'caster',
      radius: 0,
      damageMult: 0,
      vfxKind: 'burst',
      vfxRadius: [245, 280, 315],
      vfxLife: 0.65
    },
    {
      type: 'zone',
      origin: 'caster',
      zone: {
        kind: 'thorn',
        radius: 185,
        duration: 4.5,
        initialTick: 0.25,
        tickInterval: 0.5,
        powerMult: 2.6 * 0.3,
        status: { id: 'slow' }
      }
    }
  ]
};

const ELECTRIC_BURST: AbilitySpec = {
  effects: [
    {
      type: 'nova',
      origin: 'caster',
      radius: 0,
      damageMult: 0,
      vfxKind: 'burst',
      vfxRadius: [245, 280, 315],
      vfxLife: 0.65
    },
    {
      type: 'chain',
      mode: 'fan_nearest',
      bounces: [6, 7, 8],
      damageMult: 2.6 * 0.95,
      allTargetsStatus: { id: 'stun' },
      startZ: 60,
      vfxLife: 0.38,
      vfxColor: '#fff08a',
      vfxRadius: 16
    }
  ]
};

const EARTH_BURST: AbilitySpec = {
  effects: [
    {
      type: 'shield',
      campFlat: 28,
      maxPctOfCampMaxHp: 0.5
    },
    {
      type: 'nova',
      origin: 'caster',
      radius: 260,
      damageMult: 2.6 * 1.1,
      knockback: 55,
      status: { id: 'stun' },
      vfxKind: 'burst',
      vfxRadius: [245, 280, 315],
      vfxLife: 0.65
    }
  ]
};

export function registerDefaultContent(): void {
  // ---- Elements ----
  defineElement({
    id: 'fire',
    name: 'Fire',
    glyph: 'F',
    color: '#ef6c3f',
    light: '#ffb07c',
    dark: '#8f2e17',
    isCore: true,
    emitsLight: true,
    matchups: { grass: 1.5, water: 0.65, earth: 0.65 }
  });
  defineElement({
    id: 'water',
    name: 'Water',
    glyph: 'W',
    color: '#3f9be8',
    light: '#8fd2ff',
    dark: '#184b82',
    isCore: true,
    matchups: { fire: 1.5, earth: 1.5, grass: 0.65, electric: 0.65 }
  });
  defineElement({
    id: 'grass',
    name: 'Grass',
    glyph: 'G',
    color: '#57b85f',
    light: '#9ee899',
    dark: '#255c2b',
    isCore: true,
    matchups: { water: 1.5, earth: 1.5, fire: 0.65 }
  });
  defineElement({
    id: 'electric',
    name: 'Electric',
    glyph: 'E',
    color: '#f2c938',
    light: '#fff08a',
    dark: '#8c690b',
    isCore: true,
    emitsLight: true,
    matchups: { water: 1.5, earth: 0.65, grass: 0.65 }
  });
  defineElement({
    id: 'earth',
    name: 'Earth',
    glyph: 'R',
    color: '#c48f5a',
    light: '#e8c499',
    dark: '#694420',
    isCore: true,
    matchups: { fire: 1.5, electric: 1.5, water: 0.65, grass: 0.65 }
  });
  defineElement({
    id: 'neutral',
    name: 'Neutral',
    glyph: 'N',
    color: '#9aa4b5',
    light: '#d0d7e3',
    dark: '#4c5463',
    isCore: false,
    matchups: {}
  });

  // ---- Statuses ----
  defineStatus({
    id: 'burn',
    name: 'Burn',
    color: '#ff9944',
    defaultDuration: 3.0,
    stackRule: 'max_potency_refresh',
    tickInterval: 0.5,
    dotElement: 'fire',
    eyeColor: '#ff9944'
  });
  defineStatus({
    id: 'slow',
    name: 'Slow',
    color: '#6faed6',
    defaultDuration: 2.4,
    stackRule: 'refresh',
    moveSpeedMult: 0.58,
    tintColor: '#6faed6',
    tintPriority: 10
  });
  defineStatus({
    id: 'stun',
    name: 'Stun',
    color: '#ffe985',
    defaultDuration: 0.7,
    bossDurationMult: 0.3,
    stackRule: 'refresh',
    preventsAction: true,
    tintColor: '#ffe985',
    tintPriority: 20
  });

  // ---- Companion Species ----
  defineSpecies({
    id: 'emberkit',
    element: 'fire',
    role: 'ranged',
    attackStyle: 'fireball',
    forms: ['Emberkit', 'Flarelynx', 'Solarion'],
    burstName: 'Solar Nova',
    summary: 'Fires burning embers that ignite enemies on hit.',
    baseHp: 95,
    baseDamage: 18,
    baseCooldown: 0.78,
    range: 250,
    moveSpeed: 175,
    radius: 14,
    baseHeight: 30,
    hoverZ: 0,
    tags: ['fire', 'ranged', 'burn'],
    attack: {
      effects: [
        {
          type: 'projectile',
          count: [1, 2, 3],
          spread: 0.2,
          speed: 440,
          radius: [9.5, 11, 12.5],
          damageMult: [1, 0.78, 0.78],
          pierce: [0, 0, 1],
          life: 0.85,
          splashRadius: [0, 42, 42],
          status: { id: 'burn', potencyMult: 0.28 },
          spawnZ: 18
        }
      ]
    },
    burst: FIRE_BURST,
    altStage3: {
      formName: 'Pyroclast',
      burstName: 'Magma Barrage',
      summary: 'Launches heavy volcanic mortars with massive burn splash.',
      damageMult: 1.18,
      cooldownMult: 1.12,
      rangeBonus: 30,
      attack: {
        effects: [
          {
            type: 'lob',
            flightTime: 0.52,
            spawnZ: 20,
            radius: 14,
            damageMult: 1.25,
            splashRadius: 118,
            status: { id: 'burn', potencyMult: 0.35 },
            onLandZone: {
              kind: 'burn',
              radiusMult: 0.85,
              duration: 2.8,
              initialTick: 0.35,
              tickInterval: 0.5,
              powerMult: 0.28,
              status: { id: 'burn', potencyMult: 0.28 },
              elementOverride: 'fire'
            }
          }
        ]
      },
      burst: FIRE_BURST
    }
  });

  defineSpecies({
    id: 'pebblefin',
    element: 'water',
    role: 'striker',
    attackStyle: 'hydro_wave',
    forms: ['Pebblefin', 'Tideclaw', 'Leviadon'],
    burstName: 'Tidal Surge',
    summary: 'Launches piercing water arcs that push and slow foes.',
    baseHp: 120,
    baseDamage: 16,
    baseCooldown: 0.72,
    range: 190,
    moveSpeed: 182,
    radius: 15,
    baseHeight: 28,
    hoverZ: 0,
    tags: ['water', 'striker', 'slow'],
    attack: {
      effects: [
        {
          type: 'projectile',
          count: [1, 1, 2],
          spread: 0.16,
          speed: 390,
          radius: [13, 15, 17],
          damageMult: 1,
          pierce: [3, 4, 5],
          life: 0.68,
          status: { id: 'slow' },
          spawnZ: 14
        }
      ]
    },
    burst: WATER_BURST,
    altStage3: {
      formName: 'Maelstrom',
      burstName: 'Abyssal Vortex',
      summary: 'Releases crushing whirlpool novas that chill and push packs back.',
      hpMult: 1.15,
      damageMult: 1.08,
      attack: {
        effects: [
          {
            type: 'nova',
            origin: 'target',
            radius: 112,
            damageMult: 1.05,
            knockback: 22,
            status: { id: 'slow' },
            vfxKind: 'ring'
          },
          {
            type: 'zone',
            origin: 'target',
            zone: {
              kind: 'chill',
              radius: 95,
              duration: 2.2,
              initialTick: 0.35,
              tickInterval: 0.5,
              powerMult: 0.25,
              status: { id: 'slow' },
              elementOverride: 'water'
            }
          }
        ]
      },
      burst: WATER_BURST
    }
  });

  defineSpecies({
    id: 'sproutling',
    element: 'grass',
    role: 'support',
    attackStyle: 'vine_bloom',
    forms: ['Sproutling', 'Thornback', 'Verdantaur'],
    burstName: 'Wild Grove',
    summary: 'Whips foes with vines and drops healing blooms.',
    baseHp: 115,
    baseDamage: 13,
    baseCooldown: 0.95,
    range: 205,
    moveSpeed: 165,
    radius: 14,
    baseHeight: 32,
    hoverZ: 0,
    tags: ['grass', 'support', 'heal'],
    attack: {
      effects: [
        {
          type: 'strike',
          damageMult: 1,
          status: { id: 'slow' },
          vfxKind: 'slash',
          vfxRadius: [44, 52, 60],
          vfxLife: 0.24
        },
        {
          type: 'zone',
          origin: 'caster',
          zone: {
            kind: 'heal',
            radius: [76, 90, 104],
            duration: 2.8,
            initialTick: 0.4,
            tickInterval: 0.5,
            powerFlat: [5, 7, 9],
            uniquePerSource: true
          }
        }
      ]
    },
    burst: GRASS_BURST,
    altStage3: {
      formName: 'Sylvanox',
      burstName: 'Briar Sanctuary',
      summary: 'Calls thorn novas around enemies while restoring ally HP.',
      damageMult: 1.2,
      hpMult: 1.1,
      attack: {
        effects: [
          {
            type: 'nova',
            origin: 'target',
            radius: 108,
            damageMult: 1.1,
            status: { id: 'slow' },
            vfxKind: 'ring'
          },
          {
            type: 'heal',
            playerFlat: 6,
            allyPct: 0.04
          }
        ]
      },
      burst: GRASS_BURST
    }
  });

  defineSpecies({
    id: 'sparkip',
    element: 'electric',
    role: 'striker',
    attackStyle: 'chain_lightning',
    forms: ['Sparkip', 'Voltfox', 'Raijinn'],
    burstName: 'Thunderstorm',
    summary: 'Fast bolt striker whose lightning chains between enemies.',
    baseHp: 88,
    baseDamage: 11,
    baseCooldown: 0.76,
    range: 235,
    moveSpeed: 215,
    radius: 13,
    baseHeight: 29,
    hoverZ: 0,
    tags: ['electric', 'striker', 'stun'],
    attack: {
      effects: [
        {
          type: 'chain',
          mode: 'hop',
          bounces: [2, 3, 4],
          jumpRadius: 185,
          falloff: 0.72,
          firstTargetStatus: { id: 'stun' },
          vfxLife: 0.2,
          vfxRadius: 10
        }
      ]
    },
    burst: ELECTRIC_BURST,
    altStage3: {
      formName: 'Arcstriker',
      burstName: 'Rail Tempest',
      summary: 'Fires a fan of 3 piercing lightning bolts that stun targets.',
      damageMult: 1.22,
      rangeBonus: 40,
      attack: {
        effects: [
          {
            type: 'projectile',
            count: 3,
            spread: 0.22,
            speed: 560,
            radius: 10,
            damageMult: 0.85,
            pierce: 2,
            life: 0.72,
            status: { id: 'stun' },
            spawnZ: 16
          }
        ]
      },
      burst: ELECTRIC_BURST
    }
  });

  defineSpecies({
    id: 'cragpup',
    element: 'earth',
    role: 'tank',
    attackStyle: 'quake_slam',
    forms: ['Cragpup', 'Bouldermane', 'Terragolem'],
    burstName: 'Earthshatter',
    summary: 'Sturdy bruiser that slams the ground with shockwaves.',
    baseHp: 185,
    baseDamage: 20,
    baseCooldown: 1.05,
    range: 86,
    moveSpeed: 148,
    radius: 17,
    baseHeight: 34,
    hoverZ: 0,
    tags: ['earth', 'tank', 'melee'],
    attack: {
      effects: [
        {
          type: 'nova',
          origin: 'caster',
          radius: [112, 132, 152],
          damageMult: 1,
          knockback: 18,
          status: { id: 'stun', minStage: 2 },
          vfxKind: 'ring',
          vfxLife: 0.35
        }
      ]
    },
    burst: EARTH_BURST,
    altStage3: {
      formName: 'Monolith',
      burstName: 'Aegis Quake',
      summary: 'Every slam fortifies Main Camp shield while stunning enemies.',
      hpMult: 1.25,
      attack: {
        effects: [
          {
            type: 'nova',
            origin: 'caster',
            radius: 165,
            damageMult: 0.95,
            knockback: 26,
            status: { id: 'stun' },
            vfxKind: 'ring',
            vfxLife: 0.38
          },
          {
            type: 'shield',
            campFlat: 8,
            maxPctOfCampMaxHp: 0.55
          }
        ]
      },
      burst: EARTH_BURST
    }
  });

  defineSpecies({
    id: 'cinderwing',
    element: 'fire',
    role: 'aoe',
    attackStyle: 'feather_burst',
    forms: ['Cinderwing', 'Pyrohawk', 'Phoenixis'],
    burstName: 'Inferno Dive',
    summary: 'Hovering firebird raining splash flames over packs.',
    baseHp: 90,
    baseDamage: 16,
    baseCooldown: 0.9,
    range: 265,
    moveSpeed: 200,
    radius: 13,
    baseHeight: 26,
    hoverZ: 22,
    tags: ['fire', 'aoe', 'flying', 'burn'],
    attack: {
      effects: [
        {
          type: 'lob',
          flightTime: 0.52,
          spawnZ: 20,
          vzAdjust: -20,
          radius: [11.5, 13, 14.5],
          splashRadius: [84, 100, 116],
          status: { id: 'burn', potencyMult: 0.28 }
        }
      ]
    },
    burst: FIRE_BURST,
    altStage3: {
      formName: 'Sunflare',
      burstName: 'Solar Storm',
      summary: 'Sweeps the sky with 4 rapid piercing flame feathers.',
      damageMult: 1.15,
      cooldownMult: 0.85,
      attack: {
        effects: [
          {
            type: 'projectile',
            count: 4,
            spread: 0.22,
            speed: 480,
            radius: 10,
            damageMult: 0.55,
            pierce: 1,
            life: 0.78,
            status: { id: 'burn', potencyMult: 0.28 },
            spawnZ: 24
          }
        ]
      },
      burst: FIRE_BURST
    }
  });

  defineSpecies({
    id: 'dewdrop',
    element: 'water',
    role: 'aoe',
    attackStyle: 'cryo_lob',
    forms: ['Dewdrop', 'Frostshell', 'Glaciarch'],
    burstName: 'Blizzard Ring',
    summary: 'Lobs chilling globes that leave slowing frost zones.',
    baseHp: 112,
    baseDamage: 15,
    baseCooldown: 1.08,
    range: 260,
    moveSpeed: 158,
    radius: 14,
    baseHeight: 27,
    hoverZ: 0,
    tags: ['water', 'aoe', 'slow'],
    attack: {
      effects: [
        {
          type: 'lob',
          flightTime: 0.58,
          spawnZ: 18,
          radius: [11.5, 13, 14.5],
          splashRadius: [76, 90, 104],
          status: { id: 'slow' },
          onLandZone: {
            kind: 'chill',
            radiusMult: 0.9,
            duration: 2.6,
            initialTick: 0.35,
            tickInterval: 0.5,
            powerMult: 0.2,
            powerMin: 3,
            status: { id: 'slow' },
            elementOverride: 'water'
          }
        }
      ]
    },
    burst: WATER_BURST,
    altStage3: {
      formName: 'Permafrost',
      burstName: 'Glacial Nova',
      summary: 'Deep-freezes enemies around the target with crisp chill blasts.',
      damageMult: 1.2,
      hpMult: 1.12,
      attack: {
        effects: [
          {
            type: 'nova',
            origin: 'target',
            radius: 132,
            damageMult: 1.05,
            status: { id: 'slow' },
            vfxKind: 'ring',
            vfxLife: 0.36
          },
          {
            type: 'applyStatus',
            origin: 'target',
            radius: 132,
            status: { id: 'stun', duration: 0.45 }
          }
        ]
      },
      burst: WATER_BURST
    }
  });

  defineSpecies({
    id: 'mossmite',
    element: 'grass',
    role: 'tank',
    attackStyle: 'root_cleave',
    forms: ['Mossmite', 'Brambletusk', 'Elderoot'],
    burstName: 'Root Prison',
    summary: 'Thick sentinel whose cleaves snare packs in thorns.',
    baseHp: 170,
    baseDamage: 17,
    baseCooldown: 0.98,
    range: 92,
    moveSpeed: 142,
    radius: 16,
    baseHeight: 33,
    hoverZ: 0,
    tags: ['grass', 'tank', 'melee'],
    attack: {
      effects: [
        {
          type: 'nova',
          origin: 'caster',
          radius: [114, 132, 150],
          damageMult: 1,
          status: { id: 'slow' },
          vfxKind: 'ring',
          vfxLife: 0.34
        },
        {
          type: 'zone',
          origin: 'caster',
          zone: {
            kind: 'thorn',
            radius: [97, 112, 128],
            duration: 2.2,
            initialTick: 0.35,
            tickInterval: 0.5,
            powerMult: 0.32,
            powerMin: 4,
            status: { id: 'slow' },
            elementOverride: 'grass'
          }
        }
      ]
    },
    burst: GRASS_BURST,
    altStage3: {
      formName: 'Grovewarden',
      burstName: 'Verdant Bastion',
      summary: 'Cleaves foes while blooming a healing grove around itself.',
      hpMult: 1.2,
      attack: {
        effects: [
          {
            type: 'nova',
            origin: 'caster',
            radius: 155,
            damageMult: 0.95,
            status: { id: 'slow' },
            vfxKind: 'ring',
            vfxLife: 0.34
          },
          {
            type: 'zone',
            origin: 'caster',
            zone: {
              kind: 'heal',
              radius: 112,
              duration: 2.8,
              initialTick: 0.4,
              tickInterval: 0.5,
              powerFlat: 9,
              uniquePerSource: true
            }
          }
        ]
      },
      burst: GRASS_BURST
    }
  });

  // ---- Enemies & Bosses ----
  defineEnemy({
    id: 'swarmer',
    archetype: 'swarmer',
    name: 'Mite',
    baseHp: 34,
    speed: 108,
    damage: 8,
    radius: 12,
    height: 22,
    attackRange: 26,
    attackCooldown: 1.0,
    attackWindup: 0.22,
    burstReward: 4,
    essenceReward: 4,
    cost: 1.0,
    minNight: 1,
    weight: 38,
    tags: ['swarm', 'melee'],
    targetPriority: 'nearest_ally_or_camp',
    aggroRadius: 240,
    attackMode: 'melee',
    visual: { shape: 'wedge' }
  });

  defineEnemy({
    id: 'skirmisher',
    archetype: 'skirmisher',
    name: 'Stalker',
    baseHp: 62,
    speed: 96,
    damage: 13,
    radius: 15,
    height: 32,
    attackRange: 30,
    attackCooldown: 1.15,
    attackWindup: 0.25,
    burstReward: 6,
    essenceReward: 6,
    cost: 1.7,
    minNight: 1,
    weight: 22,
    tags: ['melee'],
    targetPriority: 'nearest_ally_or_camp',
    aggroRadius: 240,
    attackMode: 'melee',
    visual: { shape: 'horned' }
  });

  defineEnemy({
    id: 'spitter',
    archetype: 'spitter',
    name: 'Spitter',
    baseHp: 52,
    speed: 82,
    damage: 12,
    radius: 15,
    height: 30,
    attackRange: 225,
    attackCooldown: 2.0,
    attackWindup: 0.25,
    burstReward: 7,
    essenceReward: 7,
    cost: 2.1,
    minNight: 2,
    weight: 16,
    tags: ['ranged'],
    targetPriority: 'nearest_ally_or_camp',
    aggroRadius: 240,
    attackMode: 'projectile',
    attackStatus: { id: 'slow', duration: 1.5 },
    projectileSpeed: 265,
    projectileRadius: 7,
    projectileLife: 1.25,
    visual: { shape: 'sac' }
  });

  defineEnemy({
    id: 'charger',
    archetype: 'charger',
    name: 'Rammer',
    baseHp: 90,
    speed: 90,
    damage: 19,
    radius: 18,
    height: 34,
    attackRange: 34,
    attackCooldown: 1.35,
    attackWindup: 0.25,
    burstReward: 9,
    essenceReward: 9,
    cost: 2.6,
    minNight: 2,
    weight: 14,
    tags: ['charger', 'melee'],
    targetPriority: 'nearest_ally_or_camp',
    aggroRadius: 240,
    attackMode: 'melee',
    lunge: {
      minDist: 90,
      maxDist: 300,
      windup: 0.35,
      duration: 0.52,
      speedMult: 2.9,
      cooldown: 2.6,
      damageMult: 1.25,
      knockback: 36
    },
    visual: { shape: 'horned' }
  });

  defineEnemy({
    id: 'brute',
    archetype: 'brute',
    name: 'Siege Brute',
    baseHp: 175,
    speed: 62,
    damage: 24,
    radius: 24,
    height: 50,
    attackRange: 44,
    attackCooldown: 1.65,
    attackWindup: 0.35,
    aoeSlamRadius: 68,
    burstReward: 12,
    essenceReward: 14,
    cost: 4.2,
    minNight: 3,
    weight: 10,
    tags: ['heavy', 'siege'],
    targetPriority: 'camp_only',
    aggroRadius: 0,
    attackMode: 'melee',
    visual: { shape: 'brute' }
  });

  defineBoss({
    id: 'boss',
    archetype: 'boss',
    name: 'Alpha Warden',
    baseHp: 560,
    speed: 68,
    damage: 32,
    radius: 34,
    height: 76,
    attackRange: 62,
    attackCooldown: 1.5,
    attackWindup: 0.42,
    aoeSlamRadius: 115,
    burstReward: 30,
    essenceReward: 45,
    cost: 18,
    minNight: 3,
    bossCadence: 3,
    specialKind: 'nova_slam',
    specialCooldown: 5.5,
    phase2Threshold: 0.5,
    weight: 10,
    tags: ['boss', 'heavy'],
    targetPriority: 'nearest_ally_or_camp',
    aggroRadius: 320,
    attackMode: 'melee',
    attackStatus: { id: 'burn', duration: 2.0, potencyFlat: 4 },
    visual: { shape: 'brute', crown: true }
  });

  defineBoss({
    id: 'broodmother',
    archetype: 'broodmother',
    name: 'Hive Broodmother',
    baseHp: 520,
    speed: 60,
    damage: 26,
    radius: 36,
    height: 68,
    attackRange: 210,
    attackCooldown: 1.75,
    attackWindup: 0.38,
    burstReward: 34,
    essenceReward: 50,
    cost: 18,
    minNight: 3,
    bossCadence: 3,
    specialKind: 'summon_pack',
    specialCooldown: 6.5,
    phase2Threshold: 0.5,
    weight: 10,
    tags: ['boss', 'summoner'],
    targetPriority: 'nearest_ally_or_camp',
    aggroRadius: 340,
    attackMode: 'projectile',
    projectileSpeed: 280,
    projectileRadius: 10,
    projectileLife: 1.4,
    visual: { shape: 'sac', crown: true }
  });

  defineBoss({
    id: 'storm_colossus',
    archetype: 'storm_colossus',
    name: 'Storm Colossus',
    baseHp: 610,
    speed: 72,
    damage: 30,
    radius: 35,
    height: 78,
    attackRange: 66,
    attackCooldown: 1.45,
    attackWindup: 0.4,
    aoeSlamRadius: 96,
    burstReward: 38,
    essenceReward: 55,
    cost: 20,
    minNight: 3,
    bossCadence: 3,
    specialKind: 'elemental_barrage',
    specialCooldown: 5.0,
    phase2Threshold: 0.5,
    weight: 10,
    tags: ['boss', 'ranged'],
    targetPriority: 'nearest_ally_or_camp',
    aggroRadius: 360,
    attackMode: 'melee',
    visual: { shape: 'horned', crown: true }
  });

  defineBoss({
    id: 'apex_overlord',
    archetype: 'apex_overlord',
    name: 'Apex Overlord',
    baseHp: 980,
    speed: 74,
    damage: 38,
    radius: 38,
    height: 86,
    attackRange: 72,
    attackCooldown: 1.35,
    attackWindup: 0.4,
    aoeSlamRadius: 130,
    burstReward: 50,
    essenceReward: 90,
    cost: 30,
    minNight: 10,
    bossCadence: 10,
    isFinalBoss: true,
    specialKind: 'elemental_barrage',
    specialCooldown: 4.5,
    phase2Threshold: 0.5,
    weight: 10,
    tags: ['boss', 'final', 'heavy'],
    targetPriority: 'nearest_ally_or_camp',
    aggroRadius: 420,
    attackMode: 'melee',
    attackStatus: { id: 'burn', duration: 2.0, potencyFlat: 4 },
    visual: { shape: 'brute', crown: true }
  });

  // ---- Biomes ----
  defineBiome({
    id: 'woodland',
    name: 'Whispering Woodland',
    obstacleWeights: [
      { kind: 'tree', weight: 62 },
      { kind: 'rock', weight: 20 },
      { kind: 'pond', weight: 12 },
      { kind: 'pillar', weight: 6 }
    ],
    preferredElements: ['grass', 'earth', 'water'],
    clusterCount: 15,
    clusterSpread: 95,
    palette: {
      base: '#3f5f3a',
      outer: '#233520',
      road: '#8a6f4d',
      patchLight: 'rgba(105, 146, 82, 0.34)',
      patchDark: 'rgba(34, 58, 30, 0.3)',
      treeTop: '#588a48',
      treeMid: '#3f6c36',
      treeDark: '#264422',
      rockTop: '#8e9699',
      rockSide: '#5b6367',
      pond: '#387ea8',
      pondRim: '#627d58'
    }
  });

  defineBiome({
    id: 'ashen',
    name: 'Ashen Badlands',
    obstacleWeights: [
      { kind: 'rock', weight: 52 },
      { kind: 'pillar', weight: 22 },
      { kind: 'tree', weight: 16 },
      { kind: 'ruin_wall', weight: 10 }
    ],
    preferredElements: ['fire', 'earth', 'electric'],
    clusterCount: 14,
    clusterSpread: 90,
    palette: {
      base: '#5a463d',
      outer: '#2e221d',
      road: '#856c5d',
      patchLight: 'rgba(128, 96, 78, 0.3)',
      patchDark: 'rgba(42, 30, 26, 0.35)',
      treeTop: '#6b4f3a',
      treeMid: '#4e3929',
      treeDark: '#302218',
      rockTop: '#7d726e',
      rockSide: '#4a413f',
      pond: '#486675',
      pondRim: '#6e5c52'
    }
  });

  defineBiome({
    id: 'fen',
    name: 'Misty Fen',
    obstacleWeights: [
      { kind: 'pond', weight: 32 },
      { kind: 'tree', weight: 46 },
      { kind: 'rock', weight: 14 },
      { kind: 'pillar', weight: 8 }
    ],
    preferredElements: ['water', 'grass', 'electric'],
    clusterCount: 14,
    clusterSpread: 105,
    palette: {
      base: '#3a544a',
      outer: '#1e2e28',
      road: '#73654d',
      patchLight: 'rgba(84, 122, 102, 0.3)',
      patchDark: 'rgba(26, 44, 38, 0.34)',
      treeTop: '#4c7864',
      treeMid: '#355849',
      treeDark: '#1f362d',
      rockTop: '#7f8c87',
      rockSide: '#4b5752',
      pond: '#2d6e70',
      pondRim: '#4a6b5e'
    }
  });

  defineBiome({
    id: 'highlands',
    name: 'Storm Highlands',
    obstacleWeights: [
      { kind: 'rock', weight: 40 },
      { kind: 'pillar', weight: 28 },
      { kind: 'tree', weight: 22 },
      { kind: 'pond', weight: 10 }
    ],
    preferredElements: ['electric', 'earth', 'water'],
    clusterCount: 13,
    clusterSpread: 95,
    palette: {
      base: '#4e5c45',
      outer: '#2a3324',
      road: '#918268',
      patchLight: 'rgba(118, 134, 96, 0.3)',
      patchDark: 'rgba(42, 52, 38, 0.32)',
      treeTop: '#5b7a50',
      treeMid: '#405a39',
      treeDark: '#263822',
      rockTop: '#969ca3',
      rockSide: '#5b6169',
      pond: '#417fa6',
      pondRim: '#6d7863'
    }
  });

  defineBiome({
    id: 'ruins',
    name: 'Sunken Ruins',
    obstacleWeights: [
      { kind: 'ruin_wall', weight: 34 },
      { kind: 'pillar', weight: 34 },
      { kind: 'rock', weight: 18 },
      { kind: 'pond', weight: 14 }
    ],
    preferredElements: ['earth', 'fire', 'grass'],
    clusterCount: 14,
    clusterSpread: 90,
    palette: {
      base: '#545547',
      outer: '#2c2d25',
      road: '#91826a',
      patchLight: 'rgba(128, 126, 102, 0.28)',
      patchDark: 'rgba(44, 45, 36, 0.32)',
      treeTop: '#66824e',
      treeMid: '#475c36',
      treeDark: '#2d3b22',
      rockTop: '#a39e8d',
      rockSide: '#666256',
      pond: '#3b738f',
      pondRim: '#787564'
    },
    unlockCost: 40
  });

  // ---- Camp Upgrades ----
  defineCampUpgrade({
    id: 'palisade',
    name: 'Palisade Walls',
    label: 'PALISADE',
    shortDesc: 'Fortifies camp with +60 Max HP, regenerating Night Shield, and melee thorns.',
    maxLevel: DEFAULT_MAX_CAMP_UPGRADE_LEVEL,
    costFormula: (lv) => {
      const safe = Math.max(0, lv);
      return { timber: 25 + safe * 20, essence: safe * 12 };
    },
    preview: (lv) => {
      const next = Math.min(DEFAULT_MAX_CAMP_UPGRADE_LEVEL, lv + 1);
      return {
        currentText: lv === 0 ? 'Unbuilt' : `Shield ${lv * 35} · Thorns ${lv * 6}`,
        nextText: `+60 Max HP · Shield ${next * 35} · Thorns ${next * 6}`
      };
    },
    modifiers: (lv) => (lv > 0 ? [{ source: 'camp:palisade', stat: 'campThorns', add: lv * 6 }] : []),
    structureSlots: PALISADE_SLOTS,
    structureCountForLevel: (lv) => (lv >= 1 ? PALISADE_SLOTS.length : 0),
    onPurchase: (camp, lv) => {
      camp.maxHp += 60;
      camp.hp = Math.min(camp.maxHp, camp.hp + 60);
      camp.shield = Math.max(camp.shield, lv * 35);
    },
    onDusk: (camp, lv) => {
      if (lv > 0) {
        camp.shield = Math.max(camp.shield, lv * 35);
      }
    }
  });

  defineCampUpgrade({
    id: 'watchtower',
    name: 'Watchtowers',
    label: 'WATCHTOWER',
    shortDesc: 'Builds auto-firing defensive towers (1 at Lv.1, 2 at Lv.3, 3 at Lv.5; splash at Lv.4+).',
    maxLevel: DEFAULT_MAX_CAMP_UPGRADE_LEVEL,
    costFormula: (lv) => {
      const safe = Math.max(0, lv);
      return { timber: 30 + safe * 22, essence: 15 + safe * 18 };
    },
    preview: (lv) => {
      const curr = watchtowerPreviewStats(lv);
      const next = Math.min(DEFAULT_MAX_CAMP_UPGRADE_LEVEL, lv + 1);
      const nxt = watchtowerPreviewStats(next);
      return {
        currentText:
          lv === 0 ? '0 towers' : `${curr.count} tower${curr.count > 1 ? 's' : ''} · ${curr.damage} DMG`,
        nextText: `${nxt.count} tower${nxt.count > 1 ? 's' : ''} · ${nxt.damage} DMG${nxt.splashRadius > 0 ? ' · Splash' : ''}`
      };
    },
    structureSlots: WATCHTOWER_SLOTS,
    structureCountForLevel: watchtowerCount,
    turretConfig: (lv) => {
      const clamped = Math.max(0, Math.min(DEFAULT_MAX_CAMP_UPGRADE_LEVEL, lv));
      return {
        damage: 16 + clamped * 7,
        range: 340 + clamped * 25,
        cooldown: Math.max(0.42, 1.15 - clamped * 0.14),
        splashRadius: clamped >= 4 ? 42 : 0,
        projectileSpeed: 520,
        projectileColor: '#ffcf6e',
        element: 'neutral'
      };
    }
  });

  defineCampUpgrade({
    id: 'hearth',
    name: 'Campfire Hearth',
    label: 'HEARTH',
    shortDesc: 'Expands Night light, Day/Night healing aura, revive speed, and Dawn recovery.',
    maxLevel: DEFAULT_MAX_CAMP_UPGRADE_LEVEL,
    costFormula: (lv) => {
      const safe = Math.max(0, lv);
      return { timber: 20 + safe * 18, essence: 10 + safe * 14 };
    },
    preview: (lv) => {
      const next = Math.min(DEFAULT_MAX_CAMP_UPGRADE_LEVEL, lv + 1);
      return {
        currentText:
          lv === 0 ? 'Day +8/s · Dawn +10%' : `Day +${8 + lv * 3.5}/s · Night +${(2.5 * lv).toFixed(1)}/s`,
        nextText: `Day +${8 + next * 3.5}/s · Night +${(2.5 * next).toFixed(1)}/s · Revive +${next * 25}%`
      };
    },
    modifiers: (lv) =>
      lv > 0
        ? [
            { source: 'camp:hearth', stat: 'dayHealRate', add: lv * 3.5 },
            { source: 'camp:hearth', stat: 'nightHealRate', add: lv * 2.5 },
            { source: 'camp:hearth', stat: 'reviveSpeed', add: lv * 0.25 },
            { source: 'camp:hearth', stat: 'dawnCampRecoveryPct', add: lv * 0.03 },
            { source: 'camp:hearth', stat: 'campfireLightRadius', add: lv * 48 }
          ]
        : []
  });

  defineCampUpgrade({
    id: 'totem',
    name: 'Synergy Totem',
    label: 'TOTEM',
    shortDesc: 'Permanently boosts squad DMG, attack speed, and Burst charge gain.',
    maxLevel: DEFAULT_MAX_CAMP_UPGRADE_LEVEL,
    costFormula: (lv) => {
      const safe = Math.max(0, lv);
      return { timber: 15 + safe * 15, essence: 20 + safe * 20 };
    },
    preview: (lv) => {
      const next = Math.min(DEFAULT_MAX_CAMP_UPGRADE_LEVEL, lv + 1);
      return {
        currentText:
          lv === 0 ? 'No bonus' : `+${lv * 12}% DMG · +${lv * 8}% SPD · +${lv * 15}% Burst`,
        nextText: `+${next * 12}% DMG · +${next * 8}% SPD · +${next * 15}% Burst`
      };
    },
    modifiers: (lv) =>
      lv > 0
        ? [
            { source: 'camp:totem', stat: 'damage', mult: 1 + lv * 0.12 },
            { source: 'camp:totem', stat: 'attackSpeed', mult: 1 + lv * 0.08 },
            { source: 'camp:totem', stat: 'moveSpeed', mult: 1 + lv * 0.08 },
            { source: 'camp:totem', stat: 'burstGain', mult: 1 + lv * 0.15 }
          ]
        : [],
    structureSlots: [TOTEM_STRUCTURE],
    structureCountForLevel: (lv) => (lv >= 1 ? 1 : 0)
  });

  // ---- Starter Relics (data-driven via modifiers & hooks) ----
  defineRelic({
    id: 'ember_charm',
    name: 'Ember Charm',
    description: 'Fire companions deal +15% damage.',
    rarity: 'common',
    modifiers: [
      { source: 'relic:ember_charm', stat: 'damage', mult: 1.15, filter: { element: 'fire' } }
    ]
  });

  defineRelic({
    id: 'swift_boots',
    name: 'Swift Boots',
    description: 'Companions gain +12% move speed and attack speed.',
    rarity: 'common',
    modifiers: [
      { source: 'relic:swift_boots', stat: 'moveSpeed', mult: 1.12 },
      { source: 'relic:swift_boots', stat: 'attackSpeed', mult: 1.12 }
    ]
  });

  defineRelic({
    id: 'harvest_sigil',
    name: 'Harvest Sigil',
    description: 'Gain +1 bonus Essence whenever an enemy is defeated.',
    rarity: 'rare',
    hooks: {
      onKill: (state) => {
        state.resources.essence += 1;
      }
    }
  });

  defineRelic({
    id: 'thorn_crown',
    name: 'Thorn Crown',
    description: 'Main Camp reflects +12 extra thorn damage to attackers.',
    rarity: 'rare',
    modifiers: [{ source: 'relic:thorn_crown', stat: 'campThorns', add: 12 }]
  });

  defineRelic({
    id: 'storm_capacitor',
    name: 'Storm Capacitor',
    description: '+25% Burst charge gain; triggering Burst grants +10 Essence.',
    rarity: 'rare',
    modifiers: [{ source: 'relic:storm_capacitor', stat: 'burstGain', mult: 1.25 }],
    hooks: {
      onBurst: (state) => {
        state.resources.essence += 10;
      }
    }
  });

  defineRelic({
    id: 'frost_lens',
    name: 'Frost Lens',
    description: 'Water companions deal +15% DMG; Ranged & AoE gain +30 range.',
    rarity: 'common',
    modifiers: [
      { source: 'relic:frost_lens', stat: 'damage', mult: 1.15, filter: { element: 'water' } },
      { source: 'relic:frost_lens', stat: 'range', add: 30, filter: { role: 'ranged' } },
      { source: 'relic:frost_lens', stat: 'range', add: 30, filter: { role: 'aoe' } }
    ]
  });

  defineRelic({
    id: 'verdant_heart',
    name: 'Verdant Heart',
    description: '+5 Day / +2 Night camp aura heal; reviving an ally heals Trainer +15 HP.',
    rarity: 'rare',
    modifiers: [
      { source: 'relic:verdant_heart', stat: 'dayHealRate', add: 5 },
      { source: 'relic:verdant_heart', stat: 'nightHealRate', add: 2 }
    ],
    hooks: {
      onRevive: (state) => {
        healAllAlivePlayers(state, 15);
      }
    }
  });

  defineRelic({
    id: 'wind_cloak',
    name: 'Wind Cloak',
    description: '-25% Dash cooldown; dashing grants +5 Burst charge.',
    rarity: 'common',
    modifiers: [{ source: 'relic:wind_cloak', stat: 'dashCooldown', mult: 0.75 }],
    hooks: {
      onDash: (state) => {
        grantBurstToPlayers(state, 5);
      }
    }
  });

  defineRelic({
    id: 'war_banner',
    name: 'War Banner',
    description: 'All companions deal +15% damage.',
    rarity: 'epic',
    unlockCost: 35,
    modifiers: [{ source: 'relic:war_banner', stat: 'damage', mult: 1.15 }]
  });

  defineRelic({
    id: 'executioner_fang',
    name: 'Executioner Fang',
    description: 'Strikers deal +20% damage; defeating an enemy heals Trainer +1 HP.',
    rarity: 'rare',
    modifiers: [
      { source: 'relic:executioner_fang', stat: 'damage', mult: 1.2, filter: { role: 'striker' } }
    ],
    hooks: {
      onKill: (state) => {
        healAllAlivePlayers(state, 1);
      }
    }
  });

  defineRelic({
    id: 'timber_axe',
    name: 'Timber Axe',
    description: 'Collect +35% more Timber from pickups.',
    rarity: 'common',
    modifiers: [{ source: 'relic:timber_axe', stat: 'timberGain', mult: 1.35 }]
  });

  // ---- Elemental & Role Synergies ----
  defineSynergy({
    id: 'syn_fire_2',
    name: 'Blaze Bond',
    description: '2+ Fire: +20% Fire DMG',
    match: { element: 'fire' },
    threshold: 2,
    modifiers: [{ source: 'synergy:blaze_bond', stat: 'damage', mult: 1.2, filter: { element: 'fire' } }]
  });
  defineSynergy({
    id: 'syn_water_2',
    name: 'Tidal Flow',
    description: '2+ Water: +15% Water ATK/Move SPD',
    match: { element: 'water' },
    threshold: 2,
    modifiers: [
      { source: 'synergy:tidal_flow', stat: 'attackSpeed', mult: 1.15, filter: { element: 'water' } },
      { source: 'synergy:tidal_flow', stat: 'moveSpeed', mult: 1.15, filter: { element: 'water' } }
    ]
  });
  defineSynergy({
    id: 'syn_grass_2',
    name: 'Living Canopy',
    description: '2+ Grass: +4 Day / +2 Night Heal Aura',
    match: { element: 'grass' },
    threshold: 2,
    modifiers: [
      { source: 'synergy:living_canopy', stat: 'dayHealRate', add: 4 },
      { source: 'synergy:living_canopy', stat: 'nightHealRate', add: 2 }
    ]
  });
  defineSynergy({
    id: 'syn_electric_2',
    name: 'Overcharge',
    description: '2+ Electric: +20% Burst Gain',
    match: { element: 'electric' },
    threshold: 2,
    modifiers: [{ source: 'synergy:overcharge', stat: 'burstGain', mult: 1.2 }]
  });
  defineSynergy({
    id: 'syn_earth_2',
    name: 'Stone Bastion',
    description: '2+ Earth: -15% Camp DMG Taken',
    match: { element: 'earth' },
    threshold: 2,
    modifiers: [{ source: 'synergy:stone_bastion', stat: 'campDamageTaken', mult: 0.85 }]
  });
  defineSynergy({
    id: 'syn_tank_2',
    name: 'Iron Wall',
    description: '2+ Tanks: -15% Camp DMG Taken, +8 Thorns',
    match: { role: 'tank' },
    threshold: 2,
    modifiers: [
      { source: 'synergy:iron_wall', stat: 'campDamageTaken', mult: 0.85 },
      { source: 'synergy:iron_wall', stat: 'campThorns', add: 8 }
    ]
  });
  defineSynergy({
    id: 'syn_striker_2',
    name: 'Vanguard',
    description: '2+ Strikers: +15% Striker DMG',
    match: { role: 'striker' },
    threshold: 2,
    modifiers: [{ source: 'synergy:vanguard', stat: 'damage', mult: 1.15, filter: { role: 'striker' } }]
  });
  defineSynergy({
    id: 'syn_aoe_2',
    name: 'Bombardment',
    description: '2+ AoE: +35 AoE Range',
    match: { role: 'aoe' },
    threshold: 2,
    modifiers: [{ source: 'synergy:bombardment', stat: 'range', add: 35, filter: { role: 'aoe' } }]
  });

  // ---- Boss Specials ----
  defineBossSpecial('nova_slam', (_state, e) => {
    e.attackWindupTimer = 0.55;
    e.attackWindupDuration = 0.55;
    e.windupTargetKind = 'player';
    e.windupTargetId = 'player';
    e.windupOriginX = e.x;
    e.windupOriginY = e.y;
  });

  defineBossSpecial('summon_pack', (state, e, { enemyGrid, spawnEnemy }) => {
    const count = 2 + e.bossPhase;
    for (let s = 0; s < count; s++) {
      const a = (s / count) * Math.PI * 2;
      const minion = spawnEnemy(
        state,
        'swarmer',
        e.element,
        e.x + Math.cos(a) * 58,
        e.y + Math.sin(a) * 58
      );
      enemyGrid.insert(minion);
    }
    state.effects.push(
      acquireEffect({
        id: `fx-${state.nextEntityId++}`,
        kind: 'ring',
        x: e.x,
        y: e.y,
        z: 0,
        color: getElementMeta(e.element).light,
        radius: 85,
        life: 0.35,
        maxLife: 0.35
      })
    );
  });

  defineBossSpecial('elemental_barrage', (state, e) => {
    const count = 6 + e.bossPhase * 2;
    const color = getElementMeta(e.element).color;
    for (let b = 0; b < count; b++) {
      const a = (b / count) * Math.PI * 2 + state.time;
      state.projectiles.push(
        acquireProjectile({
          id: `proj-${state.nextEntityId++}`,
          owner: 'enemy',
          sourceId: e.id,
          element: e.element,
          x: e.x,
          y: e.y,
          z: 24,
          vx: Math.cos(a) * 240,
          vy: Math.sin(a) * 240,
          vz: 0,
          gravity: 0,
          radius: 8,
          damage: Math.round(e.damage * 0.72),
          pierce: 0,
          hitIds: [],
          life: 1.45,
          maxLife: 1.45,
          splashRadius: 0,
          color
        })
      );
    }
  });

  // ---- Elite Affixes (data + lifecycle hooks) ----
  defineAffix({
    id: 'shielded',
    name: 'Shielded',
    color: '#6ec8ff',
    description: 'Starts with an energy shield equal to 45% Max HP.',
    minNight: 2,
    weight: 24,
    shieldPctOfMaxHp: 0.45
  });
  defineAffix({
    id: 'hasted',
    name: 'Hasted',
    color: '#ffe066',
    description: 'Moves 35% faster and attacks 25% quicker.',
    minNight: 2,
    weight: 24,
    speedMult: 1.35,
    attackCooldownMult: 0.75
  });
  defineAffix({
    id: 'splitting',
    name: 'Splitting',
    color: '#9ee899',
    description: 'Splits into 2 mini Mites on defeat.',
    minNight: 3,
    weight: 18,
    onDeath: (state, e, { enemyGrid, spawnEnemy }) => {
      for (let s = 0; s < 2; s++) {
        const ox = s === 0 ? -22 : 22;
        const mini = spawnEnemy(state, 'swarmer', e.element, e.x + ox, e.y);
        mini.maxHp = Math.max(12, Math.round(mini.maxHp * 0.5));
        mini.hp = mini.maxHp;
        mini.radius = Math.max(9, mini.radius * 0.85);
        enemyGrid.insert(mini);
      }
    }
  });
  defineAffix({
    id: 'vampiric',
    name: 'Vampiric',
    color: '#ff6b8b',
    description: 'Heals for 30% of damage dealt.',
    minNight: 3,
    weight: 18,
    onDealDamage: (_state, e, dealt) => {
      if (dealt > 0) {
        e.hp = Math.min(e.maxHp, e.hp + Math.round(dealt * 0.3));
      }
    }
  });
  defineAffix({
    id: 'shifting',
    name: 'Shifting',
    color: '#d6a4f0',
    description: 'Cycles element every 4 seconds.',
    minNight: 4,
    weight: 16,
    onSpawn: (enemy) => {
      enemy.shiftTimer = 4.0;
    },
    onTick: (state, e, dt) => {
      e.shiftTimer -= dt;
      if (e.shiftTimer <= 0) {
        e.shiftTimer = 4.0;
        const cores = getCoreElements();
        if (cores.length > 0) {
          const idx = cores.indexOf(e.element);
          e.element = cores[(idx + 1) % cores.length];
          state.effects.push(
            acquireEffect({
              id: `fx-${state.nextEntityId++}`,
              kind: 'ring',
              x: e.x,
              y: e.y,
              z: 10,
              color: getElementMeta(e.element).light,
              radius: e.radius + 18,
              life: 0.3,
              maxLife: 0.3
            })
          );
        }
      }
    }
  });

  // ---- Day Events ----
  defineDayEvent({
    id: 'blessing_altar',
    title: 'Ancient Altar',
    description: 'Choose a blessing for the coming night.',
    weight: 25,
    radius: 30,
    options: [
      { id: 'wrath', label: 'Altar of Wrath', desc: 'Squad deals +20% DMG tonight.' },
      { id: 'aegis', label: 'Altar of Aegis', desc: '+45 Camp Shield and +35 Trainer HP.' }
    ],
    onResolveOption: (state, ev, optionId) => {
      if (optionId === 'wrath') {
        state.wave.activeBuffs.push({
          damageMult: 1.2,
          speedMult: 1.0,
          label: 'Altar of Wrath',
          modifiers: [{ source: 'event:wrath', stat: 'damage', mult: 1.2 }]
        });
        pushText(state, '+20% SQUAD DMG!', ev.x, ev.y, 58, '#ff9c6e', 1.2, 1.3);
      } else if (optionId === 'aegis') {
        state.camp.shield = Math.min(state.camp.maxHp * 0.6, state.camp.shield + 45);
        healAllAlivePlayers(state, 35);
        pushText(state, '+45 SHIELD · +35 HP', ev.x, ev.y, 58, '#8fd2ff', 1.2, 1.3);
      }
    }
  });

  defineDayEvent({
    id: 'merchant',
    title: 'Wandering Peddler',
    description: 'A hooded trader offers wares before nightfall.',
    weight: 25,
    radius: 30,
    options: [
      {
        id: 'buy_relic',
        label: 'Buy Mystery Relic',
        desc: 'Gain a random unowned Relic.',
        costTimber: 20,
        costEssence: 15
      },
      {
        id: 'trade_essence',
        label: 'Trade Timber for Essence',
        desc: 'Gain +30 Essence.',
        costTimber: 20
      },
      { id: 'leave', label: 'Leave', desc: 'Save your resources.' }
    ],
    onResolveOption: (state, ev, optionId) => {
      if (optionId === 'buy_relic') {
        const owned = new Set(state.relics);
        const allowed = state.unlockedRelicIds ? new Set(state.unlockedRelicIds) : null;
        const avail = getAllRelics().filter(
          (r) => !owned.has(r.id) && (!allowed || allowed.has(r.id))
        );
        if (avail.length > 0) {
          const picked = avail[(state.runSeed + state.day) % avail.length];
          state.relics.push(picked.id);
          pushText(state, `RELIC: ${picked.name}!`, ev.x, ev.y, 58, '#ffe066', 1.2, 1.35);
        } else {
          grantBurstToPlayers(state, 50);
          pushText(state, '+50% BURST!', ev.x, ev.y, 58, '#ffe066', 1.15, 1.2);
        }
      } else if (optionId === 'trade_essence') {
        state.resources.essence += 30;
        pushText(state, '+30 ESSENCE', ev.x, ev.y, 58, '#9ad8ff', 1.15, 1.2);
      }
    }
  });

  defineDayEvent({
    id: 'elite_cache',
    title: 'Guarded Supply Cache',
    description: 'Ambushed cache! +30 Timber & +25 Essence.',
    weight: 25,
    radius: 30,
    options: [],
    onTrigger: (state, ev, { enemyGrid, spawnEnemy }) => {
      ev.resolved = true;
      state.resources.timber += 30;
      state.resources.essence += 25;
      for (let g = 0; g < 2; g++) {
        const a = g * Math.PI + 0.8;
        const enemy = spawnEnemy(
          state,
          'skirmisher',
          'earth',
          ev.x + Math.cos(a) * 56,
          ev.y + Math.sin(a) * 56
        );
        enemyGrid.insert(enemy);
      }
      pushText(state, 'AMBUSH! +30T +25E', ev.x, ev.y, 64, '#ffe066', 1.2, 1.4);
      return true;
    }
  });

  defineDayEvent({
    id: 'wounded_ally',
    title: 'Wounded Wild Spirit',
    description: 'An exhausted spirit collapses along the trail.',
    weight: 25,
    radius: 30,
    options: [
      {
        id: 'aid',
        label: 'Restore with Essence',
        desc: 'Full squad heal & +40% Burst charge.',
        costEssence: 15
      },
      {
        id: 'salvage',
        label: 'Gather Nearby Supplies',
        desc: '+25 Timber & +15 Essence.'
      }
    ],
    onResolveOption: (state, ev, optionId) => {
      if (optionId === 'aid') {
        grantBurstToPlayers(state, 40);
        for (const p of getAlivePlayers(state)) {
          p.hp = p.maxHp;
        }
        for (const c of state.companions) {
          c.fainted = false;
          c.hp = c.maxHp;
        }
        pushText(state, 'FULL HEAL · +40% BURST!', ev.x, ev.y, 58, '#9ee899', 1.2, 1.35);
      } else if (optionId === 'salvage') {
        state.resources.timber += 25;
        state.resources.essence += 15;
        pushText(state, '+25T +15E', ev.x, ev.y, 58, '#f2c17d', 1.15, 1.2);
      }
    }
  });

  // ---- Pickups ----
  definePickup({
    id: 'timber',
    name: 'Timber',
    spawnWeight: 5,
    ringColor: '#f2c17d',
    onCollect: (state, p, mods) => {
      const gain = Math.round(15 * Math.max(0, evalGlobalStat(1, 'timberGain', mods)));
      state.resources.timber += gain;
      pushText(state, `+${gain} TIMBER`, p.x, p.y, 36, '#f2c17d', 1.1, 1.05);
    }
  });

  definePickup({
    id: 'berry',
    name: 'Berry',
    spawnWeight: 2,
    ringColor: '#8ff0a4',
    onCollect: (state, p) => {
      healAllAlivePlayers(state, 25);
      for (const c of state.companions) {
        if (c.fainted) continue;
        c.hp = Math.min(c.maxHp, c.hp + Math.round(c.maxHp * 0.3));
      }
      pushText(state, '+25 HP', p.x, p.y, 36, '#8ff0a4', 1.1, 1.0);
    }
  });

  definePickup({
    id: 'charge',
    name: 'Spark Charge',
    spawnWeight: 2,
    ringColor: '#fff08a',
    onCollect: (state, p, mods) => {
      const essGain = Math.round(10 * Math.max(0, evalGlobalStat(1, 'essenceGain', mods)));
      grantBurstToPlayers(state, 25);
      state.resources.essence += essGain;
      pushText(state, `+25% BURST · +${essGain} ESS`, p.x, p.y, 36, '#fff08a', 1.08, 1.1);
    }
  });

  // ---- Trainers ----
  defineTrainer({
    id: 'ranger',
    name: 'Ranger',
    description: 'Auto-attack: piercing Hunting Arrow. +10 starting Timber and +10% companion Move Speed.',
    unlockCost: 0,
    accentColor: '#57b85f',
    startingTimber: 10,
    modifiers: [{ source: 'trainer:ranger', stat: 'moveSpeed', mult: 1.1 }],
    autoAttack: {
      name: 'Hunting Arrow',
      element: 'neutral',
      damage: 11,
      cooldown: 0.68,
      range: 260,
      projectileSpeed: 580,
      projectileRadius: 6,
      pierce: 1,
      projectileColor: '#c8f09c',
      muzzleColor: '#9ee899'
    }
  });

  defineTrainer({
    id: 'pyromancer',
    name: 'Pyromancer',
    description: 'Auto-attack: burning Ember Bolt. Starts with Ember Charm relic and +15 Essence.',
    unlockCost: 40,
    accentColor: '#ef6c3f',
    startingEssence: 15,
    startingRelics: ['ember_charm'],
    autoAttack: {
      name: 'Ember Bolt',
      element: 'fire',
      damage: 13,
      cooldown: 0.78,
      range: 245,
      projectileSpeed: 500,
      projectileRadius: 7.5,
      splashRadius: 34,
      status: { id: 'burn', duration: 2.4, potencyMult: 0.25 },
      projectileColor: '#ef6c3f',
      muzzleColor: '#ffb07c'
    }
  });

  defineTrainer({
    id: 'warden',
    name: 'Warden',
    description: 'Auto-attack: slowing Stone Bolt. +60 camp Max HP, +35 starting Shield, and -10% camp DMG taken.',
    unlockCost: 50,
    accentColor: '#c48f5a',
    startingCampMaxHp: 60,
    startingCampShield: 35,
    modifiers: [{ source: 'trainer:warden', stat: 'campDamageTaken', mult: 0.9 }],
    autoAttack: {
      name: 'Stone Bolt',
      element: 'earth',
      damage: 16,
      cooldown: 0.92,
      range: 215,
      projectileSpeed: 440,
      projectileRadius: 8.5,
      splashRadius: 38,
      status: { id: 'slow', duration: 1.4 },
      projectileColor: '#c48f5a',
      muzzleColor: '#e8c499'
    }
  });

  defineTrainer({
    id: 'tempest',
    name: 'Tempest',
    description: 'Auto-attack: rapid Spark Bolt. -20% Dash cooldown and +20% Burst charge gain.',
    unlockCost: 65,
    accentColor: '#f2c938',
    modifiers: [
      { source: 'trainer:tempest', stat: 'dashCooldown', mult: 0.8 },
      { source: 'trainer:tempest', stat: 'burstGain', mult: 1.2 }
    ],
    autoAttack: {
      name: 'Spark Bolt',
      element: 'electric',
      damage: 9,
      cooldown: 0.5,
      range: 245,
      projectileSpeed: 640,
      projectileRadius: 6,
      projectileColor: '#f2c938',
      muzzleColor: '#fff08a'
    }
  });

  // ---- Meta Perks ----
  defineMetaPerk({
    id: 'perk_timber',
    name: 'Stockpiled Logs',
    description: 'Start every run with +20 Timber.',
    cost: 25,
    startingTimber: 20
  });

  defineMetaPerk({
    id: 'perk_essence',
    name: 'Bottled Sparks',
    description: 'Start every run with +20 Essence.',
    cost: 30,
    startingEssence: 20
  });

  defineMetaPerk({
    id: 'perk_camp_hull',
    name: 'Reinforced Hearth',
    description: 'Start every run with +50 Camp Max HP.',
    cost: 40,
    startingCampMaxHp: 50
  });

  defineMetaPerk({
    id: 'perk_trainer_vitality',
    name: 'Trail Rations',
    description: 'Start every run with +25 Trainer Max HP.',
    cost: 35,
    startingPlayerMaxHp: 25
  });

  // ---- Achievements ----
  defineAchievement({
    id: 'ach_first_night',
    name: 'First Dawn',
    description: 'Survive Night 1.',
    reward: 15,
    check: (s) => s.stats.nightsSurvived >= 1
  });

  defineAchievement({
    id: 'ach_boss_slayer',
    name: 'Boss Slayer',
    description: 'Defeat a Night boss.',
    reward: 25,
    check: (s) => s.stats.bossesDefeated >= 1
  });

  defineAchievement({
    id: 'ach_evolve_3',
    name: 'Ascended Pack',
    description: 'Trigger 3 companion evolutions in a single run.',
    reward: 25,
    check: (s) => s.stats.evolutionsTriggered >= 3
  });

  defineAchievement({
    id: 'ach_synergy_master',
    name: 'Synergy Master',
    description: 'Activate 2 or more squad synergies simultaneously.',
    reward: 20,
    check: (s) => countActiveSynergies(s) >= 2
  });

  defineAchievement({
    id: 'ach_fortress',
    name: 'Iron Bastion',
    description: 'Raise Main Camp to Level 6 or higher.',
    reward: 25,
    check: (s) => s.camp.level >= 6
  });

  defineAchievement({
    id: 'ach_victory',
    name: 'Nightbreaker',
    description: 'Clear Act 1 by surviving Night 10.',
    reward: 60,
    check: (s) => s.victoryReached || s.stats.nightsSurvived >= 10
  });

  defineAchievement({
    id: 'ach_endless_12',
    name: 'Endless Warden',
    description: 'Survive Night 12 in Endless Mode.',
    reward: 50,
    check: (s) => s.stats.nightsSurvived >= 12
  });

  defineAchievement({
    id: 'ach_relic_hunter',
    name: 'Relic Hunter',
    description: 'Collect 3 or more relics in a single run.',
    reward: 25,
    check: (s) => s.relics.length >= 3
  });
}
