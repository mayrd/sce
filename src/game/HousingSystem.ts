/**
 * S4WN — Pure Housing System (Pixi/DOM-Free)
 *
 * Enforces the exact 1:1 housing-to-settler rule:
 *   "Man hat so viele Siedler wie man Wohnraum hat."
 *
 * - Castle provides 28 housing, Small Residence +10, Medium Residence +30, Large Residence +100.
 * - Completing a Residence raises housingCap immediately and spawns free Settlers gradually
 *   one by one through its faction-calibrated doorway (like a production building).
 * - Losing a Residence (demolition or destruction) lowers housingCap and immediately trims excess
 *   non-combat civilians (lowest disruption first, dropping carried wares safely).
 * - Combat deaths free up a housing slot that is gradually refilled by active Residences (or Castle).
 * - Owners with zero active housing buildings and AI controller owners are left untouched.
 */

import { BuildingType } from '../economy/types';
import { ConstructionManager } from './ConstructionManager';
import { BuildingData, Economy } from './Economy';
import { Map as GameMap } from './Map';
import { Pathfinder } from './Pathfinder';
import { Unit } from './Unit';
import { UnitManager } from './UnitManager';
import { UnitKind, UnitStance, UnitState } from './types';
import {
  type BuildingSpriteNation,
  getBuildingDoorAnchor,
  resolveDoorwayDropTile,
} from './WorkerActivity';

export const CASTLE_HOUSING_CAPACITY = 28;
export const SMALL_RESIDENCE_HOUSING = 10;
export const MEDIUM_RESIDENCE_HOUSING = 30;
export const LARGE_RESIDENCE_HOUSING = 100;

/** Gradual settler spawn intervals (in simulation ticks @ 2.5 Hz normal pace). */
export const SMALL_RESIDENCE_SPAWN_TICKS = 6;
export const MEDIUM_RESIDENCE_SPAWN_TICKS = 5;
export const LARGE_RESIDENCE_SPAWN_TICKS = 4;
export const CASTLE_RESPAWN_TICKS = 8;
export const RESIDENCE_DOOR_OPEN_TICKS = 6;

export type HousingSyncMode = 'gradual' | 'immediate' | 'trim_only';

export interface HousingSyncOptions {
  mode?: HousingSyncMode;
  nationResolver?: (ownerId: number) => BuildingSpriteNation;
  isConnected?: (b: BuildingData) => boolean;
}

export interface HousingSyncResult {
  spawned: number;
  removed: number;
}

export interface HousingProductionInfo {
  activityState: 'producing' | 'paused' | 'idle';
  progress: number;
  nextReadySeconds: number | null;
  remainingSettlers: number;
}

/** Housing capacity contributed by a single completed building of `kind`. */
export function buildingHousingCapacity(kind: BuildingType): number {
  switch (kind) {
    case BuildingType.Castle:
      return CASTLE_HOUSING_CAPACITY;
    case BuildingType.SmallResidence:
      return SMALL_RESIDENCE_HOUSING;
    case BuildingType.MediumResidence:
      return MEDIUM_RESIDENCE_HOUSING;
    case BuildingType.LargeResidence:
      return LARGE_RESIDENCE_HOUSING;
    default:
      return 0;
  }
}

/** Spawn interval (ticks per settler) for gradual housing production. */
export function residenceSpawnIntervalTicks(kind: BuildingType): number {
  switch (kind) {
    case BuildingType.SmallResidence:
      return SMALL_RESIDENCE_SPAWN_TICKS;
    case BuildingType.MediumResidence:
      return MEDIUM_RESIDENCE_SPAWN_TICKS;
    case BuildingType.LargeResidence:
      return LARGE_RESIDENCE_SPAWN_TICKS;
    case BuildingType.Castle:
      return CASTLE_RESPAWN_TICKS;
    default:
      return 0;
  }
}

/** True if `kind` is one of the three Residence buildings. */
export function isResidenceBuilding(kind: BuildingType): boolean {
  return (
    kind === BuildingType.SmallResidence ||
    kind === BuildingType.MediumResidence ||
    kind === BuildingType.LargeResidence
  );
}

