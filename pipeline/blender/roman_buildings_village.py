"""
Studio Asset Pipeline v4 — Roman Village, Food, Civic & Residential Buildings

Builds: fisherman, butcher, ranch, brewery, vineyard, winery, residence_m, healer.
"""

from __future__ import annotations

import math
from typing import Any, Dict

from building_primitives import (
    add_arched_door,
    add_barrel,
    add_box,
    add_chimney,
    add_cyl,
    add_flour_sacks,
    add_flower_box,
    add_gable_roof,
    add_hay_bale,
    add_hip_roof,
    add_lean_to_roof,
    add_organic_yard,
    add_sphere,
    add_timber_frame,
    add_wattle_fence,
    add_window,
    make_door_socket,
)
from roman_props import (
    add_amphora_cluster,
    add_fish_rack,
    add_roman_column,
    add_rowboat,
    add_vine_trellis,
    add_water_trough,
    add_wine_press,
)


def build_fisherman(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.50, d + 0.48, m["yard_rural"], m["stone"], m["fol_dark"], style="rural", seed=21)
    add_box(col, "Plinth", (w + 0.06, d + 0.06, 0.12), (-0.08, 0.10, 0.07), m["stone"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Body", (w * 0.88, d * 0.82, wh), (-0.08, 0.10, 0.13 + wh * 0.5), m["plaster"], bevel=0.018, grain_along_longest=False)
    add_timber_frame(col, "Frame", w * 0.88, d * 0.82, wh, 0.13, -0.08, 0.10, m["timber"])
    add_gable_roof(col, "Roof", w * 0.88, d * 0.82, rh, ov, 0.13 + wh, -0.08, 0.10, m["roof"], m["timber"], m["plaster"], ridge_axis="x")
    sockets["roofRidgeZ"] = 0.13 + wh + rh + 0.10

    cpos = add_chimney(col, "Chimney", (0.18, 0.18, 0.13 + wh + rh * 0.20), 0.44, m["stone"], m["brick"])
    sockets["chimneys"].append({"world": cpos, "style": "light", "scale": 0.46})
    add_arched_door(col, "Door", (-0.08, 0.10 - d * 0.41, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.20, h=0.33)
    sockets["door"] = make_door_socket((-0.08, 0.10 - d * 0.41, 0.05), "sw", 0.20, 0.33, "door")
    add_window(col, "Win_SE", (-0.08 + w * 0.44, 0.10, 0.13 + wh * 0.58), "se", m["timber"], m["win"], w=0.13, h=0.14)
    sockets["windows"].append({"world": (-0.08 + w * 0.44, 0.10, 0.13 + wh * 0.58), "scale": 0.42})

    # Coastal fishing storytelling: drying net rack, timber deck edge & skiff
    add_box(col, "Jetty", (0.58, 0.30, 0.06), (0.14, -0.44, 0.03), m["planks"], bevel=0.008)
    add_fish_rack(col, "FishRack", (-0.32, -0.42, 0.036), m["timber"], m["canvas"], m["steel"])
    add_rowboat(col, "Skiff", (0.34, -0.48, 0.036), m["planks"], m["timber"])


def build_butcher(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.54, d + 0.52, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=22)
    add_box(col, "Plinth", (w + 0.08, d + 0.08, 0.12), (-0.06, 0.06, 0.07), m["stone"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Body", (w * 0.88, d * 0.82, wh), (-0.06, 0.06, 0.13 + wh * 0.5), m["plaster"], bevel=0.018, grain_along_longest=False)
    add_timber_frame(col, "Frame", w * 0.88, d * 0.82, wh, 0.13, -0.06, 0.06, m["timber"])
    add_hip_roof(col, "Roof", w * 0.88, d * 0.82, rh, ov, 0.13 + wh, -0.06, 0.06, m["roof"], m["timber"])
    sockets["roofRidgeZ"] = 0.13 + wh + rh + 0.10

    cpos = add_chimney(col, "Chimney", (-0.26, 0.14, 0.13 + wh + rh * 0.25), 0.50, m["stone"], m["brick"])
    sockets["chimneys"].append({"world": cpos, "style": "warm", "scale": 0.56})

    # Striped terracotta-and-cream macellum market awning shifted left so the doorway at x=+0.20 stays clear
    for i in range(5):
        mat_s = m["awning_red"] if i % 2 == 0 else m["canvas"]
        add_box(col, f"AwningS_{i}", (0.105, 0.28, 0.024), (-0.36 + i * 0.105, -d * 0.48, 0.44), mat_s, rot=(math.radians(22.0), 0.0, 0.0), bevel=0.004)
    add_box(col, "StallCounter", (0.48, 0.18, 0.18), (-0.15, -d * 0.48, 0.13), m["planks"], bevel=0.006)
    add_cyl(col, "ChopStump", 0.088, 0.082, 0.16, (0.38, -0.44, 0.11), m["timber"], verts=12)
    add_cyl(col, "ChopTop", 0.086, 0.086, 0.024, (0.38, -0.44, 0.195), m["cut_wood"], verts=12)
    add_barrel(col, "SaltBarrel", (-0.48, -0.34, 0.036), m["planks"], m["iron"], 0.90)
    add_barrel(col, "BrineBarrel", (-0.42, -0.50, 0.036), m["planks"], m["iron"], 0.78)
    # Hanging cured hams under awning
    for hx in (-0.25, -0.15, -0.05):
        add_sphere(col, f"Ham_{hx:.2f}", 0.042, (hx, -d * 0.48, 0.34), m["brick"], scale=(0.68, 0.62, 1.35), u=8, v=6)

    add_arched_door(col, "Door", (0.20, 0.06 - d * 0.41, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.22, h=0.35)
    sockets["door"] = make_door_socket((0.20, 0.06 - d * 0.41, 0.05), "sw", 0.22, 0.35, "door")
    add_window(col, "Win_SE", (-0.06 + w * 0.44, 0.06, 0.13 + wh * 0.62), "se", m["timber"], m["win"], w=0.14, h=0.15)
    sockets["windows"].append({"world": (-0.06 + w * 0.44, 0.06, 0.13 + wh * 0.62), "scale": 0.44})


def build_ranch(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.62, d + 0.56, m["yard_rural"], m["stone"], m["fol_dark"], style="rural", seed=23)
    # Barn positioned toward NW (-x, +y) leaving generous fenced paddock on SE (+x, -y)
    bx, by = -0.22, 0.18
    bw, bd = w * 0.70, d * 0.66
    add_box(col, "Plinth", (bw + 0.08, bd + 0.08, 0.10), (bx, by, 0.06), m["stone"], bevel=0.014, grain_along_longest=False)
    add_box(col, "Body", (bw, bd, wh), (bx, by, 0.11 + wh * 0.5), m["plaster"], bevel=0.016, grain_along_longest=False)
    add_timber_frame(col, "Frame", bw, bd, wh, 0.11, bx, by, m["timber"])
    add_gable_roof(col, "Roof", bw, bd, rh, ov, 0.11 + wh, bx, by, m["roof"], m["timber"], m["plaster"], ridge_axis="x")
    sockets["roofRidgeZ"] = 0.11 + wh + rh + 0.10

    cpos = add_chimney(col, "Chimney", (bx + 0.16, by + 0.08, 0.11 + wh + rh * 0.22), 0.42, m["stone"], m["brick"])
    sockets["chimneys"].append({"world": cpos, "style": "light", "scale": 0.46})
    add_arched_door(col, "Door", (bx, by - bd * 0.5, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.22, h=0.33)
    sockets["door"] = make_door_socket((bx, by - bd * 0.5, 0.05), "sw", 0.22, 0.33, "door")
    add_window(col, "Win_SW", (bx - 0.24, by - bd * 0.5, 0.11 + wh * 0.60), "sw", m["timber"], m["win"], w=0.13, h=0.14)
    sockets["windows"].append({"world": (bx - 0.24, by - bd * 0.5, 0.11 + wh * 0.60), "scale": 0.42})

    # Wattle-fenced sheep paddock on SE/E flank with trough & hay
    p0, p1, p2, p3 = (0.14, -0.44, 0.036), (0.68, -0.44, 0.036), (0.68, 0.18, 0.036), (0.14, 0.18, 0.036)
    add_wattle_fence(col, "FenceS", p0, p1, m["timber"], m["planks"], height=0.16)
    add_wattle_fence(col, "FenceE", p1, p2, m["timber"], m["planks"], height=0.16)
    add_wattle_fence(col, "FenceN", p2, p3, m["timber"], m["planks"], height=0.16)
    add_water_trough(col, "Trough", (0.50, 0.02, 0.036), m["stone"], m["water"], size=(0.24, 0.16, 0.11))
    add_hay_bale(col, "Hay0", (-0.42, -0.40, 0.036), m["thatch"], 0.96)
    add_hay_bale(col, "Hay1", (-0.18, -0.48, 0.036), m["thatch"], 0.85)

    sockets["paddock"] = {
        "cornersWorld": [(0.20, -0.36, 0.04), (0.60, -0.36, 0.04), (0.60, 0.08, 0.04), (0.20, 0.08, 0.04)],
        "animalScale": 0.52,
        "baseCount": 3,
        "activeCount": 4,
    }


def build_brewery(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.54, d + 0.52, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=24)
    add_box(col, "Plinth", (w + 0.08, d + 0.08, 0.12), (-0.04, 0.06, 0.07), m["stone"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Lower", (w * 0.88, d * 0.82, wh * 0.48), (-0.04, 0.06, 0.13 + wh * 0.24), m["stone"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Upper", (w * 0.84, d * 0.78, wh * 0.56), (-0.04, 0.06, 0.13 + wh * 0.74), m["plaster"], bevel=0.016, grain_along_longest=False)
    add_timber_frame(col, "Frame", w * 0.84, d * 0.78, wh * 0.56, 0.13 + wh * 0.46, -0.04, 0.06, m["timber"])
    add_gable_roof(col, "Roof", w * 0.84, d * 0.78, rh, ov, 0.13 + wh * 1.02, -0.04, 0.06, m["roof"], m["timber"], m["plaster"], ridge_axis="x")
    sockets["roofRidgeZ"] = 0.13 + wh * 1.02 + rh + 0.10

    c1 = add_chimney(col, "ChimMain", (-0.24, 0.16, 0.13 + wh + rh * 0.22), 0.54, m["stone"], m["brick"])
    c2 = add_chimney(col, "ChimSide", (0.28, 0.14, 0.13 + wh * 0.86), 0.42, m["stone"], m["brick"])
    sockets["chimneys"].extend([
        {"world": c1, "style": "warm", "scale": 0.62},
        {"world": c2, "style": "light", "scale": 0.46},
    ])

    # Copper brewing kettle under lean-to awning
    add_lean_to_roof(col, "KettleRoof", 0.44, 0.30, 0.38, 0.50, -0.32, -d * 0.48, m["roof"], m["timber"], slope_dir="-y")
    add_cyl(col, "BrewKettle", 0.15, 0.135, 0.22, (-0.32, -d * 0.48, 0.16), m["copper"], verts=16)
    add_cyl(col, "KettleRim", 0.16, 0.155, 0.025, (-0.32, -d * 0.48, 0.27), m["iron"], verts=16)
    sockets["steam"].append({"world": (-0.32, -d * 0.48, 0.32), "scale": 0.52})

    add_barrel(col, "Cask0", (0.34, -0.44, 0.036), m["planks"], m["iron"], 1.05)
    add_barrel(col, "Cask1", (0.16, -0.50, 0.036), m["planks"], m["iron"], 0.92)
    add_flour_sacks(col, "Grain", (0.46, -0.26, 0.036), m["burlap"], m["rope"])
    add_arched_door(col, "Door", (0.08, 0.06 - d * 0.41, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.22, h=0.35)
    sockets["door"] = make_door_socket((0.08, 0.06 - d * 0.41, 0.05), "sw", 0.22, 0.35, "door")
    add_window(col, "Win_SE", (-0.04 + w * 0.42, 0.06, 0.13 + wh * 0.76), "se", m["timber"], m["win"], w=0.14, h=0.15)
    sockets["windows"].append({"world": (-0.04 + w * 0.42, 0.06, 0.13 + wh * 0.76), "scale": 0.44})


def build_vineyard(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.58, d + 0.56, m["yard_rural"], m["stone"], m["fol_dark"], style="rural", seed=25)
    add_box(col, "Plinth", (w * 0.78, d * 0.56, 0.10), (-0.16, 0.22, 0.06), m["stone"], bevel=0.014, grain_along_longest=False)
    add_box(col, "Body", (w * 0.72, d * 0.52, wh), (-0.16, 0.22, 0.11 + wh * 0.5), m["plaster"], bevel=0.016, grain_along_longest=False)
    add_timber_frame(col, "Frame", w * 0.72, d * 0.52, wh, 0.11, -0.16, 0.22, m["timber"])
    add_gable_roof(col, "Roof", w * 0.72, d * 0.52, rh, ov, 0.11 + wh, -0.16, 0.22, m["roof"], m["timber"], m["plaster"], ridge_axis="x")
    sockets["roofRidgeZ"] = 0.11 + wh + rh + 0.10

    cpos = add_chimney(col, "Chimney", (-0.34, 0.28, 0.11 + wh + rh * 0.20), 0.42, m["stone"], m["brick"])
    sockets["chimneys"].append({"world": cpos, "style": "light", "scale": 0.46})
    add_arched_door(col, "Door", (-0.14, 0.22 - d * 0.26, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.20, h=0.33)
    sockets["door"] = make_door_socket((-0.14, 0.22 - d * 0.26, 0.05), "sw", 0.20, 0.33, "door")
    add_window(col, "Win_SW", (-0.36, 0.22 - d * 0.26, 0.11 + wh * 0.58), "sw", m["timber"], m["win"], w=0.13, h=0.14)
    sockets["windows"].append({"world": (-0.36, 0.22 - d * 0.26, 0.11 + wh * 0.58), "scale": 0.42})

    # Sunlit Roman grapevine pergola trellises in front courtyard
    add_vine_trellis(col, "Vines", (0.06, -0.44, 0.036), m["timber"], m["fol"], m["fol_dark"], m["grape"], rows=2)
    add_amphora_cluster(col, "Baskets", (0.48, -0.22, 0.036), m["roof"], m["brick"])


def build_winery(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.56, d + 0.54, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=26)
    add_box(col, "Plinth", (w * 0.84, d * 0.78, 0.12), (-0.12, 0.12, 0.07), m["stone"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Cellar", (w * 0.78, d * 0.72, wh * 0.52), (-0.12, 0.12, 0.13 + wh * 0.26), m["stone"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Upper", (w * 0.74, d * 0.68, wh * 0.56), (-0.12, 0.12, 0.13 + wh * 0.78), m["plaster"], bevel=0.016, grain_along_longest=False)
    add_hip_roof(col, "Roof", w * 0.74, d * 0.68, rh, ov, 0.13 + wh * 1.06, -0.12, 0.12, m["roof"], m["timber"])
    sockets["roofRidgeZ"] = 0.13 + wh * 1.06 + rh + 0.10

    cpos = add_chimney(col, "Chimney", (-0.32, 0.20, 0.13 + wh * 1.06 + rh * 0.22), 0.46, m["stone"], m["brick"])
    sockets["chimneys"].append({"world": cpos, "style": "warm", "scale": 0.52})
    add_arched_door(col, "Door", (-0.12, 0.12 - d * 0.36, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.22, h=0.35)
    sockets["door"] = make_door_socket((-0.12, 0.12 - d * 0.36, 0.05), "sw", 0.22, 0.35, "door")
    add_window(col, "Win_SE", (-0.12 + w * 0.37, 0.12, 0.13 + wh * 0.78), "se", m["timber"], m["win"], w=0.14, h=0.16)
    sockets["windows"].append({"world": (-0.12 + w * 0.37, 0.12, 0.13 + wh * 0.78), "scale": 0.44})

    # Outdoor Roman wooden screw wine press & amphora cellar cluster
    add_wine_press(col, "Press", (0.28, -0.34, 0.036), m["timber"], m["planks"], m["iron"], m["grape"])
    add_amphora_cluster(col, "Amps", (-0.42, -0.44, 0.036), m["roof"], m["brick"])
    add_barrel(col, "WineCask", (-0.22, -0.50, 0.036), m["planks"], m["iron"], 0.96)


def build_residence_m(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.54, d + 0.52, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=27)
    add_box(col, "Plinth", (w + 0.08, d + 0.08, 0.12), (0.0, 0.04, 0.07), m["stone"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Ground", (w * 0.88, d * 0.82, wh * 0.48), (0.0, 0.04, 0.13 + wh * 0.24), m["stone"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Upper", (w * 0.90, d * 0.84, wh * 0.58), (0.0, 0.04, 0.13 + wh * 0.74), m["plaster"], bevel=0.018, grain_along_longest=False)
    add_timber_frame(col, "Frame", w * 0.90, d * 0.84, wh * 0.58, 0.13 + wh * 0.45, 0.0, 0.04, m["timber"])
    add_hip_roof(col, "Roof", w * 0.90, d * 0.84, rh, ov, 0.13 + wh * 1.03, 0.0, 0.04, m["roof"], m["timber"])
    sockets["roofRidgeZ"] = 0.13 + wh * 1.03 + rh + 0.10

    # Front wooden Roman balcony/loggia with flower boxes
    bal_y = 0.04 - d * 0.48
    add_box(col, "BalcDeck", (w * 0.56, 0.18, 0.045), (0.0, bal_y, 0.13 + wh * 0.46), m["planks"], bevel=0.006)
    add_box(col, "BalcRail", (w * 0.56, 0.036, 0.11), (0.0, bal_y - 0.07, 0.13 + wh * 0.56), m["timber"], bevel=0.004)
    for bx in (-0.22, 0.0, 0.22):
        add_box(col, f"BalcPost_{bx:.2f}", (0.032, 0.032, 0.12), (bx, bal_y - 0.07, 0.13 + wh * 0.51), m["timber"], bevel=0.003)
    add_flower_box(col, "FlBoxL", (-0.18, bal_y - 0.10, 0.13 + wh * 0.58), m["planks"], m["fol"], m["fl_red"], m["fl_yel"], side="sw")
    add_flower_box(col, "FlBoxR", (0.18, bal_y - 0.10, 0.13 + wh * 0.58), m["planks"], m["fol"], m["fl_red"], m["fl_yel"], side="sw")

    cpos = add_chimney(col, "Chimney", (0.24, 0.16, 0.13 + wh * 1.03 + rh * 0.22), 0.48, m["stone"], m["brick"])
    sockets["chimneys"].append({"world": cpos, "style": "light", "scale": 0.52})
    add_arched_door(col, "Door", (0.0, 0.04 - d * 0.41, 0.05), "sw", m["stone"], m["planks"], m["iron"], m["dark"], w=0.22, h=0.35)
    sockets["door"] = make_door_socket((0.0, 0.04 - d * 0.41, 0.05), "sw", 0.22, 0.35, "door")
    w1 = (-0.22, 0.04 - d * 0.42, 0.13 + wh * 0.78)
    w2 = (w * 0.45, 0.04, 0.13 + wh * 0.78)
    add_window(col, "Win_SW", w1, "sw", m["timber"], m["win"], w=0.14, h=0.15)
    add_window(col, "Win_SE", w2, "se", m["timber"], m["win"], w=0.14, h=0.15)
    sockets["windows"].extend([{"world": w1, "scale": 0.44}, {"world": w2, "scale": 0.44}])


def build_healer(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.52, d + 0.50, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=28)
    add_box(col, "Plinth", (w + 0.10, d + 0.10, 0.12), (0.0, 0.06, 0.07), m["marble"], bevel=0.016, grain_along_longest=False)
    add_box(col, "Body", (w * 0.88, d * 0.78, wh), (0.0, 0.10, 0.13 + wh * 0.5), m["plaster"], bevel=0.018, grain_along_longest=False)
    add_hip_roof(col, "Roof", w * 0.88, d * 0.78, rh, ov, 0.13 + wh, 0.0, 0.10, m["roof"], m["timber"])
    sockets["roofRidgeZ"] = 0.13 + wh + rh + 0.10

    # Twin travertine entrance columns & warm medical cross plaque above doorway
    for sx in (-0.22, 0.22):
        add_roman_column(col, f"Col_{sx:.2f}", (sx, -0.34, 0.12), wh * 0.62, 0.044, m["stone"], m["marble"])
    add_box(col, "PorticoRoof", (0.64, 0.26, 0.07), (0.0, -0.30, 0.13 + wh * 0.78), m["roof"], bevel=0.010)
    add_box(col, "CrossH", (0.16, 0.03, 0.046), (0.0, -0.42, 0.13 + wh * 0.90), m["awning_red"], bevel=0.004)
    add_box(col, "CrossV", (0.046, 0.03, 0.16), (0.0, -0.42, 0.13 + wh * 0.90), m["awning_red"], bevel=0.004)

    # Raised medicinal herb garden bed flanking entrance
    add_box(col, "HerbBed", (0.34, 0.20, 0.09), (0.34, -0.42, 0.08), m["planks"], bevel=0.006)
    for i, hx in enumerate((0.24, 0.34, 0.44)):
        add_sphere(col, f"Herb_{i}", 0.056, (hx, -0.42, 0.145), m["fol_light"] if i == 1 else m["fol"], scale=(1.0, 0.9, 0.8), u=8, v=6)
    add_flower_box(col, "FlBox", (-0.34, -0.42, 0.10), m["planks"], m["fol"], m["fl_red"], m["fl_yel"], side="sw")

    cpos = add_chimney(col, "Chimney", (0.20, 0.22, 0.13 + wh + rh * 0.24), 0.44, m["stone"], m["brick"])
    sockets["chimneys"].append({"world": cpos, "style": "light", "scale": 0.46})
    add_arched_door(col, "Door", (0.0, 0.10 - d * 0.39, 0.05), "sw", m["marble"], m["planks"], m["gold"], m["dark"], w=0.20, h=0.33)
    sockets["door"] = make_door_socket((0.0, 0.10 - d * 0.39, 0.05), "sw", 0.20, 0.33, "door")
    add_window(col, "Win_SE", (w * 0.44, 0.10, 0.13 + wh * 0.60), "se", m["timber"], m["win"], w=0.13, h=0.14)
    sockets["windows"].append({"world": (w * 0.44, 0.10, 0.13 + wh * 0.60), "scale": 0.42})
