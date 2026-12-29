#!/usr/bin/env python3
"""
Build all `@2x` soldier rank sprite atlases + UI soldier portrait sheets across all 6 playable tribes:
  - Re-synthesizes all 9 base roles + 8 ranked soldier roles (`swordsman_r1..r4`, `archer_r1..r4`)
    into `art_src/painted/walk_frames_v2/{faction}/` (gitignored cache).
  - Re-packs the 4 base unit atlases per faction (`units_{faction}_{,tunic_,walk_,walk_tunic_}atlas`,
    preserving exact `150` + `540` frame counts).
  - Packs 4 new lazy-loaded ranked soldier atlases per faction (`<= 1420 KB` mobile budget):
      * `assets/sprites/soldiers_{faction}_atlas.{webp,json}` (144 frames)
      * `assets/sprites/soldiers_{faction}_tunic_atlas.{webp,json}` (144 frames)
      * `assets/sprites/soldiers_{faction}_walk_atlas.{webp,json}` (480 frames)
      * `assets/sprites/soldiers_{faction}_walk_tunic_atlas.{webp,json}` (480 frames)
  - Compiles `assets/ui/soldier_portraits_{faction}.{webp,json}` (`5×2` @ `96×96 px`, `<= 128 KB`).

Usage:
  python3 scripts/iso_sprites/build_soldier_rank_atlases.py
  python3 scripts/iso_sprites/build_soldier_rank_atlases.py --faction romans
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from animate_settlers import (
    SOLDIER_RANK_ROLES,
    build_soldier_rank_non_walk_frames_with_tunics,
    split_player_tunic,
)
from build_painted_atlases import (
    ALL_BUILDING_FACTIONS,
    MAX_SHEET_HEIGHT,
    OUT_DIR as SPRITES_OUT_DIR,
    build_faction_unit_atlases,
    build_faction_walk_atlases,
)
from synthesize_full_walk_cycles import (
    ALL_ROLES,
    CANONICAL_DIRS,
    FRAME_COUNT,
    UNIT_ART_ROOT,
    WALK_SYNTH_DIR,
    synthesize_role,
)

ROOT = THIS_DIR.parents[1]
UI_OUT_DIR = ROOT / "assets" / "ui"
MAX_SOLDIER_BYTES = 1420 * 1024
MAX_PORTRAIT_BYTES = 128 * 1024
PORTRAIT_TILE = 96

FACTION_PORTRAIT_HEX: Dict[str, str] = {
    "romans": "#e5534b",
    "vikings": "#4ea1ff",
    "incas": "#2db87a",
    "egyptians": "#e8b838",
    "ottomans": "#c93b6b",
    "greeks": "#3b9ed8",
}

RANK_BORDER_RGB: Tuple[Tuple[int, int, int], ...] = (
    (118, 126, 138),  # T1 iron
    (194, 134, 72),   # T2 bronze
    (196, 208, 222),  # T3 silver
    (234, 188, 72),   # T4 gold
    (255, 224, 114),  # T5 royal
)


def _hex_rgb(hx: str) -> Tuple[int, int, int]:
    h = hx.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _pack_with_ladder(
    name: str,
    sprites: Dict[str, Image.Image],
    max_width: int = 2048,
    max_bytes: int = MAX_SOLDIER_BYTES,
) -> Tuple[int, int, int]:
    SPRITES_OUT_DIR.mkdir(parents=True, exist_ok=True)
    pad = 4
    ordered = sorted(sprites.items(), key=lambda kv: (-kv[1].height, -kv[1].width, kv[0]))

    x, y, row_h = pad, pad, 0
    placements: Dict[str, Tuple[int, int, int, int]] = {}
    sheet_w = 0
    for key, im in ordered:
        w, h = im.size
        if x + w + pad > max_width:
            x = pad
            y += row_h + pad
            row_h = 0
        placements[key] = (x, y, w, h)
        x += w + pad
        row_h = max(row_h, h)
        sheet_w = max(sheet_w, x)

    sheet_h = y + row_h + pad
    sheet_w = ((sheet_w + 3) // 4) * 4
    sheet_h = ((sheet_h + 3) // 4) * 4
    if sheet_h > MAX_SHEET_HEIGHT:
        raise RuntimeError(f"{name} height {sheet_h} exceeds {MAX_SHEET_HEIGHT}")

    atlas = Image.new("RGBA", (sheet_w, sheet_h), (0, 0, 0, 0))
    json_frames = {}
    for key, (px, py, w, h) in placements.items():
        atlas.paste(sprites[key], (px, py))
        json_frames[key] = {
            "frame": {"x": px, "y": py, "w": w, "h": h},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": w, "h": h},
            "sourceSize": {"w": w, "h": h},
        }

    webp_name = f"{name}.webp"
    webp_path = SPRITES_OUT_DIR / webp_name
    json_path = SPRITES_OUT_DIR / f"{name}.json"

    used_q = 86
    for q in (86, 82, 78, 74, 70, 66, 62):
        used_q = q
        atlas.save(webp_path, format="WEBP", quality=q, method=5)
        if webp_path.stat().st_size <= max_bytes:
            break
    size = webp_path.stat().st_size
    if size > 1536 * 1024:
        raise RuntimeError(f"{name}.webp exceeded 1536 KB mobile budget ({size/1024:.1f} KB at q={used_q})")

    manifest = {
        "frames": json_frames,
        "meta": {
            "app": "S4WN v3.2 Painterly Soldier Rank Pipeline",
            "version": "3.2",
            "image": webp_name,
            "format": "RGBA8888",
            "size": {"w": sheet_w, "h": sheet_h},
            "scale": "2",
        },
    }
    json_path.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    return len(sprites), size, used_q


def _load_soldier_rank_walks(
    faction: str,
    walk_dir: Path,
) -> Tuple[Dict[str, Image.Image], Dict[str, Image.Image]]:
    frames: Dict[str, Image.Image] = {}
    tunic_frames: Dict[str, Image.Image] = {}
    for role in SOLDIER_RANK_ROLES:
        for d in CANONICAL_DIRS:
            for f in range(FRAME_COUNT):
                fpath = walk_dir / role / f"{d}_{f}.webp"
                tpath = walk_dir / role / f"{d}_{f}_tunic.webp"
                if not fpath.exists() or not tpath.exists():
                    raise FileNotFoundError(f"Missing walk frame: {fpath}")
                k = f"{faction}_{role}_walk_{d}_{f}"
                frames[k] = Image.open(fpath).convert("RGBA")
                tunic_frames[f"{k}_tunic"] = Image.open(tpath).convert("RGBA")
    return frames, tunic_frames


def _build_portrait_tile(cutout_path: Path, tint_rgb: Tuple[int, int, int], rank: int) -> Image.Image:
    sz = PORTRAIT_TILE
    # Soft warm-bronze radial medallion vignette background
    yy, xx = np.mgrid[0:sz, 0:sz].astype(np.float32)
    cx, cy = (sz - 1) * 0.5, sz * 0.52
    rad = np.sqrt(((xx - cx) / (sz * 0.56)) ** 2 + ((yy - cy) / (sz * 0.58)) ** 2)
    t = np.clip(rad, 0.0, 1.0)
    # Warm parchment-bronze inner glow fading into deep espresso corner vignette
    r_bg = 64.0 * (1.0 - t) + 22.0 * t + rank * 4.0 * (1.0 - t)
    g_bg = 48.0 * (1.0 - t) + 16.0 * t + rank * 3.0 * (1.0 - t)
    b_bg = 30.0 * (1.0 - t) + 11.0 * t
    bg_arr = np.dstack([
        np.clip(r_bg, 0, 255),
        np.clip(g_bg, 0, 255),
        np.clip(b_bg, 0, 255),
        np.full((sz, sz), 255.0),
    ]).astype(np.uint8)
    tile = Image.fromarray(bg_arr, "RGBA")

    im = Image.open(cutout_path).convert("RGBA")
    base, tunic = split_player_tunic(im)
    tinted = base.copy()
    ta = np.asarray(tunic, dtype=np.float32)
    ta[..., 0] *= tint_rgb[0] / 255.0
    ta[..., 1] *= tint_rgb[1] / 255.0
    ta[..., 2] *= tint_rgb[2] / 255.0
    tinted.alpha_composite(Image.fromarray(np.clip(ta, 0, 255).astype(np.uint8), "RGBA"))

    # Tight portrait framing focusing on head, helmet/plume, shoulders & weapon/shield silhouette
    scale = min((sz - 8) / tinted.width, (sz - 6) / tinted.height)
    nw = max(1, round(tinted.width * scale))
    nh = max(1, round(tinted.height * scale))
    resized = tinted.resize((nw, nh), Image.LANCZOS)
    px = (sz - nw) // 2
    py = sz - 3 - nh
    tile.alpha_composite(resized, (px, py))

    # Crisp subtle rank-tiered frame inset
    bcol = RANK_BORDER_RGB[rank]
    draw = ImageDraw.Draw(tile, "RGBA")
    draw.rectangle((1, 1, sz - 2, sz - 2), outline=bcol + (185,), width=2)
    return tile


def build_soldier_portrait_sheet(faction: str) -> Tuple[Path, int]:
    UI_OUT_DIR.mkdir(parents=True, exist_ok=True)
    cols, rows = 5, 2
    sheet = Image.new("RGBA", (cols * PORTRAIT_TILE, rows * PORTRAIT_TILE), (0, 0, 0, 0))
    tint_rgb = _hex_rgb(FACTION_PORTRAIT_HEX[faction])
    art_dir = UNIT_ART_ROOT / faction
    frames_meta: Dict[str, dict] = {}

    for row_idx, cls in enumerate(("swordsman", "archer")):
        for rank in range(5):
            suffix = "" if rank == 0 else f"_r{rank}"
            cut_path = art_dir / f"{cls}{suffix}_front.webp"
            tile = _build_portrait_tile(cut_path, tint_rgb, rank)
            px = rank * PORTRAIT_TILE
            py = row_idx * PORTRAIT_TILE
            sheet.paste(tile, (px, py))
            frames_meta[f"{faction}_{cls}_r{rank}"] = {
                "frame": {"x": px, "y": py, "w": PORTRAIT_TILE, "h": PORTRAIT_TILE},
                "col": rank,
                "row": row_idx,
            }

    webp_path = UI_OUT_DIR / f"soldier_portraits_{faction}.webp"
    json_path = UI_OUT_DIR / f"soldier_portraits_{faction}.json"
    used_q = 86
    for q in (86, 82, 78, 74, 70, 65, 60):
        used_q = q
        sheet.save(webp_path, format="WEBP", quality=q, method=5)
        if webp_path.stat().st_size <= MAX_PORTRAIT_BYTES:
            break
    size = webp_path.stat().st_size
    if size > MAX_PORTRAIT_BYTES:
        raise RuntimeError(f"{webp_path.name} exceeded 128 KB ({size/1024:.1f} KB)")

    json_path.write_text(
        json.dumps(
            {
                "frames": frames_meta,
                "meta": {
                    "image": webp_path.name,
                    "grid": {"cols": cols, "rows": rows, "tileSize": PORTRAIT_TILE},
                    "size": {"w": sheet.width, "h": sheet.height},
                    "quality": used_q,
                },
            },
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    print(f"  [ui] {webp_path.name}: {size/1024:.1f} KB (q={used_q})")
    return webp_path, size


def build_faction(faction: str) -> None:
    print(f"\n=== Building unit & soldier rank atlases for {faction} ===", flush=True)
    art_dir = UNIT_ART_ROOT / faction
    walk_dir = WALK_SYNTH_DIR / faction
    walk_dir.mkdir(parents=True, exist_ok=True)

    # 1. Re-synthesize all 9 base roles (ensures fresh Rank 0 swordsman/archer walk frames!)
    for role in ALL_ROLES:
        synthesize_role(role, walk_dir, unit_art_dir=art_dir)
    # 2. Synthesize 8 ranked soldier roles (swordsman_r1..r4, archer_r1..r4)
    for role in SOLDIER_RANK_ROLES:
        synthesize_role(role, walk_dir, unit_art_dir=art_dir)

    # 3. Re-pack 4 base unit atlases (150 + 540 exact parity!)
    uf, utf = build_faction_unit_atlases(faction)
    wf, wtf = build_faction_walk_atlases(faction, walk_dir=walk_dir)
    for name, sprites in (
        (f"units_{faction}_atlas", uf),
        (f"units_{faction}_tunic_atlas", utf),
        (f"units_{faction}_walk_atlas", wf),
        (f"units_{faction}_walk_tunic_atlas", wtf),
    ):
        n, sz, q = _pack_with_ladder(name, sprites)
        print(f"  [pack] {name}: {n} frames, {sz/1024:.1f} KB (q={q})", flush=True)

    # 4. Pack 4 new lazy-loaded soldier rank atlases (144 + 480 frames!)
    raw_sf, raw_stf = build_soldier_rank_non_walk_frames_with_tunics(art_dir)
    sf = {f"{faction}_{k}": v for k, v in raw_sf.items()}
    stf = {f"{faction}_{k}": v for k, v in raw_stf.items()}
    swf, swtf = _load_soldier_rank_walks(faction, walk_dir)
    for name, sprites in (
        (f"soldiers_{faction}_atlas", sf),
        (f"soldiers_{faction}_tunic_atlas", stf),
        (f"soldiers_{faction}_walk_atlas", swf),
        (f"soldiers_{faction}_walk_tunic_atlas", swtf),
    ):
        n, sz, q = _pack_with_ladder(name, sprites)
        print(f"  [pack] {name}: {n} frames, {sz/1024:.1f} KB (q={q})", flush=True)

    # 5. Build 5×2 faction UI soldier portrait sheet
    build_soldier_portrait_sheet(faction)


def main() -> int:
    ap = argparse.ArgumentParser(description="Build @2x soldier rank atlases and UI portrait sheets.")
    ap.add_argument("--faction", choices=ALL_BUILDING_FACTIONS, default=None)
    args = ap.parse_args()

    factions = [args.faction] if args.faction else list(ALL_BUILDING_FACTIONS)
    for fac in factions:
        build_faction(fac)
    print("\n✅ All soldier rank atlases & UI portrait sheets built cleanly.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
