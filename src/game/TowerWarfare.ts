/**
 * SCE — Settlers II × IV Hybrid Tower Warfare Engine
 *
 * Pure simulation module (zero PixiJS/DOM imports):
 * - Garrison-first HQ: all soldiers stay inside Castles / GuardTowers / Fortresses
 * - Role-capped GuardTower staffing: max 3 Swordsmen + 2 Bowmen (auto-staffs 1 on build)
 * - Settlers II tower-to-tower assaults (always preserves >= 1 defender per source tower)
 * - Strict 1:1 Swordsman duels outside the target building doorway
 * - Elevated Bowmen arrow volleys fired from garrisoned archers (with crit & double-shot)
 * - Tower capture & breach routing once all defending Swordsmen fall
 */

import { BuildingType, GarrisonRoleLimits, garrisonRoleLimits } from '../economy/types';
import type { AlertInbox } from './AlertInbox';
import type { DiplomacyManager } from './Diplomacy';
import type { BuildingData, Economy } from './Economy';
import type { Map as GameMap } from './Map';
import {
  computeDeterministicRoll,
  computeSoldierHitDamage,
} from './SoldierRanks';
import { isCombatImmuneSpecialist, type Unit } from './Unit';
import type { UnitManager } from './UnitManager';
import { UnitKind, UnitStance, UnitState } from './types';
import { getBuildingFootprintRadius } from './BuildCapabilities';
import { Pathfinder } from './Pathfinder';
import { resolveDoorwayDropTile } from './WorkerActivity';
import { findBuildingPerimeterTiles } from './BuildingSiege';
import { GUARD_TOWER_INFLUENCE_RADIUS } from './BuildCapabilities';

export const TOWER_ASSAULT_RANGE_IN_TOWER_RADII = 2.5;
export const TOWER_ASSAULT_RANGE =
  GUARD_TOWER_INFLUENCE_RADIUS * TOWER_ASSAULT_RANGE_IN_TOWER_RADII;
export const DUEL_ENGAGE_DIST = 4.2;
export const DUEL_STANDOFF_RADIUS = 3.0;
export const MIN_MILITARY_GARRISON = 1;
export const TOWER_CONTEST_RADIUS = 6.0;
export const TOWER_FIRE_ANIM_TICKS = 6;

export interface TowerProjectileEvent {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  elevated?: boolean;
  isCrit?: boolean;
  buildingKind?: BuildingType;
  buildingOwnerId?: number;
  archerSlot?: number;
}

export interface CombatEventRef {
  type: 'heal' | 'tower_capture' | 'raid_warning' | 'theft';
  x: number;
  y: number;
  ownerId?: number;
  prevOwnerId?: number;
}

export interface BuildingGarrisonBreakdown {
  swordsmen: Unit[];
  bowmen: Unit[];
  total: number;
  limits: GarrisonRoleLimits;
  desiredSwordsmen: number;
  desiredBowmen: number;
  enRouteSwordsmen: number;
  enRouteBowmen: number;
  moraleAuraMult: number;
}

export interface AssaultSourceContribution {
  buildingIndex: number;
  kind: BuildingType;
  x: number;
  y: number;
  availableSwordsmen: number;
}

export interface TowerAssaultPlan {
  targetBuildingIndex: number;
  maxAttackers: number;
  sourceTowerCount: number;
  sources: AssaultSourceContribution[];
  nearestFriendlyTowerIndex?: number | null;
  nearestFriendlyTowerSwordsmen?: number;
}

export interface TowerAssaultResult {
  ok: boolean;
  dispatchedCount: number;
  sourceTowerCount: number;
}

export interface TowerSoldierItem {
  id: number;
  kind: 'swordsman' | 'bowman';
  rank: number;
  hp: number;
  maxHp: number;
  attack: number;
  enRoute: boolean;
}

export type TowerStaffingOrder = 'strongest' | 'weakest';
export type TowerFillPreset = 'minimal' | 'balanced' | 'full';

export interface MilitaryDoctrineConfig {
  staffingOrder: TowerStaffingOrder;
  defaultTowerFill: TowerFillPreset;
}

export const DEFAULT_MILITARY_DOCTRINE: Readonly<MilitaryDoctrineConfig> = {
  staffingOrder: 'strongest',
  defaultTowerFill: 'minimal',
};

export function sanitizeMilitaryDoctrine(
  patch?: Partial<MilitaryDoctrineConfig> | null,
  base: MilitaryDoctrineConfig = DEFAULT_MILITARY_DOCTRINE,
): MilitaryDoctrineConfig {
  const staffingOrder: TowerStaffingOrder =
    patch?.staffingOrder === 'weakest'
      ? 'weakest'
      : patch?.staffingOrder === 'strongest'
        ? 'strongest'
        : base.staffingOrder;
  const defaultTowerFill: TowerFillPreset =
    patch?.defaultTowerFill === 'full' || patch?.defaultTowerFill === 'balanced' || patch?.defaultTowerFill === 'minimal'
      ? patch.defaultTowerFill
      : base.defaultTowerFill;
  return { staffingOrder, defaultTowerFill };
}

/** Resolve desired Swordsman/Bowman counts for a tower/fortress preset. */
export function getDesiredForTowerPreset(
  kind: BuildingType,
  preset: TowerFillPreset,
): { swordsmen: number; bowmen: number } {
  const limits = garrisonRoleLimits(kind);
  if (preset === 'full') {
    return { swordsmen: limits.maxSwordsmen, bowmen: limits.maxBowmen };
  }
  if (preset === 'balanced') {
    return {
      swordsmen: Math.max(Math.min(1, limits.maxSwordsmen), Math.ceil(limits.maxSwordsmen * 0.65)),
      bowmen: Math.max(0, Math.ceil(limits.maxBowmen * 0.5)),
    };
  }
  return {
    swordsmen: Math.min(1, limits.maxSwordsmen),
    bowmen: limits.maxSwordsmen > 0 ? 0 : Math.min(1, limits.maxBowmen),
  };
}

export interface TowerSoldierRankGroup {
  kind: 'swordsman' | 'bowman';
  rank: number;
  stationedCount: number;
  enRouteCount: number;
  totalCount: number;
  woundedCount: number;
  minHp: number;
  maxHp: number;
  attack: number;
  nextUnitId: number;
  unitIds: number[];
}

export interface TowerSoldierTransferLists {
  towerSoldiers: TowerSoldierItem[];
  castleReserveSoldiers: TowerSoldierItem[];
  towerRankGroups: TowerSoldierRankGroup[];
  castleReserveRankGroups: TowerSoldierRankGroup[];
  hasCastleSpace: boolean;
}

export interface ArmyRankBreakdownRow {
  rank: number;
  swordsmen: number;
  archers: number;
  inCastle: number;
  inTowers: number;
  wounded: number;
  total: number;
}

export interface ArmyTowerSummary {
  index: number;
  kind: BuildingType;
  x: number;
  y: number;
  constructionProgress: number;
  garrisonSwordsmen: number;
  garrisonBowmen: number;
  maxSwordsmen: number;
  maxBowmen: number;
  desiredSwordsmen: number;
  desiredBowmen: number;
  enRouteSwordsmen: number;
  enRouteBowmen: number;
  woundedCount: number;
  isUnderstaffed: boolean;
  isFull: boolean;
}

export interface ArmyOverviewSnapshot {
  towerCap: number;
  enRouteSoldiers: number;
  woundedTotal: number;
  woundedInTowers: number;
  recallableWoundedCount: number;
  rankRows: ArmyRankBreakdownRow[];
  towers: ArmyTowerSummary[];
}

export interface TowerSoldierTransferResult {
  ok: boolean;
  reason?:
    | 'invalid_building'
    | 'no_castle'
    | 'castle_full'
    | 'tower_full'
    | 'role_full'
    | 'invalid_soldier'
    | 'not_in_tower'
    | 'not_in_castle'
    | 'last_soldier';
  unitId?: number;
  territoryChanged?: boolean;
}

export interface UngarrisonMilitaryResult {
  ok: boolean;
  reason?: 'invalid_building' | 'empty' | 'last_soldier';
  unitId?: number;
  isTower?: boolean;
}

export function isMilitaryGarrisonBuilding(kind: BuildingType): boolean {
  return (
    kind === BuildingType.GuardTower ||
    kind === BuildingType.Fortress ||
    kind === BuildingType.DarkFortress ||
    kind === BuildingType.Castle
  );
}

export function isTowerBuilding(kind: BuildingType): boolean {
  return (
    kind === BuildingType.GuardTower ||
    kind === BuildingType.Fortress ||
    kind === BuildingType.DarkFortress
  );
}

function defaultDesiredForBuilding(b: BuildingData): { swordsmen: number; bowmen: number } {
  if (isTowerBuilding(b.kind)) {
    const limits = garrisonRoleLimits(b.kind);
    return {
      swordsmen: Math.max(0, Math.min(limits.maxSwordsmen, b.desiredSwordsmen ?? 1)),
      bowmen: Math.max(0, Math.min(limits.maxBowmen, b.desiredBowmen ?? 0)),
    };
  }
  return { swordsmen: 0, bowmen: 0 };
}

/** Detailed breakdown of garrisoned & en-route soldiers and morale aura for a military building. */
export function getBuildingGarrisonBreakdown(
  building: BuildingData,
  unitManager: UnitManager,
): BuildingGarrisonBreakdown {
  const limits = garrisonRoleLimits(building.kind);
  const swordsmen: Unit[] = [];
  const bowmen: Unit[] = [];
  let maxAura = 0;

  for (const uid of building.garrisonUnitIds ?? []) {
    const u = unitManager.getUnit(uid);
    if (!u || !u.isAlive() || u.garrisonBuildingIndex !== building.index) continue;
    if (u.kind === UnitKind.Swordsman) swordsmen.push(u);
    else if (u.kind === UnitKind.Bowman) bowmen.push(u);
    const aura = u.getMoraleAuraBonus();
    if (aura > maxAura) maxAura = aura;
  }

  swordsmen.sort((a, b) => b.rank - a.rank || b.hp - a.hp || a.id - b.id);
  bowmen.sort((a, b) => b.rank - a.rank || b.hp - a.hp || a.id - b.id);

  let enRouteSwordsmen = 0;
  let enRouteBowmen = 0;
  for (const u of unitManager.getAliveUnits()) {
    if (u.ownerId !== building.ownerId || u.isGarrisoned()) continue;
    if (u.garrisonTargetBuildingIndex !== building.index) continue;
    if (u.kind === UnitKind.Swordsman) enRouteSwordsmen++;
    else if (u.kind === UnitKind.Bowman) enRouteBowmen++;
  }

  const desired = defaultDesiredForBuilding(building);
  return {
    swordsmen,
    bowmen,
    total: swordsmen.length + bowmen.length,
    limits,
    desiredSwordsmen: desired.swordsmen,
    desiredBowmen: desired.bowmen,
    enRouteSwordsmen,
    enRouteBowmen,
    moraleAuraMult: 1 + maxAura,
  };
}

/** True when a building has both total and per-role garrison capacity for `unitKind`. */
export function canAcceptGarrisonSoldier(
  building: BuildingData,
  unitKind: UnitKind,
  unitManager: UnitManager,
): boolean {
  const br = getBuildingGarrisonBreakdown(building, unitManager);
  if (br.total >= br.limits.total) return false;
  if (unitKind === UnitKind.Swordsman) return br.swordsmen.length < br.limits.maxSwordsmen;
  if (unitKind === UnitKind.Bowman) return br.bowmen.length < br.limits.maxBowmen;
  return br.total < br.limits.total;
}

/** Update desired Swordsman/Bowman garrison counts for a player/AI GuardTower or Fortress. */
export function setTowerGarrisonTarget(
  economy: Economy,
  _unitManager: UnitManager,
  _map: GameMap,
  buildingIndex: number,
  ownerId: number,
  desiredSwordsmen: number,
  desiredBowmen: number,
): boolean {
  if (!Number.isFinite(desiredSwordsmen) || !Number.isFinite(desiredBowmen)) {
    return false;
  }
  const b = economy.getBuilding(buildingIndex);
  if (!b || b.ownerId !== ownerId || b.hp <= 0 || !isTowerBuilding(b.kind)) {
    return false;
  }
  const limits = garrisonRoleLimits(b.kind);
  const nextSw = Math.max(0, Math.min(limits.maxSwordsmen, Math.floor(desiredSwordsmen)));
  const nextBw = Math.max(0, Math.min(limits.maxBowmen, Math.floor(desiredBowmen)));
  if (nextSw + nextBw < MIN_MILITARY_GARRISON) {
    return false;
  }
  b.desiredSwordsmen = nextSw;
  b.desiredBowmen = nextBw;
  return true;
}