/** True if `kind` provides settlement housing capacity (Castle or Residence). */
export function isHousingBuilding(kind: BuildingType): boolean {
  return buildingHousingCapacity(kind) > 0;
}

/** True when a building is complete, standing, not pending destruction, and provides housing. */
export function isActiveHousingBuilding(b: BuildingData): boolean {
  return (
    b.constructionProgress >= 1.0 &&
    b.hp > 0 &&
    b.destructionTimer == null &&
    isHousingBuilding(b.kind)
  );
}

/** Total active housing capacity for `ownerId`. Falls back to CASTLE_HOUSING_CAPACITY for mocked arrays. */
export function computeOwnerHousingCap(
  buildings: readonly BuildingData[] | undefined,
  ownerId: number,
  isConnected?: (b: BuildingData) => boolean,
): number {
  if (!Array.isArray(buildings)) return CASTLE_HOUSING_CAPACITY;
  let total = 0;
  for (const b of buildings) {
    if (b.ownerId === ownerId && isActiveHousingBuilding(b) && (!isConnected || isConnected(b))) {
      total += buildingHousingCapacity(b.kind);
    }
  }
  return total;
}

/**
 * Compute live gradual settler production telemetry for a selected housing building's UI card.
 * Returns null for non-housing buildings or buildings still under construction.
 */
export function computeHousingProductionInfo(
  building: BuildingData,
  currentPop: number,
  housingCap: number,
  secondsPerTick: number,
  gamePaused = false,
): HousingProductionInfo | null {
  if (!isActiveHousingBuilding(building)) return null;
  const interval = residenceSpawnIntervalTicks(building.kind);
  if (interval <= 0) return null;

  const shortfall = Math.max(0, housingCap - currentPop);
  if (shortfall <= 0) {
    return { activityState: 'idle', progress: 0, nextReadySeconds: null, remainingSettlers: 0 };
  }

  const pending = Math.max(0, building.housingPendingSettlers ?? 0);
  const remainingSettlers = pending > 0 ? Math.min(pending, shortfall) : shortfall;
  const isProducing = Boolean(building.activelyProducing || building.productionProgress > 0);

  if (!building.isActive) {
    if (pending <= 0 && !isProducing) {
      return { activityState: 'idle', progress: 0, nextReadySeconds: null, remainingSettlers: 0 };
    }
    return {
      activityState: 'paused',
      progress: Math.max(0, Math.min(1, building.productionProgress)),
      nextReadySeconds: null,
      remainingSettlers,
    };
  }

  if (!isProducing) {
    return { activityState: 'idle', progress: 0, nextReadySeconds: null, remainingSettlers: 0 };
  }

  const ticksLeft = Math.max(1, interval - building.productionCounter);
  const nextReadySeconds = gamePaused
    ? null
    : Math.max(0.1, Math.round(ticksLeft * secondsPerTick * 10) / 10);

  return {
    activityState: 'producing',
    progress: Math.max(0, Math.min(1, building.productionProgress)),
    nextReadySeconds,
    remainingSettlers,
  };
}

/**
 * Collect passable spawn tiles around a housing building's doorway in expanding rings
 * (preferring front-courtyard tiles `dy >= 0` first).
 */
export function collectHousingSpawnTiles(
  map: GameMap,
  homeX: number,
  homeY: number,
  neededCount: number,
): Array<{ x: number; y: number }> {
  if (typeof map?.get !== 'function') {
    return [{ x: Math.floor(homeX), y: Math.floor(homeY) }];
  }

  const bx = Math.floor(homeX);
  const by = Math.floor(homeY);
  const targetCount = Math.max(neededCount, 12);
  const doorTile = resolveDoorwayDropTile(map, homeX, homeY);

  const seen = new Set<string>();
  const tiles: Array<{ x: number; y: number }> = [];
  const pushUnique = (x: number, y: number): void => {
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    tiles.push({ x, y });
  };

  if (Pathfinder.isPassable(map, doorTile.x, doorTile.y)) {
    pushUnique(doorTile.x, doorTile.y);
  }

  for (let r = 1; r <= 4 && tiles.length < targetCount; r++) {
    const ring: Array<{ x: number; y: number; dist: number; front: number }> = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = bx + dx;
        const ny = by + dy;
        if (!Pathfinder.isPassable(map, nx, ny)) continue;
        ring.push({
          x: nx,
          y: ny,
          dist: Math.hypot(dx, dy),
          front: dy >= 0 ? 0 : 1,
        });
      }
    }
    ring.sort((a, b) => (a.front !== b.front ? a.front - b.front : a.dist - b.dist));
    for (const pt of ring) {
      pushUnique(pt.x, pt.y);
      if (tiles.length >= targetCount) break;
    }
  }

  return tiles.length > 0 ? tiles : [doorTile];
}

