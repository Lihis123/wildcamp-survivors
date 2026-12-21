# Wildcamp Survivors — Graphics & AssetGen Pipeline Guide

This document is the authoritative technical reference for two things:
1. **How Wildcamp Survivors accepts, loads, resolves, renders, scales, tints, tiles, falls back, and plays external graphics & audio.**
2. **How to generate cohesive assets using the local ComfyUI AssetGen Factory (`C:\Antigravity\ComfyUI\assetgen.cmd`).**

Every external asset is **100% optional**. When `public/assets/manifest.json` is empty or a file is missing/broken, the game falls back cleanly to its procedural Canvas 2D vector art and WebAudio synthesizer with zero console errors.

---

## 1. Overview & Format Support Matrix

| Format | Support | Runtime Usage |
|---|---|---|
| **`.png` (RGBA)** | Supported | Upright 2.5D sprites (trainers, companions, enemies, obstacles, camp structures, shrines, pickups, day events), UI icons, portraits, title logo. Clean transparent alpha is required for bottom-center anchoring and hit-flash / status tinting. |
| **`.png` (RGB, seamless)** | Supported | World-aligned tiling biome textures (`biomeGround`, `biomeOuter`) and optional title backdrop (`ui.title_bg`). |
| **`.mp3` (normalized `-1.0 dBFS`)** | Supported | WebAudio SFX cues (`audio.sfx`) and looping phase music (`audio.music`). |
| **`.glb` (3D meshes)** | **Not supported** | Pure Canvas 2D engine (no WebGL / Three.js). Do not export 3D meshes for gameplay entities. |
| **`.mp4` (video)** | **Not supported for gameplay** | No alpha channel for battlefield sprites. Only usable in future non-interactive UI backdrops if explicitly wired. |

---

## 2. How the Application Accepts & Handles Graphics (Runtime Architecture)

### 2.1 Registration & Precedence Order
Assets can be registered in two ways:
1. **Manifest file — [`public/assets/manifest.json`](../public/assets/manifest.json):** Fetched asynchronously and non-blocking at startup via `assetManager.loadManifest('./assets/manifest.json')` (`cache: 'no-cache'`). `vite build` copies `public/assets/` verbatim to `dist/assets/`.
2. **Content Registry fields — `src/content/defaultContent.ts` or content packs in `src/content/packs/*.ts`:** Definitions support inline optional fields (`sprite`, `sprites`, `icon`, `portrait`, `groundTexture`, `outerTexture`, `obstacleSprites`, `structureSprite`). All inline specs are validated at startup by `assertValidRegistry()` (empty strings or non-positive scales fail validation).

> **Precedence rule:** Content Registry fields **always override** `manifest.json`. For obstacles, biome-specific overrides (`biome.obstacleSprites[kind]` → `manifest.sprites.obstacles["<biome>_<kind>"]`) also take precedence over generic `manifest.sprites.obstacles[kind]`.

### 2.2 Lazy Async Loading, Failure Safety & Headless Mode
- `AssetManager.getImage(src)` starts `new Image()` (`decoding = 'async'`) **lazily on first draw request**.
- Until `img.complete && img.naturalWidth > 0 && img.naturalHeight > 0`, `getImage()` returns `null`, causing the renderer to draw the procedural fallback automatically.
- If an image fails to load (`onerror`), its URL is added to `this.failed` and **never retried** (no request storms or blank flickers).
- When `manifest.json` finishes loading (`src/main.ts`), the app immediately calls:
  - `soundEngine.loadAudioManifest(manifest.audio)` (if present), and
  - `dialogs.applyUiAssets()`, which injects `ui.title_logo`, applies `ui.title_bg`, refreshes the Title trainer portrait, and re-renders the Pause elemental type chart with element icons.
- **Headless Node safety:** In `npm run sim` and Vitest (`Image`, `document`, `fetch` absent), `AssetManager` and `SoundEngine` safely no-op.

### 2.3 2.5D Projection, Depth Sorting & Sprite Anchoring
Implemented across [`src/render/projection.ts`](../src/render/projection.ts), [`src/render/assets.ts`](../src/render/assets.ts), [`src/render/sprites.ts`](../src/render/sprites.ts), and [`src/render/renderer.ts`](../src/render/renderer.ts):
- Ground plane tilt constant: **`GROUND_TILT = 0.72`**.
- `worldToScreen(wx, wy, wz)` scales world Y by `0.72` and lifts by `-wz * zoom`.
- Camera smooth-follows the trainer (biased slightly toward camp when within `320` world units) and clamps dynamic zoom to **`0.58..1.12`**.
- All upright battlefield entities are Y-sorted in `Renderer`'s `DrawCommand` queue and drawn via `assetManager.drawSprite25D(ctx, spec, sx, sy, targetHeight, flipX, opts)`.
- **Bottom-center foot anchor:** Every sprite is drawn with its bottom-center pixel at `(sx, anchorY)` where:
  ```text
  anchorY = sy + norm.offsetY * (targetHeight / 32)
  ```
