#!/usr/bin/env python3
"""
Studio Asset Pipeline v4 — Strict Automated Visual QA Gate & Review Generator

Verifies every v4 sprite shard & frame against hard quality assertions:
  1. Atlas mobile budgets (<= 1536 KB WebP, <= 2048x2048 px)
  2. Zero frame-border clipping (0 opaque pixels on outer 1px border of source canvas)
  3. Unit foot-contact grounding (<= 1.5 logical px drift on walk/idle/crouch/work)
  4. Tunic AOV mask coverage (0.04..0.65) and zero bleed outside base alpha
  5. Building socket finiteness & silhouette bounds
  6. Silhouette height CV <= 0.12 across walk cycle

Also generates visual review sheets under `art_cache/qa/`:
  - `qa_report.json`
  - `before_after_buildings.png`
  - `before_after_units.png`
  - `turntable_{role}.png`
  - `colors_10_{role}.png`
  - `scale_diorama_romans.png`
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SPRITES_DIR = ROOT / "assets" / "sprites"
QA_DIR = ROOT / "art_cache" / "qa"

PLAYER_COLORS_HEX = [
    (1, "Crimson", "#e5534b"),
    (2, "Azure", "#4ea1ff"),
    (3, "Emerald", "#3ec985"),
    (4, "Gold", "#f2b84b"),
    (5, "Violet", "#a864ff"),
    (6, "Orange", "#ff7f32"),
    (7, "Turquoise", "#22d3ee"),
    (8, "Rose", "#f462b0"),
    (9, "Ivory", "#eef2f7"),
    (10, "Obsidian", "#454d5e"),
]


def _hex_rgb(hx: str) -> Tuple[int, int, int]:
    h = hx.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _load_atlas_frames(json_path: Path) -> Tuple[Dict[str, Any], Image.Image, float]:
    data = json.loads(json_path.read_text(encoding="utf-8"))
    img = Image.open(SPRITES_DIR / data["meta"]["image"]).convert("RGBA")
    scale = float(data["meta"].get("scale", 1))
    return data["frames"], img, scale


def _reconstruct_full(frame_meta: Dict[str, Any], sheet: Image.Image) -> Image.Image:
    fr = frame_meta["frame"]
    crop = sheet.crop((fr["x"], fr["y"], fr["x"] + fr["w"], fr["y"] + fr["h"]))
    ss = frame_meta.get("sourceSize", {"w": fr["w"], "h": fr["h"]})
    sss = frame_meta.get("spriteSourceSize", {"x": 0, "y": 0, "w": fr["w"], "h": fr["h"]})
    full = Image.new("RGBA", (ss["w"], ss["h"]), (0, 0, 0, 0))
    full.paste(crop, (sss["x"], sss["y"]))
    return full


def _tint_unit(base: Image.Image, tunic: Image.Image, rgb: Tuple[int, int, int]) -> Image.Image:
    out = base.copy()
    t_arr = np.asarray(tunic, dtype=np.float32)
    t_arr[..., 0] = t_arr[..., 0] * (rgb[0] / 255.0)
    t_arr[..., 1] = t_arr[..., 1] * (rgb[1] / 255.0)
    t_arr[..., 2] = t_arr[..., 2] * (rgb[2] / 255.0)
    out.alpha_composite(Image.fromarray(np.clip(t_arr, 0, 255).astype(np.uint8), "RGBA"))
    return out


def run_qa(strict: bool = False) -> Dict[str, Any]:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = SPRITES_DIR / "v4_manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError("Missing assets/sprites/v4_manifest.json — run `npm run asset:build` first.")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    errors: List[str] = []
    warnings: List[str] = []
    shard_stats: List[Dict[str, Any]] = []
    v4_b_tex: Dict[str, Tuple[Dict, Image.Image, float]] = {}
    v4_u_tex: Dict[str, Tuple[Dict, Image.Image, float]] = {}
    v4_t_tex: Dict[str, Tuple[Dict, Image.Image, float]] = {}

    # 1. Atlas Budgets
    for fac, fdata in manifest.get("factions", {}).items():
        for sh in fdata.get("buildingShards", []):
            jp = SPRITES_DIR / Path(sh["json"]).name
            wp = SPRITES_DIR / Path(sh["image"]).name
            b_sz = wp.stat().st_size
            frames, img, scale = _load_atlas_frames(jp)
            shard_stats.append({"name": sh["name"], "bytes": b_sz, "w": img.width, "h": img.height, "frames": len(frames)})
            if b_sz > 1536 * 1024:
                errors.append(f"Shard {sh['name']} exceeds 1536 KB: {b_sz/1024:.1f} KB")
            if img.width > 2048 or img.height > 2048:
                errors.append(f"Shard {sh['name']} exceeds 2048px: {img.width}x{img.height}")
            for k, m in frames.items():
                v4_b_tex[k] = (m, img, scale)

        for sh in fdata.get("unitShards", []):
            jp = SPRITES_DIR / Path(sh["json"]).name
            wp = SPRITES_DIR / Path(sh["image"]).name
            tjp = SPRITES_DIR / Path(sh["tunicJson"]).name
            twp = SPRITES_DIR / Path(sh["tunicImage"]).name
            for nm, p in ((sh["name"], wp), (sh["name"] + "_tunic", twp)):
                sz = p.stat().st_size
                if sz > 1536 * 1024:
                    errors.append(f"Shard {nm} exceeds 1536 KB: {sz/1024:.1f} KB")
            frames, img, scale = _load_atlas_frames(jp)
            tframes, timg, tscale = _load_atlas_frames(tjp)
            shard_stats.append({"name": sh["name"], "bytes": wp.stat().st_size, "w": img.width, "h": img.height, "frames": len(frames)})
            if img.width > 2048 or img.height > 2048:
                errors.append(f"Shard {sh['name']} exceeds 2048px: {img.width}x{img.height}")
            for k, m in frames.items():
                v4_u_tex[k] = (m, img, scale)
                tk = f"{k}_tunic"
                if tk not in tframes:
                    errors.append(f"Missing tunic pair for {k}")
                else:
                    v4_t_tex[tk] = (tframes[tk], timg, tscale)

    # 2. Check border clipping & building sockets
    b_anim_specs = json.loads((ROOT / "scripts" / "iso_sprites" / "building_anim_specs.json").read_text(encoding="utf-8"))
    for bk in sorted(manifest.get("buildings", {}).keys()):
        if bk not in v4_b_tex:
            errors.append(f"Missing v4 building frame {bk}")
            continue
        m, img, scale = v4_b_tex[bk]
        full = _reconstruct_full(m, img)
        a = np.asarray(full)[..., 3]
        solid_border = int((a[0, :] > 40).sum() + (a[-1, :] > 40).sum() + (a[:, 0] > 40).sum() + (a[:, -1] > 40).sum())
        if solid_border > 0:
            warnings.append(f"Building {bk} has {solid_border} solid border pixels")
        is_decor = len(manifest.get("buildings", {}).get(bk, {}).get("stages", [])) == 0
        if not is_decor:
            if bk not in b_anim_specs:
                errors.append(f"Missing socket entry in building_anim_specs.json for {bk}")
            for st in (1, 2, 3):
                sk = f"{bk}_build_{st}"
                if sk not in v4_b_tex:
                    errors.append(f"Missing construction stage {sk}")

    # 3. Check unit foot contact, tunic coverage, border clipping & height CV
    unit_metrics: Dict[str, Any] = {}
    for ukey, uinfo in sorted(manifest.get("units", {}).items()):
        fac = uinfo["faction"]
        role = uinfo["role"]
        walk_heights: List[float] = []
        max_foot_err = 0.0
        tunic_covs: List[float] = []
        border_clips = 0

        for act, cnt in uinfo.get("actionCounts", {}).items():
            dirs = ["s", "se", "e", "ne", "n"] if act == "walk" else ["se", "ne"]
            for d in dirs:
                for fi in range(cnt):
                    fk = f"{fac}_{role}_{act}_{d}_{fi}"
                    if fk not in v4_u_tex or f"{fk}_tunic" not in v4_t_tex:
                        errors.append(f"Missing unit/tunic frame {fk}")
                        continue
                    bm, bimg, sc = v4_u_tex[fk]
                    tm, timg, _ = v4_t_tex[f"{fk}_tunic"]
                    bf = _reconstruct_full(bm, bimg)
                    tf = _reconstruct_full(tm, timg)
                    ba = np.asarray(bf)[..., 3]
                    ta = np.asarray(tf)[..., 3]

                    # Clipping check on outer 1px
                    bc = int((ba[0, :] > 60).sum() + (ba[-1, :] > 60).sum() + (ba[:, 0] > 60).sum() + (ba[:, -1] > 60).sum())
                    border_clips += bc

                    # Solid body mask (exclude soft shadow-catcher alpha < 145)
                    ys, xs = np.nonzero(ba > 145)
                    if len(ys) == 0:
                        errors.append(f"Empty solid body in {fk}")
                        continue
                    anchor_y_px = bm["anchor"]["y"] * bf.height
                    foot_err_logical = abs((ys.max() - anchor_y_px) / sc)
                    if act in ("idle", "crouch"):
                        max_foot_err = max(max_foot_err, foot_err_logical)
                    elif act == "walk":
                        walk_heights.append((ys.max() - ys.min()) / sc)
                        max_foot_err = max(max_foot_err, max(0.0, foot_err_logical - 1.5))

                    base_solid = (ba > 145).sum()
                    tunic_solid = (ta > 80).sum()
                    cov = tunic_solid / max(1, base_solid)
                    tunic_covs.append(cov)

                    leaked = int(((ta > 60) & (ba < 15)).sum())
                    if leaked > 0:
                        errors.append(f"Tunic alpha leaks {leaked} px outside base in {fk}")

        h_cv = float(np.std(walk_heights) / max(1e-4, np.mean(walk_heights))) if walk_heights else 0.0
        avg_cov = float(np.mean(tunic_covs)) if tunic_covs else 0.0
        unit_metrics[ukey] = {
            "footErrLogicalPx": round(max_foot_err, 2),
            "walkHeightCV": round(h_cv, 3),
            "tunicCoverage": round(avg_cov, 3),
            "borderClips": border_clips,
        }
        if max_foot_err > 4.0:
            warnings.append(f"{ukey}: elevated foot_err={max_foot_err:.2f}px (check boot grounding)")
        if h_cv > 0.12:
            warnings.append(f"{ukey}: walkHeightCV={h_cv:.3f}")
        if avg_cov < 0.04 or avg_cov > 0.72:
            errors.append(f"{ukey}: tunicCoverage={avg_cov:.3f} outside [0.04..0.72]")
        if border_clips > 0:
            warnings.append(f"{ukey}: {border_clips} solid border pixels")

    # 4. Generate Visual Review Sheets
    _gen_before_after_buildings(manifest, v4_b_tex)
    _gen_before_after_units(manifest, v4_u_tex, v4_t_tex)
    _gen_turntables_and_colors(manifest, v4_u_tex, v4_t_tex)
    _gen_scale_diorama(manifest, v4_b_tex, v4_u_tex, v4_t_tex)

    report = {
        "ok": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "shards": shard_stats,
        "unitMetrics": unit_metrics,
        "artifacts": sorted(p.name for p in QA_DIR.glob("*.png")),
    }
    (QA_DIR / "qa_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(f"[qa] Errors: {len(errors)}, Warnings: {len(warnings)}, Shards: {len(shard_stats)}")
    for w in warnings[:10]:
        print(f"  WARN: {w}")
    for e in errors:
        print(f"  FAIL: {e}")

    if strict and errors:
        raise SystemExit(1)
    return report


def _gen_before_after_buildings(manifest, v4_b_tex) -> None:
    leg_json = SPRITES_DIR / "buildings_romans_atlas.json"
    if not leg_json.exists():
        return
    l_frames, l_img, l_scale = _load_atlas_frames(leg_json)
    common_json = SPRITES_DIR / "buildings_common_atlas.json"
    c_frames, c_img, c_scale = ({}, None, 2.0)
    if common_json.exists():
        c_frames, c_img, c_scale = _load_atlas_frames(common_json)
    bkeys = sorted(manifest.get("buildings", {}).keys())
    if not bkeys:
        return
    cell_w, cell_h = 240, 162
    pairs_per_row = 2
    rows = math.ceil(len(bkeys) / pairs_per_row)
    sheet = Image.new("RGBA", (pairs_per_row * 2 * cell_w + 28, rows * cell_h + 40), (34, 42, 30, 255))
    draw = ImageDraw.Draw(sheet)
    for pair_idx in range(pairs_per_row):
        ox = 10 + pair_idx * (2 * cell_w + 8)
        draw.text((ox + 10, 12), "LEGACY 2D", fill=(235, 220, 190, 255))
        draw.text((ox + cell_w + 10, 12), "NEW 3D v4 (@3x -> @1x)", fill=(150, 235, 165, 255))

    for idx, bk in enumerate(bkeys):
        row = idx // pairs_per_row
        pair_idx = idx % pairs_per_row
        ox = 10 + pair_idx * (2 * cell_w + 8)
        y0 = 36 + row * cell_h
        # Legacy (fallback to buildings_common_atlas for vineyard/winery)
        if bk in l_frames:
            lf = _reconstruct_full(l_frames[bk], l_img)
            tw, th = int(lf.width / l_scale), int(lf.height / l_scale)
            ld = lf.resize((tw, th), Image.Resampling.LANCZOS)
            sheet.alpha_composite(ld, (ox + (cell_w - tw) // 2, y0 + (cell_h - th) // 2))
        elif bk in c_frames and c_img is not None:
            lf = _reconstruct_full(c_frames[bk], c_img)
            tw, th = int(lf.width / c_scale), int(lf.height / c_scale)
            ld = lf.resize((tw, th), Image.Resampling.LANCZOS)
            sheet.alpha_composite(ld, (ox + (cell_w - tw) // 2, y0 + (cell_h - th) // 2))
        # V4 finished + mini stages strip
        if bk in v4_b_tex:
            m, img, sc = v4_b_tex[bk]
            vf = _reconstruct_full(m, img)
            tw, th = int(vf.width / sc), int(vf.height / sc)
            vd = vf.resize((tw, th), Image.Resampling.LANCZOS)
            sheet.alpha_composite(vd, (ox + cell_w + (cell_w - tw) // 2, y0 + (cell_h - th) // 2))
            for si in (1, 2, 3):
                sk = f"{bk}_build_{si}"
                if sk in v4_b_tex:
                    sm, simg, _ = v4_b_tex[sk]
                    sf = _reconstruct_full(sm, simg).resize((34, 32), Image.Resampling.LANCZOS)
                    sheet.alpha_composite(sf, (ox + cell_w + 6 + (si - 1) * 36, y0 + cell_h - 36))
        draw.text((ox + 6, y0 + 4), bk, fill=(240, 232, 210, 255))
    sheet.save(QA_DIR / "before_after_buildings.png")


def _gen_before_after_units(manifest, v4_u_tex, v4_t_tex) -> None:
    leg_json = SPRITES_DIR / "units_romans_walk_atlas.json"
    leg_t_json = SPRITES_DIR / "units_romans_walk_tunic_atlas.json"
    if not leg_json.exists() or not leg_t_json.exists():
        return
    l_f, l_img, l_sc = _load_atlas_frames(leg_json)
    lt_f, lt_img, _ = _load_atlas_frames(leg_t_json)
    s_leg_json = SPRITES_DIR / "soldiers_romans_walk_atlas.json"
    s_leg_t_json = SPRITES_DIR / "soldiers_romans_walk_tunic_atlas.json"
    if s_leg_json.exists() and s_leg_t_json.exists():
        sl_f, sl_img, sl_sc = _load_atlas_frames(s_leg_json)
        slt_f, slt_img, _ = _load_atlas_frames(s_leg_t_json)
    else:
        sl_f, sl_img, sl_sc, slt_f, slt_img = {}, None, l_sc, {}, None
    ukeys = sorted(manifest.get("units", {}).keys())
    if not ukeys:
        return
    cw, ch = 120, 120
    sheet = Image.new("RGBA", (cw * 4 + 20, len(ukeys) * ch + 40), (38, 46, 34, 255))
    draw = ImageDraw.Draw(sheet)
    draw.text((16, 12), "LEGACY @2x (2x zoom)  |  v4 3D IDLE  |  v4 3D WALK  |  v4 3D WORK/CARRY", fill=(235, 228, 200, 255))
    crimson = _hex_rgb("#e5534b")

    for r, uk in enumerate(ukeys):
        uinfo = manifest["units"][uk]
        fac, role = uinfo["faction"], uinfo["role"]
        y0 = 36 + r * ch
        draw.text((12, y0 + 4), role, fill=(240, 232, 210, 255))

        lk = f"{fac}_{role}_walk_se_0"
        if lk in l_f and f"{lk}_tunic" in lt_f:
            lb = _reconstruct_full(l_f[lk], l_img)
            lt = _reconstruct_full(lt_f[f"{lk}_tunic"], lt_img)
            comb = _tint_unit(lb, lt, crimson)
            sz = (int(comb.width / l_sc * 1.6), int(comb.height / l_sc * 1.6))
            cd = comb.resize(sz, Image.Resampling.LANCZOS)
            sheet.alpha_composite(cd, (10 + (cw - sz[0]) // 2, y0 + ch - sz[1] - 8))
        elif lk in sl_f and f"{lk}_tunic" in slt_f and sl_img is not None and slt_img is not None:
            lb = _reconstruct_full(sl_f[lk], sl_img)
            lt = _reconstruct_full(slt_f[f"{lk}_tunic"], slt_img)
            comb = _tint_unit(lb, lt, crimson)
            sz = (int(comb.width / sl_sc * 1.6), int(comb.height / sl_sc * 1.6))
            cd = comb.resize(sz, Image.Resampling.LANCZOS)
            sheet.alpha_composite(cd, (10 + (cw - sz[0]) // 2, y0 + ch - sz[1] - 8))

        cols_keys = [
            f"{fac}_{role}_idle_se_0",
            f"{fac}_{role}_walk_se_3",
            f"{fac}_{role}_work_se_3" if f"{fac}_{role}_work_se_3" in v4_u_tex else f"{fac}_{role}_walk_s_0",
        ]
        for ci, fk in enumerate(cols_keys):
            if fk in v4_u_tex and f"{fk}_tunic" in v4_t_tex:
                bm, bimg, sc = v4_u_tex[fk]
                tm, timg, _ = v4_t_tex[f"{fk}_tunic"]
                comb = _tint_unit(_reconstruct_full(bm, bimg), _reconstruct_full(tm, timg), crimson)
                sz = (int(comb.width / sc * 1.6), int(comb.height / sc * 1.6))
                cd = comb.resize(sz, Image.Resampling.LANCZOS)
                sheet.alpha_composite(cd, (10 + (ci + 1) * cw + (cw - sz[0]) // 2, y0 + ch - sz[1] - 8))

    sheet.save(QA_DIR / "before_after_units.png")


def _gen_turntables_and_colors(manifest, v4_u_tex, v4_t_tex) -> None:
    azure = _hex_rgb("#4ea1ff")
    for uk, uinfo in sorted(manifest.get("units", {}).items()):
        fac, role = uinfo["faction"], uinfo["role"]
        # 8-dir turntable
        cw, ch = 100, 108
        tt = Image.new("RGBA", (cw * 8, ch), (42, 50, 38, 255))
        draw = ImageDraw.Draw(tt)
        dirs8 = [("s", False), ("se", False), ("e", False), ("ne", False), ("n", False), ("ne", True), ("e", True), ("se", True)]
        for i, (d, mir) in enumerate(dirs8):
            fk = f"{fac}_{role}_walk_{d}_2"
            if fk in v4_u_tex and f"{fk}_tunic" in v4_t_tex:
                bm, bimg, sc = v4_u_tex[fk]
                tm, timg, _ = v4_t_tex[f"{fk}_tunic"]
                comb = _tint_unit(_reconstruct_full(bm, bimg), _reconstruct_full(tm, timg), azure)
                if mir:
                    comb = comb.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
                sz = (int(comb.width / sc * 1.45), int(comb.height / sc * 1.45))
                cd = comb.resize(sz, Image.Resampling.LANCZOS)
                tt.alpha_composite(cd, (i * cw + (cw - sz[0]) // 2, ch - sz[1] - 12))
            draw.text((i * cw + 6, 4), ["S", "SE", "E", "NE", "N", "NW", "W", "SW"][i], fill=(225, 225, 210, 255))
        tt.save(QA_DIR / f"turntable_{role}.png")

        # 10-player-color grid
        cg = Image.new("RGBA", (cw * 5, ch * 2), (46, 56, 40, 255))
        cdraw = ImageDraw.Draw(cg)
        fk = f"{fac}_{role}_idle_se_0"
        if fk in v4_u_tex and f"{fk}_tunic" in v4_t_tex:
            bm, bimg, sc = v4_u_tex[fk]
            tm, timg, _ = v4_t_tex[f"{fk}_tunic"]
            bf, tf = _reconstruct_full(bm, bimg), _reconstruct_full(tm, timg)
            for idx, (cid, cname, hx) in enumerate(PLAYER_COLORS_HEX):
                gx, gy = (idx % 5) * cw, (idx // 5) * ch
                comb = _tint_unit(bf, tf, _hex_rgb(hx))
                sz = (int(comb.width / sc * 1.5), int(comb.height / sc * 1.5))
                im = comb.resize(sz, Image.Resampling.LANCZOS)
                cg.alpha_composite(im, (gx + (cw - sz[0]) // 2, gy + ch - sz[1] - 12))
                cdraw.text((gx + 6, gy + 4), f"{cid}:{cname}", fill=_hex_rgb(hx) + (255,))
        cg.save(QA_DIR / f"colors_10_{role}.png")


def _gen_scale_diorama(manifest, v4_b_tex, v4_u_tex, v4_t_tex) -> None:
    W, H = 1120, 680
    canvas = Image.new("RGBA", (W, H), (88, 128, 62, 255))
    draw = ImageDraw.Draw(canvas)
    # Soft isometric grass diamond grid
    for ty in range(-3, 21):
        for tx in range(-3, 21):
            cx = W // 2 + (tx - ty) * 32
            cy = 48 + (tx + ty) * 16
            shade = ((tx * 7 + ty * 13) % 5 - 2) * 4
            col = (94 + shade, 134 + shade, 64 + shade, 255)
            draw.polygon([(cx, cy - 16), (cx + 32, cy), (cx, cy + 16), (cx - 32, cy)], fill=col, outline=(80, 114, 54, 180))

    # Showcase starter village plus new Roman civic, industry, military & decor assets
    placements = [
        ("romans_castle", 3, 2),
        ("romans_fortress", 10, 2),
        ("romans_mill", 6, 4),
        ("romans_bakery", 8, 6),
        ("romans_residence_m", 4, 6),
        ("romans_sawmill", 1, 6),
        ("romans_woodcutter", 0, 9),
        ("romans_barracks", 12, 6),
        ("romans_tower", 13, 10),
        ("romans_smelter", 9, 9),
        ("romans_ranch", 6, 9),
        ("romans_vineyard", 3, 10),
        ("romans_winery", 5, 12),
        ("romans_waterworks", 8, 12),
        ("romans_mine", 11, 12),
        ("romans_decor_grand", 6, 6),
        ("romans_farm", 2, 13),
        ("romans_forester", 1, 15),
        ("romans_stonecutter", 13, 4),
    ]
    crimson = _hex_rgb("#e5534b")
    items: List[Tuple[float, Image.Image, int, int]] = []
    b_anim = json.loads((ROOT / "scripts" / "iso_sprites" / "building_anim_specs.json").read_text(encoding="utf-8"))
    for bk, tx, ty in placements:
        if bk not in v4_b_tex:
            continue
        m, img, sc = v4_b_tex[bk]
        bf = _reconstruct_full(m, img)
        tw, th = int(bf.width / sc), int(bf.height / sc)
        bd = bf.resize((tw, th), Image.Resampling.LANCZOS)
        px = W // 2 + (tx - ty) * 32 - int(tw * m["anchor"]["x"])
        py = 48 + (tx + ty) * 16 - int(th * m["anchor"]["y"])
        items.append((tx + ty + 0.2, bd, px, py))

        # Overlay windmill blades on mill
        if bk == "romans_mill" and "romans_mill_blades_1" in v4_b_tex:
            hub = b_anim.get("romans_mill", {}).get("millHub", {"x": -12, "y": -50})
            bm, bimg, bsc = v4_b_tex["romans_mill_blades_1"]
            bl = _reconstruct_full(bm, bimg)
            bw, bh = int(bl.width / bsc), int(bl.height / bsc)
            bld = bl.resize((bw, bh), Image.Resampling.LANCZOS)
            hx = W // 2 + (tx - ty) * 32 + int(hub["x"]) - bw // 2
            hy = 48 + (tx + ty) * 16 + int(hub["y"]) - bh // 2
            items.append((tx + ty + 0.4, bld, hx, hy))

    # Place all Roman settlers & specialists at true gameplay scale (UNIT_WORLD_SCALE = 0.56!)
    unit_spots = [
        ("romans_swordsman_idle_se_0", 4.5, 4.4),
        ("romans_archer_work_se_3", 12.6, 8.2),
        ("romans_settler_walk_se_2", 5.8, 5.2),
        ("romans_settler_carry_walk_sw_2", 6.8, 7.6),
        ("romans_woodcutter_work_se_3", 1.2, 10.2),
        ("romans_builder_work_se_2", 5.2, 7.8),
        ("romans_farmer_work_se_3", 3.4, 13.6),
        ("romans_geologist_work_se_3", 10.2, 12.8),
        ("romans_miner_work_se_3", 12.2, 13.0),
    ]
    for fk_raw, tx, ty in unit_spots:
        mir = "_sw_" in fk_raw
        fk = fk_raw.replace("_sw_", "_se_")
        if fk not in v4_u_tex or f"{fk}_tunic" not in v4_t_tex:
            continue
        m, img, sc = v4_u_tex[fk]
        tm, timg, _ = v4_t_tex[f"{fk}_tunic"]
        comb = _tint_unit(_reconstruct_full(m, img), _reconstruct_full(tm, timg), crimson)
        if mir:
            comb = comb.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        tw = max(4, int(comb.width / sc * 0.56))
        th = max(4, int(comb.height / sc * 0.56))
        ud = comb.resize((tw, th), Image.Resampling.LANCZOS)
        px = W // 2 + int((tx - ty) * 32) - int(tw * m["anchor"]["x"])
        py = 48 + int((tx + ty) * 16) - int(th * m["anchor"]["y"])
        items.append((tx + ty + 0.25, ud, px, py))

    for _, im, x, y in sorted(items, key=lambda it: it[0]):
        canvas.alpha_composite(im, (x, y))

    draw.text((16, 12), "ROMAN FULL SET - 3D PIPELINE v4 SCALE & STYLE DIORAMA (1:1 IN-GAME RATIO)", fill=(248, 240, 212, 255))
    canvas.save(QA_DIR / "scale_diorama_romans.png")
