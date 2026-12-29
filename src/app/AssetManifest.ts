/**
 * SCE — Settlers Couch Edition (Mobile Isometric Asset Manifest)
 *
 * Pure, zero-dependency manifest of every runtime sprite atlas, nation pack,
 * and PWA UI asset. Validated at build time by `scripts/validate_assets.mjs`.
 */

export const ASSET_VERSION = 'iso-v38';

export function versionedAssetUrl(url: string): string {
  return `${url}?v=${ASSET_VERSION}`;
}

export type SpriteBuildingNation =
  | 'romans'
  | 'vikings'
  | 'incas'
  | 'egyptians'
  | 'ottomans'
  | 'greeks';

export const SPRITE_BUILDING_NATIONS: readonly SpriteBuildingNation[] = [
  'romans',
  'vikings',
  'incas',
  'egyptians',
  'ottomans',
  'greeks',
] as const;

export type PlayableNation = SpriteBuildingNation | 'trojans' | 'dark';

export const ALL_NATIONS: readonly PlayableNation[] = [
  'romans',
  'vikings',
  'incas',
  'egyptians',
  'ottomans',
  'greeks',
  'trojans',
  'dark',
] as const;

/** Playable factions in the streamlined Mobile Isometric Couch Edition. */
export const HUMAN_NATIONS: readonly SpriteBuildingNation[] = [
  'romans',
  'vikings',
  'incas',
  'egyptians',
  'ottomans',
  'greeks',
] as const;

export interface NationMeta {
  id: PlayableNation;
  label: string;
  tagline: string;
  color: string;
  opposing: PlayableNation;
  warriorName: string;
}

export const NATION_META: Record<PlayableNation, NationMeta> = {
  romans: {
    id: 'romans',
    label: 'Romans',
    tagline: 'Stone & Bread',
    color: '#e5534b',
    opposing: 'vikings',
    warriorName: 'Roman Swordsman',
  },
  vikings: {
    id: 'vikings',
    label: 'Vikings',
    tagline: 'Timber & Mead',
    color: '#4ea1ff',
    opposing: 'romans',
    warriorName: 'Viking Axe Warrior',
  },
  incas: {
    id: 'incas',
    label: 'Incas',
    tagline: 'Terraces & Gold',
    color: '#2db87a',
    opposing: 'romans',
    warriorName: 'Inca Sun Warrior',
  },
  egyptians: {
    id: 'egyptians',
    label: 'Egyptians',
    tagline: 'Pyramids & Nile',
    color: '#e8b838',
    opposing: 'ottomans',
    warriorName: 'Khopesh Warrior',
  },
  ottomans: {
    id: 'ottomans',
    label: 'Ottomans',
    tagline: 'Domes & Steel',
    color: '#c93b6b',
    opposing: 'greeks',
    warriorName: 'Ottoman Janissary',
  },
  greeks: {
    id: 'greeks',
    label: 'Greeks',
    tagline: 'Marble & Phalanx',
    color: '#3b9ed8',
    opposing: 'ottomans',
    warriorName: 'Greek Hoplite',
  },
  trojans: {
    id: 'trojans',
    label: 'Trojans',
    tagline: 'Marble & Powder',
    color: '#e6b85c',
    opposing: 'greeks',
    warriorName: 'Trojan Hoplite',
  },
  dark: {
    id: 'dark',
    label: 'Dark Tribe',
    tagline: 'Obsidian & Spores',
    color: '#b96cff',
    opposing: 'romans',
    warriorName: 'Shadow Warrior',
  },
};

export type PlayerColorId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export const PLAYER_COLOR_COUNT = 10;

export const PLAYER_COLOR_IDS: readonly PlayerColorId[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
] as const;

export interface PlayerColorEntry {
  readonly id: PlayerColorId;
  readonly hex: string;
  readonly num: number;
  readonly name: string;
}

/** Distinct high-contrast player tint, banner, border & minimap colors (1..10). */
export const PLAYER_COLORS: Record<PlayerColorId, PlayerColorEntry> = {
  1: { id: 1, hex: '#e5534b', num: 0xe5534b, name: 'Crimson' },
  2: { id: 2, hex: '#4ea1ff', num: 0x4ea1ff, name: 'Azure' },
  3: { id: 3, hex: '#3ec985', num: 0x3ec985, name: 'Emerald' },
  4: { id: 4, hex: '#f2b84b', num: 0xf2b84b, name: 'Gold' },
  5: { id: 5, hex: '#a864ff', num: 0xa864ff, name: 'Violet' },
  6: { id: 6, hex: '#ff7f32', num: 0xff7f32, name: 'Orange' },
  7: { id: 7, hex: '#22d3ee', num: 0x22d3ee, name: 'Turquoise' },
  8: { id: 8, hex: '#f462b0', num: 0xf462b0, name: 'Rose' },
  9: { id: 9, hex: '#eef2f7', num: 0xeef2f7, name: 'Ivory' },
  10: { id: 10, hex: '#454d5e', num: 0x454d5e, name: 'Obsidian' },
};

