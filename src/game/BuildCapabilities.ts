/**
 * S4WN v2 — Terrain-Aware Building Capabilities, Work-Area Radii & Status Classifier
 *
 * Pure simulation module (zero Babylon.js imports).
 * Adapts Widelands' NodeCaps concept (Small/Flat, Mountain Mine, Coastal Harbor)
 * plus live work-area radii and stalled-building diagnostics.
 */

import {
  BuildingType,
  ResourceType,
  buildingInputs,
  buildingOutputs,
  isDecorationBuilding,
  requiresSettler,
} from '../economy/types';
import { Map as GameMap } from './Map';
import { Terrain } from './types';

export type TileBuildCapability = 'none' | 'flat' | 'mine' | 'harbor';

export type BuildingHealthStatus =
  | 'building'
  | 'paused'
  | 'target_met'
  | 'no_tool'
  | 'no_worker'
  | 'no_garrison'
  | 'full'
  | 'no_inputs'
  | 'no_work_site'
  | 'working';

export type BuildPlacementErrorCode =
  | 'outside_territory'
  | 'tile_blocked'
  | 'too_close_building'
  | 'requires_mountain'
  | 'requires_coast'
  | 'requires_water';

export const WATERWORKS_WATER_RADIUS = 7;

export interface SimpleBuildingRef {
  x: number;
  y: number;
  hp: number;
  kind?: BuildingType;
}

export interface BuildingClearance {
  tileRadius: number;
  screenHalfW: number;
  screenHalfH: number;
}

export const CORRIDOR_SCREEN_PAD_X = 0;
export const CORRIDOR_SCREEN_PAD_Y = 0;
export const MINE_CORRIDOR_SCREEN_PAD_X = 0;
export const MINE_CORRIDOR_SCREEN_PAD_Y = 0;
export const DECORATION_CLEARANCE_RADIUS = 0.85;

// Strictly 2:1 isotropic clearances so buildings sit tightly together while keeping
// at least 1–2 walkable tiles between every pair in all 8 directions (no stretched vertical egg).
const LARGE_CLEARANCE: BuildingClearance = { tileRadius: 1.9, screenHalfW: 56, screenHalfH: 28 };
const MEDIUM_CLEARANCE: BuildingClearance = { tileRadius: 1.35, screenHalfW: 40, screenHalfH: 20 };
const SMALL_CLEARANCE: BuildingClearance = { tileRadius: 1.15, screenHalfW: 34, screenHalfH: 17 };
const MINE_CLEARANCE: BuildingClearance = { tileRadius: 1.0, screenHalfW: 30, screenHalfH: 15 };
const DECOR_CLEARANCE: BuildingClearance = { tileRadius: 0.95, screenHalfW: 28, screenHalfH: 14 };
const DECOR_GRAND_CLEARANCE: BuildingClearance = { tileRadius: 1.05, screenHalfW: 31, screenHalfH: 15.5 };

const LARGE_CLEARANCE_TYPES = new Set<BuildingType>([
  BuildingType.Castle,
  BuildingType.Fortress,
  BuildingType.DarkFortress,
  BuildingType.LargeTemple,
  BuildingType.Colosseum,
  BuildingType.Amphitheater,
  BuildingType.Observatory,
  BuildingType.Shipyard,
  BuildingType.LandingDock,
  BuildingType.Marketplace,
]);

const MINE_TYPES = new Set<BuildingType>([
  BuildingType.Mine,
  BuildingType.CoalMine,
  BuildingType.IronOreMine,
  BuildingType.GoldMine,
  BuildingType.SulfurMine,
]);

const SMALL_CLEARANCE_TYPES = new Set<BuildingType>([
  BuildingType.Woodcutter,
  BuildingType.Forester,
  BuildingType.Stonecutter,
  BuildingType.Fisherman,
  BuildingType.Waterworks,
  BuildingType.SmallResidence,
  BuildingType.Healer,
  BuildingType.Apiary,
  BuildingType.DarkGarden,
]);

export function getBuildingClearance(kind?: BuildingType): BuildingClearance {
  if (kind !== undefined) {
    if (kind === BuildingType.DecorGrand) return DECOR_GRAND_CLEARANCE;
    if (isDecorationBuilding(kind)) return DECOR_CLEARANCE;
    if (LARGE_CLEARANCE_TYPES.has(kind)) return LARGE_CLEARANCE;
    if (MINE_TYPES.has(kind)) return MINE_CLEARANCE;
    if (SMALL_CLEARANCE_TYPES.has(kind)) return SMALL_CLEARANCE;
  }
  return MEDIUM_CLEARANCE;
}

