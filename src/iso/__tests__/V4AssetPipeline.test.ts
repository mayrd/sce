import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  resolveCarryHandOffset,
  resolveUnitDeathFrame,
  resolveUnitV4Dir4,
  resolveV4IdleFrame,
  resolveV4WorkFrame,
} from '../IsoAnimationMath';
import {
  V4_FACTION_BUILDING_SHARDS,
  V4_FACTION_UNIT_SHARDS,
  V4_MIGRATED_BUILDINGS,
  V4_MIGRATED_UNITS,
  hasV4Building,
  hasV4Unit,
} from '../V4AssetRegistry';

const SPRITES_DIR = path.resolve(__dirname, '../../../assets/sprites');
const MAX_SHARD_BYTES = 1536 * 1024;
const MAX_SHARD_DIM = 2048;

const EXPECTED_ROMAN_BUILDINGS = [
  'romans_castle',
  'romans_fortress',
  'romans_tower',
  'romans_barracks',
  'romans_residence_s',
  'romans_residence_m',
  'romans_woodcutter',
  'romans_forester',
  'romans_sawmill',
  'romans_stonecutter',
  'romans_mine',
  'romans_smelter',
  'romans_toolsmith',
  'romans_weaponsmith',
  'romans_storage',
  'romans_farm',
  'romans_mill',
  'romans_bakery',
  'romans_fisherman',
  'romans_waterworks',
  'romans_butcher',
  'romans_ranch',
  'romans_brewery',
  'romans_vineyard',
  'romans_winery',
  'romans_healer',
  'romans_small_temple',
  'romans_large_temple',
] as const;

const EXPECTED_ROMAN_DECORS = [
  'romans_decor_small',
  'romans_decor_medium',
  'romans_decor_grand',
] as const;

const EXPECTED_ROMAN_UNITS = [
  'settler',
  'settler_carry',
  'woodcutter',
  'builder',
  'swordsman',
  'swordsman_r1',
  'swordsman_r2',
  'swordsman_r3',
  'swordsman_r4',
  'archer',
  'archer_r1',
  'archer_r2',
  'archer_r3',
  'archer_r4',
  'farmer',
  'geologist',
  'miner',
] as const;

