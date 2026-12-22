"""Post-process Nano Banana (image-generator) raw assets into production PNGs.

1. Seamless biome textures (10 files -> public/assets/textures/<name>.png):
   - Resizes raw output to 256x256 native pixel-art grid
   - Applies toroidal half-shift seamless edge healing (smooth diamond/cosine mask)
   - Gently calibrates contrast/luminance so inner grounds stay calm and outer tiles frame darker
   - Quantizes cleanly to a cohesive 40-color palette (minimal dithering)
   - Upscales 2x with NEAREST to 512x512 RGB PNG

2. Game sprites (8 files -> public/assets/sprites/...):
   - Border-connected flood-fill white background removal (preserves interior white highlights)
   - Strips stray 1px white halo fringe adjacent to transparency
   - Trims tightly with 2px padding
   - Resizes cleanly to authentic crisp pixel-art target height with binary alpha

Usage:
    python scripts/finalize_assets.py
"""

from __future__ import annotations

import collections
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = Path(
    r"C:\Users\vilun\.gemini\antigravity\brain\743b502f-8d27-41cb-8e82-7083bf29c4ca"
)


def find_raw(stem: str) -> Path | None:
    """Find the newest generated file matching `<stem>.png`, `<stem>_*.jpg`, or `<stem>_*.png`."""
    candidates: list[Path] = []
    for pat in (f"{stem}.png", f"{stem}.jpg", f"{stem}_*.jpg", f"{stem}_*.png"):
        candidates.extend(RAW_DIR.glob(pat))
    if not candidates:
        return None
    candidates.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return candidates[0]
TEX_OUT = ROOT / "public" / "assets" / "textures"
SPRITE_OUT = ROOT / "public" / "assets" / "sprites"

TEXTURES: list[tuple[str, bool]] = [
    ("woodland_ground", False),
    ("fen_ground", False),
    ("ashen_ground", False),
    ("highlands_ground", False),
    ("ruins_ground", False),
    ("woodland_outer", True),
    ("fen_outer", True),
    ("ashen_outer", True),
    ("highlands_outer", True),
    ("ruins_outer", True),
]

# (raw_stem, relative_dest_under_sprites, target_height_px, colors)
SPRITES: list[tuple[str, str, int, int]] = [
    ("rock", "obstacles/rock.png", 68, 32),
    ("fen_tree", "obstacles/fen_tree.png", 96, 36),
    ("ashen_tree", "obstacles/ashen_tree.png", 96, 36),
    ("highlands_tree", "obstacles/highlands_tree.png", 96, 36),
    ("ashen_rock", "obstacles/ashen_rock.png", 72, 32),
    ("totem", "camp/totem.png", 84, 36),
    ("banner", "camp/banner.png", 96, 32),
    ("berry", "pickups/berry.png", 48, 28),
]


