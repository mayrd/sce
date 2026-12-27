#!/usr/bin/env python3
"""
S4WN v3 — Base Building Sprite Cleaner (Smoke Removal & Banked Idle Hearths)

Cleans frozen painted chimney smoke plumes above chimney rims and softly banks
roaring painted hearth flames inside oven/forge apertures so Idle buildings read
calmly at rest and Production animations come unmistakably alive.

Always reads from an untouched raw backup directory so repeated runs are idempotent.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Dict, Any

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
SPEC_JSON = ROOT / "scripts" / "iso_sprites" / "building_anim_specs.json"
OUT_BUILDINGS = ROOT / "art_src" / "painted" / "buildings"

GRAND_BUILDINGS = {"castle", "fortress"}
MEDIUM_BUILDINGS = {
    "sawmill", "farm", "mill", "bakery", "butcher", "ranch", "brewery",
    "smelter", "toolsmith", "weaponsmith", "residence_m", "storage",
    "tower", "barracks", "vineyard", "winery", "agave",
}


def frame_size_for_key(key: str) -> tuple[int, int]:
    parts = key.split("_", 1)
    bkey = parts[1] if len(parts) > 1 else key
    if bkey in GRAND_BUILDINGS:
        return 296, 276
    if bkey in MEDIUM_BUILDINGS:
        return 240, 228
    return 212, 202


def compute_fit_transform(raw_im: Image.Image, fw: int, fh: int, anchor_y: float = 0.78) -> tuple[float, float, float, int, int]:
    """Mirror `fit_building_to_frame` mapping from raw image pixels -> atlas frame @2x coords."""
    arr = np.asarray(raw_im)
    ys, xs = np.where(arr[..., 3] > 24)
    if len(ys) == 0:
        return 1.0, 0.0, 0.0, 0, 0
    x0, y0, x1, y1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
    cw, ch = x1 - x0, y1 - y0
    scale = min((fw - 8) / cw, (fh - 10) / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    px = (fw - nw) // 2
    py = max(2, int(round(fh * 0.96)) - nh)
    return scale, float(x0), float(y0), px, py


def erase_frozen_smoke_in_raw(raw_im: Image.Image, fw: int, fh: int, chimneys: list[dict[str, Any]]) -> tuple[Image.Image, int]:
    """Erase exterior frozen smoke plumes rising above calibrated chimney rims without piercing roofs."""
    arr = np.asarray(raw_im).copy()
    rh, rw = arr.shape[:2]
    scale, x0, y0, px, py = compute_fit_transform(raw_im, fw, fh)
    if scale <= 0:
        return raw_im, 0

    r = arr[..., 0].astype(np.float32)
    g = arr[..., 1].astype(np.float32)
    b = arr[..., 2].astype(np.float32)
    a = arr[..., 3].astype(np.float32)
    lum = (r + g + b) / 3.0
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)

    # Neutral-to-lightly-warm smoke pixels (includes pink-gray soot plumes on Ottomans/Egyptians)
    is_smoke_like = (a > 6) & (lum >= 88.0) & (sat <= 52.0) & ((r - b) < 42.0)
    # Strongly saturated warm roof tiles, thatch, wood, and painted stone are NEVER smoke
    is_roof_or_stone = (a > 215) & (((r - b) >= 42.0) | (lum < 85.0))
    # Transparent sky pixels
    is_sky = a <= 6

    erased_mask = np.zeros((rh, rw), dtype=bool)
    for ch in chimneys:
        cx_f = fw * 0.5 + ch["x"] * 2.0
        cy_f = fh * 0.78 + ch["y"] * 2.0
        cx = (cx_f - px) / scale + x0
        cy = (cy_f - py) / scale + y0

        # Search all the way to the top of the sprite so no floating tip is ever orphaned!
        rx0 = max(0, int(cx - 26.0 / scale))
        rx1 = min(rw, int(cx + 42.0 / scale))
        ry0 = 0
        ry1 = min(rh, int(cy + 1.0 / scale))
        if ry1 <= ry0 or rx1 <= rx0:
            continue

        # Identify ONLY pixels in this column/box that are bordered by transparent sky (exterior plumes!)
        sub_a = a[ry0:ry1, rx0:rx1]
        sub_smoke = is_smoke_like[ry0:ry1, rx0:rx1]
        sub_roof = is_roof_or_stone[ry0:ry1, rx0:rx1]
        sub_sky = is_sky[ry0:ry1, rx0:rx1]

        # Build exterior sky region from top/left/right border of the sub-box
        # (never enters closed interior roof holes!)
        border_sky = np.zeros_like(sub_sky)
        border_sky[0, :] = True
        border_sky[:, 0] = True
        border_sky[:, -1] = True
        ext_sky = ndimage.binary_propagation(border_sky & (sub_sky | sub_smoke), mask=(sub_sky | sub_smoke))

        # Only erase smoke pixels that are NOT strongly roof/stone AND belong to an exterior plume
        # reaching above the chimney rim (exclude touching pixels below cy - 3 unless right above chimney mouth)
        yy_sub, xx_sub = np.mgrid[ry0:ry1, rx0:rx1]
        above_rim = yy_sub < (cy - 1.5 / scale)
        near_mouth = (np.abs(xx_sub - cx) <= 13.0 / scale) & (yy_sub >= cy - 18.0 / scale)
        cand = sub_smoke & ext_sky & (~sub_roof) & above_rim

        # Protect actual masonry chimney tops & dragon finials (opaque, dark-ink-outlined, near rim)
        # Only seed plumes that have significant vertical extent or touch transparent sky on both sides!
        lab, nlab = ndimage.label(cand)
        if nlab == 0:
            continue
        for ci in range(1, nlab + 1):
            comp = (lab == ci)
            # Check if this component touches the upper-mouth zone or floats detached above the chimney
            touches_mouth = (comp & near_mouth).any()
            cy_c = float(yy_sub[comp].mean())
            # Check if component is separated from solid roof by sky (detached smoke puff!)
            dil = ndimage.binary_dilation(comp, iterations=1) & (~comp)
            non_sky_border = dil & (sub_a > 200) & (~sub_smoke)
            border_frac = float(non_sky_border.sum()) / max(1.0, float(dil.sum()))

            # Erase if connected to mouth plume (low solid border fraction) OR cleanly floating above rim
            if (touches_mouth and border_frac < 0.24) or (cy_c < cy - 14.0 / scale and border_frac < 0.16):
                erased_mask[ry0:ry1, rx0:rx1] |= comp

    # Softly remove faint 1px neutral alpha fringe attached to erased plumes
    if erased_mask.any():
        fringe = ndimage.binary_dilation(erased_mask, iterations=1) & (~erased_mask) & (a < 180) & is_smoke_like
        full_mask = erased_mask | fringe
        arr[full_mask, 3] = 0
        return Image.fromarray(arr, "RGBA"), int(full_mask.sum())
    return raw_im, 0


def bank_idle_hearth_flames(im: Image.Image, fw: int, fh: int, fires: list[dict[str, Any]]) -> tuple[Image.Image, int]:
    """Gently darken bright roaring yellow-orange oven/furnace/forge flames into banked idle coals."""
    arr = np.asarray(im).astype(np.float32).copy()
    rh, rw = arr.shape[:2]
    scale, x0, y0, px, py = compute_fit_transform(im, fw, fh)
    if scale <= 0:
        return im, 0

    changed = 0
    yy, xx = np.mgrid[0:rh, 0:rw]
    for f in fires:
        if f["kind"] not in ("oven", "forge", "furnace"):
            continue
        fx_f = fw * 0.5 + f["x"] * 2.0
        fy_f = fh * 0.78 + f["y"] * 2.0
        fx = (fx_f - px) / scale + x0
        fy = (fy_f - py) / scale + y0
        rad = (11.5 * f.get("scale", 0.7)) / scale

        dist = np.hypot(xx - fx, (yy - fy) * 0.92)
        in_rad = dist <= rad
        if not in_rad.any():
            continue

        r = arr[..., 0]
        g = arr[..., 1]
        b = arr[..., 2]
        a = arr[..., 3]
        # Bright fiery core pixels inside the firebox arch only (high red, medium-high green, low blue)
        is_flame = (a > 120) & (r > 185) & (g > 90) & ((r - b) > 75) & in_rad
        if not is_flame.any():
            continue

        # Smooth feather into glowing dark-ember charcoal (0.28..0.42 brightness, warm ember red tint)
        w = np.clip((1.0 - dist / rad) * 1.45, 0.0, 1.0)
        strength = ndimage.gaussian_filter((is_flame.astype(np.float32) * w), sigma=1.4)
        strength = np.clip(strength, 0.0, 0.88)

        # Target dark banked coal color (subtle warm dark-crimson interior)
        arr[..., 0] = r * (1.0 - strength) + (r * 0.34 + 28.0) * strength
        arr[..., 1] = g * (1.0 - strength) + (g * 0.16 + 8.0) * strength
        arr[..., 2] = b * (1.0 - strength) + (b * 0.12 + 4.0) * strength
        changed += int((strength > 0.15).sum())

    if changed > 0:
        return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA"), changed
    return im, 0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw-dir", type=Path, required=True, help="Backup folder of untouched original building webps")
    ap.add_argument("--qa-out", type=Path, default=None, help="Optional output PNG diff sheet")
    args = ap.parse_args()

    specs: Dict[str, Dict[str, Any]] = json.loads(SPEC_JSON.read_text(encoding="utf-8"))
    qa_rows: list[tuple[str, Image.Image, Image.Image]] = []
    smoke_count = 0
    hearth_count = 0

    for key, spec in sorted(specs.items()):
        # Skip mills & mines — already replaced with clean edited base sprites!
        if key.endswith("_mill") or key.endswith("_mine"):
            continue
        raw_path = args.raw_dir / f"{key}.webp"
        if not raw_path.exists():
            continue
        chimneys = spec.get("chimneys", [])
        fires = spec.get("fires", [])
        if not chimneys and not fires:
            continue

        orig = Image.open(raw_path).convert("RGBA")
        fw, fh = frame_size_for_key(key)
        cur = orig
        erased = 0
        banked = 0

        if chimneys:
            cur, erased = erase_frozen_smoke_in_raw(cur, fw, fh, chimneys)
            if erased > 0:
                smoke_count += 1
        if fires:
            cur, banked = bank_idle_hearth_flames(cur, fw, fh, fires)
            if banked > 0:
                hearth_count += 1

        if erased > 0 or banked > 0:
            cur.save(OUT_BUILDINGS / f"{key}.webp", "WEBP", quality=92, method=6)
            print(f"  ✓ {key}: erased_smoke_px={erased}, banked_hearth_px={banked}")
            if len(qa_rows) < 24:
                qa_rows.append((key, orig, cur))

    print(f"Cleaned smoke on {smoke_count} buildings, banked idle hearths on {hearth_count} buildings.")

    if args.qa_out and qa_rows:
        cw, ch = 220, 210
        cols = 3  # 3 pairs per row => 6 half-cells
        rows = (len(qa_rows) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cw * 2, rows * ch), (40, 48, 56))
        for i, (key, o_im, c_im) in enumerate(qa_rows):
            r, c = divmod(i, cols)
            for j, im_part in enumerate((o_im, c_im)):
                bg = Image.new("RGBA", (cw, ch), (52, 64, 72, 255))
                fit = im_part.copy()
                fit.thumbnail((cw - 12, ch - 26), Image.LANCZOS)
                bg.alpha_composite(fit, ((cw - fit.width) // 2, ch - fit.height - 4))
                dr = ImageDraw.Draw(bg)
                dr.rectangle([0, 0, cw, 18], fill=(18, 22, 28, 215))
                tag = "RAW" if j == 0 else "CLEAN"
                dr.text((5, 3), f"{key} [{tag}]", fill=(255, 220, 140) if j == 0 else (140, 255, 190))
                sheet.paste(bg.convert("RGB"), ((c * 2 + j) * cw, r * ch))
        args.qa_out.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(args.qa_out)
        print(f"Saved clean QA diff sheet: {args.qa_out}")


if __name__ == "__main__":
    main()
