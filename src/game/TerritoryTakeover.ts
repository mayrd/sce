/**
 * SCE — Territory Building & Ware Takeover + Castle Connectivity (Pure Simulation)
 *
 * Zero PixiJS/DOM imports:
 * - Computes which buildings are connected to their owner's living Castle over
 *   walkable friendly/allied territory (plus Mountain extensions for Mines).
 * - Transfers non-military buildings & production sites that fall inside hostile
 *   territory, preserving original architecture (`visualNation`) while switching
 *   ownership & front flag color, evicting previous workers out the doorway back
 *   to their homeland Castle, and transferring conquered wares exactly once.
 */

import { BuildingType, ResourceType } from '../economy/types';
import { getBuildingFootprintRadius, isMineBuilding } from './BuildCapabilities';
import type { ConstructionManager } from './ConstructionManager';
import type { DiplomacyManager } from './Diplomacy';
import type { BuildingData, Economy } from './Economy';
import type { Map as GameMap } from './Map';
import { Pathfinder } from './Pathfinder';
import { isMilitaryGarrisonBuilding } from './TowerWarfare';
import type { Unit } from './Unit';
import type { UnitManager } from './UnitManager';
import { UnitKind, UnitState } from './types';
import { resolveBuildingFlagTile, resolveDoorwayDropTile } from './WorkerActivity';

export interface TerritoryTakeoverBuildingEvent {
  buildingIndex: number;
  prevOwner: number;
  newOwner: number;
}

export interface TerritoryTakeoverParams {
  map: GameMap;
  economy: Economy;
  unitManager: UnitManager;
  diplomacy: DiplomacyManager;
  constructionManager?: ConstructionManager | null;
  seatNations?: Readonly<Record<number, string>>;
  onBuildingTakenOver?: (building: BuildingData, prevOwner: number, newOwner: number) => void;
}

export interface TerritoryTakeoverResult {
  takenOverBuildings: TerritoryTakeoverBuildingEvent[];
  evictedWorkerIds: number[];
  transferredWareCount: number;
}

const DIRS_8: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function isHostileTileOwner(
  diplomacy: DiplomacyManager,
  ownerId: number,
  tileOwner: number,
): boolean {
  return tileOwner > 0 && ownerId > 0 && tileOwner !== ownerId && diplomacy.isHostile(ownerId, tileOwner);
}

/**
 * Compute the set of building indices connected to their owner's living Castle
 * via walkable friendly/allied territory (plus Mountain extensions for Mines).
 *
 * When zero living Castles exist anywhere on the map (synthetic isolated tests),
 * every building index is treated as connected for backward compatibility.
 */
