/**
 * S4WN v2 — Settlement Overview Building Status Filters (Babylon-free)
 *
 * Pure filter and issue-counting helpers for the EconomyPanel Overview tab.
 */

import { BuildingHealthStatus } from './BuildCapabilities';
import { BuildingType } from '../economy/types';

export type OverviewFilterId = 'all' | 'issues' | 'working' | 'paused';

const ISSUE_STATUSES = new Set<BuildingHealthStatus>([
  'no_inputs',
  'no_work_site',
  'no_worker',
  'no_tool',
  'no_garrison',
  'full',
]);

/** Returns true when a building status indicates a stall or actionable issue. */
export function isIssueStatus(status: BuildingHealthStatus): boolean {
  return ISSUE_STATUSES.has(status);
}

/** Count how many buildings currently have an actionable stall/issue status. */
export function countBuildingIssues(
  entries: readonly { status: BuildingHealthStatus }[],
): number {
  let count = 0;
  for (const e of entries) {
    if (isIssueStatus(e.status)) count++;
  }
  return count;
}

/** Tally owned settlement buildings by BuildingType for BuildPanel count badges. */
export function countBuildingsByKind(
  entries: readonly { kind: BuildingType }[],
): Partial<Record<BuildingType, number>> {
  const counts: Partial<Record<BuildingType, number>> = {};
  for (const e of entries) {
    counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  }
  return counts;
}

export interface BuildingKindCount {
  built: number;
  constructing: number;
}

/** Tally owned settlement buildings into completed (`built`) and in-progress (`constructing`) counts per BuildingType. */
export function countBuildingStatusByKind(
  entries: readonly { kind: BuildingType; constructionProgress: number }[],
): Partial<Record<BuildingType, BuildingKindCount>> {
  const counts: Partial<Record<BuildingType, BuildingKindCount>> = {};
  for (const e of entries) {
    let entry = counts[e.kind];
    if (!entry) {
      entry = { built: 0, constructing: 0 };
      counts[e.kind] = entry;
    }
    if (e.constructionProgress >= 1.0) {
      entry.built++;
    } else {
      entry.constructing++;
    }
  }
  return counts;
}

/** Tally placed monuments/decorations by tier. */
export function countDecorationsByTier<T extends string>(
  entries: readonly { tier: T }[],
): Partial<Record<T, number>> {
  const counts: Partial<Record<T, number>> = {};
  for (const e of entries) {
    counts[e.tier] = (counts[e.tier] ?? 0) + 1;
  }
  return counts;
}

/** Filter settlement building overview entries by status category. */
export function filterBuildingOverview<T extends { status: BuildingHealthStatus }>(
  entries: readonly T[],
  filter: OverviewFilterId,
): T[] {
  if (filter === 'all') return [...entries];
  if (filter === 'issues') return entries.filter((e) => isIssueStatus(e.status));
  if (filter === 'working') {
    return entries.filter((e) => e.status === 'working' || e.status === 'building' || e.status === 'target_met');
  }
  return entries.filter((e) => e.status === 'paused');
}

/**
 * Pick the next stalled building after `lastBuildingIndex` in ascending index order (wrapping around).
 */
export function pickNextStalledBuilding<T extends { index: number; status: BuildingHealthStatus }>(
  entries: readonly T[],
  lastBuildingIndex: number | null,
): T | null {
  const stalled = entries
    .filter((e) => isIssueStatus(e.status))
    .sort((a, b) => a.index - b.index);
  if (stalled.length === 0) return null;
  if (lastBuildingIndex === null) return stalled[0];
  const next = stalled.find((e) => e.index > lastBuildingIndex);
  return next ?? stalled[0];
}
