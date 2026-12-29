/**
 * S4WN v2 — Skirmish Victory Conditions & Deterministic Map Seeds (Babylon-free)
 *
 * Supports 4 replayable skirmish victory modes:
 * - domination: Destroy enemy military strongholds or defeat all enemy soldiers
 * - economic:   Accumulate 100 Gold Bars in treasury (or win by domination)
 * - monument:   Build 5 Faction Monuments / Zierobjekte (or win by domination)
 * - diplomatic: Forge a Full Alliance (80+ Trust, Allied stance) (or win by domination)
 *
 * Plus deterministic mulberry32 seeded geography variations so players can
 * roll fresh maps or share exact numeric seeds.
 */

import { BuildingType, ResourceType, isDecorationBuilding } from '../economy/types';
import { Locale } from '../i18n/types';
import { GameLoop } from './GameLoop';
import { Map as GameMap } from './Map';
import { Terrain } from './types';

export type VictoryConditionId = 'domination' | 'economic' | 'monument' | 'diplomatic';

export interface VictoryProgressSnapshot {
  mode: VictoryConditionId;
  title: string;
  progress: string;
  achieved: boolean;
}

export const ECONOMIC_GOLD_TARGET = 100;
export const MONUMENT_COUNT_TARGET = 5;
export const DIPLOMATIC_TRUST_TARGET = 80;

const VICTORY_TITLES: Record<VictoryConditionId, Record<Locale, string>> = {
  domination: {
    en: 'Domination Victory',
    de: 'Herrschaftssieg',
    fr: 'Victoire par Domination',
    es: 'Victoria por Dominación',
  },
  economic: {
    en: 'Economic Victory (100 Gold)',
    de: 'Wirtschaftssieg (100 Gold)',
    fr: 'Victoire Économique (100 Or)',
    es: 'Victoria Económica (100 Oro)',
  },
  monument: {
    en: 'Monument Victory (5 Monuments)',
    de: 'Denkmalsieg (5 Denkmäler)',
    fr: 'Victoire Monumentale (5 Monuments)',
    es: 'Victoria Monumental (5 Monumentos)',
  },
  diplomatic: {
    en: 'Diplomatic Victory (Alliance)',
    de: 'Diplomatiesieg (Bündnis)',
    fr: 'Victoire Diplomatique (Alliance)',
    es: 'Victoria Diplomática (Alianza)',
  },
};

export function getVictoryTitle(mode: VictoryConditionId, locale: Locale = 'en'): string {
  return (VICTORY_TITLES[mode] ?? VICTORY_TITLES.domination)[locale];
}

/** Deterministic mulberry32 PRNG in [0, 1). */
export function createSeededRng(seed: number): () => number {
  let a = (Math.floor(seed) >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically adds varied forest groves, stone-bearing hills, and
 * scenic mountain crags based on `seed`, while strictly protecting Player 1's
 * SW starting clearing and the Enemy NE outpost.
 */
export function applySeededMapVariation(
  map: GameMap,
  seed: number,
  protectedCenters?: ReadonlyArray<{ x: number; y: number }>,
): void {
  const rng = createSeededRng(seed);
  const w = map.width;
  const h = map.height;

  const anchors: ReadonlyArray<{ x: number; y: number }> =
    protectedCenters && protectedCenters.length > 0
      ? protectedCenters
      : [
          { x: Math.floor(w * 0.25), y: Math.floor(h * 0.25) },
          { x: Math.floor(w * 0.75), y: Math.floor(h * 0.75) },
          { x: Math.floor(w * 0.25), y: Math.floor(h * 0.75) },
          { x: Math.floor(w * 0.75), y: Math.floor(h * 0.25) },
          { x: Math.floor(w * 0.18), y: Math.floor(h * 0.18) },
          { x: Math.floor(w * 0.82), y: Math.floor(h * 0.82) },
          { x: Math.floor(w * 0.18), y: Math.floor(h * 0.82) },
          { x: Math.floor(w * 0.82), y: Math.floor(h * 0.18) },
        ];

  const areaScale = Math.max(1, (w * h) / (72 * 72));
  const linScale = Math.sqrt(areaScale);
  const protectRadius = w >= 100 ? 13 : 11;

  const isProtected = (x: number, y: number): boolean => {
    if (x < 5 || y < 5 || x > w - 6 || y > h - 6) return true;
    for (const c of anchors) {
      if (Math.hypot(x - c.x, y - c.y) < protectRadius) return true;
    }
    return false;
  };

  // Scatter natural forest groves scaled to map area
  const groveCount = Math.min(34, Math.round((5 + Math.floor(rng() * 4)) * areaScale * 0.72));
  for (let i = 0; i < groveCount; i++) {
    const cx = 6 + Math.floor(rng() * Math.max(1, w - 12));
    const cy = 6 + Math.floor(rng() * Math.max(1, h - 12));
    const rad = Math.min(7, Math.round((2 + Math.floor(rng() * 3)) * Math.min(1.6, linScale)));
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (isProtected(tx, ty)) continue;
        if (dx * dx + dy * dy > rad * rad) continue;
        const tile = map.get(tx, ty);
        if (tile && tile.terrain === Terrain.Grass) {
          map.setTerrain(tx, ty, Terrain.Forest);
        }
      }
    }
  }

  // Scatter mountain outcrops with mineral potential scaled to map area
  const ridgeCount = Math.min(16, Math.round((2 + Math.floor(rng() * 3)) * areaScale * 0.65));
  for (let i = 0; i < ridgeCount; i++) {
    const cx = 8 + Math.floor(rng() * Math.max(1, w - 16));
    const cy = 8 + Math.floor(rng() * Math.max(1, h - 16));
    const rad = Math.min(6, Math.round((2 + Math.floor(rng() * 2)) * Math.min(1.5, linScale)));
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (isProtected(tx, ty)) continue;
        if (dx * dx + dy * dy > rad * rad) continue;
        const tile = map.get(tx, ty);
        if (tile && (tile.terrain === Terrain.Grass || tile.terrain === Terrain.Forest)) {
          map.setTerrain(tx, ty, Terrain.Mountain);
          map.setElevation(tx, ty, Math.max(tile.elevation, 4 + Math.floor(rng() * 2)));
        }
      }
    }
  }

  // Scatter neutral stone outcrops across larger frontiers
  if (w >= 100 && h >= 100) {
    const stoneClusterCount = Math.min(18, Math.round(areaScale * 2.2));
    const rockOffsets: ReadonlyArray<[number, number, 'rock_0' | 'rock_1']> = [
      [0, 0, 'rock_1'],
      [1, 0, 'rock_0'],
      [0, 1, 'rock_0'],
      [-1, 0, 'rock_1'],
      [1, -1, 'rock_0'],
    ];
    for (let i = 0; i < stoneClusterCount; i++) {
      const sx = 8 + Math.floor(rng() * Math.max(1, w - 16));
      const sy = 8 + Math.floor(rng() * Math.max(1, h - 16));
      if (isProtected(sx, sy)) continue;
      for (const [dx, dy, variant] of rockOffsets) {
        const st = map.get(sx + dx, sy + dy);
        if (st && st.terrain === Terrain.Grass) {
          map.worldResources.placeStoneDeposit(sx + dx, sy + dy, 6, variant);
        }
      }
    }
  }
}

