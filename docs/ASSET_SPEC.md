# Wildcamp Survivors — AssetGen Specification

This project is pre-wired for external **2.5D RGBA PNG sprites/props**, **seamless biome tile textures**, **UI icons/portraits**, and **MP3 SFX/music**. Every asset is optional: missing entries automatically fall back to the built-in procedural Canvas 2D vector art and WebAudio synthesizer with zero errors.

> **Unsupported formats for gameplay:** `.glb` (Canvas 2D engine, no WebGL/Three.js) and `.mp4` (no alpha channel for battlefield units; only usable as optional non-interactive backdrops).

---

## 1. Directory Hygiene
- Keep AssetGen workspace files (`assetgen_job.yaml`, `subjects/`, `sheet.png`, raw `generated/`) inside **`assets_src/`** (gitignored, not bundled by Vite).
- Copy **approved final outputs only** into **`public/assets/`** and register paths in [`public/assets/manifest.json`](../public/assets/manifest.json) (or directly on content definitions in `src/content/` / `src/content/packs/*.ts`).
- `vite build` copies `public/assets/` verbatim to `dist/assets/`.

Suggested layout under `public/assets/`:
```text
public/assets/
  manifest.json
  sprites/
    trainers/       # 256×256 RGBA
    companions/     # 256×256 RGBA (stage1 / stage2 / stage3 / stage3_b)
    enemies/        # 256×256 regular, 512×512 bosses (neutral-toned base!)
    obstacles/      # 256×256 RGBA
    camp/           # 256×256 RGBA (campfire base, tent, crates, palisade, watchtower, totem, lantern, banner)
    shrines/        # 256×256 RGBA
    pickups/        # 128×128 RGBA
    events/         # 256×256 RGBA
  textures/         # 512×512 or 1024×1024 seamless RGB PNG tiles
  icons/            # 128×128 or 256×256 RGBA PNG
  portraits/        # 3:4 RGBA/RGB PNG (e.g. 384×512)
  ui/               # logo.png (RGBA), title_bg.png (16:9)
  audio/
    sfx/            # .mp3 (normalised to -1.0 dBFS)
    music/          # .mp3 seamless loops
```

---

## 2. Mandatory Framing Rules (Matches `GROUND_TILT = 0.72`)
Include these conventions in your shared `style` anchor and sprite presets:
1. **Camera angle:** Slightly elevated **3/4 top-down 2.5D view** (paper-cutout diorama style), not side-scroller flat and not strict 90° top-down.
2. **Facing direction:** All trainers, companions, and enemies **face right** (the renderer mirrors X automatically when moving left; or set `flipDefault: true` in a sprite spec).
3. **No baked shadows:** Prompt *"no ground shadow, no drop shadow"*. The engine draws dynamic `drawGroundShadow()` ellipses that scale with jump/hover height `z`.
4. **Tight trim RGBA:** Use AssetGen `remove_bg` + `trim` so sprites sit cleanly on their bottom-center foot anchor `(sx, sy)`.
5. **Neutral-toned enemies:** Enemies can spawn in any element (`fire`, `water`, `grass`, `electric`, `earth`). Generate **1 neutral sprite per archetype/boss** (9 total) rather than 45 variants; the engine renders the element badge and status tint automatically.
6. **Keep dynamic overlays engine-driven:** Do not bake HP bars, shields, windup rings, shrine progress rings, or campfire flames into sprites.

---

## 3. Recommended Runtime Resolutions
| Category | AssetGen Preset | Recommended Final Size |
|---|---|---|
| Trainers / Companions / Regular Enemies | `subject-sprite` / `sprite` | `256×256` RGBA |
| Bosses | `subject-sprite` / `sprite` | `512×512` RGBA |
| Obstacles / Camp Structures / Shrines / Events | `item` / `subject-item` | `256×256` RGBA |
| Pickups | `item` | `128×128` RGBA |
| Seamless Biome Ground/Outer Tiles | `texture` | `512×512` or `1024×1024` RGB |
| UI Icons (Relics, Camp Upgrades, Elements, Species) | `icon` | `128×128` or `256×256` RGBA |
| Portraits | `portrait` / `subject-portrait` | `384×512` (3:4) |
| Title Logo | `logo` | `1024×512` RGBA |
| Audio SFX | `sfx` | `.mp3` |
| Music Loops | `music` / `ambience` | `.mp3` |

---

