#!/usr/bin/env python3
"""
SCE — Hand-painted faction emblem chroma-key cutout & normalization script.

Unlike ``cutout_painted.py`` (which applies global magenta-ness alpha reduction
and despill across the whole sprite), faction heraldry contains rich crimson and
scarlet enamels (Romans, Ottomans) that must stay completely untouched inside the
shield.  This tool therefore:

1. Estimates the chroma-key colour from the outer border of the raw image.
2. Flood-fills strongly key-coloured background pixels connected to the border,
   plus unmistakably pure-magenta enclosed gaps (e.g. between laurel leaves or
   crossed axe hafts and a shield rim).
3. Applies soft alpha feathering, key un-mixing, and despill *only* in a narrow
   band hugging the background mask so interior enamel/gold stays untouched.
4. Drops detached border speckles, crops tightly to the alpha bounding box,
   scales to fit uniformly inside a 232×232 box centered on a 256×256 RGBA canvas,
   and saves WebP cutouts to ``assets/ui/emblems/<nation>.webp``.
5. Optionally renders a dark-background QA contact sheet (full + HUD sizes).

Usage:
  .venv/bin/python scripts/iso_sprites/cutout_faction_emblems.py \
      --inputs romans=<path> vikings=<path> ... \
      --out-dir assets/ui/emblems \
      --qa <qa.png>
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage

NATION_ORDER = ["romans", "vikings", "incas", "egyptians", "ottomans", "greeks"]


def _key_colour(rgb: np.ndarray) -> np.ndarray:
    border = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0)
    return np.median(border, axis=0)


def cutout_emblem(img: Image.Image, feather_px: int = 5) -> Image.Image:
    rgb = np.asarray(img.convert("RGB")).astype(np.float32)
    h, w, _ = rgb.shape
    key = _key_colour(rgb)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]

    # Magenta-ness normalised by the border key colour.
    key_m = max(1.0, float(min(key[0], key[2]) - key[1]))
    m = (np.minimum(r, b) - g) / key_m
    dist = np.sqrt(((rgb - key) ** 2).sum(axis=2)) / 255.0

    # 1. Border-connected background core.
    core = (m > 0.48) & (dist < 0.55)
    labels, _ = ndimage.label(core)
    border_labels = np.unique(
        np.concatenate([labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]])
    )
    bg = np.isin(labels, border_labels[border_labels > 0])

    # 2. Unmistakably pure-magenta enclosed gaps (e.g. between laurel twigs and shield).
    pure_hole = (m > 0.65) & (dist < 0.38) & ~bg
    h_labels, h_n = ndimage.label(pure_hole)
    if h_n > 0:
        sizes = ndimage.sum(pure_hole, h_labels, index=np.arange(1, h_n + 1))
        big_holes = np.nonzero(sizes >= 4)[0] + 1
        bg |= np.isin(h_labels, big_holes)

    # 3. Narrow band strictly hugging the background mask (never interior enamel).
    bg_img = Image.fromarray((bg * 255).astype(np.uint8), "L")
    band = np.asarray(bg_img.filter(ImageFilter.MaxFilter(feather_px * 2 + 1))) > 0
    band &= ~bg

    alpha = np.ones((h, w), dtype=np.float32)
    alpha[bg] = 0.0
    soft = 1.0 - np.clip((m - 0.10) / (0.75 - 0.10), 0.0, 1.0)
    alpha[band] = soft[band]

    # Un-mix key colour only inside the feather band.
    a3 = alpha[..., None]
    safe = np.maximum(a3, 0.08)
    fg = np.clip((rgb - (1.0 - a3) * key) / safe, 0.0, 255.0)
    out_rgb = np.where(band[..., None], fg, rgb)

    # Despill residual magenta tint strictly in the feather band + 2px inner halo.
    halo = np.asarray(bg_img.filter(ImageFilter.MaxFilter((feather_px + 2) * 2 + 1))) > 0
    halo &= ~bg
    rr, gg, bb = out_rgb[..., 0], out_rgb[..., 1], out_rgb[..., 2]
    raw_spill = np.minimum(rr, bb) - gg
    apply_despill = band | (halo & (raw_spill > 8.0))
    spill = np.where(apply_despill, np.maximum(0.0, raw_spill), 0.0)
    rr = rr - spill
    bb = bb - spill
    out_rgb = np.stack([rr, gg, bb], axis=2)

    alpha[alpha < 0.04] = 0.0
    rgba = np.dstack([np.clip(out_rgb, 0, 255), alpha * 255.0]).astype(np.uint8)
    out = Image.fromarray(rgba, "RGBA")

    # 4. Keep main connected subject component (plus any component >= 1% of main area).
    solid = np.asarray(out.getchannel("A")) > 10
    c_labels, c_n = ndimage.label(solid)
    if c_n > 1:
        c_sizes = ndimage.sum(solid, c_labels, index=np.arange(1, c_n + 1))
        main_size = float(c_sizes.max())
        keep_ids = np.nonzero(c_sizes >= max(16.0, main_size * 0.01))[0] + 1
        keep_mask = np.isin(c_labels, keep_ids)
        arr = np.asarray(out).copy()
        arr[..., 3] = np.where(keep_mask, arr[..., 3], 0)
        out = Image.fromarray(arr, "RGBA")

    bbox = out.getchannel("A").point(lambda v: 255 if v > 10 else 0).getbbox()
    if bbox:
        out = out.crop(bbox)
    return out


def normalize_canvas(cut: Image.Image, canvas_size: int = 256, max_fill: int = 232) -> Image.Image:
    scale = min(max_fill / max(1, cut.width), max_fill / max(1, cut.height))
    new_w = max(1, round(cut.width * scale))
    new_h = max(1, round(cut.height * scale))
    resized = cut.resize((new_w, new_h), Image.LANCZOS)
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    ox = (canvas_size - new_w) // 2
    oy = (canvas_size - new_h) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def count_leftover_magenta(img: Image.Image) -> int:
    arr = np.asarray(img).astype(np.float32)
    r, g, b, a = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]
    # Visible pixel that still looks strongly neon magenta (high R & B, low G).
    return int(np.sum((a > 24) & (r > 150) & (b > 130) & (g < 80) & ((np.minimum(r, b) - g) > 85)))


def build_qa_sheet(emblems: dict[str, Image.Image], logo_path: Path | None, out_path: Path) -> None:
    bg_color = (37, 27, 19, 255)  # #251b13 dark warm menu card background
    card_color = (50, 37, 26, 255)
    border_color = (168, 128, 62, 255)
    sheet = Image.new("RGBA", (1020, 680), bg_color)
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()

    draw.text((24, 16), "Faction Emblems QA — Dark Menu Background (#251b13) vs logo-256.png", fill=(246, 213, 122, 255), font=font)

    # Top 3x2 grid at 200px
    cell_w, cell_h = 228, 240
    for idx, nation in enumerate(NATION_ORDER):
        col = idx % 3
        row = idx // 3
        x = 24 + col * (cell_w + 14)
        y = 46 + row * (cell_h + 14)
        draw.rounded_rectangle([x, y, x + cell_w, y + cell_h], radius=12, fill=card_color, outline=border_color, width=2)
        em = emblems[nation].resize((200, 200), Image.LANCZOS)
        sheet.paste(em, (x + (cell_w - 200) // 2, y + 10), em)
        draw.text((x + 12, y + 216), nation.upper(), fill=(246, 213, 122, 255), font=font)

    # Right column: reference logo-256.png
    rx = 768
    ry = 46
    draw.rounded_rectangle([rx, ry, rx + 228, ry + 260], radius=12, fill=card_color, outline=border_color, width=2)
    if logo_path and logo_path.exists():
        logo = Image.open(logo_path).convert("RGBA").resize((200, 200), Image.LANCZOS)
        sheet.paste(logo, (rx + 14, ry + 16), logo)
    draw.text((rx + 14, ry + 226), "REFERENCE: logo-256.png", fill=(246, 213, 122, 255), font=font)

    # Bottom strip: actual HUD / menu sizes (46px & 22px)
    sy = 556
    draw.rounded_rectangle([24, sy, 996, sy + 104], radius=12, fill=card_color, outline=border_color, width=2)
    draw.text((40, sy + 10), "HUD Scale Readability Check (46x46 Solo Grid  |  22x22 Standings Row)", fill=(246, 213, 122, 255), font=font)
    for idx, nation in enumerate(NATION_ORDER):
        cx = 48 + idx * 155
        e46 = emblems[nation].resize((46, 46), Image.LANCZOS)
        e22 = emblems[nation].resize((22, 22), Image.LANCZOS)
        sheet.paste(e46, (cx, sy + 36), e46)
        sheet.paste(e22, (cx + 58, sy + 48), e22)
        draw.text((cx, sy + 85), nation, fill=(220, 205, 180, 255), font=font)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.convert("RGB").save(out_path, format="PNG")
    print(f"QA contact sheet written: {out_path}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--inputs", nargs="+", required=True, help="Pairs of nation=/path/to/raw.jpg")
    ap.add_argument("--out-dir", required=True, help="Output directory for <nation>.webp")
    ap.add_argument("--size", type=int, default=256)
    ap.add_argument("--fill", type=int, default=232)
    ap.add_argument("--quality", type=int, default=94)
    ap.add_argument("--qa", default=None, help="Optional QA contact sheet PNG path")
    ap.add_argument("--logo", default="assets/ui/logo-256.png", help="Reference logo path for QA sheet")
    args = ap.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    emblems: dict[str, Image.Image] = {}
    for pair in args.inputs:
        nation, raw_path_s = pair.split("=", 1)
        src = Path(raw_path_s)
        im = Image.open(src)
        cut = cutout_emblem(im)
        norm = normalize_canvas(cut, canvas_size=args.size, max_fill=args.fill)
        dst = out_dir / f"{nation}.webp"
        norm.save(dst, format="WEBP", quality=args.quality, method=6)
        alpha_arr = np.asarray(norm.getchannel("A"))
        coverage = float(np.mean(alpha_arr > 128)) * 100.0
        mag = count_leftover_magenta(norm)
        kb = dst.stat().st_size / 1024.0
        print(
            f"  ✓ {nation:10s} raw_crop={cut.size[0]}x{cut.size[1]} -> {norm.size[0]}x{norm.size[1]} "
            f"size={kb:.1f} KB cov={coverage:.1f}% mag={mag}"
        )
        emblems[nation] = norm

    if args.qa:
        build_qa_sheet(emblems, Path(args.logo) if args.logo else None, Path(args.qa))
    return 0


if __name__ == "__main__":
    sys.exit(main())
