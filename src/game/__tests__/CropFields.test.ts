import { BuildingType, ResourceType } from '../../economy/types';
import { Economy } from '../Economy';
import { Map as GameMap } from '../Map';
import { Terrain, UnitKind } from '../types';
import { UnitManager } from '../UnitManager';
import {
  resolveBuildingFlagTile,
  tickWorkerActivity,
  type WorkerVisualEvent,
} from '../WorkerActivity';
import {
  CROP_MATURE_TICKS,
  CROP_WORK_RADIUS,
  MAX_CROP_PLOTS_PER_BUILDING,
  computeCropWorkTimings,
  cropKindForBuildingType,
  cropStageFromTicks,
} from '../WorldResources';

function makeGrassMap(size = 32, territory = 1): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      map.setTerrain(x, y, Terrain.Grass);
      const t = map.get(x, y);
      if (t) t.territory = territory;
    }
  }
  return map;
}

function addCompletedBuilding(
  economy: Economy,
  map: GameMap,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId = 1,
) {
  economy.addResource(ResourceType.Planks, 20, ownerId);
  economy.addResource(ResourceType.Stone, 20, ownerId);
  const b = economy.tryPlaceBuilding(kind, x, y, map, ownerId)!;
  b.constructionProgress = 1.0;
  b.isActive = true;
  return b;
}

function assignWorker(um: UnitManager, b: { index: number; x: number; y: number; ownerId: number; assignedSettlers: number[] }) {
  const u = um.spawnUnit(UnitKind.Settler, b.x, b.y + 0.5);
  u.ownerId = b.ownerId;
  u.assignTo(b.index);
  u.isInsideBuilding = true;
  u.workPhase = 'inside';
  u.workTimer = 0;
  b.assignedSettlers.push(u.id);
  return u;
}

function surroundWithWaterExcept(
  map: GameMap,
  cx: number,
  cy: number,
  radius: number,
  keepGrass: ReadonlyArray<[number, number]>,
) {
  const keepSet = new Set(keepGrass.map(([x, y]) => `${x},${y}`));
  keepSet.add(`${cx},${cy}`);
  for (let y = cy - radius; y <= cy + radius; y++) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      if (!keepSet.has(`${x},${y}`)) {
        map.setTerrain(x, y, Terrain.Water);
      }
    }
  }
}

