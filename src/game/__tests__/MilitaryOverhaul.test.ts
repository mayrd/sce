import { BuildingType, RESOURCE_COUNT } from '../../economy/types';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { Terrain, UnitKind } from '../types';
import {
  applyAllTowersFillPreset,
  buildArmyOverviewSnapshot,
  buildTowerSoldierRankGroups,
  getDesiredForTowerPreset,
  getTowerSoldierTransferLists,
  recallWoundedSoldiersToCastle,
  tickTowerStaffing,
  type TowerSoldierItem,
} from '../TowerWarfare';
import type { BuildingData } from '../Economy';

function makeFlatMap(size = 32): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = map.get(x, y)!;
      tile.terrain = Terrain.Grass;
      tile.elevation = 1;
      tile.territory = 1;
      tile.visibility = 2;
    }
  }
  return map;
}

function addBuilding(
  loop: GameLoop,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId = 1,
  constructionProgress = 1.0,
): BuildingData {
  const b: BuildingData = {
    index: loop.economy.nextBuildingIndex++,
    kind,
    x,
    y,
    hp: 300,
    maxHp: 300,
    constructionProgress,
    isActive: true,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: new Array(RESOURCE_COUNT).fill(0),
    outputBuffer: new Array(RESOURCE_COUNT).fill(0),
    assignedSettlers: [],
    maxSettlers: 0,
    destructionTimer: null,
    destructionProgress: null,
    ownerId,
    garrisonUnitIds: [],
  };
  loop.economy.buildings.push(b);
  return b;
}

function addSoldier(
  loop: GameLoop,
  building: BuildingData,
  kind: UnitKind.Swordsman | UnitKind.Bowman,
  rank: number,
  hpOverride?: number,
) {
  const u = loop.unitManager.spawnUnit(kind, building.x, building.y);
  u.ownerId = building.ownerId;
  u.rank = rank;
  u.hp = hpOverride !== undefined ? hpOverride : u.getMaxHp();
  loop.economy.garrisonUnit(building.index, u.id);
  u.garrison(building.index);
  return u;
}

