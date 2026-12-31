/**
 * S4WN v2 — Goods Distribution & Priority Controller (Pure Simulation)
 *
 * Classic Settlers IV goods distribution priorities (1..5) per consumer building
 * type so players can direct Coal, Iron, Grain, Wood, and Planks to their
 * highest-priority workshops.
 */

import { BuildingType, ResourceType } from '../economy/types';
import type { PlayableNation } from '../app/AssetManifest';
import { getLivestockRanchForNation } from '../economy/buildCategories';
import { getMedicineResourceForNation } from './TowerMedicine';

export interface DistributionRule {
  resource: ResourceType;
  building: BuildingType;
  label: string;
  priority: number; // 1 (low) to 5 (high)
}

export interface GoodsDistributionPair {
  resource: ResourceType;
  building: BuildingType;
}

export interface GoodsDistributionGroup {
  resource: ResourceType;
  items: Array<{ building: BuildingType; favorite?: boolean }>;
}

/** Return grouped competing goods priority rules shown in the Goods drawer for a faction. */
export function getGoodsDistributionGroups(nation?: PlayableNation): GoodsDistributionGroup[] {
  const ranchKind = getLivestockRanchForNation(nation).kind;
  const drinkRes = getMedicineResourceForNation(nation);
  const waterItems: GoodsDistributionGroup['items'] = [
    { building: BuildingType.Bakery },
    { building: ranchKind },
  ];
  if (nation === 'incas') {
    waterItems.push({ building: BuildingType.Distillery });
  }
  const drinkItems: GoodsDistributionGroup['items'] = [
    { building: BuildingType.GuardTower },
    { building: BuildingType.Fortress },
  ];
  if (nation === 'romans') {
    drinkItems.push({ building: BuildingType.SmallTemple });
  }

  const groups: GoodsDistributionGroup[] = [
    {
      resource: ResourceType.Coal,
      items: [
        { building: BuildingType.IronSmelter },
        { building: BuildingType.GoldSmelter },
        { building: BuildingType.Weaponsmith },
        { building: BuildingType.Toolsmith },
      ],
    },
    {
      resource: ResourceType.IronIngots,
      items: [
        { building: BuildingType.Weaponsmith },
        { building: BuildingType.Toolsmith },
      ],
    },
    {
      resource: ResourceType.Grain,
      items: [
        { building: BuildingType.Mill },
        { building: ranchKind },
      ],
    },
    {
      resource: ResourceType.Water,
      items: waterItems,
    },
    {
      resource: ResourceType.Bread,
      items: [
        { building: BuildingType.CoalMine, favorite: true },
        { building: BuildingType.IronOreMine },
        { building: BuildingType.GoldMine },
      ],
    },
    {
      resource: ResourceType.Meat,
      items: [
        { building: BuildingType.IronOreMine, favorite: true },
        { building: BuildingType.CoalMine },
        { building: BuildingType.GoldMine },
      ],
    },
    {
      resource: ResourceType.Fish,
      items: [
        { building: BuildingType.GoldMine, favorite: true },
        { building: BuildingType.CoalMine },
        { building: BuildingType.IronOreMine },
      ],
    },
  ];
  if (nation === 'romans') {
    groups.push({
      resource: ResourceType.Livestock,
      items: [
        { building: BuildingType.Butcher },
        { building: BuildingType.SmallTemple },
      ],
    });
  }
  groups.push({
    resource: drinkRes,
    items: drinkItems,
  });
  return groups;
}

/** Return the active goods priority pairs shown in the Goods drawer for a faction. */
export function getGoodsDistributionPairs(nation?: PlayableNation): GoodsDistributionPair[] {
  const out: GoodsDistributionPair[] = [];
  for (const group of getGoodsDistributionGroups(nation)) {
    for (const item of group.items) {
      out.push({ resource: group.resource, building: item.building });
    }
  }
  return out;
}

/** Return the target stockpile cap resources relevant for a faction in the Goods drawer. */
export function getTargetResourcesForNation(nation?: PlayableNation): ResourceType[] {
  const resources: ResourceType[] = [
    ResourceType.Planks,
    ResourceType.Bread,
    ResourceType.Meat,
    ResourceType.IronIngots,
    ResourceType.Tools,
    ResourceType.Weapons,
    ResourceType.Gold,
    getMedicineResourceForNation(nation),
  ];
  if (nation === 'romans') {
    resources.push(ResourceType.Offering);
  }
  return resources;
}

