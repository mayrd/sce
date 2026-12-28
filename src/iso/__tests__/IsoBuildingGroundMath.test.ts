import * as fs from 'node:fs';
import * as path from 'node:path';
import { BuildingType } from '../../economy/types';
import { Terrain } from '../../game/types';
import {
  computeBuildingGroundBlend,
  evaluateOrganicApronSample,
  getBuildingGroundPalette,
  resolveBuildingGroundBiome,
} from '../IsoBuildingGroundMath';

describe('IsoBuildingGroundMath', () => {
  test('contains zero PixiJS or DOM imports', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../IsoBuildingGroundMath.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]pixi\.js['"]/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement|HTMLCanvasElement)\b/);
  });

  test('maps every Terrain enum value to a ground biome palette', () => {
    expect(resolveBuildingGroundBiome(Terrain.Grass)).toBe('meadow');
    expect(resolveBuildingGroundBiome(undefined)).toBe('meadow');
    expect(resolveBuildingGroundBiome(Terrain.Forest)).toBe('forest');
    expect(resolveBuildingGroundBiome(Terrain.Desert)).toBe('desert');
    expect(resolveBuildingGroundBiome(Terrain.Mountain)).toBe('mountain');
    expect(resolveBuildingGroundBiome(Terrain.Snow)).toBe('snow');
    expect(resolveBuildingGroundBiome(Terrain.Swamp)).toBe('swamp');
    expect(resolveBuildingGroundBiome(Terrain.Water)).toBe('meadow');

    for (const biome of ['meadow', 'forest', 'desert', 'mountain', 'snow', 'swamp'] as const) {
      const pal = getBuildingGroundPalette(biome);
      expect(pal.vergeAlpha).toBeGreaterThan(0.2);
      expect(pal.earthAlpha).toBeGreaterThan(0.2);
      expect(pal.shadowAlpha).toBeGreaterThan(0.1);
      expect(pal.vergeAlpha).toBeLessThanOrEqual(1);
    }
  });

  test('scales ground aprons across Castle, Sawmill, Mine, and GuardTower with deterministic variance', () => {
    const castle = computeBuildingGroundBlend(BuildingType.Castle, Terrain.Grass, 1.0, 1, 10, 10, true);
    const sawmill = computeBuildingGroundBlend(BuildingType.Sawmill, Terrain.Grass, 1.0, 2, 12, 10, true);
    const mine = computeBuildingGroundBlend(BuildingType.Mine, Terrain.Mountain, 1.0, 3, 14, 10, true);
    const tower = computeBuildingGroundBlend(BuildingType.GuardTower, Terrain.Grass, 1.0, 4, 16, 10, true);
    const underBuild = computeBuildingGroundBlend(BuildingType.Castle, Terrain.Grass, 0.25, 1, 10, 10, true);
    const shrouded = computeBuildingGroundBlend(BuildingType.Castle, Terrain.Grass, 1.0, 1, 10, 10, false);

    expect(castle.scaleX).toBeGreaterThan(sawmill.scaleX);
    expect(sawmill.scaleX).toBeGreaterThan(tower.scaleX);
    expect(mine.biome).toBe('mountain');
    expect(mine.offsetY).toBe(6);
    expect(castle.offsetY).toBe(3);
    expect(underBuild.scaleX).toBeLessThan(castle.scaleX);
    expect(shrouded.alpha).toBeLessThan(castle.alpha);

    const repeat = computeBuildingGroundBlend(BuildingType.Castle, Terrain.Grass, 1.0, 1, 10, 10, true);
    expect(repeat).toEqual(castle);
    expect(castle.variant).toBeGreaterThanOrEqual(0);
    expect(castle.variant).toBeLessThanOrEqual(3);
  });

  test('evaluateOrganicApronSample feathers strictly to zero at outer edges and fills interior', () => {
    for (let v = 0; v < 4; v++) {
      const center = evaluateOrganicApronSample(0, 0, v);
      expect(center.verge).toBeGreaterThan(0.8);
      expect(center.earth).toBeGreaterThan(0.8);
      expect(center.shadow).toBeGreaterThan(0.8);

      for (const [ex, ey] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
        [-0.98, -0.98],
        [0.98, 0.98],
      ]) {
        const edge = evaluateOrganicApronSample(ex, ey, v);
        expect(edge.verge).toBe(0);
        expect(edge.earth).toBe(0);
        expect(edge.shadow).toBe(0);
      }
    }
  });
});
