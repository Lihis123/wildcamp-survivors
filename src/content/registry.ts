import type { SpatialHash } from '../engine/spatialHash';
import type {
  AbilityEffect,
  AbilitySpec,
  AffixId,
  AttackStyle,
  BiomeId,
  BiomePalette,
  CampState,
  CampStructure,
  CampUpgradeId,
  CompanionRole,
  DayEvent,
  DayEventKind,
  DayEventOption,
  ElementType,
  EnemyArchetype,
  EnemyInstance,
  GameEventHandler,
  GameEventName,
  GameState,
  MetaPerkId,
  Modifier,
  ObstacleKind,
  Pickup,
  PickupKind,
  RelicId,
  ResourceStock,
  StatusId,
  StatusSpec,
  StatusStackRule,
  TrainerId
} from '../engine/types';

export type SpriteAnimState = 'idle' | 'walk' | 'attack' | 'dash';

export interface SpriteAnimClipSpec {
  src?: string;
  frames: number;
  fps?: number;
  row?: number;
  startFrame?: number;
  frameWidth?: number;
  frameHeight?: number;
  loop?: boolean;
}

export type SpriteAssetSpec =
  | string
  | {
      src: string;
      scale?: number;
      offsetY?: number;
      flipDefault?: boolean;
      pixelArt?: boolean;
      frames?: number;
      fps?: number;
      frameWidth?: number;
      frameHeight?: number;
      rows?: number;
      animations?: Partial<Record<SpriteAnimState, SpriteAnimClipSpec>>;
    };

export interface CompanionSpritesDef {
  stage1?: SpriteAssetSpec;
  stage2?: SpriteAssetSpec;
  stage3?: SpriteAssetSpec;
  stage3Alt?: SpriteAssetSpec;
  icon?: string;
  portrait?: string;
}

export interface ElementDef {
  id: ElementType;
  name: string;
  glyph: string;
  color: string;
  light: string;
  dark: string;
  isCore: boolean;
  emitsLight?: boolean;
  matchups: Record<string, number>;
  icon?: string;
}

export interface ElementMeta {
  id: ElementType;
  name: string;
  glyph: string;
  color: string;
  light: string;
  dark: string;
  emitsLight?: boolean;
}

export interface StatusDef {
  id: StatusId;
  name: string;
  color: string;
  defaultDuration: number;
  bossDurationMult?: number;
  stackRule: StatusStackRule;
  maxStacks?: number;
  tickInterval?: number;
  dotElement?: ElementType;
  dotDamageScale?: number;
  moveSpeedMult?: number;
  preventsAction?: boolean;
  tintColor?: string;
  tintPriority?: number;
  eyeColor?: string;
}

export interface BranchEvolutionDef {
  formName: string;
  summary: string;
  burstName: string;
  damageMult?: number;
  hpMult?: number;
  cooldownMult?: number;
  rangeBonus?: number;
  attack: AbilitySpec;
  burst: AbilitySpec;
}

export interface CompanionSpeciesDef {
  id: string;
  element: ElementType;
  role: CompanionRole;
  attackStyle?: AttackStyle;
  forms: readonly [string, string, string];
  burstName: string;
  summary: string;
  baseHp: number;
  baseDamage: number;
  baseCooldown: number;
  range: number;
  moveSpeed: number;
  radius: number;
  baseHeight: number;
  hoverZ: number;
  tags?: readonly string[];
  unlockCost?: number;
  sprites?: CompanionSpritesDef;
  attack: AbilitySpec;
  burst: AbilitySpec;
  altStage3?: BranchEvolutionDef;
}

export interface EnemyLungeDef {
  minDist: number;
  maxDist: number;
  windup: number;
  duration: number;
  speedMult: number;
  cooldown: number;
  damageMult: number;
  knockback: number;
}

export interface EnemyVisualDef {
  shape: 'wedge' | 'brute' | 'sac' | 'horned';
  crown?: boolean;
}

export interface EnemyDef {
  id: EnemyArchetype;
  archetype: EnemyArchetype;
  name: string;
  baseHp: number;
  speed: number;
  damage: number;
  radius: number;
  height: number;
  attackRange: number;
  attackCooldown: number;
  attackWindup?: number;
  aoeSlamRadius?: number;
  burstReward: number;
  essenceReward: number;
  cost: number;
  minNight: number;
  weight: number;
  tags: readonly string[];
  isBoss?: boolean;
  bossCadence?: number;
  targetPriority: 'nearest_ally_or_camp' | 'camp_only';
  aggroRadius: number;
  attackMode: 'melee' | 'projectile';
  attackStatus?: StatusSpec;
  projectileSpeed?: number;
  projectileRadius?: number;
  projectileLife?: number;
  lunge?: EnemyLungeDef;
  visual: EnemyVisualDef;
  sprite?: SpriteAssetSpec;
  icon?: string;
  portrait?: string;
}

export interface SpawnEnemyFn {
  (
    state: GameState,
    archetype: EnemyArchetype,
    element: ElementType,
    x: number,
    y: number,
    affixes?: AffixId[]
  ): EnemyInstance;
}

export type BossSpecialHandler = (
  state: GameState,
  boss: EnemyInstance,
  ctx: { enemyGrid: SpatialHash<EnemyInstance>; spawnEnemy: SpawnEnemyFn }
) => void;

