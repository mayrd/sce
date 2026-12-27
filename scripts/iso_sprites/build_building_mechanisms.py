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


CIRCULAR_SAW_SPECS: Dict[str, Dict[str, Any]] = {
    "romans": {
        "radius": 10.6,
        "mid": (142, 155, 165),
        "hi": (214, 224, 232),
        "sh": (84, 96, 106),
        "ink": (44, 36, 30, 235),
    },
    "incas": {
        "radius": 9.2,
        "mid": (186, 126, 66),
        "hi": (238, 196, 132),
        "sh": (114, 69, 32),
        "ink": (48, 30, 18, 235),
    },
    "ottomans": {
        "radius": 8.8,
        "mid": (154, 166, 176),
        "hi": (222, 230, 236),
        "sh": (92, 104, 114),
        "ink": (44, 36, 30, 235),
    },
    "greeks": {
        "radius": 9.0,
        "mid": (192, 157, 94),
        "hi": (242, 218, 154),
        "sh": (120, 92, 44),
        "ink": (48, 34, 20, 235),
    },
}


def _iso_plane_pt(cx: float, cy: float, u: float, v: float) -> tuple[float, float]:
    """Project (u, v) in the vertical SW->NE isometric plane onto screen coords."""
    # u axis goes right-up along SW->NE (+0.8944, -0.4472); v goes straight up (0, -1)
    return (cx + u * 0.8944, cy - u * 0.4472 - v)


