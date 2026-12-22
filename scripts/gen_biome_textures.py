"""Generate 10 crisp, calm, 100% toroidally seamless pixel-art biome textures.

Each tile is authored on a native 256x256 pixel-art grid and upscaled 2x with
NEAREST to 512x512 RGB PNG so that when rendered in-game at TERRAIN_PATTERN_SCALE
= 0.75, one ground pixel spans ~1.5 world units (matching unit/tree sprite density).

Usage:
    python scripts/gen_biome_textures.py
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Callable

import numpy as np
from PIL import Image

N = 256
OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "assets" / "textures"

BAYER_4X4 = (
    np.array(
        [
            [0, 8, 2, 10],
            [12, 4, 14, 6],
            [3, 11, 1, 9],
            [15, 7, 13, 5],
        ],
        dtype=np.float32,
    )
    / 16.0
)


def hex_rgb(value: str) -> tuple[int, int, int]:
    v = value.lstrip("#")
    return (int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16))


def periodic_value_noise(
    rng: np.random.Generator,
    freq: int,
    size: int = N,
    warp_x: np.ndarray | None = None,
    warp_y: np.ndarray | None = None,
) -> np.ndarray:
    """Smooth toroidally wrapping value noise using cosine interpolation."""
    grid = rng.random((freq, freq), dtype=np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    if warp_x is not None:
        xx = (xx + warp_x) % size
    if warp_y is not None:
        yy = (yy + warp_y) % size

    fx = (xx / size) * freq
    fy = (yy / size) * freq
    x0 = np.floor(fx).astype(np.int32) % freq
    y0 = np.floor(fy).astype(np.int32) % freq
    x1 = (x0 + 1) % freq
    y1 = (y0 + 1) % freq
    tx = fx - np.floor(fx)
    ty = fy - np.floor(fy)
    # Smoothstep
    sx = tx * tx * (3.0 - 2.0 * tx)
    sy = ty * ty * (3.0 - 2.0 * ty)

    v00 = grid[y0, x0]
    v10 = grid[y0, x1]
    v01 = grid[y1, x0]
    v11 = grid[y1, x1]
    top = v00 * (1.0 - sx) + v10 * sx
    bot = v01 * (1.0 - sx) + v11 * sx
    return top * (1.0 - sy) + bot * sy


def periodic_fbm(
    rng: np.random.Generator,
    octaves: list[tuple[int, float]],
    size: int = N,
    warp: float = 0.0,
) -> np.ndarray:
    wx = None
    wy = None
    if warp > 0.0:
        wx = (periodic_value_noise(rng, 4, size) - 0.5) * warp
        wy = (periodic_value_noise(rng, 4, size) - 0.5) * warp
    acc = np.zeros((size, size), dtype=np.float32)
    total = 0.0
    for freq, amp in octaves:
        acc += periodic_value_noise(rng, freq, size, wx, wy) * amp
        total += amp
    acc /= max(1e-6, total)
    # Gentle contrast stretch so bands sit evenly
    lo = float(np.percentile(acc, 4))
    hi = float(np.percentile(acc, 96))
    return np.clip((acc - lo) / max(1e-5, hi - lo), 0.0, 1.0)


def quantize_banded(
    field: np.ndarray,
    palette_hex: list[str],
    dither_strength: float = 0.08,
) -> np.ndarray:
    """Quantize a [0,1] scalar field into calm pixel-art bands with subtle Bayer edges."""
    levels = len(palette_hex)
    bayer = np.tile(BAYER_4X4, (field.shape[0] // 4, field.shape[1] // 4)) - 0.5
    dithered = np.clip(field + bayer * dither_strength, 0.0, 0.9999)
    idx = np.floor(dithered * levels).astype(np.int32)
    idx = np.clip(idx, 0, levels - 1)
    pal = np.array([hex_rgb(c) for c in palette_hex], dtype=np.uint8)
    return pal[idx]


def put_px(img: np.ndarray, x: int, y: int, color: tuple[int, int, int]) -> None:
    img[y % N, x % N] = color


def fill_ellipse(
    img: np.ndarray,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    color: tuple[int, int, int],
) -> None:
    x0 = int(math.floor(cx - rx))
    x1 = int(math.ceil(cx + rx))
    y0 = int(math.floor(cy - ry))
    y1 = int(math.ceil(cy + ry))
    irx = 1.0 / max(0.5, rx)
    iry = 1.0 / max(0.5, ry)
    for y in range(y0, y1 + 1):
        dy = (y - cy) * iry
        dy2 = dy * dy
        if dy2 > 1.0:
            continue
        for x in range(x0, x1 + 1):
            dx = (x - cx) * irx
            if dx * dx + dy2 <= 1.0:
                img[y % N, x % N] = color


def draw_grass_tuft(
    img: np.ndarray,
    x: int,
    y: int,
    dark: tuple[int, int, int],
    mid: tuple[int, int, int],
    tip: tuple[int, int, int],
    variant: int,
) -> None:
    # Subtle 1px shadow base
    put_px(img, x, y + 1, dark)
    put_px(img, x + 1, y + 1, dark)
    if variant == 0:
        # 3-blade classic RPG tuft
        put_px(img, x - 1, y, mid)
        put_px(img, x - 2, y - 1, tip)
        put_px(img, x, y, mid)
        put_px(img, x, y - 1, tip)
        put_px(img, x + 1, y, mid)
        put_px(img, x + 2, y - 1, mid)
    elif variant == 1:
        # Small 2-blade tuft
        put_px(img, x, y, mid)
        put_px(img, x - 1, y - 1, tip)
        put_px(img, x + 1, y, mid)
        put_px(img, x + 1, y - 1, tip)
    else:
        # Wind-bent tuft leaning right
        put_px(img, x - 1, y, mid)
        put_px(img, x, y - 1, tip)
        put_px(img, x, y, mid)
        put_px(img, x + 1, y - 1, tip)
        put_px(img, x + 2, y - 1, mid)


def draw_pebble_cluster(
    img: np.ndarray,
    x: int,
    y: int,
    shadow: tuple[int, int, int],
    mid: tuple[int, int, int],
    hi: tuple[int, int, int],
    variant: int,
) -> None:
    if variant == 0:
        put_px(img, x, y, mid)
        put_px(img, x + 1, y, mid)
        put_px(img, x, y - 1, hi)
        put_px(img, x + 1, y + 1, shadow)
        put_px(img, x + 3, y + 1, mid)
        put_px(img, x + 3, y, hi)
    else:
        put_px(img, x, y, hi)
        put_px(img, x + 1, y, mid)
        put_px(img, x, y + 1, shadow)
        put_px(img, x + 1, y + 1, shadow)


def fill_organic_blob(
    img: np.ndarray,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    color: tuple[int, int, int],
    phase: float = 0.0,
) -> None:
    """Fill an ellipse with subtle angular scalloped breakup so foliage feels leafy, not geometric."""
    pad = 2
    x0 = int(math.floor(cx - rx - pad))
    x1 = int(math.ceil(cx + rx + pad))
    y0 = int(math.floor(cy - ry - pad))
    y1 = int(math.ceil(cy + ry + pad))
    irx = 1.0 / max(0.5, rx)
    iry = 1.0 / max(0.5, ry)
    for y in range(y0, y1 + 1):
        dy = (y - cy) * iry
        for x in range(x0, x1 + 1):
            dx = (x - cx) * irx
            d = math.sqrt(dx * dx + dy * dy)
            ang = math.atan2(dy, dx)
            scallop = 1.0 + 0.14 * math.sin(ang * 5.0 + phase) + 0.08 * math.cos(ang * 9.0 - phase * 1.7)
            if d <= scallop:
                img[y % N, x % N] = color


def draw_canopy_crown(
    img: np.ndarray,
    cx: int,
    cy: int,
    radius: int,
    shadow: tuple[int, int, int],
    dark: tuple[int, int, int],
    mid: tuple[int, int, int],
    hi: tuple[int, int, int],
    rim: tuple[int, int, int],
    lobes: list[tuple[float, float, float]],
) -> None:
    seed_phase = (cx * 0.13 + cy * 0.29) % (math.pi * 2.0)
    # Bottom-right ground/under-canopy shadow
    for i, (ox, oy, rr) in enumerate(lobes):
        fill_organic_blob(
            img,
            cx + ox * radius + 3,
            cy + oy * radius + 4,
            rr * radius,
            rr * radius * 0.90,
            shadow,
            seed_phase + i * 1.3,
        )
    # Dark outer silhouette
    for i, (ox, oy, rr) in enumerate(lobes):
        fill_organic_blob(
            img,
            cx + ox * radius,
            cy + oy * radius,
            rr * radius,
            rr * radius * 0.90,
            dark,
            seed_phase + i * 1.3,
        )
    # Mid crown body shifted slightly toward top-left light
    for i, (ox, oy, rr) in enumerate(lobes):
        fill_organic_blob(
            img,
            cx + ox * radius - 1.2,
            cy + oy * radius - 1.5,
            rr * radius * 0.78,
            rr * radius * 0.72,
            mid,
            seed_phase + i * 1.3 + 0.4,
        )
    # Sunlit leaf clusters on top-left
    for i, (ox, oy, rr) in enumerate(lobes):
        if ox + oy < 0.35:
            fill_organic_blob(
                img,
                cx + ox * radius - 2.2,
                cy + oy * radius - 2.6,
                rr * radius * 0.46,
                rr * radius * 0.38,
                hi,
                seed_phase + i * 1.9,
            )
    # Crisp tiny leaf-cluster accent flecks on top-left
    fill_organic_blob(
        img,
        cx - radius * 0.24,
        cy - radius * 0.32,
        max(1.8, radius * 0.19),
        max(1.4, radius * 0.15),
        rim,
        seed_phase + 2.1,
    )
    fill_organic_blob(
        img,
        cx + radius * 0.08,
        cy - radius * 0.42,
        max(1.4, radius * 0.14),
        max(1.2, radius * 0.12),
        rim,
        seed_phase + 4.2,
    )


def draw_crag_ledge(
    img: np.ndarray,
    cx: int,
    cy: int,
    rx: int,
    ry: int,
    shadow: tuple[int, int, int],
    base: tuple[int, int, int],
    mid: tuple[int, int, int],
    hi: tuple[int, int, int],
    crack: tuple[int, int, int] | None = None,
) -> None:
    # Lower-right stepped cliff shadow
    fill_ellipse(img, cx + 3, cy + 4, rx, ry, shadow)
    fill_ellipse(img, cx + 1, cy + 2, rx, ry, base)
    # Flat top shelf
    fill_ellipse(img, cx - 1, cy - 1, rx * 0.88, ry * 0.82, mid)
    # Upper-left bevel rim
    fill_ellipse(img, cx - 3, cy - 3, rx * 0.52, ry * 0.42, hi)
    # Re-cut slight flat notch for rockier look
    fill_ellipse(img, cx - 1, cy - 1, rx * 0.44, ry * 0.34, mid)
    if crack is not None:
        x = cx - rx // 3
        y = cy
        for _ in range(max(4, rx // 2)):
            put_px(img, x, y, crack)
            x += 1
            if (x + y) % 3 == 0:
                y += 1


def draw_fracture(
    img: np.ndarray,
    rng: np.random.Generator,
    x: int,
    y: int,
    length: int,
    color: tuple[int, int, int],
    ember: tuple[int, int, int] | None = None,
) -> tuple[int, int]:
    dx = 1 if rng.random() > 0.35 else -1
    dy = 1 if rng.random() > 0.5 else -1
    cx, cy = x, y
    for i in range(length):
        put_px(img, cx, cy, color)
        if rng.random() < 0.65:
            cx += dx
        else:
            cy += dy
        if ember is not None and i == length // 2 and rng.random() < 0.45:
            put_px(img, cx, cy, ember)
    return (cx % N, cy % N)


def save_tile(arr: np.ndarray, filename: str) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    im = Image.fromarray(arr, mode="RGB").resize((512, 512), Image.Resampling.NEAREST)
    path = OUT_DIR / filename
    im.save(path, format="PNG", optimize=True)
    print(f"wrote {path.name} ({im.size[0]}x{im.size[1]} {im.mode})")


# ---------------------------------------------------------------------------
# Biome Generators
# ---------------------------------------------------------------------------


def gen_woodland_ground(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    field = periodic_fbm(rng, [(4, 0.55), (8, 0.3), (16, 0.15)], warp=26.0)
    img = quantize_banded(field, ["#2f4b31", "#355436", "#3c5e3b", "#446a41"], dither_strength=0.10)

    # Very subtle sunlit patch ribbons with Bayer edge transition
    sun = periodic_fbm(rng, [(3, 0.7), (6, 0.3)], warp=18.0)
    bayer = np.tile(BAYER_4X4, (N // 4, N // 4)) - 0.5
    light_moss = hex_rgb("#497044")
    mask = (sun + bayer * 0.10) > 0.88
    img[mask] = light_moss

    # Sparse classic 3-blade grass tufts
    tuft_dark = hex_rgb("#243b26")
    tuft_mid = hex_rgb("#4f7c49")
    tuft_tip = hex_rgb("#689859")
    for _ in range(46):
        tx = int(rng.integers(0, N))
        ty = int(rng.integers(0, N))
        draw_grass_tuft(img, tx, ty, tuft_dark, tuft_mid, tuft_tip, int(rng.integers(0, 3)))

    # Sparse tiny muted wildflower pairs
    flower_colors = [hex_rgb("#d6d0a8"), hex_rgb("#d9bd68"), hex_rgb("#a89cc4")]
    stem = hex_rgb("#2a442c")
    for _ in range(12):
        fx = int(rng.integers(0, N))
        fy = int(rng.integers(0, N))
        col = flower_colors[int(rng.integers(0, len(flower_colors)))]
        put_px(img, fx, fy + 1, stem)
        put_px(img, fx, fy, col)
        put_px(img, fx + 3, fy + 2, stem)
        put_px(img, fx + 3, fy + 1, col)

    # Subtle pebbles / twigs
    peb_s, peb_m, peb_h = hex_rgb("#2a3a2c"), hex_rgb("#5a6756"), hex_rgb("#73816c")
    for _ in range(18):
        draw_pebble_cluster(img, int(rng.integers(0, N)), int(rng.integers(0, N)), peb_s, peb_m, peb_h, int(rng.integers(0, 2)))

    return img


def gen_woodland_outer(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    field = periodic_fbm(rng, [(4, 0.6), (8, 0.4)], warp=16.0)
    img = quantize_banded(field, ["#0f1b19", "#13221e", "#172924"], dither_strength=0.08)

    shadow = hex_rgb("#0b1412")
    dark = hex_rgb("#182f28")
    mid = hex_rgb("#214036")
    hi = hex_rgb("#2b5244")
    rim = hex_rgb("#376955")

    lobe_sets = [
        [(0.0, 0.0, 0.68), (-0.42, -0.25, 0.48), (0.44, -0.2, 0.45), (-0.32, 0.35, 0.46), (0.35, 0.32, 0.48)],
        [(0.0, 0.0, 0.72), (-0.48, 0.0, 0.46), (0.46, 0.05, 0.44), (0.0, -0.46, 0.45), (0.02, 0.44, 0.44)],
        [(0.0, 0.0, 0.66), (-0.36, -0.34, 0.46), (0.36, -0.3, 0.44), (0.0, 0.42, 0.5)],
    ]

    # Jittered grid covering the full tile with overlapping top-down crowns
    cols, rows = 6, 6
    cell_x, cell_y = N / cols, N / rows
    centers: list[tuple[int, int, int, int]] = []
    for gy in range(rows):
        for gx in range(cols):
            cx = int((gx + 0.5 + (rng.random() - 0.5) * 0.55) * cell_x) % N
            cy = int((gy + 0.5 + (rng.random() - 0.5) * 0.55) * cell_y) % N
            rad = int(rng.integers(22, 31))
            lobe_idx = int(rng.integers(0, len(lobe_sets)))
            centers.append((cx, cy, rad, lobe_idx))

    rng.shuffle(centers)
    for cx, cy, rad, lobe_idx in centers:
        draw_canopy_crown(img, cx, cy, rad, shadow, dark, mid, hi, rim, lobe_sets[lobe_idx])

    return img


def gen_ashen_ground(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    # Slightly wind-swept horizontal drift
    field = periodic_fbm(rng, [(4, 0.55), (8, 0.30), (16, 0.15)], warp=28.0)
    img = quantize_banded(field, ["#332927", "#3c312e", "#453834", "#4e403b"], dither_strength=0.10)

    # Subtle basalt hairline fractures
    crack_col = hex_rgb("#271e1c")
    ember_dim = hex_rgb("#9e4828")
    ember_hot = hex_rgb("#cf6c36")
    ember_spots: list[tuple[int, int]] = []
    for _ in range(14):
        ex, ey = draw_fracture(
            img,
            rng,
            int(rng.integers(0, N)),
            int(rng.integers(0, N)),
            int(rng.integers(10, 22)),
            crack_col,
            ember_dim,
        )
        ember_spots.append((ex, ey))

    # 6-8 tiny muted ember specks tucked inside crack junctions
    for i in range(7):
        ex, ey = ember_spots[i % len(ember_spots)]
        put_px(img, ex, ey, ember_dim)
        if i % 2 == 0:
            put_px(img, ex + 1, ey, ember_hot)

    # Sparse basalt pebble trios
    peb_s, peb_m, peb_h = hex_rgb("#241b19"), hex_rgb("#584a45"), hex_rgb("#6e5e57")
    for _ in range(28):
        draw_pebble_cluster(img, int(rng.integers(0, N)), int(rng.integers(0, N)), peb_s, peb_m, peb_h, int(rng.integers(0, 2)))

    return img


def gen_ashen_outer(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    field = periodic_fbm(rng, [(4, 0.6), (8, 0.4)], warp=18.0)
    img = quantize_banded(field, ["#171211", "#1e1716", "#251d1b"], dither_strength=0.09)

    shadow = hex_rgb("#110d0c")
    base = hex_rgb("#29201e")
    mid = hex_rgb("#352a27")
    hi = hex_rgb("#463834")
    lava_dark = hex_rgb("#6b2818")
    lava_glow = hex_rgb("#943b1e")

    # Faint deep lava veins underneath edges
    for _ in range(7):
        draw_fracture(img, rng, int(rng.integers(0, N)), int(rng.integers(0, N)), int(rng.integers(18, 34)), lava_dark, lava_glow)

    # Broad stepped basalt crag ledges
    cols, rows = 5, 5
    for gy in range(rows):
        for gx in range(cols):
            cx = int((gx + 0.5 + (rng.random() - 0.5) * 0.55) * (N / cols)) % N
            cy = int((gy + 0.5 + (rng.random() - 0.5) * 0.55) * (N / rows)) % N
            rx = int(rng.integers(18, 30))
            ry = int(rng.integers(14, 24))
            draw_crag_ledge(img, cx, cy, rx, ry, shadow, base, mid, hi, crack=shadow if rng.random() < 0.6 else None)

    return img


def gen_fen_ground(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    field = periodic_fbm(rng, [(4, 0.55), (8, 0.30), (16, 0.15)], warp=24.0)
    img = quantize_banded(field, ["#273c35", "#2e463d", "#365146", "#3f5d50"], dither_strength=0.10)

    # Soft olive moss cushions
    moss_mid = hex_rgb("#507447")
    moss_hi = hex_rgb("#638951")
    for _ in range(18):
        mx = int(rng.integers(0, N))
        my = int(rng.integers(0, N))
        rx = float(rng.uniform(4.5, 9.0))
        ry = rx * float(rng.uniform(0.65, 0.85))
        fill_ellipse(img, mx, my, rx, ry, moss_mid)
        fill_ellipse(img, mx - 1.2, my - 1.2, rx * 0.5, ry * 0.45, moss_hi)

    # 4-5 small shallow dark bog puddles with damp edges & pale-teal glint
    mud = hex_rgb("#21322c")
    water = hex_rgb("#1c3534")
    glint = hex_rgb("#487370")
    for _ in range(5):
        px = int(rng.integers(0, N))
        py = int(rng.integers(0, N))
        rx = float(rng.uniform(10.0, 16.0))
        ry = rx * float(rng.uniform(0.6, 0.78))
        fill_ellipse(img, px, py, rx + 1.4, ry + 1.2, mud)
        fill_ellipse(img, px, py, rx, ry, water)
        # Pale-teal surface glint
        for k in range(3):
            put_px(img, int(px - rx * 0.35 + k), int(py - ry * 0.28), glint)
        put_px(img, int(px + rx * 0.2), int(py + ry * 0.25), glint)

    # Sparse marsh sedge tufts
    tuft_dark = hex_rgb("#1d3028")
    tuft_mid = hex_rgb("#4a6e54")
    tuft_tip = hex_rgb("#6a9464")
    for _ in range(34):
        draw_grass_tuft(img, int(rng.integers(0, N)), int(rng.integers(0, N)), tuft_dark, tuft_mid, tuft_tip, int(rng.integers(0, 3)))

    return img


def gen_fen_outer(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    field = periodic_fbm(rng, [(4, 0.65), (8, 0.35)], warp=20.0)
    img = quantize_banded(field, ["#0d1b18", "#11221e", "#162b26"], dither_strength=0.07)

    # Subtle horizontal marsh water ripple streaks
    ripple = hex_rgb("#203e38")
    for _ in range(34):
        rx = int(rng.integers(0, N))
        ry = int(rng.integers(0, N))
        rlen = int(rng.integers(6, 16))
        for k in range(rlen):
            put_px(img, rx + k, ry, ripple)

    # Overlapping dark top-down swamp canopy & reed-bank clusters
    shadow = hex_rgb("#091412")
    dark = hex_rgb("#162c25")
    mid = hex_rgb("#1f3d33")
    hi = hex_rgb("#284f41")
    rim = hex_rgb("#356651")
    lobe_sets = [
        [(0.0, 0.0, 0.65), (-0.42, -0.22, 0.45), (0.4, 0.28, 0.45)],
        [(0.0, 0.0, 0.68), (0.42, -0.24, 0.42), (-0.38, 0.3, 0.46)],
    ]
    cols, rows = 5, 5
    for gy in range(rows):
        for gx in range(cols):
            if rng.random() < 0.14:
                continue  # Keep occasional dark bog water openings
            cx = int((gx + 0.5 + (rng.random() - 0.5) * 0.55) * (N / cols)) % N
            cy = int((gy + 0.5 + (rng.random() - 0.5) * 0.55) * (N / rows)) % N
            draw_canopy_crown(
                img,
                cx,
                cy,
                int(rng.integers(20, 29)),
                shadow,
                dark,
                mid,
                hi,
                rim,
                lobe_sets[int(rng.integers(0, len(lobe_sets)))],
            )

    return img


def gen_highlands_ground(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    # Subtle diagonal wind-swept turf bands
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    wind = 0.5 + 0.5 * np.sin((xx + yy * 2.0) * (2.0 * math.pi / N) * 2.0)
    field = periodic_fbm(rng, [(4, 0.5), (8, 0.3), (16, 0.2)], warp=24.0)
    blended = np.clip(field * 0.78 + wind * 0.22, 0.0, 1.0)
    img = quantize_banded(blended, ["#394a3f", "#425548", "#4b6051", "#546a59"], dither_strength=0.10)

    # Flat recessed weathered slate stones (NO harsh black outline)
    st_shadow = hex_rgb("#2d3a35")
    st_mid = hex_rgb("#5e706d")
    st_hi = hex_rgb("#70827f")
    for _ in range(18):
        sx = int(rng.integers(0, N))
        sy = int(rng.integers(0, N))
        rx = float(rng.uniform(4.5, 9.5))
        ry = rx * float(rng.uniform(0.55, 0.78))
        fill_ellipse(img, sx + 1, sy + 1, rx, ry, st_shadow)
        fill_ellipse(img, sx, sy, rx, ry, st_mid)
        fill_ellipse(img, sx - 1.2, sy - 1.0, rx * 0.58, ry * 0.45, st_hi)

    # Sparse wind-bent grass tufts
    tuft_dark = hex_rgb("#2f3e34")
    tuft_mid = hex_rgb("#5d745f")
    tuft_tip = hex_rgb("#799177")
    for _ in range(38):
        draw_grass_tuft(img, int(rng.integers(0, N)), int(rng.integers(0, N)), tuft_dark, tuft_mid, tuft_tip, 2)

    # Tiny muted heather flecks
    heather = hex_rgb("#776785")
    heather_dim = hex_rgb("#5e516b")
    for _ in range(16):
        hx = int(rng.integers(0, N))
        hy = int(rng.integers(0, N))
        put_px(img, hx, hy, heather)
        put_px(img, hx + 2, hy + 1, heather_dim)

    return img


def gen_highlands_outer(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    field = periodic_fbm(rng, [(4, 0.6), (8, 0.4)], warp=16.0)
    img = quantize_banded(field, ["#182021", "#1e2729", "#243033"], dither_strength=0.08)

    shadow = hex_rgb("#121819")
    base = hex_rgb("#283437")
    mid = hex_rgb("#344246")
    hi = hex_rgb("#45555a")

    cols, rows = 5, 5
    for gy in range(rows):
        for gx in range(cols):
            cx = int((gx + 0.5 + (rng.random() - 0.5) * 0.52) * (N / cols)) % N
            cy = int((gy + 0.5 + (rng.random() - 0.5) * 0.52) * (N / rows)) % N
            draw_crag_ledge(
                img,
                cx,
                cy,
                int(rng.integers(19, 31)),
                int(rng.integers(14, 24)),
                shadow,
                base,
                mid,
                hi,
            )

    return img


def gen_ruins_ground(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    # Base mortar bed
    mortar_field = periodic_fbm(rng, [(4, 0.6), (8, 0.4)], warp=12.0)
    img = quantize_banded(mortar_field, ["#2a332d", "#2f3932", "#354038"], dither_strength=0.07)

    stone_shades = [
        (hex_rgb("#3f4a43"), hex_rgb("#49554d"), hex_rgb("#546258")),
        (hex_rgb("#445047"), hex_rgb("#4f5d53"), hex_rgb("#5b6b60")),
        (hex_rgb("#3b4640"), hex_rgb("#455149"), hex_rgb("#505e54")),
        (hex_rgb("#49554b"), hex_rgb("#556358"), hex_rgb("#627164")),
    ]

    # Staggered running-bond flagstones (varied heights/widths summing cleanly to N=256)
    row_heights = [32, 24, 32, 24, 32, 24, 32, 32, 24]
    assert sum(row_heights) == N
    y = 0
    for r_idx, rh in enumerate(row_heights):
        # Pick varied stone widths summing to N
        widths: list[int] = []
        rem = N
        while rem > 0:
            if rem <= 52:
                widths.append(rem)
                break
            w = int(rng.choice([32, 40, 48, 56]))
            if rem - w < 24:
                w = rem
            widths.append(w)
            rem -= w

        offset = int((r_idx % 2) * 20 + rng.integers(0, 14))
        x = offset
        for w in widths:
            base, mid, hi = stone_shades[int(rng.integers(0, len(stone_shades)))]
            # 1px recessed mortar gap on all edges
            for py in range(y + 1, y + rh - 1):
                for px in range(x + 1, x + w - 1):
                    # Soft chipped corners
                    on_left = px == x + 1
                    on_right = px == x + w - 2
                    on_top = py == y + 1
                    on_bot = py == y + rh - 2
                    if (on_left or on_right) and (on_top or on_bot):
                        continue
                    if on_top or on_left:
                        col = hi
                    elif on_bot or on_right:
                        col = base
                    else:
                        col = mid
                    put_px(img, px, py, col)

            # Occasional faint hairline crack
            if rng.random() < 0.28:
                draw_fracture(
                    img,
                    rng,
                    (x + int(rng.integers(6, max(7, w - 6)))) % N,
                    (y + int(rng.integers(4, max(5, rh - 4)))) % N,
                    int(rng.integers(5, 11)),
                    hex_rgb("#313c35"),
                )
            x += w
        y += rh

    # Soft organic moss patches creeping along mortar seams
    moss_field = periodic_fbm(rng, [(4, 0.5), (8, 0.35), (16, 0.15)], warp=20.0)
    moss_dark = hex_rgb("#344f34")
    moss_mid = hex_rgb("#43633c")
    moss_hi = hex_rgb("#547747")
    for _ in range(30):
        mx = int(rng.integers(0, N))
        my = int(rng.integers(0, N))
        if moss_field[my, mx] < 0.44:
            continue
        rx = float(rng.uniform(3.2, 7.2))
        ry = rx * float(rng.uniform(0.55, 0.82))
        ph = float(rng.uniform(0.0, math.pi * 2.0))
        fill_organic_blob(img, mx + 0.8, my + 0.8, rx, ry, moss_dark, ph)
        fill_organic_blob(img, mx, my, rx * 0.82, ry * 0.78, moss_mid, ph + 0.5)
        fill_organic_blob(img, mx - 1.0, my - 1.0, rx * 0.42, ry * 0.36, moss_hi, ph + 1.1)

    return img


def gen_ruins_outer(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    field = periodic_fbm(rng, [(4, 0.6), (8, 0.4)], warp=18.0)
    img = quantize_banded(field, ["#121c1a", "#172421", "#1d2d29"], dither_strength=0.08)

    shadow = hex_rgb("#0d1514")
    base = hex_rgb("#21332f")
    mid = hex_rgb("#2b423c")
    hi = hex_rgb("#3a564d")
    ivy_d = hex_rgb("#1c3329")
    ivy_m = hex_rgb("#284a39")

    # Large fallen mossy stone slabs
    cols, rows = 4, 4
    for gy in range(rows):
        for gx in range(cols):
            cx = int((gx + 0.5 + (rng.random() - 0.5) * 0.48) * (N / cols)) % N
            cy = int((gy + 0.5 + (rng.random() - 0.5) * 0.48) * (N / rows)) % N
            draw_crag_ledge(
                img,
                cx,
                cy,
                int(rng.integers(20, 30)),
                int(rng.integers(15, 24)),
                shadow,
                base,
                mid,
                hi,
                crack=shadow,
            )

    # Creeping dark ivy clusters over slab edges
    for _ in range(30):
        ix = int(rng.integers(0, N))
        iy = int(rng.integers(0, N))
        r = float(rng.uniform(4.5, 9.5))
        fill_ellipse(img, ix + 1, iy + 1, r, r * 0.78, ivy_d)
        fill_ellipse(img, ix, iy, r * 0.75, r * 0.6, ivy_m)

    return img


GENERATORS: list[tuple[str, int, Callable[[int], np.ndarray]]] = [
    ("woodland_ground.png", 101, gen_woodland_ground),
    ("woodland_outer.png", 102, gen_woodland_outer),
    ("ashen_ground.png", 201, gen_ashen_ground),
    ("ashen_outer.png", 202, gen_ashen_outer),
    ("fen_ground.png", 301, gen_fen_ground),
    ("fen_outer.png", 302, gen_fen_outer),
    ("highlands_ground.png", 401, gen_highlands_ground),
    ("highlands_outer.png", 402, gen_highlands_outer),
    ("ruins_ground.png", 501, gen_ruins_ground),
    ("ruins_outer.png", 502, gen_ruins_outer),
]


def main() -> None:
    for filename, seed, fn in GENERATORS:
        arr = fn(seed)
        save_tile(arr, filename)


if __name__ == "__main__":
    main()
