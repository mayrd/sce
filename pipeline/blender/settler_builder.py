"""
Studio Asset Pipeline v4 — Detailed Stylized Settlers-IV 3D Humanoid Rig Builder

Builds charming, richly detailed, silhouette-distinct Roman characters rigged to
the shared 20-bone Armature (`local +Y = bone axis`, `local +Z = forward`,
`local +X = right` on upward bones).

Highlights:
  - Sculpted faces (jaw, cheeks, sclera+pupil eyes, brows, nose, warm lips/ear tufts)
  - Layered multi-part hairstyles (crown, bangs, sideburns, back locks)
  - Contrasting woven collar/hem trims, rolled sleeve cuffs, laced caligae boots
  - Zero z-fighting (strict radial clearance on armor, vests, aprons, straps & capes)
  - Unmistakable role silhouettes across all 5 vertical-slice roles:
      settler, settler_carry, woodcutter, builder, swordsman
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Dict, Tuple

import bmesh
import bpy
from mathutils import Matrix, Vector
from roman_soldier_ranks import apply_roman_soldier_rank_gear
from roman_unit_gear import apply_roman_unit_gear

ROOT = Path(__file__).resolve().parents[2]


def _ensure_uvs(bm: bmesh.types.BMesh) -> None:
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for lp in f.loops:
            co = lp.vert.co
            if az >= ax and az >= ay:
                lp[uv_layer].uv = (co.x * 2.0, co.y * 2.0)
            elif ay >= ax:
                lp[uv_layer].uv = (co.x * 2.0, co.z * 2.0)
            else:
                lp[uv_layer].uv = (co.y * 2.0, co.z * 2.0)


def _make_sphere_mesh(name: str, r: float, scale=(1.0, 1.0, 1.0), u=16, v=12):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r)
    for vert in bm.verts:
        vert.co.x *= scale[0]
        vert.co.y *= scale[1]
        vert.co.z *= scale[2]
    bm.normal_update()
    _ensure_uvs(bm)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    return mesh


def _make_cyl_along_y(name: str, r_head: float, r_tail: float, length: float, verts=14):
    """Create cone/cylinder whose axis runs along local +Y (matching Blender bone axis)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=verts,
        radius1=r_head, radius2=r_tail, depth=length,
    )
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(-math.pi * 0.5, 3, "X"))
    bm.normal_update()
    _ensure_uvs(bm)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    return mesh


