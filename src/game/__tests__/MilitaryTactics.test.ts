/**
 * Unit tests for Military Depth & Siege Polish:
 * - Patrol, Attack-Move, and Stop tactical orders
 * - War Machine projectile targeting in CombatAI
 * - EnemyAI raid wave early-warning events & GameLoop AlertInbox integration
 *
 * @jest-environment jsdom
 */

import { Map as GameMap } from '../Map';
import { UnitManager } from '../UnitManager';
import { CombatAI } from '../CombatAI';
import { GameLoop } from '../GameLoop';
import { SaveManager } from '../../core/SaveManager';
import { Terrain, UnitKind, UnitStance, UnitState } from '../types';
import { BuildingType } from '../../economy/types';

function makeFlatGrassMap(size = 24): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      map.setTerrain(x, y, Terrain.Grass);
    }
  }
  return map;
}

describe('Military Tactics & Siege Polish', () => {
  it('patrolUnits cycles continuously between origin and destination waypoints', () => {
    const map = makeFlatGrassMap(20);
    const um = new UnitManager();
    const u = um.spawnUnit(UnitKind.Swordsman, 4, 4);
    u.ownerId = 1;
    u.stance = UnitStance.Passive;

    const ordered = um.patrolUnits([u.id], 9, 4, map);
    expect(ordered).toBe(1);
    expect(u.stance).toBe(UnitStance.Aggressive);
    expect(u.patrolRoute).toEqual({
      fromX: 4,
      fromY: 4,
      toX: 9,
      toY: 4,
      headingToEnd: true,
    });

    // Simulate arrival at destination waypoint
    u.x = 9;
    u.y = 4;
    u.path = null;
    u.state = UnitState.Idle;

    um.tickTacticalOrders(map);
    expect(u.patrolRoute?.headingToEnd).toBe(false);
    expect(u.state).toBe(UnitState.Moving);
  });

  it('attackMoveUnits resumes march when idle far from target and clears on arrival', () => {
    const map = makeFlatGrassMap(20);
    const um = new UnitManager();
    const u = um.spawnUnit(UnitKind.Bowman, 3, 3);
    u.ownerId = 1;

    expect(um.attackMoveUnits([u.id], 12, 3, map)).toBe(1);
    expect(u.attackMoveTarget).toEqual({ x: 12, y: 3 });

    // Interrupted mid-march (e.g. after finishing combat at x=7)
    u.x = 7;
    u.y = 3;
    u.path = null;
    u.state = UnitState.Idle;
    um.tickTacticalOrders(map);
    expect(u.state).toBe(UnitState.Moving);
    expect(u.attackMoveTarget).toEqual({ x: 12, y: 3 });

    // Arrives at target
    u.x = 12;
    u.y = 3;
    u.path = null;
    u.state = UnitState.Idle;
    um.tickTacticalOrders(map);
    expect(u.attackMoveTarget).toBeNull();
  });

  it('stopUnits halts movement, combat, patrol, and attack-move orders', () => {
    const map = makeFlatGrassMap(20);
    const um = new UnitManager();
    const u = um.spawnUnit(UnitKind.Swordsman, 4, 4);
    u.ownerId = 1;

    um.patrolUnits([u.id], 10, 4, map);
    u.attackTargetId = 99;
    expect(um.stopUnits([u.id])).toBe(1);
    expect(u.patrolRoute).toBeNull();
    expect(u.attackMoveTarget).toBeNull();
    expect(u.attackTargetId).toBeNull();
    expect(u.path).toBeNull();
    expect(u.state).toBe(UnitState.Idle);
  });

  it('CombatAI sets projectileTargetX/Y for WarMachine when engaging enemies', () => {
    const um = new UnitManager();
    const catapult = um.spawnUnit(UnitKind.WarMachine, 6, 6);
    catapult.ownerId = 1;
    catapult.stance = UnitStance.Aggressive;

    const enemy = um.spawnUnit(UnitKind.Swordsman, 10, 6);
    enemy.ownerId = 2;
    enemy.stance = UnitStance.Passive;

    const combatAI = new CombatAI(um);
    combatAI.tick();

    expect(catapult.attackTargetId).toBe(enemy.id);
    expect(catapult.projectileTargetX).toBe(enemy.x);
    expect(catapult.projectileTargetY).toBe(enemy.y);
  });

  it('holds off enemy_raid alerts while AI raiders march through fog and alerts once visible', () => {
    const map = makeFlatGrassMap(32);
    const loop = new GameLoop(map);
    loop.enemyAI.setDifficulty('hard'); // firstRaidTick = 1350, raidMinSquad = 5
    loop.enemyAI.setBehaviorOptions({ allowExpand: false });

    // Place Player 1 Castle and Enemy Castle well beyond vision radius (14) and ALERT_RADIUS (16)
    const addBuilding = (
      kind: BuildingType,
      x: number,
      y: number,
      ownerId: number,
      hp = 400,
      desiredSwordsmen?: number,
      desiredBowmen?: number,
    ) => {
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
        inputBuffer: [],
        outputBuffer: [],
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId,
        garrisonUnitIds: [],
        desiredSwordsmen,
        desiredBowmen,
      };
      loop.economy.buildings.push(b);
      return b;
    };

    addBuilding(BuildingType.Castle, 5, 5, 1);
    addBuilding(BuildingType.Castle, 26, 26, 2);
    // Keep staging tower inside TOWER_ASSAULT_RANGE (25) yet safely inside fog (>14 tiles from (5, 5))
    addBuilding(BuildingType.GuardTower, 20, 20, 2, 400, 3, 0);

    // Spawn 7 enemy fighters at the staging tower (in fog at ~21.2 tiles from (5, 5))
    for (let i = 0; i < 7; i++) {
      const e = loop.unitManager.spawnUnit(UnitKind.Swordsman, 20, 20);
      e.ownerId = 2;
      e.stance = UnitStance.StandGround;
    }

    // Advance 600 ticks -> NO early raid during buildup grace window
    let sawEarlyRaid = false;
    for (let t = 0; t < 600; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      const visuals = loop.drainCombatVisualEvents();
      if (visuals.some((v) => v.type === 'raid_warning')) {
        sawEarlyRaid = true;
      }
    }
    expect(sawEarlyRaid).toBe(false);

    // Advance through hard firstRaidTick (1350 ticks total) -> raiders are dispatched in fog, NO alert yet
    let sawFogRaidVisual = false;
    for (let t = 600; t < 1355; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      const visuals = loop.drainCombatVisualEvents();
      if (visuals.some((v) => v.type === 'raid_warning')) {
        sawFogRaidVisual = true;
      }
    }
    const dispatchedRaiders = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === 2 && u.assaultTargetBuildingIndex !== null);
    expect(dispatchedRaiders.length).toBeGreaterThan(0);
    expect(sawFogRaidVisual).toBe(false);
    expect(loop.alertInbox.getAlerts().some((a) => a.code === 'enemy_raid')).toBe(false);

    // Continue advancing ticks until raiders step inside Player 1's vision radius (14 tiles of (5, 5))
    let sawVisibleRaidVisual = false;
    for (let t = 0; t < 600 && !sawVisibleRaidVisual; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      const visuals = loop.drainCombatVisualEvents();
      if (visuals.some((v) => v.type === 'raid_warning')) {
        sawVisibleRaidVisual = true;
      }
    }

    expect(sawVisibleRaidVisual).toBe(true);
    const raidAlert = loop.alertInbox
      .getAlerts()
      .find((a) => a.category === 'warfare' && a.code === 'enemy_raid');
    expect(raidAlert).toBeDefined();
    expect(Math.hypot(raidAlert!.x - 5, raidAlert!.y - 5)).toBeLessThan(14);
  });

  const makeBuilding = (
    loop: GameLoop,
    kind: BuildingType,
    x: number,
    y: number,
    ownerId: number,
    hp = 200,
  ) => {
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
      inputBuffer: [],
      outputBuffer: [],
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

  it('alerts only once a hidden enemy targeting a player GuardTower enters vision', () => {
    const map = makeFlatGrassMap(48);
    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    const tower = makeBuilding(loop, BuildingType.GuardTower, 10, 10, 1);

    const raider = loop.unitManager.spawnUnit(UnitKind.Swordsman, 30, 10);
    raider.ownerId = 2;
    raider.stance = UnitStance.Passive;
    raider.assaultTargetBuildingIndex = tower.index;

    for (let t = 0; t < 35; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(loop.alertInbox.getAlerts().some((a) => a.code === 'enemy_raid')).toBe(false);
    expect(loop.drainCombatVisualEvents().some((v) => v.type === 'raid_warning')).toBe(false);

    // Move raider just inside the GuardTower's vision radius (14)
    raider.x = 20;
    raider.y = 10;
    loop.update(GameLoop.BASE_TICK_INTERVAL);

    const alerts = loop.alertInbox.getAlerts().filter((a) => a.code === 'enemy_raid');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].x).toBe(20);
    expect(alerts[0].y).toBe(10);
    expect(alerts[0].params?.count).toBe(1);
    expect(loop.drainCombatVisualEvents().filter((v) => v.type === 'raid_warning')).toHaveLength(1);
  });

  it('does not trigger enemy_raid for visible enemies not targeting a player military building', () => {
    const map = makeFlatGrassMap(32);
    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    makeBuilding(loop, BuildingType.GuardTower, 10, 10, 1);
    const woodcutter = makeBuilding(loop, BuildingType.Woodcutter, 12, 10, 1, 120);

    const enemy = loop.unitManager.spawnUnit(UnitKind.Swordsman, 15, 10);
    enemy.ownerId = 2;
    enemy.stance = UnitStance.Passive;

    // Visible idle soldier with no target
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(loop.alertInbox.getAlerts().some((a) => a.code === 'enemy_raid')).toBe(false);
    expect(loop.drainCombatVisualEvents().some((v) => v.type === 'raid_warning')).toBe(false);

    // Visible soldier attacking a civilian Woodcutter rather than a tower/military building
    enemy.attackBuildingIndex = woodcutter.index;
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(loop.alertInbox.getAlerts().some((a) => a.code === 'enemy_raid')).toBe(false);
    expect(loop.drainCombatVisualEvents().some((v) => v.type === 'raid_warning')).toBe(false);
  });

  it('does not trigger enemy_raid for visible enemies targeting a third-party AI GuardTower', () => {
    const map = makeFlatGrassMap(32);
    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    makeBuilding(loop, BuildingType.GuardTower, 10, 10, 1);
    const thirdPartyTower = makeBuilding(loop, BuildingType.GuardTower, 16, 10, 3);

    const enemy = loop.unitManager.spawnUnit(UnitKind.Swordsman, 14, 10);
    enemy.ownerId = 2;
    enemy.stance = UnitStance.Passive;
    enemy.assaultTargetBuildingIndex = thirdPartyTower.index;

    for (let t = 0; t < 5; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(loop.alertInbox.getAlerts().some((a) => a.code === 'enemy_raid')).toBe(false);
    expect(loop.drainCombatVisualEvents().some((v) => v.type === 'raid_warning')).toBe(false);
  });

  it('spots raiders near off-camera towers on culled ticks, avoids re-alerting the same wave, and alerts on fresh raiders after cooldown', () => {
    const map = makeFlatGrassMap(64);
    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    loop.viewCuller.setCenter(5, 5);
    loop.viewCuller.setRadius(10);

    const tower = makeBuilding(loop, BuildingType.GuardTower, 48, 48, 1);

    const raider1 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 55, 48);
    raider1.ownerId = 2;
    raider1.stance = UnitStance.Passive;
    raider1.assaultTargetBuildingIndex = tower.index;

    // Non-full tick (tick 1 is full, tick 2+ are culled until 30); place after tick 1
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(loop.alertInbox.getAlerts().filter((a) => a.code === 'enemy_raid')).toHaveLength(1);
    expect(loop.drainCombatVisualEvents().filter((v) => v.type === 'raid_warning')).toHaveLength(1);

    // Clear and test specifically on a culled tick with a fresh raider after cooldown.
    // Hold raider1 at (55, 48) so PR #286's assault auto-march does not capture the undefended tower.
    for (let t = 0; t < 200; t++) {
      raider1.x = 55;
      raider1.y = 48;
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    // Same already-spotted raider staying alive past the 180-tick cooldown must NOT re-spam
    expect(loop.alertInbox.getAlerts().filter((a) => a.code === 'enemy_raid')).toHaveLength(1);
    expect(loop.drainCombatVisualEvents().some((v) => v.type === 'raid_warning')).toBe(false);

    // Ensure next tick is culled (not a multiple of 30)
    while ((loop.state.ticks + 1) % 30 === 0) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    const raider2 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 56, 48);
    raider2.ownerId = 2;
    raider2.stance = UnitStance.Passive;
    raider2.assaultTargetBuildingIndex = tower.index;
    loop.update(GameLoop.BASE_TICK_INTERVAL);

    expect(loop.alertInbox.getAlerts().filter((a) => a.code === 'enemy_raid')).toHaveLength(2);
    expect(loop.drainCombatVisualEvents().filter((v) => v.type === 'raid_warning')).toHaveLength(1);
  });

  it('triggers on visible attackBuildingIndex targeting a player tower and suppresses bogus alerts on save-load', () => {
    const map = makeFlatGrassMap(40);
    const loop = new GameLoop(map);
    loop.disableEnemyAI = true;
    const tower = makeBuilding(loop, BuildingType.GuardTower, 10, 10, 1);

    const raider = loop.unitManager.spawnUnit(UnitKind.Swordsman, 30, 10);
    raider.ownerId = 2;
    raider.stance = UnitStance.Passive;
    raider.attackBuildingIndex = tower.index;

    loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(loop.alertInbox.getAlerts().some((a) => a.code === 'enemy_raid')).toBe(false);

    raider.x = 19;
    raider.y = 10;
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(loop.alertInbox.getAlerts().filter((a) => a.code === 'enemy_raid')).toHaveLength(1);
    loop.drainCombatVisualEvents();

    // Save & reload with persisted assaultTargetBuildingIndex -> already-visible raider must NOT re-emit raid_warning on tick 1
    raider.assaultTargetBuildingIndex = tower.index;
    localStorage.clear();
    expect(loop.save(0)).toBe(true);
    const saveData = SaveManager.load(0)!;
    expect(saveData).not.toBeNull();
    const reloaded = new GameLoop(makeFlatGrassMap(40));
    reloaded.applySaveData(saveData);
    reloaded.disableEnemyAI = true;
    expect(reloaded.unitManager.getAliveUnits().find((u) => u.id === raider.id)?.assaultTargetBuildingIndex).toBe(tower.index);
    reloaded.update(GameLoop.BASE_TICK_INTERVAL);

    expect(reloaded.alertInbox.getAlerts().some((a) => a.code === 'enemy_raid')).toBe(false);
    expect(reloaded.drainCombatVisualEvents().some((v) => v.type === 'raid_warning')).toBe(false);
    localStorage.clear();
  });
});
