/**
 * Pure simulation tests for hostile territory building & ware takeover,
 * worker evacuation to homeland Castle, architecture preservation,
 * Castle-connectivity gating, and save/load persistence.
 */

import { BuildingType, RESOURCE_COUNT, ResourceType, maxHp, maxSettlers } from '../../economy/types';
import { DiplomacyManager } from '../Diplomacy';
import { BuildingData, Economy, getBuildingVisualNation } from '../Economy';
import { EnemyAI } from '../EnemyAI';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { computeCastleConnectedBuildings, syncTerritoryTakeover } from '../TerritoryTakeover';
import { Terrain, UnitKind, UnitState } from '../types';
import { UnitManager } from '../UnitManager';

function makeFlatMap(w: number, h: number): GameMap {
  const map = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      map.setTerrain(x, y, Terrain.Grass);
    }
  }
  return map;
}

function paintTerritory(map: GameMap, x0: number, y0: number, x1: number, y1: number, ownerId: number): void {
  for (let y = Math.max(0, y0); y <= Math.min(map.height - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(map.width - 1, x1); x++) {
      const tile = map.get(x, y);
      if (tile) tile.territory = ownerId;
    }
  }
}

function addBuilding(
  economy: Economy,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId: number,
  constructionProgress = 1.0,
): BuildingData {
  const b: BuildingData = {
    index: economy.nextBuildingIndex++,
    kind,
    x,
    y,
    hp: maxHp(kind),
    maxHp: maxHp(kind),
    constructionProgress,
    isActive: constructionProgress >= 1.0,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: new Array(RESOURCE_COUNT).fill(0),
    outputBuffer: new Array(RESOURCE_COUNT).fill(0),
    assignedSettlers: [],
    maxSettlers: maxSettlers(kind),
    destructionTimer: null,
    destructionProgress: null,
    ownerId,
    garrisonUnitIds: [],
  };
  economy.buildings.push(b);
  return b;
}

function placeCompleteBuilding(
  economy: Economy,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId: number,
): BuildingData {
  return addBuilding(economy, kind, x, y, ownerId, 1.0);
}

