/**
 * S4WN v2 — Terrain-Aware AI Placement Scorer & Bottleneck Expansion Planner
 *
 * Pure simulation module (zero Babylon.js imports).
 * Clean-room adaptation of Widelands' BuildableField + BuildingHints scoring:
 * evaluates candidate tiles by nearby forest/grass/mountain/border context and
 * selects the next building based on actual settlement gaps instead of a fixed cursor.
 */

import { BuildingType } from '../economy/types';
import { Map as GameMap } from './Map';
import { Terrain } from './types';
import {
  WATERWORKS_WATER_RADIUS,
  hasBuildingCorridorClearance,
  isCoastalBuilding,
  isMineBuilding,
  isTileCoastal,
  isTileNearWater,
} from './BuildCapabilities';

export interface AIBuildingSummary {
  kind: BuildingType;
  x: number;
  y: number;
  hp: number;
  ownerId: number;
}

export interface ScoredTile {
  x: number;
  y: number;
  score: number;
}

function countTerrainInRadius(
  map: GameMap,
  cx: number,
  cy: number,
  radius: number,
  target: Terrain,
): number {
  let count = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const t = map.get(cx + dx, cy + dy);
      if (t && t.terrain === target) count++;
    }
  }
  return count;
}

/**
 * Score a candidate tile (x, y) for placing `kind` for `ownerId`.
 * Returns `-Infinity` if the tile is invalid or collides with an existing building.
 */
export function scorePlacementTile(
  map: GameMap,
  buildings: ReadonlyArray<AIBuildingSummary>,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId: number,
  hub: { x: number; y: number },
  enemyAnchor?: { x: number; y: number } | null,
): number {
  const tile = map.get(x, y);
  if (!tile) return -Infinity;
  if (tile.terrain === Terrain.Water || tile.terrain === Terrain.DeepWater) return -Infinity;

  const mine = isMineBuilding(kind);
  if (mine) {
    if (tile.terrain !== Terrain.Mountain) return -Infinity;
  } else {
    if (tile.terrain === Terrain.Mountain || !map.isBuildable(x, y)) return -Infinity;
    if (isCoastalBuilding(kind) && !isTileCoastal(map, x, y)) return -Infinity;
    if (kind === BuildingType.Waterworks && !isTileNearWater(map, x, y, WATERWORKS_WATER_RADIUS)) {
      return -Infinity;
    }
  }

  // Keep clean walkable corridors around all existing buildings
  if (!hasBuildingCorridorClearance(x, y, buildings, kind)) return -Infinity;

  const distHub = Math.hypot(x - hub.x, y - hub.y);
  let score = 100 - Math.abs(distHub - 7.5) * 4.0;

  const isMilitaryTower = kind === BuildingType.GuardTower || kind === BuildingType.Fortress;
  // Prefer tiles already inside own territory, small penalty for neutral frontier;
  // when chaining forward military towers from an owned hub, stay strictly inside own territory.
  const hubOwned = map.get(Math.round(hub.x), Math.round(hub.y))?.territory === ownerId;
  if (tile.territory === ownerId) {
    score += 18;
  } else if (tile.territory !== 0) {
    return -Infinity; // never build inside enemy territory
  } else if (isMilitaryTower && hubOwned) {
    return -Infinity;
  }

  if (kind === BuildingType.Woodcutter || kind === BuildingType.Forester) {
    const trees = countTerrainInRadius(map, x, y, 4, Terrain.Forest);
    score += trees * 10;
    // Discourage clustering two Woodcutters on top of the same grove
    for (const b of buildings) {
      if (b.hp > 0 && b.ownerId === ownerId && b.kind === kind) {
        const d = Math.hypot(b.x - x, b.y - y);
        if (d < 7) score -= (7 - d) * 8;
      }
    }
  } else if (kind === BuildingType.Farm || kind === BuildingType.TrojanFarm) {
    const meadow = countTerrainInRadius(map, x, y, 3, Terrain.Grass);
    score += meadow * 6;
  } else if (mine) {
    score += 45 + tile.elevation * 6;
  } else if (isMilitaryTower) {
    // Favor forward elevated defensive positions facing the enemy base
    score += tile.elevation * 7;
    if (enemyAnchor) {
      const hubToEnemy = Math.hypot(hub.x - enemyAnchor.x, hub.y - enemyAnchor.y);
      const tileToEnemy = Math.hypot(x - enemyAnchor.x, y - enemyAnchor.y);
      const forwardGain = hubToEnemy - tileToEnemy;
      score += forwardGain * 7.5;
    }
    // Space towers out for wider border coverage
    for (const b of buildings) {
      if (
        b.hp > 0 &&
        b.ownerId === ownerId &&
        (b.kind === BuildingType.GuardTower || b.kind === BuildingType.Fortress)
      ) {
        const d = Math.hypot(b.x - x, b.y - y);
        if (d < 8) score -= (8 - d) * 9;
      }
    }
  } else {
    // Production workshops / barracks / residences prefer flat central ground near the hub
    score += tile.terrain === Terrain.Grass ? 12 : 4;
    score -= Math.max(0, distHub - 9) * 3.5;
  }

  return score;
}