- **Strict aspect ratio preservation (no stretching):**
  ```text
  drawH = targetHeight * norm.scale * opts.scaleY
  drawW = drawH * (img.naturalWidth / img.naturalHeight) * opts.scaleX
  ```
- **Horizontal flip:** Drawn mirrored (`ctx.scale(-1, 1)`) when `flipX !== norm.flipDefault`. All characters/enemies should face **right** so default facing matches `flipDefault: false`.

### 2.4 `SpriteAssetSpec` Tuning Object
Any sprite entry in `manifest.json` or a content definition accepts either a shorthand string URL (`"./assets/..."`) or a tuning object:
```json
{
  "src": "./assets/sprites/companions/emberkit_1.png",
  "scale": 1.0,
  "offsetY": 0,
  "flipDefault": false,
  "pixelArt": false
}
```
| Field | Default | Effect |
|---|---|---|
| `src` | *(required)* | Relative URL to `.png` (non-empty string). Used as static fallback while any separate animation strip loads. |
| `scale` | `1` | Multiplies `targetHeight` (must be finite and `> 0`; invalid values fall back to `1` in `normalizeSpriteSpec` and fail registry validation). |
| `offsetY` | `0` | Vertical foot-anchor offset in base units, scaled by `targetHeight / 32`. Positive moves feet **down** on screen. |
| `flipDefault` | `false` | Set `true` if the source PNG faces **left** instead of right. |
| `pixelArt` | `false` | When `true`, sets `ctx.imageSmoothingEnabled = false` for crisp nearest-neighbor pixel scaling. |
| `frames` | `1` | Optional positive integer frame count for a single horizontal sprite strip. |
| `fps` | `8` | Optional playback speed (finite `> 0`) for strip playback. |
| `frameWidth` | *(auto)* | Optional positive integer source frame width in pixels (otherwise `img.naturalWidth / maxCols`). |
| `frameHeight` | *(auto)* | Optional positive integer source frame height in pixels (otherwise `img.naturalHeight / totalRows`). |
| `rows` | *(auto)* | Optional positive integer row count for multi-row packed sheets. |
| `animations` | *(none)* | Optional map of state clips (`idle`, `walk`, `attack`, `dash`) specifying `{ src?, frames, fps?, row?, startFrame?, frameWidth?, frameHeight?, loop? }`. |

#### 2.4.1 Two-Layer Character Animation (Procedural + Optional Sprite Sheets)

**Layer 1 — Automatic Procedural 2.5D Motion (`src/render/animation.ts`):**
Applied automatically to all trainers, companions, and enemies (both PNG sprites and procedural fallbacks), anchored around the bottom-center foot pivot so ground rings, HP/shield bars, stage stars, affix pips, and element badges stay upright:
- **Walk waddle & squash-and-stretch:** Driven by existing `walkPhase` (pairs with engine `z` hop without double-bouncing Y).
- **Idle breathing:** Subtle per-entity phase-shifted squash/stretch (`hashEntityPhase(id)` so crowds do not breathe in unison).
- **Trainer dash:** Forward lean, horizontal stretch, and two translucent cyan afterimage ghosts derived from `(vx, vy)` (or `facing`).
- **Companion attack lunge:** Forward snap offset, lean, and pop synced to `attackAnim`.
- **Enemy windup coil / tremor & charger lunge:** Squash coil + tremor during `attackWindupTimer` / `chargeWindup`, forward stretch during active charge.
- **Hit recoil:** Brief knockback lean/squash on `hitFlash` (dampened on bosses).
- **`reducedMotion`:** Dampens or disables rocking/squash/afterimages when enabled.

**Layer 2 — Optional Sprite Sheets & Multi-State Clips (`src/render/assets.ts`):**
Single-frame PNGs continue to work with zero manifest changes. To upgrade any unit (or prop/shrine) to frame animation, use one of three layouts:

1. **Single horizontal strip** (e.g. a 256×64 4-frame idle/walk strip):
```json
{
  "src": "./assets/sprites/enemies/swarmer_strip.png",
  "pixelArt": true,
  "frames": 4,
  "fps": 8
}
```

2. **Separate strip PNGs per state** (base `src` stays visible until the state strip finishes loading):
```json
{
  "src": "./assets/sprites/trainers/ranger.png",
  "pixelArt": true,
  "animations": {
    "idle": { "src": "./assets/sprites/trainers/ranger_idle.png", "frames": 2, "fps": 4 },
    "walk": { "src": "./assets/sprites/trainers/ranger_walk.png", "frames": 4, "fps": 10 },
    "dash": { "src": "./assets/sprites/trainers/ranger_dash.png", "frames": 2, "fps": 12, "loop": false }
  }
}
```

