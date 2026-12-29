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

/** Return the active goods priority pairs shown in the Goods drawer for a faction. */
export function getGoodsDistributionPairs(nation?: PlayableNation): GoodsDistributionPair[] {
  const ranchKind = getLivestockRanchForNation(nation).kind;
  const pairs: GoodsDistributionPair[] = [
    { resource: ResourceType.Coal, building: BuildingType.IronSmelter },
    { resource: ResourceType.Coal, building: BuildingType.GoldSmelter },
    { resource: ResourceType.IronIngots, building: BuildingType.Toolsmith },
    { resource: ResourceType.IronIngots, building: BuildingType.Weaponsmith },
    { resource: ResourceType.Grain, building: BuildingType.Mill },
    { resource: ResourceType.Grain, building: ranchKind },
    { resource: ResourceType.Water, building: BuildingType.Bakery },
    { resource: ResourceType.Water, building: ranchKind },
  ];
  if (nation === 'incas') {
    pairs.push({ resource: ResourceType.Water, building: BuildingType.Distillery });
  }
  return pairs;
}

const DEFAULT_RULES: DistributionRule[] = [
  { resource: ResourceType.Wood, building: BuildingType.Sawmill, label: 'Wood → Sawmill', priority: 4 },
  { resource: ResourceType.Coal, building: BuildingType.IronSmelter, label: 'Coal → Iron Smelter', priority: 4 },
  { resource: ResourceType.Coal, building: BuildingType.GoldSmelter, label: 'Coal → Gold Smelter', priority: 3 },
  { resource: ResourceType.Coal, building: BuildingType.Weaponsmith, label: 'Coal → Weaponsmith', priority: 4 },
  { resource: ResourceType.Coal, building: BuildingType.Toolsmith, label: 'Coal → Toolsmith', priority: 3 },
  { resource: ResourceType.IronIngots, building: BuildingType.Weaponsmith, label: 'Iron → Weaponsmith', priority: 4 },
  { resource: ResourceType.IronIngots, building: BuildingType.Toolsmith, label: 'Iron → Toolsmith', priority: 3 },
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
  { resource: ResourceType.Flour, building: BuildingType.Bakery, label: 'Flour → Bakery', priority: 4 },
  { resource: ResourceType.Grapes, building: BuildingType.Winery, label: 'Grapes → Winery', priority: 3 },
  { resource: ResourceType.Livestock, building: BuildingType.Butcher, label: 'Livestock → Butcher', priority: 4 },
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
];

export class EconomyDistribution {
  private rules: DistributionRule[];
  private targetQuantities = new Map<ResourceType, number>();

  constructor() {
    this.rules = DEFAULT_RULES.map((r) => ({ ...r }));
    for (const res of DEFAULT_TARGET_RESOURCES) {
      this.targetQuantities.set(res, res === ResourceType.Tools ? 8 : 0); // Cap Tools at 8 by default; 0 = unlimited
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
