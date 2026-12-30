"""
Studio Asset Pipeline v4 — Parametric Roman Building Builder + .glb Slot + 3D Stages

Builds all 10 Roman Starter-Village archetypes with rich Mediterranean detail,
UV-mapped PBR surfaces, slope-aligned terracotta roofs, organic blended ground
aprons, hero storytelling on Woodcutter, Forester, and Sawmill, drop-in `.glb`
overrides, 3D construction stages (with zero corner z-fighting), and isolated
animated mechanisms.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Dict, Tuple

import bpy
from mathutils import Vector

from building_primitives import (
    add_arched_door,
    add_banner_pole,
    add_barrel,
    add_box,
    add_bread_oven,
    add_chimney,
    add_chopping_block,
    add_clay_pots_and_can,
    add_crenel_ring,
    add_cyl,
    add_diagonal_braces,
    add_door,
    add_farm_cart,
    add_flour_sacks,
    add_flower_box,
    add_gable_roof,
    add_guild_sign,
    add_hay_bale,
    add_hip_roof,
    add_ivy_vines,
    add_jib_crane,
    add_lean_to_roof,
    add_log_stack,
    add_nursery_beds,
    add_organic_yard,
    add_planks_stack,
    add_sawbuck,
    add_sphere,
    add_stone_blocks,
    add_stone_quoins,
    add_timber_frame,
    add_wattle_fence,
    add_wheelbarrow,
    add_window,
    add_woodchips_pile,
    link_obj,
    make_door_socket,
)
from roman_buildings_industry import (
    build_mine,
    build_mine_construction_stage,
    build_mine_fire,
    build_minecart,
    build_smelter,
    build_storage,
    build_toolsmith,
    build_waterworks,
    build_weaponsmith,
)
from roman_buildings_military import (
    build_barracks,
    build_decor_construction_stage,
    build_decor_grand,
    build_decor_medium,
    build_decor_small,
    build_fortress,
    build_large_temple,
    build_small_temple,
    build_temple_construction_stage,
)
from roman_buildings_village import (
    build_brewery,
    build_butcher,
    build_fisherman,
    build_healer,
    build_ranch,
    build_residence_m,
    build_vineyard,
    build_winery,
)

__all__ = [
    "build_roman_building",
    "build_mill_sail_rotor",
    "build_saw_mechanism",
    "build_oven_fire",
    "build_mine_fire",
    "build_minecart",
]

ROOT = Path(__file__).resolve().parents[2]


def _get_or_create_col(name: str, scene: bpy.types.Scene) -> bpy.types.Collection:
    col = bpy.data.collections.new(name)
    scene.collection.children.link(col)
    return col


def _auto_fit_glb(
    glb_path: Path,
    col: bpy.types.Collection,
    target_footprint: float,
    mats,
) -> Dict[str, Any]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    imported = [o for o in bpy.data.objects if o not in before]
    for obj in imported:
        link_obj(obj, col)

    meshes = [o for o in imported if o.type == "MESH"]
    bpy.context.view_layer.update()
    if meshes:
        min_v = Vector((1e9, 1e9, 1e9))
        max_v = Vector((-1e9, -1e9, -1e9))
        for m in meshes:
            for corner in m.bound_box:
                wc = m.matrix_world @ Vector(corner)
                min_v.x, min_v.y, min_v.z = min(min_v.x, wc.x), min(min_v.y, wc.y), min(min_v.z, wc.z)
                max_v.x, max_v.y, max_v.z = max(max_v.x, wc.x), max(max_v.y, wc.y), max(max_v.z, wc.z)
        span = max(0.01, max(max_v.x - min_v.x, max_v.y - min_v.y))
        scale = (target_footprint * 0.62) / span
        cx, cy = (min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5
        for o in imported:
            if o.parent is None:
                o.location.x = (o.location.x - cx) * scale
                o.location.y = (o.location.y - cy) * scale
                o.location.z = (o.location.z - min_v.z) * scale
                o.scale *= scale
    bpy.context.view_layer.update()
    mats.enhance_imported_glb(imported)

    sockets: Dict[str, Any] = {"chimneys": [], "fires": [], "windows": [], "roofRidgeZ": 1.2}
    for o in imported:
        nm = o.name.lower()
        p = tuple(o.matrix_world.translation)
        if nm.startswith("socket_chimney"):
            sockets["chimneys"].append({"world": p, "style": "warm", "scale": 0.52})
        elif nm.startswith("socket_fire"):
            sockets["fires"].append({"world": p, "kind": "oven", "scale": 0.55})
        elif nm.startswith("socket_window"):
            sockets["windows"].append({"world": p, "scale": 0.45})
        elif nm.startswith("socket_banner"):
            sockets["banner"] = {"world": p, "scale": 0.95}
        elif nm.startswith("socket_mill_hub"):
            sockets["millHub"] = {"world": p, "facing": "sw"}
        elif nm.startswith("socket_saw"):
            sockets["saw"] = {"world": p, "kind": "circular"}
    return sockets


def build_roman_building(
    scene: bpy.types.Scene,
    spec: Dict[str, Any],
    mats,
    stage: str = "finished",
    sign_icon_path: Path | None = None,
) -> Tuple[bpy.types.Collection, Dict[str, Any]]:
    """
    Build a Roman building at `stage` in {'finished', 'build_1', 'build_2', 'build_3'}.
    Returns `(collection, world_sockets)`.
    """
    col = _get_or_create_col(f"B_{spec['id']}_{stage}", scene)
    p = spec["params"]
    scale_mul = float(p.get("scaleMul", 1.0))
    w = float(p["baseWidth"]) * scale_mul
    d = float(p["baseDepth"]) * scale_mul
    wh = float(p["wallHeight"]) * scale_mul
    rh = float(p["roofHeight"]) * scale_mul
    ov = float(p.get("roofOverhang", 0.10)) * scale_mul
    arch = spec["archetype"]

    custom_rel = spec.get("customMesh") or f"art_src/meshes/{spec['faction']}/{spec['id']}.glb"
    glb_path = ROOT / custom_rel
    if stage == "finished" and glb_path.exists():
        sockets = _auto_fit_glb(glb_path, col, float(spec["footprintTiles"]), mats)
        return col, sockets

    # Rich UV-mapped Roman painterly PBR material set (zero box-blend smear, grounded weathering)
    m_roof = mats.textured("roof", uv_scale=0.88, bump_strength=0.85, use_uv=True, macro_var=0.11)
    m_plaster = mats.textured("plaster", uv_scale=0.95, bump_strength=0.40, use_uv=True, weather_z=0.36, macro_var=0.09)
    m_stone = mats.textured("stone", uv_scale=1.15, bump_strength=0.78, use_uv=True, weather_z=0.32, macro_var=0.08)
    m_timber = mats.textured("timber", uv_scale=1.10, bump_strength=0.62, use_uv=True, weather_z=0.22)
    m_planks = mats.textured("planks", uv_scale=1.15, bump_strength=0.60, use_uv=True, weather_z=0.20, macro_var=0.06)
    m_thatch = mats.textured("thatch", uv_scale=1.10, bump_strength=0.75, use_uv=True, macro_var=0.08)
    m_iron = mats.textured("iron", uv_scale=1.60, metallic=0.82, bump_strength=0.35, use_uv=True)
    m_canvas = mats.textured("canvas", uv_scale=1.40, bump_strength=0.25, use_uv=True)
    m_burlap = mats.textured("burlap", uv_scale=2.20, bump_strength=0.72, use_uv=True, weather_z=0.18, macro_var=0.10)
    m_rope = mats.solid("rope_twine", (0.36, 0.23, 0.11), roughness=0.92, noise_var=0.10)
    m_yard_rural = mats.yard_organic("cobble", style="rural")
    m_yard_town = mats.yard_organic("cobble", style="town")

    m_brick = mats.solid("brick", mats.color("brick"), roughness=0.82, noise_var=0.08)
    m_dark = mats.solid("dark_void", (0.08, 0.05, 0.03), roughness=0.95)
    m_win = mats.solid("window_warm", mats.color("windowWarm"), roughness=0.35, emission=1.15)
    m_fire = mats.solid("oven_fire", (1.0, 0.48, 0.08), roughness=0.4, emission=3.8)
    m_fol = mats.solid("foliage", mats.color("foliage"), roughness=0.84, noise_var=0.12)
    m_fol_dark = mats.solid("foliage_dark", mats.color("foliageDark"), roughness=0.86, noise_var=0.10)
    m_fol_light = mats.solid("foliage_light", (0.40, 0.62, 0.24), roughness=0.82, noise_var=0.12)
    m_cut_wood = mats.solid("cut_wood", (0.86, 0.68, 0.42), roughness=0.84, noise_var=0.09)
    m_sawdust = mats.solid("sawdust", (0.78, 0.58, 0.30), roughness=0.94, noise_var=0.14)
    m_fred = mats.solid("fl_red", mats.color("flowerRed"), roughness=0.75)
    m_fyel = mats.solid("fl_yel", mats.color("flowerYellow"), roughness=0.75)
    m_earth = mats.solid("earth", mats.color("earth"), roughness=0.94, noise_var=0.10)
    m_gold = mats.solid("gold", mats.color("gold"), roughness=0.30, metallic=0.88)

    sockets: Dict[str, Any] = {
        "chimneys": [],
        "fires": [],
        "windows": [],
        "steam": [],
        "waterSpouts": [],
        "roofRidgeZ": wh + rh + 0.14,
        "door": None,
        "banner": None,
        "millHub": None,
        "saw": None,
        "well": None,
        "paddock": None,
        "mineRail": None,
    }

    m_rock = mats.textured("rock", uv_scale=1.35, bump_strength=0.95, use_uv=True, weather_z=0.36, macro_var=0.14)
    m_rock_dark = mats.textured("rock", uv_scale=1.50, bump_strength=1.0, use_uv=True, tint_rgb=(0.74, 0.70, 0.66), weather_z=0.32, macro_var=0.14)
    m_dict = {
        "roof": m_roof, "plaster": m_plaster, "stone": m_stone, "timber": m_timber,
        "planks": m_planks, "thatch": m_thatch, "iron": m_iron, "canvas": m_canvas,
        "burlap": m_burlap, "rope": m_rope,
        "yard_rural": m_yard_rural, "yard_town": m_yard_town, "brick": m_brick,
        "dark": m_dark, "win": m_win, "fire": m_fire, "fol": m_fol,
        "fol_dark": m_fol_dark, "fol_light": m_fol_light, "cut_wood": m_cut_wood,
        "sawdust": m_sawdust, "fl_red": m_fred, "fl_yel": m_fyel, "earth": m_earth,
        "gold": m_gold,
        "water": mats.solid("water", mats.color("water"), roughness=0.18, noise_var=0.06),
        "ore": mats.solid("ore_dark", (0.24, 0.22, 0.24), roughness=0.72, metallic=0.45, noise_var=0.12),
        "copper": mats.solid("copper", (0.80, 0.44, 0.22), roughness=0.30, metallic=0.86, noise_var=0.06),
        "grape": mats.solid("grape", (0.38, 0.14, 0.42), roughness=0.58, noise_var=0.10),
        "marble": mats.solid("marble", (0.91, 0.88, 0.82), roughness=0.42, noise_var=0.06),
        "steel": mats.solid("steel_b", mats.color("steel"), roughness=0.34, metallic=0.80),
        "awning_red": mats.solid("awning_red", (0.76, 0.20, 0.16), roughness=0.82, noise_var=0.06),
        "rock": m_rock,
        "rock_cliff": m_rock,
        "rock_dark": m_rock_dark,
        "marble_carved": mats.textured(
            "plaster",
            uv_scale=2.2,
            roughness_mul=0.72,
            bump_strength=0.45,
            tint_rgb=(0.97, 0.93, 0.85),
            use_uv=False,
            weather_z=0.32,
            macro_var=0.14,
        ),
        "travertine": mats.textured(
            "stone",
            uv_scale=2.1,
            roughness_mul=0.84,
            bump_strength=0.68,
            tint_rgb=(0.95, 0.90, 0.81),
            use_uv=False,
            weather_z=0.34,
            macro_var=0.15,
        ),
        "bronze_gilt": mats.solid(
            "bronze_gilt",
            (0.85, 0.62, 0.24),
            roughness=0.28,
            metallic=0.88,
            noise_var=0.07,
        ),
    }

    if stage in ("build_1", "build_2", "build_3"):
        if arch == "mine":
            build_mine_construction_stage(col, w, d, stage, m_dict)
        elif arch in ("decor_small", "decor_medium", "decor_grand"):
            build_decor_construction_stage(col, arch, stage, m_dict)
        elif arch in ("small_temple", "large_temple"):
            build_temple_construction_stage(col, arch, stage, m_dict)
        else:
            _build_construction_stage(col, w, d, wh, rh, stage, m_yard_rural, m_stone, m_plaster, m_timber, m_planks, m_roof, m_earth, m_fol_dark)
        return col, sockets

    if arch == "castle":
        _build_castle(col, w, d, wh, rh, ov, p, sockets, m_yard_town, m_stone, m_plaster, m_roof, m_timber, m_planks, m_iron, m_dark, m_win, m_fire, m_gold, m_fol, m_fol_dark, m_fred, m_fyel)
    elif arch == "residence_s":
        _build_residence_s(col, w, d, wh, rh, ov, sockets, m_yard_town, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_iron, m_dark, m_win, m_fol, m_fol_dark, m_fred, m_fyel)
    elif arch == "woodcutter":
        _build_woodcutter(col, w, d, wh, rh, ov, sockets, m_yard_rural, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_iron, m_dark, m_win, m_fol_dark, m_cut_wood, m_sawdust, m_fol, m_fred, m_fyel)
    elif arch == "forester":
        _build_forester(col, w, d, wh, rh, ov, sockets, m_yard_rural, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_iron, m_dark, m_win, m_earth, m_fol, m_fol_dark, m_fol_light, m_fred, m_fyel)
    elif arch == "sawmill":
        _build_sawmill(col, w, d, wh, rh, ov, sockets, m_yard_rural, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_iron, m_dark, m_win, m_fol, m_fol_dark, m_cut_wood, m_sawdust)
    elif arch == "stonecutter":
        _build_stonecutter(col, w, d, wh, rh, ov, sockets, m_yard_rural, m_stone, m_plaster, m_roof, m_timber, m_planks, m_iron, m_dark, m_win, m_fol_dark)
    elif arch == "farm":
        _build_farm(col, w, d, wh, rh, ov, sockets, m_yard_rural, m_stone, m_plaster, m_roof, m_timber, m_planks, m_thatch, m_brick, m_iron, m_dark, m_win, m_fol_dark)
    elif arch == "mill":
        _build_mill(col, w, d, wh, rh, p, sockets, m_yard_town, m_stone, m_plaster, m_roof, m_timber, m_planks, m_burlap, m_rope, m_iron, m_dark, m_win, m_fol_dark)
    elif arch == "bakery":
        _build_bakery(col, w, d, wh, rh, ov, sockets, m_yard_town, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_canvas, m_iron, m_dark, m_win, m_fire, m_fol_dark)
    elif arch == "tower":
        _build_tower(col, w, d, wh, rh, sockets, m_yard_town, m_stone, m_plaster, m_roof, m_timber, m_planks, m_iron, m_dark, m_win, m_fire, m_gold, m_fol_dark)
    else:
        dispatch = {
            "mine": build_mine,
            "smelter": build_smelter,
            "toolsmith": build_toolsmith,
            "weaponsmith": build_weaponsmith,
            "storage": build_storage,
            "waterworks": build_waterworks,
            "fisherman": build_fisherman,
            "butcher": build_butcher,
            "ranch": build_ranch,
            "brewery": build_brewery,
            "vineyard": build_vineyard,
            "winery": build_winery,
            "residence_m": build_residence_m,
            "healer": build_healer,
            "barracks": build_barracks,
            "fortress": build_fortress,
            "small_temple": build_small_temple,
            "large_temple": build_large_temple,
        }
        if arch in dispatch:
            dispatch[arch](col, w, d, wh, rh, ov, sockets, m_dict)
        elif arch == "decor_small":
            build_decor_small(col, sockets, m_dict)
        elif arch == "decor_medium":
            build_decor_medium(col, sockets, m_dict)
        elif arch == "decor_grand":
            build_decor_grand(col, sockets, m_dict)
        else:
            raise ValueError(f"Unknown Roman building archetype: {arch}")

    if stage == "finished" and sign_icon_path is not None and sign_icon_path.exists() and not arch.startswith("decor_"):
        placement = _resolve_roman_sign_placement(scene, arch, w, d, wh, rh, p, spec, sockets)
        if placement is not None:
            s_pos, s_side, s_size = placement
            m_sign = mats.guild_sign(sign_icon_path)
            sockets["sign"] = add_guild_sign(
                col,
                "GuildSign",
                s_pos,
                s_side,
                s_size,
                m_sign,
                frame_mat=m_timber,
                iron_mat=m_iron,
            )

    return col, sockets


def _snap_sign_to_outer_wall(
    scene: bpy.types.Scene,
    pos: Tuple[float, float, float],
    side: str,
    max_shift: float = 0.65,
) -> Tuple[float, float, float]:
    """Ray-cast inward along the sign's wall normal so the plaque mounts flush on the outermost surface."""
    from mathutils import Vector

    x, y, z = pos
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    if side == "se":
        orig = Vector((x + max_shift, y, z))
        direc = Vector((-1.0, 0.0, 0.0))
        hit, loc, _n, _i, obj, _m = scene.ray_cast(dg, orig, direc)
        if hit and obj is not None and not obj.name.startswith(("Yard", "Shadow", "Grass")):
            return (round(float(loc.x), 4), y, z)
    else:
        orig = Vector((x, y - max_shift, z))
        direc = Vector((0.0, 1.0, 0.0))
        hit, loc, _n, _i, obj, _m = scene.ray_cast(dg, orig, direc)
        if hit and obj is not None and not obj.name.startswith(("Yard", "Shadow", "Grass")):
            return (x, round(float(loc.y), 4), z)
    return pos


