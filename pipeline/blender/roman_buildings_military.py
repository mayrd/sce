"""
Studio Asset Pipeline v4 — Roman Military Buildings & Town Decorations

Builds: barracks, fortress (distinct square towers vs castle round turrets),
decor_small (flower urn), decor_medium (Ionic column), and decor_grand (triumph arch).
"""

from __future__ import annotations

import math
from typing import Any, Dict

from building_primitives import (
    add_arched_door,
    add_banner_pole,
    add_box,
    add_crenel_ring,
    add_cyl,
    add_hip_roof,
    add_organic_yard,
    add_sphere,
    add_stone_quoins,
    add_timber_frame,
    add_window,
    make_door_socket,
)
from roman_props import add_archery_target, add_roman_column, add_weapon_rack


def build_barracks(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.58, d + 0.54, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=31)
    add_box(col, "Plinth", (w + 0.10, d + 0.10, 0.14), (0.0, 0.08, 0.08), m["stone"], bevel=0.018, grain_along_longest=False)
    add_box(col, "Body", (w * 0.92, d * 0.76, wh), (0.0, 0.12, 0.15 + wh * 0.5), m["stone"], bevel=0.018, grain_along_longest=False)
    add_stone_quoins(col, "Quoins", w * 0.92, d * 0.76, wh, 0.15, 0.0, 0.12, m["plaster"], courses=4)
    add_timber_frame(col, "Trim", w * 0.94, d * 0.78, wh * 0.25, 0.15 + wh * 0.76, 0.0, 0.12, m["timber"], mid_beam=False)
    add_hip_roof(col, "Roof", w * 0.92, d * 0.76, rh, ov, 0.15 + wh, 0.0, 0.12, m["roof"], m["timber"])
    sockets["roofRidgeZ"] = 0.15 + wh + rh + 0.10

    add_arched_door(col, "Gate", (0.0, 0.12 - d * 0.38, 0.05), "sw", m["stone"], m["planks"], m["gold"], m["dark"], w=0.30, h=0.40)
    sockets["door"] = make_door_socket((0.0, 0.12 - d * 0.38, 0.05), "sw", 0.30, 0.40, "door")
    # Twin terracotta Roman shield emblems flanking gate
    for sx in (-0.30, 0.30):
        add_box(col, f"EmblemRim_{sx:.2f}", (0.14, 0.03, 0.20), (sx, 0.12 - d * 0.40, 0.48), m["gold"], bevel=0.005)
        add_box(col, f"Emblem_{sx:.2f}", (0.11, 0.035, 0.16), (sx, 0.12 - d * 0.40, 0.48), m["awning_red"], bevel=0.004)
    add_window(col, "Win_SW", (-0.34, 0.12 - d * 0.38, 0.15 + wh * 0.62), "sw", m["stone"], m["win"], w=0.12, h=0.16)
    sockets["windows"].append({"world": (-0.34, 0.12 - d * 0.38, 0.15 + wh * 0.62), "scale": 0.42})

    # Front courtyard military drill yard: weapon rack, straw target & timber sparring dummy
    add_weapon_rack(col, "DrillRack", (-0.34, -0.44, 0.036), m["timber"], m["steel"], m["gold"], m["awning_red"])
    add_archery_target(col, "Target", (0.34, -0.44, 0.036), m["timber"], m["thatch"], m["awning_red"], m["canvas"])
    add_cyl(col, "DummyPost", 0.038, 0.036, 0.38, (0.08, -0.52, 0.19), m["timber"], verts=8)
    add_box(col, "DummyArm", (0.24, 0.032, 0.032), (0.08, -0.52, 0.29), m["timber"], bevel=0.004)


