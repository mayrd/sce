#!/usr/bin/env python3
"""Render side-by-side Idle vs. Production QA composites for all 6 factions.

Reads the packed WebP/JSON atlases in `assets/sprites/` and sockets in
`scripts/iso_sprites/building_anim_specs.json`, mirroring the exact anchors,
scales, and layers of `src/iso/BuildingAnimRenderer.ts`.
"""

from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parents[2]
SPRITES_DIR = REPO_ROOT / "assets" / "sprites"
SPECS_PATH = REPO_ROOT / "scripts" / "iso_sprites" / "building_anim_specs.json"
OUT_DIR = Path("/tmp/qa_building_anims")

FACTIONS = ["romans", "vikings", "incas", "egyptians", "ottomans", "greeks"]
DEFAULT_BUILDINGS = [
    "mill",
    "mine",
    "bakery",
    "smelter",
    "toolsmith",
    "sawmill",
    "waterworks",
    "residence_s",
    "castle",
]


class AtlasReader:
    def __init__(self, json_path: Path) -> None:
        with json_path.open("r", encoding="utf-8") as f:
            data = json.load(f)
        self.meta = data["meta"]
        self.scale = float(self.meta.get("scale", 2))
        self.img = Image.open(json_path.parent / self.meta["image"]).convert("RGBA")
        self.frames = data["frames"]

    def get(self, key: str) -> Image.Image | None:
        entry = self.frames.get(key)
        if not entry:
            return None
        fr = entry["frame"]
        return self.img.crop((fr["x"], fr["y"], fr["x"] + fr["w"], fr["y"] + fr["h"]))


