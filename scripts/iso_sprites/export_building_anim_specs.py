#!/usr/bin/env python3
"""
S4WN v3 — Building Animation Socket Spec Exporter

Validates `scripts/iso_sprites/building_anim_specs.json` against every key in
`src/iso/BuildingSilhouettes.ts` (all 6 factions × 24 buildings + 4 uniques = 148)
and emits pure, Pixi-free TypeScript to `src/iso/BuildingAnimationSpecs.ts`.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Dict, Any

ROOT = Path(__file__).resolve().parents[2]
SPEC_JSON = ROOT / "scripts" / "iso_sprites" / "building_anim_specs.json"
SILHOUETTES_TS = ROOT / "src" / "iso" / "BuildingSilhouettes.ts"
OUT_TS = ROOT / "src" / "iso" / "BuildingAnimationSpecs.ts"


def load_silhouette_keys_and_frames() -> Dict[str, tuple[float, float]]:
    text = SILHOUETTES_TS.read_text(encoding="utf-8")
    pattern = re.compile(
        r"^\s+([a-z]+_[a-z0-9_]+):\s*\{\s*frameW:\s*([\d.]+),\s*frameH:\s*([\d.]+),",
        re.MULTILINE,
    )
    out: Dict[str, tuple[float, float]] = {}
    for m in pattern.finditer(text):
        out[m.group(1)] = (float(m.group(2)), float(m.group(3)))
    return out


def validate_spec(key: str, spec: Dict[str, Any], frame_w: float, frame_h: float) -> list[str]:
    errs: list[str] = []
    half_w = frame_w * 0.5 + 14.0
    min_y = -frame_h * 0.78 - 18.0
    max_y = frame_h * 0.22 + 16.0

    def chk(pt_name: str, x: float, y: float) -> None:
        if not (-half_w <= x <= half_w):
            errs.append(f"{key}.{pt_name}.x={x} outside [{-half_w:.1f}, {half_w:.1f}]")
        if not (min_y <= y <= max_y):
            errs.append(f"{key}.{pt_name}.y={y} outside [{min_y:.1f}, {max_y:.1f}]")

    if "roofRidgeY" not in spec:
        errs.append(f"{key} missing roofRidgeY")
    else:
        chk("roofRidgeY", 0, float(spec["roofRidgeY"]))

    for i, c in enumerate(spec.get("chimneys", [])):
        chk(f"chimneys[{i}]", c["x"], c["y"])
        if c["style"] not in ("warm", "soot", "light"):
            errs.append(f"{key}.chimneys[{i}] invalid style {c['style']}")
    for i, f in enumerate(spec.get("fires", [])):
        chk(f"fires[{i}]", f["x"], f["y"])
        if f["kind"] not in ("oven", "forge", "furnace", "torch", "brazier"):
            errs.append(f"{key}.fires[{i}] invalid kind {f['kind']}")
    for i, w in enumerate(spec.get("windows", [])):
        chk(f"windows[{i}]", w["x"], w["y"])
    for i, s in enumerate(spec.get("steam", [])):
        chk(f"steam[{i}]", s["x"], s["y"])
    for i, ws in enumerate(spec.get("waterSpouts", [])):
        chk(f"waterSpouts[{i}]", ws["x"], ws["y"])
        chk(f"waterSpouts[{i}].basin", ws["basinX"], ws["basinY"])
    if "well" in spec:
        chk("well", spec["well"]["x"], spec["well"]["y"])
    if "millHub" in spec:
        mh = spec["millHub"]
        chk("millHub", mh["x"], mh["y"])
        if mh["facing"] not in ("sw", "se"):
            errs.append(f"{key}.millHub invalid facing {mh['facing']}")
    if "mineRail" in spec:
        mr = spec["mineRail"]
        chk("mineRail.outer", mr["outerX"], mr["outerY"])
        chk("mineRail.arch", mr["archX"], mr["archY"])
        chk("mineRail.fire", mr["fireX"], mr["fireY"])
        chk("mineRail.lantern", mr["lanternX"], mr["lanternY"])
        if mr["dir"] not in ("sw_ne", "se_nw"):
            errs.append(f"{key}.mineRail invalid dir {mr['dir']}")
    if "saw" in spec:
        sw = spec["saw"]
        chk("saw", sw["x"], sw["y"])
        if sw.get("kind") not in ("circular", "frame", "handsaw"):
            errs.append(f"{key}.saw invalid kind {sw.get('kind')}")
        if "waterwheelX" in sw and "waterwheelY" in sw:
            chk("saw.waterwheel", sw["waterwheelX"], sw["waterwheelY"])
    if "banner" in spec:
        chk("banner", spec["banner"]["x"], spec["banner"]["y"])
    if "bees" in spec:
        chk("bees", spec["bees"]["x"], spec["bees"]["y"])
    if "paddock" in spec:
        pd = spec["paddock"]
        corners = pd.get("corners", [])
        if len(corners) != 4:
            errs.append(f"{key}.paddock must have exactly 4 corners, got {len(corners)}")
        for i, pt in enumerate(corners):
            chk(f"paddock.corners[{i}]", float(pt["x"]), float(pt["y"]))
        if float(pd.get("animalScale", 0)) <= 0:
            errs.append(f"{key}.paddock.animalScale must be > 0")
        bc = int(pd.get("baseCount", 0))
        ac = int(pd.get("activeCount", 0))
        if not (1 <= bc <= ac):
            errs.append(f"{key}.paddock invalid counts baseCount={bc} activeCount={ac}")
    if "sign" in spec:
        sg = spec["sign"]
        chk("sign", float(sg["x"]), float(sg["y"]))
        if sg.get("side") not in ("sw", "se"):
            errs.append(f"{key}.sign invalid side {sg.get('side')}")
        if not (4.0 <= float(sg.get("sizePx", 0)) <= 40.0):
            errs.append(f"{key}.sign invalid sizePx {sg.get('sizePx')}")
    return errs


def fmt_val(v: Any) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, str):
        return f"'{v}'"
    if isinstance(v, (int, float)):
        if float(v).is_integer():
            return str(int(v))
        return f"{v:.2f}".rstrip("0").rstrip(".")
    if isinstance(v, list):
        return "[" + ", ".join(fmt_val(x) for x in v) + "]"
    if isinstance(v, dict):
        parts = [f"{k}: {fmt_val(val)}" for k, val in v.items()]
        return "{ " + ", ".join(parts) + " }"
    return json.dumps(v)


V4_ONLY_FRAMES: Dict[str, tuple[float, float]] = {
    "romans_small_temple": (120.0, 114.0),
    "romans_large_temple": (148.0, 140.0),
}


def main() -> None:
    specs: Dict[str, Dict[str, Any]] = json.loads(SPEC_JSON.read_text(encoding="utf-8"))
    sil_frames = load_silhouette_keys_and_frames()

    missing = sorted(set(sil_frames.keys()) - set(specs.keys()))
    extra = sorted(set(specs.keys()) - set(sil_frames.keys()) - set(V4_ONLY_FRAMES.keys()))
    if missing:
        raise SystemExit(f"Missing building_anim_specs.json entries: {missing}")
    if extra:
        raise SystemExit(f"Unknown building_anim_specs.json entries: {extra}")

    errors: list[str] = []
    for k, (fw, fh) in sil_frames.items():
        errors.extend(validate_spec(k, specs[k], fw, fh))
    v4_extra_keys = [k for k in V4_ONLY_FRAMES if k in specs]
    for k in v4_extra_keys:
        fw, fh = V4_ONLY_FRAMES[k]
        errors.extend(validate_spec(k, specs[k], fw, fh))
    if errors:
        raise SystemExit("Validation errors:\n  " + "\n  ".join(errors))

    lines = [
        "/**",
        " * S4WN v3 — Pure Per-Faction Building Animation Socket Specs",
        " *",
        " * AUTO-GENERATED by `scripts/iso_sprites/export_building_anim_specs.py`",
        " * from `scripts/iso_sprites/building_anim_specs.json`.",
        " * Strictly free of PixiJS/DOM dependencies for Jest unit testing.",
        " */",
        "",
        "import type { SpriteBuildingNation } from '../app/AssetManifest';",
        "import type { BuildingType } from '../economy/types';",
        "import { buildingSpriteKey } from './BuildingSilhouettes';",
        "",
        "export type ChimneySmokeStyle = 'warm' | 'soot' | 'light';",
        "export type FireEmitterKind = 'oven' | 'forge' | 'furnace' | 'torch' | 'brazier';",
        "export type MillFacing = 'sw' | 'se';",
        "export type MineRailDir = 'sw_ne' | 'se_nw';",
        "export type SawKind = 'circular' | 'frame' | 'handsaw';",
        "",
        "export interface ChimneySocket {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly style: ChimneySmokeStyle;",
        "  readonly scale: number;",
        "}",
        "",
        "export interface FireSocket {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly kind: FireEmitterKind;",
        "  readonly scale: number;",
        "  readonly idleEmbers?: boolean;",
        "}",
        "",
        "export interface WindowSocket {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly scale?: number;",
        "}",
        "",
        "export interface SteamSocket {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly scale: number;",
        "}",
        "",
        "export interface WaterSpoutSpec {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly dropH: number;",
        "  readonly basinX: number;",
        "  readonly basinY: number;",
        "}",
        "",
        "export interface WellSpec {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly bobAmp: number;",
        "}",
        "",
        "export interface MillHubSpec {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly facing: MillFacing;",
        "  readonly radiusPx: number;",
        "  readonly hoistX?: number;",
        "  readonly hoistY?: number;",
        "  readonly shadowX?: number;",
        "  readonly shadowY?: number;",
        "}",
        "",
        "export interface MineRailSpec {",
        "  readonly outerX: number;",
        "  readonly outerY: number;",
        "  readonly archX: number;",
        "  readonly archY: number;",
        "  readonly dir: MineRailDir;",
        "  readonly fireX: number;",
        "  readonly fireY: number;",
        "  readonly lanternX: number;",
        "  readonly lanternY: number;",
        "}",
        "",
        "export interface SawSpec {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly kind: SawKind;",
        "  readonly scale?: number;",
        "  readonly waterwheelX?: number;",
        "  readonly waterwheelY?: number;",
        "}",
        "",
        "export interface BannerSocket {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly scale?: number;",
        "}",
        "",
        "export interface BeesSocket {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly radius?: number;",
        "}",
        "",
        "export interface SignSocket {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly side: 'sw' | 'se';",
        "  readonly sizePx: number;",
        "}",
        "",
        "export type RanchAnimalSpecies = 'goat' | 'sheep' | 'pig' | 'goose';",
        "",
        "export interface RanchPaddockPoint {",
        "  readonly x: number;",
        "  readonly y: number;",
        "}",
        "",
        "export interface RanchPaddockSpec {",
        "  readonly corners: readonly [RanchPaddockPoint, RanchPaddockPoint, RanchPaddockPoint, RanchPaddockPoint];",
        "  readonly animalScale: number;",
        "  readonly baseCount: number;",
        "  readonly activeCount: number;",
        "}",
        "",
        "export interface BuildingAnimSpec {",
        "  readonly roofRidgeY: number;",
        "  readonly chimneys?: readonly ChimneySocket[];",
        "  readonly fires?: readonly FireSocket[];",
        "  readonly windows?: readonly WindowSocket[];",
        "  readonly steam?: readonly SteamSocket[];",
        "  readonly waterSpouts?: readonly WaterSpoutSpec[];",
        "  readonly well?: WellSpec;",
        "  readonly millHub?: MillHubSpec;",
        "  readonly mineRail?: MineRailSpec;",
        "  readonly saw?: SawSpec;",
        "  readonly banner?: BannerSocket;",
        "  readonly bees?: BeesSocket;",
        "  readonly paddock?: RanchPaddockSpec;",
        "  readonly sign?: SignSocket;",
        "}",
        "",
        "const DEFAULT_ANIM_SPEC: BuildingAnimSpec = {",
        "  roofRidgeY: -52,",
        "};",
        "",
        "export const BUILDING_ANIM_SPECS: Readonly<Record<string, BuildingAnimSpec>> = {",
    ]

    for key in sil_frames.keys():
        lines.append(f"  {key}: {fmt_val(specs[key])},")

    lines.extend([
        "};",
        "",
        "export const V4_EXTRA_ANIM_SPECS: Readonly<Record<string, BuildingAnimSpec>> = {",
    ])
    for key in v4_extra_keys:
        lines.append(f"  {key}: {fmt_val(specs[key])},")

    lines.extend([
        "};",
        "",
        "export function getBuildingAnimSpec(",
        "  kind: BuildingType,",
        "  nation: SpriteBuildingNation,",
        "): BuildingAnimSpec {",
        "  const key = buildingSpriteKey(kind, nation);",
        "  return BUILDING_ANIM_SPECS[key] ?? V4_EXTRA_ANIM_SPECS[key] ?? DEFAULT_ANIM_SPEC;",
        "}",
        "",
        "export function getBuildingAnimSpecByKey(key: string): BuildingAnimSpec {",
        "  return BUILDING_ANIM_SPECS[key] ?? V4_EXTRA_ANIM_SPECS[key] ?? DEFAULT_ANIM_SPEC;",
        "}",
        "",
        "export function buildingHasChimney(",
        "  kind: BuildingType,",
        "  nation: SpriteBuildingNation,",
        "): boolean {",
        "  const spec = getBuildingAnimSpec(kind, nation);",
        "  return (spec.chimneys?.length ?? 0) > 0;",
        "}",
        "",
        "export function buildingHasFire(",
        "  kind: BuildingType,",
        "  nation: SpriteBuildingNation,",
        "): boolean {",
        "  const spec = getBuildingAnimSpec(kind, nation);",
        "  return (spec.fires?.length ?? 0) > 0;",
        "}",
        "",
    ])

    OUT_TS.write_text("\n".join(lines), encoding="utf-8")
    print(f"✅ Validated and wrote {len(sil_frames)} building animation specs -> {OUT_TS}")


if __name__ == "__main__":
    main()
