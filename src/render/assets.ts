import {
  getBiomeDef,
  getCampUpgradeDef,
  getDayEventDef,
  getElementDef,
  getEnemyDef,
  getPickupDef,
  getRelicDef,
  getSpeciesDef,
  getTrainerDef,
  type SpriteAnimClipSpec,
  type SpriteAnimState,
  type SpriteAssetSpec
} from '../content/index';
import type {
  BiomeId,
  CampStructure,
  DayEventKind,
  ElementType,
  EnemyArchetype,
  EvolutionBranch,
  ObstacleKind,
  PickupKind,
  TrainerId
} from '../engine/types';

export interface NormalizedSpriteAnimClip {
  src?: string;
  frames: number;
  fps: number;
  row: number;
  startFrame: number;
  frameWidth?: number;
  frameHeight?: number;
  loop: boolean;
}

export interface NormalizedSpriteSpec {
  src: string;
  scale: number;
  offsetY: number;
  flipDefault: boolean;
  pixelArt: boolean;
  frames?: number;
  fps?: number;
  frameWidth?: number;
  frameHeight?: number;
  rows?: number;
  animations?: Partial<Record<SpriteAnimState, NormalizedSpriteAnimClip>>;
}

export interface SpriteFrameRect {
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
  frameIndex: number;
  frameCount: number;
}

export interface AudioAssetManifest {
  sfx?: Record<string, string>;
  music?: {
    title?: string;
    day?: string;
    dusk?: string;
    night?: string;
    [phase: string]: string | undefined;
  };
}

export interface AssetManifest {
  version: number;
  assetRevision?: number | string;
  sprites?: {
    trainers?: Record<string, SpriteAssetSpec>;
    companions?: Record<string, SpriteAssetSpec>;
    enemies?: Record<string, SpriteAssetSpec>;
    obstacles?: Record<string, SpriteAssetSpec>;
    campStructures?: Record<string, SpriteAssetSpec>;
    shrines?: Record<string, SpriteAssetSpec>;
    pickups?: Record<string, SpriteAssetSpec>;
    dayEvents?: Record<string, SpriteAssetSpec>;
    scenic?: Record<string, SpriteAssetSpec>;
    campProps?: Record<string, SpriteAssetSpec>;
  };
  textures?: {
    biomeGround?: Record<string, string>;
    biomeOuter?: Record<string, string>;
  };
  icons?: {
    elements?: Record<string, string>;
    species?: Record<string, string>;
    enemies?: Record<string, string>;
    relics?: Record<string, string>;
    campUpgrades?: Record<string, string>;
    pickups?: Record<string, string>;
    trainers?: Record<string, string>;
  };
  portraits?: {
    trainers?: Record<string, string>;
    species?: Record<string, string>;
    enemies?: Record<string, string>;
    dayEvents?: Record<string, string>;
  };
  ui?: Record<string, string>;
  audio?: AudioAssetManifest;
}

export type IconCategory =
  | 'elements'
  | 'species'
  | 'enemies'
  | 'relics'
  | 'campUpgrades'
  | 'pickups'
  | 'trainers';

export type PortraitCategory = 'trainers' | 'species' | 'enemies' | 'dayEvents';

export interface DrawSpriteOptions {
  scaleX?: number;
  scaleY?: number;
  alpha?: number;
  hitFlash?: boolean;
  tintColor?: string | null;
  rotation?: number;
  offsetX?: number;
  offsetY?: number;
  animState?: SpriteAnimState;
  animTime?: number;
  animProgress?: number;
  frameIndex?: number;
}

const DEFAULT_ANIM_FPS = 8;

function sanitizePosInt(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : undefined;
}

function sanitizeNonNegInt(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined;
}

function sanitizePosFinite(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
}

function normalizeAnimClip(clip: SpriteAnimClipSpec | undefined): NormalizedSpriteAnimClip | null {
  if (!clip || typeof clip !== 'object') return null;
  const frames = sanitizePosInt(clip.frames);
  if (!frames) return null;
  const out: NormalizedSpriteAnimClip = {
    frames,
    fps: sanitizePosFinite(clip.fps) ?? DEFAULT_ANIM_FPS,
    row: sanitizeNonNegInt(clip.row) ?? 0,
    startFrame: sanitizeNonNegInt(clip.startFrame) ?? 0,
    loop: clip.loop !== false
  };
  if (typeof clip.src === 'string') {
    const trimmed = clip.src.trim();
    if (trimmed) out.src = trimmed;
  }
  const fw = sanitizePosInt(clip.frameWidth);
  if (fw !== undefined) out.frameWidth = fw;
  const fh = sanitizePosInt(clip.frameHeight);
  if (fh !== undefined) out.frameHeight = fh;
  return out;
}

