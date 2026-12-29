#!/usr/bin/env python3
"""
Studio Asset Pipeline v4 — Painterly Post-Process & Trim

Transforms raw supersampled Cycles multi-pass renders (`beauty`, `mask`,
`depth`, `normal`) into crisp Settlers-IV `@3x` painterly sprites:
  1. 2-pass depth+normal-guided bilateral denoise removes Cycles grain while
     keeping roof tile lines, eyes, and helmet edges razor sharp.
  2. Warm-sepia micro-contours (`#2C1D13`) drawn from depth/normal creases and
     alpha silhouette edges.
  3. Subtle warm gouache color lift + Lanczos downsample to exact `@3x` target.
  4. Pixel-aligned grayscale `_tunic` sprite generated from `PlayerMask` AOV x
     shaded luminance (zero fringe, zero bleed outside base alpha).
  5. Separates ground shadow-catcher pixels cleanly and softens them warm umber.
  6. Trims transparent outer padding while recording `sourceSize` and
     `spriteSourceSize` for exact PixiJS anchor preservation.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Tuple

import numpy as np
from PIL import Image, ImageEnhance
from scipy import ndimage


def _guided_bilateral_denoise(
    rgb: np.ndarray,
    alpha: np.ndarray,
    depth: np.ndarray | None,
    normal: np.ndarray | None,
    passes: int = 2,
    denoise_mask: np.ndarray | None = None,
    color_sigma: float = 18.0,
) -> np.ndarray:
    """Fast vectorized depth+normal-guided bilateral filter over solid & yard pixels."""
    out = rgb.copy()
    solid = denoise_mask if denoise_mask is not None else (alpha > 0.35)
    if not solid.any():
        return out

    h, w, _ = rgb.shape
    d_norm = (depth / 255.0) if depth is not None else None
    n_norm = (normal / 255.0) if normal is not None else None

    for _ in range(passes):
        acc = np.zeros_like(out)
        wsum = np.zeros((h, w, 1), dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                sp_w = 1.0 if (dx == 0 and dy == 0) else (0.72 if abs(dx) + abs(dy) == 1 else 0.48)
                shifted_rgb = np.roll(np.roll(out, dy, axis=0), dx, axis=1)
                shifted_a = np.roll(np.roll(solid, dy, axis=0), dx, axis=1)

                cdist = np.abs(shifted_rgb - out).mean(axis=-1)
                w_col = np.exp(-(cdist * cdist) / (2.0 * color_sigma * color_sigma))
                wt = (sp_w * w_col) * shifted_a.astype(np.float32)

                if d_norm is not None:
                    sd = np.roll(np.roll(d_norm, dy, axis=0), dx, axis=1)
                    dd = np.abs(sd - d_norm)
                    wt *= np.exp(-(dd * dd) / (2.0 * 0.035 * 0.035))
                if n_norm is not None:
                    sn = np.roll(np.roll(n_norm, dy, axis=0), dx, axis=1)
                    nd = np.abs(sn - n_norm).mean(axis=-1)
                    wt *= np.exp(-(nd * nd) / (2.0 * 0.14 * 0.14))

                wt3 = wt[..., None]
                acc += shifted_rgb * wt3
                wsum += wt3

        filtered = np.where(wsum > 1e-4, acc / np.maximum(wsum, 1e-4), out)
        out = np.where(solid[..., None], filtered, out)

    return np.clip(out, 0.0, 255.0)


def _compute_contours(
    alpha: np.ndarray,
    depth: np.ndarray | None,
    normal: np.ndarray | None,
    is_mechanism: bool = False,
    is_unit: bool = False,
) -> Tuple[np.ndarray, np.ndarray]:
    """Return (silhouette_edge, crease_edge) in [0..1]."""
    solid = (alpha > 0.65).astype(np.float32)
    dil = ndimage.maximum_filter(solid, size=3)
    ero = ndimage.minimum_filter(solid, size=3)
    sil_edge = np.clip((dil - ero) * (alpha > 0.25).astype(np.float32), 0.0, 1.0)
    sil_edge = ndimage.gaussian_filter(sil_edge, sigma=0.45)

    if is_mechanism or depth is None or normal is None:
        return sil_edge, np.zeros_like(sil_edge)

    interior = ndimage.binary_erosion(solid > 0.5, iterations=2).astype(np.float32)
    d_grad = np.hypot(ndimage.sobel(depth, axis=1), ndimage.sobel(depth, axis=0)) / 255.0
    n_gx = np.abs(ndimage.sobel(normal, axis=1)).mean(axis=-1) / 255.0
    n_gy = np.abs(ndimage.sobel(normal, axis=0)).mean(axis=-1) / 255.0
    n_grad = np.hypot(n_gx, n_gy)

    if is_unit:
        crease = np.clip((d_grad - 0.16) * 3.0 + (n_grad - 0.56) * 1.15, 0.0, 1.0) * interior
        crease = ndimage.gaussian_filter(crease, sigma=0.52)
    else:
        crease = np.clip((d_grad - 0.13) * 3.8 + (n_grad - 0.50) * 1.35, 0.0, 1.0) * interior
        crease = ndimage.gaussian_filter(crease, sigma=0.38)
    return sil_edge, crease


def _trim_rgba(img: Image.Image, pad: int = 2) -> Tuple[Image.Image, Dict[str, int], bool]:
    arr = np.asarray(img)
    alpha = arr[..., 3]
    ys, xs = np.nonzero(alpha > 4)
    sw, sh = img.size
    if len(xs) == 0:
        empty = Image.new("RGBA", (4, 4), (0, 0, 0, 0))
        return empty, {"x": 0, "y": 0, "w": 4, "h": 4}, True

    x0 = max(0, int(xs.min()) - pad)
    y0 = max(0, int(ys.min()) - pad)
    x1 = min(sw, int(xs.max()) + 1 + pad)
    y1 = min(sh, int(ys.max()) + 1 + pad)
    cropped = img.crop((x0, y0, x1, y1))
    trimmed = not (x0 == 0 and y0 == 0 and x1 == sw and y1 == sh)
    return cropped, {"x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0}, trimmed


def process_rendered_frame(
    raw_dir: Path,
    frame_key: str,
    target_w: int,
    target_h: int,
    ren_cfg: Dict[str, Any],
    is_unit: bool = False,
    is_mechanism: bool = False,
    shadow_only: bool = False,
) -> Dict[str, Any]:
    """
    Post-process one multi-pass rendered frame into trimmed `@3x` base RGBA
    (and optional pixel-aligned `_tunic` RGBA for units).
    """
    beauty_path = raw_dir / f"{frame_key}_beauty.png"
    mask_path = raw_dir / f"{frame_key}_mask.png"
    depth_path = raw_dir / f"{frame_key}_depth.png"
    normal_path = raw_dir / f"{frame_key}_normal.png"
    ground_path = raw_dir / f"{frame_key}_ground.png"

    b_img = Image.open(beauty_path).convert("RGBA")
    b_arr = np.asarray(b_img, dtype=np.float32)
    rgb = b_arr[..., :3]
    alpha = b_arr[..., 3] / 255.0

    if shadow_only:
        sh_img = b_img.resize((target_w, target_h), Image.Resampling.LANCZOS)
        sa = np.asarray(sh_img, dtype=np.float32)
        sa[..., 0] = 28.0
        sa[..., 1] = 20.0
        sa[..., 2] = 14.0
        sa[..., 3] = np.clip(ndimage.gaussian_filter(sa[..., 3], sigma=1.15) * 0.88, 0.0, 210.0)
        final_sh = Image.fromarray(sa.astype(np.uint8), "RGBA")
        crop_sh, rect_sh, trimmed_sh = _trim_rgba(final_sh, pad=2)
        return {
            "image": crop_sh,
            "tunic": None,
            "sourceSize": {"w": target_w, "h": target_h},
            "spriteSourceSize": rect_sh,
            "trimmed": trimmed_sh,
        }

    depth_arr = np.asarray(Image.open(depth_path).convert("L"), dtype=np.float32) if depth_path.exists() else None
    norm_arr = np.asarray(Image.open(normal_path).convert("RGB"), dtype=np.float32) if normal_path.exists() else None
    if not is_unit and not is_mechanism and ground_path.exists():
        ground_arr = np.asarray(Image.open(ground_path).convert("L"), dtype=np.float32) / 255.0
    else:
        ground_arr = np.zeros_like(alpha)

    has_ground = bool(ground_arr.max() > 0.02)
    # Defense-in-depth: pure black shadow-catcher pixels behind transparent yard rim are never yard rgb
    eff_ground = np.where(rgb.max(axis=-1) < 8.0, 0.0, ground_arr) if has_ground else np.zeros_like(alpha)
    arch_alpha = np.where(eff_ground > 0.35, 0.0, alpha) if has_ground else alpha

    # Clean separated shadow-catcher halo outside a 2px-dilated solid architectural/unit body
    arch_core = ndimage.binary_dilation(arch_alpha >= 0.90, iterations=2)
    if has_ground:
        shadow_contrib = np.where(~arch_core, np.maximum(0.0, alpha - eff_ground), 0.0)
    else:
        shadow_contrib = np.where((~arch_core) & (alpha < 0.88), alpha, 0.0)
    sh_alpha_raw = np.where(shadow_contrib >= 0.06, shadow_contrib, 0.0)
    sh_alpha_smooth = ndimage.gaussian_filter(sh_alpha_raw, sigma=3.0) * 0.42
    # Smoothly feather ground shadow to 0 near frame borders so zero hard square edges ever appear
    sh_h, sh_w = sh_alpha_smooth.shape
    margin_x = max(12.0, sh_w * 0.085)
    margin_y = max(12.0, sh_h * 0.085)
    xs_idx = np.arange(sh_w, dtype=np.float32)
    ys_idx = np.arange(sh_h, dtype=np.float32)
    fx = np.clip(np.minimum(xs_idx, (sh_w - 1) - xs_idx) / margin_x, 0.0, 1.0)
    fy = np.clip(np.minimum(ys_idx, (sh_h - 1) - ys_idx) / margin_y, 0.0, 1.0)
    edge_fade = (fy[:, None] * fx[None, :])
    edge_fade = edge_fade * edge_fade * (3.0 - 2.0 * edge_fade)
    sh_alpha_smooth *= edge_fade
    sh_alpha_smooth = np.where(sh_alpha_smooth < 0.025, 0.0, sh_alpha_smooth)

    # Depth+normal-guided bilateral denoise: 1 tight pass on units preserves woven fabric, scales & leather grain
    denoise_mask = (alpha > 0.35) | ((alpha > 0.06) & (eff_ground > 0.02))
    rgb = _guided_bilateral_denoise(
        rgb,
        alpha,
        depth_arr,
        norm_arr,
        passes=(1 if is_unit else 2),
        denoise_mask=denoise_mask,
        color_sigma=(12.0 if is_unit else 18.0),
    )

    # Warm-sepia painterly contours on architectural body only (suppress ink ring on ground skirt)
    is_pure_shadow = (~arch_core) & (alpha < 0.88)
    body_alpha = np.where(is_pure_shadow, 0.0, alpha)

    sil_edge, crease_edge = _compute_contours(
        arch_alpha if has_ground else body_alpha,
        depth_arr,
        norm_arr,
        is_mechanism=is_mechanism,
        is_unit=is_unit,
    )
    if has_ground:
        ground_suppress = ndimage.gaussian_filter(np.clip(eff_ground * 2.4, 0.0, 1.0), sigma=2.2)
        arch_ink_keep = np.clip(1.0 - ground_suppress * 1.35, 0.0, 1.0)
        sil_edge *= arch_ink_keep
        crease_edge *= arch_ink_keep

    ink_col = np.array(ren_cfg.get("contourColor", [44, 29, 19]), dtype=np.float32)
    sil_a = float(ren_cfg.get("silhouetteInkAlpha", 0.56)) * (0.88 if is_unit else 0.72)
    cr_a = float(ren_cfg.get("creaseInkAlpha", 0.24)) * (0.84 if is_unit else 0.85)
    ink_w = np.clip(sil_edge * sil_a + crease_edge * cr_a, 0.0, 0.85)[..., None]
    rgb = rgb * (1.0 - ink_w) + ink_col * ink_w

    # Recombine with Porter-Duff source-over: solid arch / feathered yard over soft warm-umber shadow
    sh_col = np.array([28.0, 20.0, 14.0], dtype=np.float32)
    if has_ground:
        yard_a = np.where(arch_core, 0.0, np.minimum(alpha, ndimage.gaussian_filter(eff_ground, sigma=0.7)))
        yard_a = np.where(yard_a < 0.02, 0.0, yard_a)
        out_a = np.where(arch_core, alpha, yard_a + sh_alpha_smooth * (1.0 - yard_a))
        yard_rgb_mix = np.where(arch_core, 1.0, np.clip(yard_a / np.maximum(out_a, 1e-4), 0.0, 1.0))
        out_rgb = sh_col * (1.0 - yard_rgb_mix[..., None]) + rgb * yard_rgb_mix[..., None]
    else:
        out_rgb = np.where(is_pure_shadow[..., None], sh_col, rgb)
        out_a = np.where(is_pure_shadow, sh_alpha_smooth, body_alpha)

    out_rgba = np.dstack([np.clip(out_rgb, 0.0, 255.0), np.clip(out_a * 255.0, 0.0, 255.0)]).astype(np.uint8)
    full_img = Image.fromarray(out_rgba, "RGBA").resize((target_w, target_h), Image.Resampling.LANCZOS)

    # Subtle warm gouache saturation/contrast polish on RGB only (gentle golden harmony for units)
    r_ch, g_ch, b_ch, a_ch = full_img.split()
    rgb_only = Image.merge("RGB", (r_ch, g_ch, b_ch))
    if is_unit:
        u_rgb = np.asarray(rgb_only, dtype=np.float32)
        u_rgb[..., 0] *= 1.035
        u_rgb[..., 1] *= 1.005
        u_rgb[..., 2] *= 0.945
        rgb_only = Image.fromarray(np.clip(u_rgb, 0.0, 255.0).astype(np.uint8), "RGB")
        rgb_only = ImageEnhance.Color(rgb_only).enhance(1.13)
        rgb_only = ImageEnhance.Contrast(rgb_only).enhance(1.07)
    else:
        rgb_only = ImageEnhance.Color(rgb_only).enhance(float(ren_cfg.get("warmSaturation", 1.07)))
        rgb_only = ImageEnhance.Contrast(rgb_only).enhance(float(ren_cfg.get("warmContrast", 1.04)))
    rr, gg, bb = rgb_only.split()
    full_img = Image.merge("RGBA", (rr, gg, bb, a_ch))

    # Build crisp pixel-aligned `_tunic` sprite from PlayerMask AOV x shaded cloth luminance
    full_tunic: Image.Image | None = None
    if is_unit and mask_path.exists():
        m_img = Image.open(mask_path).convert("L").resize((target_w, target_h), Image.Resampling.LANCZOS)
        m_arr = np.asarray(m_img, dtype=np.float32) / 255.0
        fa = np.asarray(full_img, dtype=np.float32)
        base_a = fa[..., 3] / 255.0
        t_mask = np.clip(m_arr, 0.0, 1.0) * (base_a > 0.35).astype(np.float32)
        lum = (0.299 * fa[..., 0] + 0.587 * fa[..., 1] + 0.114 * fa[..., 2]) / 255.0
        shade = np.clip(np.power(np.clip(lum, 0.0, 1.0), 1.06) * 1.04, 0.22, 0.98) * 255.0
        t_alpha = np.clip(base_a * t_mask * 255.0, 0.0, 255.0)
        full_tunic = Image.fromarray(np.dstack([shade, shade, shade, t_alpha]).astype(np.uint8), "RGBA")

    crop_base, rect, trimmed = _trim_rgba(full_img, pad=2)
    crop_tunic: Image.Image | None = None
    if full_tunic is not None:
        crop_tunic = full_tunic.crop((rect["x"], rect["y"], rect["x"] + rect["w"], rect["y"] + rect["h"]))

    return {
        "image": crop_base,
        "tunic": crop_tunic,
        "sourceSize": {"w": target_w, "h": target_h},
        "spriteSourceSize": rect,
        "trimmed": trimmed,
    }
