/**
 * S4WN Babylon.js/TypeScript - Pathfinding Module
 *
 * Migrated from engine/src/pathfinding.rs
 * A* algorithm for unit movement with terrain traversal costs.
 */

import { Map as GameMap } from './Map';
import { UnitKind, Terrain } from './types';

export interface PathPoint {
  x: number;
  y: number;
}

export class Path {
  private tiles: PathPoint[];

  constructor(tiles: PathPoint[]) {
    this.tiles = tiles;
  }

  static new(tiles: PathPoint[]): Path {
    return new Path(tiles);
  }

  static withCost(tiles: PathPoint[], _cost: number): Path {
    return new Path(tiles);
  }

  getTiles(): PathPoint[] {
    return [...this.tiles];
  }

  isEmpty(): boolean {
    return this.tiles.length === 0;
  }

  len(): number {
    return this.tiles.length;
  }

  start(): PathPoint | undefined {
    return this.tiles[0];
  }

  goal(): PathPoint | undefined {
    return this.tiles[this.tiles.length - 1];
  }
}

type CameFromMap = Map<number, PathPoint>;

/**
 * Unit kinds that can traverse Mountain terrain (geologists).
 * Other units treat mountains as impassable.
 */
const MOUNTAIN_TRAVERSABLE_UNITS = new Set<UnitKind>([UnitKind.Geologist]);

/** Civilian unit kinds bound strictly to their own faction's territory when territory is initialized. */
const TERRITORY_BOUND_UNITS = new Set<UnitKind>([
  UnitKind.Settler,
  UnitKind.Worker,
  UnitKind.DonkeyCart,
]);

export function isTerritoryBoundUnit(unitKind: UnitKind | null): boolean {
  return unitKind !== null && TERRITORY_BOUND_UNITS.has(unitKind);
}

/** Soft cost multiplier for 1-tile building eaves so passersby sweep cleanly around sprites while tight alleys & doorways remain accessible. */
export const BUILDING_EAVES_COST_MULTIPLIER = 3.2;