/** Resolve the passable tile immediately outside a Residence's faction-calibrated doorway (or Castle). */
export function resolveResidenceDoorSpawnTile(
  map: GameMap,
  home: BuildingData,
  nation: BuildingSpriteNation = 'romans',
): { x: number; y: number } {
  if (!isResidenceBuilding(home.kind)) {
    return resolveDoorwayDropTile(map, home.x, home.y, false, 1);
  }
  if (typeof map?.get !== 'function') {
    return { x: Math.floor(home.x), y: Math.floor(home.y) };
  }

  const bx = Math.floor(home.x);
  const by = Math.floor(home.y);
  const doorPx = getBuildingDoorAnchor(home.kind, nation);
  const preferred: Array<[number, number]> =
    doorPx.side === 'right'
      ? [
          [1, 0],
          [1, 1],
          [0, 1],
          [-1, 1],
          [2, 0],
          [0, 2],
        ]
      : [
          [0, 1],
          [1, 1],
          [1, 0],
          [-1, 1],
          [0, 2],
          [2, 0],
        ];
  for (const [dx, dy] of preferred) {
    const nx = bx + dx;
    const ny = by + dy;
    if (Pathfinder.isPassable(map, nx, ny)) {
      return { x: nx, y: ny };
    }
  }
  return resolveDoorwayDropTile(map, home.x, home.y, false, 0);
}

function getRemovalTier(u: Unit): number {
  const isBasicCivilian = u.kind === UnitKind.Settler || u.kind === UnitKind.Worker;
  if (!isBasicCivilian) return 5; // Specialists (Geologist, Thief, Gardener, DonkeyCart)

  if (
    u.state === UnitState.Idle &&
    u.path === null &&
    u.assignedBuilding === null &&
    u.constructionRole === null &&
    u.recruitBarracksIndex === null &&
    u.carrying === null &&
    u.logisticsTargetItemId === null &&
    u.logisticsTargetBuildingIndex === null
  ) {
    return 0; // Completely idle free settler
  }
  if (
    u.assignedBuilding === null &&
    u.constructionRole === null &&
    u.recruitBarracksIndex === null &&
    u.carrying === null &&
    u.logisticsTargetItemId === null
  ) {
    return 1; // Free non-carrying settler
  }
  if (u.isRetreatingHome) {
    return 3; // Evicted worker retreating home across conquered land
  }
  if (u.assignedBuilding === null && u.constructionRole === null && u.recruitBarracksIndex === null) {
    return 2; // Free hauling settler
  }
  if (u.constructionRole !== null) {
    return 3; // Construction digger or builder
  }
  return 4; // Assigned workshop worker
}

