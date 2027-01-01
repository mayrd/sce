/**
 * SCE MCP — Token-Efficient Game State Views & Human-Readable Name Resolvers
 *
 * Pure TypeScript module (zero PixiJS/DOM imports).
 * Respects Fog of War for enemy buildings, units, and tiles.
 */

import {
  ALL_RESOURCES,
  BuildingType,
  ResourceType,
  buildCost,
  buildingInputs,
  buildingName,
  buildingOutputs,
  garrisonCapacity,
  requiresSettler,
  resourceName,
} from '../economy/types';
import {
  BUILD_SUBTAB_ORDER,
  type BuildSubTab,
  getBuildMenuItems,
} from '../economy/buildCategories';
import type { PlayableNation } from '../app/AssetManifest';
import {
  WATERWORKS_WATER_RADIUS,
  evaluateBuildingStatus,
  hasOutdoorWorkArea,
  isBuildingCompatibleWithTile,
  isCoastalBuilding,
  isMineBuilding,
} from '../game/BuildCapabilities';
import {
  evaluateCampaignOutcome,
  evaluateCampaignProgress,
  isBuildingUnlockedInCampaign,
} from '../game/CampaignMissions';
import { type SeatPlayerId, evaluateCouchMatchOutcome } from '../game/CouchMatchSetup';
import { type BuildingData, Economy } from '../game/Economy';
import {
  getGoodsDistributionGroups,
  getTargetResourcesForNation,
} from '../game/EconomyDistribution';
import type { GameLoop } from '../game/GameLoop';
import { buildingHousingCapacity } from '../game/HousingSystem';
import { Pathfinder } from '../game/Pathfinder';
import {
  COURAGE_PER_OFFERING,
  MAX_COURAGE_SCORE,
  getCourageAttackBonusPct,
  getCourageDefenseBonusPct,
  getSmallTempleInputsForNation,
} from '../game/TempleCourage';
import { getMedicineResourceForNation } from '../game/TowerMedicine';
import { resolveBuildingFlagTile } from '../game/WorkerActivity';
import { Terrain, UnitKind, UnitState } from '../game/types';

function normKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

const BUILDING_ALIASES: Record<string, BuildingType> = {
  tower: BuildingType.GuardTower,
  watchtower: BuildingType.GuardTower,
  guardtower: BuildingType.GuardTower,
  house: BuildingType.SmallResidence,
  smallhouse: BuildingType.SmallResidence,
  residence: BuildingType.SmallResidence,
  mediumhouse: BuildingType.MediumResidence,
  largeresidence: BuildingType.LargeResidence,
  largehouse: BuildingType.LargeResidence,
  storage: BuildingType.StorageYard,
  warehouse: BuildingType.Storehouse,
  store: BuildingType.Storehouse,
  ironmine: BuildingType.IronOreMine,
  ironoremine: BuildingType.IronOreMine,
  coalmine: BuildingType.CoalMine,
  goldmine: BuildingType.GoldMine,
  sulfurmine: BuildingType.SulfurMine,
  smelter: BuildingType.IronSmelter,
  ironsmelter: BuildingType.IronSmelter,
  goldsmelter: BuildingType.GoldSmelter,
  hq: BuildingType.Castle,
  headquarters: BuildingType.Castle,
  wood: BuildingType.Woodcutter,
  lumberjack: BuildingType.Woodcutter,
  stone: BuildingType.Stonecutter,
  quarry: BuildingType.Stonecutter,
  ranch: BuildingType.SheepRanch,
  pigfarm: BuildingType.PigRanch,
  sheepfarm: BuildingType.SheepRanch,
  goatfarm: BuildingType.GoatRanch,
  goosefarm: BuildingType.GooseRanch,
  well: BuildingType.Waterworks,
  fishing: BuildingType.Fisherman,
  fisher: BuildingType.Fisherman,
  decorsmall: BuildingType.DecorSmall,
  decormedium: BuildingType.DecorMedium,
  decorgrand: BuildingType.DecorGrand,
  smallmonument: BuildingType.DecorSmall,
  mediummonument: BuildingType.DecorMedium,
  grandmonument: BuildingType.DecorGrand,
  marblebust: BuildingType.DecorSmall,
  bust: BuildingType.DecorSmall,
  romanobelisk: BuildingType.DecorMedium,
  obelisk: BuildingType.DecorMedium,
  triumphalarch: BuildingType.DecorGrand,
  smalltemple: BuildingType.SmallTemple,
  votiveshrine: BuildingType.SmallTemple,
  opferschrein: BuildingType.SmallTemple,
  largetemple: BuildingType.LargeTemple,
  pantheon: BuildingType.LargeTemple,
};

const BUILDING_MAP: Map<string, BuildingType> = (() => {
  const m = new Map<string, BuildingType>();
  for (const [key, val] of Object.entries(BuildingType)) {
    if (typeof val === 'number') {
      m.set(normKey(key), val);
      m.set(normKey(buildingName(val)), val);
    }
  }
  for (const [alias, bt] of Object.entries(BUILDING_ALIASES)) {
    m.set(alias, bt);
  }
  return m;
})();

const RESOURCE_ALIASES: Record<string, ResourceType> = {
  log: ResourceType.Wood,
  logs: ResourceType.Wood,
  timber: ResourceType.Wood,
  plank: ResourceType.Planks,
  boards: ResourceType.Planks,
  iron: ResourceType.IronIngots,
  ingot: ResourceType.IronIngots,
  ingots: ResourceType.IronIngots,
  ore: ResourceType.IronOre,
  ironore: ResourceType.IronOre,
  goldore: ResourceType.GoldOre,
  goldbars: ResourceType.Gold,
  tool: ResourceType.Tools,
  weapon: ResourceType.Weapons,
  swords: ResourceType.Weapons,
  wheat: ResourceType.Grain,
  grape: ResourceType.Grapes,
  opfergabe: ResourceType.Offering,
  offerings: ResourceType.Offering,
};