export function computeCastleConnectedBuildings(
  economy: Economy,
  map: GameMap,
  diplomacy?: DiplomacyManager,
): Set<number> {
  const connected = new Set<number>();
  if (!Array.isArray(economy?.buildings) || typeof map?.get !== 'function') {
    return connected;
  }

  const castlesByOwner = new Map<number, BuildingData[]>();
  let totalCastles = 0;
  for (const b of economy.buildings) {
    if (
      b.kind === BuildingType.Castle &&
      b.hp > 0 &&
      b.constructionProgress >= 1.0 &&
      b.destructionTimer == null &&
      b.ownerId > 0
    ) {
      totalCastles++;
      let list = castlesByOwner.get(b.ownerId);
      if (!list) {
        list = [];
        castlesByOwner.set(b.ownerId, list);
      }
      list.push(b);
    }
  }

  if (totalCastles === 0) {
    for (const b of economy.buildings) {
      connected.add(b.index);
    }
    return connected;
  }

  const w = map.width;
  const h = map.height;
  const size = w * h;

  for (const [ownerId, castles] of castlesByOwner.entries()) {
    let territoryInitialized = false;
    for (const c of castles) {
      for (let dy = -2; dy <= 2 && !territoryInitialized; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const t = map.get(Math.floor(c.x) + dx, Math.floor(c.y) + dy);
          if (t && t.territory === ownerId) {
            territoryInitialized = true;
            break;
          }
        }
      }
      if (territoryInitialized) break;
    }

    const isFriendlyTile = (tx: number, ty: number): boolean => {
      if (!territoryInitialized) return true;
      const tOwner = map.get(tx, ty)?.territory ?? 0;
      return tOwner === ownerId || (tOwner > 0 && Boolean(diplomacy?.areAllies(ownerId, tOwner)));
    };

    const landVis = new Uint8Array(size);
    const landQueue: number[] = [];
    const pushLand = (tx: number, ty: number): void => {
      if (tx < 0 || tx >= w || ty < 0 || ty >= h) return;
      const idx = ty * w + tx;
      if (landVis[idx]) return;
      if (!Pathfinder.isPassableFor(map, tx, ty, null, false) || !isFriendlyTile(tx, ty)) return;
      landVis[idx] = 1;
      landQueue.push(idx);
    };

    for (const c of castles) {
      connected.add(c.index);
      const door = resolveDoorwayDropTile(map, c.x, c.y, false, getBuildingFootprintRadius(c.kind));
      pushLand(door.x, door.y);
      const cx = Math.floor(c.x);
      const cy = Math.floor(c.y);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          pushLand(cx + dx, cy + dy);
        }
      }
    }

    for (let head = 0; head < landQueue.length; head++) {
      const idx = landQueue[head];
      const cx = idx % w;
      const cy = (idx - cx) / w;
      for (const [dx, dy] of DIRS_8) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        if (
          dx !== 0 &&
          dy !== 0 &&
          !Pathfinder.isPassableFor(map, cx + dx, cy, null, false) &&
          !Pathfinder.isPassableFor(map, cx, cy + dy, null, false)
        ) {
          continue;
        }
        pushLand(nx, ny);
      }
    }

    // Tier 2: extend across friendly passable Mountain tiles for Mines.
    const mtnVis = new Uint8Array(size);
    const mtnQueue: number[] = [];
    for (let i = 0; i < landQueue.length; i++) {
      const idx = landQueue[i];
      const cx = idx % w;
      const cy = (idx - cx) / w;
      for (const [dx, dy] of DIRS_8) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (mtnVis[nIdx] || landVis[nIdx]) continue;
        if (
          Pathfinder.isMountainTile(map, nx, ny) &&
          Pathfinder.isPassableFor(map, nx, ny, null, true) &&
          isFriendlyTile(nx, ny)
        ) {
          mtnVis[nIdx] = 1;
          mtnQueue.push(nIdx);
        }
      }
    }
    for (let head = 0; head < mtnQueue.length; head++) {
      const idx = mtnQueue[head];
      const cx = idx % w;
      const cy = (idx - cx) / w;
      for (const [dx, dy] of DIRS_8) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (mtnVis[nIdx] || landVis[nIdx]) continue;
        if (
          Pathfinder.isMountainTile(map, nx, ny) &&
          Pathfinder.isPassableFor(map, nx, ny, null, true) &&
          isFriendlyTile(nx, ny)
        ) {
          mtnVis[nIdx] = 1;
          mtnQueue.push(nIdx);
        }
      }
    }

    const isReached = (tx: number, ty: number, allowMtn: boolean): boolean => {
      if (tx < 0 || tx >= w || ty < 0 || ty >= h) return false;
      const idx = ty * w + tx;
      return Boolean(landVis[idx] || (allowMtn && mtnVis[idx]));
    };

    for (const b of economy.buildings) {
      if (b.ownerId !== ownerId || b.hp <= 0 || b.destructionTimer != null) continue;
      if (b.kind === BuildingType.Castle) {
        connected.add(b.index);
        continue;
      }
      const allowMtn = isMineBuilding(b.kind) || Pathfinder.isMountainTile(map, b.x, b.y);
      const flag = resolveBuildingFlagTile(map, b);
      const door = resolveDoorwayDropTile(map, b.x, b.y, allowMtn, getBuildingFootprintRadius(b.kind));
      if (isReached(flag.x, flag.y, allowMtn) || isReached(door.x, door.y, allowMtn)) {
        connected.add(b.index);
        continue;
      }
      const bx = Math.floor(b.x);
      const by = Math.floor(b.y);
      let ok = false;
      for (let dy = -2; dy <= 2 && !ok; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (isReached(bx + dx, by + dy, allowMtn)) {
            ok = true;
            break;
          }
        }
      }
      if (ok) connected.add(b.index);
    }
  }

  return connected;
}

