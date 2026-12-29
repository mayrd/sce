#!/usr/bin/env python3
"""
SCE — Reusable Faction Building Guild-Sign & Build-Menu Icon Compiler

Reads `scripts/iso_sprites/building_icons_spec.json`, composites each painterly
craft motif (`art_src/icons/overrides/{faction}/{id}.png` ->
`art_src/icons/motifs/{id}.png` -> procedural painterly fallback) into each
tribe's ornate plaque frame (`art_src/icons/frames/{faction}.png`), and emits:

  1. assets/ui/building_icons_{faction}.webp  (<= 115 KB, 8x5 grid @ 96x96 tiles)
  2. assets/ui/building_icons_{faction}.json  (metadata + tile coords)
  3. src/ui/BuildingIconRegistry.ts           (pure TS lookup registry, Pixi/DOM-free)

Usage:
  /usr/bin/python3 scripts/iso_sprites/build_building_icons.py
  /usr/bin/python3 scripts/iso_sprites/build_building_icons.py --qa <path.png>
"""

from __future__ import annotations

import argparse
import io
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

THIS_DIR = Path(__file__).resolve().parent
ROOT = THIS_DIR.parents[1]
SPEC_PATH = THIS_DIR / "building_icons_spec.json"
FRAMES_DIR = ROOT / "art_src" / "icons" / "frames"
MOTIFS_DIR = ROOT / "art_src" / "icons" / "motifs"
OVERRIDES_DIR = ROOT / "art_src" / "icons" / "overrides"
OUT_UI_DIR = ROOT / "assets" / "ui"
OUT_TS_PATH = ROOT / "src" / "ui" / "BuildingIconRegistry.ts"

MAX_SHEET_BYTES = 115 * 1024  # Safely under 128 KB validate_assets.mjs UI WebP budget
WORK_SIZE = 256


def _hex_rgb(hx: str) -> Tuple[int, int, int]:
    s = hx.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))