3. **Multi-row packed sheet** (single image, row index per state):
```json
{
  "src": "./assets/sprites/trainers/ranger_sheet.png",
  "pixelArt": true,
  "rows": 4,
  "animations": {
    "idle": { "row": 0, "frames": 2, "fps": 4 },
    "walk": { "row": 1, "frames": 4, "fps": 10 },
    "attack": { "row": 2, "frames": 3, "fps": 12, "loop": false },
    "dash": { "row": 3, "frames": 2, "fps": 12, "loop": false }
  }
}
```

State fallback order when a clip is omitted: `dash` → `walk` → `idle`, `attack` → `idle` → `walk`, `walk` → `idle`, `idle` → `walk`. Hit-flash and status tinting slice only the active frame into the scratch canvas so adjacent frames never bleed.

### 2.5 Exact Target Heights & Runtime Modifiers (Canvas Battlefield)
Matches [`src/render/sprites.ts`](../src/render/sprites.ts) verbatim:

| Category | `targetHeight` Formula | Facing Flip | Runtime Effects Kept / Applied |
|---|---|---|---|
| **Trainer** | `player.height * zoom * 1.25` | `cos(facing) < -0.15` | Solid white `hitFlash`; cyan dash ellipse (`alpha = 0.82`); micro HP bar when injured. |
| **Companion** | `comp.height * zoom * 1.32` | `cos(facing) < -0.15` | Attack pulse `scaleX = scaleY = 1.18` when `attackAnim > 0`; white `hitFlash`; fainted `alpha = 0.45`; tank ground ring; Stage 2/3 aura & orbiting motes; stage stars; HP/revive bar; colour-blind glyph badge. |
| **Enemy (regular)** | `e.height * zoom * 1.28` | `cos(facing) < -0.15` | White `hitFlash`; `statusHint.tintColor` at **35% alpha**; yellow windup ground ring; HP/shield bars; affix pips; element glyph badge. |
| **Boss** | `e.height * zoom * 1.2` | `cos(facing) < -0.15` | Same as enemy (uses top HUD `#hud-boss` bar instead of micro HP/shield bars). |
| **Obstacle** *(non-pond)* | `obs.height * zoom * 1.12` | `obs.variant % 2 === 1` | Semi-transparent occlusion fade when obscuring units behind it. |
| **Camp: `campfire`** | `42 * zoom` at `sy + 6 * zoom` | `false` | Camp HP & shield ground rings, Hearth aura ring, stone ring, and **flickering procedural flame** drawn on top. |
| **Camp: `tent`** | `66 * zoom` at `sy + 4 * zoom` | `false` | Replaces procedural tent entirely. |
| **Camp: `crates`** | `42 * zoom` | `false` | Replaces procedural crates entirely. |
| **Camp: `banner` / `lantern` / `watchtower` / `totem`** | `st.height * zoom` | `false` | Replaces procedural structure entirely. |
| **Camp: `palisade`** | `(44 + camp.upgrades.palisade * 3) * zoom` | `false` | Replaces procedural palisade posts; scales subtly with upgrade level. |
| **Shrine** | `68 * zoom` | `false` | Procedural capture ring & progress arc kept underneath; `alpha = 0.65` when captured. |
| **Pickup** | `28 * zoom` | `false` | Vertical bob `Math.sin(p.bobPhase) * 4 * zoom`. |
| **Day Event** | `56 * zoom` | `false` | Pulsing dashed interaction ring kept underneath. |

### 2.6 Automatic Hit Flash, Status Tinting & Biome Pattern Tiling
- **Hit Flash & Status Tint:** When `hitFlash` or `tintColor` is set, `AssetManager.drawSprite25D()` renders the image to a reusable offscreen scratch canvas (`getTintScratch()`), fills with `globalCompositeOperation = 'source-in'` (`#ffffff` for `hitFlash`, or `statusHint.tintColor` drawn over the base sprite at **35% alpha**), and blits it back. Clean transparent PNG cutouts are essential so no rectangular tint box appears.
- **Seamless Biome Tiles (`textures.biomeGround` & `textures.biomeOuter`):**
  - Created via `ctx.createPattern(img, 'repeat')` and cached per `(ctx, src)` in a `WeakMap`.
  - Transformed into world space (`ctx.translate(center.x, center.y); ctx.scale(zoom, zoom * GROUND_TILT)`) so ground tiles scroll with the camera and squash with `GROUND_TILT = 0.72` without sliding.
  - Note: Organic `groundPatches`, dirt `roads`, the camp clearing ellipse, and the world border ring still draw on top of `biomeGround`.

