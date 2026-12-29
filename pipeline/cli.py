#!/usr/bin/env python3
"""
Studio Asset Pipeline v4 — Unified CLI Orchestrator

Usage:
  python3 pipeline/cli.py materials
  python3 pipeline/cli.py build                     # all configured specs (cached!)
  python3 pipeline/cli.py build romans/mill         # single building incremental rebuild
  python3 pipeline/cli.py build romans/swordsman --force --qa
  python3 pipeline/cli.py qa --strict
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from pipeline.cache import compute_asset_hash, get_asset_cache_dir, is_cache_hit, write_cache_stamp
from pipeline.materials.build_materials import build_all as build_materials
from pipeline.packer import pack_sharded_group, write_v4_manifest
from pipeline.postprocess import process_rendered_frame
from pipeline.qa import run_qa
from pipeline.schema import (
    get_building_anchor,
    get_size_cfg,
    load_json,
    validate_building_spec,
    validate_pipeline_config,
    validate_unit_spec,
)
from pipeline.sync_ts_specs import merge_building_sockets, write_v4_registry_ts

SPECS_DIR = ROOT / "pipeline" / "specs"
SPRITES_DIR = ROOT / "assets" / "sprites"
BLENDER_ENTRY = ROOT / "pipeline" / "blender" / "render_entry.py"


def _discover_specs(targets: Optional[List[str]]) -> Tuple[List[Path], List[Path]]:
    b_files = sorted((SPECS_DIR / "buildings").rglob("*.json"))
    u_files = sorted((SPECS_DIR / "units").rglob("*.json"))
    if not targets:
        return b_files, u_files

    norm = {t.strip().lower().rstrip("/") for t in targets}
    sel_b: List[Path] = []
    sel_u: List[Path] = []
    for p in b_files:
        tag = f"{p.parent.name}/{p.stem}".lower()
        cat_tag = f"buildings/{tag}"
        if cat_tag in norm or tag in norm or p.parent.name.lower() in norm or p.stem.lower() in norm:
            sel_b.append(p)
    for p in u_files:
        tag = f"{p.parent.name}/{p.stem}".lower()
        cat_tag = f"units/{tag}"
        if cat_tag in norm or tag in norm or p.parent.name.lower() in norm or p.stem.lower() in norm:
            sel_u.append(p)
    return sel_b, sel_u


ICON_SPEC_PATH = ROOT / "scripts" / "iso_sprites" / "building_icons_spec.json"
UI_DIR = ROOT / "assets" / "ui"


def _prepare_guild_sign_icon(spec: Dict[str, Any], out_dir: Path) -> Optional[Path]:
    """Slice a building's 96x96 faction guild sign PNG from assets/ui/building_icons_{faction}.webp."""
    if spec.get("sizeClass", "").startswith("decor_"):
        return None
    if not ICON_SPEC_PATH.exists():
        return None
    fac = spec["faction"]
    sheet_path = UI_DIR / f"building_icons_{fac}.webp"
    if not sheet_path.exists():
        return None
    icon_spec = json.loads(ICON_SPEC_PATH.read_text(encoding="utf-8"))
    icon_id = spec.get("iconId")
    if not icon_id:
        ov = icon_spec.get("factionSpriteOverrides", {}).get(fac, {})
        icon_id = ov.get(spec["id"]) or icon_spec.get("buildingSpriteMap", {}).get(spec["id"])
    if not icon_id:
        return None
    icons_list = icon_spec.get("icons", [])
    idx = next((i for i, e in enumerate(icons_list) if e.get("id") == icon_id), None)
    if idx is None:
        return None
    cols = int(icon_spec["grid"]["cols"])
    tile = int(icon_spec["grid"]["tileSize"])
    c, r = idx % cols, idx // cols
    sheet = Image.open(sheet_path).convert("RGBA")
    crop = sheet.crop((c * tile, r * tile, (c + 1) * tile, (r + 1) * tile))
    out_dir.mkdir(parents=True, exist_ok=True)
    dst = out_dir / "_guild_sign.png"
    crop.save(dst)
    return dst


