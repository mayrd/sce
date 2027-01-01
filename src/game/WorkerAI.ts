/**
 * S4WN Babylon.js/TypeScript - Worker AI
 *
 * AI logic for settler workers: assignment to buildings, resource gathering.
 * Fully migrated from engine/src/worker_ai.rs
 */

import { Economy, BuildingData, MINE_FOODS, isFoodMine, getMineFavoriteFood } from './Economy';
import { UnitManager } from './UnitManager';
import { Map as GameMap } from './Map';
import { UnitKind, UnitState } from './types';
import { BuildingType, ResourceType, buildingInputs, requiresSettler } from '../economy/types';
import { Pathfinder } from './Pathfinder';
import { isMineBuilding } from './BuildCapabilities';
import {
  FLAG_INPUT_WARE_TILE_OFFSET,
  resolveBuildingFlagTile,
  tickWorkerActivity,
  isWorkerActivityBuilding,
  WorkerVisualEvent,
  BuildingSpriteNation,
} from './WorkerActivity';

export class WorkerAI {
  private economy: Economy;
  private unitManager: UnitManager;
  private map: GameMap;
  private nationResolver: (ownerId: number) => BuildingSpriteNation;
  private visualEvents: WorkerVisualEvent[] = [];
  private tickCount = 0;

  constructor(
    economy: Economy,
    unitManager: UnitManager,
    map: GameMap,
    nationResolver: (ownerId: number) => BuildingSpriteNation = () => 'romans',
  ) {
    this.economy = economy;
    this.unitManager = unitManager;
    this.map = map;
    this.nationResolver = nationResolver;
  }

  /** Drain pending visual events (falling trees, chop chips) for the 3D renderer. */
  drainVisualEvents(): WorkerVisualEvent[] {
    if (this.visualEvents.length === 0) return [];
    const out = this.visualEvents;
    this.visualEvents = [];
    return out;
  }

  tick(): void {
    this.tickCount++;
    // Assign idle settlers to buildings that need them
    this.assignIdleSettlers();

    // Handle gathering, field worker loops, and delivery
    this.processWorkerTasks();

    // Move settlers to their assigned buildings (initial assignment for non-field buildings)
    this.moveSettlersToBuildings();

    // Periodically send stranded free civilians in foreign/lost territory back to friendly home
    if (this.tickCount % 10 === 0) {
      this.retreatStrandedCivilians();
    }
  }

  logisticsTick(): void {
    // 1. Process active carriers (either moving to pick up an item or moving to deliver it)
    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.kind !== UnitKind.Settler && unit.kind !== UnitKind.Worker) continue;
      // Skip units assigned to a building or active construction role (digger/builder)
      if (unit.assignedBuilding !== null || unit.constructionRole !== null) continue;

      // Self-heal frozen free civilians left in a non-Idle state without a path or active job
      if (
        unit.logisticsTargetItemId === null &&
        unit.logisticsTargetBuildingIndex === null &&
        unit.carrying === null &&
        unit.actionCueTimer === 0 &&
        (!unit.path || unit.path.isEmpty()) &&
        unit.state !== UnitState.Idle
      ) {
        unit.path = null;
        unit.state = UnitState.Idle;
      }

