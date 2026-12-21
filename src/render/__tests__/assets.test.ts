import { afterEach, describe, expect, it } from 'vitest';
import manifestJson from '../../../public/assets/manifest.json';
import { SoundEngine } from '../../audio/soundEngine';
import {
  createRegistrySnapshot,
  defineEnemy,
  defineRelic,
  getSpeciesDef,
  restoreRegistrySnapshot,
  validateRegistry
} from '../../content/index';
import { AssetManager, normalizeSpriteSpec, type AssetManifest } from '../assets';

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
});
