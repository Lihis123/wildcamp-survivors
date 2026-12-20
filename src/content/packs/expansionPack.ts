import { defineEnemy, defineRelic, defineSpecies } from '../registry';

export function registerPack(): void {
  // Balances Electric roster (2 species)
  defineSpecies({
    id: 'voltwisp',
    element: 'electric',
    role: 'aoe',
    forms: ['Voltwisp', 'Stormorb', 'Tempestia'],
    burstName: 'Static Tempest',
    summary: 'Hovering storm sprite that lobs shock orbs leaving pulsing static fields.',
    baseHp: 92,
    baseDamage: 14,
    baseCooldown: 0.96,
    range: 255,
    moveSpeed: 196,
    radius: 13,
    baseHeight: 26,
    hoverZ: 20,
    tags: ['electric', 'aoe', 'flying', 'stun'],
    unlockCost: 30,
    attack: {
      effects: [
        {
          type: 'lob',
          flightTime: 0.54,
          spawnZ: 18,
          radius: [10, 11.5, 13],
          splashRadius: [70, 84, 98],
          status: { id: 'stun', minStage: 2 },
          onLandZone: {
            kind: 'shock',
            radiusMult: 0.85,
            duration: 2.2,
            initialTick: 0.35,
            tickInterval: 0.55,
            powerMult: 0.25,
            powerMin: 3,
            elementOverride: 'electric'
          }
        }
      ]
    },
    burst: {
      effects: [
        {
          type: 'nova',
          origin: 'caster',
          radius: 235,
          damageMult: 2.3,
          status: { id: 'stun' },
          vfxKind: 'burst',
          vfxRadius: [235, 270, 305],
          vfxLife: 0.6
        },
        {
          type: 'zone',
          origin: 'caster',
          zone: {
            kind: 'shock',
            radius: 180,
            duration: 3.8,
            initialTick: 0.25,
            tickInterval: 0.5,
            powerMult: 0.55,
            status: { id: 'stun' },
            elementOverride: 'electric'
          }
        }
      ]
    },
    altStage3: {
      formName: 'Ionweaver',
      burstName: 'Arc Web',
      summary: 'Fires chaining plasma arcs that stun up to 5 nearby foes.',
      damageMult: 1.15,
      cooldownMult: 0.9,
      attack: {
        effects: [
          {
            type: 'chain',
            mode: 'hop',
            bounces: 5,
            jumpRadius: 195,
            falloff: 0.8,
            firstTargetStatus: { id: 'stun' },
            vfxLife: 0.22
          }
        ]
      },
      burst: {
        effects: [
          {
            type: 'chain',
            mode: 'fan_nearest',
            bounces: 10,
            damageMult: 2.2,
            allTargetsStatus: { id: 'stun' },
            startZ: 45,
            vfxLife: 0.35
          }
        ]
      }
    }
  });

  // Balances Earth roster (2 species)
  defineSpecies({
    id: 'terramaw',
    element: 'earth',
    role: 'ranged',
    forms: ['Terramaw', 'Basaltusk', 'Obsidion'],
    burstName: 'Tectonic Volley',
    summary: 'Hurls piercing boulders that crack armor and stun at Stage 2+.',
    baseHp: 132,
    baseDamage: 18,
    baseCooldown: 0.92,
    range: 230,
    moveSpeed: 158,
    radius: 15,
    baseHeight: 30,
    hoverZ: 0,
    tags: ['earth', 'ranged', 'stun'],
    unlockCost: 35,
    attack: {
      effects: [
        {
          type: 'projectile',
          count: [1, 1, 2],
          spread: 0.16,
          speed: 370,
          radius: [10, 11.5, 13],
          damageMult: 1,
          pierce: [1, 2, 2],
          life: 0.78,
          splashRadius: [0, 38, 44],
          status: { id: 'stun', minStage: 2 },
          spawnZ: 16
        }
      ]
    },
    burst: {
      effects: [
        {
          type: 'shield',
          campFlat: 24,
          maxPctOfCampMaxHp: 0.5
        },
        {
          type: 'nova',
          origin: 'caster',
          radius: 245,
          damageMult: 2.7,
          knockback: 48,
          status: { id: 'stun' },
          vfxKind: 'burst',
          vfxRadius: [245, 280, 315],
          vfxLife: 0.65
        }
      ]
    },
    altStage3: {
      formName: 'Magmamaw',
      burstName: 'Core Eruption',
      summary: 'Lobs molten boulders that leave scorching earth zones.',
      damageMult: 1.2,
      attack: {
        effects: [
          {
            type: 'lob',
            flightTime: 0.56,
            spawnZ: 18,
            radius: 13,
            damageMult: 1.15,
            splashRadius: 96,
            status: { id: 'stun', duration: 0.5 },
            onLandZone: {
              kind: 'burn',
              radiusMult: 0.85,
              duration: 2.4,
              initialTick: 0.35,
              tickInterval: 0.5,
              powerMult: 0.26,
              status: { id: 'burn', potencyMult: 0.25 },
              elementOverride: 'fire'
            }
          }
        ]
      },
      burst: {
        effects: [
          {
            type: 'shield',
            campFlat: 32,
            maxPctOfCampMaxHp: 0.5
          },
          {
            type: 'nova',
            origin: 'caster',
            radius: 255,
            damageMult: 2.6,
            knockback: 55,
            status: { id: 'burn', potencyMult: 0.3 },
            vfxKind: 'burst',
            vfxRadius: 295,
            vfxLife: 0.65
          }
        ]
      }
    }
  });

  defineEnemy({
    id: 'storm_wisp',
    archetype: 'storm_wisp',
    name: 'Storm Wisp',
    baseHp: 58,
    speed: 98,
    damage: 14,
    radius: 14,
    height: 28,
    attackRange: 235,
    attackCooldown: 1.85,
    burstReward: 8,
    essenceReward: 8,
    cost: 2.3,
    minNight: 2,
    weight: 12,
    tags: ['ranged', 'electric'],
    targetPriority: 'nearest_ally_or_camp',
    aggroRadius: 240,
    attackMode: 'projectile',
    projectileSpeed: 295,
    projectileRadius: 6,
    projectileLife: 1.15,
    visual: { shape: 'sac' }
  });

  defineRelic({
    id: 'iron_bark',
    name: 'Iron Bark',
    description: 'Main Camp takes 15% less damage from all attacks.',
    rarity: 'common',
    unlockCost: 30,
    modifiers: [
      { source: 'relic:iron_bark', stat: 'campDamageTaken', mult: 0.85 }
    ]
  });
}