export function normalizePlayerColorId(
  value: unknown,
  fallback: PlayerColorId = 1,
): PlayerColorId {
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= PLAYER_COLOR_COUNT
  ) {
    return value as PlayerColorId;
  }
  return fallback;
}

export function getPlayerColorById(colorId: number): PlayerColorEntry {
  return PLAYER_COLORS[colorId as PlayerColorId] ?? PLAYER_COLORS[1];
}

export function resolveSeatColorId(
  ownerId: number,
  seatColors?: Readonly<Record<number, number>>,
): PlayerColorId {
  const mapped = seatColors?.[ownerId];
  if (
    typeof mapped === 'number' &&
    Number.isInteger(mapped) &&
    mapped >= 1 &&
    mapped <= PLAYER_COLOR_COUNT
  ) {
    return mapped as PlayerColorId;
  }
  if (Number.isInteger(ownerId) && ownerId >= 1 && ownerId <= PLAYER_COLOR_COUNT) {
    return ownerId as PlayerColorId;
  }
  return 1;
}

export function getPlayerColor(
  ownerId: number,
  seatColors?: Readonly<Record<number, number>>,
): PlayerColorEntry {
  return PLAYER_COLORS[resolveSeatColorId(ownerId, seatColors)];
}

/** Pick `count` distinct color IDs from 1..10 not already in `usedColors`. */
export function pickDistinctPlayerColors(
  usedColors: ReadonlyArray<number>,
  count: number,
): PlayerColorId[] {
  const used = new Set<number>(usedColors);
  const result: PlayerColorId[] = [];
  for (const cid of PLAYER_COLOR_IDS) {
    if (result.length >= count) break;
    if (!used.has(cid)) {
      used.add(cid);
      result.push(cid);
    }
  }
  // Fallback wrap only if count > 10 - used.size
  let idx = 0;
  while (result.length < count) {
    result.push(PLAYER_COLOR_IDS[idx % PLAYER_COLOR_IDS.length]);
    idx++;
  }
  return result;
}

/** Cycle forward 1→2→...→10→1 skipping colors currently held by other active seats. */
export function cycleNextPlayerColor(
  current: PlayerColorId,
  takenByOthers: ReadonlySet<number>,
): PlayerColorId {
  for (let step = 1; step <= PLAYER_COLOR_COUNT; step++) {
    const candidate = (((current - 1 + step) % PLAYER_COLOR_COUNT) + 1) as PlayerColorId;
    if (!takenByOthers.has(candidate)) return candidate;
  }
  return current;
}

export function getOpposingNation(nation: PlayableNation): PlayableNation {
  return NATION_META[nation]?.opposing ?? 'vikings';
}

/** Map any PlayableNation (or legacy save ID like 'mayans') to one of the 6 building atlas architectural styles. */
export function spriteNationKey(nation: PlayableNation | string): SpriteBuildingNation {
  if (
    nation === 'vikings' ||
    nation === 'incas' ||
    nation === 'egyptians' ||
    nation === 'ottomans' ||
    nation === 'greeks'
  ) {
    return nation;
  }
  if (nation === 'mayans') return 'incas';
  return 'romans';
}