## 4. `manifest.json` Schema Example
String values are shorthand for `{ "src": "..." }`. Object values support tuning without touching code:
```json
{
  "version": 1,
  "sprites": {
    "trainers": { "ranger": "./assets/sprites/trainers/ranger.png" },
    "companions": {
      "emberkit_stage1": { "src": "./assets/sprites/companions/emberkit_1.png", "scale": 1.0, "offsetY": 0, "flipDefault": false, "pixelArt": false }
    },
    "enemies": { "swarmer": "./assets/sprites/enemies/swarmer.png" },
    "obstacles": { "tree": "./assets/sprites/obstacles/tree.png", "ashen_rock": "./assets/sprites/obstacles/ashen_rock.png" },
    "campStructures": { "watchtower": "./assets/sprites/camp/watchtower.png" },
    "shrines": { "default": "./assets/sprites/shrines/default.png", "fire": "./assets/sprites/shrines/fire.png" },
    "pickups": { "timber": "./assets/sprites/pickups/timber.png" },
    "dayEvents": { "merchant": "./assets/sprites/events/merchant.png" }
  },
  "textures": {
    "biomeGround": { "woodland": "./assets/textures/woodland_ground.png" },
    "biomeOuter": { "woodland": "./assets/textures/woodland_outer.png" }
  },
  "icons": {
    "elements": { "fire": "./assets/icons/el_fire.png" },
    "species": { "emberkit": "./assets/icons/emberkit.png" },
    "relics": { "ember_charm": "./assets/icons/relic_ember_charm.png" },
    "campUpgrades": { "palisade": "./assets/icons/camp_palisade.png" }
  },
  "portraits": {
    "trainers": { "ranger": "./assets/portraits/ranger.png" },
    "enemies": { "apex_overlord": "./assets/portraits/apex_overlord.png" },
    "dayEvents": { "merchant": "./assets/portraits/merchant.png" }
  },
  "ui": {
    "title_logo": "./assets/ui/title_logo.png"
  },
  "audio": {
    "sfx": {
      "hit_enemy": "./assets/audio/sfx/hit_enemy.mp3",
      "kill": "./assets/audio/sfx/kill.mp3",
      "burst": "./assets/audio/sfx/burst.mp3"
    },
    "music": {
      "title": "./assets/audio/music/title.mp3",
      "day": "./assets/audio/music/day.mp3",
      "dusk": "./assets/audio/music/dusk.mp3",
      "night": "./assets/audio/music/night.mp3"
    }
  }
}
```
Registry definitions (`src/content/defaultContent.ts` or any pack in `src/content/packs/*.ts`) can also declare `sprite`, `sprites`, `icon`, `portrait`, `groundTexture`, `outerTexture`, `obstacleSprites`, and `structureSprite` directly; **registry fields take precedence over `manifest.json`**.

---

## 5. Complete Asset ID Reference

### Elements (6)
`fire`, `water`, `grass`, `electric`, `earth`, `neutral`

### Trainers (4)
`ranger`, `pyromancer`, `warden`, `tempest`

### Companion Species (10 — each supports `stage1`, `stage2`, `stage3`, `stage3_b` / `stage3Alt`, plus `icon` & `portrait`)
| ID | Element | Role | Stage 1 | Stage 2 | Stage 3 (A) | Stage 3 (B) |
|---|---|---|---|---|---|---|
| `emberkit` | `fire` | `ranged` | Emberkit | Flarelynx | Solarion | Pyroclast |
| `pebblefin` | `water` | `striker` | Pebblefin | Tideclaw | Leviadon | Maelstrom |
| `sproutling` | `grass` | `support` | Sproutling | Thornback | Verdantaur | Sylvanox |
| `sparkip` | `electric` | `striker` | Sparkip | Voltfox | Raijinn | Arcstriker |
| `cragpup` | `earth` | `tank` | Cragpup | Bouldermane | Terragolem | Monolith |
| `cinderwing` | `fire` | `aoe` | Cinderwing | Pyrohawk | Phoenixis | Sunflare |
| `dewdrop` | `water` | `aoe` | Dewdrop | Frostshell | Glaciarch | Permafrost |
| `mossmite` | `grass` | `tank` | Mossmite | Brambletusk | Elderoot | Grovewarden |
| `voltwisp` | `electric` | `aoe` | Voltwisp | Stormorb | Tempestia | Ionweaver |
| `terramaw` | `earth` | `ranged` | Terramaw | Basaltusk | Obsidion | Magmamaw |

### Enemies (6) & Bosses (4)
- Regular: `swarmer`, `skirmisher`, `spitter`, `charger`, `brute`, `storm_wisp`
- Bosses: `boss` (Alpha Warden), `broodmother` (Hive Broodmother), `storm_colossus` (Storm Colossus), `apex_overlord` (Apex Overlord — Night 10 final boss)

### Biomes (5) & Obstacles (5)
- Biomes: `woodland`, `ashen`, `fen`, `highlands`, `ruins`
- Obstacles (optional `<biome>_<kind>` override or generic `<kind>`): `tree`, `rock`, `pillar`, `pond`, `ruin_wall`

### Camp Structures (8) & Upgrade Icons (4)
- Structures: `campfire` (base logs/pit only — flame is procedural), `tent`, `crates`, `banner`, `lantern`, `palisade`, `watchtower`, `totem`
- Upgrade icons: `palisade`, `watchtower`, `hearth`, `totem`

### Pickups (3) & Day Events (4)
- Pickups: `timber`, `berry`, `charge`
- Day events: `merchant`, `blessing_altar`, `wounded_ally`, `elite_cache`

### Relics (12)
`ember_charm`, `swift_boots`, `harvest_sigil`, `thorn_crown`, `storm_capacitor`, `frost_lens`, `verdant_heart`, `wind_cloak`, `war_banner`, `executioner_fang`, `timber_axe`, `iron_bark`

### Audio Cue Keys
- **SFX:** `hit_enemy`, `hit_ally`, `kill`, `kill_boss`, `faint`, `revive`, `wave_start`, `day_start`, `pickup`, `burst`, `dash`, `ui_click`, `upgrade`, `victory`, `game_over`
- **Music loops:** `title`, `day`, `dusk`, `night`
