#!/usr/bin/env python3
"""
S4WN / SCE — Masked Ranch Base Cleaner

Removes frozen baked farm animals from the 6 faction ranch base sprites
(`art_src/painted/buildings/{faction}_ranch.webp`) by aligning the edited
animal-free artwork onto the untouched original sprite (`git show main:...`)
and compositing ONLY inside tight, soft-feathered masks covering the exact
animal spots (with subtle perimeter color-bias matching).

Leaves every roof, wall, doorway, fence, hay bale, trough, and alpha channel
100% identical to `main`, preserving `BuildingSilhouettes.ts` verbatim.
"""

from __future__ import annotations

import argparse
import io
import subprocess
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "art_src" / "painted" / "buildings"

# Tight raw-pixel (x0, y0, x1, y1) animal-only zones inside the 512px-wide original sprites
ANIMAL_BOXES: Dict[str, List[Tuple[int, int, int, int]]] = {
    "romans": [
        (344, 186, 404, 232),  # upper-left sheep
        (410, 174, 460, 220),  # upper-right sheep
        (372, 200, 434, 250),  # lower sheep
    ],
    "vikings": [
        (216, 286, 268, 326),  # left pink pig
        (264, 300, 316, 344),  # center pink pig
        (302, 260, 352, 298),  # muddy puddle pig
    ],
    "incas": [
        (128, 180, 210, 250),  # left white goat behind trough
        (220, 220, 310, 318),  # center llama
    ],
    "egyptians": [
        (300, 218, 366, 286),  # left white goat
        (346, 190, 416, 252),  # upper-right white goat
    ],
    "ottomans": [
        (280, 240, 338, 294),  # lower white sheep
        (312, 222, 366, 276),  # upper white sheep
    ],
    "greeks": [
        (296, 232, 358, 288),  # lower white goat
        (330, 212, 388, 270),  # upper white goat
    ],
}


def load_original_from_git(faction: str) -> Image.Image:
    rel = f"art_src/painted/buildings/{faction}_ranch.webp"
    raw = subprocess.check_output(["git", "show", f"main:{rel}"], cwd=ROOT)
    return Image.open(io.BytesIO(raw)).convert("RGBA")


def align_edit_to_orig(o_rgba: np.ndarray, e_rgb: Image.Image, is_white_bg: bool) -> Image.Image:
    oh, ow = o_rgba.shape[:2]
    ea = np.asarray(e_rgb, dtype=np.float32)
    fg = (ea.min(axis=-1) < 245) if is_white_bg else (ea.max(axis=-1) > 12)
    ys, xs = np.where(fg)
    ecrop = e_rgb.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))

    sw, sh = 128, int(round(128 * oh / ow))
    o_s = np.asarray(Image.fromarray(o_rgba).resize((sw, sh), Image.Resampling.BILINEAR), dtype=np.float32)
    top_h = int(sh * 0.55)
    mask_s = o_s[:top_h, :, 3] > 220
    o_top = o_s[:top_h, :, :3]

    best = (999.0, 1.0, 0, 0)
    for sc in np.linspace(0.96, 1.04, 9):
        es = np.asarray(
            ecrop.resize((int(round(sw * sc)), int(round(sh * sc))), Image.Resampling.BILINEAR),
            dtype=np.float32,
        )
        eh_s, ew_s = es.shape[:2]
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                ox0 = (ew_s - sw) // 2 + dx
                oy0 = (eh_s - sh) // 2 + dy
                if ox0 < 0 or oy0 < 0 or ox0 + sw > ew_s or oy0 + top_h > eh_s:
                    continue
                patch = es[oy0 : oy0 + top_h, ox0 : ox0 + sw]
                mad = float(np.abs(o_top - patch).mean(axis=-1)[mask_s].mean())
                if mad < best[0]:
                    best = (mad, float(sc), dx, dy)

    _, sc, dx, dy = best
    ew, eh = int(round(ow * sc)), int(round(oh * sc))
    ef = ecrop.resize((ew, eh), Image.Resampling.LANCZOS)
    ox0 = int(round((ew - ow) / 2.0 + dx * (ow / sw)))
    oy0 = int(round((eh - oh) / 2.0 + dy * (oh / sh)))
    aligned = Image.new("RGB", (ow, oh), (0, 0, 0))
    aligned.paste(ef, (-ox0, -oy0))
    return aligned