def composite_sprite(
    canvas: Image.Image,
    sprite: Image.Image | None,
    x_px: float,
    y_px: float,
    anchor_x: float = 0.5,
    anchor_y: float = 0.5,
    scale_x: float = 1.0,
    scale_y: float = 1.0,
    alpha: float = 1.0,
    tint: tuple[int, int, int] | None = None,
    rotation_deg: float = 0.0,
) -> None:
    if sprite is None or alpha <= 0.01:
        return
    sp = sprite.copy()
    nw = max(1, int(round(sp.width * abs(scale_x))))
    nh = max(1, int(round(sp.height * abs(scale_y))))
    if nw != sp.width or nh != sp.height:
        sp = sp.resize((nw, nh), Image.Resampling.LANCZOS)
    if scale_x < 0:
        sp = sp.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if tint is not None:
        r, g, b, a = sp.split()
        r = r.point(lambda v: v * tint[0] // 255)
        g = g.point(lambda v: v * tint[1] // 255)
        b = b.point(lambda v: v * tint[2] // 255)
        sp = Image.merge("RGBA", (r, g, b, a))
    if alpha < 0.999:
        r, g, b, a = sp.split()
        a = a.point(lambda v: int(round(v * max(0.0, min(1.0, alpha)))))
        sp = Image.merge("RGBA", (r, g, b, a))
    if abs(rotation_deg) > 0.2:
        sp = sp.rotate(-rotation_deg, expand=True, resample=Image.Resampling.BICUBIC)
        px = int(round(x_px - sp.width * 0.5))
        py = int(round(y_px - sp.height * 0.5))
    else:
        px = int(round(x_px - sp.width * anchor_x))
        py = int(round(y_px - sp.height * anchor_y))
    canvas.alpha_composite(sp, (px, py))


def draw_glow_ellipse(
    canvas: Image.Image,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    rgb: tuple[int, int, int],
    alpha: float,
) -> None:
    if alpha <= 0.01:
        return
    ov = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for mult, am in ((1.0, 0.35), (0.62, 0.55), (0.32, 0.8)):
        a = int(round(255 * min(1.0, alpha * am)))
        d.ellipse((cx - rx * mult, cy - ry * mult, cx + rx * mult, cy + ry * mult), fill=(*rgb, a))
    canvas.alpha_composite(ov)


def make_panel(
    width: int,
    height: int,
    bg: tuple[int, int, int, int] = (92, 126, 74, 255),
) -> Image.Image:
    # Subtle painterly meadow backdrop so white smoke, bright flames & edge cutouts read clearly
    img = Image.new("RGBA", (width, height), bg)
    d = ImageDraw.Draw(img)
    # Soft iso tile diamond under the building
    ox, oy = width // 2, int(height * 0.78)
    d.polygon(
        [(ox, oy - 34), (ox + 72, oy + 2), (ox, oy + 38), (ox - 72, oy + 2)],
        fill=(108, 142, 86, 255),
        outline=(84, 114, 66, 255),
    )
    return img


def get_sprite(atlases: dict[str, AtlasReader], faction: str, key: str) -> Image.Image | None:
    return atlases[faction].get(key) or atlases["common"].get(key)


def render_building_state(
    atlases: dict[str, AtlasReader],
    specs: dict[str, Any],
    faction: str,
    bkey: str,
    mode: str,
    frame_idx: int = 0,
    cart_t: float = 0.0,
    ore_key: str | None = None,
    fire_alpha: float = 0.0,
    label: str = "",
) -> Image.Image:
    # Render at native @2x atlas resolution (1x logical offset * 2 = px offset)
    cw, ch = 340, 320
    ox, oy = cw * 0.5, ch * 0.78
    canvas = make_panel(cw, ch)
    spec_key = f"{faction}_{bkey}"
    spec = specs[spec_key]
    base = get_sprite(atlases, faction, spec_key)

    producing = mode != "idle"

    # Base building anchored at (0.5, 0.78)
    composite_sprite(canvas, base, ox, oy, 0.5, 0.78)

    # Layer 2a: lit windows
    lit_win = producing or (bkey == "residence_s" and mode == "night")
    if lit_win and spec.get("windows"):
        wtex = get_sprite(atlases, faction, "anim_window_glow")
        for win in spec["windows"]:
            composite_sprite(
                canvas, wtex,
                ox + win["x"] * 2, oy + win["y"] * 2,
                0.5, 0.5,
                win.get("scale", 0.48), win.get("scale", 0.48),
                0.38 if producing else 0.24,
            )

    # Layer 2c: fires
    for fs in spec.get("fires", []):
        is_brazier = fs["kind"] in ("torch", "brazier")
        active = producing or is_brazier
        if not active and not fs.get("idleEmbers"):
            continue
        fk = f"fire_{'forge' if fs['kind'] == 'forge' else 'oven'}_{frame_idx % 4}"
        if is_brazier:
            fk = f"torch_flame_{frame_idx % 4}"
        sc = fs.get("scale", 0.6) * (1.0 if active else 0.52)
        composite_sprite(
            canvas, get_sprite(atlases, faction, fk),
            ox + fs["x"] * 2, oy + (fs["y"] + 4) * 2,
            0.5, 0.78, sc, sc, 0.94 if active else 0.42,
        )
        draw_glow_ellipse(
            canvas,
            ox + fs["x"] * 2, oy + fs["y"] * 2,
            24 * sc, 18 * sc,
            (255, 165, 65),
            0.35 if active else 0.16,
        )

    # Layer 3: Windmill
    if bkey == "mill" and spec.get("millHub"):
        hub = spec["millHub"]
        shx = hub.get("shadowX", hub["x"] + 8)
        shy = hub.get("shadowY", hub["y"] + 10)
        composite_sprite(
            canvas, get_sprite(atlases, faction, f"{faction}_mill_shadow_{frame_idx % 8}"),
            ox + shx * 2, oy + shy * 2, 0.5, 0.5, 1.0, 1.0, 0.24,
        )
        composite_sprite(
            canvas, get_sprite(atlases, faction, f"{faction}_mill_blades_{frame_idx % 8}"),
            ox + hub["x"] * 2, oy + hub["y"] * 2, 0.5, 0.5, 1.0, 1.0, 1.0,
        )

    # Layer 3: Mine
    if bkey == "mine" and spec.get("mineRail"):
        rail = spec["mineRail"]
        draw_glow_ellipse(
            canvas,
            ox + rail["lanternX"] * 2, oy + rail["lanternY"] * 2,
            12, 10, (255, 216, 120), 0.36 if producing else 0.22,
        )
        if fire_alpha > 0.02:
            composite_sprite(
                canvas, get_sprite(atlases, faction, f"{faction}_mine_fire_{frame_idx % 4}"),
                ox + rail["fireX"] * 2, oy + rail["fireY"] * 2,
                0.5, 0.5, 1.0, 1.0, fire_alpha,
            )
        if mode != "underground":
            cx = ox + (rail["outerX"] + (rail["archX"] - rail["outerX"]) * cart_t) * 2
            cy = oy + (rail["outerY"] + (rail["archY"] - rail["outerY"]) * cart_t) * 2
            composite_sprite(
                canvas, get_sprite(atlases, faction, f"{faction}_minecart_{frame_idx % 2}"),
                cx, cy + 4 * 2, 0.5, 0.85, 0.86, 0.86, 1.0 if cart_t < 0.85 else max(0.0, (1.0 - cart_t) / 0.15),
            )
            if ore_key:
                composite_sprite(
                    canvas, get_sprite(atlases, faction, ore_key),
                    cx, cy - 3.5 * 2, 0.5, 0.72, 0.76, 0.76, 1.0 if cart_t < 0.85 else max(0.0, (1.0 - cart_t) / 0.15),
                )

    # Layer 3: Sawmill
    if bkey == "sawmill" and spec.get("saw"):
        saw = spec["saw"]
        composite_sprite(
            canvas, get_sprite(atlases, faction, f"{faction}_saw_{frame_idx % 4 if producing else 0}"),
            ox + saw["x"] * 2, oy + saw["y"] * 2,
            0.5, 0.5, 0.72, 0.72, 0.96 if producing else 0.72,
        )
        if faction == "vikings" and "waterwheelX" in saw:
            composite_sprite(
                canvas, get_sprite(atlases, faction, f"vikings_waterwheel_{frame_idx % 4 if producing else 0}"),
                ox + saw["waterwheelX"] * 2, oy + saw["waterwheelY"] * 2,
                0.5, 0.5, 0.82, 0.82, 1.0,
            )

    # Layer 3: Waterworks
    if bkey == "waterworks" and spec.get("waterSpouts") and producing:
        for sp in spec["waterSpouts"]:
            sy = max(0.32, sp["dropH"] / 16.0)
            composite_sprite(
                canvas, get_sprite(atlases, faction, f"water_pour_{frame_idx % 4}"),
                ox + sp["x"] * 2, oy + sp["y"] * 2,
                0.5, 0.08, 0.42, sy, 0.88,
            )

    # Layer 3: Banner
    if bkey == "castle":
        bn = spec.get("banner", {"x": 6, "y": -68, "scale": 1.0})
        composite_sprite(
            canvas, get_sprite(atlases, faction, f"banner_cloth_{frame_idx % 4}"),
            ox + bn["x"] * 2, oy + bn["y"] * 2,
            0.22, 0.90, bn.get("scale", 0.95), bn.get("scale", 0.95),
            1.0, tint=(230, 82, 72),
        )

    # Layer 4a: Chimney smoke
    if spec.get("chimneys"):
        emit_full = producing or bkey == "residence_s"
        if emit_full:
            for ch_i, ch in enumerate(spec["chimneys"]):
                style = ch["style"]
                prefix = "smoke_soot" if style == "soot" else "smoke_warm"
                sc = ch.get("scale", 0.5)
                count = 4 if bkey != "residence_s" else 2
                for pi in range(count):
                    p = (pi / count + 0.14) % 1.0
                    sf = min(5, int(p * 6))
                    composite_sprite(
                        canvas, get_sprite(atlases, faction, f"{prefix}_{sf}"),
                        ox + (ch["x"] + p * 8 + math.sin(p * 5 + ch_i) * 2) * 2,
                        oy + (ch["y"] - p * 32) * 2,
                        0.5, 0.72,
                        sc * (0.55 + p * 0.85), sc * (0.55 + p * 0.85),
                        0.82 * (1.0 - p * 0.72),
                    )

    # Label badge
    d = ImageDraw.Draw(canvas)
    if label:
        d.rectangle((0, 0, cw, 26), fill=(24, 28, 32, 210))
        d.text((8, 6), label, fill=(245, 240, 224, 255))
    # Anchor crosshair (subtle)
    d.line((ox - 5, oy, ox + 5, oy), fill=(255, 255, 255, 110), width=1)
    d.line((ox, oy - 5, ox, oy + 5), fill=(255, 255, 255, 110), width=1)
    return canvas


def build_sheets(atlases: dict[str, AtlasReader], specs: dict[str, Any]) -> list[Path]:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    saved: list[Path] = []

    # 1. All 6 Windmills (Idle f0 + Producing f0, f2, f4, f6)
    cw, ch = 340, 320
    mill_sheet = Image.new("RGBA", (cw * 5, ch * len(FACTIONS)), (40, 44, 48, 255))
    for r, faction in enumerate(FACTIONS):
        panels = [
            render_building_state(atlases, specs, faction, "mill", "idle", frame_idx=0, label=f"{faction} mill — IDLE"),
            render_building_state(atlases, specs, faction, "mill", "prod", frame_idx=0, label=f"PROD f0"),
            render_building_state(atlases, specs, faction, "mill", "prod", frame_idx=2, label=f"PROD f2"),
            render_building_state(atlases, specs, faction, "mill", "prod", frame_idx=4, label=f"PROD f4"),
            render_building_state(atlases, specs, faction, "mill", "prod", frame_idx=6, label=f"PROD f6"),
        ]
        for c, p in enumerate(panels):
            mill_sheet.paste(p, (c * cw, r * ch))
    p_mill = OUT_DIR / "qa_mills.png"
    mill_sheet.save(p_mill)
    saved.append(p_mill)

    # 2. All 6 Mines (parked_empty, pushing_in t=0.45, underground lit fire, pushing_out t=0.4 loaded, parked_loaded)
    mine_sheet = Image.new("RGBA", (cw * 5, ch * len(FACTIONS)), (40, 44, 48, 255))
    ores = ["mine_ore_coal", "mine_ore_iron", "mine_ore_gold", "mine_ore_sulfur", "mine_ore_iron", "mine_ore_gold"]
    for r, faction in enumerate(FACTIONS):
        ore = ores[r]
        panels = [
            render_building_state(atlases, specs, faction, "mine", "idle", frame_idx=0, cart_t=0.0, fire_alpha=0.0, label=f"{faction} mine — PARKED"),
            render_building_state(atlases, specs, faction, "mine", "prod", frame_idx=1, cart_t=0.45, fire_alpha=0.25, label="PUSHING IN t=0.45"),
            render_building_state(atlases, specs, faction, "mine", "underground", frame_idx=2, cart_t=1.0, fire_alpha=0.92, label="UNDERGROUND FIRE"),
            render_building_state(atlases, specs, faction, "mine", "prod", frame_idx=3, cart_t=0.40, ore_key=ore, fire_alpha=0.45, label=f"PUSHING OUT ({ore[9:]})"),
            render_building_state(atlases, specs, faction, "mine", "idle", frame_idx=0, cart_t=0.0, ore_key=ore, fire_alpha=0.0, label="PARKED LOADED"),
        ]
        for c, p in enumerate(panels):
            mine_sheet.paste(p, (c * cw, r * ch))
    p_mine = OUT_DIR / "qa_mines.png"
    mine_sheet.save(p_mine)
    saved.append(p_mine)

    # 3. Workshops + Residences + Castles (Idle vs Production side-by-side, split into 2 readable sheets)
    work_groups = [
        ("qa_workshops_a.png", ["bakery", "smelter", "toolsmith"]),
        ("qa_workshops_b.png", ["sawmill", "waterworks", "residence_s", "castle"]),
    ]
    for fname, bkeys in work_groups:
        sheet = Image.new("RGBA", (cw * len(bkeys) * 2, ch * len(FACTIONS)), (40, 44, 48, 255))
        for r, faction in enumerate(FACTIONS):
            col = 0
            for bk in bkeys:
                p_idle = render_building_state(atlases, specs, faction, bk, "idle", frame_idx=0, label=f"{faction} {bk} — IDLE")
                p_prod = render_building_state(atlases, specs, faction, bk, "prod", frame_idx=2, label=f"PROD")
                sheet.paste(p_idle, (col * cw, r * ch))
                sheet.paste(p_prod, ((col + 1) * cw, r * ch))
                col += 2
        out_p = OUT_DIR / fname
        sheet.save(out_p)
        saved.append(out_p)

    return saved


def main() -> int:
    with SPECS_PATH.open("r", encoding="utf-8") as f:
        specs = json.load(f)
    atlases: dict[str, AtlasReader] = {
        "common": AtlasReader(SPRITES_DIR / "buildings_common_atlas.json"),
    }
    for faction in FACTIONS:
        atlases[faction] = AtlasReader(SPRITES_DIR / f"buildings_{faction}_atlas.json")

    saved = build_sheets(atlases, specs)
    for p in saved:
        print(f"wrote {p} ({p.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
