export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ElementType = 'fire' | 'water' | 'grass' | 'electric' | 'earth' | 'neutral';

export type GamePhase =
  | 'TITLE'
  | 'MORNING_DRAFT'
  | 'DAY'
  | 'DUSK'
  | 'NIGHT'
  | 'DAWN'
  | 'GAME_OVER';

export type CompanionRole = 'striker' | 'ranged' | 'tank' | 'support' | 'aoe';

export type BiomeId = 'woodland' | 'ashen' | 'fen' | 'highlands' | 'ruins';

export type ObstacleKind = 'tree' | 'rock' | 'pillar' | 'pond' | 'ruin_wall';

export type PickupKind = 'timber' | 'berry' | 'charge';

export type EnemyArchetype = 'swarmer' | 'skirmisher' | 'spitter' | 'charger' | 'brute' | 'boss';

export type AttackStyle =
  | 'fireball'
  | 'hydro_wave'
  | 'vine_bloom'
  | 'chain_lightning'
  | 'quake_slam'
  | 'feather_burst'
  | 'cryo_lob'
  | 'root_cleave';

export type CampUpgradeId = 'palisade' | 'watchtower' | 'hearth' | 'totem';

export interface CampUpgrades {
  palisade: number;
  watchtower: number;
  hearth: number;
  totem: number;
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
}

export interface CompanionInstance {
  id: string;
  speciesId: string;
  element: ElementType;
  role: CompanionRole;
  level: number;
  stage: 1 | 2 | 3;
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
  facing: number;
  walkPhase: number;
  hitFlash: number;
  burnTimer: number;
  burnDps: number;
  slowTimer: number;
  stunTimer: number;
  stateTimer: number;
  chargeDir: Vec2 | null;
  isBoss: boolean;
}

export interface Projectile {
  id: string;
  owner: 'companion' | 'camp' | 'enemy';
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
  statusEffect?: 'burn' | 'slow' | 'stun';
  color: string;
}

export interface GroundZone {
  id: string;
  kind: 'burn' | 'chill' | 'heal' | 'thorn' | 'shock';
  owner: 'companion' | 'enemy';
  element: ElementType;
  x: number;
  y: number;
  radius: number;
  tickTimer: number;
  life: number;
  maxLife: number;
  power: number;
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
}

export interface WaveBuff {
  element?: ElementType;
  damageMult: number;
  speedMult: number;
  label: string;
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
  startNightPressed: boolean;
}

export interface RunStats {
  nightsSurvived: number;
  enemiesDefeated: number;
  cardsPicked: number;
  evolutionsTriggered: number;
}

export interface GameState {
  runSeed: number;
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
  map: MapData;
  wave: WaveState;
  draftCards: DraftCard[];
  rallyPoint: Vec2 | null;
  resources: ResourceStock;
  burstCharge: number;
  burstMax: number;
  stats: RunStats;
  gameOverReason: 'player' | 'camp' | null;
  nextEntityId: number;
  shakeTimer: number;
  shakeIntensity: number;
}