def build_fortress(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.62, d + 0.60, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=32)
    add_box(col, "Plinth", (w + 0.16, d + 0.16, 0.16), (0.0, 0.0, 0.10), m["stone"], bevel=0.022, grain_along_longest=False)
    # Thick crenelated outer curtain wall
    cw_h = wh * 0.66
    add_box(col, "Curtain", (w, d, cw_h), (0.0, 0.0, 0.16 + cw_h * 0.5), m["stone"], bevel=0.022, grain_along_longest=False)
    add_crenel_ring(col, "CurtCren", w + 0.04, d + 0.04, 0.16 + cw_h, 0.0, 0.0, m["stone"], merlon_h=0.12, merlon_w=0.14)

    # 4 heavy SQUARE crenelated corner towers (clearly distinct from Castle's round turrets!)
    tw, th = 0.38, wh * 1.04
    for sx in (-1, 1):
        for sy in (-1, 1):
            tx, ty = sx * (w * 0.48), sy * (d * 0.48)
            add_box(col, f"SqTwr_{sx}_{sy}", (tw, tw, th), (tx, ty, 0.16 + th * 0.5), m["stone"], bevel=0.018, grain_along_longest=False)
            add_stone_quoins(col, f"TQuo_{sx}_{sy}", tw, tw, th, 0.16, tx, ty, m["plaster"], courses=4)
            add_crenel_ring(col, f"TCren_{sx}_{sy}", tw + 0.06, tw + 0.06, 0.16 + th, tx, ty, m["stone"], merlon_h=0.10, merlon_w=0.11)
            add_hip_roof(col, f"TRoof_{sx}_{sy}", tw * 0.86, tw * 0.86, 0.24, 0.04, 0.16 + th + 0.06, tx, ty, m["roof"], m["timber"])

    # Central elevated Roman keep with terracotta hip roof & tall eagle/banner pole
    kw, kd, kh = w * 0.56, d * 0.56, wh * 1.24
    add_box(col, "Keep", (kw, kd, kh), (0.0, 0.02, 0.16 + kh * 0.5), m["plaster"], bevel=0.020, grain_along_longest=False)
    add_stone_quoins(col, "KeepQuo", kw, kd, kh, 0.16, 0.0, 0.02, m["stone"], courses=5)
    add_hip_roof(col, "KeepRoof", kw, kd, rh, ov, 0.16 + kh, 0.0, 0.02, m["roof"], m["timber"])
    ridge_z = 0.16 + kh + rh + 0.08
    sockets["roofRidgeZ"] = ridge_z

    bpos = add_banner_pole(col, "FortBanner", (0.0, 0.02, ridge_z - 0.06), m["timber"], m["gold"])
    sockets["banner"] = {"world": bpos, "scale": 1.0}

    # Portcullis gatehouse & glowing keep windows
    add_arched_door(col, "Gate", (0.0, -d * 0.50, 0.06), "sw", m["stone"], m["iron"], m["gold"], m["dark"], w=0.34, h=0.44)
    sockets["door"] = make_door_socket((0.0, -d * 0.50, 0.06), "sw", 0.34, 0.44, "door")
    for wx, wy, side in ((-0.20, 0.02 - kd * 0.50, "sw"), (0.20, 0.02 - kd * 0.50, "sw"), (kw * 0.50, 0.02, "se")):
        pos_w = (wx, wy, 0.16 + kh * 0.72)
        add_window(col, f"Win_{side}_{wx:.2f}", pos_w, side, m["stone"], m["win"], w=0.13, h=0.18)
        sockets["windows"].append({"world": pos_w, "scale": 0.44})


