/**
 * @jest-environment jsdom
 */
import { BuildingType, ResourceType, RESOURCE_COUNT, maxHp, maxSettlers } from '../../economy/types';
import type { BuildingData } from '../Economy';
import {
  CASTLE_HOUSING_CAPACITY,
  CASTLE_RESPAWN_TICKS,
  LARGE_RESIDENCE_HOUSING,
  MEDIUM_RESIDENCE_HOUSING,
  MEDIUM_RESIDENCE_SPAWN_TICKS,
  SMALL_RESIDENCE_HOUSING,
  SMALL_RESIDENCE_SPAWN_TICKS,
  buildingHousingCapacity,
  computeHousingProductionInfo,
} from '../HousingSystem';
import { createCampaignMatch } from '../CampaignMissions';
import { createCouchMatch } from '../CouchMatchSetup';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { Pathfinder } from '../Pathfinder';
import { PLAYER_ID, createRomanSkirmish } from '../SkirmishSetup';
import { Terrain, UnitKind, UnitState } from '../types';

function makeFlatMap(w = 32, h = 32): GameMap {
  const map = new GameMap(w, h, 'demo');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = map.get(x, y)!;
      t.terrain = Terrain.Grass;
      t.elevation = 0;
      t.territory = 1;
    }
  }
  return map;
}

function addBuilding(
  loop: GameLoop,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId: number,
  constructionProgress = 1.0,
): BuildingData {
  const hp = maxHp(kind);
  const b: BuildingData = {
    index: loop.economy.nextBuildingIndex++,
    kind,
    x,
    y,
    hp,
    maxHp: hp,
    constructionProgress,
    isActive: true,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: new Array(RESOURCE_COUNT).fill(0),
    outputBuffer: new Array(RESOURCE_COUNT).fill(0),
    assignedSettlers: [] as number[],
    maxSettlers: maxSettlers(kind),
    destructionTimer: null as number | null,
    destructionProgress: null as number | null,
    ownerId,
    garrisonUnitIds: [] as number[],
    doorOpenTimer: 0,
  };
  loop.economy.buildings.push(b);
  return b;
}

function countAliveByOwner(loop: GameLoop, ownerId: number): number {
  return loop.unitManager.getAliveUnits().filter((u) => u.ownerId === ownerId).length;
}

function stepTicks(loop: GameLoop, count: number): void {
  for (let i = 0; i < count; i++) {
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
  }
}

