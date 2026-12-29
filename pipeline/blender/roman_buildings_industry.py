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
    add_craggy_rock,
    add_cyl,
    add_diagonal_braces,
    add_flour_sacks,
    add_gable_roof,
    add_hip_roof,
    add_lean_to_roof,
    add_organic_yard,
    add_stone_quoins,
    add_timber_frame,
    add_wheelbarrow,
    add_window,
    make_door_socket,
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


def _add_mine_crevice_scrub(col, m: Dict[str, Any]) -> None:
    """Small irregular dark-olive/moss scrub clusters tucked into cliff crevices."""
    clusters = [
        ("Scrub0", (-0.12, 0.34, 0.80), m["fol_dark"], 0.068, 41),
        ("Scrub1", (0.04, 0.35, 0.78), m["fol_dark"], 0.056, 42),
        ("Scrub2", (0.24, 0.31, 0.67), m["fol_dark"], 0.060, 43),
        ("Scrub3", (-0.36, 0.22, 0.44), m["fol_dark"], 0.058, 44),
        ("Scrub4", (0.37, 0.22, 0.45), m["fol_dark"], 0.060, 45),
        ("Scrub5", (-0.23, 0.06, 0.56), m["fol_dark"], 0.045, 46),
        ("Scrub6", (0.21, 0.08, 0.57), m["fol_dark"], 0.046, 47),
        ("Scrub7", (0.48, -0.06, 0.14), m["fol_dark"], 0.052, 48),
    ]
    for nm, loc, mat, r, sd in clusters:
        add_craggy_rock(
            col, nm, r, loc, mat,
            scale=(1.25, 0.88, 0.46), subdivisions=2,
            seed=sd, strata=0.0, roughness=0.38,
        )


def _add_mine_railbed(col, m: Dict[str, Any], full: bool = True) -> None:
    """Flat graveled railbed with 8 oak sleepers, twin iron rails at x=+-0.105 (z_top=0.045), and bumper chocks."""
    # Crushed gravel ballast strip flush along track centerline
    add_box(col, "RailBallast", (0.40, 0.78, 0.018), (0.0, -0.41, 0.009), m["rock_dark"], bevel=0.006, grain_along_longest=False)
    sleeper_count = 8 if full else 5
    for ri in range(sleeper_count):
        ry = -0.06 - ri * 0.097
        add_box(col, f"Tie_{ri}", (0.30, 0.040, 0.022), (0.0, ry, 0.018), m["timber"], bevel=0.003)
    if full:
        for rx in (-0.105, 0.105):
            add_box(col, f"Rail_{rx:.3f}", (0.024, 0.76, 0.028), (rx, -0.40, 0.031), m["iron"], bevel=0.002)
            # Compact iron bumper stop chocks at outer end of track
            add_box(col, f"Bumper_{rx:.3f}", (0.040, 0.036, 0.048), (rx, -0.78, 0.038), m["iron"], bevel=0.004)