export function getBuildingHelpSpriteKind(kind: BuildingType): 'small' | 'medium' | 'large' | 'mine' {
  if (isDecorationBuilding(kind)) return 'small';
  if (MINE_TYPES.has(kind)) return 'mine';
  if (LARGE_CLEARANCE_TYPES.has(kind)) return 'large';
  if (SMALL_CLEARANCE_TYPES.has(kind)) return 'small';
  return 'medium';
}

export function getBuildingFootprintRadius(kind: BuildingType): number {
  return kind === BuildingType.Castle ||
    kind === BuildingType.Fortress ||
    kind === BuildingType.DarkFortress
    ? 1
    : 0;
}

export function getMinBuildingCenterSpacing(kindA?: BuildingType, kindB?: BuildingType): number {
  return getBuildingClearance(kindA).tileRadius + getBuildingClearance(kindB).tileRadius;
}

export interface BlockedLandmark {
  x: number;
  y: number;
  radius: number;
}

export function hasBuildingCorridorClearance(
  x: number,
  y: number,
  buildings: ReadonlyArray<SimpleBuildingRef>,
  candidateKind?: BuildingType,
  blockedLandmark?: BlockedLandmark | null,
): boolean {
  if (blockedLandmark && Math.hypot(x - blockedLandmark.x, y - blockedLandmark.y) < blockedLandmark.radius) {
    return false;
  }
  const cA = getBuildingClearance(candidateKind);
  for (const b of buildings) {
    if (b.hp <= 0) continue;
    const dx = x - b.x;
    const dy = y - b.y;
    const cB = getBuildingClearance(b.kind);
    const minTileDist = cA.tileRadius + cB.tileRadius;
    if (Math.hypot(dx, dy) < minTileDist) return false;

    // Strictly 2:1-proportional isometric screen check (reqX = minTileDist * 30, reqY = reqX / 2)
    // so clearance stays 100% isotropic across all 8 directions with zero padding distortion.
    const bothMines =
      candidateKind !== undefined &&
      b.kind !== undefined &&
      isMineBuilding(candidateKind) &&
      isMineBuilding(b.kind);
    const padX = bothMines ? MINE_CORRIDOR_SCREEN_PAD_X : CORRIDOR_SCREEN_PAD_X;
    const padY = bothMines ? MINE_CORRIDOR_SCREEN_PAD_Y : CORRIDOR_SCREEN_PAD_Y;

    const sx = (dx - dy) * 32;
    const sy = (dx + dy) * 16;
    const reqX = minTileDist * 30 + padX;
    const reqY = reqX * 0.5 + padY;
    if ((sx / reqX) * (sx / reqX) + (sy / reqY) * (sy / reqY) < 1.0) return false;
  }
  return true;
}

export function hasDecorationBuildingClearance(
  x: number,
  y: number,
  buildings: ReadonlyArray<SimpleBuildingRef>,
  blockedLandmark?: BlockedLandmark | null,
): boolean {
  if (blockedLandmark && Math.hypot(x - blockedLandmark.x, y - blockedLandmark.y) < blockedLandmark.radius) {
    return false;
  }
  for (const b of buildings) {
    if (b.hp <= 0) continue;
    if (Math.hypot(x - b.x, y - b.y) < getBuildingClearance(b.kind).tileRadius + DECORATION_CLEARANCE_RADIUS) {
      return false;
    }
  }
  return true;
}

const COASTAL_TYPES = new Set<BuildingType>([
  BuildingType.Fisherman,
  BuildingType.Shipyard,
  BuildingType.LandingDock,
]);

export function isMineBuilding(kind: BuildingType): boolean {
  return MINE_TYPES.has(kind);
}

export function isCoastalBuilding(kind: BuildingType): boolean {
  return COASTAL_TYPES.has(kind);
}

/** Check whether a tile is adjacent (within 1 tile) to Water or DeepWater. */
export function isTileCoastal(map: GameMap, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const t = map.get(x + dx, y + dy);
      if (t && (t.terrain === Terrain.Water || t.terrain === Terrain.DeepWater)) {
        return true;
      }
    }
  }
  return false;
}