def _resolve_roman_sign_placement(
    scene: bpy.types.Scene,
    arch: str,
    w: float,
    d: float,
    wh: float,
    rh: float,
    p: Dict[str, Any],
    spec: Dict[str, Any],
    sockets: Dict[str, Any],
) -> Optional[Tuple[Tuple[float, float, float], str, float]]:
    """Return (pos, side, size) snapped flush to the outer wall surface for a Roman v4 building."""
    override = spec.get("signPlacement")
    if isinstance(override, dict) and "pos" in override and "side" in override:
        pos = override["pos"]
        side = str(override["side"])
        size = float(override.get("size", 0.34))
        snapped = _snap_sign_to_outer_wall(scene, (float(pos[0]), float(pos[1]), float(pos[2])), side)
        return (snapped, side, size)

    # Calibrated target coordinates on unobstructed outer walls / gables (camera-ray verified 26/26)
    table: Dict[str, Tuple[Tuple[float, float, float], str, float]] = {
        "bakery": ((0.41, 0.06, 0.84), "se", 0.28),
        "barracks": ((0.51, 0.12, 0.50), "se", 0.34),
        "brewery": ((0.08, -0.31, 0.68), "sw", 0.28),
        "butcher": ((0.41, 0.24, 0.56), "se", 0.28),
        "castle": ((0.0, -1.00, 0.82), "sw", 0.38),
        "farm": ((-0.22, -0.36, 0.73), "sw", 0.34),
        "fisherman": ((0.38, 0.10, 0.72), "se", 0.33),
        "forester": ((0.38, 0.12, 0.78), "se", 0.34),
        "fortress": ((0.0, -0.33, 0.84), "sw", 0.37),
        "healer": ((0.0, -0.45, 0.72), "sw", 0.34),
        "mill": ((float(p.get("towerRadiusBottom", 0.42)) * 0.90, 0.0, 0.74), "se", 0.32),
        "mine": ((0.0, -0.24, 0.56), "sw", 0.36),
        "ranch": ((0.30, 0.18, 0.74), "se", 0.33),
        "residence_m": ((0.0, -0.37, 0.73), "sw", 0.34),
        "residence_s": ((0.38, 0.0, 0.76), "se", 0.33),
        "sawmill": ((-0.26, -0.42, 0.88), "sw", 0.32),
        "smelter": ((-0.12, -0.36, 0.68), "sw", 0.28),
        "stonecutter": ((-0.18, -0.37, 0.52), "sw", 0.28),
        "storage": ((0.0, -0.30, 0.56), "sw", 0.34),
        "toolsmith": ((0.30, 0.0, 0.72), "se", 0.34),
        "tower": ((0.0, -0.42, 1.44), "sw", 0.34),
        "vineyard": ((0.30, 0.22, 0.72), "se", 0.33),
        "waterworks": ((0.02, 0.08, 0.82), "sw", 0.31),
        "weaponsmith": ((0.42, 0.08, 0.58), "se", 0.34),
        "winery": ((-0.12, -0.20, 0.74), "sw", 0.34),
        "woodcutter": ((0.38, 0.07, 0.78), "se", 0.34),
        "small_temple": ((0.36, 0.04, 0.50), "se", 0.28),
        "large_temple": ((0.46, -0.26, 0.62), "se", 0.34),
    }
    entry = table.get(arch)
    if entry is None:
        d_sock = sockets.get("door")
        if d_sock:
            wx, wy, wz = d_sock["world"]
            side = d_sock["side"]
            pos = (wx, wy, wz + float(d_sock.get("h", 0.34)) + 0.22)
            return (_snap_sign_to_outer_wall(scene, pos, side), side, 0.34)
        return None

    pos, side, size = entry
    # Skip ray-snap on protruding ornaments / conical / arch facades already placed flush
    if arch in ("castle", "fortress", "healer", "mine", "mill", "waterworks", "stonecutter", "tower", "large_temple"):
        return (pos, side, size)
    snapped = _snap_sign_to_outer_wall(scene, pos, side, max_shift=0.45)
    return (snapped, side, size)