export interface BossDef extends EnemyDef {
  isBoss: true;
  bossCadence: number;
  isFinalBoss?: boolean;
  specialKind?: string;
  onSpecial?: BossSpecialHandler;
  specialCooldown?: number;
  phase2Threshold?: number;
}

export interface TrainerAttackDef {
  name: string;
  element: ElementType;
  damage: number;
  cooldown: number;
  range: number;
  projectileSpeed: number;
  projectileRadius: number;
  projectileColor: string;
  pierce?: number;
  splashRadius?: number;
  status?: StatusSpec;
  muzzleColor?: string;
}

export interface TrainerDef {
  id: TrainerId;
  name: string;
  description: string;
  unlockCost: number;
  accentColor: string;
  startingTimber?: number;
  startingEssence?: number;
  startingCampMaxHp?: number;
  startingCampShield?: number;
  startingPlayerMaxHp?: number;
  startingRelics?: readonly RelicId[];
  modifiers?: readonly Modifier[];
  autoAttack?: TrainerAttackDef;
  sprite?: SpriteAssetSpec;
  portrait?: string;
  icon?: string;
}

export interface MetaPerkDef {
  id: MetaPerkId;
  name: string;
  description: string;
  cost: number;
  startingTimber?: number;
  startingEssence?: number;
  startingCampMaxHp?: number;
  startingPlayerMaxHp?: number;
}

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  reward: number;
  check: (state: GameState) => boolean;
}

export interface SynergyDef {
  id: string;
  name: string;
  description: string;
  match: { element?: ElementType; role?: CompanionRole };
  threshold: number;
  modifiers: readonly Modifier[];
}

export interface AffixDef {
  id: AffixId;
  name: string;
  color: string;
  description: string;
  minNight: number;
  weight: number;
  speedMult?: number;
  attackCooldownMult?: number;
  shieldPctOfMaxHp?: number;
  onSpawn?: (enemy: EnemyInstance, day: number, heatLevel: number) => void;
  onTick?: (state: GameState, enemy: EnemyInstance, dt: number) => void;
  onDealDamage?: (state: GameState, enemy: EnemyInstance, dealtDamage: number) => void;
  onDeath?: (
    state: GameState,
    enemy: EnemyInstance,
    ctx: { enemyGrid: SpatialHash<EnemyInstance>; spawnEnemy: SpawnEnemyFn }
  ) => void;
}

export interface DayEventDef {
  id: DayEventKind;
  title: string;
  description: string;
  minDay?: number;
  weight: number;
  radius?: number;
  options: readonly DayEventOption[];
  onTrigger?: (
    state: GameState,
    ev: DayEvent,
    ctx: { enemyGrid: SpatialHash<EnemyInstance>; spawnEnemy: SpawnEnemyFn }
  ) => boolean;
  onResolveOption?: (state: GameState, ev: DayEvent, optionId: string) => void;
  sprite?: SpriteAssetSpec;
  portrait?: string;
}

export interface PickupDef {
  id: PickupKind;
  name: string;
  spawnWeight: number;
  ringColor: string;
  onCollect: (state: GameState, pickup: Pickup, mods: readonly Modifier[]) => void;
  sprite?: SpriteAssetSpec;
  icon?: string;
}

export interface TurretConfig {
  damage: number;
  range: number;
  cooldown: number;
  splashRadius: number;
  projectileSpeed?: number;
  projectileColor?: string;
  element?: ElementType;
}

export interface BiomeDef {
  id: BiomeId;
  name: string;
  obstacleWeights: { kind: ObstacleKind; weight: number }[];
  preferredElements: ElementType[];
  clusterCount: number;
  clusterSpread: number;
  palette: BiomePalette;
  unlockCost?: number;
  groundTexture?: string;
  outerTexture?: string;
  obstacleSprites?: Partial<Record<ObstacleKind, SpriteAssetSpec>>;
}

export interface CampUpgradeDef {
  id: CampUpgradeId;
  name: string;
  shortDesc: string;
  label: string;
  maxLevel: number;
  costFormula: (currentLevel: number) => ResourceStock;
  preview: (currentLevel: number) => { currentText: string; nextText: string };
  modifiers?: (level: number) => Modifier[];
  turretConfig?: (level: number) => TurretConfig;
  structureSlots?: readonly CampStructure[];
  structureCountForLevel?: (level: number) => number;
  onPurchase?: (camp: CampState, newLevel: number) => void;
  onDusk?: (camp: CampState, level: number) => void;
  icon?: string;
  structureSprite?: SpriteAssetSpec;
}

export type RelicHooks = {
  [K in GameEventName]?: GameEventHandler<K>;
};

export interface RelicDef {
  id: RelicId;
  name: string;
  description: string;
  rarity: 'common' | 'rare' | 'epic';
  unlockCost?: number;
  modifiers?: readonly Modifier[];
  hooks?: RelicHooks;
  icon?: string;
}

export interface RegistrySnapshot {
  elements: Map<ElementType, ElementDef>;
  statuses: Map<StatusId, StatusDef>;
  species: Map<string, CompanionSpeciesDef>;
  enemies: Map<EnemyArchetype, EnemyDef>;
  bosses: Map<EnemyArchetype, BossDef>;
  bossSpecials: Map<string, BossSpecialHandler>;
  biomes: Map<BiomeId, BiomeDef>;
  campUpgrades: Map<CampUpgradeId, CampUpgradeDef>;
  relics: Map<RelicId, RelicDef>;
  synergies: Map<string, SynergyDef>;
  affixes: Map<AffixId, AffixDef>;
  dayEvents: Map<DayEventKind, DayEventDef>;
  pickups: Map<PickupKind, PickupDef>;
  trainers: Map<TrainerId, TrainerDef>;
  metaPerks: Map<MetaPerkId, MetaPerkDef>;
  achievements: Map<string, AchievementDef>;
}