function toTowerSoldierItem(u: Unit, enRoute: boolean): TowerSoldierItem {
  return {
    id: u.id,
    kind: u.kind === UnitKind.Bowman ? 'bowman' : 'swordsman',
    rank: u.rank,
    hp: Math.max(0, Math.round(u.hp)),
    maxHp: Math.max(1, Math.round(u.getMaxHp())),
    attack: Math.round(u.getAttackDamage()),
    enRoute,
  };
}

function compareTowerSoldiers(a: TowerSoldierItem, c: TowerSoldierItem): number {
  if (a.kind !== c.kind) return a.kind === 'swordsman' ? -1 : 1;
  if (a.enRoute !== c.enRoute) return a.enRoute ? 1 : -1;
  if (a.rank !== c.rank) return c.rank - a.rank;
  if (a.hp !== c.hp) return c.hp - a.hp;
  return a.id - c.id;
}

/** Return sorted stationed/en-route soldiers for a tower/fortress and available Castle HQ reserve soldiers. */
export function getTowerSoldierTransferLists(
  building: BuildingData,
  economy: Economy,
  unitManager: UnitManager,
): TowerSoldierTransferLists {
  const towerBr = getBuildingGarrisonBreakdown(building, unitManager);
  const towerSoldiers: TowerSoldierItem[] = [
    ...towerBr.swordsmen.map((u) => toTowerSoldierItem(u, false)),
    ...towerBr.bowmen.map((u) => toTowerSoldierItem(u, false)),
  ];

  for (const u of unitManager.getAliveUnits()) {
    if (u.ownerId !== building.ownerId || u.isGarrisoned()) continue;
    if (u.garrisonTargetBuildingIndex !== building.index) continue;
    if (u.kind !== UnitKind.Swordsman && u.kind !== UnitKind.Bowman) continue;
    towerSoldiers.push(toTowerSoldierItem(u, true));
  }
  towerSoldiers.sort(compareTowerSoldiers);

  const castle = findOwnerCastle(economy, building.ownerId);
  const castleReserveSoldiers: TowerSoldierItem[] = [];
  let hasCastleSpace = false;
  if (castle) {
    const castleBr = getBuildingGarrisonBreakdown(castle, unitManager);
    hasCastleSpace = castleBr.total < castleBr.limits.total;
    castleReserveSoldiers.push(
      ...castleBr.swordsmen.map((u) => toTowerSoldierItem(u, false)),
      ...castleBr.bowmen.map((u) => toTowerSoldierItem(u, false)),
    );
    castleReserveSoldiers.sort(compareTowerSoldiers);
  }

  const towerRankGroups = buildTowerSoldierRankGroups(towerSoldiers, 'tower', towerBr.total);
  const castleReserveRankGroups = buildTowerSoldierRankGroups(castleReserveSoldiers, 'castle', 0);

  return {
    towerSoldiers,
    castleReserveSoldiers,
    towerRankGroups,
    castleReserveRankGroups,
    hasCastleSpace,
  };
}

/** Send one exact soldier stationed in (or marching to) a GuardTower/Fortress back to the Castle HQ. */
export function sendTowerSoldierToCastle(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  buildingIndex: number,
  ownerId: number,
  unitId: number,
): TowerSoldierTransferResult {
  const b = economy.getBuilding(buildingIndex);
  if (!b || b.ownerId !== ownerId || b.hp <= 0 || b.constructionProgress < 1.0 || !isTowerBuilding(b.kind)) {
    return { ok: false, reason: 'invalid_building' };
  }
  const castle = findOwnerCastle(economy, ownerId);
  if (!castle) {
    return { ok: false, reason: 'no_castle' };
  }
  const soldier = unitManager.getUnit(unitId);
  if (
    !soldier ||
    !soldier.isAlive() ||
    soldier.ownerId !== ownerId ||
    (soldier.kind !== UnitKind.Swordsman && soldier.kind !== UnitKind.Bowman)
  ) {
    return { ok: false, reason: 'invalid_soldier' };
  }

  const isGarrisonedInTower =
    soldier.garrisonBuildingIndex === b.index && Boolean(b.garrisonUnitIds?.includes(soldier.id));
  const isEnRouteToTower =
    !soldier.isGarrisoned() && soldier.garrisonTargetBuildingIndex === b.index;
  if (!isGarrisonedInTower && !isEnRouteToTower) {
    return { ok: false, reason: 'not_in_tower' };
  }

  // Capture breakdown before mutating so last-soldier & desired counts stay synchronized
  const br = getBuildingGarrisonBreakdown(b, unitManager);
  if (isGarrisonedInTower && br.total <= MIN_MILITARY_GARRISON) {
    return { ok: false, reason: 'last_soldier' };
  }
  if (!canAcceptGarrisonSoldier(castle, soldier.kind, unitManager)) {
    return { ok: false, reason: 'castle_full' };
  }

  let territoryChanged = false;

  if (isGarrisonedInTower) {
    economy.ungarrisonUnit(b.index, soldier.id);
    soldier.ungarrison();
    const drop = resolveDoorwayDropTile(map, b.x, b.y, false, getBuildingFootprintRadius(b.kind));
    soldier.x = drop.x;
    soldier.y = drop.y;
    territoryChanged = true;
  }

  soldier.homeBuildingIndex = castle.index;
  soldier.garrisonTargetBuildingIndex = castle.index;
  soldier.isReturningToGarrison = true;
  unitManager.moveUnitTo(soldier.id, castle.x, castle.y, map);

  let nextDesSw = br.desiredSwordsmen;
  let nextDesBw = br.desiredBowmen;
  if (soldier.kind === UnitKind.Swordsman) {
    const rem = Math.max(0, br.swordsmen.length + br.enRouteSwordsmen - 1);
    nextDesSw = Math.min(br.desiredSwordsmen, rem);
  } else {
    const rem = Math.max(0, br.bowmen.length + br.enRouteBowmen - 1);
    nextDesBw = Math.min(br.desiredBowmen, rem);
  }

  const remStationedSwords =
    br.swordsmen.length - (isGarrisonedInTower && soldier.kind === UnitKind.Swordsman ? 1 : 0);
  const remStationedBows =
    br.bowmen.length - (isGarrisonedInTower && soldier.kind === UnitKind.Bowman ? 1 : 0);
  const remStationedTotal = remStationedSwords + remStationedBows;
  if (remStationedTotal >= MIN_MILITARY_GARRISON && nextDesSw + nextDesBw < MIN_MILITARY_GARRISON) {
    if (remStationedSwords > 0) nextDesSw = MIN_MILITARY_GARRISON;
    else if (remStationedBows > 0) nextDesBw = MIN_MILITARY_GARRISON;
    else nextDesSw = MIN_MILITARY_GARRISON;
  }
  b.desiredSwordsmen = nextDesSw;
  b.desiredBowmen = nextDesBw;

  return { ok: true, unitId: soldier.id, territoryChanged };
}

/** Summon one exact soldier from the owner's Castle HQ reserve into a GuardTower/Fortress. */
export function callCastleSoldierToTower(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  buildingIndex: number,
  ownerId: number,
  unitId: number,
): TowerSoldierTransferResult {
  const b = economy.getBuilding(buildingIndex);
  if (!b || b.ownerId !== ownerId || b.hp <= 0 || b.constructionProgress < 1.0 || !isTowerBuilding(b.kind)) {
    return { ok: false, reason: 'invalid_building' };
  }
  const castle = findOwnerCastle(economy, ownerId);
  if (!castle) {
    return { ok: false, reason: 'no_castle' };
  }
  const soldier = unitManager.getUnit(unitId);
  if (
    !soldier ||
    !soldier.isAlive() ||
    soldier.ownerId !== ownerId ||
    (soldier.kind !== UnitKind.Swordsman && soldier.kind !== UnitKind.Bowman)
  ) {
    return { ok: false, reason: 'invalid_soldier' };
  }

  const isInCastle =
    soldier.garrisonBuildingIndex === castle.index && Boolean(castle.garrisonUnitIds?.includes(soldier.id));
  if (!isInCastle) {
    return { ok: false, reason: 'not_in_castle' };
  }

  const br = getBuildingGarrisonBreakdown(b, unitManager);
  if (br.total + br.enRouteSwordsmen + br.enRouteBowmen >= br.limits.total) {
    return { ok: false, reason: 'tower_full' };
  }
  if (soldier.kind === UnitKind.Swordsman) {
    if (br.swordsmen.length + br.enRouteSwordsmen >= br.limits.maxSwordsmen) {
      return { ok: false, reason: 'role_full' };
    }
  } else {
    if (br.bowmen.length + br.enRouteBowmen >= br.limits.maxBowmen) {
      return { ok: false, reason: 'role_full' };
    }
  }

  economy.ungarrisonUnit(castle.index, soldier.id);
  soldier.ungarrison();
  const drop = resolveDoorwayDropTile(map, castle.x, castle.y, false, getBuildingFootprintRadius(castle.kind));
  soldier.x = drop.x;
  soldier.y = drop.y;
  soldier.homeBuildingIndex = b.index;
  soldier.garrisonTargetBuildingIndex = b.index;
  soldier.isReturningToGarrison = false;
  soldier.stance = UnitStance.Defensive;
  walkSoldierToBuildingDoor(soldier, b, unitManager, map);

  if (soldier.kind === UnitKind.Swordsman) {
    b.desiredSwordsmen = Math.min(
      br.limits.maxSwordsmen,
      Math.max(br.desiredSwordsmen, br.swordsmen.length + br.enRouteSwordsmen + 1),
    );
    b.desiredBowmen = br.desiredBowmen;
  } else {
    b.desiredBowmen = Math.min(
      br.limits.maxBowmen,
      Math.max(br.desiredBowmen, br.bowmen.length + br.enRouteBowmen + 1),
    );
    b.desiredSwordsmen = br.desiredSwordsmen;
  }

  return { ok: true, unitId: soldier.id, territoryChanged: true };
}

/** Withdraw one garrisoned soldier from a military/garrison building while always keeping >= 1 inside. */
export function ungarrisonMilitaryBuilding(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  buildingIndex: number,
  ownerId: number,
): UngarrisonMilitaryResult {
  const b = economy.getBuilding(buildingIndex);
  if (!b || b.ownerId !== ownerId || b.hp <= 0 || b.destructionTimer !== null) {
    return { ok: false, reason: 'invalid_building' };
  }

  const liveIds = (b.garrisonUnitIds ?? []).filter((id) => {
    const u = unitManager.getUnit(id);
    return Boolean(u && u.isAlive() && u.garrisonBuildingIndex === b.index);
  });
  if (liveIds.length === 0) {
    return { ok: false, reason: 'empty' };
  }
  if (liveIds.length <= MIN_MILITARY_GARRISON) {
    return { ok: false, reason: 'last_soldier' };
  }

  const unitId = liveIds[liveIds.length - 1];
  if (!economy.ungarrisonUnit(b.index, unitId)) {
    return { ok: false, reason: 'invalid_building' };
  }

  const soldier = unitManager.getUnit(unitId);
  if (soldier && soldier.isAlive()) {
    soldier.ungarrison();
    const drop = resolveDoorwayDropTile(map, b.x, b.y, false, getBuildingFootprintRadius(b.kind));
    soldier.x = drop.x;
    soldier.y = drop.y;
    soldier.state = UnitState.Idle;
  }

  return { ok: true, unitId, isTower: isTowerBuilding(b.kind) };
}