/** Check whether a tile is within `radius` tiles (Euclidean) of Water or DeepWater. */
export function isTileNearWater(
  map: GameMap,
  x: number,
  y: number,
  radius = WATERWORKS_WATER_RADIUS,
): boolean {
  const r2 = radius * radius;
  const rCeil = Math.ceil(radius);
  for (let dy = -rCeil; dy <= rCeil; dy++) {
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      if (dx * dx + dy * dy > r2) continue;
      const t = map.get(x + dx, y + dy);
      if (t && (t.terrain === Terrain.Water || t.terrain === Terrain.DeepWater)) {
        return true;
      }
    }
  }
  return false;
}

/** Check whether a tile is Mountain or immediately adjacent to Mountain slopes. */
export function isTileMountainous(map: GameMap, x: number, y: number): boolean {
  const center = map.get(x, y);
  if (!center) return false;
  if (center.terrain === Terrain.Mountain) return true;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const t = map.get(x + dx, y + dy);
      if (t && t.terrain === Terrain.Mountain) return true;
    }
  }
  return false;
}

/** Diagnose why a building placement at (x, y) is valid or rejected. */
export function diagnoseBuildingPlacement(
  kind: BuildingType,
  map: GameMap,
  buildings: ReadonlyArray<SimpleBuildingRef>,
  x: number,
  y: number,
  ownerId: number,
  blockedLandmark?: BlockedLandmark | null,
): { ok: true } | { ok: false; reasonCode: BuildPlacementErrorCode; reason: string } {
  const tile = map.get(x, y);
  if (!tile || tile.territory !== ownerId) {
    return { ok: false, reasonCode: 'outside_territory', reason: 'Must place building inside your territory' };
  }
  if (isMineBuilding(kind)) {
    if (
      tile.terrain === Terrain.Water ||
      tile.terrain === Terrain.DeepWater ||
      tile.terrain === Terrain.Forest ||
      map.isBlockedByBuilding(x, y)
    ) {
      return { ok: false, reasonCode: 'tile_blocked', reason: 'Tile is blocked or unbuildable' };
    }
    if (tile.terrain !== Terrain.Mountain && !isTileMountainous(map, x, y)) {
      return { ok: false, reasonCode: 'requires_mountain', reason: 'Mines must be placed on or adjacent to mountain terrain' };
    }
  } else {
    if (tile.terrain === Terrain.Mountain || !map.isBuildable(x, y) || map.isBlockedByBuilding(x, y)) {
      return { ok: false, reasonCode: 'tile_blocked', reason: 'Tile is blocked or unbuildable' };
    }
  }
  if (!hasBuildingCorridorClearance(x, y, buildings, kind, blockedLandmark)) {
    return { ok: false, reasonCode: 'too_close_building', reason: 'Too close to an existing building' };
  }
  if (isCoastalBuilding(kind) && !isTileCoastal(map, x, y)) {
    return { ok: false, reasonCode: 'requires_coast', reason: 'Must be placed on a shoreline tile next to water' };
  }
  if (kind === BuildingType.Waterworks && !isTileNearWater(map, x, y, WATERWORKS_WATER_RADIUS)) {
    return {
      ok: false,
      reasonCode: 'requires_water',
      reason: `Waterworks must be placed within ${WATERWORKS_WATER_RADIUS} tiles of water`,
    };
  }
  return { ok: true };
}

/** Classify a tile's primary build capability (Widelands NodeCaps-inspired). */
export function evaluateTileCapability(
  map: GameMap,
  buildings: ReadonlyArray<SimpleBuildingRef>,
  x: number,
  y: number,
  ownerId: number,
  candidateKind?: BuildingType,
  blockedLandmark?: BlockedLandmark | null,
): TileBuildCapability {
  const tile = map.get(x, y);
  if (!tile || tile.territory !== ownerId) return 'none';
  if (
    tile.terrain === Terrain.Water ||
    tile.terrain === Terrain.DeepWater ||
    tile.terrain === Terrain.Forest
  ) {
    return 'none';
  }
  if (map.isBlockedByBuilding(x, y)) return 'none';
  if (!hasBuildingCorridorClearance(x, y, buildings, candidateKind, blockedLandmark)) return 'none';

  if (tile.terrain === Terrain.Mountain) return 'mine';
  if (!map.isBuildable(x, y)) return 'none';
  if (isTileCoastal(map, x, y)) return 'harbor';
  return 'flat';
}