def _render_procedural_fallback(shape: str, colors: List[str]) -> Image.Image:
    """Supersampled painterly fallback emblem so newly added building IDs always compile."""
    c0 = _hex_rgb(colors[0]) if colors else (216, 174, 88)
    c1 = _hex_rgb(colors[1]) if len(colors) > 1 else (130, 100, 68)
    outline = (42, 26, 16, 255)
    im = Image.new("RGBA", (WORK_SIZE, WORK_SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if shape in ("house", "castle", "tower"):
        d.rectangle([72, 112, 184, 206], fill=(*c0, 255), outline=outline, width=8)
        d.polygon([(52, 118), (128, 48), (204, 118)], fill=(*c1, 255), outline=outline)
        d.rectangle([110, 152, 146, 206], fill=(72, 46, 26, 255), outline=outline, width=5)
    elif shape in ("ore", "stone"):
        d.polygon([(58, 176), (76, 98), (138, 66), (196, 112), (186, 184)], fill=(*c0, 255), outline=outline)
        d.polygon([(76, 98), (138, 66), (134, 128), (82, 134)], fill=(*c1, 210))
    elif shape in ("drop", "goblet", "jug"):
        d.ellipse([78, 96, 178, 206], fill=(*c0, 255), outline=outline, width=8)
        d.polygon([(128, 42), (92, 116), (164, 116)], fill=(*c0, 255), outline=outline)
    else:
        # Clean heraldic diamond medallion fallback
        d.polygon([(128, 44), (208, 128), (128, 212), (48, 128)], fill=(*c0, 255), outline=outline)
        d.ellipse([90, 90, 166, 166], fill=(*c1, 255), outline=outline, width=6)
    return im


def _apply_harmony(motif: Image.Image, tint_rgb: List[int], tint_strength: float) -> Image.Image:
    """Apply subtle warm faction harmony + crisp contrast boost for readability at small sizes."""
    m = motif.convert("RGBA")
    rgb = np.asarray(m, dtype=np.float32)
    alpha = rgb[..., 3:4] / 255.0
    if tint_strength > 0.0:
        t = np.array(tint_rgb, dtype=np.float32)[None, None, :]
        # Gentle multiply/mix tint keeping luminance bright
        tinted = rgb[..., :3] * (0.65 + 0.35 * (t / 255.0))
        rgb[..., :3] = rgb[..., :3] * (1.0 - tint_strength) + tinted * tint_strength
    out = Image.fromarray(np.dstack([np.clip(rgb[..., :3], 0, 255), np.clip(alpha * 255.0, 0, 255)]).astype(np.uint8), "RGBA")
    out = ImageEnhance.Contrast(out).enhance(1.06)
    out = ImageEnhance.Sharpness(out).enhance(1.10)
    return out


def _composite_guild_sign(
    frame: Image.Image,
    motif: Image.Image,
    fac_cfg: Dict[str, Any],
    tile_size: int,
) -> Image.Image:
    canvas = frame.convert("RGBA").copy()
    fw, fh = canvas.size
    ix0, iy0, ix1, iy1 = fac_cfg["interiorBox"]
    box_w = (ix1 - ix0) * fw
    box_h = (iy1 - iy0) * fh
    cx = (ix0 + ix1) * 0.5 * fw
    cy = (iy0 + iy1) * 0.5 * fh
    scale_fit = float(fac_cfg.get("motifScale", 0.90))

    # Crop tight to alpha so every motif fills the same visual proportion inside the shield
    bbox = motif.getchannel("A").point(lambda v: 255 if v > 14 else 0).getbbox()
    trimmed = motif.crop(bbox) if bbox else motif
    tw, th = trimmed.size
    s = min((box_w * scale_fit) / max(1, tw), (box_h * scale_fit) / max(1, th))
    nw = max(1, int(round(tw * s)))
    nh = max(1, int(round(th * s)))
    sized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)
    sized = _apply_harmony(sized, fac_cfg.get("tintRgb", [255, 255, 255]), float(fac_cfg.get("tintStrength", 0.0)))

    px = int(round(cx - nw * 0.5))
    py = int(round(cy - nh * 0.5))

    # Subtle carved-relief drop shadow behind the motif
    sr, sg, sb, sa = fac_cfg.get("shadowColor", [24, 12, 8, 170])
    sh_alpha = sized.getchannel("A").filter(ImageFilter.GaussianBlur(radius=4.0))
    sh_alpha = sh_alpha.point(lambda a: int(round((a / 255.0) * sa)))
    shadow = Image.new("RGBA", sized.size, (sr, sg, sb, 0))
    shadow.putalpha(sh_alpha)
    canvas.alpha_composite(shadow, (px + 2, py + 5))

    # Paste crisp motif inside frame
    canvas.alpha_composite(sized, (px, py))

    # Downsample cleanly to tile_size with subtle unsharp polish for HUD crispness
    out = canvas.resize((tile_size, tile_size), Image.Resampling.LANCZOS)
    out = out.filter(ImageFilter.UnsharpMask(radius=0.7, percent=38, threshold=4))
    return out


def _save_webp_budgeted(img: Image.Image, out_path: Path, max_bytes: int = MAX_SHEET_BYTES) -> Tuple[int, int]:
    best_data: Optional[bytes] = None
    best_q = 88
    for q in (88, 84, 80, 76, 72, 68, 64, 60):
        buf = io.BytesIO()
        img.save(buf, format="WEBP", quality=q, method=6, exact=False)
        data = buf.getvalue()
        best_data, best_q = data, q
        if len(data) <= max_bytes:
            break
    if best_data is None:
        raise RuntimeError(f"Failed encoding {out_path}")
    if len(best_data) > max_bytes:
        raise RuntimeError(f"{out_path.name} exceeded budget: {len(best_data)} bytes > {max_bytes}")
    out_path.write_bytes(best_data)
    return len(best_data), best_q


def _load_motif(icon_entry: Dict[str, Any], faction: str) -> Image.Image:
    icon_id = icon_entry["id"]
    ov = OVERRIDES_DIR / faction / f"{icon_id}.png"
    if ov.exists():
        return Image.open(ov).convert("RGBA")
    shared = MOTIFS_DIR / f"{icon_id}.png"
    if shared.exists():
        return Image.open(shared).convert("RGBA")
    return _render_procedural_fallback(
        icon_entry.get("fallbackShape", "diamond"),
        icon_entry.get("fallbackColors", ["#d8ae58", "#826444"]),
    )


def _generate_ts_registry(spec: Dict[str, Any]) -> None:
    cols = int(spec["grid"]["cols"])
    rows = int(spec["grid"]["rows"])
    tile_size = int(spec["grid"]["tileSize"])
    icons = spec["icons"]

    lines: List[str] = [
        "/**",
        " * SCE — Faction Building Guild-Sign Icon Registry (Pure, Pixi/DOM-Free)",
        " *",
        " * AUTO-GENERATED by `scripts/iso_sprites/build_building_icons.py`",
        " * from `scripts/iso_sprites/building_icons_spec.json`.",
        " */",
        "",
        "import { BuildingType } from '../economy/types';",
        "import type { PlayableNation, SpriteBuildingNation } from '../app/AssetManifest';",
        "import type { DecorationTier } from '../game/Decorations';",
        "",
        "export type BuildingIconId =",
    ]
    for i, entry in enumerate(icons):
        sep = ";" if i == len(icons) - 1 else ""
        lines.append(f"  | '{entry['id']}'{sep}")

    lines.extend([
        "",
        "export const BUILDING_ICON_GRID = {",
        f"  cols: {cols},",
        f"  rows: {rows},",
        f"  tileSize: {tile_size},",
        "} as const;",
        "",
        "export const BUILDING_ICON_INDEX: Readonly<Record<BuildingIconId, { col: number; row: number }>> = {",
    ])
    for idx, entry in enumerate(icons):
        lines.append(f"  {entry['id']}: {{ col: {idx % cols}, row: {idx // cols} }},")
    lines.extend(["};", ""])

    lines.append("const BUILDING_TYPE_ICON_MAP: Readonly<Partial<Record<BuildingType, BuildingIconId>>> = {")
    for bt_name, icon_id in spec["buildingTypeMap"].items():
        lines.append(f"  [BuildingType.{bt_name}]: '{icon_id}',")
    lines.extend(["};", ""])

    lines.append("const FACTION_BUILDING_TYPE_OVERRIDES: Readonly<Partial<Record<PlayableNation, Readonly<Partial<Record<BuildingType, BuildingIconId>>>>>> = {")
    for fac, mapping in spec.get("factionBuildingTypeOverrides", {}).items():
        lines.append(f"  {fac}: {{")
        for bt_name, icon_id in mapping.items():
            lines.append(f"    [BuildingType.{bt_name}]: '{icon_id}',")
        lines.append("  },")
    lines.extend(["};", ""])

    lines.append("const BUILDING_SPRITE_ICON_MAP: Readonly<Record<string, BuildingIconId>> = {")
    for skey, icon_id in spec["buildingSpriteMap"].items():
        lines.append(f"  {skey}: '{icon_id}',")
    lines.extend(["};", ""])

    lines.append("const FACTION_SPRITE_OVERRIDES: Readonly<Partial<Record<SpriteBuildingNation, Readonly<Record<string, BuildingIconId>>>>> = {")
    for fac, mapping in spec.get("factionSpriteOverrides", {}).items():
        lines.append(f"  {fac}: {{")
        for skey, icon_id in mapping.items():
            lines.append(f"    {skey}: '{icon_id}',")
        lines.append("  },")
    lines.extend(["};", ""])

    lines.append("const DECORATION_ICON_MAP: Readonly<Record<DecorationTier, BuildingIconId>> = {")
    for tier, icon_id in spec["decorationTierMap"].items():
        lines.append(f"  {tier}: '{icon_id}',")
    lines.extend(["};", ""])

    lines.extend([
        "export function resolveBuildingIconId(kind: BuildingType, nation?: PlayableNation): BuildingIconId {",
        "  if (nation) {",
        "    const ov = FACTION_BUILDING_TYPE_OVERRIDES[nation]?.[kind];",
        "    if (ov) return ov;",
        "  }",
        "  return BUILDING_TYPE_ICON_MAP[kind] ?? 'residence_s';",
        "}",
        "",
        "export function resolveDecorationIconId(tier: DecorationTier): BuildingIconId {",
        "  return DECORATION_ICON_MAP[tier];",
        "}",
        "",
        "export function resolveBuildingSpriteIconId(spriteSuffix: string, faction: SpriteBuildingNation): BuildingIconId {",
        "  const ov = FACTION_SPRITE_OVERRIDES[faction]?.[spriteSuffix];",
        "  if (ov) return ov;",
        "  return BUILDING_SPRITE_ICON_MAP[spriteSuffix] ?? 'residence_s';",
        "}",
        "",
    ])

    OUT_TS_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_TS_PATH.write_text("\n".join(lines), encoding="utf-8")
    print(f"  [ts] {OUT_TS_PATH.relative_to(ROOT)} ({len(icons)} icons)")


def _build_qa_sheet(sheets: Dict[str, Image.Image], spec: Dict[str, Any], out_path: Path) -> None:
    cols = int(spec["grid"]["cols"])
    tile = 64
    sample_ids = [
        "woodcutter", "forester", "sawmill", "stonecutter",
        "coal_mine", "iron_mine", "gold_mine", "mine",
        "mill", "bakery", "sheep_ranch", "pig_ranch",
        "goat_ranch", "iron_smelter", "gold_smelter", "weaponsmith",
        "castle", "tower", "vineyard", "mead_maker",
        "agave_farm", "distillery", "healer", "decor_grand",
    ]
    id_to_idx = {e["id"]: i for i, e in enumerate(spec["icons"])}
    ts = int(spec["grid"]["tileSize"])
    factions = list(sheets.keys())
    per_row = 12
    sub_rows = (len(sample_ids) + per_row - 1) // per_row
    pad_top = 24
    band_h = sub_rows * tile + pad_top + 6
    canvas = Image.new("RGBA", (per_row * tile + 16, len(factions) * band_h + 10), (26, 30, 36, 255))
    draw = ImageDraw.Draw(canvas)
    for fi, fac in enumerate(factions):
        y0 = fi * band_h + 6
        draw.text((10, y0 + 4), fac.upper(), fill=(242, 224, 178, 255))
        sheet = sheets[fac]
        for si, iid in enumerate(sample_ids):
            idx = id_to_idx[iid]
            sc, sr = idx % cols, idx // cols
            crop = sheet.crop((sc * ts, sr * ts, (sc + 1) * ts, (sr + 1) * ts))
            thumb = crop.resize((tile - 4, tile - 4), Image.Resampling.LANCZOS)
            dx = 8 + (si % per_row) * tile + 2
            dy = y0 + pad_top + (si // per_row) * tile + 2
            canvas.alpha_composite(thumb, (dx, dy))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)
    print(f"  [qa] {out_path}")


def main() -> None:
    ap = argparse.ArgumentParser(description="Compile faction building guild-sign icon sheets")
    ap.add_argument("--qa", type=Path, default=None, help="Optional QA contact sheet output path")
    args = ap.parse_args()

    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    cols = int(spec["grid"]["cols"])
    rows = int(spec["grid"]["rows"])
    tile = int(spec["grid"]["tileSize"])
    icons = spec["icons"]
    if len(icons) > cols * rows:
        raise RuntimeError(f"Grid {cols}x{rows} cannot hold {len(icons)} icons")

    OUT_UI_DIR.mkdir(parents=True, exist_ok=True)
    built_sheets: Dict[str, Image.Image] = {}

    for fac, fac_cfg in spec["factions"].items():
        frame_path = FRAMES_DIR / f"{fac}.png"
        if not frame_path.exists():
            raise FileNotFoundError(f"Missing faction frame: {frame_path}")
        frame = Image.open(frame_path).convert("RGBA")

        sheet = Image.new("RGBA", (cols * tile, rows * tile), (0, 0, 0, 0))
        coords: Dict[str, Dict[str, int]] = {}
        for idx, entry in enumerate(icons):
            c, r = idx % cols, idx // cols
            motif = _load_motif(entry, fac)
            tile_im = _composite_guild_sign(frame, motif, fac_cfg, tile)
            sheet.alpha_composite(tile_im, (c * tile, r * tile))
            coords[entry["id"]] = {"col": c, "row": r, "x": c * tile, "y": r * tile, "w": tile, "h": tile}

        webp_path = OUT_UI_DIR / f"building_icons_{fac}.webp"
        nbytes, q = _save_webp_budgeted(sheet, webp_path)
        meta_path = OUT_UI_DIR / f"building_icons_{fac}.json"
        meta_path.write_text(
            json.dumps(
                {
                    "version": spec["version"],
                    "faction": fac,
                    "image": webp_path.name,
                    "grid": spec["grid"],
                    "icons": coords,
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        built_sheets[fac] = sheet
        print(f"  [sheet] {webp_path.relative_to(ROOT)}: {len(icons)} icons, {sheet.width}x{sheet.height}, {nbytes / 1024:.1f} KB (q={q})")

    _generate_ts_registry(spec)
    if args.qa:
        _build_qa_sheet(built_sheets, spec, args.qa)


if __name__ == "__main__":
    main()