const RESOURCE_MAP: Map<string, ResourceType> = (() => {
  const m = new Map<string, ResourceType>();
  for (const [key, val] of Object.entries(ResourceType)) {
    if (typeof val === 'number') {
      m.set(normKey(key), val);
      m.set(normKey(resourceName(val)), val);
    }
  }
  for (const [alias, rt] of Object.entries(RESOURCE_ALIASES)) {
    m.set(alias, rt);
  }
  return m;
})();

const UNIT_KIND_MAP: Map<string, UnitKind> = (() => {
  const m = new Map<string, UnitKind>();
  for (const [key, val] of Object.entries(UnitKind)) {
    if (typeof val === 'number') {
      m.set(normKey(key), val);
    }
  }
  m.set('archer', UnitKind.Bowman);
  m.set('soldier', UnitKind.Swordsman);
  return m;
})();

export function parseBuildingType(input: string | number): BuildingType | null {
  if (typeof input === 'number') {
    const valid = Object.values(BuildingType).includes(input);
    return valid ? (input as BuildingType) : null;
  }
  const trimmed = String(input).trim();
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    return Object.values(BuildingType).includes(num) ? (num as BuildingType) : null;
  }
  return BUILDING_MAP.get(normKey(trimmed)) ?? null;
}

export function parseResourceType(input: string | number): ResourceType | null {
  if (typeof input === 'number') {
    const valid = Object.values(ResourceType).includes(input);
    return valid ? (input as ResourceType) : null;
  }
  const trimmed = String(input).trim();
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    return Object.values(ResourceType).includes(num) ? (num as ResourceType) : null;
  }
  return RESOURCE_MAP.get(normKey(trimmed)) ?? null;
}

export function parseUnitKind(input: string | number): UnitKind | null {
  if (typeof input === 'number') {
    const valid = Object.values(UnitKind).includes(input);
    return valid ? (input as UnitKind) : null;
  }
  const trimmed = String(input).trim();
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    return Object.values(UnitKind).includes(num) ? (num as UnitKind) : null;
  }
  return UNIT_KIND_MAP.get(normKey(trimmed)) ?? null;
}

function unitKindLabel(kind: UnitKind): string {
  return UnitKind[kind] ?? `Unit#${kind}`;
}

function unitStateLabel(state: UnitState): string {
  return UnitState[state] ?? `State#${state}`;
}

function isTileVisibleToPlayer(loop: GameLoop, x: number, y: number): boolean {
  if (loop.state.showFullMap) return true;
  const tile = loop.map.get(Math.floor(x), Math.floor(y));
  return Boolean(tile && tile.visibility > 0.05);
}

const VALID_OWNER_FILTERS = new Set(['self', 'ally', 'enemy', 'all']);

export function parseOwnerFilter(raw: unknown): 'self' | 'ally' | 'enemy' | 'all' | null {
  if (raw === undefined) return 'self';
  if (typeof raw === 'string' && VALID_OWNER_FILTERS.has(raw)) {
    return raw as 'self' | 'ally' | 'enemy' | 'all';
  }
  return null;
}

function isOwnerMatchingFilter(
  loop: GameLoop,
  viewerId: SeatPlayerId,
  entityOwnerId: number,
  filter: 'self' | 'ally' | 'enemy' | 'all',
): boolean {
  if (filter === 'all') return true;
  if (filter === 'self') return entityOwnerId === viewerId;
  if (filter === 'ally') {
    return entityOwnerId !== viewerId && !loop.diplomacy.isHostile(viewerId, entityOwnerId);
  }
  if (filter === 'enemy') {
    return entityOwnerId !== viewerId && loop.diplomacy.isHostile(viewerId, entityOwnerId);
  }
  return false;
}

const KEY_BASIC_RESOURCES: readonly ResourceType[] = [
  ResourceType.Wood,
  ResourceType.Planks,
  ResourceType.Stone,
  ResourceType.Water,
  ResourceType.Coal,
  ResourceType.IronOre,
  ResourceType.IronIngots,
  ResourceType.GoldOre,
  ResourceType.Gold,
  ResourceType.Tools,
  ResourceType.Weapons,
  ResourceType.Grain,
  ResourceType.Flour,
  ResourceType.Bread,
  ResourceType.Fish,
  ResourceType.Livestock,
  ResourceType.Meat,
];

function computeOutputPileCount(loop: GameLoop, b: BuildingData): number {
  const drop = resolveBuildingFlagTile(loop.map, b);
  return loop.economy.getBuildingOutputTotal(b, drop.x, drop.y);
}

export interface GameSummaryMeta {
  gameId?: string;
  mode?: 'solo' | 'couch_mp';
  roomCode?: string;
  recentChat?: Array<{ from: number; text: string; at: string }>;
  recentPings?: Array<{ from: number; x: number; y: number; intent?: string; label?: string }>;
  mpConnected?: boolean;
  mpStarted?: boolean;
}