### 2.7 Companion Evolution Stage Fallback Chain
`AssetManager.resolveCompanionSprite(speciesId, stage, branch)` resolves in strict order (registry always beats manifest at each tier):
- **`stage === 1`:** `reg.stage1` → `manifest["<id>_stage1"]` → `manifest["<id>"]`
- **`stage === 2`:** `reg.stage2` → `manifest["<id>_stage2"]` → `reg.stage1` → `manifest["<id>_stage1"]` → `manifest["<id>"]`
- **`stage === 3` (Branch A):** `reg.stage3` → `manifest["<id>_stage3"]` → `reg.stage2` → `manifest["<id>_stage2"]` → `reg.stage1` → `manifest["<id>_stage1"]` → `manifest["<id>"]`
- **`stage === 3` (Branch B):** `reg.stage3Alt` → `manifest["<id>_stage3_b"]` → `reg.stage3` → `manifest["<id>_stage3"]` → `reg.stage2` → `manifest["<id>_stage2"]` → `reg.stage1` → `manifest["<id>_stage1"]` → `manifest["<id>"]`

### 2.8 DOM UI Slot Reference
Every wired DOM slot degrades cleanly (hidden/omitted) when unconfigured:

| Manifest / Registry Key | DOM Location | Fallback Chain | Rendered Size / Styling |
|---|---|---|---|
| `ui.title_logo` | `#dialog-title` (replaces `#title-heading`) | Text `<h1>Wildcamp Survivors</h1>` | `max-width: 26rem`, `max-height: 7rem`, `contain` |
| `ui.title_bg` | `#dialog-title` background image | Solid dark modal surface | `cover`, centered under dark readability gradient |
| `portraits.species` / `icons.species` | Draft card art (`#draft-cards`) | Omitted | `width: 100%`, `height: 6rem`, `contain` |
| `icons.species` | HUD party strip (`#hud-party`) & Meta species cards (`#meta-species`) | Element dot/glyph only | `1.4rem²` (HUD) / `2rem²` (Meta) |
| `portraits.trainers` / `icons.trainers` | Title setup preview (`#title-trainer-portrait`) & Meta trainer cards (`#meta-trainers`) | Hidden / omitted | `3.25×4.25rem` `cover` (Title) / `2rem²` (Meta) |
| `portraits.enemies` / `icons.enemies` | Boss HP bar (`#hud-boss-portrait`) | Hidden | `1.75rem²`, `cover` |
| `portraits.dayEvents` | Encounter modal (`#event-portrait`) | Hidden | `max-height: 9rem`, `contain` |
| `icons.elements` | Pause type chart (`#pause-type-chart`) & Draft card element chip | Colored pill text only | `0.9rem²`, `contain` |
| `icons.relics` | Draft relic cards (`#draft-relics`) & Meta relic cards (`#meta-relics`) | Omitted | `2rem²`, `contain` |
| `icons.campUpgrades` | Camp upgrade modal (`#camp-upgrade-grid`) | Omitted | `2rem²`, `contain` |
| `icons.pickups` | *(Reserved in `AssetManager` for future UI)* | — | World drops use `sprites.pickups` |

### 2.9 Always-Procedural Elements
These elements are intentionally rendered procedurally in Canvas 2D and do not take external sprite replacements:
- **Ponds (`obstacles.pond`)** — rendered exclusively by `drawPond()` with animated water ripples (`renderer.ts` skips `drawObstacle25D` for ponds).
- **Projectiles** (`drawProjectile`) and **ground zones** (`drawGroundZone`).
- **Visual effects** (`ring`, `burst`, `levelup`, `lightning`, `slash`) and **death/ambient particles**.
- **Dynamic ground shadows** (`drawGroundShadow`), scaling with altitude `z`.
- **Night darkness cutout lightmap** (half-resolution pre-baked radial gradient sprite).
- **Campfire flames & stone ring**, **shrine progress rings**, **day-event rings**, **rally flag**, **focus reticle**, **AoE/charger windup telegraphs**, **HP/shield/boss bars**, and **enemy element glyph badges**.

### 2.10 Audio Pipeline (`src/audio/soundEngine.ts`)
- On first user pointer/key gesture, `soundEngine.unlock()` creates/resumes the `AudioContext` and preloads all URLs defined in `audio.sfx` and `audio.music` via `fetch()` + `decodeAudioData()`.
- Failed or missing audio URLs fall back silently per cue/track to the built-in WebAudio synth tones and arpeggios.
- **Music phase routing:**
  - `TITLE` → plays `audio.music.title` if loaded (silent otherwise).
  - `DAY` / `DAWN` → plays `audio.music.day` if loaded (synth day arpeggio otherwise).
  - `DUSK` → plays `audio.music.dusk` if loaded (falls back to `night` track/synth otherwise).
  - `NIGHT` → plays `audio.music.night` if loaded (synth night arpeggio otherwise).

---

