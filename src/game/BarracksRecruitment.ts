/**
 * SCE — Physical Castle Weapon Supply & Settler Recruitment Flow
 *
 * Pure simulation module (zero PixiJS/DOM imports):
 * - Weapons are stored in the Castle warehouse (priority-hauled from StorageYards by Economy.ts)
 * - Recruiting a Swordsman or Bowman requires at least 1 unreserved Weapon stored in the Castle,
 *   a free Settler, and free space in the Castle garrison (40/40)
 * - A free Settler physically walks along own territory to the Castle doorway, consumes 1 Weapon
 *   from the Castle warehouse, trains briefly inside the Castle (BARRACKS_TRAINING_TICKS), and
 *   graduates directly into the Castle garrison (falling back to the doorway only if full).
 */

import {
  BuildingType,
  ResourceType,
  garrisonCapacity,
} from '../economy/types';
import { getBuildingFootprintRadius } from './BuildCapabilities';
import type { BuildingData, Economy } from './Economy';
import type { Map as GameMap } from './Map';
import { Pathfinder } from './Pathfinder';
import type { Unit } from './Unit';
import type { UnitManager } from './UnitManager';
import { UnitKind, UnitStance, UnitState } from './types';
import { resolveDoorwayDropTile } from './WorkerActivity';

export const BARRACKS_WEAPON_CAPACITY = 8;
export const BARRACKS_WEAPON_DEMAND_PRIORITY = 4;
export const BARRACKS_TRAINING_TICKS = 15;
const CASTLE_DOOR_ARRIVAL_DIST = 1.25;
const CASTLE_CENTER_ARRIVAL_DIST = 2.95;

export interface CastleRecruitStatusSnapshot {
  weaponsStored: number;
  weaponsCapacity: number;
  weaponsEnRoute: number;
  availableWeapons: number;
  enRouteRecruits: number;
  trainingRecruits: number;
  trainingProgress: number;
  garrisonCount: number;
  garrisonCap: number;
  hasGarrisonSpace: boolean;
  hasFreeSettler: boolean;
  canRecruit: boolean;
}

export type BarracksStatusSnapshot = CastleRecruitStatusSnapshot;

export interface CastleRecruitOrderResult {
  ok: boolean;
  unitId?: number;
  reason?: 'invalid_castle' | 'castle_full' | 'no_weapons' | 'no_settler' | 'unreachable';
}

export type BarracksRecruitOrderResult = CastleRecruitOrderResult;

export interface BarracksGraduationEvent {
  unitId: number;
  ownerId: number;
  kind: UnitKind.Swordsman | UnitKind.Bowman;
  x: number;
  y: number;
}

function isFreeSettlerForRecruit(u: Unit, ownerId: number): boolean {
  return (
    u.ownerId === ownerId &&
    u.kind === UnitKind.Settler &&
    u.assignedBuilding === null &&
    u.constructionRole === null &&
    u.carrying === null &&
    u.logisticsTargetItemId === null &&
    u.logisticsTargetBuildingIndex === null &&
    u.recruitBarracksIndex === null
  );
}

function isEmptyHandedCarrierForRecruit(u: Unit, ownerId: number): boolean {
  return (
    u.ownerId === ownerId &&
    u.kind === UnitKind.Settler &&
    u.assignedBuilding === null &&
    u.constructionRole === null &&
    u.carrying === null &&
    u.recruitBarracksIndex === null &&
    (u.logisticsTargetItemId !== null || u.logisticsTargetBuildingIndex !== null)
  );
}

/** True if a Settler can be ordered into Castle recruitment (idle first, or empty-handed carrier). */
export function isEligibleSettlerForRecruit(u: Unit, ownerId: number): boolean {
  return isFreeSettlerForRecruit(u, ownerId) || isEmptyHandedCarrierForRecruit(u, ownerId);
}

function isValidCastle(castle: BuildingData | undefined, ownerId: number): castle is BuildingData {
  return Boolean(
    castle &&
      castle.ownerId === ownerId &&
      castle.kind === BuildingType.Castle &&
      castle.constructionProgress >= 1.0 &&
      castle.hp > 0 &&
      castle.destructionTimer === null,
  );
}

function getCastleDoor(map: GameMap, castle: BuildingData): { x: number; y: number } {
  return resolveDoorwayDropTile(
    map,
    castle.x,
    castle.y,
    false,
    getBuildingFootprintRadius(castle.kind),
  );
}

function isAtCastleDoor(
  x: number,
  y: number,
  castle: BuildingData,
  door: { x: number; y: number },
): boolean {
  return (
    Math.hypot(x - door.x, y - door.y) <= CASTLE_DOOR_ARRIVAL_DIST ||
    Math.hypot(x - castle.x, y - castle.y) <= CASTLE_CENTER_ARRIVAL_DIST
  );
}

