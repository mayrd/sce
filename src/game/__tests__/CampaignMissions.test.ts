/**
 * Unit tests for Settlers II-inspired Campaign Chapters I & II
 *
 * @jest-environment jsdom
 */

import {
  areDecorationsUnlockedInCampaign,
  createCampaignMatch,
  evaluateCampaignOutcome,
  evaluateCampaignProgress,
  getBuildingUnlockStage,
  isBuildingUnlockedInCampaign,
  loadCompletedCampaignIds,
  markCampaignCompleted,
  CAMPAIGN_PROGRESS_KEY,
  C1_WAYSTONE_X,
  C1_WAYSTONE_Y,
  C2_VIKING_TOWER_X,
  C2_VIKING_TOWER_Y,
} from '../CampaignMissions';
import { ALL_RESOURCES, BuildingType, RESOURCE_COUNT, ResourceType, maxHp, maxSettlers } from '../../economy/types';
import { UnitKind, UnitStance } from '../types';
import { GameLoop } from '../GameLoop';

function addCompleteBuilding(
  loop: GameLoop,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId = 1,
) {
  const hp = maxHp(kind);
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
    assignedSettlers: [],
    maxSettlers: maxSettlers(kind),
    destructionTimer: null,
    destructionProgress: null,
    ownerId,
    garrisonUnitIds: [] as number[],
  };
  loop.economy.buildings.push(b);
  return b;
}

