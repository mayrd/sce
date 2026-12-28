/**
 * Unit tests for Settlement Overview Building Status Filters
 */

import { describe, it, expect } from '@jest/globals';
import { BuildingHealthStatus } from '../BuildCapabilities';
import { BuildingType } from '../../economy/types';
import {
  countBuildingIssues,
  countBuildingStatusByKind,
  countBuildingsByKind,
  countDecorationsByTier,
  filterBuildingOverview,
  isIssueStatus,
} from '../OverviewFilter';

describe('OverviewFilter', () => {
  const sample: Array<{ id: number; status: BuildingHealthStatus }> = [
    { id: 1, status: 'working' },
    { id: 2, status: 'no_inputs' },
    { id: 3, status: 'no_worker' },
    { id: 4, status: 'no_tool' },
    { id: 5, status: 'no_garrison' },
    { id: 6, status: 'full' },
    { id: 7, status: 'paused' },
    { id: 8, status: 'building' },
    { id: 9, status: 'target_met' },
  ];

  it('identifies actionable issue statuses accurately', () => {
    expect(isIssueStatus('no_inputs')).toBe(true);
    expect(isIssueStatus('no_worker')).toBe(true);
    expect(isIssueStatus('no_tool')).toBe(true);
    expect(isIssueStatus('no_garrison')).toBe(true);
    expect(isIssueStatus('full')).toBe(true);

    expect(isIssueStatus('working')).toBe(false);
    expect(isIssueStatus('paused')).toBe(false);
    expect(isIssueStatus('building')).toBe(false);
    expect(isIssueStatus('target_met')).toBe(false);
  });

  it('counts issues and filters overview entries by category', () => {
    expect(countBuildingIssues(sample)).toBe(5);
    expect(filterBuildingOverview(sample, 'all')).toHaveLength(9);
    expect(filterBuildingOverview(sample, 'issues').map((x) => x.id)).toEqual([2, 3, 4, 5, 6]);
    expect(filterBuildingOverview(sample, 'working').map((x) => x.id)).toEqual([1, 8, 9]);
    expect(filterBuildingOverview(sample, 'paused').map((x) => x.id)).toEqual([7]);
  });

  it('tallies owned buildings by BuildingType', () => {
    const counts = countBuildingsByKind([
      { kind: BuildingType.Woodcutter },
      { kind: BuildingType.Woodcutter },
      { kind: BuildingType.Sawmill },
      { kind: BuildingType.Castle },
    ]);
    expect(counts[BuildingType.Woodcutter]).toBe(2);
    expect(counts[BuildingType.Sawmill]).toBe(1);
    expect(counts[BuildingType.Castle]).toBe(1);
    expect(counts[BuildingType.Barracks]).toBeUndefined();
  });

  it('tallies built and under-construction buildings per BuildingType', () => {
    expect(countBuildingStatusByKind([])).toEqual({});

    const counts = countBuildingStatusByKind([
      { kind: BuildingType.Woodcutter, constructionProgress: 1.0 },
      { kind: BuildingType.Woodcutter, constructionProgress: 0 },
      { kind: BuildingType.Woodcutter, constructionProgress: 0.5 },
      { kind: BuildingType.Sawmill, constructionProgress: 1.2 },
      { kind: BuildingType.Barracks, constructionProgress: 0.99 },
    ]);

    expect(counts[BuildingType.Woodcutter]).toEqual({ built: 1, constructing: 2 });
    expect(counts[BuildingType.Sawmill]).toEqual({ built: 1, constructing: 0 });
    expect(counts[BuildingType.Barracks]).toEqual({ built: 0, constructing: 1 });
    expect(counts[BuildingType.GuardTower]).toBeUndefined();
  });

  it('tallies placed decorations by tier', () => {
    expect(countDecorationsByTier([])).toEqual({});
    const counts = countDecorationsByTier([
      { tier: 'small' },
      { tier: 'grand' },
      { tier: 'small' },
    ]);
    expect(counts).toEqual({ small: 2, grand: 1 });
  });
});
