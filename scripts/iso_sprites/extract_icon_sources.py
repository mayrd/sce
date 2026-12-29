#!/usr/bin/env python3
"""
SCE — Building Guild Sign Source Extractor & Normalizer

Extracts empty faction plaque frames (`art_src/icons/frames/{faction}.png`)
and individual painterly craft motifs (`art_src/icons/motifs/{icon_id}.png`)
from magenta-keyed source images or aligned grid sheets, reusing the safe
border-connected chroma-key logic from `cutout_faction_emblems.py` so crimson
enamels, purple grapes, and golden highlights remain 100% intact.

Supports adding future icons or frames one at a time:
  /usr/bin/python3 scripts/iso_sprites/extract_icon_sources.py --add-motif <icon_id> <image>
  /usr/bin/python3 scripts/iso_sprites/extract_icon_sources.py --add-frame <faction> <image>
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Iterable, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

THIS_DIR = Path(__file__).resolve().parent
ROOT = THIS_DIR.parents[1]
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from cutout_faction_emblems import cutout_emblem  # noqa: E402

FRAMES_DIR = ROOT / "art_src" / "icons" / "frames"
MOTIFS_DIR = ROOT / "art_src" / "icons" / "motifs"
OVERRIDES_DIR = ROOT / "art_src" / "icons" / "overrides"


def _cutout_cell(img: Image.Image, feather_px: int = 4, min_component_px: int = 28) -> Image.Image:
    """Chroma-key magenta background preserving interior reds/purples and detached sub-props (bee, hook, crown)."""
    rgb = np.asarray(img.convert("RGB")).astype(np.float32)
    h, w, _ = rgb.shape
    border = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0)
    key = np.median(border, axis=0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]

    key_m = max(1.0, float(min(key[0], key[2]) - key[1]))
    m = (np.minimum(r, b) - g) / key_m
    dist = np.sqrt(((rgb - key) ** 2).sum(axis=2)) / 255.0

    # Border-connected magenta background
    core = (m > 0.44) & (dist < 0.56)
    labels, _ = ndimage.label(core)
    border_labels = np.unique(
        np.concatenate([labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]])
    )
    bg = np.isin(labels, border_labels[border_labels > 0])

    # Unmistakable pure-magenta enclosed holes (e.g. inside crossed handles, wheel spokes, arch opening)
    pure_hole = (m > 0.62) & (dist < 0.40) & ~bg
    h_labels, h_n = ndimage.label(pure_hole)
    if h_n > 0:
        sizes = ndimage.sum(pure_hole, h_labels, index=np.arange(1, h_n + 1))
        big_holes = np.nonzero(sizes >= 4)[0] + 1
        bg |= np.isin(h_labels, big_holes)

    bg_img = Image.fromarray((bg * 255).astype(np.uint8), "L")
    band = np.asarray(bg_img.filter(ImageFilter.MaxFilter(feather_px * 2 + 1))) > 0
    band &= ~bg

    alpha = np.ones((h, w), dtype=np.float32)
    alpha[bg] = 0.0
    soft = 1.0 - np.clip((m - 0.12) / (0.72 - 0.12), 0.0, 1.0)
    alpha[band] = soft[band]

    a3 = alpha[..., None]
    safe = np.maximum(a3, 0.08)
    fg = np.clip((rgb - (1.0 - a3) * key) / safe, 0.0, 255.0)
    out_rgb = np.where(band[..., None], fg, rgb)

    # Despill magenta ONLY on narrow edge band + 2px halo so purple grapes stay rich purple
    halo = np.asarray(bg_img.filter(ImageFilter.MaxFilter((feather_px + 2) * 2 + 1))) > 0
    halo &= ~bg
    rr, gg, bb = out_rgb[..., 0], out_rgb[..., 1], out_rgb[..., 2]
    raw_spill = np.minimum(rr, bb) - gg
    apply_despill = band | (halo & (raw_spill > 10.0))
    spill = np.where(apply_despill, np.maximum(0.0, raw_spill), 0.0)
    rr = rr - spill
    bb = bb - spill
    out_rgb = np.stack([rr, gg, bb], axis=2)

    alpha[alpha < 0.05] = 0.0
    rgba = np.dstack([np.clip(out_rgb, 0, 255), alpha * 255.0]).astype(np.uint8)
    out = Image.fromarray(rgba, "RGBA")

    # Drop only tiny noise speckles; preserve legitimate detached details (bee, hook, crown, pebbles)
    solid = np.asarray(out.getchannel("A")) > 16
    c_labels, c_n = ndimage.label(solid)
    if c_n > 1:
        c_sizes = ndimage.sum(solid, c_labels, index=np.arange(1, c_n + 1))
        keep_ids = np.nonzero(c_sizes >= float(min_component_px))[0] + 1
        if keep_ids.size > 0:
            keep_mask = np.isin(c_labels, keep_ids)
            arr = np.asarray(out).copy()
            arr[..., 3] = np.where(keep_mask, arr[..., 3], 0)
            out = Image.fromarray(arr, "RGBA")

    bbox = out.getchannel("A").point(lambda v: 255 if v > 12 else 0).getbbox()
    if bbox:
        out = out.crop(bbox)
    return out


def _normalize_square(img: Image.Image, canvas_size: int = 256, max_fit: int = 224) -> Image.Image:
    w, h = img.size
    if w == 0 or h == 0:
        return Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    scale = min(max_fit / w, max_fit / h)
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    resized = img.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    canvas.alpha_composite(resized, ((canvas_size - nw) // 2, (canvas_size - nh) // 2))
    return canvas


def _save_qa_grid(items: Sequence[Tuple[str, Image.Image]], cols: int, out_path: Path, bg=(38, 42, 48, 255)) -> None:
    cw, ch = 152, 168
    rows = max(1, (len(items) + cols - 1) // cols)
    sheet = Image.new("RGBA", (cols * cw, rows * ch), bg)
    draw = ImageDraw.Draw(sheet)
    for idx, (label, img) in enumerate(items):
        x0 = (idx % cols) * cw
        y0 = (idx // cols) * ch
        cell_bg = (48, 52, 60, 255) if ((idx % cols) + (idx // cols)) % 2 == 0 else (40, 44, 52, 255)
        draw.rectangle([x0, y0, x0 + cw - 1, y0 + ch - 1], fill=cell_bg, outline=(28, 30, 36, 255))
        thumb = img.resize((128, 128), Image.Resampling.LANCZOS)
        sheet.alpha_composite(thumb, (x0 + 12, y0 + 24))
        draw.text((x0 + 6, y0 + 6), label[:20], fill=(240, 234, 210, 255))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    print(f"  [qa] {out_path} ({len(items)} items)")


def extract_frame(faction: str, src_path: Path) -> Image.Image:
    FRAMES_DIR.mkdir(parents=True, exist_ok=True)
    raw = Image.open(src_path).convert("RGB")
    cut = cutout_emblem(raw, feather_px=5)
    norm = _normalize_square(cut, canvas_size=256, max_fit=236)
    dst = FRAMES_DIR / f"{faction}.png"
    norm.save(dst)
    print(f"  [frame] {faction} -> {dst.relative_to(ROOT)}")
    return norm


def extract_motif_single(icon_id: str, src_path: Path, faction_override: Optional[str] = None) -> Image.Image:
    raw = Image.open(src_path).convert("RGB")
    cut = _cutout_cell(raw, feather_px=3, min_component_px=24)
    norm = _normalize_square(cut, canvas_size=256, max_fit=216)
    if faction_override:
        out_dir = OVERRIDES_DIR / faction_override
    else:
        out_dir = MOTIFS_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    dst = out_dir / f"{icon_id}.png"
    norm.save(dst)
    print(f"  [motif] {icon_id} -> {dst.relative_to(ROOT)}")
    return norm


def _find_split_lines(img: Image.Image, count: int, axis: int) -> List[int]:
    """Find cleanest magenta gutter split lines dividing a grid sheet into `count` strips."""
    rgb = np.asarray(img.convert("RGB")).astype(np.float32)
    h, w, _ = rgb.shape
    border = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0)
    key = np.median(border, axis=0)
    dist = np.sqrt(((rgb - key) ** 2).sum(axis=2))
    is_fg = dist > 55.0
    length = w if axis == 1 else h
    proj = is_fg.sum(axis=0 if axis == 1 else 1)

    splits = [0]
    for i in range(1, count):
        center = int(round((length * i) / count))
        search = max(8, int(length * 0.09))
        lo = max(splits[-1] + 20, center - search)
        hi = min(length - 20, center + search)
        window = proj[lo:hi]
        min_val = window.min()
        candidates = np.nonzero(window == min_val)[0]
        # Prefer middle of the widest clean gutter
        best = lo + int(round(candidates.mean()))
        splits.append(best)
    splits.append(length)
    return splits


def extract_grid_sheet(sheet_path: Path, cols: int, rows: int, ids: Sequence[Optional[str]]) -> List[Tuple[str, Image.Image]]:
    img = Image.open(sheet_path).convert("RGB")
    xs = _find_split_lines(img, cols, axis=1)
    ys = _find_split_lines(img, rows, axis=0)
    MOTIFS_DIR.mkdir(parents=True, exist_ok=True)
    out_items: List[Tuple[str, Image.Image]] = []
    for idx, icon_id in enumerate(ids):
        if not icon_id:
            continue
        r = idx // cols
        c = idx % cols
        cell = img.crop((xs[c], ys[r], xs[c + 1], ys[r + 1]))
        cut = _cutout_cell(cell, feather_px=3, min_component_px=24)
        norm = _normalize_square(cut, canvas_size=256, max_fit=216)
        dst = MOTIFS_DIR / f"{icon_id}.png"
        norm.save(dst)
        out_items.append((icon_id, norm))
        print(f"  [motif] {icon_id} ({r},{c}) -> {dst.relative_to(ROOT)}")
    return out_items


def _parse_kv(entries: Iterable[str]) -> List[Tuple[str, Path]]:
    out = []
    for e in entries:
        k, p = e.split("=", 1)
        out.append((k.strip(), Path(p.strip())))
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description="Extract faction plaque frames and craft motifs")
    ap.add_argument("--frames", nargs="*", help="faction=path pairs")
    ap.add_argument("--sheets", nargs="*", help="sheet spec: path:cols:rows:id1,id2,...")
    ap.add_argument("--add-frame", nargs=2, metavar=("FACTION", "PATH"))
    ap.add_argument("--add-motif", nargs=2, metavar=("ICON_ID", "PATH"))
    ap.add_argument("--faction-override", default=None, help="Optional faction for --add-motif")
    ap.add_argument("--qa-frames", type=Path, default=None)
    ap.add_argument("--qa-motifs", type=Path, default=None)
    args = ap.parse_args()

    if args.add_frame:
        extract_frame(args.add_frame[0], Path(args.add_frame[1]))
    if args.add_motif:
        extract_motif_single(args.add_motif[0], Path(args.add_motif[1]), args.faction_override)

    frame_items: List[Tuple[str, Image.Image]] = []
    if args.frames:
        for fac, path in _parse_kv(args.frames):
            frame_items.append((fac, extract_frame(fac, path)))

    motif_items: List[Tuple[str, Image.Image]] = []
    if args.sheets:
        for spec in args.sheets:
            path_s, cols_s, rows_s, ids_s = spec.split(":", 3)
            ids = [None if s.strip() in ("", "-", "_") else s.strip() for s in ids_s.split(",")]
            motif_items.extend(extract_grid_sheet(Path(path_s), int(cols_s), int(rows_s), ids))

    if args.qa_frames and frame_items:
        _save_qa_grid(frame_items, 3, args.qa_frames)
    if args.qa_motifs and motif_items:
        _save_qa_grid(motif_items, 7, args.qa_motifs)


if __name__ == "__main__":
    main()