## 3. Mandatory Framing Rules (Matches `GROUND_TILT = 0.72`)
Bake these rules into your shared `style` anchor and custom presets:
1. **Camera angle:** Slightly elevated **3/4 top-down 2.5D view** (paper-cutout diorama readability), not flat side-scroller and not strict 90° top-down.
2. **Facing direction:** All trainers, companions, and enemies **face right** (the engine mirrors X automatically when moving left; or set `flipDefault: true` if an asset faces left).
3. **No baked shadows:** Always prompt *"no ground shadow, no drop shadow"*. The engine draws dynamic `drawGroundShadow()` ellipses that scale with jump/hover height `z`.
4. **Tight RGBA trim:** Use AssetGen `remove_bg` + `trim` so sprites sit accurately on their bottom-center foot anchor `(sx, sy)`.
5. **Neutral-toned enemies:** Enemies can spawn with any element (`fire`, `water`, `grass`, `electric`, `earth`). Generate **1 neutral sprite per archetype/boss (10 total: 6 regular + 4 bosses)** rather than 50 elemental variants; the engine draws the element badge and status tints automatically.
6. **No baked UI or FX:** Do not bake HP bars, shields, windup rings, shrine progress rings, or campfire flames into sprites.

---

## 4. Creating Assets with Local AssetGen Factory (ComfyUI)

When generating graphics/audio for this repo, use the local AssetGen factory CLI:
```text
C:\Antigravity\ComfyUI\assetgen.cmd
```
Full schema/API reference: `C:\Antigravity\ComfyUI\docs\INTEGRATION_GUIDE.md`

### 4.1 Hard Rules
- **Always pass `--json`** and write outputs into the **current project**: raw/working outputs in **`assets_src/generated`** (gitignored), locked subjects in **`assets_src/subjects`**, approved final assets copied into **`public/assets/`**.
- **Always read actual output paths from JSON `results[].files`** (do not guess filenames).
- **Never modify** `C:\Antigravity\ComfyUI` or `C:\Antigravity\comfy-setup`, and **never touch port `8189`**. AssetGen auto-starts its own ComfyUI server on `http://127.0.0.1:8190`.
- **Run sequentially, never in parallel.** AssetGen uses one **8 GB VRAM GPU** (RTX 5060 Laptop). Batch 2+ assets inside a single job YAML (`assetgen run <job.yaml> --json`) so AssetGen groups by model and defers GPU post-processing (`remove_bg`, `upscale`) to one pass.
- **Use generous command timeouts:** `300–450 s` (images/edits), `180 s` (utilities), `300–600 s` (audio), `900 s` (video/3D). Add `+120 s` on cold start.
- **Discover exact IDs anytime:** `C:\Antigravity\ComfyUI\assetgen.cmd presets list` and `models list`.
- **Exit codes:** `0` ok, `1` execution/OOM/partial error, `2` config/usage/missing-file/validation error, `3` server error. Logs go to `stderr`; JSON goes to `stdout`.

### 4.2 8 GB VRAM Model Picks
- **Use:**
  - `z-image-turbo` — fast non-subject 2D (`icon`, `item`, `sprite`, `texture`, `portrait`, `background`).
  - `qwen-image-2.1-turbo` — **default for ALL `--subject` / `--style-ref` / `edit` / `logo`**.
  - `flux2-klein-4b` — fast 4-step draft (check anatomy carefully).
  - `ace-music-flash` — music loops (`--model ace-step-1.5-turbo` for fast ~11 s drafts with `bpm`/`keyscale`).
  - `stable-audio-3` — SFX (`4 s` default) & ambience (`20 s` default).
- **Avoid on 8 GB VRAM:** `pixal3d-trellis2` (times out >900 s; needs 16 GB+), `minimax-music-3` (very slow offloading; needs 12 GB+), `wan2.2-5b-fp16` (not downloaded; needs 12 GB+).

### 4.3 Preset-to-Game Mapping & Final Downscaled Resolutions
| Game Category | AssetGen Preset | Recommended Model | Final Size in `public/assets/` | Notes |
|---|---|---|---|---|
| Trainers | `subject-sprite` / `sprite` | `qwen-image-2.1-turbo` | `256×256` RGBA | Facing right, `remove_bg` + `trim` |
| Companions (stage 1 / 2 / 3 / 3b) | `subject-sprite` | `qwen-image-2.1-turbo` | `256×256` RGBA | Lock one species subject per line (4 views) so evolutions stay cohesive |
| Regular Enemies (6) | `subject-sprite` / `sprite` | `qwen-image-2.1-turbo` | `256×256` RGBA | Neutral stone/charcoal/bone tones |
| Bosses (4) | `subject-sprite` / `sprite` | `qwen-image-2.1-turbo` | `512×512` RGBA | Neutral tones, larger silhouette |
| Obstacles (4 non-pond) / Camp (8) / Shrines / Events (4) | `subject-item` / `item` | `qwen-image-2.1-turbo` / `z-image-turbo` | `256×256` RGBA | `campfire` = logs/stone base only (flame is procedural) |
| Pickups (3) | `item` | `z-image-turbo` / `qwen-image-2.1-turbo` | `128×128` RGBA | Bold silhouette readable at `28px` |
| Seamless Biome Ground / Outer Tiles (5×2) | `texture` | `z-image-turbo` | `512×512` or `1024×1024` RGB | Auto half-offset seamless blend; set `style_ref: null` if needed |
| UI Icons (Relics, Camp Upgrades, Elements, Species) | `icon` | `z-image-turbo` / `qwen-image-2.1-turbo` | `128×128` or `256×256` RGBA | Auto `remove_bg` + `trim` + 512 pad; downscale for fast loads |
| Portraits (Trainers, Species, Bosses, Day Events) | `subject-portrait` / `portrait` | `qwen-image-2.1-turbo` | `384×512` (3:4) | Head & shoulders |
| Title Logo | `logo` | `qwen-image-2.1-turbo` | `1024×512` RGBA | Sharp typography (`remove-bg` pass if needed) |
| Title Backdrop (`ui.title_bg`) | `background` / `concept-art` | `z-image-turbo` | `1280×720` (16:9) | No characters; dark gradient overlay applied by CSS |
| SFX (15 cues) | `sfx` | `stable-audio-3` | `.mp3` | Auto `-1.0 dBFS`; `duration` `0.5–4.0 s` |
| Music Loops (4 phases) | `music` / `ambience` | `ace-music-flash` | `.mp3` | `lyrics: \| [Instrumental]`, auto `-1.0 dBFS` |