export interface RegistryValidationResult {
  ok: boolean;
  errors: string[];
}

const FALLBACK_ELEMENT_META: ElementMeta = {
  id: 'neutral',
  name: 'Neutral',
  glyph: 'N',
  color: '#9aa4b5',
  light: '#d0d7e3',
  dark: '#4c5463',
  emitsLight: false
};

export class ContentRegistry {
  readonly elements = new Map<ElementType, ElementDef>();
  readonly statuses = new Map<StatusId, StatusDef>();
  readonly species = new Map<string, CompanionSpeciesDef>();
  readonly enemies = new Map<EnemyArchetype, EnemyDef>();
  readonly bosses = new Map<EnemyArchetype, BossDef>();
  readonly bossSpecials = new Map<string, BossSpecialHandler>();
  readonly biomes = new Map<BiomeId, BiomeDef>();
  readonly campUpgrades = new Map<CampUpgradeId, CampUpgradeDef>();
  readonly relics = new Map<RelicId, RelicDef>();
  readonly synergies = new Map<string, SynergyDef>();
  readonly affixes = new Map<AffixId, AffixDef>();
  readonly dayEvents = new Map<DayEventKind, DayEventDef>();
  readonly pickups = new Map<PickupKind, PickupDef>();
  readonly trainers = new Map<TrainerId, TrainerDef>();
  readonly metaPerks = new Map<MetaPerkId, MetaPerkDef>();
  readonly achievements = new Map<string, AchievementDef>();

  // Synced live compatibility structures updated on every define* / restore
  readonly elementInfoLive: Record<string, ElementMeta> = {};
  readonly coreElementsLive: ElementType[] = [];
  readonly companionSpeciesLive: CompanionSpeciesDef[] = [];
  readonly enemyArchetypesLive: Record<string, EnemyDef> = {};
  readonly biomesLive: BiomeDef[] = [];
  readonly biomePalettesLive: Record<string, BiomePalette> = {};
  readonly campUpgradeDefsLive: CampUpgradeDef[] = [];

  private syncElementLive(): void {
    for (const k of Object.keys(this.elementInfoLive)) delete this.elementInfoLive[k];
    this.coreElementsLive.length = 0;
    for (const el of this.elements.values()) {
      this.elementInfoLive[el.id] = {
        id: el.id,
        name: el.name,
        glyph: el.glyph,
        color: el.color,
        light: el.light,
        dark: el.dark,
        emitsLight: el.emitsLight
      };
      if (el.isCore) {
        this.coreElementsLive.push(el.id);
      }
    }
  }

  private syncSpeciesLive(): void {
    this.companionSpeciesLive.length = 0;
    for (const sp of this.species.values()) {
      this.companionSpeciesLive.push(sp);
    }
  }

  private syncEnemyLive(): void {
    for (const k of Object.keys(this.enemyArchetypesLive)) delete this.enemyArchetypesLive[k];
    for (const en of this.enemies.values()) {
      this.enemyArchetypesLive[en.id] = en;
    }
  }

  private syncBiomeLive(): void {
    this.biomesLive.length = 0;
    for (const k of Object.keys(this.biomePalettesLive)) delete this.biomePalettesLive[k];
    for (const b of this.biomes.values()) {
      this.biomesLive.push(b);
      this.biomePalettesLive[b.id] = b.palette;
    }
  }

  private syncCampUpgradeLive(): void {
    this.campUpgradeDefsLive.length = 0;
    for (const u of this.campUpgrades.values()) {
      this.campUpgradeDefsLive.push(u);
    }
  }

  defineElement(def: ElementDef): ElementDef {
    this.elements.set(def.id, def);
    this.syncElementLive();
    return def;
  }

  defineStatus(def: StatusDef): StatusDef {
    this.statuses.set(def.id, def);
    return def;
  }

  defineSpecies(def: CompanionSpeciesDef): CompanionSpeciesDef {
    this.species.set(def.id, def);
    this.syncSpeciesLive();
    return def;
  }

  defineEnemy(def: EnemyDef): EnemyDef {
    this.enemies.set(def.id, def);
    if (def.isBoss) {
      this.bosses.set(def.id, { ...def, isBoss: true, bossCadence: def.bossCadence ?? 3 });
    }
    this.syncEnemyLive();
    return def;
  }

  defineBoss(def: Omit<BossDef, 'isBoss'> & { isBoss?: true }): BossDef {
    const boss: BossDef = { ...def, isBoss: true };
    this.bosses.set(boss.id, boss);
    this.enemies.set(boss.id, boss);
    this.syncEnemyLive();
    return boss;
  }

  defineBiome(def: BiomeDef): BiomeDef {
    this.biomes.set(def.id, def);
    this.syncBiomeLive();
    return def;
  }

  defineCampUpgrade(def: CampUpgradeDef): CampUpgradeDef {
    this.campUpgrades.set(def.id, def);
    this.syncCampUpgradeLive();
    return def;
  }

  defineRelic(def: RelicDef): RelicDef {
    this.relics.set(def.id, def);
    return def;
  }