const DEFAULT_RULES: DistributionRule[] = [
  { resource: ResourceType.Wood, building: BuildingType.Sawmill, label: 'Wood → Sawmill', priority: 4 },
  { resource: ResourceType.Coal, building: BuildingType.IronSmelter, label: 'Coal → Iron Smelter', priority: 4 },
  { resource: ResourceType.Coal, building: BuildingType.GoldSmelter, label: 'Coal → Gold Smelter', priority: 3 },
  { resource: ResourceType.Coal, building: BuildingType.Weaponsmith, label: 'Coal → Weaponsmith', priority: 4 },
  { resource: ResourceType.Coal, building: BuildingType.Toolsmith, label: 'Coal → Toolsmith', priority: 4 },
  { resource: ResourceType.IronIngots, building: BuildingType.Weaponsmith, label: 'Iron → Weaponsmith', priority: 4 },
  { resource: ResourceType.IronIngots, building: BuildingType.Toolsmith, label: 'Iron → Toolsmith', priority: 4 },
  { resource: ResourceType.Grain, building: BuildingType.Mill, label: 'Grain → Mill', priority: 4 },
  { resource: ResourceType.Grain, building: BuildingType.SheepRanch, label: 'Grain → Sheep Ranch', priority: 3 },
  { resource: ResourceType.Grain, building: BuildingType.PigRanch, label: 'Grain → Pig Ranch', priority: 3 },
  { resource: ResourceType.Grain, building: BuildingType.GoatRanch, label: 'Grain → Goat Ranch', priority: 3 },
  { resource: ResourceType.Grain, building: BuildingType.GooseRanch, label: 'Grain → Goose Ranch', priority: 3 },
  { resource: ResourceType.Water, building: BuildingType.Bakery, label: 'Water → Bakery', priority: 3 },
  { resource: ResourceType.Water, building: BuildingType.SheepRanch, label: 'Water → Sheep Ranch', priority: 3 },
  { resource: ResourceType.Water, building: BuildingType.PigRanch, label: 'Water → Pig Ranch', priority: 3 },
  { resource: ResourceType.Water, building: BuildingType.GoatRanch, label: 'Water → Goat Ranch', priority: 3 },
  { resource: ResourceType.Water, building: BuildingType.GooseRanch, label: 'Water → Goose Ranch', priority: 3 },
  { resource: ResourceType.Water, building: BuildingType.Distillery, label: 'Water → Distillery', priority: 3 },
  { resource: ResourceType.Bread, building: BuildingType.CoalMine, label: 'Bread → Coal Mine', priority: 4 },
  { resource: ResourceType.Bread, building: BuildingType.IronOreMine, label: 'Bread → Iron Mine', priority: 3 },
  { resource: ResourceType.Bread, building: BuildingType.GoldMine, label: 'Bread → Gold Mine', priority: 3 },
  { resource: ResourceType.Meat, building: BuildingType.IronOreMine, label: 'Meat → Iron Mine', priority: 4 },
  { resource: ResourceType.Meat, building: BuildingType.CoalMine, label: 'Meat → Coal Mine', priority: 3 },
  { resource: ResourceType.Meat, building: BuildingType.GoldMine, label: 'Meat → Gold Mine', priority: 3 },
  { resource: ResourceType.Fish, building: BuildingType.GoldMine, label: 'Fish → Gold Mine', priority: 4 },
  { resource: ResourceType.Fish, building: BuildingType.CoalMine, label: 'Fish → Coal Mine', priority: 3 },
  { resource: ResourceType.Fish, building: BuildingType.IronOreMine, label: 'Fish → Iron Mine', priority: 3 },
  { resource: ResourceType.Flour, building: BuildingType.Bakery, label: 'Flour → Bakery', priority: 4 },
  { resource: ResourceType.Grapes, building: BuildingType.Winery, label: 'Grapes → Winery', priority: 3 },
  { resource: ResourceType.Livestock, building: BuildingType.Butcher, label: 'Livestock → Butcher', priority: 4 },
  { resource: ResourceType.Livestock, building: BuildingType.SmallTemple, label: 'Livestock → Small Temple', priority: 3 },
  { resource: ResourceType.Gold, building: BuildingType.SmallTemple, label: 'Gold → Small Temple', priority: 3 },
  { resource: ResourceType.Wine, building: BuildingType.GuardTower, label: 'Wine → Guard Tower', priority: 5 },
  { resource: ResourceType.Wine, building: BuildingType.Fortress, label: 'Wine → Fortress', priority: 5 },
  { resource: ResourceType.Wine, building: BuildingType.SmallTemple, label: 'Wine → Small Temple', priority: 3 },
  { resource: ResourceType.Mead, building: BuildingType.GuardTower, label: 'Mead → Guard Tower', priority: 5 },
  { resource: ResourceType.Mead, building: BuildingType.Fortress, label: 'Mead → Fortress', priority: 5 },
  { resource: ResourceType.Tequila, building: BuildingType.GuardTower, label: 'Tequila → Guard Tower', priority: 5 },
  { resource: ResourceType.Tequila, building: BuildingType.Fortress, label: 'Tequila → Fortress', priority: 5 },
  { resource: ResourceType.Offering, building: BuildingType.LargeTemple, label: 'Offering → Large Temple', priority: 4 },
];