def make_seamless_tile(arr: np.ndarray) -> np.ndarray:
    """Blend an image with its half-shifted copy using a smooth centered mask."""
    h, w, _ = arr.shape
    rolled = np.roll(np.roll(arr, h // 2, axis=0), w // 2, axis=1)

    yy = np.linspace(-1.0, 1.0, h, endpoint=False)[:, None]
    xx = np.linspace(-1.0, 1.0, w, endpoint=False)[None, :]
    # Raised-cosine diamond/separable weight: 1 in center, 0 on outer border
    wx = np.cos(xx * np.pi * 0.5) ** 2
    wy = np.cos(yy * np.pi * 0.5) ** 2
    weight = (wx * wy)[:, :, None]

    # Sharpen slightly so interior features stay crisp while seams vanish smoothly
    weight = np.clip((weight - 0.08) / 0.84, 0.0, 1.0)
    blended = arr.astype(np.float32) * weight + rolled.astype(np.float32) * (1.0 - weight)
    return np.clip(blended, 0, 255).astype(np.uint8)


def calibrate_texture(arr: np.ndarray, is_outer: bool) -> np.ndarray:
    """Keep ground tiles calm & cohesive and outer tiles noticeably darker."""
    f = arr.astype(np.float32)
    mean = f.mean(axis=(0, 1), keepdims=True)
    if is_outer:
        # Gently compress variance & darken outer canopy/crag tiles for clear clearing framing
        f = mean + (f - mean) * 0.82
        lum = float(f.mean())
        if lum > 44.0:
            f *= 42.0 / lum
    else:
        # Keep inner ground calm so characters/projectiles/status icons pop effortlessly
        f = mean + (f - mean) * 0.72
        lum = float(f.mean())
        if lum > 88.0:
            f *= 82.0 / lum
        elif lum < 44.0:
            f *= 52.0 / lum
    return np.clip(f, 0, 255).astype(np.uint8)


def process_texture(name: str, is_outer: bool) -> bool:
    src = find_raw(name)
    if src is None:
        print(f"SKIP missing texture: {name}")
        return False
    im = Image.open(src).convert("RGB")
    # Center-crop to square just in case
    w, h = im.size
    side = min(w, h)
    if w != h:
        left = (w - side) // 2
        top = (h - side) // 2
        im = im.crop((left, top, left + side, top + side))

    im = im.resize((256, 256), Image.Resampling.LANCZOS)
    arr = np.array(im)
    arr = make_seamless_tile(arr)
    arr = calibrate_texture(arr, is_outer)

    # Quantize to crisp 32-bit pixel-art palette with minimal dithering
    pal_img = Image.fromarray(arr, mode="RGB").quantize(
        colors=36 if is_outer else 40,
        method=Image.Quantize.MEDIANCUT,
        dither=Image.Dither.NONE,
    ).convert("RGB")

    out = pal_img.resize((512, 512), Image.Resampling.NEAREST)
    TEX_OUT.mkdir(parents=True, exist_ok=True)
    dest = TEX_OUT / f"{name}.png"
    out.save(dest, format="PNG", optimize=True)
    print(f"TEXTURE {dest.name} ({out.size[0]}x{out.size[1]} RGB)")
    return True


def flood_fill_white_bg(arr: np.ndarray, threshold: int = 232, sat_limit: int = 28) -> np.ndarray:
    """Remove only border-connected near-white/neutral background pixels."""
    h, w, _ = arr.shape
    r = arr[:, :, 0].astype(np.int32)
    g = arr[:, :, 1].astype(np.int32)
    b = arr[:, :, 2].astype(np.int32)
    cmax = np.maximum(np.maximum(r, g), b)
    cmin = np.minimum(np.minimum(r, g), b)
    is_bg_candidate = (cmin >= threshold) & ((cmax - cmin) <= sat_limit)

    visited = np.zeros((h, w), dtype=bool)
    q: collections.deque[tuple[int, int]] = collections.deque()

    for x in range(w):
        if is_bg_candidate[0, x] and not visited[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if is_bg_candidate[h - 1, x] and not visited[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if is_bg_candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if is_bg_candidate[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_candidate[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    out = arr.copy()
    out[visited, 3] = 0

    # Strip 1-2px bright neutral halo pixels touching transparent bg
    for _ in range(2):
        alpha = out[:, :, 3]
        trans = alpha == 0
        # 4-neighbor touching transparent
        touch = np.zeros((h, w), dtype=bool)
        touch[:-1, :] |= trans[1:, :]
        touch[1:, :] |= trans[:-1, :]
        touch[:, :-1] |= trans[:, 1:]
        touch[:, 1:] |= trans[:, :-1]
        rr = out[:, :, 0].astype(np.int32)
        gg = out[:, :, 1].astype(np.int32)
        bb = out[:, :, 2].astype(np.int32)
        mx = np.maximum(np.maximum(rr, gg), bb)
        mn = np.minimum(np.minimum(rr, gg), bb)
        halo = (~trans) & touch & (mn >= 198) & ((mx - mn) <= 34)
        if not np.any(halo):
            break
        out[halo, 3] = 0

    return out


def process_sprite(stem: str, rel_dest: str, target_h: int, colors: int) -> bool:
    src = find_raw(stem)
    if src is None:
        print(f"SKIP missing sprite: {stem}")
        return False
    im = Image.open(src).convert("RGBA")
    arr = np.array(im)
    arr = flood_fill_white_bg(arr)

    # Trim tightly with small padding
    alpha = arr[:, :, 3]
    ys, xs = np.where(alpha > 20)
    if len(ys) == 0:
        print(f"ERROR empty sprite after bg removal: {src}")
        return False
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    cropped = arr[y0:y1, x0:x1]

    ch, cw = cropped.shape[:2]
    scale = target_h / max(1, ch)
    tw = max(1, int(round(cw * scale)))
    th = max(1, target_h)

    small_im = Image.fromarray(cropped, mode="RGBA").resize((tw, th), Image.Resampling.LANCZOS)
    s_arr = np.array(small_im)

    # Binary crisp alpha threshold & strip any faint remaining bright fringe
    s_alpha = s_arr[:, :, 3] >= 128
    s_arr[:, :, 3] = np.where(s_alpha, 255, 0)

    # Quantize opaque RGB to cohesive palette
    rgb_im = Image.fromarray(s_arr[:, :, :3], mode="RGB").quantize(
        colors=colors,
        method=Image.Quantize.MEDIANCUT,
        dither=Image.Dither.NONE,
    ).convert("RGB")
    q_arr = np.array(rgb_im)
    final = np.dstack([q_arr, s_arr[:, :, 3]])

    # Add 2px clean transparent padding
    padded = np.zeros((th + 4, tw + 4, 4), dtype=np.uint8)
    padded[2 : 2 + th, 2 : 2 + tw] = final

    dest = SPRITE_OUT / rel_dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(padded, mode="RGBA").save(dest, format="PNG", optimize=True)
    print(f"SPRITE  {rel_dest} ({padded.shape[1]}x{padded.shape[0]} RGBA)")
    return True


def main() -> None:
    tex_ok = sum(1 for name, is_outer in TEXTURES if process_texture(name, is_outer))
    spr_ok = sum(1 for stem, rel, th, cols in SPRITES if process_sprite(stem, rel, th, cols))
    print(f"Done: {tex_ok}/{len(TEXTURES)} textures, {spr_ok}/{len(SPRITES)} sprites")


if __name__ == "__main__":
    main()
