/**
 * S4WN v3 — PixiJS Isometric Sprite Bank
 *
 * Loads our 4 crisp @2x WebP/JSON sprite atlases and maps simulation enums
 * (BuildingType, ResourceType, UnitKind, Terrain) to exact atlas texture keys.
 */

import { Assets, Rectangle, Spritesheet, Texture } from 'pixi.js';
import {
  FACTION_BUILDING_ATLASES,
  FACTION_UNIT_ATLASES,
  SPRITE_ATLASES,
  SPRITE_BUILDING_NATIONS,
  type SpriteBuildingNation,
  versionedAssetUrl,
} from '../app/AssetManifest';
import { BuildingType, ResourceType } from '../economy/types';
import { Terrain, UnitKind, UnitState } from '../game/types';
import {
  buildingSpriteKey,
  buildingSpriteSuffix,
  computeConstructionVisuals,
  getBuildingSilhouette,
} from './BuildingSilhouettes';
import {
  borderStoneSpriteKey,
  factionBorderStoneSpriteKey,
  factionBorderStoneTintKey,
} from './IsoBorderStones';
import { resolveUnitSpriteKey, type CanonicalWalkDir } from './IsoAnimationMath';

export class IsoSpriteBank {
  private textures = new Map<string, Texture>();
  private sliceCache = new Map<string, Texture>();
  private loaded = false;
  private loadedFactions = new Set<SpriteBuildingNation>();

  async load(factions?: readonly SpriteBuildingNation[]): Promise<void> {
    if (!this.loaded) {
      const urls = [
        versionedAssetUrl(SPRITE_ATLASES.terrainJson),
        versionedAssetUrl(SPRITE_ATLASES.natureJson),
        versionedAssetUrl(SPRITE_ATLASES.buildingsCommonJson),
        versionedAssetUrl(SPRITE_ATLASES.unitsCommonJson),
      ];

      const sheets = await Promise.all(
        urls.map((u) => Assets.load<Spritesheet>(u).catch(() => null)),
      );

      for (const sheet of sheets) {
        if (!sheet?.textures) continue;
        for (const [key, tex] of Object.entries(sheet.textures)) {
          this.textures.set(key, tex);
        }
      }
      this.loaded = true;
    }
    await this.loadFactions(factions ?? SPRITE_BUILDING_NATIONS);
  }

  /** Lazily load building & bespoke unit sprite atlases for only the requested factions. */
  async loadFactions(factions: readonly SpriteBuildingNation[]): Promise<void> {
    const missing = [...new Set(factions)].filter((f) => !this.loadedFactions.has(f));
    if (missing.length === 0) return;

    await Promise.all(
      missing.map(async (f) => {
        const urls = [versionedAssetUrl(FACTION_BUILDING_ATLASES[f].json)];
        const unitPack = FACTION_UNIT_ATLASES[f];
        if (unitPack) {
          urls.push(
            versionedAssetUrl(unitPack.json),
            versionedAssetUrl(unitPack.tunicJson),
            versionedAssetUrl(unitPack.walkJson),
            versionedAssetUrl(unitPack.walkTunicJson),
          );
        }
        const sheets = await Promise.all(
          urls.map((u) => Assets.load<Spritesheet>(u).catch(() => null)),
        );
        let ok = false;
        for (const sheet of sheets) {
          if (!sheet?.textures) continue;
          ok = true;
          for (const [key, tex] of Object.entries(sheet.textures)) {
            this.textures.set(key, tex);
          }
        }
        if (ok) this.loadedFactions.add(f);
      }),
    );
  }

  get(key: string): Texture {
    return this.textures.get(key) ?? Texture.EMPTY;
  }

  has(key: string): boolean {
    return this.textures.has(key);
  }

  /** Map terrain type + tile coordinate modulo grid + water animation frame to atlas key. */
  terrainKey(terrain: Terrain, tx: number, ty: number, waterFrame: number): string {
    const m = (n: number, k: number) => ((n % k) + k) % k;
    const wf = waterFrame % 6;
    switch (terrain) {
      case Terrain.Water:
        return `water_${wf}`;
      case Terrain.DeepWater:
        return `deep_water_${wf}`;
      case Terrain.Mountain:
        return `mountain_${m(ty, 3) * 3 + m(tx, 3)}`;
      case Terrain.Desert:
        return `desert_${m(ty, 2) * 2 + m(tx, 2)}`;
      case Terrain.Snow:
        return `snow_${m(ty, 2) * 2 + m(tx, 2)}`;
      case Terrain.Swamp:
        return `swamp_${m(ty, 2) * 2 + m(tx, 2)}`;
      default:
        return `grass_${m(ty, 4) * 4 + m(tx, 4)}`;
    }
  }

