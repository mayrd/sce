/**
 * S4WN — Building Menu Categories (Pure Simulation Metadata, Pixi/DOM-Free)
 *
 * Splits production, processing, civilian town, military, and decoration buildings
 * into distinct tabs for mobile portrait & desktop usability.
 */

import { BuildingType, ResourceType } from './types';
import type { PlayableNation } from '../app/AssetManifest';

export type BuildSubTab = 'raw' | 'food' | 'smiths' | 'settlement' | 'military' | 'decor';

export interface BuildingMenuItem {
  kind: BuildingType;
  icon: string;
}

export type BuildChainLayout = 'chain' | 'group';

export interface BuildChainNode {
  kind: BuildingType;
  icon: string;
  produces?: ReadonlyArray<ResourceType>;
  requires?: ReadonlyArray<ResourceType>;
  isFinal?: boolean;
}

export interface BuildChainStage {
  nodes: ReadonlyArray<BuildChainNode>;
  joiner?: 'amp' | 'plus' | 'branch';
  flowsToNext?: ReadonlyArray<ResourceType>;
}

export interface BuildChainGroup {
  id: string;
  productResources?: ReadonlyArray<ResourceType>;
  fallbackIcon?: string;
  titleKey?: string;
  subtitleKey?: string;
  layout: BuildChainLayout;
  stages: ReadonlyArray<BuildChainStage>;
}

export const BUILD_SUBTAB_ORDER: ReadonlyArray<BuildSubTab> = [
  'raw',
  'food',
  'smiths',
  'settlement',
  'military',
  'decor',
];

/** Return the authentic Settlers IV livestock ranch building & icon for a faction. */
export function getLivestockRanchForNation(nation?: PlayableNation): BuildingMenuItem {
  switch (nation) {
    case 'vikings':
      return { kind: BuildingType.PigRanch, icon: '🐖' };
    case 'incas':
    case 'egyptians':
    case 'greeks':
      return { kind: BuildingType.GoatRanch, icon: '🐐' };
    case 'trojans':
      return { kind: BuildingType.GooseRanch, icon: '🪿' };
    case 'romans':
    case 'ottomans':
    case 'dark':
    default:
      return { kind: BuildingType.SheepRanch, icon: '🐑' };
  }
}

/** Return the faction-specific medicine production building(s) replacing Healer's Hut. */
export function getMedicineBuildingsForNation(nation?: PlayableNation): ReadonlyArray<BuildingMenuItem> {
  switch (nation) {
    case 'vikings':
      return [
        { kind: BuildingType.Apiary, icon: '🐝' },
        { kind: BuildingType.MeadMaker, icon: '🍯' },
      ];
    case 'incas':
      return [
        { kind: BuildingType.AgaveFarm, icon: '🌵' },
        { kind: BuildingType.Distillery, icon: '🥃' },
      ];
    case 'romans':
    case 'egyptians':
    case 'ottomans':
    case 'greeks':
    case 'trojans':
    case 'dark':
    default:
      return [
        { kind: BuildingType.Vineyard, icon: '🍇' },
        { kind: BuildingType.Winery, icon: '🍷' },
      ];
  }
}

export const BUILD_MENU_ITEMS: Record<Exclude<BuildSubTab, 'decor'>, ReadonlyArray<BuildingMenuItem>> = {
  raw: [
    { kind: BuildingType.Woodcutter, icon: '🪓' },
    { kind: BuildingType.Forester, icon: '🌲' },
    { kind: BuildingType.Sawmill, icon: '🪚' },
    { kind: BuildingType.Stonecutter, icon: '⛏️' },
    { kind: BuildingType.CoalMine, icon: '⚫' },
    { kind: BuildingType.IronOreMine, icon: '🪨' },
    { kind: BuildingType.GoldMine, icon: '✨' },
  ],
  food: [
    { kind: BuildingType.Fisherman, icon: '🐟' },
    { kind: BuildingType.Waterworks, icon: '💧' },
    { kind: BuildingType.Farm, icon: '🌾' },
    { kind: BuildingType.Mill, icon: '🌬️' },
    { kind: BuildingType.Bakery, icon: '🍞' },
    { kind: BuildingType.SheepRanch, icon: '🐑' },
    { kind: BuildingType.Butcher, icon: '🥩' },
  ],
  smiths: [
    { kind: BuildingType.IronSmelter, icon: '🔥' },
    { kind: BuildingType.GoldSmelter, icon: '🪙' },
    { kind: BuildingType.Toolsmith, icon: '🔨' },
    { kind: BuildingType.Weaponsmith, icon: '⚔️' },
  ],
  settlement: [
    { kind: BuildingType.SmallResidence, icon: '🏠' },
    { kind: BuildingType.MediumResidence, icon: '🏘️' },
    { kind: BuildingType.StorageYard, icon: '📦' },
  ],
  military: [
    { kind: BuildingType.GuardTower, icon: '🗼' },
    { kind: BuildingType.Fortress, icon: '🏰' },
    { kind: BuildingType.Barracks, icon: '🛡️' },
  ],
};