function routeCivilianHome(unit: Unit, ownerId: number, map: GameMap, economy: Economy): void {
  const castle = economy.buildings.find(
    (b) =>
      b.ownerId === ownerId &&
      b.kind === BuildingType.Castle &&
      b.constructionProgress >= 1.0 &&
      b.hp > 0 &&
      b.destructionTimer == null,
  );
  let home: BuildingData | undefined = castle;
  if (!home) {
    let bestDist = Infinity;
    for (const b of economy.buildings) {
      if (b.ownerId !== ownerId || b.constructionProgress < 1.0 || b.hp <= 0 || b.destructionTimer != null) {
        continue;
      }
      const bt = map.get(Math.floor(b.x), Math.floor(b.y));
      if (!bt || bt.territory !== ownerId) continue;
      const d = Math.hypot(unit.x - b.x, unit.y - b.y);
      if (d < bestDist) {
        bestDist = d;
        home = b;
      }
    }
  }

  if (!home) {
    unit.path = null;
    unit.isRetreatingHome = false;
    unit.state = UnitState.Idle;
    return;
  }

  const start = { x: Math.floor(unit.x), y: Math.floor(unit.y) };
  const door = resolveDoorwayDropTile(map, home.x, home.y, false, getBuildingFootprintRadius(home.kind));
  const allowMtn = Pathfinder.isMountainTile(map, unit.x, unit.y) || Pathfinder.isMountainTile(map, home.x, home.y);
  const path =
    Pathfinder.findPath(map, start, door, allowMtn) ??
    Pathfinder.findPath(map, start, { x: Math.floor(home.x), y: Math.floor(home.y) }, allowMtn);
  if (path) {
    unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y, map));
    unit.isRetreatingHome = true;
    unit.state = UnitState.Moving;
  } else {
    unit.path = null;
    unit.isRetreatingHome = false;
    unit.state = UnitState.Idle;
  }
}

function dropCrate(economy: Economy, resource: ResourceType, x: number, y: number, ownerId: number): void {
  const rx = Math.round(x);
  const ry = Math.round(y);
  if (!economy.logistics.spawnItem(resource, rx, ry, false, ownerId)) {
    economy.logistics.spawnItem(resource, rx, ry, true, ownerId);
  }
}

/**
 * Synchronize hostile territory takeovers for non-military buildings, assigned
 * workers, construction crews, barracks recruits, ground wares, and caught civilians.
 */