export const SPRITE_ATLASES = {
  terrainJson: '/sprites/terrain_atlas.json',
  terrainImage: '/sprites/terrain_atlas.webp',
  natureJson: '/sprites/nature_atlas.json',
  natureImage: '/sprites/nature_atlas.webp',
  buildingsCommonJson: '/sprites/buildings_common_atlas.json',
  buildingsCommonImage: '/sprites/buildings_common_atlas.webp',
  buildingsRomansJson: '/sprites/buildings_romans_atlas.json',
  buildingsRomansImage: '/sprites/buildings_romans_atlas.webp',
  buildingsVikingsJson: '/sprites/buildings_vikings_atlas.json',
  buildingsVikingsImage: '/sprites/buildings_vikings_atlas.webp',
  buildingsIncasJson: '/sprites/buildings_incas_atlas.json',
  buildingsIncasImage: '/sprites/buildings_incas_atlas.webp',
  buildingsEgyptiansJson: '/sprites/buildings_egyptians_atlas.json',
  buildingsEgyptiansImage: '/sprites/buildings_egyptians_atlas.webp',
  buildingsOttomansJson: '/sprites/buildings_ottomans_atlas.json',
  buildingsOttomansImage: '/sprites/buildings_ottomans_atlas.webp',
  buildingsGreeksJson: '/sprites/buildings_greeks_atlas.json',
  buildingsGreeksImage: '/sprites/buildings_greeks_atlas.webp',
  unitsCommonJson: '/sprites/units_common_atlas.json',
  unitsCommonImage: '/sprites/units_common_atlas.webp',
  unitsRomansJson: '/sprites/units_romans_atlas.json',
  unitsRomansImage: '/sprites/units_romans_atlas.webp',
  unitsRomansTunicJson: '/sprites/units_romans_tunic_atlas.json',
  unitsRomansTunicImage: '/sprites/units_romans_tunic_atlas.webp',
  unitsRomansWalkJson: '/sprites/units_romans_walk_atlas.json',
  unitsRomansWalkImage: '/sprites/units_romans_walk_atlas.webp',
  unitsRomansWalkTunicJson: '/sprites/units_romans_walk_tunic_atlas.json',
  unitsRomansWalkTunicImage: '/sprites/units_romans_walk_tunic_atlas.webp',
  unitsVikingsJson: '/sprites/units_vikings_atlas.json',
  unitsVikingsImage: '/sprites/units_vikings_atlas.webp',
  unitsVikingsTunicJson: '/sprites/units_vikings_tunic_atlas.json',
  unitsVikingsTunicImage: '/sprites/units_vikings_tunic_atlas.webp',
  unitsVikingsWalkJson: '/sprites/units_vikings_walk_atlas.json',
  unitsVikingsWalkImage: '/sprites/units_vikings_walk_atlas.webp',
  unitsVikingsWalkTunicJson: '/sprites/units_vikings_walk_tunic_atlas.json',
  unitsVikingsWalkTunicImage: '/sprites/units_vikings_walk_tunic_atlas.webp',
  unitsIncasJson: '/sprites/units_incas_atlas.json',
  unitsIncasImage: '/sprites/units_incas_atlas.webp',
  unitsIncasTunicJson: '/sprites/units_incas_tunic_atlas.json',
  unitsIncasTunicImage: '/sprites/units_incas_tunic_atlas.webp',
  unitsIncasWalkJson: '/sprites/units_incas_walk_atlas.json',
  unitsIncasWalkImage: '/sprites/units_incas_walk_atlas.webp',
  unitsIncasWalkTunicJson: '/sprites/units_incas_walk_tunic_atlas.json',
  unitsIncasWalkTunicImage: '/sprites/units_incas_walk_tunic_atlas.webp',
  unitsEgyptiansJson: '/sprites/units_egyptians_atlas.json',
  unitsEgyptiansImage: '/sprites/units_egyptians_atlas.webp',
  unitsEgyptiansTunicJson: '/sprites/units_egyptians_tunic_atlas.json',
  unitsEgyptiansTunicImage: '/sprites/units_egyptians_tunic_atlas.webp',
  unitsEgyptiansWalkJson: '/sprites/units_egyptians_walk_atlas.json',
  unitsEgyptiansWalkImage: '/sprites/units_egyptians_walk_atlas.webp',
  unitsEgyptiansWalkTunicJson: '/sprites/units_egyptians_walk_tunic_atlas.json',
  unitsEgyptiansWalkTunicImage: '/sprites/units_egyptians_walk_tunic_atlas.webp',
  unitsOttomansJson: '/sprites/units_ottomans_atlas.json',
  unitsOttomansImage: '/sprites/units_ottomans_atlas.webp',
  unitsOttomansTunicJson: '/sprites/units_ottomans_tunic_atlas.json',
  unitsOttomansTunicImage: '/sprites/units_ottomans_tunic_atlas.webp',
  unitsOttomansWalkJson: '/sprites/units_ottomans_walk_atlas.json',
  unitsOttomansWalkImage: '/sprites/units_ottomans_walk_atlas.webp',
  unitsOttomansWalkTunicJson: '/sprites/units_ottomans_walk_tunic_atlas.json',
  unitsOttomansWalkTunicImage: '/sprites/units_ottomans_walk_tunic_atlas.webp',
  unitsGreeksJson: '/sprites/units_greeks_atlas.json',
  unitsGreeksImage: '/sprites/units_greeks_atlas.webp',
  unitsGreeksTunicJson: '/sprites/units_greeks_tunic_atlas.json',
  unitsGreeksTunicImage: '/sprites/units_greeks_tunic_atlas.webp',
  unitsGreeksWalkJson: '/sprites/units_greeks_walk_atlas.json',
  unitsGreeksWalkImage: '/sprites/units_greeks_walk_atlas.webp',
  unitsGreeksWalkTunicJson: '/sprites/units_greeks_walk_tunic_atlas.json',
  unitsGreeksWalkTunicImage: '/sprites/units_greeks_walk_tunic_atlas.webp',
  soldiersRomansJson: '/sprites/soldiers_romans_atlas.json',
  soldiersRomansImage: '/sprites/soldiers_romans_atlas.webp',
  soldiersRomansTunicJson: '/sprites/soldiers_romans_tunic_atlas.json',
  soldiersRomansTunicImage: '/sprites/soldiers_romans_tunic_atlas.webp',
  soldiersRomansWalkJson: '/sprites/soldiers_romans_walk_atlas.json',
  soldiersRomansWalkImage: '/sprites/soldiers_romans_walk_atlas.webp',
  soldiersRomansWalkTunicJson: '/sprites/soldiers_romans_walk_tunic_atlas.json',
  soldiersRomansWalkTunicImage: '/sprites/soldiers_romans_walk_tunic_atlas.webp',
  soldiersVikingsJson: '/sprites/soldiers_vikings_atlas.json',
  soldiersVikingsImage: '/sprites/soldiers_vikings_atlas.webp',
  soldiersVikingsTunicJson: '/sprites/soldiers_vikings_tunic_atlas.json',
  soldiersVikingsTunicImage: '/sprites/soldiers_vikings_tunic_atlas.webp',
  soldiersVikingsWalkJson: '/sprites/soldiers_vikings_walk_atlas.json',
  soldiersVikingsWalkImage: '/sprites/soldiers_vikings_walk_atlas.webp',
  soldiersVikingsWalkTunicJson: '/sprites/soldiers_vikings_walk_tunic_atlas.json',
  soldiersVikingsWalkTunicImage: '/sprites/soldiers_vikings_walk_tunic_atlas.webp',
  soldiersIncasJson: '/sprites/soldiers_incas_atlas.json',
  soldiersIncasImage: '/sprites/soldiers_incas_atlas.webp',
  soldiersIncasTunicJson: '/sprites/soldiers_incas_tunic_atlas.json',
  soldiersIncasTunicImage: '/sprites/soldiers_incas_tunic_atlas.webp',
  soldiersIncasWalkJson: '/sprites/soldiers_incas_walk_atlas.json',
  soldiersIncasWalkImage: '/sprites/soldiers_incas_walk_atlas.webp',
  soldiersIncasWalkTunicJson: '/sprites/soldiers_incas_walk_tunic_atlas.json',
  soldiersIncasWalkTunicImage: '/sprites/soldiers_incas_walk_tunic_atlas.webp',
  soldiersEgyptiansJson: '/sprites/soldiers_egyptians_atlas.json',
  soldiersEgyptiansImage: '/sprites/soldiers_egyptians_atlas.webp',
  soldiersEgyptiansTunicJson: '/sprites/soldiers_egyptians_tunic_atlas.json',
  soldiersEgyptiansTunicImage: '/sprites/soldiers_egyptians_tunic_atlas.webp',
  soldiersEgyptiansWalkJson: '/sprites/soldiers_egyptians_walk_atlas.json',
  soldiersEgyptiansWalkImage: '/sprites/soldiers_egyptians_walk_atlas.webp',
  soldiersEgyptiansWalkTunicJson: '/sprites/soldiers_egyptians_walk_tunic_atlas.json',
  soldiersEgyptiansWalkTunicImage: '/sprites/soldiers_egyptians_walk_tunic_atlas.webp',
  soldiersOttomansJson: '/sprites/soldiers_ottomans_atlas.json',
  soldiersOttomansImage: '/sprites/soldiers_ottomans_atlas.webp',
  soldiersOttomansTunicJson: '/sprites/soldiers_ottomans_tunic_atlas.json',
  soldiersOttomansTunicImage: '/sprites/soldiers_ottomans_tunic_atlas.webp',
  soldiersOttomansWalkJson: '/sprites/soldiers_ottomans_walk_atlas.json',
  soldiersOttomansWalkImage: '/sprites/soldiers_ottomans_walk_atlas.webp',
  soldiersOttomansWalkTunicJson: '/sprites/soldiers_ottomans_walk_tunic_atlas.json',
  soldiersOttomansWalkTunicImage: '/sprites/soldiers_ottomans_walk_tunic_atlas.webp',
  soldiersGreeksJson: '/sprites/soldiers_greeks_atlas.json',
  soldiersGreeksImage: '/sprites/soldiers_greeks_atlas.webp',
  soldiersGreeksTunicJson: '/sprites/soldiers_greeks_tunic_atlas.json',
  soldiersGreeksTunicImage: '/sprites/soldiers_greeks_tunic_atlas.webp',
  soldiersGreeksWalkJson: '/sprites/soldiers_greeks_walk_atlas.json',
  soldiersGreeksWalkImage: '/sprites/soldiers_greeks_walk_atlas.webp',
  soldiersGreeksWalkTunicJson: '/sprites/soldiers_greeks_walk_tunic_atlas.json',
  soldiersGreeksWalkTunicImage: '/sprites/soldiers_greeks_walk_tunic_atlas.webp',
} as const;