/** Clear all Castle recruitment state from a unit and make it visible outside again. */
export function clearBarracksRecruit(unit: Unit): void {
  unit.recruitBarracksIndex = null;
  unit.recruitTargetKind = null;
  unit.recruitPhase = null;
  unit.recruitTimer = 0;
  unit.isInsideBuilding = false;
}

/** Compute live Castle weapon stock, en-route deliveries, active recruits, garrison room, and eligibility. */
export function getCastleRecruitStatus(
  castle: BuildingData,
  economy: Economy,
  unitManager: UnitManager,
): CastleRecruitStatusSnapshot {
  const weaponsStored = economy.getWarehouseStored(castle, ResourceType.Weapons);
  const weaponsCapacity = economy.getStorageBuildingCapacity(castle.kind);
  const garrisonCount = castle.garrisonUnitIds?.length ?? 0;
  const garrisonCap = garrisonCapacity(castle.kind);
  const alive = unitManager.getAliveUnits();

  let weaponsEnRoute = 0;
  let enRouteRecruits = 0;
  let trainingRecruits = 0;
  let minTimer: number | null = null;
  let hasFreeSettler = false;

  const items = economy.logistics.getItems();
  const itemTypeById = new Map<number, ResourceType>();
  for (const it of items) itemTypeById.set(it.id, it.type);

  for (const u of alive) {
    if (u.ownerId === castle.ownerId && u.logisticsTargetBuildingIndex === castle.index) {
      if (u.carrying?.resource === ResourceType.Weapons) {
        weaponsEnRoute++;
      } else if (
        u.logisticsTargetItemId !== null &&
        itemTypeById.get(u.logisticsTargetItemId) === ResourceType.Weapons
      ) {
        weaponsEnRoute++;
      }
    }

    if (u.recruitBarracksIndex === castle.index) {
      if (u.recruitPhase === 'walking') {
        enRouteRecruits++;
      } else if (u.recruitPhase === 'training') {
        trainingRecruits++;
        if (minTimer === null || u.recruitTimer < minTimer) {
          minTimer = u.recruitTimer;
        }
      }
    }

    if (!hasFreeSettler && isEligibleSettlerForRecruit(u, castle.ownerId)) {
      hasFreeSettler = true;
    }
  }

  const availableWeapons = Math.max(0, weaponsStored - enRouteRecruits);
  const hasGarrisonSpace = garrisonCount + enRouteRecruits + trainingRecruits < garrisonCap;
  const trainingProgress =
    minTimer !== null
      ? Math.max(0, Math.min(1, 1 - minTimer / BARRACKS_TRAINING_TICKS))
      : 0;
  const canRecruit =
    castle.kind === BuildingType.Castle &&
    castle.constructionProgress >= 1.0 &&
    castle.hp > 0 &&
    castle.destructionTimer === null &&
    availableWeapons >= 1 &&
    hasFreeSettler &&
    hasGarrisonSpace;

  return {
    weaponsStored,
    weaponsCapacity,
    weaponsEnRoute,
    availableWeapons,
    enRouteRecruits,
    trainingRecruits,
    trainingProgress,
    garrisonCount,
    garrisonCap,
    hasGarrisonSpace,
    hasFreeSettler,
    canRecruit,
  };
}

export const getBarracksStatus = getCastleRecruitStatus;

/**
 * Order the closest reachable free Settler (or empty-handed carrier if none are idle)
 * to walk to the Castle doorway for military training.
 * Requires at least 1 unreserved Weapon already stored inside the Castle warehouse and free garrison space.
 */
export function orderCastleRecruit(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  castleIndex: number,
  ownerId: number,
  targetKind: UnitKind.Swordsman | UnitKind.Bowman,
): CastleRecruitOrderResult {
  const castle = economy.getBuilding(castleIndex);
  if (!isValidCastle(castle, ownerId)) {
    return { ok: false, reason: 'invalid_castle' };
  }

  const status = getCastleRecruitStatus(castle, economy, unitManager);
  if (!status.hasGarrisonSpace) {
    return { ok: false, reason: 'castle_full' };
  }
  if (status.availableWeapons < 1) {
    return { ok: false, reason: 'no_weapons' };
  }

  const door = getCastleDoor(map, castle);
  const releaseCarrierAssignment = (settler: Unit): void => {
    if (settler.logisticsTargetItemId !== null) {
      economy.logistics.unreserveItem(settler.logisticsTargetItemId);
    }
    settler.logisticsTargetItemId = null;
    settler.logisticsTargetBuildingIndex = null;
    settler.isRetreatingHome = false;
  };
  const candidates = unitManager
    .getAliveUnits()
    .filter((u) => isEligibleSettlerForRecruit(u, ownerId))
    .sort((a, b) => {
      const aIdle = isFreeSettlerForRecruit(a, ownerId) ? 0 : 1;
      const bIdle = isFreeSettlerForRecruit(b, ownerId) ? 0 : 1;
      if (aIdle !== bIdle) return aIdle - bIdle;
      return Math.hypot(a.x - door.x, a.y - door.y) - Math.hypot(b.x - door.x, b.y - door.y);
    });

  if (candidates.length === 0) {
    return { ok: false, reason: 'no_settler' };
  }

  for (const settler of candidates) {
    if (isAtCastleDoor(settler.x, settler.y, castle, door)) {
      releaseCarrierAssignment(settler);
      settler.recruitBarracksIndex = castle.index;
      settler.recruitTargetKind = targetKind;
      settler.recruitPhase = 'walking';
      settler.recruitTimer = 0;
      settler.path = null;
      settler.state = UnitState.Idle;
      return { ok: true, unitId: settler.id };
    }
    const start = { x: Math.floor(settler.x), y: Math.floor(settler.y) };
    const territoryOwner = settler.ownerId > 0 ? settler.ownerId : undefined;
    const path =
      Pathfinder.findPathForUnit(map, start, door, settler.kind, false, territoryOwner) ??
      Pathfinder.findPathForUnit(
        map,
        start,
        { x: castle.x, y: castle.y },
        settler.kind,
        false,
        territoryOwner,
      );
    if (path) {
      releaseCarrierAssignment(settler);
      settler.recruitBarracksIndex = castle.index;
      settler.recruitTargetKind = targetKind;
      settler.recruitPhase = 'walking';
      settler.recruitTimer = 0;
      settler.moveAlong(Pathfinder.trimStart(path, settler.x, settler.y, map));
      settler.state = UnitState.Moving;
      return { ok: true, unitId: settler.id };
    }
  }

  return { ok: false, reason: 'unreachable' };
}