  /** Map BuildingType enum to architectural sprite suffix. */
  buildingSuffix(kind: BuildingType): string {
    return buildingSpriteSuffix(kind);
  }

  /** Full sprite key for a finished building (`nation_kind`). */
  buildingKey(kind: BuildingType, nation: SpriteBuildingNation): string {
    return buildingSpriteKey(kind, nation);
  }

  /**
   * Return a cached vertical slice of a finished building texture clipped from `cropTopPx`
   * down to the sprite bottom, preserving `orig` anchor alignment so construction grows
   * upward inside the target building's exact footprint and silhouette.
   */
  buildingConstructionSlice(key: string, cropTopPx: number): Texture {
    const baseTex = this.get(key);
    if (baseTex === Texture.EMPTY || !baseTex.source) return baseTex;

    const orig = baseTex.orig;
    const frame = baseTex.frame;
    const maxTop = Math.max(0, orig.height - 2);
    // Quantize to 0.5px increments (1 physical px at @2x retina) for stable cache hits
    const qTop = Math.round(Math.max(0, Math.min(maxTop, cropTopPx)) * 2) / 2;
    if (qTop <= 0.5) return baseTex;

    const cacheKey = `${key}:s${qTop}`;
    const cached = this.sliceCache.get(cacheKey);
    if (cached) return cached;

    const trim = baseTex.trim ?? new Rectangle(0, 0, frame.width, frame.height);
    const frameTopInOrig = trim.y;
    const frameBottomInOrig = trim.y + frame.height;
    const visTop = Math.max(qTop, frameTopInOrig);
    const visH = frameBottomInOrig - visTop;
    if (visH <= 0.5) {
      return Texture.EMPTY;
    }

    const offsetFromFrameTop = visTop - frameTopInOrig;
    const slice = new Texture({
      source: baseTex.source,
      frame: new Rectangle(frame.x, frame.y + offsetFromFrameTop, frame.width, visH),
      orig: new Rectangle(0, 0, orig.width, orig.height),
      trim: new Rectangle(trim.x, visTop, frame.width, visH),
    });
    this.sliceCache.set(cacheKey, slice);
    return slice;
  }

  /** Destroy derived vertical slice textures without destroying shared atlas TextureSources. */
  disposeSlices(): void {
    for (const tex of this.sliceCache.values()) {
      tex.destroy(false);
    }
    this.sliceCache.clear();
  }

  /** Map BuildingType + faction + constructionProgress to sprite texture. */
  buildingTexture(
    kind: BuildingType,
    nation: SpriteBuildingNation,
    constructionProgress: number,
  ): Texture {
    const key = this.buildingKey(kind, nation);
    if (constructionProgress < 1.0) {
      const sil = getBuildingSilhouette(key);
      const vis = computeConstructionVisuals(sil, constructionProgress);
      if (vis.revealFrac <= 0) {
        return this.get('construct_0');
      }
      return this.buildingConstructionSlice(key, vis.cropTopPx);
    }
    return this.get(key);
  }

  /** Map ResourceType to carried/crate ware sprite key. */
  wareKey(r: ResourceType): string {
    switch (r) {
      case ResourceType.Wood: return 'ware_wood';
      case ResourceType.Planks: return 'ware_planks';
      case ResourceType.Stone: return 'ware_stone';
      case ResourceType.Coal: return 'ware_coal';
      case ResourceType.IronOre: return 'ware_ironore';
      case ResourceType.IronIngots: return 'ware_iron';
      case ResourceType.GoldOre: return 'ware_goldore';
      case ResourceType.Gold: return 'ware_gold';
      case ResourceType.Grain: return 'ware_grain';
      case ResourceType.Flour: return 'ware_flour';
      case ResourceType.Bread: return 'ware_bread';
      case ResourceType.Fish: return 'ware_fish';
      case ResourceType.Livestock: return 'ware_livestock';
      case ResourceType.Meat: return 'ware_meat';
      case ResourceType.Water: return 'ware_water';
      case ResourceType.Beer: return 'ware_beer';
      case ResourceType.Grapes: return 'ware_grapes';
      case ResourceType.Wine: return 'ware_wine';
      case ResourceType.Honey: return 'ware_honey';
      case ResourceType.Mead: return 'ware_mead';
      case ResourceType.Agave: return 'ware_agave';
      case ResourceType.Tequila: return 'ware_tequila';
      case ResourceType.Tools: return 'ware_tools';
      case ResourceType.Weapons: return 'ware_weapons';
      default: return 'ware_wood';
    }
  }