describe('Settlers II Campaign — Chapter I (The Shipwrecked)', () => {
  test('starts peacefully with 0 enemies, 96x96 island, neutral SE gate, guaranteed veins, and no premature victory', () => {
    const loop = createCampaignMatch('c1_beginning');

    expect(loop.map.width).toBe(96);
    expect(loop.disableEnemyAI).toBe(true);
    expect(loop.aiControllers).toHaveLength(0);

    const enemies = loop.economy.buildings.filter((b) => b.ownerId !== 1);
    const enemyUnits = loop.unitManager.getAliveUnits().filter((u) => u.ownerId !== 1);
    expect(enemies).toHaveLength(0);
    expect(enemyUnits).toHaveLength(0);

    const p1Castle = loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === BuildingType.Castle)!;
    const p1Stock = loop.economy.getStockpile(1);
    expect(loop.economy.logistics.getItems()).toHaveLength(0);
    for (const r of ALL_RESOURCES) {
      expect(p1Castle.inputBuffer[r]).toBe(p1Stock[r]);
    }
    expect(p1Stock[ResourceType.Stone]).toBe(22);

    expect(loop.portalGate).not.toBeNull();
    expect(loop.portalGate!.x).toBe(72);
    expect(loop.portalGate!.y).toBe(70);
    expect(loop.portalGate!.ownerId).toBe(0);
    expect(loop.portalGate!.captured).toBe(false);

    // Guaranteed mineral deposits on central ridge (36,28) and eastern massif (62,34)
    const veins = loop.geologist.getAllVeins();
    expect(veins.some((v) => v.x === 34 && v.y === 28 && v.resource === ResourceType.Coal)).toBe(true);
    expect(veins.some((v) => v.x === 37 && v.y === 28 && v.resource === ResourceType.IronOre)).toBe(true);
    expect(veins.some((v) => v.x === 36 && v.y === 30 && v.resource === ResourceType.GoldOre)).toBe(true);
    expect(veins.some((v) => v.x === 60 && v.y === 34 && v.resource === ResourceType.Coal)).toBe(true);
    expect(veins.some((v) => v.x === 62 && v.y === 33 && v.resource === ResourceType.IronOre)).toBe(true);
    expect(veins.some((v) => v.x === 63 && v.y === 35 && v.resource === ResourceType.GoldOre)).toBe(true);

    // Initial chronicle metadata, speakers, epilogue & gate distance
    const init = evaluateCampaignProgress(loop)!;
    expect(init.snapshot.stageCount).toBe(7);
    expect(init.snapshot.speakerId).toBe('octavius');
    expect(init.snapshot.epilogueKey).toBe('m.campaign.c1.epilogue');
    expect(init.snapshot.storyKey).toBe('m.campaign.c1.s1.story');
    expect(init.snapshot.directionKey).toBe('m.campaign.c1.s1.dir');
    expect(init.snapshot.chronicleEntries).toHaveLength(1);
    expect(init.snapshot.gateDistanceTiles).toBeGreaterThan(60);

    // Must NOT win immediately even though there are 0 enemies
    expect(evaluateCampaignOutcome(loop, 1)).toBe('playing');

    // Run 30 ticks without claiming gate — still playing
    for (let i = 0; i < 30; i++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(evaluateCampaignOutcome(loop, 1)).toBe('playing');
  });

  test('unlocks buildings monotonically across all 7 narrative stages covering full production cycles', () => {
    const loop = createCampaignMatch('c1_beginning');

    // Stage 1: only Woodcutter, Forester, Sawmill
    expect(loop.campaignState!.stageIndex).toBe(0);
    expect(isBuildingUnlockedInCampaign(BuildingType.Woodcutter, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Forester, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Sawmill, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Stonecutter, loop.campaignState)).toBe(false);
    expect(isBuildingUnlockedInCampaign(BuildingType.GuardTower, loop.campaignState)).toBe(false);
    expect(isBuildingUnlockedInCampaign(BuildingType.Weaponsmith, loop.campaignState)).toBe(false);
    expect(isBuildingUnlockedInCampaign(BuildingType.Barracks, loop.campaignState)).toBe(false);
    expect(areDecorationsUnlockedInCampaign(loop.campaignState)).toBe(false);

    expect(getBuildingUnlockStage(BuildingType.Woodcutter, 'c1_beginning')).toBe(1);
    expect(getBuildingUnlockStage(BuildingType.Stonecutter, 'c1_beginning')).toBe(2);
    expect(getBuildingUnlockStage(BuildingType.GuardTower, 'c1_beginning')).toBe(3);
    expect(getBuildingUnlockStage(BuildingType.Bakery, 'c1_beginning')).toBe(4);
    expect(getBuildingUnlockStage(BuildingType.Toolsmith, 'c1_beginning')).toBe(5);
    expect(getBuildingUnlockStage(BuildingType.Weaponsmith, 'c1_beginning')).toBe(5);
    expect(getBuildingUnlockStage(BuildingType.Fortress, 'c1_beginning')).toBe(6);
    expect(getBuildingUnlockStage(BuildingType.SmallTemple, 'c1_beginning')).toBe(6);
    expect(getBuildingUnlockStage(BuildingType.DecorSmall, 'c1_beginning')).toBe(6);

    // Stage 1 -> Stage 2 (Woodcutter + Sawmill)
    const wc = addCompleteBuilding(loop, BuildingType.Woodcutter, 15, 22, 1);
    addCompleteBuilding(loop, BuildingType.Sawmill, 22, 22, 1);
    const p2 = evaluateCampaignProgress(loop)!;
    expect(p2.stageAdvanced).toBe(true);
    expect(p2.snapshot.stageIndex).toBe(1);
    expect(p2.snapshot.speakerId).toBe('livia');
    expect(isBuildingUnlockedInCampaign(BuildingType.Stonecutter, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.SmallResidence, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.StorageYard, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.GuardTower, loop.campaignState)).toBe(false);

    // Demolishing Woodcutter MUST NOT re-lock Stage 2 buildings
    loop.economy.removeBuilding(wc.index);
    const p2After = evaluateCampaignProgress(loop)!;
    expect(p2After.snapshot.stageIndex).toBe(1);
    expect(isBuildingUnlockedInCampaign(BuildingType.Stonecutter, loop.campaignState)).toBe(true);

    // Stage 2 -> Stage 3 (Stonecutter + Residence)
    addCompleteBuilding(loop, BuildingType.Stonecutter, 26, 16, 1);
    addCompleteBuilding(loop, BuildingType.SmallResidence, 18, 25, 1);
    const p3 = evaluateCampaignProgress(loop)!;
    expect(p3.stageAdvanced).toBe(true);
    expect(p3.snapshot.stageIndex).toBe(2);
    expect(p3.snapshot.speakerId).toBe('marcus');
    expect(isBuildingUnlockedInCampaign(BuildingType.GuardTower, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Farm, loop.campaignState)).toBe(false);

    // Ungarrisoned GuardTower must NOT complete Stage 3 or shrink gateDistanceTiles
    const gt = addCompleteBuilding(loop, BuildingType.GuardTower, 30, 27, 1);
    const p3Ungarrisoned = evaluateCampaignProgress(loop)!;
    expect(p3Ungarrisoned.snapshot.stageIndex).toBe(2);
    expect(p3Ungarrisoned.snapshot.gateDistanceTiles).toBe(p2.snapshot.gateDistanceTiles);

    // Stage 3 -> Stage 4 (garrisoned GuardTower)
    const guard = loop.unitManager.spawnUnit(UnitKind.Swordsman, gt.x, gt.y);
    guard.ownerId = 1;
    loop.economy.garrisonUnit(gt.index, guard.id);
    guard.garrison(gt.index);
    const p4 = evaluateCampaignProgress(loop)!;
    expect(p4.stageAdvanced).toBe(true);
    expect(p4.snapshot.stageIndex).toBe(3);
    expect(p4.snapshot.gateDistanceTiles).toBeLessThan(p2.snapshot.gateDistanceTiles);
    expect(isBuildingUnlockedInCampaign(BuildingType.Farm, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.CoalMine, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.IronSmelter, loop.campaignState)).toBe(false);

    // 1 food building + 1 mine is not enough (needs 2 food buildings)
    addCompleteBuilding(loop, BuildingType.Fisherman, 13, 20, 1);
    addCompleteBuilding(loop, BuildingType.CoalMine, 34, 28, 1);
    expect(evaluateCampaignProgress(loop)!.snapshot.stageIndex).toBe(3);

    // Stage 4 -> Stage 5 (2nd food building)
    addCompleteBuilding(loop, BuildingType.Farm, 28, 32, 1);
    const p5 = evaluateCampaignProgress(loop)!;
    expect(p5.stageAdvanced).toBe(true);
    expect(p5.snapshot.stageIndex).toBe(4);
    expect(isBuildingUnlockedInCampaign(BuildingType.IronSmelter, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Toolsmith, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Weaponsmith, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Fortress, loop.campaignState)).toBe(false);
    expect(areDecorationsUnlockedInCampaign(loop.campaignState)).toBe(false);

    // Stage 5 -> Stage 6 (IronSmelter + Toolsmith + Weaponsmith)
    addCompleteBuilding(loop, BuildingType.IronSmelter, 35, 34, 1);
    addCompleteBuilding(loop, BuildingType.Toolsmith, 34, 37, 1);
    expect(evaluateCampaignProgress(loop)!.snapshot.stageIndex).toBe(4);
    addCompleteBuilding(loop, BuildingType.Weaponsmith, 36, 39, 1);
    const p6 = evaluateCampaignProgress(loop)!;
    expect(p6.stageAdvanced).toBe(true);
    expect(p6.snapshot.stageIndex).toBe(5);
    expect(p6.unlockedDecorNow).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Barracks, loop.campaignState)).toBe(false);
    expect(isBuildingUnlockedInCampaign(BuildingType.Fortress, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.SmallTemple, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.LargeTemple, loop.campaignState)).toBe(true);
    expect(areDecorationsUnlockedInCampaign(loop.campaignState)).toBe(true);

    // Stage 6 -> Stage 7 (reach 7+ soldiers + build 1 Decoration monument)
    const recruit = loop.unitManager.spawnUnit(UnitKind.Swordsman, 20, 20);
    recruit.ownerId = 1;
    expect(evaluateCampaignProgress(loop)!.snapshot.stageIndex).toBe(5);
    addCompleteBuilding(loop, BuildingType.DecorSmall, 24, 24, 1);
    const p7 = evaluateCampaignProgress(loop)!;
    expect(p7.stageAdvanced).toBe(true);
    expect(p7.snapshot.stageIndex).toBe(6);
    expect(p7.snapshot.speakerId).toBe('marcus');
    expect(p7.snapshot.chronicleEntries).toHaveLength(7);
    expect(p7.snapshot.chronicleEntries.slice(0, 6).every((e) => e.completed)).toBe(true);
    expect(p7.snapshot.chronicleEntries[6].completed).toBe(false);
    expect(p7.snapshot.objectives).toEqual([
      {
        id: 'gate',
        labelKey: 'm.campaign.obj.claimGate',
        current: 0,
        target: 1,
        done: false,
        focusTarget: 'gate',
      },
    ]);
  });

  test('triggers dynamic discovery events and awards Chapter I waystone cache once', () => {
    const loop = createCampaignMatch('c1_beginning');
    const castle = loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === BuildingType.Castle)!;
    const beforeStone = loop.economy.getStockpile(1)[ResourceType.Stone];
    const beforePlanks = loop.economy.getStockpile(1)[ResourceType.Planks];
    const beforeBread = loop.economy.getStockpile(1)[ResourceType.Bread];

    // Reveal waystone area -> triggers c1_waystone_cache with +10 Stone, +8 Planks, +4 Bread
    loop.map.computeVisibility([{ x: C1_WAYSTONE_X, y: C1_WAYSTONE_Y, radius: 3 }]);
    const ev1 = evaluateCampaignProgress(loop)!;
    expect(ev1.newEvents.map((e) => e.eventId)).toContain('c1_waystone_cache');
    expect(loop.economy.getStockpile(1)[ResourceType.Stone]).toBe(beforeStone + 10);
    expect(loop.economy.getStockpile(1)[ResourceType.Planks]).toBe(beforePlanks + 8);
    expect(loop.economy.getStockpile(1)[ResourceType.Bread]).toBe(beforeBread + 4);
    expect(castle.inputBuffer[ResourceType.Stone]).toBe(beforeStone + 10);

    // Second check must NOT grant bonus twice
    const evRepeat = evaluateCampaignProgress(loop)!;
    expect(evRepeat.newEvents).toHaveLength(0);
    expect(loop.economy.getStockpile(1)[ResourceType.Stone]).toBe(beforeStone + 10);

    // Reveal gate -> triggers c1_gate_sighted
    loop.map.computeVisibility([{ x: loop.portalGate!.x, y: loop.portalGate!.y, radius: 3 }]);
    const evGate = evaluateCampaignProgress(loop)!;
    expect(evGate.newEvents.map((e) => e.eventId)).toContain('c1_gate_sighted');
  });

  test('blocks building placement directly on the Ancient Portal Gate and wins when claimed', () => {
    const loop = createCampaignMatch('c1_beginning');
    const gate = loop.portalGate!;

    // Claim territory around the gate via a garrisoned Guard Tower nearby (distance = 4 <= 10)
    const gt = addCompleteBuilding(loop, BuildingType.GuardTower, gate.x - 4, gate.y, 1);
    const guard = loop.unitManager.spawnUnit(UnitKind.Swordsman, gt.x, gt.y);
    guard.ownerId = 1;
    loop.economy.garrisonUnit(gt.index, guard.id);
    guard.garrison(gt.index);

    loop.territoryManager.updateTerritory();
    loop.economy.addResource(ResourceType.Planks, 40, 1);
    loop.economy.addResource(ResourceType.Stone, 40, 1);

    // Even inside player territory, placing a building on top of the gate must fail
    expect(loop.map.get(gate.x, gate.y)!.territory).toBe(1);
    expect(loop.economy.tryPlaceBuilding(BuildingType.SmallResidence, gate.x, gate.y, loop.map, 1)).toBeNull();
    expect(loop.economy.tryPlaceBuilding(BuildingType.Woodcutter, gate.x + 1, gate.y, loop.map, 1)).toBeNull();

    // Advance simulation tick -> portalGate.captured becomes true -> victory & distance 0!
    loop.update(GameLoop.BASE_TICK_INTERVAL);
    expect(gate.ownerId).toBe(1);
    expect(gate.captured).toBe(true);
    expect(evaluateCampaignProgress(loop)!.snapshot.gateDistanceTiles).toBe(0);
    expect(evaluateCampaignOutcome(loop, 1)).toBe('victory');
  });
});

