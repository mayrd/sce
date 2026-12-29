#!/usr/bin/env python3
"""
SCE — Reusable 2:1 Isometric Building Guild-Sign Compositor (@2x Painted Atlases)

Composites each building's matching faction guild-sign icon from
`assets/ui/building_icons_{faction}.webp` onto @2x painted building frames
with 2:1 isometric wall shear, directional shading, and drop shadow.

Anchors resolve from:
  1. Explicit overrides in `scripts/iso_sprites/building_sign_anchors.json`
  2. Automatic placement derived from `BUILDING_DOOR_ANCHORS` (`WorkerActivity.ts`)
     and `building_anim_specs.json` obstacle avoidance + opaque wall-alpha validation.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
ICON_SPEC_PATH = ROOT / "scripts" / "iso_sprites" / "building_icons_spec.json"
SIGN_ANCHORS_PATH = ROOT / "scripts" / "iso_sprites" / "building_sign_anchors.json"
ANIM_SPECS_PATH = ROOT / "scripts" / "iso_sprites" / "building_anim_specs.json"
WORKER_ACTIVITY_TS = ROOT / "src" / "game" / "WorkerActivity.ts"
UI_DIR = ROOT / "assets" / "ui"

# Logical sign sizes per building class (2x px in atlas = size * 2)
DEFAULT_SIGN_SIZE: Dict[str, float] = {
    "castle": 15.5,
    "fortress": 15.0,
    "tower": 13.5,
    "barracks": 14.5,
    "storage": 14.5,
    "healer": 13.5,
    "mine": 14.0,
    "mill": 12.5,
    "waterworks": 12.5,
}
DEFAULT_FALLBACK_SIZE = 13.5

# Fallback center offset (logical px from building tile origin) for buildings without doors
DOORLESS_DEFAULTS: Dict[str, Tuple[float, float, str]] = {
    "castle": (-16.0, -34.0, "sw"),
    "fortress": (-14.0, -32.0, "sw"),
    "tower": (-8.0, -34.0, "sw"),
    "barracks": (-10.0, -28.0, "sw"),
    "storage": (-14.0, -26.0, "sw"),
    "healer": (-10.0, -28.0, "sw"),
    "vineyard": (-14.0, -22.0, "sw"),
    "winery": (-12.0, -24.0, "sw"),
    "apiary": (-10.0, -28.0, "sw"),
    "agave": (-14.0, -22.0, "sw"),
    "waterworks": (-6.0, -26.0, "sw"),
}

_ICON_SPEC_CACHE: Optional[Dict[str, Any]] = None
_SHEET_CACHE: Dict[str, Image.Image] = {}
_SIGN_ANCHORS_CACHE: Optional[Dict[str, Any]] = None
_DOOR_ANCHORS_CACHE: Optional[Dict[str, Dict[str, Dict[str, Any]]]] = None


def load_icon_spec() -> Dict[str, Any]:
    global _ICON_SPEC_CACHE
    if _ICON_SPEC_CACHE is None:
        _ICON_SPEC_CACHE = json.loads(ICON_SPEC_PATH.read_text(encoding="utf-8"))
    return _ICON_SPEC_CACHE


def load_sign_anchors_config() -> Dict[str, Any]:
    global _SIGN_ANCHORS_CACHE
    if _SIGN_ANCHORS_CACHE is None:
        if SIGN_ANCHORS_PATH.exists():
            _SIGN_ANCHORS_CACHE = json.loads(SIGN_ANCHORS_PATH.read_text(encoding="utf-8"))
        else:
            _SIGN_ANCHORS_CACHE = {"version": "1.0.0", "overrides": {}}
    return _SIGN_ANCHORS_CACHE


def reload_caches() -> None:
    global _ICON_SPEC_CACHE, _SIGN_ANCHORS_CACHE, _DOOR_ANCHORS_CACHE
    _ICON_SPEC_CACHE = None
    _SIGN_ANCHORS_CACHE = None
    _DOOR_ANCHORS_CACHE = None
    _SHEET_CACHE.clear()


def resolve_icon_id(faction: str, bkey: str) -> Optional[str]:
    spec = load_icon_spec()
    ov = spec.get("factionSpriteOverrides", {}).get(faction, {})
    return ov.get(bkey) or spec.get("buildingSpriteMap", {}).get(bkey)


def get_icon_tile(faction: str, icon_id: str) -> Optional[Image.Image]:
    if faction not in _SHEET_CACHE:
        path = UI_DIR / f"building_icons_{faction}.webp"
        if not path.exists():
            return None
        _SHEET_CACHE[faction] = Image.open(path).convert("RGBA")
    spec = load_icon_spec()
    icons_list = spec.get("icons", [])
    idx = next((i for i, e in enumerate(icons_list) if e.get("id") == icon_id), None)
    if idx is None:
        return None
    cols = int(spec["grid"]["cols"])
    tile = int(spec["grid"]["tileSize"])
    c, r = idx % cols, idx // cols
    return _SHEET_CACHE[faction].crop((c * tile, r * tile, (c + 1) * tile, (r + 1) * tile))


def parse_door_anchors() -> Dict[str, Dict[str, Dict[str, Any]]]:
    """Parse BUILDING_DOOR_ANCHORS from src/game/WorkerActivity.ts as the single source of truth."""
    global _DOOR_ANCHORS_CACHE
    if _DOOR_ANCHORS_CACHE is not None:
        return _DOOR_ANCHORS_CACHE
    result: Dict[str, Dict[str, Dict[str, Any]]] = {}
    if not WORKER_ACTIVITY_TS.exists():
        _DOOR_ANCHORS_CACHE = result
        return result
    src = WORKER_ACTIVITY_TS.read_text(encoding="utf-8")
    m = re.search(r"export const BUILDING_DOOR_ANCHORS[^=]*=\s*\{(.*?)\n\};", src, re.DOTALL)
    if not m:
        _DOOR_ANCHORS_CACHE = result
        return result
    body = m.group(1)
    fac_pat = re.compile(r"^\s{2}([a-z]+):\s*\{(.*?)^\s{2}\},", re.MULTILINE | re.DOTALL)
    entry_pat = re.compile(
        r"([a-z0-9_]+):\s*\{\s*x:\s*(-?[\d.]+),\s*y:\s*(-?[\d.]+),\s*w:\s*([\d.]+),\s*h:\s*([\d.]+),\s*side:\s*'([a-z]+)',\s*style:\s*'([a-z]+)'"
    )
    for fm in fac_pat.finditer(body):
        fac = fm.group(1)
        fmap: Dict[str, Dict[str, Any]] = {}
        for em in entry_pat.finditer(fm.group(2)):
            fmap[em.group(1)] = {
                "x": float(em.group(2)),
                "y": float(em.group(3)),
                "w": float(em.group(4)),
                "h": float(em.group(5)),
                "side": em.group(6),
                "style": em.group(7),
            }
        result[fac] = fmap
    _DOOR_ANCHORS_CACHE = result
    return result


def render_iso_guild_sign(icon_tile: Image.Image, side: str, size_2x_px: float) -> Tuple[Image.Image, float, float]:
    """
    Scale and shear a 96x96 plaque tile onto a 2:1 isometric SW (+0.46) or SE (-0.46) wall plane
    with directional daylight shading and a soft warm-sepia contact shadow.
    Returns (rgba_image, center_x, center_y).
    """
    sx = 0.86
    shear_k = -0.46 if side == "se" else 0.46
    h_px = max(10, int(round(size_2x_px)))
    w_px = h_px
    scaled = icon_tile.resize((w_px, h_px), Image.LANCZOS)

    # Subtle directional face lighting (SW sunlit warm, SE slightly cooler shaded)
    arr = np.asarray(scaled).astype(np.float32)
    if side == "se":
        mul = np.array([0.84, 0.83, 0.80, 1.0], dtype=np.float32)
    else:
        mul = np.array([0.97, 0.94, 0.89, 1.0], dtype=np.float32)
    arr = np.clip(arr * mul, 0.0, 255.0).astype(np.uint8)
    shaded = Image.fromarray(arr, "RGBA")

    pad = 8
    out_w = int(math.ceil(w_px * sx)) + pad * 2
    out_h = int(math.ceil(h_px + abs(shear_k) * w_px * sx)) + pad * 2
    cx_in = w_px * 0.5
    cy_in = h_px * 0.5
    cx_out = out_w * 0.5
    cy_out = out_h * 0.5

    # Inverse affine matrix (output -> input) matching Pixi skew.set(0, shear_k)
    a = 1.0 / sx
    b = 0.0
    c = cx_in - cx_out / sx
    d = -shear_k
    e = 1.0
    f = cy_in - cy_out + shear_k * cx_out

    warped = shaded.transform((out_w, out_h), Image.AFFINE, (a, b, c, d, e, f), resample=Image.BICUBIC)

    # Soft dark-sepia drop shadow offset slightly down-right away from NW key light
    alpha = warped.getchannel("A")
    shad_alpha = alpha.filter(ImageFilter.GaussianBlur(radius=1.4))
    shad_arr = np.zeros((out_h, out_w, 4), dtype=np.uint8)
    shad_arr[..., 0] = 28
    shad_arr[..., 1] = 16
    shad_arr[..., 2] = 10
    shad_arr[..., 3] = np.clip(np.asarray(shad_alpha).astype(np.float32) * 0.58, 0, 255).astype(np.uint8)
    shad_img = Image.fromarray(shad_arr, "RGBA")

    canvas = Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0))
    canvas.alpha_composite(shad_img, (1, 2))
    canvas.alpha_composite(warped, (0, 0))
    return canvas, cx_out, cy_out


def _collect_obstacles(anim_spec: Optional[Dict[str, Any]]) -> List[Tuple[float, float, float]]:
    """Return list of (x, y, min_clearance_logical_px) obstacle circles from anim_spec."""
    if not anim_spec:
        return []
    obs: List[Tuple[float, float, float]] = []
    for wi in anim_spec.get("windows", []):
        obs.append((float(wi["x"]), float(wi["y"]), 10.5))
    for fi in anim_spec.get("fires", []):
        obs.append((float(fi["x"]), float(fi["y"]), 14.0))
    if "millHub" in anim_spec:
        mh = anim_spec["millHub"]
        obs.append((float(mh["x"]), float(mh["y"]), 16.0))
    if "mineRail" in anim_spec:
        mr = anim_spec["mineRail"]
        obs.append((float(mr["archX"]), float(mr["archY"]), 11.0))
        obs.append((float(mr["lanternX"]), float(mr["lanternY"]), 8.5))
        obs.append((float(mr["fireX"]), float(mr["fireY"]), 10.0))
    for ws in anim_spec.get("waterSpouts", []):
        obs.append((float(ws["x"]), float(ws["y"]), 9.0))
        obs.append((float(ws["basinX"]), float(ws["basinY"]), 10.0))
    if "saw" in anim_spec:
        sw = anim_spec["saw"]
        obs.append((float(sw["x"]), float(sw["y"]), 12.0))
    if "banner" in anim_spec:
        bn = anim_spec["banner"]
        obs.append((float(bn["x"]), float(bn["y"]), 10.0))
    if "bees" in anim_spec:
        bs = anim_spec["bees"]
        obs.append((float(bs["x"]), float(bs["y"]), 11.0))
    return obs


def _patch_alpha_score(alpha_arr: np.ndarray, px: float, py: float, half_sz: float) -> float:
    """Return fraction of solidly opaque (>= 215) pixels inside the sign square patch."""
    h, w = alpha_arr.shape
    x0 = max(0, int(round(px - half_sz)))
    x1 = min(w, int(round(px + half_sz)))
    y0 = max(0, int(round(py - half_sz)))
    y1 = min(h, int(round(py + half_sz)))
    if x1 <= x0 or y1 <= y0:
        return 0.0
    patch = alpha_arr[y0:y1, x0:x1]
    area_expected = max(1.0, (2.0 * half_sz) ** 2)
    return float((patch >= 215).sum()) / area_expected


def resolve_painted_sign_anchor(
    faction: str,
    bkey: str,
    frame_img: Image.Image,
    anchor_y: float = 0.78,
    anim_spec: Optional[Dict[str, Any]] = None,
    door_anchor: Optional[Dict[str, Any]] = None,
    overrides: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Resolve logical sign socket `{x, y, side, sizePx}` relative to (fw*0.5, fh*anchor_y).
    Explicit overrides take precedence; otherwise auto-places above doorway or on upper facade
    while ensuring opaque wall coverage and avoiding windows/fires/mechanisms.
    """
    key = f"{faction}_{bkey}"
    if overrides is None:
        overrides = load_sign_anchors_config().get("overrides", {})
    if key in overrides:
        ov = overrides[key]
        return {
            "x": round(float(ov["x"]), 1),
            "y": round(float(ov["y"]), 1),
            "side": str(ov.get("side", "sw")),
            "sizePx": round(float(ov.get("size", DEFAULT_SIGN_SIZE.get(bkey, DEFAULT_FALLBACK_SIZE))), 1),
        }

    size_px = DEFAULT_SIGN_SIZE.get(bkey, DEFAULT_FALLBACK_SIZE)
    if door_anchor is not None and door_anchor.get("style") != "open":
        base_x = float(door_anchor["x"])
        base_y = float(door_anchor["y"]) - float(door_anchor["h"]) - 7.5
        side = "se" if door_anchor.get("side") == "right" else "sw"
    elif bkey in DOORLESS_DEFAULTS:
        base_x, base_y, side = DOORLESS_DEFAULTS[bkey]
    else:
        base_x, base_y, side = -10.0, -24.0, "sw"

    fw, fh = frame_img.size
    orig_x = fw * 0.5
    orig_y = fh * anchor_y
    alpha_arr = np.asarray(frame_img.getchannel("A"))
    obstacles = _collect_obstacles(anim_spec)
    roof_y = float(anim_spec.get("roofRidgeY", -50.0)) if anim_spec else -50.0
    half_2x = size_px * 0.72

    best_score = -1e9
    best_xy = (base_x, base_y)
    # Candidate search around ideal doorway/gable spot (staying inside sprite silhouette)
    dx_list = (0.0, -6.0, 6.0, -12.0, 12.0, -18.0, 18.0)
    dy_list = (0.0, -5.0, 4.0, -10.0, -15.0, 8.0)
    for dy in dy_list:
        for dx in dx_list:
            cx = base_x + dx
            cy = base_y + dy
            if cy < roof_y + 7.0 or cy > -8.0:
                continue
            opaq = _patch_alpha_score(alpha_arr, orig_x + cx * 2.0, orig_y + cy * 2.0, half_2x)
            if opaq < 0.85:
                continue
            obs_pen = 0.0
            for ox, oy, clr in obstacles:
                dist = math.hypot(cx - ox, cy - oy)
                if dist < clr:
                    obs_pen += (clr - dist) * 6.0
            dist_pen = math.hypot(dx, dy * 0.9) * 0.35
            score = opaq * 20.0 - obs_pen - dist_pen
            if score > best_score:
                best_score = score
                best_xy = (cx, cy)

    return {
        "x": round(best_xy[0], 1),
        "y": round(best_xy[1], 1),
        "side": side,
        "sizePx": round(size_px, 1),
    }


