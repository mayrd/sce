/**
 * S4WN Babylon.js/TypeScript - Economy Module
 *
 * Complete economy simulation: resources, buildings, production chains.
 * Fully migrated from engine/src/economy.rs
 */

import { BuildingType, ResourceType, RESOURCE_COUNT, ALL_RESOURCES, STORAGE_RESOURCES, buildCost, buildingInputs, buildingOutputs, productionInterval, requiresSettler, buildTime, maxHp, maxSettlers, CostItem, garrisonCapacity, buildingCategory, BuildingCategory, ProdIO, isDecorationBuilding, decorationCourageForBuilding } from '../economy/types';
import { BlockedLandmark, hasBuildingCorridorClearance } from './BuildCapabilities';
import { Map as GameMap } from './Map';
import { LogisticsManager } from './Logistics';
import { BARRACKS_WEAPON_CAPACITY } from './BarracksRecruitment';
import type { PlayableNation } from '../app/AssetManifest';
import {
  COURAGE_PER_OFFERING,
  MAX_COURAGE_SCORE,
  clampCourageScore,
  getSmallTempleInputsForNation,
} from './TempleCourage';

export type DemolishErrorCode = 'not_found' | 'last_castle';

export interface BuildingData {
  index: number;
  kind: BuildingType;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  constructionProgress: number;
  isActive: boolean;
  productionProgress: number;
  productionCounter: number;
  inputBuffer: number[];
  outputBuffer: number[];
  assignedSettlers: number[];
  maxSettlers: number;
  destructionTimer: number | null;
  destructionProgress: number | null;
  ownerId: number;
  /** Garrisoned military unit IDs (optional for mock objects) */
  garrisonUnitIds?: number[];
  /** True while an assigned worker is inside the building (turns window lights ON). */
  workerInside?: boolean;
  /** Countdown ticks while the front door is swinging open for a worker entering/exiting. */
  doorOpenTimer?: number;
  /** Continuous door opening fraction [0..1] while a worker enters/exits (0 = closed, 1 = open). */
  doorOpenProgress?: number;
  /** True strictly while the assigned worker is actively performing workshop/field work. */
  activelyProducing?: boolean;
  /** True when WorkerActivity drives this building's physical production cycle (prevents passive double-production). */
  workerDriven?: boolean;
  /** Optional player-relocated work-area center for Woodcutter/Forester/Stonecutter/Farm/Fisherman. */
  workCenterX?: number;
  workCenterY?: number;
  /** True when production is auto-paused because all outputs met their EconomyDistribution target cap. */
  targetPaused?: boolean;
  /** Per-resource storage filter for StorageYard/Storehouse (undefined or true = allowed, false = blocked). */
  storageAllowed?: Partial<Record<ResourceType, boolean>>;
  /** Desired Swordsman garrison count for GuardTower/Fortress (auto-staffed from Castle). */
  desiredSwordsmen?: number;
  /** Desired Bowman garrison count for GuardTower/Fortress (auto-staffed from Castle). */
  desiredBowmen?: number;
  /**
   * True when construction materials were NOT deducted up front at placement (Settlers IV rules).
   * Materials are instead deducted from the owner's stockpile as carriers physically deliver them.
   */
  constructionDeferredPayment?: boolean;
  /** True when the player paused construction on this incomplete building site. */
  constructionPaused?: boolean;
  /** Current mine cart cycle stage for animated mine tracks. */
  mineCartPhase?: 'parked_empty' | 'pushing_in' | 'underground' | 'pushing_out' | 'parked_loaded';
  /** Normalized position of mine cart along rails: 0 = outer track stop, 1 = inside tunnel arch. */
  mineCartProgress?: number;
  /** Resource type currently heaped in the mine cart (null when empty). */
  mineCartOre?: ResourceType | null;
  /** Remaining settlers queued to emerge gradually from a completed Residence. */
  housingPendingSettlers?: number;
  /** Courtyard scatter cursor for emerging settlers from a housing building. */
  housingSpawnCursor?: number;
  /** Original faction architectural style preserved across captures (e.g. 'romans', 'vikings'). */
  visualNation?: string;
  /** True when an outdoor harvester (Woodcutter, Stonecutter, Fisherman, Farm, Forester) has no valid target in range. */
  noWorkSite?: boolean;
}

/** Resolve the architectural nation key for rendering/hit-testing a building (keeps original style after capture). */
export function getBuildingVisualNation(
  building: Pick<BuildingData, 'ownerId' | 'visualNation'>,
  seatNations?: Readonly<Record<number, string>>,
): string {
  return building.visualNation || seatNations?.[building.ownerId] || 'romans';
}

/** All food types accepted by mines (Settlers IV flexible mine food rule). */
export const MINE_FOODS: readonly ResourceType[] = [
  ResourceType.Bread,
  ResourceType.Fish,
  ResourceType.Meat,
] as const;

/** True if the building is a mineral mine that runs on food. */
export function isFoodMine(kind: BuildingType): boolean {
  return (
    kind === BuildingType.CoalMine ||
    kind === BuildingType.IronOreMine ||
    kind === BuildingType.GoldMine ||
    kind === BuildingType.SulfurMine ||
    kind === BuildingType.Mine
  );
}

/** Favorite food for each mine type (yields +1 bonus ore when fed). */
export function getMineFavoriteFood(kind: BuildingType): ResourceType {
  switch (kind) {
    case BuildingType.CoalMine:
      return ResourceType.Bread;
    case BuildingType.IronOreMine:
    case BuildingType.Mine:
      return ResourceType.Meat;
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return ResourceType.Fish;
    default:
      return ResourceType.Bread;
  }
}

/** Default starting Tools stock so players can staff all core bootstrap buildings before the Toolsmith produces. */
export const STARTING_TOOLS = 18;

export class Economy {
  resources: number[] = new Array(RESOURCE_COUNT).fill(0);
  buildings: BuildingData[] = [];
  nextBuildingIndex: number = 1;
  storageCapacity: number = Economy.BASE_STORAGE;
  constructionCompletions: number = 0;
  resourcePickups: number = 0;
  logistics: LogisticsManager;

  /** Global Combat Strength (Kampfkraft) modifier derived from gold bars + monuments */
  combatStrength: number = 0;

  /** Optional world landmark exclusion zone (e.g., Ancient Portal Gate) where buildings/decorations cannot be placed. */
  public blockedLandmark: BlockedLandmark | null = null;

  /** Optional connectivity check returning whether a building has a friendly land path to its owner's Castle. */
  public buildingConnectedResolver: ((building: BuildingData) => boolean) | null = null;

  /** Optional resolver returning the playable nation for a given player ID (used for faction-specific temple recipes). */
  public nationResolver?: (ownerId: number) => PlayableNation;

  private playerCourage: Map<number, number> = new Map();
  private offeringsConverted: Map<number, number> = new Map();

  /** Base per-resource storage capacity without any StorageYard buildings. */
  static readonly BASE_STORAGE = 100;
  /** Per-resource warehouse capacity of each Castle building. */
  static readonly CASTLE_STORAGE_CAPACITY = 100;
  /** Legacy constant retained for backwards compatibility (per-resource slots no longer block promo goods). */
  static readonly CASTLE_PROMO_RESERVE = 16;
  /** Per-resource storage capacity added by each completed StorageYard/Storehouse building. */
  static readonly STORAGE_PER_YARD = 20;
  /** Settlers IV rule: max output items piled in front of a production building before it pauses. */
  static readonly BUILDING_OUTPUT_LIMIT = 8;
  /** Settlers IV rule: max input items buffered per input slot of a production building. */
  static readonly BUILDING_INPUT_LIMIT = 8;
  /** Max Wood logs buffered in a completed Sawmill's input storage (alias of BUILDING_INPUT_LIMIT). */
  static readonly SAWMILL_WOOD_INPUT_CAP = Economy.BUILDING_INPUT_LIMIT;

  constructor(logistics?: LogisticsManager) {
    // Default starting resources (overridden by nation.json via applyStartingResources)
    this.resources[ResourceType.Planks] = 20;
    this.resources[ResourceType.Stone] = 10;
    this.resources[ResourceType.Tools] = STARTING_TOOLS;
    this.logistics = logistics || new LogisticsManager();
  }

  /** Active nation manifest for per-nation building overrides (null = use hardcoded defaults) */
  private nationManifest: any = null;

  /** Set the active nation manifest to enable per-nation building overrides */
  setNationManifest(manifest: any): void {
    this.nationManifest = manifest;
  }

