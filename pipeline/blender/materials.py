"""
Studio Asset Pipeline v4 — Blender 4.0 Painterly PBR Material Library

Wires seamless 512x512 painterly textures from `art_src/materials/` into
Blender 4.0 Principled BSDF shaders with warm-sepia AO crevice darkening.
Player-color materials output a neutral grayscale base + Shader AOV `PlayerMask`
so runtime tinting covers all 10 player colors with zero fringe.
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict, Optional, Tuple

import bpy

ROOT = Path(__file__).resolve().parents[2]
MAT_DIR = ROOT / "art_src" / "materials"


def _hex_to_rgb(hx: str) -> Tuple[float, float, float]:
    h = hx.lstrip("#")
    r, g, b = int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0
    # sRGB to linear approximation for Cycles
    return (r ** 2.2, g ** 2.2, b ** 2.2)


class MaterialLibrary:
    def __init__(self, faction_spec: Dict, lighting_cfg: Dict):
        self.faction_spec = faction_spec
        self.mat_map: Dict[str, str] = faction_spec.get("materials", {})
        self.colors: Dict[str, list] = faction_spec.get("colors", {})
        self.ao_rgb = _hex_to_rgb(lighting_cfg.get("aoCreviceHex", "#3E2618"))
        self.ao_strength = float(lighting_cfg.get("aoStrength", 0.48))
        self.ao_distance = float(lighting_cfg.get("aoDistance", 0.55))
        self._cache: Dict[str, bpy.types.Material] = {}

    def _wire_ao_multiply(self, nt, bsdf, base_socket, tint_strength: Optional[float] = None):
        strength = self.ao_strength if tint_strength is None else tint_strength
        ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
        ao.samples = 8
        ao.inputs["Distance"].default_value = self.ao_distance

        # Tint AO black toward warm sepia crevice color so shadows never look muddy gray
        ao_col = nt.nodes.new("ShaderNodeMix")
        ao_col.data_type = "RGBA"
        ao_col.blend_type = "MIX"
        ao_col.inputs["A"].default_value = (*self.ao_rgb, 1.0)
        ao_col.inputs["B"].default_value = (1.0, 1.0, 1.0, 1.0)
        nt.links.new(ao.outputs["AO"], ao_col.inputs["Factor"])

        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = strength
        if hasattr(base_socket, "node"):
            nt.links.new(base_socket, mul.inputs["A"])
        else:
            mul.inputs["A"].default_value = (*base_socket, 1.0)
        nt.links.new(ao_col.outputs["Result"], mul.inputs["B"])
        nt.links.new(mul.outputs["Result"], bsdf.inputs["Base Color"])

    def _attach_aov(self, nt, value: float = 1.0):
        aov = nt.nodes.new("ShaderNodeOutputAOV")
        aov.name = "PlayerMask"
        aov.inputs["Value"].default_value = value
        return aov

    def textured(
        self,
        slot: str,
        uv_scale: float = 1.5,
        roughness_mul: float = 1.0,
        metallic: float = 0.0,
        bump_strength: float = 0.65,
        is_player_color: bool = False,
        tint_rgb: Optional[Tuple[float, float, float]] = None,
    ) -> bpy.types.Material:
        key = f"tex:{slot}:{uv_scale:.2f}:{metallic:.2f}:{is_player_color}:{tint_rgb}"
        if key in self._cache:
            return self._cache[key]

        lib_name = self.mat_map.get(slot, slot)
        mdir = MAT_DIR / lib_name
        mat = bpy.data.materials.new(f"Mat_{slot}_{len(self._cache)}")
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()

        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Specular IOR Level"].default_value = 0.35 if metallic < 0.5 else 0.65
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, uv_scale)
        # Box-projected object coords guarantee clean consistent tiling without manual unwraps!
        nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])

        albedo_path = mdir / "albedo.png"
        if albedo_path.exists():
            img = bpy.data.images.load(str(albedo_path), check_existing=True)
            img.colorspace_settings.name = "sRGB"
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            tex.projection = "BOX"
            tex.projection_blend = 0.20
            nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
            base_sock = tex.outputs["Color"]

            if tint_rgb is not None:
                tmix = nt.nodes.new("ShaderNodeMix")
                tmix.data_type = "RGBA"
                tmix.blend_type = "MULTIPLY"
                tmix.inputs["Factor"].default_value = 0.85
                nt.links.new(base_sock, tmix.inputs["A"])
                tmix.inputs["B"].default_value = (*tint_rgb, 1.0)
                base_sock = tmix.outputs["Result"]

            self._wire_ao_multiply(nt, bsdf, base_sock, tint_strength=0.28 if is_player_color else None)
        else:
            fallback = (0.78, 0.78, 0.78) if is_player_color else (0.72, 0.62, 0.50)
            self._wire_ao_multiply(nt, bsdf, fallback)

        rough_path = mdir / "roughness.png"
        if rough_path.exists():
            rimg = bpy.data.images.load(str(rough_path), check_existing=True)
            rimg.colorspace_settings.name = "Non-Color"
            rtex = nt.nodes.new("ShaderNodeTexImage")
            rtex.image = rimg
            rtex.projection = "BOX"
            rtex.projection_blend = 0.20
            nt.links.new(mapping.outputs["Vector"], rtex.inputs["Vector"])
            if abs(roughness_mul - 1.0) > 0.01:
                rm = nt.nodes.new("ShaderNodeMath")
                rm.operation = "MULTIPLY"
                rm.use_clamp = True
                rm.inputs[1].default_value = roughness_mul
                nt.links.new(rtex.outputs["Color"], rm.inputs[0])
                nt.links.new(rm.outputs["Value"], bsdf.inputs["Roughness"])
            else:
                nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])
        else:
            bsdf.inputs["Roughness"].default_value = 0.78

        norm_path = mdir / "normal.png"
        if norm_path.exists() and bump_strength > 0.01:
            nimg = bpy.data.images.load(str(norm_path), check_existing=True)
            nimg.colorspace_settings.name = "Non-Color"
            ntex = nt.nodes.new("ShaderNodeTexImage")
            ntex.image = nimg
            ntex.projection = "BOX"
            ntex.projection_blend = 0.20
            nt.links.new(mapping.outputs["Vector"], ntex.inputs["Vector"])
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = bump_strength
            nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

        if is_player_color:
            self._attach_aov(nt, 1.0)

        self._cache[key] = mat
        return mat

    def solid(
        self,
        name: str,
        rgb: Tuple[float, float, float],
        roughness: float = 0.72,
        metallic: float = 0.0,
        emission: float = 0.0,
        is_player_color: bool = False,
        ao_strength: Optional[float] = None,
    ) -> bpy.types.Material:
        key = f"solid:{name}:{rgb}:{roughness}:{metallic}:{emission}:{is_player_color}"
        if key in self._cache:
            return self._cache[key]

        mat = bpy.data.materials.new(f"Mat_{name}")
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Specular IOR Level"].default_value = 0.35 if metallic < 0.4 else 0.72
        if emission > 0.0:
            bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission
        lin = (0.78, 0.78, 0.78) if is_player_color else (rgb[0] ** 1.6, rgb[1] ** 1.6, rgb[2] ** 1.6)
        self._wire_ao_multiply(nt, bsdf, lin, tint_strength=(0.25 if is_player_color else ao_strength))
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        if is_player_color:
            self._attach_aov(nt, 1.0)

        self._cache[key] = mat
        return mat

    def color(self, name: str, fallback: Tuple[float, float, float] = (0.7, 0.7, 0.7)) -> Tuple[float, float, float]:
        val = self.colors.get(name)
        if isinstance(val, (list, tuple)) and len(val) == 3:
            return (float(val[0]), float(val[1]), float(val[2]))
        return fallback

    def enhance_imported_glb(self, root_objs) -> None:
        """Apply warm AO crevice polish & tag player_color/tunic materials with PlayerMask AOV."""
        for obj in root_objs:
            if obj.type != "MESH":
                continue
            for slot in obj.material_slots:
                mat = slot.material
                if not mat:
                    continue
                is_pc = any(tok in mat.name.lower() for tok in ("player_color", "playercolor", "tunic"))
                if not mat.use_nodes:
                    mat.use_nodes = True
                nt = mat.node_tree
                if is_pc and "PlayerMask" not in nt.nodes:
                    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
                    if bsdf:
                        bsdf.inputs["Base Color"].default_value = (0.82, 0.82, 0.82, 1.0)
                    self._attach_aov(nt, 1.0)
