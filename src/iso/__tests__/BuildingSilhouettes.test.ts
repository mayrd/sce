import * as fs from 'fs';
import * as path from 'path';
import {
  BUILDING_SILHOUETTES,
  computeConstructionVisuals,
  getBuildingSilhouette,
  sampleSilhouetteSpan,
} from '../BuildingSilhouettes';

const NATIONS = ['romans', 'vikings', 'incas', 'egyptians', 'ottomans', 'greeks'] as const;
const BUILDING_KEYS = [
  'castle',
  'woodcutter',
  'forester',
  'sawmill',
  'stonecutter',
  'mine',
  'fisherman',
  'waterworks',
  'farm',
  'mill',
  'bakery',
  'butcher',
  'ranch',
  'brewery',
  'smelter',
  'toolsmith',
  'weaponsmith',
  'residence_s',
  'residence_m',
  'storage',
  'tower',
  'fortress',
  'barracks',
  'healer',
] as const;

describe('BuildingSilhouettes & Shape-Matched Progressive Construction', () => {
  test('BuildingSilhouettes module contains zero PixiJS or DOM imports', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../BuildingSilhouettes.ts'),
      'utf8',
    );
    expect(src).not.toMatch(/from\s+['"]pixi\.js['"]/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  test('covers all 148 nation x building keys (144 per-faction + 4 common medicine) matching atlas logical dimensions', () => {
    const allKeys: string[] = [];
    for (const nation of NATIONS) {
      const atlasRaw = fs.readFileSync(
        path.resolve(__dirname, `../../../assets/sprites/buildings_${nation}_atlas.json`),
        'utf8',
      );
      const atlas = JSON.parse(atlasRaw) as {
        meta: { scale: string };
        frames: Record<string, { sourceSize: { w: number; h: number } }>;
      };
      const scale = Number(atlas.meta.scale) || 2;

      for (const b of BUILDING_KEYS) {
        const key = `${nation}_${b}`;
        allKeys.push(key);
        const sil = BUILDING_SILHOUETTES[key];
        expect(sil).toBeDefined();
        const frame = atlas.frames[key];
        expect(frame).toBeDefined();

        expect(sil.frameW).toBeCloseTo(frame.sourceSize.w / scale, 3);
        expect(sil.frameH).toBeCloseTo(frame.sourceSize.h / scale, 3);
        expect(sil.contentTop).toBeGreaterThanOrEqual(0);
        expect(sil.contentTop).toBeLessThan(sil.contentBottom);
        expect(sil.contentBottom).toBeLessThanOrEqual(sil.frameH);
        expect(sil.bands).toHaveLength(8);

        for (const [l, r] of sil.bands) {
          expect(l).toBeLessThanOrEqual(r);
        }
      }
    }
    const commonRaw = fs.readFileSync(
      path.resolve(__dirname, '../../../assets/sprites/buildings_common_atlas.json'),
      'utf8',
    );
    const commonAtlas = JSON.parse(commonRaw) as {
      meta: { scale: string };
      frames: Record<string, { sourceSize: { w: number; h: number } }>;
    };
    const commonScale = Number(commonAtlas.meta.scale) || 2;
    const extraKeys = ['romans_vineyard', 'romans_winery', 'vikings_apiary', 'incas_agave'] as const;
    for (const key of extraKeys) {
      const sil = BUILDING_SILHOUETTES[key];
      expect(sil).toBeDefined();
      const frame = commonAtlas.frames[key];
      expect(frame).toBeDefined();
      expect(sil.frameW).toBeCloseTo(frame.sourceSize.w / commonScale, 3);
      expect(sil.frameH).toBeCloseTo(frame.sourceSize.h / commonScale, 3);
      expect(sil.bands).toHaveLength(8);
      for (const [l, r] of sil.bands) {
        expect(l).toBeLessThanOrEqual(r);
      }
    }
    expect(allKeys).toHaveLength(144);
    expect(Object.keys(BUILDING_SILHOUETTES)).toHaveLength(148);
  });

  test('silhouettes preserve real shape distinctions (tower vs castle, tapered windmill)', () => {
    const tower = getBuildingSilhouette('vikings_tower');
    const castle = getBuildingSilhouette('vikings_castle');

    const towerMid = sampleSilhouetteSpan(tower, 0.5);
    const castleMid = sampleSilhouetteSpan(castle, 0.5);
    expect(towerMid.rightX - towerMid.leftX).toBeLessThan(
      (castleMid.rightX - castleMid.leftX) * 0.65,
    );

    const mill = getBuildingSilhouette('romans_mill');
    const millLowerWall = sampleSilhouetteSpan(mill, 0.25);
    const millUpper = sampleSilhouetteSpan(mill, 0.9);
    expect(millUpper.rightX - millUpper.leftX).toBeLessThan(
      millLowerWall.rightX - millLowerWall.leftX,
    );

    // Falls back gracefully for unknown keys
    const fallback = getBuildingSilhouette('unknown_structure');
    expect(fallback.bands).toHaveLength(8);
  });

  test('computeConstructionVisuals progresses smoothly through painterly construct_0..3 stages into finished building', async () => {
    const { getConstructionFactionTint } = await import('../BuildingSilhouettes');
    const castle = getBuildingSilhouette('romans_castle');
    const tower = getBuildingSilhouette('romans_tower');
    const woodcutter = getBuildingSilhouette('romans_woodcutter');
    const smelter = getBuildingSilhouette('romans_smelter');

    // Site scale adapts cleanly across building footprints
    const sTower = computeConstructionVisuals(tower, 0.2).siteScale;
    const sWood = computeConstructionVisuals(woodcutter, 0.2).siteScale;
    const sSmelt = computeConstructionVisuals(smelter, 0.2).siteScale;
    const sCastle = computeConstructionVisuals(castle, 0.2).siteScale;
    expect(sTower).toBeLessThan(sWood);
    expect(sWood).toBeLessThan(sSmelt);
    expect(sSmelt).toBeLessThan(sCastle);

    // Pre-build digging and materials show construct_0 with progress bar close above ground pad
    const dig = computeConstructionVisuals(castle, 0, 'digging', 0.4);
    expect(dig.stage).toBe('digging');
    expect(dig.baseSpriteKey).toBe('construct_0');
    expect(dig.finishedSpriteAlpha).toBe(0);
    expect(dig.barRelY).toBeGreaterThan(dig.peakRelY);

    const mats = computeConstructionVisuals(castle, 0, 'materials', 1.0);
    expect(mats.stage).toBe('materials');
    expect(mats.baseSpriteKey).toBe('construct_0');
    expect(mats.baseSpriteAlpha).toBe(1);
    expect(mats.nextSpriteKey).toBeNull();
    expect(mats.finishedSpriteAlpha).toBe(0);

    // Distinct stage checkpoints
    const stFound = computeConstructionVisuals(smelter, 0.15, 'building', 1.0);
    const stWalls = computeConstructionVisuals(smelter, 0.42, 'building', 1.0);
    const stRoof = computeConstructionVisuals(smelter, 0.70, 'building', 1.0);
    const stFin = computeConstructionVisuals(smelter, 0.90, 'building', 1.0);
    const done = computeConstructionVisuals(smelter, 1.0, 'building', 1.0);

    expect(stFound.stage).toBe('foundation');
    expect(stFound.baseSpriteKey).toBe('construct_1');
    expect(stWalls.stage).toBe('walls');
    expect(stWalls.baseSpriteKey).toBe('construct_2');
    expect(stRoof.stage).toBe('roof');
    expect(stRoof.baseSpriteKey).toBe('construct_3');
    expect(stFin.stage).toBe('finishing');
    expect(stFin.finishedSpriteAlpha).toBeGreaterThan(0.2);

    // Anti-ghosting coverage across all crossfade midpoints
    for (const p of [0.05, 0.30, 0.60, 0.89]) {
      const v = computeConstructionVisuals(smelter, p, 'building', 1.0);
      const inA = Math.max(v.nextSpriteAlpha, v.finishedSpriteAlpha);
      const combined = 1 - (1 - v.baseSpriteAlpha) * (1 - inA);
      expect(combined).toBeGreaterThanOrEqual(0.90);
    }

    // Complete state cleanly hands off to finished sprite
    expect(done.revealFrac).toBe(1.0);
    expect(done.baseSpriteKey).toBeNull();
    expect(done.nextSpriteKey).toBeNull();
    expect(done.finishedSpriteAlpha).toBe(1);
    expect(done.builtTint).toBe(0xffffff);

    // All 6 factions provide valid 24-bit tints
    for (const nation of NATIONS) {
      const tint = getConstructionFactionTint(nation);
      expect(tint).toBeGreaterThanOrEqual(0);
      expect(tint).toBeLessThanOrEqual(0xffffff);
    }

    // IsoWorldRenderer must no longer draw the old blue hologram or vertical slice
    const worldSrc = fs.readFileSync(path.resolve(__dirname, '../IsoWorldRenderer.ts'), 'utf8');
    expect(worldSrc).not.toMatch(/0x9fc4ea/);
    expect(worldSrc).not.toMatch(/buildingConstructionSlice/);
  });
});
