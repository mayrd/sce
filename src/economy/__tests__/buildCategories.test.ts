import { BuildingType, ResourceType } from '../types';
import {
  BUILD_MENU_ITEMS,
  BUILD_SUBTAB_ORDER,
  getBuildChainGroups,
  getBuildMenuItems,
  getLivestockRanchForNation,
} from '../buildCategories';

describe('Building menu categories catalog', () => {
  test('declares 6 dedicated subtabs including separated smiths and military tabs', () => {
    expect(BUILD_SUBTAB_ORDER).toEqual([
      'raw',
      'food',
      'smiths',
      'settlement',
      'military',
      'decor',
    ]);
  });

  test('covers all 24 base buildable structures without duplicates across categories', () => {
    const allKinds: BuildingType[] = [];
    for (const tab of BUILD_SUBTAB_ORDER) {
      if (tab === 'decor') continue;
      for (const item of BUILD_MENU_ITEMS[tab]) {
        allKinds.push(item.kind);
      }
    }
    expect(allKinds.length).toBe(24);
    expect(new Set(allKinds).size).toBe(24);
  });

  test('separates food buildings from smelters and smiths', () => {
    const foodKinds = BUILD_MENU_ITEMS.food.map((b) => b.kind);
    const smithKinds = BUILD_MENU_ITEMS.smiths.map((b) => b.kind);

    expect(foodKinds).toEqual([
      BuildingType.Fisherman,
      BuildingType.Waterworks,
      BuildingType.Farm,
      BuildingType.Mill,
      BuildingType.Bakery,
      BuildingType.SheepRanch,
      BuildingType.Butcher,
    ]);
    expect(foodKinds).not.toContain(BuildingType.Brewery);
    expect(smithKinds).toEqual([
      BuildingType.IronSmelter,
      BuildingType.GoldSmelter,
      BuildingType.Toolsmith,
      BuildingType.Weaponsmith,
    ]);
    for (const k of smithKinds) {
      expect(foodKinds).not.toContain(k);
    }
  });

  test('swaps livestock ranch per nation cleanly in the food tab', () => {
    expect(getLivestockRanchForNation('romans').kind).toBe(BuildingType.SheepRanch);
    expect(getLivestockRanchForNation('vikings').kind).toBe(BuildingType.PigRanch);
    expect(getLivestockRanchForNation('incas').kind).toBe(BuildingType.GoatRanch);
    expect(getLivestockRanchForNation('trojans').kind).toBe(BuildingType.GooseRanch);

    expect(getBuildMenuItems('food', 'vikings').map((b) => b.kind)).toEqual([
      BuildingType.Fisherman,
      BuildingType.Waterworks,
      BuildingType.Farm,
      BuildingType.Mill,
      BuildingType.Bakery,
      BuildingType.PigRanch,
      BuildingType.Butcher,
    ]);
    expect(getBuildMenuItems('food', 'incas').some((b) => b.kind === BuildingType.GoatRanch)).toBe(true);
    expect(getBuildMenuItems('food', 'romans').some((b) => b.kind === BuildingType.SheepRanch)).toBe(true);
  });

  test('separates town buildings from military fortifications and replaces Healer with faction medicine chains', () => {
    const townKinds = BUILD_MENU_ITEMS.settlement.map((b) => b.kind);
    const militaryKinds = BUILD_MENU_ITEMS.military.map((b) => b.kind);

    expect(townKinds).toEqual([
      BuildingType.SmallResidence,
      BuildingType.MediumResidence,
      BuildingType.StorageYard,
    ]);
    expect(militaryKinds).toEqual([
      BuildingType.GuardTower,
      BuildingType.Fortress,
      BuildingType.Barracks,
    ]);
    expect(militaryKinds).not.toContain(BuildingType.Healer);

    expect(getBuildMenuItems('military', 'romans').map((b) => b.kind)).toEqual([
      BuildingType.GuardTower,
      BuildingType.Fortress,
      BuildingType.Barracks,
      BuildingType.Vineyard,
      BuildingType.Winery,
    ]);
    expect(getBuildMenuItems('military', 'vikings').map((b) => b.kind)).toEqual([
      BuildingType.GuardTower,
      BuildingType.Fortress,
      BuildingType.Barracks,
      BuildingType.Apiary,
      BuildingType.MeadMaker,
    ]);
    expect(getBuildMenuItems('military', 'incas').map((b) => b.kind)).toEqual([
      BuildingType.GuardTower,
      BuildingType.Fortress,
      BuildingType.Barracks,
      BuildingType.AgaveFarm,
      BuildingType.Distillery,
    ]);
    for (const k of militaryKinds) {
      expect(townKinds).not.toContain(k);
    }
  });
});