### 4.4 Step-by-Step Consistency Workflow (Multi-View Subject Lock + `--style-ref`)
1. **Lock shared style first (`wildcamp_style`):**
   ```powershell
   C:\Antigravity\ComfyUI\assetgen.cmd subject lock wildcamp_style "storybook woodland diorama anchor plate, warm campfire light and crisp ink edges" --kind style --style "stylized hand-painted 2.5D game art, crisp dark ink outlines, clean cel-shaded diorama volumes" --palette "warm timber browns, forest greens, slate night blues, ember gold, muted parchment" --views 3 --subjects-dir .\assets_src\subjects --json
   ```
2. **Lock recurring subjects in that style** (8 `--kind` values: `character`, `creature`, `item`, `environment`, `material`, `ui`, `style`, `image`):
   ```powershell
   C:\Antigravity\ComfyUI\assetgen.cmd subject lock ranger_trainer "agile woodland ranger in hooded slate-blue cloak, crimson cap, leather satchel, elevated 3/4 2.5D view facing right" --kind character --style-ref wildcamp_style --views 4 --subjects-dir .\assets_src\subjects --json
   C:\Antigravity\ComfyUI\assetgen.cmd subject lock emberkit_line "small fire fox companion cub with ember-tipped tail and warm orange fur, elevated 3/4 2.5D view facing right" --kind creature --style-ref wildcamp_style --views 4 --subjects-dir .\assets_src\subjects --json
   ```
   - Manage references anytime with `subject list / show / add-ref / remove-ref / delete` (always pass `--subjects-dir .\assets_src\subjects`).
   - **Inspect `sheet.png`** inside every subject folder before batching. Re-run with `--force` if any reference drifted.
   - **Reference slot budget:** Up to **6 reference image slots** total across repeatable `--subject`, `--style-ref`, extra `--image`, and optional `--pose` / `--layout` guide (mutually exclusive; reserves slot 6).
   - **Smart switching:** Standard image presets automatically switch to `subject_prompt_template` when `--subject` or `--style-ref` is passed so default T2I styles never conflict. Prompt-aware view routing picks matching angles automatically.
   - **Expressions (`--expression`):** `determined`, `focused`, `angry`, `furious`, `scared`, `awe`, `smirk`, `neutral`, etc. (or freeform text) for portraits and encounter cards.

### 4.5 Starter Batch Job YAML (`assets_src/assetgen_job.yaml`)
> **YAML rules to remember:**
> - Relative paths (`out_dir`, `subjects_dir`, `image`/`images`, `pose`, `layout`) resolve relative to the **YAML file's directory**, not your shell CWD.
> - Inside `presets:` (`extends:`), **never** set sampler params (`steps`, `cfg`, `sampler_name`, `scheduler`, `sigmas`). Overriding `prompt_template` clears inherited `subject_prompt_template` unless you set it explicitly.
> - Pass multi-line lyrics via YAML multiline `|` in `params.lyrics` (default `"[Instrumental]"`).
> - Set `style_ref: null` or `subject: null` on entries (such as audio or plain textures) that should opt out of `defaults:`.

