/**
 * S4WN v3 — Pure Architectural Building Silhouettes & Construction Visuals
 *
 * AUTO-GENERATED silhouette bounds by `scripts/iso_sprites/extract_building_silhouettes.py`.
 * Zero PixiJS/DOM dependencies so progressive construction geometry stays 100% unit-testable.
 */

import { BuildingType } from '../economy/types';

export interface BuildingSilhouette {
  /** Logical frame width in world px (@1x). */
  frameW: number;
  /** Logical frame height in world px (@1x). */
  frameH: number;
  /** Topmost opaque sprite row in logical px from frame top. */
  contentTop: number;
  /** Bottommost opaque sprite row in logical px from frame top. */
  contentBottom: number;
  /** 8 bottom-to-top `[leftX, rightX]` spans relative to frame center (`frameW / 2`). */
  bands: ReadonlyArray<readonly [number, number]>;
}

const DEFAULT_SILHOUETTE: BuildingSilhouette = {
  frameW: 114,
  frameH: 107,
  contentTop: 18,
  contentBottom: 102,
  bands: [
    [-48, 48],
    [-46, 46],
    [-42, 42],
    [-38, 38],
    [-34, 34],
    [-28, 28],
    [-20, 20],
    [-10, 10],
  ],
};

export const BUILDING_SILHOUETTES: Readonly<Record<string, BuildingSilhouette>> = {
  romans_castle: { frameW: 148, frameH: 138, contentTop: 6, contentBottom: 137, bands: [[-38, 35], [-58, 57], [-66, 66], [-59, 58.5], [-58.5, 58], [-47, 36.5], [-33, 17.5], [-7.5, 10]] },
  romans_woodcutter: { frameW: 106, frameH: 101, contentTop: 16, contentBottom: 100, bands: [[-29.5, 24.5], [-46.5, 39.5], [-47, 40], [-46, 45.5], [-45, 40.5], [-40.5, 40], [-26, 24], [-24.5, 18]] },
  romans_forester: { frameW: 106, frameH: 101, contentTop: 26, contentBottom: 100, bands: [[-20, 21], [-36.5, 37], [-46.5, 46.5], [-46, 45], [-34.5, 36], [-34, 25.5], [-29, 25.5], [-11.5, 17.5]] },
  romans_sawmill: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-26, 31], [-43.5, 46], [-53.5, 54], [-49.5, 49.5], [-45, 43.5], [-42, 39.5], [-34.5, 25.5], [-21, 20.5]] },
  romans_stonecutter: { frameW: 106, frameH: 101, contentTop: 21.5, contentBottom: 100, bands: [[-17, 15], [-35.5, 33.5], [-47, 46.5], [-41, 41.5], [-40, 39], [-35.5, 34.5], [-21.5, 19], [-15.5, 16.5]] },
  romans_mine: { frameW: 106, frameH: 101, contentTop: 23.5, contentBottom: 100, bands: [[-23, 22], [-38, 36], [-47.5, 47], [-44, 45], [-35.5, 40], [-28, 36], [-20.5, 32.5], [-11.5, 24]] },
  romans_fisherman: { frameW: 106, frameH: 101, contentTop: 28, contentBottom: 100, bands: [[-19, 19], [-34.5, 35], [-46, 45.5], [-46, 47], [-41.5, 42], [-26.5, 35.5], [-24, 28.5], [-8, 22]] },
  romans_waterworks: { frameW: 106, frameH: 101, contentTop: 22.5, contentBottom: 100, bands: [[-16, 15], [-32, 31.5], [-46.5, 46], [-41.5, 40.5], [-32, 34], [-33, 28], [-28, 26], [-11.5, 20]] },
  romans_farm: { frameW: 120, frameH: 114, contentTop: 35, contentBottom: 113, bands: [[-16.5, 15.5], [-32.5, 32.5], [-48.5, 48.5], [-52.5, 52.5], [-38.5, 38.5], [-38.5, 27.5], [-31, 19], [-13, 10]] },
  romans_mill: { frameW: 120, frameH: 114, contentTop: 5.5, contentBottom: 113, bands: [[-30, 28.5], [-48.5, 48], [-52, 52], [-34, 35], [-22.5, 24], [-22.5, 26], [-24, 28], [-10.5, 28]] },
  romans_bakery: { frameW: 120, frameH: 114, contentTop: 27, contentBottom: 113, bands: [[-21, 19.5], [-39, 39], [-52.5, 52.5], [-51.5, 52], [-39.5, 41.5], [-31.5, 35], [-31, 29], [-26, 11.5]] },
  romans_butcher: { frameW: 120, frameH: 114, contentTop: 18.5, contentBottom: 113, bands: [[-24.5, 27.5], [-45, 47], [-53.5, 54.5], [-52, 50], [-46, 35.5], [-37, 33.5], [-30.5, 29.5], [-24.5, 8.5]] },
  romans_ranch: { frameW: 120, frameH: 114, contentTop: 35, contentBottom: 113, bands: [[-17, 16.5], [-33, 33], [-49, 49], [-53, 53], [-38.5, 38.5], [-38.5, 27.5], [-31.5, 19], [-13.5, 10]] },
  romans_brewery: { frameW: 120, frameH: 114, contentTop: 11.5, contentBottom: 113, bands: [[-42.5, 18.5], [-54, 46], [-52.5, 54.5], [-53.5, 51.5], [-41, 46], [-28.5, 45.5], [-27.5, 43.5], [-20, 34]] },
  romans_smelter: { frameW: 120, frameH: 114, contentTop: 12.5, contentBottom: 113, bands: [[-21, 21], [-42.5, 42.5], [-53, 52.5], [-40.5, 41], [-32.5, 34.5], [-31, 28], [-10, 21], [12, 25.5]] },
  romans_toolsmith: { frameW: 120, frameH: 114, contentTop: 26, contentBottom: 113, bands: [[-29.5, 29.5], [-44.5, 45.5], [-54, 54], [-49.5, 51], [-44, 45.5], [-44.5, 45.5], [-27, 29], [-7.5, 21.5]] },
  romans_weaponsmith: { frameW: 120, frameH: 114, contentTop: 18.5, contentBottom: 113, bands: [[-30.5, 29.5], [-45, 47.5], [-53.5, 53.5], [-46.5, 47.5], [-42.5, 45], [-36.5, 33.5], [-37, 20], [-18.5, 16.5]] },
  romans_residence_s: { frameW: 106, frameH: 101, contentTop: 16.5, contentBottom: 100, bands: [[-25, 24.5], [-37, 39.5], [-47, 47.5], [-43.5, 44.5], [-32, 32.5], [-33.5, 35], [-23, 30], [-4, 22]] },
  romans_residence_m: { frameW: 120, frameH: 114, contentTop: 17.5, contentBottom: 113, bands: [[-25.5, 29], [-44.5, 46], [-54, 54], [-45.5, 45.5], [-40, 35], [-31, 29], [-30.5, 26.5], [-17, 20.5]] },
  romans_storage: { frameW: 120, frameH: 114, contentTop: 26.5, contentBottom: 113, bands: [[-20.5, 17], [-39, 37], [-52.5, 52], [-50.5, 52.5], [-40, 46.5], [-41, 40.5], [-28.5, 39.5], [-8, 30.5]] },
  romans_tower: { frameW: 120, frameH: 114, contentTop: 1, contentBottom: 109, bands: [[-27.5, 25.5], [-37, 36.5], [-27, 28], [-21, 21.5], [-22.5, 23], [-21.5, 22], [-19.5, 19.5], [-0.5, 16]] },
  romans_fortress: { frameW: 148, frameH: 138, contentTop: 14.5, contentBottom: 137, bands: [[-43, 37], [-60, 60], [-66.5, 65.5], [-65.5, 66], [-61.5, 61], [-59, 58.5], [-24.5, 30], [-7, 21.5]] },
  romans_barracks: { frameW: 120, frameH: 114, contentTop: 34, contentBottom: 113, bands: [[-15, 18], [-32, 33.5], [-50, 50.5], [-51, 51], [-43.5, 39], [-42.5, 27], [-35.5, 17], [-17.5, 12]] },
  romans_healer: { frameW: 106, frameH: 101, contentTop: 17.5, contentBottom: 100, bands: [[-21, 18], [-37, 34], [-46.5, 46.5], [-37, 43], [-30, 32], [-23.5, 30], [-21, 23], [-17.5, 9.5]] },
  vikings_castle: { frameW: 148, frameH: 138, contentTop: 26.5, contentBottom: 137, bands: [[-26.5, 25.5], [-51.5, 49], [-65.5, 64.5], [-63, 62.5], [-62, 61.5], [-36.5, 34], [-24, 27.5], [-8.5, 24]] },
  vikings_woodcutter: { frameW: 106, frameH: 101, contentTop: 9.5, contentBottom: 100, bands: [[-25.5, 25.5], [-41.5, 41], [-48, 47.5], [-41.5, 44], [-31.5, 36.5], [-27, 33], [-22, 27], [7.5, 24]] },
  vikings_forester: { frameW: 106, frameH: 101, contentTop: 23.5, contentBottom: 100, bands: [[-16, 15.5], [-32, 31.5], [-46.5, 46], [-42, 42.5], [-30.5, 28.5], [-29.5, 24], [-23, 20], [-1, 16]] },
  vikings_sawmill: { frameW: 120, frameH: 114, contentTop: 20.5, contentBottom: 113, bands: [[-23, 22], [-42, 41.5], [-53.5, 53], [-48.5, 47], [-37.5, 46.5], [-28.5, 34.5], [-18, 31.5], [-15.5, 0.5]] },
  vikings_stonecutter: { frameW: 106, frameH: 101, contentTop: 19, contentBottom: 100, bands: [[-19, 17.5], [-36, 35], [-46.5, 46.5], [-39.5, 40.5], [-32.5, 38.5], [-26, 27], [-10.5, 21.5], [8, 20]] },
  vikings_mine: { frameW: 106, frameH: 101, contentTop: 23.5, contentBottom: 100, bands: [[-28, 29.5], [-42, 40.5], [-46.5, 47.5], [-47, 47], [-40, 40.5], [-36, 35], [-28.5, 28], [-20.5, 18]] },
  vikings_fisherman: { frameW: 106, frameH: 101, contentTop: 25, contentBottom: 100, bands: [[-23.5, 25], [-39.5, 35.5], [-47.5, 47], [-41.5, 45.5], [-32, 37], [-25, 29.5], [-17, 25.5], [-8, 21.5]] },
  vikings_waterworks: { frameW: 106, frameH: 101, contentTop: 17.5, contentBottom: 100, bands: [[-19, 15], [-35, 34], [-46.5, 46], [-38, 38.5], [-31, 31.5], [-27, 26.5], [-21.5, 24], [-17, 15]] },
  vikings_farm: { frameW: 120, frameH: 114, contentTop: 28, contentBottom: 113, bands: [[-16, 16], [-35, 35], [-50, 50.5], [-52.5, 53], [-40, 40.5], [-25.5, 34], [-19.5, 26], [0.5, 20.5]] },
  vikings_mill: { frameW: 120, frameH: 114, contentTop: 5, contentBottom: 113, bands: [[-34, 31], [-47, 46], [-43, 42.5], [-35.5, 22], [-20, 22], [-21.5, 24], [-19, 20], [-14.5, 16.5]] },
  vikings_bakery: { frameW: 120, frameH: 114, contentTop: 16.5, contentBottom: 113, bands: [[-33.5, 33], [-47.5, 49], [-53.5, 54.5], [-44, 48.5], [-42, 37], [-34.5, 35], [-30.5, 18], [5.5, 21]] },
  vikings_butcher: { frameW: 120, frameH: 114, contentTop: 25, contentBottom: 113, bands: [[-23, 20], [-42, 40.5], [-53.5, 53], [-47.5, 50.5], [-47.5, 36.5], [-33.5, 31.5], [-28, 19.5], [-23.5, -4]] },
  vikings_ranch: { frameW: 120, frameH: 114, contentTop: 22, contentBottom: 113, bands: [[-16.5, 18.5], [-39, 37], [-53, 53], [-49.5, 50], [-38, 33], [-36.5, 27.5], [-30.5, 23], [-5, 17]] },
  vikings_brewery: { frameW: 120, frameH: 114, contentTop: 14, contentBottom: 113, bands: [[-48, 37], [-55, 52], [-49, 49], [-48.5, 54], [-43.5, 49.5], [-34.5, 42], [-29, 36.5], [-31.5, 26]] },
  vikings_smelter: { frameW: 120, frameH: 114, contentTop: 17, contentBottom: 113, bands: [[-27, 26], [-44, 44.5], [-53, 53], [-47, 45.5], [-33, 34.5], [-27, 26.5], [-20, 19], [-20, 18]] },
  vikings_toolsmith: { frameW: 120, frameH: 114, contentTop: 20, contentBottom: 113, bands: [[-31, 24], [-46, 45], [-53.5, 53.5], [-44, 45.5], [-43.5, 43.5], [-29.5, 37.5], [-20, 33.5], [-16, 1.5]] },
  vikings_weaponsmith: { frameW: 120, frameH: 114, contentTop: 17.5, contentBottom: 113, bands: [[-25.5, 25.5], [-44.5, 45.5], [-53.5, 53], [-43.5, 46.5], [-38, 41], [-31.5, 31], [-29, 23.5], [8, 22.5]] },
  vikings_residence_s: { frameW: 106, frameH: 101, contentTop: 18, contentBottom: 100, bands: [[-23, 23.5], [-39.5, 39.5], [-47, 47], [-40, 42], [-36.5, 37.5], [-31, 34.5], [-21, 29], [4.5, 24]] },
  vikings_residence_m: { frameW: 120, frameH: 114, contentTop: 16.5, contentBottom: 113, bands: [[-20, 18], [-40, 37.5], [-53.5, 53], [-47.5, 50], [-36, 38], [-27.5, 35.5], [-7, 29.5], [11, 29]] },
  vikings_storage: { frameW: 120, frameH: 114, contentTop: 12, contentBottom: 113, bands: [[-23.5, 22.5], [-45, 44], [-53.5, 53.5], [-43, 46], [-40, 40.5], [-30, 35], [-26.5, 27], [8.5, 25.5]] },
  vikings_tower: { frameW: 120, frameH: 114, contentTop: 1, contentBottom: 109, bands: [[-23, 23], [-32.5, 32], [-18.5, 25], [-17, 19], [-20, 19], [-21, 20], [-21, 20], [-7.5, 6]] },
  vikings_fortress: { frameW: 148, frameH: 138, contentTop: 21.5, contentBottom: 137, bands: [[-20.5, 22.5], [-45.5, 47], [-66.5, 66.5], [-69, 69], [-66, 66], [-60.5, 60], [-51, 33], [-14, 27]] },
  vikings_barracks: { frameW: 120, frameH: 114, contentTop: 22, contentBottom: 113, bands: [[-18.5, 17.5], [-39, 38.5], [-53, 53], [-45, 46.5], [-39.5, 32.5], [-33, 25.5], [-30.5, 20], [-5, 18]] },
  vikings_healer: { frameW: 106, frameH: 101, contentTop: 12.5, contentBottom: 100, bands: [[-20, 28], [-38.5, 43.5], [-47, 48], [-43.5, 43.5], [-35, 35.5], [-31, 29.5], [-23.5, 23], [1.5, 19.5]] },
  incas_castle: { frameW: 148, frameH: 138, contentTop: 35, contentBottom: 137, bands: [[-20, 19], [-41.5, 41.5], [-63, 62.5], [-61.5, 61], [-50.5, 51], [-40.5, 43.5], [-20.5, 34], [-6.5, 17.5]] },
  incas_woodcutter: { frameW: 106, frameH: 101, contentTop: 16.5, contentBottom: 100, bands: [[-17, 18], [-34.5, 36], [-46.5, 47], [-38.5, 40.5], [-33.5, 29], [-31, 30], [-22.5, 25], [-5.5, 20]] },
  incas_forester: { frameW: 106, frameH: 101, contentTop: 12.5, contentBottom: 100, bands: [[-18.5, 17], [-38.5, 36], [-46.5, 46], [-35, 35], [-30.5, 31.5], [-27.5, 31.5], [-19.5, 26], [-5.5, 21]] },
  incas_sawmill: { frameW: 120, frameH: 114, contentTop: 19, contentBottom: 113, bands: [[-25, 23.5], [-43, 43.5], [-54, 53.5], [-50.5, 49], [-41.5, 44], [-42.5, 38], [-34.5, 19], [-16, 13.5]] },
  incas_stonecutter: { frameW: 106, frameH: 101, contentTop: 18.5, contentBottom: 100, bands: [[-26.5, 23.5], [-42, 40.5], [-48, 47.5], [-43.5, 43.5], [-30, 33], [-30, 33], [-27, 24], [-21.5, 5.5]] },
  incas_mine: { frameW: 106, frameH: 101, contentTop: 23.5, contentBottom: 100, bands: [[-29, 26], [-42.5, 41], [-48, 48], [-39.5, 45.5], [-39.5, 42.5], [-28.5, 40], [-20.5, 36.5], [-7, 31]] },
  incas_fisherman: { frameW: 106, frameH: 101, contentTop: 11.5, contentBottom: 100, bands: [[-22, 22.5], [-39.5, 39.5], [-47.5, 47], [-41, 41.5], [-32, 30.5], [-31.5, 32.5], [-22.5, 27.5], [-7, 22.5]] },
  incas_waterworks: { frameW: 106, frameH: 101, contentTop: 13.5, contentBottom: 100, bands: [[-21, 21.5], [-38.5, 38.5], [-48, 47.5], [-40.5, 41], [-37, 37.5], [-24, 34], [-24.5, 16.5], [-14, 13.5]] },
  incas_farm: { frameW: 120, frameH: 114, contentTop: 25, contentBottom: 113, bands: [[-19, 17], [-37, 35.5], [-52.5, 52], [-48.5, 48.5], [-36.5, 41.5], [-34.5, 31], [-27, 23.5], [-8.5, 18.5]] },
  incas_mill: { frameW: 120, frameH: 114, contentTop: 2, contentBottom: 110, bands: [[-30, 27], [-42.5, 41.5], [-39, 38.5], [-29, 22.5], [-20.5, 26], [-24.5, 24], [-22, 21.5], [-11, 11]] },
  incas_bakery: { frameW: 120, frameH: 114, contentTop: 22, contentBottom: 113, bands: [[-21, 20.5], [-40, 41], [-53.5, 53.5], [-48, 47.5], [-39.5, 44.5], [-40, 35.5], [-28, 30.5], [-21, 24]] },
  incas_butcher: { frameW: 120, frameH: 114, contentTop: 8, contentBottom: 113, bands: [[-25.5, 27.5], [-48.5, 49.5], [-54, 53.5], [-40, 45], [-40.5, 45], [-40, 34.5], [-30.5, 29], [-10.5, 23]] },
  incas_ranch: { frameW: 120, frameH: 114, contentTop: 26, contentBottom: 113, bands: [[-18, 17.5], [-35, 34.5], [-52.5, 51.5], [-49, 48.5], [-35.5, 37], [-19, 32.5], [-20, 27.5], [-15, 12]] },
  incas_brewery: { frameW: 120, frameH: 114, contentTop: 20, contentBottom: 113, bands: [[-22, 23], [-42.5, 44], [-54, 54], [-44, 46.5], [-41, 46.5], [-40.5, 38], [-30.5, 29], [-9, 23]] },
  incas_smelter: { frameW: 120, frameH: 114, contentTop: 16, contentBottom: 113, bands: [[-21.5, 20.5], [-43.5, 41.5], [-52.5, 52], [-41.5, 45.5], [-32.5, 45], [-31, 36.5], [-30, 30.5], [-22.5, 19]] },
  incas_toolsmith: { frameW: 120, frameH: 114, contentTop: 20.5, contentBottom: 113, bands: [[-19.5, 20], [-40.5, 40], [-52.5, 52], [-40, 43], [-37, 42.5], [-38.5, 33], [-30.5, 24.5], [-22, 9]] },
  incas_weaponsmith: { frameW: 120, frameH: 114, contentTop: 20, contentBottom: 113, bands: [[-21.5, 21], [-41, 40], [-54, 53.5], [-47, 48], [-41, 29.5], [-40, 26], [-31, 23.5], [-10, 17.5]] },
  incas_residence_s: { frameW: 106, frameH: 101, contentTop: 15, contentBottom: 100, bands: [[-19, 19.5], [-37.5, 38], [-47.5, 47], [-39, 38.5], [-30.5, 32], [-32.5, 30.5], [-27.5, 22], [-22.5, 5]] },
  incas_residence_m: { frameW: 120, frameH: 114, contentTop: 5, contentBottom: 113, bands: [[-23.5, 22.5], [-46.5, 45.5], [-51, 50.5], [-36.5, 42], [-33.5, 41], [-35.5, 43.5], [-33.5, 32.5], [-25.5, 5]] },
  incas_storage: { frameW: 120, frameH: 114, contentTop: 15.5, contentBottom: 113, bands: [[-22, 20], [-42.5, 40.5], [-53.5, 53.5], [-45, 47.5], [-34, 37], [-35.5, 39], [-24, 33.5], [-5, 27]] },
  incas_tower: { frameW: 120, frameH: 114, contentTop: 1, contentBottom: 109, bands: [[-23, 22], [-36.5, 36], [-24.5, 24.5], [-19.5, 19], [-18, 17.5], [-16.5, 22], [-16.5, 16.5], [-17.5, 17]] },
  incas_fortress: { frameW: 148, frameH: 138, contentTop: 21.5, contentBottom: 137, bands: [[-28, 28], [-53, 52.5], [-68.5, 68], [-63.5, 63], [-56.5, 56.5], [-54, 44.5], [-47.5, 23.5], [-4.5, 20.5]] },
  incas_barracks: { frameW: 120, frameH: 114, contentTop: 22, contentBottom: 113, bands: [[-15.5, 21], [-35.5, 40], [-53, 53.5], [-48, 47.5], [-46, 31.5], [-44.5, 23], [-34.5, 18.5], [-13, 13.5]] },
  incas_healer: { frameW: 106, frameH: 101, contentTop: 16.5, contentBottom: 100, bands: [[-16.5, 16], [-33.5, 33.5], [-47.5, 47], [-42, 43], [-32.5, 41], [-33, 26], [-25.5, 22.5], [-13.5, 14.5]] },
  egyptians_castle: { frameW: 148, frameH: 138, contentTop: 34.5, contentBottom: 137, bands: [[-23.5, 24], [-46, 45.5], [-64.5, 64], [-67, 66.5], [-61.5, 61.5], [-42, 41], [-23, 22.5], [-8.5, 9]] },
  egyptians_woodcutter: { frameW: 106, frameH: 101, contentTop: 26.5, contentBottom: 100, bands: [[-16.5, 16.5], [-31, 31.5], [-46.5, 46], [-45.5, 45.5], [-38, 37], [-33, 37], [-31.5, 21], [-15.5, 17.5]] },
  egyptians_forester: { frameW: 106, frameH: 101, contentTop: 13, contentBottom: 100, bands: [[-27, 26], [-42, 41.5], [-48, 48], [-42.5, 44.5], [-38, 30.5], [-28.5, 28.5], [-18.5, 26.5], [-15, 20.5]] },
  egyptians_sawmill: { frameW: 120, frameH: 114, contentTop: 31, contentBottom: 113, bands: [[-16, 15.5], [-34, 34], [-52, 51.5], [-49, 49], [-41.5, 37], [-39, 35.5], [-23.5, 22.5], [-19.5, 19]] },
  egyptians_stonecutter: { frameW: 106, frameH: 101, contentTop: 18.5, contentBottom: 100, bands: [[-16.5, 16], [-32, 31.5], [-46.5, 46], [-40, 39.5], [-39, 36], [-39, 34.5], [-20.5, 34], [-19, 16.5]] },
  egyptians_mine: { frameW: 106, frameH: 101, contentTop: 23.5, contentBottom: 100, bands: [[-16.5, 14.5], [-31.5, 30.5], [-45.5, 45.5], [-44.5, 45.5], [-34, 39], [-28.5, 36], [-21.5, 33.5], [-17.5, 23.5]] },
  egyptians_fisherman: { frameW: 106, frameH: 101, contentTop: 23.5, contentBottom: 100, bands: [[-18.5, 19.5], [-35, 35.5], [-47.5, 47], [-46.5, 46.5], [-37.5, 42], [-28, 28.5], [-21, 29], [-17.5, 17.5]] },
  egyptians_waterworks: { frameW: 106, frameH: 101, contentTop: 26.5, contentBottom: 100, bands: [[-15, 15], [-29, 29], [-45.5, 45], [-44, 43.5], [-43, 35.5], [-34, 35.5], [-25.5, 28], [-13, 15]] },
  egyptians_farm: { frameW: 120, frameH: 114, contentTop: 40, contentBottom: 113, bands: [[-14.5, 14.5], [-29.5, 28.5], [-45, 44.5], [-53, 52.5], [-42, 49], [-39, 44.5], [-30, 29], [-13.5, 21]] },
  egyptians_mill: { frameW: 120, frameH: 114, contentTop: 5, contentBottom: 113, bands: [[-26.5, 26], [-46, 45], [-46, 44.5], [-22.5, 26.5], [-20, 23], [-20, 19], [-29.5, 20.5], [-32, 9.5]] },
  egyptians_bakery: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-16.5, 17], [-35, 35], [-52, 51.5], [-46.5, 46], [-42, 39.5], [-32, 38.5], [-23.5, 22], [-21, 13]] },
  egyptians_butcher: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-19, 18], [-37.5, 37.5], [-53, 52.5], [-47, 47], [-33.5, 41], [-32.5, 25], [-26.5, 20.5], [-25.5, 8.5]] },
  egyptians_ranch: { frameW: 120, frameH: 114, contentTop: 23.5, contentBottom: 113, bands: [[-20.5, 23.5], [-38.5, 39.5], [-53, 53], [-50, 50], [-43.5, 34.5], [-41.5, 28.5], [-32, 20.5], [-20.5, 18.5]] },
  egyptians_brewery: { frameW: 120, frameH: 114, contentTop: 21.5, contentBottom: 113, bands: [[-29.5, 26], [-45, 43], [-54, 54], [-46.5, 50], [-38, 44], [-38.5, 42.5], [-22.5, 40.5], [-21, 19]] },
  egyptians_smelter: { frameW: 120, frameH: 114, contentTop: 23.5, contentBottom: 113, bands: [[-18.5, 20], [-39, 38.5], [-53.5, 53], [-48, 49.5], [-40.5, 34.5], [-28, 31], [-25, 29.5], [-5, 13]] },
  egyptians_toolsmith: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-16.5, 17.5], [-38, 37.5], [-52.5, 52.5], [-46, 47], [-39.5, 33.5], [-35, 32], [-33.5, 21], [-14.5, 19.5]] },
  egyptians_weaponsmith: { frameW: 120, frameH: 114, contentTop: 24.5, contentBottom: 113, bands: [[-18, 17], [-36.5, 35.5], [-53, 52.5], [-49, 49], [-37.5, 45], [-35.5, 42], [-34.5, 24.5], [-17.5, 20]] },
  egyptians_residence_s: { frameW: 106, frameH: 101, contentTop: 12.5, contentBottom: 100, bands: [[-18, 19.5], [-38, 37.5], [-46.5, 46.5], [-35.5, 35.5], [-28.5, 31.5], [-28.5, 31.5], [-15.5, 27], [-10.5, 23.5]] },
  egyptians_residence_m: { frameW: 120, frameH: 114, contentTop: 14.5, contentBottom: 113, bands: [[-21.5, 21], [-43.5, 43.5], [-53.5, 53], [-40, 41], [-35, 36], [-34.5, 33], [-34.5, 32.5], [-22, 16.5]] },
  egyptians_storage: { frameW: 120, frameH: 114, contentTop: 25, contentBottom: 113, bands: [[-17, 17.5], [-36, 35], [-52.5, 52.5], [-47.5, 49], [-39, 41.5], [-38, 40.5], [-31, 39], [-12, 14.5]] },
  egyptians_tower: { frameW: 120, frameH: 114, contentTop: 2, contentBottom: 110, bands: [[-22.5, 21.5], [-40.5, 40], [-33.5, 33], [-24, 23.5], [-22, 21.5], [-20.5, 20], [-20, 19.5], [-19, 18.5]] },
  egyptians_fortress: { frameW: 148, frameH: 138, contentTop: 31, contentBottom: 137, bands: [[-20.5, 20], [-43, 42.5], [-64, 63.5], [-57.5, 57.5], [-53.5, 53], [-52, 51.5], [-43.5, 46.5], [-18, 8.5]] },
  egyptians_barracks: { frameW: 120, frameH: 114, contentTop: 28, contentBottom: 113, bands: [[-19, 20], [-37, 37], [-53.5, 53], [-52, 51.5], [-40.5, 33.5], [-40, 20.5], [-36.5, 19.5], [-17.5, 18.5]] },
  egyptians_healer: { frameW: 106, frameH: 101, contentTop: 21.5, contentBottom: 100, bands: [[-23, 24], [-39, 40], [-47.5, 47.5], [-43.5, 43.5], [-30, 39], [-27.5, 31], [-27.5, 25.5], [-18, 17.5]] },
  ottomans_castle: { frameW: 148, frameH: 138, contentTop: 28, contentBottom: 137, bands: [[-23, 20], [-45, 44], [-65.5, 64.5], [-60.5, 60.5], [-57.5, 56.5], [-48.5, 39], [-37.5, 24.5], [-26, -4.5]] },
  ottomans_woodcutter: { frameW: 106, frameH: 101, contentTop: 13, contentBottom: 100, bands: [[-18, 16.5], [-37, 36.5], [-46.5, 46], [-35, 33.5], [-27.5, 26.5], [-27.5, 26.5], [-16, 23.5], [-4, 3.5]] },
  ottomans_forester: { frameW: 106, frameH: 101, contentTop: 16.5, contentBottom: 100, bands: [[-18, 18], [-37, 36], [-46.5, 46.5], [-35.5, 36], [-30, 30], [-33.5, 33], [-22, 30.5], [-10.5, 16]] },
  ottomans_sawmill: { frameW: 120, frameH: 114, contentTop: 28.5, contentBottom: 113, bands: [[-18.5, 18.5], [-37.5, 37.5], [-52.5, 52.5], [-50.5, 50.5], [-38, 43.5], [-37, 35.5], [-34, 19.5], [-20, 14.5]] },
  ottomans_stonecutter: { frameW: 106, frameH: 101, contentTop: 15.5, contentBottom: 100, bands: [[-18, 16.5], [-35.5, 35], [-46, 46], [-34.5, 38], [-29, 30], [-29, 25], [-27.5, 19.5], [-10.5, 4.5]] },
  ottomans_mine: { frameW: 106, frameH: 101, contentTop: 27.5, contentBottom: 100, bands: [[-15.5, 15], [-30, 29.5], [-45.5, 45], [-44.5, 43.5], [-38, 35], [-32.5, 27], [-29, 19], [-21, 13.5]] },
  ottomans_fisherman: { frameW: 106, frameH: 101, contentTop: 20.5, contentBottom: 100, bands: [[-16.5, 15.5], [-33, 33], [-46.5, 46.5], [-42, 42], [-31.5, 33.5], [-27.5, 32.5], [-18.5, 23.5], [-5, 19]] },
  ottomans_waterworks: { frameW: 106, frameH: 101, contentTop: 5, contentBottom: 100, bands: [[-22, 21.5], [-41.5, 40.5], [-44, 43], [-25.5, 24.5], [-24, 23], [-27.5, 26.5], [-18, 17], [-5, 4]] },
  ottomans_farm: { frameW: 120, frameH: 114, contentTop: 24.5, contentBottom: 113, bands: [[-18.5, 17], [-37.5, 36.5], [-52.5, 52], [-44, 46], [-40, 30], [-32.5, 25], [-33, 21], [-18, 5.5]] },
  ottomans_mill: { frameW: 120, frameH: 114, contentTop: 3, contentBottom: 111, bands: [[-23, 22.5], [-43, 42.5], [-38, 37], [-22, 21.5], [-20.5, 20.5], [-20.5, 20], [-17, 17], [-6, 5.5]] },
  ottomans_bakery: { frameW: 120, frameH: 114, contentTop: 29, contentBottom: 113, bands: [[-17, 17], [-35.5, 35.5], [-52, 51.5], [-47.5, 47.5], [-42, 46.5], [-39.5, 37.5], [-33.5, 32], [-18.5, 21]] },
  ottomans_butcher: { frameW: 120, frameH: 114, contentTop: 18, contentBottom: 113, bands: [[-19.5, 18.5], [-40, 39.5], [-52, 51.5], [-40.5, 46], [-32.5, 38.5], [-32.5, 32], [-29.5, 29], [-13.5, 13]] },
  ottomans_ranch: { frameW: 120, frameH: 114, contentTop: 23.5, contentBottom: 113, bands: [[-17.5, 20], [-36, 37], [-52.5, 53], [-50, 49.5], [-42.5, 39.5], [-42.5, 35.5], [-26, 22.5], [-2.5, 17]] },
  ottomans_brewery: { frameW: 120, frameH: 114, contentTop: 17, contentBottom: 113, bands: [[-21, 20], [-42, 41.5], [-53, 52.5], [-44.5, 42], [-40, 35], [-34.5, 35.5], [-23, 23.5], [-11.5, 11]] },
  ottomans_smelter: { frameW: 120, frameH: 114, contentTop: 6, contentBottom: 113, bands: [[-20.5, 19], [-41.5, 40.5], [-48.5, 48], [-36, 29.5], [-35, 23.5], [-24.5, 15], [-13, 13], [5, 14.5]] },
  ottomans_toolsmith: { frameW: 120, frameH: 114, contentTop: 21, contentBottom: 113, bands: [[-21, 20.5], [-41, 40.5], [-53, 52.5], [-42.5, 43.5], [-40, 43], [-40.5, 36], [-33, 15.5], [-18.5, 16.5]] },
  ottomans_weaponsmith: { frameW: 120, frameH: 114, contentTop: 15.5, contentBottom: 113, bands: [[-23, 22.5], [-43, 43], [-54.5, 54], [-45, 46.5], [-41.5, 33], [-40, 24.5], [-28.5, 9], [-16.5, 19.5]] },
  ottomans_residence_s: { frameW: 106, frameH: 101, contentTop: 5, contentBottom: 100, bands: [[-19.5, 19.5], [-39.5, 39.5], [-40, 39.5], [-28.5, 28.5], [-29, 29.5], [-29, 29.5], [-32, 32.5], [-21, 19]] },
  ottomans_residence_m: { frameW: 120, frameH: 114, contentTop: 5, contentBottom: 113, bands: [[-22, 30.5], [-46, 51], [-53.5, 51.5], [-38.5, 40], [-38.5, 43], [-40.5, 44], [-42, 41.5], [-30.5, 29.5]] },
  ottomans_storage: { frameW: 120, frameH: 114, contentTop: 15, contentBottom: 113, bands: [[-21, 21], [-43.5, 42], [-53.5, 53.5], [-43.5, 46.5], [-38.5, 42], [-37, 39.5], [-33, 37], [-16, 20]] },
  ottomans_tower: { frameW: 120, frameH: 114, contentTop: 1, contentBottom: 109, bands: [[-25.5, 25], [-32.5, 31.5], [-20, 20], [-16.5, 16.5], [-12, 11.5], [-13, 12.5], [-9.5, 9], [-3.5, 3]] },
  ottomans_fortress: { frameW: 148, frameH: 138, contentTop: 16.5, contentBottom: 137, bands: [[-29.5, 29], [-53.5, 53.5], [-67, 67], [-58.5, 58], [-58, 58], [-58.5, 57.5], [-52, 50.5], [-8.5, 7.5]] },
  ottomans_barracks: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-18, 17.5], [-37, 36], [-52, 51.5], [-44, 46.5], [-45, 30.5], [-42, 29], [-29.5, 22], [-3.5, 14.5]] },
  ottomans_healer: { frameW: 106, frameH: 101, contentTop: 20, contentBottom: 100, bands: [[-16.5, 16], [-33, 33], [-46, 45.5], [-38, 37.5], [-29, 36.5], [-29.5, 28], [-27, 24.5], [-9.5, 8]] },
  greeks_castle: { frameW: 148, frameH: 138, contentTop: 41, contentBottom: 137, bands: [[-32, 28.5], [-50, 47.5], [-59.5, 57], [-66.5, 66.5], [-60.5, 60], [-54.5, 53], [-38, 45.5], [-20.5, 30]] },
  greeks_woodcutter: { frameW: 106, frameH: 101, contentTop: 22, contentBottom: 100, bands: [[-15, 14], [-30.5, 30.5], [-46, 45.5], [-42, 42.5], [-31.5, 33], [-33, 27], [-22, 25], [-3, 18]] },
  greeks_forester: { frameW: 106, frameH: 101, contentTop: 23, contentBottom: 100, bands: [[-16.5, 15.5], [-31, 31], [-46, 45.5], [-42.5, 43], [-34, 32.5], [-29, 29], [-21, 28.5], [-3, 22]] },
  greeks_sawmill: { frameW: 120, frameH: 114, contentTop: 26, contentBottom: 113, bands: [[-16.5, 16], [-33.5, 34], [-51.5, 51.5], [-50.5, 50], [-37, 43], [-37.5, 35], [-34.5, 20], [-14.5, 16]] },
  greeks_stonecutter: { frameW: 106, frameH: 101, contentTop: 25, contentBottom: 100, bands: [[-19.5, 18.5], [-34.5, 34.5], [-47, 46.5], [-46.5, 46.5], [-39, 37.5], [-24, 26.5], [-24, 26.5], [-13.5, 21.5]] },
  greeks_mine: { frameW: 106, frameH: 101, contentTop: 26.5, contentBottom: 100, bands: [[-26, 18.5], [-36.5, 35.5], [-47, 46.5], [-44, 45.5], [-36, 38.5], [-28, 33.5], [-22.5, 29.5], [-9, 23]] },
  greeks_fisherman: { frameW: 106, frameH: 101, contentTop: 23.5, contentBottom: 100, bands: [[-17.5, 17.5], [-33.5, 32], [-46.5, 46], [-45.5, 47], [-36.5, 41.5], [-26.5, 31], [-20, 29], [-3, 21]] },
  greeks_waterworks: { frameW: 106, frameH: 101, contentTop: 14.5, contentBottom: 100, bands: [[-16.5, 16], [-34, 33], [-46, 45.5], [-36, 36], [-28, 28], [-28.5, 28], [-30, 30], [-9.5, 21]] },
  greeks_farm: { frameW: 120, frameH: 114, contentTop: 25, contentBottom: 113, bands: [[-17, 16.5], [-35.5, 35], [-52.5, 52], [-48.5, 48], [-45.5, 45], [-39.5, 37], [-33.5, 22.5], [-14.5, 18.5]] },
  greeks_mill: { frameW: 120, frameH: 114, contentTop: 3, contentBottom: 111, bands: [[-37.5, 36.5], [-46, 45], [-44, 43], [-30.5, 29.5], [-23, 21.5], [-22, 21], [-24, 22.5], [-15.5, 14]] },
  greeks_bakery: { frameW: 120, frameH: 114, contentTop: 23.5, contentBottom: 113, bands: [[-17, 17.5], [-36, 35], [-52.5, 52], [-46, 46.5], [-41, 38.5], [-42, 29.5], [-33, 29.5], [-13.5, 21.5]] },
  greeks_butcher: { frameW: 120, frameH: 114, contentTop: 27, contentBottom: 113, bands: [[-19.5, 18], [-36.5, 35], [-52.5, 52], [-50, 50.5], [-37.5, 42.5], [-37.5, 38], [-36, 28], [-16, 22]] },
  greeks_ranch: { frameW: 120, frameH: 114, contentTop: 26, contentBottom: 113, bands: [[-17, 16], [-34.5, 33], [-51.5, 51], [-49, 49], [-43.5, 35], [-40.5, 25], [-34.5, 21], [-15, 15.5]] },
  greeks_brewery: { frameW: 120, frameH: 114, contentTop: 20.5, contentBottom: 113, bands: [[-22.5, 21.5], [-41, 41.5], [-53.5, 53], [-44.5, 45.5], [-38, 43.5], [-37.5, 37], [-36.5, 28.5], [-12.5, 21.5]] },
  greeks_smelter: { frameW: 120, frameH: 114, contentTop: 20, contentBottom: 113, bands: [[-23.5, 24], [-42, 41], [-53.5, 53.5], [-48, 49], [-40.5, 36.5], [-31, 37.5], [-28, 26.5], [-22.5, 5]] },
  greeks_toolsmith: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-20, 19], [-42, 39.5], [-53, 53], [-46.5, 46.5], [-42.5, 45.5], [-42.5, 38.5], [-31.5, 33.5], [-9.5, 26]] },
  greeks_weaponsmith: { frameW: 120, frameH: 114, contentTop: 25, contentBottom: 113, bands: [[-17.5, 16.5], [-34.5, 34], [-52, 51.5], [-48.5, 48], [-41.5, 43], [-42, 43], [-33, 28.5], [-17.5, 20]] },
  greeks_residence_s: { frameW: 106, frameH: 101, contentTop: 16.5, contentBottom: 100, bands: [[-21, 20.5], [-40, 38], [-48, 47.5], [-40.5, 43], [-39, 33.5], [-33.5, 35], [-24, 33.5], [-14, 25]] },
  greeks_residence_m: { frameW: 120, frameH: 114, contentTop: 15, contentBottom: 113, bands: [[-19.5, 19], [-42, 41.5], [-52, 52], [-45, 45.5], [-38, 37], [-37, 29], [-38, 27.5], [-19, 22.5]] },
  greeks_storage: { frameW: 120, frameH: 114, contentTop: 19, contentBottom: 113, bands: [[-25, 19.5], [-45, 39], [-54, 53], [-45.5, 48], [-39, 39.5], [-41, 40], [-28, 41.5], [-6.5, 30.5]] },
  greeks_tower: { frameW: 120, frameH: 114, contentTop: 1, contentBottom: 109, bands: [[-24, 23.5], [-33, 33], [-22.5, 22.5], [-21, 21], [-20.5, 20.5], [-22.5, 22], [-22, 22.5], [-5.5, 32]] },
  greeks_fortress: { frameW: 148, frameH: 138, contentTop: 17, contentBottom: 137, bands: [[-44.5, 46.5], [-57, 58.5], [-67.5, 68.5], [-66, 63.5], [-57.5, 59], [-57.5, 59], [-52, 49], [-17, 11]] },
  greeks_barracks: { frameW: 120, frameH: 114, contentTop: 27.5, contentBottom: 113, bands: [[-17.5, 16.5], [-34, 33.5], [-52, 51.5], [-49, 48.5], [-45.5, 46], [-40.5, 31.5], [-34.5, 18], [-14.5, 14]] },
  greeks_healer: { frameW: 106, frameH: 101, contentTop: 18, contentBottom: 100, bands: [[-21, 18.5], [-38, 35], [-47.5, 46.5], [-40, 41], [-32, 33], [-33.5, 33.5], [-33, 34.5], [-9, 24.5]] },
  romans_vineyard: { frameW: 120, frameH: 114, contentTop: 39, contentBottom: 113, bands: [[-21, 13.5], [-39.5, 29], [-52, 43.5], [-51.5, 53.5], [-47, 50.5], [-48, 42], [-41, 27], [-24.5, 3]] },
  romans_winery: { frameW: 120, frameH: 114, contentTop: 11.5, contentBottom: 113, bands: [[-32, 32.5], [-51.5, 52], [-54, 53.5], [-54.5, 54], [-52.5, 49.5], [-35.5, 29], [-34.5, 28.5], [-21.5, 22.5]] },
  vikings_apiary: { frameW: 106, frameH: 101, contentTop: 11.5, contentBottom: 100, bands: [[-31.5, 27.5], [-44, 43], [-47, 47.5], [-37, 41.5], [-35, 37.5], [-26.5, 34.5], [-23, 28], [-9, 26]] },
  incas_agave: { frameW: 120, frameH: 114, contentTop: 23, contentBottom: 113, bands: [[-18.5, 17.5], [-37, 36], [-53, 52], [-47, 49], [-34, 34], [-30.5, 32.5], [-18.5, 24], [-3.5, 18]] },
};

