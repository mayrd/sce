/**
 * SCE — Pure Shared Command Executor (zero PixiJS/DOM/i18n imports)
 *
 * Executes every ReplayCommand deterministically against a GameLoop.
 * Used identically by:
 * - Browser client (`IsoGameSession.applyCommand`, which layers audio/toasts/markers on top)
 * - Headless / live-MP MCP server (`src/mcp/GameSessionManager.ts`)
 *
 * Guarantees 100% behavioral parity and lockstep checksum compatibility.
 */

import {
  BuildingType,
  ResourceType,
  decorationTierToBuildingType,
  garrisonCapacity,
} from '../economy/types';
import type { ReplayCommand } from '../core/MultiplayerNetcode';
import { diagnoseBuildingPlacement, hasOutdoorWorkArea, isMineBuilding } from './BuildCapabilities';
import {
  areDecorationsUnlockedInCampaign,
  getBuildingUnlockStage,
  isBuildingUnlockedInCampaign,
} from './CampaignMissions';
import { executeAllyResourceGift } from './CouchCoopActions';
import type { SeatPlayerId } from './CouchMatchSetup';
import type { DecorationTier } from './Decorations';
import type { BuildingData } from './Economy';
import type { GameLoop } from './GameLoop';
import { orderCastleRecruit } from './BarracksRecruitment';
import {
  dispatchGeologistToMountain,
  dispatchScoutToBorderStone,
  findHQSpecialist,
  recallSpecialistToCastle,
  recruitHQSpecialist,
} from './HQSpecialists';
import { Pathfinder } from './Pathfinder';
import { promoteCastleSoldier } from './SoldierRanks';
import {
  MIN_MILITARY_GARRISON,
  TOWER_ASSAULT_RANGE,
  type MilitaryDoctrineConfig,
  type TowerFillPreset,
  applyAllTowersFillPreset,
  callCastleSoldierToTower,
  isMilitaryGarrisonBuilding,
  launchTowerAssault,
  recallWoundedSoldiersToCastle,
  sendTowerSoldierToCastle,
  setTowerGarrisonTarget,
  ungarrisonMilitaryBuilding,
} from './TowerWarfare';
import { UnitKind, UnitState } from './types';
import { isPlayerCommandableUnit } from './UnitInspector';
import { resolveDoorwayDropTile } from './WorkerActivity';

export interface CommandOutcome {
  ok: boolean;
  /** Machine-readable status string matching IsoGameSession's actionRecorder. */
  resultCode: string;
  reason?: string;
  data?: Record<string, unknown>;
}

const FORMATION_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

function resolveOwnerCastle(
  loop: GameLoop,
  ownerId: SeatPlayerId,
  rawIndex: unknown,
): BuildingData | null {
  if (rawIndex !== undefined && rawIndex !== null && Number.isFinite(Number(rawIndex))) {
    const target = loop.economy.getBuilding(Number(rawIndex));
    if (
      target &&
      target.ownerId === ownerId &&
      target.kind === BuildingType.Castle &&
      target.constructionProgress >= 1.0 &&
      target.hp > 0 &&
      target.destructionTimer === null
    ) {
      return target;
    }
    return null;
  }
  return (
    loop.economy.buildings.find(
      (b) =>
        b.ownerId === ownerId &&
        b.kind === BuildingType.Castle &&
        b.constructionProgress >= 1.0 &&
        b.hp > 0 &&
        b.destructionTimer === null,
    ) ?? null
  );
}