export const orderBarracksRecruit = orderCastleRecruit;

/**
 * Advance all walking and training Castle recruits:
 * - On arrival at Castle doorway, consume 1 Weapon from Castle warehouse and train for BARRACKS_TRAINING_TICKS
 * - On graduation, convert Settler -> Swordsman/Bowman directly into the Castle garrison
 *   (falling back to the Castle doorway only if the garrison filled up mid-training).
 */
export function tickCastleRecruitment(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
): BarracksGraduationEvent[] {
  const events: BarracksGraduationEvent[] = [];

  for (const u of unitManager.getAliveUnits()) {
    if (u.recruitBarracksIndex === null) continue;
    const castle = economy.getBuilding(u.recruitBarracksIndex);
    if (!isValidCastle(castle, u.ownerId)) {
      clearBarracksRecruit(u);
      u.state = UnitState.Idle;
      u.path = null;
      continue;
    }

    if (u.recruitPhase === 'walking') {
      const door = getCastleDoor(map, castle);
      if (isAtCastleDoor(u.x, u.y, castle, door)) {
        if (!economy.consumeFromWarehouse(castle, ResourceType.Weapons, 1)) {
          clearBarracksRecruit(u);
          u.state = UnitState.Idle;
          u.path = null;
          continue;
        }

        u.recruitPhase = 'training';
        u.recruitTimer = BARRACKS_TRAINING_TICKS;
        u.isInsideBuilding = true;
        u.x = castle.x;
        u.y = castle.y;
        u.path = null;
        u.state = UnitState.Idle;
      } else if (!u.path || u.path.isEmpty()) {
        const start = { x: Math.floor(u.x), y: Math.floor(u.y) };
        const territoryOwner = u.ownerId > 0 ? u.ownerId : undefined;
        const path =
          Pathfinder.findPathForUnit(map, start, door, u.kind, false, territoryOwner) ??
          Pathfinder.findPathForUnit(
            map,
            start,
            { x: castle.x, y: castle.y },
            u.kind,
            false,
            territoryOwner,
          );
        if (path) {
          u.moveAlong(Pathfinder.trimStart(path, u.x, u.y, map));
          u.state = UnitState.Moving;
        } else {
          clearBarracksRecruit(u);
          u.state = UnitState.Idle;
        }
      }
    } else if (u.recruitPhase === 'training') {
      u.isInsideBuilding = true;
      u.recruitTimer--;
      if (u.recruitTimer <= 0) {
        const role: UnitKind.Swordsman | UnitKind.Bowman =
          u.recruitTargetKind === UnitKind.Bowman ? UnitKind.Bowman : UnitKind.Swordsman;
        u.kind = role;
        u.hp = u.getMaxHp();
        clearBarracksRecruit(u);

        u.stance = UnitStance.Defensive;
        u.homeBuildingIndex = castle.index;
        u.garrisonTargetBuildingIndex = null;
        u.isReturningToGarrison = false;
        u.path = null;

        if (economy.garrisonUnit(castle.index, u.id)) {
          u.garrison(castle.index);
          u.x = castle.x;
          u.y = castle.y;
        } else {
          const door = getCastleDoor(map, castle);
          u.x = door.x;
          u.y = door.y;
        }

        events.push({
          unitId: u.id,
          ownerId: u.ownerId,
          kind: role,
          x: u.x,
          y: u.y,
        });
      }
    }
  }

  return events;
}

export const tickBarracksRecruitment = tickCastleRecruitment;