export function normalizeSpriteSpec(
  spec: SpriteAssetSpec | undefined
): NormalizedSpriteSpec | null {
  if (!spec) return null;
  if (typeof spec === 'string') {
    const trimmed = spec.trim();
    if (!trimmed) return null;
    return {
      src: trimmed,
      scale: 1,
      offsetY: 0,
      flipDefault: false,
      pixelArt: false
    };
  }
  const trimmed = spec.src?.trim();
  if (!trimmed) return null;
  const out: NormalizedSpriteSpec = {
    src: trimmed,
    scale:
      typeof spec.scale === 'number' && Number.isFinite(spec.scale) && spec.scale > 0
        ? spec.scale
        : 1,
    offsetY: typeof spec.offsetY === 'number' && Number.isFinite(spec.offsetY) ? spec.offsetY : 0,
    flipDefault: Boolean(spec.flipDefault),
    pixelArt: Boolean(spec.pixelArt)
  };
  const frames = sanitizePosInt(spec.frames);
  if (frames !== undefined) out.frames = frames;
  const fps = sanitizePosFinite(spec.fps);
  if (fps !== undefined) out.fps = fps;
  const fw = sanitizePosInt(spec.frameWidth);
  if (fw !== undefined) out.frameWidth = fw;
  const fh = sanitizePosInt(spec.frameHeight);
  if (fh !== undefined) out.frameHeight = fh;
  const rows = sanitizePosInt(spec.rows);
  if (rows !== undefined) out.rows = rows;
  if (spec.animations && typeof spec.animations === 'object') {
    const anims: Partial<Record<SpriteAnimState, NormalizedSpriteAnimClip>> = {};
    let count = 0;
    for (const [k, raw] of Object.entries(spec.animations)) {
      const normalized = normalizeAnimClip(raw);
      if (normalized) {
        anims[k as SpriteAnimState] = normalized;
        count++;
      }
    }
    if (count > 0) {
      out.animations = anims;
    }
  }
  return out;
}

const ANIM_FALLBACK_ORDER: Record<SpriteAnimState, readonly SpriteAnimState[]> = {
  dash: ['dash', 'walk', 'idle'],
  attack: ['attack', 'idle', 'walk'],
  walk: ['walk', 'idle'],
  idle: ['idle', 'walk']
};

export function resolveSpriteAnimClip(
  norm: NormalizedSpriteSpec,
  state?: SpriteAnimState
): NormalizedSpriteAnimClip | null {
  if (!norm.animations) return null;
  const order = ANIM_FALLBACK_ORDER[state ?? 'idle'];
  for (const candidate of order) {
    const clip = norm.animations[candidate];
    if (clip) return clip;
  }
  return null;
}