  defineSynergy(def: SynergyDef): SynergyDef {
    this.synergies.set(def.id, def);
    return def;
  }

  defineBossSpecial(id: string, handler: BossSpecialHandler): BossSpecialHandler {
    this.bossSpecials.set(id, handler);
    return handler;
  }

  defineAffix(def: AffixDef): AffixDef {
    this.affixes.set(def.id, def);
    return def;
  }

  defineDayEvent(def: DayEventDef): DayEventDef {
    this.dayEvents.set(def.id, def);
    return def;
  }

  definePickup(def: PickupDef): PickupDef {
    this.pickups.set(def.id, def);
    return def;
  }

  defineTrainer(def: TrainerDef): TrainerDef {
    this.trainers.set(def.id, def);
    return def;
  }

  defineMetaPerk(def: MetaPerkDef): MetaPerkDef {
    this.metaPerks.set(def.id, def);
    return def;
  }

  defineAchievement(def: AchievementDef): AchievementDef {
    this.achievements.set(def.id, def);
    return def;
  }

  snapshot(): RegistrySnapshot {
    return {
      elements: new Map(this.elements),
      statuses: new Map(this.statuses),
      species: new Map(this.species),
      enemies: new Map(this.enemies),
      bosses: new Map(this.bosses),
      bossSpecials: new Map(this.bossSpecials),
      biomes: new Map(this.biomes),
      campUpgrades: new Map(this.campUpgrades),
      relics: new Map(this.relics),
      synergies: new Map(this.synergies),
      affixes: new Map(this.affixes),
      dayEvents: new Map(this.dayEvents),
      pickups: new Map(this.pickups),
      trainers: new Map(this.trainers),
      metaPerks: new Map(this.metaPerks),
      achievements: new Map(this.achievements)
    };
  }

  restore(snap: RegistrySnapshot): void {
    this.elements.clear();
    for (const [k, v] of snap.elements) this.elements.set(k, v);
    this.statuses.clear();
    for (const [k, v] of snap.statuses) this.statuses.set(k, v);
    this.species.clear();
    for (const [k, v] of snap.species) this.species.set(k, v);
    this.enemies.clear();
    for (const [k, v] of snap.enemies) this.enemies.set(k, v);
    this.bosses.clear();
    for (const [k, v] of snap.bosses) this.bosses.set(k, v);
    this.bossSpecials.clear();
    for (const [k, v] of snap.bossSpecials) this.bossSpecials.set(k, v);
    this.biomes.clear();
    for (const [k, v] of snap.biomes) this.biomes.set(k, v);
    this.campUpgrades.clear();
    for (const [k, v] of snap.campUpgrades) this.campUpgrades.set(k, v);
    this.relics.clear();
    for (const [k, v] of snap.relics) this.relics.set(k, v);
    this.synergies.clear();
    for (const [k, v] of snap.synergies) this.synergies.set(k, v);
    this.affixes.clear();
    for (const [k, v] of snap.affixes) this.affixes.set(k, v);
    this.dayEvents.clear();
    for (const [k, v] of snap.dayEvents) this.dayEvents.set(k, v);
    this.pickups.clear();
    for (const [k, v] of snap.pickups) this.pickups.set(k, v);
    this.trainers.clear();
    for (const [k, v] of snap.trainers) this.trainers.set(k, v);
    this.metaPerks.clear();
    for (const [k, v] of snap.metaPerks) this.metaPerks.set(k, v);
    this.achievements.clear();
    for (const [k, v] of snap.achievements) this.achievements.set(k, v);

    this.syncElementLive();
    this.syncSpeciesLive();
    this.syncEnemyLive();
    this.syncBiomeLive();
    this.syncCampUpgradeLive();
  }