/**
 * Pure victory & progress evaluator for all 4 Skirmish Victory Conditions.
 */
export function evaluateVictoryCondition(
  mode: VictoryConditionId,
  loop: GameLoop,
  locale: Locale = 'en',
): { outcome: 'playing' | 'victory' | 'defeat'; snapshot: VictoryProgressSnapshot } {
  const playerCastles = loop.economy.buildings.filter(
    (b) => b.ownerId === 1 && b.kind === BuildingType.Castle && b.hp > 0,
  );
  if (playerCastles.length === 0) {
    return {
      outcome: 'defeat',
      snapshot: { mode, title: getVictoryTitle(mode, locale), progress: '0%', achieved: false },
    };
  }

  const enemySoldiers = loop.unitManager.getAliveUnits().filter(
    (u) => u.ownerId === 2 && u.canFight(),
  );
  const enemyMilitaryBuildings = loop.economy.buildings.filter(
    (b) =>
      b.ownerId === 2 &&
      (b.kind === BuildingType.Castle || b.kind === BuildingType.GuardTower) &&
      b.hp > 0,
  );
  const dominationWon = enemySoldiers.length === 0 || enemyMilitaryBuildings.length === 0;

  let specialWon = false;
  let progress = '';

  if (mode === 'economic') {
    const gold = loop.economy.getResource(ResourceType.Gold);
    specialWon = gold >= ECONOMIC_GOLD_TARGET;
    progress = `${Math.min(ECONOMIC_GOLD_TARGET, gold)}/${ECONOMIC_GOLD_TARGET}`;
  } else if (mode === 'monument') {
    const builtCount = loop.economy.buildings.filter(
      (b) =>
        b.ownerId === 1 &&
        b.hp > 0 &&
        b.constructionProgress >= 1.0 &&
        isDecorationBuilding(b.kind),
    ).length;
    const legacyCount = loop.decorations.getDecorations().filter((d) => d.ownerId === 1).length;
    const count = builtCount + legacyCount;
    specialWon = count >= MONUMENT_COUNT_TARGET;
    progress = `${Math.min(MONUMENT_COUNT_TARGET, count)}/${MONUMENT_COUNT_TARGET}`;
  } else if (mode === 'diplomatic') {
    const allied = loop.diplomacy.stance === 'allied';
    specialWon = allied;
    progress = allied
      ? '✓'
      : `${Math.min(DIPLOMATIC_TRUST_TARGET, loop.diplomacy.relation)}/${DIPLOMATIC_TRUST_TARGET}`;
  } else {
    progress = dominationWon ? '✓' : `${enemyMilitaryBuildings.length}`;
  }

  const achieved = dominationWon || specialWon;
  return {
    outcome: achieved ? 'victory' : 'playing',
    snapshot: {
      mode,
      title: getVictoryTitle(mode, locale),
      progress,
      achieved,
    },
  };
}