def _render_iso_circular_saw(spec: Dict[str, Any], fi: int) -> Image.Image:
    """Render one 4x-supersampled half-submerged SW->NE circular saw blade clipped to the bench slot."""
    fw, fh = 44, 36
    ss = 4
    W, H = fw * ss, fh * ss
    cx, cy = W * 0.5, H * 0.5
    r = float(spec["radius"]) * ss
    mid = spec["mid"]
    hi = spec["hi"]
    sh = spec["sh"]
    ink = spec["ink"]

    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    teeth = 16
    rot = fi * (math.tau / teeth) * 0.25

    # Directional raked rip-saw teeth around the 3D iso circle
    tooth_pts = []
    for t in range(teeth):
        a0 = rot + t * (math.tau / teeth)
        a_tip = a0 + (math.tau / teeth) * 0.34
        a_root = a0 + (math.tau / teeth) * 0.58
        tooth_pts.append(_iso_plane_pt(cx, cy, math.cos(a0) * r * 0.83, math.sin(a0) * r * 0.83))
        tooth_pts.append(_iso_plane_pt(cx, cy, math.cos(a_tip) * r * 1.04, math.sin(a_tip) * r * 1.04))
        tooth_pts.append(_iso_plane_pt(cx, cy, math.cos(a_root) * r * 0.84, math.sin(a_root) * r * 0.84))

    d.polygon(tooth_pts, fill=(*mid, 255), outline=ink)

    # Shaded lower/inner disc face + sunlit upper metallic band
    disc_pts = [
        _iso_plane_pt(cx, cy, math.cos(i * math.tau / 40) * r * 0.86, math.sin(i * math.tau / 40) * r * 0.86)
        for i in range(40)
    ]
    d.polygon(disc_pts, fill=(*mid, 255), outline=(*sh, 235))

    # Inner machined concentric groove ring
    groove_pts = [
        _iso_plane_pt(cx, cy, math.cos(i * math.tau / 32) * r * 0.56, math.sin(i * math.tau / 32) * r * 0.56)
        for i in range(32)
    ]
    d.line(groove_pts + [groove_pts[0]], fill=(*sh, 195), width=max(1, int(0.8 * ss)))

    # Soft directional warm-sunlit sheen arc sweeping across upper half
    sheen_a0 = rot + math.pi * 0.18
    for span_off, col, width in (
        (0.0, (*hi, 175), int(1.9 * ss)),
        (math.pi, (*hi, 130), int(1.5 * ss)),
    ):
        a = sheen_a0 + span_off
        p_in = _iso_plane_pt(cx, cy, math.cos(a) * r * 0.22, math.sin(a) * r * 0.22)
        p_out = _iso_plane_pt(cx, cy, math.cos(a) * r * 0.80, math.sin(a) * r * 0.80)
        d.line([p_in, p_out], fill=col, width=max(1, width))

    # Subtle tooth-tip sunlit glints advancing each frame
    for t in range(teeth):
        if (t + fi) % 4 != 0:
            continue
        a_tip = rot + t * (math.tau / teeth) + (math.tau / teeth) * 0.34
        tx, ty = _iso_plane_pt(cx, cy, math.cos(a_tip) * r * 0.98, math.sin(a_tip) * r * 0.98)
        gr = 1.05 * ss
        d.ellipse([tx - gr, ty - gr, tx + gr, ty + gr], fill=(255, 248, 224, 190))

    # Dark sepia-iron rim contour on protruding teeth
    d.line(tooth_pts + [tooth_pts[0]], fill=ink, width=max(1, int(0.65 * ss)))

    # Strict angled SW->NE bench-slot clip: keep ONLY pixels above dy <= -0.5 * dx + slot_offset
    arr = np.asarray(im, dtype=np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dx = xx - cx
    dy = yy - cy
    slot_y = -0.5 * dx + 0.4 * ss
    dist_below = dy - slot_y
    keep_alpha = np.clip(1.0 - dist_below / (1.0 * ss), 0.0, 1.0)
    arr[..., 3] *= keep_alpha

    # Subtle dark wood-kerf slot shadow right along the emerging blade seam
    slot_band = np.exp(-((dist_below + 0.25 * ss) ** 2) / (2.0 * (0.95 * ss) ** 2))
    in_width = (np.abs(dx) <= r * 1.02) & (arr[..., 3] > 24.0)
    kerf_w = np.where(in_width, slot_band * 0.65, 0.0)[..., None]
    kerf_rgb = np.array([36.0, 22.0, 12.0], dtype=np.float32)
    arr[..., :3] = arr[..., :3] * (1.0 - kerf_w) + kerf_rgb * kerf_w

    out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")
    return out.resize((fw, fh), Image.Resampling.LANCZOS)


def _render_vikings_frame_saw(fi: int) -> Image.Image:
    """Render 4-frame horizontal SW->NE Viking timber frame saw stroking vertically inside the posts."""
    fw, fh = 36, 32
    ss = 4
    W, H = fw * ss, fh * ss
    cx, cy = W * 0.5, H * 0.5
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    # Vertical reciprocating stroke inside the twin wooden posts
    stroke_dy = math.sin(fi * math.pi * 0.5) * 2.4 * ss
    # Subtle dark recessed shadow slit behind moving blade
    s0 = _iso_plane_pt(cx, cy, -7.2 * ss, 0.0)
    s1 = _iso_plane_pt(cx, cy, 7.2 * ss, 0.0)
    sh_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh_layer).line([s0, s1], fill=(28, 18, 10, 95), width=int(4.8 * ss))
    im.alpha_composite(sh_layer.filter(ImageFilter.GaussianBlur(radius=0.8 * ss)))

    # Slender horizontal SW->NE steel blade bar
    by = cy + stroke_dy
    bl = _iso_plane_pt(cx, by, -6.8 * ss, 1.2 * ss)
    br = _iso_plane_pt(cx, by, 6.8 * ss, 1.2 * ss)
    br_b = _iso_plane_pt(cx, by, 6.8 * ss, -1.4 * ss)
    bl_b = _iso_plane_pt(cx, by, -6.8 * ss, -1.4 * ss)
    d.polygon([bl, br, br_b, bl_b], fill=(166, 178, 188, 252), outline=(44, 34, 26, 240))

    # Sunlit top bevel streak along steel blade
    hl0 = _iso_plane_pt(cx, by, -6.2 * ss, 0.6 * ss)
    hl1 = _iso_plane_pt(cx, by, 6.2 * ss, 0.6 * ss)
    d.line([hl0, hl1], fill=(230, 238, 244, 225), width=max(1, int(0.75 * ss)))

    # Tiny serrated lower cutting teeth along the bottom edge
    for k in range(6):
        u0 = (-5.8 + k * 1.95) * ss
        t0 = _iso_plane_pt(cx, by, u0, -1.4 * ss)
        t1 = _iso_plane_pt(cx, by, u0 + 0.9 * ss, -2.8 * ss)
        t2 = _iso_plane_pt(cx, by, u0 + 1.8 * ss, -1.4 * ss)
        d.polygon([t0, t1, t2], fill=(208, 218, 226, 245), outline=(52, 42, 34, 220))

    # Tiny turned wooden guide end-clamps holding the horizontal blade
    for end_u in (-7.0 * ss, 7.0 * ss):
        p_top = _iso_plane_pt(cx, by, end_u, 2.7 * ss)
        p_bot = _iso_plane_pt(cx, by, end_u, -2.5 * ss)
        d.line([p_top, p_bot], fill=(44, 31, 22, 240), width=int(2.9 * ss))
        d.line([p_top, p_bot], fill=(134, 92, 54, 255), width=int(1.8 * ss))

    return im.resize((fw, fh), Image.Resampling.LANCZOS)