export function buildGameSummary(
  loop: GameLoop,
  playerId: SeatPlayerId,
  meta?: GameSummaryMeta,
): Record<string, unknown> {
  const outcome = loop.campaignState
    ? evaluateCampaignOutcome(loop, playerId)
    : evaluateCouchMatchOutcome(loop, playerId);

  const playerNation = (loop.seatNations[playerId] ?? 'romans') as PlayableNation;
  const alwaysShown = new Set<ResourceType>(KEY_BASIC_RESOURCES);
  alwaysShown.add(getMedicineResourceForNation(playerNation));
  if (playerNation === 'romans') alwaysShown.add(ResourceType.Offering);

  const stockpile: Record<string, number> = {};
  const toolStock = loop.economy.getResource(ResourceType.Tools, playerId);
  for (const r of ALL_RESOURCES) {
    const amt = loop.economy.getResource(r, playerId);
    if (amt > 0 || alwaysShown.has(r)) {
      stockpile[resourceName(r)] = amt;
    }
  }

  const aliveUnits = loop.unitManager.getAliveUnits();
  const myUnits = aliveUnits.filter((u) => u.ownerId === playerId);
  let swordsmen = 0;
  let bowmen = 0;
  let specialists = 0;
  for (const u of myUnits) {
    if (u.kind === UnitKind.Swordsman) swordsmen++;
    else if (u.kind === UnitKind.Bowman) bowmen++;
    else if (
      u.kind === UnitKind.Geologist ||
      u.kind === UnitKind.Scout ||
      u.kind === UnitKind.Thief ||
      u.kind === UnitKind.Gardener
    ) {
      specialists++;
    }
  }

  const countsByType: Record<string, number> = {};
  const underConstruction: Array<Record<string, unknown>> = [];
  const stalled: Array<Record<string, unknown>> = [];

  const playerTotalSoldiers = swordsmen + bowmen;
  for (const b of loop.economy.buildings) {
    if (b.ownerId !== playerId || b.hp <= 0) continue;
    const name = buildingName(b.kind);
    countsByType[name] = (countsByType[name] ?? 0) + 1;
    if (b.constructionProgress < 1.0) {
      underConstruction.push({
        index: b.index,
        kind: name,
        x: b.x,
        y: b.y,
        progress: Math.round(b.constructionProgress * 100),
        paused: Boolean(b.constructionPaused),
      });
    } else {
      const status = evaluateBuildingStatus(
        b,
        computeOutputPileCount(loop, b),
        Economy.BUILDING_OUTPUT_LIMIT,
        toolStock,
        loop.economy.getBuildingInputsForOwner(b.kind, b.ownerId),
      );
      if (status !== 'working' && status !== 'building') {
        if (b.kind === BuildingType.Castle && status === 'no_garrison' && playerTotalSoldiers > 0) {
          continue;
        }
        stalled.push({ index: b.index, kind: name, x: b.x, y: b.y, status });
      }
    }
  }

  const seatIds = new Set<number>([playerId]);
  for (const b of loop.economy.buildings) if (b.hp > 0 && b.ownerId > 0) seatIds.add(b.ownerId);
  for (const u of aliveUnits) if (u.ownerId > 0) seatIds.add(u.ownerId);

  const players = Array.from(seatIds)
    .sort((a, b) => a - b)
    .map((pid) => {
      const allied = pid === playerId || !loop.diplomacy.isHostile(playerId, pid);
      const visBuildings = loop.economy.buildings.filter(
        (b) => b.ownerId === pid && b.hp > 0 && (allied || isTileVisibleToPlayer(loop, b.x, b.y)),
      );
      const visMilitary = aliveUnits.filter(
        (u) => u.ownerId === pid && u.canFight() && (allied || isTileVisibleToPlayer(loop, u.x, u.y)),
      );
      return {
        playerId: pid,
        nation: loop.seatNations[pid] ?? 'romans',
        team: loop.diplomacy.getTeam(pid),
        relation: pid === playerId ? 'self' : allied ? 'ally' : 'enemy',
        visibleBuildings: visBuildings.length,
        visibleMilitary: visMilitary.length,
      };
    });

  const alerts = loop.alertInbox
    .getAlerts()
    .slice(0, 15)
    .map((a) => ({
      id: a.id,
      tick: a.tick,
      category: a.category,
      title: a.title,
      detail: a.detail,
      x: a.x,
      y: a.y,
    }));

  const courageScore = loop.economy.getCourage(playerId);
  const resolvedMode = loop.campaignState ? 'campaign' : meta?.mode;
  const out: Record<string, unknown> = {
    ...(meta?.gameId ? { gameId: meta.gameId } : {}),
    ...(resolvedMode ? { mode: resolvedMode } : {}),
    ...(meta?.roomCode ? { roomCode: meta.roomCode } : {}),
    tick: loop.state.ticks,
    gameTimeSec: Math.round(loop.state.gameTime * 10) / 10,
    outcome,
    localPlayerId: playerId,
    nation: loop.seatNations[playerId] ?? 'romans',
    mapSize: { width: loop.map.width, height: loop.map.height },
    stockpile,
    population: {
      freeSettlers: loop.getFreeSettlerCount(playerId),
      recruitableSettlers: loop.getRecruitableSettlerCount(playerId),
      totalUnits: myUnits.length,
      housingCap: loop.getHousingCap(playerId),
      soldiers: swordsmen + bowmen,
      swordsmen,
      bowmen,
      specialists,
    },
    courage: {
      score: courageScore,
      max: MAX_COURAGE_SCORE,
      attackBonusPct: getCourageAttackBonusPct(courageScore),
      defenseBonusPct: getCourageDefenseBonusPct(courageScore),
      offeringsConverted: loop.economy.getOfferingsConverted(playerId),
    },
    militaryDoctrine: loop.getMilitaryDoctrine(playerId),
    buildings: {
      total: loop.economy.buildings.filter((b) => b.ownerId === playerId && b.hp > 0).length,
      counts: countsByType,
      underConstruction,
      stalled: stalled.slice(0, 20),
    },
    discoveredVeins: loop.geologist.getDiscoveredVeins().length,
    alerts,
    players,
  };

  if (loop.campaignState) {
    const progress = evaluateCampaignProgress(loop);
    out.campaign = {
      missionId: loop.campaignState.missionId,
      stageIndex: loop.campaignState.stageIndex,
      ...(progress
        ? {
            missionOrder: progress.snapshot.missionOrder,
            stageAdvanced: progress.stageAdvanced,
            stageCount: progress.snapshot.stageCount,
            stageTitleKey: progress.snapshot.stageTitleKey,
            speakerId: progress.snapshot.speakerId,
            storyKey: progress.snapshot.storyKey,
            hintKey: progress.snapshot.hintKey,
            directionKey: progress.snapshot.directionKey,
            gateDistanceTiles: progress.snapshot.gateDistanceTiles,
            gateExplored: progress.snapshot.gateExplored,
            gateCaptured: progress.snapshot.gateCaptured,
            gateOwnerId: progress.snapshot.gateOwnerId,
            ...(progress.snapshot.gateExplored || progress.snapshot.gateCaptured
              ? { gatePosition: { x: progress.snapshot.gateX, y: progress.snapshot.gateY } }
              : {}),
            objectives: progress.snapshot.objectives,
            unlockedBuildings: progress.snapshot.unlockedBuildings
              ? progress.snapshot.unlockedBuildings.map((k) => buildingName(k))
              : null,
            decorationsUnlocked: progress.snapshot.decorationsUnlocked,
            triggeredEventIds: progress.snapshot.triggeredEventIds,
          }
        : {}),
    };
  }
  if (meta?.mode === 'couch_mp') {
    out.multiplayer = {
      connected: Boolean(meta.mpConnected),
      started: Boolean(meta.mpStarted),
      roomCode: meta.roomCode,
      recentChat: (meta.recentChat ?? []).slice(-10),
      recentPings: (meta.recentPings ?? []).slice(-8),
    };
  }
  return out;
}