describe('HousingSystem — Exact 1:1 Wohnraum = Siedler rule (Gradual Production)', () => {
  test('buildingHousingCapacity matches BASE.md / Castle constants', () => {
    expect(buildingHousingCapacity(BuildingType.Castle)).toBe(CASTLE_HOUSING_CAPACITY);
    expect(buildingHousingCapacity(BuildingType.SmallResidence)).toBe(SMALL_RESIDENCE_HOUSING);
    expect(buildingHousingCapacity(BuildingType.MediumResidence)).toBe(MEDIUM_RESIDENCE_HOUSING);
    expect(buildingHousingCapacity(BuildingType.LargeResidence)).toBe(LARGE_RESIDENCE_HOUSING);
    expect(buildingHousingCapacity(BuildingType.Woodcutter)).toBe(0);
    expect(buildingHousingCapacity(BuildingType.StorageYard)).toBe(0);
    expect(buildingHousingCapacity(BuildingType.GuardTower)).toBe(0);
  });

  test('all 4 match factories start every human player at exact 28/28 population = housingCap', () => {
    const skirmish = createRomanSkirmish();
    expect(skirmish.getHousingCap(PLAYER_ID)).toBe(28);
    expect(countAliveByOwner(skirmish, PLAYER_ID)).toBe(28);

    const couch = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
        { playerId: 3, kind: 'ai', nation: 'incas', team: 2, difficulty: 'normal' },
      ],
    });
    expect(couch.getHousingCap(1)).toBe(28);
    expect(countAliveByOwner(couch, 1)).toBe(28);
    expect(couch.getHousingCap(2)).toBe(28);
    expect(countAliveByOwner(couch, 2)).toBe(28);

    const c1 = createCampaignMatch('c1_beginning');
    expect(c1.getHousingCap(1)).toBe(28);
    expect(countAliveByOwner(c1, 1)).toBe(28);

    const c2 = createCampaignMatch('c2_neighbor_gate');
    expect(c2.getHousingCap(1)).toBe(28);
    expect(countAliveByOwner(c2, 1)).toBe(28);
  });

  test('completing a SmallResidence spawns 10 settlers gradually from its doorway, uses 0 Tools, supports pause/resume, and closes its door', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle,
    )!;
    const toolsBefore = loop.economy.getResource(ResourceType.Tools, PLAYER_ID);

    const site = addBuilding(loop, BuildingType.SmallResidence, castle.x + 5, castle.y, PLAYER_ID, 0.5);
    loop.constructionManager.registerSite(site.index, site.kind, site.x, site.y, PLAYER_ID, loop.map);
    stepTicks(loop, 1);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(28);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);

    const beforeIds = new Set(loop.unitManager.getAliveUnits().map((u) => u.id));
    loop.constructionManager.removeSite(site.index);
    site.constructionProgress = 1.0;

    // Tick 1: housingCap jumps to 38, population still 28, production started (0 Tools consumed, 0 workers assigned)
    stepTicks(loop, 1);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(38);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);
    expect(site.activelyProducing).toBe(true);
    expect(site.housingPendingSettlers).toBe(10);
    expect(site.productionProgress).toBeGreaterThan(0);
    expect(site.assignedSettlers).toHaveLength(0);
    expect(loop.economy.getResource(ResourceType.Tools, PLAYER_ID)).toBe(toolsBefore);

    // After SMALL_RESIDENCE_SPAWN_TICKS (6 total ticks): exactly 1 settler has emerged and door is open
    stepTicks(loop, SMALL_RESIDENCE_SPAWN_TICKS - 1);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(29);
    expect(site.housingPendingSettlers).toBe(9);
    expect(site.doorOpenTimer ?? 0).toBeGreaterThan(0);

    const firstSettler = loop.unitManager
      .getAliveUnits()
      .find((u) => u.ownerId === PLAYER_ID && !beforeIds.has(u.id))!;
    expect(firstSettler.kind).toBe(UnitKind.Settler);
    expect(Pathfinder.isPassable(loop.map, Math.floor(firstSettler.x), Math.floor(firstSettler.y))).toBe(true);
    expect(Math.hypot(firstSettler.x - site.x, firstSettler.y - site.y)).toBeLessThanOrEqual(4);

    // Pausing freezes spawning across 12 ticks
    site.isActive = false;
    stepTicks(loop, 12);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(29);
    expect(site.housingPendingSettlers).toBe(9);
    expect(site.activelyProducing).toBe(false);

    // Resuming finishes all 10 settlers, clears progress, and closes door within 6 ticks
    site.isActive = true;
    stepTicks(loop, 9 * SMALL_RESIDENCE_SPAWN_TICKS);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(38);
    expect(site.housingPendingSettlers).toBe(0);
    expect(site.productionProgress).toBe(0);
    expect(site.activelyProducing).toBe(false);

    const allSpawned = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === PLAYER_ID && !beforeIds.has(u.id));
    expect(allSpawned).toHaveLength(10);
    for (const u of allSpawned) {
      expect(u.kind).toBe(UnitKind.Settler);
      expect(Pathfinder.isPassable(loop.map, Math.floor(u.x), Math.floor(u.y))).toBe(true);
    }

    stepTicks(loop, 6);
    expect(site.doorOpenTimer).toBe(0);
    expect(site.doorOpenProgress).toBe(0);
  });

  test('building a 2nd SmallResidence B while A is full spawns all 10 new settlers specifically from B', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle,
    )!;
    const resA = addBuilding(loop, BuildingType.SmallResidence, castle.x + 5, castle.y, PLAYER_ID, 1.0);
    loop.syncHousingPopulation('immediate');
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(38);

    const beforeIds = new Set(loop.unitManager.getAliveUnits().map((u) => u.id));
    const resB = addBuilding(loop, BuildingType.SmallResidence, castle.x + 5, castle.y + 6, PLAYER_ID, 1.0);

    stepTicks(loop, 1);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(48);
    expect(resA.activelyProducing).toBe(false);
    expect(resB.activelyProducing).toBe(true);
    expect(resB.housingPendingSettlers).toBe(10);

    stepTicks(loop, SMALL_RESIDENCE_SPAWN_TICKS - 1);
    const newlySpawned = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === PLAYER_ID && !beforeIds.has(u.id));
    expect(newlySpawned).toHaveLength(1);
    expect(Math.hypot(newlySpawned[0].x - resB.x, newlySpawned[0].y - resB.y)).toBeLessThanOrEqual(4);
    expect(Math.hypot(newlySpawned[0].x - resA.x, newlySpawned[0].y - resA.y)).toBeGreaterThan(2);
  });

  test('completing a MediumResidence immediately adds +30 housing and gradually spawns 1 settler per 5 ticks', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle,
    )!;
    const beforeCap = loop.getHousingCap(PLAYER_ID);

    addBuilding(loop, BuildingType.MediumResidence, castle.x + 5, castle.y + 4, PLAYER_ID, 1.0);
    stepTicks(loop, 1);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(beforeCap + 30);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);

    stepTicks(loop, MEDIUM_RESIDENCE_SPAWN_TICKS - 1);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(29);

    stepTicks(loop, 29 * MEDIUM_RESIDENCE_SPAWN_TICKS);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(58);
  });

  test('demolishing a SmallResidence lowers cap and trims excess civilians safely (both full and mid-production)', () => {
    const map = makeFlatMap(32, 32);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.economy.resources[ResourceType.Wood] = 20;

    addBuilding(loop, BuildingType.Castle, 10, 10, 1, 1.0);
    const small = addBuilding(loop, BuildingType.SmallResidence, 16, 10, 1, 1.0);
    const wc = addBuilding(loop, BuildingType.Woodcutter, 12, 16, 1, 1.0);
    const site = addBuilding(loop, BuildingType.Sawmill, 18, 16, 1, 0.2);
    const cSite = loop.constructionManager.registerSite(site.index, site.kind, site.x, site.y, 1, map);

    loop.syncHousingPopulation('immediate');
    expect(loop.getHousingCap(1)).toBe(38);
    expect(countAliveByOwner(loop, 1)).toBe(38);

    const alive = loop.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    for (let i = 0; i < 5; i++) {
      alive[i].kind = UnitKind.Swordsman;
    }
    const worker = alive[5];
    worker.assignedBuilding = wc.index;
    wc.assignedSettlers.push(worker.id);

    const builder = alive[6];
    builder.constructionRole = 'builder';
    builder.constructionTargetSite = cSite.buildingIndex;
    cSite.builderAssigned = builder.id;

    const carrier = alive[7];
    carrier.carrying = { resource: ResourceType.Wood, amount: 2 };
    carrier.state = UnitState.Moving;

    const logItemsBefore = loop.economy.logistics.getItems().length;
    const dem = loop.economy.demolishBuilding(small.index);
    expect(dem.ok).toBe(true);
    const res = loop.syncHousingPopulation('trim_only');
    expect(res.removed).toBe(10);
    expect(loop.getHousingCap(1)).toBe(28);
    expect(countAliveByOwner(loop, 1)).toBe(28);
    expect(loop.unitManager.getAliveUnits().filter((u) => u.ownerId === 1 && u.canFight())).toHaveLength(5);
    expect(wc.assignedSettlers).toContain(worker.id);
    expect(cSite.builderAssigned).toBe(builder.id);
    expect(carrier.carrying?.resource).toBe(ResourceType.Wood);
    expect(loop.economy.logistics.getItems().length).toBeGreaterThanOrEqual(logItemsBefore);

    // Mid-production demolish at 31/38 trims only 3 back to 28/28
    const midHouse = addBuilding(loop, BuildingType.SmallResidence, 16, 10, 1, 1.0);
    stepTicks(loop, 3 * SMALL_RESIDENCE_SPAWN_TICKS);
    expect(countAliveByOwner(loop, 1)).toBe(31);
    expect(loop.getHousingCap(1)).toBe(38);
    loop.economy.demolishBuilding(midHouse.index);
    const midTrim = loop.syncHousingPopulation('trim_only');
    expect(midTrim.removed).toBe(3);
    expect(countAliveByOwner(loop, 1)).toBe(28);
    expect(loop.getHousingCap(1)).toBe(28);

    // Forced cleanup of carrying/builder/worker when ONLY those + soldiers remain
    const loop2 = new GameLoop(makeFlatMap(32, 32));
    addBuilding(loop2, BuildingType.Castle, 10, 10, 1, 1.0);
    const res2 = addBuilding(loop2, BuildingType.SmallResidence, 16, 10, 1, 1.0);
    const wc2 = addBuilding(loop2, BuildingType.Woodcutter, 12, 16, 1, 1.0);
    const s2 = addBuilding(loop2, BuildingType.Sawmill, 18, 16, 1, 0.2);
    const cs2 = loop2.constructionManager.registerSite(s2.index, s2.kind, s2.x, s2.y, 1, loop2.map);
    loop2.syncHousingPopulation('immediate');
    const u2 = loop2.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    for (let i = 0; i < 28; i++) {
      u2[i].kind = UnitKind.Swordsman;
    }
    const c2 = u2[28];
    c2.carrying = { resource: ResourceType.Stone, amount: 1 };
    c2.state = UnitState.Moving;
    const b2 = u2[29];
    b2.constructionRole = 'builder';
    b2.constructionTargetSite = cs2.buildingIndex;
    cs2.builderAssigned = b2.id;
    const w2 = u2[30];
    w2.assignedBuilding = wc2.index;
    wc2.assignedSettlers.push(w2.id);

    const stonesBefore = loop2.economy.logistics
      .getItems()
      .filter((it) => it.type === ResourceType.Stone).length;
    loop2.economy.demolishBuilding(res2.index);
    const trim2 = loop2.syncHousingPopulation('trim_only');
    expect(trim2.removed).toBe(10);
    expect(countAliveByOwner(loop2, 1)).toBe(28);
    expect(loop2.unitManager.getAliveUnits().filter((u) => u.canFight())).toHaveLength(28);
    expect(wc2.assignedSettlers).toHaveLength(0);
    expect(wc2.activelyProducing).toBe(false);
    expect(cs2.builderAssigned).toBeNull();
    expect(
      loop2.economy.logistics.getItems().filter((it) => it.type === ResourceType.Stone).length,
    ).toBeGreaterThanOrEqual(stonesBefore + 1);
  });

  test('never deletes soldiers even if combat army alone exceeds housing cap', () => {
    const loop = new GameLoop(makeFlatMap(32, 32));
    addBuilding(loop, BuildingType.Castle, 10, 10, 1, 1.0);
    for (let i = 0; i < 32; i++) {
      const s = loop.unitManager.spawnUnit(UnitKind.Swordsman, 12, 12);
      s.ownerId = 1;
    }
    const res = loop.syncHousingPopulation('trim_only');
    expect(res.removed).toBe(0);
    expect(countAliveByOwner(loop, 1)).toBe(32);
  });

  test('destroying a Residence via damage immediately drops housingCap and trims excess civilians on tick', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle,
    )!;
    const house = addBuilding(loop, BuildingType.SmallResidence, castle.x + 5, castle.y, PLAYER_ID, 1.0);
    stepTicks(loop, 10 * SMALL_RESIDENCE_SPAWN_TICKS);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(38);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(38);

    loop.economy.damageBuilding(house.index, house.maxHp + 50);
    expect(house.hp).toBe(0);
    expect(house.destructionTimer).toBe(5.0);

    stepTicks(loop, 1);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(28);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);
  });

  test('combat death gradually spawns a replacement free Settler from Castle over CASTLE_RESPAWN_TICKS', () => {
    const loop = createRomanSkirmish();
    const soldier = loop.unitManager
      .getAliveUnits()
      .find((u) => u.ownerId === PLAYER_ID && u.canFight())!;
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);

    soldier.takeDamage(9999);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(27);

    stepTicks(loop, CASTLE_RESPAWN_TICKS - 1);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(27);

    stepTicks(loop, 1);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(28);
    expect(loop.getHousingCap(PLAYER_ID)).toBe(28);
  });

  test('2P Couch Co-op gradually grows seat 2 to 38/38 while leaving seat 1 and AI seat 3 untouched', () => {
    const loop = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
        { playerId: 3, kind: 'ai', nation: 'incas', team: 2, difficulty: 'normal' },
      ],
    });
    const p2Castle = loop.economy.buildings.find(
      (b) => b.ownerId === 2 && b.kind === BuildingType.Castle,
    )!;
    const p3Castle = loop.economy.buildings.find(
      (b) => b.ownerId === 3 && b.kind === BuildingType.Castle,
    )!;
    const aiCountBefore = countAliveByOwner(loop, 3);

    addBuilding(loop, BuildingType.SmallResidence, p2Castle.x + 4, p2Castle.y, 2, 1.0);
    addBuilding(loop, BuildingType.SmallResidence, p3Castle.x - 4, p3Castle.y, 3, 1.0);
    stepTicks(loop, 1);
    expect(countAliveByOwner(loop, 2)).toBe(28);

    stepTicks(loop, 10 * SMALL_RESIDENCE_SPAWN_TICKS);
    expect(countAliveByOwner(loop, 1)).toBe(28);
    expect(countAliveByOwner(loop, 2)).toBe(38);
    expect(countAliveByOwner(loop, 3)).toBe(aiCountBefore);
  });

  test('headless GameLoop with no Castle or Residence does not touch units', () => {
    const loop = new GameLoop(makeFlatMap(20, 20));
    loop.state.isPaused = false;
    const geo = loop.unitManager.spawnUnit(UnitKind.Geologist, 10, 10);
    geo.ownerId = 1;

    stepTicks(loop, 1);
    expect(loop.unitManager.getAliveUnits()).toHaveLength(1);
    expect(loop.unitManager.getAliveUnits()[0].id).toBe(geo.id);
  });

  test('save/load preserves mid-production Residence state and resumes gradual spawning (plus legacy under-cap saves)', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle,
    )!;
    addBuilding(loop, BuildingType.SmallResidence, castle.x + 5, castle.y, PLAYER_ID, 1.0);
    stepTicks(loop, 3 * SMALL_RESIDENCE_SPAWN_TICKS + 2);
    expect(countAliveByOwner(loop, PLAYER_ID)).toBe(31);
    expect(loop.save(0, 'romans')).toBe(true);

    const restored = new GameLoop(new GameMap(16, 16));
    expect(restored.load(0)).toBe(true);
    restored.state.isPaused = false;
    expect(restored.getHousingCap(PLAYER_ID)).toBe(38);
    expect(countAliveByOwner(restored, PLAYER_ID)).toBe(31);
    const restoredHouse = restored.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.SmallResidence,
    )!;
    expect(restoredHouse.housingPendingSettlers).toBe(7);

    stepTicks(restored, SMALL_RESIDENCE_SPAWN_TICKS - 2);
    expect(countAliveByOwner(restored, PLAYER_ID)).toBe(32);
    stepTicks(restored, 6 * SMALL_RESIDENCE_SPAWN_TICKS);
    expect(countAliveByOwner(restored, PLAYER_ID)).toBe(38);

    // Legacy under-cap save (21/28) restores at 21/28 and refills gradually
    const legacy = createRomanSkirmish();
    const settlers = legacy.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === PLAYER_ID && u.kind === UnitKind.Settler);
    for (let i = 0; i < 7; i++) {
      const idx = legacy.unitManager.units.findIndex((x) => x.id === settlers[i].id);
      if (idx !== -1) legacy.unitManager.units.splice(idx, 1);
    }
    expect(legacy.save(0, 'romans')).toBe(true);

    const restoredLegacy = new GameLoop(new GameMap(16, 16));
    expect(restoredLegacy.load(0)).toBe(true);
    restoredLegacy.state.isPaused = false;
    expect(countAliveByOwner(restoredLegacy, PLAYER_ID)).toBe(21);
    stepTicks(restoredLegacy, CASTLE_RESPAWN_TICKS);
    expect(countAliveByOwner(restoredLegacy, PLAYER_ID)).toBe(22);
    stepTicks(restoredLegacy, 6 * CASTLE_RESPAWN_TICKS);
    expect(countAliveByOwner(restoredLegacy, PLAYER_ID)).toBe(28);
  });

  test('computeHousingProductionInfo reports producing, paused, and idle states accurately', () => {
    const loop = createRomanSkirmish();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle,
    )!;
    const house = addBuilding(loop, BuildingType.SmallResidence, castle.x + 5, castle.y, PLAYER_ID, 1.0);

    // Full -> idle
    expect(computeHousingProductionInfo(house, 38, 38, 0.4)).toEqual({
      activityState: 'idle',
      progress: 0,
      nextReadySeconds: null,
      remainingSettlers: 0,
    });

    // Producing after 2 ticks
    stepTicks(loop, 2);
    const prod = computeHousingProductionInfo(house, 28, 38, 0.4);
    expect(prod?.activityState).toBe('producing');
    expect(prod?.remainingSettlers).toBe(10);
    expect(prod?.progress).toBeCloseTo(2 / SMALL_RESIDENCE_SPAWN_TICKS, 5);
    expect(prod?.nextReadySeconds).toBeCloseTo((SMALL_RESIDENCE_SPAWN_TICKS - 2) * 0.4, 5);

    // Game paused hides ETA while remaining producing
    expect(computeHousingProductionInfo(house, 28, 38, 0.4, true)?.nextReadySeconds).toBeNull();

    // Building paused reports paused with null ETA
    house.isActive = false;
    const paused = computeHousingProductionInfo(house, 28, 38, 0.4);
    expect(paused?.activityState).toBe('paused');
    expect(paused?.remainingSettlers).toBe(10);
    expect(paused?.nextReadySeconds).toBeNull();
  });
});