/** Plan a Settlers II assault from nearby friendly towers/castles, always keeping >= 1 defender per source. */
export function planTowerAssault(
  economy: Economy,
  unitManager: UnitManager,
  diplomacy: DiplomacyManager,
  attackerOwnerId: number,
  targetBuildingIndex: number,
): TowerAssaultPlan {
  const target = economy.getBuilding(targetBuildingIndex);
  if (!target || target.hp <= 0 || target.destructionTimer !== null || !diplomacy.isHostile(attackerOwnerId, target.ownerId)) {
    return { targetBuildingIndex, maxAttackers: 0, sourceTowerCount: 0, sources: [] };
  }

  const sources: AssaultSourceContribution[] = [];
  let nearestTowerIdx: number | null = null;
  let nearestTowerSwordsmen = 0;
  let nearestTowerDist = Infinity;
  for (const b of economy.buildings) {
    if (b.ownerId !== attackerOwnerId || b.hp <= 0 || b.constructionProgress < 1.0) continue;
    if (!isMilitaryGarrisonBuilding(b.kind)) continue;
    const dist = Math.hypot(b.x - target.x, b.y - target.y);
    if (dist > TOWER_ASSAULT_RANGE) continue;
    const br = getBuildingGarrisonBreakdown(b, unitManager);
    if (isTowerBuilding(b.kind) && dist < nearestTowerDist) {
      nearestTowerDist = dist;
      nearestTowerIdx = b.index;
      nearestTowerSwordsmen = br.swordsmen.length;
    }
    // Always preserve at least 1 defender inside every attacking tower/castle
    const avail = Math.max(0, Math.min(br.swordsmen.length, br.total - 1));
    if (avail <= 0) continue;
    sources.push({
      buildingIndex: b.index,
      kind: b.kind,
      x: b.x,
      y: b.y,
      availableSwordsmen: avail,
    });
  }

  sources.sort(
    (a, b) =>
      Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y),
  );
  const maxAttackers = sources.reduce((sum, s) => sum + s.availableSwordsmen, 0);
  return {
    targetBuildingIndex,
    maxAttackers,
    sourceTowerCount: sources.length,
    sources,
    nearestFriendlyTowerIndex: nearestTowerIdx,
    nearestFriendlyTowerSwordsmen: nearestTowerSwordsmen,
  };
}

/** Dispatch Swordsmen from nearby friendly towers/castles toward an enemy military building. */
export function launchTowerAssault(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  diplomacy: DiplomacyManager,
  attackerOwnerId: number,
  targetBuildingIndex: number,
  requestedCount: number,
): TowerAssaultResult {
  const target = economy.getBuilding(targetBuildingIndex);
  if (!target || target.hp <= 0 || target.destructionTimer !== null) {
    return { ok: false, dispatchedCount: 0, sourceTowerCount: 0 };
  }
  const plan = planTowerAssault(economy, unitManager, diplomacy, attackerOwnerId, targetBuildingIndex);
  const toSend = Math.max(0, Math.min(Math.floor(requestedCount), plan.maxAttackers));
  if (toSend <= 0) {
    return { ok: false, dispatchedCount: 0, sourceTowerCount: plan.sourceTowerCount };
  }

  const approachTiles = findBuildingPerimeterTiles(
    map,
    target.x,
    target.y,
    toSend,
    plan.sources[0]?.x,
    plan.sources[0]?.y,
  );
  let dispatched = 0;
  const usedSources = new Set<number>();

  for (const srcInfo of plan.sources) {
    if (dispatched >= toSend) break;
    const src = economy.getBuilding(srcInfo.buildingIndex);
    if (!src) continue;
    const br = getBuildingGarrisonBreakdown(src, unitManager);
    const take = Math.min(
      toSend - dispatched,
      srcInfo.availableSwordsmen,
      Math.max(0, br.total - MIN_MILITARY_GARRISON),
    );

    for (let i = 0; i < take; i++) {
      const soldier = br.swordsmen[i];
      if (!soldier) break;
      economy.ungarrisonUnit(src.index, soldier.id);
      soldier.ungarrison();
      const drop = resolveDoorwayDropTile(map, src.x, src.y, false, getBuildingFootprintRadius(src.kind));
      soldier.x = drop.x;
      soldier.y = drop.y;
      soldier.homeBuildingIndex = src.index;
      soldier.assaultTargetBuildingIndex = target.index;
      soldier.duelPartnerId = null;
      soldier.duelBuildingIndex = null;
      soldier.isReturningToGarrison = false;
      soldier.attackBuildingIndex = null;
      soldier.stance = UnitStance.Aggressive;
      const dest = approachTiles[dispatched % approachTiles.length];
      unitManager.moveUnitTo(soldier.id, dest.x, dest.y, map);
      usedSources.add(src.index);
      dispatched++;
    }
  }

  return {
    ok: dispatched > 0,
    dispatchedCount: dispatched,
    sourceTowerCount: usedSources.size,
  };
}

function findOwnerCastle(economy: Economy, ownerId: number): BuildingData | null {
  return (
    economy.buildings.find(
      (b) =>
        b.ownerId === ownerId &&
        b.kind === BuildingType.Castle &&
        b.hp > 0 &&
        b.destructionTimer === null &&
        b.constructionProgress >= 1.0,
    ) ?? null
  );
}

function getEffectiveEnRouteCounts(
  building: BuildingData,
  unitManager: UnitManager,
  excludeUnitId?: number,
): { br: BuildingGarrisonBreakdown; enRouteSw: number; enRouteBw: number } {
  const br = getBuildingGarrisonBreakdown(building, unitManager);
  let enRouteSw = br.enRouteSwordsmen;
  let enRouteBw = br.enRouteBowmen;
  if (excludeUnitId !== undefined) {
    const excluded = unitManager.getUnit(excludeUnitId);
    if (
      excluded &&
      excluded.isAlive() &&
      !excluded.isGarrisoned() &&
      excluded.ownerId === building.ownerId &&
      excluded.garrisonTargetBuildingIndex === building.index
    ) {
      if (excluded.kind === UnitKind.Swordsman) enRouteSw = Math.max(0, enRouteSw - 1);
      else if (excluded.kind === UnitKind.Bowman) enRouteBw = Math.max(0, enRouteBw - 1);
    }
  }
  return { br, enRouteSw, enRouteBw };
}

function canAcceptGarrisonWithEnRoute(
  building: BuildingData,
  unitKind: UnitKind,
  unitManager: UnitManager,
  excludeUnitId?: number,
): boolean {
  const { br, enRouteSw, enRouteBw } = getEffectiveEnRouteCounts(building, unitManager, excludeUnitId);
  if (br.total + enRouteSw + enRouteBw >= br.limits.total) return false;
  if (unitKind === UnitKind.Swordsman) return br.swordsmen.length + enRouteSw < br.limits.maxSwordsmen;
  if (unitKind === UnitKind.Bowman) return br.bowmen.length + enRouteBw < br.limits.maxBowmen;
  return true;
}

function isValidFriendlyMilitaryBuilding(
  b: BuildingData | undefined | null,
  ownerId: number,
  excludeBuildingIndex?: number,
): b is BuildingData {
  return Boolean(
    b &&
      b.ownerId === ownerId &&
      b.hp > 0 &&
      b.destructionTimer === null &&
      b.constructionProgress >= 1.0 &&
      isMilitaryGarrisonBuilding(b.kind) &&
      b.index !== excludeBuildingIndex,
  );
}

function towerWantsUnitKind(
  tower: BuildingData,
  unitKind: UnitKind,
  unitManager: UnitManager,
  excludeUnitId?: number,
): boolean {
  if (tower.kind === BuildingType.Castle) return true;
  const { br, enRouteSw, enRouteBw } = getEffectiveEnRouteCounts(tower, unitManager, excludeUnitId);
  if (unitKind === UnitKind.Swordsman) return br.swordsmen.length + enRouteSw < br.desiredSwordsmen;
  if (unitKind === UnitKind.Bowman) return br.bowmen.length + enRouteBw < br.desiredBowmen;
  return true;
}

function collectReturnGarrisonCandidates(
  unit: Unit,
  economy: Economy,
  unitManager: UnitManager,
  excludeBuildingIndex?: number,
  excludedIndices?: ReadonlySet<number>,
): BuildingData[] {
  const candidates: BuildingData[] = [];
  const seen = new Set<number>();
  const isExcluded = (b: BuildingData | undefined | null): boolean =>
    Boolean(b && (b.index === excludeBuildingIndex || excludedIndices?.has(b.index)));
  const pushUnique = (b: BuildingData | undefined | null): void => {
    if (!b || seen.has(b.index) || isExcluded(b)) return;
    seen.add(b.index);
    candidates.push(b);
  };

  const home =
    unit.homeBuildingIndex !== null ? economy.getBuilding(unit.homeBuildingIndex) : undefined;
  const homeValid =
    isValidFriendlyMilitaryBuilding(home, unit.ownerId, excludeBuildingIndex) &&
    !excludedIndices?.has(home.index) &&
    canAcceptGarrisonWithEnRoute(home, unit.kind, unitManager, unit.id);
  const castle = findOwnerCastle(economy, unit.ownerId);
  const castleValid =
    isValidFriendlyMilitaryBuilding(castle, unit.ownerId, excludeBuildingIndex) &&
    !excludedIndices?.has(castle.index) &&
    canAcceptGarrisonWithEnRoute(castle, unit.kind, unitManager, unit.id);

  // Priority 1: source home tower (when it still desires this role) or Castle
  if (homeValid && towerWantsUnitKind(home, unit.kind, unitManager, unit.id)) {
    pushUnique(home);
  }
  // Priority 2: owner Castle HQ
  if (castleValid) {
    pushUnique(castle);
  }
  // Priority 3: home tower even above desired cap if Castle is full/missing, then closest friendly military building
  if (homeValid) {
    pushUnique(home);
  }
  const others = economy.buildings
    .filter(
      (b) =>
        !seen.has(b.index) &&
        !isExcluded(b) &&
        isValidFriendlyMilitaryBuilding(b, unit.ownerId, excludeBuildingIndex) &&
        canAcceptGarrisonWithEnRoute(b, unit.kind, unitManager, unit.id),
    )
    .sort((a, c) => Math.hypot(a.x - unit.x, a.y - unit.y) - Math.hypot(c.x - unit.x, c.y - unit.y));
  for (const b of others) {
    pushUnique(b);
  }

  return candidates;
}

function findReturnGarrisonBuilding(
  unit: Unit,
  economy: Economy,
  unitManager: UnitManager,
  excludeBuildingIndex?: number,
  excludedIndices?: ReadonlySet<number>,
): BuildingData | null {
  return (
    collectReturnGarrisonCandidates(unit, economy, unitManager, excludeBuildingIndex, excludedIndices)[0] ??
    null
  );
}

function isAtBuildingDoorway(unit: Unit, building: BuildingData, map: GameMap): boolean {
  const radius = getBuildingFootprintRadius(building.kind);
  const door = resolveDoorwayDropTile(map, building.x, building.y, false, radius);
  if (Math.hypot(unit.x - door.x, unit.y - door.y) <= 0.75) {
    return true;
  }
  // Fallback arrival ONLY when the soldier was explicitly routed to building center
  // (e.g., canonical front doorway was blocked and Pathfinder routed to a side perimeter tile)
  // and has finished walking right up to the building's outer perimeter.
  const atBuildingEdge =
    Math.abs(unit.x - building.x) <= radius + 1.35 &&
    Math.abs(unit.y - building.y) <= radius + 1.35;
  return (
    atBuildingEdge &&
    unit.targetX === building.x &&
    unit.targetY === building.y &&
    (!unit.path || unit.path.isEmpty())
  );
}

function walkSoldierToBuildingDoor(
  unit: Unit,
  building: BuildingData,
  unitManager: UnitManager,
  map: GameMap,
): boolean {
  const door = resolveDoorwayDropTile(
    map,
    building.x,
    building.y,
    false,
    getBuildingFootprintRadius(building.kind),
  );
  if (unitManager.moveUnitTo(unit.id, door.x, door.y, map)) {
    return true;
  }
  return unitManager.moveUnitTo(unit.id, building.x, building.y, map);
}

function routeSoldierToReturnGarrison(
  unit: Unit,
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  excludeBuildingIndex?: number,
): { garrisoned: boolean; moved: boolean } {
  unit.assaultTargetBuildingIndex = null;
  unit.duelPartnerId = null;
  unit.duelBuildingIndex = null;
  unit.attackTargetId = null;
  unit.attackBuildingIndex = null;
  unit.attackMoveTarget = null;
  unit.patrolRoute = null;
  unit.garrisonCooldownTicks = 0;
  unit.stance = UnitStance.Defensive;

  const candidates = collectReturnGarrisonCandidates(unit, economy, unitManager, excludeBuildingIndex);
  for (const dest of candidates) {
    if (isAtBuildingDoorway(unit, dest, map)) {
      if (economy.garrisonUnit(dest.index, unit.id)) {
        unit.garrison(dest.index);
        unit.x = dest.x;
        unit.y = dest.y;
        return { garrisoned: true, moved: false };
      }
      continue;
    }
    if (walkSoldierToBuildingDoor(unit, dest, unitManager, map)) {
      unit.garrisonTargetBuildingIndex = dest.index;
      unit.isReturningToGarrison = true;
      return { garrisoned: false, moved: true };
    }
  }

  unit.garrisonTargetBuildingIndex = null;
  unit.isReturningToGarrison = false;
  unit.garrisonCooldownTicks = 20;
  unit.state = UnitState.Idle;
  return { garrisoned: false, moved: false };
}

