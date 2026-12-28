"""
Studio Asset Pipeline v4 — Reusable 3D Roman Props & Architectural Accessories

Shared props for Roman industrial, village, military, and decoration archetypes
built strictly from `building_primitives` helpers with clean bevels and UVs.
"""

from __future__ import annotations

import math
from typing import Tuple

import bpy

from building_primitives import add_box, add_cyl, add_sphere


def add_anvil(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_iron, m_timber) -> None:
    x, y, z = loc
    add_cyl(col, f"{prefix}_Stump", 0.088, 0.082, 0.14, (x, y, z + 0.07), m_timber, verts=12)
    add_box(col, f"{prefix}_Base", (0.14, 0.09, 0.045), (x, y, z + 0.16), m_iron, bevel=0.008)
    add_box(col, f"{prefix}_Waist", (0.09, 0.06, 0.06), (x, y, z + 0.21), m_iron, bevel=0.006)
    add_box(col, f"{prefix}_Face", (0.19, 0.08, 0.055), (x, y, z + 0.265), m_iron, bevel=0.008)
    add_cyl(col, f"{prefix}_Horn", 0.030, 0.006, 0.11, (x + 0.14, y, z + 0.265), m_iron, verts=10, rot=(0.0, math.pi * 0.5, 0.0))


def add_quench_tub(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_timber, m_iron, m_water) -> None:
    x, y, z = loc
    add_cyl(col, f"{prefix}_Body", 0.115, 0.105, 0.17, (x, y, z + 0.085), m_timber, verts=16)
    for hz in (0.045, 0.13):
        add_cyl(col, f"{prefix}_Hoop_{hz:.2f}", 0.118, 0.116, 0.018, (x, y, z + hz), m_iron, verts=16)
    add_cyl(col, f"{prefix}_Water", 0.098, 0.098, 0.016, (x, y, z + 0.16), m_water, verts=16)


def add_ore_pile(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_stone, m_ore, m_accent=None) -> None:
    x, y, z = loc
    offsets = [
        (0.0, 0.0, 0.065, 0.095, (1.15, 0.95, 0.72), m_ore),
        (-0.08, -0.05, 0.048, 0.072, (1.05, 0.92, 0.68), m_stone),
        (0.09, -0.03, 0.046, 0.068, (1.1, 0.85, 0.70), m_ore),
        (-0.03, 0.07, 0.042, 0.064, (0.95, 1.05, 0.68), m_stone),
        (0.05, 0.04, 0.092, 0.052, (1.0, 0.9, 0.8), m_accent or m_ore),
        (-0.04, -0.01, 0.10, 0.048, (1.1, 0.9, 0.72), m_ore),
    ]
    for idx, (dx, dy, dz, r, sc, mat) in enumerate(offsets):
        add_sphere(col, f"{prefix}_Rock_{idx}", r, (x + dx, y + dy, z + dz), mat, scale=sc, u=8, v=6)


def add_weapon_rack(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_timber, m_steel, m_gold, m_red) -> None:
    x, y, z = loc
    for sx in (-0.14, 0.14):
        add_box(col, f"{prefix}_Post_{sx:.2f}", (0.036, 0.036, 0.34), (x + sx, y, z + 0.17), m_timber, bevel=0.004)
        add_box(col, f"{prefix}_Foot_{sx:.2f}", (0.042, 0.16, 0.032), (x + sx, y, z + 0.016), m_timber, bevel=0.004)
    add_box(col, f"{prefix}_BarHi", (0.33, 0.032, 0.030), (x, y, z + 0.28), m_timber, bevel=0.004)
    add_box(col, f"{prefix}_BarLo", (0.33, 0.032, 0.028), (x, y, z + 0.08), m_timber, bevel=0.004)
    # Upright Roman spears & gladii
    for i, ox in enumerate((-0.09, -0.03, 0.03, 0.09)):
        add_cyl(col, f"{prefix}_Spear_{i}", 0.010, 0.009, 0.44, (x + ox, y + 0.016, z + 0.24), m_timber, verts=8)
        add_cyl(col, f"{prefix}_Tip_{i}", 0.020, 0.004, 0.075, (x + ox, y + 0.016, z + 0.48), m_steel, verts=6)
    # Leaning painted Roman Scutum shield with brass boss
    add_box(col, f"{prefix}_ShieldRim", (0.14, 0.022, 0.21), (x - 0.18, y - 0.05, z + 0.12), m_gold, rot=(math.radians(-18.0), 0.0, math.radians(24.0)), bevel=0.005)
    add_box(col, f"{prefix}_ShieldFace", (0.115, 0.026, 0.18), (x - 0.18, y - 0.05, z + 0.12), m_red, rot=(math.radians(-18.0), 0.0, math.radians(24.0)), bevel=0.004)
    add_sphere(col, f"{prefix}_Boss", 0.024, (x - 0.18, y - 0.072, z + 0.12), m_gold, scale=(1.0, 0.6, 1.0), u=8, v=6)