export function resolveSpriteFrameRect(
  norm: NormalizedSpriteSpec,
  imgWidth: number,
  imgHeight: number,
  clip: NormalizedSpriteAnimClip | null,
  opts?: DrawSpriteOptions
): SpriteFrameRect {
  const frameCount = clip?.frames ?? norm.frames ?? 1;
  const fps = clip?.fps ?? norm.fps ?? DEFAULT_ANIM_FPS;
  const loop = clip?.loop ?? true;
  const startCol = clip?.startFrame ?? 0;
  const row = clip?.row ?? 0;

  let frameIndex = 0;
  if (frameCount > 1) {
    if (opts?.frameIndex !== undefined && Number.isFinite(opts.frameIndex)) {
      frameIndex = ((Math.floor(opts.frameIndex) % frameCount) + frameCount) % frameCount;
    } else if (!loop && opts?.animProgress !== undefined && Number.isFinite(opts.animProgress)) {
      const p = Math.max(0, Math.min(0.9999, opts.animProgress));
      frameIndex = Math.floor(p * frameCount);
    } else {
      const raw = Math.floor(Math.max(0, opts?.animTime ?? 0) * fps);
      frameIndex = loop ? raw % frameCount : Math.min(frameCount - 1, raw);
    }
  }

  const usesSeparateFile = Boolean(clip?.src && clip.src !== norm.src);
  const sharedClips = norm.animations
    ? Object.values(norm.animations).filter(
        (c): c is NormalizedSpriteAnimClip => Boolean(c && (!c.src || c.src === norm.src))
      )
    : [];

  let totalRows = 1;
  if (usesSeparateFile) {
    totalRows = row + 1;
  } else if (norm.rows !== undefined) {
    totalRows = norm.rows;
  } else {
    for (const c of sharedClips) {
      if (c.row + 1 > totalRows) totalRows = c.row + 1;
    }
  }

  let maxCols = Math.max(1, startCol + frameCount);
  if (!usesSeparateFile) {
    if (norm.frames !== undefined && norm.frames > maxCols) maxCols = norm.frames;
    for (const c of sharedClips) {
      const end = c.startFrame + c.frames;
      if (end > maxCols) maxCols = end;
    }
  }

  const srcW = Math.max(
    1,
    Math.min(imgWidth, clip?.frameWidth ?? norm.frameWidth ?? imgWidth / Math.max(1, maxCols))
  );
  const srcH = Math.max(
    1,
    Math.min(imgHeight, clip?.frameHeight ?? norm.frameHeight ?? imgHeight / Math.max(1, totalRows))
  );
  const srcX = Math.max(0, Math.min(imgWidth - srcW, (startCol + frameIndex) * srcW));
  const srcY = Math.max(0, Math.min(imgHeight - srcH, row * srcH));

  return { srcX, srcY, srcW, srcH, frameIndex, frameCount };
}

export function createEmptyManifest(): AssetManifest {
  return {
    version: 1,
    sprites: {},
    textures: {},
    icons: {},
    portraits: {},
    ui: {},
    audio: {}
  };
}

export class AssetManager {
  private manifest: AssetManifest = createEmptyManifest();
  private images = new Map<string, HTMLImageElement>();
  private failed = new Set<string>();
  private patterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern | null>>();
  private tintCanvas: HTMLCanvasElement | null = null;
  private tintCtx: CanvasRenderingContext2D | null = null;

  getManifest(): AssetManifest {
    return this.manifest;
  }

  applyManifest(manifest: AssetManifest): void {
    this.manifest = {
      version: typeof manifest.version === 'number' ? manifest.version : 1,
      assetRevision: manifest.assetRevision,
      sprites: manifest.sprites ?? {},
      textures: manifest.textures ?? {},
      icons: manifest.icons ?? {},
      portraits: manifest.portraits ?? {},
      ui: manifest.ui ?? {},
      audio: manifest.audio ?? {}
    };
  }