function canUnitsEngage(map: GameMap, a: Unit, b: Unit): boolean {
  if (Math.hypot(a.x - b.x, a.y - b.y) <= Math.max(a.getAttackRange(), b.getAttackRange())) {
    return true;
  }
  const ax = Math.floor(a.x);
  const ay = Math.floor(a.y);
  const bx = Math.floor(b.x);
  const by = Math.floor(b.y);
  const aTileOk = Pathfinder.isPassableFor(map, ax, ay, a.kind) || map.isBlockedByBuilding(ax, ay);
  const bTileOk = Pathfinder.isPassableFor(map, bx, by, b.kind) || map.isBlockedByBuilding(bx, by);
  if (!aTileOk || !bTileOk) return false;
  if (ax === bx && ay === by) return true;
  return Pathfinder.findPathForUnit(map, { x: ax, y: ay }, { x: bx, y: by }, a.kind) !== undefined;
}

function findNearestUnderstaffedTower(
  economy: Economy,
  unitManager: UnitManager,
  source: BuildingData,
  kind: UnitKind.Swordsman | UnitKind.Bowman,
  alive: Unit[],
  pausedIndices: ReadonlySet<number>,
): BuildingData | null {
  let best: BuildingData | null = null;
  let bestDist = Infinity;
  for (const t of economy.buildings) {
    if (
      t.index === source.index ||
      t.ownerId !== source.ownerId ||
      t.hp <= 0 ||
      t.destructionTimer != null ||
      t.constructionProgress < 1.0 ||
      !isTowerBuilding(t.kind)
    ) {
      continue;
    }
    if (pausedIndices.has(t.index)) continue;
    const hasActiveDuelist = alive.some(
      (u) => u.ownerId === t.ownerId && u.duelBuildingIndex === t.index && !u.isGarrisoned(),
    );
    if (hasActiveDuelist) continue;
    if (!canAcceptGarrisonSoldier(t, kind, unitManager)) continue;
    const br = getBuildingGarrisonBreakdown(t, unitManager);
    const short =
      kind === UnitKind.Swordsman
        ? br.swordsmen.length + br.enRouteSwordsmen < br.desiredSwordsmen
        : br.bowmen.length + br.enRouteBowmen < br.desiredBowmen;
    if (!short) continue;
    const d = Math.hypot(t.x - source.x, t.y - source.y);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

function dispatchSoldierBetweenBuildings(
  source: BuildingData,
  soldier: Unit,
  target: BuildingData,
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  isReturningToGarrison = false,
): void {
  economy.ungarrisonUnit(source.index, soldier.id);
  soldier.ungarrison();
  const drop = resolveDoorwayDropTile(map, source.x, source.y, false, getBuildingFootprintRadius(source.kind));
  soldier.x = drop.x;
  soldier.y = drop.y;
  soldier.homeBuildingIndex = target.index;
  soldier.garrisonTargetBuildingIndex = target.index;
  soldier.isReturningToGarrison = isReturningToGarrison;
  soldier.stance = UnitStance.Defensive;
  walkSoldierToBuildingDoor(soldier, target, unitManager, map);
}

function pickSoldierByDoctrine(pool: Unit[], order: TowerStaffingOrder): Unit | null {
  if (pool.length === 0) return null;
  const healthy = pool.filter((u) => u.hp >= u.getMaxHp());
  const candidates = healthy.length > 0 ? healthy : pool;
  return order === 'weakest' ? candidates[candidates.length - 1] : candidates[0];
}

function dispatchFromNearestReserve(
  kind: UnitKind.Swordsman | UnitKind.Bowman,
  target: BuildingData,
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  alive: Unit[],
  pausedIndices: ReadonlySet<number>,
  staffingOrder: TowerStaffingOrder = 'strongest',
): boolean {
  const candidates: Array<{ source: BuildingData; soldier: Unit; dist: number }> = [];
  for (const src of economy.buildings) {
    if (
      src.index === target.index ||
      src.ownerId !== target.ownerId ||
      src.hp <= 0 ||
      src.destructionTimer != null ||
      src.constructionProgress < 1.0
    ) {
      continue;
    }
    if (src.kind === BuildingType.Castle) {
      const br = getBuildingGarrisonBreakdown(src, unitManager);
      const pool = kind === UnitKind.Swordsman ? br.swordsmen : br.bowmen;
      const soldier = pickSoldierByDoctrine(pool, staffingOrder);
      if (soldier) {
        candidates.push({
          source: src,
          soldier,
          dist: Math.hypot(src.x - target.x, src.y - target.y),
        });
      }
      continue;
    }
    if (!isTowerBuilding(src.kind)) continue;
    if (pausedIndices.has(src.index)) continue;
    const hasActiveDuelist = alive.some(
      (u) => u.ownerId === src.ownerId && u.duelBuildingIndex === src.index && !u.isGarrisoned(),
    );
    if (hasActiveDuelist) continue;

    const br = getBuildingGarrisonBreakdown(src, unitManager);
    if (br.total <= MIN_MILITARY_GARRISON) continue;
    const minFallbackBowmen = br.swordsmen.length === 0 && br.desiredSwordsmen > 0 ? 1 : 0;
    const effectiveDesiredBowmen = Math.max(br.desiredBowmen, minFallbackBowmen);
    const hasSurplus =
      kind === UnitKind.Swordsman
        ? br.swordsmen.length > br.desiredSwordsmen
        : br.bowmen.length > effectiveDesiredBowmen;
    if (!hasSurplus) continue;
    const pool = kind === UnitKind.Swordsman ? br.swordsmen : br.bowmen;
    const soldier = pickSoldierByDoctrine(pool, staffingOrder);
    if (soldier) {
      candidates.push({
        source: src,
        soldier,
        dist: Math.hypot(src.x - target.x, src.y - target.y),
      });
    }
  }

  candidates.sort((a, b) => a.dist - b.dist);
  const pick = candidates[0];
  if (!pick) return false;
  dispatchSoldierBetweenBuildings(pick.source, pick.soldier, target, economy, unitManager, map, false);
  return true;
}

function dispatchEmergencyRebalanceFromRearTower(
  preferredKind: UnitKind.Swordsman | UnitKind.Bowman,
  target: BuildingData,
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  alive: Unit[],
  pausedIndices: ReadonlySet<number>,
  staffingOrder: TowerStaffingOrder = 'strongest',
): boolean {
  const castle = findOwnerCastle(economy, target.ownerId);
  const hostileBuildings = economy.buildings.filter(
    (hb) =>
      hb.hp > 0 &&
      hb.destructionTimer == null &&
      hb.ownerId !== 0 &&
      hb.ownerId !== target.ownerId,
  );
  const candidates: Array<{
    source: BuildingData;
    soldier: Unit;
    total: number;
    safetyScore: number;
    dist: number;
  }> = [];

  for (const src of economy.buildings) {
    if (
      src.index === target.index ||
      src.ownerId !== target.ownerId ||
      src.hp <= 0 ||
      src.destructionTimer != null ||
      src.constructionProgress < 1.0 ||
      !isTowerBuilding(src.kind)
    ) {
      continue;
    }
    if (pausedIndices.has(src.index)) continue;
    const hasActiveDuelist = alive.some(
      (u) => u.ownerId === src.ownerId && u.duelBuildingIndex === src.index && !u.isGarrisoned(),
    );
    if (hasActiveDuelist) continue;
    const hasNearbyHostile = alive.some(
      (u) =>
        u.ownerId !== 0 &&
        u.ownerId !== src.ownerId &&
        u.canFight() &&
        !u.isGarrisoned() &&
        Math.hypot(u.x - src.x, u.y - src.y) <= TOWER_CONTEST_RADIUS,
    );
    if (hasNearbyHostile) continue;

    const br = getBuildingGarrisonBreakdown(src, unitManager);
    if (br.total <= MIN_MILITARY_GARRISON) continue;
    const primaryPool = preferredKind === UnitKind.Swordsman ? br.swordsmen : br.bowmen;
    const fallbackPool = br.swordsmen.length > 0 ? br.swordsmen : br.bowmen;
    const soldier =
      pickSoldierByDoctrine(primaryPool, staffingOrder) ??
      pickSoldierByDoctrine(fallbackPool, staffingOrder);
    if (!soldier) continue;
    const safetyScore =
      hostileBuildings.length > 0
        ? Math.min(...hostileBuildings.map((hb) => Math.hypot(src.x - hb.x, src.y - hb.y)))
        : castle
          ? -Math.hypot(src.x - castle.x, src.y - castle.y)
          : 0;
    candidates.push({
      source: src,
      soldier,
      total: br.total,
      safetyScore,
      dist: Math.hypot(src.x - target.x, src.y - target.y),
    });
  }

  candidates.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (b.safetyScore !== a.safetyScore) return b.safetyScore - a.safetyScore;
    return a.dist - b.dist;
  });
  const pick = candidates[0];
  if (!pick) return false;
  dispatchSoldierBetweenBuildings(pick.source, pick.soldier, target, economy, unitManager, map, false);
  return true;
}

