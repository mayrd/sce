/**
 * TypeScript tests for Pathfinder module (A* algorithm)
 */

import { Map as GameMap } from '../Map';
import { Terrain } from '../types';
import { Pathfinder, Path } from '../Pathfinder';

/** Build a deterministic, fully-grass (passable) map of given size. */
function makeOpenMap(w: number, h: number): GameMap {
  const map = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      map.setTerrain(x, y, Terrain.Grass);
    }
  }
  return map;
}

describe('Path', () => {
  test('len/isEmpty/getTiles reflect tile list', () => {
    const path = Path.new([{ x: 0, y: 0 }, { x: 1, y: 1 }]);
    expect(path.len()).toBe(2);
    expect(path.isEmpty()).toBe(false);
    expect(path.getTiles()).toEqual([{ x: 0, y: 0 }, { x: 1, y: 1 }]);
  });

  test('empty path reports isEmpty true and len 0', () => {
    const path = Path.new([]);
    expect(path.isEmpty()).toBe(true);
    expect(path.len()).toBe(0);
  });

  test('start/goal return first/last tile', () => {
    const path = Path.new([{ x: 0, y: 0 }, { x: 2, y: 3 }, { x: 5, y: 5 }]);
    expect(path.start()).toEqual({ x: 0, y: 0 });
    expect(path.goal()).toEqual({ x: 5, y: 5 });
  });

  test('start/goal on empty path are undefined', () => {
    const path = Path.new([]);
    expect(path.start()).toBeUndefined();
    expect(path.goal()).toBeUndefined();
  });

  test('getTiles returns a defensive copy', () => {
    const tiles = [{ x: 0, y: 0 }];
    const path = Path.new(tiles);
    const gotten = path.getTiles();
    gotten.push({ x: 9, y: 9 });
    expect(path.len()).toBe(1);
  });

  test('withCost ignores cost param and behaves like new', () => {
    const path = Path.withCost([{ x: 1, y: 1 }], 42);
    expect(path.len()).toBe(1);
    expect(path.start()).toEqual({ x: 1, y: 1 });
  });
});