def _build_construction_stage(col, w, d, wh, rh, stage, m_yard, m_stone, m_plaster, m_timber, m_planks, m_roof, m_earth, m_fol_dark):
    add_organic_yard(col, w + 0.56, d + 0.54, m_yard, m_stone, m_fol_dark, style="rural", seed=9)
    add_box(col, "FoundPad", (w + 0.14, d + 0.14, 0.068), (0.0, 0.0, 0.036), m_stone, bevel=0.016, grain_along_longest=False)
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_cyl(col, f"Stake_{sx}_{sy}", 0.025, 0.022, 0.28, (sx * (w * 0.55), sy * (d * 0.55), 0.14), m_timber, verts=8)
    add_planks_stack(col, "SitePlanks", (-w * 0.26, -d * 0.62, 0.035), m_planks, m_timber)
    add_stone_blocks(col, "SiteStone", (w * 0.18, -d * 0.60, 0.035), m_stone)

    if stage == "build_1":
        # Non-overlapping perimeter foundation courses (zero black z-fighting corners!)
        add_box(col, "WallLow_S", (w, 0.12, 0.16), (0.0, -d * 0.44, 0.12), m_stone, bevel=0.012, grain_along_longest=False)
        add_box(col, "WallLow_N", (w, 0.12, 0.18), (0.0, d * 0.44, 0.13), m_stone, bevel=0.012, grain_along_longest=False)
        inner_d = max(0.10, d - 0.24)
        add_box(col, "WallLow_E", (0.12, inner_d, 0.18), (w * 0.44, 0.0, 0.13), m_stone, bevel=0.012, grain_along_longest=False)
        add_box(col, "WallLow_W", (0.12, inner_d, 0.16), (-w * 0.44, 0.0, 0.12), m_stone, bevel=0.012, grain_along_longest=False)
        return

    half_h = wh * (0.48 if stage == "build_2" else 0.96)
    add_box(col, "WallRise", (w * 0.96, d * 0.96, half_h), (0.0, 0.0, 0.07 + half_h * 0.5), m_stone if stage == "build_2" else m_plaster, bevel=0.014, grain_along_longest=False)
    add_timber_frame(col, "Skeleton", w, d, wh, 0.07, 0.0, 0.0, m_timber, mid_beam=True)

    sc_h = wh * (0.85 if stage == "build_2" else 1.18)
    for i in range(3):
        px = -w * 0.42 + i * (w * 0.42)
        add_cyl(col, f"ScafP_{i}", 0.022, 0.022, sc_h, (px, -d * 0.58, sc_h * 0.5), m_timber, verts=8)
    add_box(col, "ScafDeck", (w * 0.98, 0.14, 0.032), (0.0, -d * 0.55, sc_h * 0.62), m_planks, bevel=0.004)
    for sx in (-0.07, 0.07):
        add_box(col, f"LadRail_{sx}", (0.025, 0.025, sc_h * 0.85), (w * 0.25 + sx, -d * 0.65, sc_h * 0.36), m_timber, rot=(math.radians(-18.0), 0.0, 0.0), bevel=0.003)
    for r in range(5):
        rz = 0.10 + r * (sc_h * 0.13)
        ry = -d * 0.72 + r * 0.042
        add_box(col, f"LadRung_{r}", (0.16, 0.02, 0.02), (w * 0.25, ry, rz), m_planks, bevel=0.002)

    if stage == "build_3":
        for i in range(4):
            rx = -w * 0.42 + i * (w * 0.28)
            add_box(col, f"TrussL_{i}", (0.045, d * 0.62, 0.045), (rx, -d * 0.26, wh + 0.07 + rh * 0.46), m_timber, rot=(math.radians(34.0), 0.0, 0.0), bevel=0.004)
            add_box(col, f"TrussR_{i}", (0.045, d * 0.62, 0.045), (rx, d * 0.26, wh + 0.07 + rh * 0.46), m_timber, rot=(math.radians(-34.0), 0.0, 0.0), bevel=0.004)
        add_box(col, "TrussRidge", (w * 1.02, 0.06, 0.06), (0.0, 0.0, wh + 0.07 + rh * 0.90), m_timber, bevel=0.006)
        add_lean_to_roof(col, "HalfRoof", w * 0.56, d * 0.56, wh + 0.12, wh + 0.12 + rh * 0.85, -w * 0.22, d * 0.24, m_roof, m_timber, slope_dir="+y")


