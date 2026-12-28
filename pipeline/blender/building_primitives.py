"""
Studio Asset Pipeline v4 — Reusable Beveled Architectural Primitives & Props

Crafts warm, chunky, stylized Settlers-IV Mediterranean geometry with beveled
edges, overhanging eaves, half-timbering, arched doorways, shuttered windows,
and rich courtyard storytelling props.
"""

from __future__ import annotations

import math
from typing import Dict, List, Optional, Tuple

import bmesh
import bpy
from mathutils import Matrix, Vector


def link_obj(obj: bpy.types.Object, col: bpy.types.Collection) -> bpy.types.Object:
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def set_mat(obj: bpy.types.Object, mat: bpy.types.Material) -> bpy.types.Object:
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)
    return obj


def bevel_obj(obj: bpy.types.Object, width: float = 0.018, segments: int = 2) -> bpy.types.Object:
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32.0)
    return obj


def add_box(
    col: bpy.types.Collection,
    name: str,
    size: Tuple[float, float, float],
    loc: Tuple[float, float, float],
    mat: bpy.types.Material,
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.016,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    link_obj(obj, col)
    set_mat(obj, mat)
    if bevel > 0.0:
        bevel_obj(obj, min(bevel, min(size) * 0.18), 2)
    return obj


def add_cyl(
    col: bpy.types.Collection,
    name: str,
    r1: float,
    r2: float,
    depth: float,
    loc: Tuple[float, float, float],
    mat: bpy.types.Material,
    verts: int = 16,
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    smooth: bool = True,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=r1, radius2=r2, depth=depth)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    link_obj(obj, col)
    set_mat(obj, mat)
    return obj


def add_sphere(
    col: bpy.types.Collection,
    name: str,
    radius: float,
    loc: Tuple[float, float, float],
    mat: bpy.types.Material,
    scale: Tuple[float, float, float] = (1.0, 1.0, 1.0),
    u: int = 14,
    v: int = 10,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=radius)
    for vert in bm.verts:
        vert.co.x *= scale[0]
        vert.co.y *= scale[1]
        vert.co.z *= scale[2]
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    link_obj(obj, col)
    set_mat(obj, mat)
    return obj


def add_gable_roof(
    col: bpy.types.Collection,
    name: str,
    w: float,
    d: float,
    h: float,
    overhang: float,
    base_z: float,
    cx: float,
    cy: float,
    roof_mat: bpy.types.Material,
    timber_mat: bpy.types.Material,
    gable_wall_mat: Optional[bpy.types.Material] = None,
    ridge_axis: str = "x",
) -> None:
    """Create a thick overhanging terracotta gable roof with ridge beam & gable triangles."""
    hw = w * 0.5 + overhang
    hd = d * 0.5 + overhang
    thick = 0.055

    # Build triangular prism outer roof shell
    bm = bmesh.new()
    if ridge_axis == "x":
        v = [
            bm.verts.new((-hw, -hd, 0.0)),
            bm.verts.new((hw, -hd, 0.0)),
            bm.verts.new((hw, hd, 0.0)),
            bm.verts.new((-hw, hd, 0.0)),
            bm.verts.new((-hw, 0.0, h)),
            bm.verts.new((hw, 0.0, h)),
            bm.verts.new((-hw, -hd, thick)),
            bm.verts.new((hw, -hd, thick)),
            bm.verts.new((hw, hd, thick)),
            bm.verts.new((-hw, hd, thick)),
            bm.verts.new((-hw, 0.0, h + thick)),
            bm.verts.new((hw, 0.0, h + thick)),
        ]
        # Roof slopes
        bm.faces.new((v[6], v[7], v[11], v[10]))
        bm.faces.new((v[9], v[10], v[11], v[8]))
        bm.faces.new((v[0], v[4], v[5], v[1]))
        bm.faces.new((v[3], v[2], v[5], v[4]))
        # Eave rims
        bm.faces.new((v[0], v[1], v[7], v[6]))
        bm.faces.new((v[2], v[3], v[9], v[8]))
        bm.faces.new((v[0], v[6], v[10], v[4]))
        bm.faces.new((v[4], v[10], v[9], v[3]))
        bm.faces.new((v[1], v[5], v[11], v[7]))
        bm.faces.new((v[5], v[2], v[8], v[11]))
        ridge_sz = (hw * 2.0 + 0.04, 0.075, 0.075)
        ridge_loc = (cx, cy, base_z + h + thick * 0.9)
    else:
        v = [
            bm.verts.new((-hw, -hd, 0.0)),
            bm.verts.new((hw, -hd, 0.0)),
            bm.verts.new((hw, hd, 0.0)),
            bm.verts.new((-hw, hd, 0.0)),
            bm.verts.new((0.0, -hd, h)),
            bm.verts.new((0.0, hd, h)),
            bm.verts.new((-hw, -hd, thick)),
            bm.verts.new((hw, -hd, thick)),
            bm.verts.new((hw, hd, thick)),
            bm.verts.new((-hw, hd, thick)),
            bm.verts.new((0.0, -hd, h + thick)),
            bm.verts.new((0.0, hd, h + thick)),
        ]
        bm.faces.new((v[6], v[10], v[11], v[9]))
        bm.faces.new((v[10], v[7], v[8], v[11]))
        bm.faces.new((v[0], v[3], v[5], v[4]))
        bm.faces.new((v[4], v[5], v[2], v[1]))
        bm.faces.new((v[0], v[6], v[9], v[3]))
        bm.faces.new((v[1], v[2], v[8], v[7]))
        bm.faces.new((v[0], v[4], v[10], v[6]))
        bm.faces.new((v[4], v[1], v[7], v[10]))
        bm.faces.new((v[3], v[9], v[11], v[5]))
        bm.faces.new((v[5], v[11], v[8], v[2]))
        ridge_sz = (0.075, hd * 2.0 + 0.04, 0.075)
        ridge_loc = (cx, cy, base_z + h + thick * 0.9)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (cx, cy, base_z)
    link_obj(obj, col)
    set_mat(obj, roof_mat)
    bevel_obj(obj, 0.012, 1)

    # Ridge cap beam
    add_box(col, f"{name}_ridge", ridge_sz, ridge_loc, roof_mat, bevel=0.014)

    # Solid closed gable triangle fill walls (zero inverted normals or hollow dark holes!)
    if gable_wall_mat is not None:
        gw, gd = w * 0.495, d * 0.495
        th = 0.05
        if ridge_axis == "x":
            for sx in (-gw, gw):
                gbm = bmesh.new()
                x0, x1 = sx - th * 0.5, sx + th * 0.5
                a0, b0, c0 = gbm.verts.new((x0, -gd, 0.0)), gbm.verts.new((x0, gd, 0.0)), gbm.verts.new((x0, 0.0, h + 0.035))
                a1, b1, c1 = gbm.verts.new((x1, -gd, 0.0)), gbm.verts.new((x1, gd, 0.0)), gbm.verts.new((x1, 0.0, h + 0.035))
                gbm.faces.new((a0, c0, b0))
                gbm.faces.new((a1, b1, c1))
                gbm.faces.new((a0, b0, b1, a1))
                gbm.faces.new((b0, c0, c1, b1))
                gbm.faces.new((c0, a0, a1, c1))
                bmesh.ops.recalc_face_normals(gbm, faces=gbm.faces)
                gm = bpy.data.meshes.new(f"{name}_gable_{sx:.2f}")
                gbm.to_mesh(gm)
                gbm.free()
                go = bpy.data.objects.new(f"{name}_gable_{sx:.2f}", gm)
                go.location = (cx, cy, base_z)
                link_obj(go, col)
                set_mat(go, gable_wall_mat)
                # Decorative dark-oak gable collar beam & king post
                add_box(col, f"{name}_gbeam_{sx:.2f}", (0.06, gd * 1.98, 0.05), (cx + sx, cy, base_z + 0.025), timber_mat, bevel=0.005)
                add_box(col, f"{name}_gking_{sx:.2f}", (0.06, 0.055, h * 0.96), (cx + sx, cy, base_z + h * 0.48), timber_mat, bevel=0.004)
        else:
            for sy in (-gd, gd):
                gbm = bmesh.new()
                y0, y1 = sy - th * 0.5, sy + th * 0.5
                a0, b0, c0 = gbm.verts.new((-gw, y0, 0.0)), gbm.verts.new((gw, y0, 0.0)), gbm.verts.new((0.0, y0, h + 0.035))
                a1, b1, c1 = gbm.verts.new((-gw, y1, 0.0)), gbm.verts.new((gw, y1, 0.0)), gbm.verts.new((0.0, y1, h + 0.035))
                gbm.faces.new((a0, b0, c0))
                gbm.faces.new((a1, c1, b1))
                gbm.faces.new((a0, b0, b1, a1))
                gbm.faces.new((b0, c0, c1, b1))
                gbm.faces.new((c0, a0, a1, c1))
                bmesh.ops.recalc_face_normals(gbm, faces=gbm.faces)
                gm = bpy.data.meshes.new(f"{name}_gable_{sy:.2f}")
                gbm.to_mesh(gm)
                gbm.free()
                go = bpy.data.objects.new(f"{name}_gable_{sy:.2f}", gm)
                go.location = (cx, cy, base_z)
                link_obj(go, col)
                set_mat(go, gable_wall_mat)
                add_box(col, f"{name}_gbeam_{sy:.2f}", (gw * 1.98, 0.06, 0.05), (cx, cy + sy, base_z + 0.025), timber_mat, bevel=0.005)
                add_box(col, f"{name}_gking_{sy:.2f}", (0.055, 0.06, h * 0.96), (cx, cy + sy, base_z + h * 0.48), timber_mat, bevel=0.004)

    # Visible oak rafters under eaves
    n_rafters = 5
    for i in range(n_rafters):
        t = (i / (n_rafters - 1)) - 0.5
        if ridge_axis == "x":
            rx = cx + t * (w + overhang * 0.8)
            add_box(col, f"{name}_raf_{i}", (0.045, hd * 1.98, 0.045), (rx, cy, base_z + 0.01), timber_mat, bevel=0.005)
        else:
            ry = cy + t * (d + overhang * 0.8)
            add_box(col, f"{name}_raf_{i}", (hw * 1.98, 0.045, 0.045), (cx, ry, base_z + 0.01), timber_mat, bevel=0.005)


def add_hip_roof(
    col: bpy.types.Collection,
    name: str,
    w: float,
    d: float,
    h: float,
    overhang: float,
    base_z: float,
    cx: float,
    cy: float,
    roof_mat: bpy.types.Material,
    timber_mat: bpy.types.Material,
) -> None:
    """Create a warm Roman hipped terracotta roof."""
    hw = w * 0.5 + overhang
    hd = d * 0.5 + overhang
    inset = min(hw, hd) * 0.72
    bm = bmesh.new()
    v0 = bm.verts.new((-hw, -hd, 0.0))
    v1 = bm.verts.new((hw, -hd, 0.0))
    v2 = bm.verts.new((hw, hd, 0.0))
    v3 = bm.verts.new((-hw, hd, 0.0))
    if hw >= hd:
        t0 = bm.verts.new((-(hw - inset), 0.0, h))
        t1 = bm.verts.new(((hw - inset), 0.0, h))
        bm.faces.new((v0, v1, t1, t0))
        bm.faces.new((v2, v3, t0, t1))
        bm.faces.new((v3, v0, t0))
        bm.faces.new((v1, v2, t1))
        ridge_sz = (max(0.10, (hw - inset) * 2.0 + 0.06), 0.075, 0.07)
    else:
        t0 = bm.verts.new((0.0, -(hd - inset), h))
        t1 = bm.verts.new((0.0, (hd - inset), h))
        bm.faces.new((v3, v0, t0, t1))
        bm.faces.new((v1, v2, t1, t0))
        bm.faces.new((v0, v1, t0))
        bm.faces.new((v2, v3, t1))
        ridge_sz = (0.075, max(0.10, (hd - inset) * 2.0 + 0.06), 0.07)
    bm.faces.new((v3, v2, v1, v0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (cx, cy, base_z)
    link_obj(obj, col)
    set_mat(obj, roof_mat)
    bevel_obj(obj, 0.015, 2)

    add_box(col, f"{name}_ridge", ridge_sz, (cx, cy, base_z + h + 0.015), roof_mat, bevel=0.014)
    add_box(col, f"{name}_trim", (hw * 2.0, hd * 2.0, 0.05), (cx, cy, base_z + 0.01), timber_mat, bevel=0.008)


def add_timber_frame(
    col: bpy.types.Collection,
    name: str,
    w: float,
    d: float,
    h: float,
    base_z: float,
    cx: float,
    cy: float,
    timber_mat: bpy.types.Material,
    mid_beam: bool = True,
) -> None:
    """Add crisp dark-oak corner posts and horizontal sill/plate beams around a wall volume."""
    p = 0.055
    hw, hd = w * 0.5, d * 0.5
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(col, f"{name}_post_{sx}_{sy}", (p, p, h + 0.02), (cx + sx * hw, cy + sy * hd, base_z + h * 0.5), timber_mat, bevel=0.006)
    z_levels = [base_z + 0.03, base_z + h - 0.03]
    if mid_beam and h > 0.45:
        z_levels.append(base_z + h * 0.52)
    for idx, zl in enumerate(z_levels):
        add_box(col, f"{name}_bx0_{idx}", (w + p * 1.1, p * 0.85, p * 0.82), (cx, cy - hd, zl), timber_mat, bevel=0.005)
        add_box(col, f"{name}_bx1_{idx}", (w + p * 1.1, p * 0.85, p * 0.82), (cx, cy + hd, zl), timber_mat, bevel=0.005)
        add_box(col, f"{name}_by0_{idx}", (p * 0.85, d + p * 1.1, p * 0.82), (cx + hw, cy, zl), timber_mat, bevel=0.005)
        add_box(col, f"{name}_by1_{idx}", (p * 0.85, d + p * 1.1, p * 0.82), (cx - hw, cy, zl), timber_mat, bevel=0.005)


def add_door(
    col: bpy.types.Collection,
    name: str,
    pos: Tuple[float, float, float],
    side: str,
    frame_mat: bpy.types.Material,
    leaf_mat: bpy.types.Material,
    dark_mat: bpy.types.Material,
    w: float = 0.24,
    h: float = 0.36,
    is_open: bool = False,
) -> None:
    """Create a recessed timber arched/framed doorway with stone threshold step."""
    x, y, z = pos
    z = max(z, 0.14)  # sit cleanly above stepped stone plinth
    if side == "sw":
        # Facing -Y
        add_box(col, f"{name}_step", (w + 0.14, 0.16, 0.08), (x, y - 0.06, 0.075), frame_mat, bevel=0.012)
        add_box(col, f"{name}_frame_l", (0.048, 0.08, h), (x - w * 0.5, y - 0.025, z + h * 0.5), frame_mat, bevel=0.008)
        add_box(col, f"{name}_frame_r", (0.048, 0.08, h), (x + w * 0.5, y - 0.025, z + h * 0.5), frame_mat, bevel=0.008)
        add_box(col, f"{name}_lintel", (w + 0.10, 0.09, 0.06), (x, y - 0.028, z + h + 0.01), frame_mat, bevel=0.012)
        if is_open:
            add_box(col, f"{name}_recess", (w * 0.9, 0.04, h * 0.95), (x, y - 0.005, z + h * 0.48), dark_mat, bevel=0.0)
            add_box(
                col, f"{name}_leaf", (w * 0.9, 0.032, h * 0.94),
                (x - w * 0.42, y - w * 0.38, z + h * 0.47), leaf_mat,
                rot=(0.0, 0.0, math.radians(-62.0)), bevel=0.005,
            )
        else:
            add_box(col, f"{name}_leaf", (w * 0.92, 0.042, h * 0.96), (x, y - 0.016, z + h * 0.48), leaf_mat, bevel=0.005)
    else:
        # Facing +X
        add_box(col, f"{name}_step", (0.16, w + 0.14, 0.08), (x + 0.06, y, 0.075), frame_mat, bevel=0.012)
        add_box(col, f"{name}_frame_l", (0.08, 0.048, h), (x + 0.025, y - w * 0.5, z + h * 0.5), frame_mat, bevel=0.008)
        add_box(col, f"{name}_frame_r", (0.08, 0.048, h), (x + 0.025, y + w * 0.5, z + h * 0.5), frame_mat, bevel=0.008)
        add_box(col, f"{name}_lintel", (0.09, w + 0.10, 0.06), (x + 0.028, y, z + h + 0.01), frame_mat, bevel=0.012)
        if is_open:
            add_box(col, f"{name}_recess", (0.04, w * 0.9, h * 0.95), (x + 0.005, y, z + h * 0.48), dark_mat, bevel=0.0)
            add_box(
                col, f"{name}_leaf", (0.032, w * 0.9, h * 0.94),
                (x + w * 0.38, y - w * 0.42, z + h * 0.47), leaf_mat,
                rot=(0.0, 0.0, math.radians(62.0)), bevel=0.005,
            )
        else:
            add_box(col, f"{name}_leaf", (0.042, w * 0.92, h * 0.96), (x + 0.016, y, z + h * 0.48), leaf_mat, bevel=0.005)


def add_window(
    col: bpy.types.Collection,
    name: str,
    pos: Tuple[float, float, float],
    side: str,
    frame_mat: bpy.types.Material,
    glass_mat: bpy.types.Material,
    shutter_mat: Optional[bpy.types.Material] = None,
    w: float = 0.16,
    h: float = 0.18,
) -> None:
    x, y, z = pos
    if side == "sw":
        add_box(col, f"{name}_glass", (w, 0.03, h), (x, y - 0.006, z), glass_mat, bevel=0.0)
        add_box(col, f"{name}_sill", (w + 0.06, 0.06, 0.032), (x, y - 0.02, z - h * 0.5 - 0.01), frame_mat, bevel=0.005)
        add_box(col, f"{name}_head", (w + 0.05, 0.05, 0.028), (x, y - 0.016, z + h * 0.5 + 0.01), frame_mat, bevel=0.005)
        add_box(col, f"{name}_mull", (0.018, 0.04, h), (x, y - 0.014, z), frame_mat, bevel=0.0)
        if shutter_mat:
            for sx in (-1, 1):
                add_box(col, f"{name}_sh_{sx}", (w * 0.42, 0.024, h), (x + sx * (w * 0.72), y - 0.018, z), shutter_mat, bevel=0.004)
    else:
        add_box(col, f"{name}_glass", (0.03, w, h), (x + 0.006, y, z), glass_mat, bevel=0.0)
        add_box(col, f"{name}_sill", (0.06, w + 0.06, 0.032), (x + 0.02, y, z - h * 0.5 - 0.01), frame_mat, bevel=0.005)
        add_box(col, f"{name}_head", (0.05, w + 0.05, 0.028), (x + 0.016, y, z + h * 0.5 + 0.01), frame_mat, bevel=0.005)
        add_box(col, f"{name}_mull", (0.04, 0.018, h), (x + 0.014, y, z), frame_mat, bevel=0.0)
        if shutter_mat:
            for sy in (-1, 1):
                add_box(col, f"{name}_sh_{sy}", (0.024, w * 0.42, h), (x + 0.018, y + sy * (w * 0.72), z), shutter_mat, bevel=0.004)


def add_chimney(
    col: bpy.types.Collection,
    name: str,
    loc: Tuple[float, float, float],
    height: float,
    stone_mat: bpy.types.Material,
    brick_mat: bpy.types.Material,
) -> Tuple[float, float, float]:
    x, y, z = loc
    add_box(col, f"{name}_shaft", (0.18, 0.18, height), (x, y, z + height * 0.5), stone_mat, bevel=0.014)
    add_box(col, f"{name}_cap", (0.24, 0.24, 0.055), (x, y, z + height + 0.02), brick_mat, bevel=0.01)
    flue_mat = bpy.data.materials.get("Mat_dark_void")
    if flue_mat is None:
        flue_mat = bpy.data.materials.new("Mat_dark_void")
        flue_mat.use_nodes = True
        bsdf = flue_mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (0.04, 0.025, 0.018, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.96
    add_box(col, f"{name}_flue", (0.11, 0.11, 0.018), (x, y, z + height + 0.044), flue_mat, bevel=0.0)
    return (x, y, z + height + 0.05)


def add_crenel_ring(
    col: bpy.types.Collection,
    name: str,
    w: float,
    d: float,
    z: float,
    cx: float,
    cy: float,
    stone_mat: bpy.types.Material,
    merlon_h: float = 0.13,
    merlon_w: float = 0.14,
) -> None:
    """Add medieval crenellations around top perimeter of a wall or keep."""
    hw, hd = w * 0.5, d * 0.5
    thick = 0.09
    nx = max(3, int(round(w / (merlon_w * 1.9))))
    ny = max(3, int(round(d / (merlon_w * 1.9))))
    for i in range(nx):
        px = cx - hw + merlon_w * 0.6 + (w - merlon_w * 1.2) * (i / max(1, nx - 1))
        for sy in (-1, 1):
            add_box(col, f"{name}_mx_{sy}_{i}", (merlon_w, thick, merlon_h), (px, cy + sy * (hd - thick * 0.4), z + merlon_h * 0.5), stone_mat, bevel=0.01)
    for j in range(ny):
        py = cy - hd + merlon_w * 0.6 + (d - merlon_w * 1.2) * (j / max(1, ny - 1))
        for sx in (-1, 1):
            add_box(col, f"{name}_my_{sx}_{j}", (thick, merlon_w, merlon_h), (cx + sx * (hw - thick * 0.4), py, z + merlon_h * 0.5), stone_mat, bevel=0.01)


def add_yard_pad(
    col: bpy.types.Collection,
    w: float,
    d: float,
    mat: bpy.types.Material,
    border_mat: bpy.types.Material,
) -> None:
    add_box(col, "YardPad", (w, d, 0.055), (0.0, 0.0, 0.024), mat, bevel=0.022)
    add_box(col, "YardCurb", (w + 0.08, d + 0.08, 0.032), (0.0, 0.0, 0.012), border_mat, bevel=0.012)


# ── Courtyard Storytelling Props ─────────────────────────────────────────────

def add_barrel(col, name, loc, plank_mat, iron_mat, scale=1.0):
    x, y, z = loc
    h = 0.22 * scale
    add_cyl(col, f"{name}_body", 0.08 * scale, 0.08 * scale, h, (x, y, z + h * 0.5), plank_mat, verts=12)
    for dz in (-0.06, 0.06):
        add_cyl(col, f"{name}_band_{dz}", 0.086 * scale, 0.086 * scale, 0.02 * scale, (x, y, z + h * 0.5 + dz * scale), iron_mat, verts=12)


def add_log_stack(col, name, loc, bark_mat, cut_mat, count=6):
    x, y, z = loc
    rows = [(0, 3), (0.075, 2), (0.15, 1)]
    idx = 0
    for dz, n in rows:
        for i in range(n):
            if idx >= count:
                return
            ly = y + (i - (n - 1) * 0.5) * 0.095
            add_cyl(col, f"{name}_{idx}", 0.046, 0.043, 0.44, (x, ly, z + 0.048 + dz), bark_mat, verts=10, rot=(0.0, math.pi * 0.5, 0.0))
            add_cyl(col, f"{name}_e_{idx}", 0.041, 0.041, 0.45, (x, ly, z + 0.048 + dz), cut_mat, verts=10, rot=(0.0, math.pi * 0.5, 0.0))
            idx += 1


def add_planks_stack(col, name, loc, plank_mat):
    x, y, z = loc
    for i in range(4):
        for j in range(3):
            add_box(
                col, f"{name}_{i}_{j}", (0.42, 0.09, 0.032),
                (x, y + (j - 1) * 0.11, z + 0.02 + i * 0.038),
                plank_mat, rot=(0.0, 0.0, 0.04 if i % 2 else -0.02), bevel=0.004,
            )


def add_chopping_block(col, name, loc, bark_mat, cut_mat, steel_mat):
    x, y, z = loc
    add_cyl(col, f"{name}_stump", 0.11, 0.10, 0.18, (x, y, z + 0.09), bark_mat, verts=12)
    add_cyl(col, f"{name}_top", 0.095, 0.095, 0.02, (x, y, z + 0.18), cut_mat, verts=12)
    # Embedded axe handle + blade
    add_box(col, f"{name}_axe_h", (0.025, 0.025, 0.24), (x + 0.03, y, z + 0.29), cut_mat, rot=(0.0, math.radians(-28.0), 0.2), bevel=0.004)
    add_box(col, f"{name}_axe_b", (0.075, 0.016, 0.06), (x - 0.01, y, z + 0.20), steel_mat, rot=(0.0, math.radians(-18.0), 0.2), bevel=0.004)


def add_hay_bale(col, name, loc, thatch_mat, scale=1.0):
    x, y, z = loc
    add_cyl(col, name, 0.11 * scale, 0.11 * scale, 0.22 * scale, (x, y, z + 0.11 * scale), thatch_mat, verts=12, rot=(math.pi * 0.5, 0.0, 0.2))


def add_flour_sacks(col, name, loc, canvas_mat):
    x, y, z = loc
    coords = [(0.0, 0.0, 0.09), (0.14, -0.04, 0.085), (0.06, 0.11, 0.085), (0.06, 0.01, 0.22)]
    for i, (dx, dy, dz) in enumerate(coords):
        add_sphere(col, f"{name}_{i}", 0.095, (x + dx, y + dy, z + dz), canvas_mat, scale=(0.95, 0.85, 1.15))


def add_farm_cart(col, name, loc, plank_mat, timber_mat, thatch_mat):
    x, y, z = loc
    add_box(col, f"{name}_bed", (0.38, 0.24, 0.05), (x, y, z + 0.14), plank_mat, bevel=0.006)
    for sy in (-0.11, 0.11):
        add_box(col, f"{name}_rail_{sy}", (0.38, 0.03, 0.09), (x, y + sy, z + 0.20), timber_mat, bevel=0.004)
        add_cyl(col, f"{name}_wh_{sy}", 0.10, 0.10, 0.035, (x, y + sy * 1.25, z + 0.10), timber_mat, verts=14, rot=(math.pi * 0.5, 0.0, 0.0))
    add_box(col, f"{name}_hay", (0.30, 0.18, 0.11), (x, y, z + 0.23), thatch_mat, bevel=0.025)
    add_box(col, f"{name}_pole", (0.28, 0.03, 0.03), (x - 0.30, y, z + 0.13), timber_mat, rot=(0.0, 0.12, 0.0), bevel=0.004)


def add_flower_box(col, name, loc, plank_mat, foliage_mat, red_mat, yel_mat, side="sw"):
    x, y, z = loc
    sz = (0.19, 0.07, 0.065) if side == "sw" else (0.07, 0.19, 0.065)
    add_box(col, f"{name}_box", sz, (x, y, z), plank_mat, bevel=0.006)
    for i in (-0.05, 0.0, 0.05):
        ox, oy = (i, 0.0) if side == "sw" else (0.0, i)
        add_sphere(col, f"{name}_leaf_{i}", 0.038, (x + ox, y + oy, z + 0.045), foliage_mat)
        fmat = red_mat if abs(i) > 0.01 else yel_mat
        add_sphere(col, f"{name}_fl_{i}", 0.02, (x + ox, y + oy, z + 0.07), fmat)


def add_nursery_beds(col, name, loc, plank_mat, earth_mat, foliage_mat):
    x, y, z = loc
    for b in range(2):
        by = y + (b - 0.5) * 0.26
        add_box(col, f"{name}_frame_{b}", (0.48, 0.19, 0.06), (x, by, z + 0.03), plank_mat, bevel=0.006)
        add_box(col, f"{name}_soil_{b}", (0.42, 0.14, 0.055), (x, by, z + 0.038), earth_mat, bevel=0.004)
        for s in range(4):
            sx = x - 0.15 + s * 0.10
            add_cyl(col, f"{name}_stem_{b}_{s}", 0.008, 0.006, 0.09, (sx, by, z + 0.09), plank_mat, verts=6)
            add_sphere(col, f"{name}_crown_{b}_{s}", 0.038, (sx, by, z + 0.135), foliage_mat, scale=(1.0, 1.0, 1.25))


def add_jib_crane(col, name, loc, timber_mat, iron_mat, stone_mat):
    x, y, z = loc
    add_box(col, f"{name}_mast", (0.08, 0.08, 0.78), (x, y, z + 0.39), timber_mat, bevel=0.008)
    add_box(col, f"{name}_arm", (0.58, 0.06, 0.06), (x + 0.22, y, z + 0.72), timber_mat, rot=(0.0, math.radians(-16.0), 0.0), bevel=0.006)
    add_box(col, f"{name}_strut", (0.36, 0.045, 0.045), (x + 0.13, y, z + 0.56), timber_mat, rot=(0.0, math.radians(-45.0), 0.0), bevel=0.004)
    add_cyl(col, f"{name}_rope", 0.009, 0.009, 0.42, (x + 0.46, y, z + 0.56), iron_mat, verts=6)
    add_box(col, f"{name}_block", (0.16, 0.14, 0.12), (x + 0.46, y, z + 0.30), stone_mat, bevel=0.012)


def add_stone_blocks(col, name, loc, stone_mat):
    x, y, z = loc
    add_box(col, f"{name}_0", (0.20, 0.16, 0.14), (x, y, z + 0.07), stone_mat, bevel=0.012)
    add_box(col, f"{name}_1", (0.18, 0.15, 0.13), (x + 0.21, y - 0.04, z + 0.065), stone_mat, rot=(0.0, 0.0, 0.15), bevel=0.012)
    add_box(col, f"{name}_2", (0.16, 0.14, 0.12), (x + 0.08, y + 0.02, z + 0.19), stone_mat, rot=(0.0, 0.0, -0.18), bevel=0.012)


def add_bread_oven(col, name, loc, brick_mat, stone_mat, dark_mat, fire_mat) -> Tuple[float, float, float]:
    x, y, z = loc
    add_box(col, f"{name}_base", (0.42, 0.38, 0.28), (x, y, z + 0.14), stone_mat, bevel=0.015)
    add_sphere(col, f"{name}_dome", 0.20, (x, y, z + 0.30), brick_mat, scale=(1.05, 0.98, 0.92), u=16, v=12)
    # Recessed oven mouth facing -Y
    add_box(col, f"{name}_arch", (0.18, 0.08, 0.18), (x, y - 0.18, z + 0.33), stone_mat, bevel=0.012)
    add_box(col, f"{name}_mouth", (0.12, 0.05, 0.13), (x, y - 0.20, z + 0.32), dark_mat, bevel=0.005)
    add_sphere(col, f"{name}_glow", 0.055, (x, y - 0.18, z + 0.30), fire_mat, scale=(1.1, 0.6, 0.85))
    return (x, y - 0.22, z + 0.31)


def add_banner_pole(col, name, loc, timber_mat, gold_mat) -> Tuple[float, float, float]:
    x, y, z = loc
    add_cyl(col, f"{name}_pole", 0.02, 0.016, 0.56, (x, y, z + 0.28), timber_mat, verts=8)
    add_sphere(col, f"{name}_finial", 0.036, (x, y, z + 0.57), gold_mat)
    return (x, y, z + 0.38)
