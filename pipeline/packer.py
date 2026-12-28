#!/usr/bin/env python3
"""
Studio Asset Pipeline v4 — Row-Shelf Sharded PixiJS 8 Atlas Packer

Packs trimmed `@3x` sprites into mobile-budget WebP + JSON atlases under
`assets/sprites/`:
  - buildings_{faction}_v4_{idx}_atlas.{webp,json}
  - units_{faction}_v4_{idx}_atlas.{webp,json}
  - units_{faction}_v4_{idx}_tunic_atlas.{webp,json} (1:1 aligned!)

Automatically shards whenever dimensions exceed 2048x2048 OR WebP exceeds
1,420 KB, removes stale higher-index shards, and writes `v4_manifest.json`.
"""

from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "assets" / "sprites"


def _encode_webp_fit(
    img: Image.Image,
    max_bytes: int,
    qualities: List[int],
) -> Tuple[bytes, int]:
    last_data = b""
    last_q = qualities[-1]
    for q in qualities:
        buf = io.BytesIO()
        img.save(buf, format="WEBP", quality=q, method=5)
        data = buf.getvalue()
        last_data = data
        last_q = q
        if len(data) <= max_bytes:
            return data, q
    return last_data, last_q


def _layout_shelf(
    items: List[Dict[str, Any]],
    max_w: int,
    max_h: int,
    pad: int,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], int, int]:
    """Pack as many sorted items as fit inside (max_w, max_h); return (placed, leftover, W, H)."""
    placed: List[Dict[str, Any]] = []
    leftover: List[Dict[str, Any]] = []
    cx, cy, row_h = pad, pad, 0
    used_w = 0

    for item in items:
        w, h = item["image"].size
        if cx + w + pad > max_w:
            cx = pad
            cy += row_h + pad
            row_h = 0
        if cy + h + pad > max_h or w + pad * 2 > max_w:
            leftover.append(item)
            continue
        placed.append({**item, "px": cx, "py": cy, "pw": w, "ph": h})
        cx += w + pad
        row_h = max(row_h, h)
        used_w = max(used_w, cx)

    used_h = cy + row_h + pad
    # Round up to even dimensions
    sheet_w = min(max_w, max(64, (used_w + 3) & ~3))
    sheet_h = min(max_h, max(64, (used_h + 3) & ~3))
    return placed, leftover, sheet_w, sheet_h


def _write_atlas_pair(
    sheet_name: str,
    placed: List[Dict[str, Any]],
    sheet_w: int,
    sheet_h: int,
    scale: int,
    use_tunic: bool,
    max_bytes: int,
    qualities: List[int],
) -> Tuple[Path, Path, int, int]:
    canvas = Image.new("RGBA", (sheet_w, sheet_h), (0, 0, 0, 0))
    frames_meta: Dict[str, Any] = {}
    for p in placed:
        img = p["tunic"] if use_tunic else p["image"]
        if img is None:
            continue
        canvas.paste(img, (p["px"], p["py"]))
        fk = f"{p['key']}_tunic" if use_tunic else p["key"]
        frames_meta[fk] = {
            "frame": {"x": p["px"], "y": p["py"], "w": p["pw"], "h": p["ph"]},
            "rotated": False,
            "trimmed": bool(p["trimmed"]),
            "spriteSourceSize": p["spriteSourceSize"],
            "sourceSize": p["sourceSize"],
            "anchor": {"x": p["ax"], "y": p["ay"]},
        }

    data, used_q = _encode_webp_fit(canvas, max_bytes, qualities)
    webp_path = OUT_DIR / f"{sheet_name}.webp"
    json_path = OUT_DIR / f"{sheet_name}.json"
    webp_path.write_bytes(data)

    payload = {
        "frames": frames_meta,
        "meta": {
            "app": "sce-studio-pipeline-v4",
            "version": "4.0.0",
            "image": f"{sheet_name}.webp",
            "format": "RGBA8888",
            "size": {"w": sheet_w, "h": sheet_h},
            "scale": str(scale),
        },
    }
    json_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return webp_path, json_path, len(data), used_q


