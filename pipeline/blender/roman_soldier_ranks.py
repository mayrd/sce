"""
Studio Asset Pipeline v4 — 5-Tier Roman Soldier 3D Gear & Regalia Builder

Builds unmistakably escalating 3D armor, helmets, crests, capes, greaves, shields,
and weapons across all 5 ranks (soldierTier 1..5) for both Roman Swordsman and
Roman Archer while preserving generous player-color coverage (`m_tunic`/`m_plume`)
and keeping crest heights safely below the canvas top border (zero clipping).

Swordsman tiers:
  T1 Recruit   — Humble levy: plain dark-iron skullcap (no crest), plain wood buckler, short iron gladius
  T2 Private   — Studded leather vest, bronze Montefortino helm w/ knob, bronze-rimmed wood scutum
  T3 Sergeant  — Steel Lorica Segmentata w/ bronze rims, crested Galea helm, painted scutum, bronze greaves
  T4 Captain   — Gilded Centurion cuirass & pauldrons, wide TRANSVERSE player-color crest, flowing cape, gilded scutum
  T5 General   — Full gleaming gold muscle cuirass & lion pauldrons, laurel-crowned gold helm w/ grand plume,
                 gold-hemmed flowing cape, radiant golden eagle scutum & gilded spatha

Archer tiers:
  T1 Recruit   — Simple cloth/leather hood, plain tunic, plain ash bow & small quiver
  T2 Private   — Russet hood w/ bronze brow, studded leather jerkin & bracers, bronze-tipped recurve bow
  T3 Sergeant  — Silvered steel scale vest, conical Sagittarius helm w/ short tuft, reinforced warbow
  T4 Captain   — Gilded scale cuirass & gold pauldrons, gilded crested helm w/ player plume, flowing cape, gilded warbow
  T5 General   — Full gilded muscle cuirass & golden pauldrons, laurel-crowned gold helm w/ grand plume,
                 gold-hemmed flowing cape, radiant golden-horned greatbow & gilded quiver
"""

from __future__ import annotations

import math
from typing import Any, Callable, Dict