describe('Pathfinder.findPath', () => {
  test('finds a path on a fully open map', () => {
    const map = makeOpenMap(10, 10);
    const path = Pathfinder.findPath(map, { x: 0, y: 0 }, { x: 5, y: 5 });
    expect(path).toBeDefined();
    expect(path!.start()).toEqual({ x: 0, y: 0 });
    expect(path!.goal()).toEqual({ x: 5, y: 5 });
    // Diagonal move is allowed (8-directional), so length should be close to
    // the Chebyshev distance + 1 (start included).
    expect(path!.len()).toBeLessThanOrEqual(6);
  });

  test('returns single-tile path when start === goal', () => {
    const map = makeOpenMap(5, 5);
    const path = Pathfinder.findPath(map, { x: 2, y: 2 }, { x: 2, y: 2 });
    expect(path).toBeDefined();
    expect(path!.len()).toBe(1);
    expect(path!.getTiles()).toEqual([{ x: 2, y: 2 }]);
  });

  test('returns undefined when start tile is impassable', () => {
    const map = makeOpenMap(5, 5);
    map.setTerrain(0, 0, Terrain.Mountain);
    const path = Pathfinder.findPath(map, { x: 0, y: 0 }, { x: 4, y: 4 });
    expect(path).toBeUndefined();
  });

  test('returns undefined when goal tile is impassable', () => {
    const map = makeOpenMap(5, 5);
    map.setTerrain(4, 4, Terrain.Snow);
    const path = Pathfinder.findPath(map, { x: 0, y: 0 }, { x: 4, y: 4 });
    expect(path).toBeUndefined();
  });

  test('routes around a wall of mountains', () => {
    const map = makeOpenMap(7, 7);
    // Build a vertical wall at x=3 from y=0..5, leaving a gap at y=6
    for (let y = 0; y <= 5; y++) {
      map.setTerrain(3, y, Terrain.Mountain);
    }
    const path = Pathfinder.findPath(map, { x: 0, y: 0 }, { x: 6, y: 0 });
    expect(path).toBeDefined();
    // Path must not pass through the wall tiles it can't cross
    for (const tile of path!.getTiles()) {
      if (tile.x === 3) {
        expect(tile.y).toBe(6);
      }
    }
    // Should end at the goal
    expect(path!.goal()).toEqual({ x: 6, y: 0 });
  });

  test('returns undefined when goal is completely unreachable', () => {
    const map = makeOpenMap(6, 6);
    // (5,5) is the bottom-right corner tile; its only in-bounds neighbors
    // are (4,4), (4,5) and (5,4). Blocking all three fully encloses it.
    map.setTerrain(4, 4, Terrain.Mountain);
    map.setTerrain(4, 5, Terrain.Mountain);
    map.setTerrain(5, 4, Terrain.Mountain);
    const path = Pathfinder.findPath(map, { x: 0, y: 0 }, { x: 5, y: 5 });
    expect(path).toBeUndefined();
  });

  test('routes around building footprints instead of walking through buildings', () => {
    const map = makeOpenMap(12, 12);
    // 3x3 Castle footprint centered at (5, 5) blocks tiles [4..6, 4..6]
    map.syncBuildingBlockers([{ x: 5, y: 5, hp: 100, radius: 1 }]);

    const path = Pathfinder.findPath(map, { x: 2, y: 5 }, { x: 8, y: 5 });
    expect(path).toBeDefined();
    for (const tile of path!.getTiles()) {
      expect(map.isBlockedByBuilding(tile.x, tile.y)).toBe(false);
    }
    expect(path!.goal()).toEqual({ x: 8, y: 5 });
  });

  test('snaps path goal to nearest passable adjacent tile when targeting a building center', () => {
    const map = makeOpenMap(12, 12);
    map.syncBuildingBlockers([{ x: 6, y: 6, hp: 100, radius: 0 }]);

    const path = Pathfinder.findPath(map, { x: 2, y: 6 }, { x: 6, y: 6 });
    expect(path).toBeDefined();
    const goal = path!.goal()!;
    expect(map.isBlockedByBuilding(goal.x, goal.y)).toBe(false);
    expect(Math.hypot(goal.x - 6, goal.y - 6)).toBeLessThanOrEqual(1.5);
  });

  test('steers passersby down the center corridor between spaced buildings while preserving doorway access', () => {
    const map = makeOpenMap(14, 14);
    map.syncBuildingBlockers([
      { x: 5, y: 3, hp: 100, radius: 0 },
      { x: 5, y: 7, hp: 100, radius: 0 },
    ]);

    expect(map.isNearBuildingEaves(5, 4)).toBe(true);
    expect(map.isNearBuildingEaves(5, 6)).toBe(true);
    expect(map.isNearBuildingEaves(5, 5)).toBe(false);

    // Passing between (5,3) and (5,7) from (2,5) to (8,5) stays cleanly down lane y=5
    const corridorPath = Pathfinder.findPath(map, { x: 2, y: 5 }, { x: 8, y: 5 });
    expect(corridorPath).toBeDefined();
    for (const tile of corridorPath!.getTiles()) {
      expect(map.isBlockedByBuilding(tile.x, tile.y)).toBe(false);
      expect(map.isNearBuildingEaves(tile.x, tile.y)).toBe(false);
    }

    // Directly visiting a building still reaches its adjacent doorway eaves tile
    const doorPath = Pathfinder.findPath(map, { x: 2, y: 5 }, { x: 5, y: 3 });
    expect(doorPath).toBeDefined();
    const doorGoal = doorPath!.goal()!;
    expect(Math.hypot(doorGoal.x - 5, doorGoal.y - 3)).toBeLessThanOrEqual(1.5);
  });

  test('hasBuildingClearLine rejects all 4 diagonal corner cuts while permitting orthogonal and outer-eaves moves', () => {
    const map = makeOpenMap(16, 16);
    map.syncBuildingBlockers([{ x: 10, y: 10, hp: 100, radius: 0 }]);

    // All 4 diagonal moves that slice a corner of blocked tile (10,10)
    expect(Pathfinder.hasBuildingClearLine(map, 9, 10, 10, 9)).toBe(false);
    expect(Pathfinder.hasBuildingClearLine(map, 10, 9, 11, 10)).toBe(false);
    expect(Pathfinder.hasBuildingClearLine(map, 10, 11, 11, 10)).toBe(false);
    expect(Pathfinder.hasBuildingClearLine(map, 9, 10, 10, 11)).toBe(false);

    // Orthogonal adjacent steps and outer-eaves arcs stay clear
    expect(Pathfinder.hasBuildingClearLine(map, 9, 9, 9, 10)).toBe(true);
    expect(Pathfinder.hasBuildingClearLine(map, 11, 12, 12, 11)).toBe(true);
  });

  test('sweeps cleanly outside full building eaves with zero corner-cutting across cardinal and diagonal passes', () => {
    const map = makeOpenMap(20, 20);
    map.syncBuildingBlockers([{ x: 10, y: 10, hp: 100, radius: 0 }]);

    const routes: Array<[number, number, number, number]> = [
      [6, 10, 14, 10], // horizontal pass
      [6, 14, 14, 6],  // screen West -> East pass
      [6, 6, 14, 14],  // screen North -> South pass
    ];
    for (const [sx, sy, gx, gy] of routes) {
      const path = Pathfinder.findPath(map, { x: sx, y: sy }, { x: gx, y: gy });
      expect(path).toBeDefined();
      const tiles = path!.getTiles();
      expect(path!.goal()).toEqual({ x: gx, y: gy });
      for (let i = 0; i < tiles.length; i++) {
        expect(map.isBlockedByBuilding(tiles[i].x, tiles[i].y)).toBe(false);
        expect(map.isNearBuildingEaves(tiles[i].x, tiles[i].y)).toBe(false);
        if (i > 0) {
          expect(
            Pathfinder.hasBuildingClearLine(map, tiles[i - 1].x, tiles[i - 1].y, tiles[i].x, tiles[i].y),
          ).toBe(true);
        }
      }
    }

    // 3x3 Castle footprint at (10,10) blocks [9..11, 9..11] and eaves [8..12, 8..12]
    map.syncBuildingBlockers([{ x: 10, y: 10, hp: 500, radius: 1 }]);
    const castlePath = Pathfinder.findPath(map, { x: 5, y: 10 }, { x: 15, y: 10 });
    expect(castlePath).toBeDefined();
    const ct = castlePath!.getTiles();
    for (let i = 0; i < ct.length; i++) {
      expect(map.isBlockedByBuilding(ct[i].x, ct[i].y)).toBe(false);
      expect(map.isNearBuildingEaves(ct[i].x, ct[i].y)).toBe(false);
      if (i > 0) {
        expect(
          Pathfinder.hasBuildingClearLine(map, ct[i - 1].x, ct[i - 1].y, ct[i].x, ct[i].y),
        ).toBe(true);
      }
    }
  });

  test('trimStart preserves t0 when skipping to t1 would clip a building corner and trims normally on open grass', () => {
    const map = makeOpenMap(16, 16);
    map.syncBuildingBlockers([{ x: 10, y: 10, hp: 100, radius: 0 }]);

    const cornerPath = Path.new([
      { x: 9, y: 10 },
      { x: 10, y: 9 },
      { x: 11, y: 9 },
    ]);
    // Unit sitting slightly toward (9,10.3) -> line straight to (10,9) clips (10,10)
    const kept = Pathfinder.trimStart(cornerPath, 9.1, 10.1, map);
    expect(kept.getTiles()).toEqual(cornerPath.getTiles());

    // Open grass path trims t0 normally
    const openPath = Path.new([
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 4, y: 2 },
    ]);
    const trimmed = Pathfinder.trimStart(openPath, 2.2, 2.1, map);
    expect(trimmed.getTiles()).toEqual([
      { x: 3, y: 2 },
      { x: 4, y: 2 },
    ]);
  });

  test('blocks diagonal corner-cutting around Mountain, Water, DeepWater, and Snow for ground units while allowing Geologists on Mountain', () => {
    const { UnitKind } = require('../types') as typeof import('../types');

    // Exact Mountain corner geometry: (92,81) -> (91,82) past Mountain (91,81)
    const mtnMap = makeOpenMap(10, 10);
    mtnMap.setTerrain(1, 1, Terrain.Mountain);
    const mtnPath = Pathfinder.findPathForUnit(mtnMap, { x: 2, y: 1 }, { x: 1, y: 2 }, UnitKind.Swordsman);
    expect(mtnPath).toBeDefined();
    const mtnTiles = mtnPath!.getTiles();
    expect(mtnTiles.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < mtnTiles.length; i++) {
      const dx = mtnTiles[i].x - mtnTiles[i - 1].x;
      const dy = mtnTiles[i].y - mtnTiles[i - 1].y;
      if (dx !== 0 && dy !== 0) {
        expect(Pathfinder.isPassableFor(mtnMap, mtnTiles[i - 1].x + dx, mtnTiles[i - 1].y, UnitKind.Swordsman)).toBe(true);
        expect(Pathfinder.isPassableFor(mtnMap, mtnTiles[i - 1].x, mtnTiles[i - 1].y + dy, UnitKind.Swordsman)).toBe(true);
      }
    }

    // Geologist can step diagonally past Mountain because Mountain is passable for Geologists
    const geoPath = Pathfinder.findPathForUnit(mtnMap, { x: 2, y: 1 }, { x: 1, y: 2 }, UnitKind.Geologist);
    expect(geoPath?.getTiles()).toEqual([
      { x: 2, y: 1 },
      { x: 1, y: 2 },
    ]);

    // Check Water, DeepWater, and Snow diagonal pinch points never cut corners and diagonal walls block completely
    for (const terrain of [Terrain.Water, Terrain.DeepWater, Terrain.Snow]) {
      const pinchMap = makeOpenMap(6, 6);
      pinchMap.setTerrain(2, 1, terrain);
      pinchMap.setTerrain(1, 2, terrain);
      for (const kind of [UnitKind.Swordsman, UnitKind.Settler]) {
        const detoured = Pathfinder.findPathForUnit(pinchMap, { x: 1, y: 1 }, { x: 2, y: 2 }, kind);
        expect(detoured).toBeDefined();
        const tiles = detoured!.getTiles();
        expect(tiles.length).toBeGreaterThan(2);
        for (let i = 1; i < tiles.length; i++) {
          const dx = tiles[i].x - tiles[i - 1].x;
          const dy = tiles[i].y - tiles[i - 1].y;
          if (dx !== 0 && dy !== 0) {
            expect(Pathfinder.isPassableFor(pinchMap, tiles[i - 1].x + dx, tiles[i - 1].y, kind)).toBe(true);
            expect(Pathfinder.isPassableFor(pinchMap, tiles[i - 1].x, tiles[i - 1].y + dy, kind)).toBe(true);
          }
        }
      }

      const wallMap = makeOpenMap(6, 6);
      wallMap.setTerrain(0, 3, terrain);
      wallMap.setTerrain(1, 2, terrain);
      wallMap.setTerrain(2, 1, terrain);
      wallMap.setTerrain(3, 0, terrain);
      expect(Pathfinder.findPathForUnit(wallMap, { x: 1, y: 1 }, { x: 2, y: 2 }, UnitKind.Swordsman)).toBeUndefined();
      expect(Pathfinder.findPathForUnit(wallMap, { x: 1, y: 1 }, { x: 2, y: 2 }, UnitKind.Settler)).toBeUndefined();
    }
  });
});