def _make_box_mesh(name: str, sz: Tuple[float, float, float]):
    """sz = (width_X, length_along_bone_Y, depth_forward_Z)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sz[0]
        v.co.y *= sz[1]
        v.co.z *= sz[2]
    bm.normal_update()
    _ensure_uvs(bm)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def _make_curved_scutum_mesh(name: str, height_y: float, width_z: float, thick_x: float, bulge_x: float, segs: int = 7):
    """Curved Roman rectangular shield oriented along downward forearm_L (+X outward)."""
    bm = bmesh.new()
    hy = height_y * 0.5
    front_top, front_bot, back_top, back_bot = [], [], [], []
    for i in range(segs + 1):
        t = (i / segs) - 0.5  # -0.5 .. +0.5
        z = t * width_z
        # Parabolic arch curving outward (+X) at center, wrapping around forearm edges
        curve_x = bulge_x * (1.0 - 4.0 * t * t)
        front_top.append(bm.verts.new((curve_x + thick_x, hy, z)))
        front_bot.append(bm.verts.new((curve_x + thick_x, -hy, z)))
        back_top.append(bm.verts.new((curve_x, hy, z)))
        back_bot.append(bm.verts.new((curve_x, -hy, z)))
    for i in range(segs):
        bm.faces.new((front_bot[i], front_bot[i + 1], front_top[i + 1], front_top[i]))
        bm.faces.new((back_bot[i + 1], back_bot[i], back_top[i], back_top[i + 1]))
        bm.faces.new((front_top[i], front_top[i + 1], back_top[i + 1], back_top[i]))
        bm.faces.new((back_bot[i], back_bot[i + 1], front_bot[i + 1], front_bot[i]))
    bm.faces.new((back_bot[0], front_bot[0], front_top[0], back_top[0]))
    bm.faces.new((front_bot[-1], back_bot[-1], back_top[-1], front_top[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    _ensure_uvs(bm)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    return mesh


def _make_tapered_blade_mesh(name: str, w_base: float, w_tip: float, thick: float, length_z: float):
    """Tapered diamond-section Roman Gladius blade pointing forward along +Z."""
    bm = bmesh.new()
    # Base cross-section
    b_l = bm.verts.new((-w_base * 0.5, 0.0, 0.0))
    b_r = bm.verts.new((w_base * 0.5, 0.0, 0.0))
    b_u = bm.verts.new((0.0, thick * 0.5, 0.0))
    b_d = bm.verts.new((0.0, -thick * 0.5, 0.0))
    # Mid shoulder
    mz = length_z * 0.72
    m_l = bm.verts.new((-w_tip * 0.5, 0.0, mz))
    m_r = bm.verts.new((w_tip * 0.5, 0.0, mz))
    m_u = bm.verts.new((0.0, thick * 0.45, mz))
    m_d = bm.verts.new((0.0, -thick * 0.45, mz))
    tip = bm.verts.new((0.0, 0.0, length_z))
    bm.faces.new((b_l, m_l, m_u, b_u))
    bm.faces.new((b_u, m_u, m_r, b_r))
    bm.faces.new((b_r, m_r, m_d, b_d))
    bm.faces.new((b_d, m_d, m_l, b_l))
    bm.faces.new((b_l, b_u, b_r, b_d))
    bm.faces.new((m_l, tip, m_u))
    bm.faces.new((m_u, tip, m_r))
    bm.faces.new((m_r, tip, m_d))
    bm.faces.new((m_d, tip, m_l))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    _ensure_uvs(bm)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def _attach_part(
    col: bpy.types.Collection,
    arm: bpy.types.Object,
    bone_name: str,
    name: str,
    mesh: bpy.types.Mesh,
    mat: bpy.types.Material,
    from_head: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    local_rot: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> bpy.types.Object:
    """Attach mesh with `from_head` measured from bone HEAD along (X=right, Y=along bone, Z=forward)."""
    obj = bpy.data.objects.new(name, mesh)
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)
    col.objects.link(obj)
    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    bone = arm.data.bones[bone_name]
    blen = (bone.tail_local - bone.head_local).length
    obj.parent = arm
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    obj.location = (from_head[0], from_head[1] - blen, from_head[2])
    obj.rotation_euler = local_rot
    return obj


def _create_armature(col: bpy.types.Collection, props: Dict[str, Any]) -> bpy.types.Object:
    hs = float(props.get("heightScale", 1.0))
    sw = float(props.get("shoulderWidth", 1.0))
    arm_data = bpy.data.armatures.new("SettlerRig")
    arm_obj = bpy.data.objects.new("SettlerRig", arm_data)
    col.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False, align_vec=(0.0, -1.0, 0.0)):
        b = eb.new(name)
        b.head = Vector(head) * hs
        b.tail = Vector(tail) * hs
        b.align_roll(Vector(align_vec))
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    add_bone("root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.12))
    add_bone("pelvis", (0.0, 0.0, 0.34), (0.0, 0.0, 0.44), "root")
    add_bone("spine", (0.0, 0.0, 0.44), (0.0, 0.0, 0.57), "pelvis", True)
    add_bone("chest", (0.0, 0.0, 0.57), (0.0, 0.0, 0.67), "spine", True)
    add_bone("head", (0.0, 0.0, 0.67), (0.0, 0.0, 0.90), "chest", True)

    sx = 0.155 * sw
    hx = 0.072
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        add_bone(f"shoulder_{side}", (sgn * 0.09 * sw, 0.0, 0.635), (sgn * sx, 0.0, 0.625), "chest")
        add_bone(f"upper_arm_{side}", (sgn * sx, 0.0, 0.625), (sgn * (sx + 0.015), 0.0, 0.48), f"shoulder_{side}", True)
        add_bone(f"forearm_{side}", (sgn * (sx + 0.015), 0.0, 0.48), (sgn * (sx + 0.02), -0.02, 0.35), f"upper_arm_{side}", True)
        add_bone(f"hand_{side}", (sgn * (sx + 0.02), -0.02, 0.35), (sgn * (sx + 0.02), -0.035, 0.30), f"forearm_{side}", True)

        add_bone(f"thigh_{side}", (sgn * hx, 0.0, 0.35), (sgn * hx, 0.0, 0.19), "pelvis")
        add_bone(f"shin_{side}", (sgn * hx, 0.0, 0.19), (sgn * hx, 0.0, 0.058), f"thigh_{side}", True)
        add_bone(f"foot_{side}", (sgn * hx, 0.0, 0.052), (sgn * hx, -0.105, 0.052), f"shin_{side}", False, (0.0, 0.0, 1.0))

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def build_roman_settler(
    scene: bpy.types.Scene,
    spec: Dict[str, Any],
    mats,
) -> Dict[str, Any]:
    col = bpy.data.collections.new(f"U_{spec['id']}")
    scene.collection.children.link(col)

    custom_rel = spec.get("customMesh") or f"art_src/meshes/{spec['faction']}/{spec['id']}.glb"
    glb_path = ROOT / custom_rel
    if glb_path.exists():
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(glb_path))
        imported = [o for o in bpy.data.objects if o not in before]
        for o in imported:
            for c in list(o.users_collection):
                c.objects.unlink(o)
            col.objects.link(o)
        mats.enhance_imported_glb(imported)
        root_empty = bpy.data.objects.new("TurnPivot", None)
        col.objects.link(root_empty)
        for o in imported:
            if o.parent is None:
                o.parent = root_empty
        return {"pivot": root_empty, "armature": None, "col": col, "custom": True}

    props = spec["proportions"]
    outfit = spec["outfit"]
    hs = float(props.get("heightScale", 1.0))
    head_sc = float(props.get("headScale", 1.05))
    sw = float(props.get("shoulderWidth", 1.0))

    # Warm painterly PBR character materials matching the Roman buildings & @2x art
    m_tunic = mats.textured("tunic", uv_scale=2.2, bump_strength=0.24, use_uv=False, is_player_color=True, macro_var=0.07)
    m_plume = mats.textured("tunic", uv_scale=2.8, bump_strength=0.34, use_uv=False, is_player_color=True, macro_var=0.09)
    m_trim = mats.textured("linenWarm", uv_scale=3.2, bump_strength=0.35, use_uv=False, macro_var=0.06)
    m_skin = mats.skin("skin", mats.color("skin"))
    m_cheek = mats.skin("cheek", (0.84, 0.44, 0.32), roughness=0.72, ao_strength=0.22)
    m_lip = mats.skin("lip", (0.66, 0.34, 0.26), roughness=0.70, ao_strength=0.20)
    m_sclera = mats.solid("sclera", (0.97, 0.94, 0.90), roughness=0.35, ao_strength=0.08)
    m_eye = mats.solid("eye", (0.09, 0.06, 0.04), roughness=0.24)
    m_hair = mats.textured("hair", uv_scale=3.4, bump_strength=0.45, use_uv=False, tint_rgb=mats.color(outfit.get("hairColor", "hairDark")), tint_factor=0.92, macro_var=0.08)
    m_leather = mats.textured("leatherDark", uv_scale=2.8, bump_strength=0.48, use_uv=False, macro_var=0.08)
    m_leather_tan = mats.textured("leatherTan", uv_scale=2.8, bump_strength=0.45, use_uv=False, macro_var=0.08)
    m_boot = mats.textured("leatherDark", uv_scale=3.2, bump_strength=0.50, use_uv=False, tint_rgb=(0.68, 0.56, 0.48), macro_var=0.08)
    m_sole = mats.solid("sole", (0.14, 0.09, 0.05), roughness=0.88)
    m_trouser = mats.textured("wool", uv_scale=3.0, bump_strength=0.38, use_uv=False, tint_rgb=(0.56, 0.44, 0.32), tint_factor=0.92, macro_var=0.06)
    m_steel = mats.textured("romanSteel", uv_scale=2.8, roughness_mul=1.18, metallic=0.42, bump_strength=0.48, use_uv=False, macro_var=0.10)
    m_iron_dark = mats.textured("iron", uv_scale=2.8, roughness_mul=1.35, metallic=0.38, bump_strength=0.46, tint_rgb=(0.68, 0.62, 0.54), use_uv=False, macro_var=0.10)
    m_bronze = mats.textured("romanBronze", uv_scale=2.8, roughness_mul=1.12, metallic=0.48, bump_strength=0.48, use_uv=False, macro_var=0.08)
    m_gold = mats.textured("romanGold", uv_scale=3.0, roughness_mul=1.08, metallic=0.52, bump_strength=0.52, use_uv=False, macro_var=0.08)
    m_scale_steel = mats.textured("romanScale", uv_scale=3.4, roughness_mul=1.12, metallic=0.42, bump_strength=0.58, tint_rgb=(0.82, 0.80, 0.76), use_uv=False, macro_var=0.08)
    m_scale_bronze = mats.textured("romanScale", uv_scale=3.4, roughness_mul=1.06, metallic=0.50, bump_strength=0.58, tint_rgb=(0.94, 0.74, 0.38), use_uv=False, macro_var=0.08)
    m_wood = mats.textured("planks", uv_scale=2.6, bump_strength=0.36, use_uv=False)
    m_timber_dark = mats.textured("timber", uv_scale=2.6, bump_strength=0.38, use_uv=False)
    m_burlap = mats.textured("burlap", uv_scale=3.2, bump_strength=0.48, use_uv=False, macro_var=0.08)
    m_straw = mats.textured("strawHat", uv_scale=3.0, bump_strength=0.55, use_uv=False, macro_var=0.08)
    m_scarf = mats.textured("wool", uv_scale=3.2, bump_strength=0.38, use_uv=False, tint_rgb=(0.82, 0.32, 0.18), tint_factor=0.92)
    m_band = mats.textured("wool", uv_scale=3.2, bump_strength=0.38, use_uv=False, tint_rgb=(0.88, 0.48, 0.16), tint_factor=0.92)
    m_green_felt = mats.textured("wool", uv_scale=3.0, bump_strength=0.42, use_uv=False, tint_rgb=(0.28, 0.44, 0.20), tint_factor=0.92)
    m_feather = mats.textured("linenWarm", uv_scale=3.5, bump_strength=0.30, use_uv=False, tint_rgb=(0.96, 0.84, 0.48))

    pivot = bpy.data.objects.new("TurnPivot", None)
    col.objects.link(pivot)
    arm = _create_armature(col, props)
    arm.parent = pivot

    # ── Expressive Sculpted Roman Head, Face & Layered Hair (~4.5 heads ratio) ──
    hr = 0.124 * head_sc
    _attach_part(col, arm, "head", "Neck", _make_cyl_along_y("Neck", 0.052, 0.054, 0.068, 12), m_skin, (0.0, 0.018, 0.0))
    _attach_part(col, arm, "head", "HeadSphere", _make_sphere_mesh("HeadM", hr, (0.98, 1.06, 0.98), u=18, v=14), m_skin, (0.0, 0.042 + hr * 0.92, 0.0))
    _attach_part(col, arm, "head", "Jaw", _make_sphere_mesh("JawM", hr * 0.72, (0.98, 0.74, 0.88), u=12, v=10), m_skin, (0.0, 0.042 + hr * 0.44, hr * 0.20))
    _attach_part(col, arm, "head", "Nose", _make_sphere_mesh("NoseM", hr * 0.21, (0.82, 0.88, 1.24), u=10, v=8), m_skin, (0.0, 0.042 + hr * 0.78, hr * 1.01))
    if not outfit.get("beard"):
        _attach_part(col, arm, "head", "Mouth", _make_box_mesh("MouthM", (hr * 0.34, hr * 0.06, hr * 0.05)), m_lip, (0.0, 0.042 + hr * 0.46, hr * 0.90), bevel=0.002)
    for sgn in (-1.0, 1.0):
        _attach_part(col, arm, "head", f"Sclera_{sgn}", _make_sphere_mesh(f"Scl_{sgn}", hr * 0.145, (1.05, 0.95, 0.55), u=10, v=8), m_sclera, (sgn * hr * 0.34, 0.042 + hr * 0.97, hr * 0.90))
        _attach_part(col, arm, "head", f"Eye_{sgn}", _make_sphere_mesh(f"EyeM_{sgn}", hr * 0.095, u=10, v=8), m_eye, (sgn * hr * 0.35, 0.042 + hr * 0.97, hr * 0.965))
        _attach_part(col, arm, "head", f"Brow_{sgn}", _make_box_mesh(f"BrowM_{sgn}", (hr * 0.32, hr * 0.08, hr * 0.08)), m_hair, (sgn * hr * 0.35, 0.042 + hr * 1.18, hr * 0.93), local_rot=(0.0, 0.0, sgn * math.radians(-8.0)), bevel=0.003)
        _attach_part(col, arm, "head", f"Cheek_{sgn}", _make_sphere_mesh(f"Chk_{sgn}", hr * 0.17, (1.1, 0.65, 0.38), u=8, v=6), m_cheek, (sgn * hr * 0.54, 0.042 + hr * 0.72, hr * 0.79))
        _attach_part(col, arm, "head", f"Ear_{sgn}", _make_sphere_mesh(f"EarM_{sgn}", hr * 0.21, (0.50, 0.88, 0.72)), m_skin, (sgn * hr * 0.95, 0.042 + hr * 0.88, -hr * 0.02))

    if outfit.get("beard"):
        _attach_part(col, arm, "head", "BeardCore", _make_sphere_mesh("BeardM", hr * 0.78, (1.02, 0.82, 0.80)), m_hair, (0.0, 0.042 + hr * 0.32, hr * 0.56))
        _attach_part(col, arm, "head", "BeardTip", _make_sphere_mesh("BeardT", hr * 0.42, (0.95, 0.92, 0.72)), m_hair, (0.0, 0.042 + hr * 0.02, hr * 0.66))
        for sgn in (-1.0, 1.0):
            _attach_part(col, arm, "head", f"Must_{sgn}", _make_sphere_mesh(f"Must_{sgn}", hr * 0.28, (1.35, 0.58, 0.62)), m_hair, (sgn * hr * 0.24, 0.042 + hr * 0.58, hr * 0.90), local_rot=(0.0, 0.0, sgn * math.radians(-18.0)))
    elif outfit.get("mustache"):
        for sgn in (-1.0, 1.0):
            _attach_part(col, arm, "head", f"Must_{sgn}", _make_sphere_mesh(f"Must_{sgn}", hr * 0.24, (1.30, 0.46, 0.55)), m_hair, (sgn * hr * 0.22, 0.042 + hr * 0.56, hr * 0.90), local_rot=(0.0, 0.0, sgn * math.radians(-14.0)))

    if outfit.get("soldierTier"):
        soldier_mats = {
            "tunic": m_tunic,
            "plume": m_plume,
            "trim": m_trim,
            "skin": m_skin,
            "hair": m_hair,
            "leather": m_leather,
            "leather_tan": m_leather_tan,
            "boot": m_boot,
            "sole": m_sole,
            "trouser": m_trouser,
            "steel": m_steel,
            "iron_dark": m_iron_dark,
            "bronze": m_bronze,
            "gold": m_gold,
            "scale_steel": m_scale_steel,
            "scale_bronze": m_scale_bronze,
            "wood": m_wood,
            "timber_dark": m_timber_dark,
            "burlap": m_burlap,
            "scarf": m_scarf,
            "feather": m_feather,
        }
        apply_roman_soldier_rank_gear(
            col, arm, outfit, hr, sw, hs, soldier_mats,
            _attach_part, _make_sphere_mesh, _make_cyl_along_y, _make_box_mesh,
            _make_curved_scutum_mesh, _make_tapered_blade_mesh,
        )
        carry_empty = bpy.data.objects.new("socket_carry", None)
        col.objects.link(carry_empty)
        carry_empty.parent = arm
        carry_empty.parent_type = "BONE"
        carry_empty.parent_bone = "chest"
        carry_empty.location = (0.0, 0.02, 0.24)

        mouth_empty = bpy.data.objects.new("socket_mouth", None)
        col.objects.link(mouth_empty)
        mouth_empty.parent = arm
        mouth_empty.parent_type = "BONE"
        mouth_empty.parent_bone = "head"
        mouth_empty.location = (0.0, hr * 0.62, hr * 0.96)

        return {
            "pivot": pivot,
            "armature": arm,
            "col": col,
            "carry_socket": carry_empty,
            "mouth_socket": mouth_empty,
            "custom": False,
        }

    is_lorica = outfit.get("armor") == "lorica"
    t_shrink = 0.015 if is_lorica else 0.0

    # ── Torso, Tunic Skirt, Contrasting Woven Trim, Belt & Satchel ──
    _attach_part(col, arm, "pelvis", "TunicSkirt", _make_cyl_along_y("Skirt", 0.146 * sw, 0.118 * sw, 0.195 * hs, 16), m_tunic, (0.0, 0.010 * hs, 0.0))
    for pi in range(6):
        ang = (pi / 6.0) * math.pi * 2.0 + 0.15
        pr = 0.138 * sw
        _attach_part(
            col, arm, "pelvis", f"SkPleat_{pi}",
            _make_box_mesh(f"SP_{pi}", (0.022, 0.165 * hs, 0.018)),
            m_tunic, (math.sin(ang) * pr, 0.006 * hs, math.cos(ang) * pr),
            local_rot=(0.0, ang, 0.0), bevel=0.005,
        )
    _attach_part(col, arm, "pelvis", "SkirtAccent", _make_cyl_along_y("SkirtAcc", 0.149 * sw, 0.147 * sw, 0.012 * hs, 16), m_scarf, (0.0, -0.056 * hs, 0.0))
    _attach_part(col, arm, "pelvis", "SkirtTrim", _make_cyl_along_y("SkirtTrim", 0.150 * sw, 0.148 * sw, 0.024 * hs, 16), m_trim, (0.0, -0.072 * hs, 0.0))
    _attach_part(col, arm, "pelvis", "SkirtHem", _make_cyl_along_y("SkirtHem", 0.152 * sw, 0.150 * sw, 0.016 * hs, 16), m_leather, (0.0, -0.088 * hs, 0.0))

    # Belt (studded brass cingulum on legionary, wide leather belt otherwise)
    belt_r = (0.130 if not is_lorica else 0.138) * sw
    _attach_part(col, arm, "pelvis", "Belt", _make_cyl_along_y("Belt", belt_r, belt_r, 0.048 * hs, 16), m_leather, (0.0, 0.095 * hs, 0.0))
    _attach_part(col, arm, "pelvis", "Buckle", _make_box_mesh("Buckle", (0.056, 0.042, 0.026)), m_gold, (0.0, 0.095 * hs, belt_r + 0.008), bevel=0.005)
    if is_lorica:
        for bx in (-0.06, -0.03, 0.03, 0.06):
            _attach_part(col, arm, "pelvis", f"CingStud_{bx}", _make_sphere_mesh(f"CS_{bx}", 0.012, u=8, v=6), m_gold, (bx * sw, 0.095 * hs, belt_r * 0.94 + 0.008))
    if outfit.get("pouch"):
        _attach_part(col, arm, "pelvis", "Pouch", _make_sphere_mesh("Pouch", 0.050 * hs, (0.85, 1.15, 0.78)), m_leather_tan, (0.134 * sw, 0.052 * hs, 0.02))
        _attach_part(col, arm, "pelvis", "PouchFlap", _make_box_mesh("PouchFlap", (0.038, 0.036, 0.056)), m_leather, (0.144 * sw, 0.072 * hs, 0.02), bevel=0.004)
        _attach_part(col, arm, "pelvis", "PouchClasp", _make_sphere_mesh("PClasp", 0.010, u=6, v=5), m_gold, (0.165 * sw, 0.058 * hs, 0.02))

    # Inner torso (slightly inset under lorica so zero z-fighting ever occurs!)
    _attach_part(col, arm, "spine", "TorsoLower", _make_cyl_along_y("TorsoL", (0.118 - t_shrink) * sw, (0.136 - t_shrink) * sw, 0.155 * hs, 16), m_tunic, (0.0, 0.072 * hs, 0.0))
    _attach_part(col, arm, "chest", "TorsoUpper", _make_sphere_mesh("TorsoU", (0.136 - t_shrink) * sw, (1.06, 0.88, 0.82)), m_tunic, (0.0, 0.055 * hs, 0.0))

    # Ivory woven neckline collar trim (visible on civilian roles)
    if not is_lorica:
        _attach_part(col, arm, "chest", "NeckCollar", _make_cyl_along_y("NCollar", 0.088 * sw, 0.078 * sw, 0.034 * hs, 14), m_trim, (0.0, 0.098 * hs, 0.010))

    # ── Role-Specific Body Layers (clean radial clearance, zero overlap!) ──
    if is_lorica:
        # 3 stacked curved steel Lorica Segmentata bands + rivets
        for bi, (bone, by_off, r_lo, r_hi) in enumerate((
            ("spine", 0.045, 0.132, 0.138),
            ("spine", 0.100, 0.139, 0.146),
            ("chest", 0.048, 0.147, 0.152),
        )):
            _attach_part(col, arm, bone, f"LorBand_{bi}", _make_cyl_along_y(f"LB_{bi}", r_lo * sw, r_hi * sw, 0.062 * hs, 16), m_steel, (0.0, by_off * hs, 0.0))
            _attach_part(col, arm, bone, f"LorRim_{bi}", _make_cyl_along_y(f"LR_{bi}", (r_lo + 0.004) * sw, (r_lo + 0.004) * sw, 0.010 * hs, 16), m_bronze, (0.0, (by_off - 0.026) * hs, 0.0))
        # Steel shoulder cuirass plates & brass brooches
        for sgn, nm in ((-1.0, "L"), (1.0, "R")):
            _attach_part(col, arm, f"shoulder_{nm}", f"Pauldron_{nm}", _make_sphere_mesh(f"Pauld_{nm}", 0.078 * sw, (1.02, 1.15, 0.96)), m_steel, (0.0, 0.036, 0.0))
            _attach_part(col, arm, f"shoulder_{nm}", f"PauldTrim_{nm}", _make_sphere_mesh(f"PTrim_{nm}", 0.056 * sw, (1.04, 0.55, 1.00)), m_bronze, (0.0, 0.058, 0.010))
        # Hanging leather pteruges skirt strips over player-colored tunic skirt
        if outfit.get("pteruges"):
            for i in range(6):
                ang = (i / 6.0) * math.pi * 2.0 + 0.25
                px = math.sin(ang) * 0.139 * sw
                pz = math.cos(ang) * 0.139 * sw
                _attach_part(
                    col, arm, "pelvis", f"Pter_{i}",
                    _make_box_mesh(f"PterM_{i}", (0.036, 0.105 * hs, 0.018)),
                    m_leather, (px, 0.020 * hs, pz), local_rot=(0.0, ang, 0.0), bevel=0.004,
                )
                _attach_part(col, arm, "pelvis", f"PterTip_{i}", _make_sphere_mesh(f"PT_{i}", 0.013, u=6, v=5), m_gold, (px, -0.028 * hs, pz))
        # Draped player-colored Legionary sagum cape down the back + gold clasp brooch!
        if outfit.get("cape"):
            _attach_part(
                col, arm, "chest", "CapeBack",
                _make_box_mesh("CapeB", (0.25 * sw, 0.35 * hs, 0.030)),
                m_plume, (0.0, -0.075 * hs, -0.154 * sw), local_rot=(math.radians(14.0), 0.0, 0.0), bevel=0.008,
            )
            _attach_part(
                col, arm, "chest", "CapeFold",
                _make_sphere_mesh("CapeF", 0.090 * sw, (1.55, 0.52, 0.74)),
                m_plume, (0.0, 0.088 * hs, -0.094 * sw),
            )
            _attach_part(col, arm, "chest", "CapeBrooch", _make_sphere_mesh("CBrooch", 0.024, (1.0, 1.0, 0.55)), m_gold, (-0.075 * sw, 0.088 * hs, 0.095 * sw))

    elif outfit.get("vest"):
        # Open-front dark leather woodsman jerkin (+0.022 margin outside tunic; center chest & sleeves stay player-colored!)
        for sgn, nm in ((-1.0, "L"), (1.0, "R")):
            _attach_part(col, arm, "spine", f"VestF_{nm}", _make_box_mesh(f"VF_{nm}", (0.104 * sw, 0.15 * hs, 0.032)), m_leather, (sgn * 0.074 * sw, 0.072 * hs, 0.112 * sw), local_rot=(0.0, sgn * math.radians(-24.0), 0.0), bevel=0.007)
            _attach_part(col, arm, "chest", f"VestC_{nm}", _make_box_mesh(f"VC_{nm}", (0.100 * sw, 0.11 * hs, 0.032)), m_leather, (sgn * 0.078 * sw, 0.052 * hs, 0.114 * sw), local_rot=(0.0, sgn * math.radians(-24.0), 0.0), bevel=0.007)
            for ri, (rbone, ry) in enumerate((("spine", 0.055 * hs), ("chest", 0.048 * hs))):
                _attach_part(col, arm, rbone, f"VestRiv_{nm}_{ri}", _make_sphere_mesh(f"VR_{nm}_{ri}", 0.009, u=6, v=5), m_bronze, (sgn * 0.046 * sw, ry, 0.138 * sw))
        _attach_part(col, arm, "spine", "VestBack", _make_box_mesh("VB", (0.23 * sw, 0.25 * hs, 0.038)), m_leather, (0.0, 0.11 * hs, -0.138 * sw), bevel=0.008)
        # Lumberjack rugged waist wrap/apron panel in front
        _attach_part(col, arm, "pelvis", "WoodApron", _make_box_mesh("WApr", (0.14 * sw, 0.17 * hs, 0.028)), m_boot, (0.0, 0.012 * hs, 0.132 * sw), bevel=0.007)

    elif outfit.get("apron"):
        # Builder curved tan-leather carpenter bib apron (+0.022 forward clearance) + cross straps + pocket & square!
        _attach_part(col, arm, "pelvis", "ApronLower", _make_box_mesh("ApronL", (0.178 * sw, 0.185 * hs, 0.028)), m_leather_tan, (0.0, 0.010 * hs, 0.142 * sw), bevel=0.008)
        _attach_part(col, arm, "spine", "ApronUpper", _make_box_mesh("ApronU", (0.158 * sw, 0.165 * hs, 0.028)), m_leather_tan, (0.0, 0.078 * hs, 0.142 * sw), bevel=0.008)
        _attach_part(col, arm, "spine", "ApronPocket", _make_box_mesh("AprPkt", (0.105 * sw, 0.068 * hs, 0.024)), m_leather, (0.0, 0.048 * hs, 0.160 * sw), bevel=0.005)
        for sgn in (-1.0, 1.0):
            _attach_part(col, arm, "spine", f"AprPktRiv_{sgn}", _make_sphere_mesh(f"APR_{sgn}", 0.008, u=6, v=5), m_bronze, (sgn * 0.040 * sw, 0.070 * hs, 0.172 * sw))
        # Protruding brass carpenter square tucked into pocket!
        _attach_part(col, arm, "spine", "ApronTool", _make_box_mesh("AprTool", (0.018, 0.075, 0.012)), m_gold, (0.028, 0.095 * hs, 0.164 * sw), local_rot=(0.0, 0.0, math.radians(-14.0)), bevel=0.002)
        for sgn, nm in ((-1.0, "L"), (1.0, "R")):
            _attach_part(col, arm, "chest", f"AprStrap_{nm}", _make_box_mesh(f"AS_{nm}", (0.024, 0.14 * hs, 0.024)), m_leather, (sgn * 0.068 * sw, 0.072 * hs, 0.118 * sw), local_rot=(math.radians(14.0), 0.0, 0.0), bevel=0.004)

    if outfit.get("yoke"):
        # Porter padded burlap shoulder yoke with leather binding strip & brass rivets
        _attach_part(col, arm, "chest", "YokePad", _make_sphere_mesh("YokeM", 0.132 * sw, (1.28, 0.56, 0.92)), m_burlap, (0.0, 0.092 * hs, -0.010))
        _attach_part(col, arm, "chest", "YokeBind", _make_box_mesh("YokeB", (0.295 * sw, 0.032 * hs, 0.042)), m_leather, (0.0, 0.104 * hs, 0.020), bevel=0.004)
        for sgn in (-1.0, 1.0):
            _attach_part(col, arm, "chest", f"YokeRiv_{sgn}", _make_sphere_mesh(f"YR_{sgn}", 0.009, u=6, v=5), m_bronze, (sgn * 0.115 * sw, 0.104 * hs, 0.042))
        _attach_part(col, arm, "chest", "YokeStrapF", _make_box_mesh("YokeF", (0.036, 0.11 * hs, 0.022)), m_leather, (0.0, 0.065 * hs, 0.125 * sw), bevel=0.004)

    if outfit.get("neckerchief"):
        # Friendly villager warm terracotta cloth neckerchief + front knot tail
        _attach_part(col, arm, "chest", "ScarfRing", _make_cyl_along_y("ScarfR", 0.096 * sw, 0.088 * sw, 0.044 * hs, 14), m_scarf, (0.0, 0.102 * hs, 0.008))
        _attach_part(col, arm, "chest", "ScarfTail", _make_box_mesh("ScarfT", (0.056, 0.085, 0.022)), m_scarf, (0.020, 0.062 * hs, 0.124 * sw), local_rot=(math.radians(12.0), 0.0, math.radians(-16.0)), bevel=0.005)
        # Diagonal leather cross-body strap connecting to side satchel
        _attach_part(col, arm, "spine", "CrossStrap", _make_box_mesh("CStrap", (0.026, 0.25 * hs, 0.022)), m_leather, (0.0, 0.095 * hs, 0.128 * sw), local_rot=(0.0, 0.0, math.radians(-38.0)), bevel=0.003)

    # ── Layered Hair & Role-Distinct Headgear ──
    hg = outfit.get("headgear", "hair_short")
    if hg == "hair_short":
        _attach_part(col, arm, "head", "HairCrown", _make_sphere_mesh("HairM", hr * 1.06, (1.03, 0.80, 1.05)), m_hair, (0.0, 0.042 + hr * 1.38, -hr * 0.12))
        _attach_part(col, arm, "head", "HairBack", _make_sphere_mesh("HairBk", hr * 0.92, (0.98, 0.76, 0.84)), m_hair, (0.0, 0.042 + hr * 0.86, -hr * 0.36))
        # Sculpted front bangs / tufts for lively face silhouette
        for i, ox in enumerate((-0.42, 0.0, 0.44)):
            _attach_part(col, arm, "head", f"Bang_{i}", _make_sphere_mesh(f"Bg_{i}", hr * 0.34, (1.1, 0.62, 0.72)), m_hair, (ox * hr, 0.042 + hr * 1.50, hr * 0.68), local_rot=(math.radians(16.0), 0.0, (i - 1) * math.radians(14.0)))
        for sgn in (-1.0, 1.0):
            _attach_part(col, arm, "head", f"Sideburn_{sgn}", _make_box_mesh(f"SB_{sgn}", (hr * 0.18, hr * 0.54, hr * 0.28)), m_hair, (sgn * hr * 0.88, 0.042 + hr * 0.98, hr * 0.16), bevel=0.005)
        if outfit.get("headband"):
            # Porter sweatband with fluttering knot tails at back!
            _attach_part(col, arm, "head", "Headband", _make_cyl_along_y("HBand", hr * 1.08, hr * 1.06, 0.040, 18), m_band, (0.0, 0.042 + hr * 1.28, -hr * 0.02))
            for sgn in (-1.0, 1.0):
                _attach_part(col, arm, "head", f"HB_Tail_{sgn}", _make_box_mesh(f"HBT_{sgn}", (0.028, 0.095, 0.014)), m_band, (sgn * 0.028, 0.042 + hr * 1.02, -hr * 1.08), local_rot=(math.radians(-26.0), 0.0, sgn * math.radians(18.0)), bevel=0.003)

    elif hg == "woodsman_cap":
        # Distinctive folded-brim forest-green felt woodsman cap with bright feather sprig!
        _attach_part(col, arm, "head", "CapDome", _make_sphere_mesh("CapM", hr * 1.12, (1.06, 0.84, 1.14)), m_green_felt, (0.0, 0.042 + hr * 1.50, -hr * 0.16))
        _attach_part(col, arm, "head", "CapBand", _make_cyl_along_y("CapB", hr * 1.16, hr * 1.12, 0.052, 16), m_leather, (0.0, 0.042 + hr * 1.32, -hr * 0.04))
        _attach_part(col, arm, "head", "CapFold", _make_sphere_mesh("CapF", hr * 0.72, (1.18, 0.56, 0.88)), m_green_felt, (0.0, 0.042 + hr * 1.98, -hr * 0.42), local_rot=(math.radians(-24.0), 0.0, 0.0))
        _attach_part(col, arm, "head", "HairBack", _make_sphere_mesh("HairB", hr * 0.88, (0.98, 0.72, 0.86)), m_hair, (0.0, 0.042 + hr * 0.82, -hr * 0.40))
        if outfit.get("feather"):
            _attach_part(col, arm, "head", "Feather", _make_box_mesh("Feath", (0.020, 0.145, 0.046)), m_feather, (hr * 0.92, 0.042 + hr * 1.88, -hr * 0.12), local_rot=(math.radians(-28.0), 0.0, math.radians(-26.0)), bevel=0.005)

    elif hg == "straw_hat":
        # Wide-brimmed golden woven craftsman hat (completely distinct silhouette from Woodcutter!)
        _attach_part(col, arm, "head", "StrawBrim", _make_cyl_along_y("SBrim", hr * 1.72, hr * 1.66, 0.028, 20), m_straw, (0.0, 0.042 + hr * 1.40, 0.0))
        _attach_part(col, arm, "head", "StrawCrown", _make_cyl_along_y("SCr", hr * 1.12, hr * 0.96, 0.125, 18), m_straw, (0.0, 0.042 + hr * 1.72, -hr * 0.02))
        _attach_part(col, arm, "head", "StrawBand", _make_cyl_along_y("SBand", hr * 1.15, hr * 1.12, 0.036, 18), m_scarf, (0.0, 0.042 + hr * 1.50, -hr * 0.02))
        _attach_part(col, arm, "head", "HairBack", _make_sphere_mesh("HairB", hr * 0.86, (0.98, 0.68, 0.84)), m_hair, (0.0, 0.042 + hr * 0.82, -hr * 0.38))

    elif hg == "galea_helmet":
        # Sculpted Roman Galea bronze helmet with rear neck guard, riveted brow, cheek plates & crest plume
        _attach_part(col, arm, "head", "HelmDome", _make_sphere_mesh("HelmM", hr * 1.14, (1.06, 0.90, 1.10)), m_bronze, (0.0, 0.042 + hr * 1.48, -hr * 0.06))
        _attach_part(col, arm, "head", "HelmRim", _make_cyl_along_y("HelmR", hr * 1.21, hr * 1.16, 0.040, 18), m_bronze, (0.0, 0.042 + hr * 1.33, -hr * 0.02))
        # Flared rear neck guard & raised brow visor ridge
        _attach_part(col, arm, "head", "NeckGuard", _make_box_mesh("NGuard", (hr * 1.72, 0.028, hr * 0.62)), m_bronze, (0.0, 0.042 + hr * 1.06, -hr * 1.08), local_rot=(math.radians(-32.0), 0.0, 0.0), bevel=0.005)
        _attach_part(col, arm, "head", "BrowPlate", _make_box_mesh("BPlate", (hr * 1.38, 0.032, 0.048)), m_gold, (0.0, 0.042 + hr * 1.34, hr * 1.04), bevel=0.004)
        for sgn in (-1.0, 1.0):
            _attach_part(col, arm, "head", f"Cheek_{sgn}", _make_box_mesh(f"Chk_{sgn}", (0.026, hr * 0.62, hr * 0.52)), m_bronze, (sgn * hr * 0.97, 0.042 + hr * 0.62, hr * 0.16), bevel=0.005)
        _attach_part(col, arm, "head", "CrestStem", _make_box_mesh("CrestS", (0.030, 0.125, 0.070)), m_gold, (0.0, 0.042 + hr * 2.26, -hr * 0.04), bevel=0.004)
        _attach_part(col, arm, "head", "CrestPlume", _make_sphere_mesh("PlumeM", 0.095, (0.42, 0.92, 1.92)), m_plume, (0.0, 0.042 + hr * 2.54, -hr * 0.12))

    # ── Limbs, Rolled Sleeve Cuffs, Wrist Bracers & Laced Boots/Greaves ──
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        _attach_part(col, arm, f"upper_arm_{side}", f"ShCap_{side}", _make_sphere_mesh(f"ShCap_{side}", 0.058 * sw), m_tunic, (0.0, 0.01, 0.0))
        _attach_part(col, arm, f"upper_arm_{side}", f"UArm_{side}", _make_cyl_along_y(f"UArm_{side}", 0.054 * sw, 0.045 * sw, 0.155 * hs, 12), m_tunic, (0.0, 0.078 * hs, 0.0))
        _attach_part(col, arm, f"upper_arm_{side}", f"SlvCuff_{side}", _make_cyl_along_y(f"SCuff_{side}", 0.050 * sw, 0.048 * sw, 0.026 * hs, 12), m_trim, (0.0, 0.138 * hs, 0.0))
        _attach_part(col, arm, f"forearm_{side}", f"FArm_{side}", _make_cyl_along_y(f"FArm_{side}", 0.044 * sw, 0.036 * sw, 0.135 * hs, 12), m_skin, (0.0, 0.068 * hs, 0.0))
        if outfit.get("bracers") or is_lorica:
            bmat = m_bronze if is_lorica else m_leather
            _attach_part(col, arm, f"forearm_{side}", f"Bracer_{side}", _make_cyl_along_y(f"Brc_{side}", 0.046 * sw, 0.041 * sw, 0.068 * hs, 12), bmat, (0.0, 0.088 * hs, 0.0))
        _attach_part(col, arm, f"hand_{side}", f"Hand_{side}", _make_sphere_mesh(f"Hand_{side}", 0.042, (0.95, 1.08, 0.92)), m_skin, (0.0, 0.022, 0.0))

        _attach_part(col, arm, f"thigh_{side}", f"Thigh_{side}", _make_cyl_along_y(f"Thigh_{side}", 0.062, 0.051, 0.175 * hs, 12), m_trouser, (0.0, 0.085 * hs, 0.0))
        shin_mat = m_bronze if is_lorica else m_boot
        _attach_part(col, arm, f"shin_{side}", f"Shin_{side}", _make_cyl_along_y(f"Shin_{side}", 0.052, 0.046, 0.142 * hs, 12), shin_mat, (0.0, 0.072 * hs, 0.0))
        _attach_part(col, arm, f"shin_{side}", f"Cuff_{side}", _make_cyl_along_y(f"Cuff_{side}", 0.060, 0.056, 0.036 * hs, 12), m_leather if not is_lorica else m_gold, (0.0, 0.030 * hs, 0.0))
        if not is_lorica:
            for li, (ly, lr) in enumerate(((0.062 * hs, 0.055), (0.098 * hs, 0.052))):
                _attach_part(col, arm, f"shin_{side}", f"Lace_{side}_{li}", _make_cyl_along_y(f"Lc_{side}_{li}", lr, lr, 0.014 * hs, 12), m_leather_tan, (0.0, ly, 0.0))
        _attach_part(col, arm, f"foot_{side}", f"Boot_{side}", _make_box_mesh(f"Boot_{side}", (0.090, 0.152, 0.062)), m_boot, (0.0, 0.048, -0.002), bevel=0.014)
        _attach_part(col, arm, f"foot_{side}", f"Sole_{side}", _make_box_mesh(f"Sole_{side}", (0.094, 0.158, 0.020)), m_sole, (0.0, 0.048, -0.036), bevel=0.004)

    # ── Detailed Held Tools & Curved Roman Weapons ──
    tool = outfit.get("tool", "none")
    if tool == "axe":
        _attach_part(col, arm, "hand_R", "AxeHandle", _make_cyl_along_y("AxeH", 0.020, 0.017, 0.50, 8), m_timber_dark, (0.0, 0.03, 0.19), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach_part(col, arm, "hand_R", "AxeGrip", _make_cyl_along_y("AxeG", 0.023, 0.022, 0.11, 8), m_leather, (0.0, 0.03, 0.03), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach_part(col, arm, "hand_R", "AxeButt", _make_sphere_mesh("AxeButt", 0.022, u=8, v=6), m_bronze, (0.0, 0.03, -0.06))
        _attach_part(col, arm, "hand_R", "AxeCollar", _make_box_mesh("AxeC", (0.036, 0.048, 0.052)), m_leather, (0.0, 0.03, 0.36), bevel=0.004)
        _attach_part(col, arm, "hand_R", "AxeBlade", _make_box_mesh("AxeB", (0.024, 0.17, 0.12)), m_steel, (0.0, 0.03, 0.38), bevel=0.005)
        _attach_part(col, arm, "hand_R", "AxeEdge", _make_box_mesh("AxeE", (0.012, 0.18, 0.026)), m_sclera, (0.0, 0.03, 0.44), bevel=0.003)
    elif tool == "mallet":
        _attach_part(col, arm, "hand_R", "MalletH", _make_cyl_along_y("MalH", 0.019, 0.017, 0.36, 8), m_wood, (0.0, 0.03, 0.14), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach_part(col, arm, "hand_R", "MalletHead", _make_cyl_along_y("MalHead", 0.060, 0.060, 0.165, 12), m_wood, (0.0, 0.03, 0.29), local_rot=(0.0, 0.0, math.pi * 0.5))
        for sx in (-0.068, 0.068):
            _attach_part(col, arm, "hand_R", f"MalBand_{sx}", _make_cyl_along_y(f"MB_{sx}", 0.064, 0.064, 0.020, 12), m_steel, (sx, 0.03, 0.29), local_rot=(0.0, 0.0, math.pi * 0.5))
    elif tool == "gladius":
        _attach_part(col, arm, "hand_R", "Hilt", _make_cyl_along_y("Hilt", 0.019, 0.019, 0.12, 8), m_leather, (0.0, 0.03, 0.02), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach_part(col, arm, "hand_R", "Pommel", _make_sphere_mesh("Pommel", 0.030), m_gold, (0.0, 0.03, -0.05))
        _attach_part(col, arm, "hand_R", "Guard", _make_box_mesh("Guard", (0.104, 0.042, 0.030)), m_gold, (0.0, 0.03, 0.08), bevel=0.005)
        _attach_part(col, arm, "hand_R", "Blade", _make_tapered_blade_mesh("Blade", 0.050, 0.038, 0.018, 0.36), m_steel, (0.0, 0.03, 0.095))
        # Leather scabbard hanging at left hip
        _attach_part(col, arm, "pelvis", "Scabbard", _make_box_mesh("Scab", (0.034, 0.24, 0.048)), m_leather, (-0.145 * sw, -0.02, -0.04), local_rot=(math.radians(24.0), 0.0, 0.0), bevel=0.005)
        _attach_part(col, arm, "pelvis", "ScabTip", _make_sphere_mesh("ScabT", 0.022, u=8, v=6), m_gold, (-0.145 * sw, -0.13, -0.09))

    if outfit.get("shield") == "scutum":
        # Curved Roman rectangular Scutum with brass rim, player-colored painted face & domed central boss
        _attach_part(col, arm, "forearm_L", "ScutumRim", _make_curved_scutum_mesh("ScutR", 0.41, 0.30, 0.026, 0.056), m_gold, (0.042, 0.06, 0.04), local_rot=(0.0, math.radians(16.0), 0.0))
        _attach_part(col, arm, "forearm_L", "ScutumFace", _make_curved_scutum_mesh("ScutF", 0.36, 0.25, 0.030, 0.058), m_plume, (0.046, 0.06, 0.04), local_rot=(0.0, math.radians(16.0), 0.0))
        _attach_part(col, arm, "forearm_L", "ScutumBoss", _make_sphere_mesh("ScutB", 0.052, (0.58, 1.0, 1.0)), m_gold, (0.132, 0.06, 0.04))
        for dy in (-0.11, 0.11):
            _attach_part(col, arm, "forearm_L", f"ScutWing_{dy}", _make_box_mesh(f"SW_{dy}", (0.020, 0.036, 0.095)), m_gold, (0.118, 0.06 + dy, 0.04), local_rot=(0.0, math.radians(16.0), 0.0), bevel=0.003)

    if (
        hg in ("archer_hood", "farmer_straw", "explorer_hat", "miner_helm")
        or any(outfit.get(k) for k in ("quiver", "suspenders", "backpack", "miner_harness"))
        or tool in ("bow", "scythe", "geo_hammer", "pickaxe")
    ):
        gear_mats = {
            "olive": m_green_felt,
            "leather": m_leather,
            "leather_tan": m_leather_tan,
            "boot": m_boot,
            "bronze": m_bronze,
            "gold": m_gold,
            "steel": m_steel,
            "straw": m_straw,
            "hair": m_hair,
            "wood": m_wood,
            "timber_dark": m_timber_dark,
            "burlap": m_burlap,
            "scarf": m_scarf,
            "trim": m_trim,
            "feather": m_feather,
            "iron_dark": m_iron_dark,
            "lamp_glow": mats.solid("lamp_glow", (1.0, 0.84, 0.34), roughness=0.25, emission=3.4),
        }
        apply_roman_unit_gear(
            col, arm, outfit, hr, sw, hs, gear_mats,
            _attach_part, _make_sphere_mesh, _make_cyl_along_y, _make_box_mesh,
        )

    carry_empty = bpy.data.objects.new("socket_carry", None)
    col.objects.link(carry_empty)
    carry_empty.parent = arm
    carry_empty.parent_type = "BONE"
    carry_empty.parent_bone = "chest"
    carry_empty.location = (0.0, 0.02, 0.24)

    mouth_empty = bpy.data.objects.new("socket_mouth", None)
    col.objects.link(mouth_empty)
    mouth_empty.parent = arm
    mouth_empty.parent_type = "BONE"
    mouth_empty.parent_bone = "head"
    mouth_empty.location = (0.0, hr * 0.62, hr * 0.96)

    return {
        "pivot": pivot,
        "armature": arm,
        "col": col,
        "carry_socket": carry_empty,
        "mouth_socket": mouth_empty,
        "custom": False,
    }