  /** Apply starting resources from a nation manifest (e.g., assets/nations/romans/nation.json). */
  applyStartingResources(starting: Record<string, number>): void {
    // Map nation.json resource keys to internal ResourceType discriminants
    const mapping: Record<string, number> = {
      wood: ResourceType.Wood,
      stone: ResourceType.Stone,
      food: ResourceType.Grain,   // nation.json "food" maps to Grain internally
      gold: ResourceType.Gold,
      iron: ResourceType.IronOre,
      coal: ResourceType.Coal,
      sulfur: ResourceType.Sulfur,
    };
    for (const [key, amount] of Object.entries(starting)) {
      const disc = mapping[key];
      if (disc !== undefined) {
        this.resources[disc] = Math.max(0, Math.floor(amount));
      }
    }
    // Default Planks: if nation provides Wood, convert half to Planks (sawmill simulation)
    // Otherwise default to 20 Planks so the player can place basic buildings.
    const woodAmount = this.resources[ResourceType.Wood] || 0;
    if (woodAmount > 0) {
      this.resources[ResourceType.Planks] = Math.floor(woodAmount / 2) + 10;
    } else {
      this.resources[ResourceType.Planks] = 20;
    }
  }

  /**
   * Optional resolver mapping a loose crate's tile to the owning nation's territory id.
   * Wired by GameLoop so each player's stockpile dispatch only counts crates on its own land
   * (a rival's idle crates must never block your construction deliveries).
   */
  itemOwnerResolver: ((x: number, y: number) => number) | null = null;

  /**
   * Optional resolver returning the total amount of a resource currently carried by
   * logistics carriers (assignedBuilding === null) belonging to `ownerId`.
   * Prevents virtual Castle dispatch from over-spawning crates while carriers are en route.
   */
  carriedCountResolver: ((resource: ResourceType, ownerId: number) => number) | null = null;

  /**
   * Optional resolver returning the canonical front player-flag tile where wares are
   * spawned and collected for a building. Wired by GameLoop; falls back to `(b.x, b.y)`.
   */
  buildingFlagResolver: ((building: BuildingData) => { x: number; y: number }) | null = null;

  /** Return the physical drop/flag coordinates for a building's input and output wares. */
  getBuildingDropPoint(building: BuildingData): { x: number; y: number } {
    return this.buildingFlagResolver
      ? this.buildingFlagResolver(building)
      : { x: building.x, y: building.y };
  }

  // ── Resource Management ──────────────────────────────────────────

  private playerStockpiles: Map<number, number[]> = new Map();

  /** Return the mutable stockpile array for any player (ownerId 1 aliases `this.resources`). */
  getStockpile(ownerId = 1): number[] {
    if (ownerId === 1) return this.resources;
    let arr = this.playerStockpiles.get(ownerId);
    if (!arr) {
      arr = new Array(RESOURCE_COUNT).fill(0);
      arr[ResourceType.Planks] = 20;
      arr[ResourceType.Stone] = 16;
      arr[ResourceType.Tools] = STARTING_TOOLS;
      arr[ResourceType.Wood] = 20;
      arr[ResourceType.Bread] = 10;
      this.playerStockpiles.set(ownerId, arr);
    }
    return arr;
  }

  getResource(r: ResourceType, ownerId = 1): number {
    return this.getStockpile(ownerId)[r as number] || 0;
  }

  getResourceByDiscriminant(d: number, ownerId = 1): number {
    return this.getStockpile(ownerId)[d] || 0;
  }

  getResourceCounts(ownerId = 1): number[] {
    return [...this.getStockpile(ownerId)];
  }

  /** Total Courage (Mut) granted by completed decoration monuments (and legacy placed decorations). */
  getDecorationCourage(ownerId = 1): number {
    let total = ownerId === 1 ? this.decorationCourageBonus : 0;
    for (const b of this.buildings) {
      if (
        b.ownerId === ownerId &&
        b.hp > 0 &&
        b.constructionProgress >= 1.0 &&
        isDecorationBuilding(b.kind)
      ) {
        total += decorationCourageForBuilding(b.kind);
      }
    }
    return total;
  }

  /** Current Courage (Mut) score for a player [0..MAX_COURAGE_SCORE], combining Offerings & Monuments. */
  getCourage(ownerId = 1): number {
    return clampCourageScore((this.playerCourage.get(ownerId) ?? 0) + this.getDecorationCourage(ownerId));
  }

  /** Add Courage (Mut) points to a player's ritual score, returning combined score clamped to [0..MAX_COURAGE_SCORE]. */
  addCourage(amount: number, ownerId = 1): number {
    const base = this.playerCourage.get(ownerId) ?? 0;
    this.playerCourage.set(ownerId, clampCourageScore(base + amount));
    return this.getCourage(ownerId);
  }

  /** Convert completed LargeTemple Offering rituals into Courage (Mut) points. */
  grantCourageFromOffering(ownerId = 1, count = 1): number {
    const n = Math.max(0, Math.floor(count));
    if (n <= 0) return this.getCourage(ownerId);
    this.offeringsConverted.set(ownerId, (this.offeringsConverted.get(ownerId) ?? 0) + n);
    return this.addCourage(n * COURAGE_PER_OFFERING, ownerId);
  }

  /** Total number of Offerings converted into Courage by a player's Large Temples. */
  getOfferingsConverted(ownerId = 1): number {
    return this.offeringsConverted.get(ownerId) ?? 0;
  }

  /** Resolve building inputs for a specific owner, substituting faction-specific drink/livestock for SmallTemple. */
  getBuildingInputsForOwner(kind: BuildingType, ownerId = 1): ProdIO[] {
    if (kind === BuildingType.SmallTemple) {
      const nation = this.nationResolver ? this.nationResolver(ownerId) : 'romans';
      return getSmallTempleInputsForNation(nation);
    }
    return this.getBuildingInputs(kind);
  }

  addResource(r: ResourceType, amount: number, ownerId = 1): number {
    const disc = r as number;
    const stock = this.getStockpile(ownerId);
    const current = stock[disc] || 0;
    const maxStorage = this.storageCapacity;
    const added = Math.min(amount, maxStorage - current);
    stock[disc] = current + added;
    if (added > 0) this.resourcePickups++;
    return added;
  }

  removeResource(
    r: ResourceType,
    amount: number,
    ownerId = 1,
    syncWarehouse = true,
    preferredBuildingIndex?: number,
  ): boolean {
    const disc = r as number;
    const stock = this.getStockpile(ownerId);
    const current = stock[disc] || 0;
    if (current >= amount) {
      stock[disc] = current - amount;
      if (syncWarehouse) {
        this.withdrawFromWarehouses(r, amount, ownerId, preferredBuildingIndex);
      }
      return true;
    }
    return false;
  }

  /**
   * Copy an owner's current starting stockpile 1:1 into their Castle's physical warehouse
   * inventory (`inputBuffer`). Idempotent: resets the Castle's stored goods before seeding.
   */
  seedCastleStartingStock(castle: BuildingData, ownerId = castle.ownerId): number {
    if (castle.kind !== BuildingType.Castle) return 0;
    for (const r of ALL_RESOURCES) {
      castle.inputBuffer[r as number] = 0;
    }
    const stock = this.getStockpile(ownerId);
    let total = 0;
    for (const r of ALL_RESOURCES) {
      const amt = Math.max(0, Math.floor(stock[r as number] ?? 0));
      if (amt > 0) {
        total += this.depositBuildingInput(castle, r, amt);
      }
    }
    return total;
  }

  /**
   * Deduct up to `amount` units of `r` from the owner's completed warehouses
   * (`preferredBuildingIndex` first, then Castles, then StorageYards/Storehouses).
   */
  withdrawFromWarehouses(
    r: ResourceType,
    amount: number,
    ownerId = 1,
    preferredBuildingIndex?: number,
  ): number {
    let remaining = Math.max(0, Math.floor(amount));
    if (remaining <= 0) return 0;
    const disc = r as number;
    const hubs = this.buildings
      .filter(
        (b) =>
          b.ownerId === ownerId &&
          b.hp > 0 &&
          b.constructionProgress >= 1.0 &&
          this.isStorageBuilding(b.kind) &&
          (b.inputBuffer[disc] ?? 0) > 0,
      )
      .sort((a, b) => {
        const aPref = a.index === preferredBuildingIndex ? 0 : 1;
        const bPref = b.index === preferredBuildingIndex ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
        const aCastle = a.kind === BuildingType.Castle ? 0 : 1;
        const bCastle = b.kind === BuildingType.Castle ? 0 : 1;
        if (aCastle !== bCastle) return aCastle - bCastle;
        return a.index - b.index;
      });
    let withdrawn = 0;
    for (const hub of hubs) {
      if (remaining <= 0) break;
      const avail = Math.max(0, hub.inputBuffer[disc] ?? 0);
      const take = Math.min(avail, remaining);
      if (take > 0) {
        hub.inputBuffer[disc] = Math.max(0, avail - take);
        remaining -= take;
        withdrawn += take;
      }
    }
    return withdrawn;
  }

