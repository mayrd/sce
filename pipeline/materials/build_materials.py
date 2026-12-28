#!/usr/bin/env python3
"""
Studio Asset Pipeline v4 — Seamless Painterly PBR Material Builder

Processes raw painterly swatches in `art_src/materials/_raw/{name}.{jpg,png,webp}`
into 100% seamless 512x512 PBR material sets under `art_src/materials/{name}/`:
  - albedo.png     (sRGB, flattened macro illumination + cosine-wrapped seamless edges)
  - normal.png     (tangent-space OpenGL normal map via periodic Sobel height gradient)
  - roughness.png  (grayscale roughness map calibrated per material type)

No external API keys are required when running locally or in CI.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path
from typing import Tuple

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT / "art_src" / "materials" / "_raw"
OUT_DIR = ROOT / "art_src" / "materials"
SIZE = 512


@dataclass(frozen=True)
class MaterialProfile:
    name: str
    normal_strength: float
    roughness_base: float
    roughness_var: float
    flatten_illum: float
    flatten_sigma: float
    blend_frac: float
    desaturate: float = 0.0
    brightness_bias: float = 1.0
    contrast: float = 1.0


PROFILES: Tuple[MaterialProfile, ...] = (
    MaterialProfile("roman_terracotta_roof", 2.8, 0.78, 0.14, 0.55, 42.0, 0.12, 0.0, 1.03, 1.04),
    MaterialProfile("roman_plaster_warm", 1.2, 0.86, 0.08, 0.65, 52.0, 0.14, 0.0, 1.02, 0.96),
    MaterialProfile("roman_stone_ashlar", 2.6, 0.82, 0.12, 0.60, 48.0, 0.12, 0.0, 1.02, 1.02),
    MaterialProfile("roman_cobble_yard", 2.9, 0.84, 0.14, 0.58, 44.0, 0.12, 0.0, 1.00, 1.02),
    MaterialProfile("timber_dark_oak", 2.2, 0.78, 0.12, 0.55, 42.0, 0.12, 0.0, 1.04, 1.03),
    MaterialProfile("timber_planks_warm", 2.1, 0.76, 0.12, 0.55, 42.0, 0.12, 0.0, 1.02, 1.02),
    MaterialProfile("thatch_golden", 2.5, 0.90, 0.10, 0.55, 44.0, 0.12, 0.0, 1.02, 1.02),
    MaterialProfile("iron_forged", 1.6, 0.38, 0.18, 0.50, 46.0, 0.14, 0.1, 1.06, 1.06),
    MaterialProfile("cloth_canvas_sail", 1.1, 0.88, 0.06, 0.65, 50.0, 0.14, 0.0, 1.03, 0.98),
    MaterialProfile("cloth_player_tunic", 0.9, 0.88, 0.06, 0.72, 48.0, 0.14, 1.0, 1.06, 0.78),
)


def find_raw_swatch(name: str) -> Path | None:
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        cand = RAW_DIR / f"{name}{ext}"
        if cand.exists():
            return cand
    return None


def make_seamless_rgb(
    arr: np.ndarray,
    blend_frac: float,
    flatten_illum: float,
    flatten_sigma: float,
) -> np.ndarray:
    """Flatten macro lighting blotches and apply periodic cosine edge crossfade."""
    h, w, _ = arr.shape
    out = arr.astype(np.float32)

    if flatten_illum > 0.0:
        low = ndimage.gaussian_filter(out, sigma=(flatten_sigma, flatten_sigma, 0.0), mode="wrap")
        mean = out.mean(axis=(0, 1), keepdims=True)
        out = np.clip(out - flatten_illum * (low - mean), 0.0, 255.0)

    # Periodic border crossfade
    m = max(12, int(round(w * blend_frac)))
    ext_img = Image.fromarray(out.astype(np.uint8), "RGB").resize((w + m, h + m), Image.Resampling.LANCZOS)
    ext = np.asarray(ext_img, dtype=np.float32)

    tx = np.linspace(0.0, 1.0, m, endpoint=False, dtype=np.float32)
    wx = (0.5 - 0.5 * np.cos(np.pi * tx))[None, :, None]
    out_x = ext[:, :w, :].copy()
    out_x[:, :m, :] = (1.0 - wx) * ext[:, w : w + m, :] + wx * ext[:, :m, :]

    ty = np.linspace(0.0, 1.0, m, endpoint=False, dtype=np.float32)
    wy = (0.5 - 0.5 * np.cos(np.pi * ty))[:, None, None]
    final = out_x[:h, :, :].copy()
    final[:m, :, :] = (1.0 - wy) * out_x[h : h + m, :, :] + wy * out_x[:m, :, :]
    return np.clip(final, 0.0, 255.0)


def build_normal_map(luma: np.ndarray, strength: float) -> np.ndarray:
    """Compute OpenGL tangent-space normal map from periodic heightfield."""
    h = ndimage.gaussian_filter(luma / 255.0, sigma=0.75, mode="wrap")
    dx = ndimage.sobel(h, axis=1, mode="wrap") * (strength / 4.0)
    dy = ndimage.sobel(h, axis=0, mode="wrap") * (strength / 4.0)
    nx = -dx
    ny = dy  # OpenGL +Y up
    nz = np.ones_like(h)
    inv_len = 1.0 / np.maximum(1e-6, np.sqrt(nx * nx + ny * ny + nz * nz))
    rgb = np.stack([
        (nx * inv_len * 0.5 + 0.5) * 255.0,
        (ny * inv_len * 0.5 + 0.5) * 255.0,
        (nz * inv_len * 0.5 + 0.5) * 255.0,
    ], axis=-1)
    return np.clip(rgb, 0.0, 255.0).astype(np.uint8)


def build_roughness_map(luma: np.ndarray, base: float, var: float) -> np.ndarray:
    """Crevices rougher, raised edges slightly smoother."""
    norm = (luma - luma.mean()) / max(1e-4, luma.std())
    rough = base - np.clip(norm * 0.35, -1.0, 1.0) * var
    return np.clip(rough * 255.0, 20.0, 250.0).astype(np.uint8)


def apply_tone(rgb: np.ndarray, profile: MaterialProfile) -> np.ndarray:
    out = rgb.astype(np.float32)
    if profile.desaturate > 0.0:
        lum = (0.299 * out[..., 0] + 0.587 * out[..., 1] + 0.114 * out[..., 2])[..., None]
        out = out * (1.0 - profile.desaturate) + lum * profile.desaturate
    mean = out.mean(axis=(0, 1), keepdims=True)
    out = (out - mean) * profile.contrast + mean
    out = out * profile.brightness_bias
    return np.clip(out, 0.0, 255.0)


def process_material(profile: MaterialProfile) -> bool:
    raw_path = find_raw_swatch(profile.name)
    if raw_path is None:
        print(f"  [skip] Missing raw swatch for {profile.name} in {RAW_DIR}")
        return False

    img = Image.open(raw_path).convert("RGB").resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    arr = np.asarray(img, dtype=np.float32)
    seamless = make_seamless_rgb(
        arr,
        blend_frac=profile.blend_frac,
        flatten_illum=profile.flatten_illum,
        flatten_sigma=profile.flatten_sigma,
    )
    toned = apply_tone(seamless, profile)

    # Keep player tunic bright & neutral so runtime tint multiplier stays vivid
    if profile.name == "cloth_player_tunic":
        lum = toned[..., 0]
        lum_norm = np.clip((lum - lum.min()) / max(1.0, lum.max() - lum.min()), 0.0, 1.0)
        # Map cloth micro-weave softly into [205..252] so 10 player colors stay crisp
        v = 205.0 + lum_norm * 47.0
        toned = np.stack([v, v, v], axis=-1)

    luma = 0.299 * toned[..., 0] + 0.587 * toned[..., 1] + 0.114 * toned[..., 2]
    normal = build_normal_map(luma, profile.normal_strength)
    roughness = build_roughness_map(luma, profile.roughness_base, profile.roughness_var)

    mat_dir = OUT_DIR / profile.name
    mat_dir.mkdir(parents=True, exist_ok=True)
    Image.fromarray(toned.astype(np.uint8), "RGB").save(mat_dir / "albedo.png", optimize=True)
    Image.fromarray(normal, "RGB").save(mat_dir / "normal.png", optimize=True)
    Image.fromarray(roughness, "L").save(mat_dir / "roughness.png", optimize=True)

    # Check edge seam continuity metric
    edge_h = float(np.abs(toned[:, 0, :] - toned[:, -1, :]).mean())
    edge_v = float(np.abs(toned[0, :, :] - toned[-1, :, :]).mean())
    print(f"  [ok] {profile.name}: {SIZE}x{SIZE} PBR set (seam delta h={edge_h:.1f}, v={edge_v:.1f})")
    return True


def build_all(only: list[str] | None = None) -> int:
    count = 0
    for prof in PROFILES:
        if only and prof.name not in only:
            continue
        if process_material(prof):
            count += 1
    print(f"Built {count} painterly PBR material set(s) under {OUT_DIR}")
    return count


def main() -> None:
    parser = argparse.ArgumentParser(description="Build seamless painterly PBR materials")
    parser.add_argument("materials", nargs="*", help="Optional material names to rebuild")
    args = parser.parse_args()
    build_all(args.materials or None)


if __name__ == "__main__":
    main()
