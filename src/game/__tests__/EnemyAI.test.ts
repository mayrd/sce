import { createRomanSkirmish, PLAYER_ID, ENEMY_ID } from '../SkirmishSetup';
import { DIFFICULTY_TUNING, EnemyAI } from '../EnemyAI';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { evaluateCouchMatchOutcome } from '../CouchMatchSetup';
import { BuildingType, RESOURCE_COUNT } from '../../economy/types';
import { TOWER_ASSAULT_RANGE } from '../TowerWarfare';
import { Terrain, UnitKind, UnitStance, UnitState } from '../types';

describe('EnemyAI', () => {
  test('dispatches deployed non-garrisoned enemy defenders when a player unit approaches the outpost', () => {
    const loop = createRomanSkirmish();
    const enemyCastle = loop.economy.buildings.find(b => b.ownerId === ENEMY_ID)!;

    // Deployed perimeter guard (starting soldiers stay garrisoned inside Castle/Tower)
    const deployedGuard = loop.unitManager.spawnUnit(UnitKind.Swordsman, enemyCastle.x - 2, enemyCastle.y - 2);
    deployedGuard.ownerId = ENEMY_ID;

    // Spawn a player soldier near the enemy castle
    const scout = loop.unitManager.spawnUnit(UnitKind.Swordsman, enemyCastle.x - 8, enemyCastle.y - 8);
    scout.ownerId = PLAYER_ID;

    const ai = new EnemyAI(loop.map, loop.economy, loop.unitManager);
    for (let i = 0; i < 5; i++) ai.tick();

    const movingEnemies = loop.unitManager
      .getAliveUnits()
      .filter(u => u.ownerId === ENEMY_ID && u.state === UnitState.Moving);
    expect(movingEnemies.length).toBeGreaterThan(0);
  });

  test('enemy GuardTower fires defensive arrows from its real garrisoned Bowman', () => {
    const loop = createRomanSkirmish();
    const enemyTower = loop.economy.buildings.find(b => b.ownerId === ENEMY_ID && b.x !== Math.floor(loop.map.width * 0.72))!;

    const attacker = loop.unitManager.spawnUnit(UnitKind.Swordsman, enemyTower.x - 3, enemyTower.y - 2);
    attacker.ownerId = PLAYER_ID;
    const hpBefore = attacker.hp;

    let projectilesFired = 0;
    for (let i = 0; i < 60; i++) {
      loop.state.ticks++;
      loop.tickPlayerDefenseAndHealing();
      projectilesFired += loop.drainTowerProjectiles().length;
    }

    expect(attacker.hp).toBeLessThan(hpBefore);
    expect(projectilesFired).toBeGreaterThan(0);
  });

  test('expands enemy settlement with new buildings over time', () => {
    const loop = createRomanSkirmish();
    const initialCount = loop.economy.buildings.filter(b => b.ownerId === ENEMY_ID).length;
    const ai = new EnemyAI(loop.map, loop.economy, loop.unitManager);

    for (let i = 0; i < 305; i++) ai.tick();

    const afterCount = loop.economy.buildings.filter(b => b.ownerId === ENEMY_ID).length;
    expect(afterCount).toBeGreaterThan(initialCount);
  });

  test('holds off raids during the buildup grace window across easy/normal/hard difficulties', () => {
    expect(DIFFICULTY_TUNING.hard.firstRaidTick).toBeLessThan(DIFFICULTY_TUNING.normal.firstRaidTick);
    expect(DIFFICULTY_TUNING.normal.firstRaidTick).toBeLessThan(DIFFICULTY_TUNING.easy.firstRaidTick);

    for (const diff of ['easy', 'normal'] as const) {
      const loop = createRomanSkirmish({ width: 80, height: 80, difficulty: diff });
      const enemyCastle = loop.economy.buildings.find((b) => b.ownerId === ENEMY_ID)!;
      // Give the AI a full strike squad immediately
      for (let i = 0; i < 8; i++) {
        const u = loop.unitManager.spawnUnit(UnitKind.Swordsman, enemyCastle.x - 1, enemyCastle.y + 1);
        u.ownerId = ENEMY_ID;
      }

      const ai = new EnemyAI(loop.map, loop.economy, loop.unitManager, diff);
      const limit = DIFFICULTY_TUNING[diff].firstRaidTick - 1;
      let raids = 0;
      for (let t = 0; t < limit; t++) {
        ai.tick();
        raids += ai.consumeRaidEvents().length;
      }
      expect(raids).toBe(0);
    }
  });

  test('caps AI Bowman recruitment so Swordsmen keep spawning and raids never deadlock (Issue #255)', () => {
    const loop = createRomanSkirmish({ width: 80, height: 80, difficulty: 'hard' });
    const maxBowmen = Math.max(2, Math.floor(DIFFICULTY_TUNING.hard.maxGarrison * 0.3));
    const ai = new EnemyAI(loop.map, loop.economy, loop.unitManager, 'hard', () => false, ENEMY_ID, {
      allowRaids: false,
      allowExpand: false,
      allowInterceptorDispatch: false,
    });

    for (let t = 0; t < DIFFICULTY_TUNING.hard.reinforceInterval * 20; t++) {
      ai.tick();
    }

    const aiFighters = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === ENEMY_ID && u.canFight());
    const bowmen = aiFighters.filter((u) => u.kind === UnitKind.Bowman);
    const swordsmen = aiFighters.filter((u) => u.kind === UnitKind.Swordsman);

    expect(aiFighters.length).toBe(DIFFICULTY_TUNING.hard.maxGarrison);
    expect(bowmen.length).toBeLessThanOrEqual(maxBowmen);
    expect(swordsmen.length).toBeGreaterThanOrEqual(DIFFICULTY_TUNING.hard.maxGarrison - maxBowmen);
  });

  test('AI holding a forward GuardTower raids and destroys an undefended enemy Castle (Issue #255)', () => {
    const map = new GameMap(64, 64);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const t = map.get(x, y)!;
        t.terrain = Terrain.Grass;
        t.elevation = 1;
        t.territory = 0;
      }
    }

    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const mkB = (kind: number, x: number, y: number, ownerId: number, hp = 300) => {
      const b = {
        index: loop.economy.nextBuildingIndex++,
        kind,
        x,
        y,
        hp,
        maxHp: hp,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(RESOURCE_COUNT).fill(0),
        outputBuffer: new Array(RESOURCE_COUNT).fill(0),
        assignedSettlers: [] as number[],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId,
        garrisonUnitIds: [] as number[],
      };
      loop.economy.buildings.push(b);
      return b;
    };

    const p1Castle = mkB(BuildingType.Castle, 16, 16, PLAYER_ID, 500);
    // Distractor tower closer to AI home Castle than P1 Castle, but much farther than AI's forward tower
    mkB(BuildingType.GuardTower, 38, 38, PLAYER_ID, 300);

    const aiCastle = mkB(BuildingType.Castle, 52, 52, ENEMY_ID, 500);
    const aiForwardTower = mkB(BuildingType.GuardTower, 26, 26, ENEMY_ID, 300);

    // AI has many Bowmen indoors + 3 Swordsmen in the forward tower (and 1 Bowman reserve inside Castle)
    for (let i = 0; i < 6; i++) {
      const bw = loop.unitManager.spawnUnit(UnitKind.Bowman, aiCastle.x, aiCastle.y);
      bw.ownerId = ENEMY_ID;
      bw.stance = UnitStance.StandGround;
      loop.economy.garrisonUnit(aiCastle.index, bw.id);
      bw.garrison(aiCastle.index);
    }
    for (let i = 0; i < 3; i++) {
      const sw = loop.unitManager.spawnUnit(UnitKind.Swordsman, aiForwardTower.x, aiForwardTower.y);
      sw.ownerId = ENEMY_ID;
      sw.stance = UnitStance.StandGround;
      loop.economy.garrisonUnit(aiForwardTower.index, sw.id);
      sw.garrison(aiForwardTower.index);
    }

    loop.enemyAI = new EnemyAI(
      loop.map,
      loop.economy,
      loop.unitManager,
      'hard',
      (a, b) => loop.diplomacy.isHostile(a, b),
      ENEMY_ID,
      { allowExpand: false, allowInterceptorDispatch: false, firstRaidTickOverride: 2 },
    );
    loop.aiControllers = [loop.enemyAI];
    loop.territoryManager.updateTerritory();

    expect(evaluateCouchMatchOutcome(loop, PLAYER_ID)).toBe('playing');

    for (let t = 0; t < 500; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      if (p1Castle.hp <= 0) break;
    }

    expect(p1Castle.hp).toBe(0);
    expect(evaluateCouchMatchOutcome(loop, PLAYER_ID)).toBe('defeat');
  });

  test('EnemyAI lakeside raid drops raiders onto land, skips under-attack towers, and never hijacks active raiders (Issue #275)', () => {
    const map = new GameMap(48, 48);
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        const t = map.get(x, y)!;
        t.terrain = Terrain.Grass;
        t.elevation = 0;
        t.territory = 0;
      }
    }
    // Paint Water directly at (src.x + 1, src.y + 1) = (25, 25) and south shore
    for (let y = 25; y <= 28; y++) {
      for (let x = 23; x <= 27; x++) {
        map.get(x, y)!.terrain = Terrain.Water;
      }
    }

    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const mkB = (kind: number, x: number, y: number, ownerId: number) => {
      const b = {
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
        assignedSettlers: [] as number[],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId,
        garrisonUnitIds: [] as number[],
      };
      loop.economy.buildings.push(b);
      return b;
    };

    const p1Tower = mkB(BuildingType.GuardTower, 10, 20, PLAYER_ID);
    const aiTower = mkB(BuildingType.GuardTower, 24, 24, ENEMY_ID);
    const soldiers: Array<import('../Unit').Unit> = [];
    for (let i = 0; i < 3; i++) {
      const s = loop.unitManager.spawnUnit(UnitKind.Swordsman, aiTower.x, aiTower.y);
      s.ownerId = ENEMY_ID;
      s.stance = UnitStance.StandGround;
      loop.economy.garrisonUnit(aiTower.index, s.id);
      s.garrison(aiTower.index);
      soldiers.push(s);
    }
    // Add 2 extra Swordsmen in Castle so raidMinSquad is met even without pulling from aiTower
    // Place AI Castle within TOWER_ASSAULT_RANGE (21.63 <= 25) of p1Tower (10,20), outside intruder contest radius & water block
    const aiCastle = mkB(BuildingType.Castle, 28, 32, ENEMY_ID);
    const castleSws = [];
    for (let i = 0; i < 3; i++) {
      const s = loop.unitManager.spawnUnit(UnitKind.Swordsman, aiCastle.x, aiCastle.y);
      s.ownerId = ENEMY_ID;
      s.stance = UnitStance.StandGround;
      loop.economy.garrisonUnit(aiCastle.index, s.id);
      s.garrison(aiCastle.index);
      castleSws.push(s);
    }

    const ai = new EnemyAI(
      loop.map,
      loop.economy,
      loop.unitManager,
      'hard',
      (a, b) => loop.diplomacy.isHostile(a, b),
      ENEMY_ID,
      { allowExpand: false, allowInterceptorDispatch: true, firstRaidTickOverride: 1 },
    );

    // Part A: With a hostile near aiTower, aiTower must NOT launch raiders from itself
    const intruder = loop.unitManager.spawnUnit(UnitKind.Swordsman, 21, 22);
    intruder.ownerId = PLAYER_ID;
    ai.tick();
    expect(aiTower.garrisonUnitIds).toHaveLength(3);
    // Castle raiders (outside attack) launched cleanly
    expect(castleSws.some((s) => !s.isGarrisoned())).toBe(true);

    // Part B: Remove intruder, reset castle raiders indoors, and test lakeside tower raid spawns on passable land (NOT Water (25,25))
    intruder.takeDamage(9999);
    for (const s of castleSws) {
      if (!s.isGarrisoned()) {
        s.assaultTargetBuildingIndex = null;
        s.attackBuildingIndex = null;
        s.path = null;
        s.x = aiCastle.x;
        s.y = aiCastle.y;
        loop.economy.garrisonUnit(aiCastle.index, s.id);
        s.garrison(aiCastle.index);
      }
    }
    const ai2 = new EnemyAI(
      loop.map,
      loop.economy,
      loop.unitManager,
      'hard',
      (a, b) => loop.diplomacy.isHostile(a, b),
      ENEMY_ID,
      { allowExpand: false, allowInterceptorDispatch: true, firstRaidTickOverride: 1 },
    );
    ai2.tick();
    const launchedFromTower = soldiers.filter((s) => !s.isGarrisoned());
    expect(launchedFromTower.length).toBeGreaterThanOrEqual(1);
    for (const r of launchedFromTower) {
      expect(map.get(Math.floor(r.x), Math.floor(r.y))?.terrain).not.toBe(Terrain.Water);
      expect(r.assaultTargetBuildingIndex).toBe(p1Tower.index);
    }

    // Part C: dispatchDefenders must not overwrite an active raider's path/target
    const activeRaider = launchedFromTower[0];
    const savedTargetX = activeRaider.targetX;
    const savedTargetY = activeRaider.targetY;
    const flanker = loop.unitManager.spawnUnit(UnitKind.Swordsman, 28, 22);
    flanker.ownerId = PLAYER_ID;
    for (let t = 0; t < 10; t++) ai2.tick();
    expect(activeRaider.assaultTargetBuildingIndex).toBe(p1Tower.index);
    expect(activeRaider.targetX).toBe(savedTargetX);
    expect(activeRaider.targetY).toBe(savedTargetY);
  });

  function makeFlatLoop(size = 64) {
    const map = new GameMap(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const t = map.get(x, y)!;
        t.terrain = Terrain.Grass;
        t.elevation = 0;
        t.territory = 0;
      }
    }
    const loop = new GameLoop(map);
    loop.state.isPaused = false;
    loop.diplomacy.setTeam(1, 1);
    loop.diplomacy.setTeam(2, 2);

    const mkB = (kind: number, x: number, y: number, ownerId: number) => {
      const b = {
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
        assignedSettlers: [] as number[],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId,
        garrisonUnitIds: [] as number[],
      };
      loop.economy.buildings.push(b);
      return b;
    };

    const garrison = (b: ReturnType<typeof mkB>, count: number, ownerId: number) => {
      const list = [];
      for (let i = 0; i < count; i++) {
        const s = loop.unitManager.spawnUnit(UnitKind.Swordsman, b.x, b.y);
        s.ownerId = ownerId;
        s.stance = UnitStance.StandGround;
        loop.economy.garrisonUnit(b.index, s.id);
        s.garrison(b.index);
        list.push(s);
      }
      return list;
    };

    return { loop, mkB, garrison };
  }

  test('blocks AI raids when all hostile military buildings are beyond TOWER_ASSAULT_RANGE (26 tiles)', () => {
    const { loop, mkB, garrison } = makeFlatLoop(64);
    mkB(BuildingType.Castle, 10, 10, PLAYER_ID);
    const aiCastle = mkB(BuildingType.Castle, 10 + TOWER_ASSAULT_RANGE + 1, 10, ENEMY_ID);
    const aiSws = garrison(aiCastle, 6, ENEMY_ID);

    const ai = new EnemyAI(
      loop.map,
      loop.economy,
      loop.unitManager,
      'hard',
      (a, b) => loop.diplomacy.isHostile(a, b),
      ENEMY_ID,
      { allowExpand: false, allowInterceptorDispatch: false, firstRaidTickOverride: 1 },
    );

    ai.tick();
    expect(ai.consumeRaidEvents()).toHaveLength(0);
    expect(aiCastle.garrisonUnitIds).toHaveLength(6);
    expect(aiSws.every((s) => s.isGarrisoned() && s.assaultTargetBuildingIndex === null)).toBe(true);
  });

  test('launches AI raid at exactly TOWER_ASSAULT_RANGE (25 tiles) pulling raiders ONLY from in-range buildings', () => {
    const { loop, mkB, garrison } = makeFlatLoop(64);
    const p1Tower = mkB(BuildingType.GuardTower, 10, 10, PLAYER_ID);
    garrison(p1Tower, 1, PLAYER_ID);

    const forwardTower = mkB(BuildingType.GuardTower, 10 + TOWER_ASSAULT_RANGE, 10, ENEMY_ID);
    const forwardSws = garrison(forwardTower, 3, ENEMY_ID);

    const homeCastle = mkB(BuildingType.Castle, 10 + TOWER_ASSAULT_RANGE + 7, 10, ENEMY_ID);
    const castleSws = garrison(homeCastle, 5, ENEMY_ID);

    const ai = new EnemyAI(
      loop.map,
      loop.economy,
      loop.unitManager,
      'hard',
      (a, b) => loop.diplomacy.isHostile(a, b),
      ENEMY_ID,
      { allowExpand: false, allowInterceptorDispatch: false, firstRaidTickOverride: 1 },
    );

    ai.tick();
    const raids = ai.consumeRaidEvents();
    expect(raids).toHaveLength(1);
    const launched = forwardSws.filter((s) => !s.isGarrisoned());
    expect(launched).toHaveLength(2);
    expect(launched.every((s) => s.homeBuildingIndex === forwardTower.index)).toBe(true);
    expect(launched.every((s) => s.assaultTargetBuildingIndex === p1Tower.index)).toBe(true);
    // Home Castle is 32 tiles away (> 25) -> zero soldiers pulled from Castle
    expect(homeCastle.garrisonUnitIds).toHaveLength(5);
    expect(castleSws.every((s) => s.isGarrisoned())).toBe(true);
  });

  test('aborts AI raid when in-range tower has only 1 spare Swordsman and extra soldiers sit outside TOWER_ASSAULT_RANGE', () => {
    const { loop, mkB, garrison } = makeFlatLoop(64);
    const p1Tower = mkB(BuildingType.GuardTower, 10, 10, PLAYER_ID);
    garrison(p1Tower, 1, PLAYER_ID);

    const forwardTower = mkB(BuildingType.GuardTower, 10 + TOWER_ASSAULT_RANGE, 10, ENEMY_ID);
    const forwardSws = garrison(forwardTower, 2, ENEMY_ID);

    const homeCastle = mkB(BuildingType.Castle, 10 + TOWER_ASSAULT_RANGE + 7, 10, ENEMY_ID);
    const castleSws = garrison(homeCastle, 5, ENEMY_ID);

    const ai = new EnemyAI(
      loop.map,
      loop.economy,
      loop.unitManager,
      'hard',
      (a, b) => loop.diplomacy.isHostile(a, b),
      ENEMY_ID,
      { allowExpand: false, allowInterceptorDispatch: false, firstRaidTickOverride: 1 },
    );

    ai.tick();
    expect(ai.consumeRaidEvents()).toHaveLength(0);
    expect(forwardTower.garrisonUnitIds).toHaveLength(2);
    expect(forwardSws.every((s) => s.isGarrisoned())).toBe(true);
    expect(homeCastle.garrisonUnitIds).toHaveLength(5);
    expect(castleSws.every((s) => s.isGarrisoned())).toBe(true);
  });

  test('skips incomplete military construction sites in launchCounterRaid and attacks once completed', () => {
    const { loop, mkB, garrison } = makeFlatLoop(64);
    const p1Site = mkB(BuildingType.GuardTower, 10, 10, PLAYER_ID);
    p1Site.constructionProgress = 0.0;
    p1Site.isActive = false;

    const aiTower = mkB(BuildingType.GuardTower, 10 + 12, 10, ENEMY_ID);
    const aiSws = garrison(aiTower, 5, ENEMY_ID);

    const makeAi = () =>
      new EnemyAI(
        loop.map,
        loop.economy,
        loop.unitManager,
        'hard',
        (a, b) => loop.diplomacy.isHostile(a, b),
        ENEMY_ID,
        { allowExpand: false, allowInterceptorDispatch: false, firstRaidTickOverride: 1 },
      );

    const ai0 = makeAi();
    ai0.tick();
    expect(ai0.consumeRaidEvents()).toHaveLength(0);
    expect(aiSws.every((s) => s.isGarrisoned())).toBe(true);

    // Still under construction (50%) -> still skipped
    p1Site.constructionProgress = 0.5;
    const ai50 = makeAi();
    ai50.tick();
    expect(ai50.consumeRaidEvents()).toHaveLength(0);
    expect(aiSws.every((s) => s.isGarrisoned())).toBe(true);

    // Complete -> now eligible raid target
    p1Site.constructionProgress = 1.0;
    p1Site.isActive = true;
    const ai100 = makeAi();
    ai100.tick();
    expect(ai100.consumeRaidEvents()).toHaveLength(1);
    expect(aiSws.some((s) => !s.isGarrisoned() && s.assaultTargetBuildingIndex === p1Site.index)).toBe(true);
  });
});