export const FACTION_BUILDING_ATLASES: Readonly<Record<SpriteBuildingNation, { json: string; image: string }>> = {
  romans: {
    json: SPRITE_ATLASES.buildingsRomansJson,
    image: SPRITE_ATLASES.buildingsRomansImage,
  },
  vikings: {
    json: SPRITE_ATLASES.buildingsVikingsJson,
    image: SPRITE_ATLASES.buildingsVikingsImage,
  },
  incas: {
    json: SPRITE_ATLASES.buildingsIncasJson,
    image: SPRITE_ATLASES.buildingsIncasImage,
  },
  egyptians: {
    json: SPRITE_ATLASES.buildingsEgyptiansJson,
    image: SPRITE_ATLASES.buildingsEgyptiansImage,
  },
  ottomans: {
    json: SPRITE_ATLASES.buildingsOttomansJson,
    image: SPRITE_ATLASES.buildingsOttomansImage,
  },
  greeks: {
    json: SPRITE_ATLASES.buildingsGreeksJson,
    image: SPRITE_ATLASES.buildingsGreeksImage,
  },
};

export interface FactionUnitAtlasPack {
  json: string;
  image: string;
  tunicJson: string;
  tunicImage: string;
  walkJson: string;
  walkImage: string;
  walkTunicJson: string;
  walkTunicImage: string;
}

