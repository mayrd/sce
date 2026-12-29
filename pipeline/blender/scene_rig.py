"""
Studio Asset Pipeline v4 — Blender 4.0 Scene, Camera, Lighting & Multi-Pass Rig

Configures Cycles CPU with OpenImageDenoise, exact 2:1 orthographic dimetric
camera (`rot_x=60°, rot_z=45°`), golden-hour Mediterranean lighting, shadow
catcher ground plane, and single-pass multi-output compositor (beauty RGBA,
PlayerMask AOV, linear depth PNG, view normal PNG).
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Dict, Tuple

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Vector


def reset_scene() -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_adaptive_sampling = True
    avail_denoisers = [i.identifier for i in scene.cycles.bl_rna.properties["denoiser"].enum_items]
    if "OPENIMAGEDENOISE" in avail_denoisers:
        scene.cycles.use_denoising = True
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
        scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    elif "NLM" in avail_denoisers:
        scene.cycles.use_denoising = True
        scene.cycles.denoiser = "NLM"
    else:
        scene.cycles.use_denoising = False
    scene.cycles.samples = 24
    scene.cycles.adaptive_threshold = 0.035
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 1
    scene.cycles.transmission_bounces = 0
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.sample_clamp_indirect = 4.0
    scene.cycles.seed = 0
    scene.cycles.use_animated_seed = False
    scene.render.use_persistent_data = True
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"

    # Rich vibrant Settlers-IV colors (not washed-out AgX)
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.05
    scene.view_settings.gamma = 1.0
    return scene


def configure_render_quality(scene: bpy.types.Scene, cfg: Dict[str, Any], samples: int) -> None:
    ren = cfg["render"]
    scene.cycles.samples = int(samples)
    scene.cycles.adaptive_threshold = float(ren.get("adaptiveThreshold", 0.035))
    scene.cycles.max_bounces = int(ren.get("maxBounces", 3))
    scene.cycles.diffuse_bounces = int(ren.get("diffuseBounces", 2))
    scene.cycles.glossy_bounces = int(ren.get("glossyBounces", 1))
    avail_denoisers = [i.identifier for i in scene.cycles.bl_rna.properties["denoiser"].enum_items]
    scene.cycles.use_denoising = bool(ren.get("useDenoising", True)) and bool(avail_denoisers)


def setup_dimetric_camera(
    scene: bpy.types.Scene,
    cfg: Dict[str, Any],
    logical_w: int,
    logical_h: int,
    anchor_x: float,
    anchor_y: float,
    supersample: float | None = None,
) -> bpy.types.Object:
    ss = float(supersample if supersample is not None else cfg["render"]["supersample"])
    scale = int(cfg["scale"])
    render_w = max(16, int(round(logical_w * scale * ss)))
    render_h = max(16, int(round(logical_h * scale * ss)))

    scene.render.resolution_x = render_w
    scene.render.resolution_y = render_h
    scene.render.resolution_percentage = 100
    scene.render.pixel_aspect_x = 1.0
    scene.render.pixel_aspect_y = 1.0

    cam_cfg = cfg["camera"]
    rot_x = math.radians(float(cam_cfg["rotXDeg"]))
    rot_y = math.radians(float(cam_cfg["rotYDeg"]))
    rot_z = math.radians(float(cam_cfg["rotZDeg"]))

    cam_data = bpy.data.cameras.new("IsoCamera")
    cam_data.type = "ORTHO"
    cam_data.clip_start = 0.1
    cam_data.clip_end = 100.0
    cam_data.sensor_fit = "HORIZONTAL"

    # Exact 2:1 dimetric scale: 1 world unit along +X projects to +32 logical px X, +16 logical px Y
    ortho_scale = (logical_w / float(cam_cfg["logicalTileW"])) * math.sqrt(2.0)
    cam_data.ortho_scale = ortho_scale
    cam_data.shift_x = (0.5 - anchor_x)
    # sensor_fit=HORIZONTAL => frame height = ortho_scale * (H / W)
    # v_origin = 0.5 - shift_y * (W / H) => target v = 1 - anchor_y
    cam_data.shift_y = (anchor_y - 0.5) * (render_h / float(render_w))

    cam_obj = bpy.data.objects.new("IsoCamera", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.rotation_euler = Euler((rot_x, rot_y, rot_z), "XYZ")

    # Place camera along its local +Z axis at distance 16 from world origin
    fwd = cam_obj.rotation_euler.to_matrix() @ Vector((0.0, 0.0, 1.0))
    cam_obj.location = fwd * 16.0
    scene.camera = cam_obj
    bpy.context.view_layer.update()
    return cam_obj


def setup_lighting_and_world(scene: bpy.types.Scene, cfg: Dict[str, Any], is_unit: bool = False) -> None:
    lt = cfg["lighting"]

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    bg = nt.nodes.new("ShaderNodeBackground")
    if is_unit:
        # Warm Mediterranean haze eliminates the cold blue-gray cast on skin, steel & cloth
        bg.inputs["Color"].default_value = (0.90, 0.84, 0.74, 1.0)
        bg.inputs["Strength"].default_value = 0.50
    else:
        sky = lt["skyColor"]
        bg.inputs["Color"].default_value = (sky[0], sky[1], sky[2], 1.0)
        bg.inputs["Strength"].default_value = float(lt["skyEnergy"])
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Warm golden-hour key sun (casts crisp soft shadows toward bottom-right)
    sun_data = bpy.data.lights.new("KeySun", type="SUN")
    sun_data.color = (1.0, 0.90, 0.70) if is_unit else tuple(lt["sunColor"])
    sun_data.energy = 3.10 if is_unit else float(lt["sunEnergy"])
    sun_data.angle = math.radians(float(lt["sunAngleDeg"]))
    sun_obj = bpy.data.objects.new("KeySun", sun_data)
    sr = lt["sunRotDeg"]
    sun_obj.rotation_euler = Euler((math.radians(sr[0]), math.radians(sr[1]), math.radians(sr[2])), "XYZ")
    scene.collection.objects.link(sun_obj)

    # Subtle warm ground bounce fill from camera-front-bottom
    fill_data = bpy.data.lights.new("WarmBounce", type="SUN")
    fill_data.color = (0.96, 0.70, 0.44) if is_unit else tuple(lt["bounceColor"])
    fill_data.energy = 0.54 if is_unit else float(lt["bounceEnergy"])
    fill_data.angle = math.radians(40.0)
    fill_obj = bpy.data.objects.new("WarmBounce", fill_data)
    fill_obj.rotation_euler = Euler((math.radians(125.0), math.radians(0.0), math.radians(38.0)), "XYZ")
    scene.collection.objects.link(fill_obj)

    # Warm sunlit rim on units (buildings keep CoolRim untouched)
    rim_name = "WarmRim" if is_unit else "CoolRim"
    rim_data = bpy.data.lights.new(rim_name, type="SUN")
    rim_data.color = (1.0, 0.88, 0.68) if is_unit else (0.72, 0.84, 1.0)
    rim_data.energy = 0.44 if is_unit else 0.65
    rim_data.angle = math.radians(18.0)
    rim_obj = bpy.data.objects.new(rim_name, rim_data)
    rim_obj.rotation_euler = Euler((math.radians(52.0), math.radians(0.0), math.radians(142.0)), "XYZ")
    scene.collection.objects.link(rim_obj)


def add_shadow_catcher_plane(
    scene: bpy.types.Scene,
    size: float = 3.4,
    z: float = 0.0,
    circular: bool = False,
) -> bpy.types.Object:
    if circular:
        bpy.ops.mesh.primitive_circle_add(vertices=28, radius=size, fill_type="NGON", location=(0.0, 0.0, z))
    else:
        bpy.ops.mesh.primitive_plane_add(size=size, location=(0.0, 0.0, z))
    plane = bpy.context.active_object
    plane.name = "ShadowCatcher"
    plane.is_shadow_catcher = True
    mat = bpy.data.materials.new("ShadowCatcherMat")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        bsdf.inputs["Roughness"].default_value = 1.0
    plane.data.materials.append(mat)
    return plane


def setup_passes_and_compositor(
    scene: bpy.types.Scene,
    out_dir: Path,
    frame_prefix: str = "frame",
) -> Dict[str, bpy.types.Node]:
    """Enable PlayerMask AOV, Z depth & Normal passes, and single-pass File Output."""
    out_dir.mkdir(parents=True, exist_ok=True)
    vl = scene.view_layers[0]
    vl.use_pass_z = True
    vl.use_pass_normal = True

    existing = {a.name for a in vl.aovs}
    for aov_name in ("PlayerMask", "GroundMask"):
        if aov_name not in existing:
            aov = vl.aovs.add()
            aov.name = aov_name
            aov.type = "VALUE"

    scene.use_nodes = True
    nt = scene.node_tree
    nt.nodes.clear()

    rl = nt.nodes.new("CompositorNodeRLayers")
    rl.location = (-400, 0)

    # Map linear orthographic camera distance (16 +/- 5) into [0..1] for depth-contour detection
    depth_map = nt.nodes.new("CompositorNodeMapRange")
    depth_map.location = (-120, -140)
    depth_map.use_clamp = True
    depth_map.inputs["From Min"].default_value = 11.0
    depth_map.inputs["From Max"].default_value = 21.0
    depth_map.inputs["To Min"].default_value = 0.0
    depth_map.inputs["To Max"].default_value = 1.0
    nt.links.new(rl.outputs["Depth"], depth_map.inputs["Value"])

    # Convert normal (-1..1) -> (0..1)
    norm_mul = nt.nodes.new("CompositorNodeMixRGB")
    norm_mul.blend_type = "MULTIPLY"
    norm_mul.inputs["Fac"].default_value = 1.0
    norm_mul.inputs[2].default_value = (0.5, 0.5, 0.5, 1.0)
    norm_mul.location = (-160, -320)
    nt.links.new(rl.outputs["Normal"], norm_mul.inputs[1])

    norm_add = nt.nodes.new("CompositorNodeMixRGB")
    norm_add.blend_type = "ADD"
    norm_add.inputs["Fac"].default_value = 1.0
    norm_add.inputs[2].default_value = (0.5, 0.5, 0.5, 1.0)
    norm_add.location = (20, -320)
    nt.links.new(norm_mul.outputs["Image"], norm_add.inputs[1])

    fo = nt.nodes.new("CompositorNodeOutputFile")
    fo.location = (280, 0)
    fo.base_path = str(out_dir)
    fo.format.file_format = "PNG"
    fo.format.color_depth = "8"
    fo.format.color_mode = "RGBA"

    # Replace default slot with named pass slots (file_slots.new returns a socket; format lives on file_slots[i])
    fo.file_slots.clear()
    specs = [
        (f"{frame_prefix}_beauty_", "RGBA"),
        (f"{frame_prefix}_mask_", "BW"),
        (f"{frame_prefix}_depth_", "BW"),
        (f"{frame_prefix}_normal_", "RGB"),
        (f"{frame_prefix}_ground_", "BW"),
    ]
    for i, (slot_path, mode) in enumerate(specs):
        fo.file_slots.new(slot_path)
        fs = fo.file_slots[i]
        fs.use_node_format = False
        fs.format.file_format = "PNG"
        fs.format.color_depth = "8"
        fs.format.color_mode = mode

    nt.links.new(rl.outputs["Image"], fo.inputs[0])
    nt.links.new(rl.outputs["PlayerMask"], fo.inputs[1])
    nt.links.new(depth_map.outputs["Value"], fo.inputs[2])
    nt.links.new(norm_add.outputs["Image"], fo.inputs[3])
    nt.links.new(rl.outputs["GroundMask"], fo.inputs[4])

    comp = nt.nodes.new("CompositorNodeComposite")
    comp.location = (280, 220)
    nt.links.new(rl.outputs["Image"], comp.inputs["Image"])

    return {"output_node": fo, "rl_node": rl}


def set_output_prefix(output_node: bpy.types.Node, prefix: str) -> None:
    """Update CompositorNodeOutputFile slot prefixes for sequential renders in same process."""
    output_node.file_slots[0].path = f"{prefix}_beauty_"
    output_node.file_slots[1].path = f"{prefix}_mask_"
    output_node.file_slots[2].path = f"{prefix}_depth_"
    output_node.file_slots[3].path = f"{prefix}_normal_"
    output_node.file_slots[4].path = f"{prefix}_ground_"


def project_world_to_logical_px(
    scene: bpy.types.Scene,
    cam: bpy.types.Object,
    world_pos: Tuple[float, float, float],
    logical_w: int,
    logical_h: int,
    anchor_x: float,
    anchor_y: float,
) -> Dict[str, float]:
    """Project 3D world point to logical @1x pixel offsets (dx, dy) relative to sprite anchor."""
    bpy.context.view_layer.update()
    ndc = world_to_camera_view(scene, cam, Vector(world_pos))
    px = ndc.x * logical_w
    py = (1.0 - ndc.y) * logical_h
    return {
        "x": round(px - anchor_x * logical_w, 2),
        "y": round(py - anchor_y * logical_h, 2),
    }


def verify_projection_math(scene: bpy.types.Scene, cam: bpy.types.Object, logical_w: int, logical_h: int, anchor_x: float, anchor_y: float) -> None:
    """Hard assert exact 2:1 dimetric projection matching src/iso/IsoProjection.ts."""
    p0 = project_world_to_logical_px(scene, cam, (0.0, 0.0, 0.0), logical_w, logical_h, anchor_x, anchor_y)
    px = project_world_to_logical_px(scene, cam, (1.0, 0.0, 0.0), logical_w, logical_h, anchor_x, anchor_y)
    py = project_world_to_logical_px(scene, cam, (0.0, -1.0, 0.0), logical_w, logical_h, anchor_x, anchor_y)
    assert abs(p0["x"]) < 0.1 and abs(p0["y"]) < 0.1, f"Origin drift: {p0}"
    assert abs(px["x"] - 32.0) < 0.25 and abs(px["y"] - 16.0) < 0.25, f"+X projection mismatch: {px}"
    assert abs(py["x"] + 32.0) < 0.25 and abs(py["y"] - 16.0) < 0.25, f"-Y projection mismatch: {py}"