def _render_vikings_waterwheel(fi: int) -> Image.Image:
    """Render 4-frame 3D isometric SW->NE wooden waterwheel matching the Viking sawmill wall."""
    fw, fh = 44, 52
    ss = 4
    W, H = fw * ss, fh * ss
    cx, cy = W * 0.5, H * 0.5
    rx_u, ry_v = 9.6 * ss, 12.8 * ss
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    def wpt(ang: float, scale: float = 1.0) -> tuple[float, float]:
        # Foreshortened SW->NE vertical plane wheel
        u = math.cos(ang) * rx_u * scale
        v = math.sin(ang) * ry_v * scale
        return (cx + u * 0.8944, cy - u * 0.4472 - v)

    rot = fi * (math.tau / 8.0) * 0.25

    # Back shaded rim depth thickness
    back_pts = [wpt(i * math.tau / 36, 1.0) for i in range(36)]
    back_shifted = [(x + 1.8 * ss, y + 1.0 * ss) for (x, y) in back_pts]
    d.line(back_shifted + [back_shifted[0]], fill=(64, 40, 22, 235), width=int(3.6 * ss), joint="curve")

    # 8 rotating oak spokes & outer splash paddles
    for k in range(8):
        a = rot + k * (math.tau / 8.0)
        p_in = wpt(a, 0.14)
        p_out = wpt(a, 0.94)
        p_pad = wpt(a, 1.12)
        d.line([p_in, p_out], fill=(44, 31, 22, 238), width=int(2.4 * ss))
        d.line([p_in, p_out], fill=(138, 96, 56, 255), width=int(1.3 * ss))
        # Outer oak paddle bucket
        d.line([p_out, p_pad], fill=(44, 31, 22, 238), width=int(3.0 * ss))
        d.line([p_out, p_pad], fill=(116, 78, 44, 255), width=int(1.8 * ss))

    # Main outer wooden rim (sepia ink contour + oak mid + warm upper-left highlight)
    rim_pts = [wpt(i * math.tau / 36, 0.94) for i in range(36)]
    d.line(rim_pts + [rim_pts[0]], fill=(44, 31, 22, 240), width=int(3.8 * ss), joint="curve")
    d.line(rim_pts + [rim_pts[0]], fill=(130, 90, 52, 255), width=int(2.3 * ss), joint="curve")
    upper_rim = [wpt(math.pi * 0.45 + i * 0.10, 0.94) for i in range(12)]
    d.line(upper_rim, fill=(176, 128, 78, 220), width=max(1, int(0.8 * ss)), joint="curve")

    # Center iron-banded wooden hub
    hub = [wpt(i * math.tau / 16, 0.22) for i in range(16)]
    d.polygon(hub, fill=(104, 70, 40, 255), outline=(44, 31, 22, 240))
    hub_hi = [wpt(i * math.tau / 16, 0.11) for i in range(16)]
    d.polygon(hub_hi, fill=(142, 148, 154, 235), outline=(48, 40, 34, 230))

    # Subtle animated water splash droplets at the bottom trough
    for j in range(3):
        sp_a = -math.pi * 0.62 + ((fi * 0.35 + j * 0.33) % 1.0) * 0.55
        sx, sy = wpt(sp_a, 1.15 + ((fi + j) % 2) * 0.10)
        sr = (0.85 if j != 1 else 1.15) * ss
        d.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(214, 242, 252, 200))

    return im.resize((fw, fh), Image.Resampling.LANCZOS)


