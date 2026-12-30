/**
 * Tests for Save/Load system — round-trip serialization.
 *
 * @jest-environment jsdom
 */

import { Map } from '../../game/Map';
import { Economy } from '../../game/Economy';
import { SaveManager } from '../SaveManager';
import { Terrain } from '../../game/types';
import { ResourceType as EconResource } from '../../economy/types';

describe('SaveManager', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('Map serialization', () => {
    it('should round-trip map data', () => {
      const map = new Map(10, 10);
      map.setTerrain(3, 3, Terrain.Mountain);
      map.setElevation(5, 5, 5);
      const tile = map.get(0, 0)!;
      tile.resource = 'Stone' as any;
      tile.visibility = 0.5;
      tile.territory = 1;

      const json = map.toJSON();
      const restored = Map.fromJSON(json);

      expect(restored.width).toBe(10);
      expect(restored.height).toBe(10);
      expect(restored.get(3, 3)!.terrain).toBe(Terrain.Mountain);
      expect(restored.get(5, 5)!.elevation).toBe(5);
      expect(restored.get(0, 0)!.resource).toBe('Stone');
      expect(restored.get(0, 0)!.visibility).toBe(0.5);
      expect(restored.get(0, 0)!.territory).toBe(1);
    });

    it('should compactly round-trip a 208x208 map under 350 KB and still load legacy tiles format', () => {
      const map = new Map(208, 208);
      map.setTerrain(12, 34, Terrain.Mountain);
      map.setElevation(12, 34, 5);
      map.setTerrain(150, 180, Terrain.Forest);
      map.get(5, 6)!.territory = 2;
      map.get(5, 6)!.visibility = 0.75;
      map.get(7, 8)!.resource = EconResource.Stone;
      map.explored[10][20] = true;

      const json = map.toJSON() as Record<string, unknown>;
      expect(json.format).toBe('compact-v1');
      const serialized = JSON.stringify(json);
      expect(serialized.length).toBeLessThan(350_000);

      const restored = Map.fromJSON(JSON.parse(serialized));
      expect(restored.width).toBe(208);
      expect(restored.height).toBe(208);
      expect(restored.get(12, 34)!.terrain).toBe(Terrain.Mountain);
      expect(restored.get(12, 34)!.elevation).toBe(5);
      expect(restored.get(150, 180)!.terrain).toBe(Terrain.Forest);
      expect(restored.get(5, 6)!.territory).toBe(2);
      expect(restored.get(5, 6)!.visibility).toBe(0.75);
      expect(restored.get(7, 8)!.resource).toBe(EconResource.Stone);
      expect(restored.isExplored(20, 10)).toBe(true);

      // Legacy object-array format remains readable
      const legacy = Map.fromJSON({
        width: 2,
        height: 2,
        kind: 'demo',
        exploredBits: '1000',
        tiles: [
          [
            { terrain: Terrain.Mountain, elevation: 4, resource: null, visibility: 0.5, territory: 1 },
            { terrain: Terrain.Water, elevation: -1, resource: null, visibility: 0, territory: 0 },
          ],
          [
            { terrain: Terrain.Grass, elevation: 0, resource: null, visibility: 0, territory: 0 },
            { terrain: Terrain.Forest, elevation: 0, resource: null, visibility: 0, territory: 0 },
          ],
        ],
      });
      expect(legacy.get(0, 0)!.terrain).toBe(Terrain.Mountain);
      expect(legacy.get(0, 0)!.elevation).toBe(4);
      expect(legacy.get(0, 0)!.visibility).toBe(0.5);
      expect(legacy.get(1, 0)!.terrain).toBe(Terrain.Water);
      expect(legacy.isExplored(0, 0)).toBe(true);
    });
  });

  describe('Economy serialization', () => {
    it('should round-trip economy state', () => {
      const economy = new Economy();
      economy.storageCapacity = 200; // Must set before addResource — base capacity is now 50
      economy.addResource(EconResource.Wood, 50);

      // Place a "building" via direct push (skip territory check)
      economy.buildings.push({
        index: 5,
        kind: 0 as any,
        x: 2,
        y: 3,
        hp: 100,
        maxHp: 100,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: [0, 5, 0, 0, 0],
        outputBuffer: [0, 0, 0, 0, 0],
        assignedSettlers: [42],
        maxSettlers: 2,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      });

      const json = economy.toJSON();
      const restored = new Economy();
      restored.restoreFromJSON(json);

      expect(restored.getResource(EconResource.Wood)).toBe(50); // 0 initial (starts with Planks) + 50 added
      expect(restored.storageCapacity).toBe(200);
      expect(restored.buildings.length).toBe(1);
      expect(restored.buildings[0].index).toBe(5);
      expect(restored.buildings[0].assignedSettlers).toEqual([42]);
    });
  });

  describe('SaveManager', () => {
    it('should save and load game state', () => {
      const map = new Map(8, 8);
      const economy = new Economy();
      const gameState = { gameTime: 123, ticks: 456, isPaused: false, gameSpeed: 2, dayPhase: 0.5, showFullMap: true };
      const unitManager = { units: [], nextUnitId: 1 } as any;

      // Save
      const saved = SaveManager.save(gameState, map, economy, unitManager);
      expect(saved).toBe(true);

      // Load
      const data = SaveManager.load();
      expect(data).not.toBeNull();
      expect(data!.version).toBe(3);
      expect(data!.gameState.gameTime).toBe(123);
      expect(data!.gameState.isPaused).toBe(true); // always loads paused
    });

    it('should return null for missing save', () => {
      expect(SaveManager.load()).toBeNull();
      expect(SaveManager.hasSave()).toBe(false);
    });

    it('should delete save', () => {
      const map = new Map(4, 4);
      const economy = new Economy();
      SaveManager.save({ gameTime: 0, ticks: 0, isPaused: false, gameSpeed: 1, dayPhase: 0.25, showFullMap: false }, map, economy, { units: [], nextUnitId: 1 } as any);
      expect(SaveManager.hasSave()).toBe(true);
      SaveManager.deleteSave();
      expect(SaveManager.hasSave()).toBe(false);
    });

    it('should support multi-slot save, listSlots, and JSON export', () => {
      const map = new Map(4, 4);
      const economy = new Economy();
      const gs = { gameTime: 42, ticks: 100, isPaused: false, gameSpeed: 1, dayPhase: 0.3, showFullMap: false };
      const um = { units: [], nextUnitId: 1 } as any;

      expect(SaveManager.save(gs, map, economy, um, 2, 'Romans')).toBe(true);
      const slots = SaveManager.listSlots();
      expect(slots).toHaveLength(3);
      expect(slots[0]).toBeNull();
      expect(slots[1]?.nation).toBe('Romans');
      expect(slots[1]?.gameTime).toBe(42);
      expect(SaveManager.exportSlotJson(2)).toContain('"Romans"');
      SaveManager.deleteSave(2);
    });

    it('should restore real Unit instances and full v3 extras (geologist, roads, control groups, stats)', async () => {
      const { UnitManager } = await import('../../game/UnitManager');
      const { Unit } = await import('../../game/Unit');
      const { UnitKind } = await import('../../game/types');
      const { GeologistSystem } = await import('../../game/GeologistSystem');
      const { RoadNetwork } = await import('../../game/RoadNetwork');
      const { ControlGroupManager } = await import('../../game/ControlGroups');
      const { MatchStatsTracker } = await import('../../game/MatchStats');

      const map = new Map(12, 12);
      map.setTerrain(4, 4, Terrain.Mountain);
      map.get(2, 2)!.territory = 1;
      map.get(3, 2)!.territory = 1;

      const economy = new Economy();
      const um = new UnitManager();
      const u = um.spawnUnit(UnitKind.Swordsman, 5, 5);
      u.ownerId = 1;
      u.rank = 2;
      u.experience = 45;
      u.hp = 120;
      u.garrisonBuildingIndex = 3;
      u.carrying = { resource: EconResource.IronOre, amount: 2 };
      u.patrolRoute = { fromX: 5, fromY: 5, toX: 9, toY: 5, headingToEnd: true };

      const geo = new GeologistSystem(map);
      geo.surveyAround(4, 4, 2);
      const veinsBefore = geo.getDiscoveredVeins();
      if (veinsBefore.length > 0) {
        veinsBefore[0].remaining = 7;
      }

      const roads = new RoadNetwork(12, 12);
      roads.recordFootstep(2, 2, 1.0, map);
      roads.recordFootstep(3, 2, 0.5, map);

      const cg = new ControlGroupManager();
      cg.assign(1, [u.id]);

      const stats = new MatchStatsTracker();
      stats.recordBuildingConstructed(4);
      stats.recordEnemyUnitDefeated(7);
      stats.sampleTimeline(120, 22, 8, 45, 144, 90);

      const gs = { gameTime: 120, ticks: 1200, isPaused: false, gameSpeed: 1, dayPhase: 0.4, showFullMap: false };
      expect(
        SaveManager.save(gs, map, economy, um, 1, 'vikings', {
          theme: 'winter',
          difficulty: 'hard',
          geologist: geo.serialize(),
          roads: roads.serialize(),
          controlGroups: cg.serialize(),
          matchStats: stats.serialize(),
        }),
      ).toBe(true);

      const loaded = SaveManager.load(1)!;
      expect(loaded).not.toBeNull();
      expect(loaded.version).toBe(3);
      expect(loaded.theme).toBe('winter');
      expect(loaded.difficulty).toBe('hard');

      const restoredUm = SaveManager.restoreUnits(loaded);
      expect(restoredUm.units).toHaveLength(1);
      const ru = restoredUm.units[0];
      expect(ru).toBeInstanceOf(Unit);
      expect(ru.ownerId).toBe(1);
      expect(ru.rank).toBe(2);
      expect(ru.experience).toBe(45);
      expect(ru.hp).toBe(120);
      expect(ru.garrisonBuildingIndex).toBe(3);
      expect(ru.carrying).toEqual({ resource: EconResource.IronOre, amount: 2 });
      expect(ru.patrolRoute).toEqual({ fromX: 5, fromY: 5, toX: 9, toY: 5, headingToEnd: true });
      expect(ru.canFight()).toBe(true);
      expect(ru.takeDamage(20)).toBe(false);
      expect(ru.hp).toBe(100);

      const restoredGeo = new GeologistSystem(map);
      restoredGeo.deserialize(loaded.geologist);
      if (veinsBefore.length > 0) {
        expect(restoredGeo.getDiscoveredVeins()[0].remaining).toBe(7);
      }

      const restoredRoads = new RoadNetwork(12, 12);
      restoredRoads.deserialize(loaded.roads);
      expect(restoredRoads.isMainRoad(2, 2)).toBe(true);
      expect(restoredRoads.getWear(3, 2)).toBeCloseTo(0.5, 2);

      // Legacy stoneRoads save entries migrate smoothly into packed main-road wear
      restoredRoads.deserialize({ width: 12, height: 12, wear: [], stoneRoads: [[4, 4]] });
      expect(restoredRoads.isMainRoad(4, 4)).toBe(true);

      const restoredCg = new ControlGroupManager();
      restoredCg.deserialize(loaded.controlGroups);
      expect(restoredCg.recall(1, new Set([u.id])).unitIds).toEqual([u.id]);

      const restoredStats = new MatchStatsTracker();
      restoredStats.deserialize(loaded.matchStats);
      expect(restoredStats.buildingsConstructed).toBe(4);
      expect(restoredStats.enemyUnitsDefeated).toBe(7);
      expect(restoredStats.timeline).toHaveLength(1);
    });

    it('should remain backward-compatible when loading legacy version 1 saves', () => {
      const map = new Map(4, 4);
      const economy = new Economy();
      const legacy = {
        version: 1,
        timestamp: 1000,
        nation: 'romans',
        gameState: { gameTime: 30, ticks: 300, isPaused: true, gameSpeed: 1, dayPhase: 0.25, showFullMap: false },
        map: map.toJSON(),
        economy: economy.toJSON(),
        units: { nextUnitId: 2, units: [{ id: 1, kind: 0, x: 1, y: 1, hp: 100, state: 0, stance: 0 }] },
      };
      localStorage.setItem('s4wn_save', JSON.stringify(legacy));
      const loaded = SaveManager.load(0);
      expect(loaded).not.toBeNull();
      expect(loaded!.version).toBe(1);
      const um = SaveManager.restoreUnits(loaded!);
      expect(um.units).toHaveLength(1);
      expect(um.units[0].isAlive()).toBe(true);
    });

    it('should accept version 2 saves and tolerate missing building buffers/arrays without throwing', () => {
      const map = new Map(16, 16);
      const legacyV2 = {
        version: 2,
        timestamp: 2000,
        nation: 'vikings',
        gameState: { gameTime: 42, ticks: 100 },
        map: map.toJSON(),
        economy: {
          resources: [10, 5],
          buildings: [
            { index: 0, kind: 0, x: 8, y: 8, hp: 500, ownerId: 1 },
          ],
          nextBuildingIndex: 1,
          storageCapacity: 500,
        },
        units: { nextUnitId: 2, units: [{ id: 1, kind: 0, x: 8, y: 9 }] },
      };
      localStorage.setItem('s4wn_save', JSON.stringify(legacyV2));

      expect(SaveManager.hasSave(0)).toBe(true);
      const loaded = SaveManager.load(0);
      expect(loaded).not.toBeNull();
      expect(loaded!.version).toBe(2);

      const restoredEconomy = SaveManager.restoreEconomy(loaded!);
      expect(restoredEconomy.buildings).toHaveLength(1);
      expect(restoredEconomy.buildings[0].inputBuffer.length).toBeGreaterThan(0);
      expect(restoredEconomy.buildings[0].assignedSettlers).toEqual([]);
      expect(restoredEconomy.buildings[0].garrisonUnitIds).toEqual([]);
    });

    it('should report hasSave() = false for corrupted JSON or unsupported versions', () => {
      localStorage.setItem('s4wn_save', '{not valid json');
      expect(SaveManager.hasSave(0)).toBe(false);
      expect(SaveManager.load(0)).toBeNull();

      localStorage.setItem('s4wn_save', JSON.stringify({ version: 999, map: {}, economy: {} }));
      expect(SaveManager.hasSave(0)).toBe(false);
      expect(SaveManager.load(0)).toBeNull();
    });

    it('should round-trip GameLoop construction sites, work areas, logistics crates, explored fog, and seatNations', async () => {
      const { GameLoop } = await import('../../game/GameLoop');
      const { BuildingType } = await import('../../economy/types');

      const map = new Map(24, 24);
      for (let y = 0; y < 24; y++) {
        for (let x = 0; x < 24; x++) {
          const t = map.get(x, y)!;
          t.terrain = Terrain.Grass;
          t.elevation = 1;
          t.territory = 1;
        }
      }
      const loop = new GameLoop(map);
      loop.seatNations = { 1: 'vikings', 2: 'incas', 3: 'egyptians', 4: 'greeks' };
      loop.seatColors = { 1: 5, 2: 7, 3: 9, 4: 10 };
      loop.economy.addResource(EconResource.Planks, 30, 1);
      loop.economy.addResource(EconResource.Stone, 30, 1);

      const wc = loop.economy.tryPlaceBuilding(BuildingType.Woodcutter, 12, 12, loop.map, 1)!;
      expect(wc).not.toBeNull();
      wc.workCenterX = 15;
      wc.workCenterY = 14;
      const site = loop.constructionManager.registerSite(wc.index, BuildingType.Woodcutter, 12, 12, 1, loop.map);
      site.deliveredMaterials[EconResource.Planks] = 2;
      site.phase = 'materials';

      const capturedTower = loop.economy.tryPlaceBuilding(BuildingType.GuardTower, 8, 8, loop.map, 1)!;
      capturedTower.constructionProgress = 1.0;
      capturedTower.isActive = true;
      capturedTower.visualNation = 'romans';

      loop.economy.logistics.spawnItem(EconResource.Wood, 10, 10);
      loop.map.computeVisibility([{ x: 12, y: 12, radius: 5 }]);
      expect(loop.map.isExplored(12, 12)).toBe(true);

      expect(loop.save(0, 'vikings')).toBe(true);

      const loop2 = new GameLoop(new Map(16, 16));
      expect(loop2.load(0)).toBe(true);
      expect(loop2.map.width).toBe(24);
      expect(loop2.map.isExplored(12, 12)).toBe(true);
      expect(loop2.seatNations[1]).toBe('vikings');
      expect(loop2.seatNations[2]).toBe('incas');
      expect(loop2.seatNations[3]).toBe('egyptians');
      expect(loop2.seatNations[4]).toBe('greeks');
      expect(loop2.seatColors).toEqual({ 1: 5, 2: 7, 3: 9, 4: 10 });

      const restoredWc = loop2.economy.buildings.find((b) => b.kind === BuildingType.Woodcutter)!;
      expect(restoredWc.workCenterX).toBe(15);
      expect(restoredWc.workCenterY).toBe(14);
      const restoredTower = loop2.economy.buildings.find((b) => b.kind === BuildingType.GuardTower)!;
      expect(restoredTower.visualNation).toBe('romans');
      const restoredSite = loop2.constructionManager.sites.get(restoredWc.index);
      expect(restoredSite).toBeDefined();
      expect(restoredSite!.deliveredMaterials[EconResource.Planks]).toBe(2);
      expect(loop2.economy.logistics.getItems().some((it) => it.type === EconResource.Wood)).toBe(true);

      // Legacy 'mayans' save migration -> 'incas' (including captured building visualNation) and missing seatColors defaults to 1..4
      const raw = SaveManager.load(0)!;
      (raw as { nation: string; seatNations?: Record<number, string> }).nation = 'mayans';
      (raw as { seatNations?: Record<number, string> }).seatNations = { 1: 'mayans', 2: 'ottomans' };
      const rawTower = (
        raw.economy as { buildings: Array<{ kind: number; visualNation?: string }> }
      ).buildings.find((b) => b.kind === BuildingType.GuardTower)!;
      rawTower.visualNation = 'mayans';
      delete (raw as { seatColors?: Record<number, number> }).seatColors;
      localStorage.setItem('s4wn_save_slot_1', JSON.stringify(raw));
      const migrated = new GameLoop(new Map(16, 16));
      expect(migrated.load(1)).toBe(true);
      expect(migrated.seatNations[1]).toBe('incas');
      expect(migrated.seatNations[2]).toBe('ottomans');
      expect(migrated.seatColors).toEqual({ 1: 1, 2: 2, 3: 3, 4: 4 });
      const migratedTower = migrated.economy.buildings.find((b) => b.kind === BuildingType.GuardTower)!;
      expect(migratedTower.visualNation).toBe('incas');
    });

    it('should isolate autosave from manual slot 0 and pick the newer snapshot in loadLatest()', () => {
      const map = new Map(8, 8);
      const economy = new Economy();
      const um = { units: [], nextUnitId: 1 } as any;
      const nowSpy = jest.spyOn(Date, 'now');

      try {
        nowSpy.mockReturnValue(1_000);
        expect(
          SaveManager.save(
            { gameTime: 10, ticks: 100, isPaused: false, gameSpeed: 1, dayPhase: 0.25, showFullMap: false },
            map,
            economy,
            um,
            0,
            'romans',
          ),
        ).toBe(true);

        nowSpy.mockReturnValue(2_000);
        expect(
          SaveManager.saveAutosave(
            { gameTime: 55, ticks: 550, isPaused: true, gameSpeed: 2, dayPhase: 0.4, showFullMap: false },
            map,
            economy,
            um,
            'vikings',
            { camera: { x: 120, y: -40, zoom: 1.4 }, wasPaused: true },
          ),
        ).toBe(true);

        expect(SaveManager.hasSave(0)).toBe(true);
        expect(SaveManager.hasAutosave()).toBe(true);
        expect(SaveManager.hasAnySave()).toBe(true);
        expect(SaveManager.load(0)!.nation).toBe('romans');
        expect(SaveManager.load(0)!.gameState.gameTime).toBe(10);
        expect(SaveManager.loadAutosave()!.nation).toBe('vikings');
        expect(SaveManager.loadAutosave()!.camera).toEqual({ x: 120, y: -40, zoom: 1.4 });
        expect(SaveManager.loadAutosave()!.wasPaused).toBe(true);
        expect(SaveManager.loadLatest()!.gameState.gameTime).toBe(55);

        nowSpy.mockReturnValue(3_000);
        expect(
          SaveManager.save(
            { gameTime: 90, ticks: 900, isPaused: false, gameSpeed: 1, dayPhase: 0.5, showFullMap: false },
            map,
            economy,
            um,
            0,
            'greeks',
          ),
        ).toBe(true);
        expect(SaveManager.loadLatest()!.nation).toBe('greeks');
        expect(SaveManager.loadLatest()!.gameState.gameTime).toBe(90);

        SaveManager.deleteAutosave();
        expect(SaveManager.hasAutosave()).toBe(false);
        expect(SaveManager.hasAnySave()).toBe(true);
        SaveManager.deleteSave(0);
        expect(SaveManager.hasAnySave()).toBe(false);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('should round-trip GameLoop distribution, camera/wasPaused, recruit/garrison fields, and drop unassigned carrier wares', async () => {
      const { GameLoop } = await import('../../game/GameLoop');
      const { BuildingType } = await import('../../economy/types');
      const { UnitKind, UnitState } = await import('../../game/types');

      const map = new Map(16, 16);
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const t = map.get(x, y)!;
          t.terrain = Terrain.Grass;
          t.elevation = 1;
          t.territory = 1;
        }
      }
      const loop = new GameLoop(map);
      loop.distribution.setPriority(EconResource.Coal, BuildingType.GoldSmelter, 4);
      loop.distribution.setTargetQuantity(EconResource.Tools, 12);
      loop.setMilitaryDoctrine(1, { staffingOrder: 'weakest', defaultTowerFill: 'balanced' });

      const soldier = loop.unitManager.spawnUnit(UnitKind.Swordsman, 6, 6);
      soldier.ownerId = 1;
      soldier.garrisonTargetBuildingIndex = 4;
      soldier.garrisonCooldownTicks = 9;
      soldier.attackBuildingIndex = 7;
      soldier.isRetreatingHome = true;

      const recruit = loop.unitManager.spawnUnit(UnitKind.Settler, 7, 7);
      recruit.ownerId = 1;
      recruit.recruitBarracksIndex = 2;
      recruit.recruitTargetKind = UnitKind.Bowman;
      recruit.recruitPhase = 'training';
      recruit.recruitTimer = 17;
      recruit.state = UnitState.Working;
      recruit.isInsideBuilding = true;

      const carrier = loop.unitManager.spawnUnit(UnitKind.Settler, 9, 9);
      carrier.ownerId = 1;
      carrier.assignedBuilding = null;
      carrier.carrying = { resource: EconResource.Planks, amount: 2 };
      carrier.state = UnitState.Moving;

      const itemsBefore = loop.economy.logistics
        .getItems()
        .filter((it) => it.type === EconResource.Planks).length;

      expect(
        loop.saveAutosave('romans', {
          camera: { x: -33, y: 88, zoom: 1.25 },
          wasPaused: true,
        }),
      ).toBe(true);

      const auto = SaveManager.loadAutosave()!;
      expect(auto.camera).toEqual({ x: -33, y: 88, zoom: 1.25 });
      expect(auto.wasPaused).toBe(true);

      const restored = new GameLoop(new Map(12, 12));
      restored.applySaveData(auto);

      expect(restored.distribution.getPriority(EconResource.Coal, BuildingType.GoldSmelter)).toBe(4);
      expect(restored.distribution.getTargetQuantity(EconResource.Tools)).toBe(12);
      expect(restored.getMilitaryDoctrine(1)).toEqual({
        staffingOrder: 'weakest',
        defaultTowerFill: 'balanced',
      });

      const rSoldier = restored.unitManager.units.find((u) => u.id === soldier.id)!;
      expect(rSoldier.garrisonTargetBuildingIndex).toBe(4);
      expect(rSoldier.garrisonCooldownTicks).toBe(9);
      expect(rSoldier.attackBuildingIndex).toBe(7);
      expect(rSoldier.isRetreatingHome).toBe(true);

      const rRecruit = restored.unitManager.units.find((u) => u.id === recruit.id)!;
      expect(rRecruit.recruitBarracksIndex).toBe(2);
      expect(rRecruit.recruitTargetKind).toBe(UnitKind.Bowman);
      expect(rRecruit.recruitPhase).toBe('training');
      expect(rRecruit.recruitTimer).toBe(17);
      expect(rRecruit.state).toBe(UnitState.Working);
      expect(rRecruit.isInsideBuilding).toBe(true);

      const rCarrier = restored.unitManager.units.find((u) => u.id === carrier.id)!;
      expect(rCarrier.state).toBe(UnitState.Idle);
      expect(rCarrier.carrying).toBeNull();
      const itemsAfter = restored.economy.logistics
        .getItems()
        .filter((it) => it.type === EconResource.Planks).length;
      expect(itemsAfter).toBe(itemsBefore + 2);
    });
  });
});
