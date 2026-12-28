"""
Studio Asset Pipeline v4 — Roman Industrial Buildings & Mine Mechanisms

Builds: mine (+ mine_fire & minecart mechanisms), smelter, toolsmith,
weaponsmith, storage, and waterworks.
"""

from __future__ import annotations

import math
from typing import Any, Dict

import bpy

from building_primitives import (
    add_arched_door,
    add_barrel,
    add_box,
    add_chimney,
    add_cyl,
    add_diagonal_braces,
    add_flour_sacks,
    add_gable_roof,
    add_hip_roof,
    add_lean_to_roof,
    add_organic_yard,
    add_sphere,
    add_stone_quoins,
    add_timber_frame,
    add_window,
)
from roman_props import (
    add_amphora_cluster,
    add_anvil,
    add_ore_pile,
    add_quench_tub,
    add_stone_well,
    add_water_trough,
    add_weapon_rack,
)


def build_mine(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.56, d + 0.54, m["yard_rural"], m["stone"], m["fol_dark"], style="rural", seed=11)
    # Rugged faceted Mediterranean mountain rockface sitting toward NE (+y)
    mound_parts = [
        ("RockMain", 0.48, (0.0, 0.24, 0.36), (1.30, 0.94, 0.96), m["rock_cliff"], (0.08, -0.06, 0.18)),
        ("RockPeak", 0.34, (-0.10, 0.33, 0.67), (1.24, 0.96, 0.92), m["rock_dark"], (-0.12, 0.14, 0.42)),
        ("RockRidgeE", 0.26, (0.20, 0.30, 0.60), (1.16, 0.92, 0.84), m["rock_cliff"], (0.14, 0.08, -0.32)),
        ("RockW", 0.33, (-0.42, 0.14, 0.25), (1.02, 1.06, 0.86), m["rock_dark"], (0.10, 0.16, 0.28)),
        ("RockE", 0.35, (0.42, 0.16, 0.27), (1.04, 1.08, 0.88), m["rock_cliff"], (-0.08, 0.12, -0.22)),
        ("RockButtL", 0.22, (-0.34, 0.0, 0.18), (0.94, 0.88, 0.80), m["rock_cliff"], (0.18, -0.08, 0.10)),
        ("RockButtR", 0.22, (0.34, 0.02, 0.20), (0.96, 0.84, 0.84), m["rock_dark"], (-0.14, 0.10, -0.18)),
        ("RockBack", 0.32, (0.0, 0.46, 0.38), (1.34, 0.78, 0.94), m["rock_dark"], (0.06, 0.04, 0.35)),
    ]
    for nm, r, loc, sc, mat, rot in mound_parts:
        add_sphere(col, nm, r, loc, mat, scale=sc, u=7, v=5, rot=rot)
    # Clustered mossy grass tufts along top crown & rock shoulders
    tuft_parts = [
        ("Moss0", 0.14, (-0.12, 0.30, 0.89), (1.28, 0.95, 0.48), m["fol_dark"]),
        ("Moss1", 0.12, (0.08, 0.28, 0.86), (1.12, 0.92, 0.45), m["fol"]),
        ("Moss2", 0.13, (-0.34, 0.22, 0.49), (1.18, 0.96, 0.46), m["fol"]),
        ("Moss3", 0.14, (0.32, 0.24, 0.52), (1.15, 0.92, 0.46), m["fol_dark"]),
        ("Moss4", 0.10, (0.20, 0.30, 0.78), (1.06, 0.88, 0.44), m["fol"]),
    ]
    for nm, r, loc, sc, mat in tuft_parts:
        add_sphere(col, nm, r, loc, mat, scale=sc, u=8, v=6)
    sockets["roofRidgeZ"] = 0.96

    # Carved ashlar stone archway flanking heavy timber mine portal facing SW (-y)
    portal_y = -0.18
    for sx in (-0.28, 0.28):
        add_box(col, f"ArchPier_{sx:.2f}", (0.09, 0.13, 0.46), (sx, portal_y + 0.01, 0.23), m["stone"], bevel=0.008, grain_along_longest=False)
    add_box(col, "ArchCrown", (0.68, 0.16, 0.10), (0.0, portal_y + 0.01, 0.50), m["stone"], bevel=0.010, grain_along_longest=False)
    for sx in (-0.23, 0.23):
        add_box(col, f"PortalPost_{sx:.2f}", (0.075, 0.11, 0.44), (sx, portal_y - 0.01, 0.22), m["timber"], bevel=0.008)
    add_box(col, "PortalLintel", (0.58, 0.13, 0.075), (0.0, portal_y - 0.01, 0.44), m["timber"], bevel=0.008)
    add_box(col, "PortalCap", (0.64, 0.20, 0.045), (0.0, portal_y + 0.04, 0.56), m["planks"], bevel=0.006)
    # Recessed dark tunnel throat
    add_box(col, "TunnelVoid", (0.38, 0.20, 0.42), (0.0, portal_y + 0.08, 0.21), m["dark"], bevel=0.0)
    # Sloping iron mine rail extending straight toward SW (-y) on timber sleepers
    for ri in range(6):
        ry = -0.22 - ri * 0.105
        add_box(col, f"Tie_{ri}", (0.32, 0.042, 0.024), (0.0, ry, 0.018), m["timber"], bevel=0.003)
    for rx in (-0.11, 0.11):
        add_box(col, f"Rail_{rx:.2f}", (0.026, 0.64, 0.032), (rx, -0.49, 0.038), m["iron"], bevel=0.003)
    # Hanging brass lantern on right portal post
    add_box(col, "LanternArm", (0.11, 0.026, 0.026), (0.28, portal_y - 0.06, 0.42), m["iron"], bevel=0.003)
    add_cyl(col, "LanternBody", 0.036, 0.030, 0.072, (0.33, portal_y - 0.06, 0.36), m["fire"], verts=8)
    add_cyl(col, "LanternCap", 0.044, 0.012, 0.030, (0.33, portal_y - 0.06, 0.405), m["iron"], verts=8)
    # Ore heap & timber prop stack flanking portal
    add_ore_pile(col, "OreHeap", (-0.42, -0.34, 0.036), m["stone"], m["ore"], m["gold"])
    add_barrel(col, "MineBarrel", (0.44, -0.32, 0.036), m["planks"], m["iron"], 0.88)

    sockets["door"] = {"world": (0.0, portal_y - 0.08, 0.22), "side": "sw"}
    sockets["mineRail"] = {
        "outerWorld": (0.0, -0.76, 0.04),
        "archWorld": (0.0, -0.18, 0.06),
        "fireWorld": (0.0, -0.14, 0.24),
        "lanternWorld": (0.33, portal_y - 0.06, 0.36),
        "dir": "sw_ne",
    }