/** Resolve build menu items for a subtab with faction-specific livestock ranch & medicine buildings. */
export function getBuildMenuItems(
  tab: Exclude<BuildSubTab, 'decor'>,
  nation?: PlayableNation,
): ReadonlyArray<BuildingMenuItem> {
  const items = BUILD_MENU_ITEMS[tab];
  if (tab === 'military') {
    return [...items, ...getMedicineBuildingsForNation(nation)];
  }
  if (tab !== 'food' || !nation) return items;
  const ranch = getLivestockRanchForNation(nation);
  return items.map((item) => (item.kind === BuildingType.SheepRanch ? ranch : item));
}

function getMedicineChainForNation(nation?: PlayableNation): BuildChainGroup {
  switch (nation) {
    case 'vikings':
      return {
        id: 'medicine',
        productResources: [ResourceType.Mead],
        subtitleKey: 'm.build.chain.medicineHint',
        layout: 'chain',
        stages: [
          {
            nodes: [{ kind: BuildingType.Apiary, icon: '🐝', produces: [ResourceType.Honey] }],
            flowsToNext: [ResourceType.Honey],
          },
          {
            nodes: [{ kind: BuildingType.MeadMaker, icon: '🍯', produces: [ResourceType.Mead], isFinal: true }],
          },
        ],
      };
    case 'incas':
      return {
        id: 'medicine',
        productResources: [ResourceType.Tequila],
        subtitleKey: 'm.build.chain.medicineHint',
        layout: 'chain',
        stages: [
          {
            joiner: 'plus',
            nodes: [
              { kind: BuildingType.AgaveFarm, icon: '🌵', produces: [ResourceType.Agave] },
              { kind: BuildingType.Waterworks, icon: '💧', produces: [ResourceType.Water] },
            ],
            flowsToNext: [ResourceType.Agave, ResourceType.Water],
          },
          {
            nodes: [{ kind: BuildingType.Distillery, icon: '🥃', produces: [ResourceType.Tequila], isFinal: true }],
          },
        ],
      };
    case 'romans':
    case 'egyptians':
    case 'ottomans':
    case 'greeks':
    case 'trojans':
    case 'dark':
    default:
      return {
        id: 'medicine',
        productResources: [ResourceType.Wine],
        subtitleKey: 'm.build.chain.medicineHint',
        layout: 'chain',
        stages: [
          {
            nodes: [{ kind: BuildingType.Vineyard, icon: '🍇', produces: [ResourceType.Grapes] }],
            flowsToNext: [ResourceType.Grapes],
          },
          {
            nodes: [{ kind: BuildingType.Winery, icon: '🍷', produces: [ResourceType.Wine], isFinal: true }],
          },
        ],
      };
  }
}

/**
 * Return Anno-style visual production chains and functional groups for a build subtab,
 * resolved with the active faction's livestock ranch and medicine chain.
 */
