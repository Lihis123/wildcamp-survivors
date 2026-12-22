import { afterEach, describe, expect, it } from 'vitest';
import manifestJson from '../../../public/assets/manifest.json';
import { SoundEngine } from '../../audio/soundEngine';
import {
  createRegistrySnapshot,
  defineEnemy,
  defineRelic,
  defineSpecies,
  getSpeciesDef,
  restoreRegistrySnapshot,
  validateRegistry
} from '../../content/index';
import {
  AssetManager,
  normalizeSpriteSpec,
  resolveSpriteAnimClip,
  resolveSpriteFrameRect,
  type AssetManifest
} from '../assets';

describe('AssetGen pipeline preparation', () => {
  const baseline = createRegistrySnapshot();

  afterEach(() => {
    restoreRegistrySnapshot(baseline);
  });

  it('normalizes string and object SpriteAssetSpecs safely', () => {
    expect(normalizeSpriteSpec(undefined)).toBeNull();
    expect(normalizeSpriteSpec('   ')).toBeNull();
    expect(normalizeSpriteSpec('./assets/a.png')).toEqual({
      src: './assets/a.png',
      scale: 1,
      offsetY: 0,
      flipDefault: false,
      pixelArt: false
    });
    expect(
      normalizeSpriteSpec({
        src: ' ./assets/b.png ',
        scale: 1.25,
        offsetY: -4,
        flipDefault: true,
        pixelArt: true
      })
    ).toEqual({
      src: './assets/b.png',
      scale: 1.25,
      offsetY: -4,
      flipDefault: true,
      pixelArt: true
    });
    expect(normalizeSpriteSpec({ src: './assets/c.png', scale: -2 })?.scale).toBe(1);
    expect(normalizeSpriteSpec({ src: '  ' })).toBeNull();
  });

  it('resolves assets from manifest and lets registry definitions take precedence', () => {
    const assets = new AssetManager();
    assets.applyManifest({
      version: 1,
      sprites: {
        trainers: { ranger: './assets/sprites/trainers/ranger.png' },
        companions: {
          emberkit_stage1: './assets/sprites/companions/emberkit_1.png',
          emberkit_stage3_b: './assets/sprites/companions/emberkit_3b.png'
        },
        enemies: { swarmer: './assets/sprites/enemies/manifest_swarmer.png' },
        obstacles: {
          tree: './assets/sprites/obstacles/generic_tree.png',
          ashen_tree: './assets/sprites/obstacles/ashen_tree.png'
        },
        campStructures: { watchtower: './assets/sprites/camp/watchtower.png' },
        shrines: {
          default: './assets/sprites/shrines/default.png',
          fire: './assets/sprites/shrines/fire.png'
        },
        pickups: { timber: './assets/sprites/pickups/timber.png' },
        dayEvents: { merchant: './assets/sprites/events/merchant.png' }
      },
      textures: {
        biomeGround: { woodland: './assets/textures/woodland_ground.png' },
        biomeOuter: { woodland: './assets/textures/woodland_outer.png' }
      },
      icons: {
        relics: { ember_charm: './assets/icons/manifest_ember_charm.png' }
      },
      portraits: {
        trainers: { ranger: './assets/portraits/ranger.png' }
      },
      ui: {
        title_logo: './assets/ui/title_logo.png'
      },
      audio: {
        sfx: { hit_enemy: './assets/audio/sfx/hit.mp3' },
        music: { day: './assets/audio/music/day.mp3' }
      }
    });

    expect(assets.resolveTrainerSprite('ranger')).toBe('./assets/sprites/trainers/ranger.png');
    expect(assets.resolveCompanionSprite('emberkit', 1)).toBe('./assets/sprites/companions/emberkit_1.png');
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/sprites/companions/emberkit_3b.png');
    expect(assets.resolveObstacleSprite('woodland', 'tree')).toBe('./assets/sprites/obstacles/generic_tree.png');
    expect(assets.resolveObstacleSprite('ashen', 'tree')).toBe('./assets/sprites/obstacles/ashen_tree.png');
    expect(assets.resolveShrineSprite('fire')).toBe('./assets/sprites/shrines/fire.png');
    expect(assets.resolveShrineSprite('water')).toBe('./assets/sprites/shrines/default.png');
    expect(assets.resolveBiomeGroundTexture('woodland')).toBe('./assets/textures/woodland_ground.png');
    expect(assets.resolveBiomeOuterTexture('woodland')).toBe('./assets/textures/woodland_outer.png');
    expect(assets.resolveUiAsset('title_logo')).toBe('./assets/ui/title_logo.png');
    expect(assets.resolvePortrait('trainers', 'ranger')).toBe('./assets/portraits/ranger.png');
    expect(assets.resolveAudioConfig()?.sfx?.hit_enemy).toBe('./assets/audio/sfx/hit.mp3');

    // Registry definition overrides manifest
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
      attackCooldown: 1,
      burstReward: 4,
      essenceReward: 4,
      cost: 1,
      minNight: 1,
      weight: 38,
      tags: ['swarm'],
      targetPriority: 'nearest_ally_or_camp',
      aggroRadius: 240,
      attackMode: 'melee',
      visual: { shape: 'wedge' },
      sprite: { src: './assets/sprites/enemies/registry_swarmer.png', scale: 1.1 }
    });
    expect(assets.resolveEnemySprite('swarmer')).toEqual({
      src: './assets/sprites/enemies/registry_swarmer.png',
      scale: 1.1
    });

    defineRelic({
      id: 'ember_charm',
      name: 'Ember Charm',
      description: 'Test',
      rarity: 'common',
      icon: './assets/icons/registry_ember_charm.png'
    });
    expect(assets.resolveIcon('relics', 'ember_charm')).toBe('./assets/icons/registry_ember_charm.png');

    // Species sprite fallback stays safe for species without sprites
    expect(getSpeciesDef('pebblefin').sprites).toBeUndefined();
    expect(assets.resolveCompanionSprite('pebblefin', 1)).toBeUndefined();
  });

  it('falls back safely in headless Node without Image/document/fetch errors', async () => {
    const assets = new AssetManager();
    expect(assets.getImage('./assets/nonexistent.png')).toBeNull();
    expect(
      assets.drawSprite25D({} as CanvasRenderingContext2D, './assets/missing.png', 0, 0, 32, false)
    ).toBe(false);
    expect(
      assets.getPattern({} as CanvasRenderingContext2D, './assets/missing_tile.png')
    ).toBeNull();

    const engine = new SoundEngine();
    expect(() => {
      engine.loadAudioManifest({
        sfx: { hit_enemy: './assets/audio/sfx/hit.mp3' },
        music: { day: './assets/audio/music/day.mp3', dusk: './assets/audio/music/dusk.mp3' }
      });
      engine.unlock();
      engine.setMusicPhase('DUSK', false);
      engine.playUiClick();
      engine.playUpgrade();
      engine.playVictory();
      engine.playGameOver();
      engine.dispose();
    }).not.toThrow();
  });

  it('ships a valid starter public/assets/manifest.json', () => {
    const parsed = manifestJson as AssetManifest;
    expect(parsed.version).toBe(1);
    expect(parsed.sprites).toBeDefined();
    expect(parsed.textures).toBeDefined();
    expect(parsed.icons).toBeDefined();
    expect(parsed.portraits).toBeDefined();
    expect(parsed.ui).toBeDefined();
    expect(parsed.audio).toBeDefined();
  });

  it('validates invalid SpriteAssetSpec entries in ContentRegistry', () => {
    defineRelic({
      id: 'bad_relic',
      name: 'Bad Relic',
      description: 'Broken icon',
      rarity: 'common',
      icon: '   '
    });
    defineEnemy({
      id: 'bad_enemy',
      archetype: 'bad_enemy',
      name: 'Bad Enemy',
      baseHp: 20,
      speed: 50,
      damage: 5,
      radius: 10,
      height: 20,
      attackRange: 20,
      attackCooldown: 1,
      burstReward: 1,
      essenceReward: 1,
      cost: 1,
      minNight: 2,
      weight: 1,
      tags: [],
      targetPriority: 'camp_only',
      aggroRadius: 0,
      attackMode: 'melee',
      visual: { shape: 'wedge' },
      sprite: { src: './assets/bad.png', scale: 0 }
    });

    const res = validateRegistry();
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('bad_relic'))).toBe(true);
    expect(res.errors.some((e) => e.includes('bad_enemy'))).toBe(true);
  });

  it('follows the full companion evolution fallback chain for stage 3 and branch b', () => {
    const assets = new AssetManager();

    // Base manifest with only speciesId fallback
    assets.applyManifest({
      version: 1,
      sprites: {
        companions: {
          emberkit: './assets/sp_base.png'
        }
      }
    });
    expect(assets.resolveCompanionSprite('emberkit', 3)).toBe('./assets/sp_base.png');
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/sp_base.png');

    // Add manifest stage1 -> stage3 & stage3_b pick it up
    assets.applyManifest({
      version: 1,
      sprites: {
        companions: {
          emberkit: './assets/sp_base.png',
          emberkit_stage1: './assets/m_s1.png'
        }
      }
    });
    expect(assets.resolveCompanionSprite('emberkit', 3)).toBe('./assets/m_s1.png');
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/m_s1.png');

    // Add registry stage1 -> overrides manifest stage1
    const baseSpecies = getSpeciesDef('emberkit');
    defineSpecies({
      ...baseSpecies,
      sprites: { stage1: './assets/reg_s1.png' }
    });
    expect(assets.resolveCompanionSprite('emberkit', 3)).toBe('./assets/reg_s1.png');
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/reg_s1.png');

    // Add manifest stage2 -> beats registry stage1 for stage 3 & 3b
    assets.applyManifest({
      version: 1,
      sprites: {
        companions: {
          emberkit: './assets/sp_base.png',
          emberkit_stage1: './assets/m_s1.png',
          emberkit_stage2: './assets/m_s2.png'
        }
      }
    });
    expect(assets.resolveCompanionSprite('emberkit', 3)).toBe('./assets/m_s2.png');
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/m_s2.png');

    // Add registry stage2 -> beats manifest stage2
    defineSpecies({
      ...baseSpecies,
      sprites: { stage1: './assets/reg_s1.png', stage2: './assets/reg_s2.png' }
    });
    expect(assets.resolveCompanionSprite('emberkit', 3)).toBe('./assets/reg_s2.png');
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/reg_s2.png');

    // Add manifest stage3 -> beats registry stage2 for stage 3 & 3b
    assets.applyManifest({
      version: 1,
      sprites: {
        companions: {
          emberkit: './assets/sp_base.png',
          emberkit_stage1: './assets/m_s1.png',
          emberkit_stage2: './assets/m_s2.png',
          emberkit_stage3: './assets/m_s3.png'
        }
      }
    });
    expect(assets.resolveCompanionSprite('emberkit', 3)).toBe('./assets/m_s3.png');
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/m_s3.png');

    // Add registry stage3 -> beats manifest stage3 for stage 3 & 3b
    defineSpecies({
      ...baseSpecies,
      sprites: {
        stage1: './assets/reg_s1.png',
        stage2: './assets/reg_s2.png',
        stage3: './assets/reg_s3.png'
      }
    });
    expect(assets.resolveCompanionSprite('emberkit', 3)).toBe('./assets/reg_s3.png');
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/reg_s3.png');

    // Add manifest stage3_b -> beats registry stage3 for branch b only
    assets.applyManifest({
      version: 1,
      sprites: {
        companions: {
          emberkit: './assets/sp_base.png',
          emberkit_stage1: './assets/m_s1.png',
          emberkit_stage2: './assets/m_s2.png',
          emberkit_stage3: './assets/m_s3.png',
          emberkit_stage3_b: './assets/m_s3b.png'
        }
      }
    });
    expect(assets.resolveCompanionSprite('emberkit', 3)).toBe('./assets/reg_s3.png');
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/m_s3b.png');

    // Add registry stage3Alt -> beats manifest stage3_b
    defineSpecies({
      ...baseSpecies,
      sprites: {
        stage1: './assets/reg_s1.png',
        stage2: './assets/reg_s2.png',
        stage3: './assets/reg_s3.png',
        stage3Alt: './assets/reg_s3b.png'
      }
    });
    expect(assets.resolveCompanionSprite('emberkit', 3, 'b')).toBe('./assets/reg_s3b.png');
  });

  it('resolves newly wired UI, element icon, trainer icon, event portrait, and enemy portrait slots', () => {
    const assets = new AssetManager();
    assets.applyManifest({
      version: 1,
      ui: {
        title_logo: './assets/ui/title_logo.png',
        title_bg: './assets/ui/title_bg.png'
      },
      icons: {
        elements: { fire: './assets/icons/el_fire.png' },
        trainers: { ranger: './assets/icons/tr_ranger.png' }
      },
      portraits: {
        dayEvents: { merchant: './assets/portraits/merchant.png' },
        enemies: { apex_overlord: './assets/portraits/apex_overlord.png' }
      }
    });

    expect(assets.resolveUiAsset('title_bg')).toBe('./assets/ui/title_bg.png');
    expect(assets.resolveIcon('elements', 'fire')).toBe('./assets/icons/el_fire.png');
    expect(assets.resolveIcon('trainers', 'ranger')).toBe('./assets/icons/tr_ranger.png');
    expect(assets.resolvePortrait('dayEvents', 'merchant')).toBe('./assets/portraits/merchant.png');
    expect(assets.resolvePortrait('enemies', 'apex_overlord')).toBe(
      './assets/portraits/apex_overlord.png'
    );
  });

  it('normalizes single-strip and multi-state animated SpriteAssetSpecs', () => {
    const strip = normalizeSpriteSpec({
      src: './assets/strip.png',
      frames: 4,
      fps: 10,
      frameWidth: 64,
      frameHeight: 64,
      pixelArt: true
    });
    expect(strip).toEqual({
      src: './assets/strip.png',
      scale: 1,
      offsetY: 0,
      flipDefault: false,
      pixelArt: true,
      frames: 4,
      fps: 10,
      frameWidth: 64,
      frameHeight: 64
    });

    const multi = normalizeSpriteSpec({
      src: './assets/base.png',
      rows: 2,
      animations: {
        idle: { frames: 2 },
        walk: { src: ' ./assets/walk.png ', frames: 4, fps: 12, row: 1, startFrame: 0, loop: true },
        attack: { frames: 0 } // invalid, ignored during normalization
      }
    });
    expect(multi?.rows).toBe(2);
    expect(multi?.animations).toEqual({
      idle: { frames: 2, fps: 8, row: 0, startFrame: 0, loop: true },
      walk: { src: './assets/walk.png', frames: 4, fps: 12, row: 1, startFrame: 0, loop: true }
    });

    // Invalid numeric fields are omitted
    const sanitized = normalizeSpriteSpec({
      src: './assets/bad_nums.png',
      frames: 0,
      fps: -5,
      rows: 1.5
    });
    expect(sanitized).toEqual({
      src: './assets/bad_nums.png',
      scale: 1,
      offsetY: 0,
      flipDefault: false,
      pixelArt: false
    });
  });

  it('validates invalid sprite-sheet and animation clip entries in ContentRegistry', () => {
    defineEnemy({
      id: 'bad_anim_enemy',
      archetype: 'bad_anim_enemy',
      name: 'Bad Anim Enemy',
      baseHp: 20,
      speed: 50,
      damage: 5,
      radius: 10,
      height: 20,
      attackRange: 20,
      attackCooldown: 1,
      burstReward: 1,
      essenceReward: 1,
      cost: 1,
      minNight: 2,
      weight: 1,
      tags: [],
      targetPriority: 'camp_only',
      aggroRadius: 0,
      attackMode: 'melee',
      visual: { shape: 'wedge' },
      sprite: {
        src: './assets/sheet.png',
        frames: 1.5,
        fps: 0,
        rows: 0,
        animations: {
          idle: { src: '   ', frames: 0, row: -1 }
        }
      }
    });

    const res = validateRegistry();
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('bad_anim_enemy') && e.includes('frames'))).toBe(true);
    expect(res.errors.some((e) => e.includes('bad_anim_enemy') && e.includes('fps'))).toBe(true);
    expect(res.errors.some((e) => e.includes('bad_anim_enemy') && e.includes('rows'))).toBe(true);
    expect(
      res.errors.some((e) => e.includes('bad_anim_enemy') && e.includes('animations.idle') && e.includes('src'))
    ).toBe(true);
    expect(
      res.errors.some((e) => e.includes('bad_anim_enemy') && e.includes('animations.idle') && e.includes('row'))
    ).toBe(true);
  });

  it('resolves animation clip fallback priorities and frame source rectangles', () => {
    const norm = normalizeSpriteSpec({
      src: './assets/sheet.png',
      animations: {
        idle: { row: 0, frames: 2, fps: 4 },
        walk: { row: 1, frames: 4, fps: 8 },
        attack: { row: 1, frames: 3, fps: 10, loop: false }
      }
    })!;

    // Fallback order: dash -> walk -> idle
    expect(resolveSpriteAnimClip(norm, 'dash')?.row).toBe(1);
    expect(resolveSpriteAnimClip(norm, 'dash')?.frames).toBe(4);
    expect(resolveSpriteAnimClip(norm, 'attack')?.loop).toBe(false);
    expect(resolveSpriteAnimClip(norm, 'walk')?.frames).toBe(4);
    expect(resolveSpriteAnimClip(norm, 'idle')?.frames).toBe(2);

    // Uneven multi-row sheet (2-frame idle + 4-frame walk in 256x128 -> 64x64 cells)
    const idleClip = resolveSpriteAnimClip(norm, 'idle')!;
    const idleRect = resolveSpriteFrameRect(norm, 256, 128, idleClip, { animTime: 0.3 });
    expect(idleRect).toEqual({
      srcX: 64,
      srcY: 0,
      srcW: 64,
      srcH: 64,
      frameIndex: 1,
      frameCount: 2
    });

    // One-shot animProgress clamping
    const atkClip = resolveSpriteAnimClip(norm, 'attack')!;
    expect(resolveSpriteFrameRect(norm, 256, 128, atkClip, { animProgress: 0 }).frameIndex).toBe(0);
    expect(resolveSpriteFrameRect(norm, 256, 128, atkClip, { animProgress: 0.5 }).frameIndex).toBe(1);
    expect(resolveSpriteFrameRect(norm, 256, 128, atkClip, { animProgress: 1.0 }).frameIndex).toBe(2);

    // Explicit frameIndex wraps cleanly (including negative indices)
    const walkClip = resolveSpriteAnimClip(norm, 'walk')!;
    expect(resolveSpriteFrameRect(norm, 256, 128, walkClip, { frameIndex: -1 }).frameIndex).toBe(3);
    expect(resolveSpriteFrameRect(norm, 256, 128, walkClip, { frameIndex: 5 }).frameIndex).toBe(1);

    // Single-frame static sprite
    const staticNorm = normalizeSpriteSpec('./assets/static.png')!;
    expect(resolveSpriteFrameRect(staticNorm, 100, 80, null)).toEqual({
      srcX: 0,
      srcY: 0,
      srcW: 100,
      srcH: 80,
      frameIndex: 0,
      frameCount: 1
    });
  });

  it('slices frames, preserves frame aspect ratio, applies transforms, and falls back while clip strips load', () => {
    const prevImage = globalThis.Image;
    const readySrcs = new Map<string, { w: number; h: number }>();

    class FakeImage {
      decoding = '';
      onerror: (() => void) | null = null;
      complete = false;
      naturalWidth = 0;
      naturalHeight = 0;
      private _src = '';
      get src() {
        return this._src;
      }
      set src(val: string) {
        this._src = val;
        const dims = readySrcs.get(val);
        if (dims) {
          this.complete = true;
          this.naturalWidth = dims.w;
          this.naturalHeight = dims.h;
        }
      }
    }

    globalThis.Image = FakeImage as unknown as typeof Image;
    try {
      const assets = new AssetManager();
      readySrcs.set('./assets/strip.png', { w: 256, h: 64 });
      readySrcs.set('./assets/base.png', { w: 64, h: 64 });

      const calls: {
        translate: [number, number][];
        rotate: number[];
        drawImage: unknown[][];
      } = { translate: [], rotate: [], drawImage: [] };

      const mockCtx = {
        globalAlpha: 1,
        imageSmoothingEnabled: true,
        save: () => {},
        restore: () => {},
        translate: (x: number, y: number) => calls.translate.push([x, y]),
        rotate: (rad: number) => calls.rotate.push(rad),
        scale: () => {},
        drawImage: (...args: unknown[]) => calls.drawImage.push(args)
      } as unknown as CanvasRenderingContext2D;

      // Prime image cache
      expect(assets.drawSprite25D(mockCtx, './assets/strip.png', 100, 200, 40)).toBe(false);

      // Draw frame 2 of a 4-frame 256x64 strip -> square 40x40 dest, srcX=128
      const ok = assets.drawSprite25D(
        mockCtx,
        { src: './assets/strip.png', frames: 4, fps: 8 },
        100,
        200,
        40,
        false,
        { animTime: 0.26, rotation: 0.15, offsetX: 4, offsetY: -2 }
      );
      expect(ok).toBe(true);
      expect(calls.translate[0]).toEqual([104, 198]);
      expect(calls.rotate[0]).toBeCloseTo(0.15, 5);
      expect(calls.drawImage[0]).toEqual([
        expect.anything(),
        128, // srcX (frame 2 * 64)
        0,   // srcY
        64,  // srcW
        64,  // srcH
        -20, // -drawW/2 (square aspect ratio preserved!)
        -40, // -drawH
        40,  // drawW
        40   // drawH
      ]);

      // Separate walk clip not loaded yet -> falls back to ready base.png
      const specWithSeparateClip = {
        src: './assets/base.png',
        animations: {
          walk: { src: './assets/walk_loading.png', frames: 4, fps: 10 }
        }
      };
      // Prime base.png
      assets.drawSprite25D(mockCtx, specWithSeparateClip, 50, 60, 32, false, { animState: 'idle' });
      calls.drawImage.length = 0;
      const fellBack = assets.drawSprite25D(mockCtx, specWithSeparateClip, 50, 60, 32, false, {
        animState: 'walk',
        animTime: 0.3
      });
      expect(fellBack).toBe(true);
      expect(calls.drawImage[0].slice(1, 5)).toEqual([0, 0, 64, 64]);
    } finally {
      globalThis.Image = prevImage;
    }
  });

  it('appends assetRevision query param when loading images for cache-busting', () => {
    const prevImage = globalThis.Image;
    const requestedSrcs: string[] = [];

    class RecordingImage {
      decoding = '';
      onerror: (() => void) | null = null;
      complete = false;
      naturalWidth = 0;
      naturalHeight = 0;
      private _src = '';
      get src() {
        return this._src;
      }
      set src(val: string) {
        this._src = val;
        requestedSrcs.push(val);
      }
    }

    globalThis.Image = RecordingImage as unknown as typeof Image;
    try {
      const assets = new AssetManager();
      assets.applyManifest({ version: 1, assetRevision: 2 });
      assets.getImage('./assets/textures/woodland_ground.png');
      assets.getImage('./assets/textures/woodland_outer.png?foo=1');
      assets.getImage('data:image/png;base64,AAAA');
      expect(requestedSrcs).toEqual([
        './assets/textures/woodland_ground.png?v=2',
        './assets/textures/woodland_outer.png?foo=1&v=2',
        'data:image/png;base64,AAAA'
      ]);
    } finally {
      globalThis.Image = prevImage;
    }
  });

  it('resolves multi-variant obstacle sprites, scenic props, and camp props with fallbacks', () => {
    const assets = new AssetManager();
    assets.applyManifest({
      version: 1,
      sprites: {
        obstacles: {
          tree: './assets/tree_generic.png',
          fen_tree: './assets/fen_tree_0.png',
          fen_tree_1: './assets/fen_tree_1.png',
          rock: './assets/rock_0.png',
          rock_1: './assets/rock_1.png',
          ashen_tree_0: './assets/ashen_tree_0.png',
          ashen_tree_1: './assets/ashen_tree_1.png'
        },
        scenic: {
          fern: './assets/scenic_fern.png',
          fen_fern: './assets/scenic_fen_fern.png'
        },
        campProps: {
          bench: './assets/prop_bench.png'
        }
      }
    });

    // Pairing unsuffixed variant 0 with _1 variant
    expect(assets.resolveObstacleSprite('fen', 'tree', 0)).toBe('./assets/fen_tree_0.png');
    expect(assets.resolveObstacleSprite('fen', 'tree', 1)).toBe('./assets/fen_tree_1.png');
    expect(assets.resolveObstacleSprite('fen', 'tree', 2)).toBe('./assets/fen_tree_0.png');
    // Generic rock pairing
    expect(assets.resolveObstacleSprite('woodland', 'rock', 0)).toBe('./assets/rock_0.png');
    expect(assets.resolveObstacleSprite('woodland', 'rock', 1)).toBe('./assets/rock_1.png');
    // Biome suffixed variants
    expect(assets.resolveObstacleSprite('ashen', 'tree', 0)).toBe('./assets/ashen_tree_0.png');
    expect(assets.resolveObstacleSprite('ashen', 'tree', 1)).toBe('./assets/ashen_tree_1.png');
    // Scenic & camp props
    expect(assets.resolveScenicSprite('fern', 'fen')).toBe('./assets/scenic_fen_fern.png');
    expect(assets.resolveScenicSprite('fern', 'woodland')).toBe('./assets/scenic_fern.png');
    expect(assets.resolveScenicSprite('missing', 'woodland')).toBeUndefined();
    expect(assets.resolveCampPropSprite('bench')).toBe('./assets/prop_bench.png');
    expect(assets.resolveCampPropSprite('missing')).toBeUndefined();
  });
});
