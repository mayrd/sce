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


def _add_bronze_brazier(
    col,
    prefix: str,
    loc: Tuple[float, float, float],
    m: Dict[str, Any],
    scale: float = 1.0,
) -> Tuple[float, float, float]:
    x, y, z = loc
    m_gilt = m.get("bronze_gilt", m["gold"])
    for k in range(3):
        ang = math.radians(k * 120.0 + 30.0)
        lx = x + math.cos(ang) * 0.055 * scale
        ly = y + math.sin(ang) * 0.055 * scale
        add_box(
            col,
            f"{prefix}_Leg_{k}",
            (0.022 * scale, 0.022 * scale, 0.18 * scale),
            (lx, ly, z + 0.085 * scale),
            m["iron"],
            rot=(0.0, 0.0, ang),
            bevel=0.003,
        )
    add_cyl(col, f"{prefix}_Bowl", 0.095 * scale, 0.048 * scale, 0.065 * scale, (x, y, z + 0.185 * scale), m_gilt, verts=12)
    add_sphere(col, f"{prefix}_Ember", 0.058 * scale, (x, y, z + 0.215 * scale), m["fire"], scale=(1.0, 1.0, 0.55), u=9, v=6)
    return (x, y, z + 0.24 * scale)


def _add_hemisphere_dome(
    col,
    name: str,
    radius: float,
    z_base: float,
    z_scale: float,
    center_xy: Tuple[float, float],
    mat,
    u_seg: int = 24,
    v_seg: int = 10,
) -> None:
    cx, cy = center_xy
    bm = bmesh.new()
    rings = []
    for iv in range(v_seg + 1):
        phi = (iv / v_seg) * (math.pi * 0.44)
        r = radius * math.cos(phi)
        z = z_base + radius * math.sin(phi) * z_scale
        ring = []
        for iu in range(u_seg):
            theta = (iu / u_seg) * (2.0 * math.pi)
            ring.append(bm.verts.new((cx + r * math.cos(theta), cy + r * math.sin(theta), z)))
        rings.append(ring)
    for iv in range(v_seg):
        for iu in range(u_seg):
            ni = (iu + 1) % u_seg
            bm.faces.new((rings[iv][iu], rings[iv][ni], rings[iv + 1][ni], rings[iv + 1][iu]))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    set_mat(obj, mat)
    for poly in mesh.polygons:
        poly.use_smooth = True


def _add_gable_pediment(
    col,
    prefix: str,
    w: float,
    d: float,
    rh: float,
    ov: float,
    base_z: float,
    cx: float,
    cy: float,
    m: Dict[str, Any],
) -> None:
    """Classical triangular Roman pediment facing SW (-y) with terracotta tile slopes & marble tympanum."""
    from building_primitives import add_gable_roof

    m_trav = m.get("travertine", m["stone"])
    m_marb = m.get("marble_carved", m["marble"])
    m_gilt = m.get("bronze_gilt", m["gold"])
    add_gable_roof(
        col,
        f"{prefix}_Roof",
        w,
        d,
        rh,
        ov,
        base_z,
        cx,
        cy,
        m["roof"],
        m["timber"],
        gable_wall_mat=m_marb,
        ridge_axis="y",
    )
    # Recessed marble tympanum molding & gilded medallion facing SW camera (-y)
    tymp_y = cy - d * 0.5 - 0.012
    add_box(col, f"{prefix}_Cornice", (w + ov * 1.4, 0.09, 0.045), (cx, tymp_y, base_z + 0.01), m_trav, bevel=0.006, grain_along_longest=False)
    add_cyl(col, f"{prefix}_Seal", 0.072, 0.072, 0.024, (cx, tymp_y - 0.016, base_z + rh * 0.34), m_gilt, verts=12, rot=(math.radians(90.0), 0.0, 0.0))
    # Gilded corner & apex acroteria finials
    for sx, sz in ((-w * 0.5 - ov * 0.55, base_z + 0.06), (w * 0.5 + ov * 0.55, base_z + 0.06), (0.0, base_z + rh + 0.06)):
        add_sphere(col, f"{prefix}_Acro_{sx:.2f}", 0.036 if sx == 0.0 else 0.026, (cx + sx, tymp_y - 0.01, sz), m["gold"], u=8, v=6)