  /**
   * Deposit up to `amount` units of `r` into the owner's completed warehouses
   * (`preferredBuildingIndex` first, then Castles, then StorageYards/Storehouses).
   */
  depositIntoWarehouses(
    r: ResourceType,
    amount: number,
    ownerId = 1,
    preferredBuildingIndex?: number,
  ): number {
    let remaining = Math.max(0, Math.floor(amount));
    if (remaining <= 0) return 0;
    const hubs = this.buildings
      .filter(
        (b) =>
          b.ownerId === ownerId &&
          b.hp > 0 &&
          b.constructionProgress >= 1.0 &&
          this.isStorageBuilding(b.kind),
      )
      .sort((a, b) => {
        const aPref = a.index === preferredBuildingIndex ? 0 : 1;
        const bPref = b.index === preferredBuildingIndex ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
        const aCastle = a.kind === BuildingType.Castle ? 0 : 1;
        const bCastle = b.kind === BuildingType.Castle ? 0 : 1;
        if (aCastle !== bCastle) return aCastle - bCastle;
        return a.index - b.index;
      });
    let deposited = 0;
    for (const hub of hubs) {
      if (remaining <= 0) break;
      const accepted = this.depositBuildingInput(hub, r, remaining);
      if (accepted > 0) {
        remaining -= accepted;
        deposited += accepted;
      }
    }
    return deposited;
  }

  canAfford(cost: CostItem[], ownerId = 1): boolean {
    return cost.every((c) => this.getResource(c.resource, ownerId) >= c.amount);
  }

  spendResources(cost: CostItem[], ownerId = 1): boolean {
    if (!this.canAfford(cost, ownerId)) return false;
    for (const c of cost) {
      this.removeResource(c.resource, c.amount, ownerId);
    }
    return true;
  }

  /** True when `building` has a friendly land connection to its owner's Castle (defaults to true when unwired). */
  public isBuildingConnectedToCastle(building: BuildingData): boolean {
    return this.buildingConnectedResolver ? this.buildingConnectedResolver(building) : true;
  }

  /** Decrement an owner's stockpile count clamped at zero (safe for all owners, not just P1). */
  public consumeStockpile(r: ResourceType, amount: number, ownerId = 1): void {
    const disc = r as number;
    const stock = this.getStockpile(ownerId);
    stock[disc] = Math.max(0, (stock[disc] || 0) - amount);
  }

  /** Transfer `amount` of `r` from `fromOwnerId` stockpile (clamped >= 0) into `toOwnerId` stockpile. */
  public transferResource(r: ResourceType, amount: number, fromOwnerId: number, toOwnerId: number): number {
    if (amount <= 0 || fromOwnerId === toOwnerId) return 0;
    this.consumeStockpile(r, amount, fromOwnerId);
    return this.addResource(r, amount, toOwnerId);
  }

  // ── Building Management ──────────────────────────────────────────

  /** Get building cost from nation.json overrides or fallback to hardcoded defaults */
  public getBuildingCost(kind: BuildingType): CostItem[] {
    // Try nation.json override first
    if (this.nationManifest?.buildings?.overrides) {
      const buildingName = this.buildingTypeToName(kind);
      const override = this.nationManifest.buildings.overrides[buildingName];
      if (override?.cost && Array.isArray(override.cost)) {
        return override.cost.map((c: any) => ({
          resource: c.resource as ResourceType,
          amount: c.amount,
        }));
      }
    }
    // Fallback to hardcoded defaults
    return buildCost(kind);
  }

  /** Convert BuildingType enum to building name string (matching nation.json keys) */
  private buildingTypeToName(kind: BuildingType): string {
    // Map BuildingType discriminants to nation.json building keys
    const typeMap: Record<number, string> = {
      0: 'castle', 1: 'sawmill', 2: 'stonecutter', 3: 'mine', 4: 'toolsmith',
      5: 'weaponsmith', 7: 'bakery', 8: 'butcher', 9: 'mill', 10: 'farm',
      11: 'fisherman', 12: 'woodcutter', 13: 'storehouse', 14: 'waterworks',
      15: 'smelter', 16: 'barracks', 18: 'guard_tower', 19: 'fortress',
      20: 'siege_workshop', 21: 'shipyard', 22: 'road_layer', 27: 'apiary',
      28: 'mead_maker', 31: 'temple_of_bacchus', 32: 'colosseum',
      33: 'sanctuary_of_minerva', 34: 'sanctuary_of_vulcan', 35: 'mead_hall',
      36: 'sanctuary_of_odin', 37: 'sanctuary_of_thor', 38: 'sanctuary_of_freya',
      39: 'runestone', 40: 'temple_of_chac', 41: 'agave_farm', 42: 'distillery',
      43: 'sanctuary_of_kukulkan', 44: 'sanctuary_of_quetzalcoatl',
      45: 'sanctuary_of_huitzilopochtli', 46: 'observatory', 47: 'oracle_of_apollo',
      50: 'sanctuary_of_artemis', 51: 'sanctuary_of_poseidon', 52: 'sanctuary_of_apollo',
      53: 'amphitheater', 54: 'dark_temple', 55: 'dark_garden', 56: 'mushroom_farm',
      57: 'sanctuary_of_morbus', 58: 'sanctuary_of_pestilence', 59: 'dark_fortress',
      60: 'demon_gate', 61: 'gold_mine', 62: 'coal_mine', 63: 'iron_ore_mine',
      64: 'sulfur_mine', 65: 'gold_smelter', 66: 'iron_smelter', 67: 'slaughterhouse',
      68: 'oil_press', 69: 'powder_mill', 70: 'weapon_foundry', 71: 'forester',
      72: 'healer', 73: 'goat_ranch', 74: 'pig_ranch', 75: 'goose_ranch',
      76: 'donkey_ranch', 77: 'trojan_farm', 78: 'marketplace', 79: 'landing_dock',
      80: 'vineyard', 81: 'storage_yard', 82: 'small_residence', 83: 'medium_residence',
      84: 'large_residence', 85: 'small_temple', 86: 'large_temple', 87: 'sheep_ranch',
      88: 'brewery', 89: 'winery', 90: 'decor_small', 91: 'decor_medium', 92: 'decor_grand',
    };
    return typeMap[kind as number] || `building_${kind}`;
  }

  tryPlaceBuilding(kind: BuildingType, x: number, y: number, map: GameMap, ownerId: number): BuildingData | null {
    // Check if tile is buildable
    if (!map.isBuildable(x, y)) return null;

    // Check territory ownership
    const tile = map.get(x, y);
    if (!tile || tile.territory !== ownerId) return null;

    // Check for generous walkable corridor clearance around existing buildings & landmarks
    if (!hasBuildingCorridorClearance(x, y, this.buildings, kind, this.blockedLandmark)) return null;

    const building: BuildingData = {
      index: this.nextBuildingIndex++,
      kind,
      x,
      y,
      hp: maxHp(kind),
      maxHp: maxHp(kind),
      constructionProgress: 0,
      isActive: false,
      productionProgress: 0,
      productionCounter: 0,
      inputBuffer: new Array(RESOURCE_COUNT).fill(0),
      outputBuffer: new Array(RESOURCE_COUNT).fill(0),
      assignedSettlers: [],
      maxSettlers: maxSettlers(kind),
      destructionTimer: null,
      destructionProgress: null,
      ownerId,
      garrisonUnitIds: [],
      constructionDeferredPayment: true,
      constructionPaused: false,
    };

    this.buildings.push(building);
    return building;
  }

  getBuilding(index: number): BuildingData | undefined {
    return this.buildings.find(b => b.index === index);
  }

  getBuildingAt(x: number, y: number): BuildingData | undefined {
    return this.buildings.find(b => b.x === x && b.y === y);
  }

  getBuildingsByKind(kind: BuildingType): BuildingData[] {
    return this.buildings.filter(b => b.kind === kind);
  }

  getCompleteBuildings(): BuildingData[] {
    return this.buildings.filter(b => b.constructionProgress >= 1.0);
  }

  getBuildingSummary(): Array<{ index: number; kind: number; x: number; y: number; complete: boolean; settlers: number; ownerId: number; garrison: number; maxGarrison: number }> {
    return this.buildings.map(b => ({
      index: b.index,
      kind: b.kind as number,
      x: b.x,
      y: b.y,
      complete: b.constructionProgress >= 1.0,
      settlers: b.assignedSettlers.length,
      ownerId: b.ownerId,
      garrison: b.assignedSettlers.length,
      maxGarrison: b.maxSettlers,
    }));
  }

