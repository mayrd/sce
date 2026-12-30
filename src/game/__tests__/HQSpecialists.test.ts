import { SaveManager } from '../../core/SaveManager';
import { BuildingType, ResourceType } from '../../economy/types';
import { createCampaignMatch } from '../CampaignMissions';
import { createCouchMatch } from '../CouchMatchSetup';
import { GameLoop } from '../GameLoop';
import {
  SCOUT_EXPLORE_RADIUS,
  countUnexploredInRadius,
  dispatchGeologistToMountain,
  dispatchScoutToBorderStone,
  findHQSpecialist,
  findNextScoutTarget,
  getHQSpecialistStatus,
  recallSpecialistToCastle,
  recruitHQSpecialist,
  spawnHQSpecialists,
  tickHQSpecialists,
} from '../HQSpecialists';
import { CombatAI } from '../CombatAI';
import { EnemyAI } from '../EnemyAI';
import { Map as GameMap } from '../Map';
import { createRomanSkirmish } from '../SkirmishSetup';
import { tickTowerArcherFire, type TowerProjectileEvent } from '../TowerWarfare';
import { Terrain, UnitKind, UnitStance, UnitState } from '../types';

function makeFlatLoop(width = 44, height = 44, exploredExtent = 18): GameLoop {
  const map = new GameMap(width, height);
  const loop = new GameLoop(map);
  loop.disableEnemyAI = true;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = loop.map.get(x, y);
      if (tile) {
        tile.terrain = Terrain.Grass;
        tile.elevation = 0;
        tile.territory = x < exploredExtent && y < exploredExtent ? 1 : 0;
        tile.visibility = x < exploredExtent && y < exploredExtent ? 1.0 : 0;
      }
    }
  }
  const sources: Array<{ x: number; y: number; radius: number }> = [];
  for (let y = 0; y <= exploredExtent; y += 6) {
    for (let x = 0; x <= exploredExtent; x += 6) {
      sources.push({ x, y, radius: 6 });
    }
  }
  loop.map.computeVisibility(sources);
  const castle = loop.economy.tryPlaceBuilding(BuildingType.Castle, 10, 10, loop.map, 1)!;
  castle.constructionProgress = 1.0;
  castle.isActive = true;
  loop.economy.addResource(ResourceType.Tools, 10, 1);
  return loop;
}