/** Auto-staff GuardTowers/Fortresses from nearest friendly surplus or Castle and keep idle soldiers garrisoned. */
export function tickTowerStaffing(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  _tick: number,
  autoGarrisonPausedUntil?: ReadonlyMap<number, number>,
  currentTick = 0,
  ownerDoctrines?: Readonly<Record<number, MilitaryDoctrineConfig>>,
  skipTowerStaffingOwners?: ReadonlySet<number>,
): boolean {
  let territoryChanged = false;
  const alive = unitManager.getAliveUnits();
  const pausedIndices = new Set<number>();
  if (autoGarrisonPausedUntil) {
    for (const [bIdx, untilTick] of autoGarrisonPausedUntil) {
      if (untilTick > currentTick) pausedIndices.add(bIdx);
    }
  }

  // 1. Fulfill desired Swordsmen/Bowmen targets on every completed GuardTower/Fortress
  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.constructionProgress < 1.0 || !isTowerBuilding(b.kind)) continue;
    if (skipTowerStaffingOwners?.has(b.ownerId)) continue;
    const doctrine = sanitizeMilitaryDoctrine(ownerDoctrines?.[b.ownerId]);
    if (b.desiredSwordsmen === undefined && b.desiredBowmen === undefined) {
      const def = getDesiredForTowerPreset(b.kind, doctrine.defaultTowerFill);
      b.desiredSwordsmen = def.swordsmen;
      b.desiredBowmen = def.bowmen;
    }
    if (pausedIndices.has(b.index)) continue;
    const hasActiveDuelist = alive.some(
      (u) => u.ownerId === b.ownerId && u.duelBuildingIndex === b.index && !u.isGarrisoned(),
    );
    if (hasActiveDuelist) continue;

    const br = getBuildingGarrisonBreakdown(b, unitManager);
    const castle = findOwnerCastle(economy, b.ownerId);

    const dispatchLooseFallback = (preferKind: UnitKind.Swordsman | UnitKind.Bowman | 'any'): boolean => {
      const candidates = alive
        .filter(
          (u) =>
            u.ownerId === b.ownerId &&
            !u.isGarrisoned() &&
            u.isIdle() &&
            u.garrisonTargetBuildingIndex === null &&
            u.assaultTargetBuildingIndex === null &&
            u.duelPartnerId === null &&
            u.duelBuildingIndex === null &&
            u.attackTargetId === null &&
            u.attackBuildingIndex === null &&
            u.patrolRoute === null &&
            u.attackMoveTarget === null &&
            u.garrisonCooldownTicks <= 0 &&
            (preferKind === 'any' ? u.canFight() : u.kind === preferKind),
        )
        .sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
      const g = candidates[0];
      if (!g) return false;
      if (isAtBuildingDoorway(g, b, map)) {
        if (economy.garrisonUnit(b.index, g.id)) {
          g.garrison(b.index);
          g.x = b.x;
          g.y = b.y;
          territoryChanged = true;
          return true;
        }
        return false;
      }
      if (walkSoldierToBuildingDoor(g, b, unitManager, map)) {
        g.homeBuildingIndex = b.index;
        g.garrisonTargetBuildingIndex = b.index;
        g.isReturningToGarrison = false;
        g.stance = UnitStance.Defensive;
        return true;
      }
      return false;
    };

    // Pull missing Swordsmen from nearest surplus tower/Fortress or Castle (fallback to loose idle soldier or Bowman if empty)
    if (br.swordsmen.length + br.enRouteSwordsmen < br.desiredSwordsmen) {
      let dispatched = dispatchFromNearestReserve(
        UnitKind.Swordsman,
        b,
        economy,
        unitManager,
        map,
        alive,
        pausedIndices,
        doctrine.staffingOrder,
      );
      if (!dispatched) {
        dispatched = dispatchLooseFallback(UnitKind.Swordsman);
      }
      if (!dispatched && br.total === 0 && br.enRouteBowmen === 0 && br.desiredBowmen === 0) {
        const bwFromReserve = dispatchFromNearestReserve(
          UnitKind.Bowman,
          b,
          economy,
          unitManager,
          map,
          alive,
          pausedIndices,
          doctrine.staffingOrder,
        );
        if (!bwFromReserve) {
          dispatched = dispatchLooseFallback('any');
        } else {
          dispatched = true;
        }
      }
      if (
        !dispatched &&
        br.total === 0 &&
        br.enRouteSwordsmen === 0 &&
        br.enRouteBowmen === 0
      ) {
        dispatchEmergencyRebalanceFromRearTower(
          UnitKind.Swordsman,
          b,
          economy,
          unitManager,
          map,
          alive,
          pausedIndices,
          doctrine.staffingOrder,
        );
      }
    }

    // Pull missing Bowmen from nearest surplus tower/Fortress or Castle (fallback to loose idle Bowman)
    if (br.bowmen.length + br.enRouteBowmen < br.desiredBowmen) {
      let dispatched = dispatchFromNearestReserve(
        UnitKind.Bowman,
        b,
        economy,
        unitManager,
        map,
        alive,
        pausedIndices,
        doctrine.staffingOrder,
      );
      if (!dispatched) {
        dispatched = dispatchLooseFallback(UnitKind.Bowman);
      }
      if (
        !dispatched &&
        br.total === 0 &&
        br.enRouteSwordsmen === 0 &&
        br.enRouteBowmen === 0
      ) {
        dispatchEmergencyRebalanceFromRearTower(
          UnitKind.Bowman,
          b,
          economy,
          unitManager,
          map,
          alive,
          pausedIndices,
          doctrine.staffingOrder,
        );
      }
    }

    let stationedTotal = br.total;
    // Release excess Swordsmen to nearest understaffed forward tower first, else Castle (never leave empty)
    if (br.swordsmen.length > br.desiredSwordsmen && stationedTotal > MIN_MILITARY_GARRISON) {
      const forwardTarget = findNearestUnderstaffedTower(
        economy,
        unitManager,
        b,
        UnitKind.Swordsman,
        alive,
        pausedIndices,
      );
      const dest = forwardTarget ?? castle;
      if (dest) {
        const excess =
          doctrine.staffingOrder === 'weakest'
            ? br.swordsmen[0]
            : br.swordsmen[br.swordsmen.length - 1];
        dispatchSoldierBetweenBuildings(
          b,
          excess,
          dest,
          economy,
          unitManager,
          map,
          dest.kind === BuildingType.Castle,
        );
        stationedTotal--;
        territoryChanged = true;
      }
    }

    // Release excess Bowmen to nearest understaffed forward tower first, else Castle
    // (preserve 1 fallback Bowman while a tower still wants Swordsmen and has 0 Swordsmen stationed)
    const minFallbackBowmen =
      br.swordsmen.length === 0 && br.desiredSwordsmen > 0 ? 1 : 0;
    const effectiveDesiredBowmen = Math.max(br.desiredBowmen, minFallbackBowmen);
    if (br.bowmen.length > effectiveDesiredBowmen && stationedTotal > MIN_MILITARY_GARRISON) {
      const forwardTarget = findNearestUnderstaffedTower(
        economy,
        unitManager,
        b,
        UnitKind.Bowman,
        alive,
        pausedIndices,
      );
      const dest = forwardTarget ?? castle;
      if (dest) {
        const excess =
          doctrine.staffingOrder === 'weakest'
            ? br.bowmen[0]
            : br.bowmen[br.bowmen.length - 1];
        dispatchSoldierBetweenBuildings(
          b,
          excess,
          dest,
          economy,
          unitManager,
          map,
          dest.kind === BuildingType.Castle,
        );
        stationedTotal--;
        territoryChanged = true;
      }
    }
  }

  // 2. Advance soldiers marching into a garrison target
  for (const u of alive) {
    if (u.isGarrisoned() || u.garrisonTargetBuildingIndex === null) continue;
    if (
      u.attackTargetId !== null ||
      u.duelPartnerId !== null ||
      u.duelBuildingIndex !== null
    ) {
      continue;
    }
    const tb = economy.getBuilding(u.garrisonTargetBuildingIndex);
    if (
      !tb ||
      tb.hp <= 0 ||
      tb.destructionTimer !== null ||
      tb.ownerId !== u.ownerId ||
      tb.constructionProgress < 1.0 ||
      !canAcceptGarrisonSoldier(tb, u.kind, unitManager)
    ) {
      const fallback = findReturnGarrisonBuilding(
        u,
        economy,
        unitManager,
        u.garrisonTargetBuildingIndex,
        pausedIndices,
      );
      if (fallback && walkSoldierToBuildingDoor(u, fallback, unitManager, map)) {
        u.garrisonTargetBuildingIndex = fallback.index;
        u.isReturningToGarrison = true;
      } else {
        u.garrisonTargetBuildingIndex = null;
        u.isReturningToGarrison = false;
        u.garrisonCooldownTicks = 20;
      }
      continue;
    }

    if (isAtBuildingDoorway(u, tb, map)) {
      if (economy.garrisonUnit(tb.index, u.id)) {
        u.garrison(tb.index);
        u.x = tb.x;
        u.y = tb.y;
        territoryChanged = true;
      } else {
        u.garrisonTargetBuildingIndex = null;
      }
    } else if (u.state !== UnitState.Moving || !u.path || u.path.isEmpty()) {
      if (!walkSoldierToBuildingDoor(u, tb, unitManager, map)) {
        u.garrisonTargetBuildingIndex = null;
        u.garrisonCooldownTicks = 20;
      }
    }
  }

  // 3. No free soldiers standing idle on the meadow — route any idle soldier back into their home or Castle
  for (const u of alive) {
    if (u.kind !== UnitKind.Swordsman && u.kind !== UnitKind.Bowman) continue;
    if (u.isGarrisoned()) continue;
    if (
      u.assaultTargetBuildingIndex !== null ||
      u.duelPartnerId !== null ||
      u.duelBuildingIndex !== null ||
      u.garrisonTargetBuildingIndex !== null ||
      u.attackTargetId !== null ||
      u.attackBuildingIndex !== null ||
      u.patrolRoute !== null ||
      u.attackMoveTarget !== null ||
      u.garrisonCooldownTicks > 0
    ) {
      continue;
    }
    const dest = findReturnGarrisonBuilding(u, economy, unitManager, undefined, pausedIndices);
    if (!dest) continue;
    if (isAtBuildingDoorway(u, dest, map)) {
      if (economy.garrisonUnit(dest.index, u.id)) {
        u.garrison(dest.index);
        u.x = dest.x;
        u.y = dest.y;
        territoryChanged = true;
      }
    } else if (walkSoldierToBuildingDoor(u, dest, unitManager, map)) {
      u.garrisonTargetBuildingIndex = dest.index;
      u.isReturningToGarrison = true;
    } else {
      u.garrisonCooldownTicks = 20;
    }
  }

  return territoryChanged;
}

/** Check whether a building still has any living Swordsman defending it (garrisoned, dueling, or fighting outside). */
export function hasDefendingSwordsmen(
  building: BuildingData,
  unitManager: UnitManager,
): boolean {
  for (const uid of building.garrisonUnitIds ?? []) {
    const u = unitManager.getUnit(uid);
    if (u && u.isAlive() && u.kind === UnitKind.Swordsman && u.garrisonBuildingIndex === building.index) {
      return true;
    }
  }
  return unitManager
    .getAliveUnits()
    .some(
      (u) =>
        u.ownerId === building.ownerId &&
        u.kind === UnitKind.Swordsman &&
        !u.isGarrisoned() &&
        (u.duelBuildingIndex === building.index ||
          (u.duelBuildingIndex === null &&
            u.assaultTargetBuildingIndex === null &&
            Math.hypot(u.x - building.x, u.y - building.y) <= DUEL_ENGAGE_DIST)),
    );
}

/**
 * Orchestrate strict 1:1 Swordsman duels outside attacked buildings, multi-faction
 * contest resolution, breach routing of Bowmen once all defending Swordsmen fall,
 * and authentic uncontested tower capture.
 */