def pack_sharded_group(
    base_prefix: str,
    items: List[Dict[str, Any]],
    atlas_cfg: Dict[str, Any],
    scale: int,
    with_tunic: bool = False,
) -> List[Dict[str, Any]]:
    """
    Pack items into 1..N sharded atlases respecting BOTH max dimension and WebP byte budget.
    Deletes stale higher-index shards left over from previous builds.
    """
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    max_w = int(atlas_cfg.get("maxSheetWidth", 2048))
    max_h = int(atlas_cfg.get("maxSheetHeight", 2048))
    max_bytes = int(atlas_cfg.get("maxSheetBytes", 1420 * 1024))
    pad = int(atlas_cfg.get("padding", 4))
    qualities = list(atlas_cfg.get("webpQualities", [88, 84, 80, 76, 72, 68]))

    # Sort tallest first for dense shelf packing
    remaining = sorted(items, key=lambda it: (-it["image"].size[1], it["key"]))
    shards: List[Dict[str, Any]] = []
    shard_idx = 0

    while remaining:
        placed, leftover, sw, sh = _layout_shelf(remaining, max_w, max_h, pad)
        if not placed:
            raise RuntimeError(f"Frame {remaining[0]['key']} exceeds max atlas dimensions {max_w}x{max_h}")

        # Verify byte budget; if still over budget at lowest quality, split chunk in half
        sheet_name = f"{base_prefix}_{shard_idx}_atlas"
        canvas_test = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
        for p in placed:
            canvas_test.paste(p["image"], (p["px"], p["py"]))
        encoded, _ = _encode_webp_fit(canvas_test, max_bytes, qualities)
        if len(encoded) > max_bytes and len(placed) > 1:
            half = max(1, len(placed) // 2)
            # Re-pack smaller subset
            sub_items = [it for it in remaining if it["key"] in {x["key"] for x in placed[:half]}]
            rest_items = [it for it in remaining if it["key"] not in {x["key"] for x in placed[:half]}]
            placed, sub_left, sw, sh = _layout_shelf(sub_items, max_w, max_h, pad)
            leftover = sub_left + rest_items

        webp_p, json_p, byte_sz, q_used = _write_atlas_pair(
            sheet_name, placed, sw, sh, scale, False, max_bytes, qualities,
        )
        entry: Dict[str, Any] = {
            "name": sheet_name,
            "json": f"/sprites/{json_p.name}",
            "image": f"/sprites/{webp_p.name}",
            "bytes": byte_sz,
            "quality": q_used,
            "width": sw,
            "height": sh,
            "frameCount": len(placed),
        }
        if with_tunic:
            t_name = f"{base_prefix}_{shard_idx}_tunic_atlas"
            tw_p, tj_p, t_bytes, t_q = _write_atlas_pair(
                t_name, placed, sw, sh, scale, True, max_bytes, qualities,
            )
            entry["tunicJson"] = f"/sprites/{tj_p.name}"
            entry["tunicImage"] = f"/sprites/{tw_p.name}"
            entry["tunicBytes"] = t_bytes
            entry["tunicQuality"] = t_q

        print(f"  [pack] {sheet_name}: {len(placed)} frames, {sw}x{sh}, {byte_sz/1024:.1f} KB (q={q_used})")
        shards.append(entry)
        remaining = leftover
        shard_idx += 1

    # Remove stale higher-index shards
    for stale in sorted(OUT_DIR.glob(f"{base_prefix}_*_atlas.*")):
        stem = stale.name
        parts = stem.replace(f"{base_prefix}_", "").split("_")
        if parts and parts[0].isdigit() and int(parts[0]) >= shard_idx:
            stale.unlink()
            print(f"  [clean] Removed stale shard {stale.name}")

    return shards


def write_v4_manifest(manifest: Dict[str, Any]) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / "v4_manifest.json"
    out.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return out
