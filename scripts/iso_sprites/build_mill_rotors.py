#!/usr/bin/env python3
"""
S4WN v3 — Painterly Isometric 8-Frame Windmill Blade Rotor Generator

Generates style-matched hand-painted-looking 4-blade windmill rotors projected onto
each faction's exact isometric wall plane (`sw` for Romans/Incas, `se` for
Vikings/Egyptians/Ottomans/Greeks — including Greek triangular jib-rigged sails!).

Each rotor produces 8 seamless @2x frames covering [0°, 90°) in 11.25° steps
(4-fold symmetry => 32 smooth steps per revolution), plus matching soft cast shadows.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Dict, Any, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "art_src" / "painted" / "building_parts"

INK = (44, 31, 22, 232)
INK_SOFT = (58, 40, 28, 175)

# Faction-calibrated wood/sail palettes sampled from the original hand-painted mill art
MILL_STYLES: Dict[str, Dict[str, Any]] = {
    "romans": {
        "facing": "sw",
        "kind": "lattice",
        "radius": 72.0,  # @2x px (36 logical px)
        "wood_base": (132, 88, 52),
        "wood_hi": (176, 128, 82),
        "wood_sh": (86, 54, 32),
        "sail_base": (236, 224, 194),
        "sail_hi": (250, 242, 218),
        "sail_sh": (196, 178, 144),
        "cord": (118, 84, 52),
    },
    "vikings": {
        "facing": "se",
        "kind": "lattice",
        "radius": 72.0,
        "wood_base": (108, 76, 48),
        "wood_hi": (148, 108, 70),
        "wood_sh": (68, 46, 28),
        "sail_base": (222, 206, 176),
        "sail_hi": (238, 226, 198),
        "sail_sh": (174, 156, 126),
        "cord": (96, 70, 44),
    },
    "incas": {
        "facing": "sw",
        "kind": "lattice",
        "radius": 68.0,
        "wood_base": (124, 86, 50),
        "wood_hi": (168, 124, 78),
        "wood_sh": (78, 52, 30),
        "sail_base": (234, 218, 182),
        "sail_hi": (248, 236, 204),
        "sail_sh": (190, 172, 134),
        "cord": (138, 102, 58),
    },
    "egyptians": {
        "facing": "se",
        "kind": "lattice",
        "radius": 72.0,
        "wood_base": (142, 98, 56),
        "wood_hi": (188, 142, 90),
        "wood_sh": (94, 62, 34),
        "sail_base": (240, 228, 196),
        "sail_hi": (252, 244, 218),
        "sail_sh": (200, 182, 142),
        "cord": (146, 112, 68),
    },
    "ottomans": {
        "facing": "se",
        "kind": "lattice",
        "radius": 72.0,
        "wood_base": (126, 82, 48),
        "wood_hi": (168, 118, 74),
        "wood_sh": (82, 50, 28),
        "sail_base": (238, 226, 200),
        "sail_hi": (250, 242, 222),
        "sail_sh": (196, 180, 150),
        "cord": (118, 86, 54),
    },
    "greeks": {
        "facing": "se",
        "kind": "aegean_jib",
        "radius": 70.0,
        "wood_base": (134, 92, 54),
        "wood_hi": (176, 128, 80),
        "wood_sh": (86, 56, 32),
        "sail_base": (244, 238, 224),
        "sail_hi": (254, 250, 240),
        "sail_sh": (198, 188, 166),
        "cord": (128, 98, 66),
    },
}


def shade_rgb(c: Tuple[int, int, int], mul: float) -> Tuple[int, int, int, int]:
    return (
        max(0, min(255, int(round(c[0] * mul)))),
        max(0, min(255, int(round(c[1] * mul)))),
        max(0, min(255, int(round(c[2] * mul)))),
        255,
    )


def mix_rgb(a: Tuple[int, int, int], b: Tuple[int, int, int], t: float) -> Tuple[int, int, int]:
    return (
        int(round(a[0] + (b[0] - a[0]) * t)),
        int(round(a[1] + (b[1] - a[1]) * t)),
        int(round(a[2] + (b[2] - a[2]) * t)),
    )


def iso_project(lx: float, ly: float, lz: float, facing: str) -> Tuple[float, float]:
    """Project local rotor-plane (lx right, ly up, lz out-of-wall) onto 2:1 isometric screen coords."""
    if facing == "sw":
        # SW wall plane runs down-right (+x, +0.5y), normal points down-left
        sx = lx * 0.88 - lz * 0.88
        sy = lx * 0.44 + lz * 0.44 - ly
    else:
        # SE wall plane runs up-right (+x, -0.5y), normal points down-right
        sx = lx * 0.88 + lz * 0.88
        sy = -lx * 0.44 + lz * 0.44 - ly
    return sx, sy


def blade_local_to_screen(
    u_along: float,
    v_perp: float,
    z_out: float,
    theta: float,
    facing: str,
    cx: float,
    cy: float,
) -> Tuple[float, float]:
    ca, sa = math.cos(theta), math.sin(theta)
    lx = u_along * ca - v_perp * sa
    ly = u_along * sa + v_perp * ca
    sx, sy = iso_project(lx, ly, z_out, facing)
    return cx + sx, cy + sy


def draw_lattice_blade(
    d: ImageDraw.ImageDraw,
    style: Dict[str, Any],
    theta: float,
    cx: float,
    cy: float,
    shadow_only: bool = False,
) -> None:
    facing = style["facing"]
    R = style["radius"]
    p = lambda u, v, z=0.0: blade_local_to_screen(u, v, z, theta, facing, cx, cy)

    # Upper-left sunlight modulation based on blade direction
    dir_y = math.sin(theta)
    dir_x = math.cos(theta)
    light_mul = 0.90 + 0.14 * (dir_y * 0.7 - dir_x * 0.5)
    sail_col = shade_rgb(mix_rgb(style["sail_base"], style["sail_hi"], max(0.0, dir_y * 0.6)), light_mul)
    sail_sh = shade_rgb(style["sail_sh"], light_mul)
    wood_col = shade_rgb(style["wood_base"], light_mul)
    wood_hi = shade_rgb(style["wood_hi"], light_mul)
    wood_sh = shade_rgb(style["wood_sh"], light_mul)

    if shadow_only:
        sh_col = (44, 30, 18, 120)
        d.polygon([p(8, -2.5), p(R, -2.5), p(R, 2.5), p(8, 2.5)], fill=sh_col)
        d.polygon([p(R * 0.24, 1.5), p(R * 0.97, 1.5), p(R * 0.97, 14.5), p(R * 0.24, 14.0)], fill=(44, 30, 18, 92))
        return

    # 1. Outer trailing lattice frame bars (drawn behind canvas slightly)
    inner_u = R * 0.22
    outer_u = R * 0.98
    sail_w = 15.0
    # Back sail edge rail + cross battens
    d.line([p(inner_u, -3.6, -1.2), p(outer_u, -3.6, -1.2)], fill=wood_sh, width=3)
    d.line([p(inner_u, sail_w + 1.0, 1.6), p(outer_u, sail_w + 1.0, 1.6)], fill=INK, width=4)
    d.line([p(inner_u, sail_w + 1.0, 1.6), p(outer_u, sail_w + 1.0, 1.6)], fill=wood_col, width=2)

    # 2. Painterly canvas sail panels (3 stitched bays with soft billow)
    bays = 3
    for bi in range(bays):
        u0 = inner_u + (outer_u - inner_u) * (bi / bays) + 1.0
        u1 = inner_u + (outer_u - inner_u) * ((bi + 1) / bays) - 1.0
        um = (u0 + u1) * 0.5
        # Subtle wind billow curve in Z & slight outward belly
        poly = [
            p(u0, 1.6, 0.3),
            p(um, 1.2, 2.0),
            p(u1, 1.6, 0.3),
            p(u1, sail_w + 0.2, 1.4),
            p(um, sail_w + 1.2, 3.2),
            p(u0, sail_w + 0.2, 1.4),
        ]
        # Base fill
        d.polygon(poly, fill=sail_col, outline=INK_SOFT)
        # Shaded crease strip along lower-trailing edge of panel
        sh_strip = [
            p(u0, 1.6, 0.3),
            p(um, 1.2, 2.0),
            p(u1, 1.6, 0.3),
            p(u1, 5.2, 0.6),
            p(um, 4.9, 2.2),
            p(u0, 5.2, 0.6),
        ]
        d.polygon(sh_strip, fill=sail_sh)
        # Crisp sunlit highlight along leading upper panel edge
        d.line([p(u0 + 0.5, sail_w - 0.8, 1.5), p(u1 - 0.5, sail_w - 0.8, 1.5)], fill=shade_rgb(style["sail_hi"], min(1.06, light_mul)), width=2)

    # 3. Cross-battens dividing the canvas bays with dark ink accents
    for bi in range(bays + 1):
        ub = inner_u + (outer_u - inner_u) * (bi / bays)
        d.line([p(ub, -3.5, -0.5), p(ub, sail_w + 1.6, 1.8)], fill=INK, width=4)
        d.line([p(ub, -3.5, -0.5), p(ub, sail_w + 1.6, 1.8)], fill=wood_col, width=2)

    # 4. Main tapered wooden spar (foreground)
    spar = [
        p(5.0, -3.0, 1.4),
        p(outer_u + 2.5, -1.9, 1.0),
        p(outer_u + 2.5, 2.2, 1.0),
        p(5.0, 3.0, 1.4),
    ]
    d.polygon(spar, fill=wood_col, outline=INK)
    # Sunlit wood bevel along spar top
    d.line([p(6.5, 1.6, 1.9), p(outer_u + 1.0, 1.0, 1.5)], fill=wood_hi, width=2)


def draw_aegean_jib_blade(
    d: ImageDraw.ImageDraw,
    style: Dict[str, Any],
    theta: float,
    cx: float,
    cy: float,
    shadow_only: bool = False,
) -> None:
    facing = style["facing"]
    R = style["radius"]
    p = lambda u, v, z=0.0: blade_local_to_screen(u, v, z, theta, facing, cx, cy)

    dir_y = math.sin(theta)
    dir_x = math.cos(theta)
    light_mul = 0.90 + 0.14 * (dir_y * 0.7 - dir_x * 0.5)
    sail_col = shade_rgb(style["sail_base"], light_mul)
    sail_sh = shade_rgb(style["sail_sh"], light_mul)
    wood_col = shade_rgb(style["wood_base"], light_mul)
    wood_hi = shade_rgb(style["wood_hi"], light_mul)
    cord_col = shade_rgb(style["cord"], light_mul)

    if shadow_only:
        d.polygon([p(8, -2), p(R, -2), p(R, 2), p(8, 2)], fill=(44, 30, 18, 115))
        d.polygon([p(14, 2), p(R * 0.96, 1.5), p(R * 0.92, 24.0)], fill=(44, 30, 18, 86))
        return

    # 1. Iconic billowing triangular Aegean jib sail lashed from tip to next spar stay
    inner_u = 14.0
    tip_u = R * 0.97
    sail_poly = [
        p(inner_u, 2.0, 0.5),
        p(tip_u * 0.58, 1.0, 2.2),
        p(tip_u, 1.6, 0.6),
        p(tip_u * 0.94, 15.0, 2.4),
        p(tip_u * 0.86, 26.5, 1.2),
        p(inner_u + 16.0, 13.0, 3.4),
    ]
    d.polygon(sail_poly, fill=sail_col, outline=INK_SOFT)
    # Soft curved cloth shadow crease
    sh_poly = [
        p(inner_u + 2, 2.0, 0.6),
        p(tip_u * 0.58, 1.0, 2.2),
        p(tip_u - 1, 1.6, 0.6),
        p(tip_u * 0.92, 9.0, 1.8),
        p(inner_u + 18.0, 7.5, 2.4),
    ]
    d.polygon(sh_poly, fill=sail_sh)
    # Crisp stitched seam lines radiating toward the clew corner
    d.line([p(inner_u + 2, 2.0, 1.2), p(tip_u * 0.89, 20.0, 2.1)], fill=shade_rgb(style["sail_sh"], 0.92), width=1)
    # Rope stay from sail clew toward tip
    d.line([p(tip_u * 0.86, 26.5, 1.2), p(tip_u, 1.6, 0.8)], fill=cord_col, width=2)
    # Outer perimeter tension rope to next blade tip
    next_p = blade_local_to_screen(tip_u - 2.0, 0.0, 0.4, theta + math.pi * 0.5, facing, cx, cy)
    d.line([p(tip_u - 2.0, 0.0, 0.4), next_p], fill=cord_col, width=1)

    # 2. Tapered round wooden spar
    spar = [
        p(4.0, -2.6, 1.6),
        p(R + 1.5, -1.6, 1.0),
        p(R + 1.5, 1.8, 1.0),
        p(4.0, 2.6, 1.6),
    ]
    d.polygon(spar, fill=wood_col, outline=INK)
    d.line([p(6.0, 1.4, 2.1), p(R, 0.9, 1.5)], fill=wood_hi, width=2)


def draw_central_hub(d: ImageDraw.ImageDraw, style: Dict[str, Any], cx: float, cy: float) -> None:
    wood_col = shade_rgb(style["wood_base"], 1.02)
    wood_hi = shade_rgb(style["wood_hi"], 1.04)
    wood_sh = shade_rgb(style["wood_sh"], 0.95)
    # Outer iron-banded wooden boss
    d.ellipse([cx - 8.5, cy - 8.5, cx + 8.5, cy + 8.5], fill=wood_sh, outline=INK, width=2)
    d.ellipse([cx - 6.0, cy - 6.0, cx + 6.0, cy + 6.0], fill=wood_col, outline=INK_SOFT, width=1)
    d.ellipse([cx - 3.0, cy - 3.5, cx + 1.5, cy + 1.0], fill=wood_hi)


def build_rotor_frames(faction: str) -> tuple[list[Image.Image], list[Image.Image]]:
    """Build 8 seamless supersampled @2x rotor frames + 8 cast-shadow frames."""
    style = MILL_STYLES[faction]
    # Draw at 2x supersampling (368x368) then downsample with LANCZOS -> crisp 184x184 @2x (92x92 logical!)
    ss = 2
    size = 184
    big = size * ss
    c = big * 0.5
    scaled_style = {**style, "radius": style["radius"] * ss}

    blades_out: list[Image.Image] = []
    shadows_out: list[Image.Image] = []

    for fi in range(8):
        base_theta = fi * (math.pi / 16.0)  # 11.25° step across [0°, 90°)
        img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        sh_img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh_img)

        # Depth-sort the 4 blades back-to-front by vertical screen offset (upper blades slightly behind hub lip)
        thetas = [base_theta + k * (math.pi * 0.5) for k in range(4)]
        thetas.sort(key=lambda th: math.sin(th), reverse=True)

        # Scale blade widths smoothly for supersampling
        for th in thetas:
            if style["kind"] == "aegean_jib":
                # Helper draws at radius scale; temporarily draw at 1x coords then scale? Better: pass scaled coordinates cleanly
                pass

        # Actually draw at exact 184x184? No, use a clean 2x coordinate transform wrapper!
        def render_one(target_draw: ImageDraw.ImageDraw, shadow_only: bool) -> None:
            for th in thetas:
                # Re-use clean function scaled cleanly by scaling canvas coordinates
                if style["kind"] == "aegean_jib":
                    _draw_aegean_ss(target_draw, style, th, c, c, ss, shadow_only)
                else:
                    _draw_lattice_ss(target_draw, style, th, c, c, ss, shadow_only)
            if not shadow_only:
                draw_central_hub_ss(target_draw, style, c, c, ss)

        render_one(d, False)
        render_one(sd, True)

        blades_out.append(img.resize((size, size), Image.LANCZOS))
        sh_sm = sh_img.resize((size, size), Image.LANCZOS).filter(ImageFilter.GaussianBlur(radius=3.2))
        shadows_out.append(sh_sm)

    return blades_out, shadows_out


def _draw_lattice_ss(
    d: ImageDraw.ImageDraw,
    style: Dict[str, Any],
    theta: float,
    cx: float,
    cy: float,
    ss: float,
    shadow_only: bool,
) -> None:
    facing = style["facing"]
    R = style["radius"]
    p = lambda u, v, z=0.0: blade_local_to_screen(u * ss, v * ss, z * ss, theta, facing, cx, cy)
    dir_y = math.sin(theta)
    dir_x = math.cos(theta)
    light_mul = 0.90 + 0.14 * (dir_y * 0.7 - dir_x * 0.5)
    sail_col = shade_rgb(mix_rgb(style["sail_base"], style["sail_hi"], max(0.0, dir_y * 0.6)), light_mul)
    sail_sh = shade_rgb(style["sail_sh"], light_mul)
    wood_col = shade_rgb(style["wood_base"], light_mul)
    wood_hi = shade_rgb(style["wood_hi"], light_mul)
    wood_sh = shade_rgb(style["wood_sh"], light_mul)

    if shadow_only:
        d.polygon([p(8, -2.5), p(R, -2.5), p(R, 2.5), p(8, 2.5)], fill=(44, 30, 18, 95))
        d.polygon([p(R * 0.22, 1.5), p(R * 0.97, 1.5), p(R * 0.97, 14.5), p(R * 0.22, 14.0)], fill=(44, 30, 18, 72))
        return

    inner_u = R * 0.22
    outer_u = R * 0.98
    sail_w = 14.5
    d.line([p(inner_u, -3.5, -1.0), p(outer_u, -3.5, -1.0)], fill=wood_sh, width=int(2.4 * ss))
    d.line([p(inner_u, sail_w + 1.0, 1.6), p(outer_u, sail_w + 1.0, 1.6)], fill=INK, width=int(3.6 * ss))
    d.line([p(inner_u, sail_w + 1.0, 1.6), p(outer_u, sail_w + 1.0, 1.6)], fill=wood_col, width=int(1.8 * ss))

    bays = 3
    for bi in range(bays):
        u0 = inner_u + (outer_u - inner_u) * (bi / bays) + 0.8
        u1 = inner_u + (outer_u - inner_u) * ((bi + 1) / bays) - 0.8
        um = (u0 + u1) * 0.5
        poly = [
            p(u0, 1.6, 0.3), p(um, 1.2, 2.0), p(u1, 1.6, 0.3),
            p(u1, sail_w + 0.2, 1.4), p(um, sail_w + 1.2, 3.0), p(u0, sail_w + 0.2, 1.4),
        ]
        d.polygon(poly, fill=sail_col, outline=INK_SOFT)
        sh_strip = [
            p(u0, 1.6, 0.3), p(um, 1.2, 2.0), p(u1, 1.6, 0.3),
            p(u1, 5.2, 0.6), p(um, 4.9, 2.2), p(u0, 5.2, 0.6),
        ]
        d.polygon(sh_strip, fill=sail_sh)
        d.line([p(u0 + 0.6, sail_w - 0.9, 1.5), p(u1 - 0.6, sail_w - 0.9, 1.5)], fill=shade_rgb(style["sail_hi"], min(1.06, light_mul)), width=int(1.4 * ss))

    for bi in range(bays + 1):
        ub = inner_u + (outer_u - inner_u) * (bi / bays)
        d.line([p(ub, -3.5, -0.4), p(ub, sail_w + 1.8, 1.8)], fill=INK, width=int(3.6 * ss))
        d.line([p(ub, -3.5, -0.4), p(ub, sail_w + 1.8, 1.8)], fill=wood_col, width=int(1.9 * ss))

    spar = [p(5.0, -3.0, 1.4), p(outer_u + 2.5, -1.9, 1.0), p(outer_u + 2.5, 2.2, 1.0), p(5.0, 3.0, 1.4)]
    d.polygon(spar, fill=wood_col, outline=INK)
    d.line([p(6.5, 1.5, 1.9), p(outer_u + 1.0, 1.0, 1.5)], fill=wood_hi, width=int(1.5 * ss))


def _draw_aegean_ss(
    d: ImageDraw.ImageDraw,
    style: Dict[str, Any],
    theta: float,
    cx: float,
    cy: float,
    ss: float,
    shadow_only: bool,
) -> None:
    facing = style["facing"]
    R = style["radius"]
    p = lambda u, v, z=0.0: blade_local_to_screen(u * ss, v * ss, z * ss, theta, facing, cx, cy)
    dir_y = math.sin(theta)
    dir_x = math.cos(theta)
    light_mul = 0.90 + 0.14 * (dir_y * 0.7 - dir_x * 0.5)
    sail_col = shade_rgb(style["sail_base"], light_mul)
    sail_sh = shade_rgb(style["sail_sh"], light_mul)
    wood_col = shade_rgb(style["wood_base"], light_mul)
    wood_hi = shade_rgb(style["wood_hi"], light_mul)
    cord_col = shade_rgb(style["cord"], light_mul)

    if shadow_only:
        d.polygon([p(8, -2), p(R, -2), p(R, 2), p(8, 2)], fill=(44, 30, 18, 92))
        d.polygon([p(14, 2), p(R * 0.96, 1.5), p(R * 0.88, 25.0)], fill=(44, 30, 18, 70))
        return

    inner_u = 14.0
    tip_u = R * 0.97
    sail_poly = [
        p(inner_u, 2.0, 0.5),
        p(tip_u * 0.58, 1.0, 2.2),
        p(tip_u, 1.6, 0.6),
        p(tip_u * 0.94, 15.0, 2.4),
        p(tip_u * 0.86, 26.5, 1.2),
        p(inner_u + 16.0, 13.0, 3.4),
    ]
    d.polygon(sail_poly, fill=sail_col, outline=INK_SOFT)
    sh_poly = [
        p(inner_u + 2, 2.0, 0.6),
        p(tip_u * 0.58, 1.0, 2.2),
        p(tip_u - 1, 1.6, 0.6),
        p(tip_u * 0.92, 9.0, 1.8),
        p(inner_u + 18.0, 7.5, 2.4),
    ]
    d.polygon(sh_poly, fill=sail_sh)
    d.line([p(inner_u + 2, 2.0, 1.2), p(tip_u * 0.89, 20.0, 2.1)], fill=shade_rgb(style["sail_sh"], 0.90), width=int(1.0 * ss))
    d.line([p(tip_u * 0.86, 26.5, 1.2), p(tip_u, 1.6, 0.8)], fill=cord_col, width=int(1.4 * ss))
    next_p = blade_local_to_screen((tip_u - 2.0) * ss, 0.0, 0.4 * ss, theta + math.pi * 0.5, facing, cx, cy)
    d.line([p(tip_u - 2.0, 0.0, 0.4), next_p], fill=cord_col, width=int(1.0 * ss))

    spar = [p(4.0, -2.6, 1.6), p(R + 1.5, -1.6, 1.0), p(R + 1.5, 1.8, 1.0), p(4.0, 2.6, 1.6)]
    d.polygon(spar, fill=wood_col, outline=INK)
    d.line([p(6.0, 1.4, 2.1), p(R, 0.9, 1.5)], fill=wood_hi, width=int(1.5 * ss))


def draw_central_hub_ss(d: ImageDraw.ImageDraw, style: Dict[str, Any], cx: float, cy: float, ss: float) -> None:
    wood_col = shade_rgb(style["wood_base"], 1.02)
    wood_hi = shade_rgb(style["wood_hi"], 1.04)
    wood_sh = shade_rgb(style["wood_sh"], 0.95)
    r0, r1 = 8.0 * ss, 5.2 * ss
    d.ellipse([cx - r0, cy - r0, cx + r0, cy + r0], fill=wood_sh, outline=INK, width=int(1.8 * ss))
    d.ellipse([cx - r1, cy - r1, cx + r1, cy + r1], fill=wood_col, outline=INK_SOFT, width=int(1.0 * ss))
    d.ellipse([cx - 2.8 * ss, cy - 3.2 * ss, cx + 1.2 * ss, cy + 0.8 * ss], fill=wood_hi)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for faction in MILL_STYLES:
        blades, shadows = build_rotor_frames(faction)
        for fi in range(8):
            blades[fi].save(OUT_DIR / f"{faction}_mill_blades_{fi}.png")
            shadows[fi].save(OUT_DIR / f"{faction}_mill_shadow_{fi}.png")
        print(f"  ✓ {faction}: 8 mill blade frames + 8 shadow frames ({blades[0].size[0]}x{blades[0].size[1]})")


if __name__ == "__main__":
    main()
