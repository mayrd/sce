/**
 * SCE — Physical Barracks Weapon Supply & Settler Recruitment Flow
 *
 * Pure simulation module (zero PixiJS/DOM imports):
 * - Completed Barracks demand physical Weapons up to BARRACKS_WEAPON_CAPACITY (8)
 * - Recruiting a Swordsman or Bowman requires at least 1 unreserved Weapon stored on site
 * - A free Settler physically walks to the Barracks, consumes 1 on-site Weapon, trains
 *   briefly inside the Barracks (BARRACKS_TRAINING_TICKS), graduates as a soldier at the
 *   doorway, and marches automatically into the owner's Castle HQ.
 */

import { BuildingType, ResourceType } from '../economy/types';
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
const BARRACKS_ARRIVAL_DIST = 2.95;

export interface BarracksStatusSnapshot {
  weaponsStored: number;
  weaponsCapacity: number;
  weaponsEnRoute: number;
  availableWeapons: number;
  enRouteRecruits: number;
  trainingRecruits: number;
  trainingProgress: number;
  canRecruit: boolean;
}

export interface BarracksRecruitOrderResult {
  ok: boolean;
  unitId?: number;
  reason?: 'invalid_barracks' | 'no_weapons' | 'no_settler' | 'unreachable';
}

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

/** Clear all Barracks recruitment state from a unit and make it visible outside again. */
export function clearBarracksRecruit(unit: Unit): void {
  unit.recruitBarracksIndex = null;
  unit.recruitTargetKind = null;
  unit.recruitPhase = null;
  unit.recruitTimer = 0;
  unit.isInsideBuilding = false;
}

/**
 * Register logistics demands for Weapons on every completed active Barracks up to
 * BARRACKS_WEAPON_CAPACITY (8), dispatching crates from Castle / StorageYards.
 */
export function registerBarracksWeaponDemands(
  economy: Economy,
  priorityResolver?: (resource: ResourceType, building: BuildingType) => number,
): void {
  if (!Array.isArray(economy?.buildings)) return;
  for (const b of economy.buildings) {
    if (b.kind !== BuildingType.Barracks) continue;
    if (b.hp <= 0 || b.constructionProgress < 1.0 || b.destructionTimer !== null || !b.isActive) {
      continue;
    }
    if (!economy.isBuildingConnectedToCastle(b)) {
      continue;
    }
    const room = economy.getRemainingInputRoom(b, ResourceType.Weapons);
    if (room <= 0) continue;
    const basePrio = priorityResolver
      ? priorityResolver(ResourceType.Weapons, b.kind)
      : BARRACKS_WEAPON_DEMAND_PRIORITY;
    const prio = Math.max(BARRACKS_WEAPON_DEMAND_PRIORITY, basePrio);
    economy.logistics.registerDemand(
      b.index,
      ResourceType.Weapons,
      room,
      b.x,
      b.y,
      false,
      0,
      prio,
    );
    economy.dispatchStockpileForDemand(ResourceType.Weapons, b.ownerId, b.x, b.y);
  }
}

/** Compute live weapon stock, en-route deliveries, active recruits, and recruitment eligibility. */
export function getBarracksStatus(
  barracks: BuildingData,
  economy: Economy,
  unitManager: UnitManager,
): BarracksStatusSnapshot {
  const weaponsStored = barracks.inputBuffer[ResourceType.Weapons as number] ?? 0;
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
    if (u.ownerId === barracks.ownerId && u.logisticsTargetBuildingIndex === barracks.index) {
      if (u.carrying?.resource === ResourceType.Weapons) {
        weaponsEnRoute++;
      } else if (
        u.logisticsTargetItemId !== null &&
        itemTypeById.get(u.logisticsTargetItemId) === ResourceType.Weapons
      ) {
        weaponsEnRoute++;
      }
    }

    if (u.recruitBarracksIndex === barracks.index) {
      if (u.recruitPhase === 'walking') {
        enRouteRecruits++;
      } else if (u.recruitPhase === 'training') {
        trainingRecruits++;
        if (minTimer === null || u.recruitTimer < minTimer) {
          minTimer = u.recruitTimer;
        }
      }
    }

    if (!hasFreeSettler && isFreeSettlerForRecruit(u, barracks.ownerId)) {
      hasFreeSettler = true;
    }
  }

  const availableWeapons = Math.max(0, weaponsStored - enRouteRecruits);
  const trainingProgress =
    minTimer !== null
      ? Math.max(0, Math.min(1, 1 - minTimer / BARRACKS_TRAINING_TICKS))
      : 0;
  const canRecruit =
    barracks.constructionProgress >= 1.0 &&
    barracks.hp > 0 &&
    barracks.destructionTimer === null &&
    availableWeapons >= 1 &&
    hasFreeSettler;

  return {
    weaponsStored,
    weaponsCapacity: BARRACKS_WEAPON_CAPACITY,
    weaponsEnRoute,
    availableWeapons,
    enRouteRecruits,
    trainingRecruits,
    trainingProgress,
    canRecruit,
  };
}

/**
 * Order the closest reachable free Settler to walk to the Barracks for military training.
 * Requires at least 1 unreserved Weapon already stored inside the Barracks inputBuffer.
 */