def build_smelter(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.56, d + 0.54, m["yard_town"], m["stone"], m["fol_dark"], style="rural", seed=12)
    add_box(col, "Plinth", (w + 0.10, d + 0.10, 0.14), (0.0, 0.0, 0.08), m["stone"], bevel=0.018, grain_along_longest=False)
    add_box(col, "Body", (w * 0.78, d * 0.86, wh), (-0.12, 0.04, 0.15 + wh * 0.5), m["stone"], bevel=0.020, grain_along_longest=False)
    add_stone_quoins(col, "Quoins", w * 0.78, d * 0.86, wh, 0.15, -0.12, 0.04, m["plaster"], courses=4)
    add_gable_roof(col, "Roof", w * 0.78, d * 0.86, rh, ov, 0.15 + wh, -0.12, 0.04, m["roof"], m["timber"], m["stone"], ridge_axis="x")
    sockets["roofRidgeZ"] = 0.15 + wh + rh + 0.12

    # Heavy brick blast-furnace cupola on SE (+x) side
    fx, fy = 0.44, -0.02
    add_cyl(col, "FurnBase", 0.27, 0.23, 0.52, (fx, fy, 0.34), m["brick"], verts=14)
    add_cyl(col, "FurnCollar", 0.24, 0.22, 0.06, (fx, fy, 0.61), m["stone"], verts=14)
    add_cyl(col, "FurnStack", 0.18, 0.13, 0.56, (fx, fy, 0.90), m["brick"], verts=12)
    add_cyl(col, "FurnRim", 0.16, 0.16, 0.05, (fx, fy, 1.18), m["stone"], verts=12)
    sockets["chimneys"].append({"world": (fx, fy, 1.22), "style": "soot", "scale": 0.76})
    # Glowing furnace mouth opening toward SW (-y)
    add_box(col, "FurnMouthFrame", (0.24, 0.10, 0.24), (fx, fy - 0.22, 0.24), m["stone"], bevel=0.008)
    add_box(col, "FurnGlow", (0.14, 0.06, 0.15), (fx, fy - 0.26, 0.23), m["fire"], bevel=0.004)
    sockets["fires"].append({"world": (fx, fy - 0.26, 0.24), "kind": "furnace", "scale": 0.74, "idleEmbers": True})

    add_quench_tub(col, "Quench", (0.14, -0.50, 0.036), m["timber"], m["iron"], m["water"])
    sockets["steam"].append({"world": (0.14, -0.50, 0.24), "scale": 0.42})
    add_ore_pile(col, "Ore", (-0.42, -0.48, 0.036), m["stone"], m["ore"], m["gold"])
    # Stacked smelted ingots
    for i in range(3):
        add_box(col, f"Ingot_{i}", (0.14, 0.06, 0.045), (0.42 + (i - 1) * 0.03, -0.46, 0.06 + (i // 2) * 0.046), m["gold"] if i == 2 else m["copper"], bevel=0.005)
    add_arched_door(col, "Door", (-0.12, 0.04 - d * 0.43, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.22, h=0.36)
    sockets["door"] = {"world": (-0.12, 0.04 - d * 0.43, 0.22), "side": "sw"}
    add_window(col, "Win_SW", (-0.36, 0.04 - d * 0.43, 0.15 + wh * 0.62), "sw", m["timber"], m["win"], w=0.14, h=0.15)
    sockets["windows"].append({"world": (-0.36, 0.04 - d * 0.43, 0.15 + wh * 0.62), "scale": 0.44})


def build_toolsmith(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.56, d + 0.54, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=13)
    add_box(col, "Plinth", (w + 0.08, d + 0.08, 0.12), (-0.06, 0.06, 0.07), m["stone"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Body", (w * 0.78, d * 0.80, wh), (-0.12, 0.10, 0.13 + wh * 0.5), m["plaster"], bevel=0.018, grain_along_longest=False)
    add_timber_frame(col, "Frame", w * 0.78, d * 0.80, wh, 0.13, -0.12, 0.10, m["timber"])
    add_gable_roof(col, "Roof", w * 0.78, d * 0.80, rh, ov, 0.13 + wh, -0.12, 0.10, m["roof"], m["timber"], m["plaster"], ridge_axis="x")
    sockets["roofRidgeZ"] = 0.13 + wh + rh + 0.10

    cpos = add_chimney(col, "Chimney", (-0.34, 0.14, 0.13 + wh + rh * 0.18), 0.56, m["stone"], m["brick"])
    sockets["chimneys"].append({"world": cpos, "style": "soot", "scale": 0.68})

    # Open lean-to smithy canopy on SW side housing forge hearth, anvil & quench tub
    add_lean_to_roof(col, "ForgeCanopy", 0.72, 0.34, 0.42, 0.56, 0.04, -d * 0.46, m["roof"], m["timber"], slope_dir="-y")
    for px in (-0.28, 0.36):
        add_cyl(col, f"FPost_{px:.2f}", 0.028, 0.026, 0.44, (px, -d * 0.60, 0.22), m["timber"], verts=8)
    add_box(col, "ForgeBase", (0.30, 0.26, 0.22), (-0.16, -d * 0.46, 0.14), m["brick"], bevel=0.010, grain_along_longest=False)
    add_box(col, "ForgeCoals", (0.18, 0.16, 0.06), (-0.16, -d * 0.46, 0.27), m["fire"], bevel=0.006)
    sockets["fires"].append({"world": (-0.16, -d * 0.48, 0.28), "kind": "forge", "scale": 0.66, "idleEmbers": True})
    add_anvil(col, "Anvil", (0.18, -d * 0.46, 0.036), m["iron"], m["timber"])
    add_quench_tub(col, "Quench", (0.44, -d * 0.38, 0.036), m["timber"], m["iron"], m["water"])
    sockets["steam"].append({"world": (0.44, -d * 0.38, 0.24), "scale": 0.40})

    add_arched_door(col, "Door", (0.28, 0.10 - d * 0.40, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.20, h=0.34)
    sockets["door"] = {"world": (0.28, 0.10 - d * 0.40, 0.22), "side": "sw"}
    add_window(col, "Win_SE", (-0.12 + w * 0.39, 0.10, 0.13 + wh * 0.62), "se", m["timber"], m["win"], w=0.14, h=0.15)
    sockets["windows"].append({"world": (-0.12 + w * 0.39, 0.10, 0.13 + wh * 0.62), "scale": 0.44})


def build_weaponsmith(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.56, d + 0.54, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=14)
    add_box(col, "Plinth", (w + 0.10, d + 0.10, 0.14), (0.0, 0.06, 0.08), m["stone"], bevel=0.018, grain_along_longest=False)
    add_box(col, "Body", (w * 0.86, d * 0.82, wh), (-0.04, 0.08, 0.15 + wh * 0.5), m["stone"], bevel=0.018, grain_along_longest=False)
    add_stone_quoins(col, "Quoins", w * 0.86, d * 0.82, wh, 0.15, -0.04, 0.08, m["plaster"], courses=5)
    add_hip_roof(col, "Roof", w * 0.86, d * 0.82, rh, ov, 0.15 + wh, -0.04, 0.08, m["roof"], m["timber"])
    sockets["roofRidgeZ"] = 0.15 + wh + rh + 0.10

    cpos = add_chimney(col, "Chimney", (0.28, 0.18, 0.15 + wh + rh * 0.24), 0.58, m["stone"], m["brick"])
    sockets["chimneys"].append({"world": cpos, "style": "soot", "scale": 0.72})
    # Open forge hearth & anvil on SE/SW corner
    add_box(col, "ForgeHearth", (0.28, 0.26, 0.22), (0.36, -0.34, 0.14), m["brick"], bevel=0.010, grain_along_longest=False)
    add_box(col, "ForgeGlow", (0.17, 0.15, 0.06), (0.36, -0.34, 0.27), m["fire"], bevel=0.006)
    sockets["fires"].append({"world": (0.36, -0.36, 0.29), "kind": "forge", "scale": 0.70, "idleEmbers": True})
    add_anvil(col, "Anvil", (0.04, -0.46, 0.036), m["iron"], m["timber"])
    add_quench_tub(col, "Quench", (0.28, -0.56, 0.036), m["timber"], m["iron"], m["water"])
    sockets["steam"].append({"world": (0.28, -0.56, 0.24), "scale": 0.42})
    add_weapon_rack(col, "WeapRack", (-0.34, -0.48, 0.036), m["timber"], m["steel"], m["gold"], m["awning_red"])

    add_arched_door(col, "Door", (-0.06, 0.08 - d * 0.41, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.22, h=0.35)
    sockets["door"] = {"world": (-0.06, 0.08 - d * 0.41, 0.22), "side": "sw"}
    add_window(col, "Win_SW", (-0.34, 0.08 - d * 0.41, 0.15 + wh * 0.62), "sw", m["timber"], m["win"], w=0.14, h=0.15)
    sockets["windows"].append({"world": (-0.34, 0.08 - d * 0.41, 0.15 + wh * 0.62), "scale": 0.44})


def build_storage(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.56, d + 0.54, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=15)
    # Raised horreum warehouse platform
    add_box(col, "Platform", (w + 0.18, d + 0.16, 0.14), (0.0, 0.0, 0.08), m["stone"], bevel=0.018, grain_along_longest=False)
    add_box(col, "Body", (w * 0.96, d * 0.80, wh), (0.0, 0.08, 0.15 + wh * 0.5), m["plaster"], bevel=0.018, grain_along_longest=False)
    add_timber_frame(col, "Frame", w * 0.96, d * 0.80, wh, 0.15, 0.0, 0.08, m["timber"])
    add_diagonal_braces(col, "Braces", w * 0.96, d * 0.80, wh, 0.15, 0.0, 0.08, m["timber"], faces=("sw", "se"))
    add_hip_roof(col, "Roof", w * 0.96, d * 0.80, rh, ov, 0.15 + wh, 0.0, 0.08, m["roof"], m["timber"])
    sockets["roofRidgeZ"] = 0.15 + wh + rh + 0.10

    # Twin arched warehouse bays facing SW (-y)
    add_arched_door(col, "BayL", (-0.24, 0.08 - d * 0.40, 0.09), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.26, h=0.36)
    add_arched_door(col, "BayR", (0.24, 0.08 - d * 0.40, 0.09), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.26, h=0.36)
    sockets["door"] = {"world": (-0.24, 0.08 - d * 0.40, 0.24), "side": "sw"}
    add_window(col, "Win_SE", (w * 0.48, 0.08, 0.15 + wh * 0.62), "se", m["timber"], m["win"], m["planks"], w=0.14, h=0.15)
    sockets["windows"].append({"world": (w * 0.48, 0.08, 0.15 + wh * 0.62), "scale": 0.42})

    # Front loading deck cargo: crates, barrels, flour sacks & amphorae
    add_box(col, "Crate0", (0.18, 0.18, 0.16), (-0.42, -0.46, 0.22), m["planks"], bevel=0.008)
    add_box(col, "Crate1", (0.15, 0.15, 0.14), (-0.40, -0.46, 0.36), m["timber"], rot=(0.0, 0.0, math.radians(14.0)), bevel=0.007)
    add_flour_sacks(col, "Sacks", (0.04, -0.48, 0.14), m["canvas"])
    add_barrel(col, "Barrel0", (0.42, -0.44, 0.14), m["planks"], m["iron"], 0.92)
    add_amphora_cluster(col, "Amps", (0.26, -0.52, 0.14), m["roof"], m["brick"])


def build_waterworks(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.54, d + 0.52, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=16)
    # Castellum aquae: double-arched Roman travertine aqueduct wall on NE/NW
    add_box(col, "AqPlinth", (w * 0.96, 0.36, 0.12), (0.0, 0.24, 0.07), m["stone"], bevel=0.016, grain_along_longest=False)
    for px in (-0.36, 0.0, 0.36):
        add_box(col, f"AqPier_{px:.2f}", (0.14, 0.26, 0.56), (px, 0.24, 0.40), m["stone"], bevel=0.012, grain_along_longest=False)
    add_box(col, "AqArchDarkL", (0.24, 0.18, 0.34), (-0.18, 0.24, 0.30), m["dark"], bevel=0.0)
    add_box(col, "AqArchDarkR", (0.24, 0.18, 0.34), (0.18, 0.24, 0.30), m["dark"], bevel=0.0)
    add_box(col, "AqDeck", (w * 1.02, 0.32, 0.11), (0.0, 0.24, 0.72), m["marble"], bevel=0.012, grain_along_longest=False)
    add_box(col, "AqChannel", (w * 0.98, 0.16, 0.06), (0.0, 0.24, 0.79), m["water"], bevel=0.004, grain_along_longest=False)
    add_box(col, "AqCapL", (w * 0.48, 0.34, 0.06), (-0.25, 0.24, 0.80), m["roof"], bevel=0.008)
    sockets["roofRidgeZ"] = 0.88

    # Bronze waterspout & stone catch basin on SE flank
    spout_w = (0.36, 0.06, 0.50)
    add_cyl(col, "Spout", 0.028, 0.024, 0.18, (0.36, 0.12, 0.50), m["gold"], verts=10, rot=(math.pi * 0.5, 0.0, 0.0))
    add_water_trough(col, "CatchBasin", (0.36, -0.08, 0.036), m["stone"], m["water"], size=(0.40, 0.32, 0.16))
    sockets["waterSpouts"].append({"world": spout_w, "basinWorld": (0.36, -0.08, 0.18)})
    sockets["steam"].append({"world": (0.36, -0.08, 0.24), "scale": 0.40})

    # Covered Roman pulley well in SW foreground
    well_top = add_stone_well(col, "Well", (-0.20, -0.24, 0.036), m["stone"], m["timber"], m["roof"], m["water"])
    sockets["well"] = {"world": well_top, "bobAmp": 2.2}
    sockets["door"] = {"world": (0.02, -0.32, 0.22), "side": "sw"}


def build_mine_fire(scene: bpy.types.Scene, mats, frame_idx: int) -> bpy.types.Collection:
    """Warm flickering subterranean hearth bounce glow for Roman mine tunnel entrance."""
    col = bpy.data.collections.new(f"MineFire_{frame_idx}")
    scene.collection.children.link(col)
    m_core = mats.solid("mf_core", (1.0, 0.88, 0.36), roughness=0.4, emission=4.6)
    m_mid = mats.solid("mf_mid", (1.0, 0.46, 0.10), roughness=0.4, emission=3.2)
    phase = frame_idx * (math.pi * 0.5)
    for i in range(3):
        dx = (i - 1) * 0.075 + math.sin(phase + i * 1.7) * 0.018
        h = 0.14 + 0.045 * math.sin(phase + i * 2.0)
        add_sphere(col, f"MF_{i}", 0.072, (dx, 0.0, h * 0.42), m_core if i == 1 else m_mid, scale=(0.95, 0.65, h / 0.08))
    return col


def build_minecart(scene: bpy.types.Scene, mats, frame_idx: int) -> bpy.types.Collection:
    """Wooden slatted Roman ore cart with iron bands rolling along the SW-NE mine rail."""
    col = bpy.data.collections.new(f"MineCart_{frame_idx}")
    scene.collection.children.link(col)
    m_planks = mats.textured("planks", uv_scale=1.6, bump_strength=0.45, use_uv=True)
    m_iron = mats.textured("iron", uv_scale=2.0, metallic=0.84, bump_strength=0.30, use_uv=True)
    m_dark = mats.solid("cart_dark", (0.14, 0.10, 0.07), roughness=0.92)

    add_box(col, "CartTub", (0.24, 0.32, 0.16), (0.0, 0.0, 0.15), m_planks, bevel=0.010)
    add_box(col, "CartBandLo", (0.255, 0.335, 0.024), (0.0, 0.0, 0.10), m_iron, bevel=0.004)
    add_box(col, "CartBandHi", (0.26, 0.34, 0.024), (0.0, 0.0, 0.21), m_iron, bevel=0.004)
    add_box(col, "CartInner", (0.20, 0.28, 0.04), (0.0, 0.0, 0.225), m_dark, bevel=0.004)
    spin = math.radians(45.0 * frame_idx)
    for sx in (-0.125, 0.125):
        for sy in (-0.10, 0.10):
            add_cyl(col, f"Wheel_{sx:.2f}_{sy:.2f}", 0.056, 0.056, 0.030, (sx, sy, 0.056), m_iron, verts=12, rot=(0.0, math.pi * 0.5, 0.0))
            add_box(col, f"Spoke_{sx:.2f}_{sy:.2f}", (0.036, 0.09, 0.016), (sx, sy, 0.056), m_planks, rot=(spin, 0.0, 0.0), bevel=0.002)
    return col