function executeRecruitCommand(
  loop: GameLoop,
  ownerId: SeatPlayerId,
  role: string,
  buildingIndex?: number,
): CommandOutcome {
  const isMilitary = role === 'swordsman' || role === 'archer' || role === 'bowman';

  if (isMilitary) {
    const validCastle = resolveOwnerCastle(loop, ownerId, buildingIndex);
    if (!validCastle) {
      return {
        ok: false,
        resultCode: 'rejected:invalid_castle',
        reason: 'invalid_castle',
      };
    }

    const targetKind = role === 'archer' || role === 'bowman' ? UnitKind.Bowman : UnitKind.Swordsman;
    const res = orderCastleRecruit(
      loop.economy,
      loop.unitManager,
      loop.map,
      validCastle.index,
      ownerId,
      targetKind,
    );
    if (!res.ok) {
      return {
        ok: false,
        resultCode: `rejected:${res.reason ?? 'recruit_failed'}`,
        reason: res.reason ?? 'recruit_failed',
      };
    }
    return {
      ok: true,
      resultCode: 'ok',
      data: { role, buildingIndex: validCastle.index },
    };
  }

  // Specialist conversion (Geologist or missing HQ Scout)
  if (role !== 'geologist' && role !== 'scout') {
    return {
      ok: false,
      resultCode: 'rejected:invalid_role',
      reason: 'invalid_role',
    };
  }
  const kind = role === 'scout' ? UnitKind.Scout : UnitKind.Geologist;
  const castleIdx = buildingIndex !== undefined && Number.isFinite(buildingIndex) ? buildingIndex : undefined;
  const res = recruitHQSpecialist(loop, ownerId, kind, castleIdx);
  if (!res.ok) {
    return {
      ok: false,
      resultCode: `rejected:${res.reason ?? 'recruit_failed'}`,
      reason: res.reason ?? 'recruit_failed',
    };
  }
  return {
    ok: true,
    resultCode: 'ok',
    data: { role, unitId: res.unitId },
  };
}

/**
 * Execute a gameplay ReplayCommand deterministically against a GameLoop.
 * Does not touch DOM, audio, PixiJS, or i18n.
 */