function spawnAtHome(
  unitManager: UnitManager,
  map: GameMap,
  home: BuildingData,
  ownerId: number,
  count: number,
): number {
  if (count <= 0) return 0;
  const tiles = collectHousingSpawnTiles(map, home.x, home.y, count);
  const maxX = typeof map?.width === 'number' ? Math.max(1, map.width - 2) : Number.MAX_SAFE_INTEGER;
  const maxY = typeof map?.height === 'number' ? Math.max(1, map.height - 2) : Number.MAX_SAFE_INTEGER;

  let spawned = 0;
  for (let i = 0; i < count; i++) {
    const base = tiles[i % tiles.length];
    let sx = base.x;
    let sy = base.y;
    if (i >= tiles.length) {
      const cycle = Math.floor(i / tiles.length);
      const jx = cycle % 2 === 1 ? 0.18 : -0.18;
      const jy = Math.floor(cycle / 2) % 2 === 0 ? 0.18 : -0.18;
      sx = Math.max(1, Math.min(maxX, base.x + jx));
      sy = Math.max(1, Math.min(maxY, base.y + jy));
    }
    const u = unitManager.spawnUnit(UnitKind.Settler, sx, sy);
    u.ownerId = ownerId;
    u.stance = UnitStance.Passive;
    spawned++;
  }
  home.doorOpenTimer = Math.max(home.doorOpenTimer ?? 0, RESIDENCE_DOOR_OPEN_TICKS);
  home.doorOpenProgress = 1.0;
  return spawned;
}

function spawnSingleSettlerFromHome(
  unitManager: UnitManager,
  map: GameMap,
  home: BuildingData,
  ownerId: number,
  nation: BuildingSpriteNation,
): number {
  const doorTile = resolveResidenceDoorSpawnTile(map, home, nation);
  const courtyard = collectHousingSpawnTiles(map, home.x, home.y, 16);
  const cursor = Math.max(0, home.housingSpawnCursor ?? 0);
  home.housingSpawnCursor = cursor + 1;
  const dest = courtyard[cursor % courtyard.length] ?? doorTile;

  const u = unitManager.spawnUnit(UnitKind.Settler, doorTile.x, doorTile.y);
  u.ownerId = ownerId;
  u.stance = UnitStance.Passive;

  if (
    typeof unitManager.moveUnitTo === 'function' &&
    (dest.x !== doorTile.x || dest.y !== doorTile.y)
  ) {
    unitManager.moveUnitTo(u.id, dest.x, dest.y, map);
  }

  home.doorOpenTimer = RESIDENCE_DOOR_OPEN_TICKS;
  home.doorOpenProgress = 1.0;
  return 1;
}

function clearHousingProductionState(b: BuildingData, clearPending = true): void {
  b.productionCounter = 0;
  b.productionProgress = 0;
  b.activelyProducing = false;
  b.workerInside = false;
  if (clearPending) {
    b.housingPendingSettlers = 0;
  }
}

function releaseAndRemoveCivilian(
  u: Unit,
  economy: Economy,
  unitManager: UnitManager,
  constructionManager: ConstructionManager | null | undefined,
): void {
  if (u.carrying !== null) {
    const dropX = Math.round(u.x);
    const dropY = Math.round(u.y);
    for (let i = 0; i < u.carrying.amount; i++) {
      economy.logistics.spawnItem(u.carrying.resource, dropX, dropY);
    }
    u.carrying = null;
  }

  if (u.logisticsTargetItemId !== null && typeof economy.logistics?.getItems === 'function') {
    const item = economy.logistics.getItems().find((it) => it.id === u.logisticsTargetItemId);
    if (item) {
      item.isReserved = false;
    }
    u.logisticsTargetItemId = null;
  }
  u.logisticsTargetBuildingIndex = null;

  if (u.constructionRole !== null && u.constructionTargetSite !== null && constructionManager) {
    const site = constructionManager.sites.get(u.constructionTargetSite);
    if (site) {
      if (site.diggerAssigned === u.id) site.diggerAssigned = null;
      if (site.builderAssigned === u.id) site.builderAssigned = null;
    }
    u.constructionRole = null;
    u.constructionTargetSite = null;
  }

  if (u.assignedBuilding !== null) {
    const bld = economy.buildings.find((b) => b.index === u.assignedBuilding);
    if (bld) {
      const idx = bld.assignedSettlers.indexOf(u.id);
      if (idx !== -1) bld.assignedSettlers.splice(idx, 1);
      if (bld.assignedSettlers.length === 0) {
        bld.workerInside = false;
        bld.activelyProducing = false;
        bld.workerDriven = false;
      }
    }
    u.assignedBuilding = null;
  }

  const unitIdx = unitManager.units.findIndex((x) => x.id === u.id);
  if (unitIdx !== -1) {
    unitManager.units.splice(unitIdx, 1);
  }
}

