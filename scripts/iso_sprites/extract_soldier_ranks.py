#!/usr/bin/env python3
"""
Extract 60 painterly 5-tier soldier rank cutouts (6 tribes × 2 classes × 5 ranks, front + back)
from 2×5 chroma-magenta (#FF00FF) contact sheets into `art_src/painted/units/{faction}/`.

Naming convention:
  - Rank 0 (Stufe 1 Recruit): `{cls}_front.webp`, `{cls}_back.webp`
  - Ranks 1..4 (Stufe 2..5):  `{cls}_r{1..4}_front.webp`, `{cls}_r{1..4}_back.webp`

Usage:
  python3 scripts/iso_sprites/extract_soldier_ranks.py --raw-dir /path/to/sheets --qa /path/to/qa.png
  python3 scripts/iso_sprites/extract_soldier_ranks.py --sheet romans swordsman /path/to/sheet.jpg
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from cutout_painted import _key_colour, cutout
from animate_settlers import split_player_tunic

ROOT = THIS_DIR.parents[1]
UNITS_ART_ROOT = ROOT / "art_src" / "painted" / "units"
FACTIONS: Tuple[str, ...] = ("romans", "vikings", "incas", "egyptians", "ottomans", "greeks")
CLASSES: Tuple[str, ...] = ("swordsman", "archer")
MAX_HEIGHT = 256


def _non_magenta_mask(rgb: np.ndarray) -> np.ndarray:
    key = _key_colour(rgb)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    key_m = max(1.0, min(key[0], key[2]) - key[1])
    m = (np.minimum(r, b) - g) / key_m
    dist = np.sqrt(((rgb - key) ** 2).sum(axis=2)) / 255.0
    return ~((m > 0.55) & (dist < 0.55))


def _find_best_valleys(proj: np.ndarray, count: int, min_gap_frac: float) -> List[int]:
    """Find `count` zero/low-density split indices dividing `proj` into `count + 1` roughly equal bands."""
    n = proj.shape[0]
    splits: List[int] = []
    min_gap = max(8, int(n * min_gap_frac))
    for i in range(1, count + 1):
        expected = int(round(n * i / (count + 1)))
        lo = max(splits[-1] + min_gap if splits else min_gap // 2, expected - int(n * 0.08))
        hi = min(n - min_gap // 2, expected + int(n * 0.08))
        if hi <= lo:
            splits.append(expected)
            continue
        window = proj[lo:hi]
        min_val = int(window.min())
        # Pick center of the widest flat minimum run inside the search window
        is_min = window <= min_val + 1
        labeled, n_runs = ndimage.label(is_min)
        best_center = lo + int(np.argmin(window))
        best_len = -1
        for rid in range(1, n_runs + 1):
            idxs = np.nonzero(labeled == rid)[0]
            if idxs.size > best_len:
                best_len = int(idxs.size)
                best_center = lo + int(round(idxs.mean()))
        splits.append(best_center)
    return splits


def split_2x5_sheet(img: Image.Image) -> Tuple[List[Image.Image], List[Image.Image]]:
    """Split a 2×5 chroma-magenta sprite sheet into (front_cells[5], back_cells[5])."""
    rgb = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape
    fg = _non_magenta_mask(rgb)

    row_proj = fg.sum(axis=1)
    y_split = _find_best_valleys(row_proj, 1, 0.25)[0]
    if row_proj[y_split] > 6:
        # Refine by searching entire middle 30%..70%
        lo, hi = int(h * 0.30), int(h * 0.70)
        y_split = lo + int(np.argmin(row_proj[lo:hi]))

    row_slices = [(0, y_split), (y_split, h)]
    rows_out: List[List[Image.Image]] = []
    for y0, y1 in row_slices:
        sub_fg = fg[y0:y1, :]
        # Try exact connected-component clustering so overlapping weapon tips stay attached to their owner!
        labels, n_comp = ndimage.label(sub_fg)
        if n_comp >= 5:
            sizes = ndimage.sum(sub_fg, labels, index=np.arange(1, n_comp + 1))
            # Pick the 5 largest connected components (the 5 soldier bodies)
            top5 = sorted(np.argsort(sizes)[-5:] + 1, key=lambda cid: ndimage.center_of_mass(sub_fg, labels, cid)[1])
            min_body = float(sizes[top5[0] - 1])
            if all(float(sizes[cid - 1]) >= 0.015 * sub_fg.size for cid in top5) and min_body > 200:
                centers = [float(ndimage.center_of_mass(sub_fg, labels, cid)[1]) for cid in top5]
                # Ensure centers are spread cleanly across the 5 columns
                if all(centers[i + 1] - centers[i] > w * 0.09 for i in range(4)):
                    owner = np.full(n_comp + 1, -1, dtype=np.int32)
                    for idx, cid in enumerate(top5):
                        owner[cid] = idx
                    # Assign any tiny detached component (e.g. floating feather/sparkle) to nearest body center
                    for cid in range(1, n_comp + 1):
                        if owner[cid] >= 0 or sizes[cid - 1] < 8:
                            continue
                        cy_c, cx_c = ndimage.center_of_mass(sub_fg, labels, cid)
                        owner[cid] = int(np.argmin([abs(cx_c - cc) for cc in centers]))
                    row_rgb = rgb[y0:y1, :, :]
                    key = _key_colour(rgb)
                    cells: List[Image.Image] = []
                    for ci in range(5):
                        keep = owner[labels] == ci
                        ys_k, xs_k = np.nonzero(keep)
                        if ys_k.size == 0:
                            cells.append(img.crop((ci * w // 5, y0, (ci + 1) * w // 5, y1)))
                            continue
                        pad = 12
                        cx0 = max(0, int(xs_k.min()) - pad)
                        cx1 = min(w, int(xs_k.max()) + pad + 1)
                        cy0 = max(0, int(ys_k.min()) - pad)
                        cy1 = min(y1 - y0, int(ys_k.max()) + pad + 1)
                        # Paint out non-owner foreground pixels inside crop with flat key color
                        cell_rgb = row_rgb[cy0:cy1, cx0:cx1].copy()
                        other_fg = sub_fg[cy0:cy1, cx0:cx1] & (~keep[cy0:cy1, cx0:cx1])
                        cell_rgb[other_fg] = key
                        cells.append(Image.fromarray(np.clip(cell_rgb, 0, 255).astype(np.uint8), "RGB"))
                    rows_out.append(cells)
                    continue

        col_proj = sub_fg.sum(axis=0)
        xs = [0] + _find_best_valleys(col_proj, 4, 0.12) + [w]
        for xi in list(xs[1:-1]):
            if col_proj[xi] > 8:
                lo = max(0, xi - int(w * 0.08))
                hi = min(w, xi + int(w * 0.08))
                best = lo + int(np.argmin(col_proj[lo:hi]))
                if col_proj[best] < col_proj[xi]:
                    xs[xs.index(xi)] = best
        cells = [img.crop((xs[ci], y0, xs[ci + 1], y1)) for ci in range(5)]
        rows_out.append(cells)
    return rows_out[0], rows_out[1]


def _scale_cutout(im: Image.Image, max_h: int = MAX_HEIGHT) -> Image.Image:
    s = min(1.0, max_h / max(1, im.height))
    if s < 1.0:
        im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    return im


def _tunic_coverage(im: Image.Image) -> float:
    base, tunic = split_player_tunic(im)
    ba = np.asarray(base)[..., 3] > 100
    ta = np.asarray(tunic)[..., 3] > 60
    denom = max(1, int(ba.sum()))
    return float(ta.sum()) / denom


def _tint_preview(im: Image.Image, rgb: Tuple[int, int, int]) -> Image.Image:
    base, tunic = split_player_tunic(im)
    out = base.copy()
    t_arr = np.asarray(tunic, dtype=np.float32)
    t_arr[..., 0] *= rgb[0] / 255.0
    t_arr[..., 1] *= rgb[1] / 255.0
    t_arr[..., 2] *= rgb[2] / 255.0
    out.alpha_composite(Image.fromarray(np.clip(t_arr, 0, 255).astype(np.uint8), "RGBA"))
    return out


def extract_sheet(faction: str, cls: str, sheet_path: Path, out_root: Path) -> List[Dict]:
    im = Image.open(sheet_path)
    front_cells, back_cells = split_2x5_sheet(im)
    dst_dir = out_root / faction
    dst_dir.mkdir(parents=True, exist_ok=True)
    records: List[Dict] = []

    for rank_idx in range(5):
        suffix = "" if rank_idx == 0 else f"_r{rank_idx}"
        for dir_key, cell in (("front", front_cells[rank_idx]), ("back", back_cells[rank_idx])):
            cut = _scale_cutout(cutout(cell, feather_px=5), MAX_HEIGHT)
            cov = _tunic_coverage(cut)
            out_path = dst_dir / f"{cls}{suffix}_{dir_key}.webp"
            cut.save(out_path, format="WEBP", quality=92, method=4)
            records.append({
                "faction": faction,
                "class": cls,
                "rank": rank_idx,
                "dir": dir_key,
                "path": out_path,
                "size": cut.size,
                "tunicCov": cov,
                "image": cut,
            })
            flag = "OK" if cov >= 0.04 else "LOW_TUNIC!"
            print(f"  [{flag}] {faction}/{cls}{suffix}_{dir_key}.webp {cut.size} tunic={cov*100:.1f}%")
    return records


def render_qa_sheet(records: List[Dict], out_path: Path) -> None:
    grouped: Dict[Tuple[str, str], Dict[Tuple[int, str], Image.Image]] = {}
    covs: Dict[Tuple[str, str, int, str], float] = {}
    for rec in records:
        gk = (rec["faction"], rec["class"])
        grouped.setdefault(gk, {})[(rec["rank"], rec["dir"])] = rec["image"]
        covs[(rec["faction"], rec["class"], rec["rank"], rec["dir"])] = rec["tunicCov"]

    rows = [(f, c) for f in FACTIONS for c in CLASSES if (f, c) in grouped]
    cell_w, cell_h = 92, 108
    label_w = 138
    # 5 front + 5 back + 2 tint previews (r0 & r4 Crimson/Emerald)
    cols = 12
    w = label_w + cols * cell_w + 16
    h = 36 + len(rows) * cell_h + 16
    sheet = Image.new("RGBA", (w, h), (34, 42, 34, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text(
        (label_w + 8, 10),
        "FRONT R0..R4 (Stufe 1..5)                      |   BACK R0..R4                                  |  TINT T1/T5",
        fill=(242, 234, 208, 255),
    )

    for ri, (fac, cls) in enumerate(rows):
        y0 = 36 + ri * cell_h
        draw.line([(0, y0 - 2), (w, y0 - 2)], fill=(60, 72, 58, 255), width=1)
        draw.text((8, y0 + 28), f"{fac}", fill=(245, 224, 150, 255))
        draw.text((8, y0 + 46), f"{cls}", fill=(220, 228, 215, 255))

        items = grouped[(fac, cls)]
        for r in range(5):
            # Front
            im_f = items.get((r, "front"))
            if im_f:
                s = min((cell_w - 8) / im_f.width, (cell_h - 24) / im_f.height)
                sz = (max(1, round(im_f.width * s)), max(1, round(im_f.height * s)))
                cd = im_f.resize(sz, Image.LANCZOS)
                cx = label_w + r * cell_w + (cell_w - sz[0]) // 2
                cy = y0 + cell_h - 18 - sz[1]
                sheet.alpha_composite(cd, (cx, cy))
                c_val = covs[(fac, cls, r, "front")] * 100
                col = (155, 235, 165, 255) if c_val >= 4.0 else (255, 110, 110, 255)
                draw.text((label_w + r * cell_w + 6, y0 + cell_h - 15), f"r{r} {c_val:.0f}%", fill=col)

            # Back
            im_b = items.get((r, "back"))
            if im_b:
                s = min((cell_w - 8) / im_b.width, (cell_h - 24) / im_b.height)
                sz = (max(1, round(im_b.width * s)), max(1, round(im_b.height * s)))
                cd = im_b.resize(sz, Image.LANCZOS)
                cx = label_w + (5 + r) * cell_w + (cell_w - sz[0]) // 2
                cy = y0 + cell_h - 18 - sz[1]
                sheet.alpha_composite(cd, (cx, cy))
                c_val = covs[(fac, cls, r, "back")] * 100
                col = (155, 235, 165, 255) if c_val >= 4.0 else (255, 110, 110, 255)
                draw.text((label_w + (5 + r) * cell_w + 6, y0 + cell_h - 15), f"b{r} {c_val:.0f}%", fill=col)

        # Tint checks: R0 crimson & R4 emerald
        for ti, (trank, tint_rgb, lbl) in enumerate((
            (0, (229, 83, 75), "T1#red"),
            (4, (62, 201, 133), "T5#grn"),
        )):
            src_im = items.get((trank, "front"))
            if src_im:
                tinted = _tint_preview(src_im, tint_rgb)
                s = min((cell_w - 8) / tinted.width, (cell_h - 24) / tinted.height)
                sz = (max(1, round(tinted.width * s)), max(1, round(tinted.height * s)))
                cd = tinted.resize(sz, Image.LANCZOS)
                cx = label_w + (10 + ti) * cell_w + (cell_w - sz[0]) // 2
                cy = y0 + cell_h - 18 - sz[1]
                sheet.alpha_composite(cd, (cx, cy))
                draw.text((label_w + (10 + ti) * cell_w + 6, y0 + cell_h - 15), lbl, fill=tint_rgb + (255,))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    print(f"🖼️  Saved soldier rank cutout QA sheet -> {out_path} ({w}x{h})")


def _find_latest_raw(raw_dir: Path, faction: str, cls: str) -> Optional[Path]:
    pat = re.compile(rf"^{re.escape(faction)}_{re.escape(cls)}_ranks_\d+\.(jpg|jpeg|png|webp)$")
    matches = [p for p in raw_dir.iterdir() if p.is_file() and pat.match(p.name)]
    if not matches:
        return None
    return max(matches, key=lambda p: p.stat().st_mtime)


def main() -> int:
    ap = argparse.ArgumentParser(description="Extract 5-tier soldier cutouts from 2x5 magenta sheets.")
    ap.add_argument("--raw-dir", type=Path, default=None, help="Directory with <faction>_<class>_ranks_*.jpg")
    ap.add_argument("--sheet", nargs=3, action="append", metavar=("FACTION", "CLASS", "PATH"))
    ap.add_argument("--out-root", type=Path, default=UNITS_ART_ROOT)
    ap.add_argument("--qa", type=Path, default=None)
    args = ap.parse_args()

    jobs: List[Tuple[str, str, Path]] = []
    if args.sheet:
        for fac, cls, pstr in args.sheet:
            jobs.append((fac, cls, Path(pstr)))
    if args.raw_dir:
        for fac in FACTIONS:
            for cls in CLASSES:
                found = _find_latest_raw(args.raw_dir, fac, cls)
                if found:
                    jobs.append((fac, cls, found))

    if not jobs:
        print("No input sheets found.", file=sys.stderr)
        return 1

    all_records: List[Dict] = []
    low_tunic: List[str] = []
    for fac, cls, p in jobs:
        print(f"Extracting {fac}/{cls} from {p.name}...")
        recs = extract_sheet(fac, cls, p, args.out_root)
        all_records.extend(recs)
        for rec in recs:
            if rec["tunicCov"] < 0.04:
                low_tunic.append(f"{fac}/{cls}_r{rec['rank']}_{rec['dir']} ({rec['tunicCov']*100:.1f}%)")

    if args.qa:
        render_qa_sheet(all_records, args.qa)

    if low_tunic:
        print("WARNING: low cobalt-blue tunic coverage:", ", ".join(low_tunic), file=sys.stderr)
        return 2
    print(f"✅ Extracted {len(all_records)} cutouts across {len(jobs)} sheets with >= 4% tunic coverage.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