def _build_castle(col, w, d, wh, rh, ov, p, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_iron, m_dark, m_win, m_fire, m_gold, m_fol, m_fol_dark, m_fred, m_fyel):
    add_organic_yard(col, w + 0.58, d + 0.58, m_yard, m_stone, m_fol_dark, style="town", seed=0)
    add_box(col, "Plinth", (w + 0.14, d + 0.14, 0.18), (0.0, 0.0, 0.11), m_stone, bevel=0.025, grain_along_longest=False)
    add_box(col, "Curtain", (w, d, wh * 0.72), (0.0, 0.0, 0.16 + wh * 0.36), m_stone, bevel=0.02, grain_along_longest=False)
    add_crenel_ring(col, "CurtainCren", w + 0.04, d + 0.04, 0.16 + wh * 0.72, 0.0, 0.0, m_stone, merlon_h=0.11, merlon_w=0.13)

    kh = float(p.get("keepHeight", 1.48))
    kw, kd = w * 0.56, d * 0.54
    add_box(col, "Keep", (kw, kd, kh), (-0.02, 0.04, 0.14 + kh * 0.5), m_plaster, bevel=0.022, grain_along_longest=False)
    add_stone_quoins(col, "KeepQuoin", kw, kd, kh, 0.14, -0.02, 0.04, m_stone, courses=6)
    add_timber_frame(col, "KeepTrim", kw, kd, 0.40, 0.14 + kh - 0.40, -0.02, 0.04, m_stone, mid_beam=False)
    add_hip_roof(col, "KeepRoof", kw + 0.08, kd + 0.08, rh * 1.15, ov, 0.14 + kh, -0.02, 0.04, m_roof, m_timber)
    sockets["roofRidgeZ"] = 0.14 + kh + rh * 1.15

    tr = float(p.get("turretRadius", 0.24))
    th = float(p.get("turretHeight", 1.25))
    for i, (sx, sy) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
        tx, ty = sx * (w * 0.52), sy * (d * 0.52)
        add_cyl(col, f"Turret_{i}", tr * 1.06, tr * 0.96, th, (tx, ty, 0.10 + th * 0.5), m_stone, verts=12)
        add_cyl(col, f"TurretBand_{i}", tr * 1.12, tr * 1.12, 0.08, (tx, ty, 0.10 + th), m_stone, verts=12)
        add_cyl(col, f"TurretCap_{i}", tr * 1.22, 0.02, rh * 0.92, (tx, ty, 0.10 + th + 0.04 + rh * 0.46), m_roof, verts=12, v_scale=1.15)
        add_sphere(col, f"TurretFin_{i}", 0.03, (tx, ty, 0.10 + th + 0.04 + rh * 0.93), m_gold)

    add_box(col, "Gatehouse", (0.58, 0.28, wh * 0.92), (0.0, -d * 0.52, 0.10 + wh * 0.46), m_stone, bevel=0.02, grain_along_longest=False)
    add_arched_door(col, "MainGate", (0.0, -d * 0.66, 0.05), "sw", m_stone, m_planks, m_iron, m_dark, w=0.34, h=0.46)
    sockets["door"] = make_door_socket((0.0, -d * 0.66, 0.05), "sw", 0.34, 0.46, "door")

    for wx in (-0.24, 0.22):
        add_window(col, f"KeepW_{wx}", (wx, 0.04 - kd * 0.5, 0.14 + kh * 0.66), "sw", m_stone, m_win, w=0.14, h=0.18)
        sockets["windows"].append({"world": (wx, 0.04 - kd * 0.5, 0.14 + kh * 0.66), "scale": 0.45})
    add_window(col, "KeepE_0", (-0.02 + kw * 0.5, 0.04, 0.14 + kh * 0.66), "se", m_stone, m_win, w=0.15, h=0.18)
    sockets["windows"].append({"world": (-0.02 + kw * 0.5, 0.04, 0.14 + kh * 0.66), "scale": 0.45})

    add_flower_box(col, "CastFl_0", (-0.36, -d * 0.54, 0.26), m_planks, m_fol, m_fred, m_fyel, "sw")
    add_flower_box(col, "CastFl_1", (0.36, -d * 0.54, 0.26), m_planks, m_fol, m_fred, m_fyel, "sw")
    bpos = add_banner_pole(col, "CastBanner", (0.0, 0.04, 0.14 + kh + rh * 1.05), m_timber, m_gold)
    sockets["banner"] = {"world": bpos, "scale": 1.0}
    for sx in (-0.30, 0.30):
        fpos = (sx, -d * 0.68, 0.54)
        add_cyl(col, f"Braz_{sx}", 0.045, 0.032, 0.09, fpos, m_stone, verts=8)
        add_sphere(col, f"BrazF_{sx}", 0.035, (sx, -d * 0.68, 0.60), m_fire)
        sockets["fires"].append({"world": (sx, -d * 0.68, 0.60), "kind": "brazier", "scale": 0.42, "idleEmbers": True})


def _build_residence_s(col, w, d, wh, rh, ov, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_iron, m_dark, m_win, m_fol, m_fol_dark, m_fred, m_fyel):
    add_organic_yard(col, w + 0.54, d + 0.52, m_yard, m_stone, m_fol_dark, style="town", seed=4)
    add_box(col, "Plinth", (w + 0.08, d + 0.08, 0.13), (0.0, 0.0, 0.09), m_stone, bevel=0.018, grain_along_longest=False)
    add_box(col, "Body", (w, d, wh), (0.0, 0.0, 0.15 + wh * 0.5), m_plaster, bevel=0.018, grain_along_longest=False)
    add_timber_frame(col, "Frame", w, d, wh, 0.15, 0.0, 0.0, m_timber)
    add_diagonal_braces(col, "Braces", w, d, wh, 0.15, 0.0, 0.0, m_timber, faces=("sw", "se"))
    add_gable_roof(col, "Roof", w, d, rh, ov, 0.15 + wh, 0.0, 0.0, m_roof, m_timber, m_plaster, ridge_axis="x")
    sockets["roofRidgeZ"] = 0.15 + wh + rh + 0.08

    cpos = add_chimney(col, "Chimney", (-w * 0.28, d * 0.18, 0.15 + wh + rh * 0.35), 0.42, m_stone, m_brick)
    sockets["chimneys"].append({"world": cpos, "style": "light", "scale": 0.46})

    add_arched_door(col, "Door", (0.14, -d * 0.5, 0.05), "sw", m_stone, m_planks, m_iron, m_dark, w=0.22, h=0.35)
    sockets["door"] = make_door_socket((0.14, -d * 0.5, 0.05), "sw", 0.22, 0.35, "door")
    add_window(col, "Win_SW", (-0.22, -d * 0.5, 0.15 + wh * 0.56), "sw", m_timber, m_win, m_planks, w=0.17, h=0.17)
    add_window(col, "Win_SE", (w * 0.5, 0.04, 0.15 + wh * 0.56), "se", m_timber, m_win, m_planks, w=0.17, h=0.17)
    sockets["windows"].extend([
        {"world": (-0.22, -d * 0.5, 0.15 + wh * 0.56), "scale": 0.44},
        {"world": (w * 0.5, 0.04, 0.15 + wh * 0.56), "scale": 0.44},
    ])
    add_flower_box(col, "FlBox", (-0.22, -d * 0.55, 0.15 + wh * 0.34), m_planks, m_fol, m_fred, m_fyel, "sw")
    add_ivy_vines(col, "Ivy", (-w * 0.38, -d * 0.5, 0.18), "sw", m_fol, m_fol_dark, spread=0.20, height=0.36, seed=4)
    add_barrel(col, "Barrel", (w * 0.56, -d * 0.32, 0.036), m_planks, m_iron)


