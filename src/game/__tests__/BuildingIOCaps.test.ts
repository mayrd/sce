import { BuildingType, ResourceType, productionInterval } from '../../economy/types';
import { evaluateBuildingStatus } from '../BuildCapabilities';
import { Economy, MINE_FOODS, getMineFavoriteFood } from '../Economy';
import { Map as GameMap } from '../Map';
import { UnitManager } from '../UnitManager';
import { WorkerAI } from '../WorkerAI';
import {
  computeBuildingProductionInfo,
  resolveDoorwayDropTile,
  tickWorkerActivity,
} from '../WorkerActivity';
import { Terrain, UnitKind, UnitState } from '../types';

function makeMountainMap(w = 24, h = 24): GameMap {
  const map = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tile = map.get(x, y);
      if (!tile) continue;
      tile.terrain = x >= 8 && x <= 16 && y >= 8 && y <= 16 ? Terrain.Mountain : Terrain.Grass;
      tile.elevation = tile.terrain === Terrain.Mountain ? 1 : 0;
      tile.territory = 1;
    }
  }
  return map;
}

function makeGrassMap(w = 24, h = 24): GameMap {
  const map = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tile = map.get(x, y);
      if (!tile) continue;
      tile.terrain = Terrain.Grass;
      tile.elevation = 0;
      tile.territory = 1;
    }
  }
  return map;
}

