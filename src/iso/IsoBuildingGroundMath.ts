/**
 * SCE — Pure Building-to-Terrain Ground Transition Math
 *
 * Computes biome-matched organic ground apron specs and procedural feathering
 * densities beneath every building (v4 3D & legacy @2x) so architecture dissolves
 * naturally into meadow, forest, desert, mountain, snow, or swamp tiles.
 *
 * Zero PixiJS/DOM imports so math stays fast and unit-testable in Node/Jest.
 */

import { BuildingType } from '../economy/types';
import { Terrain } from '../game/types';
import type { BuildingSilhouette } from './BuildingSilhouettes';

export type BuildingGroundBiome =
  | 'meadow'
  | 'forest'
  | 'desert'
  | 'mountain'
  | 'snow'
  | 'swamp';

export interface BuildingGroundPalette {
  vergeColor: number;
  earthColor: number;
  shadowColor: number;
  vergeAlpha: number;
  earthAlpha: number;
  shadowAlpha: number;
}

export interface BuildingGroundBlendSpec {
  biome: BuildingGroundBiome;
  variant: number;
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
  flipX: boolean;
  alpha: number;
}

const GRAND_BUILDINGS = new Set<BuildingType>([
  BuildingType.Castle,
  BuildingType.Fortress,
  BuildingType.DarkFortress,
  BuildingType.LargeTemple,
]);

const MEDIUM_BUILDINGS = new Set<BuildingType>([
  BuildingType.Sawmill,
  BuildingType.Farm,
  BuildingType.Mill,
  BuildingType.Bakery,
  BuildingType.Butcher,
  BuildingType.GoatRanch,
  BuildingType.PigRanch,
  BuildingType.GooseRanch,
  BuildingType.DonkeyRanch,
  BuildingType.SheepRanch,
  BuildingType.Slaughterhouse,
  BuildingType.Brewery,
  BuildingType.Smelter,
  BuildingType.IronSmelter,
  BuildingType.GoldSmelter,
  BuildingType.Toolsmith,
  BuildingType.Weaponsmith,
  BuildingType.WeaponFoundry,
  BuildingType.MediumResidence,
  BuildingType.LargeResidence,
  BuildingType.StorageYard,
  BuildingType.Storehouse,
  BuildingType.Barracks,
  BuildingType.Marketplace,
  BuildingType.Vineyard,
  BuildingType.Winery,
  BuildingType.Waterworks,
  BuildingType.AgaveFarm,
  BuildingType.Distillery,
  BuildingType.SmallTemple,
  BuildingType.DarkTemple,
]);

const MINE_BUILDINGS = new Set<BuildingType>([
  BuildingType.Mine,
  BuildingType.CoalMine,
  BuildingType.IronOreMine,
  BuildingType.GoldMine,
  BuildingType.SulfurMine,
]);

const BIOME_PALETTES: Record<BuildingGroundBiome, BuildingGroundPalette> = {
  meadow: {
    vergeColor: 0x6c7634,
    earthColor: 0x877045,
    shadowColor: 0x22190f,
    vergeAlpha: 0.46,
    earthAlpha: 0.44,
    shadowAlpha: 0.26,
  },
  forest: {
    vergeColor: 0x4d5424,
    earthColor: 0x6c5936,
    shadowColor: 0x18140b,
    vergeAlpha: 0.48,
    earthAlpha: 0.44,
    shadowAlpha: 0.28,
  },
  desert: {
    vergeColor: 0xcfa361,
    earthColor: 0xb6884a,
    shadowColor: 0x362412,
    vergeAlpha: 0.40,
    earthAlpha: 0.42,
    shadowAlpha: 0.22,
  },
  mountain: {
    vergeColor: 0x877e6c,
    earthColor: 0x756a58,
    shadowColor: 0x1e1a15,
    vergeAlpha: 0.42,
    earthAlpha: 0.44,
    shadowAlpha: 0.26,
  },
  snow: {
    vergeColor: 0xbac5cb,
    earthColor: 0x8f8e86,
    shadowColor: 0x282d38,
    vergeAlpha: 0.42,
    earthAlpha: 0.38,
    shadowAlpha: 0.22,
  },
  swamp: {
    vergeColor: 0x595b2a,
    earthColor: 0x4d3f26,
    shadowColor: 0x18150d,
    vergeAlpha: 0.46,
    earthAlpha: 0.44,
    shadowAlpha: 0.28,
  },
};

export function resolveBuildingGroundBiome(terrain: Terrain | undefined): BuildingGroundBiome {
  switch (terrain) {
    case Terrain.Forest:
      return 'forest';
    case Terrain.Desert:
      return 'desert';
    case Terrain.Mountain:
      return 'mountain';
    case Terrain.Snow:
      return 'snow';
    case Terrain.Swamp:
      return 'swamp';
    default:
      return 'meadow';
  }
}

export function getBuildingGroundPalette(biome: BuildingGroundBiome): BuildingGroundPalette {
  return BIOME_PALETTES[biome];
}