export function tickTowerDuelsAndCapture(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  diplomacy: DiplomacyManager,
  tick: number,
  combatVisualEvents: CombatEventRef[],
  alertInbox: AlertInbox,
  localPlayerId: number,
  onBuildingCaptured?: (buildingIndex: number, hp: number) => void,
  seatNations?: Readonly<Record<number, string>>,
): boolean {
  let territoryChanged = false;
  const alive = unitManager.getAliveUnits();

  // Clean dead/stale duel & assault references
  for (const u of alive) {
    if (u.duelPartnerId !== null) {
      const partner = unitManager.getUnit(u.duelPartnerId);
      if (!partner || !partner.isAlive() || partner.isGarrisoned()) {
        u.duelPartnerId = null;
        if (u.attackTargetId !== null && (!partner || u.attackTargetId === partner.id)) {
          u.attackTargetId = null;
        }
      }
    }
    if (u.assaultTargetBuildingIndex !== null) {
      const tb = economy.getBuilding(u.assaultTargetBuildingIndex);
      if (!tb || tb.hp <= 0 || tb.destructionTimer !== null || !diplomacy.isHostile(u.ownerId, tb.ownerId)) {
        const ret = routeSoldierToReturnGarrison(u, economy, unitManager, map);
        if (ret.garrisoned) {
          territoryChanged = true;
        }
      } else if (
        !u.isGarrisoned() &&
        u.attackTargetId === null &&
        u.duelPartnerId === null &&
        u.duelBuildingIndex === null &&
        (!u.path || u.path.isEmpty()) &&
        Math.hypot(u.x - tb.x, u.y - tb.y) > DUEL_ENGAGE_DIST
      ) {
        const slot = findBuildingPerimeterTiles(map, tb.x, tb.y, 1, u.x, u.y)[0];
        if (!unitManager.moveUnitTo(u.id, slot.x, slot.y, map)) {
          const ret = routeSoldierToReturnGarrison(u, economy, unitManager, map);
          if (ret.garrisoned) {
            territoryChanged = true;
          }
        }
      }
    }
  }

  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.constructionProgress < 1.0 || b.destructionTimer !== null) continue;
    if (!isMilitaryGarrisonBuilding(b.kind)) continue;

    const nearAttackers = alive.filter(
      (u) =>
        !u.isGarrisoned() &&
        u.kind === UnitKind.Swordsman &&
        diplomacy.isHostile(b.ownerId, u.ownerId) &&
        (u.assaultTargetBuildingIndex === b.index || Math.hypot(u.x - b.x, u.y - b.y) <= DUEL_ENGAGE_DIST) &&
        Math.hypot(u.x - b.x, u.y - b.y) <= DUEL_ENGAGE_DIST,
    );

    const activeDefender = alive.find(
      (u) =>
        u.ownerId === b.ownerId &&
        u.kind === UnitKind.Swordsman &&
        !u.isGarrisoned() &&
        u.duelBuildingIndex === b.index,
    );

    // No attackers near this building -> return any outside defender back inside!
    if (nearAttackers.length === 0) {
      if (activeDefender) {
        const anyApproaching = alive.some(
          (u) =>
            !u.isGarrisoned() &&
            diplomacy.isHostile(b.ownerId, u.ownerId) &&
            Math.hypot(u.x - b.x, u.y - b.y) <= TOWER_CONTEST_RADIUS,
        );
        if (!anyApproaching) {
          activeDefender.duelBuildingIndex = null;
          activeDefender.duelPartnerId = null;
          activeDefender.attackTargetId = null;
          activeDefender.stance = UnitStance.Defensive;

          // Preserve original intended stationing tower if this defender was marching to be stationed there;
          // otherwise return to their origin/defended building b.
          const enRouteDest =
            activeDefender.garrisonTargetBuildingIndex !== null
              ? economy.getBuilding(activeDefender.garrisonTargetBuildingIndex)
              : undefined;
          const keepEnRouteDest =
            isValidFriendlyMilitaryBuilding(enRouteDest, activeDefender.ownerId) &&
            canAcceptGarrisonSoldier(enRouteDest, activeDefender.kind, unitManager);
          const returnDest = keepEnRouteDest
            ? enRouteDest
            : isValidFriendlyMilitaryBuilding(b, activeDefender.ownerId) &&
                canAcceptGarrisonSoldier(b, activeDefender.kind, unitManager)
              ? b
              : null;

          if (returnDest) {
            if (isAtBuildingDoorway(activeDefender, returnDest, map) && economy.garrisonUnit(returnDest.index, activeDefender.id)) {
              activeDefender.garrison(returnDest.index);
              activeDefender.x = returnDest.x;
              activeDefender.y = returnDest.y;
              territoryChanged = true;
            } else {
              activeDefender.homeBuildingIndex = returnDest.index;
              activeDefender.garrisonTargetBuildingIndex = returnDest.index;
              activeDefender.isReturningToGarrison = !keepEnRouteDest;
              if (!walkSoldierToBuildingDoor(activeDefender, returnDest, unitManager, map)) {
                const ret = routeSoldierToReturnGarrison(activeDefender, economy, unitManager, map, returnDest.index);
                if (ret.garrisoned) territoryChanged = true;
              }
            }
          } else {
            const ret = routeSoldierToReturnGarrison(activeDefender, economy, unitManager, map);
            if (ret.garrisoned) territoryChanged = true;
          }
        }
      }
      continue;
    }

    const br = getBuildingGarrisonBreakdown(b, unitManager);

    // Step 1: Adopt an existing outside friendly Swordsman before deploying another from garrison
    let defender = activeDefender ?? null;
    if (defender && !nearAttackers.some((a) => canUnitsEngage(map, a, defender!))) {
      defender.duelBuildingIndex = null;
      defender.duelPartnerId = null;
      defender.attackTargetId = null;
      defender = null;
    }
    if (!defender) {
      const outsideDefenders = alive
        .filter((u) => {
          if (
            u.ownerId !== b.ownerId ||
            u.kind !== UnitKind.Swordsman ||
            u.isGarrisoned() ||
            u.duelBuildingIndex !== null ||
            u.assaultTargetBuildingIndex !== null
          ) {
            return false;
          }
          const dist = Math.hypot(u.x - b.x, u.y - b.y);
          const eligible =
            dist <= DUEL_ENGAGE_DIST ||
            (dist <= TOWER_CONTEST_RADIUS &&
              (u.garrisonTargetBuildingIndex === b.index ||
                (u.garrisonTargetBuildingIndex !== null && !u.isReturningToGarrison) ||
                (u.attackTargetId !== null && nearAttackers.some((a) => a.id === u.attackTargetId))));
          if (!eligible) return false;
          return nearAttackers.some((a) => canUnitsEngage(map, a, u));
        })
        .sort(
          (a, c) =>
            Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y) || a.id - c.id,
        );
      const nearbyDef = outsideDefenders[0];
      if (nearbyDef) {
        const keepStationingTarget =
          nearbyDef.garrisonTargetBuildingIndex !== null &&
          !nearbyDef.isReturningToGarrison &&
          isValidFriendlyMilitaryBuilding(
            economy.getBuilding(nearbyDef.garrisonTargetBuildingIndex),
            nearbyDef.ownerId,
          );
        nearbyDef.duelBuildingIndex = b.index;
        if (keepStationingTarget) {
          nearbyDef.homeBuildingIndex = nearbyDef.garrisonTargetBuildingIndex;
        } else {
          nearbyDef.homeBuildingIndex = b.index;
          nearbyDef.garrisonTargetBuildingIndex = null;
        }
        nearbyDef.isReturningToGarrison = false;
        nearbyDef.stance = UnitStance.Aggressive;
        defender = nearbyDef;
      } else if (br.swordsmen.length > 0) {
        const nextDef = br.swordsmen[0];
        economy.ungarrisonUnit(b.index, nextDef.id);
        nextDef.ungarrison();
        const drop = resolveDoorwayDropTile(map, b.x, b.y, false, getBuildingFootprintRadius(b.kind));
        nextDef.x = drop.x;
        nextDef.y = drop.y;
        nextDef.duelBuildingIndex = b.index;
        nextDef.homeBuildingIndex = b.index;
        nextDef.duelPartnerId = null;
        nextDef.stance = UnitStance.Aggressive;
        defender = nextDef;
      }
    }

    // Step 2: Strict 1:1 Swordsman duel lock — other waiting attackers hold perimeter outside!
    if (defender) {
      const sortedAttackers = [...nearAttackers].sort(
        (a, c) => Math.hypot(a.x - defender!.x, a.y - defender!.y) - Math.hypot(c.x - defender!.x, c.y - defender!.y),
      );
      if (defender.duelPartnerId !== null) {
        const oldPartner = unitManager.getUnit(defender.duelPartnerId);
        const keepPartner = Boolean(
          oldPartner &&
            oldPartner.isAlive() &&
            !oldPartner.isGarrisoned() &&
            diplomacy.isHostile(b.ownerId, oldPartner.ownerId) &&
            (sortedAttackers.some((a) => a.id === oldPartner.id) ||
              Math.hypot(oldPartner.x - b.x, oldPartner.y - b.y) <= TOWER_CONTEST_RADIUS) &&
            canUnitsEngage(map, defender, oldPartner),
        );
        if (!keepPartner) {
          if (oldPartner && oldPartner.duelPartnerId === defender.id) {
            oldPartner.duelPartnerId = null;
            if (oldPartner.attackTargetId === defender.id) oldPartner.attackTargetId = null;
          }
          defender.duelPartnerId = null;
        }
      }
      if (defender.duelPartnerId === null) {
        const reachableAttackers = sortedAttackers.filter((a) => canUnitsEngage(map, defender!, a));
        const challenger =
          reachableAttackers.find((a) => a.duelPartnerId === null) ??
          reachableAttackers[0] ??
          sortedAttackers.find((a) => a.duelPartnerId === null) ??
          sortedAttackers[0];
        if (challenger) {
          defender.duelPartnerId = challenger.id;
          challenger.duelPartnerId = defender.id;
          defender.attackTargetId = challenger.id;
          challenger.attackTargetId = defender.id;
          defender.stance = UnitStance.Aggressive;
          challenger.stance = UnitStance.Aggressive;
        }
      }
      for (const att of sortedAttackers) {
        if (att.id === defender.duelPartnerId) {
          att.duelPartnerId = defender.id;
          att.attackTargetId = defender.id;
          att.stance = UnitStance.Aggressive;
          defender.stance = UnitStance.Aggressive;
        } else {
          // Hold waiting attackers cleanly outside without dogpiling
          if (att.attackTargetId === defender.id) {
            att.attackTargetId = null;
          }
          if (att.duelPartnerId === defender.id || att.duelPartnerId !== null) {
            att.duelPartnerId = null;
          }
          att.path = null;
          att.state = UnitState.Idle;
          if (att.assaultTargetBuildingIndex === null) {
            att.garrisonCooldownTicks = Math.max(att.garrisonCooldownTicks, 6);
          }
        }
      }
      continue;
    }

    // Step 3: 0 defending Swordsmen remain! Check outside defenders, rival factions, and live combat.
    const sortedNearAttackers = [...nearAttackers].sort(
      (a, c) =>
        Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y) || a.id - c.id,
    );

    // Guard 3A: Outside friendly or allied defenders still fighting/defending near the tower
    const outsideAlliedDefenders = alive
      .filter((u) => {
        if (u.isGarrisoned() || !u.canFight()) return false;
        if (diplomacy.isHostile(b.ownerId, u.ownerId)) return false;
        if (u.ownerId !== b.ownerId && !diplomacy.areAllies(b.ownerId, u.ownerId)) return false;
        const dist = Math.hypot(u.x - b.x, u.y - b.y);
        const eligible =
          dist <= DUEL_ENGAGE_DIST ||
          (dist <= TOWER_CONTEST_RADIUS &&
            (u.duelBuildingIndex === b.index ||
              u.garrisonTargetBuildingIndex === b.index ||
              (u.garrisonTargetBuildingIndex !== null && !u.isReturningToGarrison) ||
              (u.attackTargetId !== null && sortedNearAttackers.some((a) => a.id === u.attackTargetId))));
        if (!eligible) return false;
        return sortedNearAttackers.some((a) => canUnitsEngage(map, a, u));
      })
      .sort((a, c) => {
        const aEngaged = a.duelPartnerId !== null || a.attackTargetId !== null ? 0 : 1;
        const cEngaged = c.duelPartnerId !== null || c.attackTargetId !== null ? 0 : 1;
        if (aEngaged !== cEngaged) return aEngaged - cEngaged;
        return Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y) || a.id - c.id;
      });

    if (outsideAlliedDefenders.length > 0) {
      const outDef = outsideAlliedDefenders[0];
      let activeChallenger =
        outDef.duelPartnerId !== null
          ? sortedNearAttackers.find(
              (a) =>
                a.id === outDef.duelPartnerId &&
                diplomacy.isHostile(outDef.ownerId, a.ownerId) &&
                canUnitsEngage(map, outDef, a),
            )
          : undefined;
      if (!activeChallenger) {
        const reachableChallengers = sortedNearAttackers.filter((a) => canUnitsEngage(map, outDef, a));
        activeChallenger =
          reachableChallengers.find((a) => a.duelPartnerId === null) ??
          reachableChallengers[0] ??
          sortedNearAttackers.find((a) => a.duelPartnerId === null) ??
          sortedNearAttackers[0];
        if (activeChallenger) {
          activeChallenger.duelPartnerId = outDef.id;
          outDef.duelPartnerId = activeChallenger.id;
          activeChallenger.attackTargetId = outDef.id;
          outDef.attackTargetId = activeChallenger.id;
          activeChallenger.stance = UnitStance.Aggressive;
          outDef.stance = UnitStance.Aggressive;
        }
      }
      for (const att of sortedNearAttackers) {
        if (activeChallenger && att.id === activeChallenger.id) {
          att.duelPartnerId = outDef.id;
          att.attackTargetId = outDef.id;
          att.stance = UnitStance.Aggressive;
          outDef.stance = UnitStance.Aggressive;
        } else {
          if (att.attackTargetId === outDef.id) att.attackTargetId = null;
          if (att.duelPartnerId === outDef.id || att.duelPartnerId !== null) {
            att.duelPartnerId = null;
          }
          att.path = null;
          att.state = UnitState.Idle;
          if (att.assaultTargetBuildingIndex === null) {
            att.garrisonCooldownTicks = Math.max(att.garrisonCooldownTicks, 6);
          }
        }
      }
      continue;
    }

    // Guard 3B: Mutually hostile attacking factions contesting the tower (e.g. Blue vs Yellow)
    const contestingAttackers = alive
      .filter((u) => {
        if (u.isGarrisoned() || u.kind !== UnitKind.Swordsman) return false;
        if (!diplomacy.isHostile(b.ownerId, u.ownerId)) return false;
        const dist = Math.hypot(u.x - b.x, u.y - b.y);
        if (dist <= DUEL_ENGAGE_DIST) return true;
        return (
          dist <= TOWER_CONTEST_RADIUS &&
          (u.assaultTargetBuildingIndex === b.index ||
            u.duelPartnerId !== null ||
            u.attackTargetId !== null ||
            sortedNearAttackers.some((a) => diplomacy.isHostile(a.ownerId, u.ownerId)))
        );
      })
      .sort(
        (a, c) =>
          Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y) || a.id - c.id,
      );

    const hasMutuallyHostileAttackers = contestingAttackers.some((a, i) =>
      contestingAttackers
        .slice(i + 1)
        .some((c) => diplomacy.isHostile(a.ownerId, c.ownerId) && canUnitsEngage(map, a, c)),
    );
    if (hasMutuallyHostileAttackers) {
      let pairA: Unit | null = null;
      let pairB: Unit | null = null;
      for (const u of contestingAttackers) {
        if (u.duelPartnerId === null) continue;
        const partner = contestingAttackers.find((c) => c.id === u.duelPartnerId);
        if (
          partner &&
          partner.duelPartnerId === u.id &&
          diplomacy.isHostile(u.ownerId, partner.ownerId) &&
          canUnitsEngage(map, u, partner)
        ) {
          pairA = u;
          pairB = partner;
          break;
        }
      }
      if (!pairA || !pairB) {
        for (const a of contestingAttackers) {
          const hostiles = contestingAttackers
            .filter((c) => diplomacy.isHostile(a.ownerId, c.ownerId) && canUnitsEngage(map, a, c))
            .sort(
              (x, y) =>
                Math.hypot(x.x - a.x, x.y - a.y) - Math.hypot(y.x - a.x, y.y - a.y) || x.id - y.id,
            );
          if (hostiles.length > 0) {
            pairA = a;
            pairB = hostiles[0];
            break;
          }
        }
        if (pairA && pairB) {
          pairA.duelPartnerId = pairB.id;
          pairB.duelPartnerId = pairA.id;
          pairA.attackTargetId = pairB.id;
          pairB.attackTargetId = pairA.id;
          pairA.stance = UnitStance.Aggressive;
          pairB.stance = UnitStance.Aggressive;
        }
      }
      for (const att of contestingAttackers) {
        if (pairA && pairB && (att.id === pairA.id || att.id === pairB.id)) {
          const other = att.id === pairA.id ? pairB : pairA;
          att.duelPartnerId = other.id;
          att.attackTargetId = other.id;
          att.stance = UnitStance.Aggressive;
        } else {
          att.duelPartnerId = null;
          att.attackTargetId = null;
          if (Math.hypot(att.x - b.x, att.y - b.y) <= DUEL_ENGAGE_DIST) {
            att.path = null;
            att.state = UnitState.Idle;
            if (att.assaultTargetBuildingIndex === null) {
              att.garrisonCooldownTicks = Math.max(att.garrisonCooldownTicks, 6);
            }
          }
        }
      }
      continue;
    }

    // Guard 3C: Attacker still actively locked in live hostile combat near the tower
    const anyAttackerInLiveCombat = sortedNearAttackers.some((a) => {
      for (const targetId of [a.attackTargetId, a.duelPartnerId]) {
        if (targetId === null) continue;
        const target = unitManager.getUnit(targetId);
        if (
          target &&
          target.isAlive() &&
          !target.isGarrisoned() &&
          diplomacy.isHostile(a.ownerId, target.ownerId) &&
          Math.hypot(target.x - b.x, target.y - b.y) <= TOWER_CONTEST_RADIUS + 2.0 &&
          canUnitsEngage(map, a, target)
        ) {
          return true;
        }
      }
      return false;
    });
    if (anyAttackerInLiveCombat) {
      continue;
    }

    if (isTowerBuilding(b.kind)) {
      const door = resolveDoorwayDropTile(
        map,
        b.x,
        b.y,
        false,
        getBuildingFootprintRadius(b.kind),
      );
      const captureCandidates = [...sortedNearAttackers].sort(
        (a, c) =>
          Math.hypot(a.x - door.x, a.y - door.y) - Math.hypot(c.x - door.x, c.y - door.y) ||
          a.id - c.id,
      );
      const closestAtt = captureCandidates[0];
      if (!isAtBuildingDoorway(closestAtt, b, map)) {
        const limits = garrisonRoleLimits(b.kind);
        let walkingCount = 0;
        for (const att of captureCandidates) {
          if (att.ownerId !== closestAtt.ownerId) continue;
          if (walkingCount >= limits.maxSwordsmen) break;
          att.duelPartnerId = null;
          att.duelBuildingIndex = null;
          att.attackTargetId = null;
          if (att.assaultTargetBuildingIndex === null) {
            att.assaultTargetBuildingIndex = b.index;
          }
          const curGoal = att.path?.goal();
          const hasDoorPath =
            att.path !== null &&
            !att.path.isEmpty() &&
            curGoal !== undefined &&
            ((curGoal.x === door.x && curGoal.y === door.y) ||
              (att.targetX === b.x && att.targetY === b.y));
          if (hasDoorPath) {
            att.state = UnitState.Moving;
          } else {
            walkSoldierToBuildingDoor(att, b, unitManager, map);
          }
          walkingCount++;
        }
        continue;
      }

      if (br.bowmen.length > 0 && b.hp > b.maxHp * 0.6) {
        // Breach the doorway while Bowmen fire down from the tower
        const breachDmg = Math.max(8, Math.round(closestAtt.getAttackDamage() * 0.35));
        b.hp = Math.max(1, b.hp - breachDmg);
        closestAtt.state = UnitState.Fighting;
        continue;
      }

      // Capture the tower! Route surviving defending Bowmen and release previous owner's settlers
      const prevOwner = b.ownerId;
      const newOwner = closestAtt.ownerId;
      for (const bw of br.bowmen) {
        economy.ungarrisonUnit(b.index, bw.id);
        bw.ungarrison();
        bw.takeDamage(9999);
      }
      // Clear any stale/dead unit IDs so they can never block capturing winners from entering
      b.garrisonUnitIds = [];
      for (const sid of b.assignedSettlers) {
        const s = unitManager.getUnit(sid);
        if (s && s.assignedBuilding === b.index) {
          s.unassign();
        }
      }
      b.assignedSettlers = [];
      if (!b.visualNation) {
        const prevNation = seatNations?.[prevOwner];
        if (prevNation) {
          b.visualNation = prevNation;
        }
      }
      b.ownerId = newOwner;
      b.hp = Math.max(Math.round(b.maxHp * 0.55), Math.round(b.hp));

      const prevCastle = findOwnerCastle(economy, prevOwner);
      if (prevCastle) {
        for (const u of alive) {
          if (
            u.ownerId === prevOwner &&
            (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker) &&
            u.isIdle() &&
            u.assignedBuilding === null &&
            u.constructionRole === null &&
            u.recruitBarracksIndex === null &&
            u.carrying === null &&
            u.logisticsTargetItemId === null &&
            u.logisticsTargetBuildingIndex === null &&
            u.actionCueTimer === 0 &&
            Math.hypot(u.x - b.x, u.y - b.y) <= 12
          ) {
            if (unitManager.moveUnitTo(u.id, prevCastle.x, prevCastle.y, map)) {
              u.isRetreatingHome = true;
            }
          }
        }
      }

      const limits = garrisonRoleLimits(b.kind);
      const winners = captureCandidates.filter((u) => u.ownerId === newOwner && u.isAlive());
      let entered = 0;
      let assignedReinforcements = 0;
      for (const w of winners) {
        w.assaultTargetBuildingIndex = null;
        w.duelPartnerId = null;
        w.duelBuildingIndex = null;
        w.attackTargetId = null;
        if (entered + assignedReinforcements < limits.maxSwordsmen) {
          if (isAtBuildingDoorway(w, b, map) && economy.garrisonUnit(b.index, w.id)) {
            w.garrison(b.index);
            w.x = b.x;
            w.y = b.y;
            entered++;
          } else if (walkSoldierToBuildingDoor(w, b, unitManager, map)) {
            w.homeBuildingIndex = b.index;
            w.garrisonTargetBuildingIndex = b.index;
            w.isReturningToGarrison = false;
            w.stance = UnitStance.Defensive;
            assignedReinforcements++;
          } else {
            routeSoldierToReturnGarrison(w, economy, unitManager, map, b.index);
          }
        } else {
          routeSoldierToReturnGarrison(w, economy, unitManager, map, b.index);
        }
      }
      // Reinforce newly captured tower from trailing wave attackers up to maxSwordsmen; route excess home
      const trailingAttackers = alive
        .filter(
          (u) =>
            u.ownerId === newOwner &&
            u.isAlive() &&
            !u.isGarrisoned() &&
            u.assaultTargetBuildingIndex === b.index,
        )
        .sort(
          (a, c) =>
            Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y) || a.id - c.id,
        );
      for (const u of trailingAttackers) {
        if (u.kind === UnitKind.Swordsman && entered + assignedReinforcements < limits.maxSwordsmen) {
          u.assaultTargetBuildingIndex = null;
          u.duelPartnerId = null;
          u.duelBuildingIndex = null;
          u.attackTargetId = null;
          if (isAtBuildingDoorway(u, b, map) && economy.garrisonUnit(b.index, u.id)) {
            u.garrison(b.index);
            u.x = b.x;
            u.y = b.y;
            entered++;
          } else if (walkSoldierToBuildingDoor(u, b, unitManager, map)) {
            u.homeBuildingIndex = b.index;
            u.garrisonTargetBuildingIndex = b.index;
            u.isReturningToGarrison = false;
            u.stance = UnitStance.Defensive;
            assignedReinforcements++;
          } else {
            routeSoldierToReturnGarrison(u, economy, unitManager, map, b.index);
          }
        } else {
          routeSoldierToReturnGarrison(u, economy, unitManager, map, b.index);
        }
      }
      b.desiredSwordsmen = Math.min(
        limits.maxSwordsmen,
        Math.max(Math.min(2, limits.maxSwordsmen), entered + assignedReinforcements),
      );
      b.desiredBowmen = 0;
      combatVisualEvents.push({
        type: 'tower_capture',
        x: b.x,
        y: b.y,
        ownerId: newOwner,
        prevOwnerId: prevOwner,
      });
      onBuildingCaptured?.(b.index, b.hp);
      territoryChanged = true;

      if (newOwner === localPlayerId || prevOwner === localPlayerId) {
        const isLocalCapture = newOwner === localPlayerId;
        alertInbox.push(
          {
            category: 'warfare',
            code: isLocalCapture ? 'tower_captured' : 'tower_lost',
            params: { buildingKind: b.kind, x: Math.round(b.x), y: Math.round(b.y) },
            title: isLocalCapture ? 'Tower Captured!' : 'Tower Lost!',
            detail: isLocalCapture
              ? `Your soldiers captured a ${b.kind === BuildingType.Fortress ? 'Fortress' : 'Guard Tower'} at (${Math.round(b.x)}, ${Math.round(b.y)})`
              : `Enemy forces captured your ${b.kind === BuildingType.Fortress ? 'Fortress' : 'Guard Tower'} at (${Math.round(b.x)}, ${Math.round(b.y)})`,
            x: b.x,
            y: b.y,
            tick,
            dedupeKey: `tower-cap-${b.index}-${prevOwner}-${newOwner}`,
          },
          10,
        );
      }
    }
  }

  return territoryChanged;
}