/**
 * Synchronize every non-AI owner that has at least one active housing building so that
 * alive population converges 1:1 to housing capacity (gradually in normal ticks,
 * immediately during match setup, or trim-only on save restore / demolition).
 */
export function syncSettlementHousing(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  constructionManager: ConstructionManager | null | undefined,
  aiOwnerIds: ReadonlySet<number>,
  spawnedHousingBuildingIds: Set<number>,
  options: HousingSyncOptions = {},
): HousingSyncResult {
  if (
    !Array.isArray(economy?.buildings) ||
    typeof unitManager?.getAliveUnits !== 'function' ||
    typeof unitManager?.spawnUnit !== 'function'
  ) {
    return { spawned: 0, removed: 0 };
  }

  const mode: HousingSyncMode = options.mode ?? 'gradual';
  const nationResolver = options.nationResolver ?? (() => 'romans' as BuildingSpriteNation);
  const isConnected = options.isConnected;

  // Prune destroyed/demolished buildings from tracking set
  const activeIndices = new Set<number>();
  const housingByOwner = new Map<number, BuildingData[]>();

  for (const b of economy.buildings) {
    if (!isActiveHousingBuilding(b)) continue;
    if (isConnected && !isConnected(b)) continue;
    activeIndices.add(b.index);
    if (b.ownerId <= 0 || aiOwnerIds.has(b.ownerId)) continue;
    let list = housingByOwner.get(b.ownerId);
    if (!list) {
      list = [];
      housingByOwner.set(b.ownerId, list);
    }
    list.push(b);
  }

  for (const id of Array.from(spawnedHousingBuildingIds)) {
    if (!activeIndices.has(id)) {
      spawnedHousingBuildingIds.delete(id);
    }
  }

  const owners = Array.from(housingByOwner.keys()).sort((a, b) => a - b);
  let totalSpawned = 0;
  let totalRemoved = 0;

  for (const ownerId of owners) {
    const housingBuildings = housingByOwner.get(ownerId)!;
    const nation = nationResolver(ownerId);
    let housingCap = 0;
    for (const b of housingBuildings) {
      housingCap += buildingHousingCapacity(b.kind);
      if (mode === 'gradual' && (b.doorOpenTimer ?? 0) > 0) {
        const nextTimer = Math.max(0, (b.doorOpenTimer ?? 0) - 1);
        b.doorOpenTimer = nextTimer;
        b.doorOpenProgress = nextTimer > 0 ? Math.min(1, nextTimer / 4) : 0;
      }
    }

    // Register newly completed residences with their per-building pending quota
    for (const b of housingBuildings) {
      if (isResidenceBuilding(b.kind) && !spawnedHousingBuildingIds.has(b.index)) {
        b.housingPendingSettlers = buildingHousingCapacity(b.kind);
        spawnedHousingBuildingIds.add(b.index);
      } else if (!spawnedHousingBuildingIds.has(b.index)) {
        spawnedHousingBuildingIds.add(b.index);
      }
    }

    const aliveOwned = unitManager.getAliveUnits().filter((u) => u.ownerId === ownerId);
    const currentPop = aliveOwned.length;

    if (currentPop > housingCap) {
      const excess = currentPop - housingCap;
      const candidates = aliveOwned
        .filter((u) => !u.canFight() && !u.isGarrisoned())
        .sort((a, b) => {
          const ta = getRemovalTier(a);
          const tb = getRemovalTier(b);
          if (ta !== tb) return ta - tb;
          return b.id - a.id;
        });

      const removeCount = Math.min(excess, candidates.length);
      for (let i = 0; i < removeCount; i++) {
        releaseAndRemoveCivilian(candidates[i], economy, unitManager, constructionManager);
        totalRemoved++;
      }
      for (const b of housingBuildings) {
        clearHousingProductionState(b, true);
      }
      continue;
    }

    if (currentPop === housingCap) {
      for (const b of housingBuildings) {
        clearHousingProductionState(b, true);
      }
      continue;
    }

    // currentPop < housingCap
    let remaining = housingCap - currentPop;

    if (mode === 'trim_only') {
      continue;
    }

    if (mode === 'immediate') {
      const pendingResidences = housingBuildings.filter(
        (b) => isResidenceBuilding(b.kind) && (b.housingPendingSettlers ?? 0) > 0,
      );
      for (const home of pendingResidences) {
        if (remaining <= 0) break;
        const toSpawn = Math.min(remaining, home.housingPendingSettlers ?? buildingHousingCapacity(home.kind));
        totalSpawned += spawnAtHome(unitManager, map, home, ownerId, toSpawn);
        remaining -= toSpawn;
      }
      if (remaining > 0) {
        const residences = housingBuildings.filter((b) => isResidenceBuilding(b.kind));
        const homes = residences.length > 0 ? residences : housingBuildings;
        const baseCount = Math.floor(remaining / homes.length);
        const extra = remaining % homes.length;
        for (let i = 0; i < homes.length; i++) {
          const share = baseCount + (i < extra ? 1 : 0);
          if (share <= 0) continue;
          totalSpawned += spawnAtHome(unitManager, map, homes[i], ownerId, share);
        }
      }
      for (const b of housingBuildings) {
        clearHousingProductionState(b, true);
      }
      continue;
    }

    // Gradual mode: spawn 1 settler per completed interval like a production building
    const totalPendingAll = housingBuildings.reduce(
      (sum, b) => sum + (isResidenceBuilding(b.kind) ? Math.max(0, b.housingPendingSettlers ?? 0) : 0),
      0,
    );
    const activePendingIds = new Set<number>();
    const activeExtraIds = new Set<number>();

    for (const b of housingBuildings) {
      if (b.isActive && isResidenceBuilding(b.kind) && (b.housingPendingSettlers ?? 0) > 0) {
        activePendingIds.add(b.index);
      }
    }

    let generalShortfall = Math.max(0, remaining - totalPendingAll);
    if (generalShortfall > 0) {
      const activeNonPendingResidences = housingBuildings.filter(
        (b) => b.isActive && isResidenceBuilding(b.kind) && !activePendingIds.has(b.index),
      );
      const fallbackPool =
        activeNonPendingResidences.length > 0
          ? activeNonPendingResidences
          : housingBuildings.filter((b) => b.isActive && !activePendingIds.has(b.index));
      for (const b of fallbackPool) {
        if (generalShortfall <= 0) break;
        activeExtraIds.add(b.index);
        generalShortfall--;
      }
    }

    for (const b of housingBuildings) {
      const isPendingProducer = activePendingIds.has(b.index);
      const isExtraProducer = activeExtraIds.has(b.index);

      if (!b.isActive) {
        b.activelyProducing = false;
        b.workerInside = false;
        continue;
      }

      if (!isPendingProducer && !isExtraProducer) {
        clearHousingProductionState(b, false);
        continue;
      }

      const interval = residenceSpawnIntervalTicks(b.kind);
      if (interval <= 0 || remaining <= 0) {
        clearHousingProductionState(b, remaining <= 0);
        continue;
      }

      b.activelyProducing = true;
      b.workerInside = isResidenceBuilding(b.kind);
      b.productionCounter++;

      if (b.productionCounter >= interval) {
        totalSpawned += spawnSingleSettlerFromHome(unitManager, map, b, ownerId, nation);
        remaining--;
        if (isPendingProducer) {
          b.housingPendingSettlers = Math.max(0, (b.housingPendingSettlers ?? 0) - 1);
        }
        b.productionCounter = 0;
        b.productionProgress = 0;
        if (remaining <= 0 || (isPendingProducer && (b.housingPendingSettlers ?? 0) <= 0)) {
          b.activelyProducing = false;
          b.workerInside = false;
        }
      } else {
        b.productionProgress = Math.min(1, b.productionCounter / interval);
      }
    }

    if (remaining <= 0) {
      for (const b of housingBuildings) {
        clearHousingProductionState(b, true);
      }
    }
  }

  return { spawned: totalSpawned, removed: totalRemoved };
}
