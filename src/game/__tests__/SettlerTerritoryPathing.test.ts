import { Map as GameMap } from '../Map';
import { Pathfinder } from '../Pathfinder';
import { UnitManager } from '../UnitManager';
import { Economy } from '../Economy';
import { WorkerAI } from '../WorkerAI';
import { Terrain, UnitKind, UnitState } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';
import { resolveBuildingFlagTile, tickWorkerActivity } from '../WorkerActivity';

function createGrassMap(width: number, height: number, defaultTerritory = 0): GameMap {
  const map = new GameMap(width, height, 'demo');
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = map.get(x, y)!;
      t.terrain = Terrain.Grass;
      t.elevation = 0;
      t.territory = defaultTerritory;
      t.resource = null;
    }
  }
  return map;
}

/**
 * Carve a U-shaped territory for player 1:
 *   left arm:  x=2..4,  y=2..9
 *   bottom:    x=2..12, y=7..9
 *   right arm: x=10..12, y=2..9
 *   unoccupied gap between arms: x=5..9, y=2..6 (territory = 0)
 */
function paintUShapedTerritory(map: GameMap, ownerId = 1): void {
  for (let y = 2; y <= 9; y++) {
    for (let x = 2; x <= 4; x++) map.get(x, y)!.territory = ownerId;
    for (let x = 10; x <= 12; x++) map.get(x, y)!.territory = ownerId;
  }
  for (let y = 7; y <= 9; y++) {
    for (let x = 2; x <= 12; x++) map.get(x, y)!.territory = ownerId;
  }
}