export interface ListBuildingsFilter {
  owner?: 'self' | 'ally' | 'enemy' | 'all';
  kind?: string;
  onlyStalled?: boolean;
  limit?: number;
}

export function listBuildingsView(
  loop: GameLoop,
  playerId: SeatPlayerId,
  filter: ListBuildingsFilter = {},
): Record<string, unknown> {
  const ownerFilter = filter.owner ?? 'self';
  const kindFilter = filter.kind ? parseBuildingType(filter.kind) : null;
  const limit = Math.max(1, Math.min(300, filter.limit ?? 150));
  const toolStock = loop.economy.getResource(ResourceType.Tools, playerId);

  const items: Array<Record<string, unknown>> = [];
  for (const b of loop.economy.buildings) {
    if (b.hp <= 0) continue;
    if (!isOwnerMatchingFilter(loop, playerId, b.ownerId, ownerFilter)) continue;
    if (kindFilter !== null && b.kind !== kindFilter) continue;
    const isFriendly = b.ownerId === playerId || !loop.diplomacy.isHostile(playerId, b.ownerId);
    if (!isFriendly && !isTileVisibleToPlayer(loop, b.x, b.y)) continue;

    const outputPileCount = isFriendly ? computeOutputPileCount(loop, b) : 0;
    const status =
      b.ownerId === playerId
        ? evaluateBuildingStatus(
            b,
            outputPileCount,
            Economy.BUILDING_OUTPUT_LIMIT,
            toolStock,
            loop.economy.getBuildingInputsForOwner(b.kind, b.ownerId),
          )
        : b.constructionProgress < 1.0
          ? 'building'
          : 'working';
    if (filter.onlyStalled && (status === 'working' || status === 'building')) continue;

    const inputs: Record<string, number> = {};
    const outputs: Record<string, number> = {};
    if (isFriendly) {
      for (const r of ALL_RESOURCES) {
        if ((b.inputBuffer[r] ?? 0) > 0) inputs[resourceName(r)] = b.inputBuffer[r];
        if ((b.outputBuffer[r] ?? 0) > 0) outputs[resourceName(r)] = b.outputBuffer[r];
      }
    }

    const hasOutputs = isFriendly && buildingOutputs(b.kind).length > 0;
    const isStorage = isFriendly && loop.economy.isStorageBuilding(b.kind);

    items.push({
      index: b.index,
      kind: buildingName(b.kind),
      ownerId: b.ownerId,
      x: b.x,
      y: b.y,
      hp: Math.round(b.hp),
      maxHp: b.maxHp,
      constructionProgress: Math.round(b.constructionProgress * 100) / 100,
      isActive: b.isActive,
      status,
      garrisonCount: b.garrisonUnitIds?.length ?? 0,
      garrisonCap: garrisonCapacity(b.kind),
      ...(isFriendly && hasOutdoorWorkArea(b.kind) && b.workCenterX !== undefined && b.workCenterY !== undefined
        ? { workCenter: { x: b.workCenterX, y: b.workCenterY } }
        : {}),
      ...(isFriendly && b.noWorkSite ? { noWorkSite: true } : {}),
      ...(isFriendly && b.constructionProgress < 1.0
        ? { constructionPhase: loop.constructionManager.getConstructionPhase(b.index) }
        : {}),
      ...(hasOutputs ? { outputPileCount, outputLimit: Economy.BUILDING_OUTPUT_LIMIT } : {}),
      ...(isStorage ? { storageCapacity: loop.economy.getStorageBuildingCapacity(b.kind) } : {}),
      ...(isFriendly && Object.keys(inputs).length > 0 ? { inputs } : {}),
      ...(isFriendly && Object.keys(outputs).length > 0 ? { outputs } : {}),
    });
  }

  return {
    total: items.length,
    truncated: items.length > limit,
    buildings: items.slice(0, limit),
  };
}

