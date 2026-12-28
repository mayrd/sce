"""
Studio Asset Pipeline v4 — Stylized Settlers-IV 3D Humanoid Rig Builder

Builds a charming ~4.5-head-tall Roman settler/worker/legionary rigged to a
shared 20-bone Armature. All bones align their local axes deterministically:
  - local +Y = head -> tail (limb / spine longitudinal axis)
  - local +Z = character forward (-Y world at rest)
  - local +X = character right (+X world at rest)
All bone-parented cylinders & boxes are authored in this exact local frame so
zero rotation distortion can occur across any direction or animation pose.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Dict, Tuple

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]


def _make_sphere_mesh(name: str, r: float, scale=(1.0, 1.0, 1.0), u=16, v=12):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r)
    for vert in bm.verts:
        vert.co.x *= scale[0]
        vert.co.y *= scale[1]
        vert.co.z *= scale[2]
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    return mesh


def _make_cyl_along_y(name: str, r_head: float, r_tail: float, length: float, verts=14):
    """Create cone/cylinder whose axis runs along local +Y (matching Blender bone axis)."""
    bm = bmesh.new()
    # create_cone runs along Z from -depth/2 (radius1) to +depth/2 (radius2).
    # Rotate -90 deg around X so -Z -> +Y (r1 at -Y = head side, r2 at +Y = tail side).
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=verts,
        radius1=r_head, radius2=r_tail, depth=length,
    )
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(-math.pi * 0.5, 3, "X"))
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

    # Character faces world -Y. Local +Z aligned toward world -Y for all torso/limb bones!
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
        # Foot runs forward (-Y) along ground; align roll +Z upward so shoe flat rests nicely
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

    # Rich painterly Settlers-IV materials
    m_tunic = mats.textured("tunic", uv_scale=2.4, bump_strength=0.14, is_player_color=True)
    m_skin = mats.solid("skin", mats.color("skin"), roughness=0.72, ao_strength=0.22)
    m_hair = mats.solid("hair", mats.color(outfit.get("hairColor", "hairDark")), roughness=0.82)
    m_leather = mats.solid("leather", mats.color("leather"), roughness=0.74)
    m_boot = mats.solid("boot", mats.color("leatherDark"), roughness=0.68)
    m_trouser = mats.solid("trouser", (0.45, 0.34, 0.24), roughness=0.84)
    m_steel = mats.solid("steel", (0.80, 0.83, 0.88), roughness=0.38, metallic=0.68, ao_strength=0.32)
    m_bronze = mats.solid("bronze", (0.86, 0.64, 0.30), roughness=0.36, metallic=0.72, ao_strength=0.32)
    m_gold = mats.solid("gold", (0.96, 0.78, 0.30), roughness=0.30, metallic=0.78, ao_strength=0.28)
    m_wood = mats.textured("planks", uv_scale=2.4, bump_strength=0.32)
    m_eye = mats.solid("eye", (0.09, 0.07, 0.06), roughness=0.28)
    m_plume = mats.solid("plume_pc", (0.88, 0.88, 0.88), roughness=0.78, is_player_color=True)

    pivot = bpy.data.objects.new("TurnPivot", None)
    col.objects.link(pivot)
    arm = _create_armature(col, props)
    arm.parent = pivot

    # ── Torso, Flared Tunic Skirt, Leather Hem Trim, Belt & Pouch ──
    _attach_part(col, arm, "pelvis", "TunicSkirt", _make_cyl_along_y("Skirt", 0.145 * sw, 0.118 * sw, 0.19 * hs, 16), m_tunic, (0.0, 0.01 * hs, 0.0))
    _attach_part(col, arm, "pelvis", "SkirtHem", _make_cyl_along_y("SkirtHem", 0.149 * sw, 0.146 * sw, 0.026 * hs, 16), m_leather, (0.0, -0.072 * hs, 0.0))
    _attach_part(col, arm, "pelvis", "Belt", _make_cyl_along_y("Belt", 0.125 * sw, 0.125 * sw, 0.045 * hs, 16), m_leather, (0.0, 0.095 * hs, 0.0))
    _attach_part(col, arm, "pelvis", "Buckle", _make_box_mesh("Buckle", (0.048, 0.036, 0.025)), m_gold, (0.0, 0.095 * hs, 0.124 * sw), bevel=0.005)
    if outfit.get("pouch"):
        _attach_part(col, arm, "pelvis", "Pouch", _make_sphere_mesh("Pouch", 0.046 * hs, (0.9, 1.1, 0.75)), m_leather, (0.12 * sw, 0.055 * hs, 0.03))

    _attach_part(col, arm, "spine", "TorsoLower", _make_cyl_along_y("TorsoL", 0.118 * sw, 0.136 * sw, 0.15 * hs, 16), m_tunic, (0.0, 0.07 * hs, 0.0))
    _attach_part(col, arm, "chest", "TorsoUpper", _make_sphere_mesh("TorsoU", 0.138 * sw, (1.06, 0.88, 0.82)), m_tunic, (0.0, 0.055 * hs, 0.0))

    # ── Armor / Artisan Apron ──
    if outfit.get("armor") == "lorica":
        _attach_part(col, arm, "chest", "LoricaChest", _make_cyl_along_y("LoricaC", 0.132 * sw, 0.146 * sw, 0.14 * hs, 16), m_steel, (0.0, 0.055 * hs, 0.0))
        _attach_part(col, arm, "spine", "LoricaWaist", _make_cyl_along_y("LoricaW", 0.124 * sw, 0.134 * sw, 0.12 * hs, 16), m_steel, (0.0, 0.075 * hs, 0.0))
        for sgn, nm in ((-1.0, "L"), (1.0, "R")):
            _attach_part(col, arm, f"shoulder_{nm}", f"Pauldron_{nm}", _make_sphere_mesh(f"Pauld_{nm}", 0.072 * sw, (1.0, 1.18, 0.92)), m_steel, (0.0, 0.035, 0.0))
    elif outfit.get("apron"):
        _attach_part(col, arm, "pelvis", "ApronLower", _make_box_mesh("ApronL", (0.175 * sw, 0.18 * hs, 0.032)), m_leather, (0.0, 0.01 * hs, 0.125 * sw), bevel=0.008)
        _attach_part(col, arm, "spine", "ApronUpper", _make_box_mesh("ApronU", (0.155 * sw, 0.16 * hs, 0.030)), m_leather, (0.0, 0.075 * hs, 0.124 * sw), bevel=0.008)

    # ── Charming Oversized Settlers-IV Head (~4.5 heads ratio) ──
    hr = 0.122 * head_sc
    _attach_part(col, arm, "head", "Neck", _make_cyl_along_y("Neck", 0.050, 0.052, 0.06, 12), m_skin, (0.0, 0.015, 0.0))
    _attach_part(col, arm, "head", "HeadSphere", _make_sphere_mesh("HeadM", hr, (0.98, 1.04, 0.98), u=18, v=14), m_skin, (0.0, 0.04 + hr * 0.92, 0.0))
    _attach_part(col, arm, "head", "Nose", _make_sphere_mesh("NoseM", hr * 0.22, (0.85, 0.85, 1.15)), m_skin, (0.0, 0.04 + hr * 0.74, hr * 1.01))
    for sgn in (-1.0, 1.0):
        _attach_part(col, arm, "head", f"Eye_{sgn}", _make_sphere_mesh(f"EyeM_{sgn}", hr * 0.135), m_eye, (sgn * hr * 0.35, 0.04 + hr * 0.94, hr * 0.94))
        _attach_part(col, arm, "head", f"Brow_{sgn}", _make_box_mesh(f"BrowM_{sgn}", (hr * 0.30, hr * 0.07, hr * 0.07)), m_hair, (sgn * hr * 0.35, 0.04 + hr * 1.14, hr * 0.93), local_rot=(0.0, 0.0, sgn * math.radians(-8.0)), bevel=0.003)
        _attach_part(col, arm, "head", f"Ear_{sgn}", _make_sphere_mesh(f"EarM_{sgn}", hr * 0.21, (0.52, 0.88, 0.72)), m_skin, (sgn * hr * 0.95, 0.04 + hr * 0.88, 0.0))

    if outfit.get("beard"):
        _attach_part(col, arm, "head", "Beard", _make_sphere_mesh("BeardM", hr * 0.80, (1.02, 0.78, 0.78)), m_hair, (0.0, 0.04 + hr * 0.36, hr * 0.56))

    hg = outfit.get("headgear", "hair_short")
    if hg == "hair_short":
        _attach_part(col, arm, "head", "HairCap", _make_sphere_mesh("HairM", hr * 1.05, (1.02, 0.80, 1.04)), m_hair, (0.0, 0.04 + hr * 1.38, -hr * 0.10))
    elif hg in ("wool_cap", "mason_cap"):
        cc = outfit.get("capColor", [0.46, 0.30, 0.16])
        m_cap = mats.solid(f"cap_{spec['id']}", tuple(cc), roughness=0.84)
        _attach_part(col, arm, "head", "CapDome", _make_sphere_mesh("CapM", hr * 1.10, (1.06, 0.78, 1.06)), m_cap, (0.0, 0.04 + hr * 1.48, -hr * 0.08))
        _attach_part(col, arm, "head", "CapBrim", _make_cyl_along_y("CapB", hr * 1.16, hr * 1.10, 0.036, 16), m_cap, (0.0, 0.04 + hr * 1.36, 0.0))
        _attach_part(col, arm, "head", "HairBack", _make_sphere_mesh("HairB", hr * 0.88, (0.98, 0.70, 0.88)), m_hair, (0.0, 0.04 + hr * 0.82, -hr * 0.38))
    elif hg == "galea_helmet":
        _attach_part(col, arm, "head", "HelmDome", _make_sphere_mesh("HelmM", hr * 1.12, (1.05, 0.88, 1.08)), m_bronze, (0.0, 0.04 + hr * 1.48, -hr * 0.06))
        _attach_part(col, arm, "head", "HelmRim", _make_cyl_along_y("HelmR", hr * 1.19, hr * 1.15, 0.038, 16), m_bronze, (0.0, 0.04 + hr * 1.34, -hr * 0.02))
        for sgn in (-1.0, 1.0):
            _attach_part(col, arm, "head", f"Cheek_{sgn}", _make_box_mesh(f"Chk_{sgn}", (0.025, hr * 0.58, hr * 0.50)), m_bronze, (sgn * hr * 0.96, 0.04 + hr * 0.64, hr * 0.14), bevel=0.005)
        _attach_part(col, arm, "head", "CrestStem", _make_box_mesh("CrestS", (0.028, 0.11, 0.06)), m_gold, (0.0, 0.04 + hr * 2.28, -hr * 0.04))
        _attach_part(col, arm, "head", "CrestPlume", _make_sphere_mesh("PlumeM", 0.088, (0.42, 0.95, 1.72)), m_plume, (0.0, 0.04 + hr * 2.52, -hr * 0.10))

    # ── Limbs (properly aligned along bone +Y!) ──
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        _attach_part(col, arm, f"upper_arm_{side}", f"ShCap_{side}", _make_sphere_mesh(f"ShCap_{side}", 0.056 * sw), m_tunic, (0.0, 0.01, 0.0))
        _attach_part(col, arm, f"upper_arm_{side}", f"UArm_{side}", _make_cyl_along_y(f"UArm_{side}", 0.052 * sw, 0.044 * sw, 0.155 * hs, 12), m_tunic, (0.0, 0.078 * hs, 0.0))
        _attach_part(col, arm, f"forearm_{side}", f"FArm_{side}", _make_cyl_along_y(f"FArm_{side}", 0.043 * sw, 0.036 * sw, 0.135 * hs, 12), m_skin, (0.0, 0.068 * hs, 0.0))
        _attach_part(col, arm, f"hand_{side}", f"Hand_{side}", _make_sphere_mesh(f"Hand_{side}", 0.042, (0.95, 1.08, 0.92)), m_skin, (0.0, 0.022, 0.0))

        _attach_part(col, arm, f"thigh_{side}", f"Thigh_{side}", _make_cyl_along_y(f"Thigh_{side}", 0.060, 0.050, 0.175 * hs, 12), m_trouser, (0.0, 0.085 * hs, 0.0))
        _attach_part(col, arm, f"shin_{side}", f"Shin_{side}", _make_cyl_along_y(f"Shin_{side}", 0.050, 0.045, 0.142 * hs, 12), m_boot, (0.0, 0.072 * hs, 0.0))
        _attach_part(col, arm, f"shin_{side}", f"Cuff_{side}", _make_cyl_along_y(f"Cuff_{side}", 0.058, 0.054, 0.038 * hs, 12), m_leather, (0.0, 0.032 * hs, 0.0))
        _attach_part(col, arm, f"foot_{side}", f"Boot_{side}", _make_box_mesh(f"Boot_{side}", (0.088, 0.148, 0.070)), m_boot, (0.0, 0.048, -0.008), bevel=0.015)

    # ── Held Tools & Weapons (right hand `hand_R` points down, +Z = forward!) ──
    tool = outfit.get("tool", "none")
    if tool == "axe":
        _attach_part(col, arm, "hand_R", "AxeHandle", _make_cyl_along_y("AxeH", 0.018, 0.016, 0.46, 8), m_wood, (0.0, 0.03, 0.18), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach_part(col, arm, "hand_R", "AxeBlade", _make_box_mesh("AxeB", (0.022, 0.14, 0.11)), m_steel, (0.0, 0.03, 0.36), bevel=0.005)
    elif tool == "mallet":
        _attach_part(col, arm, "hand_R", "MalletH", _make_cyl_along_y("MalH", 0.018, 0.016, 0.34, 8), m_wood, (0.0, 0.03, 0.14), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach_part(col, arm, "hand_R", "MalletHead", _make_cyl_along_y("MalHead", 0.056, 0.056, 0.15, 10), m_wood, (0.0, 0.03, 0.28), local_rot=(0.0, 0.0, math.pi * 0.5))
    elif tool == "gladius":
        _attach_part(col, arm, "hand_R", "Hilt", _make_cyl_along_y("Hilt", 0.018, 0.018, 0.12, 8), m_leather, (0.0, 0.03, 0.02), local_rot=(math.pi * 0.5, 0.0, 0.0))
        _attach_part(col, arm, "hand_R", "Pommel", _make_sphere_mesh("Pommel", 0.028), m_gold, (0.0, 0.03, -0.05))
        _attach_part(col, arm, "hand_R", "Guard", _make_box_mesh("Guard", (0.095, 0.036, 0.028)), m_gold, (0.0, 0.03, 0.08), bevel=0.005)
        _attach_part(col, arm, "hand_R", "Blade", _make_box_mesh("Blade", (0.044, 0.016, 0.34)), m_steel, (0.0, 0.03, 0.25), bevel=0.004)

    if outfit.get("shield") == "scutum":
        # Downward bone local +X points OUTWARD (-X world) on forearm_L!
        _attach_part(col, arm, "forearm_L", "ScutumRim", _make_box_mesh("ScutR", (0.032, 0.38, 0.27)), m_gold, (0.068, 0.06, 0.04), local_rot=(0.0, math.radians(16.0), 0.0), bevel=0.009)
        _attach_part(col, arm, "forearm_L", "ScutumFace", _make_box_mesh("ScutF", (0.038, 0.34, 0.23)), m_plume, (0.074, 0.06, 0.04), local_rot=(0.0, math.radians(16.0), 0.0), bevel=0.006)
        _attach_part(col, arm, "forearm_L", "ScutumBoss", _make_sphere_mesh("ScutB", 0.048, (0.55, 1.0, 1.0)), m_gold, (0.102, 0.06, 0.04))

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
