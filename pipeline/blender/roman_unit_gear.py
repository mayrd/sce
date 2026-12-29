"""
Studio Asset Pipeline v4 — Additional Roman Unit Gear, Headgear & Tools

Equips the 4 specialist Roman roles (`archer`, `farmer`, `geologist`, `miner`)
with distinct silhouettes, strict radial clearances, and glowing miner lamp /
lantern accents while keeping the player-colored tunic clearly visible.
"""

from __future__ import annotations

import math
from typing import Any, Callable, Dict


def apply_roman_unit_gear(
    col,
    arm,
    outfit: Dict[str, Any],
    hr: float,
    sw: float,
    hs: float,
    m: Dict[str, Any],
    attach_part: Callable,
    make_sphere: Callable,
    make_cyl_y: Callable,
    make_box: Callable,
) -> None:
    hg = outfit.get("headgear", "")
    # ── Headgear ──
    if hg == "archer_hood":
        # Distinct warm russet-tan leather Roman auxiliary hood with bronze brow ridge & cheek tabs
        attach_part(col, arm, "head", "HoodDome", make_sphere("HoodM", hr * 1.15, (1.06, 0.90, 1.14)), m["leather_tan"], (0.0, 0.042 + hr * 1.48, -hr * 0.14))
        attach_part(col, arm, "head", "HoodBand", make_cyl_y("HoodB", hr * 1.16, hr * 1.12, 0.046, 16), m["leather"], (0.0, 0.042 + hr * 1.30, -hr * 0.02))
        attach_part(col, arm, "head", "HoodBrow", make_box("HoodBr", (hr * 1.30, 0.026, 0.042)), m["bronze"], (0.0, 0.042 + hr * 1.32, hr * 1.02), bevel=0.004)
        attach_part(col, arm, "head", "HoodTail", make_sphere("HoodT", hr * 0.68, (0.95, 0.72, 1.25)), m["leather_tan"], (0.0, 0.042 + hr * 1.72, -hr * 0.96), local_rot=(math.radians(-30.0), 0.0, 0.0))
        attach_part(col, arm, "head", "HoodStud", make_sphere("HoodS", 0.020, u=8, v=6), m["bronze"], (0.0, 0.042 + hr * 1.34, hr * 1.14))
        for sgn in (-1.0, 1.0):
            attach_part(col, arm, "head", f"ArchCheek_{sgn}", make_box(f"AChk_{sgn}", (0.024, hr * 0.44, hr * 0.34)), m["bronze"], (sgn * hr * 0.98, 0.042 + hr * 0.80, hr * 0.12), bevel=0.004)
        attach_part(col, arm, "head", "HairBack", make_sphere("HairB", hr * 0.86, (0.98, 0.70, 0.84)), m["hair"], (0.0, 0.042 + hr * 0.82, -hr * 0.40))

    elif hg == "farmer_straw":
        # Wide sunlit harvesting sunhat with olive ribbon & golden wheat sprig
        attach_part(col, arm, "head", "SunBrim", make_cyl_y("FBRim", hr * 1.92, hr * 1.84, 0.028, 22), m["straw"], (0.0, 0.042 + hr * 1.38, 0.0))
        attach_part(col, arm, "head", "SunCrown", make_cyl_y("FCr", hr * 1.10, hr * 0.90, 0.130, 18), m["straw"], (0.0, 0.042 + hr * 1.72, -hr * 0.02))
        attach_part(col, arm, "head", "SunBand", make_cyl_y("FBand", hr * 1.14, hr * 1.10, 0.038, 18), m["olive"], (0.0, 0.042 + hr * 1.48, -hr * 0.02))
        attach_part(col, arm, "head", "WheatStalk", make_box("WStalk", (0.016, 0.12, 0.016)), m["gold"], (hr * 0.98, 0.042 + hr * 1.66, hr * 0.18), local_rot=(math.radians(18.0), 0.0, math.radians(-30.0)), bevel=0.002)
        attach_part(col, arm, "head", "WheatTip", make_sphere("WTip", 0.026, (0.7, 1.8, 0.7), u=8, v=6), m["gold"], (hr * 1.16, 0.042 + hr * 1.98, hr * 0.24), local_rot=(math.radians(18.0), 0.0, math.radians(-30.0)))
        attach_part(col, arm, "head", "HairBack", make_sphere("HairB", hr * 0.86, (0.98, 0.68, 0.84)), m["hair"], (0.0, 0.042 + hr * 0.82, -hr * 0.38))

    elif hg == "explorer_hat":
        # Geologist curled-brim leather prospector hat with brass emblem
        attach_part(col, arm, "head", "ExpBrim", make_cyl_y("EBRim", hr * 1.62, hr * 1.56, 0.032, 20), m["leather_tan"], (0.0, 0.042 + hr * 1.38, 0.0), local_rot=(math.radians(-6.0), 0.0, 0.0))
        attach_part(col, arm, "head", "ExpCrown", make_sphere("ECr", hr * 1.06, (1.02, 0.88, 1.04)), m["leather_tan"], (0.0, 0.042 + hr * 1.68, -hr * 0.04))
        attach_part(col, arm, "head", "ExpBand", make_cyl_y("EBand", hr * 1.12, hr * 1.08, 0.042, 18), m["boot"], (0.0, 0.042 + hr * 1.48, -hr * 0.02))
        attach_part(col, arm, "head", "ExpBadge", make_sphere("EBadge", 0.024, (1.0, 1.0, 0.5), u=8, v=6), m["gold"], (0.0, 0.042 + hr * 1.54, hr * 1.08))
        attach_part(col, arm, "head", "HairBack", make_sphere("HairB", hr * 0.88, (0.98, 0.70, 0.86)), m["hair"], (0.0, 0.042 + hr * 0.82, -hr * 0.38))

    elif hg == "miner_helm":
        # Riveted dark-iron miner helmet with glowing warm brass forehead lamp
        attach_part(col, arm, "head", "MH_Dome", make_sphere("MHD", hr * 1.14, (1.05, 0.86, 1.08)), m["iron_dark"], (0.0, 0.042 + hr * 1.46, -hr * 0.04))
        attach_part(col, arm, "head", "MH_Rim", make_cyl_y("MHR", hr * 1.24, hr * 1.18, 0.042, 18), m["bronze"], (0.0, 0.042 + hr * 1.32, -hr * 0.02))
        attach_part(col, arm, "head", "MH_LampHousing", make_cyl_y("MHLH", 0.046, 0.042, 0.056, 12), m["gold"], (0.0, 0.042 + hr * 1.56, hr * 1.12), local_rot=(math.pi * 0.5, 0.0, 0.0))
        attach_part(col, arm, "head", "MH_LampGlow", make_sphere("MHLG", 0.036, (1.0, 1.0, 0.78), u=10, v=8), m["lamp_glow"], (0.0, 0.042 + hr * 1.56, hr * 1.24))
        attach_part(col, arm, "head", "HairBack", make_sphere("HairB", hr * 0.86, (0.98, 0.68, 0.84)), m["hair"], (0.0, 0.042 + hr * 0.82, -hr * 0.38))

    # ── Back / Chest Gear (radial clearance keeps tunic sleeves & chest vibrant) ──
    if outfit.get("quiver"):
        attach_part(col, arm, "chest", "QuiverTube", make_cyl_y("QuivT", 0.052, 0.044, 0.28 * hs, 12), m["leather"], (0.082 * sw, 0.02 * hs, -0.155 * sw), local_rot=(math.radians(8.0), 0.0, math.radians(-26.0)))
        for ai in range(3):
            ox = (ai - 1) * 0.018
            attach_part(col, arm, "chest", f"QArrow_{ai}", make_cyl_y(f"QA_{ai}", 0.008, 0.008, 0.11, 6), m["wood"], (0.115 * sw + ox, 0.16 * hs, -0.162 * sw), local_rot=(math.radians(8.0), 0.0, math.radians(-26.0)))
            attach_part(col, arm, "chest", f"QFletch_{ai}", make_sphere(f"QF_{ai}", 0.018, (0.6, 1.3, 0.6), u=6, v=5), m["feather"], (0.125 * sw + ox, 0.205 * hs, -0.165 * sw))
        attach_part(col, arm, "spine", "BowStrap", make_box("BStrap", (0.024, 0.25 * hs, 0.020)), m["leather"], (0.0, 0.095 * hs, 0.130 * sw), local_rot=(0.0, 0.0, math.radians(34.0)), bevel=0.003)

    if outfit.get("suspenders"):
        for sgn, nm in ((-1.0, "L"), (1.0, "R")):
            attach_part(col, arm, "spine", f"SuspF_{nm}", make_box(f"SF_{nm}", (0.026, 0.24 * hs, 0.022)), m["leather_tan"], (sgn * 0.068 * sw, 0.10 * hs, 0.128 * sw), bevel=0.004)
            attach_part(col, arm, "spine", f"SuspBtn_{nm}", make_sphere(f"SBtn_{nm}", 0.011, u=6, v=5), m["bronze"], (sgn * 0.068 * sw, 0.006 * hs, 0.142 * sw))
            attach_part(col, arm, "spine", f"SuspB_{nm}", make_box(f"SB_{nm}", (0.026, 0.24 * hs, 0.022)), m["leather_tan"], (sgn * 0.068 * sw, 0.10 * hs, -0.128 * sw), bevel=0.004)
        # Farmer woven burlap seed pouch tied at the left hip
        if m.get("burlap"):
            attach_part(col, arm, "pelvis", "SeedPouch", make_sphere("SeedP", 0.046 * hs, (0.88, 1.18, 0.80)), m["burlap"], (-0.136 * sw, 0.042 * hs, 0.04))
            attach_part(col, arm, "pelvis", "SeedCord", make_cyl_y("SeedC", 0.028 * hs, 0.028 * hs, 0.014, 10), m["leather"], (-0.136 * sw, 0.088 * hs, 0.04))

    if outfit.get("backpack"):
        attach_part(col, arm, "spine", "PackBody", make_box("PackB", (0.20 * sw, 0.21 * hs, 0.11)), m["leather_tan"], (0.0, 0.10 * hs, -0.185 * sw), bevel=0.016)
        attach_part(col, arm, "spine", "PackFlap", make_box("PackF", (0.205 * sw, 0.08 * hs, 0.12)), m["leather"], (0.0, 0.175 * hs, -0.188 * sw), bevel=0.012)
        for sgn, nm in ((-1.0, "L"), (1.0, "R")):
            attach_part(col, arm, "spine", f"PackClasp_{nm}", make_box(f"PClasp_{nm}", (0.022, 0.032, 0.016)), m["bronze"], (sgn * 0.056 * sw, 0.138 * hs, -0.246 * sw), bevel=0.003)
        attach_part(col, arm, "chest", "MapRoll", make_cyl_y("MapR", 0.032, 0.032, 0.22 * sw, 10), m["trim"], (0.0, 0.12 * hs, -0.195 * sw), local_rot=(0.0, 0.0, math.pi * 0.5))
        attach_part(col, arm, "spine", "PackLamp", make_sphere("PLamp", 0.028, u=8, v=6), m["lamp_glow"], (-0.105 * sw, 0.06 * hs, -0.225 * sw))

    if outfit.get("miner_harness"):
        for sgn, nm in ((-1.0, "L"), (1.0, "R")):
            attach_part(col, arm, "spine", f"MHarF_{nm}", make_box(f"MF_{nm}", (0.030, 0.24 * hs, 0.024)), m["boot"], (sgn * 0.072 * sw, 0.10 * hs, 0.130 * sw), local_rot=(0.0, 0.0, sgn * math.radians(-10.0)), bevel=0.004)
            attach_part(col, arm, "spine", f"MHarRing_{nm}", make_sphere(f"MR_{nm}", 0.014, (1.0, 1.0, 0.55), u=8, v=6), m["bronze"], (sgn * 0.068 * sw, 0.030 * hs, 0.146 * sw))
            attach_part(col, arm, "chest", f"MHarB_{nm}", make_box(f"MB_{nm}", (0.030, 0.18 * hs, 0.024)), m["boot"], (sgn * 0.068 * sw, 0.05 * hs, -0.130 * sw), bevel=0.004)
        attach_part(col, arm, "pelvis", "MinerFlap", make_box("MFlap", (0.14 * sw, 0.13 * hs, 0.024)), m["boot"], (0.0, 0.018 * hs, 0.136 * sw), bevel=0.006)
        attach_part(col, arm, "pelvis", "MinerFlapStud", make_sphere("MFStud", 0.012, u=6, v=5), m["bronze"], (0.0, 0.056 * hs, 0.150 * sw))

    # ── Held Role-Specific Tools ──
    tool = outfit.get("tool", "none")
    if tool == "bow":
        # Recurved composite bow held in hand_L with bold limbs & golden horn tips + drawn arrow in hand_R
        attach_part(col, arm, "hand_L", "BowGrip", make_cyl_y("BGrip", 0.021, 0.021, 0.13, 8), m["leather"], (0.0, 0.025, 0.02))
        attach_part(col, arm, "hand_L", "BowLimbU", make_cyl_y("BLimbU", 0.022, 0.015, 0.25, 8), m["wood"], (0.0, 0.175, -0.02), local_rot=(math.radians(-22.0), 0.0, 0.0))
        attach_part(col, arm, "hand_L", "BowLimbD", make_cyl_y("BLimbD", 0.022, 0.015, 0.25, 8), m["wood"], (0.0, -0.125, -0.02), local_rot=(math.radians(22.0), 0.0, 0.0))
        attach_part(col, arm, "hand_L", "BowTipU", make_sphere("BTipU", 0.022, (0.9, 1.3, 0.9), u=8, v=6), m["gold"], (0.0, 0.285, -0.068))
        attach_part(col, arm, "hand_L", "BowTipD", make_sphere("BTipD", 0.022, (0.9, 1.3, 0.9), u=8, v=6), m["gold"], (0.0, -0.235, -0.068))
        attach_part(col, arm, "hand_L", "BowString", make_cyl_y("BStr", 0.005, 0.005, 0.52, 6), m["trim"], (0.0, 0.025, -0.08))
        attach_part(col, arm, "hand_R", "ArrowShaft", make_cyl_y("ArrS", 0.008, 0.008, 0.36, 6), m["wood"], (0.0, 0.02, 0.12), local_rot=(math.pi * 0.5, 0.0, 0.0))
        attach_part(col, arm, "hand_R", "ArrowTip", make_cyl_y("ArrT", 0.016, 0.002, 0.055, 6), m["steel"], (0.0, 0.02, 0.30), local_rot=(math.pi * 0.5, 0.0, 0.0))
        attach_part(col, arm, "hand_R", "ArrowFletch", make_sphere("ArrF", 0.018, (0.6, 1.4, 0.6), u=6, v=5), m["feather"], (0.0, 0.02, -0.05))

    elif tool == "scythe":
        attach_part(col, arm, "hand_R", "Snath", make_cyl_y("Snath", 0.017, 0.015, 0.54, 8), m["timber_dark"], (0.0, 0.02, 0.19), local_rot=(math.pi * 0.5, 0.0, 0.0))
        attach_part(col, arm, "hand_R", "ScythePeg", make_cyl_y("SPeg", 0.014, 0.014, 0.12, 8), m["leather"], (0.04, 0.02, 0.08), local_rot=(0.0, 0.0, math.pi * 0.5))
        attach_part(col, arm, "hand_R", "ScytheBladeA", make_box("SBA", (0.20, 0.014, 0.062)), m["steel"], (-0.09, 0.02, 0.45), local_rot=(0.0, math.radians(-16.0), 0.0), bevel=0.003)
        attach_part(col, arm, "hand_R", "ScytheBladeB", make_box("SBB", (0.16, 0.012, 0.040)), m["steel"], (-0.23, 0.02, 0.41), local_rot=(0.0, math.radians(-38.0), 0.0), bevel=0.002)

    elif tool == "geo_hammer":
        attach_part(col, arm, "hand_R", "GeoShaft", make_cyl_y("GH", 0.016, 0.014, 0.34, 8), m["timber_dark"], (0.0, 0.03, 0.13), local_rot=(math.pi * 0.5, 0.0, 0.0))
        attach_part(col, arm, "hand_R", "GeoHead", make_box("GHead", (0.15, 0.038, 0.042)), m["steel"], (0.0, 0.03, 0.29), bevel=0.004)
        attach_part(col, arm, "hand_R", "GeoPick", make_cyl_y("GPick", 0.018, 0.003, 0.10, 6), m["steel"], (0.11, 0.03, 0.29), local_rot=(0.0, 0.0, -math.pi * 0.5))

    elif tool == "pickaxe":
        attach_part(col, arm, "hand_R", "PickH", make_cyl_y("PickH", 0.020, 0.017, 0.54, 8), m["timber_dark"], (0.0, 0.03, 0.20), local_rot=(math.pi * 0.5, 0.0, 0.0))
        attach_part(col, arm, "hand_R", "PickCollar", make_box("PickC", (0.056, 0.048, 0.054)), m["iron_dark"], (0.0, 0.03, 0.42), bevel=0.005)
        for sgn in (-1.0, 1.0):
            attach_part(col, arm, "hand_R", f"PickArm_{sgn}", make_cyl_y(f"PA_{sgn}", 0.026, 0.005, 0.18, 8), m["steel"], (sgn * 0.10, 0.03, 0.40), local_rot=(0.0, sgn * math.radians(18.0), -sgn * math.pi * 0.5))