def add_archery_target(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_timber, m_thatch, m_red, m_cream) -> None:
    x, y, z = loc
    for dx, dy, rx, ry in ((-0.07, 0.0, 0.0, 14.0), (0.07, 0.0, 0.0, -14.0), (0.0, 0.10, -20.0, 0.0)):
        add_cyl(col, f"{prefix}_Leg_{dx:.2f}_{dy:.2f}", 0.016, 0.014, 0.36, (x + dx, y + dy, z + 0.17), m_timber, verts=8, rot=(math.radians(rx), math.radians(ry), 0.0))
    add_cyl(col, f"{prefix}_Straw", 0.125, 0.125, 0.068, (x, y - 0.025, z + 0.25), m_thatch, verts=18, rot=(math.radians(78.0), 0.0, 0.0))
    add_cyl(col, f"{prefix}_RingW", 0.092, 0.092, 0.016, (x, y - 0.058, z + 0.255), m_cream, verts=18, rot=(math.radians(78.0), 0.0, 0.0))
    add_cyl(col, f"{prefix}_RingR", 0.060, 0.060, 0.018, (x, y - 0.063, z + 0.256), m_red, verts=16, rot=(math.radians(78.0), 0.0, 0.0))
    add_cyl(col, f"{prefix}_Bull", 0.026, 0.026, 0.020, (x, y - 0.067, z + 0.257), m_cream, verts=12, rot=(math.radians(78.0), 0.0, 0.0))


def add_vine_trellis(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_timber, m_fol, m_fol_dark, m_grape, rows: int = 2) -> None:
    x0, y0, z = loc
    for r in range(rows):
        ry = y0 + r * 0.28
        for px in (-0.34, 0.0, 0.34):
            add_cyl(col, f"{prefix}_Post_{r}_{px:.2f}", 0.020, 0.018, 0.42, (x0 + px, ry, z + 0.21), m_timber, verts=8)
        add_box(col, f"{prefix}_RailTop_{r}", (0.76, 0.026, 0.026), (x0, ry, z + 0.40), m_timber, bevel=0.004)
        add_box(col, f"{prefix}_RailMid_{r}", (0.74, 0.020, 0.020), (x0, ry, z + 0.24), m_timber, bevel=0.003)
        for i, vx in enumerate((-0.26, -0.10, 0.06, 0.22)):
            mat_l = m_fol if (i + r) % 2 == 0 else m_fol_dark
            add_sphere(col, f"{prefix}_Leaf_{r}_{i}", 0.088, (x0 + vx, ry - 0.01, z + 0.32 + (i % 2) * 0.05), mat_l, scale=(1.25, 0.56, 0.96), u=8, v=6)
            add_sphere(col, f"{prefix}_Grape_{r}_{i}", 0.032, (x0 + vx + 0.02, ry - 0.042, z + 0.22 + (i % 2) * 0.04), m_grape, scale=(0.82, 0.72, 1.32), u=7, v=5)
    # Cross pergola laths linking rows
    if rows >= 2:
        for px in (-0.30, -0.10, 0.10, 0.30):
            add_box(col, f"{prefix}_Lath_{px:.2f}", (0.024, (rows - 1) * 0.28 + 0.10, 0.022), (x0 + px, y0 + (rows - 1) * 0.14, z + 0.42), m_timber, bevel=0.003)