describe('Studio Asset Pipeline v4 shards, parity & pure helpers', () => {
  test('V4AssetRegistry.ts contains zero PixiJS or DOM imports', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../V4AssetRegistry.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]pixi\.js['"]/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  test('v4_manifest.json matches generated registry shards and passes mobile budgets', () => {
    const manifestPath = path.join(SPRITES_DIR, 'v4_manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    const allBFrames = new Set<string>();
    for (const sh of V4_FACTION_BUILDING_SHARDS.romans ?? []) {
      const jp = path.join(SPRITES_DIR, path.basename(sh.json));
      const wp = path.join(SPRITES_DIR, path.basename(sh.image));
      expect(fs.existsSync(jp)).toBe(true);
      expect(fs.existsSync(wp)).toBe(true);
      expect(fs.statSync(wp).size).toBeLessThanOrEqual(MAX_SHARD_BYTES);
      const data = JSON.parse(fs.readFileSync(jp, 'utf8'));
      expect(data.meta.size.w).toBeLessThanOrEqual(MAX_SHARD_DIM);
      expect(data.meta.size.h).toBeLessThanOrEqual(MAX_SHARD_DIM);
      expect(data.meta.scale).toBe('3');
      for (const k of Object.keys(data.frames)) allBFrames.add(k);
    }

    for (const bk of EXPECTED_ROMAN_BUILDINGS) {
      expect(V4_MIGRATED_BUILDINGS.has(bk)).toBe(true);
      expect(hasV4Building(bk)).toBe(true);
      expect(allBFrames.has(bk)).toBe(true);
      for (const st of [1, 2, 3]) {
        expect(allBFrames.has(`${bk}_build_${st}`)).toBe(true);
      }
    }

    for (const dk of EXPECTED_ROMAN_DECORS) {
      expect(V4_MIGRATED_BUILDINGS.has(dk)).toBe(true);
      expect(hasV4Building(dk)).toBe(true);
      expect(allBFrames.has(dk)).toBe(true);
      for (const st of [1, 2, 3]) {
        expect(allBFrames.has(`${dk}_build_${st}`)).toBe(true);
      }
    }

    // Dedicated 3D mechanisms
    for (let i = 0; i < 8; i++) {
      expect(allBFrames.has(`romans_mill_blades_${i}`)).toBe(true);
      expect(allBFrames.has(`romans_mill_shadow_${i}`)).toBe(true);
    }
    for (let i = 0; i < 4; i++) {
      expect(allBFrames.has(`romans_saw_${i}`)).toBe(true);
      expect(allBFrames.has(`romans_bakery_fire_${i}`)).toBe(true);
      expect(allBFrames.has(`romans_mine_fire_${i}`)).toBe(true);
    }
    for (let i = 0; i < 2; i++) {
      expect(allBFrames.has(`romans_minecart_${i}`)).toBe(true);
    }

    const allUFrames = new Set<string>();
    const allTFrames = new Set<string>();
    for (const sh of V4_FACTION_UNIT_SHARDS.romans ?? []) {
      const jp = path.join(SPRITES_DIR, path.basename(sh.json));
      const wp = path.join(SPRITES_DIR, path.basename(sh.image));
      const tjp = path.join(SPRITES_DIR, path.basename(sh.tunicJson));
      const twp = path.join(SPRITES_DIR, path.basename(sh.tunicImage));
      expect(fs.statSync(wp).size).toBeLessThanOrEqual(MAX_SHARD_BYTES);
      expect(fs.statSync(twp).size).toBeLessThanOrEqual(MAX_SHARD_BYTES);
      const uData = JSON.parse(fs.readFileSync(jp, 'utf8'));
      const tData = JSON.parse(fs.readFileSync(tjp, 'utf8'));
      expect(uData.meta.size.w).toBeLessThanOrEqual(MAX_SHARD_DIM);
      expect(uData.meta.size.h).toBeLessThanOrEqual(MAX_SHARD_DIM);
      expect(uData.meta.scale).toBe('3');
      for (const k of Object.keys(uData.frames)) {
        allUFrames.add(k);
        expect(tData.frames[`${k}_tunic`]).toBeDefined();
      }
      for (const k of Object.keys(tData.frames)) allTFrames.add(k);
    }

    expect(allUFrames.size).toBe(allTFrames.size);
    for (const role of EXPECTED_ROMAN_UNITS) {
      expect(V4_MIGRATED_UNITS.has(`romans_${role}`)).toBe(true);
      expect(hasV4Unit('romans', role)).toBe(true);
      for (const d of ['s', 'se', 'e', 'ne', 'n']) {
        for (let f = 0; f < 12; f++) expect(allUFrames.has(`romans_${role}_walk_${d}_${f}`)).toBe(true);
      }
      for (const d of ['se', 'ne']) {
        for (let f = 0; f < 4; f++) {
          expect(allUFrames.has(`romans_${role}_idle_${d}_${f}`)).toBe(true);
          expect(allUFrames.has(`romans_${role}_crouch_${d}_${f}`)).toBe(true);
        }
        for (let f = 0; f < 6; f++) expect(allUFrames.has(`romans_${role}_death_${d}_${f}`)).toBe(true);
        if (role !== 'settler' && role !== 'settler_carry') {
          for (let f = 0; f < 8; f++) expect(allUFrames.has(`romans_${role}_work_${d}_${f}`)).toBe(true);
        }
      }
    }

    // Legacy fallback remains false for unmigrated factions
    expect(hasV4Building('vikings_castle')).toBe(false);
    expect(hasV4Unit('vikings', 'swordsman')).toBe(false);
    expect(hasV4Unit('egyptians', 'archer')).toBe(false);
    expect(Object.keys(manifest.buildings).length).toBeGreaterThanOrEqual(29);
    expect(Object.keys(manifest.units).length).toBeGreaterThanOrEqual(9);
  });

  test('V4_BUILDING_DOORS includes exact finite door metadata for all 26 Roman buildings', () => {
    const { V4_BUILDING_DOORS } = require('../V4AssetRegistry');
    for (const bk of EXPECTED_ROMAN_BUILDINGS) {
      const d = V4_BUILDING_DOORS[bk];
      expect(d).toBeDefined();
      expect(Number.isFinite(d.x)).toBe(true);
      expect(Number.isFinite(d.y)).toBe(true);
      expect(Number.isFinite(d.w) && d.w >= 7).toBe(true);
      expect(Number.isFinite(d.h) && d.h >= 11).toBe(true);
      expect(['sw', 'se']).toContain(d.side);
      expect(['door', 'arch', 'open']).toContain(d.style);
    }
    expect(V4_BUILDING_DOORS.romans_toolsmith.side).toBe('se');
    expect(V4_BUILDING_DOORS.romans_mill.side).toBe('se');
    expect(V4_BUILDING_DOORS.romans_mine.style).toBe('arch');
    expect(V4_BUILDING_DOORS.romans_waterworks.style).toBe('open');
  });

  test('pure v4 animation math helpers map directions, death collapse, work/idle cycles, and carry offsets', () => {
    expect(resolveUnitV4Dir4(false)).toBe('se');
    expect(resolveUnitV4Dir4(true)).toBe('ne');

    expect(resolveUnitDeathFrame(1.0)).toBe(0);
    expect(resolveUnitDeathFrame(0.5)).toBe(3);
    expect(resolveUnitDeathFrame(0.0)).toBe(5);

    expect(resolveV4WorkFrame(0)).toBe(0);
    expect(resolveV4WorkFrame(3)).toBe(4);
    expect(resolveV4WorkFrame(5.99)).toBe(7);

    const idleF = resolveV4IdleFrame(2.5, 7);
    expect(idleF).toBeGreaterThanOrEqual(0);
    expect(idleF).toBeLessThan(4);

    const off = resolveCarryHandOffset('romans', 'se');
    expect(Number.isFinite(off.x)).toBe(true);
    expect(Number.isFinite(off.y)).toBe(true);
    expect(typeof off.inFront).toBe('boolean');

    // Fallback for unmigrated faction
    const vkOff = resolveCarryHandOffset('vikings', 'se');
    expect(Number.isFinite(vkOff.x)).toBe(true);
  });
});
