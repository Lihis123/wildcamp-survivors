export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ElementType =
  | 'fire'
  | 'water'
  | 'grass'
  | 'electric'
  | 'earth'
  | 'neutral'
  | (string & {});

export type GamePhase =
  | 'TITLE'
  | 'MORNING_DRAFT'
  | 'DAY'
  | 'DUSK'
  | 'NIGHT'
  | 'DAWN'
  | 'VICTORY'
  | 'GAME_OVER';

export type TrainerId = string;
export type MetaPerkId = string;

export type CompanionRole = 'striker' | 'ranged' | 'tank' | 'support' | 'aoe';

export type BiomeId = 'woodland' | 'ashen' | 'fen' | 'highlands' | 'ruins' | (string & {});

export type ObstacleKind = 'tree' | 'rock' | 'pillar' | 'pond' | 'ruin_wall';

export type PickupKind = 'timber' | 'berry' | 'charge' | (string & {});

export type EnemyArchetype =
  | 'swarmer'
  | 'skirmisher'
  | 'spitter'
  | 'charger'
  | 'brute'
  | 'boss'
  | (string & {});

export type AttackStyle =
  | 'fireball'
  | 'hydro_wave'
  | 'vine_bloom'
  | 'chain_lightning'
  | 'quake_slam'
  | 'feather_burst'
  | 'cryo_lob'
  | 'root_cleave';

export type CampUpgradeId = 'palisade' | 'watchtower' | 'hearth' | 'totem' | (string & {});

export type StatusId = 'burn' | 'slow' | 'stun' | (string & {});

export type RelicId = string;

export type AffixId =
  | 'shielded'
  | 'splitting'
  | 'hasted'
  | 'vampiric'
  | 'shifting'
  | (string & {});

export type EvolutionBranch = 'a' | 'b';

export type DayEventKind =
  | 'merchant'
  | 'wounded_ally'
  | 'blessing_altar'
  | 'elite_cache'
  | (string & {});

export interface DayEventOption {
  id: string;
  label: string;
  desc: string;
  costTimber?: number;
  costEssence?: number;
}

export interface DayEvent {
  id: string;
  kind: DayEventKind;
  x: number;
  y: number;
  radius: number;
  title: string;
  description: string;
  options: DayEventOption[];
  resolved: boolean;
}

export type StatusStackRule =
  | 'refresh'
  | 'max_potency_refresh'
  | 'stack_intensity'
  | 'ignore_if_active';

export interface StatusInstance {
  id: StatusId;
  remaining: number;
  duration: number;
  potency: number;
  stacks: number;
  tickTimer: number;
  sourceId?: string;
  sourceSpeciesId?: string;
}

export interface StatusSpec {
  id: StatusId;
  duration?: number;
  potencyMult?: number;
  potencyFlat?: number;
  minStage?: 1 | 2 | 3;
}

export type StatId =
  | 'damage'
  | 'cooldown'
  | 'attackSpeed'
  | 'range'
  | 'moveSpeed'
  | 'maxHp'
  | 'dashCooldown'
  | 'burstGain'
  | 'campDamageTaken'
  | 'campThorns'
  | 'reviveSpeed'
  | 'dayHealRate'
  | 'nightHealRate'
  | 'dawnCampRecoveryPct'
  | 'campfireLightRadius'
  | 'essenceGain'
  | 'timberGain'
  | (string & {});

export interface ModifierFilter {
  element?: ElementType;
  role?: CompanionRole;
  speciesId?: string;
  tag?: string;
}

export interface Modifier {
  id?: string;
  source: string;
  stat: StatId;
  add?: number;
  mult?: number;
  filter?: ModifierFilter;
}

export interface ModifierContext {
  element?: ElementType;
  role?: CompanionRole;
  speciesId?: string;
  tags?: readonly string[];
}

export type StageValue = number | readonly [number, number, number];

export interface ZoneSpawnSpec {
  kind: GroundZone['kind'];
  radius: StageValue;
  duration: StageValue;
  tickInterval?: number;
  initialTick?: number;
  powerFlat?: StageValue;
  powerMult?: StageValue;
  powerMin?: number;
  status?: StatusSpec;
  uniquePerSource?: boolean;
  elementOverride?: ElementType;
}

