import { BuildingType, RESOURCE_COUNT, ResourceType, buildingInputs, buildingOutputs, garrisonRoleLimits } from '../../economy/types';
import { GUARD_TOWER_INFLUENCE_RADIUS, getBuildingInfluenceRadius } from '../BuildCapabilities';
import { createCampaignMatch } from '../CampaignMissions';
import { createCouchMatch } from '../CouchMatchSetup';
import { spriteNationKey } from '../../app/AssetManifest';
import { buildingSpriteKey } from '../../iso/BuildingSilhouettes';
import { Economy, getBuildingVisualNation, type BuildingData } from '../Economy';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { Pathfinder } from '../Pathfinder';
import {
  MAX_SOLDIER_RANK,
  SOLDIER_RANK_SPECS,
  buildCastlePromotionGroups,
  computeSoldierHitDamage,
  getNextRankPromotionCost,
  promoteCastleSoldier,
} from '../SoldierRanks';
import { ENEMY_ID, PLAYER_ID, createRomanSkirmish } from '../SkirmishSetup';
import { TerritoryManager } from '../TerritoryManager';
import {
  TOWER_ASSAULT_RANGE,
  TOWER_ASSAULT_RANGE_IN_TOWER_RADII,
  callCastleSoldierToTower,
  getBuildingGarrisonBreakdown,
  getTowerSoldierTransferLists,
  launchTowerAssault,
  planTowerAssault,
  sendTowerSoldierToCastle,
  setTowerGarrisonTarget,
  ungarrisonMilitaryBuilding,
} from '../TowerWarfare';
import { Terrain, UnitKind, UnitStance, UnitState } from '../types';
import { collectLiveVisionCircles } from '../../iso/IsoFogMath';

function makeFlatMap(w = 48, h = 48): GameMap {
  const map = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = map.get(x, y)!;
      t.terrain = Terrain.Grass;
      t.elevation = 1;
      t.territory = 0;
    }
  }
  return map;
}

function addBuilding(loop: GameLoop, kind: BuildingType, x: number, y: number, ownerId: number): BuildingData {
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
    garrisonUnitIds: [] as number[],
  };
  loop.economy.buildings.push(b);
  return b;
}

function stationSoldier(loop: GameLoop, b: ReturnType<typeof addBuilding>, kind: UnitKind, rank = 0) {
  const u = loop.unitManager.spawnUnit(kind, b.x, b.y);
  u.ownerId = b.ownerId;
  u.rank = rank;
  u.hp = u.getMaxHp();
  u.stance = UnitStance.Defensive;
  loop.economy.garrisonUnit(b.index, u.id);
  u.garrison(b.index);
  return u;
}