def _build_woodcutter(col, w, d, wh, rh, ov, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_iron, m_dark, m_win, m_fol_dark, m_cut_wood, m_sawdust, m_fol, m_fred, m_fyel):
    """Hero Roman Woodcutter Cabin — rustic stone-and-timber lodge, porch, woodshed & chopping yard."""
    add_organic_yard(col, w + 0.58, d + 0.56, m_yard, m_stone, m_fol_dark, style="rural", seed=1)
    bx, by = -0.10, 0.07
    bw, bd = w * 0.86, d * 0.88

    # Lower stone masonry wall course + warm horizontal timber-plank upper cabin
    add_box(col, "Plinth", (bw + 0.08, bd + 0.08, 0.16), (bx, by, 0.10), m_stone, bevel=0.018, grain_along_longest=False)
    stone_h = wh * 0.34
    plank_h = wh * 0.66
    add_box(col, "StoneBase", (bw + 0.02, bd + 0.02, stone_h), (bx, by, 0.15 + stone_h * 0.5), m_stone, bevel=0.014, grain_along_longest=False)
    add_box(col, "TimberBody", (bw, bd, plank_h), (bx, by, 0.15 + stone_h + plank_h * 0.5), m_planks, bevel=0.014, grain_along_longest=False)
    add_timber_frame(col, "Frame", bw, bd, wh, 0.15, bx, by, m_timber, mid_beam=True)
    add_diagonal_braces(col, "Braces", bw, bd, plank_h, 0.15 + stone_h, bx, by, m_timber, faces=("sw", "se"))

    # Overhanging slope-aligned terracotta gable roof with oak bargeboards & ridge caps
    add_gable_roof(col, "Roof", bw, bd, rh, ov, 0.15 + wh, bx, by, m_roof, m_timber, m_plaster, ridge_axis="x")
    sockets["roofRidgeZ"] = 0.15 + wh + rh + 0.09

    cpos = add_chimney(col, "Chimney", (bx - 0.24, by + 0.14, 0.15 + wh + rh * 0.30), 0.42, m_stone, m_brick)
    sockets["chimneys"].append({"world": cpos, "style": "light", "scale": 0.48})

    # Front tiled entrance porch shelter over iron-hinged arched wooden door
    door_y = by - bd * 0.5
    add_lean_to_roof(col, "PorchRoof", 0.38, 0.22, 0.48, 0.57, bx + 0.04, door_y - 0.09, m_roof, m_timber, slope_dir="-y")
    for sx in (-0.15, 0.15):
        add_box(col, f"PorchPost_{sx}", (0.036, 0.036, 0.43), (bx + 0.04 + sx, door_y - 0.17, 0.25), m_timber, bevel=0.004)
    add_arched_door(col, "Door", (bx + 0.04, door_y, 0.05), "sw", m_stone, m_planks, m_iron, m_dark, w=0.22, h=0.34)
    sockets["door"] = make_door_socket((bx + 0.04, door_y, 0.05), "sw", 0.22, 0.34, "door")

    # Shuttered cabin window with flower box
    add_window(col, "Win_SW", (bx - 0.26, door_y, 0.15 + wh * 0.60), "sw", m_timber, m_win, m_timber, w=0.14, h=0.15)
    add_flower_box(col, "FlBox", (bx - 0.26, door_y - 0.04, 0.15 + wh * 0.36), m_planks, m_fol, m_fred, m_fyel, "sw")
    sockets["windows"].append({"world": (bx - 0.26, door_y, 0.15 + wh * 0.60), "scale": 0.42})

    # Covered side timber woodshed (+X) with properly sloped tiles & barked firewood stack
    shed_x = bx + bw * 0.5 + 0.18
    add_lean_to_roof(col, "ShedRoof", 0.40, 0.62, 0.42, 0.58, shed_x + 0.02, by, m_roof, m_timber, slope_dir="+x")
    for sy in (-0.24, 0.26):
        add_box(col, f"ShedPost_{sy}", (0.046, 0.046, 0.41), (shed_x + 0.17, by + sy, 0.23), m_timber, bevel=0.005)
    add_log_stack(col, "Logs", (shed_x + 0.02, by, 0.036), m_timber, m_cut_wood, count=6, yaw=math.pi * 0.5)

    # Rich woodland courtyard: chopping stump, split firewood, shavings, sawbuck trestle, barrel & rustic fence
    add_chopping_block(col, "ChopBlock", (0.14, -0.49, 0.036), m_timber, m_cut_wood, m_iron)
    add_woodchips_pile(col, "Chips", (0.14, -0.49, 0.032), m_sawdust, m_timber, scale=1.12)
    add_sawbuck(col, "Sawbuck", (-0.34, -0.44, 0.036), m_timber, m_timber, m_cut_wood, yaw=0.22)
    add_barrel(col, "Barrel", (-0.54, -0.22, 0.036), m_planks, m_iron, scale=0.92)
    add_wattle_fence(col, "Fence", (0.36, -0.48, 0.035), (0.60, -0.28, 0.035), m_timber, m_planks, height=0.16)


def _build_forester(col, w, d, wh, rh, ov, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_iron, m_dark, m_win, m_earth, m_fol, m_fol_dark, m_fol_light, m_fred, m_fyel):
    """Hero Roman Forester Cottage — stone quoins, climbing ivy, gable roof, sapling nursery & wheelbarrow."""
    add_organic_yard(col, w + 0.64, d + 0.60, m_yard, m_stone, m_fol_dark, style="rural", seed=2)
    bx, by = -0.14, 0.12
    bw, bd = w * 0.84, d * 0.84

    add_box(col, "Plinth", (bw + 0.08, bd + 0.08, 0.14), (bx, by, 0.09), m_stone, bevel=0.016, grain_along_longest=False)
    add_box(col, "Body", (bw, bd, wh), (bx, by, 0.15 + wh * 0.5), m_plaster, bevel=0.015, grain_along_longest=False)
    add_stone_quoins(col, "Quoins", bw, bd, wh, 0.15, bx, by, m_stone, courses=4)
    add_timber_frame(col, "Frame", bw, bd, wh, 0.15, bx, by, m_timber, mid_beam=False)
    add_gable_roof(col, "Roof", bw, bd, rh, ov, 0.15 + wh, bx, by, m_roof, m_timber, m_plaster, ridge_axis="x")
    sockets["roofRidgeZ"] = 0.15 + wh + rh + 0.09

    cpos = add_chimney(col, "Chimney", (bx - 0.22, by + 0.18, 0.15 + wh + rh * 0.28), 0.38, m_stone, m_brick)
    sockets["chimneys"].append({"world": cpos, "style": "light", "scale": 0.45})

    # Front tiled entry awning + stone-arched cottage doorway + climbing ivy
    door_y = by - bd * 0.5
    add_lean_to_roof(col, "EntryRoof", 0.36, 0.20, 0.48, 0.56, bx + 0.06, door_y - 0.09, m_roof, m_timber, slope_dir="-y")
    for sx in (-0.14, 0.14):
        add_box(col, f"EntryPost_{sx}", (0.032, 0.032, 0.43), (bx + 0.06 + sx, door_y - 0.16, 0.25), m_timber, bevel=0.004)
    add_arched_door(col, "Door", (bx + 0.06, door_y, 0.05), "sw", m_stone, m_planks, m_iron, m_dark, w=0.22, h=0.33)
    sockets["door"] = make_door_socket((bx + 0.06, door_y, 0.05), "sw", 0.22, 0.33, "door")

    add_ivy_vines(col, "IvySW", (bx - 0.26, door_y, 0.18), "sw", m_fol, m_fol_dark, spread=0.22, height=0.40, seed=2)
    add_ivy_vines(col, "IvySE", (bx + bw * 0.5, by + 0.14, 0.22), "se", m_fol, m_fol_dark, spread=0.24, height=0.34, seed=7)

    add_window(col, "Win_SE", (bx + bw * 0.5, by - 0.04, 0.15 + wh * 0.56), "se", m_timber, m_win, m_planks, w=0.14, h=0.15)
    add_flower_box(col, "FlBoxSE", (bx + bw * 0.5 + 0.04, by - 0.04, 0.15 + wh * 0.33), m_planks, m_fol, m_fred, m_fyel, "se")
    sockets["windows"].append({"world": (bx + bw * 0.5, by - 0.04, 0.15 + wh * 0.56), "scale": 0.42})

    # Lush nursery garden with varied pine & leafy oak saplings, wattle fence, wheelbarrow & pots
    add_nursery_beds(col, "Nursery", (0.28, -0.34, 0.036), m_planks, m_earth, m_fol, m_timber, m_fol_light)
    add_wattle_fence(col, "FenceR", (0.56, -0.52, 0.035), (0.58, -0.02, 0.035), m_timber, m_planks, height=0.16)
    add_wattle_fence(col, "FenceF", (0.14, -0.58, 0.035), (0.56, -0.52, 0.035), m_timber, m_planks, height=0.16)
    add_wheelbarrow(col, "Barrow", (-0.28, -0.44, 0.036), m_planks, m_timber, m_iron, load_mat=m_earth, yaw=-0.42)
    from building_primitives import add_sapling_tree
    add_sapling_tree(col, "BarrowSap0", (-0.25, -0.44, 0.19), m_timber, m_fol, m_fol_light, kind="pine", scale=0.68)
    add_sapling_tree(col, "BarrowSap1", (-0.31, -0.42, 0.18), m_timber, m_fol, m_fol_light, kind="oak", scale=0.58)
    add_clay_pots_and_can(col, "Pots", (0.38, 0.18, 0.036), m_brick, m_iron, m_fol_light)
    add_barrel(col, "WaterBarrel", (-0.52, -0.18, 0.036), m_planks, m_iron)