def build_mine_construction_stage(col, w, d, stage: str, m: Dict[str, Any]) -> None:
    """Dedicated rock-cut excavation, timber shoring, and cliff-portal build stages for Roman mine."""
    if stage in ("build_1", "build_2"):
        add_organic_yard(col, w + 0.56, d + 0.54, m["yard_rural"], m["stone"], m["fol_dark"], style="rural", seed=11)
        # Excavation corner stakes along front trackbed
        for sx, sy in ((-0.46, -0.68), (0.46, -0.68), (-0.52, 0.36), (0.52, 0.36)):
            add_cyl(col, f"MStake_{sx:.2f}_{sy:.2f}", 0.022, 0.020, 0.24, (sx, sy, 0.12), m["timber"], verts=8)

    if stage == "build_1":
        # Excavated rock-cut pit, low rock rim boulders, and staked timber sleepers
        add_craggy_rock(col, "ExcBack", 0.30, (0.0, 0.36, 0.16), m["rock_dark"], scale=(1.55, 0.80, 0.58), subdivisions=3, seed=71)
        add_craggy_rock(col, "ExcW", 0.24, (-0.38, 0.20, 0.14), m["rock"], scale=(1.05, 0.92, 0.62), subdivisions=2, seed=72)
        add_craggy_rock(col, "ExcE", 0.25, (0.38, 0.22, 0.15), m["rock"], scale=(1.08, 0.92, 0.66), subdivisions=2, seed=73)
        _add_mine_railbed(col, m, full=False)
        add_ore_pile(col, "ExcPile", (-0.42, -0.32, 0.03), m["stone"], m["rock_dark"], m["rock"])
        return

    if stage == "build_2":
        # Partial hillside mound, retaining pier bases, and heavy oak tunnel shoring frame
        add_craggy_rock(col, "MoundCore", 0.39, (0.0, 0.42, 0.28), m["rock"], scale=(1.34, 0.66, 0.72), subdivisions=3, seed=101)
        add_craggy_rock(col, "MoundW", 0.28, (-0.38, 0.18, 0.20), m["rock_dark"], scale=(1.02, 0.92, 0.74), subdivisions=3, seed=102)
        add_craggy_rock(col, "MoundE", 0.29, (0.38, 0.20, 0.22), m["rock"], scale=(1.04, 0.92, 0.76), subdivisions=3, seed=103)
        portal_y = -0.16
        for sx in (-0.31, 0.31):
            add_box(col, f"BasePier_{sx:.2f}", (0.12, 0.16, 0.26), (sx, portal_y + 0.01, 0.13), m["stone"], bevel=0.008, grain_along_longest=False)
        for sx in (-0.21, 0.21):
            add_box(col, f"ShoringPost_{sx:.2f}", (0.072, 0.09, 0.42), (sx, portal_y - 0.01, 0.21), m["timber"], bevel=0.006)
        add_box(col, "ShoringLintel", (0.52, 0.11, 0.072), (0.0, portal_y - 0.01, 0.42), m["timber"], bevel=0.006)
        add_box(col, "TunnelDark", (0.38, 0.24, 0.40), (0.0, portal_y + 0.13, 0.20), m["dark"], bevel=0.0)
        _add_mine_railbed(col, m, full=True)
        add_box(col, "SiteTimber", (0.32, 0.10, 0.08), (0.40, -0.34, 0.06), m["planks"], bevel=0.005)
        return

    # build_3: single organic yard + full craggy cliff + complete stone arch + scaffold planks
    build_mine(col, w, d, 0.56, 0.34, 0.08, {"chimneys": [], "fires": [], "windows": [], "steam": [], "waterSpouts": []}, m)
    for sx, sy in ((-0.46, -0.68), (0.46, -0.68), (-0.52, 0.36), (0.52, 0.36)):
        add_cyl(col, f"MStake_{sx:.2f}_{sy:.2f}", 0.022, 0.020, 0.24, (sx, sy, 0.12), m["timber"], verts=8)
    for sx in (-0.34, 0.34):
        add_cyl(col, f"ScafP_{sx:.2f}", 0.022, 0.020, 0.54, (sx, -0.36, 0.27), m["timber"], verts=8)
    add_box(col, "ScafPlank", (0.76, 0.11, 0.028), (0.0, -0.36, 0.46), m["planks"], bevel=0.004)


