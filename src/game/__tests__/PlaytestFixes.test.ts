import { BuildingType, RESOURCE_COUNT, ResourceType } from '../../economy/types';
import { pickNextAIBuilding } from '../AIPlacementScorer';
import { orderCastleRecruit } from '../BarracksRecruitment';
import {
  WATERWORKS_WATER_RADIUS,
  diagnoseBuildingPlacement,
  evaluateBuildingStatus,
  isBuildingCompatibleWithTile,
} from '../BuildCapabilities';
import { executeGameCommand } from '../CommandExecutor';
import { createCouchMatch } from '../CouchMatchSetup';
import { Economy, type BuildingData } from '../Economy';
import { DIFFICULTY_TUNING } from '../EnemyAI';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { isIssueStatus } from '../OverviewFilter';
import { createRomanSkirmish, ENEMY_ID, PLAYER_ID } from '../SkirmishSetup';
import { tickTowerStaffing } from '../TowerWarfare';
import { Terrain, UnitKind } from '../types';
import { findBuildSpots } from '../../mcp/GameStateView';

function makeFlatMap(size = 32, ownerId = 1): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = map.get(x, y)!;
      tile.terrain = Terrain.Grass;
      tile.elevation = 0;
      tile.territory = ownerId;
      tile.visibility = 1;
    }
  }
  return map;
}