function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2i(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2d(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2i(ix, iy, seed);
  const b = hash2i(ix + 1, iy, seed);
  const c = hash2i(ix, iy + 1, seed);
  const d = hash2i(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function estimateSilhouetteScale(sil: BuildingSilhouette | undefined): number | null {
  if (!sil || sil.bands.length === 0) return null;
  const lowBand = sil.bands[0];
  const nextBand = sil.bands.length > 1 ? sil.bands[1] : lowBand;
  const span = Math.max(lowBand[1] - lowBand[0], (nextBand[1] - nextBand[0]) * 0.92);
  if (!Number.isFinite(span) || span <= 0) return null;
  return Math.max(0.76, Math.min(1.48, span / 88));
}

export function computeBuildingGroundBlend(
  kind: BuildingType,
  terrain: Terrain | undefined,
  constructionProgress: number,
  buildingIndex: number,
  tileX: number,
  tileY: number,
  visible: boolean,
  silhouette?: BuildingSilhouette,
): BuildingGroundBlendSpec {
  const biome = resolveBuildingGroundBiome(terrain);
  const isMine = MINE_BUILDINGS.has(kind);

  let baseScale: number;
  if (GRAND_BUILDINGS.has(kind)) {
    baseScale = 1.38;
  } else if (MEDIUM_BUILDINGS.has(kind)) {
    baseScale = 1.04;
  } else if (isMine) {
    baseScale = 0.96;
  } else if (kind === BuildingType.GuardTower) {
    baseScale = 0.82;
  } else if (kind === BuildingType.DecorSmall) {
    baseScale = 0.62;
  } else if (kind === BuildingType.DecorMedium) {
    baseScale = 0.72;
  } else if (kind === BuildingType.DecorGrand) {
    baseScale = 0.86;
  } else {
    baseScale = 0.88;
  }

  const silScale = estimateSilhouetteScale(silhouette);
  if (silScale !== null) {
    baseScale = baseScale * 0.78 + silScale * 0.22;
  }

  const prog = clamp01(constructionProgress);
  const progressMul = 0.78 + 0.22 * prog;
  const tx = Math.round(tileX);
  const ty = Math.round(tileY);
  const variant = Math.abs(buildingIndex * 7 + tx * 13 + ty * 5) & 3;
  const flipX = ((buildingIndex + tx) & 1) === 1;

  return {
    biome,
    variant,
    scaleX: baseScale * progressMul,
    scaleY: baseScale * progressMul,
    offsetX: 1.5,
    offsetY: isMine ? 6 : 3,
    flipX,
    alpha: visible ? 0.92 : 0.62,
  };
}

/**
 * Evaluate normalized organic apron layer strengths in [-1, 1] x [-1, 1].
 * Outer verge feathers strictly to 0 before the square boundary so sprites never clip.
 */
export function evaluateOrganicApronSample(
  nx: number,
  ny: number,
  variant: number,
): { verge: number; earth: number; shadow: number } {
  const v = variant & 3;
  const seed = 31 + v * 17;
  const p0 = v * 1.47 + 0.35;
  const p1 = v * 2.13 + 1.1;

  // Rounded isometric squircle distance
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const baseDist = Math.pow(Math.pow(ax, 2.25) + Math.pow(ay, 2.25), 1 / 2.25);

  const ang = Math.atan2(ny, nx);
  const wobble =
    0.055 * Math.sin(ang * 3 + p0) +
    0.032 * Math.cos(ang * 5 - p1);
  const mottle =
    (valueNoise2d(nx * 3.4 + 4.1, ny * 3.4 + 2.7, seed) - 0.5) * 0.14 +
    (valueNoise2d(nx * 7.2 - 1.3, ny * 7.2 + 5.9, seed + 7) - 0.5) * 0.06;

  // Hard circular/oval edge safety fade before texture frame borders
  const borderGuard = 1 - smoothstep(0.84, 0.96, baseDist);
  const r = baseDist + wobble + mottle;

  const verge = clamp01((1 - smoothstep(0.46, 0.92, r)) * borderGuard);

  // Earth patch biased subtly forward (+ny) toward doorway courtyard
  const ex = nx;
  const ey = ny - 0.07;
  const eDist = Math.pow(Math.pow(Math.abs(ex), 2.3) + Math.pow(Math.abs(ey), 2.3), 1 / 2.3);
  const er = eDist + wobble * 0.85 + mottle * 0.95;
  const earth = clamp01((1 - smoothstep(0.32, 0.72, er)) * borderGuard);

  // Contact shadow shifted slightly SE (+nx, +ny) matching NW sunlight
  const sx = nx - 0.08;
  const sy = ny - 0.06;
  const sDist = Math.hypot(sx * 1.04, sy * 1.10);
  const sr = sDist + mottle * 0.45;
  const shadow = clamp01((1 - smoothstep(0.18, 0.56, sr)) * borderGuard);

  return { verge, earth, shadow };
}