export class Pathfinder {
  /**
   * True when `ownerId` owns at least one tile on `map`. Checks optional hint tiles in O(1)
   * before falling back to scanning tiles so synthetic territory-free maps stay fast and unaffected.
   */
  static hasTerritoryForOwner(
    map: GameMap,
    ownerId: number,
    hintA?: PathPoint,
    hintB?: PathPoint,
  ): boolean {
    if (ownerId <= 0) return false;
    if (hintA && map.get(Math.floor(hintA.x), Math.floor(hintA.y))?.territory === ownerId) {
      return true;
    }
    if (hintB && map.get(Math.floor(hintB.x), Math.floor(hintB.y))?.territory === ownerId) {
      return true;
    }
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (map.get(x, y)?.territory === ownerId) return true;
      }
    }
    return false;
  }

  /**
   * Check whether the given tile coordinate is Mountain terrain.
   */
  static isMountainTile(map: GameMap, x: number, y: number): boolean {
    const tile = map.get(Math.floor(x), Math.floor(y));
    return tile !== undefined && tile.terrain === Terrain.Mountain;
  }

  /**
   * Verify that the straight line segment `(x0, y0) -> (x1, y1)` stays outside every
   * building-blocked tile (including exact diagonal corners via symmetric `margin` check).
   */
  static hasBuildingClearLine(
    map: GameMap,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    margin = 0.52,
  ): boolean {
    if (typeof map.isBlockedByBuilding !== 'function') return true;
    const dx = x1 - x0;
    const dy = y1 - y0;
    if (Math.hypot(dx, dy) < 1e-6) return true;
    const minX = Math.floor(Math.min(x0, x1) - margin);
    const maxX = Math.ceil(Math.max(x0, x1) + margin);
    const minY = Math.floor(Math.min(y0, y1) - margin);
    const maxY = Math.ceil(Math.max(y0, y1) + margin);
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        if (!map.isBlockedByBuilding(cx, cy)) continue;
        let tMin = 0;
        let tMax = 1;
        if (Math.abs(dx) < 1e-9) {
          if (x0 < cx - margin || x0 > cx + margin) continue;
        } else {
          const invDx = 1 / dx;
          let tx1 = (cx - margin - x0) * invDx;
          let tx2 = (cx + margin - x0) * invDx;
          if (tx1 > tx2) {
            const tmp = tx1;
            tx1 = tx2;
            tx2 = tmp;
          }
          tMin = Math.max(tMin, tx1);
          tMax = Math.min(tMax, tx2);
          if (tMin > tMax) continue;
        }
        if (Math.abs(dy) < 1e-9) {
          if (y0 < cy - margin || y0 > cy + margin) continue;
        } else {
          const invDy = 1 / dy;
          let ty1 = (cy - margin - y0) * invDy;
          let ty2 = (cy + margin - y0) * invDy;
          if (ty1 > ty2) {
            const tmp = ty1;
            ty1 = ty2;
            ty2 = tmp;
          }
          tMin = Math.max(tMin, ty1);
          tMax = Math.min(tMax, ty2);
          if (tMin > tMax) continue;
        }
        if (tMax > 1e-6 && tMin < 1 - 1e-6) {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * True when `(x, y)` lies inside the Chebyshev `margin` around any building-blocked tile
   * (such as a doorway front/threshold just outside a building footprint).
   */
  static isInsideBuildingMargin(
    map: GameMap,
    x: number,
    y: number,
    margin = 0.52,
  ): boolean {
    if (typeof map.isBlockedByBuilding !== 'function') return false;
    const minX = Math.floor(x - margin);
    const maxX = Math.ceil(x + margin);
    const minY = Math.floor(y - margin);
    const maxY = Math.ceil(y + margin);
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        if (!map.isBlockedByBuilding(cx, cy)) continue;
        if (Math.abs(x - cx) <= margin && Math.abs(y - cy) <= margin) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Remove redundant starting tile `tiles[0]` when the unit is already inside or past it
   * so starting a path never makes a settler snap/turn backwards toward `Math.floor(x, y)`.
   * When `map` is provided, preserves `tiles[0]` if skipping straight to `tiles[1]` would clip a building corner.
   */
  static trimStart(path: Path, unitX: number, unitY: number, map?: GameMap): Path {
    const tiles = path.getTiles();
    if (tiles.length <= 1) return path;
    const t0 = tiles[0];
    const t1 = tiles[1];
    const d0 = Math.hypot(t0.x - unitX, t0.y - unitY);
    const sameFloor = t0.x === Math.floor(unitX) && t0.y === Math.floor(unitY);
    const segLen = Math.hypot(t1.x - t0.x, t1.y - t0.y);
    const d1 = Math.hypot(t1.x - unitX, t1.y - unitY);
    if (d0 < 0.35 || (sameFloor && d1 <= segLen + 0.35)) {
      if (map && !Pathfinder.hasBuildingClearLine(map, unitX, unitY, t1.x, t1.y)) {
        return path;
      }
      return new Path(tiles.slice(1));
    }
    return path;
  }

  /**
   * Find path using A* algorithm with terrain traversal costs.
   * Movement cost is derived from map.speedMultiplier() — difficult
   * terrain (swamp, desert, forest) costs more to traverse.
   */
  static findPath(
    map: GameMap,
    start: PathPoint,
    goal: PathPoint,
    allowMountain = false,
    territoryOwnerId?: number,
  ): Path | undefined {
    return Pathfinder.findPathForUnit(map, start, goal, null, allowMountain, territoryOwnerId);
  }

  /**
   * Find path for a specific unit kind. Units that can traverse mountains
   * (geologists) or callers opting into `allowMountain` will path through mountain terrain.
   * When `territoryOwnerId` is provided and owns land on the map, every traversed tile
   * (including diagonal corner neighbors) must belong to `territoryOwnerId`.
   */
  static findPathForUnit(
    map: GameMap,
    start: PathPoint,
    goal: PathPoint,
    unitKind: UnitKind | null,
    allowMountain = false,
    territoryOwnerId?: number,
  ): Path | undefined {
    // Normalize fractional coordinates to integer tile indices so 2D tile lookups never fail
    start = { x: Math.floor(start.x), y: Math.floor(start.y) };
    goal = { x: Math.floor(goal.x), y: Math.floor(goal.y) };

    const requiredTerritory =
      territoryOwnerId !== undefined &&
      territoryOwnerId > 0 &&
      Pathfinder.hasTerritoryForOwner(map, territoryOwnerId, start, goal)
        ? territoryOwnerId
        : undefined;

    // If goal is blocked by a building (e.g. carrier delivering to building center),
    // snap goal to the nearest passable adjacent tile so units walk to the doorway, not inside.
    let resolvedGoal = goal;
    if (map.isBlockedByBuilding(goal.x, goal.y)) {
      let best: PathPoint | null = null;
      let bestScore = Infinity;
      for (let r = 1; r <= 2 && !best; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
            const nx = goal.x + dx;
            const ny = goal.y + dy;
            if (!Pathfinder.isPassableFor(map, nx, ny, unitKind, allowMountain, requiredTerritory)) continue;
            const d = Math.hypot(nx - start.x, ny - start.y);
            if (d < bestScore) {
              bestScore = d;
              best = { x: nx, y: ny };
            }
          }
        }
      }
      if (!best) return undefined;
      resolvedGoal = best;
    }

    // Check if start/goal are valid (allow leaving a tile if a building was just placed on top of start)
    const startOk =
      Pathfinder.isPassableFor(map, start.x, start.y, unitKind, allowMountain, requiredTerritory) ||
      (map.isBlockedByBuilding(start.x, start.y) &&
        (requiredTerritory === undefined || map.get(start.x, start.y)?.territory === requiredTerritory));
    if (
      !startOk ||
      !Pathfinder.isPassableFor(map, resolvedGoal.x, resolvedGoal.y, unitKind, allowMountain, requiredTerritory)
    ) {
      return undefined;
    }

    if (start.x === resolvedGoal.x && start.y === resolvedGoal.y) {
      return Path.new([start]);
    }
    goal = resolvedGoal;

    const width = map.width;
    const height = map.height;
    const maxNodes = width * height;

    // A* data structures
    const openSet: number[] = [];
    const closedSet: boolean[] = new Array(maxNodes).fill(false);
    const cameFrom = new Map<number, PathPoint>() as CameFromMap;
    const gScore: number[] = new Array(maxNodes).fill(Infinity);
    const fScore: number[] = new Array(maxNodes).fill(Infinity);

    const startIdx = start.y * width + start.x;
    const goalIdx = goal.y * width + goal.x;
    const heuristicScale = map.roadSpeedResolver ? 0.8 : 1.0;

    gScore[startIdx] = 0;
    fScore[startIdx] = Pathfinder.heuristic(start, goal) * heuristicScale;

    openSet.push(startIdx);

    while (openSet.length > 0) {
      // Find node with lowest fScore in openSet
      let currentIdx = openSet[0];
      let lowestF = fScore[currentIdx];
      let lowestPos = 0;

      for (let i = 1; i < openSet.length; i++) {
        if (fScore[openSet[i]] < lowestF) {
          lowestF = fScore[openSet[i]];
          currentIdx = openSet[i];
          lowestPos = i;
        }
      }

      // Remove current from openSet
      openSet.splice(lowestPos, 1);

      if (currentIdx === goalIdx) {
        return Pathfinder.reconstructPath(cameFrom, width, {
          x: goal.x,
          y: goal.y,
        });
      }

      closedSet[currentIdx] = true;

      const currentY = Math.floor(currentIdx / width);
      const currentX = currentIdx % width;

      // Check neighbors (8-directional)
      for (const neighbor of Pathfinder.neighbors(currentX, currentY, width, height)) {
        const neighborIdx = neighbor.y * width + neighbor.x;

        if (closedSet[neighborIdx]) continue;
        if (!Pathfinder.isPassableFor(map, neighbor.x, neighbor.y, unitKind, allowMountain, requiredTerritory)) continue;

        const dx = neighbor.x - currentX;
        const dy = neighbor.y - currentY;
        if (dx !== 0 && dy !== 0) {
          const orth1Passable = Pathfinder.isPassableFor(
            map,
            currentX + dx,
            currentY,
            unitKind,
            allowMountain,
            requiredTerritory,
          );
          const orth2Passable = Pathfinder.isPassableFor(
            map,
            currentX,
            currentY + dy,
            unitKind,
            allowMountain,
            requiredTerritory,
          );
          if (!orth1Passable || !orth2Passable) {
            const leavingBuildingStart =
              currentIdx === startIdx && map.isBlockedByBuilding(currentX, currentY);
            const onlyBuildingBlocked =
              (orth1Passable ||
                (map.isBlockedByBuilding(currentX + dx, currentY) &&
                  (requiredTerritory === undefined ||
                    map.get(currentX + dx, currentY)?.territory === requiredTerritory))) &&
              (orth2Passable ||
                (map.isBlockedByBuilding(currentX, currentY + dy) &&
                  (requiredTerritory === undefined ||
                    map.get(currentX, currentY + dy)?.territory === requiredTerritory)));
            if (!(leavingBuildingStart && onlyBuildingBlocked)) {
              continue;
            }
          }
        }

        // Terrain traversal cost: speedMultiplier gives 0.5-1.0 for difficult terrain.
        // Cost = 1 / (terrainSpeed * roadPreference), gently drawing settlers onto beaten paths.
        const speedMult =
          map.speedMultiplier(neighbor.x, neighbor.y) *
          map.getRoadSpeedMultiplier(neighbor.x, neighbor.y);
        let terrainCost = 1.0 / Math.max(speedMult, 0.1);
        const neighborTile = map.get(neighbor.x, neighbor.y);
        if (allowMountain && neighborTile?.terrain === Terrain.Mountain) {
          terrainCost *= 1.8;
        }
        if (neighborIdx !== goalIdx && map.isNearBuildingEaves(neighbor.x, neighbor.y)) {
          terrainCost *= BUILDING_EAVES_COST_MULTIPLIER;
        }

        // Diagonal moves cost slightly more (sqrt(2) factor)
        const moveCost = (dx !== 0 && dy !== 0) ? Math.SQRT2 : 1.0;

        const tentativeG = gScore[currentIdx] + terrainCost * moveCost;

        const inOpenSet = openSet.includes(neighborIdx);
        if (!inOpenSet || tentativeG < gScore[neighborIdx]) {
          cameFrom.set(neighborIdx, { x: currentX, y: currentY });
          gScore[neighborIdx] = tentativeG;
          fScore[neighborIdx] = gScore[neighborIdx] + Pathfinder.heuristic(neighbor, goal) * heuristicScale;

          if (!inOpenSet) {
            openSet.push(neighborIdx);
          }
        }
      }
    }

    return undefined; // No path found
  }

  /**
   * Check if a tile is passable for a given unit kind.
   * Geologists (or explicit `allowMountain = true`) can traverse mountains; other units cannot.
   */
  static isPassableFor(
    map: GameMap,
    x: number,
    y: number,
    unitKind: UnitKind | null,
    allowMountain = false,
    requiredTerritory?: number,
  ): boolean {
    const tile = map.get(x, y);
    if (!tile) return false;
    if (requiredTerritory !== undefined && requiredTerritory > 0 && tile.territory !== requiredTerritory) {
      return false;
    }
    if (map.isBlockedByBuilding(x, y)) return false;

    // Mountains are impassable for most units, except specialists or explicit mine-access opt-in
    if (tile.terrain === Terrain.Mountain) {
      if (allowMountain) return true;
      if (unitKind === null) return false;
      return MOUNTAIN_TRAVERSABLE_UNITS.has(unitKind);
    }

    // Snow is impassable for standard units
    if (tile.terrain === Terrain.Snow) {
      if (unitKind === null) return false;
      return MOUNTAIN_TRAVERSABLE_UNITS.has(unitKind);
    }

    // Water and DeepWater are impassable for ground units
    return tile.terrain !== Terrain.Water && tile.terrain !== Terrain.DeepWater;
  }

  /**
   * Check if a tile is passable for standard units (backward-compatible).
   */
  static isPassable(map: GameMap, x: number, y: number): boolean {
    return Pathfinder.isPassableFor(map, x, y, null);
  }

  private static heuristic(a: PathPoint, b: PathPoint): number {
    return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
  }

  private static neighbors(x: number, y: number, w: number, h: number): PathPoint[] {
    const result: PathPoint[] = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          result.push({ x: nx, y: ny });
        }
      }
    }
    return result;
  }

  private static reconstructPath(
    cameFrom: CameFromMap,
    width: number,
    current: PathPoint
  ): Path {
    const path: PathPoint[] = [current];
    let currentIdx = current.y * width + current.x;

    while (cameFrom.has(currentIdx)) {
      const prev = cameFrom.get(currentIdx)!;
      path.unshift(prev);
      currentIdx = prev.y * width + prev.x;
    }

    return Path.new(path);
  }
}
