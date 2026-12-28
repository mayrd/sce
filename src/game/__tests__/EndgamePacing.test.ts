import { createRomanSkirmish, PLAYER_ID } from '../SkirmishSetup';
import { GameLoop } from '../GameLoop';
import { FOOTPATH_WEAR_THRESHOLD, PACKED_ROAD_WEAR_THRESHOLD } from '../RoadNetwork';
import { BuildingType, ResourceType } from '../../economy/types';
import { Terrain, UnitKind } from '../types';

describe('Economy Depth, Auto-Roads & Pacing', () => {
  test('finite mountain ore veins track remaining reserves, extract ore, and drop to 0.25x on depletion', () => {
    const loop = createRomanSkirmish();
    const veins = loop.geologist.getAllVeins();
    expect(veins.length).toBeGreaterThan(0);

    const targetVein = veins[0];
    expect(targetVein.maxAmount).toBe(targetVein.richness * 20);
    expect(targetVein.remaining).toBe(targetVein.maxAmount);

    loop.geologist.surveyAround(targetVein.x, targetVein.y, 4);
    expect(targetVein.discovered).toBe(true);

    const mineKind =
      targetVein.resource === ResourceType.Coal
        ? BuildingType.CoalMine
        : targetVein.resource === ResourceType.IronOre
          ? BuildingType.IronOreMine
          : targetVein.resource === ResourceType.GoldOre
            ? BuildingType.GoldMine
            : BuildingType.SulfurMine;

    expect(loop.geologist.getMineBonusMultiplier(mineKind, targetVein.x, targetVein.y)).toBe(1.5);

    const res = loop.geologist.extractFromMine(mineKind, targetVein.x, targetVein.y, targetVein.maxAmount);
    expect(res.extracted).toBe(targetVein.maxAmount);
    expect(res.depletedNow).toBe(true);
    expect(targetVein.remaining).toBe(0);
    expect(loop.geologist.getMineBonusMultiplier(mineKind, targetVein.x, targetVein.y)).toBe(0.25);
  });

  test('getMineVeinSummary aggregates all discovered matching veins in 4.5-tile range', () => {
    const loop = createRomanSkirmish();
    const geo = loop.geologist;

    // Seed isolated test coordinates in a corner away from random veins
    const bx = 5;
    const by = 5;
    const coalA = geo.ensureVein(bx, by, ResourceType.Coal, 2); // 40, d=0
    const coalB = geo.ensureVein(bx + 3, by, ResourceType.Coal, 1); // 20, d=3
    const coalUndisc = geo.ensureVein(bx, by + 2, ResourceType.Coal, 3); // undiscovered -> excluded
    const goldWrong = geo.ensureVein(bx + 1, by, ResourceType.GoldOre, 3); // wrong mineral -> excluded
    const coalFar = geo.ensureVein(bx + 5, by, ResourceType.Coal, 3); // d=5 > 4.5 -> excluded

    coalA.discovered = true;
    coalB.discovered = true;
    coalUndisc.discovered = false;
    goldWrong.discovered = true;
    coalFar.discovered = true;

    // Non-mine building returns null
    expect(geo.getMineVeinSummary(BuildingType.Bakery, bx, by)).toBeNull();

    const s0 = geo.getMineVeinSummary(BuildingType.CoalMine, bx, by)!;
    expect(s0.veinCount).toBe(2);
    expect(s0.activeVeinCount).toBe(2);
    expect(s0.remaining).toBe(60);
    expect(s0.maxAmount).toBe(60);
    expect(s0.veins.map((v) => `${v.x},${v.y}`)).toEqual([`${bx},${by}`, `${bx + 3},${by}`]);

    // Exhaust first vein -> second vein keeps mine active at 1.5x with 20/60 remaining
    const e1 = geo.extractFromMine(BuildingType.CoalMine, bx, by, 40);
    expect(e1.depletedNow).toBe(true);
    const s1 = geo.getMineVeinSummary(BuildingType.CoalMine, bx, by)!;
    expect(s1.veinCount).toBe(2);
    expect(s1.activeVeinCount).toBe(1);
    expect(s1.remaining).toBe(20);
    expect(geo.getMineBonusMultiplier(BuildingType.CoalMine, bx, by)).toBe(1.5);

    // Exhaust second vein -> all veins depleted, multiplier drops to 0.25x
    const e2 = geo.extractFromMine(BuildingType.CoalMine, bx, by, 20);
    expect(e2.depletedNow).toBe(true);
    const s2 = geo.getMineVeinSummary(BuildingType.CoalMine, bx, by)!;
    expect(s2.activeVeinCount).toBe(0);
    expect(s2.remaining).toBe(0);
    expect(geo.getMineBonusMultiplier(BuildingType.CoalMine, bx, by)).toBe(0.25);
  });

  test('moving settlers carve automatic footpaths and main roads along repeated routes in GameLoop', () => {
    const loop = createRomanSkirmish();
    loop.state.showFullMap = true;
    const castle = loop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    const trailY = castle.y + 5;
    for (let x = castle.x - 5; x <= castle.x + 5; x++) {
      const t = loop.map.get(x, trailY)!;
      t.terrain = Terrain.Grass;
      t.territory = PLAYER_ID;
    }

    // March settlers back and forth across (castle.x - 2 .. castle.x + 2, trailY)
    const walkers = [];
    for (let i = 0; i < 6; i++) {
      const u = loop.unitManager.spawnUnit(UnitKind.Settler, castle.x - 2, trailY);
      u.ownerId = PLAYER_ID;
      u.carrying = { resource: ResourceType.Wood, amount: 1 };
      walkers.push(u);
    }

    let headingRight = true;
    for (let cycle = 0; cycle < 8; cycle++) {
      const targetX = headingRight ? castle.x + 2 : castle.x - 2;
      for (const u of walkers) {
        loop.unitManager.moveUnitTo(u.id, targetX, trailY, loop.map);
      }
      headingRight = !headingRight;
      for (let t = 0; t < 45; t++) {
        loop.update(GameLoop.BASE_TICK_INTERVAL);
      }
    }

    const sampleWear = loop.roadNetwork.getWear(castle.x, trailY);
    expect(sampleWear).toBeGreaterThanOrEqual(FOOTPATH_WEAR_THRESHOLD);
    expect(loop.roadNetwork.getSpeedMultiplier(castle.x, trailY)).toBeGreaterThanOrEqual(1.1);
    expect(loop.roadNetwork.getAllWornRoads().length).toBeGreaterThanOrEqual(3);

    // Heavy persistent wear reaches PACKED_ROAD_WEAR_THRESHOLD (+25%)
    for (let k = 0; k < 25; k++) {
      loop.roadNetwork.recordFootstep(castle.x + 1, trailY, 0.045, loop.map);
    }
    expect(loop.roadNetwork.getWear(castle.x + 1, trailY)).toBeGreaterThanOrEqual(
      PACKED_ROAD_WEAR_THRESHOLD,
    );
    expect(loop.roadNetwork.getSpeedMultiplier(castle.x + 1, trailY)).toBe(1.25);
  });

  test('headless multi-tick pacing runs cleanly across Easy and Hard difficulties without stalling', () => {
    const easy = createRomanSkirmish({ width: 80, height: 80, difficulty: 'easy' });
    const hard = createRomanSkirmish({ width: 80, height: 80, difficulty: 'hard' });

    for (let i = 0; i < 60; i++) {
      easy.update(GameLoop.BASE_TICK_INTERVAL);
      hard.update(GameLoop.BASE_TICK_INTERVAL);
    }

    expect(easy.getFreeSettlerCount(PLAYER_ID)).toBeGreaterThanOrEqual(14);
    expect(hard.getFreeSettlerCount(PLAYER_ID)).toBeGreaterThanOrEqual(14);
    expect(hard.enemyAI.getTuning().maxGarrison).toBeGreaterThan(easy.enemyAI.getTuning().maxGarrison);
  });
});