/** Check if a specific BuildingType can be placed on tile (x, y) for ownerId. */
export function isBuildingCompatibleWithTile(
  kind: BuildingType,
  map: GameMap,
  buildings: ReadonlyArray<SimpleBuildingRef>,
  x: number,
  y: number,
  ownerId: number,
  blockedLandmark?: BlockedLandmark | null,
): boolean {
  const cap = evaluateTileCapability(map, buildings, x, y, ownerId, kind, blockedLandmark);
  if (cap === 'none') return false;
  if (isMineBuilding(kind)) {
    return cap === 'mine' || isTileMountainous(map, x, y);
  }
  if (isCoastalBuilding(kind)) {
    return cap === 'harbor';
  }
  if (kind === BuildingType.Waterworks) {
    return (cap === 'flat' || cap === 'harbor') && isTileNearWater(map, x, y, WATERWORKS_WATER_RADIUS);
  }
  return cap === 'flat' || cap === 'harbor';
}

/**
 * Scan valid placement spots across world bounds `[minX..maxX] × [minY..maxY]` on a
 * strictly world-aligned uniform lattice (`cellStep = 1` -> every valid tile;
 * `cellStep > 1` -> exact multiples of `step` with zero off-lattice zigzag fallback).
 */
export function scanBuildSpotsInBounds(
  map: GameMap,
  buildings: ReadonlyArray<SimpleBuildingRef>,
  kind: BuildingType,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  ownerId = 1,
  cellStep = 2,
  blockedLandmark?: BlockedLandmark | null,
): Array<{ x: number; y: number; cap: TileBuildCapability }> {
  const step = Math.max(1, Math.floor(cellStep));
  const clampedMinX = Math.max(0, Math.floor(minX));
  const clampedMaxX = Math.min(map.width - 1, Math.ceil(maxX));
  const clampedMinY = Math.max(0, Math.floor(minY));
  const clampedMaxY = Math.min(map.height - 1, Math.ceil(maxY));

  const startX = Math.floor(clampedMinX / step) * step;
  const startY = Math.floor(clampedMinY / step) * step;
  const spots: Array<{ x: number; y: number; cap: TileBuildCapability }> = [];

  for (let gy = startY; gy <= clampedMaxY; gy += step) {
    if (gy < clampedMinY) continue;
    for (let gx = startX; gx <= clampedMaxX; gx += step) {
      if (gx < clampedMinX) continue;
      if (!isBuildingCompatibleWithTile(kind, map, buildings, gx, gy, ownerId, blockedLandmark)) continue;
      const cap = evaluateTileCapability(map, buildings, gx, gy, ownerId, kind, blockedLandmark);
      spots.push({ x: gx, y: gy, cap });
    }
  }

  return spots;
}

/**
 * Scan nearby tiles around (centerX, centerY) and return valid placement spots
 * anchored on a world-fixed lattice for the Build-Help overlay when placing a building.
 */
export function scanNearbyBuildSpots(
  map: GameMap,
  buildings: ReadonlyArray<SimpleBuildingRef>,
  kind: BuildingType,
  centerX: number,
  centerY: number,
  radius = 7,
  ownerId = 1,
  maxSpots = 36,
): Array<{ x: number; y: number; cap: TileBuildCapability }> {
  const cx = Math.round(centerX);
  const cy = Math.round(centerY);
  const step = radius > 6 ? 2 : 1;
  const raw = scanBuildSpotsInBounds(
    map,
    buildings,
    kind,
    cx - radius,
    cx + radius,
    cy - radius,
    cy + radius,
    ownerId,
    step,
  );
  const rSq = radius * radius;
  const within = raw
    .map((s) => ({ ...s, distSq: (s.x - cx) * (s.x - cx) + (s.y - cy) * (s.y - cy) }))
    .filter((s) => s.distSq <= rSq);

  within.sort((a, b) => a.distSq - b.distSq);
  return within.slice(0, maxSpots).map(({ x, y, cap }) => ({ x, y, cap }));
}

/** Territory / influence radius (in tiles) of a completed garrisoned GuardTower. */
export const GUARD_TOWER_INFLUENCE_RADIUS = 10;

/**
 * Return the gameplay work-area or territory influence radius (in tiles) for
 * rendering a live ground preview ring during placement or selection.
 */
