"""Fix obstacle sprites so they share a cohesive 16/32-bit woodland pixel-art style.

1. Replaces `public/assets/sprites/obstacles/rock.png` (previously a rigid grey
   Minecraft-style isometric cube with neon-lime slime) with a sculpted organic
   moss-capped boulder drawn on a crisp 48x40 native pixel grid upscaled 2x
   NEAREST to 96x80 RGBA.
2. Re-maps overly bright neon-lime moss pixels in `pillar.png` and `ruin_wall.png`
   to natural muted woodland moss shades while preserving stone pixels, shadows,
   1px dark outlines, and transparency.
"""

from __future__ import annotations

import colorsys
import math
from pathlib import Path

import numpy as np
from PIL import Image

OBS_DIR = Path(__file__).resolve().parent.parent / "public" / "assets" / "sprites" / "obstacles"


def hex_rgba(value: str, a: int = 255) -> tuple[int, int, int, int]:
    v = value.lstrip("#")
    return (int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), a)


def build_woodland_boulder() -> Image.Image:
    w, h = 48, 40
    img = np.zeros((h, w, 4), dtype=np.uint8)

    outline = hex_rgba("#161d1c")
    stone_shadow = hex_rgba("#384245")
    stone_dark = hex_rgba("#4d595d")
    stone_mid = hex_rgba("#657276")
    stone_hi = hex_rgba("#829091")
    stone_rim = hex_rgba("#9ca8a6")

    moss_dark = hex_rgba("#2f4e2d")
    moss_mid = hex_rgba("#42693b")
    moss_hi = hex_rgba("#5b8749")

    # Organic sculpted boulder body mask (slightly wider base, sloped top-left lit face)
    body = np.zeros((h, w), dtype=bool)
    cx, cy = 23.5, 22.0
    for y in range(h):
        for x in range(w):
            dx = (x - cx) / 18.8
            dy = (y - cy) / 14.2
            # Flatten bottom slightly so it sits grounded
            if dy > 0.35:
                dy = 0.35 + (dy - 0.35) * 1.48
            # Subtle angular asymmetry for natural faceted boulder
            ang = math.atan2(dy, dx)
            r_mod = (
                1.0
                + 0.09 * math.cos(ang * 2.0 - 0.5)
                + 0.06 * math.sin(ang * 3.0 + 0.8)
                + 0.04 * math.cos(ang * 5.0 + 1.9)
            )
            if math.sqrt(dx * dx + dy * dy) <= r_mod:
                body[y, x] = True

    # Add a small companion resting stone at bottom-left for natural silhouette
    for y in range(h):
        for x in range(w):
            dx = (x - 10.5) / 5.4
            dy = (y - 30.8) / 3.9
            if dy > 0.25:
                dy *= 1.25
            if dx * dx + dy * dy <= 1.0:
                body[y, x] = True

    # Paint shaded facets on stone body
    for y in range(h):
        for x in range(w):
            if not body[y, x]:
                continue
            nx = (x - 19.0) / 18.0
            ny = (y - 14.5) / 16.0
            # Light from upper-left
            lit = -(nx * 0.62 + ny * 0.78)
            # Subtle vertical rock crack/facet step
            facet_shift = 0.14 * math.sin(x * 0.38 + y * 0.14) + 0.08 * math.cos(x * 0.19 - y * 0.42)
            v = lit + facet_shift
            if y >= 31:
                v -= 0.48
            elif y >= 27 and x > 22:
                v -= 0.32

            if v > 0.55:
                img[y, x] = stone_rim
            elif v > 0.26:
                img[y, x] = stone_hi
            elif v > -0.05:
                img[y, x] = stone_mid
            elif v > -0.35:
                img[y, x] = stone_dark
            else:
                img[y, x] = stone_shadow

    # Crisp dark diagonal rock fracture line
    for i in range(9):
        fx = 25 + i
        fy = 18 + (i * 2) // 3
        if 0 <= fy < h and 0 <= fx < w and body[fy, fx]:
            img[fy, fx] = stone_shadow
            if fy + 1 < h and body[fy + 1, fx] and i % 3 == 0:
                img[fy + 1, fx] = stone_dark

    # Natural muted forest moss cap draped along top/upper-left ledge
    for y in range(4, 21):
        for x in range(8, 38):
            if not body[y, x]:
                continue
            # Only near the top edge (within 5-7px of top surface pixel in this column)
            top_y = y
            while top_y > 0 and body[top_y - 1, x]:
                top_y -= 1
            depth = y - top_y
            cap_thickness = (
                4.2
                + 1.8 * math.sin(x * 0.45 + 0.6)
                + 1.1 * math.cos(x * 0.9 - 1.2)
            )
            # Leave a bit of exposed grey rock on far right shoulder
            if x > 33:
                cap_thickness -= (x - 33) * 0.7
            if depth <= cap_thickness:
                if depth <= 1 and x < 29:
                    img[y, x] = moss_hi
                elif depth >= cap_thickness - 1.2:
                    img[y, x] = moss_dark
                else:
                    img[y, x] = moss_mid

    # 1px crisp dark outline around alpha silhouette
    out = img.copy()
    for y in range(h):
        for x in range(w):
            if body[y, x]:
                continue
            touch = False
            for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and body[ny, nx]:
                    touch = True
                    break
            if touch:
                out[y, x] = outline

    return Image.fromarray(out, mode="RGBA").resize((w * 2, h * 2), Image.Resampling.NEAREST)


def tame_neon_moss(path: Path) -> int:
    im = Image.open(path).convert("RGBA")
    arr = np.array(im)
    h, w, _ = arr.shape
    changed = 0
    for y in range(h):
        for x in range(w):
            r, g, b, a = arr[y, x]
            if a < 128:
                continue
            hue, sat, val = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
            deg = hue * 360.0
            # Target only loud neon yellow-green moss pixels, leave neutral stone untouched
            if 68.0 <= deg <= 125.0 and sat >= 0.42 and val >= 0.35:
                # Shift hue toward cool natural pine/forest moss, drop harsh saturation & brightness
                new_h = 112.0 / 360.0 + (deg - 68.0) / 57.0 * (12.0 / 360.0)
                new_s = min(0.46, sat * 0.56)
                new_v = max(0.24, min(0.58, val * 0.66))
                nr, ng, nb = colorsys.hsv_to_rgb(new_h, new_s, new_v)
                arr[y, x] = (int(nr * 255), int(ng * 255), int(nb * 255), a)
                changed += 1
    Image.fromarray(arr, mode="RGBA").save(path, format="PNG", optimize=True)
    return changed


def main() -> None:
    rock_path = OBS_DIR / "rock.png"
    boulder = build_woodland_boulder()
    boulder.save(rock_path, format="PNG", optimize=True)
    print(f"wrote {rock_path.name} ({boulder.size[0]}x{boulder.size[1]} {boulder.mode})")

    for name in ("pillar.png", "ruin_wall.png"):
        p = OBS_DIR / name
        if p.exists():
            n = tame_neon_moss(p)
            print(f"tamed {n} neon-moss pixels in {name}")


if __name__ == "__main__":
    main()