  removeBuilding(index: number): boolean {
    const idx = this.buildings.findIndex(b => b.index === index);
    if (idx === -1) return false;
    // Unregister StorageYard if one was removed
    const building = this.buildings[idx];
    if (this.isStorageBuilding(building.kind)) {
      this.logistics.unregisterStorageYard(building.x, building.y);
    }
    this.buildings.splice(idx, 1);
    return true;
  }

  /**
   * Safely demolish a building with Settlers IV rules:
   * - Cannot demolish an owner's last remaining Castle
   * - Refunds 50% of construction Planks & Stone (or delivered materials if incomplete) as physical crates
   * - Returns released worker & garrison unit IDs so callers can unassign them immediately
   */
  demolishBuilding(index: number): {
    ok: boolean;
    reason?: string;
    reasonCode?: DemolishErrorCode;
    refunded: CostItem[];
    releasedUnitIds: number[];
  } {
    const building = this.getBuilding(index);
    if (!building) {
      return { ok: false, reason: 'Building not found', reasonCode: 'not_found', refunded: [], releasedUnitIds: [] };
    }
    if (building.kind === BuildingType.Castle) {
      const castles = this.buildings.filter(
        b => b.ownerId === building.ownerId && b.kind === BuildingType.Castle && b.hp > 0,
      );
      if (castles.length <= 1) {
        return {
          ok: false,
          reason: 'Cannot demolish your last Castle',
          reasonCode: 'last_castle',
          refunded: [],
          releasedUnitIds: [],
        };
      }
    }

    const refunded: CostItem[] = [];
    const cost = this.getBuildingCost(building.kind);
    const isComplete = building.constructionProgress >= 1.0;

    const drop = this.getBuildingDropPoint(building);
    for (const c of cost) {
      const refundAmt = isComplete
        ? Math.floor(c.amount * 0.5)
        : Math.min(c.amount, building.inputBuffer[c.resource as number] ?? 0);
      if (refundAmt > 0) {
        refunded.push({ resource: c.resource, amount: refundAmt });
        this.addResource(c.resource, refundAmt, building.ownerId);
        for (let i = 0; i < refundAmt; i++) {
          this.logistics.spawnItem(c.resource, drop.x, drop.y, false, building.ownerId, building.index);
        }
      }
    }

    const releasedUnitIds = [
      ...building.assignedSettlers,
      ...(building.garrisonUnitIds ?? []),
    ];
    building.assignedSettlers = [];
    building.garrisonUnitIds = [];
    this.logistics.removeDemand(building.index);
    this.removeBuilding(building.index);

    return { ok: true, refunded, releasedUnitIds };
  }

  /**
   * Dispatch a physical crate from the nearest Storage Yard (or Castle) when
   * a construction site or workshop demands a resource that exists in stockpile
   * but has no unreserved physical crate on the ground yet.
   */
  dispatchStockpileForDemand(
    resource: ResourceType,
    ownerId: number,
    nearX: number,
    nearY: number,
    allowVirtualStockpile = true,
    forcePaidDispatch = false,
    carriedCount?: number,
  ): boolean {
    const resolver = this.itemOwnerResolver;
    const existingUnreserved = this.logistics
      .getItems()
      .filter(
        i => i.type === resource && !i.isReserved && (!resolver || resolver(i.x, i.y) === ownerId),
      ).length;
    if (existingUnreserved > 0) return false;

    const hubs = this.buildings
      .filter(
        b =>
          b.ownerId === ownerId &&
          b.hp > 0 &&
          b.constructionProgress >= 1.0 &&
          this.isStorageBuilding(b.kind) &&
          this.isBuildingConnectedToCastle(b),
      )
      .sort((a, b) => {
        const aHas = (a.inputBuffer[resource as number] ?? 0) > 0 ? 0 : 1;
        const bHas = (b.inputBuffer[resource as number] ?? 0) > 0 ? 0 : 1;
        if (aHas !== bHas) return aHas - bHas;
        const da = (a.x - nearX) ** 2 + (a.y - nearY) ** 2;
        const db = (b.x - nearX) ** 2 + (b.y - nearY) ** 2;
        return da - db;
      });

    if (hubs.length === 0) return false;
    const hub = hubs[0];
    const disc = resource as number;

    if (this.isStorageBuilding(hub.kind) && (hub.inputBuffer[disc] ?? 0) > 0) {
      hub.inputBuffer[disc]--;
      const drop = this.getBuildingDropPoint(hub);
      this.logistics.spawnItem(resource, drop.x, drop.y, false, ownerId, hub.index);
      return true;
    }

    const groundOwnedCount = this.logistics
      .getItems()
      .filter(i => i.type === resource && (!resolver || resolver(i.x, i.y) === ownerId)).length;
    const storedInBuildings = this.buildings
      .filter(b => b.ownerId === ownerId && b.hp > 0 && b.constructionProgress >= 1.0)
      .reduce((sum, b) => sum + (b.inputBuffer[disc] ?? 0), 0);
    const inTransit =
      carriedCount ?? (this.carriedCountResolver ? this.carriedCountResolver(resource, ownerId) : 0);
    const virtualAvailable =
      this.getResource(resource, ownerId) - groundOwnedCount - storedInBuildings - inTransit;

    if ((allowVirtualStockpile && virtualAvailable > 0) || forcePaidDispatch) {
      const drop = this.getBuildingDropPoint(hub);
      this.logistics.spawnItem(resource, drop.x, drop.y, false, ownerId, hub.index);
      return true;
    }

    return false;
  }

  /** True if building kind functions as a warehouse (Castle, Storage Yard, or Storehouse). */
  isStorageBuilding(kind: BuildingType): boolean {
    return (
      kind === BuildingType.Castle ||
      kind === BuildingType.StorageYard ||
      kind === BuildingType.Storehouse
    );
  }

  /** Per-resource warehouse capacity of a storage building (Castle: 100, StorageYard/Storehouse: 20). */
  getStorageBuildingCapacity(kind: BuildingType): number {
    if (kind === BuildingType.Castle) return Economy.CASTLE_STORAGE_CAPACITY;
    if (kind === BuildingType.StorageYard || kind === BuildingType.Storehouse) {
      return Economy.STORAGE_PER_YARD;
    }
    return 0;
  }

  /** Check whether a warehouse (Castle/StorageYard/Storehouse) currently allows storing a given resource. */
  isStorageResourceAllowed(buildingIndex: number, resource: ResourceType): boolean {
    const building = this.getBuilding(buildingIndex);
    if (!building || !this.isStorageBuilding(building.kind)) return false;
    return building.storageAllowed?.[resource] !== false;
  }

  /** Allow or block a specific resource from being stored in a warehouse (Castle/StorageYard/Storehouse). */
  setStorageResourceAllowed(buildingIndex: number, resource: ResourceType, allowed: boolean): boolean {
    const building = this.getBuilding(buildingIndex);
    if (!building || !this.isStorageBuilding(building.kind)) return false;
    if (!building.storageAllowed) building.storageAllowed = {};
    building.storageAllowed[resource] = allowed;
    if (!allowed) {
      this.logistics.removeDemand(buildingIndex, resource);
    }
    return true;
  }

  /** Toggle whether a resource is allowed in a warehouse. Returns new allowed state. */
  toggleStorageResourceAllowed(buildingIndex: number, resource: ResourceType): boolean {
    const next = !this.isStorageResourceAllowed(buildingIndex, resource);
    this.setStorageResourceAllowed(buildingIndex, resource, next);
    return next;
  }

  /** Allow or block all resources at once for a warehouse (Castle/StorageYard/Storehouse). */
  setAllStorageResourcesAllowed(buildingIndex: number, allowed: boolean): boolean {
    const building = this.getBuilding(buildingIndex);
    if (!building || !this.isStorageBuilding(building.kind)) return false;
    if (!building.storageAllowed) building.storageAllowed = {};
    for (const r of STORAGE_RESOURCES) {
      building.storageAllowed[r] = allowed;
    }
    if (!allowed) {
      this.logistics.removeDemand(buildingIndex);
    }
    return true;
  }

  /** Return full inventory & allow-list snapshot for a warehouse (Castle/StorageYard/Storehouse). */
  getStorageInventory(buildingIndex: number): Array<{ resource: ResourceType; stored: number; allowed: boolean }> {
    const building = this.getBuilding(buildingIndex);
    if (!building || !this.isStorageBuilding(building.kind)) return [];
    return STORAGE_RESOURCES.map(resource => ({
      resource,
      stored: building.inputBuffer[resource as number] ?? 0,
      allowed: building.storageAllowed?.[resource] !== false,
    }));
  }

