"""
Studio Asset Pipeline v4 — Reusable UV-Mapped Architectural Primitives & Props

Crafts warm, chunky, stylized Settlers-IV Mediterranean geometry with world-scale
UVs, slope-aligned roof tiling, overlapping terracotta ridge caps, beveled
edges, stone quoins, diagonal half-timber braces, arched iron-hinged doors,
organic ground aprons, and rich courtyard storytelling props.
"""

from __future__ import annotations

import math
from typing import Optional, Sequence, Tuple

import bmesh
import bpy
from mathutils import Euler, Vector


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


# ── Deterministic UV Projection Helpers ──────────────────────────────────────

def _apply_box_uvs(
    bm: bmesh.types.BMesh,
    scale_u: float = 1.0,
    scale_v: float = 1.0,
    grain_along_longest: bool = False,
    sz: Optional[Tuple[float, float, float]] = None,
) -> None:
    """Assign clean world-scale box UVs so planks, bricks, and beams never stretch or tilt."""
    uv_layer = bm.loops.layers.uv.verify()
    dom = -1
    if grain_along_longest and sz is not None:
        max_dim = max(sz)
        min_dim = max(1e-4, min(sz))
        if max_dim / min_dim >= 1.7:
            dom = sz.index(max_dim)

    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if dom >= 0:
            n_dom = (ax, ay, az)[dom]
            if n_dom < 0.7:
                # Choose the non-dominant axis that lies most in the face plane
                others = [i for i in (0, 1, 2) if i != dom]
                in_plane = min(others, key=lambda i: (ax, ay, az)[i])
                for loop in f.loops:
                    co = loop.vert.co
                    loop[uv_layer].uv = (co[dom] * scale_u, co[in_plane] * scale_v)
                continue
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * scale_u, co.y * scale_v)
            elif ay >= ax:
                loop[uv_layer].uv = (co.x * scale_u, co.z * scale_v)
            else:
                loop[uv_layer].uv = (co.y * scale_u, co.z * scale_v)


def _apply_cyl_uvs(bm: bmesh.types.BMesh, r_avg: float, height: float, v_scale: float = 1.0) -> None:
    """Assign seam-safe cylindrical wrap UVs on sides and planar UVs on caps."""
    uv_layer = bm.loops.layers.uv.verify()
    circ = max(0.45, 2.0 * math.pi * max(0.05, r_avg))
    h_scale = v_scale if height > 0.01 else 1.0
    for f in bm.faces:
        if abs(f.normal.z) >= 0.72:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * 1.1, co.y * 1.1)
        else:
            angs = [math.atan2(lp.vert.co.y, lp.vert.co.x) for lp in f.loops]
            wrap_fix = (max(angs) - min(angs)) > math.pi
            for lp, ang in zip(f.loops, angs):
                a = ang + 2.0 * math.pi if (wrap_fix and ang < 0.0) else ang
                u = (a / (2.0 * math.pi)) * circ
                v = (lp.vert.co.z + height * 0.5) * h_scale
                lp[uv_layer].uv = (u, v)


def _apply_slope_uvs(bm: bmesh.types.BMesh, tile_scale_u: float = 0.90, tile_scale_v: float = 0.96) -> None:
    """Project UVs straight along every roof face: U along horizontal eave, V straight up-slope."""
    uv_layer = bm.loops.layers.uv.verify()
    up = Vector((0.0, 0.0, 1.0))
    for f in bm.faces:
        n = f.normal
        if 0.20 < abs(n.z) < 0.98:
            e = n.cross(up)
            if e.length < 1e-4:
                e = Vector((1.0, 0.0, 0.0))
            else:
                e.normalize()
            s = e.cross(n)
            s.normalize()
            if s.z < 0.0:
                s = -s
            for lp in f.loops:
                co = lp.vert.co
                lp[uv_layer].uv = (co.dot(e) * tile_scale_u, co.dot(s) * tile_scale_v)
        else:
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for lp in f.loops:
                co = lp.vert.co
                if az >= ax and az >= ay:
                    lp[uv_layer].uv = (co.x, co.y)
                elif ay >= ax:
                    lp[uv_layer].uv = (co.x, co.z)
                else:
                    lp[uv_layer].uv = (co.y, co.z)


# ── Core Solid Primitives ────────────────────────────────────────────────────

def add_box(
    col: bpy.types.Collection,
    name: str,
    size: Tuple[float, float, float],
    loc: Tuple[float, float, float],
    mat: bpy.types.Material,
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.016,
    grain_along_longest: bool = True,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
    bm.normal_update()
    _apply_box_uvs(bm, grain_along_longest=grain_along_longest, sz=size)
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
    v_scale: float = 1.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=r1, radius2=r2, depth=depth)
    bm.normal_update()
    _apply_cyl_uvs(bm, (r1 + r2) * 0.5, depth, v_scale=v_scale)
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
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=radius)
    for vert in bm.verts:
        vert.co.x *= scale[0]
        vert.co.y *= scale[1]
        vert.co.z *= scale[2]
    bm.normal_update()
    _apply_box_uvs(bm, 1.2, 1.2)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    link_obj(obj, col)
    set_mat(obj, mat)
    return obj


# ── Roofs (Slope-Aligned Terracotta UVs + Segmented Ridge Tiles) ─────────────