describe('TerritoryTakeover — hostile building, worker & ware takeover', () => {
  test('takes over non-military buildings, preserves visualNation, leaves military buildings & allies untouched', () => {
    const map = makeFlatMap(50, 30);
    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    loop.seatNations[1] = 'romans';
    loop.seatNations[2] = 'vikings';

    // Castles on opposite sides
    placeCompleteBuilding(loop.economy, BuildingType.Castle, 6, 15, 1);
    placeCompleteBuilding(loop.economy, BuildingType.Castle, 42, 15, 2);

    // P1 settlement structures in contested strip (x=18..28)
    const woodcutter = placeCompleteBuilding(loop.economy, BuildingType.Woodcutter, 20, 14, 1);
    const sawmill = placeCompleteBuilding(loop.economy, BuildingType.Sawmill, 24, 14, 1);
    const storageYard = placeCompleteBuilding(loop.economy, BuildingType.StorageYard, 22, 18, 1);
    const residence = placeCompleteBuilding(loop.economy, BuildingType.SmallResidence, 26, 18, 1);
    const siteBuilding = addBuilding(loop.economy, BuildingType.Farm, 20, 19, 1, 0.2);
    loop.constructionManager.registerSite(siteBuilding.index, BuildingType.Farm, 20, 19, 1, map);
    const guardTower = placeCompleteBuilding(loop.economy, BuildingType.GuardTower, 24, 19, 1);

    // Put wares in completed buffers & explicit stockpiles (avoid Economy lazy defaults)
    sawmill.inputBuffer[ResourceType.Wood] = 3;
    storageYard.inputBuffer[ResourceType.Planks] = 4;
    loop.economy.getStockpile(1).fill(0);
    loop.economy.getStockpile(2).fill(0);
    loop.economy.resources[ResourceType.Wood] = 10;
    loop.economy.resources[ResourceType.Planks] = 10;

    // P2 conquers the contested strip
    paintTerritory(map, 0, 0, 15, 29, 1);
    paintTerritory(map, 16, 0, 49, 29, 2);

    // First verify allied teammates NEVER steal buildings
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 1);
    const allyRes = loop.syncTerritoryOwnership();
    expect(allyRes.takenOverBuildings).toHaveLength(0);
    expect(woodcutter.ownerId).toBe(1);

    // Now break alliance -> hostile takeover triggers
    loop.diplomacy.setTeam(2, 2);
    loop.diplomacy.stance = 'war';
    const res = loop.syncTerritoryOwnership();

    expect(res.takenOverBuildings.map((e) => e.buildingIndex).sort()).toEqual(
      [woodcutter.index, sawmill.index, storageYard.index, residence.index, siteBuilding.index].sort(),
    );

    for (const b of [woodcutter, sawmill, storageYard, residence, siteBuilding]) {
      expect(b.ownerId).toBe(2);
      expect(b.visualNation).toBe('romans');
      expect(getBuildingVisualNation(b, loop.seatNations)).toBe('romans');
    }

    // Construction site flips owner too
    expect(loop.constructionManager.sites.get(siteBuilding.index)?.ownerId).toBe(2);

    // Military buildings are never passively stolen
    expect(guardTower.ownerId).toBe(1);

    // Stockpile counts transferred from P1 to P2, buffers kept intact for P2
    expect(sawmill.inputBuffer[ResourceType.Wood]).toBe(3);
    expect(storageYard.inputBuffer[ResourceType.Planks]).toBe(4);
    expect(loop.economy.getResource(ResourceType.Wood, 1)).toBe(7);
    expect(loop.economy.getResource(ResourceType.Wood, 2)).toBe(3);
    expect(loop.economy.getResource(ResourceType.Planks, 1)).toBe(6);
    expect(loop.economy.getResource(ResourceType.Planks, 2)).toBe(4);

    // Repeated sync does NOT double-transfer wares
    const res2 = loop.syncTerritoryOwnership();
    expect(res2.takenOverBuildings).toHaveLength(0);
    expect(res2.transferredWareCount).toBe(0);
    expect(loop.economy.getResource(ResourceType.Wood, 2)).toBe(3);
    expect(loop.economy.getResource(ResourceType.Planks, 2)).toBe(4);
  });

  test('evicts workers out the doorway, refunds pending inputs, drops carried wares, and marches home to homeland Castle', () => {
    const map = makeFlatMap(44, 24);
    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    loop.seatNations[1] = 'romans';
    loop.seatNations[2] = 'incas';

    const p1Castle = placeCompleteBuilding(loop.economy, BuildingType.Castle, 6, 12, 1);
    placeCompleteBuilding(loop.economy, BuildingType.Castle, 36, 12, 2);
    const sawmill = placeCompleteBuilding(loop.economy, BuildingType.Sawmill, 24, 12, 1);

    loop.economy.getStockpile(1).fill(0);
    loop.economy.getStockpile(2).fill(0);
    loop.economy.addResource(ResourceType.Wood, 5, 1);
    // Worker is inside the sawmill mid-cycle with 1 Wood consumed into pendingWorkshopInputs
    const worker = loop.unitManager.spawnUnit(UnitKind.Settler, sawmill.x, sawmill.y);
    worker.ownerId = 1;
    worker.assignTo(sawmill.index);
    worker.isInsideBuilding = true;
    worker.workPhase = 'working';
    worker.pendingWorkshopInputs = [{ resource: ResourceType.Wood, amount: 1 }];
    worker.carrying = { resource: ResourceType.Planks, amount: 1 };
    sawmill.assignedSettlers.push(worker.id);
    sawmill.workerInside = true;
    loop.economy.addResource(ResourceType.Planks, 2, 1);
    loop.economy.consumeStockpile(ResourceType.Wood, 1, 1);

    paintTerritory(map, 0, 0, 14, 23, 1);
    paintTerritory(map, 15, 0, 43, 23, 2);
    loop.diplomacy.stance = 'war';

    const result = loop.syncTerritoryOwnership();
    expect(result.evictedWorkerIds).toContain(worker.id);
    expect(sawmill.ownerId).toBe(2);
    expect(sawmill.assignedSettlers).toHaveLength(0);
    expect(sawmill.workerInside).toBe(false);
    expect(sawmill.doorOpenTimer).toBeGreaterThan(0);
    expect(sawmill.doorOpenProgress).toBe(1.0);

    // Worker exited doorway, unassigned, dropped carried Planks, refunded pending Wood to sawmill
    expect(worker.isInsideBuilding).toBe(false);
    expect(worker.assignedBuilding).toBeNull();
    expect(worker.carrying).toBeNull();
    expect(worker.pendingWorkshopInputs).toBeNull();
    expect(worker.isRetreatingHome).toBe(true);
    expect(worker.state).toBe(UnitState.Moving);
    expect(sawmill.inputBuffer[ResourceType.Wood]).toBe(1);
    expect(loop.economy.getResource(ResourceType.Wood, 2)).toBe(1);
    expect(loop.economy.getResource(ResourceType.Planks, 2)).toBe(1);

    // Dropped Plank belongs to P2
    const dropped = loop.economy.logistics.getItems().filter((it) => it.type === ResourceType.Planks);
    expect(dropped).toHaveLength(1);
    expect(dropped[0].ownerId).toBe(2);

    // Advance unit movement until evicted worker reaches P1 Castle (0.1 tiles/tick over ~18 tiles)
    for (let i = 0; i < 260; i++) {
      loop.unitManager.tick(map);
      if (!worker.isRetreatingHome && worker.state === UnitState.Idle) break;
    }
    expect(worker.isRetreatingHome).toBe(false);
    expect(Math.hypot(worker.x - p1Castle.x, worker.y - p1Castle.y)).toBeLessThanOrEqual(4.5);
  });

  test('transfers ground wares once, releases previous owner carrier reservations, and aborts mid-pickup', () => {
    const map = makeFlatMap(40, 24);
    const economy = new Economy();
    const um = new UnitManager();
    const diplomacy = new DiplomacyManager();
    diplomacy.stance = 'war';

    placeCompleteBuilding(economy, BuildingType.Castle, 5, 12, 1);
    placeCompleteBuilding(economy, BuildingType.Castle, 34, 12, 2);

    paintTerritory(map, 0, 0, 25, 23, 1);
    paintTerritory(map, 26, 0, 39, 23, 2);

    economy.getStockpile(1).fill(0);
    economy.getStockpile(2).fill(0);
    economy.addResource(ResourceType.Stone, 5, 1);
    const crate = economy.logistics.spawnItem(ResourceType.Stone, 20, 12, false, 1)!;
    crate.isReserved = true;

    const p1Carrier = um.spawnUnit(UnitKind.Settler, 18, 12);
    p1Carrier.ownerId = 1;
    p1Carrier.logisticsTargetItemId = crate.id;
    p1Carrier.state = UnitState.Moving;

    // Hostile takeover sweeps over crate & carrier
    paintTerritory(map, 16, 0, 39, 23, 2);
    const res1 = syncTerritoryTakeover({ map, economy, unitManager: um, diplomacy });

    expect(res1.transferredWareCount).toBe(1);
    expect(crate.ownerId).toBe(2);
    expect(crate.isReserved).toBe(false);
    expect(p1Carrier.logisticsTargetItemId).toBeNull();
    expect(p1Carrier.isRetreatingHome).toBe(true);
    expect(economy.getResource(ResourceType.Stone, 1)).toBe(4);
    expect(economy.getResource(ResourceType.Stone, 2)).toBe(1);

    // Calling again is strictly idempotent
    const res2 = syncTerritoryTakeover({ map, economy, unitManager: um, diplomacy });
    expect(res2.transferredWareCount).toBe(0);
    expect(economy.getResource(ResourceType.Stone, 1)).toBe(4);
    expect(economy.getResource(ResourceType.Stone, 2)).toBe(1);
  });

  test('requires Castle land connection before new owner staffs or operates taken-over buildings', () => {
    const map = makeFlatMap(50, 24);
    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    loop.seatNations[1] = 'romans';
    loop.seatNations[2] = 'vikings';

    // P1 Castle at left, P2 Castle at far right, separated by an unowned neutral gap (x=28..34)
    placeCompleteBuilding(loop.economy, BuildingType.Castle, 6, 12, 1);
    placeCompleteBuilding(loop.economy, BuildingType.Castle, 42, 12, 2);
    const woodcutter = placeCompleteBuilding(loop.economy, BuildingType.Woodcutter, 20, 12, 1);
    const residence = placeCompleteBuilding(loop.economy, BuildingType.SmallResidence, 22, 12, 1);

    // P2 has an idle settler waiting at P2 Castle
    const p2Settler = loop.unitManager.spawnUnit(UnitKind.Settler, 40, 12);
    p2Settler.ownerId = 2;
    p2Settler.state = UnitState.Idle;

    paintTerritory(map, 0, 0, 14, 23, 1);
    paintTerritory(map, 15, 0, 27, 23, 2); // isolated P2 enclave
    paintTerritory(map, 28, 0, 34, 23, 0); // neutral gap cuts off Castle
    paintTerritory(map, 35, 0, 49, 23, 2);
    loop.diplomacy.stance = 'war';

    loop.syncTerritoryOwnership();
    expect(woodcutter.ownerId).toBe(2);
    expect(residence.ownerId).toBe(2);
    expect(loop.isBuildingConnectedToCastle(woodcutter)).toBe(false);
    expect(loop.isBuildingConnectedToCastle(residence)).toBe(false);
    // Disconnected Residence does not add housing to P2
    expect(loop.getHousingCap(2)).toBe(28);

    // WorkerAI does NOT staff disconnected enclave woodcutter
    loop.workerAI.tick();
    expect(woodcutter.assignedSettlers).toHaveLength(0);
    expect(p2Settler.assignedBuilding).toBeNull();

    // Water river also blocks connectivity even when territory covers the river
    paintTerritory(map, 28, 0, 34, 23, 2);
    for (let y = 0; y < 24; y++) {
      map.setTerrain(30, y, Terrain.Water);
    }
    loop.syncTerritoryOwnership();
    expect(loop.isBuildingConnectedToCastle(woodcutter)).toBe(false);
    expect(computeCastleConnectedBuildings(loop.economy, map, loop.diplomacy).has(woodcutter.index)).toBe(false);

    // Now restore walkable land bridge -> enclave connects to P2 Castle!
    for (let y = 0; y < 24; y++) {
      map.setTerrain(30, y, Terrain.Grass);
    }
    loop.syncTerritoryOwnership();
    expect(loop.isBuildingConnectedToCastle(woodcutter)).toBe(true);
    expect(loop.isBuildingConnectedToCastle(residence)).toBe(true);
    expect(loop.getHousingCap(2)).toBe(38);

    loop.workerAI.tick();
    expect(woodcutter.assignedSettlers).toContain(p2Settler.id);
    expect(p2Settler.assignedBuilding).toBe(woodcutter.index);
  });

  test('AI spawns a civilian settler to staff & operate a Castle-connected captured building', () => {
    const map = makeFlatMap(40, 24);
    const loop = new GameLoop(map);
    loop.seatNations[1] = 'romans';
    loop.seatNations[2] = 'vikings';
    const ai = new EnemyAI(map, loop.economy, loop.unitManager, 'normal', () => true, 2, {
      allowRaids: false,
      allowExpand: false,
      allowInterceptorDispatch: false,
    });
    loop.aiControllers = [ai];

    placeCompleteBuilding(loop.economy, BuildingType.Castle, 6, 12, 1);
    placeCompleteBuilding(loop.economy, BuildingType.Castle, 32, 12, 2);
    const sawmill = placeCompleteBuilding(loop.economy, BuildingType.Sawmill, 24, 12, 1);
    sawmill.inputBuffer[ResourceType.Wood] = 2;

    paintTerritory(map, 0, 0, 16, 23, 1);
    paintTerritory(map, 17, 0, 39, 23, 2);
    loop.syncTerritoryOwnership();
    expect(sawmill.ownerId).toBe(2);
    expect(loop.isBuildingConnectedToCastle(sawmill)).toBe(true);

    // Tick AI 20 times so settler spawning triggers, then run WorkerAI to staff sawmill
    for (let i = 0; i < 20; i++) {
      ai.tick();
    }
    loop.workerAI.tick();

    const aiSettlers = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === 2 && u.kind === UnitKind.Settler);
    expect(aiSettlers.length).toBeGreaterThanOrEqual(1);
    expect(sawmill.assignedSettlers).toHaveLength(1);
  });

  test('Economy toJSON/restoreFromJSON preserves building visualNation and ground item ownerId', () => {
    const economy = new Economy();
    const b = placeCompleteBuilding(economy, BuildingType.Woodcutter, 8, 8, 2);
    b.visualNation = 'mayans';
    economy.logistics.spawnItem(ResourceType.Wood, 8, 9, false, 2);

    const saved = JSON.parse(JSON.stringify(economy.toJSON()));
    const restored = new Economy();
    restored.restoreFromJSON(saved);

    expect(restored.getBuilding(b.index)?.visualNation).toBe('mayans');
    expect(restored.getBuilding(b.index)?.ownerId).toBe(2);
    expect(restored.logistics.getItems()[0]?.ownerId).toBe(2);
  });
});