describe('Settlers II × IV Hybrid Tower Warfare', () => {
  test('defines 5 distinct soldier ranks with escalating stats, abilities, and Gold-only + General-drink costs', () => {
    expect(MAX_SOLDIER_RANK).toBe(4);
    expect(SOLDIER_RANK_SPECS).toHaveLength(5);

    for (let r = 1; r <= MAX_SOLDIER_RANK; r++) {
      const prev = SOLDIER_RANK_SPECS[r - 1];
      const cur = SOLDIER_RANK_SPECS[r];
      expect(cur.swordsman.maxHp).toBeGreaterThan(prev.swordsman.maxHp);
      expect(cur.swordsman.attackDamage).toBeGreaterThan(prev.swordsman.attackDamage);
      expect(cur.swordsman.attackInterval).toBeLessThan(prev.swordsman.attackInterval);
      expect(cur.swordsman.armorReduction).toBeGreaterThan(prev.swordsman.armorReduction);
      expect(cur.bowman.maxHp).toBeGreaterThan(prev.bowman.maxHp);
      expect(cur.bowman.attackDamage).toBeGreaterThan(prev.bowman.attackDamage);
      expect(cur.bowman.attackRange).toBeGreaterThan(prev.bowman.attackRange);
      expect(cur.visualScale).toBeGreaterThan(prev.visualScale);

      const cost = getNextRankPromotionCost(r - 1, 'romans');
      if (r < 4) {
        expect(cost).toEqual({ gold: r, specialResource: null, specialAmount: 0 });
      } else {
        expect(cost).toEqual({ gold: 4, specialResource: ResourceType.Wine, specialAmount: 2 });
      }
    }
    expect(getNextRankPromotionCost(3, 'vikings')).toEqual({
      gold: 4,
      specialResource: ResourceType.Mead,
      specialAmount: 2,
    });
    expect(getNextRankPromotionCost(3, 'incas')).toEqual({
      gold: 4,
      specialResource: ResourceType.Tequila,
      specialAmount: 2,
    });
    expect(getNextRankPromotionCost(4)).toBeNull();
    expect(SOLDIER_RANK_SPECS[4].duelVictoryHeal).toBe(30);
    expect(SOLDIER_RANK_SPECS[4].bowman.doubleShotChance).toBeGreaterThan(0);

    // Deterministic hit damage respects armor reduction
    const loop = new GameLoop(makeFlatMap(16, 16));
    const gen = loop.unitManager.spawnUnit(UnitKind.Swordsman, 2, 2);
    gen.rank = 4;
    const recruit = loop.unitManager.spawnUnit(UnitKind.Swordsman, 3, 2);
    recruit.rank = 0;

    const hitVsRecruit = computeSoldierHitDamage(gen, recruit, 1);
    const hitVsGeneral = computeSoldierHitDamage(recruit, gen, 1);
    expect(hitVsRecruit.damage).toBeGreaterThanOrEqual(62);
    expect(hitVsGeneral.damage).toBeLessThan(22);
  });

  test('promotes stationed soldiers strictly inside the starting Castle using Gold (0->3) and Gold + Wine for General (3->4) from the Castle warehouse', () => {
    const loop = new GameLoop(makeFlatMap(32, 32));
    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const yard = addBuilding(loop, BuildingType.StorageYard, 14, 10, 1);
    const tower = addBuilding(loop, BuildingType.GuardTower, 16, 10, 1);
    const castleSw = stationSoldier(loop, castle, UnitKind.Swordsman, 0);
    const towerSw = stationSoldier(loop, tower, UnitKind.Swordsman, 0);

    // Fails inside a GuardTower even with plenty of Gold & Wine in Castle warehouse
    loop.economy.addResource(ResourceType.Gold, 15, 1);
    loop.economy.addResource(ResourceType.Wine, 2, 1);
    loop.economy.depositBuildingInput(castle, ResourceType.Gold, 15);
    loop.economy.depositBuildingInput(castle, ResourceType.Wine, 2);
    expect(promoteCastleSoldier(loop.economy, loop.unitManager, tower.index, 1, UnitKind.Swordsman, 0, 'romans').ok).toBe(false);
    expect(towerSw.rank).toBe(0);

    // Fails when Gold exists only in global stock or inside a separate StorageYard (not Castle)
    castle.inputBuffer[ResourceType.Gold] = 0;
    castle.inputBuffer[ResourceType.Wine] = 0;
    loop.economy.depositBuildingInput(yard, ResourceType.Gold, 5);
    loop.economy.depositBuildingInput(yard, ResourceType.Wine, 2);
    expect(promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Swordsman, 0, 'romans').ok).toBe(false);
    expect(castleSw.rank).toBe(0);
    expect(loop.economy.getWarehouseStored(yard, ResourceType.Gold)).toBe(5);
    expect(loop.economy.getResource(ResourceType.Gold, 1)).toBe(15);

    // Ranks 0 -> 1 -> 2 -> 3 require ONLY Gold physically stored in Castle (even with 0 Wine)
    loop.economy.depositBuildingInput(castle, ResourceType.Gold, 15);
    loop.economy.removeResource(ResourceType.Wine, 2, 1);
    for (let r = 0; r < 3; r++) {
      const res = promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Swordsman, r, 'romans');
      expect(res.ok).toBe(true);
      expect(res.newRank).toBe(r + 1);
    }
    expect(castleSw.rank).toBe(3);
    expect(loop.economy.getWarehouseStored(castle, ResourceType.Gold)).toBe(9); // 15 - (1+2+3)
    expect(loop.economy.getResource(ResourceType.Gold, 1)).toBe(9);
    expect(loop.economy.getWarehouseStored(yard, ResourceType.Gold)).toBe(5);

    // Final rank 3 -> 4 (General) fails if Wine is only in StorageYard / global stock
    loop.economy.addResource(ResourceType.Wine, 2, 1);
    expect(promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Swordsman, 3, 'romans').ok).toBe(false);
    expect(castleSw.rank).toBe(3);
    expect(loop.economy.getWarehouseStored(castle, ResourceType.Gold)).toBe(9);

    // Once 2 Wine is stored inside Castle warehouse, General promotion succeeds
    loop.economy.depositBuildingInput(castle, ResourceType.Wine, 2);
    const finalRes = promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Swordsman, 3, 'romans');
    expect(finalRes.ok).toBe(true);
    expect(finalRes.newRank).toBe(4);
    expect(castleSw.rank).toBe(4);
    expect(castleSw.hp).toBe(400);
    expect(loop.economy.getWarehouseStored(castle, ResourceType.Gold)).toBe(5); // 9 - 4
    expect(loop.economy.getResource(ResourceType.Gold, 1)).toBe(5);
    expect(loop.economy.getWarehouseStored(castle, ResourceType.Wine)).toBe(0);
    expect(loop.economy.getResource(ResourceType.Wine, 1)).toBe(0);

    // Cannot promote past Rank 4
    expect(promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Swordsman, 4, 'romans').ok).toBe(false);

    // Rank 0 -> 1 still succeeds with 0 Wine/Beer as long as Gold is in Castle warehouse
    stationSoldier(loop, castle, UnitKind.Bowman, 0);
    expect(promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Bowman, 0, 'romans').ok).toBe(true);
    expect(loop.economy.getWarehouseStored(castle, ResourceType.Gold)).toBe(4);
    expect(loop.economy.getResource(ResourceType.Gold, 1)).toBe(4);
  });

  test('buildCastlePromotionGroups always emits all 5 numbered tiers for Swordsmen and Bowmen with affordability', () => {
    const groups = buildCastlePromotionGroups(
      [
        { kind: 'swordsman', rank: 0, count: 3 },
        { kind: 'bowman', rank: 3, count: 1 },
      ],
      4,
      1,
      'romans',
    );
    expect(groups).toHaveLength(10);
    expect(groups.slice(0, 5).map((g) => [g.kind, g.rank, g.level])).toEqual([
      ['swordsman', 0, 1],
      ['swordsman', 1, 2],
      ['swordsman', 2, 3],
      ['swordsman', 3, 4],
      ['swordsman', 4, 5],
    ]);
    expect(groups.slice(5).map((g) => [g.kind, g.rank, g.level])).toEqual([
      ['bowman', 0, 1],
      ['bowman', 1, 2],
      ['bowman', 2, 3],
      ['bowman', 3, 4],
      ['bowman', 4, 5],
    ]);

    expect(groups[0]).toMatchObject({
      kind: 'swordsman',
      rank: 0,
      level: 1,
      count: 3,
      nextRank: 1,
      goldCost: 1,
      specialResource: null,
      specialCost: 0,
      canAfford: true,
    });
    expect(groups[1]).toMatchObject({
      kind: 'swordsman',
      rank: 1,
      level: 2,
      count: 0,
      nextRank: 2,
      goldCost: 2,
      canAfford: false,
    });
    expect(groups[8]).toMatchObject({
      kind: 'bowman',
      rank: 3,
      level: 4,
      count: 1,
      nextRank: 4,
      goldCost: 4,
      specialResource: ResourceType.Wine,
      specialCost: 2,
      canAfford: false,
    });
    expect(groups[4]).toMatchObject({ kind: 'swordsman', rank: 4, level: 5, nextRank: null, canAfford: false });
    expect(groups[9]).toMatchObject({ kind: 'bowman', rank: 4, level: 5, nextRank: null, canAfford: false });

    const withWine = buildCastlePromotionGroups(
      [{ kind: 'bowman', rank: 3, count: 1 }],
      4,
      2,
      'romans',
    );
    expect(withWine[8]).toMatchObject({ canAfford: true });
  });

  test('starts with zero loose soldiers on the meadow in Skirmish, Couch, and Campaign modes', () => {
    const skirmish = createRomanSkirmish();
    const skirmishLoose = skirmish.unitManager.getAliveUnits().filter((u) => u.canFight() && !u.isGarrisoned());
    expect(skirmishLoose).toHaveLength(0);
    expect(skirmish.economy.getResource(ResourceType.Beer, PLAYER_ID)).toBe(0);

    const couch = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'normal' },
      ],
    });
    const couchLoose = couch.unitManager.getAliveUnits().filter((u) => u.canFight() && !u.isGarrisoned());
    expect(couchLoose).toHaveLength(0);

    const ch1 = createCampaignMatch('c1_beginning');
    const ch2 = createCampaignMatch('c2_neighbor_gate');
    expect(ch1.unitManager.getAliveUnits().filter((u) => u.canFight() && !u.isGarrisoned())).toHaveLength(0);
    expect(ch2.unitManager.getAliveUnits().filter((u) => u.canFight() && !u.isGarrisoned())).toHaveLength(0);
  });

  test('GuardTower auto-staffs from Castle and enforces 3 Swordsmen + 2 Bowmen role limits', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);

    const limits = garrisonRoleLimits(BuildingType.GuardTower);
    expect(limits).toEqual({ maxSwordsmen: 3, maxBowmen: 2, total: 5 });

    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    for (let i = 0; i < 4; i++) stationSoldier(loop, castle, UnitKind.Swordsman, 0);
    for (let i = 0; i < 3; i++) stationSoldier(loop, castle, UnitKind.Bowman, 0);

    const tower = addBuilding(loop, BuildingType.GuardTower, 18, 10, 1);

    // Default target: 1 Swordsman auto-staffs from Castle
    for (let t = 0; t < 160; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);
    let br = getBuildingGarrisonBreakdown(tower, loop.unitManager);
    expect(br.swordsmen).toHaveLength(1);
    expect(br.bowmen).toHaveLength(0);

    // Raise desired staffing above role caps -> clamped to 3 Swordsmen + 2 Bowmen
    setTowerGarrisonTarget(loop.economy, loop.unitManager, map, tower.index, 1, 9, 9);
    expect(tower.desiredSwordsmen).toBe(3);
    expect(tower.desiredBowmen).toBe(2);

    for (let t = 0; t < 200; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);
    br = getBuildingGarrisonBreakdown(tower, loop.unitManager);
    expect(br.swordsmen).toHaveLength(3);
    expect(br.bowmen).toHaveLength(2);

    // Lower desired staffing to 1 Swordsman + 0 Bowmen -> surplus soldiers return to Castle
    setTowerGarrisonTarget(loop.economy, loop.unitManager, map, tower.index, 1, 1, 0);
    for (let t = 0; t < 220; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);
    br = getBuildingGarrisonBreakdown(tower, loop.unitManager);
    expect(br.swordsmen).toHaveLength(1);
    expect(br.bowmen).toHaveLength(0);
    expect(castle.garrisonUnitIds!.length).toBe(6);
  });

  test('Settlers II multi-tower assault keeps at least 1 defender in every source tower', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const t1 = addBuilding(loop, BuildingType.GuardTower, 14, 18, 1);
    const t2 = addBuilding(loop, BuildingType.GuardTower, 16, 24, 1);
    const enemy = addBuilding(loop, BuildingType.GuardTower, 24, 20, ENEMY_ID);

    stationSoldier(loop, t1, UnitKind.Swordsman, 0);
    stationSoldier(loop, t1, UnitKind.Swordsman, 0);
    stationSoldier(loop, t1, UnitKind.Swordsman, 0);
    stationSoldier(loop, t2, UnitKind.Swordsman, 0);
    stationSoldier(loop, t2, UnitKind.Swordsman, 0);
    stationSoldier(loop, enemy, UnitKind.Swordsman, 0);

    const plan = planTowerAssault(loop.economy, loop.unitManager, loop.diplomacy, 1, enemy.index);
    expect(plan.sourceTowerCount).toBe(2);
    // t1: 3-1=2, t2: 2-1=1 => maxAttackers = 3
    expect(plan.maxAttackers).toBe(3);

    const res = launchTowerAssault(loop.economy, loop.unitManager, map, loop.diplomacy, 1, enemy.index, 3);
    expect(res.ok).toBe(true);
    expect(res.dispatchedCount).toBe(3);
    expect(t1.garrisonUnitIds!.length).toBeGreaterThanOrEqual(1);
    expect(t2.garrisonUnitIds!.length).toBeGreaterThanOrEqual(1);
  });

  test('enforces 1:1 Swordsman duels, fires arrows only with Bowmen, captures tower, and returns survivors', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    // Part A: zero Bowmen => zero tower arrows fired even with attackers outside
    const emptyBowTower = addBuilding(loop, BuildingType.GuardTower, 24, 20, 2);
    const defSw = stationSoldier(loop, emptyBowTower, UnitKind.Swordsman, 0);
    const atk1 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 21, 20);
    atk1.ownerId = 1;
    atk1.rank = 4;
    atk1.hp = atk1.getMaxHp();
    atk1.assaultTargetBuildingIndex = emptyBowTower.index;

    let arrowsWithNoBowman = 0;
    for (let t = 0; t < 50; t++) {
      loop.state.ticks++;
      loop.tickPlayerDefenseAndHealing();
      arrowsWithNoBowman += loop.drainTowerProjectiles().length;
    }
    expect(arrowsWithNoBowman).toBe(0);
    expect(defSw.isAlive()).toBe(true);

    // Part B: add a Bowman + 2nd attacker -> elevated arrows fire, strict 1:1 duel, capture & return
    const p1Tower = addBuilding(loop, BuildingType.GuardTower, 16, 20, 1);
    stationSoldier(loop, p1Tower, UnitKind.Swordsman, 0);
    stationSoldier(loop, emptyBowTower, UnitKind.Bowman, 0);
    const atk2 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 20, 21);
    atk2.ownerId = 1;
    atk2.homeBuildingIndex = p1Tower.index;
    atk2.assaultTargetBuildingIndex = emptyBowTower.index;
    atk1.homeBuildingIndex = p1Tower.index;

    let arrowsWithBowman = 0;
    let maxSimultaneousDuelists = 0;
    for (let t = 0; t < 500; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      arrowsWithBowman += loop.drainTowerProjectiles().length;
      const activeAttackers = [atk1, atk2].filter((a) => a.isAlive() && a.duelPartnerId !== null);
      if (activeAttackers.length > maxSimultaneousDuelists) {
        maxSimultaneousDuelists = activeAttackers.length;
      }
      if (emptyBowTower.ownerId === 1) break;
    }

    expect(arrowsWithBowman).toBeGreaterThan(0);
    expect(maxSimultaneousDuelists).toBe(1); // Strict 1:1 duel against 1 defending Swordsman
    expect(emptyBowTower.ownerId).toBe(1);
    expect(defSw.isAlive()).toBe(false);
  });

  test('Roman wine chain runs in 2 steps: Vineyard -> Grapes -> Winery -> Wine', () => {
    expect(buildingInputs(BuildingType.Vineyard)).toEqual([]);
    expect(buildingOutputs(BuildingType.Vineyard)).toEqual([
      { resource: ResourceType.Grapes, amount: 1 },
    ]);
    expect(buildingInputs(BuildingType.Winery)).toEqual([
      { resource: ResourceType.Grapes, amount: 1 },
    ]);
    expect(buildingOutputs(BuildingType.Winery)).toEqual([
      { resource: ResourceType.Wine, amount: 1 },
    ]);
  });

  test('sendTowerSoldierToCastle sends only the exact selected soldier and prevents immediate auto-refill', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);

    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const reserve = stationSoldier(loop, castle, UnitKind.Swordsman, 0);

    const tower = addBuilding(loop, BuildingType.GuardTower, 18, 10, 1);
    tower.desiredSwordsmen = 3;
    tower.desiredBowmen = 0;
    const general = stationSoldier(loop, tower, UnitKind.Swordsman, 4);
    const sergeant = stationSoldier(loop, tower, UnitKind.Swordsman, 2);
    const recruit = stationSoldier(loop, tower, UnitKind.Swordsman, 0);

    const listsBefore = getTowerSoldierTransferLists(tower, loop.economy, loop.unitManager);
    expect(listsBefore.hasCastleSpace).toBe(true);
    expect(listsBefore.towerSoldiers.map((s) => s.id)).toEqual([general.id, sergeant.id, recruit.id]);
    expect(listsBefore.castleReserveSoldiers.map((s) => s.id)).toEqual([reserve.id]);

    const res = sendTowerSoldierToCastle(loop.economy, loop.unitManager, map, tower.index, 1, sergeant.id);
    expect(res.ok).toBe(true);
    expect(res.unitId).toBe(sergeant.id);
    expect(res.territoryChanged).toBe(true);
    expect(tower.garrisonUnitIds).toEqual([general.id, recruit.id]);
    expect(tower.desiredSwordsmen).toBe(2);
    expect(tower.desiredBowmen).toBe(0);
    expect(sergeant.garrisonTargetBuildingIndex).toBe(castle.index);

    // Tick so sergeant reaches Castle — reserve must stay in Castle, no replacement dispatched
    for (let t = 0; t < 200; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(tower.garrisonUnitIds).toEqual(expect.arrayContaining([general.id, recruit.id]));
    expect(tower.garrisonUnitIds).toHaveLength(2);
    expect(castle.garrisonUnitIds).toEqual(expect.arrayContaining([reserve.id, sergeant.id]));
    expect(castle.garrisonUnitIds).toHaveLength(2);
  });

  test('callCastleSoldierToTower summons exact soldier into GuardTower and Fortress and enforces role caps', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);

    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const castleGeneral = stationSoldier(loop, castle, UnitKind.Swordsman, 4);
    const castlePrivate = stationSoldier(loop, castle, UnitKind.Swordsman, 1);
    const castleBowman = stationSoldier(loop, castle, UnitKind.Bowman, 2);
    const extraSwords = [0, 1, 2, 3, 4].map(() => stationSoldier(loop, castle, UnitKind.Swordsman, 0));

    // GuardTower: summon exact lower-rank Private (NOT the General) + Bowman
    const tower = addBuilding(loop, BuildingType.GuardTower, 18, 10, 1);
    tower.desiredSwordsmen = 0;
    tower.desiredBowmen = 0;

    const callPriv = callCastleSoldierToTower(loop.economy, loop.unitManager, map, tower.index, 1, castlePrivate.id);
    expect(callPriv.ok).toBe(true);
    expect(callPriv.unitId).toBe(castlePrivate.id);
    expect(tower.desiredSwordsmen).toBe(1);
    expect(castle.garrisonUnitIds).toContain(castleGeneral.id);
    expect(castle.garrisonUnitIds).not.toContain(castlePrivate.id);

    const callBow = callCastleSoldierToTower(loop.economy, loop.unitManager, map, tower.index, 1, castleBowman.id);
    expect(callBow.ok).toBe(true);
    expect(tower.desiredBowmen).toBe(1);

    const listsMid = getTowerSoldierTransferLists(tower, loop.economy, loop.unitManager);
    expect(listsMid.towerSoldiers.map((s) => ({ id: s.id, enRoute: s.enRoute }))).toEqual([
      { id: castlePrivate.id, enRoute: true },
      { id: castleBowman.id, enRoute: true },
    ]);

    for (let t = 0; t < 200; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(tower.garrisonUnitIds).toEqual(expect.arrayContaining([castlePrivate.id, castleBowman.id]));
    expect(castle.garrisonUnitIds).toContain(castleGeneral.id);

    // Fill GuardTower to 3 Swordsmen, reject 4th with role_full
    expect(callCastleSoldierToTower(loop.economy, loop.unitManager, map, tower.index, 1, extraSwords[0].id).ok).toBe(true);
    expect(callCastleSoldierToTower(loop.economy, loop.unitManager, map, tower.index, 1, extraSwords[1].id).ok).toBe(true);
    const overTower = callCastleSoldierToTower(loop.economy, loop.unitManager, map, tower.index, 1, extraSwords[2].id);
    expect(overTower.ok).toBe(false);
    expect(overTower.reason).toBe('role_full');

    // Fortress: allow up to 5 Swordsmen, reject 6th with role_full
    const fortress = addBuilding(loop, BuildingType.Fortress, 18, 22, 1);
    fortress.desiredSwordsmen = 0;
    fortress.desiredBowmen = 0;
    const fortRecruits = [0, 1, 2, 3, 4, 5].map(() => stationSoldier(loop, castle, UnitKind.Swordsman, 0));
    for (let i = 0; i < 5; i++) {
      expect(callCastleSoldierToTower(loop.economy, loop.unitManager, map, fortress.index, 1, fortRecruits[i].id).ok).toBe(true);
    }
    const overFort = callCastleSoldierToTower(loop.economy, loop.unitManager, map, fortress.index, 1, fortRecruits[5].id);
    expect(overFort.ok).toBe(false);
    expect(overFort.reason).toBe('role_full');
  });

  test('sendTowerSoldierToCastle redirects an en-route soldier back to Castle and lowers desired count', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);

    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const sw = stationSoldier(loop, castle, UnitKind.Swordsman, 1);
    const tower = addBuilding(loop, BuildingType.GuardTower, 22, 10, 1);
    tower.desiredSwordsmen = 0;
    tower.desiredBowmen = 0;

    expect(callCastleSoldierToTower(loop.economy, loop.unitManager, map, tower.index, 1, sw.id).ok).toBe(true);
    expect(tower.desiredSwordsmen).toBe(1);
    expect(sw.garrisonTargetBuildingIndex).toBe(tower.index);

    const recall = sendTowerSoldierToCastle(loop.economy, loop.unitManager, map, tower.index, 1, sw.id);
    expect(recall.ok).toBe(true);
    expect(recall.territoryChanged).toBe(false);
    expect(tower.desiredSwordsmen).toBe(0);
    expect(sw.garrisonTargetBuildingIndex).toBe(castle.index);

    for (let t = 0; t < 160; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(castle.garrisonUnitIds).toContain(sw.id);
    expect(tower.garrisonUnitIds).toHaveLength(0);
  });

  test('setTowerGarrisonTarget never allows total desired garrison below 1', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    const tower = addBuilding(loop, BuildingType.GuardTower, 18, 10, 1);
    const fortress = addBuilding(loop, BuildingType.Fortress, 24, 10, 1);

    tower.desiredSwordsmen = 1;
    tower.desiredBowmen = 0;
    expect(setTowerGarrisonTarget(loop.economy, loop.unitManager, map, tower.index, 1, 0, 0)).toBe(false);
    expect(tower.desiredSwordsmen).toBe(1);
    expect(tower.desiredBowmen).toBe(0);

    // Role swap via (1,1) -> (0,1) works, then reducing to (0,0) is rejected and preserves (0,1)
    expect(setTowerGarrisonTarget(loop.economy, loop.unitManager, map, tower.index, 1, 1, 1)).toBe(true);
    expect(setTowerGarrisonTarget(loop.economy, loop.unitManager, map, tower.index, 1, 0, 1)).toBe(true);
    expect(setTowerGarrisonTarget(loop.economy, loop.unitManager, map, tower.index, 1, 0, 0)).toBe(false);
    expect(tower.desiredSwordsmen).toBe(0);
    expect(tower.desiredBowmen).toBe(1);

    fortress.desiredSwordsmen = 1;
    fortress.desiredBowmen = 0;
    expect(setTowerGarrisonTarget(loop.economy, loop.unitManager, map, fortress.index, 1, 0, 0)).toBe(false);
    expect(fortress.desiredSwordsmen).toBe(1);
    expect(fortress.desiredBowmen).toBe(0);
  });

  test('tickTowerStaffing never empties a tower during role swap or with legacy 0/0 desired counts', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);

    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    stationSoldier(loop, castle, UnitKind.Bowman, 0);

    const tower = addBuilding(loop, BuildingType.GuardTower, 22, 10, 1);
    tower.desiredSwordsmen = 1;
    tower.desiredBowmen = 0;
    const sw = stationSoldier(loop, tower, UnitKind.Swordsman, 0);

    // Swap from (1, 0) -> (0, 1): Swordsman must remain inside until the Bowman actually arrives
    expect(setTowerGarrisonTarget(loop.economy, loop.unitManager, map, tower.index, 1, 0, 1)).toBe(true);
    for (let t = 0; t < 340; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      expect(getBuildingGarrisonBreakdown(tower, loop.unitManager).total).toBeGreaterThanOrEqual(1);
    }
    const afterSwap = getBuildingGarrisonBreakdown(tower, loop.unitManager);
    expect(afterSwap.bowmen).toHaveLength(1);
    expect(afterSwap.swordsmen).toHaveLength(0);
    expect(castle.garrisonUnitIds).toContain(sw.id);

    // Legacy save with desired = (0, 0) and 2 stationed soldiers releases at most 1 and keeps 1 inside
    const legacyTower = addBuilding(loop, BuildingType.GuardTower, 22, 20, 1);
    legacyTower.desiredSwordsmen = 0;
    legacyTower.desiredBowmen = 0;
    stationSoldier(loop, legacyTower, UnitKind.Swordsman, 0);
    stationSoldier(loop, legacyTower, UnitKind.Bowman, 0);
    for (let t = 0; t < 200; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      expect(getBuildingGarrisonBreakdown(legacyTower, loop.unitManager).total).toBeGreaterThanOrEqual(1);
    }
    expect(getBuildingGarrisonBreakdown(legacyTower, loop.unitManager).total).toBe(1);
  });

  test('sendTowerSoldierToCastle blocks withdrawing the last stationed soldier even when a replacement is en route', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);

    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const castleSw = stationSoldier(loop, castle, UnitKind.Swordsman, 0);

    // GuardTower with 1 stationed Swordsman
    const tower = addBuilding(loop, BuildingType.GuardTower, 22, 10, 1);
    tower.desiredSwordsmen = 1;
    tower.desiredBowmen = 0;
    const soleSw = stationSoldier(loop, tower, UnitKind.Swordsman, 0);

    const blocked = sendTowerSoldierToCastle(loop.economy, loop.unitManager, map, tower.index, 1, soleSw.id);
    expect(blocked).toEqual({ ok: false, reason: 'last_soldier' });
    expect(tower.garrisonUnitIds).toEqual([soleSw.id]);

    // Call replacement from Castle (en route) — sole stationed soldier is STILL blocked, recalling en-route succeeds
    expect(callCastleSoldierToTower(loop.economy, loop.unitManager, map, tower.index, 1, castleSw.id).ok).toBe(true);
    const blockedWithEnRoute = sendTowerSoldierToCastle(
      loop.economy,
      loop.unitManager,
      map,
      tower.index,
      1,
      soleSw.id,
    );
    expect(blockedWithEnRoute).toEqual({ ok: false, reason: 'last_soldier' });
    expect(tower.garrisonUnitIds).toEqual([soleSw.id]);

    const recallEnRoute = sendTowerSoldierToCastle(
      loop.economy,
      loop.unitManager,
      map,
      tower.index,
      1,
      castleSw.id,
    );
    expect(recallEnRoute.ok).toBe(true);
    expect(tower.garrisonUnitIds).toEqual([soleSw.id]);
    expect(tower.desiredSwordsmen).toBe(1);
    expect(tower.desiredBowmen).toBe(0);

    // Fortress with 1 stationed Bowman is also blocked
    const fortress = addBuilding(loop, BuildingType.Fortress, 22, 22, 1);
    fortress.desiredSwordsmen = 0;
    fortress.desiredBowmen = 1;
    const soleBw = stationSoldier(loop, fortress, UnitKind.Bowman, 0);
    expect(sendTowerSoldierToCastle(loop.economy, loop.unitManager, map, fortress.index, 1, soleBw.id)).toEqual({
      ok: false,
      reason: 'last_soldier',
    });
    expect(fortress.garrisonUnitIds).toEqual([soleBw.id]);

    // Tower with 1 Swordsman + 1 Bowman and desired=(1,0): sending Swordsman succeeds and keeps desired=(0,1)
    const mixedTower = addBuilding(loop, BuildingType.GuardTower, 28, 10, 1);
    mixedTower.desiredSwordsmen = 1;
    mixedTower.desiredBowmen = 0;
    const mixSw = stationSoldier(loop, mixedTower, UnitKind.Swordsman, 0);
    const mixBw = stationSoldier(loop, mixedTower, UnitKind.Bowman, 0);
    const sendSw = sendTowerSoldierToCastle(loop.economy, loop.unitManager, map, mixedTower.index, 1, mixSw.id);
    expect(sendSw.ok).toBe(true);
    expect(mixedTower.garrisonUnitIds).toEqual([mixBw.id]);
    expect(mixedTower.desiredSwordsmen).toBe(0);
    expect(mixedTower.desiredBowmen).toBe(1);
  });

  test('ungarrisonMilitaryBuilding preserves the last soldier in GuardTower and Castle', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);

    const tower = addBuilding(loop, BuildingType.GuardTower, 18, 10, 1);
    const s1 = stationSoldier(loop, tower, UnitKind.Swordsman, 0);
    const s2 = stationSoldier(loop, tower, UnitKind.Swordsman, 0);

    const first = ungarrisonMilitaryBuilding(loop.economy, loop.unitManager, map, tower.index, 1);
    expect(first.ok).toBe(true);
    expect(first.unitId).toBe(s2.id);
    expect(first.isTower).toBe(true);
    expect(tower.garrisonUnitIds).toEqual([s1.id]);

    const second = ungarrisonMilitaryBuilding(loop.economy, loop.unitManager, map, tower.index, 1);
    expect(second).toEqual({ ok: false, reason: 'last_soldier' });
    expect(tower.garrisonUnitIds).toEqual([s1.id]);

    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const guard = stationSoldier(loop, castle, UnitKind.Swordsman, 0);
    const castleBlocked = ungarrisonMilitaryBuilding(loop.economy, loop.unitManager, map, castle.index, 1);
    expect(castleBlocked).toEqual({ ok: false, reason: 'last_soldier' });
    expect(castle.garrisonUnitIds).toEqual([guard.id]);
  });

  test('demolishing a GuardTower with 1 soldier still succeeds and releases the soldier', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    const tower = addBuilding(loop, BuildingType.GuardTower, 18, 10, 1);
    const sole = stationSoldier(loop, tower, UnitKind.Swordsman, 0);

    const res = loop.economy.demolishBuilding(tower.index);
    expect(res.ok).toBe(true);
    expect(res.releasedUnitIds).toContain(sole.id);
  });

  test('capturing an enemy GuardTower emits tower_captured at alerts[0] without bogus building_complete', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const enemyTower = addBuilding(loop, BuildingType.GuardTower, 24, 20, 2);
    // Warm up ticks past tick > 2 so any bogus building_complete would have triggered
    for (let t = 0; t < 5; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);

    const capturer = loop.unitManager.spawnUnit(UnitKind.Swordsman, 23, 20);
    capturer.ownerId = 1;
    capturer.assaultTargetBuildingIndex = enemyTower.index;

    for (let t = 0; t < 60; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (enemyTower.ownerId === 1) break;
    }

    expect(enemyTower.ownerId).toBe(1);
    const alerts = loop.alertInbox.getAlerts();
    expect(alerts[0]?.code).toBe('tower_captured');
    expect(alerts.some((a) => a.code === 'building_complete' && a.x === enemyTower.x && a.y === enemyTower.y)).toBe(false);
    const events = loop.drainCombatVisualEvents();
    expect(events.some((e) => e.type === 'tower_capture' && e.ownerId === 1 && e.prevOwnerId === 2)).toBe(true);
  });

  test('losing a player GuardTower via enemy capture emits tower_lost without destroyed flag', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const playerTower = addBuilding(loop, BuildingType.GuardTower, 24, 20, 1);
    for (let t = 0; t < 5; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);

    const enemy = loop.unitManager.spawnUnit(UnitKind.Swordsman, 25, 20);
    enemy.ownerId = 2;
    enemy.assaultTargetBuildingIndex = playerTower.index;

    for (let t = 0; t < 40; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (playerTower.ownerId === 2) break;
    }

    expect(playerTower.ownerId).toBe(2);
    const alerts = loop.alertInbox.getAlerts();
    expect(alerts[0]?.code).toBe('tower_lost');
    expect(alerts[0]?.params?.destroyed).toBeFalsy();
    const events = loop.drainCombatVisualEvents();
    expect(events.some((e) => e.type === 'tower_capture' && e.ownerId === 2 && e.prevOwnerId === 1)).toBe(true);
  });

  test('losing a player GuardTower via enemy siege destruction emits tower_lost with destroyed: true', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const playerTower = addBuilding(loop, BuildingType.GuardTower, 24, 20, 1);
    playerTower.hp = 1;
    for (let t = 0; t < 5; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);

    // Clear any prior alerts and position an enemy Bowman so siege destroys the tower on tick % 4 === 0
    loop.alertInbox.clear();
    const enemy = loop.unitManager.spawnUnit(UnitKind.Bowman, 26, 20);
    enemy.ownerId = 2;
    enemy.attackBuildingIndex = playerTower.index;

    for (let t = 0; t < 8; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (playerTower.hp <= 0) break;
    }

    expect(playerTower.hp).toBe(0);
    const alerts = loop.alertInbox.getAlerts();
    expect(alerts[0]?.code).toBe('tower_lost');
    expect(alerts[0]?.params?.destroyed).toBe(true);
    expect(alerts.some((a) => a.code === 'building_under_attack')).toBe(false);
  });

  test('fallback Bowman stays garrisoned without ping-pong eviction until a Swordsman arrives (Issue #252)', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);

    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const bw1 = stationSoldier(loop, castle, UnitKind.Bowman, 0);
    const bw2 = stationSoldier(loop, castle, UnitKind.Bowman, 0);

    const tower = addBuilding(loop, BuildingType.GuardTower, 18, 10, 1);
    // Default target: desiredSwordsmen=1, desiredBowmen=0 (no Swordsmen available in Castle)

    for (let t = 0; t < 320; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    const brFallback = getBuildingGarrisonBreakdown(tower, loop.unitManager);
    expect(brFallback.bowmen).toHaveLength(1);
    expect(brFallback.bowmen[0].id).toBe(bw1.id);
    expect(castle.garrisonUnitIds).toContain(bw2.id);
    expect(tower.garrisonUnitIds).toContain(bw1.id);

    // Once a Swordsman is added to the Castle, it staffs the tower and the fallback Bowman returns
    const sw = stationSoldier(loop, castle, UnitKind.Swordsman, 0);
    for (let t = 0; t < 240; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    const brReplaced = getBuildingGarrisonBreakdown(tower, loop.unitManager);
    expect(brReplaced.swordsmen.map((u) => u.id)).toEqual([sw.id]);
    expect(brReplaced.bowmen).toHaveLength(0);
    expect(castle.garrisonUnitIds).toEqual(expect.arrayContaining([bw1.id, bw2.id]));
  });

  test('3-way Blue + Yellow vs Red assault never flips tower while defenders or rival attackers contest it (Issue #252)', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1); // Red
    loop.diplomacy.setTeam(2, 2); // Blue
    loop.diplomacy.setTeam(4, 4); // Yellow

    const redTower = addBuilding(loop, BuildingType.GuardTower, 24, 20, 1);
    const redSw = stationSoldier(loop, redTower, UnitKind.Swordsman, 0);
    stationSoldier(loop, redTower, UnitKind.Bowman, 0);

    const blueAtk1 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 21, 20);
    blueAtk1.ownerId = 2;
    blueAtk1.assaultTargetBuildingIndex = redTower.index;
    const blueAtk2 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 21, 21);
    blueAtk2.ownerId = 2;
    blueAtk2.assaultTargetBuildingIndex = redTower.index;

    const yellowAtk1 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 27, 20);
    yellowAtk1.ownerId = 4;
    yellowAtk1.assaultTargetBuildingIndex = redTower.index;
    const yellowAtk2 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 27, 21);
    yellowAtk2.ownerId = 4;
    yellowAtk2.assaultTargetBuildingIndex = redTower.index;

    loop.territoryManager.updateTerritory();
    expect(map.get(24, 20)!.territory).toBe(1);

    let sawRedMidDuelTerritory = false;
    let sawRivalDuelAfterRedFell = false;
    let arrowsDuringContest = 0;

    for (let t = 0; t < 1200; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      arrowsDuringContest += loop.drainTowerProjectiles().length;

      const blueNear = [blueAtk1, blueAtk2].filter(
        (u) => u.isAlive() && !u.isGarrisoned() && Math.hypot(u.x - redTower.x, u.y - redTower.y) <= 4.2,
      );
      const yellowNear = [yellowAtk1, yellowAtk2].filter(
        (u) => u.isAlive() && !u.isGarrisoned() && Math.hypot(u.x - redTower.x, u.y - redTower.y) <= 4.2,
      );

      // Red keeps tower ownership AND territory while sole Swordsman steps outside to duel
      if (redSw.isAlive() && !redSw.isGarrisoned() && redSw.duelBuildingIndex === redTower.index) {
        expect(redTower.ownerId).toBe(1);
        if (map.get(24, 20)!.territory === 1) {
          sawRedMidDuelTerritory = true;
        }
      }

      // While Red Swordsman lives, tower must remain Red
      if (redSw.isAlive()) {
        expect(redTower.ownerId).toBe(1);
      } else if (blueNear.length > 0 && yellowNear.length > 0) {
        // While mutually hostile Blue & Yellow both contest the tower, it must NEVER flip prematurely
        expect(redTower.ownerId).toBe(1);
        if (
          blueNear.some((b) => b.duelPartnerId !== null && yellowNear.some((y) => y.id === b.duelPartnerId))
        ) {
          sawRivalDuelAfterRedFell = true;
        }
      }

      if (redTower.ownerId !== 1) break;
    }

    expect(sawRedMidDuelTerritory).toBe(true);
    expect(redSw.isAlive()).toBe(false);
    expect(arrowsDuringContest).toBeGreaterThan(0);
    expect(sawRivalDuelAfterRedFell).toBe(true);
    expect([2, 4]).toContain(redTower.ownerId);

    const survivingBlue = [blueAtk1, blueAtk2].filter((u) => u.isAlive());
    const survivingYellow = [yellowAtk1, yellowAtk2].filter((u) => u.isAlive());
    // Capturing faction must be uncontested at the doorway
    if (redTower.ownerId === 2) {
      expect(survivingYellow).toHaveLength(0);
      expect(survivingBlue.length).toBeGreaterThan(0);
    } else {
      expect(survivingBlue).toHaveLength(0);
      expect(survivingYellow.length).toBeGreaterThan(0);
    }
  });

  test('adopts nearby outside defender, picks closest uncontested attacker, and releases previous settlers on capture (Issue #252)', () => {
    // Part A: Red tower with 0 garrisoned Swordsmen, 1 Red Swordsman outside, plus 1 assigned Red settler
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const redTower = addBuilding(loop, BuildingType.GuardTower, 24, 20, 1);
    const redSettler = loop.unitManager.spawnUnit(UnitKind.Settler, 22, 20);
    redSettler.ownerId = 1;
    redSettler.assignTo(redTower.index);
    redTower.assignedSettlers.push(redSettler.id);

    const outsideRedSw = loop.unitManager.spawnUnit(UnitKind.Swordsman, 21.5, 20);
    outsideRedSw.ownerId = 1;
    outsideRedSw.duelBuildingIndex = null;

    const blueAtk = loop.unitManager.spawnUnit(UnitKind.Swordsman, 23, 20);
    blueAtk.ownerId = 2;
    blueAtk.assaultTargetBuildingIndex = redTower.index;

    loop.state.ticks = 1;
    loop.tickPlayerDefenseAndHealing();
    expect(outsideRedSw.duelBuildingIndex).toBe(redTower.index);
    expect(outsideRedSw.duelPartnerId).toBe(blueAtk.id);
    expect(blueAtk.duelPartnerId).toBe(outsideRedSw.id);
    expect(redTower.ownerId).toBe(1);
    expect(redSettler.assignedBuilding).toBe(redTower.index);

    // Part B: Undefended tower approached by two allied factions — closer Yellow (higher ID) wins over farther Blue (lower ID)
    const map2 = makeFlatMap(48, 48);
    const loop2 = new GameLoop(map2);
    loop2.state.isPaused = false;
    loop2.diplomacy.setTeam(1, 1); // Red
    loop2.diplomacy.setTeam(2, 2); // Blue & Yellow allied vs Red
    loop2.diplomacy.setTeam(4, 2);

    const tower2 = addBuilding(loop2, BuildingType.GuardTower, 24, 20, 1);
    const settler2 = loop2.unitManager.spawnUnit(UnitKind.Settler, 22, 20);
    settler2.ownerId = 1;
    settler2.assignTo(tower2.index);
    tower2.assignedSettlers.push(settler2.id);

    const farBlue = loop2.unitManager.spawnUnit(UnitKind.Swordsman, 20.2, 20); // dist 3.8, lower ID
    farBlue.ownerId = 2;
    const closeYellow = loop2.unitManager.spawnUnit(UnitKind.Swordsman, 22.5, 20); // dist 1.5, higher ID
    closeYellow.ownerId = 4;

    loop2.state.ticks = 1;
    for (let t = 0; t < 80 && tower2.ownerId !== 4; t++) {
      loop2.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(tower2.ownerId).toBe(4);
    expect(tower2.assignedSettlers).toHaveLength(0);
    expect(settler2.assignedBuilding).toBeNull();
    expect(farBlue.ownerId).toBe(2);
    expect(closeYellow.garrisonBuildingIndex).toBe(tower2.index);
  });

  test('GuardTower never claims civilian settlers or consumes Tools (Issue #255)', () => {
    const map = makeFlatMap(40, 40);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);

    loop.economy.addResource(ResourceType.Tools, 5, 1);
    const toolsBefore = loop.economy.getResource(ResourceType.Tools, 1);
    const tower = addBuilding(loop, BuildingType.GuardTower, 20, 20, 1);
    tower.maxSettlers = 0; // Matches economy/types.ts maxSettlers(GuardTower) === 0
    const settler = loop.unitManager.spawnUnit(UnitKind.Settler, 18, 20);
    settler.ownerId = 1;

    for (let t = 0; t < 20; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    expect(tower.assignedSettlers).toHaveLength(0);
    expect(settler.assignedBuilding).toBeNull();
    expect(loop.economy.getResource(ResourceType.Tools, 1)).toBe(toolsBefore);
  });

  test('captured tower unassigns legacy settlers, retreats stranded civilians, and falls into Fog-of-War shadow (Issue #255)', () => {
    const map = makeFlatMap(64, 64);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const p1Castle = addBuilding(loop, BuildingType.Castle, 16, 16, 1);
    const lostTower = addBuilding(loop, BuildingType.GuardTower, 40, 40, 1);
    lostTower.maxSettlers = 0;

    // Simulate legacy pre-fix assigned civilian settler + stranded free idle builder near the tower
    const legacyWorker = loop.unitManager.spawnUnit(UnitKind.Settler, 38, 40);
    legacyWorker.ownerId = 1;
    legacyWorker.assignTo(lostTower.index);
    lostTower.assignedSettlers.push(legacyWorker.id);

    const strandedBuilder = loop.unitManager.spawnUnit(UnitKind.Settler, 38, 39);
    strandedBuilder.ownerId = 1;

    // Enemy Swordsman takes the undefended tower at its doorway
    const attacker = loop.unitManager.spawnUnit(UnitKind.Swordsman, 41, 41);
    attacker.ownerId = 2;
    attacker.assaultTargetBuildingIndex = lostTower.index;

    loop.territoryManager.updateTerritory();
    loop.refreshVisibility();
    expect(map.isExplored(lostTower.x, lostTower.y)).toBe(true);
    expect(map.get(lostTower.x, lostTower.y)!.visibility).toBeGreaterThan(0);

    // Run 1 defense/capture tick: tower flips to enemy, legacy worker unassigned, visibility refreshed
    loop.state.ticks = 1;
    loop.tickPlayerDefenseAndHealing();
    expect(lostTower.ownerId).toBe(2);
    expect(lostTower.assignedSettlers).toHaveLength(0);
    expect(legacyWorker.assignedBuilding).toBeNull();

    // Advance so stranded civilians retreat all the way back to P1 Castle
    for (let t = 0; t < 500; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    expect(Math.hypot(legacyWorker.x - p1Castle.x, legacyWorker.y - p1Castle.y)).toBeLessThan(6);
    expect(Math.hypot(strandedBuilder.x - p1Castle.x, strandedBuilder.y - p1Castle.y)).toBeLessThan(6);

    loop.refreshVisibility();
    expect(map.isExplored(lostTower.x, lostTower.y)).toBe(true);
    expect(map.get(lostTower.x, lostTower.y)!.visibility).toBe(0);

    const circles = collectLiveVisionCircles(loop, 1);
    const coversLostTower = circles.some(
      (c: { x: number; y: number; radius: number }) =>
        Math.hypot(c.x - lostTower.x, c.y - lostTower.y) <= c.radius,
    );
    expect(coversLostTower).toBe(false);
  });

  test('sets TOWER_ASSAULT_RANGE to exactly 2.5x GuardTower influence radius (25 tiles)', () => {
    expect(TOWER_ASSAULT_RANGE_IN_TOWER_RADII).toBe(2.5);
    expect(GUARD_TOWER_INFLUENCE_RADIUS).toBe(10);
    expect(TOWER_ASSAULT_RANGE).toBe(GUARD_TOWER_INFLUENCE_RADIUS * 2.5);
    expect(TOWER_ASSAULT_RANGE).toBe(TerritoryManager.TOWER_RADIUS * 2.5);
    expect(TOWER_ASSAULT_RANGE).toBe(getBuildingInfluenceRadius(BuildingType.GuardTower) * 2.5);

    const map = makeFlatMap(64, 64);
    const loop = new GameLoop(map);
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const friendly = addBuilding(loop, BuildingType.GuardTower, 10, 20, 1);
    stationSoldier(loop, friendly, UnitKind.Swordsman, 0);
    stationSoldier(loop, friendly, UnitKind.Swordsman, 0);
    stationSoldier(loop, friendly, UnitKind.Swordsman, 0);

    // Distance 25 straight east: allowed
    const enemyTowerAt25 = addBuilding(loop, BuildingType.GuardTower, 35, 20, ENEMY_ID);
    stationSoldier(loop, enemyTowerAt25, UnitKind.Swordsman, 0);
    const planStraight = planTowerAssault(
      loop.economy,
      loop.unitManager,
      loop.diplomacy,
      1,
      enemyTowerAt25.index,
    );
    expect(planStraight.sourceTowerCount).toBe(1);
    expect(planStraight.maxAttackers).toBe(2);

    // Diagonal distance hypot(20, 15) = 25: allowed
    const enemyFortressAtDiag25 = addBuilding(loop, BuildingType.Fortress, 30, 35, ENEMY_ID);
    stationSoldier(loop, enemyFortressAtDiag25, UnitKind.Swordsman, 0);
    const planDiag = planTowerAssault(
      loop.economy,
      loop.unitManager,
      loop.diplomacy,
      1,
      enemyFortressAtDiag25.index,
    );
    expect(planDiag.sourceTowerCount).toBe(1);
    expect(planDiag.maxAttackers).toBe(2);

    // Distance 26 straight east: out of range
    const enemyCastleAt26 = addBuilding(loop, BuildingType.Castle, 36, 20, ENEMY_ID);
    const planOut = planTowerAssault(
      loop.economy,
      loop.unitManager,
      loop.diplomacy,
      1,
      enemyCastleAt26.index,
    );
    expect(planOut.sourceTowerCount).toBe(0);
    expect(planOut.maxAttackers).toBe(0);
    expect(
      launchTowerAssault(loop.economy, loop.unitManager, map, loop.diplomacy, 1, enemyCastleAt26.index, 2),
    ).toEqual({ ok: false, dispatchedCount: 0, sourceTowerCount: 0 });

    // Launch against distance 25 enemy tower succeeds
    const resInRange = launchTowerAssault(
      loop.economy,
      loop.unitManager,
      map,
      loop.diplomacy,
      1,
      enemyTowerAt25.index,
      2,
    );
    expect(resInRange.ok).toBe(true);
    expect(resInRange.dispatchedCount).toBe(2);
  });

  test('captured GuardTower and Fortress preserve original faction visualNation across repeated captures', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.seatNations = { 1: 'romans', 2: 'vikings', 3: 'egyptians', 4: 'greeks' };
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);
    loop.diplomacy.setTeam(3, 3);

    const romanTower = addBuilding(loop, BuildingType.GuardTower, 20, 20, 1);
    const romanFortress = addBuilding(loop, BuildingType.Fortress, 30, 20, 1);
    const vikingTower = addBuilding(loop, BuildingType.GuardTower, 10, 20, 2);

    expect(romanTower.visualNation).toBeUndefined();
    expect(romanFortress.visualNation).toBeUndefined();
    expect(getBuildingVisualNation(romanTower, loop.seatNations)).toBe('romans');
    expect(getBuildingVisualNation(romanFortress, loop.seatNations)).toBe('romans');
    expect(
      buildingSpriteKey(vikingTower.kind, spriteNationKey(getBuildingVisualNation(vikingTower, loop.seatNations))),
    ).toBe('vikings_tower');

    // Viking captures the undefended Roman GuardTower and Fortress at their doorways
    const vikingAtt1 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 21, 21);
    vikingAtt1.ownerId = 2;
    vikingAtt1.assaultTargetBuildingIndex = romanTower.index;
    const vikingAtt2 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 31, 22);
    vikingAtt2.ownerId = 2;
    vikingAtt2.assaultTargetBuildingIndex = romanFortress.index;

    loop.tickPlayerDefenseAndHealing();

    expect(romanTower.ownerId).toBe(2);
    expect(romanTower.visualNation).toBe('romans');
    expect(getBuildingVisualNation(romanTower, loop.seatNations)).toBe('romans');
    expect(
      buildingSpriteKey(romanTower.kind, spriteNationKey(getBuildingVisualNation(romanTower, loop.seatNations))),
    ).toBe('romans_tower');

    expect(romanFortress.ownerId).toBe(2);
    expect(romanFortress.visualNation).toBe('romans');
    expect(
      buildingSpriteKey(romanFortress.kind, spriteNationKey(getBuildingVisualNation(romanFortress, loop.seatNations))),
    ).toBe('romans_fortress');

    // Clear Viking garrison and let Egyptian capture the same tower -> stays 'romans'
    for (const uid of [...(romanTower.garrisonUnitIds ?? [])]) {
      const u = loop.unitManager.getUnit(uid);
      if (u) {
        loop.economy.ungarrisonUnit(romanTower.index, uid);
        u.ungarrison();
        u.takeDamage(9999);
      }
    }
    const egyptAtt = loop.unitManager.spawnUnit(UnitKind.Swordsman, 21, 21);
    egyptAtt.ownerId = 3;
    egyptAtt.assaultTargetBuildingIndex = romanTower.index;

    loop.tickPlayerDefenseAndHealing();

    expect(romanTower.ownerId).toBe(3);
    expect(romanTower.visualNation).toBe('romans');
    expect(getBuildingVisualNation(romanTower, loop.seatNations)).toBe('romans');
    expect(
      buildingSpriteKey(romanTower.kind, spriteNationKey(getBuildingVisualNation(romanTower, loop.seatNations))),
    ).toBe('romans_tower');
  });

  test('lakeside tower assault rescues stranded water defender, captures & occupies tower, and returns excess attackers to source tower/Castle (Issue #275)', () => {
    const map = makeFlatMap(48, 48);
    // Lake directly south/southeast of enemy tower (26, 23), matching the Issue #275 shoreline geometry
    for (let y = 24; y <= 26; y++) {
      for (let x = 25; x <= 28; x++) {
        map.get(x, y)!.terrain = Terrain.Water;
      }
    }

    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const p1Castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    for (let i = 0; i < 6; i++) stationSoldier(loop, p1Castle, UnitKind.Swordsman, 2);
    for (let i = 0; i < 2; i++) stationSoldier(loop, p1Castle, UnitKind.Bowman, 0);

    const p1Tower = addBuilding(loop, BuildingType.GuardTower, 18, 20, 1);
    p1Tower.desiredSwordsmen = 3;
    p1Tower.desiredBowmen = 2;
    for (let i = 0; i < 3; i++) stationSoldier(loop, p1Tower, UnitKind.Swordsman, 2);
    for (let i = 0; i < 2; i++) stationSoldier(loop, p1Tower, UnitKind.Bowman, 0);

    const enemyTower = addBuilding(loop, BuildingType.GuardTower, 26, 23, 2);
    stationSoldier(loop, enemyTower, UnitKind.Swordsman, 0);
    stationSoldier(loop, enemyTower, UnitKind.Swordsman, 0);

    // Pre-existing stranded enemy Swordsman dropped into Water at (27, 24)
    const waterEnemy = loop.unitManager.spawnUnit(UnitKind.Swordsman, 27, 24);
    waterEnemy.ownerId = 2;

    // Seed a stale ID in enemyTower.garrisonUnitIds to ensure capture clears stale entries
    enemyTower.garrisonUnitIds!.push(9999);

    const assault = launchTowerAssault(
      loop.economy,
      loop.unitManager,
      map,
      loop.diplomacy,
      1,
      enemyTower.index,
      8,
    );
    expect(assault.ok).toBe(true);
    expect(assault.dispatchedCount).toBe(8);
    expect(assault.sourceTowerCount).toBe(2);

    // After first tick, stranded water enemy must be rescued onto dry land
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(map.get(Math.floor(waterEnemy.x), Math.floor(waterEnemy.y))?.terrain).not.toBe(Terrain.Water);

    let captured = false;
    for (let t = 0; t < 1600; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (enemyTower.ownerId === 1) captured = true;
      const looseP1 = loop.unitManager
        .getAliveUnits()
        .filter((u) => u.ownerId === 1 && u.kind === UnitKind.Swordsman && !u.isGarrisoned());
      if (captured && looseP1.length === 0) break;
    }

    expect(enemyTower.ownerId).toBe(1);
    expect(getBuildingGarrisonBreakdown(enemyTower, loop.unitManager).swordsmen).toHaveLength(3);
    expect(getBuildingGarrisonBreakdown(p1Tower, loop.unitManager).swordsmen).toHaveLength(3);

    const remainingLooseP1 = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === 1 && u.kind === UnitKind.Swordsman && !u.isGarrisoned());
    expect(remainingLooseP1).toHaveLength(0);
  });

  test('breaks unreachable Moving(pathLen=0) deadlock across an uncrossable river and captures undefended tower (Issue #275)', () => {
    const map = makeFlatMap(40, 40);
    // Uncrossable vertical water moat across x = 24
    for (let y = 0; y < 40; y++) {
      map.get(24, y)!.terrain = Terrain.Water;
    }

    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const enemyTower = addBuilding(loop, BuildingType.GuardTower, 21, 20, 2);
    const attacker = loop.unitManager.spawnUnit(UnitKind.Swordsman, 20, 20);
    attacker.ownerId = 1;
    attacker.assaultTargetBuildingIndex = enemyTower.index;

    const isolatedEnemy = loop.unitManager.spawnUnit(UnitKind.Swordsman, 25, 20);
    isolatedEnemy.ownerId = 2;

    // Part A: manual chase across moat clears attackTargetId and returns to Idle instead of Moving with pathLen=0
    attacker.attackTargetId = isolatedEnemy.id;
    attacker.duelPartnerId = isolatedEnemy.id;
    isolatedEnemy.attackTargetId = attacker.id;
    isolatedEnemy.duelPartnerId = attacker.id;
    loop.unitManager.tick(map);
    expect(attacker.attackTargetId).toBeNull();
    expect(attacker.duelPartnerId).toBeNull();
    expect(attacker.state).toBe(UnitState.Idle);
    expect(isolatedEnemy.attackTargetId).toBeNull();
    expect(isolatedEnemy.duelPartnerId).toBeNull();

    // Part B: undefended tower captures & occupies cleanly even with unreachable enemy within DUEL_ENGAGE_DIST across the moat
    for (let t = 0; t < 60 && enemyTower.ownerId !== 1; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(enemyTower.ownerId).toBe(1);
    expect(attacker.garrisonBuildingIndex).toBe(enemyTower.index);
    expect(enemyTower.garrisonUnitIds).toContain(attacker.id);
  });

  test('pulls frontline tower replacements from nearest surplus Fortress before distant Castle and forwards excess directly', () => {
    const map = makeFlatMap(64, 64);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);

    const castle = addBuilding(loop, BuildingType.Castle, 6, 30, 1);
    const castleSw = stationSoldier(loop, castle, UnitKind.Swordsman, 0);

    const fortress = addBuilding(loop, BuildingType.Fortress, 32, 30, 1);
    fortress.desiredSwordsmen = 2;
    fortress.desiredBowmen = 0;
    const f1 = stationSoldier(loop, fortress, UnitKind.Swordsman, 2);
    const f2 = stationSoldier(loop, fortress, UnitKind.Swordsman, 1);
    const f3 = stationSoldier(loop, fortress, UnitKind.Swordsman, 0);

    // Part A: understaffed frontline GuardTower 8 tiles from Fortress (34 tiles from Castle) pulls from Fortress
    const frontTower = addBuilding(loop, BuildingType.GuardTower, 40, 30, 1);
    frontTower.desiredSwordsmen = 1;
    frontTower.desiredBowmen = 0;

    loop.update(GameLoop.BASE_TICK_INTERVAL);
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    const dispatchedToFront = [f1, f2, f3].find((s) => s.garrisonTargetBuildingIndex === frontTower.index);
    expect(dispatchedToFront).toBeDefined();
    expect(castleSw.isGarrisoned()).toBe(true);
    expect(castle.garrisonUnitIds).toContain(castleSw.id);
    expect(fortress.garrisonUnitIds!.length).toBeGreaterThanOrEqual(1);

    // Wait for arrival
    for (let t = 0; t < 160; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(frontTower.garrisonUnitIds).toHaveLength(1);
    expect(fortress.garrisonUnitIds).toHaveLength(2);

    // Part B: raise frontline tower desire to 2 and lower fortress desire to 1 -> excess forwarded straight to frontTower (not Castle)
    setTowerGarrisonTarget(loop.economy, loop.unitManager, map, frontTower.index, 1, 2, 0);
    setTowerGarrisonTarget(loop.economy, loop.unitManager, map, fortress.index, 1, 1, 0);
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    const secondToFront = [f1, f2, f3].find(
      (s) => s.garrisonTargetBuildingIndex === frontTower.index && s.id !== dispatchedToFront!.id,
    );
    expect(secondToFront).toBeDefined();
    expect(secondToFront!.isReturningToGarrison).toBe(false);
    expect(fortress.garrisonUnitIds!.length).toBeGreaterThanOrEqual(1);
  });

  test('reserves 16 Castle slots for promotion wares and physically dispatches Gold and Wine from StorageYard to Castle', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        map.get(x, y)!.territory = 1;
      }
    }

    const castle = addBuilding(loop, BuildingType.Castle, 10, 20, 1);
    const yard = addBuilding(loop, BuildingType.StorageYard, 18, 20, 1);

    // Fill Castle to bulk limit (CASTLE_STORAGE_CAPACITY - CASTLE_PROMO_RESERVE)
    castle.inputBuffer[ResourceType.Planks] =
      Economy.CASTLE_STORAGE_CAPACITY - Economy.CASTLE_PROMO_RESERVE;
    yard.inputBuffer[ResourceType.Gold] = 1;
    yard.inputBuffer[ResourceType.Wine] = 1;
    loop.economy.resources[ResourceType.Gold] = 1;
    loop.economy.resources[ResourceType.Wine] = 1;

    loop.economy.registerStorageYardDemands();
    const demands = loop.economy.logistics.getDemands();
    const castleDemands = demands.filter((d) => d.buildingIndex === castle.index);
    expect(castleDemands.some((d) => d.type === ResourceType.Planks)).toBe(false);
    expect(castleDemands.some((d) => d.type === ResourceType.Gold)).toBe(true);
    expect(castleDemands.some((d) => d.type === ResourceType.Wine)).toBe(true);

    // StorageYard released Gold and Wine crates toward Castle
    expect(yard.inputBuffer[ResourceType.Gold]).toBe(0);
    expect(yard.inputBuffer[ResourceType.Wine]).toBe(0);
    expect(loop.economy.logistics.getItems().some((i) => i.type === ResourceType.Gold)).toBe(true);
    expect(loop.economy.logistics.getItems().some((i) => i.type === ResourceType.Wine)).toBe(true);

    // Spawn carriers to haul crates into Castle and promote a soldier
    for (let i = 0; i < 3; i++) {
      const c = loop.unitManager.spawnUnit(UnitKind.Settler, 15, 20 + i);
      c.ownerId = 1;
    }
    stationSoldier(loop, castle, UnitKind.Swordsman, 0);

    for (let t = 0; t < 260; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (
        (castle.inputBuffer[ResourceType.Gold] ?? 0) >= 1 &&
        (castle.inputBuffer[ResourceType.Wine] ?? 0) >= 1
      ) {
        break;
      }
    }

    expect(castle.inputBuffer[ResourceType.Gold]).toBeGreaterThanOrEqual(1);
    expect(castle.inputBuffer[ResourceType.Wine]).toBeGreaterThanOrEqual(1);
  });

  test('marching garrison soldiers navigate Mountain & Water corners without rescue-loop freezing and stranded soldiers rescue to Idle', () => {
    const map = makeFlatMap(112, 100);
    // Reproduce exact live corner coordinates: Mountain (91, 81) and Water (90, 83)
    map.get(91, 81)!.terrain = Terrain.Mountain;
    map.get(90, 83)!.terrain = Terrain.Water;

    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);

    const srcTower = addBuilding(loop, BuildingType.GuardTower, 96, 80, 1);
    srcTower.desiredSwordsmen = 1;
    const dstTower = addBuilding(loop, BuildingType.GuardTower, 88, 86, 1);
    dstTower.desiredSwordsmen = 2;

    const mtnMarcher = loop.unitManager.spawnUnit(UnitKind.Swordsman, 92, 81);
    mtnMarcher.ownerId = 1;
    mtnMarcher.garrisonTargetBuildingIndex = dstTower.index;
    const wtrMarcher = loop.unitManager.spawnUnit(UnitKind.Swordsman, 90, 84);
    wtrMarcher.ownerId = 1;
    wtrMarcher.garrisonTargetBuildingIndex = dstTower.index;

    expect(loop.unitManager.moveUnitTo(mtnMarcher.id, dstTower.x, dstTower.y, map)).toBe(true);
    expect(loop.unitManager.moveUnitTo(wtrMarcher.id, dstTower.x, dstTower.y, map)).toBe(true);

    // Ensure generated paths never step diagonally across Mountain (91,81) or Water (90,83)
    for (const u of [mtnMarcher, wtrMarcher]) {
      const tiles = u.path!.getTiles();
      for (let i = 1; i < tiles.length; i++) {
        const dx = tiles[i].x - tiles[i - 1].x;
        const dy = tiles[i].y - tiles[i - 1].y;
        if (dx !== 0 && dy !== 0) {
          expect(Pathfinder.isPassableFor(map, tiles[i - 1].x + dx, tiles[i - 1].y, u.kind)).toBe(true);
          expect(Pathfinder.isPassableFor(map, tiles[i - 1].x, tiles[i - 1].y + dy, u.kind)).toBe(true);
        }
      }
    }

    // Also place a truly stranded soldier in Water (90, 83) with state=Moving & path=null
    const stranded = loop.unitManager.spawnUnit(UnitKind.Swordsman, 90, 83);
    stranded.ownerId = 1;
    stranded.state = UnitState.Moving;

    for (let t = 0; t < 200; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (t === 0) {
        expect(map.get(Math.round(stranded.x), Math.round(stranded.y))?.terrain).not.toBe(Terrain.Water);
        expect(stranded.state).toBe(UnitState.Idle);
      }
      if (mtnMarcher.isGarrisoned() && wtrMarcher.isGarrisoned()) break;
    }

    expect(mtnMarcher.garrisonBuildingIndex).toBe(dstTower.index);
    expect(wtrMarcher.garrisonBuildingIndex).toBe(dstTower.index);
  });

  test('reinforces newly captured GuardTower from trailing wave attackers up to maxSwordsmen and routes excess home', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const p1Castle = addBuilding(loop, BuildingType.Castle, 10, 20, 1);
    const enemyTower = addBuilding(loop, BuildingType.GuardTower, 26, 20, 2);

    const lead = loop.unitManager.spawnUnit(UnitKind.Swordsman, 27, 21);
    lead.ownerId = 1;
    lead.homeBuildingIndex = p1Castle.index;
    lead.assaultTargetBuildingIndex = enemyTower.index;

    const trail1 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 20, 20);
    trail1.ownerId = 1;
    trail1.homeBuildingIndex = p1Castle.index;
    trail1.assaultTargetBuildingIndex = enemyTower.index;

    const trail2 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 20, 21);
    trail2.ownerId = 1;
    trail2.homeBuildingIndex = p1Castle.index;
    trail2.assaultTargetBuildingIndex = enemyTower.index;

    const excess = loop.unitManager.spawnUnit(UnitKind.Swordsman, 18, 20);
    excess.ownerId = 1;
    excess.homeBuildingIndex = p1Castle.index;
    excess.assaultTargetBuildingIndex = enemyTower.index;

    loop.tickPlayerDefenseAndHealing();
    expect(enemyTower.ownerId).toBe(1);
    expect(lead.garrisonBuildingIndex).toBe(enemyTower.index);
    expect(trail1.garrisonTargetBuildingIndex).toBe(enemyTower.index);
    expect(trail2.garrisonTargetBuildingIndex).toBe(enemyTower.index);
    expect(excess.garrisonTargetBuildingIndex).toBe(p1Castle.index);
    expect(enemyTower.desiredSwordsmen).toBe(3);

    for (let t = 0; t < 160; t++) loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(getBuildingGarrisonBreakdown(enemyTower, loop.unitManager).swordsmen).toHaveLength(3);
    expect(excess.garrisonBuildingIndex).toBe(p1Castle.index);
  });

  test('lone capture sets desiredSwordsmen=2 and pulls a second defender from friendly surplus immediately', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const p1Castle = addBuilding(loop, BuildingType.Castle, 16, 20, 1);
    const reserve = stationSoldier(loop, p1Castle, UnitKind.Swordsman, 0);
    const enemyTower = addBuilding(loop, BuildingType.GuardTower, 26, 20, 2);

    const capturer = loop.unitManager.spawnUnit(UnitKind.Swordsman, 27, 21);
    capturer.ownerId = 1;
    capturer.assaultTargetBuildingIndex = enemyTower.index;

    loop.tickPlayerDefenseAndHealing();
    expect(enemyTower.ownerId).toBe(1);
    expect(capturer.garrisonBuildingIndex).toBe(enemyTower.index);
    expect(enemyTower.desiredSwordsmen).toBe(2);

    loop.update(GameLoop.BASE_TICK_INTERVAL);
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(reserve.garrisonTargetBuildingIndex).toBe(enemyTower.index);
  });

  test('winning tower defender walks back to doorway instead of teleporting from 2.4 tiles away', () => {
    const map = makeFlatMap(40, 40);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);

    const tower = addBuilding(loop, BuildingType.GuardTower, 20, 20, 1);
    const defender = loop.unitManager.spawnUnit(UnitKind.Swordsman, 22.4, 20);
    defender.ownerId = 1;
    defender.homeBuildingIndex = tower.index;
    defender.duelBuildingIndex = tower.index;
    defender.stance = UnitStance.Aggressive;

    loop.tickPlayerDefenseAndHealing();

    // Must NOT teleport/fly inside from 2.4 tiles away (old 2.95 snap radius)
    expect(defender.isGarrisoned()).toBe(false);
    expect(defender.garrisonBuildingIndex).toBeNull();
    expect(defender.garrisonTargetBuildingIndex).toBe(tower.index);
    expect(defender.isReturningToGarrison).toBe(true);
    expect(defender.state).toBe(UnitState.Moving);
    expect(defender.path).not.toBeNull();
    expect(defender.path!.isEmpty()).toBe(false);

    // Advance a few ticks: defender should visibly progress toward doorway (21, 21) before entering
    let sawIntermediateWalk = false;
    for (let t = 0; t < 60; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (!defender.isGarrisoned() && defender.x < 22.3) {
        sawIntermediateWalk = true;
      }
      if (defender.isGarrisoned()) break;
    }

    expect(sawIntermediateWalk).toBe(true);
    expect(defender.isGarrisoned()).toBe(true);
    expect(defender.garrisonBuildingIndex).toBe(tower.index);
  });

  test('soldier marching from Castle to Tower A defends nearby open-field enemy and resumes walking into Tower A', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const castle = addBuilding(loop, BuildingType.Castle, 8, 20, 1);
    const rank4 = stationSoldier(loop, castle, UnitKind.Swordsman, 4);
    const towerA = addBuilding(loop, BuildingType.GuardTower, 28, 20, 1);
    towerA.desiredSwordsmen = 1;

    // Step until Castle dispatches rank4 toward towerA
    for (let t = 0; t < 10 && rank4.isGarrisoned(); t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(rank4.isGarrisoned()).toBe(false);
    expect(rank4.garrisonTargetBuildingIndex).toBe(towerA.index);
    expect(rank4.isReturningToGarrison).toBe(false);
    expect(rank4.stance).toBe(UnitStance.Defensive);

    // Spawn a weak enemy ~3 tiles away from the marching soldier along the route (not near either building)
    const enemy = loop.unitManager.spawnUnit(UnitKind.Swordsman, rank4.x + 3, rank4.y + 1);
    enemy.ownerId = 2;
    enemy.hp = 15;
    enemy.stance = UnitStance.Defensive;

    let engagedEnemy = false;
    for (let t = 0; t < 300; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (rank4.attackTargetId === enemy.id) {
        engagedEnemy = true;
        expect(rank4.garrisonTargetBuildingIndex).toBe(towerA.index);
      }
      if (rank4.isGarrisoned() && !enemy.isAlive()) break;
    }

    expect(engagedEnemy).toBe(true);
    expect(enemy.isAlive()).toBe(false);
    expect(rank4.isGarrisoned()).toBe(true);
    expect(rank4.garrisonBuildingIndex).toBe(towerA.index);
  });

  test('soldier marching from Castle to Tower A defends attacked nearby Tower B then walks into Tower A', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    addBuilding(loop, BuildingType.Castle, 6, 20, 1);
    const towerB = addBuilding(loop, BuildingType.GuardTower, 18, 20, 1);
    towerB.desiredSwordsmen = 1;
    const towerA = addBuilding(loop, BuildingType.GuardTower, 30, 20, 1);
    towerA.desiredSwordsmen = 1;

    // En-route stationing soldier marching from Castle to Tower A, currently within TOWER_CONTEST_RADIUS of Tower B
    const enRoute = loop.unitManager.spawnUnit(UnitKind.Swordsman, 16, 23);
    enRoute.ownerId = 1;
    enRoute.rank = 4;
    enRoute.homeBuildingIndex = towerA.index;
    enRoute.garrisonTargetBuildingIndex = towerA.index;
    enRoute.isReturningToGarrison = false;
    enRoute.stance = UnitStance.Defensive;
    expect(loop.unitManager.moveUnitTo(enRoute.id, towerA.x + 1, towerA.y + 1, map)).toBe(true);

    // Weak enemy attacker right next to undefended Tower B
    const enemy = loop.unitManager.spawnUnit(UnitKind.Swordsman, 19, 20);
    enemy.ownerId = 2;
    enemy.hp = 15;
    enemy.assaultTargetBuildingIndex = towerB.index;

    // On first defense tick, enRoute should step in to defend Tower B while preserving Tower A as its destination
    loop.tickPlayerDefenseAndHealing();
    expect(enRoute.duelBuildingIndex).toBe(towerB.index);
    expect(enRoute.garrisonTargetBuildingIndex).toBe(towerA.index);
    expect(enRoute.homeBuildingIndex).toBe(towerA.index);
    expect(towerB.ownerId).toBe(1);

    // Advance until enemy falls and enRoute finishes walking into Tower A (NOT Tower B)
    let sawWalkToTowerA = false;
    for (let t = 0; t < 300; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (!enemy.isAlive() && !enRoute.isGarrisoned() && enRoute.garrisonTargetBuildingIndex === towerA.index) {
        sawWalkToTowerA = true;
      }
      if (enRoute.isGarrisoned()) break;
    }

    expect(enemy.isAlive()).toBe(false);
    expect(towerB.ownerId).toBe(1);
    expect(sawWalkToTowerA).toBe(true);
    expect(enRoute.isGarrisoned()).toBe(true);
    expect(enRoute.garrisonBuildingIndex).toBe(towerA.index);
    expect(towerB.garrisonUnitIds).not.toContain(enRoute.id);
  });

  test('victorious attackers walk to the captured tower doorway instead of teleporting from duel range', () => {
    const map = makeFlatMap(48, 48);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const enemyTower = addBuilding(loop, BuildingType.GuardTower, 24, 20, 2);
    const winner1 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 22, 20);
    winner1.ownerId = 1;
    winner1.assaultTargetBuildingIndex = enemyTower.index;

    const winner2 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 21, 20);
    winner2.ownerId = 1;
    winner2.assaultTargetBuildingIndex = enemyTower.index;

    // On tick 1 neither attacker is at doorway (25, 21) -> must walk, NOT capture/teleport from 2–3 tiles away
    loop.tickPlayerDefenseAndHealing();
    expect(enemyTower.ownerId).toBe(2);
    expect(winner1.isGarrisoned()).toBe(false);
    expect(winner2.isGarrisoned()).toBe(false);
    expect(winner1.state).toBe(UnitState.Moving);
    expect(winner1.path).not.toBeNull();
    expect(winner1.path!.isEmpty()).toBe(false);

    // Step until tower flips: winner1 enters at doorway while trailing winner2 walks to doorway (not teleported)
    let flippedCheckDone = false;
    for (let t = 0; t < 120; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (!flippedCheckDone && enemyTower.ownerId === 1) {
        expect(winner1.isGarrisoned()).toBe(true);
        expect(winner1.garrisonBuildingIndex).toBe(enemyTower.index);
        expect(winner2.isGarrisoned()).toBe(false);
        expect(winner2.garrisonTargetBuildingIndex).toBe(enemyTower.index);
        flippedCheckDone = true;
      }
      if (winner1.isGarrisoned() && winner2.isGarrisoned()) break;
    }

    expect(flippedCheckDone).toBe(true);
    expect(winner2.isGarrisoned()).toBe(true);
    expect(winner2.garrisonBuildingIndex).toBe(enemyTower.index);
  });
});
