import { createRomanSkirmish, PLAYER_ID, ENEMY_ID } from '../SkirmishSetup';
import { DIFFICULTY_TUNING, EnemyAI } from '../EnemyAI';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
import { evaluateCouchMatchOutcome } from '../CouchMatchSetup';
import { BuildingType, RESOURCE_COUNT } from '../../economy/types';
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
});