  validate(): RegistryValidationResult {
    const errors: string[] = [];

    // Elements
    let coreCount = 0;
    for (const el of this.elements.values()) {
      if (el.isCore) coreCount++;
      if (!el.id || !el.name) {
        errors.push(`Element missing id or name: ${JSON.stringify(el.id)}`);
      }
      for (const [target, mult] of Object.entries(el.matchups)) {
        if (!this.elements.has(target)) {
          errors.push(`Element "${el.id}" matchup references unknown element "${target}"`);
        }
        if (typeof mult !== 'number' || !Number.isFinite(mult) || mult <= 0) {
          errors.push(`Element "${el.id}" matchup vs "${target}" has invalid multiplier ${mult}`);
        }
      }
    }
    if (coreCount < 1) {
      errors.push('Registry must define at least 1 core element.');
    }

    // Statuses
    for (const st of this.statuses.values()) {
      if (!Number.isFinite(st.defaultDuration) || st.defaultDuration <= 0) {
        errors.push(`Status "${st.id}" must have defaultDuration > 0`);
      }
      if (st.dotElement && !this.elements.has(st.dotElement)) {
        errors.push(`Status "${st.id}" dotElement references unknown element "${st.dotElement}"`);
      }
      if (st.tickInterval !== undefined && st.tickInterval <= 0) {
        errors.push(`Status "${st.id}" tickInterval must be > 0`);
      }
      if (st.stackRule === 'stack_intensity' && (st.maxStacks === undefined || st.maxStacks < 1)) {
        errors.push(`Status "${st.id}" with stack_intensity must set maxStacks >= 1`);
      }
    }

    const validateEffectList = (speciesId: string, label: string, effects: readonly AbilityEffect[]) => {
      if (!Array.isArray(effects)) {
        errors.push(`Species "${speciesId}" ${label}.effects must be an array`);
        return;
      }
      for (let i = 0; i < effects.length; i++) {
        const eff = effects[i];
        const where = `Species "${speciesId}" ${label}[${i}] (${eff.type})`;
        const checkStatus = (sid?: string) => {
          if (sid && !this.statuses.has(sid)) {
            errors.push(`${where} references unknown status "${sid}"`);
          }
        };
        const checkElement = (eid?: string) => {
          if (eid && !this.elements.has(eid)) {
            errors.push(`${where} references unknown element "${eid}"`);
          }
        };

        if (eff.type === 'projectile' || eff.type === 'lob') {
          checkStatus(eff.status?.id);
          if (eff.onLandZone) {
            checkStatus(eff.onLandZone.status?.id);
            checkElement(eff.onLandZone.elementOverride);
          }
        } else if (eff.type === 'strike' || eff.type === 'nova' || eff.type === 'applyStatus') {
          checkStatus(eff.status?.id);
        } else if (eff.type === 'chain') {
          checkStatus(eff.firstTargetStatus?.id);
          checkStatus(eff.allTargetsStatus?.id);
        } else if (eff.type === 'zone') {
          checkStatus(eff.zone.status?.id);
          checkElement(eff.zone.elementOverride);
        } else if (eff.type === 'summon' && eff.kind === 'enemy' && eff.id) {
          if (!this.enemies.has(eff.id)) {
            errors.push(`${where} references unknown enemy "${eff.id}"`);
          }
        }
      }
    };

    // Species
    for (const sp of this.species.values()) {
      if (!this.elements.has(sp.element)) {
        errors.push(`Species "${sp.id}" references unknown element "${sp.element}"`);
      }
      if (!sp.forms || sp.forms.length !== 3 || sp.forms.some((f) => !f || !f.trim())) {
        errors.push(`Species "${sp.id}" must define 3 non-empty evolution forms`);
      }
      if (sp.baseHp <= 0 || sp.baseDamage <= 0 || sp.baseCooldown <= 0 || sp.moveSpeed <= 0 || sp.radius <= 0) {
        errors.push(`Species "${sp.id}" has non-positive base stats`);
      }
      validateEffectList(sp.id, 'attack', sp.attack.effects);
      validateEffectList(sp.id, 'burst', sp.burst.effects);
      if (sp.altStage3) {
        validateEffectList(sp.id, 'altStage3.attack', sp.altStage3.attack.effects);
        validateEffectList(sp.id, 'altStage3.burst', sp.altStage3.burst.effects);
      }
    }
    if (this.species.size < 3) {
      errors.push('Registry must define at least 3 companion species.');
    }

    // Enemies & bosses
    let nightOneRegular = 0;
    for (const en of this.enemies.values()) {
      if (en.baseHp <= 0 || en.speed <= 0 || en.damage <= 0 || en.radius <= 0) {
        errors.push(`Enemy "${en.id}" has non-positive base stats`);
      }
      if (en.cost <= 0) {
        errors.push(`Enemy "${en.id}" must have cost > 0`);
      }
      if (en.minNight < 1) {
        errors.push(`Enemy "${en.id}" must have minNight >= 1`);
      }
      if (en.weight < 0) {
        errors.push(`Enemy "${en.id}" must have weight >= 0`);
      }
      if (en.attackCooldown <= 0) {
        errors.push(`Enemy "${en.id}" must have attackCooldown > 0`);
      }
      if (!en.isBoss && en.minNight <= 1 && en.weight > 0) {
        nightOneRegular++;
      }
    }
    if (nightOneRegular < 1) {
      errors.push('Registry must define at least 1 regular enemy with minNight <= 1 and weight > 0.');
    }
    if (this.bosses.size < 1) {
      errors.push('Registry must define at least 1 boss.');
    }

    // Biomes
    for (const b of this.biomes.values()) {
      if (!b.obstacleWeights || b.obstacleWeights.length === 0) {
        errors.push(`Biome "${b.id}" must have at least 1 obstacleWeight`);
      } else if (b.obstacleWeights.some((w) => w.weight <= 0)) {
        errors.push(`Biome "${b.id}" has non-positive obstacleWeight`);
      }
      for (const el of b.preferredElements) {
        if (!this.elements.has(el)) {
          errors.push(`Biome "${b.id}" preferredElements references unknown element "${el}"`);
        }
      }
    }
    if (this.biomes.size < 2) {
      errors.push('Registry must define at least 2 biomes.');
    }

    // Camp upgrades
    for (const u of this.campUpgrades.values()) {
      if (u.maxLevel < 1) {
        errors.push(`CampUpgrade "${u.id}" must have maxLevel >= 1`);
      }
      const c0 = u.costFormula(0);
      if (c0.timber < 0 || c0.essence < 0) {
        errors.push(`CampUpgrade "${u.id}" has negative level-0 cost`);
      }
    }

    // Relics
    for (const r of this.relics.values()) {
      if (r.modifiers) {
        for (const m of r.modifiers) {
          if (m.filter?.element && !this.elements.has(m.filter.element)) {
            errors.push(`Relic "${r.id}" modifier references unknown element "${m.filter.element}"`);
          }
          if (m.filter?.speciesId && !this.species.has(m.filter.speciesId)) {
            errors.push(`Relic "${r.id}" modifier references unknown species "${m.filter.speciesId}"`);
          }
        }
      }
    }

    // Trainers
    for (const tr of this.trainers.values()) {
      if (tr.unlockCost < 0) {
        errors.push(`Trainer "${tr.id}" has negative unlockCost`);
      }
      if (tr.startingRelics) {
        for (const rid of tr.startingRelics) {
          if (!this.relics.has(rid)) {
            errors.push(`Trainer "${tr.id}" startingRelics references unknown relic "${rid}"`);
          }
        }
      }
      if (tr.autoAttack) {
        const atk = tr.autoAttack;
        if (
          !Number.isFinite(atk.damage) ||
          atk.damage <= 0 ||
          !Number.isFinite(atk.cooldown) ||
          atk.cooldown <= 0 ||
          !Number.isFinite(atk.range) ||
          atk.range <= 0 ||
          !Number.isFinite(atk.projectileSpeed) ||
          atk.projectileSpeed <= 0 ||
          !Number.isFinite(atk.projectileRadius) ||
          atk.projectileRadius <= 0
        ) {
          errors.push(`Trainer "${tr.id}" autoAttack has non-positive stats`);
        }
        if (!this.elements.has(atk.element)) {
          errors.push(`Trainer "${tr.id}" autoAttack references unknown element "${atk.element}"`);
        }
        if (atk.status?.id && !this.statuses.has(atk.status.id)) {
          errors.push(`Trainer "${tr.id}" autoAttack references unknown status "${atk.status.id}"`);
        }
      }
    }

    // Meta perks
    for (const pk of this.metaPerks.values()) {
      if (pk.cost < 0) {
        errors.push(`MetaPerk "${pk.id}" has negative cost`);
      }
    }

    // Achievements
    for (const ach of this.achievements.values()) {
      if (ach.reward < 0) {
        errors.push(`Achievement "${ach.id}" has negative reward`);
      }
    }

    // Unlockable species / relics / biomes
    for (const sp of this.species.values()) {
      if (sp.unlockCost !== undefined && sp.unlockCost < 0) {
        errors.push(`Species "${sp.id}" has negative unlockCost`);
      }
    }
    for (const r of this.relics.values()) {
      if (r.unlockCost !== undefined && r.unlockCost < 0) {
        errors.push(`Relic "${r.id}" has negative unlockCost`);
      }
    }
    for (const b of this.biomes.values()) {
      if (b.unlockCost !== undefined && b.unlockCost < 0) {
        errors.push(`Biome "${b.id}" has negative unlockCost`);
      }
    }

    // Enemies' attackStatus references
    for (const en of this.enemies.values()) {
      if (en.attackStatus && !this.statuses.has(en.attackStatus.id)) {
        errors.push(`Enemy "${en.id}" attackStatus references unknown status "${en.attackStatus.id}"`);
      }
    }

    // Pickups & DayEvents
    for (const pk of this.pickups.values()) {
      if (pk.spawnWeight < 0) {
        errors.push(`Pickup "${pk.id}" has negative spawnWeight`);
      }
    }
    for (const ev of this.dayEvents.values()) {
      if (ev.weight < 0) {
        errors.push(`DayEvent "${ev.id}" has negative weight`);
      }
    }

    // SpriteAssetSpec validation helper
    const isPosInt = (v: unknown): v is number =>
      typeof v === 'number' && Number.isInteger(v) && v >= 1;
    const isNonNegInt = (v: unknown): v is number =>
      typeof v === 'number' && Number.isInteger(v) && v >= 0;
    const isPosFinite = (v: unknown): v is number =>
      typeof v === 'number' && Number.isFinite(v) && v > 0;

    const checkSprite = (label: string, spec: SpriteAssetSpec | undefined) => {
      if (spec === undefined) return;
      if (typeof spec === 'string') {
        if (!spec.trim()) {
          errors.push(`${label} has empty sprite src`);
        }
        return;
      }
      if (!spec.src || !spec.src.trim()) {
        errors.push(`${label} has empty sprite src`);
      }
      if (spec.scale !== undefined && !isPosFinite(spec.scale)) {
        errors.push(`${label} has invalid sprite scale ${spec.scale}`);
      }
      if (spec.frames !== undefined && !isPosInt(spec.frames)) {
        errors.push(`${label} has invalid sprite frames ${spec.frames}`);
      }
      if (spec.frameWidth !== undefined && !isPosInt(spec.frameWidth)) {
        errors.push(`${label} has invalid sprite frameWidth ${spec.frameWidth}`);
      }
      if (spec.frameHeight !== undefined && !isPosInt(spec.frameHeight)) {
        errors.push(`${label} has invalid sprite frameHeight ${spec.frameHeight}`);
      }
      if (spec.rows !== undefined && !isPosInt(spec.rows)) {
        errors.push(`${label} has invalid sprite rows ${spec.rows}`);
      }
      if (spec.fps !== undefined && !isPosFinite(spec.fps)) {
        errors.push(`${label} has invalid sprite fps ${spec.fps}`);
      }
      if (spec.animations !== undefined) {
        for (const [animName, clip] of Object.entries(spec.animations)) {
          if (clip === undefined) continue;
          const clipLabel = `${label}.animations.${animName}`;
          if (clip.src !== undefined && (typeof clip.src !== 'string' || !clip.src.trim())) {
            errors.push(`${clipLabel} has empty sprite src`);
          }
          if (!isPosInt(clip.frames)) {
            errors.push(`${clipLabel} has invalid sprite frames ${clip.frames}`);
          }
          if (clip.fps !== undefined && !isPosFinite(clip.fps)) {
            errors.push(`${clipLabel} has invalid sprite fps ${clip.fps}`);
          }
          if (clip.row !== undefined && !isNonNegInt(clip.row)) {
            errors.push(`${clipLabel} has invalid sprite row ${clip.row}`);
          }
          if (clip.startFrame !== undefined && !isNonNegInt(clip.startFrame)) {
            errors.push(`${clipLabel} has invalid sprite startFrame ${clip.startFrame}`);
          }
          if (clip.frameWidth !== undefined && !isPosInt(clip.frameWidth)) {
            errors.push(`${clipLabel} has invalid sprite frameWidth ${clip.frameWidth}`);
          }
          if (clip.frameHeight !== undefined && !isPosInt(clip.frameHeight)) {
            errors.push(`${clipLabel} has invalid sprite frameHeight ${clip.frameHeight}`);
          }
        }
      }
    };

    for (const el of this.elements.values()) {
      if (el.icon !== undefined) checkSprite(`Element "${el.id}".icon`, el.icon);
    }
    for (const sp of this.species.values()) {
      if (sp.sprites) {
        checkSprite(`Species "${sp.id}".sprites.stage1`, sp.sprites.stage1);
        checkSprite(`Species "${sp.id}".sprites.stage2`, sp.sprites.stage2);
        checkSprite(`Species "${sp.id}".sprites.stage3`, sp.sprites.stage3);
        checkSprite(`Species "${sp.id}".sprites.stage3Alt`, sp.sprites.stage3Alt);
        checkSprite(`Species "${sp.id}".sprites.icon`, sp.sprites.icon);
        checkSprite(`Species "${sp.id}".sprites.portrait`, sp.sprites.portrait);
      }
    }
    for (const en of this.enemies.values()) {
      checkSprite(`Enemy "${en.id}".sprite`, en.sprite);
      checkSprite(`Enemy "${en.id}".icon`, en.icon);
      checkSprite(`Enemy "${en.id}".portrait`, en.portrait);
    }
    for (const b of this.biomes.values()) {
      checkSprite(`Biome "${b.id}".groundTexture`, b.groundTexture);
      checkSprite(`Biome "${b.id}".outerTexture`, b.outerTexture);
      if (b.obstacleSprites) {
        for (const [k, s] of Object.entries(b.obstacleSprites)) {
          checkSprite(`Biome "${b.id}".obstacleSprites.${k}`, s);
        }
      }
    }
    for (const u of this.campUpgrades.values()) {
      checkSprite(`CampUpgrade "${u.id}".icon`, u.icon);
      checkSprite(`CampUpgrade "${u.id}".structureSprite`, u.structureSprite);
    }
    for (const r of this.relics.values()) {
      checkSprite(`Relic "${r.id}".icon`, r.icon);
    }
    for (const ev of this.dayEvents.values()) {
      checkSprite(`DayEvent "${ev.id}".sprite`, ev.sprite);
      checkSprite(`DayEvent "${ev.id}".portrait`, ev.portrait);
    }
    for (const pk of this.pickups.values()) {
      checkSprite(`Pickup "${pk.id}".sprite`, pk.sprite);
      checkSprite(`Pickup "${pk.id}".icon`, pk.icon);
    }
    for (const tr of this.trainers.values()) {
      checkSprite(`Trainer "${tr.id}".sprite`, tr.sprite);
      checkSprite(`Trainer "${tr.id}".portrait`, tr.portrait);
      checkSprite(`Trainer "${tr.id}".icon`, tr.icon);
    }

    return { ok: errors.length === 0, errors };
  }