/** Lazy-loaded bespoke per-faction unit atlases across all 6 playable factions. */
export const FACTION_UNIT_ATLASES: Readonly<Record<SpriteBuildingNation, FactionUnitAtlasPack>> = {
  romans: {
    json: SPRITE_ATLASES.unitsRomansJson,
    image: SPRITE_ATLASES.unitsRomansImage,
    tunicJson: SPRITE_ATLASES.unitsRomansTunicJson,
    tunicImage: SPRITE_ATLASES.unitsRomansTunicImage,
    walkJson: SPRITE_ATLASES.unitsRomansWalkJson,
    walkImage: SPRITE_ATLASES.unitsRomansWalkImage,
    walkTunicJson: SPRITE_ATLASES.unitsRomansWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.unitsRomansWalkTunicImage,
  },
  vikings: {
    json: SPRITE_ATLASES.unitsVikingsJson,
    image: SPRITE_ATLASES.unitsVikingsImage,
    tunicJson: SPRITE_ATLASES.unitsVikingsTunicJson,
    tunicImage: SPRITE_ATLASES.unitsVikingsTunicImage,
    walkJson: SPRITE_ATLASES.unitsVikingsWalkJson,
    walkImage: SPRITE_ATLASES.unitsVikingsWalkImage,
    walkTunicJson: SPRITE_ATLASES.unitsVikingsWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.unitsVikingsWalkTunicImage,
  },
  incas: {
    json: SPRITE_ATLASES.unitsIncasJson,
    image: SPRITE_ATLASES.unitsIncasImage,
    tunicJson: SPRITE_ATLASES.unitsIncasTunicJson,
    tunicImage: SPRITE_ATLASES.unitsIncasTunicImage,
    walkJson: SPRITE_ATLASES.unitsIncasWalkJson,
    walkImage: SPRITE_ATLASES.unitsIncasWalkImage,
    walkTunicJson: SPRITE_ATLASES.unitsIncasWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.unitsIncasWalkTunicImage,
  },
  egyptians: {
    json: SPRITE_ATLASES.unitsEgyptiansJson,
    image: SPRITE_ATLASES.unitsEgyptiansImage,
    tunicJson: SPRITE_ATLASES.unitsEgyptiansTunicJson,
    tunicImage: SPRITE_ATLASES.unitsEgyptiansTunicImage,
    walkJson: SPRITE_ATLASES.unitsEgyptiansWalkJson,
    walkImage: SPRITE_ATLASES.unitsEgyptiansWalkImage,
    walkTunicJson: SPRITE_ATLASES.unitsEgyptiansWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.unitsEgyptiansWalkTunicImage,
  },
  ottomans: {
    json: SPRITE_ATLASES.unitsOttomansJson,
    image: SPRITE_ATLASES.unitsOttomansImage,
    tunicJson: SPRITE_ATLASES.unitsOttomansTunicJson,
    tunicImage: SPRITE_ATLASES.unitsOttomansTunicImage,
    walkJson: SPRITE_ATLASES.unitsOttomansWalkJson,
    walkImage: SPRITE_ATLASES.unitsOttomansWalkImage,
    walkTunicJson: SPRITE_ATLASES.unitsOttomansWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.unitsOttomansWalkTunicImage,
  },
  greeks: {
    json: SPRITE_ATLASES.unitsGreeksJson,
    image: SPRITE_ATLASES.unitsGreeksImage,
    tunicJson: SPRITE_ATLASES.unitsGreeksTunicJson,
    tunicImage: SPRITE_ATLASES.unitsGreeksTunicImage,
    walkJson: SPRITE_ATLASES.unitsGreeksWalkJson,
    walkImage: SPRITE_ATLASES.unitsGreeksWalkImage,
    walkTunicJson: SPRITE_ATLASES.unitsGreeksWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.unitsGreeksWalkTunicImage,
  },
};