def _add_ridge_caps(
    col: bpy.types.Collection,
    name: str,
    length: float,
    cx: float,
    cy: float,
    z: float,
    ridge_axis: str,
    roof_mat: bpy.types.Material,
) -> None:
    """Create chunky overlapping terracotta imbrex ridge tiles along a roof crest."""
    n = max(4, int(round(length / 0.14)))
    seg_len = length / n
    for i in range(n):
        t = -length * 0.5 + (i + 0.5) * seg_len
        r_off = 0.008 if (i % 2 == 0) else 0.0
        if ridge_axis == "x":
            add_cyl(
                col, f"{name}_rcap_{i}", 0.056 + r_off, 0.048 + r_off, seg_len * 1.12,
                (cx + t, cy, z + r_off * 0.6), roof_mat, verts=8, rot=(0.0, math.pi * 0.5, 0.0),
            )
        else:
            add_cyl(
                col, f"{name}_rcap_{i}", 0.056 + r_off, 0.048 + r_off, seg_len * 1.12,
                (cx, cy + t, z + r_off * 0.6), roof_mat, verts=8, rot=(math.pi * 0.5, 0.0, 0.0),
            )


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
    """Create a thick overhanging terracotta gable roof with slope-aligned UVs & ridge tiles."""
    hw = w * 0.5 + overhang
    hd = d * 0.5 + overhang
    thick = 0.058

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
        bm.faces.new((v[6], v[7], v[11], v[10]))
        bm.faces.new((v[9], v[10], v[11], v[8]))
        bm.faces.new((v[0], v[4], v[5], v[1]))
        bm.faces.new((v[3], v[2], v[5], v[4]))
        bm.faces.new((v[0], v[1], v[7], v[6]))
        bm.faces.new((v[2], v[3], v[9], v[8]))
        bm.faces.new((v[0], v[6], v[10], v[4]))
        bm.faces.new((v[4], v[10], v[9], v[3]))
        bm.faces.new((v[1], v[5], v[11], v[7]))
        bm.faces.new((v[5], v[2], v[8], v[11]))
        ridge_len = hw * 2.0 + 0.04
        slope_ang = math.atan2(h, hd)
        slope_len = math.hypot(hd, h)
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
        ridge_len = hd * 2.0 + 0.04
        slope_ang = math.atan2(h, hw)
        slope_len = math.hypot(hw, h)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    _apply_slope_uvs(bm, tile_scale_u=0.88, tile_scale_v=0.95)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (cx, cy, base_z)
    link_obj(obj, col)
    set_mat(obj, roof_mat)
    bevel_obj(obj, 0.010, 1)

    _add_ridge_caps(col, name, ridge_len, cx, cy, base_z + h + thick * 0.85, ridge_axis, roof_mat)

    # Oak bargeboards along gable outer edges for rich silhouette
    if ridge_axis == "x":
        for sx in (-hw + 0.01, hw - 0.01):
            add_box(
                col, f"{name}_barge_s_{sx:.2f}", (0.044, slope_len + 0.03, 0.052),
                (cx + sx, cy - hd * 0.5, base_z + h * 0.5 - 0.004),
                timber_mat, rot=(slope_ang, 0.0, 0.0), bevel=0.005,
            )
            add_box(
                col, f"{name}_barge_n_{sx:.2f}", (0.044, slope_len + 0.03, 0.052),
                (cx + sx, cy + hd * 0.5, base_z + h * 0.5 - 0.004),
                timber_mat, rot=(-slope_ang, 0.0, 0.0), bevel=0.005,
            )
    else:
        for sy in (-hd + 0.01, hd - 0.01):
            add_box(
                col, f"{name}_barge_w_{sy:.2f}", (slope_len + 0.03, 0.044, 0.052),
                (cx - hw * 0.5, cy + sy, base_z + h * 0.5 - 0.004),
                timber_mat, rot=(0.0, -slope_ang, 0.0), bevel=0.005,
            )
            add_box(
                col, f"{name}_barge_e_{sy:.2f}", (slope_len + 0.03, 0.044, 0.052),
                (cx + hw * 0.5, cy + sy, base_z + h * 0.5 - 0.004),
                timber_mat, rot=(0.0, slope_ang, 0.0), bevel=0.005,
            )

    # Solid closed gable triangle fill walls with clean UVs and king-post framing
    if gable_wall_mat is not None:
        gw, gd = w * 0.495, d * 0.495
        th = 0.05
        if ridge_axis == "x":
            for sx in (-gw, gw):
                gbm = bmesh.new()
                x0, x1 = sx - th * 0.5, sx + th * 0.5
                a0, b0, c0 = gbm.verts.new((x0, -gd, 0.0)), gbm.verts.new((x0, gd, 0.0)), gbm.verts.new((x0, 0.0, h + 0.048))
                a1, b1, c1 = gbm.verts.new((x1, -gd, 0.0)), gbm.verts.new((x1, gd, 0.0)), gbm.verts.new((x1, 0.0, h + 0.048))
                gbm.faces.new((a0, c0, b0))
                gbm.faces.new((a1, b1, c1))
                gbm.faces.new((a0, b0, b1, a1))
                gbm.faces.new((b0, c0, c1, b1))
                gbm.faces.new((c0, a0, a1, c1))
                bmesh.ops.recalc_face_normals(gbm, faces=gbm.faces)
                gbm.normal_update()
                _apply_box_uvs(gbm)
                gm = bpy.data.meshes.new(f"{name}_gable_{sx:.2f}")
                gbm.to_mesh(gm)
                gbm.free()
                go = bpy.data.objects.new(f"{name}_gable_{sx:.2f}", gm)
                go.location = (cx, cy, base_z)
                link_obj(go, col)
                set_mat(go, gable_wall_mat)
                add_box(col, f"{name}_gbeam_{sx:.2f}", (0.062, gd * 1.98, 0.05), (cx + sx, cy, base_z + 0.025), timber_mat, bevel=0.005)
                add_box(col, f"{name}_gking_{sx:.2f}", (0.062, 0.055, h * 0.94), (cx + sx, cy, base_z + h * 0.47), timber_mat, bevel=0.004)
                for sy_s in (-1, 1):
                    add_box(
                        col, f"{name}_gstr_{sx:.2f}_{sy_s}", (0.052, 0.036, gd * 0.56),
                        (cx + sx, cy + sy_s * gd * 0.28, base_z + h * 0.26),
                        timber_mat, rot=(sy_s * math.radians(40.0), 0.0, 0.0), bevel=0.004,
                    )
        else:
            for sy in (-gd, gd):
                gbm = bmesh.new()
                y0, y1 = sy - th * 0.5, sy + th * 0.5
                a0, b0, c0 = gbm.verts.new((-gw, y0, 0.0)), gbm.verts.new((gw, y0, 0.0)), gbm.verts.new((0.0, y0, h + 0.048))
                a1, b1, c1 = gbm.verts.new((-gw, y1, 0.0)), gbm.verts.new((gw, y1, 0.0)), gbm.verts.new((0.0, y1, h + 0.048))
                gbm.faces.new((a0, b0, c0))
                gbm.faces.new((a1, c1, b1))
                gbm.faces.new((a0, b0, b1, a1))
                gbm.faces.new((b0, c0, c1, b1))
                gbm.faces.new((c0, a0, a1, c1))
                bmesh.ops.recalc_face_normals(gbm, faces=gbm.faces)
                gbm.normal_update()
                _apply_box_uvs(gbm)
                gm = bpy.data.meshes.new(f"{name}_gable_{sy:.2f}")
                gbm.to_mesh(gm)
                gbm.free()
                go = bpy.data.objects.new(f"{name}_gable_{sy:.2f}", gm)
                go.location = (cx, cy, base_z)
                link_obj(go, col)
                set_mat(go, gable_wall_mat)
                add_box(col, f"{name}_gbeam_{sy:.2f}", (gw * 1.98, 0.062, 0.05), (cx, cy + sy, base_z + 0.025), timber_mat, bevel=0.005)
                add_box(col, f"{name}_gking_{sy:.2f}", (0.055, 0.062, h * 0.94), (cx, cy + sy, base_z + h * 0.47), timber_mat, bevel=0.004)
                for sx_s in (-1, 1):
                    add_box(
                        col, f"{name}_gstr_{sy:.2f}_{sx_s}", (0.036, 0.052, gw * 0.56),
                        (cx + sx_s * gw * 0.28, cy + sy, base_z + h * 0.26),
                        timber_mat, rot=(0.0, -sx_s * math.radians(40.0), 0.0), bevel=0.004,
                    )

    # Visible notched oak rafter tails under eaves
    n_rafters = 6
    for i in range(n_rafters):
        t = (i / (n_rafters - 1)) - 0.5
        if ridge_axis == "x":
            rx = cx + t * (w + overhang * 0.75)
            add_box(col, f"{name}_raf_{i}", (0.045, hd * 1.98, 0.046), (rx, cy, base_z + 0.008), timber_mat, bevel=0.005)
        else:
            ry = cy + t * (d + overhang * 0.75)
            add_box(col, f"{name}_raf_{i}", (hw * 1.98, 0.045, 0.046), (cx, ry, base_z + 0.008), timber_mat, bevel=0.005)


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
    """Create a warm Roman hipped terracotta roof with slope-aligned UVs & ridge tiles."""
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
        ridge_axis = "x"
        ridge_len = max(0.14, (hw - inset) * 2.0 + 0.06)
    else:
        t0 = bm.verts.new((0.0, -(hd - inset), h))
        t1 = bm.verts.new((0.0, (hd - inset), h))
        bm.faces.new((v3, v0, t0, t1))
        bm.faces.new((v1, v2, t1, t0))
        bm.faces.new((v0, v1, t0))
        bm.faces.new((v2, v3, t1))
        ridge_axis = "y"
        ridge_len = max(0.14, (hd - inset) * 2.0 + 0.06)
    bm.faces.new((v3, v2, v1, v0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    _apply_slope_uvs(bm, tile_scale_u=0.88, tile_scale_v=0.95)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (cx, cy, base_z)
    link_obj(obj, col)
    set_mat(obj, roof_mat)
    bevel_obj(obj, 0.012, 1)

    _add_ridge_caps(col, name, ridge_len, cx, cy, base_z + h + 0.012, ridge_axis, roof_mat)
    add_box(col, f"{name}_trim", (hw * 2.0, hd * 2.0, 0.05), (cx, cy, base_z + 0.01), timber_mat, bevel=0.008)


def add_lean_to_roof(
    col: bpy.types.Collection,
    name: str,
    w: float,
    d: float,
    z_low: float,
    z_high: float,
    cx: float,
    cy: float,
    roof_mat: bpy.types.Material,
    timber_mat: bpy.types.Material,
    slope_dir: str = "+x",
    thickness: float = 0.052,
) -> None:
    """Create a thick sloped lean-to/awning roof whose tiles always run straight down the pitch."""
    hw, hd = w * 0.5, d * 0.5
    if slope_dir == "+x":
        zs = (z_high, z_low, z_low, z_high)
    elif slope_dir == "-x":
        zs = (z_low, z_high, z_high, z_low)
    elif slope_dir == "-y":
        zs = (z_low, z_low, z_high, z_high)
    else:  # "+y"
        zs = (z_high, z_high, z_low, z_low)

    bm = bmesh.new()
    b0 = bm.verts.new((-hw, -hd, zs[0]))
    b1 = bm.verts.new((hw, -hd, zs[1]))
    b2 = bm.verts.new((hw, hd, zs[2]))
    b3 = bm.verts.new((-hw, hd, zs[3]))
    t0 = bm.verts.new((-hw, -hd, zs[0] + thickness))
    t1 = bm.verts.new((hw, -hd, zs[1] + thickness))
    t2 = bm.verts.new((hw, hd, zs[2] + thickness))
    t3 = bm.verts.new((-hw, hd, zs[3] + thickness))
    bm.faces.new((t0, t1, t2, t3))
    bm.faces.new((b3, b2, b1, b0))
    bm.faces.new((b0, b1, t1, t0))
    bm.faces.new((b1, b2, t2, t1))
    bm.faces.new((b2, b3, t3, t2))
    bm.faces.new((b3, b0, t0, t3))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    _apply_slope_uvs(bm, tile_scale_u=0.88, tile_scale_v=0.96)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (cx, cy, 0.0)
    link_obj(obj, col)
    set_mat(obj, roof_mat)
    bevel_obj(obj, 0.008, 1)

    # Low-eave fascia beam & visible rafters beneath
    if slope_dir in ("+x", "-x"):
        ex = cx + (hw - 0.015 if slope_dir == "+x" else -hw + 0.015)
        add_box(col, f"{name}_fascia", (0.04, d + 0.02, 0.055), (ex, cy, z_low - 0.012), timber_mat, bevel=0.005)
        ang = math.atan2(z_high - z_low, w) * (1.0 if slope_dir == "+x" else -1.0)
        span = math.hypot(w, z_high - z_low)
        for i in range(3):
            ry = cy + ((i / 2.0) - 0.5) * (d * 0.78)
            add_box(
                col, f"{name}_raf_{i}", (span * 0.96, 0.038, 0.038),
                (cx, ry, (z_low + z_high) * 0.5 - 0.042),
                timber_mat, rot=(0.0, ang, 0.0), bevel=0.004,
            )
    else:
        ey = cy + (-hd + 0.015 if slope_dir == "-y" else hd - 0.015)
        add_box(col, f"{name}_fascia", (w + 0.02, 0.04, 0.055), (cx, ey, z_low - 0.012), timber_mat, bevel=0.005)
        ang = math.atan2(z_high - z_low, d) * (-1.0 if slope_dir == "-y" else 1.0)
        span = math.hypot(d, z_high - z_low)
        for i in range(3):
            rx = cx + ((i / 2.0) - 0.5) * (w * 0.78)
            add_box(
                col, f"{name}_raf_{i}", (0.038, span * 0.96, 0.038),
                (rx, cy, (z_low + z_high) * 0.5 - 0.042),
                timber_mat, rot=(ang, 0.0, 0.0), bevel=0.004,
            )


# ── Framing, Masonry, Doors, Windows, Chimneys & Organic Yards ───────────────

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
    p = 0.056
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


def add_stone_quoins(
    col: bpy.types.Collection,
    name: str,
    w: float,
    d: float,
    h: float,
    base_z: float,
    cx: float,
    cy: float,
    stone_mat: bpy.types.Material,
    courses: int = 5,
) -> None:
    """Add alternating raised Roman limestone corner blocks up all 4 wall corners."""
    hw, hd = w * 0.5, d * 0.5
    ch = h / courses
    for i in range(courses):
        cz = base_z + (i + 0.5) * ch
        long_x = (i % 2 == 0)
        sx_sz = 0.14 if long_x else 0.095
        sy_sz = 0.095 if long_x else 0.14
        for sx in (-1, 1):
            for sy in (-1, 1):
                px = cx + sx * (hw - sx_sz * 0.5 + 0.018)
                py = cy + sy * (hd - sy_sz * 0.5 + 0.018)
                add_box(
                    col, f"{name}_{i}_{sx}_{sy}", (sx_sz, sy_sz, ch * 0.88),
                    (px, py, cz), stone_mat, bevel=0.009, grain_along_longest=False,
                )


def add_diagonal_braces(
    col: bpy.types.Collection,
    name: str,
    w: float,
    d: float,
    h: float,
    base_z: float,
    cx: float,
    cy: float,
    timber_mat: bpy.types.Material,
    faces: Sequence[str] = ("sw", "se"),
) -> None:
    """Add classic diagonal oak half-timber braces on visible facades."""
    hw, hd = w * 0.5, d * 0.5
    blen = min(w, d, h) * 0.44
    z_mid = base_z + h * 0.72
    if "sw" in faces:
        for sx in (-1, 1):
            add_box(
                col, f"{name}_sw_{sx}", (0.042, 0.042, blen),
                (cx + sx * (hw - blen * 0.34), cy - hd - 0.004, z_mid),
                timber_mat, rot=(0.0, sx * math.radians(42.0), 0.0), bevel=0.004,
            )
    if "se" in faces:
        for sy in (-1, 1):
            add_box(
                col, f"{name}_se_{sy}", (0.042, 0.042, blen),
                (cx + hw + 0.004, cy + sy * (hd - blen * 0.34), z_mid),
                timber_mat, rot=(-sy * math.radians(42.0), 0.0, 0.0), bevel=0.004,
            )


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
    """Create a recessed timber framed doorway with stone threshold step."""
    x, y, z = pos
    z = max(z, 0.14)
    if side == "sw":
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


def add_arched_door(
    col: bpy.types.Collection,
    name: str,
    pos: Tuple[float, float, float],
    side: str,
    stone_mat: bpy.types.Material,
    leaf_mat: bpy.types.Material,
    iron_mat: bpy.types.Material,
    dark_mat: bpy.types.Material,
    w: float = 0.24,
    h: float = 0.36,
) -> None:
    """Create a Roman stone-voussoir arched doorway with plank leaf, iron strap hinges & ring handle."""
    x, y, z = pos
    z = max(z, 0.13)
    arch_z = z + h * 0.72
    if side == "sw":
        add_box(col, f"{name}_step", (w + 0.16, 0.18, 0.075), (x, y - 0.07, 0.072), stone_mat, bevel=0.012)
        add_box(col, f"{name}_jamb_l", (0.056, 0.09, h * 0.74), (x - w * 0.52, y - 0.028, z + h * 0.37), stone_mat, bevel=0.008)
        add_box(col, f"{name}_jamb_r", (0.056, 0.09, h * 0.74), (x + w * 0.52, y - 0.028, z + h * 0.37), stone_mat, bevel=0.008)
        add_box(col, f"{name}_leaf", (w * 0.96, 0.044, h * 0.92), (x, y - 0.018, z + h * 0.46), leaf_mat, bevel=0.005)
        add_box(col, f"{name}_arch_dark", (w * 0.98, 0.036, 0.06), (x, y - 0.012, z + h * 0.94), dark_mat, bevel=0.0)
        # 5 stone voussoirs forming Roman arch crown
        for i in range(5):
            ang = math.radians(-68.0 + i * 34.0)
            vx = x + math.sin(ang) * (w * 0.52)
            vz = arch_z + math.cos(ang) * (w * 0.42) + 0.04
            add_box(col, f"{name}_vous_{i}", (0.072, 0.098, 0.062), (vx, y - 0.030, vz), stone_mat, rot=(0.0, ang, 0.0), bevel=0.007)
        # Forged-iron strap hinges & ring pull
        for hz in (z + h * 0.25, z + h * 0.62):
            add_box(col, f"{name}_hinge_{hz:.2f}", (w * 0.62, 0.016, 0.024), (x - w * 0.14, y - 0.044, hz), iron_mat, bevel=0.003)
        add_cyl(col, f"{name}_ring", 0.022, 0.022, 0.016, (x + w * 0.26, y - 0.048, z + h * 0.40), iron_mat, verts=8, rot=(math.pi * 0.5, 0.0, 0.0))
    else:
        add_box(col, f"{name}_step", (0.18, w + 0.16, 0.075), (x + 0.07, y, 0.072), stone_mat, bevel=0.012)
        add_box(col, f"{name}_jamb_l", (0.09, 0.056, h * 0.74), (x + 0.028, y - w * 0.52, z + h * 0.37), stone_mat, bevel=0.008)
        add_box(col, f"{name}_jamb_r", (0.09, 0.056, h * 0.74), (x + 0.028, y + w * 0.52, z + h * 0.37), stone_mat, bevel=0.008)
        add_box(col, f"{name}_leaf", (0.044, w * 0.96, h * 0.92), (x + 0.018, y, z + h * 0.46), leaf_mat, bevel=0.005)
        for i in range(5):
            ang = math.radians(-68.0 + i * 34.0)
            vy = y + math.sin(ang) * (w * 0.52)
            vz = arch_z + math.cos(ang) * (w * 0.42) + 0.04
            add_box(col, f"{name}_vous_{i}", (0.098, 0.072, 0.062), (x + 0.030, vy, vz), stone_mat, rot=(-ang, 0.0, 0.0), bevel=0.007)
        for hz in (z + h * 0.25, z + h * 0.62):
            add_box(col, f"{name}_hinge_{hz:.2f}", (0.016, w * 0.62, 0.024), (x + 0.044, y - w * 0.14, hz), iron_mat, bevel=0.003)
        add_cyl(col, f"{name}_ring", 0.022, 0.022, 0.016, (x + 0.048, y + w * 0.26, z + h * 0.40), iron_mat, verts=8, rot=(0.0, math.pi * 0.5, 0.0))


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
        add_box(col, f"{name}_sill", (w + 0.07, 0.068, 0.034), (x, y - 0.022, z - h * 0.5 - 0.01), frame_mat, bevel=0.005)
        add_box(col, f"{name}_head", (w + 0.06, 0.056, 0.032), (x, y - 0.018, z + h * 0.5 + 0.01), frame_mat, bevel=0.005)
        add_box(col, f"{name}_mull", (0.018, 0.042, h), (x, y - 0.015, z), frame_mat, bevel=0.0)
        add_box(col, f"{name}_trans", (w, 0.042, 0.016), (x, y - 0.015, z), frame_mat, bevel=0.0)
        if shutter_mat:
            for sx in (-1, 1):
                add_box(col, f"{name}_sh_{sx}", (w * 0.42, 0.026, h), (x + sx * (w * 0.72), y - 0.020, z), shutter_mat, bevel=0.004)
    else:
        add_box(col, f"{name}_glass", (0.03, w, h), (x + 0.006, y, z), glass_mat, bevel=0.0)
        add_box(col, f"{name}_sill", (0.068, w + 0.07, 0.034), (x + 0.022, y, z - h * 0.5 - 0.01), frame_mat, bevel=0.005)
        add_box(col, f"{name}_head", (0.056, w + 0.06, 0.032), (x + 0.018, y, z + h * 0.5 + 0.01), frame_mat, bevel=0.005)
        add_box(col, f"{name}_mull", (0.042, 0.018, h), (x + 0.015, y, z), frame_mat, bevel=0.0)
        add_box(col, f"{name}_trans", (0.042, w, 0.016), (x + 0.015, y, z), frame_mat, bevel=0.0)
        if shutter_mat:
            for sy in (-1, 1):
                add_box(col, f"{name}_sh_{sy}", (0.026, w * 0.42, h), (x + 0.020, y + sy * (w * 0.72), z), shutter_mat, bevel=0.004)


def add_chimney(
    col: bpy.types.Collection,
    name: str,
    loc: Tuple[float, float, float],
    height: float,
    stone_mat: bpy.types.Material,
    brick_mat: bpy.types.Material,
) -> Tuple[float, float, float]:
    x, y, z = loc
    add_box(col, f"{name}_shaft", (0.19, 0.19, height), (x, y, z + height * 0.5), stone_mat, bevel=0.014, grain_along_longest=False)
    add_box(col, f"{name}_neck", (0.22, 0.22, 0.04), (x, y, z + height - 0.02), brick_mat, bevel=0.008)
    add_box(col, f"{name}_cap", (0.25, 0.25, 0.055), (x, y, z + height + 0.022), brick_mat, bevel=0.01)
    flue_mat = bpy.data.materials.get("Mat_dark_void")
    if flue_mat is None:
        flue_mat = bpy.data.materials.new("Mat_dark_void")
        flue_mat.use_nodes = True
        bsdf = flue_mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (0.04, 0.025, 0.018, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.96
    add_box(col, f"{name}_flue", (0.11, 0.11, 0.02), (x, y, z + height + 0.048), flue_mat, bevel=0.0)
    return (x, y, z + height + 0.055)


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
            add_box(col, f"{name}_mx_{sy}_{i}", (merlon_w, thick, merlon_h), (px, cy + sy * (hd - thick * 0.4), z + merlon_h * 0.5), stone_mat, bevel=0.01, grain_along_longest=False)
    for j in range(ny):
        py = cy - hd + merlon_w * 0.6 + (d - merlon_w * 1.2) * (j / max(1, ny - 1))
        for sx in (-1, 1):
            add_box(col, f"{name}_my_{sx}_{j}", (thick, merlon_w, merlon_h), (cx + sx * (hw - thick * 0.4), py, z + merlon_h * 0.5), stone_mat, bevel=0.01, grain_along_longest=False)


def add_yard_pad(
    col: bpy.types.Collection,
    w: float,
    d: float,
    mat: bpy.types.Material,
    border_mat: bpy.types.Material,
) -> None:
    """Legacy rectangular yard helper (kept for compatibility)."""
    add_box(col, "YardPad", (w, d, 0.055), (0.0, 0.0, 0.024), mat, bevel=0.022, grain_along_longest=False)
    add_box(col, "YardCurb", (w + 0.08, d + 0.08, 0.032), (0.0, 0.0, 0.012), border_mat, bevel=0.012, grain_along_longest=False)


def _add_grass_tuft(col, name, loc, grass_mat, scale=1.0, seed=0):
    x, y, z = loc
    for b in range(4):
        ang = seed * 1.1 + b * (math.pi * 0.5) + 0.3
        ox = math.cos(ang) * 0.025 * scale
        oy = math.sin(ang) * 0.025 * scale
        tilt = math.radians(24.0 + (b % 2) * 14.0)
        blade = add_box(
            col, f"{name}_{b}", (0.016 * scale, 0.007 * scale, 0.072 * scale),
            (x + ox, y + oy, z + 0.026 * scale), grass_mat,
            rot=(math.sin(ang) * tilt, -math.cos(ang) * tilt, ang), bevel=0.002,
        )
        blade.visible_shadow = False


def add_organic_yard(
    col: bpy.types.Collection,
    w: float,
    d: float,
    yard_mat: bpy.types.Material,
    stone_mat: bpy.types.Material,
    grass_mat: bpy.types.Material,
    style: str = "rural",
    seed: int = 0,
) -> None:
    """
    Create a smooth 5-ring tapered earth/cobble apron with vertex attribute `YardRadial`
    so Cycles feathers outer alpha seamlessly to 0 with zero hard curb or slab shadow.
    """
    rx = w * 0.55
    ry = d * 0.55
    n_pts = 28
    # (geometric radius fraction, height z, normalized YardRadial attribute)
    ring_specs = (
        (0.42, 0.034, 0.36),
        (0.62, 0.028, 0.58),
        (0.82, 0.012, 0.80),
        (1.00, 0.002, 1.00),
    )

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    radial_layer = bm.verts.layers.float.new("YardRadial")

    center_v = bm.verts.new((0.0, 0.0, 0.034))
    center_v[radial_layer] = 0.0

    # Precompute organic rounded-squircle perimeter directions (exponent 2.25)
    ring_dirs = []
    style_scale = 0.96 if style == "rural" else 0.99
    for i in range(n_pts):
        ang = (i / n_pts) * math.pi * 2.0
        ca, sa = math.cos(ang), math.sin(ang)
        sq = (abs(ca) ** 2.25 + abs(sa) ** 2.25) ** (-1.0 / 2.25)
        wobble = 1.0 + 0.075 * math.sin(ang * 3.0 + seed * 1.3) + 0.042 * math.cos(ang * 5.0 - seed * 0.7)
        px = ca * rx * sq * wobble * style_scale
        py = sa * ry * sq * wobble * style_scale
        ring_dirs.append((px, py))

    rings_verts = []
    for r_frac, rz, r_attr in ring_specs:
        vs = []
        for px, py in ring_dirs:
            v = bm.verts.new((px * r_frac, py * r_frac, rz))
            v[radial_layer] = r_attr
            vs.append(v)
        rings_verts.append(vs)

    # Center triangle fan -> inner plateau
    inner = rings_verts[0]
    for i in range(n_pts):
        ni = (i + 1) % n_pts
        bm.faces.new((center_v, inner[i], inner[ni]))

    # Quad strips across tapering skirt rings
    for ri in range(len(rings_verts) - 1):
        r0 = rings_verts[ri]
        r1 = rings_verts[ri + 1]
        for i in range(n_pts):
            ni = (i + 1) % n_pts
            bm.faces.new((r0[i], r1[i], r1[ni], r0[ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    # Clean planar top-down UVs avoiding box projection seams across flat skirt
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (co.x * 0.55, co.y * 0.55)

    mesh = bpy.data.meshes.new("OrganicYard")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new("OrganicYard", mesh)
    obj.visible_shadow = False
    link_obj(obj, col)
    set_mat(obj, yard_mat)

    # Tucked doorway stepping stones inside the solid inner apron
    step_offsets = [(-0.04, -ry * 0.38), (0.04, -ry * 0.48), (-0.05, -ry * 0.58), (0.06, -ry * 0.66)]
    for i, (sx, sy) in enumerate(step_offsets):
        sz_x = 0.12 + (i % 2) * 0.03
        sz_y = 0.09 + ((i + 1) % 2) * 0.025
        add_box(
            col, f"StepStone_{i}", (sz_x, sz_y, 0.016),
            (sx + math.sin(seed + i) * 0.025, sy, 0.030), stone_mat,
            rot=(0.0, 0.0, math.sin(seed * 0.5 + i * 1.4) * 0.35), bevel=0.006, grain_along_longest=False,
        )

    # Low-profile mossy perimeter pebbles & soft grass tufts tucked inside feathered band
    tuft_angles = [0.6, 1.5, 2.4, 3.6, 4.9, 5.7]
    for i, ta in enumerate(tuft_angles):
        ang = ta + seed * 0.2
        if i % 2 == 0:
            rf = 0.64 + (i % 3) * 0.055
            tx = math.cos(ang) * (rx * rf)
            ty = math.sin(ang) * (ry * rf)
            _add_grass_tuft(col, f"YardTuft_{i}", (tx, ty, 0.012), grass_mat, scale=0.65 + (i % 3) * 0.10, seed=seed + i)
        else:
            rf = 0.62 + (i % 2) * 0.08
            tx = math.cos(ang) * (rx * rf)
            ty = math.sin(ang) * (ry * rf)
            add_sphere(
                col, f"RimPeb_{i}", 0.034 + (i % 2) * 0.010, (tx, ty, 0.018),
                stone_mat, scale=(1.2, 0.9, 0.45), u=8, v=6,
            )


# ── Courtyard Storytelling Props ─────────────────────────────────────────────

def add_barrel(col, name, loc, plank_mat, iron_mat, scale=1.0):
    x, y, z = loc
    h = 0.22 * scale
    add_cyl(col, f"{name}_body", 0.078 * scale, 0.082 * scale, h, (x, y, z + h * 0.5), plank_mat, verts=12)
    for dz in (-0.06, 0.06):
        add_cyl(col, f"{name}_band_{dz}", 0.085 * scale, 0.085 * scale, 0.022 * scale, (x, y, z + h * 0.5 + dz * scale), iron_mat, verts=12)


def add_log_stack(col, name, loc, bark_mat, cut_mat, count=6, yaw=0.0):
    """Varied barked logs resting on timber skid sleepers with bright cut heartwood ends."""
    x, y, z = loc
    cs, sn = math.cos(yaw), math.sin(yaw)

    def _p(lx, ly, lz):
        return (x + lx * cs - ly * sn, y + lx * sn + ly * cs, z + lz)

    # Bottom timber skids keeping stack off damp ground
    for sx in (-0.15, 0.15):
        add_box(col, f"{name}_skid_{sx}", (0.04, 0.34, 0.028), _p(sx, 0.0, 0.014), bark_mat, rot=(0.0, 0.0, yaw), bevel=0.004)
    rows = [(0.026, 3), (0.098, 2), (0.168, 1)]
    idx = 0
    for dz, n in rows:
        for i in range(n):
            if idx >= count:
                return
            ly = (i - (n - 1) * 0.5) * 0.096
            rad = 0.043 + ((idx * 7) % 3) * 0.005
            ln = 0.42 + ((idx * 3) % 3) * 0.03
            add_cyl(col, f"{name}_{idx}", rad, rad * 0.94, ln, _p(0.0, ly, 0.045 + dz), bark_mat, verts=10, rot=(0.0, math.pi * 0.5, yaw))
            add_cyl(col, f"{name}_e_{idx}", rad * 0.88, rad * 0.88, ln + 0.012, _p(0.0, ly, 0.045 + dz), cut_mat, verts=10, rot=(0.0, math.pi * 0.5, yaw))
            idx += 1


def add_planks_stack(col, name, loc, plank_mat, sticker_mat=None, yaw=0.0):
    """Crisp stacked sawn honey-pine planks separated by cross-stick drying battens."""
    x, y, z = loc
    cs, sn = math.cos(yaw), math.sin(yaw)
    smat = sticker_mat or plank_mat

    def _p(lx, ly, lz):
        return (x + lx * cs - ly * sn, y + lx * sn + ly * cs, z + lz)

    for sx in (-0.15, 0.15):
        add_box(col, f"{name}_base_{sx}", (0.036, 0.34, 0.024), _p(sx, 0.0, 0.012), smat, rot=(0.0, 0.0, yaw), bevel=0.004)
    for i in range(4):
        pz = 0.038 + i * 0.044
        for j in range(3):
            ly = (j - 1) * 0.108
            jitter = 0.025 if (i + j) % 2 else -0.018
            add_box(
                col, f"{name}_{i}_{j}", (0.43, 0.092, 0.028),
                _p(jitter * 0.5, ly, pz), plank_mat,
                rot=(0.0, 0.0, yaw + (0.035 if i % 2 else -0.02)), bevel=0.004,
            )
        if i < 3:
            for sx in (-0.14, 0.14):
                add_box(col, f"{name}_stk_{i}_{sx}", (0.022, 0.31, 0.014), _p(sx, 0.0, pz + 0.021), smat, rot=(0.0, 0.0, yaw), bevel=0.002)


def add_chopping_block(col, name, loc, bark_mat, cut_mat, steel_mat):
    x, y, z = loc
    add_cyl(col, f"{name}_stump", 0.115, 0.102, 0.19, (x, y, z + 0.095), bark_mat, verts=12)
    add_cyl(col, f"{name}_top", 0.098, 0.098, 0.022, (x, y, z + 0.19), cut_mat, verts=12)
    # Two small split firewood quarters leaning at stump base
    add_cyl(col, f"{name}_sp0", 0.032, 0.028, 0.14, (x - 0.14, y - 0.04, z + 0.055), cut_mat, verts=6, rot=(0.25, 0.72, 0.4))
    add_cyl(col, f"{name}_sp1", 0.030, 0.028, 0.13, (x + 0.13, y + 0.03, z + 0.050), bark_mat, verts=6, rot=(-0.2, -0.82, 0.2))
    # Embedded felling axe handle + bearded steel blade
    add_box(col, f"{name}_axe_h", (0.024, 0.022, 0.27), (x + 0.035, y, z + 0.31), cut_mat, rot=(0.0, math.radians(-26.0), 0.2), bevel=0.004)
    add_box(col, f"{name}_axe_b", (0.088, 0.016, 0.068), (x - 0.012, y, z + 0.215), steel_mat, rot=(0.0, math.radians(-18.0), 0.2), bevel=0.004)


def add_sawbuck(col, name, loc, timber_mat, bark_mat, cut_mat, yaw=0.18):
    """Rustic X-frame wooden sawhorse cradling a half-cut log."""
    x, y, z = loc
    cs, sn = math.cos(yaw), math.sin(yaw)

    def _p(lx, ly, lz):
        return (x + lx * cs - ly * sn, y + lx * sn + ly * cs, z + lz)

    for sx in (-0.12, 0.12):
        add_box(col, f"{name}_legA_{sx}", (0.028, 0.028, 0.29), _p(sx, 0.0, 0.13), timber_mat, rot=(math.radians(28.0), 0.0, yaw), bevel=0.004)
        add_box(col, f"{name}_legB_{sx}", (0.028, 0.028, 0.29), _p(sx, 0.0, 0.13), timber_mat, rot=(math.radians(-28.0), 0.0, yaw), bevel=0.004)
    add_box(col, f"{name}_rail", (0.28, 0.026, 0.026), _p(0.0, 0.0, 0.095), timber_mat, rot=(0.0, 0.0, yaw), bevel=0.004)
    # Log resting cleanly in X-cradle
    add_cyl(col, f"{name}_log", 0.052, 0.048, 0.44, _p(0.02, 0.0, 0.195), bark_mat, verts=10, rot=(0.0, math.pi * 0.5, yaw))
    add_cyl(col, f"{name}_cut", 0.045, 0.045, 0.452, _p(0.02, 0.0, 0.195), cut_mat, verts=10, rot=(0.0, math.pi * 0.5, yaw))


def add_woodchips_pile(col, name, loc, cut_mat, bark_mat, scale=1.0):
    """Low earthy mound of woodchips/sawdust with scattered shavings."""
    x, y, z = loc
    add_sphere(col, f"{name}_m0", 0.14 * scale, (x, y, z + 0.014 * scale), cut_mat, scale=(1.22, 1.02, 0.25), u=12, v=8)
    add_sphere(col, f"{name}_m1", 0.095 * scale, (x + 0.08 * scale, y - 0.05 * scale, z + 0.010 * scale), cut_mat, scale=(1.1, 0.9, 0.22), u=10, v=8)
    for i in range(4):
        ang = i * 1.55 + 0.4
        ox, oy = math.cos(ang) * 0.11 * scale, math.sin(ang) * 0.09 * scale
        add_box(col, f"{name}_ch_{i}", (0.045 * scale, 0.018 * scale, 0.012 * scale), (x + ox, y + oy, z + 0.014), bark_mat if i % 2 else cut_mat, rot=(0.0, 0.2, ang), bevel=0.002)


def add_ivy_vines(
    col: bpy.types.Collection,
    name: str,
    wall_pos: Tuple[float, float, float],
    side: str,
    leaf_mat: bpy.types.Material,
    dark_leaf_mat: bpy.types.Material,
    spread: float = 0.28,
    height: float = 0.42,
    seed: int = 0,
) -> None:
    """Delicate organic clusters of climbing ivy draping across warm plaster/stone walls."""
    x, y, z = wall_pos
    for i in range(15):
        t = i / 14.0
        u_off = (math.sin(t * 6.2 + seed * 1.7) * 0.46 + (t - 0.5) * 0.52) * spread
        v_off = t * height
        rad = 0.022 + ((i + seed) % 3) * 0.008
        mat = leaf_mat if (i % 3 != 0) else dark_leaf_mat
        if side == "sw":
            add_sphere(col, f"{name}_{i}", rad, (x + u_off, y - 0.022, z + v_off), mat, scale=(1.15, 0.42, 0.92), u=8, v=6)
        else:
            add_sphere(col, f"{name}_{i}", rad, (x + 0.022, y + u_off, z + v_off), mat, scale=(0.42, 1.15, 0.92), u=8, v=6)


def add_sapling_tree(
    col: bpy.types.Collection,
    name: str,
    loc: Tuple[float, float, float],
    bark_mat: bpy.types.Material,
    leaf_mat: bpy.types.Material,
    leaf_light_mat: bpy.types.Material,
    kind: str = "pine",
    scale: float = 1.0,
) -> None:
    """Miniature multi-tiered pine or leafy broadleaf sapling (never identical green balls!)."""
    x, y, z = loc
    trunk_h = 0.10 * scale
    add_cyl(col, f"{name}_trk", 0.012 * scale, 0.008 * scale, trunk_h, (x, y, z + trunk_h * 0.5), bark_mat, verts=6)
    if kind == "pine":
        add_cyl(col, f"{name}_c0", 0.056 * scale, 0.012 * scale, 0.095 * scale, (x, y, z + trunk_h + 0.02 * scale), leaf_mat, verts=8)
        add_cyl(col, f"{name}_c1", 0.042 * scale, 0.006 * scale, 0.082 * scale, (x, y, z + trunk_h + 0.072 * scale), leaf_light_mat, verts=8)
    else:
        add_sphere(col, f"{name}_l0", 0.044 * scale, (x, y, z + trunk_h + 0.032 * scale), leaf_mat, scale=(1.05, 0.98, 1.08), u=10, v=8)
        add_sphere(col, f"{name}_l1", 0.032 * scale, (x + 0.022 * scale, y - 0.016 * scale, z + trunk_h + 0.062 * scale), leaf_light_mat, scale=(1.0, 0.95, 0.95), u=8, v=6)
        add_sphere(col, f"{name}_l2", 0.028 * scale, (x - 0.02 * scale, y + 0.015 * scale, z + trunk_h + 0.050 * scale), leaf_mat, u=8, v=6)


def add_wheelbarrow(
    col: bpy.types.Collection,
    name: str,
    loc: Tuple[float, float, float],
    plank_mat: bpy.types.Material,
    timber_mat: bpy.types.Material,
    iron_mat: bpy.types.Material,
    load_mat: Optional[bpy.types.Material] = None,
    yaw: float = 0.0,
) -> None:
    """Detailed wooden wheelbarrow with iron-rimmed wheel, handles, legs & optional load."""
    x, y, z = loc
    cs, sn = math.cos(yaw), math.sin(yaw)

    def _p(lx, ly, lz):
        return (x + lx * cs - ly * sn, y + lx * sn + ly * cs, z + lz)

    # Front wheel
    add_cyl(col, f"{name}_wh", 0.072, 0.072, 0.024, _p(0.18, 0.0, 0.072), iron_mat, verts=12, rot=(math.pi * 0.5, 0.0, yaw))
    add_cyl(col, f"{name}_hub", 0.048, 0.048, 0.030, _p(0.18, 0.0, 0.072), timber_mat, verts=8, rot=(math.pi * 0.5, 0.0, yaw))
    # Handles & legs
    for sy in (-0.075, 0.075):
        add_box(col, f"{name}_hnd_{sy}", (0.38, 0.020, 0.022), _p(-0.02, sy, 0.11), timber_mat, rot=(0.0, math.radians(-10.0), yaw), bevel=0.003)
        add_box(col, f"{name}_leg_{sy}", (0.022, 0.022, 0.105), _p(-0.08, sy, 0.052), timber_mat, rot=(0.0, 0.0, yaw), bevel=0.003)
    # Tray
    add_box(col, f"{name}_tray", (0.24, 0.16, 0.092), _p(0.02, 0.0, 0.145), plank_mat, rot=(0.0, math.radians(-8.0), yaw), bevel=0.008)
    if load_mat is not None:
        add_sphere(col, f"{name}_load", 0.085, _p(0.03, 0.0, 0.195), load_mat, scale=(1.15, 0.85, 0.65), u=10, v=7)


def add_wattle_fence(
    col: bpy.types.Collection,
    name: str,
    start: Tuple[float, float, float],
    end: Tuple[float, float, float],
    timber_mat: bpy.types.Material,
    plank_mat: bpy.types.Material,
    height: float = 0.16,
) -> None:
    """Rustic stake-and-rail low garden/woodland fence."""
    dx, dy = end[0] - start[0], end[1] - start[1]
    dist = max(0.05, math.hypot(dx, dy))
    yaw = math.atan2(dy, dx)
    n_posts = max(2, int(round(dist / 0.18)) + 1)
    for i in range(n_posts):
        t = i / (n_posts - 1)
        px = start[0] + dx * t
        py = start[1] + dy * t
        add_cyl(col, f"{name}_p_{i}", 0.016, 0.013, height, (px, py, start[2] + height * 0.5), timber_mat, verts=6)
    cx, cy = (start[0] + end[0]) * 0.5, (start[1] + end[1]) * 0.5
    for rz in (height * 0.38, height * 0.78):
        add_box(col, f"{name}_r_{rz:.2f}", (dist + 0.02, 0.018, 0.024), (cx, cy, start[2] + rz), plank_mat, rot=(0.0, 0.0, yaw), bevel=0.004)


def add_clay_pots_and_can(col, name, loc, brick_mat, iron_mat, leaf_mat):
    """Small terracotta seedling pots with sprouts and a tin watering can."""
    x, y, z = loc
    for i, (ox, oy, sc) in enumerate(((0.0, 0.0, 1.0), (0.095, 0.04, 0.82))):
        add_cyl(col, f"{name}_pot_{i}", 0.032 * sc, 0.042 * sc, 0.068 * sc, (x + ox, y + oy, z + 0.034 * sc), brick_mat, verts=10)
        add_sphere(col, f"{name}_spr_{i}", 0.028 * sc, (x + ox, y + oy, z + 0.075 * sc), leaf_mat, scale=(1.0, 1.0, 1.2), u=8, v=6)
    # Tin watering can
    cx, cy = x - 0.11, y - 0.02
    add_cyl(col, f"{name}_can", 0.040, 0.038, 0.088, (cx, cy, z + 0.044), iron_mat, verts=10)
    add_cyl(col, f"{name}_spt", 0.011, 0.008, 0.078, (cx + 0.048, cy, z + 0.068), iron_mat, verts=6, rot=(0.0, math.radians(52.0), 0.0))


def add_hay_bale(col, name, loc, thatch_mat, scale=1.0):
    x, y, z = loc
    add_cyl(col, name, 0.11 * scale, 0.11 * scale, 0.22 * scale, (x, y, z + 0.11 * scale), thatch_mat, verts=12, rot=(math.pi * 0.5, 0.0, 0.2))


def _add_burlap_sack(
    col,
    name: str,
    loc: Tuple[float, float, float],
    radius: float,
    height: float,
    sack_mat: bpy.types.Material,
    tie_mat: Optional[bpy.types.Material] = None,
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    seed: float = 0.0,
    lying: bool = False,
) -> None:
    """Sculpted tied burlap/jute grain sack with flat base, cinched neck, ruffled top cuff, and twine band."""
    from mathutils import Euler, Vector

    segs = 14
    t_steps = (
        [0.0, 0.06, 0.16, 0.30, 0.46, 0.60, 0.69, 0.77, 0.84, 0.94, 1.0]
        if not lying
        else [0.0, 0.08, 0.22, 0.40, 0.56, 0.70, 0.80, 0.88, 0.96, 1.0]
    )
    bm = bmesh.new()
    rings = []
    z_offset = -height * 0.5 if lying else 0.0

    for t in t_steps:
        if not lying:
            if t <= 0.001:
                base_r = 0.82 * radius
            elif t < 0.16:
                u = t / 0.16
                base_r = radius * (0.82 + 0.24 * math.sin(u * math.pi * 0.5))
            elif t <= 0.68:
                u = (t - 0.16) / 0.52
                base_r = radius * (1.06 - 0.20 * (u ** 1.35))
            elif t <= 0.80:
                u = (t - 0.68) / 0.12
                base_r = radius * (0.86 - 0.46 * math.sin(u * math.pi * 0.5)) if t <= 0.77 else radius * (0.40 + 0.08 * ((t - 0.77) / 0.03))
            else:
                u = (t - 0.80) / 0.20
                base_r = radius * (0.48 + 0.18 * math.sin(min(1.0, u / 0.75) * math.pi * 0.5)) if t < 0.96 else radius * 0.56
        else:
            if t <= 0.001:
                base_r = 0.34 * radius
            elif t < 0.22:
                u = t / 0.22
                base_r = radius * (0.34 + 0.72 * math.sin(u * math.pi * 0.5))
            elif t <= 0.70:
                u = (t - 0.22) / 0.48
                base_r = radius * (1.06 - 0.14 * u)
            elif t <= 0.82:
                u = (t - 0.70) / 0.12
                base_r = radius * (0.92 - 0.52 * (u if t <= 0.80 else 1.0 - (t - 0.80) / 0.04))
            else:
                u = (t - 0.82) / 0.18
                base_r = radius * (0.46 + 0.16 * math.sin(min(1.0, u / 0.72) * math.pi * 0.5)) if t < 0.97 else radius * 0.48

        ring = []
        z_local = t * height + z_offset
        if not lying and t >= 0.999:
            z_local = 0.93 * height + z_offset
        for i in range(segs):
            ang = (2.0 * math.pi * i) / segs
            sq = 1.0 + 0.075 * math.cos(4.0 * ang) if t < 0.72 else 1.0
            fold = 1.0
            if 0.14 < t < 0.72:
                fold = 1.0 + 0.05 * math.sin(5.0 * ang + seed) * math.sin(math.pi * (t - 0.14) / 0.58)
            elif t > 0.82:
                fold = 1.0 + 0.13 * math.cos(3.0 * ang + seed)
            r = base_r * sq * fold
            vx = math.cos(ang) * r * (1.16 if lying else 1.0)
            vy = math.sin(ang) * r * (0.74 if lying else 1.0)
            ring.append(bm.verts.new((vx, vy, z_local)))
        rings.append(ring)

    for j in range(len(rings) - 1):
        r0, r1 = rings[j], rings[j + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    bot_c = bm.verts.new((0.0, 0.0, z_offset))
    top_c = bm.verts.new((0.0, 0.0, (0.91 * height if not lying else 0.96 * height) + z_offset))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((bot_c, rings[0][ni], rings[0][i]))
        bm.faces.new((top_c, rings[-1][i], rings[-1][ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    _apply_box_uvs(bm, 2.2, 2.2)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    link_obj(obj, col)
    set_mat(obj, sack_mat)

    neck_t = 0.80 if lying else 0.77
    neck_local = Vector((0.0, 0.0, neck_t * height + z_offset))
    rot_mat = Euler(rot, "XYZ").to_matrix()
    neck_world = tuple(Vector(loc) + rot_mat @ neck_local)
    collar_r = 0.45 * radius
    if lying:
        bm_c = bmesh.new()
        bmesh.ops.create_cone(
            bm_c, cap_ends=True, cap_tris=False, segments=12,
            radius1=collar_r, radius2=collar_r, depth=0.022,
        )
        for v in bm_c.verts:
            v.co.x *= 1.18
            v.co.y *= 0.78
        bm_c.normal_update()
        cmesh = bpy.data.meshes.new(f"{name}_tie")
        bm_c.to_mesh(cmesh)
        bm_c.free()
        for p in cmesh.polygons:
            p.use_smooth = True
        cobj = bpy.data.objects.new(f"{name}_tie", cmesh)
        cobj.location = neck_world
        cobj.rotation_euler = rot
        link_obj(cobj, col)
        set_mat(cobj, tie_mat or sack_mat)
    else:
        add_cyl(
            col, f"{name}_tie",
            collar_r * 1.05, collar_r * 1.05, 0.022,
            neck_world, tie_mat or sack_mat, verts=12, rot=rot,
        )


def add_flour_sacks(col, name, loc, sack_mat, tie_mat=None):
    x, y, z = loc
    _add_burlap_sack(col, f"{name}_0", (x - 0.02, y + 0.01, z), 0.090, 0.220, sack_mat, tie_mat, rot=(0.08, -0.06, 0.30), seed=0.4)
    _add_burlap_sack(col, f"{name}_1", (x + 0.13, y - 0.04, z), 0.086, 0.200, sack_mat, tie_mat, rot=(-0.06, 0.09, 1.40), seed=1.7)
    _add_burlap_sack(col, f"{name}_2", (x + 0.06, y + 0.11, z), 0.088, 0.215, sack_mat, tie_mat, rot=(0.07, 0.05, 2.50), seed=3.1)
    _add_burlap_sack(col, f"{name}_3", (x + 0.05, y + 0.01, z + 0.205), 0.078, 0.210, sack_mat, tie_mat, rot=(1.42, 0.18, 0.55), seed=4.6, lying=True)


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
        add_sphere(col, f"{name}_leaf_{i}", 0.038, (x + ox, y + oy, z + 0.045), foliage_mat, u=8, v=6)
        fmat = red_mat if abs(i) > 0.01 else yel_mat
        add_sphere(col, f"{name}_fl_{i}", 0.020, (x + ox, y + oy, z + 0.072), fmat, u=7, v=5)


def add_nursery_beds(col, name, loc, plank_mat, earth_mat, foliage_mat, bark_mat=None, foliage_light_mat=None):
    """Timber-framed nursery beds populated with varied pine & leafy oak saplings."""
    x, y, z = loc
    bmat = bark_mat or plank_mat
    lmat = foliage_light_mat or foliage_mat
    for b in range(2):
        by = y + (b - 0.5) * 0.25
        add_box(col, f"{name}_frame_{b}", (0.48, 0.20, 0.062), (x, by, z + 0.031), plank_mat, bevel=0.006)
        add_box(col, f"{name}_soil_{b}", (0.42, 0.15, 0.056), (x, by, z + 0.040), earth_mat, bevel=0.004)
        for s in range(4):
            sx = x - 0.15 + s * 0.10
            kind = "pine" if ((b + s) % 2 == 0) else "oak"
            sc = 0.85 + ((b * 3 + s * 5) % 4) * 0.12
            add_sapling_tree(col, f"{name}_sap_{b}_{s}", (sx, by + ((s % 2) - 0.5) * 0.025, z + 0.058), bmat, foliage_mat, lmat, kind=kind, scale=sc)


def add_jib_crane(col, name, loc, timber_mat, iron_mat, stone_mat):
    x, y, z = loc
    add_box(col, f"{name}_mast", (0.08, 0.08, 0.78), (x, y, z + 0.39), timber_mat, bevel=0.008)
    add_box(col, f"{name}_arm", (0.58, 0.06, 0.06), (x + 0.22, y, z + 0.72), timber_mat, rot=(0.0, math.radians(-16.0), 0.0), bevel=0.006)
    add_box(col, f"{name}_strut", (0.36, 0.045, 0.045), (x + 0.13, y, z + 0.56), timber_mat, rot=(0.0, math.radians(-45.0), 0.0), bevel=0.004)
    add_cyl(col, f"{name}_rope", 0.009, 0.009, 0.42, (x + 0.46, y, z + 0.56), iron_mat, verts=6)
    add_box(col, f"{name}_block", (0.16, 0.14, 0.12), (x + 0.46, y, z + 0.30), stone_mat, bevel=0.012, grain_along_longest=False)


def add_stone_blocks(col, name, loc, stone_mat):
    x, y, z = loc
    add_box(col, f"{name}_0", (0.20, 0.16, 0.14), (x, y, z + 0.07), stone_mat, bevel=0.012, grain_along_longest=False)
    add_box(col, f"{name}_1", (0.18, 0.15, 0.13), (x + 0.21, y - 0.04, z + 0.065), stone_mat, rot=(0.0, 0.0, 0.15), bevel=0.012, grain_along_longest=False)
    add_box(col, f"{name}_2", (0.16, 0.14, 0.12), (x + 0.08, y + 0.02, z + 0.19), stone_mat, rot=(0.0, 0.0, -0.18), bevel=0.012, grain_along_longest=False)


def add_bread_oven(col, name, loc, brick_mat, stone_mat, dark_mat, fire_mat) -> Tuple[float, float, float]:
    x, y, z = loc
    add_box(col, f"{name}_base", (0.42, 0.38, 0.28), (x, y, z + 0.14), stone_mat, bevel=0.015, grain_along_longest=False)
    add_sphere(col, f"{name}_dome", 0.20, (x, y, z + 0.30), brick_mat, scale=(1.05, 0.98, 0.92), u=16, v=12)
    add_box(col, f"{name}_arch", (0.18, 0.08, 0.18), (x, y - 0.18, z + 0.33), stone_mat, bevel=0.012, grain_along_longest=False)
    add_box(col, f"{name}_mouth", (0.12, 0.05, 0.13), (x, y - 0.20, z + 0.32), dark_mat, bevel=0.005)
    add_sphere(col, f"{name}_glow", 0.055, (x, y - 0.18, z + 0.30), fire_mat, scale=(1.1, 0.6, 0.85))
    return (x, y - 0.22, z + 0.31)


def add_banner_pole(col, name, loc, timber_mat, gold_mat) -> Tuple[float, float, float]:
    x, y, z = loc
    add_cyl(col, f"{name}_pole", 0.02, 0.016, 0.56, (x, y, z + 0.28), timber_mat, verts=8)
    add_sphere(col, f"{name}_finial", 0.036, (x, y, z + 0.57), gold_mat)
    return (x, y, z + 0.38)


def make_door_socket(
    pos: Tuple[float, float, float],
    side: str,
    w: float,
    h: float,
    style: str = "door",
) -> dict:
    """Return exact door-leaf bottom-center world socket matching add_arched_door/add_door geometry."""
    x, y, z = pos
    z_bot = max(z, 0.13) if style == "door" else z
    x_leaf = x + (0.018 if side == "se" else 0.0)
    y_leaf = y - (0.018 if side == "sw" else 0.0)
    return {
        "world": (round(x_leaf, 4), round(y_leaf, 4), round(z_bot, 4)),
        "side": side,
        "w": float(w),
        "h": float(h),
        "style": style,
    }


def add_craggy_rock(
    col: bpy.types.Collection,
    name: str,
    radius: float,
    loc: Tuple[float, float, float],
    mat: bpy.types.Material,
    scale: Tuple[float, float, float] = (1.0, 1.0, 1.0),
    subdivisions: int = 3,
    rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    seed: int = 0,
    strata: float = 0.18,
    roughness: float = 0.22,
) -> bpy.types.Object:
    """Create a faceted, stratified Mediterranean cliff rock or boulder with world-scale box UVs."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
    ph = float(seed) * 1.73
    for vert in bm.verts:
        p = vert.co
        nx, ny, nz = p.x / max(1e-4, radius), p.y / max(1e-4, radius), p.z / max(1e-4, radius)
        # Multi-octave deterministic ridged displacement
        n1 = math.sin(nx * 2.9 + ph) * math.cos(ny * 3.1 - ph * 0.7) * math.sin(nz * 2.5 + ph * 0.4)
        n2 = math.sin(nx * 5.7 - ny * 4.3 + ph * 1.3) * math.cos(nz * 5.1 + ph)
        n3 = math.cos(nx * 9.3 + nz * 8.1 - ph * 0.5) * 0.5
        ridge = 1.0 - abs(n1) * 0.9
        disp = 1.0 + roughness * (0.52 * (ridge - 0.55) + 0.34 * n2 + 0.14 * n3)
        # Subtle horizontal sedimentary strata ledges
        if strata > 0.0:
            disp += strata * 0.32 * math.sin(nz * 7.8 + n1 * 1.6 + ph * 0.5)
        # Slightly flatten underside so rocks anchor solidly into the ground apron
        base_mul = 0.80 if nz < -0.35 else 1.0
        flare = 1.0 + max(0.0, -nz) * 0.22
        vert.co.x = p.x * disp * flare * scale[0]
        vert.co.y = p.y * disp * flare * scale[1]
        vert.co.z = p.z * disp * base_mul * scale[2]
    bm.normal_update()
    _apply_box_uvs(bm, 1.15, 1.15)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    # Flat shading preserves crisp chiseled limestone planes instead of glossy spheres
    for poly in mesh.polygons:
        poly.use_smooth = False
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    link_obj(obj, col)
    set_mat(obj, mat)
    return obj


def add_guild_sign(
    col: bpy.types.Collection,
    name: str,
    pos: Tuple[float, float, float],
    side: str,
    size: float,
    sign_mat: bpy.types.Material,
    frame_mat: Optional[bpy.types.Material] = None,
    iron_mat: Optional[bpy.types.Material] = None,
    hanging: bool = False,
) -> Dict[str, Any]:
    """Mount a crisp UV-mapped faction guild sign plaque flush on a SW (-y) or SE (+x) wall face."""
    x, y, z = pos
    half = size * 0.5
    off = 0.028

    # Subtle dark-oak backing plate tucked cleanly behind the plaque (front face at 0.015 vs plaque at 0.028)
    if frame_mat is not None:
        bw = size * 0.64
        bh = size * 0.66
        if side == "se":
            add_box(col, f"{name}_back", (0.014, bw, bh), (x + 0.008, y, z), frame_mat, bevel=0.004)
        else:
            add_box(col, f"{name}_back", (bw, 0.014, bh), (x, y - 0.008, z), frame_mat, bevel=0.004)

    if hanging and iron_mat is not None:
        bar_z = z + half * 0.96
        if side == "se":
            add_box(col, f"{name}_bar", (0.055, size * 0.56, 0.018), (x + 0.02, y, bar_z), iron_mat, bevel=0.003)
        else:
            add_box(col, f"{name}_bar", (size * 0.56, 0.055, 0.018), (x, y - 0.02, bar_z), iron_mat, bevel=0.003)

    bm = bmesh.new()
    if side == "se":
        # Facing +x (camera's right wall): left->right is -y -> +y
        v0 = bm.verts.new((x + off, y - half, z - half))
        v1 = bm.verts.new((x + off, y + half, z - half))
        v2 = bm.verts.new((x + off, y + half, z + half))
        v3 = bm.verts.new((x + off, y - half, z + half))
    else:
        # Facing -y (camera's left wall): left->right is -x -> +x
        v0 = bm.verts.new((x - half, y - off, z - half))
        v1 = bm.verts.new((x + half, y - off, z - half))
        v2 = bm.verts.new((x + half, y - off, z + half))
        v3 = bm.verts.new((x - half, y - off, z + half))

    face = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    uvs = ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    bm.normal_update()

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    set_mat(obj, sign_mat)

    return {"world": (x + (off if side == "se" else 0.0), y - (off if side == "sw" else 0.0), z), "side": side, "size": size}