describe('Military Overhaul — Rank Grouping, Doctrine, Presets & Recall', () => {
  test('buildTowerSoldierRankGroups collapses 20+ Castle soldiers into <= 5 rows per role and picks ideal nextUnitId', () => {
    const items: TowerSoldierItem[] = [];
    let id = 1;
    for (let rank = 0; rank <= 4; rank++) {
      for (let i = 0; i < 4; i++) {
        const isWoundedSample = i === 0;
        items.push({
          id: id++,
          kind: 'swordsman',
          rank,
          hp: isWoundedSample ? 60 : 120,
          maxHp: 120,
          attack: 12 + rank * 4,
          enRoute: false,
        });
      }
    }
    const castleGroups = buildTowerSoldierRankGroups(items, 'castle', 0);
    expect(castleGroups).toHaveLength(5);
    expect(castleGroups.map((g) => g.rank)).toEqual([4, 3, 2, 1, 0]);
    for (const g of castleGroups) {
      expect(g.totalCount).toBe(4);
      expect(g.woundedCount).toBe(1);
      // Castle always calls a healthy soldier of that rank before a wounded one
      const picked = items.find((it) => it.id === g.nextUnitId)!;
      expect(picked.hp).toBe(picked.maxHp);
    }

    // Tower picks most-wounded stationed soldier, unless only 1 stationed and an en-route soldier exists
    const towerItems: TowerSoldierItem[] = [
      { id: 101, kind: 'swordsman', rank: 2, hp: 140, maxHp: 140, attack: 20, enRoute: false },
      { id: 102, kind: 'swordsman', rank: 2, hp: 45, maxHp: 140, attack: 20, enRoute: false },
    ];
    const towerGroups = buildTowerSoldierRankGroups(towerItems, 'tower', 2);
    expect(towerGroups[0].nextUnitId).toBe(102);

    const lastPlusEnRoute: TowerSoldierItem[] = [
      { id: 201, kind: 'swordsman', rank: 1, hp: 50, maxHp: 130, attack: 16, enRoute: false },
      { id: 202, kind: 'swordsman', rank: 1, hp: 130, maxHp: 130, attack: 16, enRoute: true },
    ];
    const soloGroups = buildTowerSoldierRankGroups(lastPlusEnRoute, 'tower', 1);
    expect(soloGroups[0].nextUnitId).toBe(202);
  });

  test('staffingOrder weakest deploys lowest rank first and releases highest rank excess; defaultTowerFill initializes new towers', () => {
    const map = makeFlatMap();
    const loop = new GameLoop(map);
    const castle = addBuilding(loop, BuildingType.Castle, 10, 10);
    const tower = addBuilding(loop, BuildingType.GuardTower, 16, 10);

    const low = addSoldier(loop, castle, UnitKind.Swordsman, 0);
    const high = addSoldier(loop, castle, UnitKind.Swordsman, 4);

    loop.setMilitaryDoctrine(1, { staffingOrder: 'weakest', defaultTowerFill: 'balanced' });
    tickTowerStaffing(
      loop.economy,
      loop.unitManager,
      loop.map,
      1,
      undefined,
      1,
      loop.militaryDoctrines,
    );

    expect(tower.desiredSwordsmen).toBe(2);
    expect(tower.desiredBowmen).toBe(1);
    expect(low.garrisonTargetBuildingIndex).toBe(tower.index);
    expect(high.garrisonBuildingIndex).toBe(castle.index);

    // Verify excess release in a clean loop drops the highest rank when staffingOrder === 'weakest'
    const loop2 = new GameLoop(makeFlatMap());
    const castle2 = addBuilding(loop2, BuildingType.Castle, 10, 10);
    const tower2 = addBuilding(loop2, BuildingType.GuardTower, 20, 10);
    tower2.desiredSwordsmen = 1;
    tower2.desiredBowmen = 0;
    const low2 = addSoldier(loop2, tower2, UnitKind.Swordsman, 0);
    const high2 = addSoldier(loop2, tower2, UnitKind.Swordsman, 4);
    loop2.setMilitaryDoctrine(1, { staffingOrder: 'weakest', defaultTowerFill: 'balanced' });

    tickTowerStaffing(
      loop2.economy,
      loop2.unitManager,
      loop2.map,
      2,
      undefined,
      2,
      loop2.militaryDoctrines,
    );
    expect(high2.garrisonTargetBuildingIndex).toBe(castle2.index);
    expect(low2.garrisonBuildingIndex).toBe(tower2.index);
  });

  test('applyAllTowersFillPreset updates GuardTowers and Fortresses according to preset limits', () => {
    const map = makeFlatMap();
    const loop = new GameLoop(map);
    const gt = addBuilding(loop, BuildingType.GuardTower, 10, 10);
    const fort = addBuilding(loop, BuildingType.Fortress, 20, 10);

    expect(getDesiredForTowerPreset(BuildingType.GuardTower, 'balanced')).toEqual({
      swordsmen: 2,
      bowmen: 1,
    });
    expect(getDesiredForTowerPreset(BuildingType.Fortress, 'full')).toEqual({
      swordsmen: 5,
      bowmen: 3,
    });

    const fullRes = applyAllTowersFillPreset(loop.economy, loop.unitManager, map, 1, 'full');
    expect(fullRes.updatedCount).toBe(2);
    expect(gt.desiredSwordsmen).toBe(3);
    expect(gt.desiredBowmen).toBe(2);
    expect(fort.desiredSwordsmen).toBe(5);
    expect(fort.desiredBowmen).toBe(3);

    applyAllTowersFillPreset(loop.economy, loop.unitManager, map, 1, 'minimal');
    expect(gt.desiredSwordsmen).toBe(1);
    expect(gt.desiredBowmen).toBe(0);
    expect(fort.desiredSwordsmen).toBe(1);
    expect(fort.desiredBowmen).toBe(0);
  });

  test('recallWoundedSoldiersToCastle keeps >= 1 defender, preserves desired count when healthy replacement exists, and avoids ping-pong', () => {
    const map = makeFlatMap();
    const loop = new GameLoop(map);
    const castle = addBuilding(loop, BuildingType.Castle, 10, 10);
    const tower = addBuilding(loop, BuildingType.GuardTower, 16, 10);
    tower.desiredSwordsmen = 2;
    tower.desiredBowmen = 0;

    const healthyDef = addSoldier(loop, tower, UnitKind.Swordsman, 1);
    const woundedDef = addSoldier(loop, tower, UnitKind.Swordsman, 2, 40);
    const replacement = addSoldier(loop, castle, UnitKind.Swordsman, 0); // healthy lower rank

    const res = recallWoundedSoldiersToCastle(loop.economy, loop.unitManager, map, 1, tower.index);
    expect(res.recalledCount).toBe(1);
    expect(woundedDef.garrisonTargetBuildingIndex).toBe(castle.index);
    expect(healthyDef.garrisonBuildingIndex).toBe(tower.index);
    expect(tower.desiredSwordsmen).toBe(2);

    // Next staffing tick sends the healthy replacement even under 'strongest' if wounded returned to Castle
    woundedDef.garrison(castle.index);
    loop.economy.garrisonUnit(castle.index, woundedDef.id);
    woundedDef.garrisonTargetBuildingIndex = null;
    tickTowerStaffing(loop.economy, loop.unitManager, map, 4, undefined, 4, loop.militaryDoctrines);
    expect(replacement.garrisonTargetBuildingIndex).toBe(tower.index);
    expect(woundedDef.garrisonBuildingIndex).toBe(castle.index);

    // Without any healthy replacement, recalling wounded decrements desired target so it does not ping-pong
    const tower2 = addBuilding(loop, BuildingType.GuardTower, 24, 10);
    tower2.desiredSwordsmen = 2;
    tower2.desiredBowmen = 0;
    addSoldier(loop, tower2, UnitKind.Swordsman, 0);
    const wounded2 = addSoldier(loop, tower2, UnitKind.Swordsman, 0, 30);
    const castleNoHealthy = addBuilding(loop, BuildingType.Castle, 6, 20);
    void castleNoHealthy;
    loop.economy.ungarrisonUnit(castle.index, woundedDef.id);
    woundedDef.ungarrison();
    woundedDef.x = 2;
    woundedDef.y = 2;
    const res2 = recallWoundedSoldiersToCastle(loop.economy, loop.unitManager, map, 1, tower2.index);
    expect(res2.recalledCount).toBe(1);
    expect(wounded2.garrisonTargetBuildingIndex).toBe(castle.index);
    expect(tower2.desiredSwordsmen).toBe(1);
  });

  test('buildArmyOverviewSnapshot and getTowerSoldierTransferLists report rank rows, tower summaries, and wounded counts', () => {
    const map = makeFlatMap();
    const loop = new GameLoop(map);
    const castle = addBuilding(loop, BuildingType.Castle, 10, 10);
    const tower = addBuilding(loop, BuildingType.GuardTower, 16, 10);
    tower.desiredSwordsmen = 2;
    tower.desiredBowmen = 1;
    addBuilding(loop, BuildingType.Fortress, 22, 10, 1, 0.5);

    addSoldier(loop, tower, UnitKind.Swordsman, 2, 70);
    addSoldier(loop, tower, UnitKind.Bowman, 1);
    addSoldier(loop, castle, UnitKind.Swordsman, 4);
    addSoldier(loop, castle, UnitKind.Swordsman, 0);

    const overview = buildArmyOverviewSnapshot(loop.economy, loop.unitManager, 1, 'romans');
    expect(overview.towerCap).toBe(5);
    expect(overview.woundedTotal).toBe(1);
    expect(overview.woundedInTowers).toBe(1);
    expect(overview.recallableWoundedCount).toBe(1);
    expect(overview.towers).toHaveLength(2);
    expect(overview.towers[0].index).toBe(tower.index);
    expect(overview.towers[0].isUnderstaffed).toBe(true);
    expect(overview.rankRows.find((r) => r.rank === 2)?.wounded).toBe(1);
    expect(overview.rankRows.find((r) => r.rank === 4)?.inCastle).toBe(1);

    const lists = getTowerSoldierTransferLists(tower, loop.economy, loop.unitManager);
    expect(lists.towerRankGroups).toHaveLength(2);
    expect(lists.castleReserveRankGroups).toHaveLength(2);
  });
});