export function syncTerritoryTakeover(params: TerritoryTakeoverParams): TerritoryTakeoverResult {
  const { map, economy, unitManager, diplomacy, constructionManager, seatNations, onBuildingTakenOver } = params;
  const takenOverBuildings: TerritoryTakeoverBuildingEvent[] = [];
  const evictedWorkerIds: number[] = [];
  let transferredWareCount = 0;

  if (!Array.isArray(economy?.buildings) || typeof unitManager?.getAliveUnits !== 'function') {
    return { takenOverBuildings, evictedWorkerIds, transferredWareCount };
  }

  const aliveUnits = unitManager.getAliveUnits();

  // Phase 1: Non-military building & production-site takeover
  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.destructionTimer != null || b.ownerId <= 0) continue;
    if (isMilitaryGarrisonBuilding(b.kind)) continue;

    const tile = map.get(Math.floor(b.x), Math.floor(b.y));
    const newOwner = tile?.territory ?? 0;
    if (!isHostileTileOwner(diplomacy, b.ownerId, newOwner)) continue;

    const prevOwner = b.ownerId;
    if (!b.visualNation) {
      b.visualNation = seatNations?.[prevOwner] ?? 'romans';
    }
    b.ownerId = newOwner;
    b.workerInside = false;
    b.activelyProducing = false;
    b.workerDriven = false;
    b.productionCounter = 0;
    b.productionProgress = 0;
    b.targetPaused = false;
    b.doorOpenTimer = Math.max(b.doorOpenTimer ?? 0, 12);
    b.doorOpenProgress = 1.0;
    economy.logistics.removeDemand(b.index);

    const allowMtn = isMineBuilding(b.kind) || Pathfinder.isMountainTile(map, b.x, b.y);
    const footprintRadius = getBuildingFootprintRadius(b.kind);
    const doorway = resolveDoorwayDropTile(map, b.x, b.y, allowMtn, footprintRadius);

    // Evict assigned workers belonging to prevOwner (or still bound to this building)
    const workerIds = new Set<number>(b.assignedSettlers);
    for (const u of aliveUnits) {
      if (u.assignedBuilding === b.index) workerIds.add(u.id);
    }
    b.assignedSettlers = [];

    for (const wid of workerIds) {
      const u = unitManager.getUnit(wid);
      if (!u || !u.isAlive()) continue;

      if (u.pendingWorkshopInputs) {
        for (const inp of u.pendingWorkshopInputs) {
          const accepted = economy.depositBuildingInput(b, inp.resource, inp.amount);
          const overflow = inp.amount - accepted;
          economy.addResource(inp.resource, inp.amount, prevOwner);
          for (let i = 0; i < overflow; i++) {
            dropCrate(economy, inp.resource, doorway.x, doorway.y, prevOwner);
          }
        }
        u.pendingWorkshopInputs = null;
        u.pendingWorkshopOutputs = null;
      }

      const distToBuilding = Math.hypot(u.x - b.x, u.y - b.y);
      if (u.isInsideBuilding || map.isBlockedByBuilding(u.x, u.y) || distToBuilding <= Math.max(1.2, footprintRadius + 0.5)) {
        u.x = doorway.x;
        u.y = doorway.y;
      }

      if (u.carrying !== null) {
        for (let i = 0; i < u.carrying.amount; i++) {
          dropCrate(economy, u.carrying.resource, u.x, u.y, prevOwner);
        }
        u.carrying = null;
      }

      u.isInsideBuilding = false;
      u.workPhase = 'idle';
      u.workTool = null;
      u.workTimer = 0;
      u.workTargetX = null;
      u.workTargetY = null;
      u.actionCue = 'none';
      u.actionCueTimer = 0;
      u.logisticsTargetItemId = null;
      u.logisticsTargetBuildingIndex = null;
      u.unassign();
      routeCivilianHome(u, prevOwner, map, economy);
      evictedWorkerIds.push(u.id);
    }

    // Release Barracks recruits targeting this building
    for (const u of aliveUnits) {
      if (u.recruitBarracksIndex !== b.index) continue;
      if (u.isInsideBuilding || map.isBlockedByBuilding(u.x, u.y)) {
        u.x = doorway.x;
        u.y = doorway.y;
      }
      u.recruitBarracksIndex = null;
      u.recruitTargetKind = null;
      u.recruitPhase = null;
      u.recruitTimer = 0;
      u.isInsideBuilding = false;
      u.path = null;
      u.state = UnitState.Idle;
      if (u.ownerId === prevOwner) {
        routeCivilianHome(u, prevOwner, map, economy);
      }
    }

    // Sync incomplete construction site & release prevOwner digger/builder
    if (b.constructionProgress < 1.0 && constructionManager) {
      const site = constructionManager.sites.get(b.index);
      if (site) {
        site.ownerId = newOwner;
        site.paused = false;
        b.constructionPaused = false;
        const crewIds = new Set<number>();
        if (site.diggerAssigned !== null) crewIds.add(site.diggerAssigned);
        if (site.builderAssigned !== null) crewIds.add(site.builderAssigned);
        for (const u of aliveUnits) {
          if (u.constructionTargetSite === b.index) crewIds.add(u.id);
        }
        site.diggerAssigned = null;
        site.builderAssigned = null;
        for (const cid of crewIds) {
          const u = unitManager.getUnit(cid);
          if (!u || !u.isAlive()) continue;
          u.constructionRole = null;
          u.constructionTargetSite = null;
          u.path = null;
          u.state = UnitState.Idle;
          const uTile = map.get(Math.floor(u.x), Math.floor(u.y));
          if (u.ownerId === prevOwner && isHostileTileOwner(diplomacy, prevOwner, uTile?.territory ?? 0)) {
            routeCivilianHome(u, prevOwner, map, economy);
          }
        }
      }
    }

    // Release prevOwner carriers heading toward this building
    const itemsSnapshot = economy.logistics.getItems();
    for (const u of aliveUnits) {
      if (u.ownerId !== prevOwner || u.logisticsTargetBuildingIndex !== b.index) continue;
      if (u.carrying !== null) {
        for (let i = 0; i < u.carrying.amount; i++) {
          dropCrate(economy, u.carrying.resource, u.x, u.y, prevOwner);
        }
        u.carrying = null;
      }
      if (u.logisticsTargetItemId !== null) {
        const it = itemsSnapshot.find((x) => x.id === u.logisticsTargetItemId);
        if (it) it.isReserved = false;
        u.logisticsTargetItemId = null;
      }
      u.logisticsTargetBuildingIndex = null;
      u.path = null;
      u.state = UnitState.Idle;
      const uTile = map.get(Math.floor(u.x), Math.floor(u.y));
      if (isHostileTileOwner(diplomacy, prevOwner, uTile?.territory ?? 0)) {
        routeCivilianHome(u, prevOwner, map, economy);
      }
    }

    // Transfer completed building inputBuffer wares from prevOwner to newOwner (leaving buffer intact)
    if (b.constructionProgress >= 1.0) {
      for (let disc = 0; disc < b.inputBuffer.length; disc++) {
        const amt = b.inputBuffer[disc] ?? 0;
        if (amt > 0) {
          economy.transferResource(disc as ResourceType, amt, prevOwner, newOwner);
          transferredWareCount += amt;
        }
      }
    }

    onBuildingTakenOver?.(b, prevOwner, newOwner);
    takenOverBuildings.push({ buildingIndex: b.index, prevOwner, newOwner });
  }

  // Phase 2: Ground wares ownership transfer (idempotent via ResourceItem.ownerId)
  for (const item of economy.logistics.getItems()) {
    const tileOwner = map.get(Math.floor(item.x), Math.floor(item.y))?.territory ?? 0;
    if (!item.ownerId || item.ownerId <= 0) {
      if (tileOwner > 0) item.ownerId = tileOwner;
      continue;
    }
    if (!isHostileTileOwner(diplomacy, item.ownerId, tileOwner)) continue;

    const prevOwner = item.ownerId;
    const newOwner = tileOwner;
    item.ownerId = newOwner;
    item.isReserved = false;
    economy.transferResource(item.type, 1, prevOwner, newOwner);
    transferredWareCount += 1;

    for (const u of aliveUnits) {
      if (u.logisticsTargetItemId !== item.id) continue;
      u.logisticsTargetItemId = null;
      u.logisticsTargetBuildingIndex = null;
      u.path = null;
      u.state = UnitState.Idle;
      const uTile = map.get(Math.floor(u.x), Math.floor(u.y));
      if (u.ownerId === prevOwner && isHostileTileOwner(diplomacy, prevOwner, uTile?.territory ?? 0)) {
        routeCivilianHome(u, prevOwner, map, economy);
      }
    }
  }

  // Phase 3: Remaining free civilians caught inside newly conquered hostile land
  if (takenOverBuildings.length > 0 || transferredWareCount > 0) {
    const itemsNow = economy.logistics.getItems();
    for (const u of aliveUnits) {
      if (u.kind !== UnitKind.Settler && u.kind !== UnitKind.Worker) continue;
      if (
        u.assignedBuilding !== null ||
        u.constructionRole !== null ||
        u.recruitBarracksIndex !== null ||
        u.isRetreatingHome
      ) {
        continue;
      }
      const tileOwner = map.get(Math.floor(u.x), Math.floor(u.y))?.territory ?? 0;
      if (!isHostileTileOwner(diplomacy, u.ownerId, tileOwner)) continue;

      if (u.carrying !== null) {
        for (let i = 0; i < u.carrying.amount; i++) {
          dropCrate(economy, u.carrying.resource, u.x, u.y, tileOwner);
        }
        economy.transferResource(u.carrying.resource, u.carrying.amount, u.ownerId, tileOwner);
        transferredWareCount += u.carrying.amount;
        u.carrying = null;
      }
      if (u.logisticsTargetItemId !== null) {
        const it = itemsNow.find((x) => x.id === u.logisticsTargetItemId);
        if (it) it.isReserved = false;
        u.logisticsTargetItemId = null;
      }
      u.logisticsTargetBuildingIndex = null;
      routeCivilianHome(u, u.ownerId, map, economy);
    }
  }

  return { takenOverBuildings, evictedWorkerIds, transferredWareCount };
}