def add_wine_press(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_timber, m_planks, m_iron, m_grape) -> None:
    x, y, z = loc
    add_cyl(col, f"{prefix}_Vat", 0.165, 0.155, 0.14, (x, y, z + 0.07), m_planks, verts=16)
    add_cyl(col, f"{prefix}_Hoop", 0.170, 0.166, 0.020, (x, y, z + 0.10), m_iron, verts=16)
    add_cyl(col, f"{prefix}_Must", 0.142, 0.142, 0.024, (x, y, z + 0.125), m_grape, verts=16)
    for sx in (-0.19, 0.19):
        add_box(col, f"{prefix}_Frame_{sx:.2f}", (0.048, 0.056, 0.44), (x + sx, y, z + 0.22), m_timber, bevel=0.005)
    add_box(col, f"{prefix}_Beam", (0.46, 0.072, 0.068), (x, y, z + 0.42), m_timber, bevel=0.006)
    add_cyl(col, f"{prefix}_Screw", 0.028, 0.028, 0.34, (x, y, z + 0.30), m_timber, verts=10)
    add_cyl(col, f"{prefix}_Platen", 0.12, 0.12, 0.032, (x, y, z + 0.18), m_planks, verts=14)
    add_box(col, f"{prefix}_Handle", (0.28, 0.024, 0.024), (x, y, z + 0.34), m_iron, bevel=0.003)


def add_amphora_cluster(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_roof, m_brick) -> None:
    x, y, z = loc
    for idx, (dx, dy, sc, mat) in enumerate((
        (0.0, 0.0, 1.0, m_roof),
        (0.095, -0.045, 0.88, m_brick),
        (-0.075, -0.055, 0.82, m_roof),
    )):
        ax, ay = x + dx, y + dy
        add_sphere(col, f"{prefix}_Belly_{idx}", 0.052 * sc, (ax, ay, z + 0.088 * sc), mat, scale=(0.86, 0.86, 1.38), u=10, v=8)
        add_cyl(col, f"{prefix}_Neck_{idx}", 0.024 * sc, 0.018 * sc, 0.072 * sc, (ax, ay, z + 0.165 * sc), mat, verts=10)
        add_cyl(col, f"{prefix}_Rim_{idx}", 0.030 * sc, 0.024 * sc, 0.016 * sc, (ax, ay, z + 0.198 * sc), mat, verts=10)


def add_fish_rack(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_timber, m_canvas, m_steel) -> None:
    x, y, z = loc
    for sx in (-0.18, 0.18):
        add_cyl(col, f"{prefix}_PostA_{sx:.2f}", 0.018, 0.016, 0.42, (x + sx, y - 0.04, z + 0.20), m_timber, verts=8, rot=(math.radians(12.0), 0.0, 0.0))
        add_cyl(col, f"{prefix}_PostB_{sx:.2f}", 0.018, 0.016, 0.42, (x + sx, y + 0.04, z + 0.20), m_timber, verts=8, rot=(math.radians(-12.0), 0.0, 0.0))
    add_box(col, f"{prefix}_Bar", (0.44, 0.026, 0.026), (x, y, z + 0.39), m_timber, bevel=0.004)
    add_box(col, f"{prefix}_Net", (0.18, 0.018, 0.26), (x - 0.08, y - 0.01, z + 0.24), m_canvas, rot=(math.radians(8.0), 0.0, 0.0), bevel=0.004)
    for fi, fx in enumerate((0.06, 0.12)):
        add_sphere(col, f"{prefix}_Fish_{fi}", 0.032, (x + fx, y - 0.015, z + 0.26 - fi * 0.02), m_steel, scale=(0.48, 0.42, 1.85), u=8, v=6)


