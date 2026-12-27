#!/usr/bin/env python3
"""
S4WN / SCE — Hand-Painted Settler Idle Prop Sprites (`units_common_atlas`)

Builds 19 @2x Retina RGBA painterly prop frames matching the classic Settlers IV
warm gouache + dark sepia-ink (#2c1f16) character art style:
  - idle_book_0..2      (36x32 @2x): painted leather open tome + turning page frames
  - idle_rope_0..7      (84x104 @2x): 4x-supersampled braided hemp 3D jump-rope swing arc
  - idle_rope_rest      (84x104 @2x): slack braided hemp rope draped behind boots
  - idle_rope_handles   (44x20 @2x): pair of turned oak jump-rope handles w/ brass ferrules
  - idle_bubble_0..1    (24x24 / 28x28 @2x): rose gouache bubblegum sphere & pop splash
  - idle_note_0..1      (22x26 / 26x26 @2x): warm gold-parchment musical notes
  - idle_pebble         (14x12 @2x): faceted warm meadow stone pebble
  - idle_sweat          (14x18 @2x): glistening sky-ivory teardrop

Anchor conventions:
  - idle_rope_*: foot origin at (42, 88) inside 84x104 -> anchor (0.5, 88/104),
    matching units_{faction}_atlas scale (1 @2x px = 0.28 world px at UNIT_WORLD_SCALE=0.56).
  - idle_book_*, idle_rope_handles, idle_bubble_*, idle_note_*, idle_pebble, idle_sweat:
    centered anchor (0.5, 0.5).
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
BOOK_MASTER_PATH = ROOT / "art_src" / "painted" / "idle_props" / "book_open.webp"

SEPIA_INK = (44, 31, 22)
SOFT_SHADOW = (28, 18, 10)

# Rope canvas geometry at @2x resolution (matches unit sprite scale)
ROPE_W = 84
ROPE_H = 104
ROPE_FOOT_X = 42.0
ROPE_FOOT_Y = 88.0
ROPE_HAND_DX = 14.5
ROPE_HAND_BASE_Y = 62.5  # 25.5 @2x px above boots


def _fit_book_cutout(path: Path, max_w: int, max_h: int) -> Image.Image:
    im = Image.open(path).convert("RGBA")
    bb = im.getbbox()
    if bb:
        im = im.crop(bb)
    scale = min(max_w / max(1, im.width), max_h / max(1, im.height))
    nw = max(1, int(round(im.width * scale)))
    nh = max(1, int(round(im.height * scale)))
    return im.resize((nw, nh), Image.Resampling.LANCZOS)


def _quad_bezier(
    p0: Tuple[float, float],
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    n: int,
) -> List[Tuple[float, float]]:
    pts: List[Tuple[float, float]] = []
    for i in range(n + 1):
        t = i / n
        mt = 1.0 - t
        x = mt * mt * p0[0] + 2.0 * mt * t * p1[0] + t * t * p2[0]
        y = mt * mt * p0[1] + 2.0 * mt * t * p1[1] + t * t * p2[1]
        pts.append((x, y))
    return pts


def _cubic_bezier(
    p0: Tuple[float, float],
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    p3: Tuple[float, float],
    n: int,
) -> List[Tuple[float, float]]:
    pts: List[Tuple[float, float]] = []
    for i in range(n + 1):
        t = i / n
        mt = 1.0 - t
        x = (
            mt**3 * p0[0]
            + 3.0 * mt**2 * t * p1[0]
            + 3.0 * mt * t**2 * p2[0]
            + t**3 * p3[0]
        )
        y = (
            mt**3 * p0[1]
            + 3.0 * mt**2 * t * p1[1]
            + 3.0 * mt * t**2 * p2[1]
            + t**3 * p3[1]
        )
        pts.append((x, y))
    return pts


def _apply_gouache_grain(img: Image.Image, strength: float = 5.5, seed: int = 17) -> Image.Image:
    """Add subtle deterministic warm gouache paper/brush grain on opaque pixels."""
    arr = np.asarray(img, dtype=np.float32)
    alpha = arr[..., 3:4]
    rng = np.random.default_rng(seed)
    noise = rng.normal(0.0, strength, size=(arr.shape[0], arr.shape[1], 1)).astype(np.float32)
    mask = alpha > 24.0
    arr[..., :3] = np.where(mask, np.clip(arr[..., :3] + noise, 0.0, 255.0), arr[..., :3])
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def _darken_rgb(rgb: Tuple[int, int, int], factor: float) -> Tuple[int, int, int]:
    return (
        max(0, min(255, int(round(rgb[0] * factor)))),
        max(0, min(255, int(round(rgb[1] * factor)))),
        max(0, min(255, int(round(rgb[2] * factor)))),
    )


def _draw_turning_page(base: Image.Image, stage: int) -> Image.Image:
    """Overlay a 4x-supersampled turning parchment page onto the base open book."""
    ss = 4
    w, h = base.size
    layer = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # Book spine center matches the isometric cutout tilted slightly SE-NW
    spine_top = (19.0 * ss, 11.2 * ss)
    spine_bot = (15.8 * ss, 21.8 * ss)

    if stage == 1:
        # Page lifting steeply upward off the right half toward the center spine
        top_edge = _cubic_bezier(
            spine_top,
            (22.2 * ss, 4.8 * ss),
            (26.0 * ss, 3.8 * ss),
            (28.0 * ss, 7.6 * ss),
            20,
        )
        right_edge = _cubic_bezier(
            (28.0 * ss, 7.6 * ss),
            (26.8 * ss, 12.6 * ss),
            (25.0 * ss, 16.0 * ss),
            (23.5 * ss, 18.8 * ss),
            12,
        )
        bot_edge = _cubic_bezier(
            (23.5 * ss, 18.8 * ss),
            (21.4 * ss, 15.6 * ss),
            (18.5 * ss, 17.8 * ss),
            spine_bot,
            16,
        )
        shadow_pts = [
            (18.8 * ss, 12.0 * ss),
            (27.8 * ss, 12.8 * ss),
            (24.6 * ss, 20.6 * ss),
            (16.4 * ss, 21.8 * ss),
        ]
        # Painted sepia text lines arcing across the lifted parchment
        line_spans = [0.22, 0.36, 0.50, 0.64, 0.78]
        is_right = True
    else:
        # Page settling onto the left half with a soft sunlit arch
        top_edge = _cubic_bezier(
            spine_top,
            (15.6 * ss, 5.2 * ss),
            (11.6 * ss, 5.4 * ss),
            (8.6 * ss, 9.8 * ss),
            20,
        )
        right_edge = _cubic_bezier(
            (8.6 * ss, 9.8 * ss),
            (7.4 * ss, 13.0 * ss),
            (6.8 * ss, 15.6 * ss),
            (6.6 * ss, 17.6 * ss),
            12,
        )
        bot_edge = _cubic_bezier(
            (6.6 * ss, 17.6 * ss),
            (10.0 * ss, 16.0 * ss),
            (13.2 * ss, 18.4 * ss),
            spine_bot,
            16,
        )
        shadow_pts = [
            (17.8 * ss, 12.2 * ss),
            (8.8 * ss, 12.4 * ss),
            (6.8 * ss, 19.0 * ss),
            (15.8 * ss, 22.0 * ss),
        ]
        line_spans = [0.25, 0.40, 0.55, 0.70]
        is_right = False

    # Soft cast shadow onto the underlying open pages
    sh = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).polygon(shadow_pts, fill=(68, 42, 20, 78))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=1.6 * ss))
    layer.alpha_composite(sh)

    poly = top_edge + right_edge[1:] + bot_edge[1:]
    # Warm shaded underside near spine + sunlit parchment face
    d.polygon(poly, fill=(238, 221, 182, 250))

    # Inner bright sunlit curl ribbon across the upper crest
    inner_fill = (252, 243, 217, 245) if is_right else (255, 247, 224, 248)
    crest_poly = top_edge[:14] + [
        (
            (top_edge[13][0] + bot_edge[len(bot_edge) - 14][0]) * 0.5,
            (top_edge[13][1] + bot_edge[len(bot_edge) - 14][1]) * 0.5 + 1.2 * ss,
        ),
        (
            (top_edge[4][0] + bot_edge[len(bot_edge) - 5][0]) * 0.5,
            (top_edge[4][1] + bot_edge[len(bot_edge) - 5][1]) * 0.5,
        ),
        spine_top,
    ]
    d.polygon(crest_poly, fill=inner_fill)

    # Tiny warm sepia handwritten dashes following the curve
    for frac in line_spans:
        p_top = top_edge[min(len(top_edge) - 1, int(frac * (len(top_edge) - 1)))]
        p_bot = bot_edge[min(len(bot_edge) - 1, int((1.0 - frac) * (len(bot_edge) - 1)))]
        x0 = p_top[0] * 0.78 + p_bot[0] * 0.22
        y0 = p_top[1] * 0.78 + p_bot[1] * 0.22
        x1 = p_top[0] * 0.25 + p_bot[0] * 0.75
        y1 = p_top[1] * 0.25 + p_bot[1] * 0.75
        d.line([(x0, y0), (x1, y1)], fill=(122, 86, 52, 130), width=max(1, int(0.65 * ss)))

    # Crisp dark sepia ink contour around the turning parchment leaf
    d.line(poly + [poly[0]], fill=(*SEPIA_INK, 232), width=int(0.85 * ss), joint="curve")
    # Warm white upper highlight edge for painterly readability
    d.line(top_edge[:15], fill=(255, 250, 234, 200), width=max(1, int(0.55 * ss)))

    small = layer.resize((w, h), Image.Resampling.LANCZOS)
    out = base.copy()
    out.alpha_composite(small)
    return _apply_gouache_grain(out, strength=3.5, seed=20 + stage)


def build_book_frames() -> Dict[str, Image.Image]:
    fw, fh = 36, 32
    base = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))

    # Subtle warm palm-contact shadow underneath the book covers
    sh = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([4, 15, 32, 29], fill=(*SOFT_SHADOW, 74))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=1.5))
    base.alpha_composite(sh)

    cut = _fit_book_cutout(BOOK_MASTER_PATH, 32, 26)
    ox = (fw - cut.width) // 2
    oy = (fh - cut.height) // 2
    base.alpha_composite(cut, (ox, oy))

    return {
        "idle_book_0": base,
        "idle_book_1": _draw_turning_page(base, 1),
        "idle_book_2": _draw_turning_page(base, 2),
    }


def _render_braided_rope(
    pts: List[Tuple[float, float]],
    ss: int,
    radius_px: float,
    shade_factor: float = 1.0,
    with_trail_dir: Tuple[float, float] | None = None,
    with_ground_shadow: bool = False,
    seed: int = 7,
) -> Image.Image:
    """Render a 4x-supersampled twisted braided hemp rope along `pts` (in @2x coords)."""
    w_ss, h_ss = ROPE_W * ss, ROPE_H * ss
    canvas = Image.new("RGBA", (w_ss, h_ss), (0, 0, 0, 0))

    # Optional ground contact shadow right under the snapping boots arc
    if with_ground_shadow:
        sh = Image.new("RGBA", (w_ss, h_ss), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        cx, cy = ROPE_FOOT_X * ss, (ROPE_FOOT_Y + 6.5) * ss
        sd.ellipse([cx - 21 * ss, cy - 3.6 * ss, cx + 21 * ss, cy + 3.6 * ss], fill=(22, 26, 16, 78))
        sh = sh.filter(ImageFilter.GaussianBlur(radius=1.8 * ss))
        canvas.alpha_composite(sh)

    # Optional whisper-soft painted motion smear for fast downward/underfoot swing frames
    if with_trail_dir is not None:
        tx, ty = with_trail_dir
        trail = Image.new("RGBA", (w_ss, h_ss), (0, 0, 0, 0))
        td = ImageDraw.Draw(trail)
        shifted = [(px + tx * ss, py + ty * ss) for (px, py) in pts]
        shifted_ss = [(x * ss, y * ss) for (x, y) in shifted]
        td.line(
            shifted_ss,
            fill=(*_darken_rgb((236, 210, 152), shade_factor), 26),
            width=max(2, int(round(radius_px * 2.1 * ss))),
            joint="curve",
        )
        trail = trail.filter(ImageFilter.GaussianBlur(radius=1.5 * ss))
        canvas.alpha_composite(trail)

    # Compute dense polyline + arc length for periodic twisted hemp plies
    pts_ss = [(x * ss, y * ss) for (x, y) in pts]
    d = ImageDraw.Draw(canvas)

    ink_col = (*_darken_rgb(SEPIA_INK, 0.96 if shade_factor < 1.0 else 1.0), 238)
    umber_col = (*_darken_rgb((138, 101, 56), shade_factor), 255)
    ochre_col = (*_darken_rgb((218, 184, 122), shade_factor), 255)
    lit_ply_col = (*_darken_rgb((240, 216, 166), shade_factor), 245)
    crease_col = (*_darken_rgb((96, 67, 36), shade_factor), 215)

    r_ss = radius_px * ss
    # 1. Outer dark sepia ink silhouette
    outline_w = max(2, int(round(r_ss * 2.0 + 1.55 * ss)))
    d.line(pts_ss, fill=ink_col, width=outline_w, joint="curve")
    for p in (pts_ss[0], pts_ss[-1]):
        rr = outline_w * 0.5
        d.ellipse([p[0] - rr, p[1] - rr, p[0] + rr, p[1] + rr], fill=ink_col)

    # 2. Raw-umber lower rope body
    body_w = max(2, int(round(r_ss * 2.0)))
    d.line(pts_ss, fill=umber_col, width=body_w, joint="curve")

    # 3. Sunlit warm ochre top-shifted ribbon
    up_pts = [(p[0] - 0.35 * ss, p[1] - 0.45 * ss) for p in pts_ss]
    d.line(up_pts, fill=ochre_col, width=max(1, int(round(r_ss * 1.25))), joint="curve")

    # 4. Periodic diagonal braided hemp ply creases & sunlit twists
    arc = 0.0
    next_twist = 0.0
    twist_step = 4.2 * ss
    for i in range(1, len(pts_ss)):
        x0, y0 = pts_ss[i - 1]
        x1, y1 = pts_ss[i]
        seg_len = math.hypot(x1 - x0, y1 - y0)
        if seg_len < 1e-4:
            continue
        tx_u = (x1 - x0) / seg_len
        ty_u = (y1 - y0) / seg_len
        nx_u = -ty_u
        ny_u = tx_u
        while arc + seg_len >= next_twist:
            frac = (next_twist - arc) / seg_len
            cx = x0 + (x1 - x0) * frac
            cy = y0 + (y1 - y0) * frac
            # Diagonal twist slash
            dx = (nx_u * 0.85 + tx_u * 0.45) * r_ss * 0.92
            dy = (ny_u * 0.85 + ty_u * 0.45) * r_ss * 0.92
            d.line(
                [(cx - dx, cy - dy), (cx + dx, cy + dy)],
                fill=crease_col,
                width=max(1, int(round(0.42 * ss))),
            )
            # Highlight ply bead right beside the crease
            hx = cx + tx_u * (1.2 * ss) - 0.25 * ss
            hy = cy + ty_u * (1.2 * ss) - 0.35 * ss
            hr = r_ss * 0.42
            d.ellipse([hx - hr, hy - hr, hx + hr, hy + hr], fill=lit_ply_col)
            next_twist += twist_step
        arc += seg_len

    # Re-stamp tiny knot collars at both wrist endpoints
    for p in (pts_ss[0], pts_ss[-1]):
        kr = r_ss * 1.18
        d.ellipse([p[0] - kr, p[1] - kr, p[0] + kr, p[1] + kr], fill=umber_col, outline=ink_col, width=max(1, int(0.6 * ss)))

    small = canvas.resize((ROPE_W, ROPE_H), Image.Resampling.LANCZOS)
    return _apply_gouache_grain(small, strength=4.5, seed=seed)


def _rope_curve_points(k: int) -> Tuple[List[Tuple[float, float]], float, Tuple[float, float] | None, bool]:
    """
    Return (polyline_pts, shade_factor, trail_dir, ground_shadow) for swing phase k in 0..7.
    Phase angle theta = (k / 8) * 2pi:
      - k=0: overhead (behind head, apex y=8)
      - k=1: coming down in front (upper-front wide oval)
      - k=2: chest level in front (wide horizontal sweep, motion trail)
      - k=3: knee level in front (fast downward whip, motion trail)
      - k=4: directly underneath hopping boots (apex y=94, ground shadow + subtle trail)
      - k=5: rising behind calves (back pass)
      - k=6: rising behind shoulders (back pass)
      - k=7: sweeping up behind head (back pass)
    """
    frac = k / 8.0
    theta = frac * math.tau
    hop_y = math.sin(frac * math.pi) * 7.2

    hand_l = (ROPE_FOOT_X - ROPE_HAND_DX + math.sin(theta) * 1.6, ROPE_HAND_BASE_Y - hop_y - math.cos(theta) * 1.6)
    hand_r = (ROPE_FOOT_X + ROPE_HAND_DX + math.sin(theta) * 1.6, ROPE_HAND_BASE_Y - hop_y - math.cos(theta) * 1.6)

    # Hand-tuned 3D-foreshortened circular swing parameters per phase
    apex_table = {
        0: (8.0, 26.0, 0.87, None, False),
        1: (23.0, 31.0, 1.00, (0.0, -2.5), False),
        2: (51.0, 33.0, 1.02, (0.0, -3.5), False),
        3: (78.0, 30.0, 1.00, (0.0, -3.2), False),
        4: (94.0, 25.5, 0.98, (0.0, -2.0), True),
        5: (76.0, 28.0, 0.86, None, False),
        6: (48.0, 29.0, 0.85, None, False),
        7: (21.0, 27.0, 0.86, None, False),
    }
    apex_y, half_spread, shade, trail, shadow = apex_table[k]
    mid_y = (hand_l[1] + apex_y) * 0.52

    ctrl_l1 = (ROPE_FOOT_X - half_spread, mid_y)
    ctrl_l2 = (ROPE_FOOT_X - half_spread * 0.56, apex_y)
    apex = (ROPE_FOOT_X, apex_y)
    ctrl_r2 = (ROPE_FOOT_X + half_spread * 0.56, apex_y)
    ctrl_r1 = (ROPE_FOOT_X + half_spread, mid_y)

    left_arc = _cubic_bezier(hand_l, ctrl_l1, ctrl_l2, apex, 22)
    right_arc = _cubic_bezier(apex, ctrl_r2, ctrl_r1, hand_r, 22)
    return left_arc + right_arc[1:], shade, trail, shadow


def build_rope_frames() -> Dict[str, Image.Image]:
    ss = 4
    frames: Dict[str, Image.Image] = {}
    for k in range(8):
        pts, shade, trail, shadow = _rope_curve_points(k)
        # Rope appears slightly fuller on front-closest frames (2, 3, 4)
        rad = 1.65 if k in (2, 3, 4) else (1.50 if k == 1 else 1.40)
        frames[f"idle_rope_{k}"] = _render_braided_rope(
            pts,
            ss=ss,
            radius_px=rad,
            shade_factor=shade,
            with_trail_dir=trail,
            with_ground_shadow=shadow,
            seed=100 + k,
        )

    # Slack resting jump rope draped behind boots between hands
    hl = (ROPE_FOOT_X - ROPE_HAND_DX, ROPE_HAND_BASE_Y)
    hr = (ROPE_FOOT_X + ROPE_HAND_DX, ROPE_HAND_BASE_Y)
    rest_l = _cubic_bezier(hl, (ROPE_FOOT_X - 23.0, 74.0), (ROPE_FOOT_X - 18.0, 90.0), (ROPE_FOOT_X, 90.5), 22)
    rest_r = _cubic_bezier((ROPE_FOOT_X, 90.5), (ROPE_FOOT_X + 18.0, 90.0), (ROPE_FOOT_X + 23.0, 74.0), hr, 22)
    frames["idle_rope_rest"] = _render_braided_rope(
        rest_l + rest_r[1:],
        ss=ss,
        radius_px=1.45,
        shade_factor=0.86,
        with_ground_shadow=False,
        seed=199,
    )
    return frames


def build_rope_handles_frame() -> Image.Image:
    """Pair of turned oak wooden handles centered 29 @2x px apart (x=7.5, x=36.5)."""
    ss = 4
    w, h = 44, 20
    canvas = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)

    def draw_one_handle(cx: float, cy: float, angle_deg: float) -> None:
        sub = Image.new("RGBA", (18 * ss, 18 * ss), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sub)
        ox, oy = 9 * ss, 9 * ss
        # Turned oak grip body (wider pommel at bottom/outside, narrower neck toward rope knot)
        grip_box = [ox - 2.3 * ss, oy - 4.4 * ss, ox + 2.3 * ss, oy + 4.4 * ss]
        sd.rounded_rectangle(grip_box, radius=1.9 * ss, fill=(138, 86, 44, 255), outline=(*SEPIA_INK, 240), width=int(0.85 * ss))
        # Sunlit oak highlight on left-top edge
        sd.rounded_rectangle(
            [ox - 1.5 * ss, oy - 3.6 * ss, ox - 0.1 * ss, oy + 3.2 * ss],
            radius=0.8 * ss,
            fill=(182, 126, 70, 230),
        )
        # Umber shadow along lower-right flank
        sd.rounded_rectangle(
            [ox + 0.5 * ss, oy - 2.6 * ss, ox + 1.7 * ss, oy + 3.6 * ss],
            radius=0.6 * ss,
            fill=(92, 54, 25, 195),
        )
        # Brass ferrule collar at top end where hemp cord enters
        sd.rounded_rectangle(
            [ox - 2.0 * ss, oy - 4.6 * ss, ox + 2.0 * ss, oy - 2.7 * ss],
            radius=0.7 * ss,
            fill=(208, 170, 82, 255),
            outline=(*SEPIA_INK, 235),
            width=max(1, int(0.6 * ss)),
        )
        sd.line([(ox - 1.2 * ss, oy - 3.7 * ss), (ox + 0.4 * ss, oy - 3.7 * ss)], fill=(246, 224, 152, 235), width=max(1, int(0.55 * ss)))
        # Tiny hemp knot collar right above ferrule
        sd.ellipse(
            [ox - 1.7 * ss, oy - 6.0 * ss, ox + 1.7 * ss, oy - 3.8 * ss],
            fill=(212, 176, 114, 255),
            outline=(*SEPIA_INK, 230),
            width=max(1, int(0.55 * ss)),
        )
        # Iron/oak turned pommel bead at bottom
        sd.ellipse(
            [ox - 2.1 * ss, oy + 3.2 * ss, ox + 2.1 * ss, oy + 5.6 * ss],
            fill=(108, 64, 30, 255),
            outline=(*SEPIA_INK, 235),
            width=max(1, int(0.65 * ss)),
        )

        rot = sub.rotate(angle_deg, resample=Image.Resampling.BICUBIC, expand=False)
        canvas.alpha_composite(rot, (int(round((cx - 9) * ss)), int(round((cy - 9) * ss))))

    draw_one_handle(7.5, 10.0, 26.0)
    draw_one_handle(36.5, 10.0, -26.0)
    return _apply_gouache_grain(canvas.resize((w, h), Image.Resampling.LANCZOS), strength=3.5, seed=211)


def build_bubble_frames() -> Dict[str, Image.Image]:
    ss = 4
    # 0: warm rose gouache bubblegum sphere
    w0, h0 = 24, 24
    c0 = Image.new("RGBA", (w0 * ss, h0 * ss), (0, 0, 0, 0))
    d0 = ImageDraw.Draw(c0)
    cx, cy, r = 12 * ss, 12 * ss, 8.6 * ss
    d0.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(216, 102, 148, 224), outline=(112, 42, 72, 235), width=int(0.95 * ss))
    # Soft rose sunlit upper dome
    d0.ellipse([cx - r * 0.80, cy - r * 0.86, cx + r * 0.62, cy + r * 0.56], fill=(242, 142, 183, 220))
    # Subtle cream lower rim bounce
    d0.arc([cx - r * 0.68, cy - r * 0.68, cx + r * 0.68, cy + r * 0.68], 25, 125, fill=(252, 210, 228, 175), width=int(0.9 * ss))
    # Soft gouache specular highlight
    hl = Image.new("RGBA", c0.size, (0, 0, 0, 0))
    ImageDraw.Draw(hl).ellipse([cx - r * 0.58, cy - r * 0.62, cx - r * 0.08, cy - r * 0.16], fill=(255, 240, 246, 235))
    hl = hl.filter(ImageFilter.GaussianBlur(radius=0.6 * ss))
    c0.alpha_composite(hl)
    ImageDraw.Draw(c0).ellipse([cx - r * 0.44, cy - r * 0.50, cx - r * 0.24, cy - r * 0.30], fill=(255, 250, 252, 245))
    b0 = _apply_gouache_grain(c0.resize((w0, h0), Image.Resampling.LANCZOS), strength=3.0, seed=301)

    # 1: painted bubblegum pop splash droplets & cream wisps
    w1, h1 = 28, 28
    c1 = Image.new("RGBA", (w1 * ss, h1 * ss), (0, 0, 0, 0))
    d1 = ImageDraw.Draw(c1)
    pcx, pcy = 14 * ss, 14 * ss
    # Soft warm burst cloud in middle
    wisp = Image.new("RGBA", c1.size, (0, 0, 0, 0))
    wd = ImageDraw.Draw(wisp)
    for i in range(6):
        ang = i * (math.tau / 6.0) + 0.25
        px = pcx + math.cos(ang) * 4.5 * ss
        py = pcy + math.sin(ang) * 4.5 * ss
        rr = 2.4 * ss
        wd.ellipse([px - rr, py - rr, px + rr, py + rr], fill=(255, 214, 230, 145))
    c1.alpha_composite(wisp.filter(ImageFilter.GaussianBlur(radius=1.0 * ss)))

    # 7 hand-painted rose teardrop splats flying outward with organic spacing
    angle_jitter = [0.0, 0.14, -0.10, 0.18, -0.12, 0.08, -0.16]
    dist_table = [8.2, 5.4, 7.6, 6.2, 8.6, 5.8, 7.0]
    rad_table = [1.7, 1.15, 1.55, 1.3, 1.65, 1.1, 1.4]
    for i in range(7):
        ang = i * (math.tau / 7.0) + 0.18 + angle_jitter[i]
        dist = dist_table[i] * ss
        bx = pcx + math.cos(ang) * dist
        by = pcy + math.sin(ang) * dist
        dx = math.cos(ang) * 2.2 * ss
        dy = math.sin(ang) * 2.2 * ss
        rad = rad_table[i] * ss
        d1.line(
            [(pcx + math.cos(ang) * 3.0 * ss, pcy + math.sin(ang) * 3.0 * ss), (bx, by)],
            fill=(242, 152, 190, 200),
            width=max(1, int(0.8 * ss)),
        )
        d1.ellipse(
            [bx - rad + dx * 0.2, by - rad + dy * 0.2, bx + rad + dx * 0.2, by + rad + dy * 0.2],
            fill=(234, 122, 168, 240),
            outline=(118, 44, 76, 225),
            width=max(1, int(0.55 * ss)),
        )
        d1.ellipse([bx - rad * 0.35, by - rad * 0.45, bx + rad * 0.15, by - rad * 0.05], fill=(255, 238, 246, 230))
    b1 = _apply_gouache_grain(c1.resize((w1, h1), Image.Resampling.LANCZOS), strength=3.0, seed=302)
    return {"idle_bubble_0": b0, "idle_bubble_1": b1}


def build_note_frames() -> Dict[str, Image.Image]:
    ss = 4
    gold = (242, 206, 98, 255)
    cream = (255, 243, 194, 245)
    ink = (*SEPIA_INK, 240)

    # Single eighth note
    w0, h0 = 22, 26
    c0 = Image.new("RGBA", (w0 * ss, h0 * ss), (0, 0, 0, 0))
    d0 = ImageDraw.Draw(c0)
    # Soft dark halo behind note so it reads over both bright wheat and dark trees
    # Stem + curved pennant flag
    flag_pts = _cubic_bezier((11.6 * ss, 4.5 * ss), (16.4 * ss, 5.8 * ss), (18.2 * ss, 9.6 * ss), (15.4 * ss, 13.0 * ss), 14)
    flag_inner = _cubic_bezier((15.4 * ss, 13.0 * ss), (16.0 * ss, 10.2 * ss), (14.2 * ss, 8.8 * ss), (11.6 * ss, 8.2 * ss), 12)
    flag_poly = flag_pts + flag_inner[1:]
    d0.polygon(flag_poly, fill=gold, outline=ink, width=int(0.85 * ss))
    d0.rectangle([9.8 * ss, 4.5 * ss, 12.1 * ss, 18.8 * ss], fill=gold, outline=ink, width=int(0.8 * ss))
    # Tilted oval notehead
    head = Image.new("RGBA", (14 * ss, 12 * ss), (0, 0, 0, 0))
    hd = ImageDraw.Draw(head)
    hd.ellipse([2 * ss, 2 * ss, 11.4 * ss, 9.2 * ss], fill=gold, outline=ink, width=int(0.95 * ss))
    hd.ellipse([3.4 * ss, 3.1 * ss, 7.6 * ss, 5.8 * ss], fill=cream)
    head_r = head.rotate(22, resample=Image.Resampling.BICUBIC, expand=False)
    c0.alpha_composite(head_r, (int(2.2 * ss), int(12.8 * ss)))
    n0 = _apply_gouache_grain(c0.resize((w0, h0), Image.Resampling.LANCZOS), strength=3.0, seed=401)

    # Beamed pair of eighth notes
    w1, h1 = 26, 26
    c1 = Image.new("RGBA", (w1 * ss, h1 * ss), (0, 0, 0, 0))
    d1 = ImageDraw.Draw(c1)
    # Crossbeam
    beam = [(8.4 * ss, 6.2 * ss), (20.8 * ss, 4.2 * ss), (20.8 * ss, 7.4 * ss), (8.4 * ss, 9.4 * ss)]
    d1.polygon(beam, fill=gold, outline=ink, width=int(0.85 * ss))
    d1.line([(9.2 * ss, 7.2 * ss), (19.6 * ss, 5.5 * ss)], fill=cream, width=max(1, int(0.65 * ss)))
    # Left & right stems
    d1.rectangle([8.4 * ss, 6.8 * ss, 10.6 * ss, 18.8 * ss], fill=gold, outline=ink, width=int(0.8 * ss))
    d1.rectangle([18.6 * ss, 5.0 * ss, 20.8 * ss, 16.8 * ss], fill=gold, outline=ink, width=int(0.8 * ss))
    for ox, oy in ((1.0, 12.6), (11.2, 10.8)):
        head2 = Image.new("RGBA", (12 * ss, 10 * ss), (0, 0, 0, 0))
        hd2 = ImageDraw.Draw(head2)
        hd2.ellipse([1.6 * ss, 1.6 * ss, 9.8 * ss, 7.8 * ss], fill=gold, outline=ink, width=int(0.9 * ss))
        hd2.ellipse([2.8 * ss, 2.5 * ss, 6.4 * ss, 4.9 * ss], fill=cream)
        c1.alpha_composite(
            head2.rotate(22, resample=Image.Resampling.BICUBIC, expand=False),
            (int(ox * ss), int(oy * ss)),
        )
    n1 = _apply_gouache_grain(c1.resize((w1, h1), Image.Resampling.LANCZOS), strength=3.0, seed=402)
    return {"idle_note_0": n0, "idle_note_1": n1}


def build_pebble_frame() -> Image.Image:
    ss = 4
    w, h = 14, 12
    c = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(c)
    poly = [
        (3.0 * ss, 6.6 * ss),
        (4.6 * ss, 3.4 * ss),
        (9.2 * ss, 2.8 * ss),
        (11.4 * ss, 5.8 * ss),
        (10.0 * ss, 8.8 * ss),
        (4.8 * ss, 9.0 * ss),
    ]
    d.polygon(poly, fill=(138, 132, 120, 255), outline=(*SEPIA_INK, 238), width=int(0.9 * ss))
    # Sunlit upper facet
    d.polygon(
        [(4.6 * ss, 3.8 * ss), (8.9 * ss, 3.3 * ss), (9.8 * ss, 5.8 * ss), (5.2 * ss, 6.0 * ss)],
        fill=(186, 180, 166, 235),
    )
    # Warm shadow lower facet
    d.polygon(
        [(4.8 * ss, 7.0 * ss), (10.2 * ss, 6.8 * ss), (9.5 * ss, 8.5 * ss), (5.2 * ss, 8.6 * ss)],
        fill=(98, 92, 82, 220),
    )
    return _apply_gouache_grain(c.resize((w, h), Image.Resampling.LANCZOS), strength=4.5, seed=501)


def build_sweat_frame() -> Image.Image:
    ss = 4
    w, h = 14, 18
    c = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(c)
    left = _cubic_bezier((7.0 * ss, 2.4 * ss), (4.6 * ss, 6.8 * ss), (2.2 * ss, 10.2 * ss), (7.0 * ss, 15.2 * ss), 18)
    right = _cubic_bezier((7.0 * ss, 15.2 * ss), (11.8 * ss, 10.2 * ss), (9.4 * ss, 6.8 * ss), (7.0 * ss, 2.4 * ss), 18)
    drop = left + right[1:]
    d.polygon(drop, fill=(134, 198, 238, 240), outline=(44, 64, 88, 235), width=int(0.9 * ss))
    # Bright sky-ivory highlight crescent
    d.ellipse([4.8 * ss, 8.2 * ss, 7.4 * ss, 12.2 * ss], fill=(224, 244, 255, 225))
    d.ellipse([5.2 * ss, 9.0 * ss, 6.5 * ss, 10.6 * ss], fill=(252, 254, 255, 245))
    # Cool underside shade
    d.arc([4.2 * ss, 8.4 * ss, 9.8 * ss, 14.2 * ss], 15, 115, fill=(78, 136, 184, 210), width=int(0.9 * ss))
    return _apply_gouache_grain(c.resize((w, h), Image.Resampling.LANCZOS), strength=2.5, seed=601)


def build_settler_idle_props() -> Dict[str, Image.Image]:
    """Return all 19 hand-painted @2x settler idle prop sprites for `units_common_atlas`."""
    frames: Dict[str, Image.Image] = {}
    frames.update(build_book_frames())
    frames.update(build_rope_frames())
    frames["idle_rope_handles"] = build_rope_handles_frame()
    frames.update(build_bubble_frames())
    frames.update(build_note_frames())
    frames["idle_pebble"] = build_pebble_frame()
    frames["idle_sweat"] = build_sweat_frame()
    return frames


if __name__ == "__main__":
    props = build_settler_idle_props()
    print(f"Built {len(props)} painterly idle prop frames:")
    for k, im in sorted(props.items()):
        print(f"  - {k}: {im.size[0]}x{im.size[1]} {im.mode}")