export function getBuildingSilhouette(key: string): BuildingSilhouette {
  return BUILDING_SILHOUETTES[key] ?? DEFAULT_SILHOUETTE;
}

export function sampleSilhouetteSpan(
  sil: BuildingSilhouette,
  heightFrac: number,
): { leftX: number; rightX: number; relY: number } {
  const f = Math.max(0, Math.min(1, heightFrac));
  const n = sil.bands.length;
  const anchorY = sil.frameH * 0.78;
  const relY = sil.contentBottom - (sil.contentBottom - sil.contentTop) * f - anchorY;
  if (n === 0) {
    return { leftX: -32, rightX: 32, relY };
  }
  const scaled = f * (n - 1);
  const i0 = Math.min(n - 1, Math.max(0, Math.floor(scaled)));
  const i1 = Math.min(n - 1, i0 + 1);
  const t = scaled - i0;
  const [l0, r0] = sil.bands[i0];
  const [l1, r1] = sil.bands[i1];
  return {
    leftX: l0 + (l1 - l0) * t,
    rightX: r0 + (r1 - r0) * t,
    relY,
  };
}

export type ConstructionVisualStage =
  | 'digging'
  | 'materials'
  | 'foundation'
  | 'walls'
  | 'roof'
  | 'finishing';

export type ConstructionSpriteKey =
  | 'construct_0'
  | 'construct_1'
  | 'construct_2'
  | 'construct_3';