export function buildGoodsDistributionView(
  loop: GameLoop,
  playerId: SeatPlayerId,
): Record<string, unknown> {
  const nation = (loop.seatNations[playerId] ?? 'romans') as PlayableNation;
  const groups = getGoodsDistributionGroups(nation);
  const priorities: Array<{ resource: string; building: string; priority: number }> = [];
  for (const g of groups) {
    for (const item of g.items) {
      priorities.push({
        resource: resourceName(g.resource),
        building: buildingName(item.building),
        priority: loop.distribution.getPriority(g.resource, item.building),
      });
    }
  }
  const targetResources = getTargetResourcesForNation(nation);
  const targetQuantities = targetResources.map((res) => {
    const target = loop.distribution.getTargetQuantity(res);
    const currentStock = loop.economy.getResource(res, playerId);
    return {
      resource: resourceName(res),
      target,
      currentStock,
      targetMet: loop.distribution.isTargetMet(res, currentStock),
    };
  });
  return { nation, priorities, targetQuantities };
}

export interface ListUnitsFilter {
  owner?: 'self' | 'ally' | 'enemy' | 'all';
  kind?: string;
  onlyIdle?: boolean;
  onlyMilitary?: boolean;
  limit?: number;
}

export function listUnitsView(
  loop: GameLoop,
  playerId: SeatPlayerId,
  filter: ListUnitsFilter = {},
): Record<string, unknown> {
  const ownerFilter = filter.owner ?? 'self';
  const kindFilter = filter.kind ? parseUnitKind(filter.kind) : null;
  const limit = Math.max(1, Math.min(200, filter.limit ?? 60));

  const countsByKind: Record<string, number> = {};
  const matched: Array<Record<string, unknown>> = [];

  for (const u of loop.unitManager.getAliveUnits()) {
    if (!isOwnerMatchingFilter(loop, playerId, u.ownerId, ownerFilter)) continue;
    const isFriendly = u.ownerId === playerId || !loop.diplomacy.isHostile(playerId, u.ownerId);
    if (!isFriendly && !isTileVisibleToPlayer(loop, u.x, u.y)) continue;
    if (kindFilter !== null && u.kind !== kindFilter) continue;
    if (filter.onlyMilitary && !u.canFight()) continue;
    if (filter.onlyIdle && (u.state !== UnitState.Idle || u.assignedBuilding !== null || u.isGarrisoned())) {
      continue;
    }

    const kName = unitKindLabel(u.kind);
    countsByKind[kName] = (countsByKind[kName] ?? 0) + 1;
    if (matched.length < limit) {
      matched.push({
        id: u.id,
        kind: kName,
        ownerId: u.ownerId,
        x: Math.round(u.x * 10) / 10,
        y: Math.round(u.y * 10) / 10,
        hp: Math.round(u.hp),
        state: unitStateLabel(u.state),
        rank: u.rank,
        carrying: u.carrying
          ? { resource: resourceName(u.carrying.resource), amount: u.carrying.amount }
          : null,
        assignedBuilding: u.assignedBuilding,
        garrisonBuildingIndex: u.garrisonBuildingIndex,
      });
    }
  }

  return {
    total: Object.values(countsByKind).reduce((a, b) => a + b, 0),
    countsByKind,
    units: matched,
  };
}