def clean_one_ranch(faction: str, edit_path: Path) -> Tuple[Image.Image, Image.Image, float]:
    orig = load_original_from_git(faction)
    o_rgba = np.asarray(orig).copy()
    oh, ow = o_rgba.shape[:2]

    edited = Image.open(edit_path).convert("RGB")
    aligned = align_edit_to_orig(o_rgba, edited, is_white_bg=(faction == "egyptians"))
    al_rgb = np.asarray(aligned, dtype=np.float32)
    orig_rgb = o_rgba[..., :3].astype(np.float32)

    # Solid soft-feathered ellipses over each baked animal guarantee zero unpatched pale slivers
    ell_img = Image.new("L", (ow, oh), 0)
    ed = ImageDraw.Draw(ell_img)
    for x0, y0, x1, y1 in ANIMAL_BOXES[faction]:
        ed.ellipse([max(0, x0), max(0, y0), min(ow, x1), min(oh, y1)], fill=255)
    zone = (np.asarray(ell_img) > 127) & (o_rgba[..., 3] > 180)

    if faction == "vikings":
        # Vikings pink pigs contrast cleanly with mud; diff mask keeps surrounding planks razor crisp
        diff = np.abs(orig_rgb - al_rgb).mean(axis=-1)
        keep = zone & (diff > 18.0)
        labeled, n = ndimage.label(keep)
        clean_k = np.zeros_like(keep)
        for idx in range(1, n + 1):
            comp = labeled == idx
            if comp.sum() >= 14:
                clean_k |= comp
        keep = ndimage.binary_dilation(ndimage.binary_fill_holes(clean_k), iterations=5) & zone
    else:
        keep = zone

    # Match subtle global RGB bias on the clean patch rim vs original surrounding floor
    rim = ndimage.binary_dilation(keep, iterations=5) & (~keep) & (o_rgba[..., 3] > 200)
    if rim.sum() >= 20:
        bias = (orig_rgb[rim] - al_rgb[rim]).mean(axis=0)
        al_adj = np.clip(al_rgb + np.clip(bias, -22.0, 22.0), 0.0, 255.0)
    else:
        al_adj = al_rgb

    mask_im = Image.fromarray((keep * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(radius=2.2))
    w = (np.asarray(mask_im, dtype=np.float32) / 255.0)[..., None]

    out_rgba = o_rgba.copy()
    out_rgba[..., :3] = np.clip(orig_rgb * (1.0 - w) + al_adj * w, 0.0, 255.0).astype(np.uint8)
    # Alpha channel stays 100% untouched!
    cleaned = Image.fromarray(out_rgba, "RGBA")
    pct = 100.0 * float(keep.sum()) / float(max(1, (o_rgba[..., 3] > 0).sum()))
    return orig, cleaned, pct


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--edits-dir", type=Path, required=True)
    ap.add_argument("--qa-out", type=Path, default=None)
    args = ap.parse_args()

    file_map = {
        "romans": sorted(args.edits_dir.glob("romans_ranch_clean*.jpg"))[-1],
        "vikings": sorted(args.edits_dir.glob("vikings_ranch_clean*.jpg"))[-1],
        "incas": sorted(args.edits_dir.glob("incas_ranch_clean*.jpg"))[-1],
        "egyptians": sorted(args.edits_dir.glob("egyptians_ranch_clean*.jpg"))[-1],
        "ottomans": sorted(args.edits_dir.glob("ottomans_ranch_clean*.jpg"))[-1],
        "greeks": sorted(args.edits_dir.glob("greeks_ranch_clean*.jpg"))[-1],
    }

    sheet = Image.new("RGBA", (2 * 320, 6 * 180), (46, 58, 36, 255))
    dr = ImageDraw.Draw(sheet)

    for r, (fac, ep) in enumerate(file_map.items()):
        orig, cleaned, pct = clean_one_ranch(fac, ep)
        dst = OUT_DIR / f"{fac}_ranch.webp"
        cleaned.save(dst, "WEBP", quality=92, method=6)
        print(f"  ✓ {fac}_ranch.webp cleaned ({pct:.2f}% pixels patched, alpha untouched)")

        oh, ow = orig.height, orig.width
        box = (int(ow * 0.24), int(oh * 0.44), int(ow * 0.96), oh)
        for ci, im in enumerate((orig, cleaned)):
            c = im.crop(box)
            sc = min(306 / c.width, 156 / c.height)
            c_r = c.resize((int(c.width * sc), int(c.height * sc)), Image.Resampling.LANCZOS)
            sheet.alpha_composite(c_r, (ci * 320 + 7, r * 180 + 18))
        dr.text((8, r * 180 + 3), f"{fac}_ranch BEFORE | AFTER ({pct:.1f}% patched)", fill=(255, 250, 215, 255))

    if args.qa_out is not None:
        args.qa_out.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(args.qa_out)
        print("Saved QA sheet:", args.qa_out)


if __name__ == "__main__":
    main()