function addCompletedBuilding(
  loop: GameLoop,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId = 1,
): BuildingData {
  const b: BuildingData = {
    index: loop.economy.nextBuildingIndex++,
    kind,
    x,
    y,
    hp: 300,
    maxHp: 300,
    constructionProgress: 1.0,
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

describe('Live MCP Playtest Fixes (P0–P2)', () => {
  test('P0.1: Castle sweeps adjacent workshop output (distSq=9 < 13) but never loops its own dispatched crate', () => {
    const map = makeFlatMap(24, 1);
    const economy = new Economy();
    economy.resources.fill(0);

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 10, 10, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    const sawmill = economy.tryPlaceBuilding(BuildingType.Sawmill, 10, 6, map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;

    // Sawmill drops Planks at (10, 7) -> distSq = 9 from Castle (10, 10)
    const sawmillPlank = economy.logistics.spawnItem(ResourceType.Planks, 10, 7, false, 1, sawmill.index)!;
    // Castle dispatches Coal right outside its door -> must NOT be re-matched by Castle
    economy.logistics.spawnItem(ResourceType.Coal, 10, 8, false, 1, castle.index);

    economy.tick(1.0);
    const match = economy.logistics.matchDemand((d) => d.buildingIndex === castle.index);
    expect(match).not.toBeNull();
    expect(match!.item.id).toBe(sawmillPlank.id);
    expect(match!.item.type).toBe(ResourceType.Planks);

    // Confirm serialization round-trip preserves sourceBuildingIndex
    const restored = new Economy();
    restored.restoreFromJSON(economy.toJSON());
    const plankCopy = restored.logistics.getItems().find((i) => i.type === ResourceType.Planks);
    expect(plankCopy?.sourceBuildingIndex).toBe(sawmill.index);
  });

  test('P0.2: Waterworks requires water within 7 tiles and noWorkSite evaluates to no_work_site issue status', () => {
    const map = makeFlatMap(32, 1);
    // Dry inland spot -> rejected with requires_water
    expect(isBuildingCompatibleWithTile(BuildingType.Waterworks, map, [], 15, 15, 1)).toBe(false);
    const diagDry = diagnoseBuildingPlacement(BuildingType.Waterworks, map, [], 15, 15, 1);
    expect(diagDry.ok).toBe(false);
    if (!diagDry.ok) {
      expect(diagDry.reasonCode).toBe('requires_water');
    }

    // Add water pond within WATERWORKS_WATER_RADIUS (distance 5 <= 7) -> accepted
    map.get(20, 15)!.terrain = Terrain.Water;
    expect(WATERWORKS_WATER_RADIUS).toBe(7);
    expect(isBuildingCompatibleWithTile(BuildingType.Waterworks, map, [], 15, 15, 1)).toBe(true);
    expect(diagnoseBuildingPlacement(BuildingType.Waterworks, map, [], 15, 15, 1).ok).toBe(true);

    // Outside territory, mountain, coast checks
    map.get(2, 2)!.territory = 0;
    expect(diagnoseBuildingPlacement(BuildingType.Woodcutter, map, [], 2, 2, 1)).toMatchObject({
      ok: false,
      reasonCode: 'outside_territory',
    });
    expect(diagnoseBuildingPlacement(BuildingType.CoalMine, map, [], 10, 10, 1)).toMatchObject({
      ok: false,
      reasonCode: 'requires_mountain',
    });
    expect(diagnoseBuildingPlacement(BuildingType.Fisherman, map, [], 10, 10, 1)).toMatchObject({
      ok: false,
      reasonCode: 'requires_coast',
    });

    // evaluateBuildingStatus returns 'no_work_site' and OverviewFilter marks it as an issue
    const status = evaluateBuildingStatus(
      {
        kind: BuildingType.Waterworks,
        constructionProgress: 1.0,
        isActive: true,
        noWorkSite: true,
        assignedSettlers: [1],
        inputBuffer: new Array(RESOURCE_COUNT).fill(0),
      },
      0,
    );
    expect(status).toBe('no_work_site');
    expect(isIssueStatus('no_work_site')).toBe(true);
  });

  test('P0.3: getFreeSettlerCount excludes Worker builders and empty-handed carriers can be recruited cleanly', () => {
    const map = makeFlatMap(24, 1);
    const loop = new GameLoop(map);
    const castle = addCompletedBuilding(loop, BuildingType.Castle, 10, 10, 1);
    castle.inputBuffer[ResourceType.Weapons] = 2;

    const builder = loop.unitManager.spawnUnit(UnitKind.Worker, 11, 10);
    builder.ownerId = 1;
    const carrier = loop.unitManager.spawnUnit(UnitKind.Settler, 12, 10);
    carrier.ownerId = 1;
    const crate = loop.economy.logistics.spawnItem(ResourceType.Wood, 15, 10, false, 1)!;
    crate.isReserved = true;
    carrier.logisticsTargetItemId = crate.id;
    carrier.logisticsTargetBuildingIndex = castle.index;

    expect(loop.getFreeSettlerCount(1)).toBe(1); // Worker excluded
    expect(loop.getRecruitableSettlerCount(1)).toBe(1); // Empty-handed carrier is eligible

    const res = orderCastleRecruit(loop.economy, loop.unitManager, map, castle.index, 1, UnitKind.Swordsman);
    expect(res.ok).toBe(true);
    expect(res.unitId).toBe(carrier.id);
    expect(carrier.logisticsTargetItemId).toBeNull();
    expect(crate.isReserved).toBe(false);
  });

  test('P1.1: WorkerAI excludes Worker builders from hauling while open sites exist and Settlers are available', () => {
    const map = makeFlatMap(24, 1);
    const loop = new GameLoop(map);
    const castle = addCompletedBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const sawmill = addCompletedBuilding(loop, BuildingType.Sawmill, 16, 10, 1);
    sawmill.assignedSettlers = [999];
    const site = addCompletedBuilding(loop, BuildingType.Woodcutter, 12, 14, 1);
    site.constructionProgress = 0;
    site.isActive = false;

    const builder = loop.unitManager.spawnUnit(UnitKind.Worker, 11, 11);
    builder.ownerId = 1;
    const settler = loop.unitManager.spawnUnit(UnitKind.Settler, 20, 10);
    settler.ownerId = 1;

    // Put a crate right next to the Worker builder — Settler MUST still be chosen over Worker
    const crate = loop.economy.logistics.spawnItem(ResourceType.Wood, 11, 11, false, 1, castle.index)!;
    loop.economy.logistics.registerDemand(sawmill.index, ResourceType.Wood, 1, sawmill.x, sawmill.y, false, 0, 4);

    loop.workerAI.logisticsTick();
    expect(builder.logisticsTargetItemId).toBeNull();
    expect(settler.logisticsTargetItemId).toBe(crate.id);
  });

  test('P1.2: destroying a civilian building emits building_destroyed alert', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64 });
    const castle = loop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    const waterworks = addCompletedBuilding(loop, BuildingType.Waterworks, castle.x + 5, castle.y, PLAYER_ID);
    waterworks.hp = 1;

    const raider = loop.unitManager.spawnUnit(UnitKind.Swordsman, waterworks.x + 1, waterworks.y);
    raider.ownerId = ENEMY_ID;

    loop.state.ticks = 3;
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);

    const destroyed = loop.alertInbox.getAlerts().find((a) => a.code === 'building_destroyed');
    expect(destroyed).toBeDefined();
    expect(destroyed?.category).toBe('warfare');
    expect(destroyed?.params?.buildingKind).toBe(BuildingType.Waterworks);
  });

  test('P1.3: empty frontier tower borrows 1 soldier from a safe rear tower with >= 2 soldiers when Castle is empty', () => {
    const map = makeFlatMap(40, 1);
    const loop = new GameLoop(map);
    addCompletedBuilding(loop, BuildingType.Castle, 8, 8, 1);
    const rearTower = addCompletedBuilding(loop, BuildingType.GuardTower, 14, 14, 1);
    rearTower.desiredSwordsmen = 2;
    rearTower.desiredBowmen = 0;
    const frontierTower = addCompletedBuilding(loop, BuildingType.GuardTower, 26, 26, 1);
    frontierTower.desiredSwordsmen = 1;
    frontierTower.desiredBowmen = 0;

    for (let i = 0; i < 2; i++) {
      const s = loop.unitManager.spawnUnit(UnitKind.Swordsman, rearTower.x, rearTower.y);
      s.ownerId = 1;
      loop.economy.garrisonUnit(rearTower.index, s.id);
      s.garrison(rearTower.index);
    }

    tickTowerStaffing(loop.economy, loop.unitManager, map, 1, undefined, 1, loop.militaryDoctrines);
    expect(rearTower.garrisonUnitIds?.length).toBe(1);
    const dispatched = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.garrisonTargetBuildingIndex === frontierTower.index);
    expect(dispatched).toHaveLength(1);
  });

  test('P2.1: guaranteed starting water pond allows Fisherman and Waterworks on both 72x72 CouchMatch and 80x80 Skirmish', () => {
    const couch = createCouchMatch({
      width: 72,
      height: 72,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'normal' },
      ],
      localPlayerId: 1,
      seed: 42,
    });
    expect((findBuildSpots(couch, 1, BuildingType.Fisherman, 3).validSpotCount as number)).toBeGreaterThan(0);
    expect((findBuildSpots(couch, 1, BuildingType.Waterworks, 3).validSpotCount as number)).toBeGreaterThan(0);

    const skirmish = createRomanSkirmish({ width: 80, height: 80, nation: 'romans' });
    expect((findBuildSpots(skirmish, PLAYER_ID, BuildingType.Fisherman, 3).validSpotCount as number)).toBeGreaterThan(0);
    expect((findBuildSpots(skirmish, PLAYER_ID, BuildingType.Waterworks, 3).validSpotCount as number)).toBeGreaterThan(0);
  });

  test('P2.2: AI expands faster and queues Stonecutter/CoalMine/IronSmelter/Mill/Bakery after Weaponsmith', () => {
    expect(DIFFICULTY_TUNING.normal.expandInterval).toBeLessThan(300);
    expect(DIFFICULTY_TUNING.normal.maxBuildings).toBeGreaterThanOrEqual(12);

    const base = [
      { kind: BuildingType.Castle, hp: 500 },
      { kind: BuildingType.Woodcutter, hp: 100 },
      { kind: BuildingType.Sawmill, hp: 100 },
      { kind: BuildingType.GuardTower, hp: 150 },
      { kind: BuildingType.GuardTower, hp: 150 },
      { kind: BuildingType.SmallResidence, hp: 100 },
      { kind: BuildingType.Farm, hp: 100 },
      { kind: BuildingType.IronOreMine, hp: 150 },
      { kind: BuildingType.Weaponsmith, hp: 150 },
    ];
    expect(pickNextAIBuilding(base, true)).toBe(BuildingType.Stonecutter);
    expect(pickNextAIBuilding([...base, { kind: BuildingType.Stonecutter, hp: 100 }], true)).toBe(
      BuildingType.CoalMine,
    );
  });

  test('P1.4 & P3: promote_castle_soldier uses 0-indexed ok:rank1 + newLevel and accepts archer/bowman aliases', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64 });
    const castle = loop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    castle.inputBuffer[ResourceType.Gold] = 4;
    castle.inputBuffer[ResourceType.Wine] = 4;
    loop.economy.resources[ResourceType.Gold] = 4;
    loop.economy.resources[ResourceType.Wine] = 4;

    const recruitBowman = executeGameCommand(loop, PLAYER_ID, {
      tick: loop.state.ticks,
      type: 'recruit_unit',
      payload: { role: 'bowman', buildingIndex: castle.index },
    });
    expect(recruitBowman.ok).toBe(true);

    const promoted = executeGameCommand(loop, PLAYER_ID, {
      tick: loop.state.ticks,
      type: 'promote_castle_soldier',
      payload: { buildingIndex: castle.index, kind: 'archer', fromRank: 0 },
    });
    expect(promoted.ok).toBe(true);
    expect(promoted.resultCode).toBe('ok:rank1');
    expect(promoted.data?.newRank).toBe(1);
    expect(promoted.data?.newLevel).toBe(2);
  });
});