def build_mine(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    add_organic_yard(col, w + 0.56, d + 0.54, m["yard_rural"], m["stone"], m["fol_dark"], style="rural", seed=11)

    # Stratified, flat-shaded Mediterranean cliff mass rising cleanly toward NE (+y), kept strictly behind portal tunnel void
    cliff_parts = [
        ("RockCore",   0.42, (0.00,  0.46, 0.36), (1.36, 0.64, 0.88), (0.04, -0.04,  0.14), m["rock"],      101, 0.22, 0.24),
        ("RockPeak",   0.30, (-0.08, 0.38, 0.62), (1.28, 0.86, 0.84), (-0.08, 0.10,  0.38), m["rock_dark"], 102, 0.24, 0.26),
        ("RockRidgeE", 0.25, (0.21,  0.36, 0.54), (1.16, 0.84, 0.78), (0.10,  0.08, -0.28), m["rock"],      103, 0.20, 0.24),
        ("RockRidgeW", 0.22, (-0.30, 0.28, 0.48), (1.06, 0.84, 0.74), (-0.06,-0.08,  0.24), m["rock"],      104, 0.22, 0.25),
        ("RockFlankW", 0.29, (-0.43, 0.14, 0.22), (1.06, 1.04, 0.78), (0.08,  0.12,  0.26), m["rock_dark"], 105, 0.20, 0.24),
        ("RockFlankE", 0.30, (0.43,  0.16, 0.24), (1.08, 1.02, 0.82), (-0.06, 0.10, -0.20), m["rock"],      106, 0.20, 0.24),
        ("RockWingW",  0.19, (-0.46, -0.05, 0.14), (1.05, 0.88, 0.72), (0.12, -0.06, 0.16), m["rock"],      107, 0.18, 0.24),
        ("RockWingE",  0.20, (0.46, -0.04, 0.15), (1.04, 0.90, 0.74), (-0.10, 0.08, -0.14), m["rock_dark"], 108, 0.18, 0.24),
        ("RockBack",   0.31, (0.02,  0.50, 0.34), (1.36, 0.76, 0.88), (0.05,  0.03,  0.30), m["rock_dark"], 109, 0.22, 0.22),
        # Scattered ground scree boulders kept well clear of the rail corridor (|x| >= 0.36)
        ("Scree0",     0.085, (-0.54, -0.26, 0.048), (1.20, 0.92, 0.72), (0.1, 0.2, 0.4),  m["rock"],      110, 0.12, 0.28),
        ("Scree1",     0.072, (0.52,  -0.36, 0.040), (1.10, 0.96, 0.68), (-0.1, 0.1, -0.3), m["rock_dark"], 111, 0.12, 0.28),
        ("Scree2",     0.068, (0.42,  -0.56, 0.036), (1.18, 0.90, 0.64), (0.0, -0.1, 0.8), m["rock"],      112, 0.10, 0.26),
        ("Scree3",     0.062, (-0.42, -0.60, 0.034), (1.12, 0.94, 0.62), (0.1, 0.0, -0.5), m["rock_dark"], 113, 0.10, 0.26),
    ]
    for nm, r, loc, sc, rot, mat, sd, st, rgh in cliff_parts:
        add_craggy_rock(col, nm, r, loc, mat, scale=sc, subdivisions=3 if r >= 0.19 else 2, rot=rot, seed=sd, strata=st, roughness=rgh)
    _add_mine_crevice_scrub(col, m)
    sockets["roofRidgeZ"] = 0.88

    # Monumental Roman stone-voussoir arched tunnel portal facing SW (-y)
    portal_y = -0.16
    # Stepped ashlar retaining wing-walls flanking the rock cut
    for sx in (-1.0, 1.0):
        add_box(col, f"RetPier_{sx:.0f}", (0.12, 0.16, 0.42), (sx * 0.30, portal_y + 0.01, 0.21), m["stone"], bevel=0.008, grain_along_longest=False)
        add_box(col, f"WingLow_{sx:.0f}", (0.10, 0.20, 0.24), (sx * 0.40, portal_y - 0.02, 0.12), m["stone"], bevel=0.008, grain_along_longest=False)
        add_box(col, f"PierCap_{sx:.0f}", (0.15, 0.18, 0.055), (sx * 0.30, portal_y + 0.01, 0.43), m["stone"], bevel=0.007, grain_along_longest=False)

    # Curved Roman arch built from 7 wedge voussoirs + raised keystone + stone coping slab
    arch_cz = 0.27
    arch_rx, arch_rz = 0.255, 0.225
    for i in range(7):
        ang = math.radians(-78.0 + i * 26.0)
        vx = math.sin(ang) * arch_rx
        vz = arch_cz + math.cos(ang) * arch_rz
        is_key = (i == 3)
        add_box(
            col,
            f"Voussoir_{i}",
            (0.088 if is_key else 0.076, 0.175 if is_key else 0.155, 0.105 if is_key else 0.082),
            (vx, portal_y + (0.004 if is_key else 0.01), vz + (0.018 if is_key else 0.0)),
            m["stone"],
            rot=(0.0, ang, 0.0),
            bevel=0.007,
            grain_along_longest=False,
        )
    for cx_off in (-0.18, 0.18):
        add_box(col, f"ArchCope_{cx_off:.2f}", (0.20, 0.17, 0.065), (cx_off, portal_y + 0.04, 0.50), m["stone"], bevel=0.007, grain_along_longest=False)

    # Heavy dark-oak front + recessed mine shoring frames with 45-degree knee braces
    for fi, fy in enumerate((portal_y - 0.01, portal_y + 0.14)):
        for sx in (-0.21, 0.21):
            add_box(col, f"Post_{fi}_{sx:.2f}", (0.066, 0.082, 0.42), (sx, fy, 0.21), m["timber"], bevel=0.006)
        add_box(col, f"Lintel_{fi}", (0.50, 0.095, 0.070), (0.0, fy, 0.415), m["timber"], bevel=0.006)
        if fi == 0:
            for sx in (-1.0, 1.0):
                add_box(
                    col, f"Brace_{sx:.0f}", (0.042, 0.056, 0.16),
                    (sx * 0.155, fy, 0.345), m["timber"],
                    rot=(0.0, sx * math.radians(45.0), 0.0), bevel=0.004,
                )

    # Pitch-black tunnel void spanning strictly inside the shoring posts and ahead of RockCore
    add_box(col, "TunnelVoid", (0.38, 0.24, 0.40), (0.0, portal_y + 0.19, 0.215), m["dark"], bevel=0.0)

    # Flat graveled railbed + 8 sleepers + twin rails at x=+-0.105 (z_top=0.045)
    _add_mine_railbed(col, m, full=True)

    # Wrought-iron bracket + warm hanging lantern on right portal pier
    add_box(col, "LanternArm", (0.09, 0.022, 0.022), (0.23, portal_y - 0.05, 0.415), m["iron"], bevel=0.002)
    add_cyl(col, "LanternChain", 0.009, 0.009, 0.045, (0.24, portal_y - 0.05, 0.392), m["iron"], verts=6)
    add_cyl(col, "LanternBody", 0.032, 0.026, 0.062, (0.24, portal_y - 0.05, 0.355), m["fire"], verts=8)
    add_cyl(col, "LanternCap", 0.040, 0.012, 0.024, (0.24, portal_y - 0.05, 0.392), m["iron"], verts=8)

    # Mining props placed strictly clear of rail corridor (|x| >= 0.32)
    # Left: stacked ore crates, wheelbarrow, leaning iron pickaxe, ore boulders
    add_box(col, "OreCrate0", (0.15, 0.15, 0.13), (-0.42, -0.34, 0.095), m["planks"], bevel=0.006)
    add_box(col, "OreCrate1", (0.13, 0.13, 0.11), (-0.40, -0.34, 0.215), m["timber"], rot=(0.0, 0.0, 0.24), bevel=0.005)
    add_wheelbarrow(col, "MineBarrow", (-0.44, -0.54, 0.03), m["planks"], m["timber"], m["iron"], load_mat=m["ore"], yaw=-0.52)
    add_cyl(col, "PickShaft", 0.012, 0.010, 0.30, (-0.28, -0.22, 0.16), m["timber"], verts=6, rot=(0.14, 0.18, 0.0))
    add_box(col, "PickHead", (0.14, 0.022, 0.022), (-0.26, -0.24, 0.30), m["iron"], rot=(0.0, 0.16, 0.1), bevel=0.002)
    add_craggy_rock(col, "OreLump0", 0.072, (-0.36, -0.44, 0.052), m["ore"], scale=(1.15, 0.92, 0.72), subdivisions=2, seed=120)
    add_craggy_rock(col, "OreLump1", 0.058, (-0.32, -0.38, 0.044), m["gold"], scale=(1.05, 0.88, 0.70), subdivisions=2, seed=121)

    # Right: banded barrels & leaning spare pit-prop logs
    add_barrel(col, "MineBarrel0", (0.40, -0.30, 0.032), m["planks"], m["iron"], 0.86)
    add_barrel(col, "MineBarrel1", (0.34, -0.44, 0.032), m["planks"], m["iron"], 0.72)
    for li, lx in enumerate((0.46, 0.50)):
        add_cyl(col, f"PitProp_{li}", 0.028, 0.025, 0.42, (lx, -0.18 + li * 0.04, 0.21), m["timber"], verts=8, rot=(-0.22, -0.18, 0.0))

    sockets["door"] = make_door_socket((0.0, -0.14, 0.045), "sw", 0.40, 0.44, "arch")
    sockets["mineRail"] = {
        "outerWorld": (0.0, -0.64, 0.045),
        "archWorld": (0.0, -0.14, 0.045),
        "fireWorld": (0.0, -0.08, 0.24),
        "lanternWorld": (0.24, portal_y - 0.05, 0.36),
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
    sockets["door"] = make_door_socket((-0.12, 0.04 - d * 0.43, 0.05), "sw", 0.22, 0.36, "door")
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

    # Unobstructed arched Roman door on SE wall (previous SW placement overhung the corner behind ForgeCanopy)
    door_x = -0.12 + w * 0.39
    door_y = 0.00
    add_arched_door(col, "Door", (door_x, door_y, 0.05), "se", m["stone"], m["planks"], m["iron"], m["dark"], w=0.22, h=0.34)
    sockets["door"] = make_door_socket((door_x, door_y, 0.05), "se", 0.22, 0.34, "door")
    # Place SE window well clear behind/above doorway on the same wall
    win_y = 0.28
    win_z = 0.13 + wh * 0.62
    add_window(col, "Win_SE", (door_x, win_y, win_z), "se", m["timber"], m["win"], w=0.14, h=0.15)
    sockets["windows"].append({"world": (door_x, win_y, win_z), "scale": 0.44})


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
    sockets["door"] = make_door_socket((-0.06, 0.08 - d * 0.41, 0.05), "sw", 0.22, 0.35, "door")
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
    sockets["door"] = make_door_socket((-0.24, 0.08 - d * 0.40, 0.09), "sw", 0.26, 0.36, "door")
    add_window(col, "Win_SE", (w * 0.48, 0.08, 0.15 + wh * 0.62), "se", m["timber"], m["win"], m["planks"], w=0.14, h=0.15)
    sockets["windows"].append({"world": (w * 0.48, 0.08, 0.15 + wh * 0.62), "scale": 0.42})

    # Front loading deck cargo: crates, barrels, flour sacks & amphorae
    add_box(col, "Crate0", (0.18, 0.18, 0.16), (-0.42, -0.46, 0.22), m["planks"], bevel=0.008)
    add_box(col, "Crate1", (0.15, 0.15, 0.14), (-0.40, -0.46, 0.36), m["timber"], rot=(0.0, 0.0, math.radians(14.0)), bevel=0.007)
    add_flour_sacks(col, "Sacks", (0.04, -0.48, 0.14), m["burlap"], m["rope"])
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
    sockets["door"] = make_door_socket((0.02, -0.32, 0.04), "sw", 0.24, 0.32, "open")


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
        add_craggy_rock(col, f"MF_{i}", 0.070, (dx, 0.0, h * 0.42), m_core if i == 1 else m_mid, scale=(0.95, 0.65, h / 0.08), subdivisions=2, seed=frame_idx * 7 + i, strata=0.0, roughness=0.20)
    return col


def build_minecart(scene: bpy.types.Scene, mats, frame_idx: int) -> bpy.types.Collection:
    """Slatted Roman oak ore cart with exact +-0.105 rail gauge rolling cleanly along SW-NE rails."""
    col = bpy.data.collections.new(f"MineCart_{frame_idx}")
    scene.collection.children.link(col)
    m_planks = mats.textured("planks", uv_scale=1.6, bump_strength=0.45, use_uv=True)
    m_iron = mats.textured("iron", uv_scale=2.0, metallic=0.84, bump_strength=0.30, use_uv=True)
    m_dark = mats.solid("cart_dark", (0.12, 0.09, 0.06), roughness=0.92)

    # Slightly flared timber hopper bed + forged-iron corner straps & rim bands
    add_box(col, "CartTub", (0.23, 0.30, 0.155), (0.0, 0.0, 0.148), m_planks, bevel=0.009)
    add_box(col, "CartBandLo", (0.246, 0.316, 0.022), (0.0, 0.0, 0.096), m_iron, bevel=0.003)
    add_box(col, "CartBandHi", (0.252, 0.322, 0.024), (0.0, 0.0, 0.214), m_iron, bevel=0.003)
    for sx in (-0.118, 0.118):
        for sy in (-0.142, 0.142):
            add_box(col, f"Strap_{sx:.2f}_{sy:.2f}", (0.022, 0.022, 0.150), (sx, sy, 0.152), m_iron, bevel=0.002)
    add_box(col, "CartInner", (0.19, 0.26, 0.036), (0.0, 0.0, 0.220), m_dark, bevel=0.003)

    # Wheel centers at sx=+-0.105 match mine rail gauge 1:1, wheel bottom rests precisely at z=0.0
    spin = math.radians(45.0 * frame_idx)
    wr = 0.052
    for sx in (-0.105, 0.105):
        for sy in (-0.095, 0.095):
            add_cyl(col, f"Wheel_{sx:.3f}_{sy:.3f}", wr, wr, 0.026, (sx, sy, wr), m_iron, verts=12, rot=(0.0, math.pi * 0.5, 0.0))
            add_box(col, f"Spoke_{sx:.3f}_{sy:.3f}", (0.032, 0.084, 0.015), (sx, sy, wr), m_planks, rot=(spin, 0.0, 0.0), bevel=0.002)
            add_box(col, f"SpokeB_{sx:.3f}_{sy:.3f}", (0.032, 0.084, 0.015), (sx, sy, wr), m_planks, rot=(spin + math.pi * 0.5, 0.0, 0.0), bevel=0.002)
    return col