  /** Choose 8-direction animated settler/soldier walk or idle/crouch/work texture (faction-aware with legacy fallback). */
  unitTexture(
    kind: UnitKind,
    state: UnitState,
    carrying: boolean,
    workTool: string | null | undefined,
    isBackFacing: boolean,
    walkFrame: number,
    idleFrame = 0,
    workFrame = 0,
    crouchFrame: number | null = null,
    walkDir?: CanonicalWalkDir | null,
    nation?: SpriteBuildingNation,
  ): Texture {
    const key = resolveUnitSpriteKey(
      kind,
      state,
      carrying,
      workTool,
      isBackFacing,
      walkFrame,
      idleFrame,
      workFrame,
      crouchFrame,
      walkDir,
    );
    const fallbackWalk = resolveUnitSpriteKey(
      kind,
      state,
      carrying,
      workTool,
      isBackFacing,
      walkFrame,
      idleFrame,
      workFrame,
      crouchFrame,
    );
    const idleFallback = resolveUnitSpriteKey(
      kind,
      UnitState.Idle,
      carrying,
      workTool,
      isBackFacing,
      0,
      idleFrame,
    );
    if (nation) {
      const p = `${nation}_`;
      if (this.has(p + key)) return this.get(p + key);
      if (this.has(p + fallbackWalk)) return this.get(p + fallbackWalk);
      if (this.has(p + idleFallback)) return this.get(p + idleFallback);
    }
    if (nation !== 'romans') {
      if (this.has(`romans_${key}`)) return this.get(`romans_${key}`);
      if (this.has(`romans_${fallbackWalk}`)) return this.get(`romans_${fallbackWalk}`);
      if (this.has(`romans_${idleFallback}`)) return this.get(`romans_${idleFallback}`);
    }
    if (this.has(key)) return this.get(key);
    if (this.has(fallbackWalk)) return this.get(fallbackWalk);
    return this.get(idleFallback);
  }

  /** Matching grayscale shaded tunic overlay (`{key}_tunic`) tinted with the owning player's color (faction-aware with romans fallback). */
  unitTunicTexture(
    kind: UnitKind,
    state: UnitState,
    carrying: boolean,
    workTool: string | null | undefined,
    isBackFacing: boolean,
    walkFrame: number,
    idleFrame = 0,
    workFrame = 0,
    crouchFrame: number | null = null,
    walkDir?: CanonicalWalkDir | null,
    nation?: SpriteBuildingNation,
  ): Texture {
    const key = `${resolveUnitSpriteKey(
      kind,
      state,
      carrying,
      workTool,
      isBackFacing,
      walkFrame,
      idleFrame,
      workFrame,
      crouchFrame,
      walkDir,
    )}_tunic`;
    const fallbackWalk = `${resolveUnitSpriteKey(
      kind,
      state,
      carrying,
      workTool,
      isBackFacing,
      walkFrame,
      idleFrame,
      workFrame,
      crouchFrame,
    )}_tunic`;
    const idleFallback = `${resolveUnitSpriteKey(
      kind,
      UnitState.Idle,
      carrying,
      workTool,
      isBackFacing,
      0,
      idleFrame,
    )}_tunic`;
    if (nation) {
      const p = `${nation}_`;
      if (this.has(p + key)) return this.get(p + key);
      if (this.has(p + fallbackWalk)) return this.get(p + fallbackWalk);
      if (this.has(p + idleFallback)) return this.get(p + idleFallback);
    }
    if (nation !== 'romans') {
      if (this.has(`romans_${key}`)) return this.get(`romans_${key}`);
      if (this.has(`romans_${fallbackWalk}`)) return this.get(`romans_${fallbackWalk}`);
      if (this.has(`romans_${idleFallback}`)) return this.get(`romans_${idleFallback}`);
    }
    if (this.has(key)) return this.get(key);
    if (this.has(fallbackWalk)) return this.get(fallbackWalk);
    return this.get(idleFallback);
  }

  /** Hand-painted Settlers IV Grenzstein base texture (faction-specific when nation is given, colorId 1..10 fallback otherwise). */
  borderStoneTexture(ownerId: number, variant: number, nation?: SpriteBuildingNation): Texture {
    if (nation) {
      const key = factionBorderStoneSpriteKey(nation, variant);
      if (this.has(key)) return this.get(key);
    }
    return this.get(borderStoneSpriteKey(ownerId, variant));
  }

  /** Pixel-aligned grayscale player-color tint overlay for a faction border stone (or null if absent). */
  borderStoneTintTexture(nation: SpriteBuildingNation, variant: number): Texture | null {
    const key = factionBorderStoneTintKey(nation, variant);
    return this.has(key) ? this.get(key) : null;
  }
}
