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
from pipeline.schema import load_json, validate_building_spec, validate_pipeline_config, validate_unit_spec
from pipeline.sync_ts_specs import merge_building_sockets, write_v4_registry_ts

SPECS_DIR = ROOT / "pipeline" / "specs"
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
        if tag in norm or p.parent.name.lower() in norm or p.stem.lower() in norm:
            sel_b.append(p)
    for p in u_files:
        tag = f"{p.parent.name}/{p.stem}".lower()
        if tag in norm or p.parent.name.lower() in norm or p.stem.lower() in norm:
            sel_u.append(p)
    return sel_b, sel_u


def _run_blender_job(
    kind: str,
    spec: Dict[str, Any],
    cfg_path: Path,
    fac_path: Path,
    out_dir: Path,
    force: bool,
    digest: str,
) -> Tuple[Dict[str, Any], bool]:
    if not force and is_cache_hit(out_dir, digest):
        meta = json.loads((out_dir / "metadata.json").read_text(encoding="utf-8"))
        return meta, True

    out_dir.mkdir(parents=True, exist_ok=True)
    # Invalidate processed cache whenever Blender re-renders
    proc_manifest = out_dir / "processed" / "frames.json"
    if proc_manifest.exists():
        proc_manifest.unlink()

    job = {
        "kind": kind,
        "spec": spec,
        "configPath": str(cfg_path),
        "factionPath": str(fac_path),
        "outDir": str(out_dir),
    }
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

    write_cache_stamp(out_dir, digest)
    meta = json.loads((out_dir / "metadata.json").read_text(encoding="utf-8"))
    return meta, False


def _load_or_process_frames(
    cdir: Path,
    meta: Dict[str, Any],
    scale: int,
    ren_cfg: Dict[str, Any],
    is_unit: bool,
    digest: str,
    force_process: bool,
) -> List[Dict[str, Any]]:
    proc_dir = cdir / "processed"
    proc_meta_path = proc_dir / "frames.json"
    if not force_process and proc_meta_path.exists():
        saved = json.loads(proc_meta_path.read_text(encoding="utf-8"))
        if saved.get("digest") == digest:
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


def cmd_build(targets: Optional[List[str]], force: bool, do_qa: bool) -> Dict[str, Any]:
    t0 = time.time()
    cfg_path = SPECS_DIR / "pipeline_config.json"
    cfg = load_json(cfg_path)
    cfg_errs = validate_pipeline_config(cfg)
    if cfg_errs:
        raise RuntimeError("\n".join(cfg_errs))

    all_b, all_u = _discover_specs(None)
    sel_b, sel_u = _discover_specs(targets)
    sel_set = {p.resolve() for p in sel_b + sel_u}

    scale = int(cfg["scale"])
    ren_cfg = cfg["render"]
    atlas_cfg = cfg["atlas"]
    cache_hits = 0
    rendered_assets = 0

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

    for bfile in all_b:
        spec = load_json(bfile)
        errs = validate_building_spec(spec, str(bfile.relative_to(ROOT)))
        if errs:
            raise RuntimeError("\n".join(errs))
        fac = spec["faction"]
        fac_path = SPECS_DIR / "factions" / f"{fac}.json"
        fac_spec = load_json(fac_path)
        cdir = get_asset_cache_dir("buildings", fac, spec["id"])
        digest = compute_asset_hash("building", cfg, fac_spec, spec)
        selected = bfile.resolve() in sel_set
        rerendered = False
        if not selected and (cdir / "metadata.json").exists():
            meta = json.loads((cdir / "metadata.json").read_text(encoding="utf-8"))
            cache_hits += 1
        else:
            print(f"[build] Rendering building {fac}/{spec['id']}...", flush=True)
            meta, hit = _run_blender_job("building", spec, cfg_path, fac_path, cdir, force and selected, digest)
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
        fac_path = SPECS_DIR / "factions" / f"{fac}.json"
        fac_spec = load_json(fac_path)
        cdir = get_asset_cache_dir("units", fac, spec["id"])
        digest = compute_asset_hash("unit", cfg, fac_spec, spec)
        selected = ufile.resolve() in sel_set
        rerendered = False
        if not selected and (cdir / "metadata.json").exists():
            meta = json.loads((cdir / "metadata.json").read_text(encoding="utf-8"))
            cache_hits += 1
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
    factions = sorted(set(b_metas_by_fac.keys()) | set(u_metas_by_fac.keys()))
    for fac in factions:
        fac_entry: Dict[str, Any] = {"buildingShards": [], "unitShards": []}
        b_items: List[Dict[str, Any]] = []
        for cdir, meta, digest, rerendered in b_metas_by_fac.get(fac, []):
            manifest["buildings"][meta["key"]] = {
                "faction": fac,
                "stages": [f["stage"] for f in meta["frames"] if f["stage"] in ("build_1", "build_2", "build_3")],
                "sockets": meta.get("sockets", {}),
            }
            b_items.extend(_load_or_process_frames(cdir, meta, scale, ren_cfg, is_unit=False, digest=digest, force_process=rerendered))
        if b_items:
            fac_entry["buildingShards"] = pack_sharded_group(f"buildings_{fac}_v4", b_items, atlas_cfg, scale, with_tunic=False)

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
    print(f"  registry: {rpath.relative_to(ROOT)}", flush=True)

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

    p_qa = sub.add_parser("qa", help="Run strict automated QA gate and generate visual sheets")
    p_qa.add_argument("--strict", action="store_true")

    args = parser.parse_args()
    if args.cmd == "materials":
        build_materials(args.names or None)
    elif args.cmd == "build":
        res = cmd_build(args.targets or None, force=args.force, do_qa=args.qa)
        print(json.dumps({"summary": {k: v for k, v in res.items() if k != "qa"}}), flush=True)
    elif args.cmd == "qa":
        run_qa(strict=args.strict)


if __name__ == "__main__":
    main()