describe('Settlers II Campaign — Chapter II (Neighbor at the Gate)', () => {
  test('uses 96x96 map, 6 narrative stages, non-refilling 1S/1B Viking tower, and passive AI', () => {
    const loop = createCampaignMatch('c2_neighbor_gate');
    const gate = loop.portalGate!;

    expect(loop.map.width).toBe(96);
    expect(isBuildingUnlockedInCampaign(BuildingType.Barracks, loop.campaignState)).toBe(false);
    expect(isBuildingUnlockedInCampaign(BuildingType.Weaponsmith, loop.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Fortress, loop.campaignState)).toBe(true);
    expect(areDecorationsUnlockedInCampaign(loop.campaignState)).toBe(true);

    // Gate starts firmly inside Viking territory (owner 2) guarded by 1S/1B tower
    expect(gate.x).toBe(70);
    expect(gate.y).toBe(68);
    expect(loop.map.get(gate.x, gate.y)!.territory).toBe(2);
    expect(gate.ownerId).toBe(2);
    expect(gate.captured).toBe(false);

    const vikingTower = loop.economy.buildings.find(
      (b) => b.ownerId === 2 && b.kind === BuildingType.GuardTower && b.x === C2_VIKING_TOWER_X && b.y === C2_VIKING_TOWER_Y,
    )!;
    expect(vikingTower).toBeDefined();
    expect(vikingTower.garrisonUnitIds).toHaveLength(2);
    expect(vikingTower.desiredSwordsmen).toBe(1);
    expect(vikingTower.desiredBowmen).toBe(1);

    // Initial 6-stage metadata & epilogue
    const init = evaluateCampaignProgress(loop)!;
    expect(init.snapshot.stageCount).toBe(6);
    expect(init.snapshot.speakerId).toBe('octavius');
    expect(init.snapshot.epilogueKey).toBe('m.campaign.c2.epilogue');

    // Progress monotonically through stages 1 -> 6
    addCompleteBuilding(loop, BuildingType.Woodcutter, 15, 22, 1);
    addCompleteBuilding(loop, BuildingType.Sawmill, 22, 22, 1);
    addCompleteBuilding(loop, BuildingType.Stonecutter, 26, 16, 1);
    expect(evaluateCampaignProgress(loop)!.snapshot.stageIndex).toBe(1);

    const gt1 = addCompleteBuilding(loop, BuildingType.GuardTower, 30, 27, 1);
    const s1 = loop.unitManager.spawnUnit(UnitKind.Swordsman, gt1.x, gt1.y);
    s1.ownerId = 1;
    loop.economy.garrisonUnit(gt1.index, s1.id);
    s1.garrison(gt1.index);
    expect(evaluateCampaignProgress(loop)!.snapshot.stageIndex).toBe(2);
    expect(evaluateCampaignProgress(loop)!.snapshot.speakerId).toBe('bjorn');

    addCompleteBuilding(loop, BuildingType.Weaponsmith, 20, 24, 1);
    const s2 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 21, 24);
    s2.ownerId = 1;
    const s3 = loop.unitManager.spawnUnit(UnitKind.Swordsman, 22, 24);
    s3.ownerId = 1;
    expect(evaluateCampaignProgress(loop)!.snapshot.stageIndex).toBe(3);

    s2.rank = 1;
    expect(evaluateCampaignProgress(loop)!.snapshot.stageIndex).toBe(4);

    const frontTower = addCompleteBuilding(loop, BuildingType.GuardTower, C2_VIKING_TOWER_X - 10, C2_VIKING_TOWER_Y - 10, 1);
    for (const u of [s2, s3]) {
      loop.economy.garrisonUnit(frontTower.index, u.id);
      u.garrison(frontTower.index);
    }
    const p6 = evaluateCampaignProgress(loop)!;
    expect(p6.snapshot.stageIndex).toBe(5);
    expect(p6.snapshot.objectives[0].focusTarget).toBe('enemy_tower');

    // Discovery event when Viking tower is revealed
    loop.map.computeVisibility([{ x: C2_VIKING_TOWER_X, y: C2_VIKING_TOWER_Y, radius: 3 }]);
    expect(evaluateCampaignProgress(loop)!.newEvents.map((e) => e.eventId)).toContain('c2_vikings_sighted');

    // EnemyAI is configured passive / non-attacking and must NOT auto-refill lost Viking tower slot
    expect(loop.aiControllers).toHaveLength(1);
    const behavior = loop.aiControllers[0].getBehaviorOptions();
    expect(behavior.allowRaids).toBe(false);
    expect(behavior.allowExpand).toBe(false);
    expect(behavior.allowInterceptorDispatch).toBe(false);

    const removedGuardId = vikingTower.garrisonUnitIds![0];
    loop.economy.ungarrisonUnit(vikingTower.index, removedGuardId);
    loop.unitManager.ungarrisonUnit(removedGuardId);
    const removedGuard = loop.unitManager.getUnit(removedGuardId)!;
    removedGuard.takeDamage(9999);

    const initialEnemyBuildings = loop.economy.buildings.filter((b) => b.ownerId === 2).length;
    const outdoorGuardsStart = loop.unitManager
      .getAliveUnits()
      .filter((u) => u.ownerId === 2 && !u.isGarrisoned())
      .map((u) => ({ id: u.id, x: u.x, y: u.y }));

    for (let i = 0; i < 400; i++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }

    expect(loop.economy.buildings.filter((b) => b.ownerId === 2).length).toBe(initialEnemyBuildings);
    expect(vikingTower.garrisonUnitIds).toHaveLength(1);
    expect(loop.alertInbox.getAlerts().some((a) => a.code === 'enemy_raid')).toBe(false);
    for (const start of outdoorGuardsStart) {
      const cur = loop.unitManager.getUnit(start.id)!;
      expect(Math.hypot(cur.x - start.x, cur.y - start.y)).toBeLessThan(3);
      expect(cur.stance).toBe(UnitStance.StandGround);
    }
    expect(evaluateCampaignOutcome(loop, 1)).toBe('playing');
  });

  test('capturing the Viking Guard Tower at (66, 69) immediately flips the gate to Player 1 and wins', () => {
    const loop = createCampaignMatch('c2_neighbor_gate');
    const gate = loop.portalGate!;
    const tower = loop.economy.buildings.find(
      (b) => b.ownerId === 2 && b.kind === BuildingType.GuardTower && b.x === C2_VIKING_TOWER_X && b.y === C2_VIKING_TOWER_Y,
    )!;
    expect(tower).toBeDefined();

    for (const id of [...(tower.garrisonUnitIds ?? [])]) {
      loop.economy.ungarrisonUnit(tower.index, id);
      loop.unitManager.ungarrisonUnit(id);
    }
    tower.ownerId = 1;
    const capturer = loop.unitManager.spawnUnit(UnitKind.Swordsman, tower.x, tower.y);
    capturer.ownerId = 1;
    loop.economy.garrisonUnit(tower.index, capturer.id);
    capturer.garrison(tower.index);

    loop.territoryManager.updateTerritory();
    loop.update(GameLoop.BASE_TICK_INTERVAL);

    expect(loop.map.get(gate.x, gate.y)!.territory).toBe(1);
    expect(gate.ownerId).toBe(1);
    expect(gate.captured).toBe(true);
    expect(evaluateCampaignOutcome(loop, 1)).toBe('victory');
  });
});

