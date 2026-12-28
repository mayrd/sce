import * as fs from 'node:fs';
import * as path from 'node:path';
import { SPRITE_BUILDING_NATIONS } from '../../app/AssetManifest';
import { BuildingType } from '../../economy/types';
import {
  BUILDING_ANIM_SPECS,
  buildingHasChimney,
  buildingHasFire,
  getBuildingAnimSpec,
} from '../BuildingAnimationSpecs';
import { BUILDING_SILHOUETTES } from '../BuildingSilhouettes';
import { pickAllowedBuildingIdleVariants } from '../IsoAnimationMath';

const SPRITES_DIR = path.resolve(__dirname, '../../../assets/sprites');

function readAtlasFrames(filename: string): Record<string, { frame: { w: number; h: number } }> {
  const raw = fs.readFileSync(path.join(SPRITES_DIR, filename), 'utf8');
  return JSON.parse(raw).frames;
}

describe('BuildingAnimationSpecs & atlas animation parity', () => {
  test('every key in BUILDING_SILHOUETTES has a matching entry in BUILDING_ANIM_SPECS', () => {
    const silhouetteKeys = Object.keys(BUILDING_SILHOUETTES);
    expect(silhouetteKeys.length).toBe(148);
    for (const key of silhouetteKeys) {
      expect(BUILDING_ANIM_SPECS[key]).toBeDefined();
    }
  });

  test('all socket coordinates are finite and within plausible silhouette bounds', () => {
    const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    for (const [key, spec] of Object.entries(BUILDING_ANIM_SPECS)) {
      const sil = BUILDING_SILHOUETTES[key];
      expect(sil).toBeDefined();
      const maxAbsX = Math.max(96, sil.frameW * 0.65);
      const minY = -Math.max(120, sil.frameH * 0.98);
      const maxY = Math.max(36, sil.frameH * 0.42);

      const checkPoint = (x: number, y: number, label: string) => {
        expect({ key, label, ok: isFiniteNum(x) && isFiniteNum(y) }).toEqual({ key, label, ok: true });
        expect({ key, label, xInRange: Math.abs(x) <= maxAbsX }).toEqual({ key, label, xInRange: true });
        expect({ key, label, yInRange: y >= minY && y <= maxY }).toEqual({ key, label, yInRange: true });
      };

      expect(isFiniteNum(spec.roofRidgeY)).toBe(true);
      expect(spec.roofRidgeY).toBeLessThan(0);
      expect(spec.roofRidgeY).toBeGreaterThanOrEqual(minY);

      for (const ch of spec.chimneys ?? []) checkPoint(ch.x, ch.y, 'chimney');
      for (const fi of spec.fires ?? []) checkPoint(fi.x, fi.y, 'fire');
      for (const wi of spec.windows ?? []) checkPoint(wi.x, wi.y, 'window');
      for (const st of spec.steam ?? []) checkPoint(st.x, st.y, 'steam');
      for (const ws of spec.waterSpouts ?? []) {
        checkPoint(ws.x, ws.y, 'waterSpout');
        checkPoint(ws.basinX, ws.basinY, 'waterBasin');
      }
      if (spec.banner) checkPoint(spec.banner.x, spec.banner.y, 'banner');
      if (spec.bees) checkPoint(spec.bees.x, spec.bees.y, 'bees');
      if (spec.well) checkPoint(spec.well.x, spec.well.y, 'well');
      if (spec.millHub) {
        checkPoint(spec.millHub.x, spec.millHub.y, 'millHub');
        if (spec.millHub.hoistX !== undefined && spec.millHub.hoistY !== undefined) {
          checkPoint(spec.millHub.hoistX, spec.millHub.hoistY, 'millHoist');
        }
        if (spec.millHub.shadowX !== undefined && spec.millHub.shadowY !== undefined) {
          checkPoint(spec.millHub.shadowX, spec.millHub.shadowY, 'millShadow');
        }
      }
      if (spec.mineRail) {
        checkPoint(spec.mineRail.outerX, spec.mineRail.outerY, 'mineOuter');
        checkPoint(spec.mineRail.archX, spec.mineRail.archY, 'mineArch');
        checkPoint(spec.mineRail.fireX, spec.mineRail.fireY, 'mineFire');
        checkPoint(spec.mineRail.lanternX, spec.mineRail.lanternY, 'mineLantern');
      }
      if (spec.saw) {
        checkPoint(spec.saw.x, spec.saw.y, 'saw');
        if (spec.saw.waterwheelX !== undefined && spec.saw.waterwheelY !== undefined) {
          checkPoint(spec.saw.waterwheelX, spec.saw.waterwheelY, 'waterwheel');
        }
      }
      if (spec.paddock) {
        expect(spec.paddock.corners.length).toBe(4);
        for (let i = 0; i < spec.paddock.corners.length; i++) {
          checkPoint(spec.paddock.corners[i].x, spec.paddock.corners[i].y, `paddock[${i}]`);
        }
        expect(spec.paddock.animalScale).toBeGreaterThan(0);
        expect(spec.paddock.baseCount).toBeGreaterThanOrEqual(1);
        expect(spec.paddock.activeCount).toBeGreaterThanOrEqual(spec.paddock.baseCount);
      }
    }
  });

  test('all 6 faction ranches define paddock polygons and 24 livestock frames exist in buildings_common_atlas', () => {
    for (const nation of SPRITE_BUILDING_NATIONS) {
      const ranch = getBuildingAnimSpec(BuildingType.GoatRanch, nation);
      expect(ranch.paddock).toBeDefined();
      expect(ranch.paddock?.corners.length).toBe(4);
    }

    const common = readAtlasFrames('buildings_common_atlas.json');
    for (const species of ['goat', 'sheep', 'pig', 'goose']) {
      for (const pose of ['idle_0', 'idle_1', 'graze_0', 'graze_1', 'walk_0', 'walk_1']) {
        expect(common[`ranch_${species}_${pose}`]).toBeDefined();
      }
    }
  });

  test('all 6 mills and 6 mines define faction-calibrated facing/rail directions', () => {
    for (const nation of SPRITE_BUILDING_NATIONS) {
      const mill = getBuildingAnimSpec(BuildingType.Mill, nation);
      expect(mill.millHub).toBeDefined();
      const expectedFacing = nation === 'romans' || nation === 'incas' ? 'sw' : 'se';
      expect(mill.millHub?.facing).toBe(expectedFacing);

      const mine = getBuildingAnimSpec(BuildingType.CoalMine, nation);
      expect(mine.mineRail).toBeDefined();
      const expectedDir = nation === 'vikings' || nation === 'ottomans' ? 'se_nw' : 'sw_ne';
      expect(mine.mineRail?.dir).toBe(expectedDir);
      expect(Number.isFinite(mine.mineRail?.fireX)).toBe(true);
      expect(Number.isFinite(mine.mineRail?.fireY)).toBe(true);
      expect(buildingHasFire(BuildingType.Bakery, nation)).toBe(true);

      const sawmill = getBuildingAnimSpec(BuildingType.Sawmill, nation);
      expect(sawmill.saw).toBeDefined();
      const expectedSawKind =
        nation === 'vikings' ? 'frame' : nation === 'egyptians' ? 'handsaw' : 'circular';
      expect(sawmill.saw?.kind).toBe(expectedSawKind);
      if (nation === 'vikings') {
        expect(Number.isFinite(sawmill.saw?.waterwheelX)).toBe(true);
        expect(Number.isFinite(sawmill.saw?.waterwheelY)).toBe(true);
      }
    }
  });

  test('chimney-less buildings suppress chimney_wisp idle variant', () => {
    expect(buildingHasChimney(BuildingType.Sawmill, 'vikings')).toBe(false);
    expect(buildingHasChimney(BuildingType.Sawmill, 'greeks')).toBe(false);
    expect(buildingHasChimney(BuildingType.Castle, 'vikings')).toBe(false);

    expect(pickAllowedBuildingIdleVariants('sawmill', BuildingType.Sawmill, 'vikings')).not.toContain('chimney_wisp');
    expect(pickAllowedBuildingIdleVariants('sawmill', BuildingType.Sawmill, 'greeks')).not.toContain('chimney_wisp');
    expect(pickAllowedBuildingIdleVariants('none', BuildingType.Castle, 'vikings')).not.toContain('chimney_wisp');

    // Buildings with real chimneys keep chimney_wisp allowed
    expect(buildingHasChimney(BuildingType.Bakery, 'romans')).toBe(true);
    expect(pickAllowedBuildingIdleVariants('bakery', BuildingType.Bakery, 'romans')).toContain('chimney_wisp');
  });

  test('common and per-faction building atlases contain every required animation frame', () => {
    const common = readAtlasFrames('buildings_common_atlas.json');
    for (let i = 0; i < 6; i++) {
      expect(common[`smoke_warm_${i}`]).toBeDefined();
      expect(common[`smoke_soot_${i}`]).toBeDefined();
    }
    for (let i = 0; i < 4; i++) {
      expect(common[`smoke_wisp_${i}`]).toBeDefined();
      expect(common[`steam_painterly_${i}`]).toBeDefined();
      expect(common[`fire_oven_${i}`]).toBeDefined();
      expect(common[`fire_forge_${i}`]).toBeDefined();
      expect(common[`torch_flame_${i}`]).toBeDefined();
      expect(common[`water_pour_${i}`]).toBeDefined();
      expect(common[`banner_cloth_${i}`]).toBeDefined();
    }
    for (const ore of ['coal', 'iron', 'gold', 'sulfur', 'stone']) {
      expect(common[`mine_ore_${ore}`]).toBeDefined();
    }
    for (let i = 0; i < 3; i++) {
      expect(common[`anim_bees_${i}`]).toBeDefined();
    }

    for (const nation of SPRITE_BUILDING_NATIONS) {
      const frames = readAtlasFrames(`buildings_${nation}_atlas.json`);
      for (let i = 0; i < 8; i++) {
        expect(frames[`${nation}_mill_blades_${i}`]).toBeDefined();
        expect(frames[`${nation}_mill_shadow_${i}`]).toBeDefined();
      }
      for (let i = 0; i < 4; i++) {
        expect(frames[`${nation}_mine_fire_${i}`]).toBeDefined();
        expect(frames[`${nation}_saw_${i}`]).toBeDefined();
      }
      for (let i = 0; i < 2; i++) {
        expect(frames[`${nation}_minecart_${i}`]).toBeDefined();
      }
      if (nation === 'vikings') {
        for (let i = 0; i < 4; i++) {
          expect(frames[`vikings_waterwheel_${i}`]).toBeDefined();
        }
      }
    }
  });

  test('military buildings no longer render roof banners while grounded front flags stay tinted by seatColors', () => {
    const animSrc = fs.readFileSync(path.resolve(__dirname, '../BuildingAnimRenderer.ts'), 'utf8');
    expect(animSrc).not.toMatch(/shouldDisplayGarrisonBanner/);
    expect(animSrc).not.toMatch(/computeBannerWaveFrame/);
    expect(animSrc).not.toMatch(/anim_banner_0/);
    expect(animSrc).not.toMatch(/banner_cloth_/);

    const worldSrc = fs.readFileSync(path.resolve(__dirname, '../IsoWorldRenderer.ts'), 'utf8');
    expect(worldSrc).not.toMatch(/shouldDisplayGarrisonBanner/);
    expect(worldSrc).toMatch(/computeBannerWaveFrame\(this\.wallElapsed,\s*b\.index\)/);
    expect(worldSrc).toMatch(/bnSp\.tint\s*=\s*getPlayerColor\(b\.ownerId,\s*loop\.seatColors\)\.num/);
  });
});