      // Case A: Moving to pick up an item
      if (unit.logisticsTargetItemId !== null) {
        const targetB =
          unit.logisticsTargetBuildingIndex !== null
            ? this.economy.getBuilding(unit.logisticsTargetBuildingIndex)
            : undefined;
        if (
          targetB &&
          ((unit.ownerId > 0 && targetB.ownerId !== unit.ownerId) ||
            (targetB.constructionProgress < 1.0 && targetB.constructionPaused) ||
            !this.economy.isBuildingConnectedToCastle(targetB))
        ) {
          const reservedItem = this.economy.logistics.getItems().find(i => i.id === unit.logisticsTargetItemId);
          if (reservedItem) reservedItem.isReserved = false;
          unit.logisticsTargetItemId = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          continue;
        }
        const items = this.economy.logistics.getItems();
        const item = items.find(i => i.id === unit.logisticsTargetItemId);
        if (!item) {
          // Item got lost/removed, reset state and return carrier to free-settler pool
          unit.logisticsTargetItemId = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          continue;
        }
        const itemTile = this.map.get(Math.floor(item.x), Math.floor(item.y));
        const hasTerr = unit.ownerId > 0 && Pathfinder.hasTerritoryForOwner(this.map, unit.ownerId);
        if (itemTile && unit.ownerId > 0 && itemTile.territory !== unit.ownerId && (itemTile.territory > 0 || hasTerr)) {
          item.isReserved = false;
          unit.logisticsTargetItemId = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          continue;
        }

        const ix = Math.round(item.x);
        const iy = Math.round(item.y);
        const allowMountain =
          Pathfinder.isMountainTile(this.map, unit.x, unit.y) ||
          Pathfinder.isMountainTile(this.map, item.x, item.y);
        const dist = Math.hypot(unit.x - item.x, unit.y - item.y);
        // Walk right up beside unblocked ground items before bending down to lift them;
        // keep r=2 fallback when the item sits inside a blocked building tile or impassable edge.
        const pickupDist =
          this.map.isBlockedByBuilding(ix, iy) || !Pathfinder.isPassableFor(this.map, ix, iy, null, allowMountain)
            ? 2.95
            : 0.5;
        if (dist <= pickupDist) {
          // Pick up item and trigger smooth crouch-and-lift choreography before striding away
          this.economy.logistics.removeItem(item.id);
          unit.carrying = { resource: item.type, amount: 1 };
          unit.logisticsTargetItemId = null;
          unit.path = null;
          unit.startActionCue('pick_up', 3, item.type, item.x, item.y);
        } else {
          // Continue moving/pathfinding to item
          if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
            const path = Pathfinder.findPath(
              this.map,
              { x: Math.floor(unit.x), y: Math.floor(unit.y) },
              { x: ix, y: iy },
              allowMountain,
              unit.ownerId > 0 ? unit.ownerId : undefined,
            );
            if (path) {
              unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y, this.map));
              unit.state = UnitState.Moving;
            } else {
              // Unreachable item: release reservation and immediately return carrier to Idle pool
              item.isReserved = false;
              unit.logisticsTargetItemId = null;
              unit.logisticsTargetBuildingIndex = null;
              unit.state = UnitState.Idle;
              unit.path = null;
              continue;
            }
          }
        }
      }

      // Case B: Carrying item to a building
      if (unit.carrying && unit.logisticsTargetBuildingIndex !== null) {
        const building = this.economy.getBuilding(unit.logisticsTargetBuildingIndex);
        if (
          !building ||
          building.hp <= 0 ||
          (unit.ownerId > 0 && building.ownerId !== unit.ownerId) ||
          (building.constructionProgress < 1.0 && building.constructionPaused) ||
          !this.economy.isBuildingConnectedToCastle(building)
        ) {
          // Building destroyed, taken over, paused, or cut off: drop carried good unreserved and free carrier
          const dx = Math.round(unit.x);
          const dy = Math.round(unit.y);
          if (!this.economy.logistics.spawnItem(unit.carrying.resource, dx, dy, false, unit.ownerId)) {
            this.economy.logistics.spawnItem(unit.carrying.resource, dx, dy, true, unit.ownerId);
          }
          unit.carrying = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          continue;
        }

        const flagTile = resolveBuildingFlagTile(this.map, building);
        const allowMountain =
          Pathfinder.isMountainTile(this.map, unit.x, unit.y) ||
          isMineBuilding(building.kind) ||
          Pathfinder.isMountainTile(this.map, building.x, building.y);
        const flagBlocked =
          this.map.isBlockedByBuilding(flagTile.x, flagTile.y) ||
          !Pathfinder.isPassableFor(this.map, flagTile.x, flagTile.y, null, allowMountain);
        const distToFlag = Math.hypot(unit.x - flagTile.x, unit.y - flagTile.y);
        const distToBuilding = Math.hypot(unit.x - building.x, unit.y - building.y);
        const movingOnPath = unit.state === UnitState.Moving && Boolean(unit.path && !unit.path.isEmpty());
        const effectiveFlagDist = movingOnPath
          ? (flagBlocked ? 2.2 : 0.65)
          : (flagBlocked ? 2.2 : 1.05);
        if (distToFlag <= effectiveFlagDist || distToBuilding <= 0.5) {
          // Deliver resource up to building's strict input cap; drop any overflow unreserved at flag
          const res = unit.carrying.resource;
          const amount = unit.carrying.amount;
          const accepted = this.economy.depositBuildingInput(building, res, amount);
          if (building.constructionProgress < 1.0 && building.constructionDeferredPayment && accepted > 0) {
            this.economy.removeResource(res, accepted, building.ownerId, false);
          }
          const overflow = amount - accepted;
          if (overflow > 0) {
            const dx = flagBlocked ? Math.round(unit.x) : flagTile.x;
            const dy = flagBlocked ? Math.round(unit.y) : flagTile.y;
            for (let k = 0; k < overflow; k++) {
              if (!this.economy.logistics.spawnItem(res, dx, dy, false, unit.ownerId)) {
                this.economy.logistics.spawnItem(res, dx, dy, true, unit.ownerId);
              }
            }
          }
          unit.carrying = null;
          unit.logisticsTargetBuildingIndex = null;
          unit.state = UnitState.Idle;
          unit.path = null;
          unit.startActionCue(
            'put_down',
            3,
            res,
            flagTile.x + FLAG_INPUT_WARE_TILE_OFFSET.dx,
            flagTile.y + FLAG_INPUT_WARE_TILE_OFFSET.dy,
          );
        } else {
          // Continue moving/pathfinding directly to the building's front flag tile
          if (!unit.path || unit.path.len() === 0 || unit.state !== UnitState.Moving) {
            const path = Pathfinder.findPath(
              this.map,
              { x: Math.floor(unit.x), y: Math.floor(unit.y) },
              { x: flagTile.x, y: flagTile.y },
              allowMountain,
              unit.ownerId > 0 ? unit.ownerId : undefined,
            );
            if (path) {
              unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y, this.map));
              unit.state = UnitState.Moving;
            } else {
              // Building unreachable: drop item at current tile and free carrier
              this.economy.logistics.spawnItem(
                unit.carrying.resource,
                Math.floor(unit.x),
                Math.floor(unit.y),
                false,
                unit.ownerId,
              );
              unit.carrying = null;
              unit.logisticsTargetBuildingIndex = null;
              unit.state = UnitState.Idle;
              unit.path = null;
            }
          }
        }
      }
    }

    // 2. Count in-flight deliveries per (buildingIndex, resourceType) and building total
    // so carriers never over-deliver past a building's input cap or starve other sites.
    const allItems = this.economy.logistics.getItems();
    const itemTypeById = new Map<number, number>();
    for (const it of allItems) {
      itemTypeById.set(it.id, it.type as number);
    }

    const inFlightCounts = new Map<string, number>();
    const inFlightMineFoodByBuilding = new Map<number, number>();
    const bumpInFlight = (buildingIndex: number, res: number) => {
      const key = `${buildingIndex}:${res}`;
      inFlightCounts.set(key, (inFlightCounts.get(key) ?? 0) + 1);
      if (MINE_FOODS.includes(res as ResourceType)) {
        const b = this.economy.getBuilding(buildingIndex);
        if (b && isFoodMine(b.kind)) {
          inFlightMineFoodByBuilding.set(
            buildingIndex,
            (inFlightMineFoodByBuilding.get(buildingIndex) ?? 0) + 1,
          );
        }
      }
    };

    for (const u of this.unitManager.getAliveUnits()) {
      if (u.logisticsTargetBuildingIndex === null) continue;
      if (u.carrying) {
        bumpInFlight(u.logisticsTargetBuildingIndex, u.carrying.resource as number);
      } else if (u.logisticsTargetItemId !== null) {
        const res = itemTypeById.get(u.logisticsTargetItemId);
        if (res !== undefined) {
          bumpInFlight(u.logisticsTargetBuildingIndex, res);
        }
      }
    }

    // 3. Assign idle carriers (nearest to each item) to unmatched, under-served demands
    const idleCarriers = this.unitManager.getAliveUnits().filter(
      u => (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker) &&
           u.assignedBuilding === null &&
           u.constructionRole === null &&
           u.recruitBarracksIndex === null &&
           u.logisticsTargetItemId === null &&
           u.logisticsTargetBuildingIndex === null &&
           u.carrying === null &&
           u.actionCueTimer === 0 &&
           !u.isRetreatingHome &&
           u.isIdle()
    );

    if (idleCarriers.length === 0) return;

    const allAliveUnits = this.unitManager.getAliveUnits();
    const owners = Array.from(new Set(idleCarriers.map(c => c.ownerId)));
    for (const ownerId of owners) {
      const hasOpenSites = this.economy.buildings.some(
        (b) =>
          b.ownerId === ownerId &&
          b.hp > 0 &&
          b.constructionProgress < 1.0 &&
          !b.constructionPaused &&
          this.economy.isBuildingConnectedToCastle(b),
      );
      const ownerHasAnySettler = allAliveUnits.some(
        (u) =>
          u.ownerId === ownerId &&
          u.kind === UnitKind.Settler &&
          u.assignedBuilding === null &&
          u.constructionRole === null &&
          u.recruitBarracksIndex === null,
      );
      const pool = idleCarriers.filter(
        (c) => c.ownerId === ownerId && !(hasOpenSites && ownerHasAnySettler && c.kind === UnitKind.Worker),
      );
      const unreachableBuildings = new Set<number>();
      let safety = pool.length * 2 + 8;
      while (pool.length > 0 && safety-- > 0) {
        const match = this.economy.logistics.matchDemand((d) => {
          if (unreachableBuildings.has(d.buildingIndex)) return false;
          const b = this.economy.getBuilding(d.buildingIndex);
          if (!b || b.ownerId !== ownerId) return false;
          if (!this.economy.isBuildingConnectedToCastle(b)) return false;
          if (b.constructionProgress < 1.0 && b.constructionPaused) return false;
          const room = this.economy.getRemainingInputRoom(b, d.type);
          if (room <= 0) return false;
          const key = `${d.buildingIndex}:${d.type as number}`;
          const alreadyEnRoute = inFlightCounts.get(key) ?? 0;
          if (isFoodMine(b.kind) && MINE_FOODS.includes(d.type)) {
            const totalFoodEnRoute = inFlightMineFoodByBuilding.get(d.buildingIndex) ?? 0;
            if (totalFoodEnRoute >= room) return false;
          }
          return alreadyEnRoute < Math.min(d.amount, room);
        }, (item) => {
          // Carriers only fetch crates lying on their own nation's land — never walk
          // across the map to haul wares out of a rival's castle stockpile.
          const tile = this.map.get(Math.floor(item.x), Math.floor(item.y));
          return !tile || tile.territory === ownerId;
        });
        if (!match) break;

        const { demand, item } = match;
        const targetB = this.economy.getBuilding(demand.buildingIndex);
        if (!targetB) {
          unreachableBuildings.add(demand.buildingIndex);
          continue;
        }

        // Strictly prefer dedicated Settler carriers over Worker builders; pick closest in preferred tier
        const hasIdleSettlerInPool = pool.some((c) => c.kind === UnitKind.Settler);
        let bestIdx = -1;
        let bestDistSq = Infinity;
        for (let i = 0; i < pool.length; i++) {
          const c = pool[i];
          if (hasIdleSettlerInPool && c.kind !== UnitKind.Settler) continue;
          const dSq = (c.x - item.x) ** 2 + (c.y - item.y) ** 2;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }
        if (bestIdx === -1) break;
        const carrier = pool[bestIdx];

        const ix = Math.round(item.x);
        const iy = Math.round(item.y);
        const allowMountain =
          Pathfinder.isMountainTile(this.map, carrier.x, carrier.y) ||
          Pathfinder.isMountainTile(this.map, item.x, item.y);
        const distToItem = Math.sqrt(bestDistSq);
        const pickupDist =
          this.map.isBlockedByBuilding(ix, iy) || !Pathfinder.isPassableFor(this.map, ix, iy, null, allowMountain)
            ? 2.95
            : 0.5;
        const path =
          distToItem <= pickupDist
            ? null
            : Pathfinder.findPath(
                this.map,
                { x: Math.floor(carrier.x), y: Math.floor(carrier.y) },
                { x: ix, y: iy },
                allowMountain,
                ownerId > 0 ? ownerId : undefined,
              );

        if (distToItem > pickupDist && !path) {
          // Item is unreachable from this carrier — skip without locking the item or carrier
          pool.splice(bestIdx, 1);
          continue;
        }

        // Verify the building's front flag tile is reachable from the crate so carriers never loop pick-up/drop
        const flagTile = resolveBuildingFlagTile(this.map, targetB);
        const targetAllowMountain =
          allowMountain ||
          isMineBuilding(targetB.kind) ||
          Pathfinder.isMountainTile(this.map, targetB.x, targetB.y);
        if (Math.hypot(ix - flagTile.x, iy - flagTile.y) > 1.05) {
          const deliveryPath = Pathfinder.findPath(
            this.map,
            { x: ix, y: iy },
            flagTile,
            targetAllowMountain,
            ownerId > 0 ? ownerId : undefined,
          );
          if (!deliveryPath) {
            unreachableBuildings.add(demand.buildingIndex);
            continue;
          }
        }

        // Reserve item and dispatch nearest carrier
        pool.splice(bestIdx, 1);
        item.isReserved = true;
        bumpInFlight(demand.buildingIndex, demand.type as number);

        carrier.logisticsTargetItemId = item.id;
        carrier.logisticsTargetBuildingIndex = demand.buildingIndex;
        carrier.isRetreatingHome = false;
        carrier.state = UnitState.Moving;
        if (path) {
          carrier.moveAlong(Pathfinder.trimStart(path, carrier.x, carrier.y, this.map));
        }
      }
    }

    // 4. Route any remaining unassigned idle civilians off mountain tiles down to flat land
    // so carriers finishing deep-mountain mine deliveries never strand on slopes.
    for (const u of this.unitManager.getAliveUnits()) {
      if (u.kind !== UnitKind.Settler && u.kind !== UnitKind.Worker) continue;
      if (
        u.assignedBuilding !== null ||
        u.constructionRole !== null ||
        u.recruitBarracksIndex !== null ||
        u.logisticsTargetItemId !== null ||
        u.logisticsTargetBuildingIndex !== null ||
        u.carrying !== null ||
        u.actionCueTimer !== 0 ||
        !u.isIdle()
      ) {
        continue;
      }
      if (!Pathfinder.isMountainTile(this.map, u.x, u.y)) continue;

      const sx = Math.floor(u.x);
      const sy = Math.floor(u.y);
      const uTerrOwner = u.ownerId > 0 ? u.ownerId : undefined;
      const reqTerr =
        uTerrOwner !== undefined && Pathfinder.hasTerritoryForOwner(this.map, uTerrOwner, { x: sx, y: sy })
          ? uTerrOwner
          : undefined;
      let bestPath: ReturnType<typeof Pathfinder.findPath> = undefined;
      for (let r = 1; r <= 10 && !bestPath; r++) {
        const candidates: Array<{ x: number; y: number; dist: number }> = [];
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const tx = sx + dx;
            const ty = sy + dy;
            if (!Pathfinder.isPassableFor(this.map, tx, ty, null, false, reqTerr)) continue;
            candidates.push({ x: tx, y: ty, dist: Math.hypot(dx, dy) });
          }
        }
        candidates.sort((a, b) => a.dist - b.dist);
        for (const c of candidates) {
          const path = Pathfinder.findPath(this.map, { x: sx, y: sy }, { x: c.x, y: c.y }, true, uTerrOwner);
          if (path && path.len() > 0) {
            bestPath = path;
            break;
          }
        }
      }
      if (bestPath) {
        u.moveAlong(Pathfinder.trimStart(bestPath, u.x, u.y));
        u.state = UnitState.Moving;
      }
    }
  }

  private processWorkerTasks(): void {
    const multiBuildings = new Set<BuildingData>();
    const workingBuildings = new Set<number>();
    const litBuildings = new Set<number>();
    const maxDoorByBuilding = new Map<number, number>();

    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.kind !== UnitKind.Settler && unit.kind !== UnitKind.Worker) continue;
      if (unit.assignedBuilding === null) continue;

      const building = this.economy.getBuilding(unit.assignedBuilding);
      if (!building || (unit.ownerId > 0 && building.ownerId !== unit.ownerId) || !requiresSettler(building.kind)) {
        if (building) {
          building.assignedSettlers = building.assignedSettlers.filter((id) => id !== unit.id);
        }
        unit.isInsideBuilding = false;
        unit.workPhase = 'idle';
        unit.workTool = null;
        unit.unassign();
        continue;
      }

      if (!this.economy.isBuildingConnectedToCastle(building)) {
        building.activelyProducing = false;
        building.workerDriven = false;
        continue;
      }

      if (building.constructionProgress >= 1.0) {
        const isMulti = building.assignedSettlers.length > 1;
        if (isMulti) {
          multiBuildings.add(building);
          building.workerInside = false;
        }
        const handled = tickWorkerActivity(
          unit,
          building,
          this.economy,
          this.map,
          this.visualEvents,
          this.tickCount,
          (building.visualNation as BuildingSpriteNation | undefined) ?? this.nationResolver(building.ownerId),
        );
        if (isMulti) {
          if (unit.workPhase === 'working') workingBuildings.add(building.index);
          if (building.workerInside) litBuildings.add(building.index);
          maxDoorByBuilding.set(
            building.index,
            Math.max(maxDoorByBuilding.get(building.index) ?? 0, building.doorOpenProgress ?? 0),
          );
        }
        if (handled) continue;
      }

      if (unit.carrying) {
        // Deliver to building
        this.handleDelivery(unit, building);
      } else if (building.isActive && !building.targetPaused) {
        // Gather for building only while active
        this.handleGathering(unit, building);
      }
    }

    for (const b of multiBuildings) {
      b.activelyProducing = workingBuildings.has(b.index);
      b.workerInside = litBuildings.has(b.index);
      const dp = maxDoorByBuilding.get(b.index) ?? 0;
      b.doorOpenProgress = dp;
      b.doorOpenTimer = dp > 0.01 ? Math.ceil(dp * 4) : 0;
    }
  }

  private handleDelivery(unit: any, building: BuildingData): void {
    const flagTile = resolveBuildingFlagTile(this.map, building);
    const allowMountain =
      Pathfinder.isMountainTile(this.map, unit.x, unit.y) ||
      isMineBuilding(building.kind) ||
      Pathfinder.isMountainTile(this.map, building.x, building.y);
    const flagBlocked =
      this.map.isBlockedByBuilding(flagTile.x, flagTile.y) ||
      !Pathfinder.isPassableFor(this.map, flagTile.x, flagTile.y, null, allowMountain);
    const distToFlag = Math.hypot(unit.x - flagTile.x, unit.y - flagTile.y);
    const distToBuilding = Math.hypot(unit.x - building.x, unit.y - building.y);
    const movingOnPath = unit.state === UnitState.Moving && Boolean(unit.path && !unit.path.isEmpty());
    const effectiveFlagDist = movingOnPath
      ? (flagBlocked ? 2.2 : 0.65)
      : (flagBlocked ? 2.2 : 1.05);
    if (distToFlag <= effectiveFlagDist || distToBuilding <= 0.5) {
      // Deliver resource up to building's strict input cap; drop any overflow unreserved at flag
      const res = unit.carrying.resource;
      const amount = unit.carrying.amount;
      const accepted = this.economy.depositBuildingInput(building, res, amount);
      if (building.constructionProgress < 1.0 && building.constructionDeferredPayment && accepted > 0) {
        this.economy.removeResource(res, accepted, building.ownerId, false);
      }
      const overflow = amount - accepted;
      if (overflow > 0) {
        const dx = flagBlocked ? Math.round(unit.x) : flagTile.x;
        const dy = flagBlocked ? Math.round(unit.y) : flagTile.y;
        for (let k = 0; k < overflow; k++) {
          if (!this.economy.logistics.spawnItem(res, dx, dy, false, unit.ownerId)) {
            this.economy.logistics.spawnItem(res, dx, dy, true, unit.ownerId);
          }
        }
      }
      unit.carrying = null;
      unit.state = UnitState.Idle;
    } else {
      // Move directly to the building's front flag tile
      const path = Pathfinder.findPath(
        this.map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        { x: flagTile.x, y: flagTile.y },
        allowMountain,
        unit.ownerId > 0 ? unit.ownerId : undefined,
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      }
    }
  }

  private handleGathering(unit: any, building: BuildingData): void {
    const inputs = isFoodMine(building.kind)
      ? (() => {
          const fav = getMineFavoriteFood(building.kind);
          return [fav, ...MINE_FOODS.filter((f) => f !== fav)].map((resource) => ({
            resource,
            amount: 1,
          }));
        })()
      : buildingInputs(building.kind);
    if (inputs.length === 0) return;

    // Find first needed input that still has remaining capacity in buffer
    const needed = inputs.find((inp) => this.economy.getRemainingInputRoom(building, inp.resource) > 0);
    if (!needed) return;

    const resourcePos = this.findNearestResource(needed.resource, unit.x, unit.y);
    if (!resourcePos) return;

    const dist = Math.sqrt((unit.x - resourcePos.x) ** 2 + (unit.y - resourcePos.y) ** 2);
    if (dist < 1.5) {
      // Gather resource
      unit.carrying = { resource: needed.resource, amount: 1 };
      unit.state = UnitState.Idle;
    } else {
      // Move to resource
      const path = Pathfinder.findPath(
        this.map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        resourcePos,
        false,
        unit.ownerId > 0 ? unit.ownerId : undefined,
      );
      if (path) {
        unit.moveAlong(path);
        unit.state = UnitState.Moving;
      }
    }
  }

  private findNearestResource(resource: any, startX: number, startY: number): { x: number, y: number } | null {
    let nearest: { x: number, y: number } | null = null;
    let minDist = Infinity;

    for (let y = 0; y < this.map.height; y++) {
      for (let x = 0; x < this.map.width; x++) {
        const tile = this.map.get(x, y);
        if (tile && tile.resource === resource) {
          const d = Math.sqrt((x - startX) ** 2 + (y - startY) ** 2);
          if (d < minDist) {
            minDist = d;
            nearest = { x, y };
          }
        }
      }
    }
    return nearest;
  }

  private assignIdleSettlers(): void {
    const idleSettlers = this.unitManager.getAliveUnits().filter(
      u => u.kind === UnitKind.Settler &&
           u.isIdle() &&
           u.assignedBuilding === null &&
           u.constructionRole === null &&
           u.recruitBarracksIndex === null &&
           u.carrying === null &&
           u.logisticsTargetItemId === null &&
           u.logisticsTargetBuildingIndex === null &&
           !u.isRetreatingHome
    );

    if (idleSettlers.length === 0) return;

    // Find buildings belonging to the SAME owner that need settlers
    for (const settler of idleSettlers) {
      const building = this.findBuildingNeedingSettler(settler.ownerId);
      if (building) {
        // Settlers IV rule: assigning a workshop worker consumes 1 generic Tool
        if (settler.ownerId === 1) {
          if (!this.economy.removeResource(ResourceType.Tools, 1)) {
            continue;
          }
        }
        building.assignedSettlers.push(settler.id);
        settler.assignTo(building.index);
      }
    }
  }

  private findBuildingNeedingSettler(ownerId: number): BuildingData | undefined {
    for (const building of this.economy.getCompleteBuildings()) {
      if (building.ownerId !== ownerId) continue;
      if (!building.isActive) continue;
      if (!requiresSettler(building.kind)) continue;
      if (building.assignedSettlers.length >= building.maxSettlers) continue;
      if (building.destructionTimer !== null) continue;
      if (!this.economy.isBuildingConnectedToCastle(building)) continue;

      // For Player 1, skip if no Tool is available to equip the worker
      if (ownerId === 1 && this.economy.getResource(ResourceType.Tools) < 1) {
        return undefined;
      }

      // Authentic Settlers IV rule: completed workshops staff immediately once a Tool
      // is available, then wait inside for carriers to deliver input materials.
      return building;
    }
    return undefined;
  }

  private moveSettlersToBuildings(): void {
    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.kind !== UnitKind.Settler) continue;
      if (unit.assignedBuilding === null) continue;
      if (unit.state === UnitState.Moving) continue;

      const building = this.economy.getBuilding(unit.assignedBuilding);
      if (!building || (unit.ownerId > 0 && building.ownerId !== unit.ownerId) || !requiresSettler(building.kind)) {
        if (building) {
          building.assignedSettlers = building.assignedSettlers.filter((id) => id !== unit.id);
        }
        unit.unassign();
        continue;
      }
      if (building.constructionProgress >= 1.0 && isWorkerActivityBuilding(building.kind)) {
        continue;
      }

      // Move settler to building location
      const dist = Math.sqrt(
        (unit.x - building.x) ** 2 + (unit.y - building.y) ** 2
      );

      if (dist > 1.5) {
        const allowMountain =
          Pathfinder.isMountainTile(this.map, unit.x, unit.y) ||
          isMineBuilding(building.kind) ||
          Pathfinder.isMountainTile(this.map, building.x, building.y);
        const path = Pathfinder.findPath(
          this.map,
          { x: Math.floor(unit.x), y: Math.floor(unit.y) },
          { x: building.x, y: building.y },
          allowMountain,
          unit.ownerId > 0 ? unit.ownerId : undefined,
        );
        if (path) {
          unit.moveAlong(path);
          unit.state = UnitState.Moving;
        }
      }
    }
  }

  private retreatStrandedCivilians(): void {
    const completeBuildings = this.economy.getCompleteBuildings();

    for (const unit of this.unitManager.getAliveUnits()) {
      if (unit.kind !== UnitKind.Settler && unit.kind !== UnitKind.Worker) continue;
      if (unit.ownerId <= 0) continue;
      if (
        !unit.isIdle() ||
        unit.assignedBuilding !== null ||
        unit.constructionRole !== null ||
        unit.recruitBarracksIndex !== null ||
        unit.carrying !== null ||
        unit.logisticsTargetItemId !== null ||
        unit.logisticsTargetBuildingIndex !== null ||
        unit.actionCueTimer !== 0 ||
        unit.isRetreatingHome
      ) {
        continue;
      }

      const tile = this.map.get(Math.round(unit.x), Math.round(unit.y));
      if (!tile || tile.territory === unit.ownerId) continue;

      const castle = completeBuildings.find(
        (b) => b.ownerId === unit.ownerId && b.kind === BuildingType.Castle && b.hp > 0,
      );
      let home: BuildingData | undefined = castle;
      if (!home) {
        let bestDist = Infinity;
        for (const b of completeBuildings) {
          if (b.ownerId !== unit.ownerId || b.hp <= 0) continue;
          const bt = this.map.get(Math.round(b.x), Math.round(b.y));
          if (!bt || bt.territory !== unit.ownerId) continue;
          const d = Math.hypot(unit.x - b.x, unit.y - b.y);
          if (d < bestDist) {
            bestDist = d;
            home = b;
          }
        }
      }
      if (!home || Math.hypot(unit.x - home.x, unit.y - home.y) <= 3.5) continue;

      const homeTile = this.map.get(Math.round(home.x), Math.round(home.y));
      const territoryInitialized = Boolean(homeTile && homeTile.territory === unit.ownerId);
      const isForeignTerritory = tile.territory > 0 && tile.territory !== unit.ownerId;
      const isLostUnownedTerritory = tile.territory === 0 && territoryInitialized;
      if (!isForeignTerritory && !isLostUnownedTerritory) continue;

      const allowMountain =
        Pathfinder.isMountainTile(this.map, unit.x, unit.y) ||
        Pathfinder.isMountainTile(this.map, home.x, home.y);
      const path = Pathfinder.findPath(
        this.map,
        { x: Math.floor(unit.x), y: Math.floor(unit.y) },
        { x: Math.floor(home.x), y: Math.floor(home.y) },
        allowMountain,
      );
      if (path) {
        unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y));
        unit.isRetreatingHome = true;
        unit.state = UnitState.Moving;
      }
    }
  }
}