def build_decor_small(col, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_cyl(col, "BaseRing", 0.34, 0.32, 0.06, (0.0, 0.0, 0.03), m["stone"], verts=8)
    add_cyl(col, "Pedestal", 0.20, 0.16, 0.26, (0.0, 0.0, 0.18), m["marble"], verts=8)
    add_cyl(col, "CapSlab", 0.22, 0.22, 0.05, (0.0, 0.0, 0.33), m["stone"], verts=8)
    # Terracotta Roman flower urn overflowing with red & yellow blossoms
    add_sphere(col, "UrnBody", 0.145, (0.0, 0.0, 0.48), m["roof"], scale=(1.0, 1.0, 1.05), u=12, v=8)
    add_cyl(col, "UrnNeck", 0.11, 0.135, 0.09, (0.0, 0.0, 0.58), m["brick"], verts=12)
    add_sphere(col, "FoliageCore", 0.14, (0.0, 0.0, 0.65), m["fol"], scale=(1.15, 1.15, 0.72), u=10, v=7)
    for i in range(6):
        ang = i * (math.pi / 3.0)
        fx, fy = math.cos(ang) * 0.10, math.sin(ang) * 0.10
        add_sphere(col, f"Fl_{i}", 0.042, (fx, fy, 0.70 + (i % 2) * 0.035), m["fl_red"] if i % 2 == 0 else m["fl_yel"], u=7, v=5)
    sockets["roofRidgeZ"] = 0.76


def build_decor_medium(col, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_box(col, "StepLo", (0.64, 0.64, 0.08), (0.0, 0.0, 0.04), m["stone"], bevel=0.012, grain_along_longest=False)
    add_box(col, "StepHi", (0.46, 0.46, 0.10), (0.0, 0.0, 0.13), m["marble"], bevel=0.012, grain_along_longest=False)
    add_roman_column(col, "Monument", (0.0, 0.0, 0.18), 0.72, 0.11, m["stone"], m["marble"])
    # Laurel ring & gilded bronze brazier bowl finial
    add_cyl(col, "Garland", 0.135, 0.135, 0.075, (0.0, 0.0, 0.68), m["fol_dark"], verts=14)
    add_cyl(col, "Bowl", 0.13, 0.07, 0.10, (0.0, 0.0, 1.07), m["gold"], verts=14)
    add_sphere(col, "Flame", 0.072, (0.0, 0.0, 1.15), m["fire"], scale=(0.88, 0.88, 1.25), u=9, v=7)
    sockets["roofRidgeZ"] = 1.24


def build_decor_grand(col, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_box(col, "Plaza", (0.98, 0.86, 0.08), (0.0, 0.0, 0.04), m["stone"], bevel=0.016, grain_along_longest=False)
    # Paired triumphal arch piers with Ionic columns facing SW (-y)
    for sx in (-0.30, 0.30):
        add_box(col, f"Pier_{sx:.2f}", (0.28, 0.36, 0.72), (sx, 0.12, 0.44), m["marble"], bevel=0.014, grain_along_longest=False)
        add_roman_column(col, f"ArchCol_{sx:.2f}", (sx, -0.09, 0.08), 0.60, 0.055, m["stone"], m["marble"])
    add_box(col, "ArchVoid", (0.32, 0.32, 0.56), (0.0, 0.12, 0.36), m["dark"], bevel=0.0)
    # Entablature, terracotta trim cornice & gilded bronze Roman eagle crest
    add_box(col, "Entablature", (0.92, 0.44, 0.18), (0.0, 0.10, 0.88), m["marble"], bevel=0.014, grain_along_longest=False)
    add_box(col, "Attic", (0.78, 0.34, 0.14), (0.0, 0.10, 1.04), m["stone"], bevel=0.012, grain_along_longest=False)
    add_sphere(col, "EagleBody", 0.085, (0.0, 0.08, 1.20), m["gold"], scale=(1.1, 0.8, 1.25), u=9, v=7)
    add_box(col, "EagleWings", (0.32, 0.06, 0.12), (0.0, 0.08, 1.22), m["gold"], bevel=0.008)
    # Sparkling marble fountain basin in front of arch
    add_cyl(col, "FountainRim", 0.24, 0.22, 0.14, (0.0, -0.26, 0.14), m["marble"], verts=16)
    add_cyl(col, "FountainWater", 0.19, 0.19, 0.025, (0.0, -0.26, 0.205), m["water"], verts=16)
    add_sphere(col, "Jet", 0.042, (0.0, -0.26, 0.25), m["canvas"], scale=(0.65, 0.65, 1.6), u=8, v=6)
    sockets["roofRidgeZ"] = 1.32