/** Lazy-loaded 5-tier ranked soldier atlases (`swordsman_r1..r4`, `archer_r1..r4`) per faction. */
export const FACTION_SOLDIER_ATLASES: Readonly<Record<SpriteBuildingNation, FactionUnitAtlasPack>> = {
  romans: {
    json: SPRITE_ATLASES.soldiersRomansJson,
    image: SPRITE_ATLASES.soldiersRomansImage,
    tunicJson: SPRITE_ATLASES.soldiersRomansTunicJson,
    tunicImage: SPRITE_ATLASES.soldiersRomansTunicImage,
    walkJson: SPRITE_ATLASES.soldiersRomansWalkJson,
    walkImage: SPRITE_ATLASES.soldiersRomansWalkImage,
    walkTunicJson: SPRITE_ATLASES.soldiersRomansWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.soldiersRomansWalkTunicImage,
  },
  vikings: {
    json: SPRITE_ATLASES.soldiersVikingsJson,
    image: SPRITE_ATLASES.soldiersVikingsImage,
    tunicJson: SPRITE_ATLASES.soldiersVikingsTunicJson,
    tunicImage: SPRITE_ATLASES.soldiersVikingsTunicImage,
    walkJson: SPRITE_ATLASES.soldiersVikingsWalkJson,
    walkImage: SPRITE_ATLASES.soldiersVikingsWalkImage,
    walkTunicJson: SPRITE_ATLASES.soldiersVikingsWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.soldiersVikingsWalkTunicImage,
  },
  incas: {
    json: SPRITE_ATLASES.soldiersIncasJson,
    image: SPRITE_ATLASES.soldiersIncasImage,
    tunicJson: SPRITE_ATLASES.soldiersIncasTunicJson,
    tunicImage: SPRITE_ATLASES.soldiersIncasTunicImage,
    walkJson: SPRITE_ATLASES.soldiersIncasWalkJson,
    walkImage: SPRITE_ATLASES.soldiersIncasWalkImage,
    walkTunicJson: SPRITE_ATLASES.soldiersIncasWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.soldiersIncasWalkTunicImage,
  },
  egyptians: {
    json: SPRITE_ATLASES.soldiersEgyptiansJson,
    image: SPRITE_ATLASES.soldiersEgyptiansImage,
    tunicJson: SPRITE_ATLASES.soldiersEgyptiansTunicJson,
    tunicImage: SPRITE_ATLASES.soldiersEgyptiansTunicImage,
    walkJson: SPRITE_ATLASES.soldiersEgyptiansWalkJson,
    walkImage: SPRITE_ATLASES.soldiersEgyptiansWalkImage,
    walkTunicJson: SPRITE_ATLASES.soldiersEgyptiansWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.soldiersEgyptiansWalkTunicImage,
  },
  ottomans: {
    json: SPRITE_ATLASES.soldiersOttomansJson,
    image: SPRITE_ATLASES.soldiersOttomansImage,
    tunicJson: SPRITE_ATLASES.soldiersOttomansTunicJson,
    tunicImage: SPRITE_ATLASES.soldiersOttomansTunicImage,
    walkJson: SPRITE_ATLASES.soldiersOttomansWalkJson,
    walkImage: SPRITE_ATLASES.soldiersOttomansWalkImage,
    walkTunicJson: SPRITE_ATLASES.soldiersOttomansWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.soldiersOttomansWalkTunicImage,
  },
  greeks: {
    json: SPRITE_ATLASES.soldiersGreeksJson,
    image: SPRITE_ATLASES.soldiersGreeksImage,
    tunicJson: SPRITE_ATLASES.soldiersGreeksTunicJson,
    tunicImage: SPRITE_ATLASES.soldiersGreeksTunicImage,
    walkJson: SPRITE_ATLASES.soldiersGreeksWalkJson,
    walkImage: SPRITE_ATLASES.soldiersGreeksWalkImage,
    walkTunicJson: SPRITE_ATLASES.soldiersGreeksWalkTunicJson,
    walkTunicImage: SPRITE_ATLASES.soldiersGreeksWalkTunicImage,
  },
};