export type AbilityEffect =
  | {
      type: 'projectile';
      count?: StageValue;
      spread?: number;
      speed: number;
      radius: StageValue;
      damageMult?: StageValue;
      pierce?: StageValue;
      life: number;
      splashRadius?: StageValue;
      status?: StatusSpec;
      spawnZ?: number;
      colorOverride?: string;
      onLandZone?: Omit<ZoneSpawnSpec, 'radius'> & { radiusMult: number };
    }
  | {
      type: 'lob';
      count?: StageValue;
      spread?: number;
      flightTime: number;
      spawnZ?: number;
      vzAdjust?: number;
      radius: StageValue;
      damageMult?: StageValue;
      splashRadius: StageValue;
      status?: StatusSpec;
      colorOverride?: string;
      onLandZone?: Omit<ZoneSpawnSpec, 'radius'> & { radiusMult: number };
    }
  | {
      type: 'strike';
      damageMult?: StageValue;
      status?: StatusSpec;
      vfxKind?: 'slash' | 'ring';
      vfxRadius?: StageValue;
      vfxLife?: number;
      vfxColor?: string;
    }
  | {
      type: 'chain';
      mode?: 'hop' | 'fan_nearest';
      bounces: StageValue;
      jumpRadius?: number;
      damageMult?: StageValue;
      falloff?: number;
      firstTargetStatus?: StatusSpec;
      allTargetsStatus?: StatusSpec;
      startZ?: number;
      vfxLife?: number;
      vfxColor?: string;
      vfxRadius?: number;
    }
  | {
      type: 'nova';
      origin?: 'caster' | 'target';
      radius: StageValue;
      damageMult?: StageValue;
      knockback?: StageValue;
      status?: StatusSpec;
      vfxKind?: 'ring' | 'burst';
      vfxLife?: number;
      vfxRadius?: StageValue;
      vfxColor?: string;
    }
  | {
      type: 'zone';
      origin?: 'caster' | 'target';
      zone: ZoneSpawnSpec;
    }
  | {
      type: 'heal';
      playerFlat?: StageValue;
      playerPct?: StageValue;
      allyFlat?: StageValue;
      allyPct?: StageValue;
    }
  | {
      type: 'shield';
      campFlat: StageValue;
      maxPctOfCampMaxHp?: number;
    }
  | {
      type: 'knockback';
      origin?: 'caster' | 'target';
      radius: StageValue;
      force: StageValue;
    }
  | {
      type: 'applyStatus';
      origin?: 'caster' | 'target';
      radius?: StageValue;
      status: StatusSpec;
    }
  | {
      type: 'summon';
      kind: 'turret_zone' | 'enemy';
      id?: string;
      radius?: StageValue;
      duration?: StageValue;
      powerMult?: StageValue;
      count?: StageValue;
    };

export interface AbilitySpec {
  effects: readonly AbilityEffect[];
}

export interface BiomePalette {
  base: string;
  outer: string;
  road: string;
  patchLight: string;
  patchDark: string;
  treeTop: string;
  treeMid: string;
  treeDark: string;
  rockTop: string;
  rockSide: string;
  pond: string;
  pondRim: string;
}

export interface GameEventMap {
  onHit: {
    targetKind: 'enemy' | 'player' | 'companion' | 'camp';
    targetId: string;
    sourceId?: string;
    sourceSpeciesId?: string;
    attackerElement: ElementType;
    rawDamage: number;
    finalDamage: number;
    multiplier: number;
    isDot?: boolean;
  };
  onKill: {
    enemy: EnemyInstance;
    killerElement?: ElementType;
    sourceId?: string;
    sourceSpeciesId?: string;
  };
  onFaint: {
    companion: CompanionInstance;
    attackerElement: ElementType;
  };
  onRevive: {
    companion: CompanionInstance;
    method: 'trainer' | 'camp_aura' | 'dawn' | 'upgrade';
  };
  onWaveStart: {
    day: number;
    waveNumber: number;
    totalEnemies: number;
  };
  onDayStart: {
    day: number;
    biome: BiomeId;
  };
  onPickup: {
    pickup: Pickup;
    collector: 'player' | 'companion';
    companionId?: string;
  };
  onBurst: {
    day: number;
    companions: readonly CompanionInstance[];
  };
  onDash: {
    x: number;
    y: number;
    dirX: number;
    dirY: number;
  };
  onAchievementUnlock: {
    id: string;
    name: string;
    reward: number;
  };
}

export type GameEventName = keyof GameEventMap;
export type GameEventHandler<K extends GameEventName> = (
  state: GameState,
  payload: GameEventMap[K]
) => void;