  assertValid(): void {
    const res = this.validate();
    if (!res.ok) {
      throw new Error(`Invalid content registry:\n- ${res.errors.join('\n- ')}`);
    }
  }
}

export const defaultRegistry = new ContentRegistry();

// Live compatibility exports backed directly by defaultRegistry
export const ELEMENT_INFO_LIVE: Record<string, ElementMeta> = defaultRegistry.elementInfoLive;
export const CORE_ELEMENTS_LIVE: readonly ElementType[] = defaultRegistry.coreElementsLive;
export const COMPANION_SPECIES_LIVE: readonly CompanionSpeciesDef[] = defaultRegistry.companionSpeciesLive;
export const ENEMY_ARCHETYPES_LIVE: Record<string, EnemyDef> = defaultRegistry.enemyArchetypesLive;
export const BIOMES_LIVE: readonly BiomeDef[] = defaultRegistry.biomesLive;
export const BIOME_PALETTES_LIVE: Record<string, BiomePalette> = defaultRegistry.biomePalettesLive;
export const CAMP_UPGRADE_DEFS_LIVE: readonly CampUpgradeDef[] = defaultRegistry.campUpgradeDefsLive;

// Registration helpers
export const defineElement = (def: ElementDef) => defaultRegistry.defineElement(def);
export const defineStatus = (def: StatusDef) => defaultRegistry.defineStatus(def);
export const defineSpecies = (def: CompanionSpeciesDef) => defaultRegistry.defineSpecies(def);
export const defineEnemy = (def: EnemyDef) => defaultRegistry.defineEnemy(def);
export const defineBoss = (def: Omit<BossDef, 'isBoss'> & { isBoss?: true }) =>
  defaultRegistry.defineBoss(def);
