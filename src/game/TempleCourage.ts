/**
 * SCE — Offering & Courage (Mut) Sacred Production System
 *
 * Pure simulation module (zero PixiJS/DOM imports):
 * - Replaces Settlers IV Mana with Offering -> Courage (Mut)
 * - Small Temple converts 1 Faction Drink + 1 Livestock + 1 Gold Bar -> 1 Offering
 * - Large Temple converts 1 Offering over 1 minute (150 ticks @ 0.4s/tick) -> +10 Courage (cap 100)
 * - Courage strengthens soldiers in both attack (+40% dmg & +15% crit) and defense (-30% dmg taken)
 */

import type { PlayableNation } from '../app/AssetManifest';
import { BuildingType, ResourceType, type ProdIO } from '../economy/types';
import { getMedicineResourceForNation } from './TowerMedicine';

/** 150 ticks * 0.4s BASE_TICK_INTERVAL = 60 seconds (1 minute) at 1x speed. */
export const LARGE_TEMPLE_RITUAL_TICKS = 150;
export const COURAGE_PER_OFFERING = 10;
export const MAX_COURAGE_SCORE = 100;

export const MAX_COURAGE_ATTACK_BONUS = 0.40;
export const MAX_COURAGE_DEFENSE_REDUCTION = 0.30;
export const MAX_COURAGE_CRIT_BONUS = 0.15;
export const MAX_CRIT_CHANCE = 0.85;
export const COURAGE_FALLBACK_CRIT_MULTIPLIER = 1.4;

export interface LocalizedTempleName {
  readonly en: string;
  readonly de: string;
  readonly fr: string;
  readonly es: string;
}

export interface FactionTempleSpec {
  readonly small: LocalizedTempleName;
  readonly large: LocalizedTempleName;
}

export const TEMPLE_SPECS: Readonly<
  Record<'romans' | 'vikings' | 'incas' | 'egyptians' | 'ottomans' | 'greeks', FactionTempleSpec>
> = {
  romans: {
    small: {
      en: 'Votive Shrine',
      de: 'Opferschrein',
      fr: 'Autel votif',
      es: 'Altar votivo',
    },
    large: {
      en: 'Pantheon',
      de: 'Pantheon',
      fr: 'Panthéon',
      es: 'Panteón',
    },
  },
  egyptians: {
    small: {
      en: 'Offering Altar',
      de: 'Opferaltar',
      fr: 'Autel d’offrandes',
      es: 'Altar de ofrendas',
    },
    large: {
      en: 'Great Pyramid',
      de: 'Pyramide',
      fr: 'Grande Pyramide',
      es: 'Gran Pirámide',
    },
  },
  vikings: {
    small: {
      en: 'Sacred Grove',
      de: 'Opferhain',
      fr: 'Bosquet sacré',
      es: 'Bosque sagrado',
    },
    large: {
      en: 'Grand Hof',
      de: 'Walhalla-Tempel',
      fr: 'Grand Hof',
      es: 'Gran Hof',
    },
  },
  incas: {
    small: {
      en: 'Sun Altar',
      de: 'Sonnenaltar',
      fr: 'Autel du Soleil',
      es: 'Altar del Sol',
    },
    large: {
      en: 'Temple of the Sun',
      de: 'Sonnentempel',
      fr: 'Temple du Soleil',
      es: 'Templo del Sol',
    },
  },
  ottomans: {
    small: {
      en: 'Prayer Shrine',
      de: 'Gebetsschrein',
      fr: 'Sanctuaire de prière',
      es: 'Santuario de oración',
    },
    large: {
      en: 'Grand Sanctuary',
      de: 'Große Kuppelhalle',
      fr: 'Grand Sanctuaire',
      es: 'Gran Santuario',
    },
  },
  greeks: {
    small: {
      en: 'Marble Shrine',
      de: 'Marmorschrein',
      fr: 'Autel de marbre',
      es: 'Altar de mármol',
    },
    large: {
      en: 'Parthenon',
      de: 'Akropolis-Tempel',
      fr: 'Parthénon',
      es: 'Partenón',
    },
  },
};

export function clampCourageScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(MAX_COURAGE_SCORE, Math.round(score)));
}

export function getCourageAttackMultiplier(score: number): number {
  return 1 + (clampCourageScore(score) / MAX_COURAGE_SCORE) * MAX_COURAGE_ATTACK_BONUS;
}

export function getCourageDefenseMultiplier(score: number): number {
  return 1 - (clampCourageScore(score) / MAX_COURAGE_SCORE) * MAX_COURAGE_DEFENSE_REDUCTION;
}

export function getCourageCritBonus(score: number): number {
  return (clampCourageScore(score) / MAX_COURAGE_SCORE) * MAX_COURAGE_CRIT_BONUS;
}

export function getCourageAttackBonusPct(score: number): number {
  return Math.round((getCourageAttackMultiplier(score) - 1) * 100);
}

export function getCourageDefenseBonusPct(score: number): number {
  return Math.round((1 - getCourageDefenseMultiplier(score)) * 100);
}

/** Recipe for a nation's Small Temple: 1 faction drink + 1 Livestock + 1 Gold Bar -> 1 Offering. */
export function getSmallTempleInputsForNation(nation?: PlayableNation): ProdIO[] {
  return [
    { resource: getMedicineResourceForNation(nation), amount: 1 },
    { resource: ResourceType.Livestock, amount: 1 },
    { resource: ResourceType.Gold, amount: 1 },
  ];
}

/** Whether the Offering/Courage temple chain is exposed in the build menu for a faction. */
export function hasTempleChainForNation(nation?: PlayableNation): boolean {
  return nation === undefined || nation === 'romans';
}

export function getTempleSpec(
  nation: PlayableNation | undefined,
  kind: BuildingType.SmallTemple | BuildingType.LargeTemple,
): LocalizedTempleName {
  const key =
    nation && nation in TEMPLE_SPECS
      ? (nation as keyof typeof TEMPLE_SPECS)
      : 'romans';
  const entry = TEMPLE_SPECS[key];
  return kind === BuildingType.SmallTemple ? entry.small : entry.large;
}