```yaml
project: wildcamp-survivors
out_dir: ./generated
subjects_dir: ./subjects
defaults:
  style_ref: wildcamp_style
presets:
  wc-sprite:
    extends: subject-sprite
    prompt_template: "{prompt}, elevated 3/4 top-down 2.5D game sprite facing right, centered full body, crisp outline, no ground shadow, no drop shadow, no text, pure white background"
    subject_prompt_template: "{prompt}, elevated 3/4 top-down 2.5D game sprite facing right, centered full body, crisp outline, no ground shadow, no drop shadow, no text, pure white background"
  wc-enemy:
    extends: subject-sprite
    prompt_template: "{prompt}, neutral charcoal stone and bone color palette, elevated 3/4 top-down 2.5D game sprite facing right, no ground shadow, no drop shadow, no text, pure white background"
    subject_prompt_template: "{prompt}, neutral charcoal stone and bone color palette, elevated 3/4 top-down 2.5D game sprite facing right, no ground shadow, no drop shadow, no text, pure white background"
  wc-icon:
    extends: icon
    prompt_template: "{prompt}, crisp square game UI icon, bold outline, pure white background, no text"
    subject_prompt_template: "{prompt}, single centered game UI icon, bold outline, pure white background, no text"
subjects:
  wildcamp_style:
    kind: style
    prompt: "storybook woodland camp diorama, cozy campfire warmth against moody twilight shadows"
    style: "stylized hand-painted 2.5D game art, crisp dark ink outlines, cel-shaded volumes"
    palette: "warm timber browns, forest greens, slate night blues, ember gold, muted parchment"
    views: 3
    model: qwen-image-2.1-turbo
  ranger_trainer:
    kind: character
    style_ref: wildcamp_style
    prompt: "agile woodland ranger wearing slate-blue cloak, crimson cap, and leather satchel"
    views: 4
  emberkit_line:
    kind: creature
    style_ref: wildcamp_style
    prompt: "small fiery fox companion cub with warm orange fur and glowing ember tail tip"
    views: 4
assets:
  - name: trainer_ranger
    subject: ranger_trainer
    preset: wc-sprite
    prompt: "calm ready stance facing right"
  - name: portrait_ranger
    subject: ranger_trainer
    preset: subject-portrait
    expression: determined
    prompt: "head and shoulders portrait"
  - name: companion_emberkit_s1
    subject: emberkit_line
    preset: wc-sprite
    prompt: "compact cute stage-1 cub ready to pounce, facing right"
  - name: enemy_swarmer
    preset: wc-enemy
    prompt: "small spiky quadrupedal night mite creature"
  - name: relic_ember_charm
    preset: wc-icon
    prompt: "ornate bronze amulet holding a tiny glowing orange ember crystal"
  - name: tex_woodland_ground
    preset: texture
    style_ref: null
    prompt: "top-down seamless painterly forest floor moss and short grass, subtle hand-painted variation, flat even lighting"
  - name: title_logo
    preset: logo
    style_ref: null
    prompt: "Wildcamp Survivors stylized fantasy adventure game logo typography with tiny campfire ember emblem, clean white background"
  - name: sfx_hit_enemy
    preset: sfx
    style_ref: null
    prompt: "crisp short fantasy combat impact thwack, punchy game SFX, no voice"
    params:
      duration: 0.8
  - name: music_day
    preset: music
    style_ref: null
    prompt: "warm cozy acoustic woodland exploration loop, plucked lute and light flute, calm steady tempo"
    params:
      duration: 24.0
      lyrics: |
        [Instrumental]
```

Run the batch sequentially:
```powershell
C:\Antigravity\ComfyUI\assetgen.cmd run .\assets_src\assetgen_job.yaml --json
```
Single ad-hoc asset alternative:
```powershell
C:\Antigravity\ComfyUI\assetgen.cmd gen "<prompt>" --preset icon --out .\assets_src\generated --json
```

### 4.6 Mandatory QA, Selective Regeneration & Integration
1. **Inspect every `sheet.png` and generated image** before accepting it: verify framing (3/4 elevated, facing right), absence of baked ground shadows/text, clean RGBA cutouts (no halos, no clipped limbs/tails), subject continuity across evolutions, and neutral palette for enemies.
2. **Verify audio outputs:** check duration, clean start/end for loops, loudness (`-1.0 dBFS`), and absence of stray voices.
3. **Regenerate only failed items** (passing items are cached automatically):
   ```powershell
   C:\Antigravity\ComfyUI\assetgen.cmd run .\assets_src\assetgen_job.yaml --only <failed_1> <failed_2> --force --json
   ```
   Tighten the prompt, change `seed`, supply a `pose:`/`layout:` guide image, or switch to `model: qwen-image-2.1-turbo`.
4. **Resize & copy approved outputs** from JSON `results[].files` to the target paths under `public/assets/...` (see Section 5).
5. **Register paths in [`public/assets/manifest.json`](../public/assets/manifest.json)** (or on content definitions in `src/content/`).
6. **Verify integration:**
   ```powershell
   npm run typecheck; npm test; npm run build
   ```

---

## 5. Directory Hygiene & `manifest.json` Schema Example

- **`assets_src/`** (gitignored): `assetgen_job.yaml`, `subjects/`, `sheet.png`, raw `generated/`. Never bundled by Vite.
- **`public/assets/`** (committed & shipped): approved final PNG/MP3 outputs only + `manifest.json`.

