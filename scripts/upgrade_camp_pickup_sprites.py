"""Upgrade weak camp/pickup sprites with crisp, shaded 32-bit pixel art.

Replaces:
- public/assets/sprites/camp/banner.png (blank yellow rectangle -> crimson & gold pennant)
- public/assets/sprites/camp/totem.png (goofy cartoon face -> carved oak & slate rune totem)
- public/assets/sprites/pickups/berry.png (flat neon-green apple -> ruby wild berry cluster)
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SPRITES = ROOT / "public" / "assets" / "sprites"


def hx(c: str, a: int = 255) -> tuple[int, int, int, int]:
    v = c.lstrip("#")
    return (int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), a)


def put(arr: np.ndarray, x: int, y: int, col: tuple[int, int, int, int]) -> None:
    h, w, _ = arr.shape
    if 0 <= x < w and 0 <= y < h:
        arr[y, x] = col


def rect(arr: np.ndarray, x0: int, y0: int, w: int, h: int, col: tuple[int, int, int, int]) -> None:
    for y in range(y0, y0 + h):
        for x in range(x0, x0 + w):
            put(arr, x, y, col)


def add_outline(arr: np.ndarray, outline_col: tuple[int, int, int, int]) -> np.ndarray:
    h, w, _ = arr.shape
    out = arr.copy()
    alpha = arr[:, :, 3] > 0
    for y in range(h):
        for x in range(w):
            if alpha[y, x]:
                continue
            for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and alpha[ny, nx]:
                    out[y, x] = outline_col
                    break
    return out


def build_banner() -> Image.Image:
    w, h = 48, 80
    arr = np.zeros((h, w, 4), dtype=np.uint8)

    outline = hx("#171210")
    wood_d = hx("#3d281a")
    wood_m = hx("#61402a")
    wood_l = hx("#875c3c")
    iron_d = hx("#3d454a")
    iron_m = hx("#67737a")
    iron_l = hx("#9aa6ad")

    crim_d = hx("#5c1c1e")
    crim_m = hx("#8f282a")
    crim_l = hx("#ba3c34")
    crim_hi = hx("#d45742")

    gold_d = hx("#855a20")
    gold_m = hx("#c48f2e")
    gold_l = hx("#ecc45a")
    gold_hi = hx("#fff0a8")

    # Pole (x = 9..12, y = 10..77)
    for y in range(11, 77):
        put(arr, 9, y, wood_d)
        put(arr, 10, y, wood_m)
        put(arr, 11, y, wood_l if y % 7 != 0 else wood_m)
        put(arr, 12, y, wood_d)

    # Pole base iron ferrule & leather wraps
    rect(arr, 9, 73, 4, 3, iron_d)
    rect(arr, 10, 73, 2, 2, iron_m)
    rect(arr, 9, 17, 4, 2, gold_d)
    rect(arr, 10, 17, 2, 1, gold_l)
    rect(arr, 9, 43, 4, 2, iron_d)
    rect(arr, 10, 43, 2, 1, iron_m)

    # Metal spearhead finial at top
    rect(arr, 10, 3, 2, 8, iron_m)
    put(arr, 10, 2, iron_l)
    put(arr, 9, 6, iron_d)
    rect(arr, 9, 7, 1, 3, iron_m)
    rect(arr, 12, 7, 1, 3, iron_d)
    rect(arr, 10, 4, 1, 4, iron_l)
    rect(arr, 9, 10, 4, 2, gold_d)
    rect(arr, 10, 10, 2, 1, gold_l)

    # Short horizontal crossbar holding cloth
    rect(arr, 12, 16, 4, 2, wood_d)
    rect(arr, 12, 16, 3, 1, wood_l)

    # Waving crimson pennant (x = 12..44, y = 16..42 with swallowtail notch & tattered hem)
    for x in range(12, 45):
        t = (x - 12) / 32.0
        wave = math.sin(t * math.pi * 2.1) * 2.2 + t * 2.0
        top = int(round(16 + wave))
        bot = int(round(41 + wave - t * 6.0))

        # Swallowtail cutout on right edge
        if x > 36:
            depth = (x - 36) / 8.0
            mid = (top + bot) * 0.5
            notch_half = depth * 6.5
        else:
            mid = -999.0
            notch_half = 0.0

        # Tattered lower tip
        tatter = ((x * 7) % 5 == 0 and x > 22)

        for y in range(top, bot + 1):
            if abs(y - mid) < notch_half:
                continue
            if y == bot and tatter:
                continue

            # Fold shading
            fold = math.sin(t * math.pi * 3.0 + (y - top) * 0.14)
            is_border = y <= top + 1 or y >= bot - 1 or x <= 13
            if is_border:
                if y <= top + 1:
                    put(arr, x, y, gold_l if fold > -0.2 else gold_m)
                else:
                    put(arr, x, y, gold_m if fold > 0.1 else gold_d)
            else:
                if fold > 0.55:
                    put(arr, x, y, crim_hi)
                elif fold > 0.05:
                    put(arr, x, y, crim_l)
                elif fold > -0.5:
                    put(arr, x, y, crim_m)
                else:
                    put(arr, x, y, crim_d)

    # Crisp golden flame emblem centered on banner (x ~ 25, y ~ 29)
    flame = [
        (0, -6, gold_hi),
        (0, -5, gold_hi), (-1, -5, gold_l), (1, -5, gold_l),
        (-1, -4, gold_hi), (0, -4, gold_hi), (1, -4, gold_l),
        (-2, -3, gold_l), (-1, -3, gold_hi), (0, -3, gold_hi), (1, -3, gold_l), (2, -3, gold_d),
        (-3, -2, gold_m), (-2, -2, gold_l), (-1, -2, gold_hi), (0, -2, gold_hi), (1, -2, gold_l), (2, -2, gold_m),
        (-3, -1, gold_d), (-2, -1, gold_l), (-1, -1, gold_l), (0, -1, gold_hi), (1, -1, gold_l), (2, -1, gold_m), (3, -1, gold_d),
        (-3, 0, gold_d), (-2, 0, gold_m), (-1, 0, gold_l), (0, 0, gold_hi), (1, 0, gold_l), (2, 0, gold_m), (3, 0, gold_d),
        (-2, 1, gold_d), (-1, 1, gold_m), (0, 1, gold_l), (1, 1, gold_m), (2, 1, gold_d),
        (-1, 2, gold_d), (0, 2, gold_m), (1, 2, gold_d),
    ]
    for fx, fy, fc in flame:
        put(arr, 24 + fx, 29 + fy, fc)

    # Subtle small diamond rivets along hoist
    put(arr, 13, 21, gold_hi)
    put(arr, 13, 35, gold_hi)

    out = add_outline(arr, outline)
    return Image.fromarray(out, mode="RGBA").resize((w * 2, h * 2), Image.Resampling.NEAREST)


def build_totem() -> Image.Image:
    w, h = 34, 84
    arr = np.zeros((h, w, 4), dtype=np.uint8)

    outline = hx("#141918")
    stone_d = hx("#333c3e")
    stone_m = hx("#4d595c")
    stone_l = hx("#6f7d7e")
    stone_hi = hx("#8f9c9b")

    wood_d = hx("#36261d")
    wood_m = hx("#523a2c")
    wood_l = hx("#70513c")
    wood_hi = hx("#8a664b")

    rune_t1 = hx("#2d7a78")
    rune_t2 = hx("#58d6c8")
    rune_t3 = hx("#b8fff5")

    rune_a1 = hx("#945520")
    rune_a2 = hx("#e69b38")
    rune_a3 = hx("#ffe794")

    moss_d = hx("#2c472b")
    moss_m = hx("#41693c")

    # Beveled carved slate base pedestal (y = 66..80)
    rect(arr, 5, 75, 24, 5, stone_d)
    rect(arr, 6, 74, 22, 4, stone_m)
    rect(arr, 7, 74, 10, 2, stone_l)
    rect(arr, 7, 68, 20, 7, stone_m)
    rect(arr, 7, 68, 18, 2, stone_l)
    rect(arr, 8, 68, 10, 1, stone_hi)
    rect(arr, 23, 68, 4, 7, stone_d)
    # Moss patches on pedestal corners
    rect(arr, 6, 73, 4, 2, moss_d)
    rect(arr, 6, 72, 3, 2, moss_m)
    rect(arr, 23, 72, 3, 2, moss_d)
    rect(arr, 24, 71, 2, 1, moss_m)

    # Carved dark-oak monolith pillar (y = 22..68, x = 10..23)
    for y in range(22, 68):
        for x in range(10, 24):
            grain = (x * 13 + y * 3) % 11
            if x >= 21:
                col = wood_d
            elif x <= 12:
                col = wood_hi if grain < 4 else wood_l
            elif grain == 0:
                col = wood_d
            elif grain < 5:
                col = wood_m
            else:
                col = wood_l
            put(arr, x, y, col)

    # Carved stone collar bands framing three rune tiers
    for by in (22, 37, 52, 65):
        rect(arr, 9, by, 16, 3, stone_d)
        rect(arr, 9, by, 15, 2, stone_m)
        rect(arr, 10, by, 9, 1, stone_l)

    # Side carved stone wing-fin accents (adds heroic RPG silhouette)
    for side in (-1, 1):
        bx = 16 if side < 0 else 17
        for dy in range(0, 12):
            off = 8 + (0 if dy < 5 else 1 if dy < 9 else 2)
            px = bx + side * off
            py = 26 + dy
            put(arr, px, py, stone_l if side < 0 else stone_d)
            put(arr, px - side, py, stone_m)
        put(arr, bx + side * 8, 25, stone_hi if side < 0 else stone_m)

    # Glowing engraved elemental runes (top turquoise diamond, mid amber chevron, low turquoise bar)
    # Tier 1: Turquoise diamond rune (y = 27..35)
    for dx, dy, c in [
        (0, -3, rune_t2), (-1, -2, rune_t1), (0, -2, rune_t3), (1, -2, rune_t1),
        (-2, -1, rune_t1), (-1, -1, rune_t2), (0, -1, rune_t3), (1, -1, rune_t2), (2, -1, rune_t1),
        (-1, 0, rune_t1), (0, 0, rune_t2), (1, 0, rune_t1), (0, 1, rune_t2),
    ]:
        put(arr, 16 + dx, 31 + dy, c)

    # Tier 2: Amber hearth rune (y = 42..50)
    for dx, dy, c in [
        (-3, -2, rune_a1), (-2, -2, rune_a2), (2, -2, rune_a2), (3, -2, rune_a1),
        (-2, -1, rune_a1), (-1, -1, rune_a2), (0, -1, rune_a3), (1, -1, rune_a2), (2, -1, rune_a1),
        (0, 0, rune_a3), (-1, 1, rune_a2), (0, 1, rune_a2), (1, 1, rune_a2),
        (0, 2, rune_a1),
    ]:
        put(arr, 16 + dx, 45 + dy, c)

    # Tier 3: Turquoise glyph rune (y = 56..63)
    for dx, dy, c in [
        (-2, -2, rune_t2), (2, -2, rune_t2),
        (-1, -1, rune_t2), (0, -1, rune_t3), (1, -1, rune_t2),
        (-3, 0, rune_t1), (0, 0, rune_t3), (3, 0, rune_t1),
        (0, 1, rune_t2), (-2, 2, rune_t1), (2, 2, rune_t1),
    ]:
        put(arr, 16 + dx, 59 + dy, c)

    # Hovering glowing crystal crown above pillar (y = 4..18)
    for dy in range(-7, 8):
        half_w = max(0, 4 - abs(dy) * 0.62)
        hw = int(round(half_w))
        for dx in range(-hw, hw + 1):
            if dx < 0 and dy < 1:
                col = rune_t3
            elif dx <= 0:
                col = rune_t2
            else:
                col = rune_t1
            put(arr, 16 + dx, 11 + dy, col)
    # Tiny bright specular spark
    put(arr, 15, 9, hx("#ffffff"))

    out = add_outline(arr, outline)
    return Image.fromarray(out, mode="RGBA").resize((w * 2, h * 2), Image.Resampling.NEAREST)


def build_berry() -> Image.Image:
    w, h = 32, 32
    arr = np.zeros((h, w, 4), dtype=np.uint8)

    outline = hx("#171216")
    leaf_d = hx("#234729")
    leaf_m = hx("#39733f")
    leaf_l = hx("#63a355")
    stem = hx("#523a26")

    ber_d = hx("#5c1328")
    ber_m = hx("#9c1f3d")
    ber_l = hx("#d43854")
    ber_hi = hx("#f78392")
    spec = hx("#ffe8ec")

    # Small woody twig
    for tx, ty in ((15, 6), (16, 7), (16, 8), (16, 9), (15, 10)):
        put(arr, tx, ty, stem)

    # Two dark emerald forest leaves behind berries
    left_leaf = [
        (8, 12), (9, 11), (10, 10), (11, 10), (12, 10), (13, 10), (14, 11),
        (9, 12), (10, 11), (11, 11), (12, 11), (13, 11), (14, 12), (15, 12),
        (10, 12), (11, 12), (12, 12), (13, 12), (11, 13), (12, 13), (13, 13),
    ]
    for lx, ly in left_leaf:
        col = leaf_l if ly == 10 else leaf_d if ly >= 13 else leaf_m
        put(arr, lx, ly, col)

    right_leaf = [
        (17, 11), (18, 10), (19, 9), (20, 9), (21, 9), (22, 10), (23, 11),
        (17, 12), (18, 11), (19, 10), (20, 10), (21, 10), (22, 11),
        (18, 12), (19, 11), (20, 11), (21, 11), (19, 12), (20, 12), (21, 12),
    ]
    for lx, ly in right_leaf:
        col = leaf_l if ly == 9 else leaf_d if ly >= 12 else leaf_m
        put(arr, lx, ly, col)

    # Helper to draw a plump shaded ruby berry
    def draw_berry(cx: float, cy: float, r: float) -> None:
        for y in range(int(cy - r - 1), int(cy + r + 2)):
            for x in range(int(cx - r - 1), int(cx + r + 2)):
                dx = (x - cx) / r
                dy = (y - cy) / r
                d = math.sqrt(dx * dx + dy * dy)
                if d > 1.0:
                    continue
                lit = -(dx * 0.55 + dy * 0.72)
                if lit > 0.58:
                    col = ber_hi
                elif lit > 0.14:
                    col = ber_l
                elif lit > -0.32:
                    col = ber_m
                else:
                    col = ber_d
                put(arr, x, y, col)
        # Crisp glossy highlight pixel
        put(arr, int(round(cx - r * 0.35)), int(round(cy - r * 0.35)), spec)

    # Back pair + foreground hero berry
    draw_berry(11.5, 18.0, 5.2)
    draw_berry(20.5, 18.0, 5.2)
    draw_berry(16.0, 21.8, 5.6)

    out = add_outline(arr, outline)
    return Image.fromarray(out, mode="RGBA").resize((w * 2, h * 2), Image.Resampling.NEAREST)


def main() -> None:
    b = build_banner()
    b.save(SPRITES / "camp" / "banner.png", format="PNG", optimize=True)
    print(f"wrote camp/banner.png ({b.size[0]}x{b.size[1]} RGBA)")

    t = build_totem()
    t.save(SPRITES / "camp" / "totem.png", format="PNG", optimize=True)
    print(f"wrote camp/totem.png ({t.size[0]}x{t.size[1]} RGBA)")

    br = build_berry()
    br.save(SPRITES / "pickups" / "berry.png", format="PNG", optimize=True)
    print(f"wrote pickups/berry.png ({br.size[0]}x{br.size[1]} RGBA)")


if __name__ == "__main__":
    main()