def build_small_temple(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    """Roman Small Temple: Votive Shrine (Opferschrein) with marble cella, pediment, votive altar & brazier."""
    m_trav = m.get("travertine", m["stone"])
    m_marb = m.get("marble_carved", m["marble"])
    m_gilt = m.get("bronze_gilt", m["gold"])

    add_organic_yard(col, w + 0.56, d + 0.56, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=51)

    # Stepped travertine podium & front ceremonial steps
    pod_y = 0.05
    add_box(col, "PodiumLo", (0.94, 0.98, 0.085), (0.0, pod_y, 0.048), m["stone"], bevel=0.014, grain_along_longest=False)
    add_box(col, "PodiumHi", (0.82, 0.86, 0.075), (0.0, pod_y + 0.02, 0.12), m_trav, bevel=0.010, grain_along_longest=False)
    add_box(col, "Step1", (0.50, 0.14, 0.045), (0.0, -0.46, 0.03), m_trav, bevel=0.007, grain_along_longest=False)
    add_box(col, "Step2", (0.44, 0.10, 0.045), (0.0, -0.39, 0.085), m_marb, bevel=0.006, grain_along_longest=False)

    # Marble cella set slightly back so 4 fluted columns form a welcoming pronaos porch
    cella_w, cella_d, cella_h = 0.68, 0.56, wh * 0.84
    cella_y = 0.16
    base_z = 0.155
    add_box(col, "Cella", (cella_w, cella_d, cella_h), (0.0, cella_y, base_z + cella_h * 0.5), m_marb, bevel=0.014, grain_along_longest=False)
    add_stone_quoins(col, "CellaQuo", cella_w, cella_d, cella_h, base_z, 0.0, cella_y, m_trav, courses=4)

    # 4 fluted columns supporting the SW pronaos porch
    col_y = -0.24
    col_h = cella_h - 0.02
    for cx in (-0.31, -0.14, 0.14, 0.31):
        add_roman_column(col, f"Col_{cx:.2f}", (cx, col_y, base_z), col_h, 0.038, m_trav, m_marb)

    # Classical entablature (marble architrave + terracotta frieze + gilded band + cornice)
    ent_z = base_z + cella_h
    ent_y = 0.04
    ent_w, ent_d = 0.78, 0.78
    add_box(col, "Architrave", (ent_w, ent_d, 0.055), (0.0, ent_y, ent_z + 0.025), m_trav, bevel=0.007, grain_along_longest=False)
    add_box(col, "Frieze", (ent_w - 0.03, ent_d - 0.03, 0.068), (0.0, ent_y, ent_z + 0.082), m["brick"], bevel=0.005, grain_along_longest=False)
    add_box(col, "FriezeGold", (ent_w - 0.01, 0.024, 0.024), (0.0, ent_y - ent_d * 0.5 + 0.008, ent_z + 0.082), m_gilt, bevel=0.003)
    add_box(col, "Cornice", (ent_w + 0.06, ent_d + 0.06, 0.048), (0.0, ent_y, ent_z + 0.135), m_marb, bevel=0.007, grain_along_longest=False)

    # Terracotta pediment gable roof facing SW (-y)
    roof_z = ent_z + 0.155
    _add_gable_pediment(col, "Pediment", ent_w, ent_d, rh, ov * 0.8, roof_z, 0.0, ent_y, m)
    sockets["roofRidgeZ"] = roof_z + rh + 0.10

    # Recessed dark SW doorway inside the porch
    door_pos = (0.0, cella_y - cella_d * 0.5, base_z - 0.01)
    add_arched_door(col, "Gate", door_pos, "sw", m_trav, m["planks"], m_gilt, m["dark"], w=0.24, h=0.35)
    sockets["door"] = make_door_socket(door_pos, "sw", 0.24, 0.35, "door")

    # Warm glowing window on SE wall (back corner to keep guild sign unobstructed)
    win_pos = (cella_w * 0.5, cella_y + 0.16, base_z + cella_h * 0.60)
    add_window(col, "Win_SE", win_pos, "se", m_trav, m["win"], w=0.10, h=0.14)
    sockets["windows"].append({"world": win_pos, "scale": 0.36})

    # Courtyard votive altar w/ gilded offering bowl, wine amphora & bronze fire brazier
    add_box(col, "AltarBase", (0.28, 0.20, 0.16), (-0.38, -0.46, 0.10), m_trav, bevel=0.008, grain_along_longest=False)
    add_box(col, "AltarTop", (0.33, 0.24, 0.036), (-0.38, -0.46, 0.195), m_marb, bevel=0.006, grain_along_longest=False)
    add_cyl(col, "OfferBowl", 0.068, 0.038, 0.042, (-0.39, -0.46, 0.232), m["gold"], verts=12)
    add_cyl(col, "OfferWine", 0.056, 0.056, 0.012, (-0.39, -0.46, 0.252), m["awning_red"], verts=10)
    add_cyl(col, "WineAmphora", 0.034, 0.022, 0.11, (-0.28, -0.48, 0.265), m["roof"], verts=10)
    _add_gold_bar_stack(col, "AltarGold", (-0.45, -0.47, 0.212), m["gold"])

    fire_pos = _add_bronze_brazier(col, "Brazier", (0.38, -0.44, 0.025), m, scale=0.95)
    sockets["fires"].append({"world": fire_pos, "kind": "brazier", "scale": 0.38, "idleEmbers": True})

    _add_laurel_tuft(col, "ShrineTuftW", (-0.49, -0.18, 0.025), m, scale=0.88, flowers=True)
    _add_laurel_tuft(col, "ShrineTuftE", (0.49, 0.18, 0.025), m, scale=0.82, flowers=False)


def build_large_temple(col, w, d, wh, rh, ov, sockets: Dict[str, Any], m: Dict[str, Any]) -> None:
    """Roman Large Temple: Monumental Pantheon with rotunda drum, gilded ribbed dome, oculus & hexastyle portico."""
    m_trav = m.get("travertine", m["stone"])
    m_marb = m.get("marble_carved", m["marble"])
    m_gilt = m.get("bronze_gilt", m["gold"])

    add_organic_yard(col, w + 0.38, d + 0.38, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=52)

    # Broad stepped plaza podium & ceremonial front staircase
    add_box(col, "PlazaLo", (1.44, 1.38, 0.085), (0.0, 0.04, 0.048), m["stone"], bevel=0.018, grain_along_longest=False)
    add_box(col, "PlazaHi", (1.28, 1.22, 0.075), (0.0, 0.06, 0.125), m_trav, bevel=0.014, grain_along_longest=False)
    add_box(col, "GrandStep1", (0.88, 0.18, 0.05), (0.0, -0.68, 0.032), m_trav, bevel=0.008, grain_along_longest=False)
    add_box(col, "GrandStep2", (0.80, 0.14, 0.05), (0.0, -0.59, 0.092), m_marb, bevel=0.007, grain_along_longest=False)

    # Pantheon cylindrical rotunda drum with classical cornice rings & engaged pilasters
    drum_y = 0.14
    drum_r = 0.56
    drum_h = wh * 0.86
    base_z = 0.16
    add_cyl(col, "RotundaBase", drum_r + 0.04, drum_r + 0.04, 0.075, (0.0, drum_y, base_z + 0.035), m_trav, verts=28)
    add_cyl(col, "RotundaDrum", drum_r, drum_r, drum_h, (0.0, drum_y, base_z + drum_h * 0.5), m_marb, verts=28)
    add_cyl(col, "RotundaMidBand", drum_r + 0.025, drum_r + 0.025, 0.045, (0.0, drum_y, base_z + drum_h * 0.52), m_trav, verts=28)
    add_cyl(col, "RotundaFrieze", drum_r + 0.02, drum_r + 0.02, 0.068, (0.0, drum_y, base_z + drum_h - 0.04), m["brick"], verts=28)
    add_cyl(col, "RotundaCornice", drum_r + 0.055, drum_r + 0.045, 0.058, (0.0, drum_y, base_z + drum_h + 0.02), m_trav, verts=28)

    # Engaged travertine pilasters around the visible drum
    for k in range(12):
        ang = math.radians(k * 30.0)
        if math.sin(ang) < -0.58:
            continue  # Hidden behind portico
        px = math.cos(ang) * (drum_r + 0.012)
        py = drum_y + math.sin(ang) * (drum_r + 0.012)
        add_box(col, f"Pilaster_{k}", (0.048, 0.032, drum_h * 0.90), (px, py, base_z + drum_h * 0.48), m_trav, rot=(0.0, 0.0, ang + math.pi * 0.5), bevel=0.004)

    # Glowing upper clerestory windows on SE & NE drum faces
    for ang_deg in (-22.0, 22.0, 68.0):
        ang = math.radians(ang_deg)
        wx = math.cos(ang) * (drum_r + 0.005)
        wy = drum_y + math.sin(ang) * (drum_r + 0.005)
        wpos = (wx, wy, base_z + drum_h * 0.72)
        add_box(col, f"ClereWin_{ang_deg:.0f}", (0.09, 0.03, 0.14), wpos, m["win"], rot=(0.0, 0.0, ang + math.pi * 0.5), bevel=0.003)
        sockets["windows"].append({"world": wpos, "scale": 0.38})

    # Stepped saucer base rings + shallow Pantheon hemispherical dome + golden oculus & ribs
    dome_z = base_z + drum_h + 0.048
    add_cyl(col, "DomeRing1", drum_r + 0.01, drum_r - 0.02, 0.065, (0.0, drum_y, dome_z + 0.032), m_trav, verts=28)
    add_cyl(col, "DomeRing2", drum_r - 0.04, drum_r - 0.08, 0.055, (0.0, drum_y, dome_z + 0.085), m_marb, verts=28)
    _add_hemisphere_dome(col, "PantheonDome", drum_r - 0.06, dome_z + 0.08, 0.88, (0.0, drum_y), m["roof"], u_seg=28, v_seg=10)

    # 12 gilded radial meridian ribs hugging the Pantheon dome surface cleanly toward the oculus
    top_z = dome_z + 0.08 + (drum_r - 0.06) * math.sin(math.pi * 0.44) * 0.88
    dome_r = drum_r - 0.06
    for k in range(12):
        ang = math.radians(k * 30.0)
        ca, sa = math.cos(ang), math.sin(ang)
        bm_rib = bmesh.new()
        steps = 8
        half_w = 0.015
        thick = 0.022
        loops = []
        for si in range(steps + 1):
            phi = (si / steps) * (math.pi * 0.42)
            r_in = dome_r * math.cos(phi) - 0.004
            r_out = r_in + thick
            z_pt = dome_z + 0.08 + dome_r * math.sin(phi) * 0.88
            tx, ty = -sa * half_w, ca * half_w
            v0 = bm_rib.verts.new((ca * r_in - tx, drum_y + sa * r_in - ty, z_pt))
            v1 = bm_rib.verts.new((ca * r_in + tx, drum_y + sa * r_in + ty, z_pt))
            v2 = bm_rib.verts.new((ca * r_out + tx, drum_y + sa * r_out + ty, z_pt + 0.006))
            v3 = bm_rib.verts.new((ca * r_out - tx, drum_y + sa * r_out - ty, z_pt + 0.006))
            loops.append((v0, v1, v2, v3))
        for si in range(steps):
            a0, a1, a2, a3 = loops[si]
            b0, b1, b2, b3 = loops[si + 1]
            bm_rib.faces.new((a0, a1, b1, b0))
            bm_rib.faces.new((a1, a2, b2, b1))
            bm_rib.faces.new((a2, a3, b3, b2))
            bm_rib.faces.new((a3, a0, b0, b3))
        bm_rib.faces.new(loops[0][::-1])
        bm_rib.faces.new(loops[-1])
        bmesh.ops.recalc_face_normals(bm_rib, faces=bm_rib.faces)
        rmesh = bpy.data.meshes.new(f"DomeRib_{k}")
        bm_rib.to_mesh(rmesh)
        bm_rib.free()
        robj = bpy.data.objects.new(f"DomeRib_{k}", rmesh)
        link_obj(robj, col)
        set_mat(robj, m_gilt)

    add_cyl(col, "OculusRim", 0.145, 0.165, 0.058, (0.0, drum_y, top_z + 0.01), m["gold"], verts=20)
    add_cyl(col, "OculusGlow", 0.11, 0.11, 0.024, (0.0, drum_y, top_z + 0.028), m["fire"], verts=16)
    sockets["roofRidgeZ"] = top_z + 0.06

    # Iconic 6-column hexastyle SW portico connecting seamlessly into the rotunda
    port_y = -0.44
    port_w = 0.96
    port_d = 0.44
    add_box(col, "PorticoBlock", (port_w - 0.04, 0.28, drum_h * 0.88), (0.0, port_y + 0.28, base_z + drum_h * 0.44), m_trav, bevel=0.012, grain_along_longest=False)
    for cx in (-0.42, -0.25, -0.09, 0.09, 0.25, 0.42):
        add_roman_column(col, f"PCol_{cx:.2f}", (cx, port_y - 0.08, base_z), drum_h * 0.86, 0.036, m_trav, m_marb)

    pent_z = base_z + drum_h * 0.86
    add_box(col, "PEntab", (port_w + 0.04, port_d + 0.08, 0.06), (0.0, port_y + 0.12, pent_z + 0.03), m_trav, bevel=0.008, grain_along_longest=False)
    add_box(col, "PFrieze", (port_w, port_d + 0.04, 0.072), (0.0, port_y + 0.12, pent_z + 0.092), m["brick"], bevel=0.006, grain_along_longest=False)
    add_box(col, "PFriezeGold", (0.64, 0.028, 0.040), (0.0, port_y - port_d * 0.5 + 0.09, pent_z + 0.092), m_gilt, bevel=0.004)
    add_box(col, "PCornice", (port_w + 0.10, port_d + 0.14, 0.052), (0.0, port_y + 0.12, pent_z + 0.148), m_marb, bevel=0.008, grain_along_longest=False)

    _add_gable_pediment(col, "PPed", port_w, port_d + 0.06, rh * 0.72, ov * 0.65, pent_z + 0.172, 0.0, port_y + 0.12, m)

    # Grand recessed bronze-trimmed double portal
    gate_pos = (0.0, port_y + 0.14, base_z - 0.01)
    add_arched_door(col, "Gate", gate_pos, "sw", m_trav, m_gilt, m["gold"], m["dark"], w=0.34, h=0.45)
    sockets["door"] = make_door_socket(gate_pos, "sw", 0.34, 0.45, "door")

    # Twin eternal-flame bronze tripod braziers flanking the grand steps + terracotta laurel urns
    for sx in (-0.54, 0.54):
        fpos = _add_bronze_brazier(col, f"Eternal_{sx:.2f}", (sx, -0.60, 0.025), m, scale=1.18)
        sockets["fires"].append({"world": fpos, "kind": "brazier", "scale": 0.46, "idleEmbers": True})
        add_cyl(col, f"GrandUrn_{sx:.2f}", 0.058, 0.080, 0.115, (sx * 1.24, -0.44, 0.085), m["roof"], verts=10)
        _add_laurel_tuft(col, f"GrandBush_{sx:.2f}", (sx * 1.24, -0.44, 0.13), m, scale=0.82, flowers=True)


def build_temple_construction_stage(col, arch: str, stage: str, m: Dict[str, Any]) -> None:
    """Bespoke 3-stage masonry construction meshes (`build_1`, `build_2`, `build_3`) for Roman temples."""
    m_trav = m.get("travertine", m["stone"])
    m_marb = m.get("marble_carved", m["marble"])

    if arch == "small_temple":
        add_organic_yard(col, 1.62, 1.50, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=51)
        for sx in (-1, 1):
            for sy in (-1, 1):
                add_cyl(col, f"Stake_{sx}_{sy}", 0.022, 0.020, 0.28, (sx * 0.52, sy * 0.54, 0.14), m["timber"], verts=7)
        add_box(col, "PodiumLo", (0.94, 0.98, 0.085), (0.0, 0.05, 0.048), m["stone"], bevel=0.014, grain_along_longest=False)
        if stage == "build_1":
            add_planks_stack(col, "MatPlanks", (-0.28, -0.48, 0.03), m["planks"], m["timber"])
            add_stone_blocks(col, "MatStone", (0.24, -0.46, 0.03), m["stone"])
            return
        add_box(col, "PodiumHi", (0.82, 0.86, 0.075), (0.0, 0.07, 0.12), m_trav, bevel=0.010, grain_along_longest=False)
        ch = 0.34 if stage == "build_2" else 0.60
        add_box(col, "CellaRise", (0.68, 0.56, ch), (0.0, 0.16, 0.155 + ch * 0.5), m_marb, bevel=0.012, grain_along_longest=False)
        if stage == "build_2":
            _add_scaffold_corner_poles(col, "Scaf", 0.44, 0.44, 0.64, m["timber"], m["planks"], deck_z=0.44)
            return
        for cx in (-0.31, -0.14, 0.14, 0.31):
            add_roman_column(col, f"Col_{cx:.2f}", (cx, -0.24, 0.155), 0.58, 0.038, m_trav, m_marb)
        add_box(col, "Entab", (0.78, 0.78, 0.12), (0.0, 0.04, 0.81), m_trav, bevel=0.008, grain_along_longest=False)
        # Supported gable timber truss & rafters resting squarely on the entablature
        for py in (-0.31, 0.04, 0.39):
            add_box(col, f"KingPost_{py:.2f}", (0.048, 0.048, 0.28), (0.0, py, 0.99), m["timber"], bevel=0.004)
            for sx in (-1, 1):
                add_box(
                    col,
                    f"Rafter_{py:.2f}_{sx}",
                    (0.46, 0.042, 0.042),
                    (sx * 0.20, py, 0.99),
                    m["timber"],
                    rot=(0.0, sx * math.radians(33.0), 0.0),
                    bevel=0.004,
                )
        add_box(col, "RidgeBeam", (0.058, 0.80, 0.058), (0.0, 0.04, 1.12), m["timber"], bevel=0.005)
        _add_scaffold_corner_poles(col, "Scaf", 0.48, 0.48, 1.14, m["timber"], m["planks"], deck_z=0.80)
        return

    # large_temple (Pantheon)
    add_organic_yard(col, 1.94, 1.90, m["yard_town"], m["stone"], m["fol_dark"], style="town", seed=52)
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_cyl(col, f"Stake_{sx}_{sy}", 0.026, 0.022, 0.32, (sx * 0.76, sy * 0.74, 0.16), m["timber"], verts=7)
    add_box(col, "PlazaLo", (1.44, 1.38, 0.085), (0.0, 0.04, 0.048), m["stone"], bevel=0.018, grain_along_longest=False)
    if stage == "build_1":
        add_planks_stack(col, "MatPlanks", (-0.42, -0.68, 0.03), m["planks"], m["timber"])
        add_stone_blocks(col, "MatStone", (0.36, -0.66, 0.03), m["stone"])
        return
    add_box(col, "PlazaHi", (1.28, 1.22, 0.075), (0.0, 0.06, 0.125), m_trav, bevel=0.014, grain_along_longest=False)
    drum_h = 0.44 if stage == "build_2" else 0.78
    add_cyl(col, "RotundaRise", 0.56, 0.56, drum_h, (0.0, 0.14, 0.16 + drum_h * 0.5), m_marb, verts=24)
    if stage == "build_2":
        _add_scaffold_corner_poles(col, "Scaf", 0.66, 0.62, 0.78, m["timber"], m["planks"], deck_z=0.52)
        return
    add_cyl(col, "RotundaCornice", 0.61, 0.60, 0.06, (0.0, 0.14, 0.96), m_trav, verts=24)
    for cx in (-0.42, -0.25, -0.09, 0.09, 0.25, 0.42):
        add_roman_column(col, f"PCol_{cx:.2f}", (cx, -0.52, 0.16), 0.74, 0.036, m_trav, m_marb)
    add_box(col, "PorticoBeam", (0.96, 0.14, 0.065), (0.0, -0.52, 0.93), m_trav, bevel=0.008, grain_along_longest=False)
    # Grounded arched timber dome centering ribs converging on a wooden oculus compression ring
    oc_z = 1.38
    add_cyl(col, "CenterOculus", 0.14, 0.14, 0.05, (0.0, 0.14, oc_z), m["timber"], verts=14)
    dome_r = 0.54
    for k in range(8):
        ang = math.radians(k * 45.0)
        ca, sa = math.cos(ang), math.sin(ang)
        bm_c = bmesh.new()
        steps = 7
        hw, th = 0.022, 0.036
        loops = []
        for si in range(steps + 1):
            phi = (si / steps) * (math.pi * 0.44)
            r_in = 0.12 + (dome_r - 0.12) * math.cos(phi)
            r_out = r_in + th
            z_pt = 0.99 + (oc_z - 0.99) * math.sin(phi)
            tx, ty = -sa * hw, ca * hw
            loops.append((
                bm_c.verts.new((ca * r_in - tx, 0.14 + sa * r_in - ty, z_pt)),
                bm_c.verts.new((ca * r_in + tx, 0.14 + sa * r_in + ty, z_pt)),
                bm_c.verts.new((ca * r_out + tx, 0.14 + sa * r_out + ty, z_pt)),
                bm_c.verts.new((ca * r_out - tx, 0.14 + sa * r_out - ty, z_pt)),
            ))
        for si in range(steps):
            a0, a1, a2, a3 = loops[si]
            b0, b1, b2, b3 = loops[si + 1]
            bm_c.faces.new((a0, a1, b1, b0))
            bm_c.faces.new((a1, a2, b2, b1))
            bm_c.faces.new((a2, a3, b3, b2))
            bm_c.faces.new((a3, a0, b0, b3))
        bm_c.faces.new(loops[0][::-1])
        bm_c.faces.new(loops[-1])
        bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
        cmesh = bpy.data.meshes.new(f"CenterRib_{k}")
        bm_c.to_mesh(cmesh)
        bm_c.free()
        cobj = bpy.data.objects.new(f"CenterRib_{k}", cmesh)
        link_obj(cobj, col)
        set_mat(cobj, m["timber"])
    _add_scaffold_corner_poles(col, "Scaf", 0.70, 0.68, 1.32, m["timber"], m["planks"], deck_z=0.96)