  /** Return how many units of `resource` are physically stored inside a warehouse (`inputBuffer`). */
  getWarehouseStored(building: BuildingData, resource: ResourceType): number {
    if (!this.isStorageBuilding(building.kind)) return 0;
    return Math.max(0, building.inputBuffer[resource as number] ?? 0);
  }

  /**
   * Consume `amount` units of `resource` directly from a specific warehouse's physical
   * inventory (`building.inputBuffer`) and decrement the owner's global stockpile in sync
   * without withdrawing from other warehouses.
   */
  consumeFromWarehouse(
    building: BuildingData,
    resource: ResourceType,
    amount: number,
  ): boolean {
    const need = Math.max(0, Math.floor(amount));
    if (need === 0) return true;
    if (!this.isStorageBuilding(building.kind)) return false;
    const disc = resource as number;
    const stored = building.inputBuffer[disc] ?? 0;
    if (stored < need) return false;
    building.inputBuffer[disc] = stored - need;
    const stock = this.getStockpile(building.ownerId);
    stock[disc] = Math.max(0, (stock[disc] ?? 0) - need);
    return true;
  }

  /** Register warehouse positions (Castle/StorageYard/Storehouse) for priority routing when complete */
  registerStorageYards(): void {
    for (const building of this.buildings) {
      if (this.isStorageBuilding(building.kind) && building.constructionProgress >= 1.0) {
        this.logistics.registerStorageYard(building.x, building.y);
      }
    }
  }

  /** Register demand for allowed resource types at warehouses (per-resource cap: Castle 100, StorageYard 20) */
  registerStorageYardDemands(): void {
    const promoGoods = new Set<ResourceType>([
      ResourceType.Gold,
      ResourceType.Wine,
      ResourceType.Mead,
      ResourceType.Tequila,
      ResourceType.Weapons,
    ]);
    const castles: BuildingData[] = [];

    for (const building of this.buildings) {
      if (building.constructionProgress < 1.0 || !building.isActive) continue;
      if (!this.isBuildingConnectedToCastle(building)) continue;

      if (this.isStorageBuilding(building.kind)) {
        // Castles (3x3 footprint, arrivalDist = 3.4) use minItemDistSq = 13 so carriers never
        // loop starting crates beside the Castle or freshly dispatched perimeter crates.
        const minItemDistSq = building.kind === BuildingType.Castle ? 13 : 9;
        const isCastle = building.kind === BuildingType.Castle;
        if (isCastle) {
          castles.push(building);
        }
        for (const r of STORAGE_RESOURCES) {
          if (building.storageAllowed?.[r] === false) continue;
          const room = this.getRemainingInputRoom(building, r);
          if (room <= 0) continue;
          const isCastlePromoGood = isCastle && promoGoods.has(r);
          this.logistics.registerDemand(
            building.index,
            r,
            Math.min(4, room),
            building.x,
            building.y,
            true, // isStorageYard = true
            minItemDistSq,
            isCastlePromoGood ? 4 : 3,
          );
        }
      }
    }

    // Physically dispatch Gold, faction drinks & Weapons stored in StorageYards/Storehouses toward Castles with room
    if (castles.length === 0) return;
    const resolver = this.itemOwnerResolver;
    for (const castle of castles) {
      for (const r of promoGoods) {
        if (castle.storageAllowed?.[r] === false) continue;
        if (this.getRemainingInputRoom(castle, r) <= 0) continue;
        const hasUnreservedCrate = this.logistics
          .getItems()
          .some(
            (i) =>
              i.type === r &&
              !i.isReserved &&
              (!resolver || resolver(i.x, i.y) === castle.ownerId),
          );
        if (hasUnreservedCrate) continue;
        const disc = r as number;
        for (const yard of this.buildings) {
          if (
            yard.ownerId !== castle.ownerId ||
            yard.hp <= 0 ||
            yard.constructionProgress < 1.0 ||
            !this.isStorageBuilding(yard.kind) ||
            yard.kind === BuildingType.Castle ||
            !this.isBuildingConnectedToCastle(yard) ||
            (yard.inputBuffer[disc] ?? 0) <= 0
          ) {
            continue;
          }
          const drop = this.getBuildingDropPoint(yard);
          const distSq = (drop.x - castle.x) ** 2 + (drop.y - castle.y) ** 2;
          if (distSq < 13) continue;
          yard.inputBuffer[disc]--;
          this.logistics.spawnItem(r, drop.x, drop.y, false, castle.ownerId, yard.index);
          break;
        }
      }
    }
  }

  // ── Unified Input / Output Capacity Helpers ──────────────────────

  /** Maximum allowed stored units of `resource` inside `building.inputBuffer`. */
  getBuildingInputCap(building: BuildingData, resource: ResourceType): number {
    if (building.constructionProgress < 1.0) {
      const costItem = this.getBuildingCost(building.kind).find((c) => c.resource === resource);
      return costItem ? costItem.amount : 0;
    }
    if (this.isStorageBuilding(building.kind)) {
      return this.getStorageBuildingCapacity(building.kind);
    }
    if (
      building.kind === BuildingType.GuardTower ||
      building.kind === BuildingType.Fortress ||
      building.kind === BuildingType.DarkFortress
    ) {
      return 3;
    }
    if (building.kind === BuildingType.Barracks) {
      return resource === ResourceType.Weapons ? BARRACKS_WEAPON_CAPACITY : 0;
    }
    if (building.kind === BuildingType.Sawmill) {
      return resource === ResourceType.Wood ? Economy.SAWMILL_WOOD_INPUT_CAP : 0;
    }
    if (building.kind === BuildingType.LargeTemple) {
      return resource === ResourceType.Offering ? Economy.BUILDING_INPUT_LIMIT : 0;
    }
    if (building.kind === BuildingType.SmallTemple) {
      const inp = this.getBuildingInputsForOwner(building.kind, building.ownerId).find(
        (i) => i.resource === resource,
      );
      return inp ? Economy.BUILDING_INPUT_LIMIT : 0;
    }
    if (isFoodMine(building.kind)) {
      return MINE_FOODS.includes(resource) ? Economy.BUILDING_INPUT_LIMIT : 0;
    }
    const inp = this.getBuildingInputsForOwner(building.kind, building.ownerId).find((i) => i.resource === resource);
    return inp ? Math.max(inp.amount, Economy.BUILDING_INPUT_LIMIT) : 0;
  }

  /** Remaining capacity available in `building.inputBuffer` for `resource` (respecting shared caps). */
  getRemainingInputRoom(building: BuildingData, resource: ResourceType): number {
    if (building.constructionProgress < 1.0) {
      const cap = this.getBuildingInputCap(building, resource);
      return Math.max(0, cap - (building.inputBuffer[resource as number] ?? 0));
    }
    if (this.isStorageBuilding(building.kind)) {
      if (building.storageAllowed?.[resource] === false) return 0;
      const cap = this.getStorageBuildingCapacity(building.kind);
      return Math.max(0, cap - (building.inputBuffer[resource as number] ?? 0));
    }
    if (isFoodMine(building.kind)) {
      if (!MINE_FOODS.includes(resource)) return 0;
      const totalFood = MINE_FOODS.reduce(
        (sum, f) => sum + (building.inputBuffer[f as number] ?? 0),
        0,
      );
      return Math.max(0, Economy.BUILDING_INPUT_LIMIT - totalFood);
    }
    const cap = this.getBuildingInputCap(building, resource);
    return Math.max(0, cap - (building.inputBuffer[resource as number] ?? 0));
  }

  /** Deposit up to `amount` units of `resource` into `building.inputBuffer` without exceeding its max cap. */
  depositBuildingInput(building: BuildingData, resource: ResourceType, amount: number): number {
    const want = Math.max(0, Math.floor(amount));
    if (want <= 0) return 0;
    const room = this.getRemainingInputRoom(building, resource);
    const accepted = Math.min(want, room);
    if (accepted > 0) {
      const disc = resource as number;
      building.inputBuffer[disc] = (building.inputBuffer[disc] ?? 0) + accepted;
    }
    return accepted;
  }

  /** Count output items of `resource` belonging to `building` (ground pile + buffered output). */
  getBuildingOutputCountForResource(
    building: BuildingData,
    resource: ResourceType,
    dropX?: number,
    dropY?: number,
  ): number {
    const mine = isFoodMine(building.kind);
    const countX = mine && dropX !== undefined ? dropX : building.x;
    const countY = mine && dropY !== undefined ? dropY : building.y;
    const radius = mine ? 1.1 : 2.5;
    let nearCount = 0;
    for (const it of this.logistics.getItems()) {
      if (it.type === resource && Math.hypot(it.x - countX, it.y - countY) <= radius) {
        nearCount++;
      }
    }
    return nearCount + (building.outputBuffer[resource as number] ?? 0);
  }