/** Elevated Bowmen arrow volleys fired exclusively by garrisoned Bowmen inside towers/castles. */
export function tickTowerArcherFire(
  economy: Economy,
  unitManager: UnitManager,
  diplomacy: DiplomacyManager,
  tick: number,
  projectilesOut: TowerProjectileEvent[],
): void {
  const alive = unitManager.getAliveUnits();

  for (const b of economy.buildings) {
    if (b.hp <= 0 || b.constructionProgress < 1.0 || b.destructionTimer !== null) continue;
    if (!isMilitaryGarrisonBuilding(b.kind)) continue;
    const br = getBuildingGarrisonBreakdown(b, unitManager);
    if (br.bowmen.length === 0) continue;

    for (let slot = 0; slot < br.bowmen.length; slot++) {
      const bowman = br.bowmen[slot];
      if (bowman.towerFireAnimTicks > 0) {
        bowman.towerFireAnimTicks--;
      }

      const range = bowman.getAttackRange();
      let target: Unit | null = null;
      let bestScore = -1;

      for (const other of alive) {
        if (
          other.isGarrisoned() ||
          other.isInsideBuilding ||
          isCombatImmuneSpecialist(other.kind) ||
          !diplomacy.isHostile(b.ownerId, other.ownerId)
        ) {
          continue;
        }
        const dist = Math.hypot(other.x - b.x, other.y - b.y);
        if (dist > range) continue;
        const assaultingBonus = other.assaultTargetBuildingIndex === b.index ? 2.0 : 0;
        const score = assaultingBonus + (1 - dist / range) * 1.2 + (other.canFight() ? 0.5 : 0);
        if (score > bestScore) {
          bestScore = score;
          target = other;
        }
      }

      if (target) {
        bowman.projectileTargetX = target.x;
        bowman.projectileTargetY = target.y;
      } else if (bowman.towerFireAnimTicks === 0) {
        bowman.projectileTargetX = null;
        bowman.projectileTargetY = null;
      }

      if (bowman.attackCooldown > 0) {
        bowman.attackCooldown--;
        continue;
      }

      if (!target) continue;

      const hit = computeSoldierHitDamage(
        bowman,
        target,
        tick * 31 + bowman.id * 17,
        br.moraleAuraMult,
        economy.getCourage(b.ownerId),
        economy.getCourage(target.ownerId),
      );
      target.takeDamage(hit.damage);
      bowman.towerFireAnimTicks = TOWER_FIRE_ANIM_TICKS;
      projectilesOut.push({
        fromX: b.x,
        fromY: b.y,
        toX: target.x,
        toY: target.y,
        elevated: true,
        isCrit: hit.isCrit,
        buildingKind: b.kind,
        buildingOwnerId: b.ownerId,
        archerSlot: slot,
      });

      const doubleChance = bowman.getDoubleShotChance();
      if (doubleChance > 0 && computeDeterministicRoll(tick * 53 + bowman.id * 29) < doubleChance) {
        const secondTarget = target.isAlive()
          ? target
          : alive.find(
              (o) =>
                !o.isGarrisoned() &&
                !o.isInsideBuilding &&
                !isCombatImmuneSpecialist(o.kind) &&
                diplomacy.isHostile(b.ownerId, o.ownerId) &&
                Math.hypot(o.x - b.x, o.y - b.y) <= range,
            ) ?? null;
        if (secondTarget) {
          const hit2 = computeSoldierHitDamage(
            bowman,
            secondTarget,
            tick * 71 + bowman.id * 13,
            br.moraleAuraMult * 0.75,
            economy.getCourage(b.ownerId),
            economy.getCourage(secondTarget.ownerId),
          );
          secondTarget.takeDamage(hit2.damage);
          projectilesOut.push({
            fromX: b.x,
            fromY: b.y,
            toX: secondTarget.x,
            toY: secondTarget.y,
            elevated: true,
            isCrit: hit2.isCrit,
            buildingKind: b.kind,
            buildingOwnerId: b.ownerId,
            archerSlot: slot,
          });
        }
      }

      bowman.attackCooldown = bowman.getAttackInterval();
    }
  }
}