def _build_sawmill(col, w, d, wh, rh, ov, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_iron, m_dark, m_win, m_fol, m_fol_dark, m_cut_wood, m_sawdust):
    """Hero Roman Sawmill — two-wing workshop + slope-UV'd sawing pavilion, roller deck & golden sawdust."""
    add_organic_yard(col, w + 0.58, d + 0.56, m_yard, m_stone, m_fol_dark, style="rural", seed=3)
    mw, md = w * 0.54, d * 0.88
    mx, my = -w * 0.22, 0.02

    add_box(col, "Plinth", (w + 0.06, d + 0.04, 0.13), (0.0, 0.0, 0.085), m_stone, bevel=0.016, grain_along_longest=False)
    add_box(col, "MainHouse", (mw, md, wh), (mx, my, 0.15 + wh * 0.5), m_plaster, bevel=0.016, grain_along_longest=False)
    add_stone_quoins(col, "Quoins", mw, md, wh, 0.15, mx, my, m_stone, courses=5)
    add_timber_frame(col, "Frame", mw, md, wh, 0.15, mx, my, m_timber, mid_beam=True)
    add_diagonal_braces(col, "Braces", mw, md, wh, 0.15, mx, my, m_timber, faces=("sw",))

    # Gable roof along Y with exact slope-aligned terracotta tiles (zero sideways stretch!)
    add_gable_roof(col, "Roof", mw, md, rh, ov, 0.15 + wh, mx, my, m_roof, m_timber, m_plaster, ridge_axis="y")
    sockets["roofRidgeZ"] = 0.15 + wh + rh + 0.09

    cpos = add_chimney(col, "Chimney", (-w * 0.34, 0.22, 0.15 + wh + rh * 0.32), 0.42, m_stone, m_brick)
    sockets["chimneys"].append({"world": cpos, "style": "warm", "scale": 0.52})

    # Open-sided oak sawing pavilion (+X) with knee braces & slope-UV'd tiled lean-to roof
    bx = w * 0.28
    add_lean_to_roof(col, "BayRoof", 0.64, d * 0.96, wh - 0.02, wh + 0.24, bx + 0.05, my, m_roof, m_timber, slope_dir="+x")
    for sy in (-d * 0.40, d * 0.40):
        add_box(col, f"BayPost_{sy}", (0.062, 0.062, wh - 0.10), (bx + 0.27, sy, 0.15 + (wh - 0.10) * 0.5), m_timber, bevel=0.006)
        add_box(col, f"BayBrace_{sy}", (0.042, 0.042, 0.22), (bx + 0.20, sy, wh - 0.08), m_timber, rot=(0.0, math.radians(-42.0), 0.0), bevel=0.004)

    # Detailed saw carriage deck with roller rails, iron clamp brackets & barked log feeding blade kerf
    add_box(col, "SawBench", (0.46, 0.56, 0.15), (bx, my, 0.22), m_timber, bevel=0.008)
    for rx in (-0.11, 0.11):
        add_box(col, f"Rail_{rx}", (0.032, 0.58, 0.024), (bx + rx, my, 0.305), m_iron, bevel=0.003)
    for ry in (-0.18, 0.02, 0.20):
        add_cyl(col, f"Roller_{ry}", 0.022, 0.022, 0.22, (bx, my + ry, 0.312), m_iron, verts=8, rot=(0.0, math.pi * 0.5, 0.0))
    add_cyl(col, "SawLog", 0.068, 0.064, 0.54, (bx, my - 0.02, 0.382), m_timber, verts=12, rot=(math.pi * 0.5, 0.0, 0.0))
    add_cyl(col, "SawLogCut", 0.060, 0.060, 0.554, (bx, my - 0.02, 0.382), m_cut_wood, verts=12, rot=(math.pi * 0.5, 0.0, 0.0))
    add_woodchips_pile(col, "Sawdust", (bx + 0.08, my - 0.26, 0.04), m_sawdust, m_timber, scale=1.22)
    sockets["saw"] = {"world": (bx + 0.02, my - 0.05, 0.39), "kind": "circular"}

    # Lumberyard storytelling: stickered honey-pine planks, raw log pile, wheelbarrow & ivy accent
    add_planks_stack(col, "MilledPlanks", (bx + 0.02, -0.56, 0.036), m_planks, m_timber)
    add_log_stack(col, "RawLogs", (-w * 0.44, -0.55, 0.036), m_timber, m_cut_wood, count=3, yaw=-0.10)
    add_wheelbarrow(col, "Cart", (bx + 0.32, -0.24, 0.036), m_planks, m_timber, m_iron, load_mat=m_sawdust, yaw=1.35)
    add_barrel(col, "Barrel", (-w * 0.52, -0.24, 0.036), m_planks, m_iron, scale=0.88)
    add_ivy_vines(col, "Ivy", (mx - mw * 0.42, my - md * 0.5, 0.20), "sw", m_fol, m_fol_dark, spread=0.18, height=0.38, seed=3)

    add_arched_door(col, "Door", (mx, my - md * 0.5, 0.05), "sw", m_stone, m_planks, m_iron, m_dark, w=0.24, h=0.35)
    sockets["door"] = make_door_socket((mx, my - md * 0.5, 0.05), "sw", 0.24, 0.35, "door")
    add_window(col, "Win_SW", (mx - 0.16, my - md * 0.5, 0.15 + wh * 0.58), "sw", m_timber, m_win, m_planks, w=0.14, h=0.16)
    add_window(col, "Win_Loft", (mx, my - md * 0.5, 0.15 + wh + rh * 0.34), "sw", m_timber, m_win, w=0.12, h=0.13)
    sockets["windows"].append({"world": (mx - 0.16, my - md * 0.5, 0.15 + wh * 0.58), "scale": 0.45})


def _build_stonecutter(col, w, d, wh, rh, ov, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_iron, m_dark, m_win, m_fol_dark):
    add_organic_yard(col, w + 0.60, d + 0.54, m_yard, m_stone, m_fol_dark, style="rural", seed=5)
    add_box(col, "Plinth", (w * 0.78 + 0.06, d * 0.88 + 0.06, 0.13), (-0.18, 0.08, 0.08), m_stone, bevel=0.016, grain_along_longest=False)
    add_box(col, "Hut", (w * 0.74, d * 0.82, wh), (-0.18, 0.08, 0.14 + wh * 0.5), m_stone, bevel=0.016, grain_along_longest=False)
    add_lean_to_roof(col, "LeanRoof", w * 0.90, d * 0.98, 0.14 + wh - 0.04, 0.14 + wh + 0.28, -0.18, 0.08, m_roof, m_timber, slope_dir="-y")
    sockets["roofRidgeZ"] = 0.14 + wh + rh * 0.7

    add_jib_crane(col, "Crane", (0.20, 0.14, 0.036), m_timber, m_iron, m_stone)
    add_stone_blocks(col, "Blocks", (0.20, -0.34, 0.036), m_stone)
    add_box(col, "Workbench", (0.34, 0.18, 0.16), (-0.28, -0.44, 0.12), m_timber, bevel=0.008)
    add_arched_door(col, "Door", (-0.18, 0.08 - d * 0.41, 0.05), "sw", m_stone, m_planks, m_iron, m_dark, w=0.22, h=0.33)
    sockets["door"] = make_door_socket((-0.18, 0.08 - d * 0.41, 0.05), "sw", 0.22, 0.33, "door")
    add_window(col, "Win_SE", (-0.18 + w * 0.37, 0.08, 0.14 + wh * 0.56), "se", m_timber, m_win, w=0.14, h=0.14)
    sockets["windows"].append({"world": (-0.18 + w * 0.37, 0.08, 0.14 + wh * 0.56), "scale": 0.42})