export {
  V4_FACTION_BUILDING_SHARDS,
  V4_FACTION_UNIT_SHARDS,
} from '../iso/V4AssetRegistry';

export const UI_ASSETS = {
  favicon: '/ui/favicon.ico',
  favicon16: '/ui/favicon-16x16.png',
  favicon32: '/ui/favicon-32x32.png',
  favicon256: '/ui/favicon-256.png',
  appleTouchIcon: '/ui/apple-touch-icon.png',
  icon192: '/ui/icon-192x192.png',
  icon512: '/ui/icon-512x512.png',
  logo: '/ui/logo-256.png',
  manifest: '/ui/manifest.json',
  splash: '/ui/splash.png',
} as const;

export const FACTION_EMBLEM_ASSETS: Record<SpriteBuildingNation, string> = {
  romans: '/ui/emblems/romans.webp',
  vikings: '/ui/emblems/vikings.webp',
  incas: '/ui/emblems/incas.webp',
  egyptians: '/ui/emblems/egyptians.webp',
  ottomans: '/ui/emblems/ottomans.webp',
  greeks: '/ui/emblems/greeks.webp',
} as const;

export const BUILDING_ICON_SHEETS: Record<SpriteBuildingNation, string> = {
  romans: '/ui/building_icons_romans.webp',
  vikings: '/ui/building_icons_vikings.webp',
  incas: '/ui/building_icons_incas.webp',
  egyptians: '/ui/building_icons_egyptians.webp',
  ottomans: '/ui/building_icons_ottomans.webp',
  greeks: '/ui/building_icons_greeks.webp',
} as const;

export function getBuildingIconSheetUrl(nation?: PlayableNation | string): string {
  return BUILDING_ICON_SHEETS[spriteNationKey(nation ?? 'romans')];
}

export const SOLDIER_PORTRAIT_SHEETS: Record<SpriteBuildingNation, string> = {
  romans: '/ui/soldier_portraits_romans.webp',
  vikings: '/ui/soldier_portraits_vikings.webp',
  incas: '/ui/soldier_portraits_incas.webp',
  egyptians: '/ui/soldier_portraits_egyptians.webp',
  ottomans: '/ui/soldier_portraits_ottomans.webp',
  greeks: '/ui/soldier_portraits_greeks.webp',
} as const;

export function getSoldierPortraitSheetUrl(nation?: PlayableNation | string): string {
  return SOLDIER_PORTRAIT_SHEETS[spriteNationKey(nation ?? 'romans')];
}

export const NATION_PACKS = {
  romans: '/nations/romans/nation.json',
  vikings: '/nations/vikings/nation.json',
  incas: '/nations/incas/nation.json',
  egyptians: '/nations/egyptians/nation.json',
  ottomans: '/nations/ottomans/nation.json',
  greeks: '/nations/greeks/nation.json',
} as const;

