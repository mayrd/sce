import { BuildingType, ResourceType } from '../../economy/types';
import { Economy } from '../Economy';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { Pathfinder } from '../Pathfinder';
import { Terrain, UnitKind, UnitState } from '../types';
import { UnitManager } from '../UnitManager';
import { tickWorkerActivity, type WorkerVisualEvent } from '../WorkerActivity';

function createFlatGrassMap(size = 24): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = map.get(x, y)!;
      tile.terrain = Terrain.Grass;
      tile.elevation = 0;
      tile.territory = 1;
    }
  }
  return map;
}

describe('Building avoidance during live movement, placement, and worker return cycles', () => {
  test('unit dynamically repaths around a building placed directly on its active path', () => {
    const map = createFlatGrassMap(24);
    const um = new UnitManager();
    const unit = um.spawnUnit(UnitKind.Settler, 4, 10);
    unit.ownerId = 1;

    expect(um.moveUnitTo(unit.id, 16, 10, map)).toBe(true);

    // Advance partway, then drop a building directly ahead on (10,10)
    for (let t = 0; t < 10; t++) {
      um.tick(map);
    }
    expect(unit.x).toBeLessThan(9);
    map.syncBuildingBlockers([{ x: 10, y: 10, hp: 100, radius: 0 }]);

    let prevX = unit.x;
    let prevY = unit.y;
    for (let t = 0; t < 180; t++) {
      um.tick(map);
      expect(map.isBlockedByBuilding(Math.round(unit.x), Math.round(unit.y))).toBe(false);
      expect(Pathfinder.hasBuildingClearLine(map, prevX, prevY, unit.x, unit.y, 0.45)).toBe(true);
      prevX = unit.x;
      prevY = unit.y;
      if (Math.hypot(unit.x - 16, unit.y - 10) <= 0.15) break;
    }

    expect(Math.hypot(unit.x - 16, unit.y - 10)).toBeLessThanOrEqual(0.2);
  });

  test('idle settler standing on a newly placed building footprint walks cleanly off it during GameLoop.update', () => {
    const map = createFlatGrassMap(24);
    const loop = new GameLoop(map);
    loop.economy.addResource(ResourceType.Planks, 20, 1);
    loop.economy.addResource(ResourceType.Stone, 20, 1);

    const settler = loop.unitManager.spawnUnit(UnitKind.Settler, 10, 10);
    settler.ownerId = 1;
    settler.state = UnitState.Idle;

    const sawmill = loop.economy.tryPlaceBuilding(BuildingType.Sawmill, 10, 10, loop.map, 1)!;
    expect(sawmill).not.toBeNull();
    sawmill.constructionProgress = 1.0;

    // Advance simulation so blocker sync + eviction + walking complete
    for (let i = 0; i < 60; i++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    expect(loop.map.isBlockedByBuilding(settler.x, settler.y)).toBe(false);
    expect(Math.hypot(settler.x - 10, settler.y - 10)).toBeGreaterThan(0.8);
  });

  test('woodcutter returning from north of hut walks cleanly around to the front without crossing (10,10)', () => {
    const map = createFlatGrassMap(24);
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 20, 1);
    economy.addResource(ResourceType.Stone, 20, 1);

    const hut = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 10, map, 1)!;
    expect(hut).not.toBeNull();
    hut.constructionProgress = 1.0;
    hut.isActive = true;
    map.syncBuildingBlockers([{ x: hut.x, y: hut.y, hp: hut.hp, radius: 0 }]);

    // Place a small mature forest grove directly north of the hut so the woodcutter approaches from behind
    for (let fy = 5; fy <= 7; fy++) {
      for (let fx = 9; fx <= 11; fx++) {
        map.setTerrain(fx, fy, Terrain.Forest);
      }
    }

    const um = new UnitManager();
    const unit = um.spawnUnit(UnitKind.Settler, 10, 12);
    unit.ownerId = 1;
    unit.assignTo(hut.index);
    hut.assignedSettlers.push(unit.id);

    const events: WorkerVisualEvent[] = [];
    let sawTreeFall = false;
    let sawDepositOrInside = false;
    let prevX = unit.x;
    let prevY = unit.y;

    for (let t = 0; t < 480; t++) {
      const prevPhase = unit.workPhase;
      um.tick(map);
      tickWorkerActivity(unit, hut, economy, map, events, t, 'romans');

      // Outside deliberate doorway entry/exit animations, never enter or cut across the hut tile
      const inDoorStep =
        unit.workPhase === 'entering_door' ||
        unit.workPhase === 'exiting_door' ||
        unit.workPhase === 'opening_door_out' ||
        unit.workPhase === 'closing_door_in' ||
        unit.workPhase === 'inside' ||
        prevPhase === 'entering_door' ||
        prevPhase === 'exiting_door';

      if (!inDoorStep && !unit.isInsideBuilding) {
        expect(Math.hypot(unit.x - hut.x, unit.y - hut.y)).toBeGreaterThan(0.5);
        expect(Pathfinder.hasBuildingClearLine(map, prevX, prevY, unit.x, unit.y, 0.45)).toBe(true);
      }

      if (events.some((e) => e.type === 'tree_fall')) {
        sawTreeFall = true;
      }
      if (sawTreeFall && (unit.workPhase === 'depositing' || unit.workPhase === 'inside')) {
        sawDepositOrInside = true;
        break;
      }

      prevX = unit.x;
      prevY = unit.y;
    }

    expect(sawTreeFall).toBe(true);
    expect(sawDepositOrInside).toBe(true);
  });
});