def _build_farm(col, w, d, wh, rh, ov, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_thatch, m_brick, m_iron, m_dark, m_win, m_fol_dark):
    add_organic_yard(col, w + 0.58, d + 0.54, m_yard, m_stone, m_fol_dark, style="rural", seed=6)
    add_box(col, "Plinth", (w * 0.58 + 0.08, d * 0.88 + 0.08, 0.12), (-0.22, 0.06, 0.08), m_stone, bevel=0.016, grain_along_longest=False)
    add_box(col, "House", (w * 0.56, d * 0.82, wh), (-0.22, 0.06, 0.14 + wh * 0.5), m_plaster, bevel=0.018, grain_along_longest=False)
    add_timber_frame(col, "HouseFr", w * 0.56, d * 0.82, wh, 0.14, -0.22, 0.06, m_timber)
    add_gable_roof(col, "HouseRoof", w * 0.56, d * 0.82, rh, ov, 0.14 + wh, -0.22, 0.06, m_roof, m_timber, m_plaster, ridge_axis="y")
    sockets["roofRidgeZ"] = 0.14 + wh + rh + 0.10

    cpos = add_chimney(col, "Chimney", (-0.36, 0.24, 0.14 + wh + rh * 0.30), 0.40, m_stone, m_brick)
    sockets["chimneys"].append({"world": cpos, "style": "light", "scale": 0.46})

    bw, bd, bh = w * 0.46, d * 0.72, wh * 0.86
    add_box(col, "Barn", (bw, bd, bh), (0.32, 0.12, 0.12 + bh * 0.5), m_planks, bevel=0.016, grain_along_longest=False)
    add_gable_roof(col, "BarnRoof", bw, bd, rh * 0.78, ov * 0.85, 0.12 + bh, 0.32, 0.12, m_thatch, m_timber, m_planks, ridge_axis="x")
    add_door(col, "BarnDoor", (0.32, 0.12 - bd * 0.5, 0.05), "sw", m_timber, m_planks, m_dark, w=0.28, h=0.38)
    add_arched_door(col, "HouseDoor", (-0.22, 0.06 - d * 0.41, 0.05), "sw", m_stone, m_planks, m_iron, m_dark, w=0.20, h=0.34)
    sockets["door"] = make_door_socket((-0.22, 0.06 - d * 0.41, 0.05), "sw", 0.20, 0.34, "door")

    add_farm_cart(col, "Cart", (0.28, -0.52, 0.036), m_planks, m_timber, m_thatch)
    add_hay_bale(col, "Hay0", (-0.42, -0.50, 0.036), m_thatch, 1.05)
    add_hay_bale(col, "Hay1", (-0.18, -0.56, 0.036), m_thatch, 0.92)
    add_barrel(col, "Barrel", (0.58, -0.22, 0.036), m_planks, m_iron, 0.9)
    add_window(col, "Win_H", (-0.38, 0.06 - d * 0.41, 0.14 + wh * 0.58), "sw", m_timber, m_win, w=0.14, h=0.15)
    sockets["windows"].append({"world": (-0.38, 0.06 - d * 0.41, 0.14 + wh * 0.58), "scale": 0.42})


def _build_mill(col, w, d, wh, rh, p, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_burlap, m_rope, m_iron, m_dark, m_win, m_fol_dark):
    add_organic_yard(col, w + 0.48, d + 0.46, m_yard, m_stone, m_fol_dark, style="town", seed=7)
    rb = float(p.get("towerRadiusBottom", 0.42))
    rt = float(p.get("towerRadiusTop", 0.25))
    add_cyl(col, "MillPlinth", rb * 1.16, rb * 1.09, 0.20, (0.0, 0.0, 0.11), m_stone, verts=16)
    add_cyl(col, "MillStoneBase", rb * 1.02, rb * 0.89, wh * 0.46, (0.0, 0.0, 0.20 + wh * 0.23), m_stone, verts=16)
    add_cyl(col, "MillMidRing", rb * 0.94, rb * 0.92, 0.07, (0.0, 0.0, 0.20 + wh * 0.46), m_timber, verts=16)
    add_cyl(col, "MillTower", rb * 0.88, rt, wh * 0.56, (0.0, 0.0, 0.20 + wh * 0.72), m_plaster, verts=16)
    add_cyl(col, "MillCollar", rt * 1.18, rt * 1.16, 0.09, (0.0, 0.0, 0.20 + wh), m_timber, verts=16)
    for bi in range(6):
        ang = bi * (math.pi / 3.0)
        bx, by = math.cos(ang) * (rt * 1.02), math.sin(ang) * (rt * 1.02)
        add_box(col, f"MillBrk_{bi}", (0.05, 0.05, 0.16), (bx, by, 0.20 + wh - 0.09), m_timber, bevel=0.004)
    add_cyl(col, "MillCap", rt * 1.32, 0.03, rh, (0.0, 0.0, 0.22 + wh + 0.03 + rh * 0.5), m_roof, verts=16, v_scale=1.2)
    sockets["roofRidgeZ"] = 0.22 + wh + rh + 0.06

    hub_y = -(rt + 0.14)
    hub_z = 0.20 + wh - 0.04
    add_cyl(col, "MillAxle", 0.065, 0.055, 0.24, (0.0, hub_y + 0.08, hub_z), m_timber, verts=10, rot=(math.pi * 0.5, 0.0, 0.0))
    add_sphere(col, "MillHubCap", 0.072, (0.0, hub_y - 0.02, hub_z), m_iron)
    sockets["millHub"] = {"world": (0.0, hub_y - 0.03, hub_z), "facing": "sw"}

    add_arched_door(col, "Door", (rb * 0.92, 0.0, 0.05), "se", m_stone, m_planks, m_iron, m_dark, w=0.22, h=0.35)
    sockets["door"] = make_door_socket((rb * 0.92, 0.0, 0.05), "se", 0.22, 0.35, "door")
    add_window(col, "Win_SE", (rb * 0.72, 0.0, 0.20 + wh * 0.62), "se", m_timber, m_win, m_planks, w=0.13, h=0.15)
    sockets["windows"].append({"world": (rb * 0.72, 0.0, 0.20 + wh * 0.62), "scale": 0.38})

    add_flour_sacks(col, "Sacks", (0.44, -0.32, 0.036), m_burlap, m_rope)
    add_barrel(col, "Barrel", (-0.42, 0.22, 0.036), m_planks, m_iron, 0.95)


def _build_bakery(col, w, d, wh, rh, ov, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_brick, m_canvas, m_iron, m_dark, m_win, m_fire, m_fol_dark):
    add_organic_yard(col, w + 0.54, d + 0.52, m_yard, m_stone, m_fol_dark, style="town", seed=8)
    add_box(col, "Plinth", (w + 0.08, d + 0.08, 0.12), (-0.06, 0.04, 0.08), m_stone, bevel=0.016, grain_along_longest=False)
    add_box(col, "Body", (w * 0.86, d * 0.88, wh), (-0.08, 0.06, 0.14 + wh * 0.5), m_plaster, bevel=0.018, grain_along_longest=False)
    add_timber_frame(col, "Frame", w * 0.86, d * 0.88, wh, 0.14, -0.08, 0.06, m_timber)
    add_gable_roof(col, "Roof", w * 0.86, d * 0.88, rh, ov, 0.14 + wh, -0.08, 0.06, m_roof, m_timber, m_plaster, ridge_axis="x")
    sockets["roofRidgeZ"] = 0.14 + wh + rh + 0.10

    cpos = add_chimney(col, "Chimney", (0.28, 0.16, 0.14 + wh + rh * 0.22), 0.52, m_stone, m_brick)
    sockets["chimneys"].append({"world": cpos, "style": "warm", "scale": 0.56})

    fpos = add_bread_oven(col, "Oven", (0.42, -0.14, 0.036), m_brick, m_stone, m_dark, m_fire)
    sockets["fires"].append({"world": fpos, "kind": "oven", "scale": 0.54, "idleEmbers": True})

    add_lean_to_roof(col, "Awning", 0.44, 0.24, 0.40, 0.49, -0.24, -d * 0.50, m_canvas, m_timber, slope_dir="-y", thickness=0.025)
    add_box(col, "Counter", (0.38, 0.16, 0.18), (-0.24, -d * 0.48, 0.13), m_planks, bevel=0.006)
    add_arched_door(col, "Door", (0.04, 0.06 - d * 0.44, 0.05), "sw", m_stone, m_planks, m_iron, m_dark, w=0.22, h=0.35)
    sockets["door"] = make_door_socket((0.04, 0.06 - d * 0.44, 0.05), "sw", 0.22, 0.35, "door")
    add_window(col, "Win_SW", (-0.24, 0.06 - d * 0.44, 0.14 + wh * 0.64), "sw", m_timber, m_win, w=0.14, h=0.14)
    sockets["windows"].append({"world": (-0.24, 0.06 - d * 0.44, 0.14 + wh * 0.64), "scale": 0.44})