def _render_egyptians_handsaw(fi: int) -> Image.Image:
    """Render 4-frame ancient Egyptian serrated bronze crosscut handsaw reciprocating over trestle logs."""
    fw, fh = 44, 32
    ss = 4
    W, H = fw * ss, fh * ss
    cx, cy = W * 0.5, H * 0.5
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    # Reciprocating stroke along NW->SE cutting axis
    stroke = math.sin(fi * math.pi * 0.5) * 2.5 * ss
    ax_x, ax_y = 0.86, 0.51
    nx_x, nx_y = 0.51, -0.86  # perpendicular upward

    def hpt(s: float, n: float) -> tuple[float, float]:
        return (cx + (s + stroke) * ax_x * ss + n * nx_x * ss, cy + (s + stroke) * ax_y * ss + n * nx_y * ss)

    # Subtle dark kerf shadow underneath blade on log
    k0, k1 = hpt(-6.0, -0.8), hpt(7.0, -0.8)
    kerf = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(kerf).line([k0, k1], fill=(38, 22, 10, 110), width=int(2.2 * ss))
    im.alpha_composite(kerf.filter(ImageFilter.GaussianBlur(radius=0.7 * ss)))

    # Tapered hammered bronze saw blade
    blade = [hpt(-8.2, 2.3), hpt(8.6, 1.4), hpt(8.6, -1.2), hpt(-8.2, -1.5)]
    d.polygon(blade, fill=(192, 146, 82, 255), outline=(48, 32, 18, 240))
    # Sunlit upper bronze bevel
    d.line([hpt(-7.8, 1.5), hpt(8.1, 0.9)], fill=(242, 212, 144, 225), width=max(1, int(0.8 * ss)))

    # Serrated bottom bronze teeth
    for k in range(8):
        s0 = -7.2 + k * 1.9
        d.polygon([hpt(s0, -1.3), hpt(s0 + 0.9, -2.9), hpt(s0 + 1.8, -1.2)], fill=(214, 172, 104, 245), outline=(56, 36, 18, 225))

    # Turned warm cedar wood handle on NW end with brass rivets
    handle = [hpt(-13.8, 3.6), hpt(-8.0, 2.9), hpt(-8.0, -1.8), hpt(-13.8, -1.2)]
    d.polygon(handle, fill=(142, 86, 44, 255), outline=(44, 28, 16, 240))
    d.line([hpt(-13.0, 2.4), hpt(-8.6, 2.0)], fill=(196, 134, 78, 220), width=max(1, int(0.8 * ss)))
    for rs in (-9.3, -11.0):
        rx, ry = hpt(rs, 0.8)
        rr = 0.65 * ss
        d.ellipse([rx - rr, ry - rr, rx + rr, ry + rr], fill=(232, 198, 108, 255))

    # Tiny sunlit sawdust flecks bursting at log kerf
    if fi in (1, 3):
        for off_s, off_n in ((-1.5, -2.8), (1.8, -3.2), (0.2, 2.4)):
            fx, fy = hpt(off_s, off_n)
            fr = 0.75 * ss
            d.ellipse([fx - fr, fy - fr, fx + fr, fy + fr], fill=(236, 198, 118, 210))

    return im.resize((fw, fh), Image.Resampling.LANCZOS)


def build_sawmill_mechanisms() -> None:
    """Create 4-frame style-matched sawmill blades (4 circular, 1 frame+waterwheel, 1 handsaw)."""
    PARTS_DIR.mkdir(parents=True, exist_ok=True)
    for faction in FACTIONS:
        if faction == "vikings":
            for fi in range(4):
                _render_vikings_frame_saw(fi).save(PARTS_DIR / f"vikings_saw_{fi}.png")
                _render_vikings_waterwheel(fi).save(PARTS_DIR / f"vikings_waterwheel_{fi}.png")
        elif faction == "egyptians":
            for fi in range(4):
                _render_egyptians_handsaw(fi).save(PARTS_DIR / f"egyptians_saw_{fi}.png")
        else:
            spec = CIRCULAR_SAW_SPECS[faction]
            for fi in range(4):
                _render_iso_circular_saw(spec, fi).save(PARTS_DIR / f"{faction}_saw_{fi}.png")
    print("  ✓ 6 factions sawmill blade (+ Viking waterwheel) frames generated")


def main() -> None:
    PARTS_DIR.mkdir(parents=True, exist_ok=True)
    build_mine_fire_overlays()
    build_minecart_wheel_frames()
    build_sawmill_mechanisms()


if __name__ == "__main__":
    main()