export const AUDIO_MUSIC = {
  music_romans_pastoral: '/audio/music/music_romans_pastoral.ogg',
  music_vikings_nordic: '/audio/music/music_vikings_nordic.ogg',
  music_incas_andes: '/audio/music/music_incas_andes.ogg',
  music_egyptians_nile: '/audio/music/music_egyptians_nile.ogg',
  music_ottomans_bazaar: '/audio/music/music_ottomans_bazaar.ogg',
  music_greeks_aegean: '/audio/music/music_greeks_aegean.ogg',
  music_menu_theme: '/audio/music/music_menu_theme.ogg',
  music_skirmish_tension: '/audio/music/music_skirmish_tension.ogg',
} as const;

export const AUDIO_AMBIENCE = {
  amb_meadow: '/audio/ambience/amb_meadow.ogg',
  amb_forest: '/audio/ambience/amb_forest.ogg',
  amb_water: '/audio/ambience/amb_water.ogg',
  amb_mountain: '/audio/ambience/amb_mountain.ogg',
  amb_bird_0: '/audio/ambience/amb_bird_0.ogg',
  amb_bird_1: '/audio/ambience/amb_bird_1.ogg',
  amb_bird_2: '/audio/ambience/amb_bird_2.ogg',
  amb_bird_3: '/audio/ambience/amb_bird_3.ogg',
} as const;

export const AUDIO_SFX = {
  ui_click_0: '/audio/sfx/ui_click_0.ogg',
  ui_click_1: '/audio/sfx/ui_click_1.ogg',
  ui_select: '/audio/sfx/ui_select.ogg',
  ui_build_0: '/audio/sfx/ui_build_0.ogg',
  ui_build_1: '/audio/sfx/ui_build_1.ogg',
  ui_complete: '/audio/sfx/ui_complete.ogg',
  ui_error: '/audio/sfx/ui_error.ogg',
  ui_destroy: '/audio/sfx/ui_destroy.ogg',
  ui_alert: '/audio/sfx/ui_alert.ogg',
  ui_ping: '/audio/sfx/ui_ping.ogg',
  ui_recruit: '/audio/sfx/ui_recruit.ogg',
  ui_victory: '/audio/sfx/ui_victory.ogg',
  ui_defeat: '/audio/sfx/ui_defeat.ogg',
  axe_chop_0: '/audio/sfx/axe_chop_0.ogg',
  axe_chop_1: '/audio/sfx/axe_chop_1.ogg',
  axe_chop_2: '/audio/sfx/axe_chop_2.ogg',
  tree_fall: '/audio/sfx/tree_fall.ogg',
  sapling_plant: '/audio/sfx/sapling_plant.ogg',
  hammer_build_0: '/audio/sfx/hammer_build_0.ogg',
  hammer_build_1: '/audio/sfx/hammer_build_1.ogg',
  hammer_build_2: '/audio/sfx/hammer_build_2.ogg',
  pickaxe_clink_0: '/audio/sfx/pickaxe_clink_0.ogg',
  pickaxe_clink_1: '/audio/sfx/pickaxe_clink_1.ogg',
  pickaxe_clink_2: '/audio/sfx/pickaxe_clink_2.ogg',
  anvil_clang_0: '/audio/sfx/anvil_clang_0.ogg',
  anvil_clang_1: '/audio/sfx/anvil_clang_1.ogg',
  saw_stroke: '/audio/sfx/saw_stroke.ogg',
  scythe_swish: '/audio/sfx/scythe_swish.ogg',
  water_splash: '/audio/sfx/water_splash.ogg',
  mill_turn: '/audio/sfx/mill_turn.ogg',
  furnace_crackle: '/audio/sfx/furnace_crackle.ogg',
  item_pickup: '/audio/sfx/item_pickup.ogg',
  item_drop: '/audio/sfx/item_drop.ogg',
  door_creak: '/audio/sfx/door_creak.ogg',
  sword_clash_0: '/audio/sfx/sword_clash_0.ogg',
  sword_clash_1: '/audio/sfx/sword_clash_1.ogg',
  sword_clash_2: '/audio/sfx/sword_clash_2.ogg',
  bow_twang_0: '/audio/sfx/bow_twang_0.ogg',
  bow_twang_1: '/audio/sfx/bow_twang_1.ogg',
  war_horn: '/audio/sfx/war_horn.ogg',
  siege_hit: '/audio/sfx/siege_hit.ogg',
} as const;