export function orderBarracksRecruit(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  barracksIndex: number,
  ownerId: number,
  targetKind: UnitKind.Swordsman | UnitKind.Bowman,
): BarracksRecruitOrderResult {
  const barracks = economy.getBuilding(barracksIndex);
  if (
    !barracks ||
    barracks.ownerId !== ownerId ||
    barracks.kind !== BuildingType.Barracks ||
    barracks.constructionProgress < 1.0 ||
    barracks.hp <= 0 ||
    barracks.destructionTimer !== null ||
    !economy.isBuildingConnectedToCastle(barracks)
  ) {
    return { ok: false, reason: 'invalid_barracks' };
  }

  const status = getBarracksStatus(barracks, economy, unitManager);
  if (status.availableWeapons < 1) {
    return { ok: false, reason: 'no_weapons' };
  }

  const candidates = unitManager
    .getAliveUnits()
    .filter((u) => isFreeSettlerForRecruit(u, ownerId))
    .sort(
      (a, b) =>
        Math.hypot(a.x - barracks.x, a.y - barracks.y) -
        Math.hypot(b.x - barracks.x, b.y - barracks.y),
    );

  if (candidates.length === 0) {
    return { ok: false, reason: 'no_settler' };
  }

  for (const settler of candidates) {
    const dist = Math.hypot(settler.x - barracks.x, settler.y - barracks.y);
    if (dist <= BARRACKS_ARRIVAL_DIST) {
      settler.recruitBarracksIndex = barracks.index;
      settler.recruitTargetKind = targetKind;
      settler.recruitPhase = 'walking';
      settler.recruitTimer = 0;
      settler.path = null;
      settler.state = UnitState.Idle;
      return { ok: true, unitId: settler.id };
    }
    const path = Pathfinder.findPathForUnit(
      map,
      { x: Math.floor(settler.x), y: Math.floor(settler.y) },
      { x: barracks.x, y: barracks.y },
      settler.kind,
      false,
      settler.ownerId > 0 ? settler.ownerId : undefined,
    );
    if (path) {
      settler.recruitBarracksIndex = barracks.index;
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

/**
 * Advance all walking and training Barracks recruits:
 * - On arrival, consume 1 on-site Weapon and begin BARRACKS_TRAINING_TICKS training inside
 * - On graduation, convert Settler -> Swordsman/Bowman at doorway and march to Castle HQ
 */
export function tickBarracksRecruitment(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
): BarracksGraduationEvent[] {
  const events: BarracksGraduationEvent[] = [];

  for (const b of economy.buildings) {
    if (b.kind === BuildingType.Barracks && b.constructionProgress >= 1.0) {
      b.activelyProducing = false;
    }
  }

  for (const u of unitManager.getAliveUnits()) {
    if (u.recruitBarracksIndex === null) continue;
    const barracks = economy.getBuilding(u.recruitBarracksIndex);
    if (
      !barracks ||
      barracks.kind !== BuildingType.Barracks ||
      barracks.hp <= 0 ||
      barracks.destructionTimer !== null ||
      barracks.ownerId !== u.ownerId ||
      barracks.constructionProgress < 1.0 ||
      !economy.isBuildingConnectedToCastle(barracks)
    ) {
      clearBarracksRecruit(u);
      u.state = UnitState.Idle;
      u.path = null;
      continue;
    }

    if (u.recruitPhase === 'walking') {
      const dist = Math.hypot(u.x - barracks.x, u.y - barracks.y);
      if (dist <= BARRACKS_ARRIVAL_DIST) {
        const wDisc = ResourceType.Weapons as number;
        if ((barracks.inputBuffer[wDisc] ?? 0) < 1) {
          clearBarracksRecruit(u);
          u.state = UnitState.Idle;
          u.path = null;
          continue;
        }
        barracks.inputBuffer[wDisc] = Math.max(0, (barracks.inputBuffer[wDisc] ?? 0) - 1);
        economy.removeResource(ResourceType.Weapons, 1, barracks.ownerId, false);

        u.recruitPhase = 'training';
        u.recruitTimer = BARRACKS_TRAINING_TICKS;
        u.isInsideBuilding = true;
        u.x = barracks.x;
        u.y = barracks.y;
        u.path = null;
        u.state = UnitState.Idle;
        barracks.activelyProducing = true;
      } else if (!u.path || u.path.isEmpty()) {
        const path = Pathfinder.findPathForUnit(
          map,
          { x: Math.floor(u.x), y: Math.floor(u.y) },
          { x: barracks.x, y: barracks.y },
          u.kind,
          false,
          u.ownerId > 0 ? u.ownerId : undefined,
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
      barracks.activelyProducing = true;
      u.recruitTimer--;
      if (u.recruitTimer <= 0) {
        const role: UnitKind.Swordsman | UnitKind.Bowman =
          u.recruitTargetKind === UnitKind.Bowman ? UnitKind.Bowman : UnitKind.Swordsman;
        u.kind = role;
        u.hp = u.getMaxHp();

        const drop = resolveDoorwayDropTile(map, barracks.x, barracks.y);
        u.x = drop.x;
        u.y = drop.y;
        clearBarracksRecruit(u);

        const castle = economy.buildings.find(
          (b) =>
            b.ownerId === u.ownerId &&
            b.kind === BuildingType.Castle &&
            b.constructionProgress >= 1.0 &&
            b.hp > 0 &&
            b.destructionTimer === null,
        );
        if (castle) {
          u.stance = UnitStance.Defensive;
          u.homeBuildingIndex = castle.index;
          u.garrisonTargetBuildingIndex = castle.index;
          u.isReturningToGarrison = true;
          unitManager.moveUnitTo(u.id, castle.x, castle.y, map);
        } else {
          u.stance = UnitStance.Aggressive;
          if (barracks.workCenterX !== undefined && barracks.workCenterY !== undefined) {
            unitManager.moveUnitTo(u.id, barracks.workCenterX, barracks.workCenterY, map);
          }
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
