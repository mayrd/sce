import { BuildingType, RESOURCE_COUNT, ResourceType, buildingInputs, buildingOutputs, garrisonRoleLimits } from '../../economy/types';
import { createCampaignMatch } from '../CampaignMissions';
import { createCouchMatch } from '../CouchMatchSetup';
import type { BuildingData } from '../Economy';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import {
  MAX_SOLDIER_RANK,
  SOLDIER_RANK_SPECS,
  computeSoldierHitDamage,
  getNextRankPromotionCost,
  promoteCastleSoldier,
} from '../SoldierRanks';
import { ENEMY_ID, PLAYER_ID, createRomanSkirmish } from '../SkirmishSetup';
import {
  callCastleSoldierToTower,
  getBuildingGarrisonBreakdown,
  getTowerSoldierTransferLists,
  launchTowerAssault,
  planTowerAssault,
  sendTowerSoldierToCastle,
  setTowerGarrisonTarget,
} from '../TowerWarfare';
import { Terrain, UnitKind, UnitStance } from '../types';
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

  test('promotes stationed soldiers strictly inside the starting Castle using Gold (0->3) and Gold + Wine for General (3->4)', () => {
    const loop = new GameLoop(makeFlatMap(32, 32));
    const castle = addBuilding(loop, BuildingType.Castle, 10, 10, 1);
    const tower = addBuilding(loop, BuildingType.GuardTower, 16, 10, 1);
    const castleSw = stationSoldier(loop, castle, UnitKind.Swordsman, 0);
    const towerSw = stationSoldier(loop, tower, UnitKind.Swordsman, 0);

    // Fails inside a GuardTower even with plenty of Gold & Wine
    loop.economy.addResource(ResourceType.Gold, 15, 1);
    loop.economy.addResource(ResourceType.Wine, 2, 1);
    expect(promoteCastleSoldier(loop.economy, loop.unitManager, tower.index, 1, UnitKind.Swordsman, 0, 'romans').ok).toBe(false);
    expect(towerSw.rank).toBe(0);

    // Ranks 0 -> 1 -> 2 -> 3 require ONLY Gold (even with 0 Wine)
    loop.economy.removeResource(ResourceType.Wine, 2, 1);
    for (let r = 0; r < 3; r++) {
      const res = promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Swordsman, r, 'romans');
      expect(res.ok).toBe(true);
      expect(res.newRank).toBe(r + 1);
    }
    expect(castleSw.rank).toBe(3);
    expect(loop.economy.getResource(ResourceType.Gold, 1)).toBe(9); // 15 - (1+2+3)

    // Final rank 3 -> 4 (General) requires 4 Gold + 2 Wine for Romans
    expect(promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Swordsman, 3, 'romans').ok).toBe(false);
    loop.economy.addResource(ResourceType.Wine, 2, 1);
    const finalRes = promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Swordsman, 3, 'romans');
    expect(finalRes.ok).toBe(true);
    expect(finalRes.newRank).toBe(4);
    expect(castleSw.rank).toBe(4);
    expect(castleSw.hp).toBe(400);
    expect(loop.economy.getResource(ResourceType.Gold, 1)).toBe(5); // 9 - 4
    expect(loop.economy.getResource(ResourceType.Wine, 1)).toBe(0);

    // Cannot promote past Rank 4
    expect(promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Swordsman, 4, 'romans').ok).toBe(false);

    // Rank 0 -> 1 still succeeds with 0 Wine/Beer as long as Gold is available
    stationSoldier(loop, castle, UnitKind.Bowman, 0);
    expect(promoteCastleSoldier(loop.economy, loop.unitManager, castle.index, 1, UnitKind.Bowman, 0, 'romans').ok).toBe(true);
    expect(loop.economy.getResource(ResourceType.Gold, 1)).toBe(4);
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

    // Enemy Swordsman takes the undefended tower
    const attacker = loop.unitManager.spawnUnit(UnitKind.Swordsman, 41, 40);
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
});