def apply_roman_soldier_rank_gear(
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
    make_scutum: Callable,
    make_blade: Callable,
) -> None:
    tier = max(1, min(5, int(outfit.get("soldierTier", 1))))
    cls = str(outfit.get("soldierClass", "swordsman"))

    m_tunic = m["tunic"]
    m_plume = m["plume"]
    m_trim = m["trim"]
    m_skin = m["skin"]
    m_hair = m["hair"]
    m_leather = m["leather"]
    m_leather_tan = m["leather_tan"]
    m_boot = m["boot"]
    m_sole = m["sole"]
    m_trouser = m["trouser"]
    m_steel = m["steel"]
    m_iron = m["iron_dark"]
    m_bronze = m["bronze"]
    m_gold = m["gold"]
    m_wood = m["wood"]
    m_feather = m["feather"]

    m_scale_steel = m.get("scale_steel", m_steel)
    m_scale_bronze = m.get("scale_bronze", m_bronze)
    m_timber_dark = m.get("timber_dark", m_wood)

    # ── 1. Base Tunic Skirt, Pleats, Waist Belt & Inner Torso (radial shrink avoids z-fighting) ──
    has_cuirass = (cls == "swordsman" and tier >= 2) or (cls == "archer" and tier >= 2)
    t_shrink = 0.015 if has_cuirass else 0.0
    _attach = attach_part

    _attach(col, arm, "pelvis", "TunicSkirt", make_cyl_y("Skirt", 0.146 * sw, 0.118 * sw, 0.195 * hs, 16), m_tunic, (0.0, 0.010 * hs, 0.0))
    for pi in range(6):
        ang = (pi / 6.0) * math.pi * 2.0 + 0.15
        pr = 0.138 * sw
        _attach(col, arm, "pelvis", f"SkPleat_{pi}", make_box(f"SP_{pi}", (0.022, 0.165 * hs, 0.018)), m_tunic, (math.sin(ang) * pr, 0.006 * hs, math.cos(ang) * pr), local_rot=(0.0, ang, 0.0), bevel=0.005)
    hem_mat = m_gold if tier >= 4 else (m_trim if tier >= 2 else m_leather)
    _attach(col, arm, "pelvis", "SkirtTrim", make_cyl_y("SkirtTrim", 0.150 * sw, 0.148 * sw, 0.024 * hs, 16), hem_mat, (0.0, -0.072 * hs, 0.0))
    _attach(col, arm, "pelvis", "SkirtHem", make_cyl_y("SkirtHem", 0.152 * sw, 0.150 * sw, 0.016 * hs, 16), m_leather if tier < 5 else m_gold, (0.0, -0.088 * hs, 0.0))

    belt_r = (0.138 if has_cuirass else 0.130) * sw
    belt_mat = m_leather_tan if tier == 1 else m_leather
    _attach(col, arm, "pelvis", "Belt", make_cyl_y("Belt", belt_r, belt_r, 0.048 * hs, 16), belt_mat, (0.0, 0.095 * hs, 0.0))
    buckle_mat = m_iron if tier == 1 else (m_bronze if tier == 2 else m_gold)
    _attach(col, arm, "pelvis", "Buckle", make_box("Buckle", (0.056, 0.042, 0.026)), buckle_mat, (0.0, 0.095 * hs, belt_r + 0.008), bevel=0.005)
    if tier >= 3:
        for bx in (-0.06, -0.03, 0.03, 0.06):
            _attach(col, arm, "pelvis", f"CingStud_{bx}", make_sphere(f"CS_{bx}", 0.012, u=8, v=6), m_gold, (bx * sw, 0.095 * hs, belt_r * 0.94 + 0.008))

    _attach(col, arm, "spine", "TorsoLower", make_cyl_y("TorsoL", (0.118 - t_shrink) * sw, (0.136 - t_shrink) * sw, 0.155 * hs, 16), m_tunic, (0.0, 0.072 * hs, 0.0))
    _attach(col, arm, "chest", "TorsoUpper", make_sphere("TorsoU", (0.136 - t_shrink) * sw, (1.06, 0.88, 0.82)), m_tunic, (0.0, 0.055 * hs, 0.0))
    if tier == 1:
        _attach(col, arm, "chest", "NeckCollar", make_cyl_y("NCollar", 0.088 * sw, 0.078 * sw, 0.034 * hs, 14), m_trim, (0.0, 0.098 * hs, 0.010))

    # ── 2. Tiered Body Armor, Pauldrons, Pteruges & Flowing Officer/General Cape ──
    if tier == 2:
        # Studded leather jerkin/vest (swordsman & archer) with bronze clasp bars
        for bi, (bone, by_off, r_lo, r_hi) in enumerate((
            ("spine", 0.048, 0.130, 0.136),
            ("spine", 0.100, 0.137, 0.143),
            ("chest", 0.045, 0.144, 0.149),
        )):
            _attach(col, arm, bone, f"VestBand_{bi}", make_cyl_y(f"VB_{bi}", r_lo * sw, r_hi * sw, 0.058 * hs, 16), m_leather, (0.0, by_off * hs, 0.0))
            _attach(col, arm, bone, f"VClasp_{bi}", make_box(f"VCl_{bi}", (0.044, 0.016, 0.018)), m_bronze, (0.0, by_off * hs, (r_hi + 0.004) * sw), bevel=0.003)
        for bx in (-0.06, 0.0, 0.06):
            _attach(col, arm, "spine", f"VStud_{bx}", make_sphere(f"VS_{bx}", 0.012, u=8, v=6), m_bronze, (bx * sw, 0.095 * hs, 0.146 * sw))
        _attach(col, arm, "pelvis", "PterFront", make_box("PterF", (0.11 * sw, 0.095 * hs, 0.020)), m_leather, (0.0, 0.024 * hs, 0.132 * sw), bevel=0.004)
        if cls == "swordsman":
            for nm in ("L", "R"):
                _attach(col, arm, f"shoulder_{nm}", f"Pauld_{nm}", make_sphere(f"P_{nm}", 0.068 * sw, (1.0, 1.05, 0.92)), m_leather, (0.0, 0.032, 0.0))

    elif tier == 3:
        # Steel Lorica Segmentata (swordsman) or authentic steel Lorica Squamata scale mail (archer)
        plate_mat = m_steel if cls == "swordsman" else m_scale_steel
        rim_mat = m_bronze
        for bi, (bone, by_off, r_lo, r_hi) in enumerate((
            ("spine", 0.045, 0.132, 0.138),
            ("spine", 0.100, 0.139, 0.146),
            ("chest", 0.048, 0.147, 0.152),
        )):
            _attach(col, arm, bone, f"LorBand_{bi}", make_cyl_y(f"LB_{bi}", r_lo * sw, r_hi * sw, 0.062 * hs, 16), plate_mat, (0.0, by_off * hs, 0.0))
            _attach(col, arm, bone, f"LorRim_{bi}", make_cyl_y(f"LR_{bi}", (r_lo + 0.004) * sw, (r_lo + 0.004) * sw, 0.010 * hs, 16), rim_mat, (0.0, (by_off - 0.026) * hs, 0.0))
        if cls == "swordsman":
            # Brass chest closure hooks along front of Lorica Segmentata
            for sgn in (-1.0, 1.0):
                for hy in (0.048, 0.100):
                    _attach(col, arm, "spine", f"LHook_{sgn}_{hy}", make_sphere(f"LH_{sgn}_{hy}", 0.011, u=6, v=5), m_gold, (sgn * 0.032 * sw, hy * hs, 0.148 * sw))
            for nm in ("L", "R"):
                _attach(col, arm, f"shoulder_{nm}", f"Pauld_{nm}", make_sphere(f"P_{nm}", 0.078 * sw, (1.02, 1.15, 0.96)), m_steel, (0.0, 0.036, 0.0))
                _attach(col, arm, f"shoulder_{nm}", f"PTrim_{nm}", make_sphere(f"PT_{nm}", 0.056 * sw, (1.04, 0.55, 1.00)), m_bronze, (0.0, 0.058, 0.010))
            for i in range(6):
                ang = (i / 6.0) * math.pi * 2.0 + 0.25
                px, pz = math.sin(ang) * 0.139 * sw, math.cos(ang) * 0.139 * sw
                _attach(col, arm, "pelvis", f"Pter_{i}", make_box(f"PM_{i}", (0.036, 0.105 * hs, 0.018)), m_leather, (px, 0.020 * hs, pz), local_rot=(0.0, ang, 0.0), bevel=0.004)
                _attach(col, arm, "pelvis", f"PterTip_{i}", make_sphere(f"PTip_{i}", 0.013, u=6, v=5), m_gold, (px, -0.028 * hs, pz))
        else:
            # Small brass border studs framing scale-mail archer vest
            for row_i, ry in enumerate((0.035, 0.088)):
                for a_i in range(8):
                    ang = (a_i / 8.0) * math.pi * 2.0 + row_i * 0.35
                    _attach(col, arm, "spine", f"Sc_{row_i}_{a_i}", make_sphere(f"Sc_{row_i}_{a_i}", 0.016, (1.0, 0.85, 0.55), u=7, v=5), m_bronze, (math.sin(ang) * 0.146 * sw, ry * hs, math.cos(ang) * 0.146 * sw))

    elif tier >= 4:
        # Gilded bronze Centurion (T4 swordsman), gilded scale mail (T4 archer), or full Imperial General gold muscle cuirass (T5)!
        armor_mat = m_gold if tier == 5 else (m_bronze if cls == "swordsman" else m_scale_bronze)
        trim_mat = m_gold
        for bi, (bone, by_off, r_lo, r_hi) in enumerate((
            ("spine", 0.044, 0.135, 0.142),
            ("spine", 0.100, 0.143, 0.150),
            ("chest", 0.050, 0.150, 0.156),
        )):
            _attach(col, arm, bone, f"GCuir_{bi}", make_cyl_y(f"GC_{bi}", r_lo * sw, r_hi * sw, 0.066 * hs, 16), armor_mat, (0.0, by_off * hs, 0.0))
            _attach(col, arm, bone, f"GRim_{bi}", make_cyl_y(f"GR_{bi}", (r_lo + 0.006) * sw, (r_lo + 0.006) * sw, 0.012 * hs, 16), trim_mat, (0.0, (by_off - 0.028) * hs, 0.0))
        # Sculpted pectorals & medallion crest on chest
        for sgn, nm in ((-1.0, "L"), (1.0, "R")):
            _attach(col, arm, "chest", f"Pec_{nm}", make_sphere(f"Pec_{nm}", 0.060 * sw, (1.08, 0.72, 0.65), u=10, v=8), armor_mat, (sgn * 0.055 * sw, 0.060 * hs, 0.125 * sw))
            # Pauldrons (lion-styled oversized gilded pauldrons on T5!)
            p_r = (0.094 if tier == 5 else 0.082) * sw
            _attach(col, arm, f"shoulder_{nm}", f"GPauld_{nm}", make_sphere(f"GP_{nm}", p_r, (1.04, 1.15, 0.98)), m_gold, (0.0, 0.036, 0.0))
            _attach(col, arm, f"shoulder_{nm}", f"GPauldRim_{nm}", make_sphere(f"GPR_{nm}", p_r * 0.76, (1.08, 0.50, 1.06)), m_bronze if tier == 4 else m_gold, (0.0, 0.060, 0.010))
            if tier == 5:
                # Sculpted lion-head boss relief on each golden pauldron
                _attach(col, arm, f"shoulder_{nm}", f"Lion_{nm}", make_sphere(f"Lion_{nm}", 0.044 * sw, (0.85, 0.85, 0.72), u=10, v=8), m_gold, (sgn * 0.046 * sw, 0.042, 0.046))
        _attach(col, arm, "chest", "SunMed", make_sphere("SunMed", 0.028, (1.0, 1.0, 0.55), u=10, v=8), m_gold, (0.0, 0.072 * hs, 0.160 * sw))

        # Hanging ornate pteruges strips around waist
        for i in range(8):
            ang = (i / 8.0) * math.pi * 2.0 + 0.2
            px, pz = math.sin(ang) * 0.144 * sw, math.cos(ang) * 0.144 * sw
            _attach(col, arm, "pelvis", f"Pter_{i}", make_box(f"PM_{i}", (0.038, 0.118 * hs, 0.020)), m_leather if tier == 4 else m_bronze, (px, 0.020 * hs, pz), local_rot=(0.0, ang, 0.0), bevel=0.004)
            _attach(col, arm, "pelvis", f"PterTip_{i}", make_sphere(f"PTip_{i}", 0.014, u=6, v=5), m_gold, (px, -0.036 * hs, pz))

        # Flowing player-colored Officer/General Cape with 3 sculpted vertical cloth folds (gold-hemmed on T5!)
        cape_w = (0.31 if tier == 5 else 0.27) * sw
        cape_h = (0.40 if tier == 5 else 0.36) * hs
        _attach(col, arm, "chest", "CapeBack", make_box("CapeB", (cape_w, cape_h, 0.032)), m_plume, (0.0, -0.085 * hs, -0.158 * sw), local_rot=(math.radians(15.0), 0.0, 0.0), bevel=0.009)
        for fi, fx in enumerate((-0.078, 0.0, 0.078)):
            _attach(col, arm, "chest", f"CapeFoldRib_{fi}", make_box(f"CFR_{fi}", (0.032, cape_h * 0.90, 0.022)), m_plume, (fx * sw, -0.090 * hs, -0.174 * sw), local_rot=(math.radians(15.0), 0.0, 0.0), bevel=0.007)
        _attach(col, arm, "chest", "CapeFold", make_sphere("CapeF", 0.098 * sw, (1.62, 0.54, 0.78)), m_plume, (0.0, 0.092 * hs, -0.096 * sw))
        for sgn in (-1.0, 1.0):
            _attach(col, arm, "chest", f"CapeBrooch_{sgn}", make_sphere(f"CB_{sgn}", 0.028, (1.0, 1.0, 0.58)), m_gold, (sgn * 0.086 * sw, 0.092 * hs, 0.098 * sw))
        if tier == 5:
            _attach(col, arm, "chest", "CapeGoldHem", make_box("CapeGH", (cape_w + 0.012, 0.036, 0.036)), m_gold, (0.0, -0.085 * hs - cape_h * 0.45, -0.158 * sw - cape_h * 0.12), local_rot=(math.radians(15.0), 0.0, 0.0), bevel=0.005)
            for sgn in (-1.0, 1.0):
                _attach(col, arm, "chest", f"CapeGoldEdge_{sgn}", make_box(f"CGE_{sgn}", (0.022, cape_h, 0.036)), m_gold, (sgn * (cape_w * 0.50), -0.085 * hs, -0.158 * sw), local_rot=(math.radians(15.0), 0.0, 0.0), bevel=0.003)

    # ── 3. Escalating Headgear & Player-Color Plumes (strictly capped z <= 1.20!) ──
    if cls == "swordsman":
        if tier == 1:
            # Simple dark-iron skullcap helmet (NO crest, NO plume)
            _attach(col, arm, "head", "HelmDome", make_sphere("HelmM", hr * 1.12, (1.05, 0.86, 1.08)), m_iron, (0.0, 0.042 + hr * 1.44, -hr * 0.04))
            _attach(col, arm, "head", "HelmRim", make_cyl_y("HelmR", hr * 1.18, hr * 1.14, 0.036, 18), m_iron, (0.0, 0.042 + hr * 1.30, -hr * 0.02))
            for sgn in (-1.0, 1.0):
                _attach(col, arm, "head", f"Cheek_{sgn}", make_box(f"Chk_{sgn}", (0.024, hr * 0.50, hr * 0.42)), m_iron, (sgn * hr * 0.96, 0.042 + hr * 0.68, hr * 0.14), bevel=0.004)
        elif tier == 2:
            # Bronze Montefortino helmet with cheek guards & tiny brass finial knob (no crest)
            _attach(col, arm, "head", "HelmDome", make_sphere("HelmM", hr * 1.14, (1.06, 0.89, 1.09)), m_bronze, (0.0, 0.042 + hr * 1.46, -hr * 0.05))
            _attach(col, arm, "head", "HelmRim", make_cyl_y("HelmR", hr * 1.20, hr * 1.15, 0.040, 18), m_bronze, (0.0, 0.042 + hr * 1.32, -hr * 0.02))
            _attach(col, arm, "head", "NeckGuard", make_box("NGuard", (hr * 1.66, 0.026, hr * 0.56)), m_bronze, (0.0, 0.042 + hr * 1.06, -hr * 1.04), local_rot=(math.radians(-30.0), 0.0, 0.0), bevel=0.004)
            _attach(col, arm, "head", "HelmKnob", make_sphere("HKnob", 0.034, (1.0, 1.15, 1.0), u=10, v=8), m_gold, (0.0, 0.042 + hr * 2.24, -hr * 0.04))
            for sgn in (-1.0, 1.0):
                _attach(col, arm, "head", f"Cheek_{sgn}", make_box(f"Chk_{sgn}", (0.026, hr * 0.58, hr * 0.48)), m_bronze, (sgn * hr * 0.97, 0.042 + hr * 0.64, hr * 0.16), bevel=0.005)
        elif tier == 3:
            # Classic Steel/Bronze Galea helmet with neat fore-and-aft player-colored plume + sculpted comb ridge
            _attach(col, arm, "head", "HelmDome", make_sphere("HelmM", hr * 1.14, (1.06, 0.90, 1.10)), m_steel, (0.0, 0.042 + hr * 1.48, -hr * 0.06))
            _attach(col, arm, "head", "HelmRim", make_cyl_y("HelmR", hr * 1.21, hr * 1.16, 0.040, 18), m_bronze, (0.0, 0.042 + hr * 1.33, -hr * 0.02))
            _attach(col, arm, "head", "NeckGuard", make_box("NGuard", (hr * 1.72, 0.028, hr * 0.62)), m_steel, (0.0, 0.042 + hr * 1.06, -hr * 1.08), local_rot=(math.radians(-32.0), 0.0, 0.0), bevel=0.005)
            _attach(col, arm, "head", "BrowPlate", make_box("BPlate", (hr * 1.38, 0.032, 0.048)), m_gold, (0.0, 0.042 + hr * 1.34, hr * 1.04), bevel=0.004)
            for sgn in (-1.0, 1.0):
                _attach(col, arm, "head", f"Cheek_{sgn}", make_box(f"Chk_{sgn}", (0.026, hr * 0.62, hr * 0.52)), m_steel, (sgn * hr * 0.97, 0.042 + hr * 0.62, hr * 0.16), bevel=0.005)
            _attach(col, arm, "head", "CrestStem", make_box("CrestS", (0.030, 0.115, 0.066)), m_gold, (0.0, 0.042 + hr * 2.22, -hr * 0.04), bevel=0.004)
            _attach(col, arm, "head", "CrestRidge", make_box("CrestR", (0.042, 0.022, 0.16)), m_bronze, (0.0, 0.042 + hr * 2.24, -hr * 0.08), bevel=0.004)
            _attach(col, arm, "head", "CrestPlume", make_sphere("PlumeM", 0.088, (0.40, 0.88, 1.80)), m_plume, (0.0, 0.042 + hr * 2.48, -hr * 0.10))
        elif tier == 4:
            # Gilded Centurion helm with unmistakable WIDE TRANSVERSE crest plume + sculpted comb ribs!
            _attach(col, arm, "head", "HelmDome", make_sphere("HelmM", hr * 1.16, (1.06, 0.90, 1.10)), m_gold, (0.0, 0.042 + hr * 1.48, -hr * 0.06))
            _attach(col, arm, "head", "HelmRim", make_cyl_y("HelmR", hr * 1.24, hr * 1.18, 0.044, 18), m_gold, (0.0, 0.042 + hr * 1.33, -hr * 0.02))
            _attach(col, arm, "head", "NeckGuard", make_box("NGuard", (hr * 1.76, 0.030, hr * 0.64)), m_gold, (0.0, 0.042 + hr * 1.06, -hr * 1.10), local_rot=(math.radians(-32.0), 0.0, 0.0), bevel=0.005)
            _attach(col, arm, "head", "BrowPlate", make_box("BPlate", (hr * 1.44, 0.038, 0.052)), m_gold, (0.0, 0.042 + hr * 1.34, hr * 1.06), bevel=0.005)
            for sgn in (-1.0, 1.0):
                _attach(col, arm, "head", f"Cheek_{sgn}", make_box(f"Chk_{sgn}", (0.028, hr * 0.64, hr * 0.54)), m_gold, (sgn * hr * 0.98, 0.042 + hr * 0.62, hr * 0.16), bevel=0.005)
            _attach(col, arm, "head", "CrestStem", make_box("CrestS", (0.145, 0.110, 0.036)), m_gold, (0.0, 0.042 + hr * 2.18, -hr * 0.02), bevel=0.005)
            # Iconic left-to-right transverse Centurion fan!
            _attach(col, arm, "head", "TransCrest", make_sphere("TPlume", 0.105, (2.05, 0.92, 0.56)), m_plume, (0.0, 0.042 + hr * 2.52, -hr * 0.04))
            for ri in (-1, 0, 1):
                _attach(col, arm, "head", f"TRib_{ri}", make_box(f"TR_{ri}", (0.022, 0.125, 0.088)), m_plume, (ri * 0.072, 0.042 + hr * 2.52, -hr * 0.04), local_rot=(0.0, 0.0, ri * math.radians(-16.0)), bevel=0.005)
            _attach(col, arm, "head", "TransBand", make_box("TBand", (0.28, 0.030, 0.044)), m_gold, (0.0, 0.042 + hr * 2.16, -hr * 0.02), bevel=0.004)
        else:
            # Tier 5 Roman General: Golden laurel-crowned Imperial helm + towering grand sweeping plume
            _attach(col, arm, "head", "HelmDome", make_sphere("HelmM", hr * 1.18, (1.07, 0.91, 1.12)), m_gold, (0.0, 0.042 + hr * 1.48, -hr * 0.06))
            _attach(col, arm, "head", "HelmRim", make_cyl_y("HelmR", hr * 1.26, hr * 1.20, 0.046, 20), m_gold, (0.0, 0.042 + hr * 1.33, -hr * 0.02))
            _attach(col, arm, "head", "NeckGuard", make_box("NGuard", (hr * 1.80, 0.030, hr * 0.66)), m_gold, (0.0, 0.042 + hr * 1.06, -hr * 1.12), local_rot=(math.radians(-32.0), 0.0, 0.0), bevel=0.005)
            _attach(col, arm, "head", "BrowPlate", make_box("BPlate", (hr * 1.50, 0.042, 0.056)), m_gold, (0.0, 0.042 + hr * 1.36, hr * 1.08), bevel=0.005)
            # Sculpted golden laurel wreath ring around helmet brow
            for li in range(8):
                ang = (li / 8.0) * math.pi * 1.4 - math.pi * 0.7
                lx, lz = math.sin(ang) * hr * 1.24, math.cos(ang) * hr * 1.18
                _attach(col, arm, "head", f"Laurel_{li}", make_sphere(f"Lr_{li}", 0.026, (0.7, 1.35, 0.65), u=7, v=5), m_gold, (lx, 0.042 + hr * 1.50, lz), local_rot=(0.0, ang, math.radians(24.0)))
            for sgn in (-1.0, 1.0):
                _attach(col, arm, "head", f"Cheek_{sgn}", make_box(f"Chk_{sgn}", (0.028, hr * 0.64, hr * 0.56)), m_gold, (sgn * hr * 0.99, 0.042 + hr * 0.62, hr * 0.16), bevel=0.005)
            _attach(col, arm, "head", "CrestStem", make_box("CrestS", (0.040, 0.120, 0.095)), m_gold, (0.0, 0.042 + hr * 2.18, -hr * 0.04), bevel=0.005)
            _attach(col, arm, "head", "CrestRidge", make_box("CrestR", (0.052, 0.026, 0.19)), m_gold, (0.0, 0.042 + hr * 2.22, -hr * 0.08), bevel=0.005)
            _attach(col, arm, "head", "CrestPlumeMain", make_sphere("PlumeG1", 0.105, (0.50, 0.96, 2.05)), m_plume, (0.0, 0.042 + hr * 2.52, -hr * 0.14))
            _attach(col, arm, "head", "CrestPlumeTail", make_sphere("PlumeG2", 0.072, (0.46, 1.35, 0.80)), m_plume, (0.0, 0.042 + hr * 1.88, -hr * 1.48), local_rot=(math.radians(-22.0), 0.0, 0.0))
    else:
        # ── Archer headgear progression ──
        if tier == 1:
            _attach(col, arm, "head", "HoodDome", make_sphere("HoodM", hr * 1.14, (1.05, 0.88, 1.12)), m_leather_tan, (0.0, 0.042 + hr * 1.46, -hr * 0.12))
            _attach(col, arm, "head", "HoodBand", make_cyl_y("HoodB", hr * 1.15, hr * 1.11, 0.042, 16), m_leather, (0.0, 0.042 + hr * 1.28, -hr * 0.02))
            _attach(col, arm, "head", "HairBack", make_sphere("HairB", hr * 0.86, (0.98, 0.70, 0.84)), m_hair, (0.0, 0.042 + hr * 0.82, -hr * 0.40))
        elif tier == 2:
            _attach(col, arm, "head", "HoodDome", make_sphere("HoodM", hr * 1.15, (1.06, 0.90, 1.14)), m_leather_tan, (0.0, 0.042 + hr * 1.48, -hr * 0.14))
            _attach(col, arm, "head", "HoodBand", make_cyl_y("HoodB", hr * 1.16, hr * 1.12, 0.046, 16), m_leather, (0.0, 0.042 + hr * 1.30, -hr * 0.02))
            _attach(col, arm, "head", "HoodBrow", make_box("HoodBr", (hr * 1.32, 0.028, 0.044)), m_bronze, (0.0, 0.042 + hr * 1.32, hr * 1.02), bevel=0.004)
            _attach(col, arm, "head", "HoodStud", make_sphere("HoodS", 0.022, u=8, v=6), m_gold, (0.0, 0.042 + hr * 1.34, hr * 1.14))
            for sgn in (-1.0, 1.0):
                _attach(col, arm, "head", f"ArchCheek_{sgn}", make_box(f"AChk_{sgn}", (0.024, hr * 0.44, hr * 0.34)), m_bronze, (sgn * hr * 0.98, 0.042 + hr * 0.80, hr * 0.12), bevel=0.004)
            _attach(col, arm, "head", "HairBack", make_sphere("HairB", hr * 0.86, (0.98, 0.70, 0.84)), m_hair, (0.0, 0.042 + hr * 0.82, -hr * 0.40))
        elif tier == 3:
            # Conical steel-and-bronze Sagittarius helmet with short neat plume tuft
            _attach(col, arm, "head", "SagDome", make_cyl_y("SagD", hr * 1.18, hr * 0.42, hr * 1.35, 18), m_steel, (0.0, 0.042 + hr * 1.72, -hr * 0.04))
            _attach(col, arm, "head", "SagRim", make_cyl_y("SagR", hr * 1.24, hr * 1.18, 0.042, 18), m_bronze, (0.0, 0.042 + hr * 1.32, -hr * 0.02))
            _attach(col, arm, "head", "SagTuft", make_sphere("SagT", 0.068, (0.68, 1.25, 0.90)), m_feather, (0.0, 0.042 + hr * 2.46, -hr * 0.14))
            for sgn in (-1.0, 1.0):
                _attach(col, arm, "head", f"ArchCheek_{sgn}", make_box(f"AChk_{sgn}", (0.024, hr * 0.50, hr * 0.40)), m_bronze, (sgn * hr * 0.97, 0.042 + hr * 0.72, hr * 0.14), bevel=0.004)
        else:
            # Praetorian (T4) & Imperial Master Archer (T5) gilded crested helmets
            _attach(col, arm, "head", "HelmDome", make_sphere("HelmM", hr * 1.16, (1.06, 0.90, 1.10)), m_gold, (0.0, 0.042 + hr * 1.48, -hr * 0.06))
            _attach(col, arm, "head", "HelmRim", make_cyl_y("HelmR", hr * 1.24, hr * 1.18, 0.044, 18), m_gold, (0.0, 0.042 + hr * 1.33, -hr * 0.02))
            _attach(col, arm, "head", "BrowPlate", make_box("BPlate", (hr * 1.44, 0.036, 0.050)), m_gold, (0.0, 0.042 + hr * 1.34, hr * 1.06), bevel=0.004)
            for sgn in (-1.0, 1.0):
                _attach(col, arm, "head", f"Cheek_{sgn}", make_box(f"Chk_{sgn}", (0.026, hr * 0.58, hr * 0.48)), m_gold, (sgn * hr * 0.98, 0.042 + hr * 0.66, hr * 0.16), bevel=0.004)
            if tier == 5:
                for li in range(8):
                    ang = (li / 8.0) * math.pi * 1.4 - math.pi * 0.7
                    lx, lz = math.sin(ang) * hr * 1.24, math.cos(ang) * hr * 1.18
                    _attach(col, arm, "head", f"Laurel_{li}", make_sphere(f"Lr_{li}", 0.025, (0.7, 1.35, 0.65), u=7, v=5), m_gold, (lx, 0.042 + hr * 1.50, lz), local_rot=(0.0, ang, math.radians(24.0)))
            _attach(col, arm, "head", "CrestStem", make_box("CrestS", (0.034, 0.115, 0.075)), m_gold, (0.0, 0.042 + hr * 2.20, -hr * 0.04), bevel=0.004)
            _attach(col, arm, "head", "CrestRidge", make_box("CrestR", (0.046, 0.024, 0.17)), m_bronze if tier == 4 else m_gold, (0.0, 0.042 + hr * 2.22, -hr * 0.08), bevel=0.004)
            p_sc = 1.10 if tier == 5 else 0.94
            _attach(col, arm, "head", "CrestPlume", make_sphere("PlumeM", 0.092 * p_sc, (0.44, 0.92, 1.90)), m_plume, (0.0, 0.042 + hr * 2.50, -hr * 0.12))

    # ── 4. Limbs, Bracers, Caligae Lacing & Tiered Greaves/Boots ──
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        _attach(col, arm, f"upper_arm_{side}", f"ShCap_{side}", make_sphere(f"ShCap_{side}", 0.058 * sw), m_tunic, (0.0, 0.01, 0.0))
        _attach(col, arm, f"upper_arm_{side}", f"UArm_{side}", make_cyl_y(f"UArm_{side}", 0.054 * sw, 0.045 * sw, 0.155 * hs, 12), m_tunic, (0.0, 0.078 * hs, 0.0))
        _attach(col, arm, f"upper_arm_{side}", f"SlvCuff_{side}", make_cyl_y(f"SCuff_{side}", 0.050 * sw, 0.048 * sw, 0.026 * hs, 12), m_gold if tier >= 4 else m_trim, (0.0, 0.138 * hs, 0.0))
        _attach(col, arm, f"forearm_{side}", f"FArm_{side}", make_cyl_y(f"FArm_{side}", 0.044 * sw, 0.036 * sw, 0.135 * hs, 12), m_skin, (0.0, 0.068 * hs, 0.0))
        if tier >= 2:
            bmat = m_gold if tier >= 4 else (m_bronze if tier == 3 else m_leather)
            _attach(col, arm, f"forearm_{side}", f"Bracer_{side}", make_cyl_y(f"Brc_{side}", 0.046 * sw, 0.041 * sw, 0.068 * hs, 12), bmat, (0.0, 0.088 * hs, 0.0))
        _attach(col, arm, f"hand_{side}", f"Hand_{side}", make_sphere(f"Hand_{side}", 0.042, (0.95, 1.08, 0.92)), m_skin, (0.0, 0.022, 0.0))

        _attach(col, arm, f"thigh_{side}", f"Thigh_{side}", make_cyl_y(f"Thigh_{side}", 0.062, 0.051, 0.175 * hs, 12), m_trouser, (0.0, 0.085 * hs, 0.0))
        shin_mat = m_gold if tier >= 4 else (m_bronze if tier == 3 else m_boot)
        cuff_mat = m_gold if tier >= 3 else m_leather
        lace_mat = m_gold if tier >= 3 else m_leather_tan
        _attach(col, arm, f"shin_{side}", f"Shin_{side}", make_cyl_y(f"Shin_{side}", 0.052, 0.046, 0.142 * hs, 12), shin_mat, (0.0, 0.072 * hs, 0.0))
        _attach(col, arm, f"shin_{side}", f"LaceLo_{side}", make_cyl_y(f"LaceL_{side}", 0.055, 0.053, 0.012 * hs, 12), lace_mat, (0.0, 0.062 * hs, 0.0))
        _attach(col, arm, f"shin_{side}", f"LaceHi_{side}", make_cyl_y(f"LaceH_{side}", 0.055, 0.054, 0.012 * hs, 12), lace_mat, (0.0, 0.098 * hs, 0.0))
        _attach(col, arm, f"shin_{side}", f"Cuff_{side}", make_cyl_y(f"Cuff_{side}", 0.060, 0.056, 0.036 * hs, 12), cuff_mat, (0.0, 0.030 * hs, 0.0))
        _attach(col, arm, f"foot_{side}", f"Boot_{side}", make_box(f"Boot_{side}", (0.090, 0.152, 0.062)), m_boot if tier < 5 else m_bronze, (0.0, 0.048, -0.002), bevel=0.014)
        _attach(col, arm, f"foot_{side}", f"Sole_{side}", make_box(f"Sole_{side}", (0.094, 0.158, 0.020)), m_sole, (0.0, 0.048, -0.036), bevel=0.004)

    # ── 5. Weapons, Shields & Quivers ──
    if cls == "swordsman":
        hilt_m = m_leather if tier < 4 else m_bronze
        trim_m = m_iron if tier == 1 else (m_bronze if tier == 2 else m_gold)
        blade_m = m_gold if tier == 5 else m_steel
        blade_len = 0.31 if tier == 1 else (0.36 if tier <= 3 else (0.40 if tier == 4 else 0.44))
        _attach(col, arm, "hand_R", "Hilt", make_cyl_y("Hilt", 0.019, 0.019, 0.12, 8), hilt_m, (0.0, 0.03, 0.02), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach(col, arm, "hand_R", "Pommel", make_sphere("Pommel", 0.030 if tier < 5 else 0.036), trim_m, (0.0, 0.03, -0.05))
        _attach(col, arm, "hand_R", "Guard", make_box("Guard", (0.096 if tier == 1 else 0.118, 0.042, 0.032)), trim_m, (0.0, 0.03, 0.08), bevel=0.005)
        _attach(col, arm, "hand_R", "Blade", make_blade("Blade", 0.050, 0.038, 0.018, blade_len), blade_m, (0.0, 0.03, 0.095))
        _attach(col, arm, "pelvis", "Scabbard", make_box("Scab", (0.034, 0.24, 0.048)), m_leather, (-0.145 * sw, -0.02, -0.04), local_rot=(math.radians(24.0), 0.0, 0.0), bevel=0.005)
        _attach(col, arm, "pelvis", "ScabTip", make_sphere("ScabT", 0.022, u=8, v=6), trim_m, (-0.145 * sw, -0.13, -0.09))

        if tier == 1:
            # Humble wooden plank buckler shield with oak battens & iron rim brackets
            _attach(col, arm, "forearm_L", "WoodShield", make_box("WSh", (0.036, 0.34, 0.26)), m_wood, (0.052, 0.06, 0.04), local_rot=(0.0, math.radians(16.0), 0.0), bevel=0.006)
            for dx in (-0.065, 0.065):
                _attach(col, arm, "forearm_L", f"WBatten_{dx}", make_box(f"WBat_{dx}", (0.040, 0.32, 0.018)), m_timber_dark, (0.054, 0.06, 0.04 + dx), local_rot=(0.0, math.radians(16.0), 0.0), bevel=0.003)
            for dy in (-0.16, 0.16):
                _attach(col, arm, "forearm_L", f"WBracket_{dy}", make_box(f"WBr_{dy}", (0.042, 0.022, 0.265)), m_iron, (0.054, 0.06 + dy, 0.04), local_rot=(0.0, math.radians(16.0), 0.0), bevel=0.003)
            _attach(col, arm, "forearm_L", "WoodBoss", make_sphere("WBoss", 0.044, (0.55, 1.0, 1.0)), m_iron, (0.075, 0.06, 0.04))
        else:
            rim_m = m_bronze if tier == 2 else m_gold
            face_m = m_wood if tier == 2 else m_plume
            boss_m = m_bronze if tier == 2 else m_gold
            sh_h = 0.39 if tier == 2 else (0.42 if tier <= 4 else 0.45)
            sh_w = 0.29 if tier == 2 else (0.31 if tier <= 4 else 0.33)
            _attach(col, arm, "forearm_L", "ScutumRim", make_scutum("ScutR", sh_h, sh_w, 0.026, 0.056), rim_m, (0.042, 0.06, 0.04), local_rot=(0.0, math.radians(16.0), 0.0))
            _attach(col, arm, "forearm_L", "ScutumFace", make_scutum("ScutF", sh_h - 0.05, sh_w - 0.05, 0.030, 0.058), face_m, (0.046, 0.06, 0.04), local_rot=(0.0, math.radians(16.0), 0.0))
            _attach(col, arm, "forearm_L", "ScutumBoss", make_sphere("ScutB", 0.054 if tier < 5 else 0.062, (0.58, 1.0, 1.0)), boss_m, (0.132, 0.06, 0.04))
            if tier == 2:
                # 4 bronze corner rivets on wood scutum
                for dy in (-0.15, 0.15):
                    for dz in (-0.105, 0.105):
                        _attach(col, arm, "forearm_L", f"ScRiv_{dy}_{dz}", make_sphere(f"SR_{dy}_{dz}", 0.013, u=6, v=5), m_bronze, (0.104, 0.06 + dy, 0.04 + dz))
            if tier >= 3:
                for dy in (-0.11, 0.11):
                    _attach(col, arm, "forearm_L", f"ScutWing_{dy}", make_box(f"SW_{dy}", (0.020, 0.038, 0.105 if tier >= 4 else 0.095)), m_gold, (0.118, 0.06 + dy, 0.04), local_rot=(0.0, math.radians(16.0), 0.0), bevel=0.003)
                # 4 diagonal golden lightning-bolt bars radiating from the central boss
                for sy in (-1.0, 1.0):
                    for sz in (-1.0, 1.0):
                        _attach(col, arm, "forearm_L", f"SBolt_{sy}_{sz}", make_box(f"SB_{sy}_{sz}", (0.016, 0.105, 0.018)), m_gold, (0.120, 0.06 + sy * 0.072, 0.04 + sz * 0.056), local_rot=(sy * sz * math.radians(38.0), math.radians(16.0), 0.0), bevel=0.002)
                for dy in (-sh_h * 0.44, sh_h * 0.44):
                    for dz in (-sh_w * 0.36, sh_w * 0.36):
                        _attach(col, arm, "forearm_L", f"ScGRiv_{dy}_{dz}", make_sphere(f"SGR_{dy}_{dz}", 0.011, u=6, v=5), m_gold, (0.108, 0.06 + dy, 0.04 + dz))
            if tier == 5:
                # Radiant golden eagle wings flanking the General's scutum boss
                for sgn in (-1.0, 1.0):
                    _attach(col, arm, "forearm_L", f"EagleWing_{sgn}", make_box(f"EW_{sgn}", (0.024, 0.062, 0.14)), m_gold, (0.120, 0.06 + sgn * 0.08, 0.04), local_rot=(sgn * math.radians(24.0), math.radians(16.0), 0.0), bevel=0.004)
    else:
        # Quiver + escalating composite/gilded bow
        quiv_m = m_gold if tier >= 5 else (m_bronze if tier >= 4 else m_leather)
        _attach(col, arm, "chest", "QuiverTube", make_cyl_y("QuivT", 0.052, 0.044, 0.28 * hs, 12), quiv_m, (0.082 * sw, 0.02 * hs, -0.175 * sw if tier >= 4 else -0.155 * sw), local_rot=(math.radians(8.0), 0.0, math.radians(-26.0)))
        for ai in range(3):
            ox = (ai - 1) * 0.018
            _attach(col, arm, "chest", f"QArrow_{ai}", make_cyl_y(f"QA_{ai}", 0.008, 0.008, 0.11, 6), m_wood, (0.115 * sw + ox, 0.16 * hs, -0.182 * sw if tier >= 4 else -0.162 * sw), local_rot=(math.radians(8.0), 0.0, math.radians(-26.0)))
            _attach(col, arm, "chest", f"QFletch_{ai}", make_sphere(f"QF_{ai}", 0.018, (0.6, 1.3, 0.6), u=6, v=5), m_feather, (0.125 * sw + ox, 0.205 * hs, -0.185 * sw if tier >= 4 else -0.165 * sw))
        _attach(col, arm, "spine", "BowStrap", make_box("BStrap", (0.024, 0.25 * hs, 0.020)), m_leather, (0.0, 0.095 * hs, 0.130 * sw), local_rot=(0.0, 0.0, math.radians(34.0)), bevel=0.003)

        limb_m = m_gold if tier >= 5 else (m_bronze if tier == 4 else m_wood)
        tip_m = m_wood if tier == 1 else (m_bronze if tier == 2 else m_gold)
        b_len = 0.23 if tier == 1 else (0.25 if tier <= 3 else 0.28)
        _attach(col, arm, "hand_L", "BowGrip", make_cyl_y("BGrip", 0.021, 0.021, 0.13, 8), m_leather, (0.0, 0.025, 0.02))
        _attach(col, arm, "hand_L", "BowLimbU", make_cyl_y("BLimbU", 0.022, 0.015, b_len, 8), limb_m, (0.0, 0.175, -0.02), local_rot=(math.radians(-22.0), 0.0, 0.0))
        _attach(col, arm, "hand_L", "BowLimbD", make_cyl_y("BLimbD", 0.022, 0.015, b_len, 8), limb_m, (0.0, -0.125, -0.02), local_rot=(math.radians(22.0), 0.0, 0.0))
        _attach(col, arm, "hand_L", "BowTipU", make_sphere("BTipU", 0.022 if tier < 4 else 0.028, (0.9, 1.3, 0.9), u=8, v=6), tip_m, (0.0, 0.285 if tier <= 3 else 0.305, -0.068))
        _attach(col, arm, "hand_L", "BowTipD", make_sphere("BTipD", 0.022 if tier < 4 else 0.028, (0.9, 1.3, 0.9), u=8, v=6), tip_m, (0.0, -0.235 if tier <= 3 else -0.255, -0.068))
        _attach(col, arm, "hand_L", "BowString", make_cyl_y("BStr", 0.005, 0.005, 0.52, 6), m_trim, (0.0, 0.025, -0.08))
        _attach(col, arm, "hand_R", "ArrowShaft", make_cyl_y("ArrS", 0.008, 0.008, 0.36, 6), m_wood, (0.0, 0.02, 0.12), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach(col, arm, "hand_R", "ArrowTip", make_cyl_y("ArrT", 0.016, 0.002, 0.055, 6), m_gold if tier >= 4 else m_steel, (0.0, 0.02, 0.30), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach(col, arm, "hand_R", "ArrowFletch", make_sphere("ArrF", 0.018, (0.6, 1.4, 0.6), u=6, v=5), m_feather, (0.0, 0.02, -0.05))