def _build_tower(col, w, d, wh, rh, sockets, m_yard, m_stone, m_plaster, m_roof, m_timber, m_planks, m_iron, m_dark, m_win, m_fire, m_gold, m_fol_dark):
    add_organic_yard(col, w + 0.48, d + 0.46, m_yard, m_stone, m_fol_dark, style="town", seed=10)
    add_cyl(col, "Base", w * 0.66, w * 0.54, 0.30, (0.0, 0.0, 0.18), m_stone, verts=4, rot=(0.0, 0.0, math.pi * 0.25), smooth=False)
    tw, td = w * 0.72, d * 0.72
    add_box(col, "Shaft", (tw, td, wh - 0.18), (0.0, 0.0, 0.28 + (wh - 0.18) * 0.5), m_stone, bevel=0.022, grain_along_longest=False)
    pw, pd = tw + 0.20, td + 0.20
    pz = 0.28 + wh - 0.18
    add_box(col, "Parapet", (pw, pd, 0.22), (0.0, 0.0, pz + 0.11), m_stone, bevel=0.018, grain_along_longest=False)
    add_timber_frame(col, "Hoard", pw * 0.96, pd * 0.96, 0.20, pz - 0.14, 0.0, 0.0, m_timber, mid_beam=False)
    add_crenel_ring(col, "TowerCren", pw, pd, pz + 0.22, 0.0, 0.0, m_stone, merlon_h=0.14, merlon_w=0.14)
    # Open flat planked battlement deck so garrisoned archers stand visibly inside the crenellations
    add_box(col, "RoofDeck", (pw - 0.16, pd - 0.16, 0.04), (0.0, 0.0, pz + 0.22), m_planks, bevel=0.008)
    # Compact access trapdoor hatch offset to rear corner so front battlement archer slots stay clear
    add_box(col, "RoofHatch", (0.24, 0.22, 0.036), (-0.16, 0.18, pz + 0.25), m_timber, bevel=0.006)
    add_box(col, "RoofHatchRim", (0.26, 0.025, 0.02), (-0.16, 0.08, pz + 0.262), m_iron, bevel=0.003)
    add_cyl(col, "RoofHatchRing", 0.024, 0.024, 0.012, (-0.16, 0.11, pz + 0.27), m_iron, verts=8)
    sockets["roofRidgeZ"] = pz + 0.22 + 0.18

    bpos = add_banner_pole(col, "TowerBanner", (0.0, pd * 0.36, pz + 0.30), m_timber, m_gold)
    sockets["banner"] = {"world": bpos, "scale": 0.92}

    add_arched_door(col, "Door", (0.0, -td * 0.5, 0.05), "sw", m_stone, m_planks, m_iron, m_dark, w=0.22, h=0.36)
    sockets["door"] = make_door_socket((0.0, -td * 0.5, 0.05), "sw", 0.22, 0.36, "door")
    add_window(col, "Slit_SW", (0.0, -td * 0.5, 0.78), "sw", m_stone, m_win, w=0.10, h=0.22)
    add_window(col, "Slit_SE", (tw * 0.5, 0.0, 0.78), "se", m_stone, m_win, w=0.10, h=0.22)
    sockets["windows"].extend([
        {"world": (0.0, -td * 0.5, 0.78), "scale": 0.36},
        {"world": (tw * 0.5, 0.0, 0.78), "scale": 0.36},
    ])
    tpos = (0.24, -td * 0.52, 0.50)
    add_cyl(col, "TorchSconce", 0.025, 0.018, 0.14, tpos, m_timber, verts=6)
    add_sphere(col, "TorchFlame", 0.032, (0.24, -td * 0.52, 0.58), m_fire)
    sockets["fires"].append({"world": (0.24, -td * 0.52, 0.58), "kind": "torch", "scale": 0.36, "idleEmbers": True})


def build_mill_sail_rotor(
    scene: bpy.types.Scene,
    spec: Dict[str, Any],
    mats,
    angle_rad: float,
    shadow_mode: bool = False,
) -> bpy.types.Collection:
    """Build 3D SW-facing Roman windmill sails rotating around Y axis at origin."""
    col = _get_or_create_col("MillRotor", scene)
    p = spec["params"]
    sail_len = float(p.get("sailLength", 0.72))
    m_timber = mats.textured("timber", uv_scale=1.2, bump_strength=0.5, use_uv=True)
    m_canvas = mats.textured("canvas", uv_scale=1.4, bump_strength=0.25, use_uv=True)
    m_iron = mats.textured("iron", uv_scale=1.8, metallic=0.82, bump_strength=0.3, use_uv=True)

    pivot = bpy.data.objects.new("SailPivot", None)
    pivot.location = (0.0, 0.0, 0.0)
    pivot.rotation_euler = (0.0, angle_rad, 0.0)
    col.objects.link(pivot)

    if shadow_mode:
        plane = add_box(col, "ShadowWall", (2.4, 0.02, 2.4), (0.0, 0.36, 0.0), m_canvas, bevel=0.0)
        plane.is_shadow_catcher = True

    hub = add_cyl(col, "RotorHub", 0.068, 0.068, 0.14, (0.0, 0.0, 0.0), m_iron, verts=12, rot=(math.pi * 0.5, 0.0, 0.0))
    hub.parent = pivot
    if shadow_mode:
        hub.visible_camera = False

    for i in range(4):
        ang = i * (math.pi * 0.5)
        arm = bpy.data.objects.new(f"Arm_{i}", None)
        arm.parent = pivot
        arm.rotation_euler = (0.0, ang, 0.0)
        col.objects.link(arm)
        spar = add_box(col, f"Spar_{i}", (0.045, 0.045, sail_len), (0.0, 0.0, sail_len * 0.5), m_timber, bevel=0.005)
        spar.parent = arm
        cloth = add_box(
            col, f"Sail_{i}", (0.17, 0.018, sail_len * 0.72),
            (0.095, -0.012, sail_len * 0.58), m_canvas,
            rot=(0.0, 0.0, math.radians(-12.0)), bevel=0.003,
        )
        cloth.parent = arm
        for b in range(4):
            bz = sail_len * (0.28 + b * 0.20)
            bat = add_box(col, f"Bat_{i}_{b}", (0.19, 0.028, 0.022), (0.09, -0.005, bz), m_timber, bevel=0.002)
            bat.parent = arm
        if shadow_mode:
            for obj in (spar, cloth):
                obj.visible_camera = False
            for child in arm.children:
                child.visible_camera = False
    return col


def build_saw_mechanism(scene: bpy.types.Scene, mats, frame_idx: int) -> bpy.types.Collection:
    """Build 3D spinning circular saw blade with teeth and sawdust motion."""
    col = _get_or_create_col(f"Saw_{frame_idx}", scene)
    m_iron = mats.textured("iron", uv_scale=2.0, metallic=0.88, bump_strength=0.25, use_uv=True)
    m_timber = mats.textured("timber", uv_scale=1.4, use_uv=True)
    m_gold = mats.solid("saw_dust", (0.94, 0.76, 0.42), roughness=0.9)

    ang = frame_idx * (math.pi / 12.0)
    add_cyl(col, "SawDisc", 0.16, 0.16, 0.024, (0.0, 0.0, 0.0), m_iron, verts=24, rot=(math.pi * 0.5, ang, 0.0))
    add_cyl(col, "SawHub", 0.038, 0.038, 0.055, (0.0, 0.0, 0.0), m_timber, verts=10, rot=(math.pi * 0.5, 0.0, 0.0))
    for i in range(12):
        ta = ang + i * (math.pi * 2.0 / 12.0)
        tx = math.cos(ta) * 0.172
        tz = math.sin(ta) * 0.172
        add_box(col, f"Tooth_{i}", (0.04, 0.02, 0.025), (tx, 0.0, tz), m_iron, rot=(0.0, -ta + 0.4, 0.0), bevel=0.0)
    for s in range(3):
        p = ((frame_idx * 0.27 + s * 0.33) % 1.0)
        add_sphere(col, f"Dust_{s}", 0.018 * (1.0 - p * 0.4), (0.08 + p * 0.08, -0.05, 0.04 + math.sin(p * math.pi) * 0.08), m_gold)
    return col


def build_oven_fire(scene: bpy.types.Scene, mats, frame_idx: int) -> bpy.types.Collection:
    col = _get_or_create_col(f"Fire_{frame_idx}", scene)
    m_core = mats.solid("f_core", (1.0, 0.88, 0.32), roughness=0.4, emission=5.0)
    m_mid = mats.solid("f_mid", (1.0, 0.44, 0.08), roughness=0.4, emission=3.6)
    phase = frame_idx * (math.pi * 0.5)
    for i in range(3):
        dx = (i - 1) * 0.042 + math.sin(phase + i * 1.9) * 0.012
        h = 0.085 + 0.032 * math.sin(phase + i * 2.1)
        add_sphere(col, f"Tongue_{i}", 0.046, (dx, 0.0, h * 0.45), m_mid if i != 1 else m_core, scale=(0.8, 0.7, h / 0.055))
    return col
