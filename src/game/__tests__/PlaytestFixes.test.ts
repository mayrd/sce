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
import { EconomyDistribution } from '../EconomyDistribution';
import { DIFFICULTY_TUNING, EnemyAI } from '../EnemyAI';
import { GameLoop } from '../GameLoop';
import { SCOUT_LOOKOUT_TICKS, findNextScoutTarget } from '../HQSpecialists';
import { Map as GameMap } from '../Map';
import { isIssueStatus } from '../OverviewFilter';
import { createRomanSkirmish, ENEMY_ID, PLAYER_ID } from '../SkirmishSetup';
import { tickTowerStaffing } from '../TowerWarfare';
import { Terrain, UnitKind, UnitStance } from '../types';
import { resolveBuildingFlagTile } from '../WorkerActivity';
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

  test('P0.1: GuardTower placed on south tip of tower territory avoids isolated peninsula flag and finishes building', () => {
    const map = makeFlatMap(64, 0);
    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    loop.state.isPaused = false;

    // Seed Castle at (20, 12), GuardTower at (20, 22) (territory radius 10 reaches (20, 32) as a 1-tile peninsula)
    const castle = loop.economy.tryPlaceBuilding(BuildingType.Castle, 20, 12, map, 1);
    expect(castle).toBeNull(); // neutral territory before first update
    map.get(20, 12)!.territory = 1;
    const c = loop.economy.tryPlaceBuilding(BuildingType.Castle, 20, 12, map, 1)!;
    c.constructionProgress = 1.0;
    c.isActive = true;
    loop.territoryManager.updateTerritory();

    const southTower = loop.economy.tryPlaceBuilding(BuildingType.GuardTower, 20, 22, map, 1)!;
    southTower.constructionProgress = 1.0;
    southTower.isActive = true;
    const guard = loop.unitManager.spawnUnit(UnitKind.Swordsman, 20, 22);
    guard.ownerId = 1;
    guard.stance = UnitStance.StandGround;
    loop.economy.garrisonUnit(southTower.index, guard.id);
    guard.garrison(southTower.index);
    loop.territoryManager.updateTerritory();

    // Place frontier GuardTower at exact y = 22 + 9 = 31 (so (20, 32) is owned while (19,32)/(21,32)/(20,33) are neutral)
    expect(map.get(20, 32)?.territory).toBe(1);
    expect(map.get(19, 32)?.territory).toBe(0);
    expect(map.get(21, 32)?.territory).toBe(0);
    const tipTower = loop.economy.tryPlaceBuilding(BuildingType.GuardTower, 20, 31, map, 1)!;
    loop.constructionManager.registerSite(tipTower.index, BuildingType.GuardTower, 20, 31, 1, map);
    loop.map.syncBuildingBlockers(
      loop.economy.buildings.map((b) => ({ x: b.x, y: b.y, hp: b.hp, radius: b.kind === BuildingType.Castle ? 1 : 0 })),
    );

    const flag = resolveBuildingFlagTile(map, tipTower);
    expect(flag).not.toEqual({ x: 20, y: 32 });
    expect(map.get(flag.x, flag.y)?.territory).toBe(1);

    // Supply stockpile and carriers so the frontier site actually receives materials and completes
    loop.economy.resources[ResourceType.Planks] = 10;
    loop.economy.resources[ResourceType.Stone] = 10;
    for (let i = 0; i < 6; i++) {
      const s = loop.unitManager.spawnUnit(UnitKind.Settler, 20, 14);
      s.ownerId = 1;
    }
    const builder = loop.unitManager.spawnUnit(UnitKind.Worker, 20, 14);
    builder.ownerId = 1;

    for (let t = 0; t < 450 && tipTower.constructionProgress < 1.0; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(tipTower.constructionProgress).toBe(1.0);
  });

  test('P1.1: hard AI queues GoldMine/GoldSmelter/Fortress and chains GuardTowers beyond 14 tiles while easy stays local', () => {
    const mid = [
      { kind: BuildingType.Castle, hp: 500 },
      { kind: BuildingType.Woodcutter, hp: 100 },
      { kind: BuildingType.Sawmill, hp: 100 },
      { kind: BuildingType.GuardTower, hp: 150 },
      { kind: BuildingType.GuardTower, hp: 150 },
      { kind: BuildingType.GuardTower, hp: 150 },
      { kind: BuildingType.GuardTower, hp: 150 },
      { kind: BuildingType.GuardTower, hp: 150 },
      { kind: BuildingType.SmallResidence, hp: 100 },
      { kind: BuildingType.Farm, hp: 100 },
      { kind: BuildingType.IronOreMine, hp: 150 },
      { kind: BuildingType.Weaponsmith, hp: 150 },
      { kind: BuildingType.Stonecutter, hp: 100 },
      { kind: BuildingType.CoalMine, hp: 150 },
      { kind: BuildingType.IronSmelter, hp: 150 },
      { kind: BuildingType.Mill, hp: 100 },
      { kind: BuildingType.Bakery, hp: 100 },
    ];
    expect(pickNextAIBuilding(mid, true, 'easy')).toBeNull();
    expect(pickNextAIBuilding(mid, true, 'hard')).toBe(BuildingType.GoldMine);
    expect(pickNextAIBuilding([...mid, { kind: BuildingType.GoldMine, hp: 150 }], true, 'hard')).toBe(
      BuildingType.GoldSmelter,
    );
    expect(
      pickNextAIBuilding(
        [
          ...mid,
          { kind: BuildingType.GoldMine, hp: 150 },
          { kind: BuildingType.GoldSmelter, hp: 150 },
          { kind: BuildingType.SmallResidence, hp: 100 },
        ],
        true,
        'hard',
      ),
    ).toBe(BuildingType.Fortress);

    // On a 96x96 map, hard AI chains GuardTowers outward beyond 14 tiles from its Castle toward enemy
    const map = makeFlatMap(96, 0);
    const loop = new GameLoop(map);
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);
    const addComplete = (kind: BuildingType, x: number, y: number, ownerId: number) => {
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
    };
    addComplete(BuildingType.Castle, 77, 77, 1);
    const aiCastle = addComplete(BuildingType.Castle, 18, 18, 2);
    // Pre-seed early economy buildings so AI enters forward tower expansion quickly
    for (const k of [
      BuildingType.Woodcutter,
      BuildingType.Sawmill,
      BuildingType.SmallResidence,
      BuildingType.Farm,
      BuildingType.Weaponsmith,
      BuildingType.Stonecutter,
      BuildingType.IronSmelter,
      BuildingType.Mill,
      BuildingType.Bakery,
    ]) {
      addComplete(k, aiCastle.x - 4, aiCastle.y - 4, 2);
    }
    const ai = new EnemyAI(map, loop.economy, loop.unitManager, 'hard', (a, b) => loop.diplomacy.isHostile(a, b), 2, {
      allowRaids: false,
      allowInterceptorDispatch: false,
    });
    for (let t = 0; t < DIFFICULTY_TUNING.hard.expandInterval * 6; t++) {
      for (const b of loop.economy.buildings) {
        if (b.ownerId === 2 && b.kind === BuildingType.GuardTower && (b.garrisonUnitIds?.length ?? 0) === 0) {
          const g = loop.unitManager.spawnUnit(UnitKind.Swordsman, b.x, b.y);
          g.ownerId = 2;
          g.stance = UnitStance.StandGround;
          loop.economy.garrisonUnit(b.index, g.id);
          g.garrison(b.index);
        }
      }
      loop.territoryManager.updateTerritory();
      ai.tick();
    }
    const maxTowerDist = Math.max(
      ...loop.economy.buildings
        .filter((b) => b.ownerId === 2 && b.kind === BuildingType.GuardTower)
        .map((b) => Math.hypot(b.x - aiCastle.x, b.y - aiCastle.y)),
    );
    expect(maxTowerDist).toBeGreaterThan(14);
  });

  test('P1.2: balances Toolsmith defaults, applies empty-input fairness, and emits deduplicated no_tool alert', () => {
    const dist = new EconomyDistribution();
    expect(dist.getDefaultPriority(ResourceType.IronIngots, BuildingType.Toolsmith)).toBe(4);
    expect(dist.getDefaultPriority(ResourceType.Coal, BuildingType.Toolsmith)).toBe(4);

    // Empty-input fairness: well-fed GoldMine (Fish=2) drops priority below starving IronOreMine (0 food)
    const map = makeFlatMap(32, 1);
    map.setTerrain(10, 10, Terrain.Mountain);
    map.setTerrain(16, 10, Terrain.Mountain);
    const economy = new Economy();
    const goldMine = economy.tryPlaceBuilding(BuildingType.GoldMine, 10, 10, map, 1)!;
    goldMine.constructionProgress = 1.0;
    goldMine.isActive = true;
    goldMine.inputBuffer[ResourceType.Fish] = 2;

    const ironMine = economy.tryPlaceBuilding(BuildingType.IronOreMine, 16, 10, map, 1)!;
    ironMine.constructionProgress = 1.0;
    ironMine.isActive = true;

    economy.tick(1.0, new Set(), (r, b) => dist.getPriority(r, b));
    const demands = economy.logistics.getDemands().filter((d) => d.type === ResourceType.Fish);
    const goldFish = demands.find((d) => d.buildingIndex === goldMine.index)!;
    const ironFish = demands.find((d) => d.buildingIndex === ironMine.index)!;
    // GoldMine: raw 4 -> buffered>=2 => 3; IronOreMine: raw (3-1=2) -> empty => 3 (no starvation!)
    expect(ironFish.priority).toBeGreaterThanOrEqual(goldFish.priority!);

    // no_tool alert fires deduplicated when Tools === 0 and an active workshop has 0 settlers
    const loop = new GameLoop(makeFlatMap(32, 1));
    loop.disableEnemyAI = true;
    loop.state.isPaused = false;
    loop.economy.resources[ResourceType.Tools] = 0;
    const castle = loop.economy.tryPlaceBuilding(BuildingType.Castle, 8, 8, loop.map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;
    const winery = loop.economy.tryPlaceBuilding(BuildingType.Winery, 14, 10, loop.map, 1)!;
    winery.constructionProgress = 1.0;
    winery.isActive = true;
    const sawmill = loop.economy.tryPlaceBuilding(BuildingType.Sawmill, 20, 10, loop.map, 1)!;
    sawmill.constructionProgress = 1.0;
    sawmill.isActive = true;
    for (let t = 0; t < 100; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    const noToolAlerts = loop.alertInbox.getAlerts().filter((a) => a.code === 'no_tool');
    expect(noToolAlerts).toHaveLength(1);
  });

  test('P2.2: Scout pauses longer and explores anchor-proximal tiles before distant rim tiles', () => {
    expect(SCOUT_LOOKOUT_TICKS).toBe(8);
    const map = new GameMap(48, 48);
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        const t = map.get(x, y)!;
        t.terrain = Terrain.Grass;
        t.elevation = 0;
        map.explored[y][x] = true;
      }
    }
    // Near anchor (20,20): (22,20) is dist 2 from anchor, dist 8 from unit (30,20)
    // Near unit rim: (29,20) is dist 9 from anchor, dist 1 from unit (30,20)
    map.explored[20][22] = false;
    map.explored[20][29] = false;
    const target = findNextScoutTarget(map, 30, 20, 20, 20);
    expect(target).toEqual({ x: 22, y: 20 });
  });
});