/** Group individual tower or Castle reserve soldiers by role and rank so 20+ soldiers stay compact. */
export function buildTowerSoldierRankGroups(
  soldiers: TowerSoldierItem[],
  mode: 'tower' | 'castle',
  stationedTotal: number,
): TowerSoldierRankGroup[] {
  const buckets = new Map<string, TowerSoldierItem[]>();
  for (const s of soldiers) {
    const key = `${s.kind}:${s.rank}`;
    const list = buckets.get(key);
    if (list) list.push(s);
    else buckets.set(key, [s]);
  }

  const groups: TowerSoldierRankGroup[] = [];
  for (const list of buckets.values()) {
    const first = list[0];
    const stationed = list.filter((s) => !s.enRoute);
    const enRoute = list.filter((s) => s.enRoute);
    const woundedCount = list.filter((s) => s.hp < s.maxHp).length;
    const minHp = Math.min(...list.map((s) => s.hp));
    const maxHp = Math.max(...list.map((s) => s.maxHp));
    const attack = Math.max(...list.map((s) => s.attack));

    let nextUnitId = first.id;
    if (mode === 'tower') {
      if (stationedTotal <= MIN_MILITARY_GARRISON && enRoute.length > 0) {
        nextUnitId = enRoute[0].id;
      } else if (stationed.length > 0) {
        const sorted = [...stationed].sort(
          (a, b) => a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp) || a.hp - b.hp || a.id - b.id,
        );
        nextUnitId = sorted[0].id;
      } else if (enRoute.length > 0) {
        nextUnitId = enRoute[0].id;
      }
    } else {
      const sorted = [...list].sort(
        (a, b) => b.hp / Math.max(1, b.maxHp) - a.hp / Math.max(1, a.maxHp) || b.hp - a.hp || a.id - b.id,
      );
      nextUnitId = sorted[0].id;
    }

    groups.push({
      kind: first.kind,
      rank: first.rank,
      stationedCount: stationed.length,
      enRouteCount: enRoute.length,
      totalCount: list.length,
      woundedCount,
      minHp,
      maxHp,
      attack,
      nextUnitId,
      unitIds: list.map((s) => s.id),
    });
  }

  groups.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'swordsman' ? -1 : 1;
    return b.rank - a.rank;
  });
  return groups;
}

/** Apply a fill preset ('minimal', 'balanced', 'full') to every alive GuardTower/Fortress owned by `ownerId`. */
export function applyAllTowersFillPreset(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  ownerId: number,
  preset: TowerFillPreset,
): { updatedCount: number } {
  let updatedCount = 0;
  for (const b of economy.buildings) {
    if (b.ownerId !== ownerId || b.hp <= 0 || b.destructionTimer !== null || !isTowerBuilding(b.kind)) {
      continue;
    }
    const target = getDesiredForTowerPreset(b.kind, preset);
    if (setTowerGarrisonTarget(economy, unitManager, map, b.index, ownerId, target.swordsmen, target.bowmen)) {
      updatedCount++;
    }
  }
  return { updatedCount };
}

/** Recall wounded soldiers from towers back to the Castle HQ while keeping at least 1 defender per tower. */
export function recallWoundedSoldiersToCastle(
  economy: Economy,
  unitManager: UnitManager,
  map: GameMap,
  ownerId: number,
  specificBuildingIndex?: number,
): { recalledCount: number; territoryChanged: boolean } {
  const castle = findOwnerCastle(economy, ownerId);
  if (!castle) {
    return { recalledCount: 0, territoryChanged: false };
  }
  const castleBr = getBuildingGarrisonBreakdown(castle, unitManager);
  let castleTotalSpace = Math.max(0, castleBr.limits.total - castleBr.total);
  let castleSwSpace = Math.max(0, castleBr.limits.maxSwordsmen - castleBr.swordsmen.length);
  let castleBwSpace = Math.max(0, castleBr.limits.maxBowmen - castleBr.bowmen.length);
  let healthySwCount = castleBr.swordsmen.filter((u) => u.hp >= u.getMaxHp()).length;
  let healthyBwCount = castleBr.bowmen.filter((u) => u.hp >= u.getMaxHp()).length;

  let recalledCount = 0;
  let territoryChanged = false;

  for (const b of economy.buildings) {
    if (specificBuildingIndex !== undefined && b.index !== specificBuildingIndex) continue;
    if (
      b.ownerId !== ownerId ||
      b.hp <= 0 ||
      b.destructionTimer !== null ||
      b.constructionProgress < 1.0 ||
      !isTowerBuilding(b.kind)
    ) {
      continue;
    }
    if (castleTotalSpace <= 0) break;

    const br = getBuildingGarrisonBreakdown(b, unitManager);
    let stationedTotal = br.total;
    if (stationedTotal <= MIN_MILITARY_GARRISON) continue;

    const wounded = [...br.swordsmen, ...br.bowmen]
      .filter((u) => u.hp < u.getMaxHp())
      .sort(
        (a, c) =>
          a.hp / Math.max(1, a.getMaxHp()) - c.hp / Math.max(1, c.getMaxHp()) ||
          a.hp - c.hp ||
          a.id - c.id,
      );

    for (const u of wounded) {
      if (stationedTotal <= MIN_MILITARY_GARRISON || castleTotalSpace <= 0) break;
      const isSword = u.kind === UnitKind.Swordsman;
      if (isSword && castleSwSpace <= 0) continue;
      if (!isSword && castleBwSpace <= 0) continue;

      const prevDesSw = b.desiredSwordsmen ?? br.desiredSwordsmen;
      const prevDesBw = b.desiredBowmen ?? br.desiredBowmen;
      const hasHealthyReplacement = isSword ? healthySwCount > 0 : healthyBwCount > 0;

      const res = sendTowerSoldierToCastle(economy, unitManager, map, b.index, ownerId, u.id);
      if (!res.ok) continue;

      recalledCount++;
      stationedTotal--;
      castleTotalSpace--;
      if (isSword) castleSwSpace--;
      else castleBwSpace--;
      if (res.territoryChanged) territoryChanged = true;

      if (hasHealthyReplacement) {
        if (isSword) healthySwCount--;
        else healthyBwCount--;
        b.desiredSwordsmen = prevDesSw;
        b.desiredBowmen = prevDesBw;
      }
    }
  }

  return { recalledCount, territoryChanged };
}

/** Build a complete pure army breakdown by rank and tower summary for the Military drawer. */
export function buildArmyOverviewSnapshot(
  economy: Economy,
  unitManager: UnitManager,
  localPlayerId: number,
  _seatNation?: string,
): ArmyOverviewSnapshot {
  const castle = findOwnerCastle(economy, localPlayerId);
  const castleSet = new Set(
    economy.buildings
      .filter((b) => b.ownerId === localPlayerId && b.kind === BuildingType.Castle && b.hp > 0)
      .map((b) => b.index),
  );
  const ownedTowers = economy.buildings.filter(
    (b) => b.ownerId === localPlayerId && b.hp > 0 && b.destructionTimer === null && isTowerBuilding(b.kind),
  );
  const completedTowerSet = new Set(
    ownedTowers.filter((b) => b.constructionProgress >= 1.0).map((b) => b.index),
  );

  const rankRows: ArmyRankBreakdownRow[] = Array.from({ length: 5 }, (_, rank) => ({
    rank,
    swordsmen: 0,
    archers: 0,
    inCastle: 0,
    inTowers: 0,
    wounded: 0,
    total: 0,
  }));

  let enRouteSoldiers = 0;
  let woundedTotal = 0;
  let woundedInTowers = 0;

  for (const u of unitManager.getAliveUnits()) {
    if (u.ownerId !== localPlayerId) continue;
    if (
      u.kind !== UnitKind.Swordsman &&
      u.kind !== UnitKind.Bowman &&
      u.kind !== UnitKind.SquadLeader
    ) {
      continue;
    }
    const rIdx = Math.max(0, Math.min(4, u.rank));
    const row = rankRows[rIdx];
    row.total++;
    if (u.kind === UnitKind.Bowman) row.archers++;
    else row.swordsmen++;

    const isWounded = u.hp < u.getMaxHp();
    if (isWounded) {
      woundedTotal++;
      row.wounded++;
    }
    if (u.isGarrisoned() && u.garrisonBuildingIndex !== null) {
      if (castleSet.has(u.garrisonBuildingIndex)) {
        row.inCastle++;
      } else if (completedTowerSet.has(u.garrisonBuildingIndex)) {
        row.inTowers++;
        if (isWounded) woundedInTowers++;
      }
    } else if (u.garrisonTargetBuildingIndex !== null) {
      enRouteSoldiers++;
    }
  }

  let towerCap = 0;
  let rawRecallable = 0;
  const towers: ArmyTowerSummary[] = ownedTowers.map((b) => {
    const br = getBuildingGarrisonBreakdown(b, unitManager);
    const isComplete = b.constructionProgress >= 1.0;
    if (isComplete) {
      towerCap += br.limits.total;
    }
    const woundedCount = [...br.swordsmen, ...br.bowmen].filter((u) => u.hp < u.getMaxHp()).length;
    if (isComplete && woundedCount > 0 && br.total > MIN_MILITARY_GARRISON) {
      rawRecallable += Math.min(woundedCount, br.total - MIN_MILITARY_GARRISON);
    }
    const committedSw = br.swordsmen.length + br.enRouteSwordsmen;
    const committedBw = br.bowmen.length + br.enRouteBowmen;
    const isUnderstaffed =
      isComplete && (committedSw < br.desiredSwordsmen || committedBw < br.desiredBowmen);
    const isFull =
      br.total >= br.limits.total ||
      (br.desiredSwordsmen >= br.limits.maxSwordsmen && br.desiredBowmen >= br.limits.maxBowmen);

    return {
      index: b.index,
      kind: b.kind,
      x: b.x,
      y: b.y,
      constructionProgress: b.constructionProgress,
      garrisonSwordsmen: br.swordsmen.length,
      garrisonBowmen: br.bowmen.length,
      maxSwordsmen: br.limits.maxSwordsmen,
      maxBowmen: br.limits.maxBowmen,
      desiredSwordsmen: br.desiredSwordsmen,
      desiredBowmen: br.desiredBowmen,
      enRouteSwordsmen: br.enRouteSwordsmen,
      enRouteBowmen: br.enRouteBowmen,
      woundedCount,
      isUnderstaffed,
      isFull,
    };
  });

  towers.sort((a, b) => {
    const aNeeds = a.isUnderstaffed || a.woundedCount > 0 ? 0 : 1;
    const bNeeds = b.isUnderstaffed || b.woundedCount > 0 ? 0 : 1;
    if (aNeeds !== bNeeds) return aNeeds - bNeeds;
    const aDone = a.constructionProgress >= 1.0 ? 0 : 1;
    const bDone = b.constructionProgress >= 1.0 ? 0 : 1;
    if (aDone !== bDone) return aDone - bDone;
    return a.index - b.index;
  });

  const castleFree = castle
    ? Math.max(0, getBuildingGarrisonBreakdown(castle, unitManager).limits.total - getBuildingGarrisonBreakdown(castle, unitManager).total)
    : 0;

  return {
    towerCap,
    enRouteSoldiers,
    woundedTotal,
    woundedInTowers,
    recallableWoundedCount: Math.min(rawRecallable, castleFree),
    rankRows,
    towers,
  };
}