  /** Total output count across all output resources of `building` (ground pile + buffered output). */
  getBuildingOutputTotal(building: BuildingData, dropX?: number, dropY?: number): number {
    const outputs = this.getBuildingOutputs(building.kind);
    let total = 0;
    for (const out of outputs) {
      total += this.getBuildingOutputCountForResource(building, out.resource, dropX, dropY);
    }
    return total;
  }

  /** Flush buffered outputs to global storage and spawn world items at `(dropX, dropY)` when space allows. */
  flushBuildingOutputBuffer(building: BuildingData, dropX: number, dropY: number): number {
    let flushed = 0;
    const outputs = this.getBuildingOutputs(building.kind);
    for (const out of outputs) {
      const disc = out.resource as number;
      while ((building.outputBuffer[disc] ?? 0) > 0) {
        const transferred = this.addResource(out.resource, 1, building.ownerId);
        if (transferred > 0) {
          building.outputBuffer[disc]--;
          this.logistics.spawnItem(out.resource, dropX, dropY, false, building.ownerId, building.index);
          flushed++;
        } else {
          break; // Global storage full — remain strictly capped inside outputBuffer
        }
      }
    }
    return flushed;
  }

  // ── Garrison / Defender Logic ────────────────────────────────────

  getGarrisonCapacity(kind: BuildingType): number {
    return garrisonCapacity(kind);
  }

  getGarrisonCount(buildingIndex: number): number {
    const building = this.getBuilding(buildingIndex);
    return building?.garrisonUnitIds?.length ?? 0;
  }

  garrisonUnit(buildingIndex: number, unitId: number): boolean {
    const building = this.getBuilding(buildingIndex);
    if (!building) return false;
    if (!building.garrisonUnitIds) building.garrisonUnitIds = [];
    if (building.garrisonUnitIds.length >= garrisonCapacity(building.kind)) return false;
    if (building.garrisonUnitIds.includes(unitId)) return false;
    building.garrisonUnitIds.push(unitId);
    return true;
  }

  ungarrisonUnit(buildingIndex: number, unitId: number): boolean {
    const building = this.getBuilding(buildingIndex);
    if (!building) return false;
    if (!building.garrisonUnitIds) building.garrisonUnitIds = [];
    const idx = building.garrisonUnitIds.indexOf(unitId);
    if (idx === -1) return false;
    building.garrisonUnitIds.splice(idx, 1);
    return true;
  }

  getGarrisonUnits(buildingIndex: number): number[] {
    const building = this.getBuilding(buildingIndex);
    return building ? [...(building.garrisonUnitIds ?? [])] : [];
  }

  // ── Production Tick ──────────────────────────────────────────────

  tick(
    speedMult: number,
    skipConstructionIndices?: Set<number>,
    priorityResolver?: (resource: ResourceType, building: BuildingType) => number,
    isTargetMet?: (resource: ResourceType) => boolean,
  ): void {
    this.constructionCompletions = 0;
    this.resourcePickups = 0;

    // Clear and rebuild demand registry each tick
    this.logistics.clearDemands();

    for (const building of this.buildings) {
      // Construction progress — skip buildings managed by ConstructionManager, paused, or cut off from Castle
      if (building.constructionProgress < 1.0) {
        if (building.constructionPaused || !this.isBuildingConnectedToCastle(building)) {
          continue;
        }
        if (skipConstructionIndices && skipConstructionIndices.has(building.index)) {
          // ConstructionManager handles this building's progress via digger/materials/builder phases
          continue;
        }
        // Get buildTime from nation.json or fallback to hardcoded
        const bt = this.getBuildTime(building.kind);
        if (bt > 0) {
          building.constructionProgress += (1.0 / bt) * speedMult;
          if (building.constructionProgress >= 1.0 - 1e-6) {
            building.constructionProgress = 1.0;
            building.isActive = true;
            this.constructionCompletions++;
          }
        } else {
          building.constructionProgress = 1.0;
          building.isActive = true;
        }
        continue; // Skip production while under construction
      }

      // Destruction progress
      if (building.destructionTimer !== null) {
        building.destructionTimer! -= 0.1 * speedMult;
        building.destructionProgress = 1 - (building.destructionTimer! / 5.0);
        if (building.destructionTimer! <= 0) {
          this.removeBuilding(building.index);
        }
        continue;
      }

      // Production
      if (!building.isActive) {
        building.targetPaused = false;
        continue;
      }
      if (!this.isBuildingConnectedToCastle(building)) {
        building.targetPaused = false;
        building.workerDriven = false;
        building.activelyProducing = false;
        building.workerInside = false;
        building.productionCounter = 0;
        building.productionProgress = 0;
        continue;
      }
      // Get productionInterval from nation.json or fallback to hardcoded
      const interval = this.getProductionInterval(building.kind);
      if (interval <= 0) continue;
      // Residences are driven exclusively by HousingSystem gradual settler production.
      if (
        building.kind === BuildingType.SmallResidence ||
        building.kind === BuildingType.MediumResidence ||
        building.kind === BuildingType.LargeResidence
      ) {
        continue;
      }
      const needsSettler = this.getRequiresSettler(building.kind);
      const hasSettler = !needsSettler || building.assignedSettlers.length > 0;

      // Widelands-inspired Target Quantity cap: auto-pause Player 1 production once stock meets target
      const buildingOutputs = this.getBuildingOutputs(building.kind);
      const largeTempleMaxed =
        building.kind === BuildingType.LargeTemple &&
        this.getCourage(building.ownerId) >= MAX_COURAGE_SCORE;
      if (
        largeTempleMaxed ||
        (isTargetMet &&
          building.ownerId === 1 &&
          buildingOutputs.length > 0 &&
          buildingOutputs.every(out => isTargetMet(out.resource)))
      ) {
        building.targetPaused = true;
        continue;
      }
      building.targetPaused = false;

      // Register missing input demands on EVERY tick (up to each building's input cap) so carriers
      // immediately haul upstream outputs (e.g., Woodcutter -> Sawmill, Farm -> Mill)
      // even while the workshop's worker is still walking over.
      const inputs = this.getBuildingInputsForOwner(building.kind, building.ownerId);
      const foodMine = isFoodMine(building.kind);
      let chosenMineFood: ResourceType | null = null;
      let favoriteMineBonus = false;

      let canProduce: boolean;
      if (foodMine) {
        const fav = getMineFavoriteFood(building.kind);
        if ((building.inputBuffer[fav as number] ?? 0) >= 1) {
          chosenMineFood = fav;
          favoriteMineBonus = true;
          canProduce = true;
        } else {
          const alt = MINE_FOODS.find(f => (building.inputBuffer[f as number] ?? 0) >= 1);
          if (alt !== undefined) {
            chosenMineFood = alt;
            canProduce = true;
          } else {
            canProduce = false;
          }
        }
        // Keep each accepted mine food slot topped up to BUILDING_INPUT_LIMIT (8, favorite prioritized)
        // with empty-input fairness so well-fed favorites never starve empty mines.
        const totalFood = MINE_FOODS.reduce((sum, f) => sum + (building.inputBuffer[f as number] ?? 0), 0);
        for (const food of MINE_FOODS) {
          const room = this.getRemainingInputRoom(building, food);
          if (room <= 0) continue;
          const basePrio = priorityResolver ? priorityResolver(food, building.kind) : 3;
          const rawPrio = food === fav ? basePrio : Math.max(1, basePrio - 1);
          const prio =
            totalFood === 0
              ? Math.min(5, rawPrio + 1)
              : totalFood >= 2
                ? Math.max(1, rawPrio - 1)
                : rawPrio;
          this.logistics.registerDemand(
            building.index,
            food,
            room,
            building.x,
            building.y,
            false,
            0,
            prio,
          );
          this.dispatchStockpileForDemand(food, building.ownerId, building.x, building.y);
        }
      } else {
        canProduce = inputs.every(inp => {
          const disc = inp.resource as number;
          return building.inputBuffer[disc] >= inp.amount;
        });
        for (const inp of inputs) {
          const disc = inp.resource as number;
          const needed = this.getRemainingInputRoom(building, inp.resource);
          if (needed > 0) {
            const basePrio = priorityResolver ? priorityResolver(disc as ResourceType, building.kind) : 3;
            const rawPrio =
              building.kind === BuildingType.LargeTemple && inp.resource === ResourceType.Offering
                ? Math.max(basePrio, 4)
                : basePrio;
            const stored = building.inputBuffer[disc] ?? 0;
            const prio =
              stored === 0
                ? Math.min(5, rawPrio + 1)
                : stored >= 2
                  ? Math.max(1, rawPrio - 1)
                  : rawPrio;
            this.logistics.registerDemand(
              building.index,
              disc as ResourceType,
              needed,
              building.x,
              building.y,
              false,
              0,
              prio,
            );
            this.dispatchStockpileForDemand(disc as ResourceType, building.ownerId, building.x, building.y);
          }
        }
      }

      // Clear workerDriven & production flags when unstaffed
      if (!hasSettler) {
        building.workerDriven = false;
        building.activelyProducing = false;
        building.workerInside = false;
        building.productionCounter = 0;
        building.productionProgress = 0;
        continue;
      }

      // WorkerActivity drives physical door/pickup/work/drop cycles and outputBuffer flushing
      if (building.workerDriven) {
        continue;
      }

      // Flush any previously buffered outputs for non-workerDriven buildings when global storage frees up
      const drop = this.getBuildingDropPoint(building);
      if (buildingOutputs.length > 0) {
        this.flushBuildingOutputBuffer(building, drop.x, drop.y);
      }

      // Foresters plant saplings rather than passively spawning Wood crates
      if (building.kind === BuildingType.Forester) {
        continue;
      }

      // Without required input materials, never advance passive production.
      if (!canProduce) {
        building.productionCounter = 0;
        building.productionProgress = 0;
        continue;
      }

      // Settlers IV rule: every production building has an output cap of 8 items (ground pile + outputBuffer).
      if (
        buildingOutputs.length > 0 &&
        this.getBuildingOutputTotal(building, drop.x, drop.y) >= Economy.BUILDING_OUTPUT_LIMIT
      ) {
        continue;
      }

      building.productionCounter++;
      building.productionProgress = Math.min(1, building.productionCounter / interval);
      if (building.productionCounter >= interval) {
        building.productionCounter = 0;
        building.productionProgress = 0;

        if (canProduce) {
          // Consume inputs from building buffer AND sync global stockpile
          if (foodMine && chosenMineFood !== null) {
            const disc = chosenMineFood as number;
            building.inputBuffer[disc] = Math.max(0, building.inputBuffer[disc] - 1);
            this.consumeStockpile(chosenMineFood, 1, building.ownerId);
          } else {
            for (const inp of inputs) {
              const disc = inp.resource as number;
              building.inputBuffer[disc] -= inp.amount;
              this.consumeStockpile(inp.resource, inp.amount, building.ownerId);
            }
          }

          if (building.kind === BuildingType.LargeTemple) {
            this.grantCourageFromOffering(building.ownerId, 1);
            continue;
          }

          // Produce outputs strictly clamped to remaining capacity (<= BUILDING_OUTPUT_LIMIT)
          const outputs = this.getBuildingOutputs(building.kind);
          let remainingOutputRoom = Math.max(
            0,
            Economy.BUILDING_OUTPUT_LIMIT - this.getBuildingOutputTotal(building, drop.x, drop.y),
          );
          for (const out of outputs) {
            const disc = out.resource as number;
            const produced = Math.min(out.amount + (favoriteMineBonus ? 1 : 0), remainingOutputRoom);
            remainingOutputRoom -= produced;
            building.outputBuffer[disc] += produced;
          }

          // Transfer outputs to global storage AND spawn physical world items
          this.flushBuildingOutputBuffer(building, drop.x, drop.y);
        }
      }
    }

    // Recalculate storage capacity based on completed StorageYard/Storehouse buildings
    // (Castles provide BASE_STORAGE already and must not inflate global capacity.)
    this.storageCapacity = Economy.BASE_STORAGE +
      this.buildings
        .filter(
          b =>
            (b.kind === BuildingType.StorageYard || b.kind === BuildingType.Storehouse) &&
            b.constructionProgress >= 1.0,
        )
        .length * Economy.STORAGE_PER_YARD;

    // Register StorageYard positions and warehouse demands for priority routing
    this.registerStorageYards();
    this.registerStorageYardDemands();

    // Recalculate combat strength each tick
    this.recalculateCombatStrength();
  }

