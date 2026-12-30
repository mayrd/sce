import fs from 'node:fs';
import path from 'node:path';
import {
  ASSET_VERSION,
  BUILDING_ICON_SHEETS,
  HUMAN_NATIONS,
  getBuildingIconSheetUrl,
  versionedAssetUrl,
} from '../../app/AssetManifest';
import { BUILD_SUBTAB_ORDER, getBuildMenuItems } from '../../economy/buildCategories';
import { BuildingType } from '../../economy/types';
import type { DecorationTier } from '../../game/Decorations';
import {
  BUILDING_ICON_GRID,
  BUILDING_ICON_INDEX,
  resolveBuildingIconId,
  resolveBuildingSpriteIconId,
  resolveDecorationIconId,
} from '../BuildingIconRegistry';

const MAX_SHEET_BYTES = 128 * 1024;
const ASSETS_DIR = path.resolve(__dirname, '..', '..', '..', 'assets');
const DECOR_TIERS: readonly DecorationTier[] = ['small', 'medium', 'grand'];

describe('BuildingIconRegistry & BUILDING_ICON_SHEETS', () => {
  it('resolves every build-menu building and decoration tier across all 6 nations inside grid bounds', () => {
    for (const nation of HUMAN_NATIONS) {
      for (const tab of BUILD_SUBTAB_ORDER) {
        if (tab === 'decor') continue;
        const items = getBuildMenuItems(tab, nation);
        expect(items.length).toBeGreaterThan(0);
        for (const item of items) {
          const id = resolveBuildingIconId(item.kind, nation);
          const slot = BUILDING_ICON_INDEX[id];
          expect(slot).toBeDefined();
          expect(slot.col).toBeGreaterThanOrEqual(0);
          expect(slot.col).toBeLessThan(BUILDING_ICON_GRID.cols);
          expect(slot.row).toBeGreaterThanOrEqual(0);
          expect(slot.row).toBeLessThan(BUILDING_ICON_GRID.rows);
        }
      }
      for (const tier of DECOR_TIERS) {
        const id = resolveDecorationIconId(tier);
        const slot = BUILDING_ICON_INDEX[id];
        expect(slot).toBeDefined();
        expect(slot.col).toBeGreaterThanOrEqual(0);
        expect(slot.col).toBeLessThan(BUILDING_ICON_GRID.cols);
        expect(slot.row).toBeGreaterThanOrEqual(0);
        expect(slot.row).toBeLessThan(BUILDING_ICON_GRID.rows);
      }
    }
    expect(resolveBuildingIconId(BuildingType.DecorSmall, 'romans')).toBe('decor_small');
    expect(resolveBuildingIconId(BuildingType.DecorMedium, 'romans')).toBe('decor_medium');
    expect(resolveBuildingIconId(BuildingType.DecorGrand, 'romans')).toBe('decor_grand');
    expect(resolveBuildingIconId(BuildingType.SmallTemple, 'romans')).toBe('small_temple');
    expect(resolveBuildingIconId(BuildingType.LargeTemple, 'romans')).toBe('large_temple');
  });

  it('applies faction-specific overrides for breweries and ranches', () => {
    expect(resolveBuildingIconId(BuildingType.Brewery, 'romans')).toBe('winery');
    expect(resolveBuildingIconId(BuildingType.Brewery, 'vikings')).toBe('mead_maker');
    expect(resolveBuildingIconId(BuildingType.Brewery, 'incas')).toBe('distillery');

    expect(resolveBuildingSpriteIconId('ranch', 'romans')).toBe('sheep_ranch');
    expect(resolveBuildingSpriteIconId('ranch', 'vikings')).toBe('pig_ranch');
    expect(resolveBuildingSpriteIconId('ranch', 'incas')).toBe('goat_ranch');
    expect(resolveBuildingSpriteIconId('ranch', 'egyptians')).toBe('goat_ranch');
    expect(resolveBuildingSpriteIconId('ranch', 'greeks')).toBe('goat_ranch');
    expect(resolveBuildingSpriteIconId('brewery', 'vikings')).toBe('mead_maker');
    expect(resolveBuildingSpriteIconId('brewery', 'incas')).toBe('distillery');
  });

  it('ships valid WebP icon sheets within the 128 KB budget for all 6 playable nations', () => {
    const urls = new Set<string>();
    for (const nation of HUMAN_NATIONS) {
      const url = BUILDING_ICON_SHEETS[nation];
      expect(url).toBe(`/ui/building_icons_${nation}.webp`);
      expect(getBuildingIconSheetUrl(nation)).toBe(url);
      expect(versionedAssetUrl(url)).toBe(`${url}?v=${ASSET_VERSION}`);
      expect(urls.has(url)).toBe(false);
      urls.add(url);

      const diskPath = path.join(ASSETS_DIR, url.slice(1));
      expect(fs.existsSync(diskPath)).toBe(true);
      const stat = fs.statSync(diskPath);
      expect(stat.size).toBeGreaterThan(0);
      expect(stat.size).toBeLessThanOrEqual(MAX_SHEET_BYTES);

      const header = Buffer.alloc(12);
      const fd = fs.openSync(diskPath, 'r');
      fs.readSync(fd, header, 0, 12, 0);
      fs.closeSync(fd);
      expect(header.toString('ascii', 0, 4)).toBe('RIFF');
      expect(header.toString('ascii', 8, 12)).toBe('WEBP');
    }
    expect(getBuildingIconSheetUrl('mayans')).toBe('/ui/building_icons_incas.webp');
  });
});