```text
public/assets/
  manifest.json
  sprites/
    trainers/       # 256×256 RGBA
    companions/     # 256×256 RGBA (stage1 / stage2 / stage3 / stage3_b)
    enemies/        # 256×256 regular, 512×512 bosses (neutral-toned base!)
    obstacles/      # 256×256 RGBA (tree, rock, pillar, ruin_wall; pond is procedural)
    camp/           # 256×256 RGBA (campfire base, tent, crates, palisade, watchtower, totem, lantern, banner)
    shrines/        # 256×256 RGBA
    pickups/        # 128×128 RGBA
    events/         # 256×256 RGBA
  textures/         # 512×512 or 1024×1024 seamless RGB PNG tiles
  icons/            # 128×128 or 256×256 RGBA PNG
  portraits/        # 3:4 PNG (e.g. 384×512)
  ui/               # title_logo.png (RGBA), title_bg.png (16:9)
  audio/
    sfx/            # .mp3 (normalized to -1.0 dBFS)
    music/          # .mp3 loops (title, day, dusk, night)
```

Full `manifest.json` example:
```json
{
  "version": 1,
  "sprites": {
    "trainers": { "ranger": "./assets/sprites/trainers/ranger.png" },
    "companions": {
      "emberkit_stage1": {
        "src": "./assets/sprites/companions/emberkit_1.png",
        "scale": 1.0,
        "offsetY": 0,
        "flipDefault": false,
        "pixelArt": false
      }
    },
    "enemies": { "swarmer": "./assets/sprites/enemies/swarmer.png" },
    "obstacles": {
      "tree": "./assets/sprites/obstacles/tree.png",
      "ashen_rock": "./assets/sprites/obstacles/ashen_rock.png"
    },
    "campStructures": { "watchtower": "./assets/sprites/camp/watchtower.png" },
    "shrines": {
      "default": "./assets/sprites/shrines/default.png",
      "fire": "./assets/sprites/shrines/fire.png"
    },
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
    "enemies": { "apex_overlord": "./assets/icons/enemy_apex_overlord.png" },
    "trainers": { "ranger": "./assets/icons/trainer_ranger.png" },
    "relics": { "ember_charm": "./assets/icons/relic_ember_charm.png" },
    "campUpgrades": { "palisade": "./assets/icons/camp_palisade.png" },
    "pickups": {}
  },
  "portraits": {
    "trainers": { "ranger": "./assets/portraits/ranger.png" },
    "species": { "emberkit": "./assets/portraits/emberkit.png" },
    "enemies": { "apex_overlord": "./assets/portraits/apex_overlord.png" },
    "dayEvents": { "merchant": "./assets/portraits/merchant.png" }
  },
  "ui": {
    "title_logo": "./assets/ui/title_logo.png",
    "title_bg": "./assets/ui/title_bg.png"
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

---

## 6. Complete Asset ID Reference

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

### Enemies (6) & Bosses (4) — 10 Neutral-Toned Sprites Total
- **Regular (6):** `swarmer`, `skirmisher`, `spitter`, `charger`, `brute`, `storm_wisp`
- **Bosses (4):** `boss` (Alpha Warden), `broodmother` (Hive Broodmother), `storm_colossus` (Storm Colossus), `apex_overlord` (Apex Overlord — Night 10 final boss)

### Biomes (5) & Obstacles (4 Sprite-Backed + 1 Procedural)
- **Biomes (5):** `woodland`, `ashen`, `fen`, `highlands`, `ruins`
- **Sprite-backed obstacles (4, optional `<biome>_<kind>` override or generic `<kind>`):** `tree`, `rock`, `pillar`, `ruin_wall`
- **Procedural-only obstacle (1):** `pond` (always rendered by `drawPond()` with animated water ripples)

### Camp Structures (8) & Upgrade Icons (4)
- **Structures (8):** `campfire` (base logs/pit only — flame is procedural), `tent`, `crates`, `banner`, `lantern`, `palisade`, `watchtower`, `totem`
- **Upgrade icons (4):** `palisade`, `watchtower`, `hearth`, `totem`

### Pickups (3) & Day Events (4)
- **Pickups (3):** `timber`, `berry`, `charge`
- **Day events (4):** `merchant`, `blessing_altar`, `wounded_ally`, `elite_cache`

### Relics (12)
`ember_charm`, `swift_boots`, `harvest_sigil`, `thorn_crown`, `storm_capacitor`, `frost_lens`, `verdant_heart`, `wind_cloak`, `war_banner`, `executioner_fang`, `timber_axe`, `iron_bark`

### Audio Cue Keys
- **SFX (15):** `hit_enemy`, `hit_ally`, `kill`, `kill_boss`, `faint`, `revive`, `wave_start`, `day_start`, `pickup`, `burst`, `dash`, `ui_click`, `upgrade`, `victory`, `game_over`
- **Music loops (4):** `title`, `day`, `dusk`, `night`