/**
 * Scan a circular neighborhood around `hub` and pick the highest-scoring tile for `kind`.
 */
export function findBestPlacement(
  map: GameMap,
  buildings: ReadonlyArray<AIBuildingSummary>,
  kind: BuildingType,
  hub: { x: number; y: number },
  searchRadius: number,
  ownerId: number,
  enemyAnchor?: { x: number; y: number } | null,
): ScoredTile | null {
  let best: ScoredTile | null = null;
  const minX = Math.max(2, Math.floor(hub.x - searchRadius));
  const maxX = Math.min(map.width - 3, Math.ceil(hub.x + searchRadius));
  const minY = Math.max(2, Math.floor(hub.y - searchRadius));
  const maxY = Math.min(map.height - 3, Math.ceil(hub.y + searchRadius));

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if ((x - hub.x) * (x - hub.x) + (y - hub.y) * (y - hub.y) > searchRadius * searchRadius) {
        continue;
      }
      const s = scorePlacementTile(map, buildings, kind, x, y, ownerId, hub, enemyAnchor);
      if (s > -Infinity && (!best || s > best.score)) {
        best = { x, y, score: s };
      }
    }
  }
  return best;
}

/**
 * Choose the next building for an AI settlement based on current composition
 * (bottleneck-driven rather than a rigid one-shot cursor, so destroyed key
 * structures get rebuilt and military defense scales naturally).
 */
export function pickNextAIBuilding(
  ownBuildings: ReadonlyArray<{ kind: BuildingType; hp: number }>,
  hasNearbyMountain = false,
  difficulty: 'easy' | 'normal' | 'hard' = 'normal',
): BuildingType | null {
  const alive = ownBuildings.filter((b) => b.hp > 0);
  const count = (k: BuildingType) => alive.filter((b) => b.kind === k).length;

  if (count(BuildingType.Woodcutter) < 1) return BuildingType.Woodcutter;
  if (count(BuildingType.Sawmill) < 1) return BuildingType.Sawmill;
  if (count(BuildingType.GuardTower) < 1) return BuildingType.GuardTower;
  if (count(BuildingType.SmallResidence) < 1) return BuildingType.SmallResidence;
  if (count(BuildingType.Farm) < 1) return BuildingType.Farm;
  if (hasNearbyMountain && count(BuildingType.IronOreMine) < 1) return BuildingType.IronOreMine;
  if (count(BuildingType.GuardTower) < 2) return BuildingType.GuardTower;
  if (count(BuildingType.Weaponsmith) < 1) return BuildingType.Weaponsmith;
  if (count(BuildingType.Stonecutter) < 1) return BuildingType.Stonecutter;
  if (hasNearbyMountain && count(BuildingType.CoalMine) < 1) return BuildingType.CoalMine;
  if (count(BuildingType.IronSmelter) < 1) return BuildingType.IronSmelter;
  if (count(BuildingType.Mill) < 1) return BuildingType.Mill;
  if (count(BuildingType.Bakery) < 1) return BuildingType.Bakery;
  if (difficulty === 'easy') return null;

  const targetTowers = difficulty === 'hard' ? 5 : 4;
  if (count(BuildingType.GuardTower) < targetTowers) return BuildingType.GuardTower;

  if (difficulty === 'hard') {
    if (hasNearbyMountain && count(BuildingType.GoldMine) < 1) return BuildingType.GoldMine;
    if (count(BuildingType.GoldSmelter) < 1) return BuildingType.GoldSmelter;
    if (count(BuildingType.SmallResidence) < 2) return BuildingType.SmallResidence;
    if (count(BuildingType.Fortress) < 1) return BuildingType.Fortress;
    if (count(BuildingType.GuardTower) < 6) return BuildingType.GuardTower;
  }
  return null;
}