export interface CampUpgrades {
  palisade: number;
  watchtower: number;
  hearth: number;
  totem: number;
  [id: string]: number;
}

export interface ResourceStock {
  timber: number;
  essence: number;
}

export interface CampStructure {
  id: string;
  kind:
    | 'campfire'
    | 'tent'
    | 'crates'
    | 'banner'
    | 'lantern'
    | 'palisade'
    | 'watchtower'
    | 'totem';
  x: number;
  y: number;
  radius: number;
  height: number;
  solid: boolean;
}

export interface CampState {
  x: number;
  y: number;
  radius: number;
  safeRadius: number;
  hp: number;
  maxHp: number;
  shield: number;
  level: number;
  upgrades: CampUpgrades;
  turretCooldowns: number[];
  structures: CampStructure[];
}

export interface PlayerState {
  id?: string;
  name?: string;
  trainerId?: TrainerId;
  color?: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  speed: number;
  facing: number;
  walkPhase: number;
  invulnTimer: number;
  hitFlash: number;
  dashTimer: number;
  dashCooldown: number;
  dashMaxCooldown: number;
  dashDirX: number;
  dashDirY: number;
  attackCooldown?: number;
  attackAnim?: number;
  statuses: StatusInstance[];
  downed?: boolean;
  reviveProgress?: number;
  connected?: boolean;
  rallyPoint?: Vec2 | null;
  focusTargetId?: string | null;
  burstCharge?: number;
  burstMax?: number;
  draftCards?: DraftCard[];
  draftRelics?: RelicId[];
  draftRerollsUsed?: number;
  banishedSpeciesIds?: string[];
  draftReady?: boolean;
}

export interface CompanionInstance {
  id: string;
  ownerId?: string;
  speciesId: string;
  element: ElementType;
  role: CompanionRole;
  level: number;
  stage: 1 | 2 | 3;
  evolutionBranch?: EvolutionBranch;
  formName: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  attackCooldown: number;
  fainted: boolean;
  reviveTimer: number;
  facing: number;
  walkPhase: number;
  hitFlash: number;
  attackAnim: number;
  targetId: string | null;
  gathering?: boolean;
  statuses: StatusInstance[];
}

export interface EnemyInstance {
  id: string;
  archetype: EnemyArchetype;
  element: ElementType;
  name: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  attackRange: number;
  attackCooldown: number;
  attackWindupTimer: number;
  attackWindupDuration: number;
  windupTargetKind: 'camp' | 'player' | 'companion' | null;
  windupTargetId: string | null;
  windupOriginX: number;
  windupOriginY: number;
  facing: number;
  walkPhase: number;
  hitFlash: number;
  statuses: StatusInstance[];
  stateTimer: number;
  chargeDir: Vec2 | null;
  chargeWindup: number;
  chargeHitIds: string[];
  affixes: AffixId[];
  shield: number;
  maxShield: number;
  shiftTimer: number;
  bossPhase: 1 | 2;
  specialTimer: number;
  isBoss: boolean;
}

export interface ProjectileLandZone {
  kind: GroundZone['kind'];
  radius: number;
  tickInterval: number;
  initialTick: number;
  duration: number;
  power: number;
  statusId?: StatusId;
  element: ElementType;
}

export interface Projectile {
  id: string;
  owner: 'companion' | 'camp' | 'enemy' | 'player';
  sourceId?: string;
  sourceSpeciesId?: string;
  element: ElementType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  radius: number;
  damage: number;
  pierce: number;
  hitIds: string[];
  life: number;
  maxLife: number;
  splashRadius: number;
  statusSpec?: StatusSpec;
  onLandZone?: ProjectileLandZone;
  color: string;
}

export interface GroundZone {
  id: string;
  kind: 'burn' | 'chill' | 'heal' | 'thorn' | 'shock';
  owner: 'companion' | 'enemy';
  sourceId?: string;
  sourceSpeciesId?: string;
  element: ElementType;
  x: number;
  y: number;
  radius: number;
  tickTimer: number;
  tickInterval: number;
  life: number;
  maxLife: number;
  power: number;
  statusId?: StatusId;
}

export interface VisualEffect {
  id: string;
  kind: 'ring' | 'lightning' | 'slash' | 'burst' | 'levelup';
  x: number;
  y: number;
  z: number;
  targetX?: number;
  targetY?: number;
  color: string;
  radius: number;
  life: number;
  maxLife: number;
}

export interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface FloatingText {
  id: string;
  text: string;
  x: number;
  y: number;
  z: number;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
  priority?: 'low' | 'normal' | 'high';
  sourceKey?: string;
  accumulatedAmount?: number;
}