export interface TargetQuantityRule {
  resource: ResourceType;
  /** Target stockpile cap (0 = unlimited). Producers auto-pause once stock >= target. */
  target: number;
}

const DEFAULT_TARGET_RESOURCES: ResourceType[] = [
  ResourceType.Planks,
  ResourceType.Bread,
  ResourceType.Meat,
  ResourceType.IronIngots,
  ResourceType.Tools,
  ResourceType.Weapons,
  ResourceType.Gold,
  ResourceType.Mead,
  ResourceType.Grapes,
  ResourceType.Wine,
  ResourceType.Tequila,
  ResourceType.Offering,
];

export interface SerializedDistributionState {
  rules: Array<{ resource: ResourceType; building: BuildingType; priority: number }>;
  targetQuantities: Array<{ resource: ResourceType; target: number }>;
}

export class EconomyDistribution {
  private rules: DistributionRule[];
  private targetQuantities = new Map<ResourceType, number>();

  constructor() {
    this.rules = DEFAULT_RULES.map((r) => ({ ...r }));
    for (const res of DEFAULT_TARGET_RESOURCES) {
      this.targetQuantities.set(res, 0); // 0 = unlimited by default for all resources
    }
  }

  serialize(): SerializedDistributionState {
    return {
      rules: this.rules.map((r) => ({
        resource: r.resource,
        building: r.building,
        priority: r.priority,
      })),
      targetQuantities: this.getTargetQuantities(),
    };
  }

  deserialize(data?: Partial<SerializedDistributionState> | null): void {
    this.rules = DEFAULT_RULES.map((r) => ({ ...r }));
    this.targetQuantities.clear();
    for (const res of DEFAULT_TARGET_RESOURCES) {
      this.targetQuantities.set(res, 0);
    }
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.rules)) {
      for (const r of data.rules) {
        if (
          r &&
          typeof r.resource === 'number' &&
          typeof r.building === 'number' &&
          typeof r.priority === 'number' &&
          Number.isFinite(r.priority)
        ) {
          this.setPriority(r.resource as ResourceType, r.building as BuildingType, r.priority);
        }
      }
    }
    if (Array.isArray(data.targetQuantities)) {
      for (const t of data.targetQuantities) {
        if (
          t &&
          typeof t.resource === 'number' &&
          typeof t.target === 'number' &&
          Number.isFinite(t.target)
        ) {
          this.setTargetQuantity(t.resource as ResourceType, t.target);
        }
      }
    }
  }

  getRules(): DistributionRule[] {
    return this.rules.map((r) => ({ ...r }));
  }

  setPriority(resource: ResourceType, building: BuildingType, priority: number): void {
    const clamped = Math.max(1, Math.min(5, Math.round(priority)));
    const rule = this.rules.find((r) => r.resource === resource && r.building === building);
    if (rule) {
      rule.priority = clamped;
    } else {
      this.rules.push({
        resource,
        building,
        label: `Res ${resource} → Bldg ${building}`,
        priority: clamped,
      });
    }
  }

  getPriority(resource: ResourceType, building: BuildingType): number {
    const rule = this.rules.find((r) => r.resource === resource && r.building === building);
    return rule ? rule.priority : 3;
  }

  getDefaultPriority(resource: ResourceType, building: BuildingType): number {
    const rule = DEFAULT_RULES.find((r) => r.resource === resource && r.building === building);
    return rule ? rule.priority : 3;
  }

  resetPriorities(): void {
    this.rules = DEFAULT_RULES.map((r) => ({ ...r }));
  }

  resetTargetQuantities(): void {
    this.targetQuantities.clear();
    for (const res of DEFAULT_TARGET_RESOURCES) {
      this.targetQuantities.set(res, 0);
    }
  }

  /** Set a target stock cap for a resource (0 = unlimited, clamped to 0..200). */
  setTargetQuantity(resource: ResourceType, target: number): void {
    const clamped = Math.max(0, Math.min(200, Math.round(target)));
    this.targetQuantities.set(resource, clamped);
  }

  /** Get configured target stock cap for a resource (0 = unlimited). */
  getTargetQuantity(resource: ResourceType): number {
    return this.targetQuantities.get(resource) ?? 0;
  }

  /** Return all tracked target quantity rules for UI display. */
  getTargetQuantities(): TargetQuantityRule[] {
    const out: TargetQuantityRule[] = [];
    for (const [resource, target] of this.targetQuantities.entries()) {
      out.push({ resource, target });
    }
    return out;
  }

  /** True when a non-zero target cap has been configured and currentStock >= target. */
  isTargetMet(resource: ResourceType, currentStock: number): boolean {
    const target = this.getTargetQuantity(resource);
    return target > 0 && currentStock >= target;
  }
}
