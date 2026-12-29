#!/usr/bin/env python3
"""
Studio Asset Pipeline v4 — Headless Blender 4.0 Render Job Entrypoint

Invoked as:
  blender --background --python pipeline/blender/render_entry.py -- --job /path/to/job.json

Renders all frames of a building (finished + 3D construction stages + isolated
mechanisms) or unit action inside a single persistent Cycles process, emitting
raw multi-pass PNGs (`beauty`, `mask`, `depth`, `normal`) + `metadata.json`
containing exact 3D-projected logical pixel sockets.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any, Dict

import bpy

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from building_builder import (
    build_mill_sail_rotor,
    build_mine_fire,
    build_minecart,
    build_oven_fire,
    build_roman_building,
    build_saw_mechanism,
)
from pipeline.schema import EXTRA_ANCHORS, get_building_anchor, get_size_cfg
from materials import MaterialLibrary
from scene_rig import (
    add_shadow_catcher_plane,
    configure_render_quality,
    project_world_to_logical_px,
    reset_scene,
    set_output_prefix,
    setup_dimetric_camera,
    setup_lighting_and_world,
    setup_passes_and_compositor,
    verify_projection_math,
)
from settler_anims import apply_settler_pose
from settler_builder import build_roman_settler

DIR_YAW_DEG = {
    "s": 0.0,
    "se": 45.0,
    "e": 90.0,
    "ne": 135.0,
    "n": 180.0,
}


def _rename_blender_output(out_dir: Path, prefix: str, frame_num: int) -> None:
    suffix = f"{frame_num:04d}.png"
    for pass_name in ("beauty", "mask", "depth", "normal", "ground"):
        src = out_dir / f"{prefix}_{pass_name}_{suffix}"
        dst = out_dir / f"{prefix}_{pass_name}.png"
        if src.exists():
            src.replace(dst)


def _render_frame(scene: bpy.types.Scene, out_node, out_dir: Path, prefix: str) -> None:
    set_output_prefix(out_node, prefix)
    scene.frame_set(1)
    bpy.ops.render.render(write_still=False)
    _rename_blender_output(out_dir, prefix, 1)


def _clear_collection(col: bpy.types.Collection) -> None:
    for obj in list(col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(col)


def run_building_job(job: Dict[str, Any], cfg: Dict[str, Any], faction_spec: Dict[str, Any]) -> Dict[str, Any]:
    spec = job["spec"]
    out_dir = Path(job["outDir"])
    size_cfg = get_size_cfg(cfg, spec["sizeClass"])
    lw, lh = int(size_cfg["w"]), int(size_cfg["h"])
    anc = get_building_anchor(cfg, spec["sizeClass"])
    ax, ay = float(anc["x"]), float(anc["y"])

    scene = reset_scene()
    configure_render_quality(scene, cfg, int(cfg["render"]["buildingSamples"]))
    cam = setup_dimetric_camera(scene, cfg, lw, lh, ax, ay)
    verify_projection_math(scene, cam, lw, lh, ax, ay)
    setup_lighting_and_world(scene, cfg)
    shadow_size = 2.0 if spec["sizeClass"].startswith("decor_") else 3.4
    add_shadow_catcher_plane(scene, size=shadow_size, z=0.0, circular=spec["sizeClass"].startswith("decor_"))
    comp = setup_passes_and_compositor(scene, out_dir, "init")
    mats = MaterialLibrary(faction_spec, cfg["lighting"])

    spec_stages = spec.get("constructionStages", [1, 2, 3])
    sockets_only = bool(job.get("socketsOnly", False))
    finished_only = bool(job.get("finishedOnly", False))
    sign_icon_path = Path(job["signIconPath"]) if job.get("signIconPath") else None
    stages = ["finished"] if (sockets_only or finished_only) else job.get("stages", ["finished"] + [f"build_{s}" for s in spec_stages])
    base_key = f"{spec['faction']}_{spec['id']}"
    meta: Dict[str, Any] = {
        "kind": "building",
        "key": base_key,
        "logicalW": lw,
        "logicalH": lh,
        "anchorX": ax,
        "anchorY": ay,
        "frames": [],
        "sockets": {},
    }

    for st in stages:
        col, wsock = build_roman_building(scene, spec, mats, stage=st, sign_icon_path=sign_icon_path)
        frame_key = base_key if st == "finished" else f"{base_key}_{st}"
        if not sockets_only:
            _render_frame(scene, comp["output_node"], out_dir, frame_key)
        meta["frames"].append({"key": frame_key, "stage": st, "w": lw, "h": lh, "ax": ax, "ay": ay})

        if st == "finished":
            proj = lambda pt: project_world_to_logical_px(scene, cam, pt, lw, lh, ax, ay)
            ridge = proj((0.0, 0.0, float(wsock.get("roofRidgeZ", 1.2))))
            psock: Dict[str, Any] = {"roofRidgeY": round(ridge["y"], 1)}
            if wsock.get("chimneys"):
                psock["chimneys"] = [{**proj(c["world"]), "style": c["style"], "scale": c["scale"]} for c in wsock["chimneys"]]
            if wsock.get("fires"):
                psock["fires"] = [
                    {**proj(f["world"]), "kind": f["kind"], "scale": f["scale"], **({"idleEmbers": True} if f.get("idleEmbers") else {})}
                    for f in wsock["fires"]
                ]
            if wsock.get("windows"):
                psock["windows"] = [{**proj(wi["world"]), "scale": wi["scale"]} for wi in wsock["windows"]]
            if wsock.get("steam"):
                psock["steam"] = [{**proj(s["world"]), "scale": s["scale"]} for s in wsock["steam"]]
            if wsock.get("waterSpouts"):
                spouts = []
                for s in wsock["waterSpouts"]:
                    sp = proj(s["world"])
                    bs = proj(s["basinWorld"])
                    spouts.append({
                        "x": sp["x"],
                        "y": sp["y"],
                        "dropH": round(max(4.0, bs["y"] - sp["y"]), 1),
                        "basinX": bs["x"],
                        "basinY": bs["y"],
                    })
                psock["waterSpouts"] = spouts
            if wsock.get("well"):
                psock["well"] = {**proj(wsock["well"]["world"]), "bobAmp": wsock["well"].get("bobAmp", 2.2)}
            if wsock.get("paddock"):
                pd = wsock["paddock"]
                psock["paddock"] = {
                    "corners": [proj(pt) for pt in pd["cornersWorld"]],
                    "animalScale": pd["animalScale"],
                    "baseCount": pd["baseCount"],
                    "activeCount": pd["activeCount"],
                }
            if wsock.get("mineRail"):
                mr = wsock["mineRail"]
                op = proj(mr["outerWorld"])
                ap = proj(mr["archWorld"])
                fp = proj(mr["fireWorld"])
                lp = proj(mr["lanternWorld"])
                psock["mineRail"] = {
                    "outerX": op["x"],
                    "outerY": op["y"],
                    "archX": ap["x"],
                    "archY": ap["y"],
                    "dir": mr["dir"],
                    "fireX": fp["x"],
                    "fireY": fp["y"],
                    "lanternX": lp["x"],
                    "lanternY": lp["y"],
                }
            if wsock.get("banner"):
                psock["banner"] = {**proj(wsock["banner"]["world"]), "scale": wsock["banner"]["scale"]}
            if wsock.get("door"):
                d = wsock["door"]
                psock["door"] = {
                    **proj(d["world"]),
                    "side": d["side"],
                    "w": round(max(7.2, float(d.get("w", 0.22)) * 34.0), 1),
                    "h": round(max(12.0, float(d.get("h", 0.34)) * 0.94 * 39.1918), 1),
                    "style": d.get("style", "door"),
                }
            if wsock.get("sign"):
                sg = wsock["sign"]
                psock["sign"] = {
                    **proj(sg["world"]),
                    "side": sg["side"],
                    "sizePx": round(float(sg.get("size", 0.28)) * 36.0, 1),
                }
            if wsock.get("millHub"):
                mh = proj(wsock["millHub"]["world"])
                psock["millHub"] = {
                    "x": mh["x"], "y": mh["y"], "facing": wsock["millHub"]["facing"],
                    "shadowX": round(mh["x"] + 9.0, 1), "shadowY": round(mh["y"] + 12.0, 1),
                }
            if wsock.get("saw"):
                sv = proj(wsock["saw"]["world"])
                psock["saw"] = {"x": sv["x"], "y": sv["y"], "kind": wsock["saw"]["kind"], "scale": 1.0}
            meta["sockets"] = psock
        _clear_collection(col)

    if sockets_only or finished_only:
        return meta

    # Isolated 3D mechanisms (rendered at dedicated centered mechanism camera)
    mech = spec.get("mechanism", {})
    mkind = mech.get("kind", "none")
    if job.get("renderMechanisms", True) and mkind != "none":
        configure_render_quality(scene, cfg, int(cfg["render"]["mechanismSamples"]))
        bpy.data.objects.remove(bpy.data.objects["ShadowCatcher"], do_unlink=True)
        bpy.data.objects.remove(cam, do_unlink=True)

        if mkind == "mill":
            ms = get_size_cfg(cfg, "millBlades")
            mlw, mlh = int(ms["w"]), int(ms["h"])
            mcam = setup_dimetric_camera(scene, cfg, mlw, mlh, 0.5, 0.5)
            n_frames = int(mech.get("frames", 8))
            for i in range(n_frames):
                ang = i * (math.pi / 2.0 / n_frames) * 2.0  # crisp periodic 90 deg rotation across 8 frames
                col_b = build_mill_sail_rotor(scene, spec, mats, ang, shadow_mode=False)
                fk_b = f"{spec['faction']}_mill_blades_{i}"
                _render_frame(scene, comp["output_node"], out_dir, fk_b)
                meta["frames"].append({"key": fk_b, "stage": "mechanism", "w": mlw, "h": mlh, "ax": 0.5, "ay": 0.5})
                _clear_collection(col_b)

                col_s = build_mill_sail_rotor(scene, spec, mats, ang, shadow_mode=True)
                fk_s = f"{spec['faction']}_mill_shadow_{i}"
                _render_frame(scene, comp["output_node"], out_dir, fk_s)
                meta["frames"].append({"key": fk_s, "stage": "mechanism", "w": mlw, "h": mlh, "ax": 0.5, "ay": 0.5})
                _clear_collection(col_s)
            bpy.data.objects.remove(mcam, do_unlink=True)

        elif mkind == "sawmill":
            ms = get_size_cfg(cfg, "sawBlade")
            mlw, mlh = int(ms["w"]), int(ms["h"])
            mcam = setup_dimetric_camera(scene, cfg, mlw, mlh, 0.5, 0.5)
            for i in range(int(mech.get("frames", 4))):
                col_s = build_saw_mechanism(scene, mats, i)
                fk = f"{spec['faction']}_saw_{i}"
                _render_frame(scene, comp["output_node"], out_dir, fk)
                meta["frames"].append({"key": fk, "stage": "mechanism", "w": mlw, "h": mlh, "ax": 0.5, "ay": 0.5})
                _clear_collection(col_s)
            bpy.data.objects.remove(mcam, do_unlink=True)

        elif mkind == "bakery_oven":
            ms = get_size_cfg(cfg, "ovenFire")
            mlw, mlh = int(ms["w"]), int(ms["h"])
            mcam = setup_dimetric_camera(scene, cfg, mlw, mlh, 0.5, 0.5)
            for i in range(int(mech.get("frames", 4))):
                col_f = build_oven_fire(scene, mats, i)
                fk = f"{base_key}_fire_{i}"
                _render_frame(scene, comp["output_node"], out_dir, fk)
                meta["frames"].append({"key": fk, "stage": "mechanism", "w": mlw, "h": mlh, "ax": 0.5, "ay": 0.5})
                _clear_collection(col_f)
            bpy.data.objects.remove(mcam, do_unlink=True)

        elif mkind == "mine":
            fs = get_size_cfg(cfg, "mineFire")
            flw, flh = int(fs["w"]), int(fs["h"])
            mcam = setup_dimetric_camera(scene, cfg, flw, flh, 0.5, 0.5)
            for i in range(int(mech.get("frames", 4))):
                col_f = build_mine_fire(scene, mats, i)
                fk = f"{spec['faction']}_mine_fire_{i}"
                _render_frame(scene, comp["output_node"], out_dir, fk)
                meta["frames"].append({"key": fk, "stage": "mechanism", "w": flw, "h": flh, "ax": 0.5, "ay": 0.5})
                _clear_collection(col_f)
            bpy.data.objects.remove(mcam, do_unlink=True)

            cs = get_size_cfg(cfg, "mineCart")
            clw, clh = int(cs["w"]), int(cs["h"])
            cax, cay = float(EXTRA_ANCHORS["mineCart"]["x"]), float(EXTRA_ANCHORS["mineCart"]["y"])
            ccam = setup_dimetric_camera(scene, cfg, clw, clh, cax, cay)
            for i in range(2):
                col_c = build_minecart(scene, mats, i)
                fk = f"{spec['faction']}_minecart_{i}"
                _render_frame(scene, comp["output_node"], out_dir, fk)
                meta["frames"].append({"key": fk, "stage": "mechanism", "w": clw, "h": clh, "ax": cax, "ay": cay})
                _clear_collection(col_c)
            bpy.data.objects.remove(ccam, do_unlink=True)

    return meta


def run_unit_job(job: Dict[str, Any], cfg: Dict[str, Any], faction_spec: Dict[str, Any]) -> Dict[str, Any]:
    spec = job["spec"]
    out_dir = Path(job["outDir"])
    size_cfg = cfg["sizes"]["unit"]
    lw, lh = int(size_cfg["w"]), int(size_cfg["h"])
    ax, ay = float(cfg["anchors"]["unit"]["x"]), float(cfg["anchors"]["unit"]["y"])

    scene = reset_scene()
    configure_render_quality(scene, cfg, int(cfg["render"]["unitSamples"]))
    cam = setup_dimetric_camera(scene, cfg, lw, lh, ax, ay)
    verify_projection_math(scene, cam, lw, lh, ax, ay)
    setup_lighting_and_world(scene, cfg, is_unit=True)
    add_shadow_catcher_plane(scene, size=0.42, z=0.0, circular=True)
    comp = setup_passes_and_compositor(scene, out_dir, "init")
    mats = MaterialLibrary(faction_spec, cfg["lighting"])

    rig = build_roman_settler(scene, spec, mats)
    pivot = rig["pivot"]
    arm = rig["armature"]

    actions_filter = job.get("actions")
    role = spec["role"]
    faction = spec["faction"]
    meta: Dict[str, Any] = {
        "kind": "unit",
        "key": f"{faction}_{role}",
        "logicalW": lw,
        "logicalH": lh,
        "anchorX": ax,
        "anchorY": ay,
        "frames": [],
        "carryOffsets": {},
        "mouthOffset": None,
    }

    for act_name, act_cfg in spec["actions"].items():
        if actions_filter and act_name not in actions_filter:
            continue
        anim_id = act_cfg.get("anim", act_name)
        n_frames = int(act_cfg["frames"])
        for d in act_cfg["dirs"]:
            # Character default faces -Y (SW). Yaw rotates around world +Z:
            # Blender cam looks along (-0.612, 0.612, -0.5) so facing cam = yaw +45°!
            # Map canonical dirs {s, se, e, ne, n} cleanly around camera:
            cam_facing_yaw = 45.0
            yaw = math.radians(cam_facing_yaw + DIR_YAW_DEG[d])
            pivot.rotation_euler = (0.0, 0.0, yaw)

            for fi in range(n_frames):
                if arm is not None:
                    apply_settler_pose(arm, anim_id, fi, n_frames, spec["proportions"])
                fk = f"{faction}_{role}_{act_name}_{d}_{fi}"
                _render_frame(scene, comp["output_node"], out_dir, fk)
                meta["frames"].append({
                    "key": fk,
                    "action": act_name,
                    "dir": d,
                    "idx": fi,
                    "w": lw,
                    "h": lh,
                    "ax": ax,
                    "ay": ay,
                })
                if fi == 0 and act_name == "walk" and not rig["custom"]:
                    bpy.context.view_layer.update()
                    cs = rig["carry_socket"].matrix_world.translation
                    pt = project_world_to_logical_px(scene, cam, tuple(cs), lw, lh, ax, ay)
                    meta["carryOffsets"][d] = {
                        "x": pt["x"],
                        "y": pt["y"],
                        "inFront": d in ("s", "se", "e"),
                    }
                    if d == "s":
                        ms = rig["mouth_socket"].matrix_world.translation
                        meta["mouthOffset"] = project_world_to_logical_px(scene, cam, tuple(ms), lw, lh, ax, ay)
    return meta


def main() -> None:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--job", required=True, help="Path to render job JSON")
    args = parser.parse_args(argv)

    with open(args.job, "r", encoding="utf-8") as f:
        job = json.load(f)
    with open(job["configPath"], "r", encoding="utf-8") as f:
        cfg = json.load(f)
    with open(job["factionPath"], "r", encoding="utf-8") as f:
        faction_spec = json.load(f)

    if job["kind"] == "building":
        meta = run_building_job(job, cfg, faction_spec)
    elif job["kind"] == "unit":
        meta = run_unit_job(job, cfg, faction_spec)
    else:
        raise ValueError(f"Unknown job kind: {job['kind']}")

    out_meta = Path(job["outDir"]) / "metadata.json"
    out_meta.parent.mkdir(parents=True, exist_ok=True)
    with open(out_meta, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"[blender] Rendered {len(meta['frames'])} frame(s) -> {out_meta}")


if __name__ == "__main__":
    main()