describe('Anno-style production chain groups', () => {
  test('raw tab defines Planks (Woodcutter & Forester -> Wood -> Sawmill), Stone, and Mining', () => {
    const chains = getBuildChainGroups('raw', 'romans');
    expect(chains.map((c) => c.id)).toEqual(['planks', 'stone', 'mining']);

    const planks = chains[0];
    expect(planks.layout).toBe('chain');
    expect(planks.productResources).toEqual([ResourceType.Planks]);
    expect(planks.stages).toHaveLength(2);
    expect(planks.stages[0].joiner).toBe('amp');
    expect(planks.stages[0].flowsToNext).toEqual([ResourceType.Wood]);
    expect(planks.stages[0].nodes.map((n) => n.kind)).toEqual([
      BuildingType.Woodcutter,
      BuildingType.Forester,
    ]);
    expect(planks.stages[1].nodes).toEqual([
      { kind: BuildingType.Sawmill, icon: '🪚', produces: [ResourceType.Planks], isFinal: true },
    ]);

    expect(chains[1].stages[0].nodes.map((n) => n.kind)).toEqual([BuildingType.Stonecutter]);
    expect(chains[2].layout).toBe('group');
    expect(chains[2].stages[0].nodes.map((n) => n.kind)).toEqual([
      BuildingType.CoalMine,
      BuildingType.IronOreMine,
      BuildingType.GoldMine,
    ]);
  });

  test('food tab defines Fish, Bread, and faction-specific Meat chains', () => {
    const vikingChains = getBuildChainGroups('food', 'vikings');
    expect(vikingChains.map((c) => c.id)).toEqual(['fish', 'bread', 'meat']);

    const bread = vikingChains[1];
    expect(bread.stages.map((s) => s.nodes.map((n) => n.kind))).toEqual([
      [BuildingType.Farm],
      [BuildingType.Mill, BuildingType.Waterworks],
      [BuildingType.Bakery],
    ]);
    expect(bread.stages[1].joiner).toBe('plus');

    const meat = vikingChains[2];
    expect(meat.stages.map((s) => s.nodes.map((n) => n.kind))).toEqual([
      [BuildingType.Farm, BuildingType.Waterworks],
      [BuildingType.PigRanch],
      [BuildingType.Butcher],
    ]);
    expect(meat.stages[0].joiner).toBe('plus');
  });

  test('smiths tab defines full Iron Goods (Tools & Weapons) and Gold chains', () => {
    const chains = getBuildChainGroups('smiths', 'romans');
    expect(chains.map((c) => c.id)).toEqual(['iron_goods', 'gold']);

    expect(chains[0].stages.map((s) => s.nodes.map((n) => n.kind))).toEqual([
      [BuildingType.IronOreMine, BuildingType.CoalMine],
      [BuildingType.IronSmelter],
      [BuildingType.Toolsmith, BuildingType.Weaponsmith],
    ]);
    expect(chains[0].stages[2].joiner).toBe('branch');

    expect(chains[1].stages.map((s) => s.nodes.map((n) => n.kind))).toEqual([
      [BuildingType.GoldMine, BuildingType.CoalMine],
      [BuildingType.GoldSmelter],
    ]);
  });

  test('military tab resolves faction-specific medicine chains including Inca AgaveFarm + Waterworks -> Distillery', () => {
    const romanMed = getBuildChainGroups('military', 'romans').find((c) => c.id === 'medicine')!;
    expect(romanMed.productResources).toEqual([ResourceType.Wine]);
    expect(romanMed.stages.map((s) => s.nodes.map((n) => n.kind))).toEqual([
      [BuildingType.Vineyard],
      [BuildingType.Winery],
    ]);

    const vikingMed = getBuildChainGroups('military', 'vikings').find((c) => c.id === 'medicine')!;
    expect(vikingMed.productResources).toEqual([ResourceType.Mead]);
    expect(vikingMed.stages.map((s) => s.nodes.map((n) => n.kind))).toEqual([
      [BuildingType.Apiary],
      [BuildingType.MeadMaker],
    ]);

    const incaMed = getBuildChainGroups('military', 'incas').find((c) => c.id === 'medicine')!;
    expect(incaMed.productResources).toEqual([ResourceType.Tequila]);
    expect(incaMed.stages[0].joiner).toBe('plus');
    expect(incaMed.stages.map((s) => s.nodes.map((n) => n.kind))).toEqual([
      [BuildingType.AgaveFarm, BuildingType.Waterworks],
      [BuildingType.Distillery],
    ]);
  });

  test('includes every building from getBuildMenuItems across all tabs and all 7 factions', () => {
    const nations = ['romans', 'vikings', 'incas', 'egyptians', 'ottomans', 'greeks', 'trojans'] as const;
    for (const nation of nations) {
      for (const tab of BUILD_SUBTAB_ORDER) {
        if (tab === 'decor') continue;
        const flatKinds = new Set(getBuildMenuItems(tab, nation).map((b) => b.kind));
        const chainKinds = new Set(
          getBuildChainGroups(tab, nation).flatMap((g) =>
            g.stages.flatMap((s) => s.nodes.map((n) => n.kind)),
          ),
        );
        for (const kind of flatKinds) {
          expect(chainKinds.has(kind)).toBe(true);
        }
      }
    }
  });
});