/** Subtle architectural tint so shared hand-painted construction sprites blend with each faction. */
export function getConstructionFactionTint(nation: string): number {
  switch (nation) {
    case 'romans':
      return 0xffffff;
    case 'greeks':
      return 0xf5f6fa;
    case 'vikings':
      return 0xede7de;
    case 'egyptians':
      return 0xfff2d8;
    case 'incas':
      return 0xf6efe0;
    case 'ottomans':
      return 0xfdf6e6;
    default:
      return 0xffffff;
  }
}

export interface ConstructionVisualState {
  stage: ConstructionVisualStage;
  revealFrac: number;
  siteScale: number;
  baseSpriteKey: ConstructionSpriteKey | null;
  baseSpriteAlpha: number;
  nextSpriteKey: ConstructionSpriteKey | null;
  nextSpriteAlpha: number;
  finishedSpriteAlpha: number;
  incomingScaleY: number;
  transitionDust: number;
  workZoneRelY: number;
  barRelY: number;
  buildLineRelY: number;
  peakRelY: number;
  baseRelY: number;
  activeLeftX: number;
  activeRightX: number;
  baseLeftX: number;
  baseRightX: number;
  groundPadScaleX: number;
  groundPadScaleY: number;
  builtTint: number;
}

function smoothStep(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

function lerpConstructionTint(p: number): number {
  const t = Math.max(0, Math.min(1, p));
  const r = Math.round(0xf5 + (0xff - 0xf5) * t);
  const g = Math.round(0xec + (0xff - 0xec) * t);
  const b = Math.round(0xdc + (0xff - 0xdc) * t);
  return (r << 16) | (g << 8) | b;
}

export function computeConstructionVisuals(
  sil: BuildingSilhouette,
  progress: number,
  phase?: 'digging' | 'materials' | 'building' | 'complete',
  digProgress?: number,
): ConstructionVisualState {
  const p = Math.max(0, Math.min(1, progress));
  const anchorY = sil.frameH * 0.78;
  const peakRelY = sil.contentTop - anchorY;
  const baseRelY = sil.contentBottom - anchorY;
  const spanLow = sampleSilhouetteSpan(sil, 0.14);
  const spanWide = sampleSilhouetteSpan(sil, 0.28);
  const footprintW = Math.max(24, spanLow.rightX - spanLow.leftX, spanWide.rightX - spanWide.leftX);
  const siteScale = Math.round(Math.max(0.68, Math.min(1.26, footprintW / 110)) * 1000) / 1000;

  const h0 = -39 * siteScale;
  const h1 = -45 * siteScale;
  const h2 = -73 * siteScale;
  const h3 = -74 * siteScale;

  const preBuild = p <= 0.005 && (phase === 'digging' || phase === 'materials');
  if (preBuild) {
    const isDigging = phase === 'digging';
    const dp = Math.max(0, Math.min(1, digProgress ?? 0));
    const topRelY = h0;
    return {
      stage: isDigging ? 'digging' : 'materials',
      revealFrac: 0,
      siteScale,
      baseSpriteKey: 'construct_0',
      baseSpriteAlpha: isDigging ? 0.72 + 0.28 * dp : 1,
      nextSpriteKey: null,
      nextSpriteAlpha: 0,
      finishedSpriteAlpha: 0,
      incomingScaleY: 1,
      transitionDust: isDigging ? 0.35 : 0,
      workZoneRelY: (isDigging ? -4 : -6) * siteScale,
      barRelY: Math.min(-34, topRelY - 8),
      buildLineRelY: topRelY,
      peakRelY,
      baseRelY,
      activeLeftX: spanLow.leftX,
      activeRightX: spanLow.rightX,
      baseLeftX: spanLow.leftX,
      baseRightX: spanLow.rightX,
      groundPadScaleX: siteScale,
      groundPadScaleY: siteScale,
      builtTint: lerpConstructionTint(0),
    };
  }

  if (p >= 1.0) {
    const topSpan = sampleSilhouetteSpan(sil, 1.0);
    return {
      stage: 'finishing',
      revealFrac: 1.0,
      siteScale,
      baseSpriteKey: null,
      baseSpriteAlpha: 0,
      nextSpriteKey: null,
      nextSpriteAlpha: 0,
      finishedSpriteAlpha: 1,
      incomingScaleY: 1,
      transitionDust: 0,
      workZoneRelY: peakRelY * 0.5,
      barRelY: Math.min(-34, peakRelY - 8),
      buildLineRelY: peakRelY,
      peakRelY,
      baseRelY,
      activeLeftX: topSpan.leftX,
      activeRightX: topSpan.rightX,
      baseLeftX: spanLow.leftX,
      baseRightX: spanLow.rightX,
      groundPadScaleX: siteScale,
      groundPadScaleY: siteScale,
      builtTint: 0xffffff,
    };
  }

  let stage: ConstructionVisualStage;
  let baseSpriteKey: ConstructionSpriteKey | null;
  let baseSpriteAlpha: number;
  let nextSpriteKey: ConstructionSpriteKey | null = null;
  let nextSpriteAlpha = 0;
  let finishedSpriteAlpha = 0;
  let incomingScaleY = 1;
  let transitionDust = 0;
  let topRelY: number;
  let workZoneRelY: number;

  if (p < 0.24) {
    stage = 'foundation';
    if (p < 0.10) {
      const t = p / 0.10;
      const inA = smoothStep(t);
      const outA = 1 - smoothStep((t - 0.45) / 0.55);
      baseSpriteKey = 'construct_0';
      baseSpriteAlpha = outA;
      nextSpriteKey = 'construct_1';
      nextSpriteAlpha = inA;
      incomingScaleY = 0.985 + 0.015 * inA;
      transitionDust = Math.sin(t * Math.PI);
    } else {
      baseSpriteKey = 'construct_1';
      baseSpriteAlpha = 1;
    }
    topRelY = h0 + (h1 - h0) * smoothStep(p / 0.24);
    workZoneRelY = -16 * siteScale;
  } else if (p < 0.54) {
    stage = 'walls';
    if (p < 0.36) {
      const t = (p - 0.24) / 0.12;
      const inA = smoothStep(t);
      const outA = 1 - smoothStep((t - 0.45) / 0.55);
      baseSpriteKey = 'construct_1';
      baseSpriteAlpha = outA;
      nextSpriteKey = 'construct_2';
      nextSpriteAlpha = inA;
      incomingScaleY = 0.985 + 0.015 * inA;
      transitionDust = Math.sin(t * Math.PI);
    } else {
      baseSpriteKey = 'construct_2';
      baseSpriteAlpha = 1;
    }
    topRelY = h1 + (h2 - h1) * smoothStep((p - 0.24) / 0.30);
    workZoneRelY = -34 * siteScale;
  } else if (p < 0.80) {
    stage = 'roof';
    if (p < 0.66) {
      const t = (p - 0.54) / 0.12;
      const inA = smoothStep(t);
      const outA = 1 - smoothStep((t - 0.45) / 0.55);
      baseSpriteKey = 'construct_2';
      baseSpriteAlpha = outA;
      nextSpriteKey = 'construct_3';
      nextSpriteAlpha = inA;
      incomingScaleY = 0.985 + 0.015 * inA;
      transitionDust = Math.sin(t * Math.PI);
    } else {
      baseSpriteKey = 'construct_3';
      baseSpriteAlpha = 1;
    }
    topRelY = h2 + (h3 - h2) * smoothStep((p - 0.54) / 0.26);
    workZoneRelY = -48 * siteScale;
  } else {
    stage = 'finishing';
    const t = Math.min(1, (p - 0.80) / 0.18);
    finishedSpriteAlpha = smoothStep(Math.min(1, t * 1.35));
    baseSpriteKey = t >= 1 ? null : 'construct_3';
    baseSpriteAlpha = t >= 1 ? 0 : 1 - smoothStep((t - 0.25) / 0.65);
    incomingScaleY = 0.99 + 0.01 * finishedSpriteAlpha;
    transitionDust = t >= 1 ? 0 : Math.sin(t * Math.PI);
    topRelY = h3 + (peakRelY - h3) * smoothStep(t);
    workZoneRelY = Math.max(-56, peakRelY * 0.6);
  }

  const activeSpan = sampleSilhouetteSpan(sil, Math.max(0.14, p));

  return {
    stage,
    revealFrac: p,
    siteScale,
    baseSpriteKey,
    baseSpriteAlpha,
    nextSpriteKey,
    nextSpriteAlpha,
    finishedSpriteAlpha,
    incomingScaleY,
    transitionDust,
    workZoneRelY,
    barRelY: Math.min(-34, topRelY - 8),
    buildLineRelY: topRelY,
    peakRelY,
    baseRelY,
    activeLeftX: activeSpan.leftX,
    activeRightX: activeSpan.rightX,
    baseLeftX: spanLow.leftX,
    baseRightX: spanLow.rightX,
    groundPadScaleX: siteScale,
    groundPadScaleY: siteScale,
    builtTint: lerpConstructionTint(p),
  };
}

/** Map BuildingType enum to architectural sprite suffix. */
export function buildingSpriteSuffix(kind: BuildingType): string {
  switch (kind) {
    case BuildingType.Castle:
      return 'castle';
    case BuildingType.Woodcutter:
      return 'woodcutter';
    case BuildingType.Forester:
      return 'forester';
    case BuildingType.Sawmill:
      return 'sawmill';
    case BuildingType.Stonecutter:
      return 'stonecutter';
    case BuildingType.Mine:
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return 'mine';
    case BuildingType.Fisherman:
      return 'fisherman';
    case BuildingType.Waterworks:
      return 'waterworks';
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
      return 'farm';
    case BuildingType.Vineyard:
      return 'vineyard';
    case BuildingType.Winery:
      return 'winery';
    case BuildingType.Apiary:
      return 'apiary';
    case BuildingType.AgaveFarm:
      return 'agave';
    case BuildingType.Mill:
      return 'mill';
    case BuildingType.Bakery:
      return 'bakery';
    case BuildingType.Butcher:
    case BuildingType.Slaughterhouse:
      return 'butcher';
    case BuildingType.PigRanch:
    case BuildingType.GoatRanch:
    case BuildingType.GooseRanch:
    case BuildingType.SheepRanch:
    case BuildingType.DonkeyRanch:
      return 'ranch';
    case BuildingType.Brewery:
    case BuildingType.MeadMaker:
    case BuildingType.Distillery:
      return 'brewery';
    case BuildingType.Smelter:
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return 'smelter';
    case BuildingType.Toolsmith:
      return 'toolsmith';
    case BuildingType.Weaponsmith:
    case BuildingType.WeaponFoundry:
      return 'weaponsmith';
    case BuildingType.SmallResidence:
      return 'residence_s';
    case BuildingType.MediumResidence:
    case BuildingType.LargeResidence:
      return 'residence_m';
    case BuildingType.StorageYard:
    case BuildingType.Storehouse:
      return 'storage';
    case BuildingType.GuardTower:
      return 'tower';
    case BuildingType.Fortress:
      return 'fortress';
    case BuildingType.Barracks:
      return 'barracks';
    case BuildingType.Healer:
      return 'healer';
    default:
      return 'residence_s';
  }
}

/** Full sprite key for a finished building (`nation_kind`). */
export function buildingSpriteKey(
  kind: BuildingType,
  nation: 'romans' | 'vikings' | 'incas' | 'egyptians' | 'ottomans' | 'greeks',
): string {
  if (kind === BuildingType.Vineyard) return 'romans_vineyard';
  if (kind === BuildingType.Winery) return 'romans_winery';
  if (kind === BuildingType.Apiary) return 'vikings_apiary';
  if (kind === BuildingType.AgaveFarm) return 'incas_agave';
  return `${nation}_${buildingSpriteSuffix(kind)}`;
}