describe('Campaign Save/Load & Progress Persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('round-trips Chapter I stage progress, triggeredEventIds, and disableEnemyAI through SaveManager', () => {
    const loop = createCampaignMatch('c1_beginning');
    addCompleteBuilding(loop, BuildingType.Woodcutter, 15, 22, 1);
    addCompleteBuilding(loop, BuildingType.Sawmill, 22, 22, 1);
    loop.map.computeVisibility([{ x: C1_WAYSTONE_X, y: C1_WAYSTONE_Y, radius: 3 }]);
    evaluateCampaignProgress(loop);
    expect(loop.campaignState!.stageIndex).toBe(1);
    expect(loop.campaignState!.triggeredEventIds).toContain('c1_waystone_cache');

    expect(loop.save(0, 'romans')).toBe(true);
    const loaded = createCampaignMatch('c2_neighbor_gate');
    expect(loaded.load(0)).toBe(true);

    expect(loaded.campaignState!.missionId).toBe('c1_beginning');
    expect(loaded.campaignState!.stageIndex).toBe(1);
    expect(loaded.campaignState!.triggeredEventIds).toContain('c1_waystone_cache');
    expect(loaded.disableEnemyAI).toBe(true);
    expect(loaded.portalGate).toEqual({ x: 72, y: 70, ownerId: 0, captured: false });
    expect(isBuildingUnlockedInCampaign(BuildingType.Stonecutter, loaded.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.GuardTower, loaded.campaignState)).toBe(false);
    expect(loaded.economy.blockedLandmark).toEqual({ x: 72, y: 70, radius: 2.3 });

    // Round-trip higher stage (Stage 5)
    addCompleteBuilding(loaded, BuildingType.Stonecutter, 26, 16, 1);
    addCompleteBuilding(loaded, BuildingType.SmallResidence, 18, 25, 1);
    const gt = addCompleteBuilding(loaded, BuildingType.GuardTower, 30, 27, 1);
    const guard = loaded.unitManager.spawnUnit(UnitKind.Swordsman, gt.x, gt.y);
    guard.ownerId = 1;
    loaded.economy.garrisonUnit(gt.index, guard.id);
    guard.garrison(gt.index);
    addCompleteBuilding(loaded, BuildingType.Fisherman, 13, 20, 1);
    addCompleteBuilding(loaded, BuildingType.Farm, 28, 32, 1);
    addCompleteBuilding(loaded, BuildingType.CoalMine, 34, 28, 1);
    evaluateCampaignProgress(loaded);
    expect(loaded.campaignState!.stageIndex).toBe(4);
    expect(loaded.save(1, 'romans')).toBe(true);

    const loaded5 = createCampaignMatch('c1_beginning');
    expect(loaded5.load(1)).toBe(true);
    expect(loaded5.campaignState!.stageIndex).toBe(4);
    expect(isBuildingUnlockedInCampaign(BuildingType.Weaponsmith, loaded5.campaignState)).toBe(true);
    expect(isBuildingUnlockedInCampaign(BuildingType.Fortress, loaded5.campaignState)).toBe(false);
  });

  test('round-trips Chapter II passive AI behavior and chronicle metadata through SaveManager', () => {
    const loop = createCampaignMatch('c2_neighbor_gate');
    const prog = evaluateCampaignProgress(loop)!;
    expect(prog.snapshot.storyKey).toBe('m.campaign.c2.s1.story');
    expect(prog.snapshot.directionKey).toBe('m.campaign.c2.s1.dir');
    expect(prog.snapshot.stageCount).toBe(6);
    expect(prog.snapshot.chronicleEntries).toHaveLength(1);
    expect(prog.snapshot.gateDistanceTiles).toBeGreaterThan(0);

    expect(loop.save(0, 'romans')).toBe(true);

    const loaded = createCampaignMatch('c1_beginning');
    expect(loaded.load(0)).toBe(true);

    expect(loaded.campaignState!.missionId).toBe('c2_neighbor_gate');
    expect(loaded.campaignState!.passiveAi).toBe(true);
    expect(loaded.disableEnemyAI).toBe(false);
    expect(loaded.aiControllers).toHaveLength(1);
    expect(loaded.aiControllers[0].getBehaviorOptions().allowRaids).toBe(false);
    expect(loaded.aiControllers[0].getBehaviorOptions().allowExpand).toBe(false);
    expect(loaded.aiControllers[0].getBehaviorOptions().allowInterceptorDispatch).toBe(false);
    expect(loaded.portalGate!.x).toBe(70);
    expect(loaded.portalGate!.y).toBe(68);
  });

  test('persists completed campaign IDs in localStorage', () => {
    expect(loadCompletedCampaignIds()).toEqual([]);
    markCampaignCompleted('c1_beginning');
    markCampaignCompleted('c1_beginning');
    expect(loadCompletedCampaignIds()).toEqual(['c1_beginning']);
    markCampaignCompleted('c2_neighbor_gate');
    expect(JSON.parse(localStorage.getItem(CAMPAIGN_PROGRESS_KEY) ?? '[]')).toEqual([
      'c1_beginning',
      'c2_neighbor_gate',
    ]);
  });
});
