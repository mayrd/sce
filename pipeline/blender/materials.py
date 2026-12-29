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
        tint_factor: float = 0.85,
        use_uv: bool = True,
        uv_rot_deg: float = 0.0,
        weather_z: float = 0.0,
        macro_var: float = 0.0,
    ) -> bpy.types.Material:
        key = (
            f"tex:{slot}:{uv_scale:.2f}:{roughness_mul:.2f}:{metallic:.2f}:{bump_strength:.2f}:{is_player_color}:"
            f"{tint_rgb}:{tint_factor:.2f}:{use_uv}:{uv_rot_deg:.1f}:{weather_z:.2f}:{macro_var:.2f}"
        )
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
        bsdf.inputs["Specular IOR Level"].default_value = 0.26 if metallic < 0.2 else (0.46 if metallic < 0.6 else 0.65)
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, uv_scale)
        if abs(uv_rot_deg) > 0.01:
            import math
            mapping.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(uv_rot_deg))
        if use_uv:
            nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])
            proj_mode = "FLAT"
        else:
            nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])
            proj_mode = "BOX"

        albedo_tex = None
        albedo_path = mdir / "albedo.png"
        if albedo_path.exists():
            img = bpy.data.images.load(str(albedo_path), check_existing=True)
            img.colorspace_settings.name = "sRGB"
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            tex.projection = proj_mode
            if proj_mode == "BOX":
                tex.projection_blend = 0.25
            nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
            albedo_tex = tex
            base_sock = tex.outputs["Color"]

            if tint_rgb is not None:
                tmix = nt.nodes.new("ShaderNodeMix")
                tmix.data_type = "RGBA"
                tmix.blend_type = "MULTIPLY"
                tmix.inputs["Factor"].default_value = tint_factor
                nt.links.new(base_sock, tmix.inputs["A"])
                tmix.inputs["B"].default_value = (*tint_rgb, 1.0)
                base_sock = tmix.outputs["Result"]

            if macro_var > 0.005:
                noise = nt.nodes.new("ShaderNodeTexNoise")
                noise.inputs["Scale"].default_value = 2.1
                noise.inputs["Detail"].default_value = 2.5
                noise.inputs["Roughness"].default_value = 0.55
                nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
                mr = nt.nodes.new("ShaderNodeMapRange")
                mr.clamp = True
                mr.inputs["From Min"].default_value = 0.25
                mr.inputs["From Max"].default_value = 0.75
                mr.inputs["To Min"].default_value = 1.0 - macro_var
                mr.inputs["To Max"].default_value = 1.0 + macro_var
                nt.links.new(noise.outputs["Fac"], mr.inputs["Value"])
                vmix = nt.nodes.new("ShaderNodeMix")
                vmix.data_type = "RGBA"
                vmix.blend_type = "MULTIPLY"
                vmix.inputs["Factor"].default_value = 1.0
                nt.links.new(base_sock, vmix.inputs["A"])
                nt.links.new(mr.outputs["Result"], vmix.inputs["B"])
                base_sock = vmix.outputs["Result"]

            if weather_z > 0.01:
                geom = nt.nodes.new("ShaderNodeNewGeometry")
                sep = nt.nodes.new("ShaderNodeSeparateXYZ")
                nt.links.new(geom.outputs["Position"], sep.inputs["Vector"])
                zmr = nt.nodes.new("ShaderNodeMapRange")
                zmr.clamp = True
                zmr.inputs["From Min"].default_value = 0.05
                zmr.inputs["From Max"].default_value = weather_z
                zmr.inputs["To Min"].default_value = 0.0
                zmr.inputs["To Max"].default_value = 1.0
                nt.links.new(sep.outputs["Z"], zmr.inputs["Value"])
                inv = nt.nodes.new("ShaderNodeMath")
                inv.operation = "SUBTRACT"
                inv.inputs[0].default_value = 1.0
                nt.links.new(zmr.outputs["Result"], inv.inputs[1])
                wfac = nt.nodes.new("ShaderNodeMath")
                wfac.operation = "MULTIPLY"
                wfac.inputs[1].default_value = 0.38
                nt.links.new(inv.outputs["Value"], wfac.inputs[0])
                wmix = nt.nodes.new("ShaderNodeMix")
                wmix.data_type = "RGBA"
                wmix.blend_type = "MIX"
                nt.links.new(wfac.outputs["Value"], wmix.inputs["Factor"])
                nt.links.new(base_sock, wmix.inputs["A"])
                wmix.inputs["B"].default_value = (0.14, 0.09, 0.045, 1.0)
                base_sock = wmix.outputs["Result"]

            self._wire_ao_multiply(nt, bsdf, base_sock, tint_strength=0.48 if is_player_color else None)
        else:
            fallback = (0.82, 0.82, 0.82) if is_player_color else (0.72, 0.62, 0.50)
            self._wire_ao_multiply(nt, bsdf, fallback)

        rough_path = mdir / "roughness.png"
        if rough_path.exists():
            rimg = bpy.data.images.load(str(rough_path), check_existing=True)
            rimg.colorspace_settings.name = "Non-Color"
            rtex = nt.nodes.new("ShaderNodeTexImage")
            rtex.image = rimg
            rtex.projection = proj_mode
            if proj_mode == "BOX":
                rtex.projection_blend = 0.25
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
            bsdf.inputs["Roughness"].default_value = 0.80

        if bump_strength > 0.05:
            if use_uv:
                norm_path = mdir / "normal.png"
                if norm_path.exists():
                    nimg = bpy.data.images.load(str(norm_path), check_existing=True)
                    nimg.colorspace_settings.name = "Non-Color"
                    ntex = nt.nodes.new("ShaderNodeTexImage")
                    ntex.image = nimg
                    ntex.projection = "FLAT"
                    nt.links.new(mapping.outputs["Vector"], ntex.inputs["Vector"])
                    nmap = nt.nodes.new("ShaderNodeNormalMap")
                    nmap.inputs["Strength"].default_value = bump_strength
                    nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
                    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
            elif albedo_tex is not None:
                # Safe height bump for box-projected surfaces (avoids tangent-space normal corruption)
                bw = nt.nodes.new("ShaderNodeRGBToBW")
                nt.links.new(albedo_tex.outputs["Color"], bw.inputs["Color"])
                bump = nt.nodes.new("ShaderNodeBump")
                bump.inputs["Strength"].default_value = bump_strength * 0.32
                bump.inputs["Distance"].default_value = 0.012
                nt.links.new(bw.outputs["Val"], bump.inputs["Height"])
                nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

        if is_player_color:
            self._attach_aov(nt, 1.0)

        self._cache[key] = mat
        return mat

    def yard_organic(self, slot: str = "cobble", style: str = "rural") -> bpy.types.Material:
        """Organic ground apron blending cobble center into warm earth and mossy grass rim."""
        key = f"yard:{slot}:{style}"
        if key in self._cache:
            return self._cache[key]

        lib_name = self.mat_map.get(slot, slot)
        mdir = MAT_DIR / lib_name
        mat = bpy.data.materials.new(f"Mat_yard_{style}")
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()

        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Specular IOR Level"].default_value = 0.22
        bsdf.inputs["Roughness"].default_value = 0.90
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (1.15, 1.15, 1.15)
        nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

        albedo_path = mdir / "albedo.png"
        cobble_sock = None
        if albedo_path.exists():
            img = bpy.data.images.load(str(albedo_path), check_existing=True)
            img.colorspace_settings.name = "sRGB"
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            tex.projection = "FLAT"
            nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
            cobble_sock = tex.outputs["Color"]

        geom = nt.nodes.new("ShaderNodeNewGeometry")
        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "YardRadial"
        r_raw = attr.outputs["Fac"]

        # Two-octave world-space organic noise breaking up radial rings
        noise1 = nt.nodes.new("ShaderNodeTexNoise")
        noise1.inputs["Scale"].default_value = 3.6
        noise1.inputs["Detail"].default_value = 3.0
        noise1.inputs["Roughness"].default_value = 0.60
        nt.links.new(geom.outputs["Position"], noise1.inputs["Vector"])
        n_off1 = nt.nodes.new("ShaderNodeMapRange")
        n_off1.clamp = False
        n_off1.inputs["From Min"].default_value = 0.0
        n_off1.inputs["From Max"].default_value = 1.0
        n_off1.inputs["To Min"].default_value = -0.15
        n_off1.inputs["To Max"].default_value = 0.15
        nt.links.new(noise1.outputs["Fac"], n_off1.inputs["Value"])

        noise2 = nt.nodes.new("ShaderNodeTexNoise")
        noise2.inputs["Scale"].default_value = 10.5
        noise2.inputs["Detail"].default_value = 4.0
        noise2.inputs["Roughness"].default_value = 0.66
        nt.links.new(geom.outputs["Position"], noise2.inputs["Vector"])
        n_off2 = nt.nodes.new("ShaderNodeMapRange")
        n_off2.clamp = False
        n_off2.inputs["From Min"].default_value = 0.0
        n_off2.inputs["From Max"].default_value = 1.0
        n_off2.inputs["To Min"].default_value = -0.065
        n_off2.inputs["To Max"].default_value = 0.065
        nt.links.new(noise2.outputs["Fac"], n_off2.inputs["Value"])

        n_sum = nt.nodes.new("ShaderNodeMath")
        n_sum.operation = "ADD"
        nt.links.new(n_off1.outputs["Result"], n_sum.inputs[0])
        nt.links.new(n_off2.outputs["Result"], n_sum.inputs[1])

        noisy_r = nt.nodes.new("ShaderNodeMath")
        noisy_r.operation = "ADD"
        nt.links.new(r_raw, noisy_r.inputs[0])
        nt.links.new(n_sum.outputs["Value"], noisy_r.inputs[1])

        earth_col = (0.26, 0.17, 0.082, 1.0)
        moss_col = (0.145, 0.215, 0.048, 1.0)
        cobble_min = 0.28 if style == "rural" else 0.44
        cobble_end = 0.66 if style == "rural" else 0.76
        moss_min = 0.58 if style == "rural" else 0.62
        moss_end = 0.90

        f_earth = nt.nodes.new("ShaderNodeMapRange")
        f_earth.interpolation_type = "SMOOTHSTEP"
        f_earth.clamp = True
        f_earth.inputs["From Min"].default_value = cobble_min
        f_earth.inputs["From Max"].default_value = cobble_end
        f_earth.inputs["To Min"].default_value = 0.10 if style == "rural" else 0.0
        f_earth.inputs["To Max"].default_value = 0.90 if style == "rural" else 0.72
        nt.links.new(noisy_r.outputs["Value"], f_earth.inputs["Value"])

        mix1 = nt.nodes.new("ShaderNodeMix")
        mix1.data_type = "RGBA"
        mix1.blend_type = "MIX"
        nt.links.new(f_earth.outputs["Result"], mix1.inputs["Factor"])
        if cobble_sock is not None:
            nt.links.new(cobble_sock, mix1.inputs["A"])
        else:
            mix1.inputs["A"].default_value = (0.42, 0.34, 0.24, 1.0)
        mix1.inputs["B"].default_value = earth_col

        f_moss = nt.nodes.new("ShaderNodeMapRange")
        f_moss.interpolation_type = "SMOOTHSTEP"
        f_moss.clamp = True
        f_moss.inputs["From Min"].default_value = moss_min
        f_moss.inputs["From Max"].default_value = moss_end
        f_moss.inputs["To Min"].default_value = 0.0
        f_moss.inputs["To Max"].default_value = 0.85 if style == "rural" else 0.65
        nt.links.new(noisy_r.outputs["Value"], f_moss.inputs["Value"])

        mix2 = nt.nodes.new("ShaderNodeMix")
        mix2.data_type = "RGBA"
        mix2.blend_type = "MIX"
        nt.links.new(f_moss.outputs["Result"], mix2.inputs["Factor"])
        nt.links.new(mix1.outputs["Result"], mix2.inputs["A"])
        mix2.inputs["B"].default_value = moss_col

        self._wire_ao_multiply(nt, bsdf, mix2.outputs["Result"], tint_strength=0.48)

        # True feathered alpha dissolution into game terrain + hard safety clamp at polygon rim
        a_noise = nt.nodes.new("ShaderNodeMapRange")
        a_noise.interpolation_type = "SMOOTHSTEP"
        a_noise.clamp = True
        a_noise.inputs["From Min"].default_value = 0.54 if style == "rural" else 0.60
        a_noise.inputs["From Max"].default_value = 0.92
        a_noise.inputs["To Min"].default_value = 1.0
        a_noise.inputs["To Max"].default_value = 0.0
        nt.links.new(noisy_r.outputs["Value"], a_noise.inputs["Value"])

        a_guard = nt.nodes.new("ShaderNodeMapRange")
        a_guard.interpolation_type = "SMOOTHSTEP"
        a_guard.clamp = True
        a_guard.inputs["From Min"].default_value = 0.88
        a_guard.inputs["From Max"].default_value = 0.99
        a_guard.inputs["To Min"].default_value = 1.0
        a_guard.inputs["To Max"].default_value = 0.0
        nt.links.new(r_raw, a_guard.inputs["Value"])

        a_mul = nt.nodes.new("ShaderNodeMath")
        a_mul.operation = "MULTIPLY"
        nt.links.new(a_noise.outputs["Result"], a_mul.inputs[0])
        nt.links.new(a_guard.outputs["Result"], a_mul.inputs[1])
        nt.links.new(a_mul.outputs["Value"], bsdf.inputs["Alpha"])

        g_aov = nt.nodes.new("ShaderNodeOutputAOV")
        g_aov.name = "GroundMask"
        nt.links.new(a_mul.outputs["Value"], g_aov.inputs["Value"])

        norm_path = mdir / "normal.png"
        if norm_path.exists():
            nimg = bpy.data.images.load(str(norm_path), check_existing=True)
            nimg.colorspace_settings.name = "Non-Color"
            ntex = nt.nodes.new("ShaderNodeTexImage")
            ntex.image = nimg
            ntex.projection = "FLAT"
            nt.links.new(mapping.outputs["Vector"], ntex.inputs["Vector"])
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = 0.36 if style == "rural" else 0.50
            nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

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
        noise_var: float = 0.0,
    ) -> bpy.types.Material:
        key = f"solid:{name}:{rgb}:{roughness}:{metallic}:{emission}:{is_player_color}:{noise_var:.2f}"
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
        bsdf.inputs["Specular IOR Level"].default_value = 0.32 if metallic < 0.4 else 0.72
        if emission > 0.0:
            bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission
        lin = (0.82, 0.82, 0.82) if is_player_color else (rgb[0] ** 1.6, rgb[1] ** 1.6, rgb[2] ** 1.6)
        base_sock = lin
        if noise_var > 0.005 and not is_player_color and emission <= 0.0:
            tc = nt.nodes.new("ShaderNodeTexCoord")
            ns = nt.nodes.new("ShaderNodeTexNoise")
            ns.inputs["Scale"].default_value = 6.5
            ns.inputs["Detail"].default_value = 2.0
            ns.inputs["Roughness"].default_value = 0.55
            nt.links.new(tc.outputs["Object"], ns.inputs["Vector"])
            mr = nt.nodes.new("ShaderNodeMapRange")
            mr.clamp = True
            mr.inputs["From Min"].default_value = 0.25
            mr.inputs["From Max"].default_value = 0.75
            mr.inputs["To Min"].default_value = 1.0 - noise_var
            mr.inputs["To Max"].default_value = 1.0 + noise_var
            nt.links.new(ns.outputs["Fac"], mr.inputs["Value"])
            mx = nt.nodes.new("ShaderNodeMix")
            mx.data_type = "RGBA"
            mx.blend_type = "MULTIPLY"
            mx.inputs["Factor"].default_value = 1.0
            mx.inputs["A"].default_value = (*lin, 1.0)
            nt.links.new(mr.outputs["Result"], mx.inputs["B"])
            base_sock = mx.outputs["Result"]
        self._wire_ao_multiply(nt, bsdf, base_sock, tint_strength=(0.25 if is_player_color else ao_strength))
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        if is_player_color:
            self._attach_aov(nt, 1.0)

        self._cache[key] = mat
        return mat

    def skin(
        self,
        name: str,
        rgb: Tuple[float, float, float],
        roughness: float = 0.68,
        ao_strength: float = 0.38,
        noise_var: float = 0.05,
    ) -> bpy.types.Material:
        key = f"skin:{name}:{rgb}:{roughness:.2f}:{ao_strength:.2f}:{noise_var:.2f}"
        if key in self._cache:
            return self._cache[key]

        mat = bpy.data.materials.new(f"Mat_{name}")
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Specular IOR Level"].default_value = 0.24
        if "Subsurface Weight" in bsdf.inputs:
            bsdf.inputs["Subsurface Weight"].default_value = 0.20
            bsdf.inputs["Subsurface Scale"].default_value = 0.024
            bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.36, 0.16)

        lin = (rgb[0] ** 1.85, rgb[1] ** 1.85, rgb[2] ** 1.85)
        base_sock = lin
        if noise_var > 0.005:
            tc = nt.nodes.new("ShaderNodeTexCoord")
            ns = nt.nodes.new("ShaderNodeTexNoise")
            ns.inputs["Scale"].default_value = 8.0
            ns.inputs["Detail"].default_value = 2.0
            ns.inputs["Roughness"].default_value = 0.55
            nt.links.new(tc.outputs["Object"], ns.inputs["Vector"])
            mr = nt.nodes.new("ShaderNodeMapRange")
            mr.clamp = True
            mr.inputs["From Min"].default_value = 0.25
            mr.inputs["From Max"].default_value = 0.75
            mr.inputs["To Min"].default_value = 1.0 - noise_var
            mr.inputs["To Max"].default_value = 1.0 + noise_var
            nt.links.new(ns.outputs["Fac"], mr.inputs["Value"])
            mx = nt.nodes.new("ShaderNodeMix")
            mx.data_type = "RGBA"
            mx.blend_type = "MULTIPLY"
            mx.inputs["Factor"].default_value = 1.0
            mx.inputs["A"].default_value = (*lin, 1.0)
            nt.links.new(mr.outputs["Result"], mx.inputs["B"])
            base_sock = mx.outputs["Result"]

        self._wire_ao_multiply(nt, bsdf, base_sock, tint_strength=ao_strength)
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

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

    def guild_sign(self, icon_path: Path) -> bpy.types.Material:
        """UV-mapped alpha-cutout faction guild sign material with subtle carved relief bump."""
        key = f"guild_sign:{icon_path}"
        if key in self._cache:
            return self._cache[key]

        mat = bpy.data.materials.new(f"Mat_GuildSign_{len(self._cache)}")
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()

        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Roughness"].default_value = 0.46
        bsdf.inputs["Specular IOR Level"].default_value = 0.38
        bsdf.inputs["Metallic"].default_value = 0.14
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        if icon_path.exists():
            img = bpy.data.images.load(str(icon_path), check_existing=False)
            img.colorspace_settings.name = "sRGB"
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = img
            tex.interpolation = "Cubic"
            tex.extension = "CLIP"
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])

            # Slight warm luminance bump so embossed gold border & motif catch Cycles sunlight
            bw = nt.nodes.new("ShaderNodeRGBToBW")
            bump = nt.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = 0.22
            bump.inputs["Distance"].default_value = 0.008
            nt.links.new(tex.outputs["Color"], bw.inputs["Color"])
            nt.links.new(bw.outputs["Val"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        else:
            bsdf.inputs["Base Color"].default_value = (0.72, 0.24, 0.18, 1.0)

        self._attach_aov(nt, 0.0)
        self._cache[key] = mat
        return mat