describe('Strict Building Input & Output Caps', () => {
  test('GoldMine with full global storage NEVER exceeds 8/8 outputs (reproduces 19/8 bug)', () => {
    const map = makeMountainMap();
    const economy = new Economy();
    const um = new UnitManager();

    // Fill Gold Ore storage to BASE_STORAGE so Economy.tick() keeps addResource(GoldOre) returning 0
    economy.storageCapacity = Economy.BASE_STORAGE;
    economy.resources[ResourceType.GoldOre] = Economy.BASE_STORAGE;
    expect(economy.addResource(ResourceType.GoldOre, 1, 1)).toBe(0);

    const mine = economy.tryPlaceBuilding(BuildingType.GoldMine, 12, 12, map, 1)!;
    mine.constructionProgress = 1.0;
    mine.isActive = true;
    mine.inputBuffer[ResourceType.Fish] = 2; // GoldMine favorite food (+3 Gold Ore/cycle)

    const drop = resolveDoorwayDropTile(map, mine.x, mine.y, true);
    const miner = um.spawnUnit(UnitKind.Settler, drop.x, drop.y);
    miner.ownerId = 1;
    miner.assignedBuilding = mine.index;
    mine.assignedSettlers.push(miner.id);

    const events: Array<any> = [];
    for (let t = 0; t < 350; t++) {
      // Keep mine fed so it tries to keep producing every cycle
      if (mine.inputBuffer[ResourceType.Fish] < 1) {
        mine.inputBuffer[ResourceType.Fish] = 2;
      }
      tickWorkerActivity(miner, mine, economy, map, events, t, 'romans');
      economy.tick(1.0);

      const total = economy.getBuildingOutputTotal(mine, drop.x, drop.y);
      expect(total).toBeLessThanOrEqual(Economy.BUILDING_OUTPUT_LIMIT);
      const status = evaluateBuildingStatus(mine, total, Economy.BUILDING_OUTPUT_LIMIT, 5);
      const info = computeBuildingProductionInfo(mine, economy, map, um.units, status, 0.4);
      expect(info!.outputTotalStored).toBeLessThanOrEqual(Economy.BUILDING_OUTPUT_LIMIT);
    }

    // Reached exact cap (8/8) and stopped rather than overflowing to 19/8
    expect(economy.getBuildingOutputTotal(mine, drop.x, drop.y)).toBe(Economy.BUILDING_OUTPUT_LIMIT);
    expect(mine.outputBuffer[ResourceType.GoldOre]).toBe(Economy.BUILDING_OUTPUT_LIMIT);

    // Once global storage frees up, buffered Gold Ore flushes cleanly without exceeding 8/8
    economy.storageCapacity = 200;
    economy.flushBuildingOutputBuffer(mine, drop.x, drop.y);
    expect(mine.outputBuffer[ResourceType.GoldOre]).toBe(0);
    expect(economy.getBuildingOutputTotal(mine, drop.x, drop.y)).toBe(Economy.BUILDING_OUTPUT_LIMIT);
  });

  test('favorite-food GoldMine (+3 Gold Ore/cycle) starting at 6/8 clamps cleanly at 8/8', () => {
    const map = makeMountainMap();
    const economy = new Economy();
    const um = new UnitManager();
    economy.storageCapacity = 200;

    const mine = economy.tryPlaceBuilding(BuildingType.GoldMine, 12, 12, map, 1)!;
    mine.constructionProgress = 1.0;
    mine.isActive = true;
    mine.inputBuffer[ResourceType.Fish] = 2; // GoldMine favorite food

    const drop = resolveDoorwayDropTile(map, mine.x, mine.y, true);
    for (let i = 0; i < 6; i++) {
      economy.logistics.spawnItem(ResourceType.GoldOre, drop.x, drop.y);
    }

    const miner = um.spawnUnit(UnitKind.Settler, drop.x, drop.y);
    miner.ownerId = 1;
    miner.assignedBuilding = mine.index;
    mine.assignedSettlers.push(miner.id);
    // Simulate miner returning from an already-completed cycle with +3 Gold Ore pending
    miner.workPhase = 'depositing';
    miner.workTimer = 0;
    miner.pendingWorkshopOutputs = [{ resource: ResourceType.GoldOre, amount: 3 }];

    tickWorkerActivity(miner, mine, economy, map, [], 1, 'romans');
    expect(economy.getBuildingOutputTotal(mine, drop.x, drop.y)).toBe(Economy.BUILDING_OUTPUT_LIMIT);
    expect(mine.outputBuffer[ResourceType.GoldOre]).toBe(0);
  });

  test('workshop inputBuffer never exceeds 8/8 on concurrent carrier delivery or worker pause refund', () => {
    const map = makeGrassMap();
    const economy = new Economy();
    const um = new UnitManager();
    const ai = new WorkerAI(economy, um, map);

    const butcher = economy.tryPlaceBuilding(BuildingType.Butcher, 10, 10, map, 1)!;
    butcher.constructionProgress = 1.0;
    butcher.isActive = true;
    butcher.inputBuffer[ResourceType.Livestock] = Economy.BUILDING_INPUT_LIMIT;

    // Two carriers arriving simultaneously with Livestock while Butcher is already 8/8
    for (let i = 0; i < 2; i++) {
      const c = um.spawnUnit(UnitKind.Settler, butcher.x, butcher.y + 1);
      c.ownerId = 1;
      c.carrying = { resource: ResourceType.Livestock, amount: 1 };
      c.logisticsTargetBuildingIndex = butcher.index;
      c.state = UnitState.Idle;
    }

    ai.logisticsTick();
    expect(butcher.inputBuffer[ResourceType.Livestock]).toBe(Economy.BUILDING_INPUT_LIMIT);
    // Both overflow Livestock must be dropped safely unreserved on the ground (zero loss)
    expect(economy.logistics.getItems().filter((i) => i.type === ResourceType.Livestock)).toHaveLength(2);

    // Worker pause refund while inputBuffer is already 8/8 must NOT push it to 9/8
    const worker = um.spawnUnit(UnitKind.Settler, butcher.x, butcher.y + 1);
    worker.ownerId = 1;
    worker.assignedBuilding = butcher.index;
    worker.workPhase = 'working';
    worker.pendingWorkshopInputs = [{ resource: ResourceType.Livestock, amount: 1 }];
    butcher.assignedSettlers.push(worker.id);
    butcher.isActive = false; // pause

    tickWorkerActivity(worker, butcher, economy, map, [], 1, 'romans');
    expect(butcher.inputBuffer[ResourceType.Livestock]).toBe(Economy.BUILDING_INPUT_LIMIT);
    expect(economy.logistics.getItems().filter((i) => i.type === ResourceType.Livestock)).toHaveLength(3);
  });

  test('Sawmill accepts up to 8 Wood in inputBuffer, demands up to 8, clamps overflow, and reports capacity 8 in UI', () => {
    const map = makeGrassMap();
    const economy = new Economy();
    const um = new UnitManager();
    const ai = new WorkerAI(economy, um, map);

    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 10, 10, map, 1)!;
    // Under construction: input caps remain build costs (4 Planks, 2 Stone, 0 Wood)
    expect(economy.getBuildingInputCap(sawmill, ResourceType.Planks)).toBe(4);
    expect(economy.getBuildingInputCap(sawmill, ResourceType.Stone)).toBe(2);
    expect(economy.getBuildingInputCap(sawmill, ResourceType.Wood)).toBe(0);

    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;
    expect(economy.getBuildingInputCap(sawmill, ResourceType.Wood)).toBe(Economy.SAWMILL_WOOD_INPUT_CAP);
    expect(Economy.SAWMILL_WOOD_INPUT_CAP).toBe(8);
    expect(economy.getBuildingInputCap(sawmill, ResourceType.Planks)).toBe(0);

    // Empty Sawmill registers Wood demand for full 8 logs
    economy.tick(1.0);
    const emptyDemand = economy.logistics.getDemands().find(
      (d) => d.buildingIndex === sawmill.index && d.type === ResourceType.Wood,
    );
    expect(emptyDemand?.amount).toBe(8);

    // Partially stocked (3/8) registers demand for remaining 5 logs
    sawmill.inputBuffer[ResourceType.Wood] = 3;
    economy.tick(1.0);
    const partialDemand = economy.logistics.getDemands().find(
      (d) => d.buildingIndex === sawmill.index && d.type === ResourceType.Wood,
    );
    expect(partialDemand?.amount).toBe(5);

    // UI telemetry reflects 3/8 (matches simulation cap 1:1)
    const info = computeBuildingProductionInfo(sawmill, economy, map, [], 'working', 0.4)!;
    expect(info.inputs).toHaveLength(1);
    expect(info.inputs[0]).toMatchObject({ resource: ResourceType.Wood, stored: 3, capacity: 8 });

    // Spawn 7 more Wood logs and 7 idle carriers: stored + enRoute must never exceed 8
    for (let i = 0; i < 7; i++) {
      economy.logistics.spawnItem(ResourceType.Wood, 8 + (i % 4), 12);
      const c = um.spawnUnit(UnitKind.Settler, 8 + (i % 4), 13);
      c.ownerId = 1;
      c.state = UnitState.Idle;
    }

    for (let t = 0; t < 80; t++) {
      economy.tick(1.0);
      um.tick(map);
      ai.logisticsTick();
      const stored = sawmill.inputBuffer[ResourceType.Wood] ?? 0;
      expect(stored).toBeLessThanOrEqual(8);
      const enRoute = um.units.filter((u) => {
        if (u.logisticsTargetBuildingIndex !== sawmill.index) return false;
        if (u.carrying) return u.carrying.resource === ResourceType.Wood;
        if (u.logisticsTargetItemId !== null) {
          const it = economy.logistics.getItems().find((item) => item.id === u.logisticsTargetItemId);
          return it?.type === ResourceType.Wood;
        }
        return false;
      }).length;
      expect(stored + enRoute).toBeLessThanOrEqual(8);
    }
    expect(sawmill.inputBuffer[ResourceType.Wood]).toBe(8);
    expect(
      economy.logistics.getDemands().some(
        (d) => d.buildingIndex === sawmill.index && d.type === ResourceType.Wood,
      ),
    ).toBe(false);

    // Clear remaining unreserved ground Wood so overflow checks are exact
    for (const it of [...economy.logistics.getItems()]) economy.logistics.removeItem(it.id);

    // Concurrent carrier delivery while Sawmill is already 8/8 must drop overflow safely on the ground
    for (let i = 0; i < 2; i++) {
      const c = um.spawnUnit(UnitKind.Settler, sawmill.x, sawmill.y + 1);
      c.ownerId = 1;
      c.carrying = { resource: ResourceType.Wood, amount: 1 };
      c.logisticsTargetBuildingIndex = sawmill.index;
      c.state = UnitState.Idle;
    }
    ai.logisticsTick();
    expect(sawmill.inputBuffer[ResourceType.Wood]).toBe(8);
    expect(economy.logistics.getItems().filter((i) => i.type === ResourceType.Wood)).toHaveLength(2);

    // Worker pause refund while inputBuffer is already 8/8 must NOT push it to 9/8
    const worker = um.spawnUnit(UnitKind.Settler, sawmill.x, sawmill.y + 1);
    worker.ownerId = 1;
    worker.assignedBuilding = sawmill.index;
    worker.workPhase = 'working';
    worker.pendingWorkshopInputs = [{ resource: ResourceType.Wood, amount: 1 }];
    sawmill.assignedSettlers.push(worker.id);
    sawmill.isActive = false;

    tickWorkerActivity(worker, sawmill, economy, map, [], 1, 'romans');
    expect(sawmill.inputBuffer[ResourceType.Wood]).toBe(8);
    expect(economy.logistics.getItems().filter((i) => i.type === ResourceType.Wood)).toHaveLength(3);
  });

  test('all 5 mine types accept and demand Bread/Fish/Meat up to 8 total combined food, prioritizing favorite', () => {
    const allMineTypes: BuildingType[] = [
      BuildingType.CoalMine,
      BuildingType.IronOreMine,
      BuildingType.GoldMine,
      BuildingType.SulfurMine,
      BuildingType.Mine,
    ];

    for (const kind of allMineTypes) {
      const map = makeMountainMap();
      const economy = new Economy();
      const um = new UnitManager();
      const ai = new WorkerAI(economy, um, map);

      const mine = economy.tryPlaceBuilding(kind, 12, 12, map, 1)!;
      mine.constructionProgress = 1.0;
      mine.isActive = true;

      const fav = getMineFavoriteFood(kind);
      economy.resources[ResourceType.Bread] = 10;
      economy.resources[ResourceType.Fish] = 10;
      economy.resources[ResourceType.Meat] = 10;

      // Verify Economy.tick registers demands for all 3 foods with favorite strictly higher priority
      economy.tick(1.0);
      const demands = economy.logistics.getDemands().filter((d) => d.buildingIndex === mine.index);
      expect(demands).toHaveLength(MINE_FOODS.length);
      const favDemand = demands.find((d) => d.type === fav)!;
      expect(favDemand).toBeDefined();
      expect(favDemand.amount).toBe(Economy.BUILDING_INPUT_LIMIT);
      for (const food of MINE_FOODS) {
        const d = demands.find((x) => x.type === food)!;
        expect(d).toBeDefined();
        expect(d.amount).toBe(Economy.BUILDING_INPUT_LIMIT);
        if (food !== fav) {
          expect(d.priority ?? 0).toBeLessThan(favDemand.priority ?? 0);
        }
      }

      // Place 10 crates of every food near the mine (more than the shared 8-food total cap)
      for (const food of MINE_FOODS) {
        for (let k = 0; k < 10; k++) {
          economy.logistics.spawnItem(food, 11 + (k % 3), 13);
        }
      }

      // Spawn 30 idle carriers — total stored + inFlight across ALL mine foods must obey <= 8
      for (let i = 0; i < 30; i++) {
        const c = um.spawnUnit(UnitKind.Settler, 11 + (i % 3), 14);
        c.ownerId = 1;
        c.state = UnitState.Idle;
      }

      for (let t = 0; t < 40; t++) {
        economy.tick(1.0);
        ai.logisticsTick();
        let totalStored = 0;
        let totalEnRoute = 0;
        for (const food of MINE_FOODS) {
          totalStored += mine.inputBuffer[food] ?? 0;
          totalEnRoute += um.units.filter((u) => {
            if (u.logisticsTargetBuildingIndex !== mine.index) return false;
            if (u.carrying) return u.carrying.resource === food;
            if (u.logisticsTargetItemId !== null) {
              const it = economy.logistics.getItems().find((item) => item.id === u.logisticsTargetItemId);
              return it?.type === food;
            }
            return false;
          }).length;
        }
        expect(totalStored).toBeLessThanOrEqual(Economy.BUILDING_INPUT_LIMIT);
        expect(totalStored + totalEnRoute).toBeLessThanOrEqual(Economy.BUILDING_INPUT_LIMIT);
      }

      // Explicit regression: 4 Bread + 4 Fish leaves 0 room for Bread, Fish, or Meat
      mine.inputBuffer[ResourceType.Bread] = 4;
      mine.inputBuffer[ResourceType.Fish] = 4;
      mine.inputBuffer[ResourceType.Meat] = 0;
      for (const food of MINE_FOODS) {
        expect(economy.getRemainingInputRoom(mine, food)).toBe(0);
      }
    }
  });

  test('all 5 mine types always display all 3 foods in production info (favorite first) and produce with any food', () => {
    const allMineTypes: BuildingType[] = [
      BuildingType.CoalMine,
      BuildingType.IronOreMine,
      BuildingType.GoldMine,
      BuildingType.SulfurMine,
      BuildingType.Mine,
    ];

    for (const kind of allMineTypes) {
      const map = makeMountainMap();
      const economy = new Economy();
      economy.storageCapacity = 200;

      const mine = economy.tryPlaceBuilding(kind, 12, 12, map, 1)!;
      mine.constructionProgress = 1.0;
      mine.isActive = true;
      mine.assignedSettlers = [1];

      const fav = getMineFavoriteFood(kind);
      const outRes = economy.getBuildingOutputs(kind)[0];
      const interval = productionInterval(kind);

      // Even with 0/8 stored, ALL 3 mine foods must be listed, favorite first
      const emptyInfo = computeBuildingProductionInfo(mine, economy, map, [], 'no_inputs', 0.4)!;
      expect(emptyInfo.inputs).toHaveLength(MINE_FOODS.length);
      expect(emptyInfo.inputs[0].resource).toBe(fav);
      expect(emptyInfo.inputs[0].isFavorite).toBe(true);
      for (const slot of emptyInfo.inputs) {
        expect(slot.stored).toBe(0);
        expect(slot.capacity).toBe(Economy.BUILDING_INPUT_LIMIT);
        expect(slot.requiredPerCycle).toBe(1);
        if (slot.resource !== fav) {
          expect(slot.isFavorite).toBe(false);
        }
      }
      const listed = emptyInfo.inputs.map((s) => s.resource).sort((a, b) => a - b);
      expect(listed).toEqual([...MINE_FOODS].sort((a, b) => a - b));

      // Verify each food triggers production; favorite yields +1 bonus ore
      for (const food of MINE_FOODS) {
        const foodEco = new Economy();
        foodEco.storageCapacity = 200;
        const foodMine = foodEco.tryPlaceBuilding(kind, 12, 12, makeMountainMap(), 1)!;
        foodMine.constructionProgress = 1.0;
        foodMine.isActive = true;
        foodMine.assignedSettlers = [1];
        foodMine.inputBuffer[food] = 1;
        foodEco.resources[outRes.resource] = 0;

        for (let t = 0; t < interval; t++) {
          foodEco.tick(1.0);
        }
        const expectedYield = outRes.amount + (food === fav ? 1 : 0);
        expect(foodEco.getResource(outRes.resource)).toBe(expectedYield);
        expect(foodMine.inputBuffer[food]).toBe(0);
      }
    }
  });

  test('StorageYard caps each resource independently at STORAGE_PER_YARD (20)', () => {
    const map = makeGrassMap();
    const economy = new Economy();
    const um = new UnitManager();
    const ai = new WorkerAI(economy, um, map);

    const yard = economy.tryPlaceBuilding(BuildingType.StorageYard, 10, 10, map, 1)!;
    yard.constructionProgress = 1.0;
    yard.isActive = true;
    yard.inputBuffer[ResourceType.Stone] = Economy.STORAGE_PER_YARD - 1;

    // Spawn 3 carriers arriving at the yard with Stone while only 1 Stone slot remains
    for (let i = 0; i < 3; i++) {
      const c = um.spawnUnit(UnitKind.Settler, yard.x, yard.y + 1);
      c.ownerId = 1;
      c.carrying = { resource: ResourceType.Stone, amount: 1 };
      c.logisticsTargetBuildingIndex = yard.index;
    }

    ai.logisticsTick();
    expect(yard.inputBuffer[ResourceType.Stone]).toBe(Economy.STORAGE_PER_YARD);
    expect(economy.logistics.getItems().filter((i) => i.type === ResourceType.Stone)).toHaveLength(2);

    // Full Stone slot suppresses Stone demand, while Wood STILL has full 20-unit room
    economy.logistics.clearDemands();
    economy.registerStorageYardDemands();
    const yardDemands = economy.logistics.getDemands().filter((d) => d.buildingIndex === yard.index);
    expect(yardDemands.some((d) => d.type === ResourceType.Stone)).toBe(false);
    expect(yardDemands.some((d) => d.type === ResourceType.Wood)).toBe(true);
    expect(economy.getRemainingInputRoom(yard, ResourceType.Wood)).toBe(Economy.STORAGE_PER_YARD);

    // Castle caps each resource independently at 100
    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 4, 10, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;
    castle.inputBuffer[ResourceType.Wood] = Economy.CASTLE_STORAGE_CAPACITY;
    expect(economy.getRemainingInputRoom(castle, ResourceType.Wood)).toBe(0);
    expect(economy.getRemainingInputRoom(castle, ResourceType.Stone)).toBe(Economy.CASTLE_STORAGE_CAPACITY);
  });

  test('construction site never exceeds required build material cost', () => {
    const map = makeGrassMap();
    const economy = new Economy();
    const um = new UnitManager();
    const ai = new WorkerAI(economy, um, map);

    // Woodcutter costs 2 Planks + 1 Stone
    const site = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 10, map, 1)!;
    expect(site.constructionProgress).toBe(0);
    site.inputBuffer[ResourceType.Stone] = 1; // already fulfilled

    const extra = um.spawnUnit(UnitKind.Settler, site.x, site.y + 1);
    extra.ownerId = 1;
    extra.carrying = { resource: ResourceType.Stone, amount: 1 };
    extra.logisticsTargetBuildingIndex = site.index;

    ai.logisticsTick();
    expect(site.inputBuffer[ResourceType.Stone]).toBe(1);
    expect(economy.logistics.getItems().filter((i) => i.type === ResourceType.Stone)).toHaveLength(1);
  });

  test('all production buildings use BUILDING_INPUT_LIMIT (8) while warehouses, sites, and towers keep dedicated caps', () => {
    const productionChecks: Array<[BuildingType, ResourceType]> = [
      [BuildingType.Sawmill, ResourceType.Wood],
      [BuildingType.Mill, ResourceType.Grain],
      [BuildingType.Bakery, ResourceType.Flour],
      [BuildingType.Bakery, ResourceType.Water],
      [BuildingType.Butcher, ResourceType.Livestock],
      [BuildingType.IronSmelter, ResourceType.IronOre],
      [BuildingType.IronSmelter, ResourceType.Coal],
      [BuildingType.Toolsmith, ResourceType.IronIngots],
      [BuildingType.Toolsmith, ResourceType.Coal],
      [BuildingType.Weaponsmith, ResourceType.IronIngots],
      [BuildingType.Weaponsmith, ResourceType.Coal],
      [BuildingType.Winery, ResourceType.Grapes],
      [BuildingType.SmallTemple, ResourceType.Wine],
      [BuildingType.SmallTemple, ResourceType.Livestock],
      [BuildingType.SmallTemple, ResourceType.Gold],
      [BuildingType.LargeTemple, ResourceType.Offering],
      [BuildingType.CoalMine, ResourceType.Bread],
    ];

    expect(Economy.BUILDING_INPUT_LIMIT).toBe(8);
    expect(Economy.SAWMILL_WOOD_INPUT_CAP).toBe(8);

    for (const [kind, resource] of productionChecks) {
      const m = kind === BuildingType.CoalMine ? makeMountainMap() : makeGrassMap();
      const eco = new Economy();
      eco.nationResolver = () => 'romans';
      eco.addResource(ResourceType.Planks, 50, 1);
      eco.addResource(ResourceType.Stone, 50, 1);
      const b = eco.tryPlaceBuilding(kind, 12, 12, m, 1)!;
      expect(b).not.toBeNull();
      b.constructionProgress = 1.0;
      b.isActive = true;
      expect(eco.getBuildingInputCap(b, resource)).toBe(8);
    }

    // Dedicated caps remain untouched
    const map = makeGrassMap();
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 100, 1);
    economy.addResource(ResourceType.Stone, 100, 1);

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 4, 10, map, 1)!;
    castle.constructionProgress = 1.0;
    expect(economy.getBuildingInputCap(castle, ResourceType.Wood)).toBe(Economy.CASTLE_STORAGE_CAPACITY);

    const yard = economy.tryPlaceBuilding(BuildingType.StorageYard, 10, 10, map, 1)!;
    yard.constructionProgress = 1.0;
    expect(economy.getBuildingInputCap(yard, ResourceType.Wood)).toBe(Economy.STORAGE_PER_YARD);

    const tower = economy.tryPlaceBuilding(BuildingType.GuardTower, 16, 10, map, 1)!;
    tower.constructionProgress = 1.0;
    expect(economy.getBuildingInputCap(tower, ResourceType.Wine)).toBe(3);

    const site = economy.tryPlaceBuilding(BuildingType.Bakery, 12, 16, map, 1)!;
    expect(site.constructionProgress).toBe(0);
    expect(economy.getBuildingInputCap(site, ResourceType.Planks)).toBe(
      economy.getBuildingCost(BuildingType.Bakery).find((c) => c.resource === ResourceType.Planks)!.amount,
    );
  });
});
