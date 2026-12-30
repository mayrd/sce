#!/usr/bin/env python3
"""
S4WN v3 — Building Silhouette Profile Extractor

Reads `assets/sprites/buildings_{faction}_atlas.{json,webp}` for all 6 factions
and measures exact logical (@2x -> /2) content bounds + 8 horizontal width bands
from bottom (`i=0`) to top (`i=7`) for every faction building key (`6 factions × 24 keys = 144`).

Writes pure, PixiJS/DOM-free TypeScript to `src/iso/BuildingSilhouettes.ts` so runtime
construction rendering matches every building's exact architectural silhouette without
allocating extra atlas sheets or increasing asset weight.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT_TS = ROOT / "src" / "iso" / "BuildingSilhouettes.ts"

FACTIONS = ("romans", "vikings", "incas", "egyptians", "ottomans", "greeks")
BUILDING_KEYS = (
    "castle",
    "woodcutter",
    "forester",
    "sawmill",
    "stonecutter",
    "mine",
    "fisherman",
    "waterworks",
    "farm",
    "mill",
    "bakery",
    "butcher",
    "ranch",
    "brewery",
    "smelter",
    "toolsmith",
    "weaponsmith",
    "residence_s",
    "residence_m",
    "storage",
    "tower",
    "fortress",
    "barracks",
    "healer",
)
EXTRA_BUILDING_KEYS = ("romans_vineyard", "romans_winery", "vikings_apiary", "incas_agave")
NUM_BANDS = 8


def _round_half(v: float) -> float:
    return round(v * 2.0) / 2.0


def measure_silhouette(crop_rgba: np.ndarray, scale: float) -> Dict[str, object]:
    """Measure logical dimensions, contentTop/Bottom, and 8 bottom-to-top horizontal spans."""
    fh, fw = crop_rgba.shape[:2]
    frame_w = _round_half(fw / scale)
    frame_h = _round_half(fh / scale)
    cx = frame_w * 0.5

    alpha = crop_rgba[:, :, 3]
    ys, xs = np.where(alpha > 24)
    if len(ys) == 0:
        return {
            "frameW": frame_w,
            "frameH": frame_h,
            "contentTop": _round_half(frame_h * 0.2),
            "contentBottom": _round_half(frame_h * 0.9),
            "bands": [(-30.0, 30.0)] * NUM_BANDS,
        }

    # Vertical bounds in logical pixels (use full opaque span so roof tips aren't clipped)
    content_top = _round_half(float(ys.min()) / scale)
    content_bottom = _round_half(float(ys.max() + 1) / scale)
    raw_top = float(ys.min())
    raw_bot = float(ys.max() + 1)
    span_px = max(8.0, raw_bot - raw_top)

    raw_bands: List[Tuple[float, float] | None] = []
    for i in range(NUM_BANDS):
        # Bottom (i=0) to top (i=NUM_BANDS-1)
        band_y1 = raw_bot - (i / NUM_BANDS) * span_px
        band_y0 = raw_bot - ((i + 1) / NUM_BANDS) * span_px
        mask = (ys >= band_y0) & (ys <= band_y1)
        b_xs = xs[mask]
        if len(b_xs) < 6:
            # Widen search slightly near peaks/bases before falling back
            mask = (ys >= band_y0 - 2.0) & (ys <= band_y1 + 2.0)
            b_xs = xs[mask]
        if len(b_xs) >= 4:
            lx = float(np.percentile(b_xs, 2)) / scale - cx
            rx = float(np.percentile(b_xs, 98)) / scale - cx
            if rx - lx < 6.0:
                mid = (lx + rx) * 0.5
                lx, rx = mid - 3.0, mid + 3.0
            raw_bands.append((_round_half(lx), _round_half(rx)))
        else:
            raw_bands.append(None)

    # Fill any empty band from nearest non-empty neighbor
    bands: List[Tuple[float, float]] = []
    for i in range(NUM_BANDS):
        cur = raw_bands[i]
        if cur is not None:
            bands.append(cur)
            continue
        found: Tuple[float, float] = (-20.0, 20.0)
        for d in range(1, NUM_BANDS):
            if i - d >= 0 and raw_bands[i - d] is not None:
                found = raw_bands[i - d]  # type: ignore[assignment]
                break
            if i + d < NUM_BANDS and raw_bands[i + d] is not None:
                found = raw_bands[i + d]  # type: ignore[assignment]
                break
        bands.append(found)

    return {
        "frameW": frame_w,
        "frameH": frame_h,
        "contentTop": content_top,
        "contentBottom": content_bottom,
        "bands": bands,
    }


def extract_all() -> Dict[str, Dict[str, object]]:
    out: Dict[str, Dict[str, object]] = {}
    sprites_dir = ROOT / "assets" / "sprites"
    for faction in FACTIONS:
        atlas_json = sprites_dir / f"buildings_{faction}_atlas.json"
        atlas_webp = sprites_dir / f"buildings_{faction}_atlas.webp"
        atlas = json.loads(atlas_json.read_text(encoding="utf-8"))
        scale = float(atlas.get("meta", {}).get("scale", "2"))
        sheet = Image.open(atlas_webp).convert("RGBA")
        for bkey in BUILDING_KEYS:
            key = f"{faction}_{bkey}"
            frame = atlas["frames"][key]["frame"]
            crop = sheet.crop(
                (frame["x"], frame["y"], frame["x"] + frame["w"], frame["y"] + frame["h"])
            )
            out[key] = measure_silhouette(np.asarray(crop), scale)
    common_atlas = json.loads((sprites_dir / "buildings_common_atlas.json").read_text(encoding="utf-8"))
    common_scale = float(common_atlas.get("meta", {}).get("scale", "2"))
    common_sheet = Image.open(sprites_dir / "buildings_common_atlas.webp").convert("RGBA")
    for key in EXTRA_BUILDING_KEYS:
        frame = common_atlas["frames"][key]["frame"]
        crop = common_sheet.crop(
            (frame["x"], frame["y"], frame["x"] + frame["w"], frame["y"] + frame["h"])
        )
        out[key] = measure_silhouette(np.asarray(crop), common_scale)
    return out


def format_ts(silhouettes: Dict[str, Dict[str, object]]) -> str:
    lines: List[str] = [
        "/**",
        " * S4WN v3 — Pure Architectural Building Silhouettes & Construction Visuals",
        " *",
        " * AUTO-GENERATED silhouette bounds by `scripts/iso_sprites/extract_building_silhouettes.py`.",
        " * Zero PixiJS/DOM dependencies so progressive construction geometry stays 100% unit-testable.",
        " */",
        "",
        "import { BuildingType } from '../economy/types';",
        "",
        "export interface BuildingSilhouette {",
        "  /** Logical frame width in world px (@1x). */",
        "  frameW: number;",
        "  /** Logical frame height in world px (@1x). */",
        "  frameH: number;",
        "  /** Topmost opaque sprite row in logical px from frame top. */",
        "  contentTop: number;",
        "  /** Bottommost opaque sprite row in logical px from frame top. */",
        "  contentBottom: number;",
        "  /** 8 bottom-to-top `[leftX, rightX]` spans relative to frame center (`frameW / 2`). */",
        "  bands: ReadonlyArray<readonly [number, number]>;",
        "}",
        "",
        "const DEFAULT_SILHOUETTE: BuildingSilhouette = {",
        "  frameW: 114,",
        "  frameH: 107,",
        "  contentTop: 18,",
        "  contentBottom: 102,",
        "  bands: [",
        "    [-48, 48],",
        "    [-46, 46],",
        "    [-42, 42],",
        "    [-38, 38],",
        "    [-34, 34],",
        "    [-28, 28],",
        "    [-20, 20],",
        "    [-10, 10],",
        "  ],",
        "};",
        "",
        "export const BUILDING_SILHOUETTES: Readonly<Record<string, BuildingSilhouette>> = {",
    ]

    for key, s in silhouettes.items():
        bands_str = ", ".join(f"[{lx:g}, {rx:g}]" for lx, rx in s["bands"])  # type: ignore[index]
        lines.append(
            f"  {key}: {{ frameW: {s['frameW']:g}, frameH: {s['frameH']:g}, "
            f"contentTop: {s['contentTop']:g}, contentBottom: {s['contentBottom']:g}, "
            f"bands: [{bands_str}] }},"
        )

    lines.extend(
        [
            "};",
            "",
            "const DECOR_SMALL_SILHOUETTE: BuildingSilhouette = {",
            "  frameW: 68,",
            "  frameH: 72,",
            "  contentTop: 14,",
            "  contentBottom: 66,",
            "  bands: [[-24, 24], [-22, 22], [-18, 18], [-15, 15], [-14, 14], [-13, 13], [-10, 10], [-7, 7]],",
            "};",
            "",
            "const DECOR_MEDIUM_SILHOUETTE: BuildingSilhouette = {",
            "  frameW: 80,",
            "  frameH: 92,",
            "  contentTop: 10,",
            "  contentBottom: 84,",
            "  bands: [[-26, 26], [-22, 22], [-16, 16], [-11, 11], [-10, 10], [-8, 8], [-6, 6], [-4, 4]],",
            "};",
            "",
            "const DECOR_GRAND_SILHOUETTE: BuildingSilhouette = {",
            "  frameW: 100,",
            "  frameH: 102,",
            "  contentTop: 10,",
            "  contentBottom: 94,",
            "  bands: [[-38, 38], [-36, 36], [-34, 34], [-34, 34], [-35, 35], [-34, 34], [-28, 28], [-14, 14]],",
            "};",
            "",
            "const SMALL_TEMPLE_SILHOUETTE: BuildingSilhouette = {",
            "  frameW: 120,",
            "  frameH: 114,",
            "  contentTop: 24,",
            "  contentBottom: 109,",
            "  bands: [[-48, 48], [-46, 46], [-42, 42], [-40, 40], [-38, 38], [-34, 34], [-24, 24], [-12, 12]],",
            "};",
            "",
            "const LARGE_TEMPLE_SILHOUETTE: BuildingSilhouette = {",
            "  frameW: 148,",
            "  frameH: 140,",
            "  contentTop: 40,",
            "  contentBottom: 132,",
            "  bands: [[-64, 64], [-60, 60], [-56, 56], [-52, 52], [-48, 48], [-44, 44], [-34, 34], [-18, 18]],",
            "};",
            "",
            "export function getBuildingSilhouette(key: string): BuildingSilhouette {",
            "  const exact = BUILDING_SILHOUETTES[key];",
            "  if (exact) return exact;",
            "  if (key.endsWith('_decor_small')) return DECOR_SMALL_SILHOUETTE;",
            "  if (key.endsWith('_decor_medium')) return DECOR_MEDIUM_SILHOUETTE;",
            "  if (key.endsWith('_decor_grand')) return DECOR_GRAND_SILHOUETTE;",
            "  if (key.endsWith('_small_temple')) return SMALL_TEMPLE_SILHOUETTE;",
            "  if (key.endsWith('_large_temple')) return LARGE_TEMPLE_SILHOUETTE;",
            "  return DEFAULT_SILHOUETTE;",
            "}",
            "",
            "export function sampleSilhouetteSpan(",
            "  sil: BuildingSilhouette,",
            "  heightFrac: number,",
            "): { leftX: number; rightX: number; relY: number } {",
            "  const f = Math.max(0, Math.min(1, heightFrac));",
            "  const n = sil.bands.length;",
            "  const anchorY = sil.frameH * 0.78;",
            "  const relY = sil.contentBottom - (sil.contentBottom - sil.contentTop) * f - anchorY;",
            "  if (n === 0) {",
            "    return { leftX: -32, rightX: 32, relY };",
            "  }",
            "  const scaled = f * (n - 1);",
            "  const i0 = Math.min(n - 1, Math.max(0, Math.floor(scaled)));",
            "  const i1 = Math.min(n - 1, i0 + 1);",
            "  const t = scaled - i0;",
            "  const [l0, r0] = sil.bands[i0];",
            "  const [l1, r1] = sil.bands[i1];",
            "  return {",
            "    leftX: l0 + (l1 - l0) * t,",
            "    rightX: r0 + (r1 - r0) * t,",
            "    relY,",
            "  };",
            "}",
            "",
            "export type ConstructionVisualStage =",
            "  | 'digging'",
            "  | 'materials'",
            "  | 'foundation'",
            "  | 'walls'",
            "  | 'roof'",
            "  | 'finishing';",
            "",
            "export type ConstructionSpriteKey =",
            "  | 'construct_0'",
            "  | 'construct_1'",
            "  | 'construct_2'",
            "  | 'construct_3';",
            "",
            "/** Subtle architectural tint so shared hand-painted construction sprites blend with each faction. */",
            "export function getConstructionFactionTint(nation: string): number {",
            "  switch (nation) {",
            "    case 'romans':",
            "      return 0xffffff;",
            "    case 'greeks':",
            "      return 0xf5f6fa;",
            "    case 'vikings':",
            "      return 0xede7de;",
            "    case 'egyptians':",
            "      return 0xfff2d8;",
            "    case 'incas':",
            "      return 0xf6efe0;",
            "    case 'ottomans':",
            "      return 0xfdf6e6;",
            "    default:",
            "      return 0xffffff;",
            "  }",
            "}",
            "",
            "export interface ConstructionVisualState {",
            "  stage: ConstructionVisualStage;",
            "  revealFrac: number;",
            "  siteScale: number;",
            "  baseSpriteKey: ConstructionSpriteKey | null;",
            "  baseSpriteAlpha: number;",
            "  nextSpriteKey: ConstructionSpriteKey | null;",
            "  nextSpriteAlpha: number;",
            "  finishedSpriteAlpha: number;",
            "  incomingScaleY: number;",
            "  transitionDust: number;",
            "  workZoneRelY: number;",
            "  barRelY: number;",
            "  buildLineRelY: number;",
            "  peakRelY: number;",
            "  baseRelY: number;",
            "  activeLeftX: number;",
            "  activeRightX: number;",
            "  baseLeftX: number;",
            "  baseRightX: number;",
            "  groundPadScaleX: number;",
            "  groundPadScaleY: number;",
            "  builtTint: number;",
            "}",
            "",
            "function smoothStep(x: number): number {",
            "  const c = Math.max(0, Math.min(1, x));",
            "  return c * c * (3 - 2 * c);",
            "}",
            "",
            "function lerpConstructionTint(p: number): number {",
            "  const t = Math.max(0, Math.min(1, p));",
            "  const r = Math.round(0xf5 + (0xff - 0xf5) * t);",
            "  const g = Math.round(0xec + (0xff - 0xec) * t);",
            "  const b = Math.round(0xdc + (0xff - 0xdc) * t);",
            "  return (r << 16) | (g << 8) | b;",
            "}",
            "",
            "export function computeConstructionVisuals(",
            "  sil: BuildingSilhouette,",
            "  progress: number,",
            "  phase?: 'digging' | 'materials' | 'building' | 'complete',",
            "  digProgress?: number,",
            "): ConstructionVisualState {",
            "  const p = Math.max(0, Math.min(1, progress));",
            "  const anchorY = sil.frameH * 0.78;",
            "  const peakRelY = sil.contentTop - anchorY;",
            "  const baseRelY = sil.contentBottom - anchorY;",
            "  const spanLow = sampleSilhouetteSpan(sil, 0.14);",
            "  const spanWide = sampleSilhouetteSpan(sil, 0.28);",
            "  const footprintW = Math.max(24, spanLow.rightX - spanLow.leftX, spanWide.rightX - spanWide.leftX);",
            "  const siteScale = Math.round(Math.max(0.68, Math.min(1.26, footprintW / 110)) * 1000) / 1000;",
            "",
            "  const h0 = -39 * siteScale;",
            "  const h1 = -45 * siteScale;",
            "  const h2 = -73 * siteScale;",
            "  const h3 = -74 * siteScale;",
            "",
            "  const preBuild = p <= 0.005 && (phase === 'digging' || phase === 'materials');",
            "  if (preBuild) {",
            "    const isDigging = phase === 'digging';",
            "    const dp = Math.max(0, Math.min(1, digProgress ?? 0));",
            "    const topRelY = h0;",
            "    return {",
            "      stage: isDigging ? 'digging' : 'materials',",
            "      revealFrac: 0,",
            "      siteScale,",
            "      baseSpriteKey: 'construct_0',",
            "      baseSpriteAlpha: isDigging ? 0.72 + 0.28 * dp : 1,",
            "      nextSpriteKey: null,",
            "      nextSpriteAlpha: 0,",
            "      finishedSpriteAlpha: 0,",
            "      incomingScaleY: 1,",
            "      transitionDust: isDigging ? 0.35 : 0,",
            "      workZoneRelY: (isDigging ? -4 : -6) * siteScale,",
            "      barRelY: Math.min(-34, topRelY - 8),",
            "      buildLineRelY: topRelY,",
            "      peakRelY,",
            "      baseRelY,",
            "      activeLeftX: spanLow.leftX,",
            "      activeRightX: spanLow.rightX,",
            "      baseLeftX: spanLow.leftX,",
            "      baseRightX: spanLow.rightX,",
            "      groundPadScaleX: siteScale,",
            "      groundPadScaleY: siteScale,",
            "      builtTint: lerpConstructionTint(0),",
            "    };",
            "  }",
            "",
            "  if (p >= 1.0) {",
            "    const topSpan = sampleSilhouetteSpan(sil, 1.0);",
            "    return {",
            "      stage: 'finishing',",
            "      revealFrac: 1.0,",
            "      siteScale,",
            "      baseSpriteKey: null,",
            "      baseSpriteAlpha: 0,",
            "      nextSpriteKey: null,",
            "      nextSpriteAlpha: 0,",
            "      finishedSpriteAlpha: 1,",
            "      incomingScaleY: 1,",
            "      transitionDust: 0,",
            "      workZoneRelY: peakRelY * 0.5,",
            "      barRelY: Math.min(-34, peakRelY - 8),",
            "      buildLineRelY: peakRelY,",
            "      peakRelY,",
            "      baseRelY,",
            "      activeLeftX: topSpan.leftX,",
            "      activeRightX: topSpan.rightX,",
            "      baseLeftX: spanLow.leftX,",
            "      baseRightX: spanLow.rightX,",
            "      groundPadScaleX: siteScale,",
            "      groundPadScaleY: siteScale,",
            "      builtTint: 0xffffff,",
            "    };",
            "  }",
            "",
            "  let stage: ConstructionVisualStage;",
            "  let baseSpriteKey: ConstructionSpriteKey | null;",
            "  let baseSpriteAlpha: number;",
            "  let nextSpriteKey: ConstructionSpriteKey | null = null;",
            "  let nextSpriteAlpha = 0;",
            "  let finishedSpriteAlpha = 0;",
            "  let incomingScaleY = 1;",
            "  let transitionDust = 0;",
            "  let topRelY: number;",
            "  let workZoneRelY: number;",
            "",
            "  if (p < 0.24) {",
            "    stage = 'foundation';",
            "    if (p < 0.10) {",
            "      const t = p / 0.10;",
            "      const inA = smoothStep(t);",
            "      const outA = 1 - smoothStep((t - 0.45) / 0.55);",
            "      baseSpriteKey = 'construct_0';",
            "      baseSpriteAlpha = outA;",
            "      nextSpriteKey = 'construct_1';",
            "      nextSpriteAlpha = inA;",
            "      incomingScaleY = 0.985 + 0.015 * inA;",
            "      transitionDust = Math.sin(t * Math.PI);",
            "    } else {",
            "      baseSpriteKey = 'construct_1';",
            "      baseSpriteAlpha = 1;",
            "    }",
            "    topRelY = h0 + (h1 - h0) * smoothStep(p / 0.24);",
            "    workZoneRelY = -16 * siteScale;",
            "  } else if (p < 0.54) {",
            "    stage = 'walls';",
            "    if (p < 0.36) {",
            "      const t = (p - 0.24) / 0.12;",
            "      const inA = smoothStep(t);",
            "      const outA = 1 - smoothStep((t - 0.45) / 0.55);",
            "      baseSpriteKey = 'construct_1';",
            "      baseSpriteAlpha = outA;",
            "      nextSpriteKey = 'construct_2';",
            "      nextSpriteAlpha = inA;",
            "      incomingScaleY = 0.985 + 0.015 * inA;",
            "      transitionDust = Math.sin(t * Math.PI);",
            "    } else {",
            "      baseSpriteKey = 'construct_2';",
            "      baseSpriteAlpha = 1;",
            "    }",
            "    topRelY = h1 + (h2 - h1) * smoothStep((p - 0.24) / 0.30);",
            "    workZoneRelY = -34 * siteScale;",
            "  } else if (p < 0.80) {",
            "    stage = 'roof';",
            "    if (p < 0.66) {",
            "      const t = (p - 0.54) / 0.12;",
            "      const inA = smoothStep(t);",
            "      const outA = 1 - smoothStep((t - 0.45) / 0.55);",
            "      baseSpriteKey = 'construct_2';",
            "      baseSpriteAlpha = outA;",
            "      nextSpriteKey = 'construct_3';",
            "      nextSpriteAlpha = inA;",
            "      incomingScaleY = 0.985 + 0.015 * inA;",
            "      transitionDust = Math.sin(t * Math.PI);",
            "    } else {",
            "      baseSpriteKey = 'construct_3';",
            "      baseSpriteAlpha = 1;",
            "    }",
            "    topRelY = h2 + (h3 - h2) * smoothStep((p - 0.54) / 0.26);",
            "    workZoneRelY = -48 * siteScale;",
            "  } else {",
            "    stage = 'finishing';",
            "    const t = Math.min(1, (p - 0.80) / 0.18);",
            "    finishedSpriteAlpha = smoothStep(Math.min(1, t * 1.35));",
            "    baseSpriteKey = t >= 1 ? null : 'construct_3';",
            "    baseSpriteAlpha = t >= 1 ? 0 : 1 - smoothStep((t - 0.25) / 0.65);",
            "    incomingScaleY = 0.99 + 0.01 * finishedSpriteAlpha;",
            "    transitionDust = t >= 1 ? 0 : Math.sin(t * Math.PI);",
            "    topRelY = h3 + (peakRelY - h3) * smoothStep(t);",
            "    workZoneRelY = Math.max(-56, peakRelY * 0.6);",
            "  }",
            "",
            "  const activeSpan = sampleSilhouetteSpan(sil, Math.max(0.14, p));",
            "",
            "  return {",
            "    stage,",
            "    revealFrac: p,",
            "    siteScale,",
            "    baseSpriteKey,",
            "    baseSpriteAlpha,",
            "    nextSpriteKey,",
            "    nextSpriteAlpha,",
            "    finishedSpriteAlpha,",
            "    incomingScaleY,",
            "    transitionDust,",
            "    workZoneRelY,",
            "    barRelY: Math.min(-34, topRelY - 8),",
            "    buildLineRelY: topRelY,",
            "    peakRelY,",
            "    baseRelY,",
            "    activeLeftX: activeSpan.leftX,",
            "    activeRightX: activeSpan.rightX,",
            "    baseLeftX: spanLow.leftX,",
            "    baseRightX: spanLow.rightX,",
            "    groundPadScaleX: siteScale,",
            "    groundPadScaleY: siteScale,",
            "    builtTint: lerpConstructionTint(p),",
            "  };",
            "}",
            "",
            "/** Map BuildingType enum to architectural sprite suffix. */",
            "export function buildingSpriteSuffix(kind: BuildingType): string {",
            "  switch (kind) {",
            "    case BuildingType.Castle:",
            "      return 'castle';",
            "    case BuildingType.Woodcutter:",
            "      return 'woodcutter';",
            "    case BuildingType.Forester:",
            "      return 'forester';",
            "    case BuildingType.Sawmill:",
            "      return 'sawmill';",
            "    case BuildingType.Stonecutter:",
            "      return 'stonecutter';",
            "    case BuildingType.Mine:",
            "    case BuildingType.CoalMine:",
            "    case BuildingType.IronOreMine:",
            "    case BuildingType.GoldMine:",
            "    case BuildingType.SulfurMine:",
            "      return 'mine';",
            "    case BuildingType.Fisherman:",
            "      return 'fisherman';",
            "    case BuildingType.Waterworks:",
            "      return 'waterworks';",
            "    case BuildingType.Farm:",
            "    case BuildingType.TrojanFarm:",
            "      return 'farm';",
            "    case BuildingType.Vineyard:",
            "      return 'vineyard';",
            "    case BuildingType.Winery:",
            "      return 'winery';",
            "    case BuildingType.Apiary:",
            "      return 'apiary';",
            "    case BuildingType.AgaveFarm:",
            "      return 'agave';",
            "    case BuildingType.Mill:",
            "      return 'mill';",
            "    case BuildingType.Bakery:",
            "      return 'bakery';",
            "    case BuildingType.Butcher:",
            "    case BuildingType.Slaughterhouse:",
            "      return 'butcher';",
            "    case BuildingType.PigRanch:",
            "    case BuildingType.GoatRanch:",
            "    case BuildingType.GooseRanch:",
            "    case BuildingType.SheepRanch:",
            "    case BuildingType.DonkeyRanch:",
            "      return 'ranch';",
            "    case BuildingType.Brewery:",
            "    case BuildingType.MeadMaker:",
            "    case BuildingType.Distillery:",
            "      return 'brewery';",
            "    case BuildingType.Smelter:",
            "    case BuildingType.IronSmelter:",
            "    case BuildingType.GoldSmelter:",
            "      return 'smelter';",
            "    case BuildingType.Toolsmith:",
            "      return 'toolsmith';",
            "    case BuildingType.Weaponsmith:",
            "    case BuildingType.WeaponFoundry:",
            "      return 'weaponsmith';",
            "    case BuildingType.SmallResidence:",
            "      return 'residence_s';",
            "    case BuildingType.MediumResidence:",
            "    case BuildingType.LargeResidence:",
            "      return 'residence_m';",
            "    case BuildingType.StorageYard:",
            "    case BuildingType.Storehouse:",
            "      return 'storage';",
            "    case BuildingType.GuardTower:",
            "      return 'tower';",
            "    case BuildingType.Fortress:",
            "      return 'fortress';",
            "    case BuildingType.Barracks:",
            "      return 'barracks';",
            "    case BuildingType.Healer:",
            "      return 'healer';",
            "    case BuildingType.DecorSmall:",
            "      return 'decor_small';",
            "    case BuildingType.DecorMedium:",
            "      return 'decor_medium';",
            "    case BuildingType.DecorGrand:",
            "      return 'decor_grand';",
            "    case BuildingType.SmallTemple:",
            "      return 'small_temple';",
            "    case BuildingType.LargeTemple:",
            "      return 'large_temple';",
            "    default:",
            "      return 'residence_s';",
            "  }",
            "}",
            "",
            "/** Full sprite key for a finished building (`nation_kind`). */",
            "export function buildingSpriteKey(",
            "  kind: BuildingType,",
            "  nation: 'romans' | 'vikings' | 'incas' | 'egyptians' | 'ottomans' | 'greeks',",
            "): string {",
            "  if (kind === BuildingType.Vineyard) return 'romans_vineyard';",
            "  if (kind === BuildingType.Winery) return 'romans_winery';",
            "  if (kind === BuildingType.SmallTemple) return 'romans_small_temple';",
            "  if (kind === BuildingType.LargeTemple) return 'romans_large_temple';",
            "  if (kind === BuildingType.Apiary) return 'vikings_apiary';",
            "  if (kind === BuildingType.AgaveFarm) return 'incas_agave';",
            "  return `${nation}_${buildingSpriteSuffix(kind)}`;",
            "}",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> None:
    silhouettes = extract_all()
    ts = format_ts(silhouettes)
    OUT_TS.write_text(ts, encoding="utf-8")
    print(f"✅ Extracted {len(silhouettes)} building silhouettes -> {OUT_TS}")


if __name__ == "__main__":
    main()