export function getBuildChainGroups(
  tab: Exclude<BuildSubTab, 'decor'>,
  nation?: PlayableNation,
): ReadonlyArray<BuildChainGroup> {
  switch (tab) {
    case 'raw':
      return [
        {
          id: 'planks',
          productResources: [ResourceType.Planks],
          layout: 'chain',
          stages: [
            {
              joiner: 'amp',
              nodes: [
                { kind: BuildingType.Woodcutter, icon: '🪓', produces: [ResourceType.Wood] },
                { kind: BuildingType.Forester, icon: '🌲' },
              ],
              flowsToNext: [ResourceType.Wood],
            },
            {
              nodes: [{ kind: BuildingType.Sawmill, icon: '🪚', produces: [ResourceType.Planks], isFinal: true }],
            },
          ],
        },
        {
          id: 'stone',
          productResources: [ResourceType.Stone],
          layout: 'chain',
          stages: [
            {
              nodes: [{ kind: BuildingType.Stonecutter, icon: '⛏️', produces: [ResourceType.Stone], isFinal: true }],
            },
          ],
        },
        {
          id: 'mining',
          fallbackIcon: '⛏️',
          titleKey: 'm.build.chain.mining',
          productResources: [ResourceType.Coal, ResourceType.IronOre, ResourceType.GoldOre],
          layout: 'group',
          stages: [
            {
              nodes: [
                {
                  kind: BuildingType.CoalMine,
                  icon: '⚫',
                  produces: [ResourceType.Coal],
                  requires: [ResourceType.Bread],
                },
                {
                  kind: BuildingType.IronOreMine,
                  icon: '🪨',
                  produces: [ResourceType.IronOre],
                  requires: [ResourceType.Meat],
                },
                {
                  kind: BuildingType.GoldMine,
                  icon: '✨',
                  produces: [ResourceType.GoldOre],
                  requires: [ResourceType.Fish],
                },
              ],
            },
          ],
        },
      ];
    case 'food': {
      const ranch = getLivestockRanchForNation(nation);
      return [
        {
          id: 'fish',
          productResources: [ResourceType.Fish],
          layout: 'chain',
          stages: [
            {
              nodes: [{ kind: BuildingType.Fisherman, icon: '🐟', produces: [ResourceType.Fish], isFinal: true }],
            },
          ],
        },
        {
          id: 'bread',
          productResources: [ResourceType.Bread],
          layout: 'chain',
          stages: [
            {
              nodes: [{ kind: BuildingType.Farm, icon: '🌾', produces: [ResourceType.Grain] }],
              flowsToNext: [ResourceType.Grain],
            },
            {
              joiner: 'plus',
              nodes: [
                { kind: BuildingType.Mill, icon: '🌬️', produces: [ResourceType.Flour] },
                { kind: BuildingType.Waterworks, icon: '💧', produces: [ResourceType.Water] },
              ],
              flowsToNext: [ResourceType.Flour, ResourceType.Water],
            },
            {
              nodes: [{ kind: BuildingType.Bakery, icon: '🍞', produces: [ResourceType.Bread], isFinal: true }],
            },
          ],
        },
        {
          id: 'meat',
          productResources: [ResourceType.Meat],
          layout: 'chain',
          stages: [
            {
              joiner: 'plus',
              nodes: [
                { kind: BuildingType.Farm, icon: '🌾', produces: [ResourceType.Grain] },
                { kind: BuildingType.Waterworks, icon: '💧', produces: [ResourceType.Water] },
              ],
              flowsToNext: [ResourceType.Grain, ResourceType.Water],
            },
            {
              nodes: [{ kind: ranch.kind, icon: ranch.icon, produces: [ResourceType.Livestock] }],
              flowsToNext: [ResourceType.Livestock],
            },
            {
              nodes: [{ kind: BuildingType.Butcher, icon: '🥩', produces: [ResourceType.Meat], isFinal: true }],
            },
          ],
        },
      ];
    }
    case 'smiths':
      return [
        {
          id: 'iron_goods',
          titleKey: 'm.build.chain.toolsWeapons',
          productResources: [ResourceType.Tools, ResourceType.Weapons],
          layout: 'chain',
          stages: [
            {
              joiner: 'plus',
              nodes: [
                { kind: BuildingType.IronOreMine, icon: '🪨', produces: [ResourceType.IronOre] },
                { kind: BuildingType.CoalMine, icon: '⚫', produces: [ResourceType.Coal] },
              ],
              flowsToNext: [ResourceType.IronOre, ResourceType.Coal],
            },
            {
              nodes: [{ kind: BuildingType.IronSmelter, icon: '🔥', produces: [ResourceType.IronIngots] }],
              flowsToNext: [ResourceType.IronIngots, ResourceType.Coal],
            },
            {
              joiner: 'branch',
              nodes: [
                { kind: BuildingType.Toolsmith, icon: '🔨', produces: [ResourceType.Tools], isFinal: true },
                { kind: BuildingType.Weaponsmith, icon: '⚔️', produces: [ResourceType.Weapons], isFinal: true },
              ],
            },
          ],
        },
        {
          id: 'gold',
          productResources: [ResourceType.Gold],
          layout: 'chain',
          stages: [
            {
              joiner: 'plus',
              nodes: [
                { kind: BuildingType.GoldMine, icon: '✨', produces: [ResourceType.GoldOre] },
                { kind: BuildingType.CoalMine, icon: '⚫', produces: [ResourceType.Coal] },
              ],
              flowsToNext: [ResourceType.GoldOre, ResourceType.Coal],
            },
            {
              nodes: [{ kind: BuildingType.GoldSmelter, icon: '🪙', produces: [ResourceType.Gold], isFinal: true }],
            },
          ],
        },
      ];
    case 'settlement':
      return [
        {
          id: 'housing',
          fallbackIcon: '🏠',
          titleKey: 'm.build.chain.housing',
          layout: 'group',
          stages: [
            {
              nodes: [
                { kind: BuildingType.SmallResidence, icon: '🏠' },
                { kind: BuildingType.MediumResidence, icon: '🏘️' },
              ],
            },
          ],
        },
        {
          id: 'storage',
          fallbackIcon: '📦',
          titleKey: 'm.build.chain.storage',
          layout: 'group',
          stages: [
            {
              nodes: [{ kind: BuildingType.StorageYard, icon: '📦' }],
            },
          ],
        },
      ];
    case 'military':
      return [
        {
          id: 'defense',
          fallbackIcon: '🛡️',
          titleKey: 'm.build.chain.defense',
          layout: 'group',
          stages: [
            {
              nodes: [
                { kind: BuildingType.GuardTower, icon: '🗼' },
                { kind: BuildingType.Fortress, icon: '🏰' },
                { kind: BuildingType.Barracks, icon: '🛡️', requires: [ResourceType.Weapons] },
              ],
            },
          ],
        },
        getMedicineChainForNation(nation),
      ];
  }
}