function minDistToTerrain(
  loop: GameLoop,
  cx: number,
  cy: number,
  radius: number,
  predicate: (t: Terrain, x: number, y: number) => boolean,
): number {
  let best = Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      const tile = loop.map.get(tx, ty);
      if (!tile) continue;
      if (predicate(tile.terrain, tx, ty)) {
        const d = Math.hypot(dx, dy);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

export function findBuildSpots(
  loop: GameLoop,
  playerId: SeatPlayerId,
  kind: BuildingType,
  limit = 8,
): Record<string, unknown> {
  const maxSpots = Math.max(1, Math.min(25, limit));
  const unlocked =
    kind !== BuildingType.Barracks &&
    (playerId !== loop.localPlayerId || isBuildingUnlockedInCampaign(kind, loop.campaignState));
  const cost = buildCost(kind).map((c) => ({
    resource: resourceName(c.resource),
    amount: c.amount,
  }));

  if (!unlocked) {
    return {
      building: buildingName(kind),
      unlocked: false,
      cost,
      validSpotCount: 0,
      spots: [],
    };
  }

  const castle = loop.economy.buildings.find(
    (b) => b.ownerId === playerId && b.kind === BuildingType.Castle && b.hp > 0,
  );
  const enemyAnchor = loop.economy.buildings.find(
    (b) =>
      b.ownerId !== playerId &&
      loop.diplomacy.isHostile(playerId, b.ownerId) &&
      b.hp > 0 &&
      (loop.state.showFullMap || loop.map.isExplored(b.x, b.y)),
  );
  const discoveredVeins = loop.geologist.getDiscoveredVeins().filter((v) => v.remaining > 0);
  const mapDiag = Math.max(1, Math.hypot(loop.map.width, loop.map.height));
  const mapCenterX = loop.map.width / 2;
  const mapCenterY = loop.map.height / 2;

  const isMilitaryExpansion = kind === BuildingType.GuardTower || kind === BuildingType.Fortress;
  const w = loop.map.width;
  const h = loop.map.height;
  const centerExplored = loop.map.isExplored(Math.floor(mapCenterX), Math.floor(mapCenterY));
  let unexploredPrefix: Int32Array | null = null;
  let unexploredCount = 0;
  let fogCenterX = mapCenterX;
  let fogCenterY = mapCenterY;

  if (!enemyAnchor && isMilitaryExpansion && !(loop.portalGate && !loop.portalGate.captured)) {
    unexploredPrefix = new Int32Array((w + 1) * (h + 1));
    let fogSumX = 0;
    let fogSumY = 0;
    for (let ty = 0; ty < h; ty++) {
      let rowSum = 0;
      const inBoxY = ty >= 6 && ty < h - 6;
      const inCentY = ty >= 8 && ty < h - 8;
      for (let tx = 0; tx < w; tx++) {
        const t = loop.map.get(tx, ty);
        const isUnexploredNonDeep =
          inBoxY && !loop.map.isExplored(tx, ty) && t?.terrain !== Terrain.DeepWater;
        if (isUnexploredNonDeep) {
          rowSum++;
          if (inCentY && tx >= 8 && tx < w - 8) {
            fogSumX += tx;
            fogSumY += ty;
            unexploredCount++;
          }
        }
        unexploredPrefix[(ty + 1) * (w + 1) + (tx + 1)] =
          unexploredPrefix[ty * (w + 1) + (tx + 1)] + rowSum;
      }
    }
    if (unexploredCount > 0) {
      fogCenterX = fogSumX / unexploredCount;
      fogCenterY = fogSumY / unexploredCount;
    }
  }

  const queryUnexploredBox = (cx: number, cy: number, r: number): number => {
    if (!unexploredPrefix) return 0;
    const x0 = Math.max(0, cx - r);
    const y0 = Math.max(0, cy - r);
    const x1 = Math.min(w - 1, cx + r);
    const y1 = Math.min(h - 1, cy + r);
    if (x0 > x1 || y0 > y1) return 0;
    const stride = w + 1;
    return (
      unexploredPrefix[(y1 + 1) * stride + (x1 + 1)] -
      unexploredPrefix[y0 * stride + (x1 + 1)] -
      unexploredPrefix[(y1 + 1) * stride + x0] +
      unexploredPrefix[y0 * stride + x0]
    );
  };

  const isMine = isMineBuilding(kind);
  const spots: Array<{ x: number; y: number; score: number; note: string }> = [];

  for (let y = 2; y < loop.map.height - 2; y++) {
    for (let x = 2; x < loop.map.width - 2; x++) {
      const tile = loop.map.get(x, y);
      if (!tile || tile.territory !== playerId) continue;
      if (!isBuildingCompatibleWithTile(kind, loop.map, loop.economy.buildings, x, y, playerId)) {
        continue;
      }
      let score = 50;
      let note = 'valid';

      if (kind === BuildingType.Woodcutter || kind === BuildingType.Forester) {
        const d = minDistToTerrain(loop, x, y, 8, (t) => t === Terrain.Forest);
        score = d < Infinity ? 100 - d * 8 : 20;
        note = d < Infinity ? `forest ${d.toFixed(1)} tiles away` : 'no nearby forest';
      } else if (kind === BuildingType.Stonecutter) {
        const dBoulder = minDistToTerrain(
          loop,
          x,
          y,
          8,
          (_t, tx, ty) => loop.map.worldResources.getStoneAt(loop.map, tx, ty) !== null,
        );
        if (dBoulder < Infinity) {
          score = 110 - dBoulder * 8;
          note = `stone boulder ${dBoulder.toFixed(1)} tiles away`;
        } else {
          const dMtn = minDistToTerrain(loop, x, y, 8, (t) => t === Terrain.Mountain);
          score = dMtn < Infinity ? 75 - dMtn * 8 : 20;
          note = dMtn < Infinity ? `mountain rock ${dMtn.toFixed(1)} tiles away` : 'no nearby stone';
        }
      } else if (
        kind === BuildingType.Farm ||
        kind === BuildingType.TrojanFarm ||
        kind === BuildingType.Vineyard ||
        kind === BuildingType.SheepRanch ||
        kind === BuildingType.PigRanch ||
        kind === BuildingType.GoatRanch ||
        kind === BuildingType.GooseRanch ||
        kind === BuildingType.AgaveFarm ||
        kind === BuildingType.Apiary ||
        kind === BuildingType.MushroomFarm
      ) {
        let openMeadow = 0;
        for (let dy = -4; dy <= 4; dy++) {
          for (let dx = -4; dx <= 4; dx++) {
            if (dx * dx + dy * dy > 16) continue;
            if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) continue;
            const nx = x + dx;
            const ny = y + dy;
            const nt = loop.map.get(nx, ny);
            if (!nt || nt.terrain !== Terrain.Grass || nt.territory !== playerId) continue;
            if (loop.map.isBlockedByBuilding(nx, ny) || loop.map.isNearBuildingEaves(nx, ny)) continue;
            if (loop.map.worldResources.getTreeAt(loop.map, nx, ny) !== null) continue;
            if (loop.map.worldResources.getStoneAt(loop.map, nx, ny) !== null) continue;
            openMeadow++;
          }
        }
        const castlePenalty = castle ? Math.abs(Math.hypot(castle.x - x, castle.y - y) - 9) * 1.2 : 0;
        score = 50 + openMeadow * 1.6 - castlePenalty;
        note = `${openMeadow} open meadow tiles nearby`;
      } else if (isMine) {
        const targetRes =
          kind === BuildingType.CoalMine
            ? ResourceType.Coal
            : kind === BuildingType.IronOreMine
              ? ResourceType.IronOre
              : kind === BuildingType.GoldMine
                ? ResourceType.GoldOre
                : kind === BuildingType.SulfurMine
                  ? ResourceType.Sulfur
                  : null;
        let veinDist = Infinity;
        for (const v of discoveredVeins) {
          if (targetRes !== null && v.resource !== targetRes) continue;
          const d = Math.hypot(v.x - x, v.y - y);
          if (d < veinDist) veinDist = d;
        }
        if (veinDist <= 4.5) {
          score = 120 - veinDist * 10;
          note = `discovered vein ${veinDist.toFixed(1)} tiles away`;
        } else {
          score = 45;
          note = 'mountain tile (survey with Geologist for vein bonus)';
        }
      } else if (kind === BuildingType.Waterworks) {
        const d = minDistToTerrain(
          loop,
          x,
          y,
          WATERWORKS_WATER_RADIUS,
          (t) => t === Terrain.Water || t === Terrain.DeepWater,
        );
        score = d < Infinity ? 100 - d * 8 : 10;
        note =
          d < Infinity
            ? `water ${d.toFixed(1)} tiles away`
            : 'no nearby water';
      } else if (kind === BuildingType.Fisherman) {
        const d = minDistToTerrain(
          loop,
          x,
          y,
          6,
          (t) => t === Terrain.Water || t === Terrain.DeepWater,
        );
        const southClear = Pathfinder.isPassable(loop.map, x, y + 1);
        score = d < Infinity ? 100 - d * 10 + (southClear ? 4 : 0) : 15;
        note =
          d < Infinity
            ? `water ${d.toFixed(1)} tiles away${southClear ? ' (clear shore)' : ''}`
            : 'no nearby water';
      } else if (isMilitaryExpansion) {
        let onBorder = false;
        for (const [ox, oy] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
          const nt = loop.map.get(x + ox, y + oy);
          if (nt && nt.territory !== playerId) {
            onBorder = true;
            break;
          }
        }
        score = onBorder ? 90 : 40;
        if (enemyAnchor) {
          const dEnemy = Math.hypot(enemyAnchor.x - x, enemyAnchor.y - y);
          score += Math.max(0, 1 - dEnemy / mapDiag) * 30;
          note = onBorder ? `border expansion (${dEnemy.toFixed(0)} tiles to enemy)` : 'interior defense';
        } else if (loop.portalGate && !loop.portalGate.captured) {
          const dGate = Math.hypot(loop.portalGate.x - x, loop.portalGate.y - y);
          score += Math.max(0, 1 - dGate / mapDiag) * 30;
          note = onBorder ? 'border expansion (toward Ancient Gate)' : 'interior defense';
        } else {
          const localFogRatio = Math.min(1, Math.max(0, queryUnexploredBox(x, y, 14) / (29 * 29)));
          if (!centerExplored || unexploredCount === 0) {
            const dCenter = Math.hypot(mapCenterX - x, mapCenterY - y);
            score += Math.max(0, 1 - dCenter / mapDiag) * 20 + localFogRatio * 8;
            if (x < 8 || y < 8 || x >= loop.map.width - 8 || y >= loop.map.height - 8) {
              score -= 12;
            }
            note = onBorder ? 'border expansion (toward center)' : 'interior defense';
          } else {
            const dFog = Math.hypot(fogCenterX - x, fogCenterY - y);
            score += localFogRatio * 22 + Math.max(0, 1 - dFog / mapDiag) * 14;
            if (x < 8 || y < 8 || x >= loop.map.width - 8 || y >= loop.map.height - 8) {
              score -= 12;
            }
            note = onBorder ? 'border expansion (toward unexplored fog)' : 'interior defense';
          }
        }
      } else if (castle) {
        const d = Math.hypot(castle.x - x, castle.y - y);
        score = Math.max(10, 100 - Math.abs(d - 5) * 5);
        note = `${d.toFixed(1)} tiles from Castle`;
      }

      spots.push({ x, y, score: Math.round(score * 10) / 10, note });
    }
  }

  spots.sort((a, b) => b.score - a.score);
  return {
    building: buildingName(kind),
    unlocked: true,
    cost,
    validSpotCount: spots.length,
    spots: spots.slice(0, maxSpots),
  };
}

export interface MapOverviewOptions {
  centerX?: number;
  centerY?: number;
  radius?: number;
  step?: number;
}

export function buildMapOverview(
  loop: GameLoop,
  playerId: SeatPlayerId,
  opts: MapOverviewOptions = {},
): Record<string, unknown> {
  const w = loop.map.width;
  const h = loop.map.height;
  const useSlice = typeof opts.centerX === 'number' && typeof opts.centerY === 'number';
  const radius = useSlice ? Math.max(4, Math.min(20, Math.floor(opts.radius ?? 12))) : 0;
  const step = useSlice
    ? Math.max(1, Math.floor(opts.step ?? 1))
    : Math.max(1, Math.floor(opts.step ?? Math.ceil(Math.max(w, h) / 36)));

  const startX = useSlice ? Math.max(0, Math.floor(opts.centerX!) - radius) : 0;
  const endX = useSlice ? Math.min(w - 1, Math.floor(opts.centerX!) + radius) : w - 1;
  const startY = useSlice ? Math.max(0, Math.floor(opts.centerY!) - radius) : 0;
  const endY = useSlice ? Math.min(h - 1, Math.floor(opts.centerY!) + radius) : h - 1;

  // Map cell overlays
  const buildingOverlay = new Map<string, string>();
  for (const b of loop.economy.buildings) {
    if (b.hp <= 0) continue;
    const isFriendly = b.ownerId === playerId || !loop.diplomacy.isHostile(playerId, b.ownerId);
    if (!isFriendly && !isTileVisibleToPlayer(loop, b.x, b.y)) continue;
    const gx = Math.floor((b.x - startX) / step);
    const gy = Math.floor((b.y - startY) / step);
    const key = `${gx},${gy}`;
    if (b.kind === BuildingType.Castle) {
      buildingOverlay.set(key, b.ownerId === playerId ? 'C' : 'K');
    } else if (!buildingOverlay.has(key)) {
      buildingOverlay.set(key, isFriendly ? 'B' : 'E');
    }
  }

  const gate = loop.portalGate;
  const gateExploredOrCaptured = Boolean(
    gate && (loop.state.showFullMap || loop.map.isExplored(gate.x, gate.y) || gate.captured),
  );
  if (gate && gateExploredOrCaptured) {
    const gx = Math.floor((gate.x - startX) / step);
    const gy = Math.floor((gate.y - startY) / step);
    buildingOverlay.set(`${gx},${gy}`, 'G');
  }

  const veinOverlay = new Set<string>();
  for (const v of loop.geologist.getDiscoveredVeins()) {
    if (v.remaining <= 0) continue;
    const gx = Math.floor((v.x - startX) / step);
    const gy = Math.floor((v.y - startY) / step);
    veinOverlay.add(`${gx},${gy}`);
  }

  const rows: string[] = [];
  for (let y = startY; y <= endY; y += step) {
    let row = '';
    for (let x = startX; x <= endX; x += step) {
      const gx = Math.floor((x - startX) / step);
      const gy = Math.floor((y - startY) / step);
      const key = `${gx},${gy}`;
      const bSym = buildingOverlay.get(key);
      if (bSym) {
        row += bSym;
        continue;
      }
      if (veinOverlay.has(key)) {
        row += '*';
        continue;
      }
      const tile = loop.map.get(x, y);
      const explored = Boolean(
        tile && (loop.state.showFullMap || loop.map.isExplored(x, y) || tile.visibility > 0.05),
      );
      if (!tile || !explored) {
        row += '?';
        continue;
      }
      switch (tile.terrain) {
        case Terrain.Forest:
          row += 'T';
          break;
        case Terrain.Mountain:
          row += '^';
          break;
        case Terrain.Water:
        case Terrain.DeepWater:
          row += '~';
          break;
        case Terrain.Desert:
          row += ':';
          break;
        case Terrain.Swamp:
          row += '%';
          break;
        default:
          if (loop.map.worldResources.getStoneAt(loop.map, x, y) !== null) {
            row += 'o';
          } else {
            row += tile.territory === playerId ? ',' : '.';
          }
      }
    }
    rows.push(row);
  }

  const ownCastle = loop.economy.buildings.find(
    (b) => b.ownerId === playerId && b.kind === BuildingType.Castle && b.hp > 0,
  );
  const visibleEnemyCastles = loop.economy.buildings
    .filter(
      (b) =>
        b.ownerId !== playerId &&
        loop.diplomacy.isHostile(playerId, b.ownerId) &&
        b.kind === BuildingType.Castle &&
        b.hp > 0 &&
        isTileVisibleToPlayer(loop, b.x, b.y),
    )
    .map((b) => ({ ownerId: b.ownerId, index: b.index, x: b.x, y: b.y }));

  return {
    mapSize: { width: w, height: h },
    origin: { x: startX, y: startY },
    step,
    legend: `${gate ? 'G=Ancient Gate, ' : ''}C=own Castle, K=enemy Castle, B=friendly building, E=enemy building, *=discovered vein, T=forest, ^=mountain, o=stone, ~=water, ,=own territory, .=grass, ?=unexplored`,
    grid: rows.join('\n'),
    landmarks: {
      ownCastle: ownCastle ? { index: ownCastle.index, x: ownCastle.x, y: ownCastle.y } : null,
      visibleEnemyCastles,
      ...(gate && gateExploredOrCaptured
        ? { portalGate: { x: gate.x, y: gate.y, ownerId: gate.ownerId, captured: gate.captured } }
        : {}),
      discoveredVeins: loop.geologist
        .getDiscoveredVeins()
        .filter((v) => v.remaining > 0)
        .slice(0, 48)
        .map((v) => ({
          x: v.x,
          y: v.y,
          resource: resourceName(v.resource),
          remaining: v.remaining,
        })),
    },
  };
}

export function buildProductionGuide(
  category?: string,
  nation: PlayableNation = 'romans',
): Record<string, unknown> {
  const tabs: ReadonlyArray<BuildSubTab> = BUILD_SUBTAB_ORDER;
  const rawWanted = category ? normKey(category) : null;
  const wanted = rawWanted === 'courage' ? 'decor' : rawWanted;
  const selectedTabs = wanted ? tabs.filter((t) => normKey(t) === wanted) : tabs;

  const buildings: Array<Record<string, unknown>> = [];
  const seen = new Set<BuildingType>();

  for (const tab of selectedTabs) {
    for (const item of getBuildMenuItems(tab, nation)) {
      if (seen.has(item.kind)) continue;
      seen.add(item.kind);
      const cost = buildCost(item.kind).map((c) => ({
        resource: resourceName(c.resource),
        amount: c.amount,
      }));
      const rawInputs =
        item.kind === BuildingType.SmallTemple
          ? getSmallTempleInputsForNation(nation)
          : buildingInputs(item.kind);
      const inputs = rawInputs.map((i) => ({
        resource: resourceName(i.resource),
        amount: i.amount,
      }));
      const outputs = buildingOutputs(item.kind).map((o) => ({
        resource: resourceName(o.resource),
        amount: o.amount,
      }));
      const housingBonus = buildingHousingCapacity(item.kind);
      const placementRequirement = isMineBuilding(item.kind)
        ? 'mountain'
        : isCoastalBuilding(item.kind)
          ? 'coast'
          : item.kind === BuildingType.Waterworks
            ? 'near_water'
            : undefined;
      buildings.push({
        name: buildingName(item.kind),
        category: tab,
        cost,
        inputs,
        outputs,
        requiresSettler: requiresSettler(item.kind),
        garrisonCap: garrisonCapacity(item.kind),
        ...(housingBonus > 0 ? { housingBonus } : {}),
        ...(placementRequirement ? { placementRequirement } : {}),
        ...(item.kind === BuildingType.LargeTemple ? { couragePerOffering: COURAGE_PER_OFFERING } : {}),
      });
    }
  }

  return {
    nation,
    categories: [...BUILD_SUBTAB_ORDER],
    buildings,
  };
}
