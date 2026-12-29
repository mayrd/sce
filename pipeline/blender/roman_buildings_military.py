"""
Studio Asset Pipeline v4 — Roman Military Buildings & Town Decorations

Builds: barracks, fortress (distinct square towers vs castle round turrets),
decor_small (Marble Bust), decor_medium (Roman Obelisk), decor_grand (Triumphal Arch),
and 3-stage masonry construction meshes (`build_1`, `build_2`, `build_3`) for monuments.
"""

from __future__ import annotations

import math
from typing import Any, Dict, Tuple

import bmesh
import bpy

from building_primitives import (
    add_arched_door,
    add_banner_pole,
    add_box,
    add_crenel_ring,
    add_cyl,
    add_hip_roof,
    add_organic_yard,
    add_planks_stack,
    add_sphere,
    add_stone_blocks,
    add_stone_quoins,
    add_timber_frame,
    add_window,
    link_obj,
    make_door_socket,
    set_mat,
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


def _add_frustum_4(
    col,
    name: str,
    w_bot: float,
    d_bot: float,
    w_top: float,
    d_top: float,
    z_bot: float,
    z_top: float,
    loc_xy: Tuple[float, float],
    mat,
    bevel: float = 0.008,
):
    """Build a crisp 4-sided tapered prism (obelisk shaft, pedestal taper, bust plinth)."""
    cx, cy = loc_xy
    bm = bmesh.new()
    hb_x, hb_y = w_bot * 0.5, d_bot * 0.5
    ht_x, ht_y = w_top * 0.5, d_top * 0.5
    v0 = bm.verts.new((cx - hb_x, cy - hb_y, z_bot))
    v1 = bm.verts.new((cx + hb_x, cy - hb_y, z_bot))
    v2 = bm.verts.new((cx + hb_x, cy + hb_y, z_bot))
    v3 = bm.verts.new((cx - hb_x, cy + hb_y, z_bot))
    v4 = bm.verts.new((cx - ht_x, cy - ht_y, z_top))
    v5 = bm.verts.new((cx + ht_x, cy - ht_y, z_top))
    v6 = bm.verts.new((cx + ht_x, cy + ht_y, z_top))
    v7 = bm.verts.new((cx - ht_x, cy + ht_y, z_top))
    bm.faces.new((v3, v2, v1, v0))
    bm.faces.new((v4, v5, v6, v7))
    bm.faces.new((v0, v1, v5, v4))
    bm.faces.new((v1, v2, v6, v5))
    bm.faces.new((v2, v3, v7, v6))
    bm.faces.new((v3, v0, v4, v7))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    set_mat(obj, mat)
    if bevel > 0.0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel
        mod.segments = 2
    return obj


def _add_pyramid_4(
    col,
    name: str,
    w_base: float,
    d_base: float,
    z_bot: float,
    z_tip: float,
    loc_xy: Tuple[float, float],
    mat,
):
    """Build a crisp 4-sided pyramidion finial."""
    cx, cy = loc_xy
    bm = bmesh.new()
    hx, hy = w_base * 0.5, d_base * 0.5
    v0 = bm.verts.new((cx - hx, cy - hy, z_bot))
    v1 = bm.verts.new((cx + hx, cy - hy, z_bot))
    v2 = bm.verts.new((cx + hx, cy + hy, z_bot))
    v3 = bm.verts.new((cx - hx, cy + hy, z_bot))
    vt = bm.verts.new((cx, cy, z_tip))
    bm.faces.new((v3, v2, v1, v0))
    bm.faces.new((v0, v1, vt))
    bm.faces.new((v1, v2, vt))
    bm.faces.new((v2, v3, vt))
    bm.faces.new((v3, v0, vt))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    set_mat(obj, mat)
    return obj


def _add_laurel_tuft(col, prefix: str, loc: Tuple[float, float, float], m: Dict[str, Any], scale: float = 1.0, flowers: bool = False) -> None:
    x, y, z = loc
    add_sphere(col, f"{prefix}_L0", 0.068 * scale, (x, y, z + 0.05 * scale), m["fol_dark"], scale=(1.15, 1.0, 0.85), u=9, v=6)
    add_sphere(col, f"{prefix}_L1", 0.055 * scale, (x + 0.03 * scale, y - 0.02 * scale, z + 0.08 * scale), m["fol"], scale=(1.0, 0.95, 0.82), u=8, v=6)
    if flowers:
        add_sphere(col, f"{prefix}_F0", 0.024 * scale, (x - 0.03 * scale, y - 0.04 * scale, z + 0.095 * scale), m["fl_red"], u=7, v=5)
        add_sphere(col, f"{prefix}_F1", 0.022 * scale, (x + 0.04 * scale, y - 0.03 * scale, z + 0.11 * scale), m["fl_yel"], u=7, v=5)


def _add_gold_bar_stack(col, prefix: str, loc: Tuple[float, float, float], mat_gold) -> None:
    x, y, z = loc
    for dx in (-0.036, 0.036):
        add_box(col, f"{prefix}_B_{dx:.2f}", (0.062, 0.032, 0.022), (x + dx, y, z + 0.011), mat_gold, bevel=0.003)
    add_box(col, f"{prefix}_Top", (0.062, 0.032, 0.022), (x, y, z + 0.033), mat_gold, bevel=0.003)


def _add_arch_voussoirs(
    col,
    prefix: str,
    center_y: float,
    spring_z: float,
    r_inner: float,
    r_outer: float,
    depth_y: float,
    m_main,
    m_trim,
    n_seg: int = 9,
    max_seg: int | None = None,
) -> None:
    """Build true semi-circular radial Roman arch voussoirs leaving an open pass-through void."""
    limit = n_seg if max_seg is None else max_seg
    d_ang = math.pi / n_seg
    for i in range(limit):
        a0 = i * d_ang
        a1 = (i + 1) * d_ang
        am = (a0 + a1) * 0.5
        is_keystone = (i == n_seg // 2)
        ro = r_outer + (0.032 if is_keystone else 0.0)
        dy = depth_y + (0.045 if is_keystone else 0.0)
        r_mid = (r_inner + ro) * 0.5
        rad_h = ro - r_inner
        arc_w = 2.0 * r_mid * math.sin(d_ang * 0.5) * 1.06
        vx = math.cos(am) * r_mid
        vz = spring_z + math.sin(am) * r_mid
        mat_use = m_trim if (is_keystone or i % 2 == 1) else m_main
        add_box(
            col,
            f"{prefix}_V{i}",
            (rad_h, dy, arc_w),
            (vx, center_y, vz),
            mat_use,
            rot=(0.0, -am, 0.0),
            bevel=0.005,
            grain_along_longest=False,
        )


def _add_scaffold_corner_poles(
    col,
    prefix: str,
    hx: float,
    hy: float,
    h: float,
    m_timber,
    m_planks,
    deck_z: float | None = None,
) -> None:
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_cyl(col, f"{prefix}_P_{sx}_{sy}", 0.020, 0.018, h, (sx * hx, sy * hy, h * 0.5), m_timber, verts=7)
    if deck_z is not None:
        add_box(col, f"{prefix}_DeckS", (hx * 2.08, 0.11, 0.024), (0.0, -hy, deck_z), m_planks, bevel=0.003)
        add_box(col, f"{prefix}_DeckE", (0.11, hy * 2.08, 0.024), (hx, 0.0, deck_z), m_planks, bevel=0.003)
        for sx in (-0.05, 0.05):
            add_box(col, f"{prefix}_LR_{sx}", (0.020, 0.020, h * 0.86), (hx * 0.45 + sx, -hy - 0.08, h * 0.36), m_timber, rot=(math.radians(-16.0), 0.0, 0.0), bevel=0.002)
        for r in range(5):
            add_box(col, f"{prefix}_Rung_{r}", (0.12, 0.018, 0.018), (hx * 0.45, -hy - 0.14 + r * 0.032, 0.08 + r * (h * 0.13)), m_planks, bevel=0.002)


def build_decor_small(col, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    """Roman Small Monument: Sculpted Patrician Marble Bust on carved travertine pedestal."""
    m_trav = m.get("travertine", m["stone"])
    m_marb = m.get("marble_carved", m["marble"])
    m_gilt = m.get("bronze_gilt", m["gold"])

    add_organic_yard(col, 0.78, 0.74, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=41)
    # Two-tier molded plinth
    add_box(col, "PlinthLo", (0.48, 0.48, 0.07), (0.0, 0.0, 0.045), m["stone"], bevel=0.012, grain_along_longest=False)
    add_box(col, "PlinthHi", (0.38, 0.38, 0.07), (0.0, 0.0, 0.115), m_trav, bevel=0.010, grain_along_longest=False)
    # Square carved pedestal with cornice & SW bronze inscription tablet
    add_box(col, "Pedestal", (0.28, 0.28, 0.36), (0.0, 0.0, 0.33), m_trav, bevel=0.010, grain_along_longest=False)
    for sx in (-0.135, 0.135):
        for sy in (-0.135, 0.135):
            add_box(col, f"PedRib_{sx:.2f}_{sy:.2f}", (0.032, 0.032, 0.34), (sx, sy, 0.33), m_marb, bevel=0.004)
    add_box(col, "PlaqueSW", (0.17, 0.022, 0.15), (0.0, -0.145, 0.34), m_gilt, bevel=0.003)
    add_box(col, "PlaqueSE", (0.022, 0.17, 0.15), (0.145, 0.0, 0.34), m_gilt, bevel=0.003)
    add_box(col, "CapTrim", (0.34, 0.34, 0.055), (0.0, 0.0, 0.535), m_marb, bevel=0.009, grain_along_longest=False)
    add_cyl(col, "BustSocle", 0.095, 0.068, 0.065, (0.0, 0.0, 0.595), m_trav, verts=12)

    # Sculpted marble patrician bust turned slightly SE/SW toward camera (yaw ~ +38°)
    yaw = math.radians(38.0)
    ca, sa = math.cos(yaw), math.sin(yaw)
    def _rot_pt(lx: float, ly: float, lz: float) -> Tuple[float, float, float]:
        return (lx * ca - ly * sa, lx * sa + ly * ca, lz)

    # Broad draped toga chest & shoulders
    add_sphere(col, "BustChest", 0.145, _rot_pt(0.0, 0.0, 0.72), m_marb, scale=(1.18, 0.72, 0.88), u=14, v=10, rot=(0.0, 0.0, yaw))
    add_box(col, "TogaFold", (0.28, 0.09, 0.075), _rot_pt(0.0, -0.055, 0.72), m_trav, rot=(0.15, 0.42, yaw), bevel=0.014)
    add_sphere(col, "TogaClasp", 0.032, _rot_pt(-0.08, -0.095, 0.76), m_gilt, u=9, v=7)
    # Neck & head
    add_cyl(col, "BustNeck", 0.052, 0.048, 0.095, _rot_pt(0.0, 0.0, 0.84), m_marb, verts=12)
    add_sphere(col, "BustHead", 0.098, _rot_pt(0.0, -0.008, 0.945), m_marb, scale=(0.86, 0.98, 1.12), u=14, v=10, rot=(0.0, 0.0, yaw))
    # Classical nose & brow ridge facing front (-ly)
    add_box(col, "BustNose", (0.024, 0.038, 0.052), _rot_pt(0.0, -0.096, 0.938), m_marb, rot=(-0.22, 0.0, yaw), bevel=0.005)
    add_box(col, "BustBrow", (0.095, 0.032, 0.022), _rot_pt(0.0, -0.078, 0.972), m_trav, rot=(0.0, 0.0, yaw), bevel=0.004)
    add_sphere(col, "BustHair", 0.096, _rot_pt(0.0, 0.016, 0.985), m_trav, scale=(0.94, 1.00, 0.76), u=12, v=8, rot=(0.0, 0.0, yaw))
    # Gilded laurel wreath crown
    add_cyl(col, "LaurelCrown", 0.092, 0.092, 0.032, _rot_pt(0.0, 0.002, 0.992), m_gilt, verts=16, rot=(math.radians(-14.0), 0.0, yaw))

    # Grounded corner laurel accents with tiny terracotta blossoms
    _add_laurel_tuft(col, "BushW", (-0.25, -0.18, 0.025), m, scale=0.95, flowers=True)
    _add_laurel_tuft(col, "BushE", (0.24, 0.16, 0.025), m, scale=0.88, flowers=False)
    sockets["roofRidgeZ"] = 1.08


def build_decor_medium(col, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    """Roman Medium Monument: Tapered Travertine & Marble Obelisk with gilded pyramidion."""
    m_trav = m.get("travertine", m["stone"])
    m_marb = m.get("marble_carved", m["marble"])
    m_gilt = m.get("bronze_gilt", m["gold"])

    add_organic_yard(col, 0.92, 0.88, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=42)
    # Two-stepped Roman podium with 4 bronze corner studs
    add_box(col, "StepLo", (0.64, 0.64, 0.075), (0.0, 0.0, 0.048), m["stone"], bevel=0.012, grain_along_longest=False)
    add_box(col, "StepHi", (0.48, 0.48, 0.085), (0.0, 0.0, 0.125), m_trav, bevel=0.010, grain_along_longest=False)
    for sx in (-0.27, 0.27):
        for sy in (-0.27, 0.27):
            add_cyl(col, f"CornerStud_{sx:.2f}_{sy:.2f}", 0.030, 0.024, 0.065, (sx, sy, 0.11), m_gilt, verts=8)

    # Molded inscribed pedestal block
    add_box(col, "BaseBlock", (0.34, 0.34, 0.26), (0.0, 0.0, 0.295), m_trav, bevel=0.010, grain_along_longest=False)
    add_box(col, "ReliefSW", (0.22, 0.024, 0.15), (0.0, -0.174, 0.295), m["brick"], bevel=0.004)
    add_box(col, "ReliefSWGold", (0.16, 0.026, 0.095), (0.0, -0.180, 0.295), m_gilt, bevel=0.003)
    add_box(col, "ReliefSE", (0.024, 0.22, 0.15), (0.174, 0.0, 0.295), m["brick"], bevel=0.004)
    add_box(col, "ReliefSEGold", (0.026, 0.16, 0.095), (0.180, 0.0, 0.295), m_gilt, bevel=0.003)
    add_box(col, "PedCap", (0.39, 0.39, 0.055), (0.0, 0.0, 0.45), m_marb, bevel=0.008, grain_along_longest=False)

    # Tall tapered 4-sided obelisk shaft + bronze collar band + carved vertical bars
    _add_frustum_4(col, "ObeliskShaft", 0.245, 0.245, 0.135, 0.135, 0.475, 1.32, (0.0, 0.0), m_trav, bevel=0.008)
    _add_frustum_4(col, "ObeliskBandLo", 0.256, 0.256, 0.244, 0.244, 0.56, 0.62, (0.0, 0.0), m_gilt, bevel=0.004)
    _add_frustum_4(col, "ObeliskBandHi", 0.162, 0.162, 0.150, 0.150, 1.18, 1.24, (0.0, 0.0), m_gilt, bevel=0.004)
    for k, z_bar in enumerate((0.72, 0.85, 0.98, 1.09)):
        t_frac = (z_bar - 0.475) / (1.32 - 0.475)
        half_w = 0.5 * (0.245 + (0.135 - 0.245) * t_frac)
        add_box(col, f"GlyphSW_{k}", (0.068 - 0.015 * t_frac, 0.014, 0.058), (0.0, -half_w - 0.003, z_bar), m_gilt, bevel=0.002)
        add_box(col, f"GlyphSE_{k}", (0.014, 0.068 - 0.015 * t_frac, 0.058), (half_w + 0.003, 0.0, z_bar), m_gilt, bevel=0.002)

    # Gleaming gilded pyramidion & solar orb finial
    _add_pyramid_4(col, "Pyramidion", 0.145, 0.145, 1.32, 1.50, (0.0, 0.0), m["gold"])
    add_sphere(col, "SolarOrb", 0.042, (0.0, 0.0, 1.535), m["gold"], u=11, v=8)

    _add_laurel_tuft(col, "ObTuftL", (-0.28, -0.22, 0.025), m, scale=0.85, flowers=True)
    _add_laurel_tuft(col, "ObTuftR", (0.28, 0.22, 0.025), m, scale=0.82, flowers=False)
    sockets["roofRidgeZ"] = 1.58


def build_decor_grand(col, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    """Roman Grand Monument: Monumental Triumphal Arch with true open voussoir vault & gilded Aquila."""
    m_trav = m.get("travertine", m["stone"])
    m_marb = m.get("marble_carved", m["marble"])
    m_gilt = m.get("bronze_gilt", m["gold"])

    add_organic_yard(col, 1.18, 1.06, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=43)
    # Podium with broad SW front steps
    add_box(col, "Plaza", (1.02, 0.78, 0.08), (0.0, 0.02, 0.045), m["stone"], bevel=0.014, grain_along_longest=False)
    add_box(col, "FrontStep", (0.76, 0.16, 0.045), (0.0, -0.40, 0.028), m_trav, bevel=0.008, grain_along_longest=False)

    # Paired monumental travertine piers with molded plinths & engaged front columns (open archway between ±0.19)
    pier_y = 0.04
    for sx in (-0.34, 0.34):
        add_box(col, f"PierBase_{sx:.2f}", (0.34, 0.44, 0.11), (sx, pier_y, 0.135), m["stone"], bevel=0.010, grain_along_longest=False)
        add_box(col, f"Pier_{sx:.2f}", (0.30, 0.38, 0.56), (sx, pier_y, 0.46), m_trav, bevel=0.012, grain_along_longest=False)
        add_box(col, f"PierPanel_{sx:.2f}", (0.14, 0.024, 0.32), (sx, pier_y - 0.195, 0.46), m["brick"], bevel=0.004)
        add_box(col, f"PierPanelG_{sx:.2f}", (0.09, 0.026, 0.24), (sx, pier_y - 0.201, 0.46), m_gilt, bevel=0.003)
        # Fluted engaged marble columns flanking SW facade
        add_roman_column(col, f"ArchCol_{sx:.2f}", (sx, pier_y - 0.22, 0.09), 0.62, 0.050, m_trav, m_marb)
        add_box(col, f"Impost_{sx:.2f}", (0.33, 0.42, 0.055), (sx, pier_y, 0.72), m_marb, bevel=0.007, grain_along_longest=False)

    # True open radial-voussoir semi-circular Roman arch + thin marble spandrels
    _add_arch_voussoirs(col, "Arch", pier_y, 0.71, 0.19, 0.30, 0.40, m_marb, m_trav, n_seg=9)
    for sx in (-0.30, 0.30):
        add_box(col, f"Spandrel_{sx:.2f}", (0.28, 0.36, 0.18), (sx, pier_y, 0.90), m_trav, bevel=0.008, grain_along_longest=False)

    # Entablature, terracotta-red frieze, dentil cornice & stepped attic with SPQR bronze plaque
    add_box(col, "EntabLo", (1.02, 0.48, 0.07), (0.0, pier_y, 1.015), m_marb, bevel=0.008, grain_along_longest=False)
    add_box(col, "Frieze", (0.98, 0.45, 0.075), (0.0, pier_y, 1.085), m["brick"], bevel=0.006, grain_along_longest=False)
    add_box(col, "Cornice", (1.08, 0.54, 0.065), (0.0, pier_y, 1.155), m_marb, bevel=0.008, grain_along_longest=False)
    add_box(col, "Attic", (0.86, 0.38, 0.15), (0.0, pier_y, 1.255), m_trav, bevel=0.010, grain_along_longest=False)
    add_box(col, "SPQRPlaque", (0.48, 0.028, 0.095), (0.0, pier_y - 0.195, 1.255), m_gilt, bevel=0.004)
    add_box(col, "AtticCap", (0.92, 0.42, 0.045), (0.0, pier_y, 1.345), m_marb, bevel=0.007, grain_along_longest=False)

    # Gilded imperial Aquila eagle crowning the arch + corner bronze finials
    add_box(col, "EaglePlinth", (0.22, 0.18, 0.045), (0.0, pier_y, 1.385), m_trav, bevel=0.005)
    add_sphere(col, "EagleBody", 0.062, (0.0, pier_y, 1.465), m["gold"], scale=(0.95, 0.78, 1.28), u=10, v=7)
    add_sphere(col, "EagleHead", 0.032, (0.0, pier_y - 0.02, 1.545), m["gold"], u=8, v=6)
    for sx in (-1, 1):
        add_box(col, f"EagleWingIn_{sx}", (0.14, 0.042, 0.085), (sx * 0.105, pier_y + 0.01, 1.495), m["gold"], rot=(0.0, sx * math.radians(-22.0), 0.0), bevel=0.006)
        add_box(col, f"EagleWingOut_{sx}", (0.12, 0.034, 0.058), (sx * 0.20, pier_y + 0.02, 1.535), m_gilt, rot=(0.0, sx * math.radians(-38.0), 0.0), bevel=0.005)
        add_cyl(col, f"CornerUrn_{sx}", 0.032, 0.048, 0.085, (sx * 0.37, pier_y, 1.405), m_gilt, verts=10)
        add_sphere(col, f"UrnTop_{sx}", 0.030, (sx * 0.37, pier_y, 1.455), m["gold"], u=8, v=6)

    # Flanked terracotta laurel urns beside the front steps
    for sx in (-0.42, 0.42):
        add_cyl(col, f"StepUrn_{sx:.2f}", 0.052, 0.072, 0.10, (sx, -0.34, 0.115), m["roof"], verts=10)
        _add_laurel_tuft(col, f"StepBush_{sx:.2f}", (sx, -0.34, 0.155), m, scale=0.72, flowers=True)
    sockets["roofRidgeZ"] = 1.58


def build_decor_construction_stage(col, arch: str, stage: str, m: Dict[str, Any]) -> None:
    """Bespoke 3-stage masonry construction meshes (`build_1`, `build_2`, `build_3`) for Roman monuments."""
    m_trav = m.get("travertine", m["stone"])
    m_marb = m.get("marble_carved", m["marble"])

    if arch == "decor_small":
        add_organic_yard(col, 0.78, 0.74, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=41)
        hx, hy = 0.28, 0.28
        for sx in (-1, 1):
            for sy in (-1, 1):
                add_cyl(col, f"Stake_{sx}_{sy}", 0.020, 0.018, 0.24, (sx * (hx + 0.04), sy * (hy + 0.04), 0.12), m["timber"], verts=7)
        add_box(col, "PlinthLo", (0.48, 0.48, 0.07), (0.0, 0.0, 0.045), m["stone"], bevel=0.012, grain_along_longest=False)
        if stage == "build_1":
            add_planks_stack(col, "MatPlanks", (-0.16, -0.30, 0.03), m["planks"], m["timber"])
            add_stone_blocks(col, "MatStone", (0.14, -0.28, 0.03), m["stone"])
            _add_gold_bar_stack(col, "MatGold", (0.02, -0.32, 0.03), m["gold"])
            return
        add_box(col, "PlinthHi", (0.38, 0.38, 0.07), (0.0, 0.0, 0.115), m_trav, bevel=0.010, grain_along_longest=False)
        ped_h = 0.20 if stage == "build_2" else 0.36
        add_box(col, "PedRise", (0.28, 0.28, ped_h), (0.0, 0.0, 0.15 + ped_h * 0.5), m_trav, bevel=0.009, grain_along_longest=False)
        if stage == "build_2":
            _add_scaffold_corner_poles(col, "Scaf", 0.27, 0.27, 0.48, m["timber"], m["planks"], deck_z=0.32)
            add_stone_blocks(col, "MatStone2", (0.16, -0.29, 0.03), m["stone"])
            return
        add_box(col, "CapTrim", (0.34, 0.34, 0.055), (0.0, 0.0, 0.535), m_marb, bevel=0.009, grain_along_longest=False)
        # Rough-hewn marble block awaiting sculptor's finishing chisel
        add_box(col, "BustBlock", (0.20, 0.16, 0.24), (0.0, 0.0, 0.68), m_marb, bevel=0.016, grain_along_longest=False)
        _add_scaffold_corner_poles(col, "Scaf", 0.27, 0.27, 0.78, m["timber"], m["planks"], deck_z=0.52)
        return

    if arch == "decor_medium":
        add_organic_yard(col, 0.92, 0.88, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=42)
        hx, hy = 0.34, 0.34
        for sx in (-1, 1):
            for sy in (-1, 1):
                add_cyl(col, f"Stake_{sx}_{sy}", 0.022, 0.018, 0.26, (sx * (hx + 0.04), sy * (hy + 0.04), 0.13), m["timber"], verts=7)
        add_box(col, "StepLo", (0.64, 0.64, 0.075), (0.0, 0.0, 0.048), m["stone"], bevel=0.012, grain_along_longest=False)
        if stage == "build_1":
            add_planks_stack(col, "MatPlanks", (-0.18, -0.36, 0.03), m["planks"], m["timber"])
            add_stone_blocks(col, "MatStone", (0.16, -0.34, 0.03), m["stone"])
            _add_gold_bar_stack(col, "MatGold", (0.02, -0.39, 0.03), m["gold"])
            return
        add_box(col, "StepHi", (0.48, 0.48, 0.085), (0.0, 0.0, 0.125), m_trav, bevel=0.010, grain_along_longest=False)
        add_box(col, "BaseBlock", (0.34, 0.34, 0.26), (0.0, 0.0, 0.295), m_trav, bevel=0.010, grain_along_longest=False)
        if stage == "build_2":
            _add_frustum_4(col, "ShaftLo", 0.245, 0.245, 0.200, 0.200, 0.425, 0.80, (0.0, 0.0), m_trav, bevel=0.008)
            _add_scaffold_corner_poles(col, "Scaf", 0.31, 0.31, 0.88, m["timber"], m["planks"], deck_z=0.56)
            return
        add_box(col, "PedCap", (0.39, 0.39, 0.055), (0.0, 0.0, 0.45), m_marb, bevel=0.008, grain_along_longest=False)
        _add_frustum_4(col, "ShaftHi", 0.245, 0.245, 0.145, 0.145, 0.475, 1.24, (0.0, 0.0), m_trav, bevel=0.008)
        _add_scaffold_corner_poles(col, "Scaf", 0.31, 0.31, 1.32, m["timber"], m["planks"], deck_z=0.92)
        add_box(col, "HoistBeam", (0.68, 0.055, 0.055), (0.0, -0.31, 1.33), m["timber"], bevel=0.005)
        add_box(col, "HoistBeamE", (0.055, 0.68, 0.055), (0.31, 0.0, 1.33), m["timber"], bevel=0.005)
        return

    # decor_grand (Triumphal Arch)
    add_organic_yard(col, 1.18, 1.06, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=43)
    pier_y = 0.04
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_cyl(col, f"Stake_{sx}_{sy}", 0.024, 0.020, 0.28, (sx * 0.56, sy * 0.44, 0.14), m["timber"], verts=7)
    add_box(col, "Plaza", (1.02, 0.78, 0.08), (0.0, 0.02, 0.045), m["stone"], bevel=0.014, grain_along_longest=False)
    for sx in (-0.34, 0.34):
        add_box(col, f"PierBase_{sx:.2f}", (0.34, 0.44, 0.11), (sx, pier_y, 0.135), m["stone"], bevel=0.010, grain_along_longest=False)
    if stage == "build_1":
        add_planks_stack(col, "MatPlanks", (-0.28, -0.44, 0.03), m["planks"], m["timber"])
        add_stone_blocks(col, "MatStone", (0.24, -0.42, 0.03), m["stone"])
        _add_gold_bar_stack(col, "MatGold", (0.02, -0.45, 0.03), m["gold"])
        return

    pier_h = 0.40 if stage == "build_2" else 0.56
    for sx in (-0.34, 0.34):
        add_box(col, f"Pier_{sx:.2f}", (0.30, 0.38, pier_h), (sx, pier_y, 0.18 + pier_h * 0.5), m_trav, bevel=0.012, grain_along_longest=False)
    if stage == "build_2":
        _add_scaffold_corner_poles(col, "Scaf", 0.52, 0.36, 0.74, m["timber"], m["planks"], deck_z=0.50)
        return

    # build_3: full piers + wooden arch centering + half voussoirs + entablature beam + tall scaffold
    for sx in (-0.34, 0.34):
        add_box(col, f"Impost_{sx:.2f}", (0.33, 0.42, 0.055), (sx, pier_y, 0.72), m_marb, bevel=0.007, grain_along_longest=False)
    # Timber arch centering struts supporting masonry vault under construction
    add_box(col, "CenterChord", (0.40, 0.28, 0.045), (0.0, pier_y, 0.70), m["timber"], bevel=0.004)
    add_box(col, "CenterPost", (0.045, 0.045, 0.20), (0.0, pier_y, 0.80), m["timber"], bevel=0.003)
    _add_arch_voussoirs(col, "ArchHalf", pier_y, 0.71, 0.19, 0.30, 0.40, m_marb, m_trav, n_seg=9, max_seg=9)
    add_box(col, "EntabBeam", (0.98, 0.44, 0.08), (0.0, pier_y, 1.01), m_trav, bevel=0.008, grain_along_longest=False)
    _add_scaffold_corner_poles(col, "Scaf", 0.54, 0.38, 1.18, m["timber"], m["planks"], deck_z=0.88)
