#!/usr/bin/env python3
"""
S4WN / SCE — Articulated @2x Ranch Livestock Sprite Builder (`buildings_common_atlas`)

Loads the 4 hand-painted Settlers-IV livestock master cutouts from
`art_src/painted/livestock/{goat,sheep,pig,goose}.webp` (all facing RIGHT +X)
and synthesizes 6 crisp 4x-supersampled animated @2x RGBA frames per species (24 total):
  - ranch_{species}_idle_0   (calm standing)
  - ranch_{species}_idle_1   (gentle breathe + slight head perk)
  - ranch_{species}_graze_0  (head/neck pivoted down toward straw/grass)
  - ranch_{species}_graze_1  (active nibbling bob down at ground level)
  - ranch_{species}_walk_0   (stride A: front forward, hind back + spring lift)
  - ranch_{species}_walk_1   (stride B: front back, hind forward + passing bob)

Anchor convention:
  - Frame size 48x40 @2x RGBA (24x20 logical px at meta.scale='2'), foot origin
    at (24, 33.6) -> PixiJS anchor (0.5, 0.84).
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
LIVESTOCK_DIR = ROOT / "art_src" / "painted" / "livestock"

FRAME_W = 48
FRAME_H = 40
ANCHOR_Y = 0.84
FOOT_Y = FRAME_H * ANCHOR_Y  # 33.6
SS = 4


@dataclass(frozen=True)
class AnimalRig:
    name: str
    fit_w: int
    fit_h: int
    neck_pivot: Tuple[float, float]       # normalized [0..1] inside fitted cutout
    head_poly: Tuple[Tuple[float, float], ...]
    bridge_radius: float                  # normalized radius of neck-bridge filler disk
    bridge_color_sample: Tuple[float, float]
    graze_deg_0: float                    # clockwise = nose down (since facing +X)
    graze_deg_1: float
    perk_deg: float                       # counter-clockwise = nose up
    leg_y: float                          # normalized y where legs split from torso
    leg_split_x: float                    # normalized x separating hind vs front legs
    front_pivot: Tuple[float, float]
    hind_pivot: Tuple[float, float]
    stride_deg: float
    shadow_rx: float
    graze_body_drop: float                # @2x px body drop while grazing


RIGS: Dict[str, AnimalRig] = {
    "goat": AnimalRig(
        name="goat",
        fit_w=32,
        fit_h=30,
        neck_pivot=(0.61, 0.45),
        head_poly=((0.52, 0.00), (1.00, 0.00), (1.00, 0.62), (0.68, 0.62), (0.52, 0.46)),
        bridge_radius=0.095,
        bridge_color_sample=(0.62, 0.44),
        graze_deg_0=26.0,
        graze_deg_1=32.0,
        perk_deg=-5.0,
        leg_y=0.63,
        leg_split_x=0.45,
        front_pivot=(0.56, 0.63),
        hind_pivot=(0.24, 0.61),
        stride_deg=14.0,
        shadow_rx=11.0,
        graze_body_drop=0.9,
    ),
    "sheep": AnimalRig(
        name="sheep",
        fit_w=34,
        fit_h=28,
        neck_pivot=(0.62, 0.38),
        head_poly=((0.56, 0.00), (1.00, 0.00), (1.00, 0.62), (0.66, 0.62), (0.56, 0.42)),
        bridge_radius=0.095,
        bridge_color_sample=(0.58, 0.38),
        graze_deg_0=24.0,
        graze_deg_1=30.0,
        perk_deg=-4.5,
        leg_y=0.69,
        leg_split_x=0.46,
        front_pivot=(0.60, 0.69),
        hind_pivot=(0.22, 0.69),
        stride_deg=12.0,
        shadow_rx=12.5,
        graze_body_drop=0.7,
    ),
    "pig": AnimalRig(
        name="pig",
        fit_w=34,
        fit_h=28,
        neck_pivot=(0.61, 0.46),
        head_poly=((0.58, 0.00), (1.00, 0.00), (1.00, 0.72), (0.66, 0.72), (0.58, 0.48)),
        bridge_radius=0.095,
        bridge_color_sample=(0.56, 0.44),
        graze_deg_0=20.0,
        graze_deg_1=26.0,
        perk_deg=-4.0,
        leg_y=0.71,
        leg_split_x=0.46,
        front_pivot=(0.58, 0.71),
        hind_pivot=(0.23, 0.71),
        stride_deg=13.0,
        shadow_rx=12.5,
        graze_body_drop=0.8,
    ),
    "goose": AnimalRig(
        name="goose",
        fit_w=26,
        fit_h=30,
        neck_pivot=(0.60, 0.52),
        head_poly=((0.52, 0.00), (1.00, 0.00), (1.00, 0.54), (0.72, 0.54), (0.54, 0.50)),
        bridge_radius=0.095,
        bridge_color_sample=(0.64, 0.54),
        graze_deg_0=36.0,
        graze_deg_1=44.0,
        perk_deg=-6.0,
        leg_y=0.73,
        leg_split_x=0.50,
        front_pivot=(0.60, 0.73),
        hind_pivot=(0.40, 0.73),
        stride_deg=15.0,
        shadow_rx=8.5,
        graze_body_drop=1.0,
    ),
}


def _load_fitted_cutout(rig: AnimalRig) -> Image.Image:
    raw = Image.open(LIVESTOCK_DIR / f"{rig.name}.webp").convert("RGBA")
    bb = raw.getbbox()
    if bb:
        raw = raw.crop(bb)
    tw, th = rig.fit_w * SS, rig.fit_h * SS
    sc = min(tw / max(1, raw.width), th / max(1, raw.height))
    nw = max(1, int(round(raw.width * sc)))
    nh = max(1, int(round(raw.height * sc)))
    return raw.resize((nw, nh), Image.Resampling.LANCZOS)


def _sample_color(im: Image.Image, nx: float, ny: float) -> Tuple[int, int, int, int]:
    arr = np.asarray(im)
    h, w = arr.shape[:2]
    cx = max(2, min(w - 3, int(round(nx * w))))
    cy = max(2, min(h - 3, int(round(ny * h))))
    patch = arr[cy - 2 : cy + 3, cx - 2 : cx + 3]
    vis = patch[..., 3] > 180
    if not vis.any():
        return (226, 214, 186, 255)
    rgb = np.median(patch[vis, :3], axis=0)
    return (int(rgb[0]), int(rgb[1]), int(rgb[2]), 255)


def _rotate_part_about(
    part: Image.Image,
    canvas_size: Tuple[int, int],
    paste_xy: Tuple[int, int],
    pivot_in_part: Tuple[float, float],
    angle_deg_cw: float,
) -> Image.Image:
    """Rotate `part` clockwise by `angle_deg_cw` about `pivot_in_part` onto a full canvas."""
    layer = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
    layer.alpha_composite(part, paste_xy)
    if abs(angle_deg_cw) < 0.05:
        return layer
    center = (paste_xy[0] + pivot_in_part[0], paste_xy[1] + pivot_in_part[1])
    # PIL rotates CCW for positive angle -> negate for clockwise nose-down rotation
    return layer.rotate(-angle_deg_cw, resample=Image.Resampling.BICUBIC, center=center, expand=False)


def _make_zone_masks(rig: AnimalRig, w: int, h: int) -> Tuple[Image.Image, Image.Image, Image.Image, Image.Image]:
    """Return soft-feathered (body_mask, head_mask, front_leg_mask, hind_leg_mask)."""
    head_m = Image.new("L", (w, h), 0)
    hd = ImageDraw.Draw(head_m)
    hd.polygon([(px * w, py * h) for px, py in rig.head_poly], fill=255)
    head_m_soft = head_m.filter(ImageFilter.GaussianBlur(radius=1.6 * SS))

    leg_y_px = int(round(rig.leg_y * h))
    split_x_px = int(round(rig.leg_split_x * w))

    front_m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(front_m).rectangle([split_x_px, leg_y_px, w, h], fill=255)
    front_m_soft = front_m.filter(ImageFilter.GaussianBlur(radius=0.9 * SS))

    hind_m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(hind_m).rectangle([0, leg_y_px, split_x_px, h], fill=255)
    hind_m_soft = hind_m.filter(ImageFilter.GaussianBlur(radius=0.9 * SS))

    # Body excludes head & legs (soft blend at joints)
    hm_arr = np.asarray(head_m_soft, dtype=np.float32)
    fm_arr = np.asarray(front_m_soft, dtype=np.float32)
    hnm_arr = np.asarray(hind_m_soft, dtype=np.float32)
    body_arr = np.clip(255.0 - np.maximum(hm_arr, np.maximum(fm_arr, hnm_arr)), 0.0, 255.0).astype(np.uint8)
    body_m_soft = Image.fromarray(body_arr, "L")
    return body_m_soft, head_m_soft, front_m_soft, hind_m_soft


def _apply_mask(im: Image.Image, mask_l: Image.Image) -> Image.Image:
    out = np.asarray(im).copy()
    m = np.asarray(mask_l, dtype=np.float32) / 255.0
    out[..., 3] = np.clip(out[..., 3].astype(np.float32) * m, 0.0, 255.0).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def _draw_shadow(canvas: Image.Image, rx_2x: float, dy_2x: float = 0.0, scale: float = 1.0) -> None:
    sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    cx = FRAME_W * 0.5 * SS
    cy = (FOOT_Y - 1.0 + dy_2x) * SS
    rx = rx_2x * scale * SS
    ry = 3.2 * scale * SS
    ImageDraw.Draw(sh).ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(22, 26, 14, 92))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=1.5 * SS))
    canvas.alpha_composite(sh)


def _render_pose(
    rig: AnimalRig,
    cut: Image.Image,
    masks: Tuple[Image.Image, Image.Image, Image.Image, Image.Image],
    bridge_col: Tuple[int, int, int, int],
    *,
    head_deg: float = 0.0,
    front_leg_deg: float = 0.0,
    hind_leg_deg: float = 0.0,
    body_dy: float = 0.0,
    body_squash_y: float = 1.0,
    shadow_scale: float = 1.0,
) -> Image.Image:
    cw, ch = FRAME_W * SS, FRAME_H * SS
    canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    _draw_shadow(canvas, rig.shadow_rx, scale=shadow_scale)

    pw, ph = cut.size
    px = int(round((cw - pw) * 0.5))
    py = int(round(FOOT_Y * SS - ph + body_dy * SS))

    body_m, head_m, front_m, hind_m = masks
    body_part = _apply_mask(cut, body_m)
    head_part = _apply_mask(cut, head_m)
    front_part = _apply_mask(cut, front_m)
    hind_part = _apply_mask(cut, hind_m)

    # Optional subtle vertical breathing scale on the body
    if abs(body_squash_y - 1.0) > 0.002:
        nh = max(1, int(round(ph * body_squash_y)))
        body_part = body_part.resize((pw, nh), Image.Resampling.BICUBIC)
        body_py = py + (ph - nh)
    else:
        body_py = py

    # 1. Legs behind body during rotation
    hind_l = _rotate_part_about(
        hind_part,
        (cw, ch),
        (px, py),
        (rig.hind_pivot[0] * pw, rig.hind_pivot[1] * ph),
        hind_leg_deg,
    )
    front_l = _rotate_part_about(
        front_part,
        (cw, ch),
        (px, py),
        (rig.front_pivot[0] * pw, rig.front_pivot[1] * ph),
        front_leg_deg,
    )
    canvas.alpha_composite(hind_l)
    canvas.alpha_composite(front_l)

    # 2. Small feathered neck-bridge ellipse BEHIND body & head so grazing pivots seamlessly
    if abs(head_deg) > 10.0:
        br = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        bx = px + rig.neck_pivot[0] * pw
        by = body_py + rig.neck_pivot[1] * ph
        rad = rig.bridge_radius * max(pw, ph)
        ImageDraw.Draw(br).ellipse([bx - rad, by - rad * 0.9, bx + rad * 0.9, by + rad], fill=bridge_col)
        br = br.filter(ImageFilter.GaussianBlur(radius=0.7 * SS))
        canvas.alpha_composite(br)

    # 3. Core torso
    canvas.alpha_composite(body_part, (px, body_py))

    # 4. Head/neck pivoted smoothly about anatomical neck socket (tucked slightly in when grazing)
    head_dx = int(round(-0.7 * SS)) if head_deg > 12.0 else 0
    head_dy = int(round(0.9 * SS)) if head_deg > 12.0 else 0
    head_l = _rotate_part_about(
        head_part,
        (cw, ch),
        (px + head_dx, body_py + head_dy),
        (rig.neck_pivot[0] * pw, rig.neck_pivot[1] * ph),
        head_deg,
    )
    canvas.alpha_composite(head_l)

    return canvas.resize((FRAME_W, FRAME_H), Image.Resampling.LANCZOS)


def build_ranch_animal_frames() -> Dict[str, Image.Image]:
    """Build all 24 articulated @2x farm-animal frames for `buildings_common_atlas`."""
    frames: Dict[str, Image.Image] = {}
    for name, rig in RIGS.items():
        cut = _load_fitted_cutout(rig)
        masks = _make_zone_masks(rig, cut.width, cut.height)
        bridge_col = _sample_color(cut, rig.bridge_color_sample[0], rig.bridge_color_sample[1])

        frames[f"ranch_{name}_idle_0"] = _render_pose(rig, cut, masks, bridge_col)
        frames[f"ranch_{name}_idle_1"] = _render_pose(
            rig,
            cut,
            masks,
            bridge_col,
            head_deg=rig.perk_deg,
            body_squash_y=1.03,
            body_dy=-0.35,
            shadow_scale=0.98,
        )
        frames[f"ranch_{name}_graze_0"] = _render_pose(
            rig,
            cut,
            masks,
            bridge_col,
            head_deg=rig.graze_deg_0,
            body_dy=rig.graze_body_drop,
            body_squash_y=0.97,
            shadow_scale=1.04,
        )
        frames[f"ranch_{name}_graze_1"] = _render_pose(
            rig,
            cut,
            masks,
            bridge_col,
            head_deg=rig.graze_deg_1,
            body_dy=rig.graze_body_drop + 0.4,
            body_squash_y=0.955,
            shadow_scale=1.06,
        )
        frames[f"ranch_{name}_walk_0"] = _render_pose(
            rig,
            cut,
            masks,
            bridge_col,
            head_deg=4.0,
            front_leg_deg=-rig.stride_deg,
            hind_leg_deg=rig.stride_deg,
            body_dy=-0.85,
            shadow_scale=0.94,
        )
        frames[f"ranch_{name}_walk_1"] = _render_pose(
            rig,
            cut,
            masks,
            bridge_col,
            head_deg=1.5,
            front_leg_deg=rig.stride_deg,
            hind_leg_deg=-rig.stride_deg,
            body_dy=0.25,
            body_squash_y=0.985,
            shadow_scale=1.02,
        )
    return frames


if __name__ == "__main__":
    out = build_ranch_animal_frames()
    print(f"Built {len(out)} articulated ranch livestock frames:")
    for k, im in sorted(out.items()):
        print(f"  - {k}: {im.size[0]}x{im.size[1]} {im.mode}")