export const defineBossSpecial = (id: string, handler: BossSpecialHandler) =>
  defaultRegistry.defineBossSpecial(id, handler);
export const defineBiome = (def: BiomeDef) => defaultRegistry.defineBiome(def);
export const defineCampUpgrade = (def: CampUpgradeDef) => defaultRegistry.defineCampUpgrade(def);
export const defineRelic = (def: RelicDef) => defaultRegistry.defineRelic(def);
export const defineSynergy = (def: SynergyDef) => defaultRegistry.defineSynergy(def);
export const defineAffix = (def: AffixDef) => defaultRegistry.defineAffix(def);
export const defineDayEvent = (def: DayEventDef) => defaultRegistry.defineDayEvent(def);
export const definePickup = (def: PickupDef) => defaultRegistry.definePickup(def);
export const defineTrainer = (def: TrainerDef) => defaultRegistry.defineTrainer(def);
export const defineMetaPerk = (def: MetaPerkDef) => defaultRegistry.defineMetaPerk(def);
export const defineAchievement = (def: AchievementDef) => defaultRegistry.defineAchievement(def);

// Lookup helpers
export function getElementDef(id: ElementType): ElementDef | undefined {
  return defaultRegistry.elements.get(id);
}

export function getElementMeta(id: ElementType): ElementMeta {
  return defaultRegistry.elementInfoLive[id] ?? FALLBACK_ELEMENT_META;
}

