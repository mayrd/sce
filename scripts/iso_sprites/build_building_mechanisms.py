#!/usr/bin/env python3
"""
S4WN v3 — Painterly Building Mechanism Overlays Generator

Generates crisp @2x style-matched animated parts saved in
`art_src/painted/building_parts/` (packed by `build_painted_atlases.py`):
  - Per-faction mine tunnel fire illumination (`{faction}_mine_fire_0..3`),
    strictly masked to each cleaned mine's dark tunnel arch aperture!
  - Per-faction rolling minecart frames (`{faction}_minecart_0..1`) derived
    from the hand-painted empty mine carts with subtle animated wheel spokes.
  - Per-faction animated sawmill blades (`{faction}_saw_0..3`: circular saw
    for Romans/Incas/Egyptians/Ottomans/Greeks, reciprocating frame saw for Vikings)
    plus `vikings_waterwheel_0..3`.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Dict, Any

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
BUILDINGS_DIR = ROOT / "art_src" / "painted" / "buildings"
PARTS_DIR = ROOT / "art_src" / "painted" / "building_parts"
SPEC_JSON = ROOT / "scripts" / "iso_sprites" / "building_anim_specs.json"

FACTIONS = ("romans", "vikings", "incas", "egyptians", "ottomans", "greeks")
INK = (44, 31, 22, 225)


def build_mine_fire_overlays() -> None:
    """Create 4 flickering painterly tunnel-interior firelight frames per faction mine."""
    specs: Dict[str, Dict[str, Any]] = json.loads(SPEC_JSON.read_text(encoding="utf-8"))
    for faction in FACTIONS:
        spec = specs[f"{faction}_mine"]
        mr = spec["mineRail"]
        # Fit the clean mine to its exact atlas size (212x202 @2x)
        mine_im = Image.open(BUILDINGS_DIR / f"{faction}_mine.webp").convert("RGBA")
        arr = np.asarray(mine_im)
        ys, xs = np.where(arr[..., 3] > 24)
        crop = mine_im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
        fw, fh = 212, 202
        sc = min((fw - 8) / crop.width, (fh - 10) / crop.height)
        nw, nh = max(1, int(round(crop.width * sc))), max(1, int(round(crop.height * sc)))
        px = (fw - nw) // 2
        py = max(2, int(round(fh * 0.96)) - nh)
        canvas = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
        canvas.alpha_composite(crop.resize((nw, nh), Image.LANCZOS), (px, py))
        carr = np.asarray(canvas).astype(np.float32)

        # Find the dark interior mine tunnel opening around the calibrated fire socket
        fx = fw * 0.5 + mr["fireX"] * 2.0
        fy = fh * 0.78 + mr["fireY"] * 2.0
        yy, xx = np.mgrid[0:fh, 0:fw].astype(np.float32)
        dist_f = np.hypot((xx - fx) / 28.0, (yy - fy) / 26.0)
        lum = (carr[..., 0] + carr[..., 1] + carr[..., 2]) / 3.0
        # Tunnel mouth interior is noticeably shaded (dark timber/rock shadow)
        dark_interior = (carr[..., 3] > 120) & (lum < 118.0) & (dist_f < 1.15)
        if dark_interior.sum() < 40:
            dark_interior = (carr[..., 3] > 120) & (lum < 145.0) & (dist_f < 1.05)
        # Keep smooth soft bounce mask
        aperture = ndimage.gaussian_filter(dark_interior.astype(np.float32), sigma=3.8)
        aperture = np.clip(aperture * 1.35, 0.0, 1.0)

        # Output compact 84x80 crop centered at (fx, fy)
        ow, oh = 84, 80
        ox0 = int(round(fx - ow * 0.5))
        oy0 = int(round(fy - oh * 0.5))
        for fi in range(4):
            ph = fi * (math.pi * 0.5)
            flick = 0.86 + 0.14 * math.sin(ph) + 0.06 * math.cos(ph * 2.0 + 0.6)
            # Warm radial hearth glow inside tunnel mouth + warm floor bounce onto rails
            r_glow = np.exp(-(((xx - fx) ** 2) / (2.0 * (18.0 * flick) ** 2) + ((yy - (fy + 3.0)) ** 2) / (2.0 * (17.0 * flick) ** 2)))
            floor_spill = np.exp(-(((xx - (fx + (12.0 if mr["dir"] == "se_nw" else -12.0))) ** 2) / (2.0 * 20.0 ** 2) + ((yy - (fy + 18.0)) ** 2) / (2.0 * 10.0 ** 2))) * 0.42
            intensity = np.clip((r_glow * 0.88 + floor_spill) * aperture * flick, 0.0, 1.0)

            rgba = np.zeros((fh, fw, 4), dtype=np.float32)
            # Gradient from pale gold core -> vivid amber -> deep warm orange edges
            rgba[..., 0] = 255.0
            rgba[..., 1] = 128.0 + 110.0 * np.clip(r_glow * 1.25, 0.0, 1.0)
            rgba[..., 2] = 36.0 + 120.0 * np.clip((r_glow - 0.35) * 1.5, 0.0, 1.0)
            rgba[..., 3] = intensity * 218.0

            frame_full = Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA")
            # Add tiny painterly flickering torch-tongue accents inside the arch
            fd = ImageDraw.Draw(frame_full)
            tongue_h = 8.0 + 3.0 * math.sin(ph + 0.4)
            sway_x = 1.6 * math.cos(ph * 1.5)
            fd.polygon(
                [
                    (fx - 6.0, fy + 6.0),
                    (fx - 2.0 + sway_x, fy - tongue_h),
                    (fx + 2.5, fy + 2.0),
                    (fx + 6.5 + sway_x * 0.6, fy - tongue_h * 0.72),
                    (fx + 8.0, fy + 6.5),
                ],
                fill=(255, 198, 72, 165),
            )
            fd.ellipse([fx - 4.0, fy - 2.0, fx + 4.5, fy + 6.5], fill=(255, 240, 178, 175))
            frame_full = frame_full.filter(ImageFilter.GaussianBlur(radius=1.2))

            # Crop safely to (ow, oh)
            crop_out = Image.new("RGBA", (ow, oh), (0, 0, 0, 0))
            sx0, sy0 = max(0, ox0), max(0, oy0)
            sx1, sy1 = min(fw, ox0 + ow), min(fh, oy0 + oh)
            crop_out.alpha_composite(frame_full.crop((sx0, sy0, sx1, sy1)), (sx0 - ox0, sy0 - oy0))
            crop_out.save(PARTS_DIR / f"{faction}_mine_fire_{fi}.png")
        print(f"  ✓ {faction}: 4 mine tunnel fire frames ({ow}x{oh})")


def build_minecart_wheel_frames() -> None:
    """Create 2 rolling wheel-phase frames (`{faction}_minecart_0..1`) from each clean empty cart."""
    for faction in FACTIONS:
        src_p = PARTS_DIR / f"{faction}_minecart.png"
        if not src_p.exists():
            continue
        base = Image.open(src_p).convert("RGBA")
        # Frame 0 = base
        base.save(PARTS_DIR / f"{faction}_minecart_0.png")
        # Frame 1 = subtle vertical rail-clack highlight shimmer on lower flange wheels (reads cleanly as rolling!)
        f1 = base.copy()
        d = ImageDraw.Draw(f1)
        w, h = f1.size
        # Two tiny subtle bright iron spoke glints oscillating inside the wheel height band
        if faction in ("vikings", "ottomans"):
            wx_pair = (int(w * 0.36), int(w * 0.62))
            wy_pair = (int(h * 0.69), int(h * 0.80))
        else:
            wx_pair = (int(w * 0.42), int(w * 0.68))
            wy_pair = (int(h * 0.80), int(h * 0.68))
        for wx, wy in zip(wx_pair, wy_pair):
            d.line([(wx - 3, wy + 1), (wx + 3, wy - 1)], fill=(215, 200, 178, 130), width=1)
        f1.save(PARTS_DIR / f"{faction}_minecart_1.png")
    print("  ✓ 6 factions × 2 rolling minecart frames generated")


def build_sawmill_mechanisms() -> None:
    """Create 4-frame circular saws (5 factions) + reciprocating frame saw & waterwheel (Vikings)."""
    for faction in FACTIONS:
        if faction == "vikings":
            # 4-frame reciprocating vertical frame saw (40x48 @2x)
            for fi in range(4):
                im = Image.new("RGBA", (40, 48), (0, 0, 0, 0))
                d = ImageDraw.Draw(im)
                dy = int(round(math.sin(fi * math.pi * 0.5) * 4.5))
                # Steel toothed blade moving vertically inside wooden guide
                d.rectangle([17, 10 + dy, 23, 38 + dy], fill=(196, 206, 214, 240), outline=INK, width=1)
                for ty in range(12, 37, 4):
                    d.polygon([(23, ty + dy), (26, ty + 2 + dy), (23, ty + 3 + dy)], fill=(230, 238, 245, 240))
                # Sunlit metallic streak
                d.line([(19, 12 + dy), (19, 36 + dy)], fill=(246, 250, 255, 210), width=1)
                im.save(PARTS_DIR / f"vikings_saw_{fi}.png")

            # 4-frame rotating wooden waterwheel (48x48 @2x, isometric SE vertical plane)
            for fi in range(4):
                im = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
                d = ImageDraw.Draw(im)
                cx, cy = 24.0, 24.0
                # Outer rim ellipse (foreshortened)
                d.ellipse([10, 6, 38, 42], outline=INK, width=5)
                d.ellipse([10, 6, 38, 42], outline=(132, 92, 54, 245), width=3)
                rot = fi * (math.pi / 8.0)
                for k in range(8):
                    a = rot + k * (math.pi * 0.25)
                    ex = cx + math.cos(a) * 13.0
                    ey = cy + math.sin(a) * 17.0
                    d.line([(cx, cy), (ex, ey)], fill=INK, width=3)
                    d.line([(cx, cy), (ex, ey)], fill=(150, 108, 66, 245), width=1)
                    # Splash bucket paddle tip
                    d.ellipse([ex - 2, ey - 2, ex + 2, ey + 2], fill=(104, 68, 38, 255), outline=INK, width=1)
                # Center hub
                d.ellipse([20, 20, 28, 28], fill=(116, 80, 46, 255), outline=INK, width=1)
                im.save(PARTS_DIR / f"vikings_waterwheel_{fi}.png")
        else:
            # 4-frame spinning circular saw blade (44x44 @2x, painterly steel teeth + warm wood glint)
            for fi in range(4):
                ss = 2
                big = 88
                im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
                d = ImageDraw.Draw(im)
                cx, cy = big * 0.5, big * 0.5
                rot = fi * (math.pi / 12.0)
                # Slight iso tilt (rx=24, ry=28)
                rx, ry = 22.0, 29.0
                # Blade body teeth
                pts = []
                teeth = 12
                for t in range(teeth * 2):
                    a = rot + t * (math.pi / teeth)
                    rad_m = 1.0 if (t % 2 == 0) else 0.84
                    pts.append((cx + math.cos(a) * rx * rad_m, cy + math.sin(a) * ry * rad_m))
                d.polygon(pts, fill=(182, 192, 202, 232), outline=(62, 56, 52, 215))
                # Inner steel sheen band
                d.ellipse([cx - rx * 0.68, cy - ry * 0.68, cx + rx * 0.68, cy + ry * 0.68], fill=(208, 216, 224, 215), outline=(128, 136, 144, 180))
                # Rotating specular glint arcs
                for g_ang in (rot, rot + math.pi):
                    gx0 = cx + math.cos(g_ang) * rx * 0.55
                    gy0 = cy + math.sin(g_ang) * ry * 0.55
                    d.line([(cx, cy), (gx0, gy0)], fill=(250, 252, 255, 195), width=3)
                # Dark axle nut
                d.ellipse([cx - 5, cy - 6, cx + 5, cy + 6], fill=(96, 86, 76, 255), outline=INK, width=2)
                im.resize((44, 44), Image.LANCZOS).save(PARTS_DIR / f"{faction}_saw_{fi}.png")
    print("  ✓ 6 factions sawmill blade (+ Viking waterwheel) frames generated")


def main() -> None:
    PARTS_DIR.mkdir(parents=True, exist_ok=True)
    build_mine_fire_overlays()
    build_minecart_wheel_frames()
    build_sawmill_mechanisms()


if __name__ == "__main__":
    main()