  // ── Building Damage / Destruction ────────────────────────────────

  damageBuilding(index: number, amount: number): boolean {
    const building = this.getBuilding(index);
    if (!building) return false;

    building.hp = Math.max(0, building.hp - amount);
    if (building.hp <= 0 && building.destructionTimer === null) {
      building.destructionTimer = 5.0;
      building.destructionProgress = 0;
      return true; // Just destroyed
    }
    return false;
  }

  getDestructionProgress(index: number): number | null {
    const building = this.getBuilding(index);
    return building?.destructionProgress ?? null;
  }

  getRecentConstructionCompletions(): number {
    return this.constructionCompletions;
  }

  getRecentResourcePickups(): number {
    return this.resourcePickups;
  }

  /** Recalculate global Combat Strength from gold bars and unique monuments (decorations grant Courage). */
  public decorationCombatBonus = 0;
  public decorationCourageBonus = 0;

  private recalculateCombatStrength(): void {
    const goldBars = this.getResource(ResourceType.Gold);
    const monumentCount = this.buildings.filter(
      b => buildingCategory(b.kind) === BuildingCategory.Unique && !isDecorationBuilding(b.kind),
    ).length;

    this.combatStrength = Math.floor(goldBars / 10) + monumentCount * 2;
  }

  // ── Nation.json Override Helpers ──────────────────────────────────

  /** Get buildTime from nation.json overrides or fallback to hardcoded defaults */
  public getBuildTime(kind: BuildingType): number {
    if (this.nationManifest?.buildings?.overrides) {
      const buildingName = this.buildingTypeToName(kind);
      const override = this.nationManifest.buildings.overrides[buildingName];
      if (override?.buildTime !== undefined) {
        return override.buildTime;
      }
    }
    return buildTime(kind);
  }

  /** Get productionInterval from nation.json overrides or fallback to hardcoded defaults */
  public getProductionInterval(kind: BuildingType): number {
    if (this.nationManifest?.buildings?.overrides) {
      const buildingName = this.buildingTypeToName(kind);
      const override = this.nationManifest.buildings.overrides[buildingName];
      if (override?.productionInterval !== undefined) {
        return override.productionInterval;
      }
    }
    return productionInterval(kind);
  }

  /** Get requiresSettler from nation.json overrides or fallback to hardcoded defaults */
  public getRequiresSettler(kind: BuildingType): boolean {
    if (this.nationManifest?.buildings?.overrides) {
      const buildingName = this.buildingTypeToName(kind);
      const override = this.nationManifest.buildings.overrides[buildingName];
      if (override?.maxSettlers !== undefined) {
        // If maxSettlers is 0, building doesn't require settlers
        return override.maxSettlers > 0;
      }
    }
    return requiresSettler(kind);
  }

  /** Get building inputs from nation.json overrides or fallback to hardcoded defaults */
  public getBuildingInputs(kind: BuildingType): ProdIO[] {
    if (this.nationManifest?.buildings?.overrides) {
      const buildingName = this.buildingTypeToName(kind);
      const override = this.nationManifest.buildings.overrides[buildingName];
      if (override?.inputs && Array.isArray(override.inputs)) {
        return override.inputs.map((inp: any) => ({
          resource: inp.resource as ResourceType,
          amount: inp.amount,
        }));
      }
    }
    return buildingInputs(kind);
  }

  /** Get building outputs from nation.json overrides or fallback to hardcoded defaults */
  public getBuildingOutputs(kind: BuildingType): ProdIO[] {
    if (this.nationManifest?.buildings?.overrides) {
      const buildingName = this.buildingTypeToName(kind);
      const override = this.nationManifest.buildings.overrides[buildingName];
      if (override?.outputs && Array.isArray(override.outputs)) {
        return override.outputs.map((out: any) => ({
          resource: out.resource as ResourceType,
          amount: out.amount,
        }));
      }
    }
    return buildingOutputs(kind);
  }

  /* ── Save / Load ─────────────────────────────────────────── */