describe('Dynamic Farm Wheat & Vineyard Grapevine Fields', () => {
  test('helpers map building types, stages, and scale work/rest timings monotonically', () => {
    expect(cropKindForBuildingType(BuildingType.Farm)).toBe('wheat');
    expect(cropKindForBuildingType(BuildingType.TrojanFarm)).toBe('wheat');
    expect(cropKindForBuildingType(BuildingType.Vineyard)).toBe('vine');
    expect(cropKindForBuildingType(BuildingType.Mill)).toBeNull();
    expect(cropKindForBuildingType(BuildingType.Winery)).toBeNull();

    expect(cropStageFromTicks(0)).toBe(0);
    expect(cropStageFromTicks(49)).toBe(0);
    expect(cropStageFromTicks(50)).toBe(1);
    expect(cropStageFromTicks(100)).toBe(2);
    expect(cropStageFromTicks(150)).toBe(3);

    const cramped = computeCropWorkTimings(1);
    const medium = computeCropWorkTimings(10);
    const spacious = computeCropWorkTimings(MAX_CROP_PLOTS_PER_BUILDING);
    expect(cramped.workTicks).toBeGreaterThan(medium.workTicks);
    expect(medium.workTicks).toBeGreaterThan(spacious.workTicks);
    expect(cramped.restTicks).toBeGreaterThan(medium.restTicks);
    expect(medium.restTicks).toBeGreaterThan(spacious.restTicks);
  });

  test('Farm and Vineyard auto-populate free grass tiles in work area and skip obstacles', () => {
    const map = makeGrassMap(32, 1);
    const economy = new Economy();
    const farm = addCompletedBuilding(economy, map, BuildingType.Farm, 10, 10, 1);
    const vineyard = addCompletedBuilding(economy, map, BuildingType.Vineyard, 22, 22, 1);

    // Block specific tiles near Farm with water, stone, tree, road, and enemy territory
    map.setTerrain(12, 10, Terrain.Water);
    map.worldResources.placeStoneDeposit(13, 10, 6, 'rock_0');
    map.setTerrain(12, 11, Terrain.Forest);
    map.roadSpeedResolver = (x, y) => (x === 10 && y === 12 ? 1.5 : 1.0);
    const enemyTile = map.get(8, 10);
    if (enemyTile) enemyTile.territory = 2;

    map.syncBuildingBlockers([
      { x: farm.x, y: farm.y, hp: farm.hp, radius: 0 },
      { x: vineyard.x, y: vineyard.y, hp: vineyard.hp, radius: 0 },
    ]);

    const farmFlag = resolveBuildingFlagTile(map, farm);
    const vinFlag = resolveBuildingFlagTile(map, vineyard);
    map.worldResources.syncCropFields(
      map,
      economy.buildings,
      (b) => resolveBuildingFlagTile(map, b as typeof farm),
      0,
    );

    const farmPlots = map.worldResources.getBuildingCropPlots(farm.index);
    const vinPlots = map.worldResources.getBuildingCropPlots(vineyard.index);
    expect(farmPlots.length).toBeGreaterThan(3);
    expect(farmPlots.length).toBeLessThanOrEqual(MAX_CROP_PLOTS_PER_BUILDING);
    expect(farmPlots.every((p) => p.kind === 'wheat')).toBe(true);
    expect(farmPlots.every((p) => Math.hypot(p.x - farm.x, p.y - farm.y) <= CROP_WORK_RADIUS)).toBe(true);

    // Must exclude own 3x3 eaves, flag tile, water, stone, tree, road, and enemy territory
    expect(map.worldResources.getCropAt(farm.x, farm.y)).toBeNull();
    expect(map.worldResources.getCropAt(farm.x + 1, farm.y + 1)).toBeNull();
    expect(map.worldResources.getCropAt(farmFlag.x, farmFlag.y)).toBeNull();
    expect(map.worldResources.getCropAt(12, 10)).toBeNull();
    expect(map.worldResources.getCropAt(13, 10)).toBeNull();
    expect(map.worldResources.getCropAt(12, 11)).toBeNull();
    expect(map.worldResources.getCropAt(10, 12)).toBeNull();
    expect(map.worldResources.getCropAt(8, 10)).toBeNull();

    expect(vinPlots.length).toBeGreaterThan(3);
    expect(vinPlots.length).toBeLessThanOrEqual(MAX_CROP_PLOTS_PER_BUILDING);
    expect(vinPlots.every((p) => p.kind === 'vine')).toBe(true);
    expect(map.worldResources.getCropAt(vinFlag.x, vinFlag.y)).toBeNull();
  });

  test('Farmer walks to mature wheat plot with scythe, harvests/resets to stage 0, and plot regrows', () => {
    const map = makeGrassMap(24, 1);
    const economy = new Economy();
    const um = new UnitManager();
    const farm = addCompletedBuilding(economy, map, BuildingType.Farm, 12, 12, 1);
    const flag = resolveBuildingFlagTile(map, farm);
    surroundWithWaterExcept(map, 12, 12, 7, [
      [flag.x, flag.y],
      [12, 13],
      [12, 14],
      [13, 13],
    ]);
    map.syncBuildingBlockers([{ x: farm.x, y: farm.y, hp: farm.hp, radius: 0 }]);
    map.worldResources.syncSingleBuildingCrops(map, farm, flag, 0, true);

    const plots = map.worldResources.getBuildingCropPlots(farm.index);
    expect(plots.length).toBe(1);
    const plot = plots[0];
    // Fast-forward plot to maturity
    for (let i = 0; i < CROP_MATURE_TICKS; i++) map.worldResources.tick(map);
    expect(map.worldResources.getCropAt(plot.x, plot.y)?.stage).toBe(3);

    const farmer = assignWorker(um, farm);
    const events: WorkerVisualEvent[] = [];
    let sawScytheOnPlot = false;
    let sawResetToZero = false;
    let sawGrainBurst = false;

    for (let t = 1; t <= 120; t++) {
      um.tick(map);
      tickWorkerActivity(farmer, farm, economy, map, events, t, 'romans');
      if (
        farmer.workPhase === 'working' &&
        farmer.workTool === 'scythe' &&
        Math.round(farmer.x) === plot.x &&
        Math.round(farmer.y) === plot.y
      ) {
        sawScytheOnPlot = true;
      }
      if (sawScytheOnPlot && map.worldResources.getCropAt(plot.x, plot.y)?.stage === 0) {
        sawResetToZero = true;
      }
      if (events.some((e) => e.type === 'work_chips' && e.kind === 'grain')) {
        sawGrainBurst = true;
      }
      if (sawResetToZero && economy.getResource(ResourceType.Grain, 1) >= 1) break;
    }

    expect(sawScytheOnPlot).toBe(true);
    expect(sawResetToZero).toBe(true);
    expect(sawGrainBurst).toBe(true);
    expect(economy.getResource(ResourceType.Grain, 1)).toBeGreaterThanOrEqual(1);

    // Regrow back to mature stage 3
    for (let i = 0; i < CROP_MATURE_TICKS; i++) map.worldResources.tick(map);
    expect(map.worldResources.getCropAt(plot.x, plot.y)?.stage).toBe(3);
  });

  test('Vineyard worker harvests ripe vine plot (grapes chips), resets to stage 0, and delivers Grapes', () => {
    const map = makeGrassMap(24, 1);
    const economy = new Economy();
    const um = new UnitManager();
    const vineyard = addCompletedBuilding(economy, map, BuildingType.Vineyard, 12, 12, 1);
    const flag = resolveBuildingFlagTile(map, vineyard);
    surroundWithWaterExcept(map, 12, 12, 7, [
      [flag.x, flag.y],
      [12, 13],
      [12, 14],
      [13, 13],
    ]);
    map.syncBuildingBlockers([{ x: vineyard.x, y: vineyard.y, hp: vineyard.hp, radius: 0 }]);
    map.worldResources.syncSingleBuildingCrops(map, vineyard, flag, 0, true);

    const plot = map.worldResources.getBuildingCropPlots(vineyard.index)[0];
    expect(plot.kind).toBe('vine');
    for (let i = 0; i < CROP_MATURE_TICKS; i++) map.worldResources.tick(map);

    const worker = assignWorker(um, vineyard);
    const events: WorkerVisualEvent[] = [];
    let harvested = false;
    for (let t = 1; t <= 120; t++) {
      um.tick(map);
      tickWorkerActivity(worker, vineyard, economy, map, events, t, 'romans');
      if (map.worldResources.getCropAt(plot.x, plot.y)?.stage === 0) harvested = true;
      if (harvested && economy.getResource(ResourceType.Grapes, 1) >= 1) break;
    }

    expect(harvested).toBe(true);
    expect(events.some((e) => e.type === 'work_chips' && e.kind === 'grapes')).toBe(true);
    expect(economy.getResource(ResourceType.Grapes, 1)).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < CROP_MATURE_TICKS; i++) map.worldResources.tick(map);
    expect(map.worldResources.getCropAt(plot.x, plot.y)?.stage).toBe(3);
  });

  test('spacious Farm and Vineyard produce strictly more than cramped 1-plot counterparts', () => {
    const runTrial = (kind: BuildingType, cramped: boolean, res: ResourceType): number => {
      const map = makeGrassMap(26, 1);
      const economy = new Economy();
      const um = new UnitManager();
      const b = addCompletedBuilding(economy, map, kind, 13, 13, 1);
      const flag = resolveBuildingFlagTile(map, b);
      if (cramped) {
        surroundWithWaterExcept(map, 13, 13, 7, [
          [flag.x, flag.y],
          [13, 14],
          [13, 15],
          [14, 14],
        ]);
      }
      map.syncBuildingBlockers([{ x: b.x, y: b.y, hp: b.hp, radius: 0 }]);
      map.worldResources.syncSingleBuildingCrops(map, b, flag, 0, true);
      for (let i = 0; i < CROP_MATURE_TICKS; i++) map.worldResources.tick(map);

      const worker = assignWorker(um, b);
      const events: WorkerVisualEvent[] = [];
      for (let t = 1; t <= 600; t++) {
        map.worldResources.tick(map);
        map.worldResources.syncCropFields(map, economy.buildings, (x) => resolveBuildingFlagTile(map, x as typeof b), t);
        um.tick(map);
        tickWorkerActivity(worker, b, economy, map, events, t, 'romans');
        // Clear output pile so output cap never skews throughput comparison
        for (const item of economy.logistics.getItems()) {
          economy.logistics.removeItem(item.id);
        }
      }
      return economy.getResource(res, 1);
    };

    const crampedGrain = runTrial(BuildingType.Farm, true, ResourceType.Grain);
    const spaciousGrain = runTrial(BuildingType.Farm, false, ResourceType.Grain);
    expect(spaciousGrain).toBeGreaterThan(crampedGrain);

    const crampedGrapes = runTrial(BuildingType.Vineyard, true, ResourceType.Grapes);
    const spaciousGrapes = runTrial(BuildingType.Vineyard, false, ResourceType.Grapes);
    expect(spaciousGrapes).toBeGreaterThan(crampedGrapes);
  });

  test('noWorkSite is true only when 0 plots fit, and false while existing plots are regrowing', () => {
    const map = makeGrassMap(20, 1);
    const economy = new Economy();
    const um = new UnitManager();
    const farm = addCompletedBuilding(economy, map, BuildingType.Farm, 10, 10, 1);
    const flag = resolveBuildingFlagTile(map, farm);
    surroundWithWaterExcept(map, 10, 10, 7, [[flag.x, flag.y], [10, 11]]);
    map.syncBuildingBlockers([{ x: farm.x, y: farm.y, hp: farm.hp, radius: 0 }]);

    const farmer = assignWorker(um, farm);
    tickWorkerActivity(farmer, farm, economy, map, [], 1, 'romans');
    expect(map.worldResources.getBuildingCropCount(farm.index)).toBe(0);
    expect(farm.noWorkSite).toBe(true);

    // Add one free grass tile -> plot planted but still immature (stage < 3)
    map.setTerrain(10, 12, Terrain.Grass);
    farmer.workTimer = 0;
    tickWorkerActivity(farmer, farm, economy, map, [], 20, 'romans');
    expect(map.worldResources.getBuildingCropCount(farm.index)).toBe(1);
    expect(farm.noWorkSite).toBe(false);
  });

  test('crop plots allow building over them, block Forester saplings, follow workCenter relocation, clean up on demolish, and round-trip save/load', () => {
    const map = makeGrassMap(28, 1);
    const economy = new Economy();
    const farm = addCompletedBuilding(economy, map, BuildingType.Farm, 10, 10, 1);
    const flag = resolveBuildingFlagTile(map, farm);
    map.syncBuildingBlockers([{ x: farm.x, y: farm.y, hp: farm.hp, radius: 0 }]);
    map.worldResources.syncSingleBuildingCrops(map, farm, flag, 0, true);

    const plots = map.worldResources.getBuildingCropPlots(farm.index);
    expect(plots.length).toBeGreaterThan(0);
    const sample = plots[plots.length - 1];

    // Crops do NOT block building placement, but DO block Forester saplings
    expect(map.isBuildable(sample.x, sample.y)).toBe(true);
    expect(map.worldResources.canPlantSapling(map, sample.x, sample.y, 1)).toBe(false);

    // Building over a plot clears it on the next worldResources tick
    const other = addCompletedBuilding(economy, map, BuildingType.SmallResidence, sample.x, sample.y, 1);
    map.syncBuildingBlockers([
      { x: farm.x, y: farm.y, hp: farm.hp, radius: 0 },
      { x: other.x, y: other.y, hp: other.hp, radius: 0 },
    ]);
    map.worldResources.tick(map);
    expect(map.worldResources.getCropAt(sample.x, sample.y)).toBeNull();

    // Save/load round-trip preserves remaining crops
    const serialized = map.toJSON();
    const restored = GameMap.fromJSON(serialized);
    expect(restored.worldResources.getBuildingCropCount(farm.index)).toBe(
      map.worldResources.getBuildingCropCount(farm.index),
    );
    const firstOrig = map.worldResources.getBuildingCropPlots(farm.index)[0];
    const firstRestored = restored.worldResources.getCropAt(firstOrig.x, firstOrig.y);
    expect(firstRestored).toEqual(firstOrig);

    // Legacy save without crops loads cleanly
    const legacyJson = map.toJSON() as { worldResources?: { crops?: unknown } };
    delete legacyJson.worldResources?.crops;
    const legacyMap = GameMap.fromJSON(legacyJson);
    expect(legacyMap.worldResources.getAllCrops()).toHaveLength(0);

    // Relocating workCenter prunes out-of-range plots and plants in new zone
    farm.workCenterX = 20;
    farm.workCenterY = 18;
    map.worldResources.syncSingleBuildingCrops(map, farm, flag, 30, true);
    const movedPlots = map.worldResources.getBuildingCropPlots(farm.index);
    expect(movedPlots.length).toBeGreaterThan(0);
    expect(movedPlots.every((p) => Math.hypot(p.x - 20, p.y - 18) <= CROP_WORK_RADIUS)).toBe(true);

    // Demolishing removes all owned plots
    economy.demolishBuilding(farm.index);
    map.worldResources.syncCropFields(map, economy.buildings, (b) => resolveBuildingFlagTile(map, b as typeof farm), 40);
    expect(map.worldResources.getBuildingCropCount(farm.index)).toBe(0);
  });
});