describe('Settler own-territory pathfinding', () => {
  test('U-shaped territory forces Settler around unoccupied gap without diagonal corner-cuts', () => {
    const map = createGrassMap(16, 12, 0);
    paintUShapedTerritory(map, 1);

    // Direct diagonal/horizontal shortcut across x=5..9, y=2..6 is unoccupied.
    const path = Pathfinder.findPathForUnit(
      map,
      { x: 4, y: 3 },
      { x: 10, y: 3 },
      UnitKind.Settler,
      false,
      1,
    );
    expect(path).toBeDefined();
    const tiles = path!.getTiles();
    expect(tiles.length).toBeGreaterThan(8);
    for (let i = 0; i < tiles.length; i++) {
      const p = tiles[i];
      expect(map.get(p.x, p.y)?.territory).toBe(1);
      if (i > 0) {
        const prev = tiles[i - 1];
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        if (dx !== 0 && dy !== 0) {
          expect(map.get(prev.x + dx, prev.y)?.territory).toBe(1);
          expect(map.get(prev.x, prev.y + dy)?.territory).toBe(1);
        }
      }
    }

    // Diagonal corner-cut check on a strict checkerboard corner of owned tiles.
    const cornerMap = createGrassMap(6, 6, 0);
    cornerMap.get(2, 2)!.territory = 1;
    cornerMap.get(3, 3)!.territory = 1;
    expect(
      Pathfinder.findPathForUnit(
        cornerMap,
        { x: 2, y: 2 },
        { x: 3, y: 3 },
        UnitKind.Settler,
        false,
        1,
      ),
    ).toBeUndefined();
  });

  test('UnitManager.moveUnitTo rejects Settler entering unoccupied/enemy land while military & specialists pass', () => {
    const map = createGrassMap(20, 12, 0);
    for (let y = 2; y <= 8; y++) {
      for (let x = 2; x <= 6; x++) map.get(x, y)!.territory = 1;
      for (let x = 12; x <= 16; x++) map.get(x, y)!.territory = 2;
    }

    const um = new UnitManager();
    const settler = um.spawnUnit(UnitKind.Settler, 4, 5);
    settler.ownerId = 1;
    expect(um.moveUnitTo(settler.id, 9, 5, map)).toBe(false); // unoccupied
    expect(um.moveUnitTo(settler.id, 14, 5, map)).toBe(false); // enemy
    expect(um.moveUnitTo(settler.id, 6, 5, map)).toBe(true); // own border

    for (const kind of [UnitKind.Swordsman, UnitKind.Bowman, UnitKind.Scout, UnitKind.Geologist]) {
      const u = um.spawnUnit(kind, 4, 5);
      u.ownerId = 1;
      expect(um.moveUnitTo(u.id, 9, 5, map)).toBe(true);
      expect(um.moveUnitTo(u.id, 14, 5, map)).toBe(true);
    }
  });

  test('WorkerAI carrier hauling across U-shaped territory stays on owned tiles every tick', () => {
    const map = createGrassMap(16, 12, 0);
    paintUShapedTerritory(map, 1);

    const economy = new Economy();
    economy.resources[ResourceType.Planks] = 0;
    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 11, 3, map, 1)!;
    expect(castle).not.toBeNull();
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    const um = new UnitManager();
    const carrier = um.spawnUnit(UnitKind.Settler, 3, 3);
    carrier.ownerId = 1;
    economy.logistics.spawnItem(ResourceType.Planks, 3, 3, false, 1);
    economy.logistics.registerDemand(castle.index, ResourceType.Planks, 1, castle.x, castle.y, true);

    const ai = new WorkerAI(economy, um, map);
    let delivered = false;
    for (let t = 0; t < 300; t++) {
      ai.logisticsTick();
      um.tick(map);
      const tile = map.get(Math.floor(carrier.x), Math.floor(carrier.y));
      expect(tile?.territory).toBe(1);
      if ((castle.inputBuffer[ResourceType.Planks] ?? 0) > 0) {
        delivered = true;
        break;
      }
    }
    expect(delivered).toBe(true);
  });

  test('border Woodcutter ignores closer unoccupied tree and border building flag stays in own territory', () => {
    const map = createGrassMap(20, 20, 0);
    // Player 1 owns x=2..10, y=2..10; x=11+ is unoccupied.
    for (let y = 2; y <= 10; y++) {
      for (let x = 2; x <= 10; x++) {
        map.get(x, y)!.territory = 1;
      }
    }

    // Building on the SE territory border (10, 10) must resolve its flag inside territory 1.
    const flag = resolveBuildingFlagTile(map, { kind: BuildingType.Sawmill, x: 10, y: 10, ownerId: 1 });
    expect(map.get(flag.x, flag.y)?.territory).toBe(1);

    // Place a Woodcutter at (9, 6); closer forest strip at x=11..12 is outside territory 1,
    // owned forest strip is at x=4..6.
    const economy = new Economy();
    const hut = economy.tryPlaceBuilding(BuildingType.Woodcutter, 9, 6, map, 1)!;
    hut.constructionProgress = 1.0;
    hut.isActive = true;

    let outsideMatureCount = 0;
    let ownedMatureCount = 0;
    for (let y = 5; y <= 7; y++) {
      for (let x = 11; x <= 12; x++) {
        map.setTerrain(x, y, Terrain.Forest);
        if (map.worldResources.getTreeAt(map, x, y)?.stage === 'mature') outsideMatureCount++;
      }
      for (let x = 4; x <= 6; x++) {
        map.setTerrain(x, y, Terrain.Forest);
        if (map.worldResources.getTreeAt(map, x, y)?.stage === 'mature') ownedMatureCount++;
      }
    }
    expect(outsideMatureCount).toBeGreaterThan(0);
    expect(ownedMatureCount).toBeGreaterThan(0);

    const um = new UnitManager();
    const worker = um.spawnUnit(UnitKind.Settler, 9, 6);
    worker.ownerId = 1;
    worker.assignTo(hut.index);
    hut.assignedSettlers.push(worker.id);
    worker.workPhase = 'inside';
    worker.workTimer = 0;

    for (let t = 0; t < 25; t++) {
      tickWorkerActivity(worker, hut, economy, map, [], t);
      um.tick(map);
      if (worker.workSiteX !== null && worker.workSiteY !== null) break;
    }
    expect(worker.workSiteX).not.toBeNull();
    expect(worker.workSiteY).not.toBeNull();
    expect(worker.workSiteX!).toBeLessThan(11);
    expect(map.get(worker.workSiteX!, worker.workSiteY!)?.territory).toBe(1);
  });

  test('stranded Settler on lost/enemy territory still retreats home via WorkerAI', () => {
    const map = createGrassMap(20, 12, 0);
    for (let y = 2; y <= 8; y++) {
      for (let x = 2; x <= 6; x++) map.get(x, y)!.territory = 1;
      for (let x = 10; x <= 15; x++) map.get(x, y)!.territory = 2;
    }

    const economy = new Economy();
    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 4, 5, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    const um = new UnitManager();
    const stranded = um.spawnUnit(UnitKind.Settler, 12, 5);
    stranded.ownerId = 1;

    const ai = new WorkerAI(economy, um, map);
    for (let i = 0; i < 10; i++) {
      ai.tick();
    }
    expect(stranded.isRetreatingHome).toBe(true);
    expect(stranded.state).toBe(UnitState.Moving);
    expect(stranded.path).not.toBeNull();
  });

  test('synthetic map with zero initialized territory keeps Settler pathfinding open', () => {
    const map = createGrassMap(12, 12, 0);
    const path = Pathfinder.findPathForUnit(
      map,
      { x: 1, y: 1 },
      { x: 10, y: 10 },
      UnitKind.Settler,
      false,
      1,
    );
    expect(path).toBeDefined();
    expect(path!.len()).toBeGreaterThan(1);
  });
});