export function executeGameCommand(
  loop: GameLoop,
  ownerId: SeatPlayerId,
  cmd: ReplayCommand,
): CommandOutcome {
  const p = cmd.payload;

  switch (cmd.type) {
    case 'place_building': {
      const kind = p.kind as BuildingType;
      const x = Number(p.x);
      const y = Number(p.y);
      if (kind === BuildingType.Barracks) {
        return {
          ok: false,
          resultCode: 'rejected:removed_building',
          reason: 'Barracks removed; recruit soldiers directly in the Castle.',
        };
      }
      if (
        ownerId === loop.localPlayerId &&
        !isBuildingUnlockedInCampaign(kind, loop.campaignState)
      ) {
        const stage = getBuildingUnlockStage(kind, loop.campaignState!.missionId);
        return {
          ok: false,
          resultCode: 'rejected:locked',
          reason: `locked_until_stage_${stage}`,
          data: { stage },
        };
      }
      const diag = diagnoseBuildingPlacement(
        kind,
        loop.map,
        loop.economy.buildings,
        x,
        y,
        ownerId,
        loop.economy.blockedLandmark,
      );
      if (!diag.ok) {
        return {
          ok: false,
          resultCode: `rejected:${diag.reasonCode}`,
          reason: diag.reason,
          data: { reasonCode: diag.reasonCode },
        };
      }
      const created = loop.economy.tryPlaceBuilding(kind, x, y, loop.map, ownerId);
      if (created) {
        loop.constructionManager.registerSite(created.index, kind, x, y, ownerId, loop.map);
        return {
          ok: true,
          resultCode: `ok:b#${created.index}`,
          data: { buildingIndex: created.index, x, y, kind },
        };
      }
      return {
        ok: false,
        resultCode: 'rejected:cannot_build',
        reason: 'cannot_build',
      };
    }

    case 'place_decoration': {
      const rawTier = p.tier as string;
      if (rawTier !== 'small' && rawTier !== 'medium' && rawTier !== 'grand') {
        return {
          ok: false,
          resultCode: 'rejected:invalid_tier',
          reason: `Unknown decoration tier "${String(rawTier)}".`,
        };
      }
      const tier = rawTier as DecorationTier;
      const x = Math.floor(Number(p.x));
      const y = Math.floor(Number(p.y));
      if (
        ownerId === loop.localPlayerId &&
        !areDecorationsUnlockedInCampaign(loop.campaignState)
      ) {
        return {
          ok: false,
          resultCode: 'rejected:locked',
          reason: 'locked_until_stage_5',
          data: { stage: 5 },
        };
      }
      const kind = decorationTierToBuildingType(tier);
      const created = loop.economy.tryPlaceBuilding(kind, x, y, loop.map, ownerId);
      if (created) {
        loop.constructionManager.registerSite(created.index, kind, x, y, ownerId, loop.map);
        return {
          ok: true,
          resultCode: `ok:b#${created.index}`,
          data: { buildingIndex: created.index, tier, kind, x, y },
        };
      }
      const tile = loop.map.get(x, y);
      let reasonCode: 'outside_territory' | 'tile_blocked' | 'too_close_building' = 'too_close_building';
      let reason = 'Too close to an existing building';
      if (!tile || tile.territory !== ownerId) {
        reasonCode = 'outside_territory';
        reason = 'Must place monument inside your territory';
      } else if (!loop.map.isBuildable(x, y) || !loop.map.isPassable(x, y)) {
        reasonCode = 'tile_blocked';
        reason = 'Tile is blocked or unbuildable';
      }
      return {
        ok: false,
        resultCode: `rejected:${reasonCode}`,
        reason,
        data: { reasonCode },
      };
    }

    case 'attack_move':
      // Soldiers attack exclusively via S2 launch_tower_assault; free-map attack-move is disabled.
      return {
        ok: false,
        resultCode: 'rejected:disabled',
        reason: 'Use launch_tower_assault for military attacks.',
      };

    case 'move_units': {
      const ids = (p.ids as number[]) ?? [];
      const tx = Number(p.x);
      const ty = Number(p.y);
      const validIds = ids.filter((id) => {
        const u = loop.unitManager.getUnit(id);
        return Boolean(
          u &&
            u.ownerId === ownerId &&
            u.isAlive() &&
            !u.isGarrisoned() &&
            isPlayerCommandableUnit(u),
        );
      });
      if (validIds.length === 0) {
        return {
          ok: false,
          resultCode: 'rejected:no_valid_units',
          reason: 'No commandable units selected.',
        };
      }

      for (let i = 0; i < validIds.length; i++) {
        const u = loop.unitManager.getUnit(validIds[i])!;
        u.garrisonTargetBuildingIndex = null;
        u.garrisonCooldownTicks = 30;
        u.attackBuildingIndex = null;
        u.attackMoveTarget = null;
        u.attackTargetId = null;
        u.patrolRoute = null;
        if (u.kind === UnitKind.Geologist) {
          u.geologistSurveyTimer = 0;
        }
        const [ox, oy] =
          validIds.length === 1 ? [0, 0] : FORMATION_OFFSETS[i % FORMATION_OFFSETS.length];
        const destX = Math.max(1, Math.min(loop.map.width - 2, tx + ox));
        const destY = Math.max(1, Math.min(loop.map.height - 2, ty + oy));
        loop.unitManager.moveUnitTo(u.id, destX, destY, loop.map);
      }
      return {
        ok: true,
        resultCode: 'ok',
        data: { movedIds: validIds, x: tx, y: ty },
      };
    }

    case 'stop_units': {
      const ids = (p.ids as number[]) ?? [];
      const stoppedIds: number[] = [];
      for (const id of ids) {
        const u = loop.unitManager.getUnit(id);
        if (u && u.ownerId === ownerId && isPlayerCommandableUnit(u)) {
          u.path = null;
          u.attackTargetId = null;
          u.attackBuildingIndex = null;
          u.attackMoveTarget = null;
          u.patrolRoute = null;
          u.garrisonTargetBuildingIndex = null;
          u.garrisonCooldownTicks = 30;
          u.state = UnitState.Idle;
          stoppedIds.push(u.id);
        }
      }
      return {
        ok: true,
        resultCode: 'ok',
        data: { stoppedIds },
      };
    }

    case 'recruit_unit': {
      const role = String(p.role);
      const buildingIndex =
        p.buildingIndex !== undefined && p.buildingIndex !== null && Number.isFinite(Number(p.buildingIndex))
          ? Number(p.buildingIndex)
          : undefined;
      return executeRecruitCommand(loop, ownerId, role, buildingIndex);
    }

    case 'set_work_area': {
      const b = loop.economy.getBuilding(Number(p.buildingIndex));
      if (!b || b.ownerId !== ownerId || !hasOutdoorWorkArea(b.kind)) {
        return {
          ok: false,
          resultCode: 'rejected:invalid_work_area',
          reason: 'Building does not have an outdoor work area.',
        };
      }
      b.workCenterX = Number(p.x);
      b.workCenterY = Number(p.y);
      return {
        ok: true,
        resultCode: 'ok',
        data: { buildingIndex: b.index, x: b.workCenterX, y: b.workCenterY },
      };
    }

    case 'toggle_pause_building': {
      const b = loop.economy.getBuilding(Number(p.buildingIndex));
      if (!b || b.ownerId !== ownerId) {
        return {
          ok: false,
          resultCode: 'rejected:not_found',
          reason: 'Building not found or not owned.',
        };
      }
      if (b.constructionProgress < 1.0) {
        const res = loop.toggleConstructionPause(b.index);
        return {
          ok: res.ok,
          resultCode: res.ok ? 'ok' : 'rejected:pause_failed',
          data: {
            buildingIndex: b.index,
            construction: true,
            paused: res.paused,
            totalFreed: res.totalFreed,
          },
        };
      }
      b.isActive = !b.isActive;
      return {
        ok: true,
        resultCode: 'ok',
        data: { buildingIndex: b.index, construction: false, isActive: b.isActive },
      };
    }

    case 'set_storage_filter': {
      const buildingIndex = Number(p.buildingIndex);
      const b = loop.economy.getBuilding(buildingIndex);
      if (!b || b.ownerId !== ownerId || !loop.economy.isStorageBuilding(b.kind)) {
        return {
          ok: false,
          resultCode: 'rejected:not_storage',
          reason: 'Building is not a storage building.',
        };
      }
      if (p.all !== undefined) {
        loop.economy.setAllStorageResourcesAllowed(buildingIndex, Boolean(p.all));
        return {
          ok: true,
          resultCode: 'ok',
          data: { buildingIndex, all: Boolean(p.all) },
        };
      }
      if (typeof p.resource === 'number') {
        loop.economy.setStorageResourceAllowed(
          buildingIndex,
          p.resource as ResourceType,
          Boolean(p.allowed),
        );
        return {
          ok: true,
          resultCode: 'ok',
          data: { buildingIndex, resource: p.resource, allowed: Boolean(p.allowed) },
        };
      }
      return {
        ok: false,
        resultCode: 'rejected:invalid_filter',
        reason: 'Specify either resource+allowed or all.',
      };
    }

    case 'demolish_building': {
      const buildingIndex = Number(p.buildingIndex);
      const target = loop.economy.getBuilding(buildingIndex);
      const dropOriginX = target?.x ?? 0;
      const dropOriginY = target?.y ?? 0;
      const res = loop.economy.demolishBuilding(buildingIndex);
      if (!res.ok) {
        return {
          ok: false,
          resultCode: `rejected:${res.reasonCode ?? 'failed'}`,
          reason: res.reason,
          data: { reasonCode: res.reasonCode },
        };
      }
      loop.constructionManager.removeSite(buildingIndex, loop.unitManager, loop.economy);
      for (const unitId of res.releasedUnitIds) {
        const unit = loop.unitManager.getUnit(unitId);
        if (!unit || !unit.isAlive()) continue;
        if (unit.assignedBuilding === buildingIndex) {
          const wasInside = unit.isInsideBuilding;
          unit.unassign();
          if (wasInside) {
            const originX = target ? dropOriginX : unit.x;
            const originY = target ? dropOriginY : unit.y;
            const allowMountain =
              (target ? isMineBuilding(target.kind) : false) ||
              Pathfinder.isMountainTile(loop.map, originX, originY);
            const drop = resolveDoorwayDropTile(loop.map, originX, originY, allowMountain);
            unit.x = drop.x;
            unit.y = drop.y;
          }
        }
        if (unit.isGarrisoned() && unit.garrisonBuildingIndex === buildingIndex) {
          unit.ungarrison();
          const drop = resolveDoorwayDropTile(
            loop.map,
            target ? dropOriginX : unit.x,
            target ? dropOriginY : unit.y,
          );
          unit.x = drop.x;
          unit.y = drop.y;
          unit.state = UnitState.Idle;
        }
      }
      loop.syncHousingPopulation('trim_only');
      loop.territoryManager.updateTerritory();
      loop.refreshVisibility();
      return {
        ok: true,
        resultCode: 'ok',
        data: { buildingIndex, releasedUnitIds: res.releasedUnitIds },
      };
    }

    case 'gift_resource': {
      const to = Number(p.to);
      const resource = Number(p.resource) as ResourceType;
      const amount = Number(p.amount);
      const res = executeAllyResourceGift(
        loop.economy,
        loop.diplomacy,
        ownerId,
        to,
        resource,
        amount,
      );
      if (res.ok) {
        return {
          ok: true,
          resultCode: 'ok',
          data: { to, resource, transferred: res.transferred },
        };
      }
      return {
        ok: false,
        resultCode: `rejected:${res.failCode ?? 'failed'}`,
        reason: res.failCode,
        data: { failCode: res.failCode, amount },
      };
    }

    case 'garrison_tower': {
      const b = loop.economy.getBuilding(Number(p.buildingIndex));
      if (!b || b.ownerId !== ownerId) {
        return { ok: false, resultCode: 'rejected:not_found', reason: 'Building not found.' };
      }
      const cap = garrisonCapacity(b.kind);
      if ((b.garrisonUnitIds?.length ?? 0) >= cap) {
        return { ok: false, resultCode: 'rejected:tower_full', reason: 'Tower garrison is full.' };
      }
      const candidates = loop.unitManager
        .getAliveUnits()
        .filter((u) => u.ownerId === ownerId && u.canFight() && !u.isGarrisoned());
      candidates.sort((a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y));
      const soldier = candidates[0];
      if (soldier && loop.economy.garrisonUnit(b.index, soldier.id)) {
        soldier.garrison(b.index);
        soldier.x = b.x;
        soldier.y = b.y;
        loop.clearAutoGarrisonPause(b.index);
        loop.territoryManager.updateTerritory();
        loop.refreshVisibility();
        return {
          ok: true,
          resultCode: 'ok',
          data: { buildingIndex: b.index, unitId: soldier.id },
        };
      }
      return {
        ok: false,
        resultCode: 'rejected:no_free_soldier',
        reason: 'no_free_soldier',
      };
    }

    case 'ungarrison_tower': {
      const bIdx = Number(p.buildingIndex);
      const res = ungarrisonMilitaryBuilding(
        loop.economy,
        loop.unitManager,
        loop.map,
        bIdx,
        ownerId,
      );
      if (res.ok && res.unitId !== undefined) {
        if (res.isTower) {
          const soldier = loop.unitManager.getUnit(res.unitId);
          if (soldier) soldier.garrisonCooldownTicks = 60;
          loop.pauseAutoGarrisonForBuilding(bIdx, 75);
        }
        loop.territoryManager.updateTerritory();
        loop.refreshVisibility();
        return {
          ok: true,
          resultCode: 'ok',
          data: { buildingIndex: bIdx, unitId: res.unitId },
        };
      }
      return {
        ok: false,
        resultCode: `rejected:${res.reason ?? 'failed'}`,
        reason: res.reason ?? 'failed',
      };
    }

    case 'set_tower_garrison_target': {
      const bIdx = Number(p.buildingIndex);
      const desSw = Number(p.desiredSwordsmen);
      const desBw = Number(p.desiredBowmen);
      if (!Number.isFinite(bIdx) || !Number.isFinite(desSw) || !Number.isFinite(desBw)) {
        return {
          ok: false,
          resultCode: 'rejected:invalid_params',
          reason: 'buildingIndex, desiredSwordsmen, and desiredBowmen must be valid numbers',
        };
      }
      const ok = setTowerGarrisonTarget(
        loop.economy,
        loop.unitManager,
        loop.map,
        bIdx,
        ownerId,
        desSw,
        desBw,
      );
      if (ok) {
        return {
          ok: true,
          resultCode: 'ok',
          data: { buildingIndex: bIdx, desiredSwordsmen: desSw, desiredBowmen: desBw },
        };
      }
      if (Math.max(0, Math.floor(desSw)) + Math.max(0, Math.floor(desBw)) < MIN_MILITARY_GARRISON) {
        return {
          ok: false,
          resultCode: 'rejected:last_soldier',
          reason: 'last_soldier',
          data: { buildingIndex: bIdx, desiredSwordsmen: desSw, desiredBowmen: desBw },
        };
      }
      return {
        ok: false,
        resultCode: 'rejected:invalid_tower',
        reason: 'invalid_tower',
        data: { buildingIndex: bIdx, desiredSwordsmen: desSw, desiredBowmen: desBw },
      };
    }

    case 'send_tower_soldier_to_castle': {
      const res = sendTowerSoldierToCastle(
        loop.economy,
        loop.unitManager,
        loop.map,
        Number(p.buildingIndex),
        ownerId,
        Number(p.unitId),
      );
      if (res.ok) {
        if (res.territoryChanged) {
          loop.territoryManager.updateTerritory();
          loop.refreshVisibility();
        }
        return { ok: true, resultCode: 'ok', data: { ...res } };
      }
      return {
        ok: false,
        resultCode: `rejected:${res.reason ?? 'failed'}`,
        reason: res.reason,
      };
    }

    case 'call_castle_soldier_to_tower': {
      const res = callCastleSoldierToTower(
        loop.economy,
        loop.unitManager,
        loop.map,
        Number(p.buildingIndex),
        ownerId,
        Number(p.unitId),
      );
      if (res.ok) {
        if (res.territoryChanged) {
          loop.territoryManager.updateTerritory();
          loop.refreshVisibility();
        }
        return { ok: true, resultCode: 'ok', data: { ...res } };
      }
      return {
        ok: false,
        resultCode: `rejected:${res.reason ?? 'failed'}`,
        reason: res.reason,
      };
    }

    case 'set_military_doctrine': {
      const patch: Partial<MilitaryDoctrineConfig> = {};
      if (p.staffingOrder === 'strongest' || p.staffingOrder === 'weakest') {
        patch.staffingOrder = p.staffingOrder;
      }
      if (
        p.defaultTowerFill === 'minimal' ||
        p.defaultTowerFill === 'balanced' ||
        p.defaultTowerFill === 'full'
      ) {
        patch.defaultTowerFill = p.defaultTowerFill;
      }
      const next = loop.setMilitaryDoctrine(ownerId, patch);
      return { ok: true, resultCode: 'ok', data: { ...next } };
    }

    case 'apply_all_towers_fill': {
      const preset: TowerFillPreset =
        p.preset === 'full' || p.preset === 'balanced' || p.preset === 'minimal'
          ? p.preset
          : 'minimal';
      const res = applyAllTowersFillPreset(loop.economy, loop.unitManager, loop.map, ownerId, preset);
      return {
        ok: res.updatedCount > 0,
        resultCode: res.updatedCount > 0 ? 'ok' : 'rejected:no_towers',
        reason: res.updatedCount > 0 ? undefined : 'no_towers',
        data: { preset, updatedCount: res.updatedCount },
      };
    }

    case 'recall_wounded_to_castle': {
      const specificBuildingIndex =
        typeof p.buildingIndex === 'number' && Number.isFinite(p.buildingIndex)
          ? p.buildingIndex
          : undefined;
      const res = recallWoundedSoldiersToCastle(
        loop.economy,
        loop.unitManager,
        loop.map,
        ownerId,
        specificBuildingIndex,
      );
      if (res.territoryChanged) {
        loop.territoryManager.updateTerritory();
        loop.refreshVisibility();
      }
      return {
        ok: res.recalledCount > 0,
        resultCode: res.recalledCount > 0 ? 'ok' : 'rejected:none_recallable',
        reason: res.recalledCount > 0 ? undefined : 'none_recallable',
        data: { recalledCount: res.recalledCount, territoryChanged: res.territoryChanged },
      };
    }

    case 'promote_castle_soldier': {
      const castle = resolveOwnerCastle(loop, ownerId, p.buildingIndex);
      if (!castle) {
        return {
          ok: false,
          resultCode: 'rejected:invalid_castle',
          reason: 'Promotions require a completed starting Castle',
        };
      }
      const rawKind = String(p.kind ?? p.role ?? 'swordsman').toLowerCase();
      if (rawKind !== 'swordsman' && rawKind !== 'bowman' && rawKind !== 'archer' && rawKind !== 'soldier') {
        return {
          ok: false,
          resultCode: 'rejected:invalid_role',
          reason: 'invalid_role',
        };
      }
      const kind = rawKind === 'bowman' || rawKind === 'archer' ? UnitKind.Bowman : UnitKind.Swordsman;
      const fromRank = p.fromRank === undefined ? 0 : Number(p.fromRank);
      if (!Number.isInteger(fromRank) || fromRank < 0 || fromRank >= 4) {
        return {
          ok: false,
          resultCode: 'rejected:invalid_rank',
          reason: 'Invalid fromRank (expected integer 0..3)',
        };
      }
      const nation = loop.seatNations[ownerId] ?? 'romans';
      const res = promoteCastleSoldier(
        loop.economy,
        loop.unitManager,
        castle.index,
        ownerId,
        kind,
        fromRank,
        nation,
      );
      if (res.ok && res.newRank !== undefined) {
        return {
          ok: true,
          resultCode: `ok:rank${res.newRank}`,
          data: { buildingIndex: castle.index, newRank: res.newRank, newLevel: res.newRank + 1 },
        };
      }
      return {
        ok: false,
        resultCode: 'rejected:promote_failed',
        reason: res.reason ?? 'promote_failed',
      };
    }

    case 'launch_tower_assault': {
      const targetIdx = Number(p.buildingIndex);
      const count = Number(p.count);
      const res = launchTowerAssault(
        loop.economy,
        loop.unitManager,
        loop.map,
        loop.diplomacy,
        ownerId,
        targetIdx,
        count,
      );
      if (res.ok) {
        return {
          ok: true,
          resultCode: `ok:${res.dispatchedCount}`,
          data: {
            dispatchedCount: res.dispatchedCount,
            sourceTowerCount: res.sourceTowerCount,
            buildingIndex: targetIdx,
          },
        };
      }
      const target = loop.economy.getBuilding(targetIdx);
      if (
        !target ||
        target.hp <= 0 ||
        target.destructionTimer !== null ||
        !loop.diplomacy.isHostile(ownerId, target.ownerId)
      ) {
        return {
          ok: false,
          resultCode: 'rejected:invalid_target',
          reason: 'Target is not a valid hostile building',
        };
      }
      const hasAnyInRange = loop.economy.buildings.some(
        (b) =>
          b.ownerId === ownerId &&
          b.hp > 0 &&
          b.constructionProgress >= 1.0 &&
          isMilitaryGarrisonBuilding(b.kind) &&
          Math.hypot(b.x - target.x, b.y - target.y) <= TOWER_ASSAULT_RANGE,
      );
      if (!hasAnyInRange) {
        return {
          ok: false,
          resultCode: 'rejected:out_of_range',
          reason: `No friendly military building within ${TOWER_ASSAULT_RANGE} tiles of target`,
        };
      }
      return {
        ok: false,
        resultCode: 'rejected:no_attackers',
        reason: 'No spare Swordsmen available in range (at least 1 defender must remain per tower)',
      };
    }

    case 'send_geologist': {
      const tx = Number(p.x);
      const ty = Number(p.y);
      const res = dispatchGeologistToMountain(loop, ownerId, tx, ty);
      if (res.ok) {
        return {
          ok: true,
          resultCode: 'ok',
          data: { targetX: res.targetX ?? tx, targetY: res.targetY ?? ty },
        };
      }
      return {
        ok: false,
        resultCode: `rejected:${res.reason ?? 'failed'}`,
        reason: res.reason,
      };
    }

    case 'send_scout': {
      const tx = Number(p.x);
      const ty = Number(p.y);
      const res = dispatchScoutToBorderStone(loop, ownerId, tx, ty);
      if (res.ok) {
        return {
          ok: true,
          resultCode: 'ok',
          data: { targetX: res.targetX ?? tx, targetY: res.targetY ?? ty },
        };
      }
      return {
        ok: false,
        resultCode: `rejected:${res.reason ?? 'failed'}`,
        reason: res.reason,
      };
    }

    case 'recall_specialist': {
      const kind = p.kind === 'scout' ? UnitKind.Scout : UnitKind.Geologist;
      const unit = findHQSpecialist(loop.unitManager, ownerId, kind);
      if (unit) {
        recallSpecialistToCastle(loop, unit);
        return {
          ok: true,
          resultCode: 'ok',
          data: { unitId: unit.id, kind: p.kind === 'scout' ? 'scout' : 'geologist' },
        };
      }
      return {
        ok: false,
        resultCode: 'rejected:missing',
        reason: 'missing',
      };
    }

    case 'patrol_units':
    case 'ping_map':
      return {
        ok: true,
        resultCode: 'ok',
      };
  }
}
