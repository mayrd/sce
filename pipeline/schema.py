#!/usr/bin/env python3
"""
Studio Asset Pipeline v4 — Declarative Spec Schema Validation

Validates pipeline_config.json, faction specs, building specs, and unit specs
with strict structural & range checks so invalid edits fail cleanly in CLI and
the Browser Workbench before Blender launches.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parents[1]
SPECS_DIR = ROOT / "pipeline" / "specs"

ALLOWED_BUILDING_CLASSES = {"small", "medium", "large", "decor_small", "decor_medium", "decor_grand"}
ALLOWED_MECHANISMS = {"none", "mill", "sawmill", "bakery_oven", "mine"}
ALLOWED_UNIT_ACTIONS = {"walk", "carry", "work", "idle", "crouch", "death"}
ALLOWED_ROOF_STYLES = {"gable", "hip", "cone", "flat_crenel", "lean_to"}
ALLOWED_PROPS = {
    "chopping_block",
    "log_stack",
    "planks_stack",
    "nursery_beds",
    "water_barrel",
    "trellis",
    "jib_crane",
    "stone_blocks",
    "rubble_pile",
    "workbench",
    "hay_bales",
    "farm_cart",
    "flour_sacks",
    "hoist_arm",
    "bread_oven",
    "bread_awning",
    "firewood_rack",
    "flower_boxes",
    "courtyard_well",
    "torch_sconce",
    "banner_pole",
    "mine_rails",
    "ore_pile",
    "mine_lantern",
    "blast_furnace",
    "anvil",
    "quench_tub",
    "weapon_rack",
    "archery_target",
    "training_dummy",
    "cargo_crates",
    "amphora_rack",
    "aqueduct_arch",
    "stone_basin",
    "fish_nets",
    "rowboat",
    "butcher_stall",
    "sheep_paddock",
    "hay_trough",
    "brew_kettle",
    "oak_casks",
    "vine_trellis",
    "wine_press",
    "herb_garden",
    "balcony_loggia",
    "flower_urn",
    "ionic_column",
    "triumph_arch",
    "marble_bust",
    "roman_obelisk",
}

# Kept here rather than pipeline_config.json so existing cached asset digests stay valid.
EXTRA_SIZES: Dict[str, Dict[str, int]] = {
    "decor_small": {"w": 68, "h": 72},
    "decor_medium": {"w": 80, "h": 92},
    "decor_grand": {"w": 100, "h": 102},
    "mineFire": {"w": 42, "h": 40},
    "mineCart": {"w": 28, "h": 26},
}
EXTRA_ANCHORS: Dict[str, Dict[str, float]] = {
    "decor": {"x": 0.5, "y": 0.78},
    "mineCart": {"x": 0.5, "y": 0.85},
}


def get_size_cfg(cfg: Dict[str, Any], size_key: str) -> Dict[str, int]:
    sizes = cfg.get("sizes", {})
    if size_key in sizes:
        return sizes[size_key]
    if size_key in EXTRA_SIZES:
        return EXTRA_SIZES[size_key]
    raise KeyError(f"Unknown sizeClass/mechanism size '{size_key}'")


def get_building_anchor(cfg: Dict[str, Any], size_class: str) -> Dict[str, float]:
    if size_class.startswith("decor_"):
        return EXTRA_ANCHORS["decor"]
    return cfg["anchors"]["building"]


def load_json(path: Path) -> Dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError(f"{path}: root must be a JSON object")
    return data


def _require_keys(obj: Dict[str, Any], keys: Tuple[str, ...], ctx: str) -> None:
    for k in keys:
        if k not in obj:
            raise ValueError(f"{ctx}: missing required key '{k}'")


def _check_num(val: Any, lo: float, hi: float, name: str, ctx: str) -> None:
    if not isinstance(val, (int, float)) or isinstance(val, bool):
        raise ValueError(f"{ctx}: '{name}' must be a number")
    if val < lo or val > hi:
        raise ValueError(f"{ctx}: '{name}'={val} out of range [{lo}, {hi}]")


def validate_pipeline_config(cfg: Dict[str, Any]) -> List[str]:
    errors: List[str] = []
    try:
        _require_keys(cfg, ("pipelineVersion", "scale", "camera", "lighting", "render", "sizes", "anchors"), "pipeline_config")
        _check_num(cfg["scale"], 1, 4, "scale", "pipeline_config")
        cam = cfg["camera"]
        _require_keys(cam, ("rotXDeg", "rotYDeg", "rotZDeg"), "pipeline_config.camera")
        _check_num(cam["rotXDeg"], 45, 75, "rotXDeg", "pipeline_config.camera")
        ren = cfg["render"]
        _check_num(ren["buildingSamples"], 4, 256, "buildingSamples", "pipeline_config.render")
        _check_num(ren["unitSamples"], 4, 256, "unitSamples", "pipeline_config.render")
        _check_num(ren["supersample"], 1.0, 2.5, "supersample", "pipeline_config.render")
    except ValueError as e:
        errors.append(str(e))
    return errors


def validate_building_spec(spec: Dict[str, Any], label: str = "building") -> List[str]:
    errors: List[str] = []
    try:
        _require_keys(spec, ("id", "faction", "buildingType", "sizeClass", "footprintTiles", "archetype", "params"), label)
        if spec["sizeClass"] not in ALLOWED_BUILDING_CLASSES:
            errors.append(f"{label}: invalid sizeClass '{spec['sizeClass']}'")
        fp = spec["footprintTiles"]
        _check_num(fp, 1, 5, "footprintTiles", label)
        params = spec["params"]
        if not isinstance(params, dict):
            raise ValueError(f"{label}: params must be an object")
        for key, lo, hi in (
            ("baseWidth", 0.3, 4.5),
            ("baseDepth", 0.3, 4.5),
            ("wallHeight", 0.25, 3.5),
            ("roofHeight", 0.0, 2.5),
            ("roofOverhang", 0.0, 0.5),
            ("scaleMul", 0.5, 1.8),
        ):
            if key in params:
                _check_num(params[key], lo, hi, f"params.{key}", label)
        if "roofStyle" in params and params["roofStyle"] not in ALLOWED_ROOF_STYLES:
            errors.append(f"{label}: invalid params.roofStyle '{params['roofStyle']}'")
        mech = spec.get("mechanism", {})
        if isinstance(mech, dict) and mech.get("kind", "none") not in ALLOWED_MECHANISMS:
            errors.append(f"{label}: invalid mechanism.kind '{mech.get('kind')}'")
        for prop in spec.get("props", []):
            if prop not in ALLOWED_PROPS:
                errors.append(f"{label}: unknown prop '{prop}'")
        if "customMesh" in spec and spec["customMesh"] is not None:
            if not isinstance(spec["customMesh"], str):
                errors.append(f"{label}: customMesh must be string or null")
        stages = spec.get("constructionStages", [1, 2, 3])
        if not isinstance(stages, list):
            errors.append(f"{label}: constructionStages must be a list")
        if "iconId" in spec and spec["iconId"] is not None:
            if not isinstance(spec["iconId"], str) or not spec["iconId"].strip():
                errors.append(f"{label}: iconId must be a non-empty string or null")
        if "signPlacement" in spec and spec["signPlacement"] is not None:
            sp = spec["signPlacement"]
            if not isinstance(sp, dict):
                errors.append(f"{label}: signPlacement must be an object or null")
            else:
                if sp.get("side", "sw") not in ("sw", "se"):
                    errors.append(f"{label}: signPlacement.side must be 'sw' or 'se'")
                if "pos" in sp and (not isinstance(sp["pos"], list) or len(sp["pos"]) != 3):
                    errors.append(f"{label}: signPlacement.pos must be [x, y, z]")
    except ValueError as e:
        errors.append(str(e))
    return errors


def validate_unit_spec(spec: Dict[str, Any], label: str = "unit") -> List[str]:
    errors: List[str] = []
    try:
        _require_keys(spec, ("id", "faction", "role", "proportions", "outfit", "actions"), label)
        prop = spec["proportions"]
        for key, lo, hi in (
            ("heightScale", 0.6, 1.5),
            ("headScale", 0.7, 1.6),
            ("shoulderWidth", 0.6, 1.5),
            ("strideScale", 0.5, 1.6),
            ("bobScale", 0.2, 2.0),
            ("swingScale", 0.3, 1.8),
        ):
            if key in prop:
                _check_num(prop[key], lo, hi, f"proportions.{key}", label)
        actions = spec["actions"]
        if not isinstance(actions, dict) or not actions:
            raise ValueError(f"{label}: actions must be a non-empty object")
        for act_name, act_cfg in actions.items():
            if act_name not in ALLOWED_UNIT_ACTIONS:
                errors.append(f"{label}: unknown action '{act_name}'")
                continue
            _check_num(act_cfg.get("frames"), 1, 24, f"actions.{act_name}.frames", label)
            dirs = act_cfg.get("dirs", [])
            if not isinstance(dirs, list) or not dirs:
                errors.append(f"{label}: actions.{act_name}.dirs must be non-empty list")
        if "customMesh" in spec and spec["customMesh"] is not None:
            if not isinstance(spec["customMesh"], str):
                errors.append(f"{label}: customMesh must be string or null")
    except ValueError as e:
        errors.append(str(e))
    return errors


def validate_spec_by_category(category: str, spec: Dict[str, Any], label: str = "spec") -> List[str]:
    if category == "buildings":
        return validate_building_spec(spec, label)
    if category == "units":
        return validate_unit_spec(spec, label)
    if category == "config":
        return validate_pipeline_config(spec)
    return [f"Unknown spec category '{category}'"]


if __name__ == "__main__":
    cfg = load_json(SPECS_DIR / "pipeline_config.json")
    errs = validate_pipeline_config(cfg)
    for bfile in sorted((SPECS_DIR / "buildings").rglob("*.json")):
        errs.extend(validate_building_spec(load_json(bfile), str(bfile.relative_to(ROOT))))
    for ufile in sorted((SPECS_DIR / "units").rglob("*.json")):
        errs.extend(validate_unit_spec(load_json(ufile), str(ufile.relative_to(ROOT))))
    if errs:
        print("Spec validation failed:")
        for e in errs:
            print("  -", e)
        raise SystemExit(1)
    print("All pipeline specs valid.")