def composite_painted_guild_sign(
    frame_img: Image.Image,
    faction: str,
    bkey: str,
    anchor_y: float = 0.78,
    anim_specs: Optional[Dict[str, Any]] = None,
    door_anchors: Optional[Dict[str, Dict[str, Dict[str, Any]]]] = None,
    overrides: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Tuple[Image.Image, Optional[Dict[str, Any]]]:
    """Composite a 2:1 isometric faction guild sign onto a @2x painted building frame."""
    icon_id = resolve_icon_id(faction, bkey)
    if not icon_id:
        return frame_img, None
    tile = get_icon_tile(faction, icon_id)
    if tile is None:
        return frame_img, None

    key = f"{faction}_{bkey}"
    if anim_specs is None and ANIM_SPECS_PATH.exists():
        anim_specs = json.loads(ANIM_SPECS_PATH.read_text(encoding="utf-8"))
    if door_anchors is None:
        door_anchors = parse_door_anchors()
    anim_spec = anim_specs.get(key) if anim_specs else None
    door_anchor = door_anchors.get(faction, {}).get(bkey)

    sock = resolve_painted_sign_anchor(
        faction,
        bkey,
        frame_img,
        anchor_y=anchor_y,
        anim_spec=anim_spec,
        door_anchor=door_anchor,
        overrides=overrides,
    )

    sign_img, cx_out, cy_out = render_iso_guild_sign(tile, sock["side"], sock["sizePx"] * 2.0)
    fw, fh = frame_img.size
    px = int(round(fw * 0.5 + sock["x"] * 2.0 - cx_out))
    py = int(round(fh * anchor_y + sock["y"] * 2.0 - cy_out))

    out = frame_img.copy()
    out.alpha_composite(sign_img, (px, py))
    return out, sock