export function getCoreElements(): readonly ElementType[] {
  return defaultRegistry.coreElementsLive;
}

export function getStatusDef(id: StatusId): StatusDef | undefined {
  return defaultRegistry.statuses.get(id);
}

export function getAllSpecies(): readonly CompanionSpeciesDef[] {
  return defaultRegistry.companionSpeciesLive;
}

export function getSpeciesDef(id: string): CompanionSpeciesDef {
  const sp = defaultRegistry.species.get(id);
  if (!sp) {
    throw new Error(`Unknown companion species: ${id}`);
  }
  return sp;
}

export function getAllEnemies(): EnemyDef[] {
  return Array.from(defaultRegistry.enemies.values());
}

export function getEnemyDef(id: EnemyArchetype): EnemyDef {
  const en = defaultRegistry.enemies.get(id);
  if (!en) {
    throw new Error(`Unknown enemy archetype: ${id}`);
  }
  return en;
}

export function getAllBosses(): BossDef[] {
  return Array.from(defaultRegistry.bosses.values());
}

export function getBossSpecialHandler(id: string): BossSpecialHandler | undefined {
  return defaultRegistry.bossSpecials.get(id);
}

export function getAllBiomes(): readonly BiomeDef[] {
  return defaultRegistry.biomesLive;
}

export function getBiomeDef(id: BiomeId): BiomeDef {
  const b = defaultRegistry.biomes.get(id);
  if (b) return b;
  if (defaultRegistry.biomesLive.length > 0) return defaultRegistry.biomesLive[0];
  throw new Error(`Unknown biome: ${id}`);
}

export function getAllCampUpgrades(): readonly CampUpgradeDef[] {
  return defaultRegistry.campUpgradeDefsLive;
}

export function getCampUpgradeDef(id: CampUpgradeId): CampUpgradeDef | undefined {
  return defaultRegistry.campUpgrades.get(id);
}

export function getAllRelics(): RelicDef[] {
  return Array.from(defaultRegistry.relics.values());
}

export function getRelicDef(id: RelicId): RelicDef | undefined {
  return defaultRegistry.relics.get(id);
}

export function getAllSynergies(): SynergyDef[] {
  return Array.from(defaultRegistry.synergies.values());
}

export function getAllAffixes(): AffixDef[] {
  return Array.from(defaultRegistry.affixes.values());
}

export function getAffixDef(id: AffixId): AffixDef | undefined {
  return defaultRegistry.affixes.get(id);
}

export function getAllDayEvents(): DayEventDef[] {
  return Array.from(defaultRegistry.dayEvents.values());
}

export function getDayEventDef(id: DayEventKind): DayEventDef | undefined {
  return defaultRegistry.dayEvents.get(id);
}

export function getAllPickups(): PickupDef[] {
  return Array.from(defaultRegistry.pickups.values());
}

export function getPickupDef(id: PickupKind): PickupDef | undefined {
  return defaultRegistry.pickups.get(id);
}

export function getAllTrainers(): TrainerDef[] {
  return Array.from(defaultRegistry.trainers.values());
}

export function getTrainerDef(id: TrainerId): TrainerDef | undefined {
  return defaultRegistry.trainers.get(id);
}

export function getAllMetaPerks(): MetaPerkDef[] {
  return Array.from(defaultRegistry.metaPerks.values());
}

export function getMetaPerkDef(id: MetaPerkId): MetaPerkDef | undefined {
  return defaultRegistry.metaPerks.get(id);
}

export function getAllAchievements(): AchievementDef[] {
  return Array.from(defaultRegistry.achievements.values());
}

export const validateRegistry = () => defaultRegistry.validate();
export const assertValidRegistry = () => defaultRegistry.assertValid();
export const createRegistrySnapshot = () => defaultRegistry.snapshot();
export const restoreRegistrySnapshot = (snap: RegistrySnapshot) => defaultRegistry.restore(snap);