export function getBuildingInfluenceRadius(kind: BuildingType): number {
  switch (kind) {
    case BuildingType.Castle:
    case BuildingType.Fortress:
    case BuildingType.DarkFortress:
      return 14;
    case BuildingType.GuardTower:
      return GUARD_TOWER_INFLUENCE_RADIUS;
    case BuildingType.Woodcutter:
    case BuildingType.Forester:
    case BuildingType.DarkGarden:
      return 9;
    case BuildingType.Stonecutter:
      return 8;
    case BuildingType.Fisherman:
    case BuildingType.Waterworks:
    case BuildingType.Apiary:
      return 7;
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
    case BuildingType.AgaveFarm:
    case BuildingType.MushroomFarm:
    case BuildingType.Vineyard:
      return 6;
    case BuildingType.Mine:
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return 4.5;
    default:
      return 0;
  }
}

/**
 * Return true only for buildings whose workers leave the building to harvest,
 * gather, or plant outdoors and therefore support a relocatable work area
 * ("Arbeitsbereich"). Indoor workshops, mines, residences, and fortifications
 * do not have a movable work area.
 */
export function hasOutdoorWorkArea(kind: BuildingType): boolean {
  switch (kind) {
    case BuildingType.Woodcutter:
    case BuildingType.Forester:
    case BuildingType.Stonecutter:
    case BuildingType.Fisherman:
    case BuildingType.Waterworks:
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
    case BuildingType.AgaveFarm:
    case BuildingType.MushroomFarm:
    case BuildingType.Vineyard:
    case BuildingType.Apiary:
      return true;
    default:
      return false;
  }
}

export interface BuildingStatusSubject {
  kind: BuildingType;
  constructionProgress: number;
  isActive: boolean;
  targetPaused?: boolean;
  constructionPaused?: boolean;
  noWorkSite?: boolean;
  assignedSettlers: ReadonlyArray<number>;
  inputBuffer: ReadonlyArray<number>;
  garrisonUnitIds?: ReadonlyArray<number>;
}

const MINE_FOOD_IDS: readonly ResourceType[] = [
  ResourceType.Bread,
  ResourceType.Fish,
  ResourceType.Meat,
];

function isFoodMineKind(kind: BuildingType): boolean {
  return (
    kind === BuildingType.CoalMine ||
    kind === BuildingType.IronOreMine ||
    kind === BuildingType.GoldMine ||
    kind === BuildingType.SulfurMine ||
    kind === BuildingType.Mine
  );
}

/**
 * Classify a building's live operational status for both EconomyPanel and
 * 3D stalled-building warning beacons.
 */
export function evaluateBuildingStatus(
  b: BuildingStatusSubject,
  outputPileCount: number,
  outputLimit = 8,
  availableTools?: number,
  inputsOverride?: ReadonlyArray<{ resource: ResourceType; amount: number }>,
): BuildingHealthStatus {
  if (b.constructionProgress < 1.0) {
    return b.constructionPaused ? 'paused' : 'building';
  }
  if (!b.isActive) return 'paused';
  if (b.targetPaused) return 'target_met';

  if (
    (b.kind === BuildingType.Castle ||
      b.kind === BuildingType.GuardTower ||
      b.kind === BuildingType.Fortress) &&
    (b.garrisonUnitIds?.length ?? 0) === 0
  ) {
    return 'no_garrison';
  }

  if (requiresSettler(b.kind) && b.assignedSettlers.length === 0) {
    if (availableTools !== undefined && availableTools < 1) {
      return 'no_tool';
    }
    return 'no_worker';
  }

  const outs = buildingOutputs(b.kind);
  if (outs.length > 0 && outputPileCount >= outputLimit) return 'full';

  if (isFoodMineKind(b.kind)) {
    const hasAnyFood = MINE_FOOD_IDS.some((f) => (b.inputBuffer[f as number] ?? 0) >= 1);
    if (!hasAnyFood) return 'no_inputs';
  } else {
    const ins = inputsOverride ?? buildingInputs(b.kind);
    if (ins.length > 0) {
      const missingAny = ins.some((inp) => (b.inputBuffer[inp.resource as number] ?? 0) < inp.amount);
      if (missingAny) return 'no_inputs';
    }
  }

  if (b.noWorkSite) return 'no_work_site';

  return 'working';
}