  toJSON(): object {
    return {
      resources: [...this.resources],
      buildings: this.buildings.map(b => ({
        index: b.index,
        kind: b.kind,
        x: b.x,
        y: b.y,
        hp: b.hp,
        maxHp: b.maxHp,
        constructionProgress: b.constructionProgress,
        isComplete: b.constructionProgress >= 1.0,
        isActive: b.isActive,
        productionProgress: b.productionProgress,
        productionCounter: b.productionCounter,
        inputBuffer: [...b.inputBuffer],
        outputBuffer: [...b.outputBuffer],
        assignedSettlers: [...b.assignedSettlers],
        maxSettlers: b.maxSettlers,
        destructionTimer: b.destructionTimer,
        destructionProgress: b.destructionProgress,
        ownerId: b.ownerId,
        garrisonUnitIds: [...(b.garrisonUnitIds ?? [])],
        desiredSwordsmen: b.desiredSwordsmen,
        desiredBowmen: b.desiredBowmen,
        storageAllowed: b.storageAllowed ? { ...b.storageAllowed } : undefined,
        constructionDeferredPayment: b.constructionDeferredPayment,
        constructionPaused: Boolean(b.constructionPaused),
        workCenterX: b.workCenterX,
        workCenterY: b.workCenterY,
        housingPendingSettlers: b.housingPendingSettlers,
        visualNation: b.visualNation,
      })),
      logistics: this.logistics.getItems().map((it) => ({
        resource: it.type,
        x: it.x,
        y: it.y,
        ...(it.ownerId !== undefined ? { ownerId: it.ownerId } : {}),
        ...(it.sourceBuildingIndex !== undefined ? { sourceBuildingIndex: it.sourceBuildingIndex } : {}),
      })),
      nextBuildingIndex: this.nextBuildingIndex,
      storageCapacity: this.storageCapacity,
      combatStrength: this.combatStrength,
      playerStockpiles: Object.fromEntries(this.playerStockpiles.entries()),
      playerCourage: Object.fromEntries(this.playerCourage.entries()),
      offeringsConverted: Object.fromEntries(this.offeringsConverted.entries()),
    };
  }

  restoreFromJSON(data: any): void {
    const rawRes = Array.isArray(data?.resources) ? data.resources : [];
    this.resources = new Array(RESOURCE_COUNT).fill(0);
    for (let i = 0; i < Math.min(RESOURCE_COUNT, rawRes.length); i++) {
      const v = Number(rawRes[i]);
      this.resources[i] = Number.isFinite(v) ? v : 0;
    }

    this.playerStockpiles.clear();
    if (data?.playerStockpiles && typeof data.playerStockpiles === 'object') {
      for (const [k, v] of Object.entries(data.playerStockpiles)) {
        if (Array.isArray(v)) {
          const arr = new Array(RESOURCE_COUNT).fill(0);
          for (let i = 0; i < Math.min(RESOURCE_COUNT, v.length); i++) {
            const n = Number(v[i]);
            arr[i] = Number.isFinite(n) ? n : 0;
          }
          this.playerStockpiles.set(Number(k), arr);
        }
      }
    }

    this.playerCourage.clear();
    if (data?.playerCourage && typeof data.playerCourage === 'object') {
      for (const [k, v] of Object.entries(data.playerCourage)) {
        const owner = Number(k);
        const val = Number(v);
        if (Number.isFinite(owner) && Number.isFinite(val)) {
          this.playerCourage.set(owner, clampCourageScore(val));
        }
      }
    }

    this.offeringsConverted.clear();
    if (data?.offeringsConverted && typeof data.offeringsConverted === 'object') {
      for (const [k, v] of Object.entries(data.offeringsConverted)) {
        const owner = Number(k);
        const val = Number(v);
        if (Number.isFinite(owner) && Number.isFinite(val) && val >= 0) {
          this.offeringsConverted.set(owner, Math.floor(val));
        }
      }
    }

    this.storageCapacity = typeof data?.storageCapacity === 'number' && data.storageCapacity > 0
      ? data.storageCapacity
      : 500;
    this.combatStrength = typeof data?.combatStrength === 'number' && Number.isFinite(data.combatStrength)
      ? data.combatStrength
      : 0;

    let maxIdx = 0;
    const rawBuildings = Array.isArray(data?.buildings) ? data.buildings : [];
    this.buildings = rawBuildings
      .filter((b: any) => b && typeof b === 'object' && typeof b.kind === 'number')
      .map((b: any, fallbackIdx: number) => {
        const idx = typeof b.index === 'number' && Number.isFinite(b.index) ? b.index : fallbackIdx;
        if (idx >= maxIdx) maxIdx = idx + 1;
        const kind = b.kind as BuildingType;
        const mHp = typeof b.maxHp === 'number' && b.maxHp > 0 ? b.maxHp : maxHp(kind);
        const cp = typeof b.constructionProgress === 'number' && Number.isFinite(b.constructionProgress)
          ? b.constructionProgress
          : 1.0;
        const inBuf = new Array(RESOURCE_COUNT).fill(0);
        if (Array.isArray(b.inputBuffer)) {
          for (let i = 0; i < Math.min(RESOURCE_COUNT, b.inputBuffer.length); i++) {
            inBuf[i] = Number(b.inputBuffer[i]) || 0;
          }
        }
        const outBuf = new Array(RESOURCE_COUNT).fill(0);
        if (Array.isArray(b.outputBuffer)) {
          for (let i = 0; i < Math.min(RESOURCE_COUNT, b.outputBuffer.length); i++) {
            outBuf[i] = Number(b.outputBuffer[i]) || 0;
          }
        }
        return {
          index: idx,
          kind,
          x: typeof b.x === 'number' && Number.isFinite(b.x) ? b.x : 0,
          y: typeof b.y === 'number' && Number.isFinite(b.y) ? b.y : 0,
          hp: typeof b.hp === 'number' && Number.isFinite(b.hp) ? b.hp : mHp,
          maxHp: mHp,
          constructionProgress: cp,
          isComplete: typeof b.isComplete === 'boolean' ? b.isComplete : cp >= 1.0,
          isActive: typeof b.isActive === 'boolean' ? b.isActive : true,
          productionProgress: typeof b.productionProgress === 'number' && Number.isFinite(b.productionProgress)
            ? b.productionProgress
            : 0,
          productionCounter: typeof b.productionCounter === 'number' && Number.isFinite(b.productionCounter)
            ? b.productionCounter
            : 0,
          inputBuffer: inBuf,
          outputBuffer: outBuf,
          assignedSettlers: Array.isArray(b.assignedSettlers) ? [...b.assignedSettlers] : [],
          maxSettlers: typeof b.maxSettlers === 'number' && Number.isFinite(b.maxSettlers)
            ? b.maxSettlers
            : maxSettlers(kind),
          destructionTimer: typeof b.destructionTimer === 'number' ? b.destructionTimer : null,
          destructionProgress: typeof b.destructionProgress === 'number' ? b.destructionProgress : 0,
          ownerId: typeof b.ownerId === 'number' && Number.isFinite(b.ownerId) ? b.ownerId : 1,
          garrisonUnitIds: Array.isArray(b.garrisonUnitIds) ? [...b.garrisonUnitIds] : [],
          desiredSwordsmen: typeof b.desiredSwordsmen === 'number' && Number.isFinite(b.desiredSwordsmen)
            ? b.desiredSwordsmen
            : undefined,
          desiredBowmen: typeof b.desiredBowmen === 'number' && Number.isFinite(b.desiredBowmen)
            ? b.desiredBowmen
            : undefined,
          storageAllowed: b.storageAllowed && typeof b.storageAllowed === 'object'
            ? { ...b.storageAllowed }
            : undefined,
          workCenterX: typeof b.workCenterX === 'number' && Number.isFinite(b.workCenterX)
            ? b.workCenterX
            : undefined,
          workCenterY: typeof b.workCenterY === 'number' && Number.isFinite(b.workCenterY)
            ? b.workCenterY
            : undefined,
          constructionDeferredPayment: typeof b.constructionDeferredPayment === 'boolean'
            ? b.constructionDeferredPayment
            : undefined,
          constructionPaused: Boolean(b.constructionPaused),
          housingPendingSettlers:
            typeof b.housingPendingSettlers === 'number' && Number.isFinite(b.housingPendingSettlers)
              ? Math.max(0, Math.floor(b.housingPendingSettlers))
              : undefined,
          visualNation:
            typeof b.visualNation === 'string' && b.visualNation.trim().length > 0
              ? b.visualNation
              : undefined,
        };
      });

    this.nextBuildingIndex =
      typeof data?.nextBuildingIndex === 'number' && data.nextBuildingIndex >= maxIdx
        ? data.nextBuildingIndex
        : maxIdx;

    this.logistics = new LogisticsManager();
    if (Array.isArray(data?.logistics)) {
      for (const it of data.logistics) {
        if (
          it &&
          typeof it.resource === 'number' &&
          typeof it.x === 'number' &&
          typeof it.y === 'number' &&
          Number.isFinite(it.x) &&
          Number.isFinite(it.y)
        ) {
          this.logistics.spawnItem(
            it.resource as ResourceType,
            it.x,
            it.y,
            false,
            typeof it.ownerId === 'number' && Number.isFinite(it.ownerId) ? it.ownerId : undefined,
            typeof it.sourceBuildingIndex === 'number' && Number.isFinite(it.sourceBuildingIndex)
              ? it.sourceBuildingIndex
              : undefined,
          );
        }
      }
    }
  }
}