def add_rowboat(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_planks, m_timber) -> None:
    x, y, z = loc
    add_box(col, f"{prefix}_Hull", (0.46, 0.21, 0.10), (x, y, z + 0.055), m_planks, rot=(0.0, 0.0, math.radians(-18.0)), bevel=0.032)
    add_box(col, f"{prefix}_Inside", (0.36, 0.14, 0.045), (x, y, z + 0.095), m_timber, rot=(0.0, 0.0, math.radians(-18.0)), bevel=0.008)
    add_box(col, f"{prefix}_Oar", (0.48, 0.022, 0.018), (x + 0.02, y - 0.02, z + 0.125), m_timber, rot=(0.0, math.radians(8.0), math.radians(-8.0)), bevel=0.003)


def add_water_trough(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_stone, m_water, size=(0.38, 0.24, 0.14)) -> None:
    x, y, z = loc
    sw, sd, sh = size
    add_box(col, f"{prefix}_Outer", (sw, sd, sh), (x, y, z + sh * 0.5), m_stone, bevel=0.014, grain_along_longest=False)
    add_box(col, f"{prefix}_Water", (sw - 0.06, sd - 0.06, 0.026), (x, y, z + sh - 0.004), m_water, bevel=0.006, grain_along_longest=False)


def add_stone_well(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], m_stone, m_timber, m_roof, m_water) -> Tuple[float, float, float]:
    x, y, z = loc
    add_cyl(col, f"{prefix}_Curb", 0.19, 0.18, 0.18, (x, y, z + 0.09), m_stone, verts=16)
    add_cyl(col, f"{prefix}_Water", 0.145, 0.145, 0.020, (x, y, z + 0.165), m_water, verts=16)
    for sx in (-0.17, 0.17):
        add_cyl(col, f"{prefix}_Post_{sx:.2f}", 0.024, 0.022, 0.42, (x + sx, y, z + 0.34), m_timber, verts=8)
    add_cyl(col, f"{prefix}_Drum", 0.026, 0.026, 0.36, (x, y, z + 0.36), m_timber, verts=10, rot=(0.0, math.pi * 0.5, 0.0))
    add_box(col, f"{prefix}_RoofL", (0.44, 0.22, 0.036), (x, y - 0.08, z + 0.57), m_roof, rot=(math.radians(30.0), 0.0, 0.0), bevel=0.006)
    add_box(col, f"{prefix}_RoofR", (0.44, 0.22, 0.036), (x, y + 0.08, z + 0.57), m_roof, rot=(math.radians(-30.0), 0.0, 0.0), bevel=0.006)
    return (x, y, z + 0.32)


def add_roman_column(col: bpy.types.Collection, prefix: str, loc: Tuple[float, float, float], h: float, r: float, m_stone, m_marble) -> None:
    x, y, z = loc
    add_box(col, f"{prefix}_Plinth", (r * 3.0, r * 3.0, 0.06), (x, y, z + 0.03), m_stone, bevel=0.008, grain_along_longest=False)
    add_cyl(col, f"{prefix}_Torus", r * 1.28, r * 1.18, 0.035, (x, y, z + 0.075), m_marble, verts=14)
    add_cyl(col, f"{prefix}_Shaft", r * 1.0, r * 0.88, h, (x, y, z + 0.09 + h * 0.5), m_marble, verts=16)
    add_box(col, f"{prefix}_Abacus", (r * 2.6, r * 2.6, 0.045), (x, y, z + 0.11 + h), m_marble, bevel=0.008, grain_along_longest=False)
    for sx in (-r * 0.95, r * 0.95):
        add_cyl(col, f"{prefix}_Vol_{sx:.2f}", r * 0.42, r * 0.42, r * 1.9, (x + sx, y, z + 0.075 + h), m_marble, verts=10, rot=(math.pi * 0.5, 0.0, 0.0))