def _run_blender_job(
    kind: str,
    spec: Dict[str, Any],
    cfg_path: Path,
    fac_path: Path,
    out_dir: Path,
    force: bool,
    digest: str,
    sign_icon_path: Optional[Path] = None,
    finished_only: bool = False,
) -> Tuple[Dict[str, Any], bool]:
    if not force and is_cache_hit(out_dir, digest):
        meta = json.loads((out_dir / "metadata.json").read_text(encoding="utf-8"))
        return meta, True

    out_dir.mkdir(parents=True, exist_ok=True)
    prev_meta: Optional[Dict[str, Any]] = None
    prev_meta_path = out_dir / "metadata.json"
    if finished_only and prev_meta_path.exists():
        prev_meta = json.loads(prev_meta_path.read_text(encoding="utf-8"))
    else:
        # Invalidate processed cache whenever Blender performs a full re-render
        proc_manifest = out_dir / "processed" / "frames.json"
        if proc_manifest.exists():
            proc_manifest.unlink()

    job: Dict[str, Any] = {
        "kind": kind,
        "spec": spec,
        "configPath": str(cfg_path),
        "factionPath": str(fac_path),
        "outDir": str(out_dir),
    }
    if sign_icon_path is not None:
        job["signIconPath"] = str(sign_icon_path)
    if finished_only and prev_meta is not None:
        job["finishedOnly"] = True

    job_path = out_dir / "job.json"
    job_path.write_text(json.dumps(job, indent=2), encoding="utf-8")

    cmd = [
        "blender",
        "--background",
        "--python-exit-code", "1",
        "--python", str(BLENDER_ENTRY),
        "--",
        "--job", str(job_path),
    ]
    res = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    if res.returncode != 0:
        print(res.stdout[-2000:], flush=True)
        print(res.stderr[-2000:], file=sys.stderr, flush=True)
        raise RuntimeError(f"Blender failed for {kind} {spec['faction']}/{spec['id']}")

    meta = json.loads((out_dir / "metadata.json").read_text(encoding="utf-8"))
    if finished_only and prev_meta is not None:
        # Merge freshly rendered finished frame + sockets with preserved build_1..3 & mechanism frames
        new_frames = {fr["key"]: fr for fr in meta.get("frames", [])}
        merged_frames = [new_frames.get(fr["key"], fr) for fr in prev_meta.get("frames", [])]
        for fk, fr in new_frames.items():
            if not any(f["key"] == fk for f in merged_frames):
                merged_frames.insert(0, fr)
        meta["frames"] = merged_frames
        (out_dir / "metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    write_cache_stamp(out_dir, digest)
    return meta, False


def _run_blender_sockets_job(
    spec: Dict[str, Any],
    cfg_path: Path,
    fac_path: Path,
    out_dir: Path,
) -> Dict[str, Any]:
    sock_dir = out_dir / "_sockets_tmp"
    sock_dir.mkdir(parents=True, exist_ok=True)
    job = {
        "kind": "building",
        "spec": spec,
        "configPath": str(cfg_path),
        "factionPath": str(fac_path),
        "outDir": str(sock_dir),
        "socketsOnly": True,
        "renderMechanisms": False,
    }
    job_path = sock_dir / "job.json"
    job_path.write_text(json.dumps(job, indent=2), encoding="utf-8")
    cmd = [
        "blender",
        "--background",
        "--python-exit-code", "1",
        "--python", str(BLENDER_ENTRY),
        "--",
        "--job", str(job_path),
    ]
    res = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    if res.returncode != 0:
        print(res.stdout[-2000:], flush=True)
        print(res.stderr[-2000:], file=sys.stderr, flush=True)
        raise RuntimeError(f"Blender socket refresh failed for {spec['faction']}/{spec['id']}")
    sock_meta = json.loads((sock_dir / "metadata.json").read_text(encoding="utf-8"))
    return sock_meta.get("sockets", {})


def _expected_building_frame_keys(spec: Dict[str, Any]) -> List[Tuple[str, str]]:
    fac = spec["faction"]
    base = f"{fac}_{spec['id']}"
    stages = spec.get("constructionStages", [1, 2, 3])
    keys: List[Tuple[str, str]] = [(base, "finished")]
    for st in stages:
        keys.append((f"{base}_build_{st}", f"build_{st}"))
    mech = spec.get("mechanism", {})
    mkind = mech.get("kind", "none")
    if mkind == "mill":
        for i in range(int(mech.get("frames", 8))):
            keys.append((f"{fac}_mill_blades_{i}", "mechanism"))
            keys.append((f"{fac}_mill_shadow_{i}", "mechanism"))
    elif mkind == "sawmill":
        for i in range(int(mech.get("frames", 4))):
            keys.append((f"{fac}_saw_{i}", "mechanism"))
    elif mkind == "bakery_oven":
        for i in range(int(mech.get("frames", 4))):
            keys.append((f"{base}_fire_{i}", "mechanism"))
    elif mkind == "mine":
        for i in range(int(mech.get("frames", 4))):
            keys.append((f"{fac}_mine_fire_{i}", "mechanism"))
        for i in range(2):
            keys.append((f"{fac}_minecart_{i}", "mechanism"))
    return keys


def _expected_unit_frame_keys(spec: Dict[str, Any]) -> List[Dict[str, Any]]:
    fac = spec["faction"]
    role = spec["role"]
    out: List[Dict[str, Any]] = []
    for act_name, act_cfg in spec["actions"].items():
        n_frames = int(act_cfg["frames"])
        for d in act_cfg["dirs"]:
            for fi in range(n_frames):
                out.append({
                    "key": f"{fac}_{role}_{act_name}_{d}_{fi}",
                    "action": act_name,
                    "dir": d,
                    "idx": fi,
                })
    return out


def _get_existing_shard_frames(
    kind: str,
    fac: str,
    existing_manifest: Dict[str, Any],
    shard_cache: Dict[Tuple[str, str], Dict[str, Tuple[Dict[str, Any], Image.Image]]],
) -> Dict[str, Tuple[Dict[str, Any], Image.Image]]:
    ckey = (kind, fac)
    if ckey in shard_cache:
        return shard_cache[ckey]
    frames_map: Dict[str, Tuple[Dict[str, Any], Image.Image]] = {}
    f_entry = existing_manifest.get("factions", {}).get(fac, {})
    shards_key = "buildingShards" if kind == "building" else "unitShards"
    for sh in f_entry.get(shards_key, []):
        pairs = [(sh.get("json"), sh.get("image"))]
        if kind == "unit" and sh.get("tunicJson") and sh.get("tunicImage"):
            pairs.append((sh.get("tunicJson"), sh.get("tunicImage")))
        for j_rel, i_rel in pairs:
            if not j_rel or not i_rel:
                continue
            jp = SPRITES_DIR / Path(j_rel).name
            ip = SPRITES_DIR / Path(i_rel).name
            if not jp.exists() or not ip.exists():
                continue
            data = json.loads(jp.read_text(encoding="utf-8"))
            sheet = Image.open(ip).convert("RGBA")
            for fk, fmeta in data.get("frames", {}).items():
                frames_map[fk] = (fmeta, sheet)
    shard_cache[ckey] = frames_map
    return frames_map


def _hydrate_asset_from_existing_atlases(
    kind: str,
    spec: Dict[str, Any],
    cfg: Dict[str, Any],
    cdir: Path,
    digest: str,
    existing_manifest: Dict[str, Any],
    shard_cache: Dict[Tuple[str, str], Dict[str, Tuple[Dict[str, Any], Image.Image]]],
) -> Optional[Dict[str, Any]]:
    fac = spec["faction"]
    scale = int(cfg["scale"])
    frames_map = _get_existing_shard_frames(kind, fac, existing_manifest, shard_cache)
    if not frames_map:
        return None

    proc_dir = cdir / "processed"
    manifest_entries: List[Dict[str, Any]] = []
    meta_frames: List[Dict[str, Any]] = []

    if kind == "building":
        expected = _expected_building_frame_keys(spec)
        if any(fk not in frames_map for fk, _ in expected):
            return None
        base_key = f"{fac}_{spec['id']}"
        size_cfg = get_size_cfg(cfg, spec["sizeClass"])
        lw, lh = int(size_cfg["w"]), int(size_cfg["h"])
        anc_cfg = get_building_anchor(cfg, spec["sizeClass"])
        ax = float(anc_cfg["x"])
        ay = float(anc_cfg["y"])
        proc_dir.mkdir(parents=True, exist_ok=True)
        for fk, stage in expected:
            fmeta, sheet = frames_map[fk]
            fr = fmeta["frame"]
            crop = sheet.crop((fr["x"], fr["y"], fr["x"] + fr["w"], fr["y"] + fr["h"]))
            crop.save(proc_dir / f"{fk}.png")
            anc = fmeta.get("anchor", {"x": ax, "y": ay})
            ss = fmeta.get("sourceSize", {"w": fr["w"], "h": fr["h"]})
            sss = fmeta.get("spriteSourceSize", {"x": 0, "y": 0, "w": fr["w"], "h": fr["h"]})
            manifest_entries.append({
                "key": fk,
                "ax": anc["x"],
                "ay": anc["y"],
                "sourceSize": ss,
                "spriteSourceSize": sss,
                "trimmed": bool(fmeta.get("trimmed", False)),
            })
            meta_frames.append({
                "key": fk,
                "stage": stage,
                "w": int(round(ss["w"] / max(1, scale))),
                "h": int(round(ss["h"] / max(1, scale))),
                "ax": anc["x"],
                "ay": anc["y"],
            })
        existing_b = existing_manifest.get("buildings", {}).get(base_key, {})
        meta: Dict[str, Any] = {
            "kind": "building",
            "key": base_key,
            "logicalW": lw,
            "logicalH": lh,
            "anchorX": ax,
            "anchorY": ay,
            "frames": meta_frames,
            "sockets": existing_b.get("sockets", {}),
        }
    else:
        expected_u = _expected_unit_frame_keys(spec)
        if any(e["key"] not in frames_map or f"{e['key']}_tunic" not in frames_map for e in expected_u):
            return None
        base_key = f"{fac}_{spec['role']}"
        size_cfg = cfg["sizes"]["unit"]
        lw, lh = int(size_cfg["w"]), int(size_cfg["h"])
        ax = float(cfg["anchors"]["unit"]["x"])
        ay = float(cfg["anchors"]["unit"]["y"])
        proc_dir.mkdir(parents=True, exist_ok=True)
        for e in expected_u:
            fk = e["key"]
            fmeta, sheet = frames_map[fk]
            tmeta, tsheet = frames_map[f"{fk}_tunic"]
            fr = fmeta["frame"]
            tfr = tmeta["frame"]
            sheet.crop((fr["x"], fr["y"], fr["x"] + fr["w"], fr["y"] + fr["h"])).save(proc_dir / f"{fk}.png")
            tsheet.crop((tfr["x"], tfr["y"], tfr["x"] + tfr["w"], tfr["y"] + tfr["h"])).save(proc_dir / f"{fk}_tunic.png")
            anc = fmeta.get("anchor", {"x": ax, "y": ay})
            ss = fmeta.get("sourceSize", {"w": fr["w"], "h": fr["h"]})
            sss = fmeta.get("spriteSourceSize", {"x": 0, "y": 0, "w": fr["w"], "h": fr["h"]})
            manifest_entries.append({
                "key": fk,
                "ax": anc["x"],
                "ay": anc["y"],
                "sourceSize": ss,
                "spriteSourceSize": sss,
                "trimmed": bool(fmeta.get("trimmed", False)),
            })
            meta_frames.append({
                "key": fk,
                "action": e["action"],
                "dir": e["dir"],
                "idx": e["idx"],
                "w": lw,
                "h": lh,
                "ax": anc["x"],
                "ay": anc["y"],
            })
        existing_u = existing_manifest.get("units", {}).get(base_key, {})
        meta = {
            "kind": "unit",
            "key": base_key,
            "logicalW": lw,
            "logicalH": lh,
            "anchorX": ax,
            "anchorY": ay,
            "frames": meta_frames,
            "carryOffsets": existing_u.get("carryOffsets", {}),
            "mouthOffset": existing_u.get("mouthOffset"),
        }

    (proc_dir / "frames.json").write_text(
        json.dumps({"digest": f"hydrated:{digest}", "frames": manifest_entries}),
        encoding="utf-8",
    )
    cdir.mkdir(parents=True, exist_ok=True)
    (cdir / "metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta


def _load_or_process_frames(
    cdir: Path,
    meta: Dict[str, Any],
    scale: int,
    ren_cfg: Dict[str, Any],
    is_unit: bool,
    digest: str,
    force_process: bool,
    only_finished_update: bool = False,
) -> List[Dict[str, Any]]:
    proc_dir = cdir / "processed"
    proc_meta_path = proc_dir / "frames.json"
    prev_entries: Dict[str, Dict[str, Any]] = {}
    if proc_meta_path.exists():
        saved = json.loads(proc_meta_path.read_text(encoding="utf-8"))
        prev_entries = {e["key"]: e for e in saved.get("frames", [])}
        if not force_process:
            has_raw_beauty = any((cdir / f"{fr['key']}_beauty.png").exists() for fr in meta.get("frames", []))
            saved_digest = str(saved.get("digest", ""))
            if saved_digest in (digest, f"hydrated:{digest}") or (saved_digest.startswith("hydrated:") and not has_raw_beauty):
                loaded: List[Dict[str, Any]] = []
                all_ok = True
                for entry in saved.get("frames", []):
                    bp = proc_dir / f"{entry['key']}.png"
                    if not bp.exists():
                        all_ok = False
                        break
                    im = Image.open(bp).convert("RGBA")
                    tim = None
                    if is_unit:
                        tp = proc_dir / f"{entry['key']}_tunic.png"
                        if not tp.exists():
                            all_ok = False
                            break
                        tim = Image.open(tp).convert("RGBA")
                    loaded.append({**entry, "image": im, "tunic": tim})
                if all_ok:
                    return loaded

    proc_dir.mkdir(parents=True, exist_ok=True)
    items: List[Dict[str, Any]] = []
    manifest_entries: List[Dict[str, Any]] = []
    for fr in meta["frames"]:
        fk = fr["key"]
        if only_finished_update and fr.get("stage") != "finished":
            prev_e = prev_entries.get(fk)
            bp = proc_dir / f"{fk}.png"
            if prev_e is not None and bp.exists():
                im = Image.open(bp).convert("RGBA")
                tim = None
                if is_unit:
                    tp = proc_dir / f"{fk}_tunic.png"
                    if tp.exists():
                        tim = Image.open(tp).convert("RGBA")
                manifest_entries.append(prev_e)
                items.append({**prev_e, "image": im, "tunic": tim})
                continue
        is_mech = fr.get("stage") == "mechanism"
        is_shadow = "mill_shadow" in fk
        res = process_rendered_frame(
            cdir, fk, fr["w"] * scale, fr["h"] * scale,
            ren_cfg, is_unit=is_unit, is_mechanism=is_mech, shadow_only=is_shadow,
        )
        res["image"].save(proc_dir / f"{fk}.png")
        if is_unit and res["tunic"] is not None:
            res["tunic"].save(proc_dir / f"{fk}_tunic.png")
        entry_meta = {
            "key": fk,
            "ax": fr["ax"],
            "ay": fr["ay"],
            "sourceSize": res["sourceSize"],
            "spriteSourceSize": res["spriteSourceSize"],
            "trimmed": res["trimmed"],
        }
        manifest_entries.append(entry_meta)
        items.append({**entry_meta, "image": res["image"], "tunic": res["tunic"]})

    proc_meta_path.write_text(json.dumps({"digest": digest, "frames": manifest_entries}), encoding="utf-8")
    return items


def cmd_build(
    targets: Optional[List[str]],
    force: bool,
    do_qa: bool,
    render_only: bool = False,
    refresh_sockets: bool = False,
    finished_only: bool = False,
) -> Dict[str, Any]:
    t0 = time.time()
    cfg_path = SPECS_DIR / "pipeline_config.json"
    cfg = load_json(cfg_path)
    cfg_errs = validate_pipeline_config(cfg)
    if cfg_errs:
        raise RuntimeError("\n".join(cfg_errs))

    all_b, all_u = _discover_specs(None)
    sel_b, sel_u = _discover_specs(targets)
    sel_set = {p.resolve() for p in sel_b + sel_u}

    cache_hits = 0
    rendered_assets = 0

    if render_only:
        for bfile in sel_b:
            spec = load_json(bfile)
            errs = validate_building_spec(spec, str(bfile.relative_to(ROOT)))
            if errs:
                raise RuntimeError("\n".join(errs))
            fac = spec["faction"]
            fac_path = SPECS_DIR / "factions" / f"{fac}.json"
            fac_spec = load_json(fac_path)
            cdir = get_asset_cache_dir("buildings", fac, spec["id"])
            digest = compute_asset_hash("building", cfg, fac_spec, spec)
            print(f"[build] Rendering building {fac}/{spec['id']}...", flush=True)
            _, hit = _run_blender_job("building", spec, cfg_path, fac_path, cdir, force, digest)
            if hit:
                cache_hits += 1
                print(f"  [cache hit] {fac}/{spec['id']}", flush=True)
            else:
                rendered_assets += 1
        for ufile in sel_u:
            spec = load_json(ufile)
            errs = validate_unit_spec(spec, str(ufile.relative_to(ROOT)))
            if errs:
                raise RuntimeError("\n".join(errs))
            fac = spec["faction"]
            fac_path = SPECS_DIR / "factions" / f"{fac}.json"
            fac_spec = load_json(fac_path)
            cdir = get_asset_cache_dir("units", fac, spec["id"])
            digest = compute_asset_hash("unit", cfg, fac_spec, spec)
            print(f"[build] Rendering unit {fac}/{spec['id']}...", flush=True)
            _, hit = _run_blender_job("unit", spec, cfg_path, fac_path, cdir, force, digest)
            if hit:
                cache_hits += 1
                print(f"  [cache hit] {fac}/{spec['id']}", flush=True)
            else:
                rendered_assets += 1
        elapsed = time.time() - t0
        print(f"[build] Render-only complete in {elapsed:.1f}s (rendered={rendered_assets}, cacheHits={cache_hits})", flush=True)
        return {
            "ok": True,
            "renderOnly": True,
            "durationMs": int(round(elapsed * 1000)),
            "renderedAssets": rendered_assets,
            "cacheHits": cache_hits,
        }

    manifest_path = SPRITES_DIR / "v4_manifest.json"
    existing_manifest: Optional[Dict[str, Any]] = (
        json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else None
    )
    shard_cache: Dict[Tuple[str, str], Dict[str, Tuple[Dict[str, Any], Image.Image]]] = {}

    is_targeted = bool(targets) and existing_manifest is not None
    touched_b_factions = {load_json(p)["faction"] for p in sel_b} if is_targeted else None
    touched_u_factions = {load_json(p)["faction"] for p in sel_u} if is_targeted else None

    scale = int(cfg["scale"])
    ren_cfg = cfg["render"]
    atlas_cfg = cfg["atlas"]

    b_metas_by_fac: Dict[str, List[Tuple[Path, Dict[str, Any], str, bool]]] = {}
    u_metas_by_fac: Dict[str, List[Tuple[Path, Dict[str, Any], str, bool]]] = {}
    all_b_metas: List[Dict[str, Any]] = []
    manifest: Dict[str, Any] = {
        "version": cfg["pipelineVersion"],
        "scale": scale,
        "factions": {},
        "buildings": {},
        "units": {},
    }

    all_factions = sorted({p.parent.name for p in all_b + all_u})
    for bfile in all_b:
        spec = load_json(bfile)
        errs = validate_building_spec(spec, str(bfile.relative_to(ROOT)))
        if errs:
            raise RuntimeError("\n".join(errs))
        fac = spec["faction"]
        if touched_b_factions is not None and fac not in touched_b_factions:
            continue
        fac_path = SPECS_DIR / "factions" / f"{fac}.json"
        fac_spec = load_json(fac_path)
        cdir = get_asset_cache_dir("buildings", fac, spec["id"])
        sign_icon_path = _prepare_guild_sign_icon(spec, cdir)
        digest = compute_asset_hash(
            "building", cfg, fac_spec, spec,
            extra_files=[sign_icon_path] if sign_icon_path is not None else (),
        )
        selected = bfile.resolve() in sel_set
        rerendered = False
        if not selected and (cdir / "metadata.json").exists():
            meta = json.loads((cdir / "metadata.json").read_text(encoding="utf-8"))
            if refresh_sockets and meta.get("frames") and any(f.get("stage") == "build_1" for f in meta["frames"]):
                print(f"  [sockets] refreshing {fac}/{spec['id']}", flush=True)
                meta["sockets"] = _run_blender_sockets_job(spec, cfg_path, fac_path, cdir)
                (cdir / "metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
            cache_hits += 1
        elif not selected and existing_manifest is not None:
            hydrated = _hydrate_asset_from_existing_atlases(
                "building", spec, cfg, cdir, digest, existing_manifest, shard_cache,
            )
            if hydrated is not None:
                meta = hydrated
                if refresh_sockets and spec.get("constructionStages", [1, 2, 3]):
                    print(f"  [sockets] refreshing {fac}/{spec['id']}", flush=True)
                    meta["sockets"] = _run_blender_sockets_job(spec, cfg_path, fac_path, cdir)
                    (cdir / "metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
                cache_hits += 1
                print(f"  [hydrate] building {fac}/{spec['id']}", flush=True)
            else:
                print(f"[build] Rendering building {fac}/{spec['id']}...", flush=True)
                meta, hit = _run_blender_job(
                    "building", spec, cfg_path, fac_path, cdir, False, digest,
                    sign_icon_path=sign_icon_path, finished_only=finished_only,
                )
                if hit:
                    cache_hits += 1
                    print(f"  [cache hit] {fac}/{spec['id']}", flush=True)
                else:
                    rendered_assets += 1
                    rerendered = True
        else:
            print(f"[build] Rendering building {fac}/{spec['id']}...", flush=True)
            meta, hit = _run_blender_job(
                "building", spec, cfg_path, fac_path, cdir, force and selected, digest,
                sign_icon_path=sign_icon_path, finished_only=finished_only,
            )
            if hit:
                cache_hits += 1
                print(f"  [cache hit] {fac}/{spec['id']}", flush=True)
            else:
                rendered_assets += 1
                rerendered = True
        b_metas_by_fac.setdefault(fac, []).append((cdir, meta, digest, rerendered))
        all_b_metas.append(meta)

    for ufile in all_u:
        spec = load_json(ufile)
        errs = validate_unit_spec(spec, str(ufile.relative_to(ROOT)))
        if errs:
            raise RuntimeError("\n".join(errs))
        fac = spec["faction"]
        if touched_u_factions is not None and fac not in touched_u_factions:
            continue
        fac_path = SPECS_DIR / "factions" / f"{fac}.json"
        fac_spec = load_json(fac_path)
        cdir = get_asset_cache_dir("units", fac, spec["id"])
        digest = compute_asset_hash("unit", cfg, fac_spec, spec)
        selected = ufile.resolve() in sel_set
        rerendered = False
        if not selected and (cdir / "metadata.json").exists():
            meta = json.loads((cdir / "metadata.json").read_text(encoding="utf-8"))
            cache_hits += 1
        elif not selected and existing_manifest is not None:
            hydrated = _hydrate_asset_from_existing_atlases(
                "unit", spec, cfg, cdir, digest, existing_manifest, shard_cache,
            )
            if hydrated is not None:
                meta = hydrated
                cache_hits += 1
                print(f"  [hydrate] unit {fac}/{spec['id']}", flush=True)
            else:
                print(f"[build] Rendering unit {fac}/{spec['id']}...", flush=True)
                meta, hit = _run_blender_job("unit", spec, cfg_path, fac_path, cdir, False, digest)
                if hit:
                    cache_hits += 1
                    print(f"  [cache hit] {fac}/{spec['id']}", flush=True)
                else:
                    rendered_assets += 1
                    rerendered = True
        else:
            print(f"[build] Rendering unit {fac}/{spec['id']}...", flush=True)
            meta, hit = _run_blender_job("unit", spec, cfg_path, fac_path, cdir, force and selected, digest)
            if hit:
                cache_hits += 1
                print(f"  [cache hit] {fac}/{spec['id']}", flush=True)
            else:
                rendered_assets += 1
                rerendered = True
        u_metas_by_fac.setdefault(fac, []).append((cdir, meta, digest, rerendered))

    # Step 2: Load cached/re-processed trimmed frames & pack sharded atlases
    factions = sorted(set(all_factions) | set((existing_manifest or {}).get("factions", {}).keys()))
    for fac in factions:
        prev_fac = (existing_manifest or {}).get("factions", {}).get(fac, {})
        fac_entry: Dict[str, Any] = {"buildingShards": [], "unitShards": []}

        if touched_b_factions is not None and fac not in touched_b_factions and existing_manifest is not None:
            fac_entry["buildingShards"] = prev_fac.get("buildingShards", [])
            for bk, binfo in existing_manifest.get("buildings", {}).items():
                if binfo.get("faction") == fac:
                    manifest["buildings"][bk] = binfo
        else:
            b_items: List[Dict[str, Any]] = []
            for cdir, meta, digest, rerendered in b_metas_by_fac.get(fac, []):
                manifest["buildings"][meta["key"]] = {
                    "faction": fac,
                    "stages": [f["stage"] for f in meta["frames"] if f["stage"] in ("build_1", "build_2", "build_3")],
                    "sockets": meta.get("sockets", {}),
                }
                b_items.extend(_load_or_process_frames(cdir, meta, scale, ren_cfg, is_unit=False, digest=digest, force_process=rerendered, only_finished_update=finished_only))
            if b_items:
                fac_entry["buildingShards"] = pack_sharded_group(f"buildings_{fac}_v4", b_items, atlas_cfg, scale, with_tunic=False)

        if touched_u_factions is not None and fac not in touched_u_factions and existing_manifest is not None:
            fac_entry["unitShards"] = prev_fac.get("unitShards", [])
            for uk, uinfo in existing_manifest.get("units", {}).items():
                if uinfo.get("faction") == fac:
                    manifest["units"][uk] = uinfo
        else:
            u_items: List[Dict[str, Any]] = []
            for cdir, meta, digest, rerendered in u_metas_by_fac.get(fac, []):
                acounts: Dict[str, int] = {}
                for fr in meta["frames"]:
                    ac = fr["action"]
                    acounts[ac] = max(acounts.get(ac, 0), fr["idx"] + 1)
                u_items.extend(_load_or_process_frames(cdir, meta, scale, ren_cfg, is_unit=True, digest=digest, force_process=rerendered))
                parts = meta["key"].split("_", 1)
                manifest["units"][meta["key"]] = {
                    "faction": fac,
                    "role": parts[1] if len(parts) > 1 else meta["key"],
                    "actionCounts": acounts,
                    "carryOffsets": meta.get("carryOffsets", {}),
                    "mouthOffset": meta.get("mouthOffset"),
                }
            if u_items:
                fac_entry["unitShards"] = pack_sharded_group(f"units_{fac}_v4", u_items, atlas_cfg, scale, with_tunic=True)
        manifest["factions"][fac] = fac_entry

    mpath = write_v4_manifest(manifest)
    updated_b = merge_building_sockets(all_b_metas)
    rpath = write_v4_registry_ts(manifest)
    elapsed = time.time() - t0
    print(f"[build] Complete in {elapsed:.1f}s (rendered={rendered_assets}, cacheHits={cache_hits}, socketsUpdated={updated_b})", flush=True)
    print(f"  manifest: {mpath.relative_to(ROOT)}", flush=True)
    print(f"  registry: {rpath.relative_to(ROOT) if rpath else 'skipped'}", flush=True)

    summary: Dict[str, Any] = {
        "ok": True,
        "durationMs": int(round(elapsed * 1000)),
        "renderedAssets": rendered_assets,
        "cacheHits": cache_hits,
    }
    if do_qa:
        summary["qa"] = run_qa(strict=False)
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="SCE Studio Asset Pipeline v4 CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_mat = sub.add_parser("materials", help="Build seamless painterly PBR materials")
    p_mat.add_argument("names", nargs="*")

    p_bld = sub.add_parser("build", help="Render, post-process, pack, and sync v4 assets")
    p_bld.add_argument("targets", nargs="*", help="Optional targets like romans/mill or romans/woodcutter")
    p_bld.add_argument("--force", action="store_true", help="Ignore cache for selected targets")
    p_bld.add_argument("--qa", action="store_true", help="Run visual QA report after build")
    p_bld.add_argument("--render-only", action="store_true", help="Only render targeted assets into cache without packing")
    p_bld.add_argument("--refresh-sockets", action="store_true", help="Refresh projected 3D sockets for cached/hydrated buildings without re-rendering pixels")
    p_bld.add_argument("--finished-only", action="store_true", help="Re-render only the finished stage of targeted buildings while preserving cached build_1..3 and mechanism frames")

    p_qa = sub.add_parser("qa", help="Run strict automated QA gate and generate visual sheets")
    p_qa.add_argument("--strict", action="store_true")

    args = parser.parse_args()
    if args.cmd == "materials":
        build_materials(args.names or None)
    elif args.cmd == "build":
        res = cmd_build(
            args.targets or None,
            force=args.force,
            do_qa=args.qa,
            render_only=args.render_only,
            refresh_sockets=args.refresh_sockets,
            finished_only=args.finished_only,
        )
        print(json.dumps({"summary": {k: v for k, v in res.items() if k != "qa"}}), flush=True)
    elif args.cmd == "qa":
        run_qa(strict=args.strict)


if __name__ == "__main__":
    main()