  async loadManifest(url = './assets/manifest.json'): Promise<AssetManifest> {
    if (typeof fetch !== 'function') {
      return this.manifest;
    }
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) return this.manifest;
      const data = (await res.json()) as AssetManifest;
      if (data && typeof data === 'object') {
        this.applyManifest(data);
      }
    } catch {
      // Keep empty manifest & procedural fallbacks when absent/offline
    }
    return this.manifest;
  }

  getImage(src: string | undefined): HTMLImageElement | null {
    if (!src || !src.trim()) return null;
    if (typeof Image === 'undefined') return null;
    const key = src.trim();
    if (this.failed.has(key)) return null;

    let img = this.images.get(key);
    if (!img) {
      img = new Image();
      img.decoding = 'async';
      img.onerror = () => {
        this.failed.add(key);
      };
      const rev = this.manifest.assetRevision;
      if (rev !== undefined && !key.startsWith('data:')) {
        const sep = key.includes('?') ? '&' : '?';
        img.src = `${key}${sep}v=${encodeURIComponent(String(rev))}`;
      } else {
        img.src = key;
      }
      this.images.set(key, img);
      return null;
    }
    if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      return img;
    }
    return null;
  }

  getPattern(ctx: CanvasRenderingContext2D, src: string | undefined): CanvasPattern | null {
    if (!src) return null;
    const img = this.getImage(src);
    if (!img) return null;

    let map = this.patterns.get(ctx);
    if (!map) {
      map = new Map();
      this.patterns.set(ctx, map);
    }
    if (map.has(src)) {
      return map.get(src) ?? null;
    }
    const pattern = ctx.createPattern(img, 'repeat');
    map.set(src, pattern);
    return pattern;
  }

  private getTintScratch(w: number, h: number): {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
  } | null {
    if (typeof document === 'undefined') return null;
    if (!this.tintCanvas) {
      this.tintCanvas = document.createElement('canvas');
      this.tintCtx = this.tintCanvas.getContext('2d');
    }
    if (!this.tintCanvas || !this.tintCtx) return null;
    const tw = Math.max(1, Math.ceil(w));
    const th = Math.max(1, Math.ceil(h));
    if (this.tintCanvas.width < tw) this.tintCanvas.width = tw;
    if (this.tintCanvas.height < th) this.tintCanvas.height = th;
    return { canvas: this.tintCanvas, ctx: this.tintCtx };
  }

  /**
   * Draw an upright 2.5D sprite bottom-center anchored at `(sx, sy)`.
   * Returns `true` if the image was ready and drawn, or `false` to fall back to procedural art.
   */
  drawSprite25D(
    ctx: CanvasRenderingContext2D,
    spec: SpriteAssetSpec | undefined,
    sx: number,
    sy: number,
    targetHeight: number,
    flipX = false,
    opts?: DrawSpriteOptions
  ): boolean {
    const norm = normalizeSpriteSpec(spec);
    if (!norm) return false;

    const clip = resolveSpriteAnimClip(norm, opts?.animState);
    let effectiveClip = clip;
    let img: HTMLImageElement | null = null;
    if (clip?.src && clip.src !== norm.src) {
      img = this.getImage(clip.src);
      if (!img) {
        effectiveClip = null;
      }
    }
    if (!img) {
      img = this.getImage(norm.src);
    }
    if (!img) return false;

    const rect = resolveSpriteFrameRect(norm, img.naturalWidth, img.naturalHeight, effectiveClip, opts);
    const aspect = rect.srcW / Math.max(1, rect.srcH);
    const drawH = Math.max(1, targetHeight * norm.scale * (opts?.scaleY ?? 1));
    const drawW = Math.max(1, drawH * aspect * (opts?.scaleX ?? 1));
    const shouldFlip = flipX !== norm.flipDefault;
    const anchorY = sy + norm.offsetY * (targetHeight / 32);

    ctx.save();
    if (opts?.alpha !== undefined && opts.alpha < 1) {
      ctx.globalAlpha *= opts.alpha;
    }
    if (norm.pixelArt) {
      ctx.imageSmoothingEnabled = false;
    }
    ctx.translate(sx + (opts?.offsetX ?? 0), anchorY + (opts?.offsetY ?? 0));
    if (opts?.rotation) {
      ctx.rotate(opts.rotation);
    }
    if (shouldFlip) {
      ctx.scale(-1, 1);
    }

    if (opts?.hitFlash || opts?.tintColor) {
      const sw = Math.max(1, Math.ceil(rect.srcW));
      const sh = Math.max(1, Math.ceil(rect.srcH));
      const scratch = this.getTintScratch(sw, sh);
      if (scratch) {
        const sCtx = scratch.ctx;
        sCtx.globalCompositeOperation = 'source-over';
        sCtx.clearRect(0, 0, sw, sh);
        sCtx.drawImage(img, rect.srcX, rect.srcY, rect.srcW, rect.srcH, 0, 0, sw, sh);
        sCtx.globalCompositeOperation = 'source-in';
        sCtx.fillStyle = opts.hitFlash ? '#ffffff' : (opts.tintColor ?? '#ffffff');
        sCtx.fillRect(0, 0, sw, sh);
        sCtx.globalCompositeOperation = 'source-over';
        if (!opts.hitFlash && opts.tintColor) {
          ctx.drawImage(img, rect.srcX, rect.srcY, rect.srcW, rect.srcH, -drawW * 0.5, -drawH, drawW, drawH);
          ctx.globalAlpha *= 0.35;
        }
        ctx.drawImage(scratch.canvas, 0, 0, sw, sh, -drawW * 0.5, -drawH, drawW, drawH);
      } else {
        ctx.drawImage(img, rect.srcX, rect.srcY, rect.srcW, rect.srcH, -drawW * 0.5, -drawH, drawW, drawH);
      }
    } else {
      ctx.drawImage(img, rect.srcX, rect.srcY, rect.srcW, rect.srcH, -drawW * 0.5, -drawH, drawW, drawH);
    }

    ctx.restore();
    return true;
  }

  // ---- Priority Resolvers (Registry def overrides manifest) ----

  resolveTrainerSprite(trainerId: TrainerId): SpriteAssetSpec | undefined {
    const def = getTrainerDef(trainerId);
    return def?.sprite ?? this.manifest.sprites?.trainers?.[trainerId];
  }

  resolveCompanionSprite(
    speciesId: string,
    stage: 1 | 2 | 3,
    branch?: EvolutionBranch
  ): SpriteAssetSpec | undefined {
    const m = this.manifest.sprites?.companions;
    let regSprites;
    try {
      regSprites = getSpeciesDef(speciesId).sprites;
    } catch {
      regSprites = undefined;
    }

    if (stage === 3 && branch === 'b') {
      return (
        regSprites?.stage3Alt ??
        m?.[`${speciesId}_stage3_b`] ??
        regSprites?.stage3 ??
        m?.[`${speciesId}_stage3`] ??
        regSprites?.stage2 ??
        m?.[`${speciesId}_stage2`] ??
        regSprites?.stage1 ??
        m?.[`${speciesId}_stage1`] ??
        m?.[speciesId]
      );
    }
    if (stage === 3) {
      return (
        regSprites?.stage3 ??
        m?.[`${speciesId}_stage3`] ??
        regSprites?.stage2 ??
        m?.[`${speciesId}_stage2`] ??
        regSprites?.stage1 ??
        m?.[`${speciesId}_stage1`] ??
        m?.[speciesId]
      );
    }
    if (stage === 2) {
      return (
        regSprites?.stage2 ??
        m?.[`${speciesId}_stage2`] ??
        regSprites?.stage1 ??
        m?.[`${speciesId}_stage1`] ??
        m?.[speciesId]
      );
    }
    return regSprites?.stage1 ?? m?.[`${speciesId}_stage1`] ?? m?.[speciesId];
  }

  resolveEnemySprite(archetype: EnemyArchetype): SpriteAssetSpec | undefined {
    let def;
    try {
      def = getEnemyDef(archetype);
    } catch {
      def = undefined;
    }
    return def?.sprite ?? this.manifest.sprites?.enemies?.[archetype];
  }

  resolveObstacleSprite(
    biomeId: BiomeId | undefined,
    kind: ObstacleKind,
    variant?: number
  ): SpriteAssetSpec | undefined {
    const obstacles = this.manifest.sprites?.obstacles;
    if (biomeId) {
      try {
        const biome = getBiomeDef(biomeId);
        const byBiome = biome.obstacleSprites?.[kind];
        if (byBiome) return byBiome;
      } catch {
        // ignore unknown biome
      }
      if (variant !== undefined) {
        const v = ((Math.floor(variant) % 3) + 3) % 3;
        const v2 = v % 2;
        const exact = obstacles?.[`${biomeId}_${kind}_${v}`];
        if (exact) return exact;
        if (v === 0 && obstacles?.[`${biomeId}_${kind}`]) {
          return obstacles[`${biomeId}_${kind}`];
        }
        const pair = obstacles?.[`${biomeId}_${kind}_${v2}`];
        if (pair) return pair;
      }
      const mBiome = obstacles?.[`${biomeId}_${kind}`];
      if (mBiome) return mBiome;
    }
    if (variant !== undefined) {
      const v = ((Math.floor(variant) % 3) + 3) % 3;
      const v2 = v % 2;
      const gExact = obstacles?.[`${kind}_${v}`];
      if (gExact) return gExact;
      if (v === 0 && obstacles?.[kind]) {
        return obstacles[kind];
      }
      const gPair = obstacles?.[`${kind}_${v2}`];
      if (gPair) return gPair;
    }
    return obstacles?.[kind];
  }

  resolveScenicSprite(kind: string, biomeId?: BiomeId): SpriteAssetSpec | undefined {
    const scenic = this.manifest.sprites?.scenic;
    if (!scenic) return undefined;
    if (biomeId && scenic[`${biomeId}_${kind}`]) {
      return scenic[`${biomeId}_${kind}`];
    }
    return scenic[kind];
  }

  resolveCampPropSprite(kind: string): SpriteAssetSpec | undefined {
    return this.manifest.sprites?.campProps?.[kind];
  }

  resolveCampStructureSprite(kind: CampStructure['kind']): SpriteAssetSpec | undefined {
    const upgradeDef = getCampUpgradeDef(kind);
    return upgradeDef?.structureSprite ?? this.manifest.sprites?.campStructures?.[kind];
  }

  resolveShrineSprite(element: ElementType): SpriteAssetSpec | undefined {
    return (
      this.manifest.sprites?.shrines?.[element] ?? this.manifest.sprites?.shrines?.default
    );
  }

  resolvePickupSprite(kind: PickupKind): SpriteAssetSpec | undefined {
    const def = getPickupDef(kind);
    return def?.sprite ?? this.manifest.sprites?.pickups?.[kind];
  }

  resolveDayEventSprite(kind: DayEventKind): SpriteAssetSpec | undefined {
    const def = getDayEventDef(kind);
    return def?.sprite ?? this.manifest.sprites?.dayEvents?.[kind];
  }

  resolveBiomeGroundTexture(biomeId: BiomeId): string | undefined {
    try {
      const def = getBiomeDef(biomeId);
      if (def.groundTexture) return def.groundTexture;
    } catch {
      // ignore unknown biome
    }
    return this.manifest.textures?.biomeGround?.[biomeId];
  }

  resolveBiomeOuterTexture(biomeId: BiomeId): string | undefined {
    try {
      const def = getBiomeDef(biomeId);
      if (def.outerTexture) return def.outerTexture;
    } catch {
      // ignore unknown biome
    }
    return this.manifest.textures?.biomeOuter?.[biomeId];
  }

  resolveIcon(category: IconCategory, id: string): string | undefined {
    if (category === 'elements') {
      return getElementDef(id)?.icon ?? this.manifest.icons?.elements?.[id];
    }
    if (category === 'relics') {
      return getRelicDef(id)?.icon ?? this.manifest.icons?.relics?.[id];
    }
    if (category === 'campUpgrades') {
      return getCampUpgradeDef(id)?.icon ?? this.manifest.icons?.campUpgrades?.[id];
    }
    if (category === 'pickups') {
      return getPickupDef(id)?.icon ?? this.manifest.icons?.pickups?.[id];
    }
    if (category === 'trainers') {
      return getTrainerDef(id)?.icon ?? this.manifest.icons?.trainers?.[id];
    }
    if (category === 'species') {
      try {
        return getSpeciesDef(id).sprites?.icon ?? this.manifest.icons?.species?.[id];
      } catch {
        return this.manifest.icons?.species?.[id];
      }
    }
    if (category === 'enemies') {
      try {
        return getEnemyDef(id).icon ?? this.manifest.icons?.enemies?.[id];
      } catch {
        return this.manifest.icons?.enemies?.[id];
      }
    }
    return undefined;
  }

  resolvePortrait(category: PortraitCategory, id: string): string | undefined {
    if (category === 'trainers') {
      return getTrainerDef(id)?.portrait ?? this.manifest.portraits?.trainers?.[id];
    }
    if (category === 'dayEvents') {
      return getDayEventDef(id)?.portrait ?? this.manifest.portraits?.dayEvents?.[id];
    }
    if (category === 'species') {
      try {
        return getSpeciesDef(id).sprites?.portrait ?? this.manifest.portraits?.species?.[id];
      } catch {
        return this.manifest.portraits?.species?.[id];
      }
    }
    if (category === 'enemies') {
      try {
        return getEnemyDef(id).portrait ?? this.manifest.portraits?.enemies?.[id];
      } catch {
        return this.manifest.portraits?.enemies?.[id];
      }
    }
    return undefined;
  }

  resolveUiAsset(key: string): string | undefined {
    return this.manifest.ui?.[key];
  }

  resolveAudioConfig(): AudioAssetManifest | undefined {
    return this.manifest.audio;
  }
}

export const assetManager = new AssetManager();