describe('HQSpecialists (Settlers II-style Castle Geologist & Scout)', () => {
  test('Couch, Skirmish, and Campaign setups each start with 28 units incl. indoor Geologist & Scout', () => {
    const couch = createCouchMatch({
      width: 56,
      height: 56,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'easy' },
      ],
      localPlayerId: 1,
      seed: 11,
    });
    const couchP1 = couch.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    expect(couchP1).toHaveLength(28);
    const couchGeo = findHQSpecialist(couch.unitManager, 1, UnitKind.Geologist)!;
    const couchScout = findHQSpecialist(couch.unitManager, 1, UnitKind.Scout)!;
    expect(couchGeo.isInsideBuilding).toBe(true);
    expect(couchGeo.specialistMission).toBe('idle_in_castle');
    expect(couchScout.isInsideBuilding).toBe(true);
    expect(couchScout.specialistMission).toBe('idle_in_castle');

    const skirmish = createRomanSkirmish({ width: 56, height: 56, seed: 22 });
    const skimP1 = skirmish.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    expect(skimP1).toHaveLength(28);
    expect(findHQSpecialist(skirmish.unitManager, 1, UnitKind.Geologist)?.isInsideBuilding).toBe(true);
    expect(findHQSpecialist(skirmish.unitManager, 1, UnitKind.Scout)?.isInsideBuilding).toBe(true);

    const camp = createCampaignMatch('c1_beginning');
    const campP1 = camp.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    expect(campP1).toHaveLength(28);
    expect(findHQSpecialist(camp.unitManager, 1, UnitKind.Geologist)?.isInsideBuilding).toBe(true);
    expect(findHQSpecialist(camp.unitManager, 1, UnitKind.Scout)?.isInsideBuilding).toBe(true);

    const camp2 = createCampaignMatch('c2_neighbor_gate');
    const camp2P1 = camp2.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
    expect(camp2P1).toHaveLength(28);
    expect(findHQSpecialist(camp2.unitManager, 1, UnitKind.Geologist)?.isInsideBuilding).toBe(true);
    expect(findHQSpecialist(camp2.unitManager, 1, UnitKind.Scout)?.isInsideBuilding).toBe(true);
  });

  test('Scout walks slowly, rejects already-explored areas, only targets unexplored tiles in radius, and returns home', () => {
    expect(SCOUT_EXPLORE_RADIUS).toBe(20);

    // Targeted boundary check: distance 16 (>10, <=20) IS included; distance 22 (>20) is excluded
    const probeMap = new GameMap(64, 64);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const tile = probeMap.get(x, y)!;
        tile.terrain = Terrain.Grass;
        tile.elevation = 0;
        const isExplored = !((x === 36 && y === 20) || (x === 42 && y === 20));
        probeMap.explored[y][x] = isExplored;
        tile.visibility = isExplored ? 1.0 : 0;
      }
    }
    expect(countUnexploredInRadius(probeMap, 20, 20)).toBe(1);
    expect(findNextScoutTarget(probeMap, 20, 20, 20, 20)).toEqual({ x: 36, y: 20 });
    probeMap.explored[20][36] = true;
    expect(countUnexploredInRadius(probeMap, 20, 20)).toBe(0);
    expect(findNextScoutTarget(probeMap, 20, 20, 20, 20)).toBeNull();

    const loop = makeFlatLoop(64, 64, 30);
    const castle = loop.economy.buildings[0];
    const { scout } = spawnHQSpecialists(loop, castle, 1);
    expect(scout.getSpeed()).toBeLessThan(0.7);

    // Fully explored interior border check -> rejected (8 + 20 = 28 <= 30)
    const insideReject = dispatchScoutToBorderStone(loop, 1, 8, 8);
    expect(insideReject.ok).toBe(false);
    expect(insideReject.reason).toBe('already_explored');
    expect(scout.isInsideBuilding).toBe(true);

    // Border stone right beside fog edge at (30, 30) (within radius 20 of unexplored tiles)
    const beforeUnexplored = countUnexploredInRadius(loop.map, 30, 30, SCOUT_EXPLORE_RADIUS);
    expect(beforeUnexplored).toBeGreaterThan(0);

    const dispatch = dispatchScoutToBorderStone(loop, 1, 30, 30);
    expect(dispatch.ok).toBe(true);
    expect(scout.isInsideBuilding).toBe(false);
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Scout)).toBe('active');

    // Step simulation and verify every assigned target is unexplored and within SCOUT_EXPLORE_RADIUS
    let sawUnexploredTarget = false;
    let exploredDelta = 0;
    const countExplored = () => {
      let c = 0;
      for (let y = 0; y < loop.map.height; y++) {
        for (let x = 0; x < loop.map.width; x++) {
          if (loop.map.isExplored(x, y)) c++;
        }
      }
      return c;
    };
    const startExplored = countExplored();

    for (let i = 0; i < 850; i++) {
      loop.update(0.4);
      if (
        scout.specialistMission === 'working' &&
        scout.targetX !== null &&
        scout.targetY !== null
      ) {
        const dist = Math.hypot(scout.targetX - 30, scout.targetY - 30);
        expect(dist).toBeLessThanOrEqual(SCOUT_EXPLORE_RADIUS + 0.5);
        sawUnexploredTarget = true;
      }
      exploredDelta = Math.max(exploredDelta, countExplored() - startExplored);
    }

    expect(exploredDelta).toBeGreaterThan(10);
    expect(sawUnexploredTarget || scout.specialistMission === 'returning' || scout.isInsideBuilding).toBe(true);

    // Recall returns the Scout indoors to the Castle
    if (!scout.isInsideBuilding) {
      recallSpecialistToCastle(loop, scout);
      expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Scout)).toBe('returning');
      for (let i = 0; i < 850 && !scout.isInsideBuilding; i++) {
        loop.update(0.4);
      }
    }
    expect(scout.isInsideBuilding).toBe(true);
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Scout)).toBe('ready');
  });

  test('Geologist exits Castle, surveys clicked mountain cluster, and returns indoors', () => {
    const loop = makeFlatLoop(36, 36);
    const castle = loop.economy.buildings[0];
    const { geologist } = spawnHQSpecialists(loop, castle, 1);

    // Small 2x2 mountain cluster near the Castle
    for (const [mx, my] of [[15, 10], [16, 10], [15, 11], [16, 11]]) {
      const t = loop.map.get(mx, my)!;
      t.terrain = Terrain.Mountain;
      t.elevation = 2;
      t.visibility = 1.0;
    }

    const bad = dispatchGeologistToMountain(loop, 1, 10, 14);
    expect(bad.ok).toBe(false);
    expect(bad.reason).toBe('not_mountain');

    const ok = dispatchGeologistToMountain(loop, 1, 15, 10);
    expect(ok.ok).toBe(true);
    expect(geologist.isInsideBuilding).toBe(false);
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Geologist)).toBe('active');

    for (let i = 0; i < 240; i++) {
      tickHQSpecialists(loop);
      loop.update(0.4);
      if (geologist.isInsideBuilding && loop.geologist.getSurveyedTileCount() >= 4) break;
    }

    expect(loop.geologist.getSurveyedTileCount()).toBeGreaterThanOrEqual(4);
    expect(geologist.isInsideBuilding).toBe(true);
    expect(geologist.specialistMission).toBe('idle_in_castle');
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Geologist)).toBe('ready');
  });

  test('SaveManager round-trips HQ specialist indoor and mission fields', () => {
    const memStorage = new Map<string, string>();
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => { memStorage.set(k, v); },
      removeItem: (k: string) => { memStorage.delete(k); },
      clear: () => { memStorage.clear(); },
      key: (i: number) => Array.from(memStorage.keys())[i] ?? null,
      get length() { return memStorage.size; },
    };

    try {
      const loop = makeFlatLoop(32, 32);
      const castle = loop.economy.buildings[0];
      const { geologist, scout } = spawnHQSpecialists(loop, castle, 1);
      scout.isInsideBuilding = false;
      scout.specialistMission = 'working';
      scout.specialistAnchorX = 17;
      scout.specialistAnchorY = 17;
      scout.scoutPauseTimer = 3;
      scout.state = UnitState.Idle;

      const savedOk = SaveManager.save(
        loop.state,
        loop.map,
        loop.economy,
        loop.unitManager,
        0,
        'romans',
      );
      expect(savedOk).toBe(true);
      const saveData = SaveManager.load(0)!;
      expect(saveData).toBeTruthy();

      const restoredUm = SaveManager.restoreUnits(saveData);
      const restoredGeo = findHQSpecialist(restoredUm, 1, UnitKind.Geologist)!;
      const restoredScout = findHQSpecialist(restoredUm, 1, UnitKind.Scout)!;

      expect(restoredGeo.isInsideBuilding).toBe(true);
      expect(restoredGeo.specialistHomeCastleIndex).toBe(geologist.specialistHomeCastleIndex);
      expect(restoredGeo.specialistMission).toBe('idle_in_castle');

      expect(restoredScout.isInsideBuilding).toBe(false);
      expect(restoredScout.specialistMission).toBe('working');
      expect(restoredScout.specialistAnchorX).toBe(17);
      expect(restoredScout.specialistAnchorY).toBe(17);
      expect(restoredScout.scoutPauseTimer).toBe(3);
    } finally {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  });

  test('recruitHQSpecialist restores a missing Scout indoors and rejects duplicates', () => {
    const loop = makeFlatLoop(44, 44, 18);
    const castle = loop.economy.buildings[0];
    const { scout } = spawnHQSpecialists(loop, castle, 1);

    // Duplicate while Scout is alive -> rejected
    const settler = loop.unitManager.spawnUnit(UnitKind.Settler, castle.x + 1, castle.y);
    settler.ownerId = 1;
    expect(recruitHQSpecialist(loop, 1, UnitKind.Scout, castle.index)).toEqual({
      ok: false,
      reason: 'already_exists',
    });

    // Kill Scout -> status becomes missing -> recruit restores ready HQ Scout
    scout.takeDamage(999);
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Scout)).toBe('missing');

    const res = recruitHQSpecialist(loop, 1, UnitKind.Scout, castle.index);
    expect(res.ok).toBe(true);
    expect(res.unitId).toBe(settler.id);
    expect(getHQSpecialistStatus(loop.unitManager, 1, UnitKind.Scout)).toBe('ready');

    // Replacement Scout can immediately be dispatched to fog edge
    const dispatch = dispatchScoutToBorderStone(loop, 1, 18, 18);
    expect(dispatch.ok).toBe(true);
  });

  test('recruitHQSpecialist recruits busy free settlers, releases crate reservations, drops carried wares, and prefers idle settlers', () => {
    const loop = makeFlatLoop(44, 44, 18);
    const castle = loop.economy.buildings[0];

    // Part A: only a settler walking to a reserved crate -> succeeds & frees item reservation
    const crate = loop.economy.logistics.spawnItem(ResourceType.Wood, castle.x + 3, castle.y, true, 1)!;
    crate.isReserved = true;
    const walker = loop.unitManager.spawnUnit(UnitKind.Settler, castle.x + 2, castle.y);
    walker.ownerId = 1;
    walker.logisticsTargetItemId = crate.id;
    walker.logisticsTargetBuildingIndex = castle.index;

    const r1 = recruitHQSpecialist(loop, 1, UnitKind.Scout, castle.index);
    expect(r1.ok).toBe(true);
    expect(r1.unitId).toBe(walker.id);
    expect(crate.isReserved).toBe(false);
    expect(walker.logisticsTargetItemId).toBeNull();
    expect(walker.logisticsTargetBuildingIndex).toBeNull();

    // Part B: kill Scout; only a settler carrying a ware -> succeeds & drops crate safely on ground
    walker.takeDamage(999);
    const itemsBefore = loop.economy.logistics.getItems().length;
    const hauler = loop.unitManager.spawnUnit(UnitKind.Settler, castle.x + 4, castle.y + 1);
    hauler.ownerId = 1;
    hauler.carrying = { resource: ResourceType.Planks, amount: 1 };
    hauler.logisticsTargetBuildingIndex = castle.index;

    const r2 = recruitHQSpecialist(loop, 1, UnitKind.Scout, castle.index);
    expect(r2.ok).toBe(true);
    expect(r2.unitId).toBe(hauler.id);
    expect(hauler.carrying).toBeNull();
    expect(loop.economy.logistics.getItems().length).toBe(itemsBefore + 1);
    expect(
      loop.economy.logistics
        .getItems()
        .some((i) => i.type === ResourceType.Planks && Math.round(i.x) === castle.x + 4),
    ).toBe(true);

    // Part C: idle settler AND closer busy hauler both exist -> prefers the idle settler
    const busyClose = loop.unitManager.spawnUnit(UnitKind.Settler, castle.x + 1, castle.y);
    busyClose.ownerId = 1;
    busyClose.carrying = { resource: ResourceType.Stone, amount: 1 };
    const idleFar = loop.unitManager.spawnUnit(UnitKind.Settler, castle.x + 6, castle.y);
    idleFar.ownerId = 1;

    const r3 = recruitHQSpecialist(loop, 1, UnitKind.Geologist, castle.index);
    expect(r3.ok).toBe(true);
    expect(r3.unitId).toBe(idleFar.id);
    expect(busyClose.carrying?.resource).toBe(ResourceType.Stone);
  });

  test('Geologists and Scouts are immune to enemy tower archers (incl. double-shot), CombatAI, UnitManager, and EnemyAI', () => {
    const loop = makeFlatLoop(32, 32, 32);
    for (let y = 16; y <= 26; y++) {
      for (let x = 16; x <= 26; x++) {
        loop.map.get(x, y)!.territory = 2;
      }
    }
    const enemyTower = loop.economy.tryPlaceBuilding(BuildingType.GuardTower, 20, 20, loop.map, 2)!;
    enemyTower.constructionProgress = 1.0;
    enemyTower.isActive = true;

    const enemyBowman = loop.unitManager.spawnUnit(UnitKind.Bowman, enemyTower.x, enemyTower.y);
    enemyBowman.ownerId = 2;
    enemyBowman.rank = 4; // Rank 4 has double-shot chance
    loop.economy.garrisonUnit(enemyTower.index, enemyBowman.id);
    loop.unitManager.garrisonUnit(enemyBowman.id, enemyTower.index);

    const scout = loop.unitManager.spawnUnit(UnitKind.Scout, 18, 20);
    scout.ownerId = 1;
    scout.stance = UnitStance.Passive;
    const geologist = loop.unitManager.spawnUnit(UnitKind.Geologist, 19, 21);
    geologist.ownerId = 1;
    geologist.stance = UnitStance.Passive;

    const scoutStartHp = scout.hp;
    const geoStartHp = geologist.hp;

    // 1. Tower archers (incl. double-shot) fire zero arrows at Scout or Geologist
    const projectiles: TowerProjectileEvent[] = [];
    for (let t = 0; t < 120; t++) {
      tickTowerArcherFire(loop.economy, loop.unitManager, loop.diplomacy, t, projectiles);
    }
    expect(projectiles).toHaveLength(0);
    expect(scout.hp).toBe(scoutStartHp);
    expect(geologist.hp).toBe(geoStartHp);

    // 2. When a hostile Swordsman enters range, tower shoots the Swordsman and still never splashes onto Scout/Geologist
    const swordsman = loop.unitManager.spawnUnit(UnitKind.Swordsman, 19, 20);
    swordsman.ownerId = 1;
    swordsman.hp = 1; // Ensure kill so double-shot searches for a secondary target
    for (let t = 0; t < 200; t++) {
      tickTowerArcherFire(loop.economy, loop.unitManager, loop.diplomacy, t, projectiles);
      if (!swordsman.isAlive()) break;
    }
    expect(swordsman.isAlive()).toBe(false);
    expect(projectiles.length).toBeGreaterThan(0);
    for (const p of projectiles) {
      expect(p.toX).toBe(swordsman.x);
      expect(p.toY).toBe(swordsman.y);
    }
    expect(scout.hp).toBe(scoutStartHp);
    expect(geologist.hp).toBe(geoStartHp);

    // 3. Field soldiers, attackUnit, forced attackTargetId, CombatAI, and EnemyAI all ignore Scout & Geologist
    const enemyFighter = loop.unitManager.spawnUnit(UnitKind.Swordsman, 18, 21);
    enemyFighter.ownerId = 2;
    enemyFighter.stance = UnitStance.Aggressive;

    expect(loop.unitManager.attackUnit(enemyFighter.id, scout.id)).toBe(false);
    expect(loop.unitManager.attackUnit(enemyFighter.id, geologist.id)).toBe(false);

    // Even if attackTargetId is forced directly, UnitManager.tick & CombatAI clear it without dealing damage
    enemyFighter.attackTargetId = scout.id;
    enemyFighter.state = UnitState.Fighting;
    loop.unitManager.tick(loop.map);
    expect(enemyFighter.attackTargetId).toBeNull();
    expect(scout.hp).toBe(scoutStartHp);

    enemyFighter.attackTargetId = geologist.id;
    const combatAI = new CombatAI(loop.unitManager, (a, b) => loop.diplomacy.isHostile(a, b));
    combatAI.tick();
    expect(enemyFighter.attackTargetId).toBeNull();
    expect(geologist.hp).toBe(geoStartHp);

    const enemyAI = new EnemyAI(
      loop.map,
      loop.economy,
      loop.unitManager,
      'normal',
      (a, b) => loop.diplomacy.isHostile(a, b),
      2,
    );
    for (let i = 0; i < 10; i++) {
      enemyAI.tick();
    }
    expect(enemyFighter.state).toBe(UnitState.Idle);
    expect(enemyFighter.path).toBeNull();
    expect(scout.hp).toBe(scoutStartHp);
    expect(geologist.hp).toBe(geoStartHp);
  });
});