export interface Shrine {
  id: string;
  element: ElementType;
  x: number;
  y: number;
  radius: number;
  progress: number;
  captured: boolean;
  buffLabel: string;
  guarded?: boolean;
  guardiansSpawned?: boolean;
}

export interface Pickup {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  radius: number;
  collected: boolean;
  bobPhase: number;
}

export interface SpawnPortal {
  id: string;
  x: number;
  y: number;
  elements: ElementType[];
  active: boolean;
}

export interface Obstacle {
  id: string;
  kind: ObstacleKind;
  x: number;
  y: number;
  radius: number;
  height: number;
  variant: number;
}

export interface GroundPatch {
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
  shade: number;
}

export interface NavGrid {
  cols: number;
  rows: number;
  cellSize: number;
  originX: number;
  originY: number;
  blocked: Uint8Array;
  dist: Int16Array;
  flowX: Float32Array;
  flowY: Float32Array;
}

export interface MapData {
  seed: number;
  day: number;
  biome: BiomeId;
  biomeName: string;
  worldRadius: number;
  obstacles: Obstacle[];
  groundPatches: GroundPatch[];
  roads: Vec2[][];
  portals: SpawnPortal[];
  pickups: Pickup[];
  shrines: Shrine[];
  dayEvents: DayEvent[];
  navGrid: NavGrid;
}

export interface DraftCard {
  id: string;
  speciesId: string;
  isUpgrade: boolean;
  currentLevel: number;
  nextLevel: number;
  willEvolve: boolean;
  currentFormName: string | null;
  nextFormName: string;
  nextStage: 1 | 2 | 3;
  evolutionBranch?: EvolutionBranch;
  element: ElementType;
  role: CompanionRole;
  summary: string;
  burstName: string;
}

export interface WaveSpawnEntry {
  delay: number;
  archetype: EnemyArchetype;
  element: ElementType;
  portalIndex: number;
  affixes?: AffixId[];
}

export interface WaveBuff {
  element?: ElementType;
  damageMult: number;
  speedMult: number;
  label: string;
  modifiers?: Modifier[];
}

export interface WaveState {
  waveNumber: number;
  totalEnemies: number;
  spawnedCount: number;
  killedCount: number;
  spawnQueue: WaveSpawnEntry[];
  spawnTimer: number;
  activeBuffs: WaveBuff[];
}

export interface InputState {
  moveX: number;
  moveY: number;
  rallyWorldPos: Vec2 | null;
  recallPressed: boolean;
  burstPressed: boolean;
  dashPressed: boolean;
  gatherPressed: boolean;
  startNightPressed: boolean;
}

export interface RunStats {
  nightsSurvived: number;
  enemiesDefeated: number;
  cardsPicked: number;
  evolutionsTriggered: number;
  bossesDefeated: number;
  score: number;
}

export interface GameState {
  runSeed: number;
  trainerId: TrainerId;
  heatLevel: number;
  endlessMode: boolean;
  victoryReached: boolean;
  isDailyRun: boolean;
  coopMode?: boolean;
  players?: PlayerState[];
  localPlayerId?: string;
  activeDayEventOwnerId?: string | null;
  startNightVotes?: string[];
  unlockedSpeciesIds?: string[];
  unlockedRelicIds?: RelicId[];
  unlockedBiomeIds?: BiomeId[];
  day: number;
  phase: GamePhase;
  phaseTimer: number;
  phaseDuration: number;
  time: number;
  camp: CampState;
  player: PlayerState;
  companions: CompanionInstance[];
  enemies: EnemyInstance[];
  projectiles: Projectile[];
  zones: GroundZone[];
  effects: VisualEffect[];
  floatingTexts: FloatingText[];
  particles: Particle[];
  hitstopTimer: number;
  map: MapData;
  wave: WaveState;
  draftCards: DraftCard[];
  draftRelics: RelicId[];
  banishedSpeciesIds: string[];
  draftRerollsUsed: number;
  activeDayEventId: string | null;
  rallyPoint: Vec2 | null;
  focusTargetId: string | null;
  resources: ResourceStock;
  modifiers: Modifier[];
  relics: RelicId[];
  burstCharge: number;
  burstMax: number;
  stats: RunStats;
  gameOverReason: 'player' | 'camp' | null;
  nextEntityId: number;
  shakeTimer: number;
  shakeIntensity: number;
}
