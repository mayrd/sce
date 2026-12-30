/**
 * S4WN v3/v4 — PixiJS Isometric Sprite Bank
 *
 * Loads `@2x` legacy painterly WebP/JSON sprite atlases and seamlessly overlays
 * Studio Pipeline v4 `@3x` sharded 3D-to-2D atlases for migrated buildings and
 * settlers, while keeping legacy textures accessible for Before/After Workbench
 * comparisons and instant hot-reload.
 */

import { Assets, Rectangle, Spritesheet, Texture } from 'pixi.js';
import {
  BUILDING_ICON_SHEETS,
  FACTION_BUILDING_ATLASES,
  FACTION_SOLDIER_ATLASES,
  FACTION_UNIT_ATLASES,
  SPRITE_ATLASES,
  SPRITE_BUILDING_NATIONS,
  type SpriteBuildingNation,
  versionedAssetUrl,
} from '../app/AssetManifest';
import { BuildingType, ResourceType } from '../economy/types';
import { Terrain, UnitKind, UnitState } from '../game/types';
import {
  BUILDING_ICON_GRID,
  BUILDING_ICON_INDEX,
  type BuildingIconId,
} from '../ui/BuildingIconRegistry';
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
import {
  resolveRankedUnitRole,
  resolveSettlerRole,
  resolveUnitSpriteKey,
  type CanonicalWalkDir,
} from './IsoAnimationMath';
import {
  V4_FACTION_BUILDING_SHARDS,
  V4_FACTION_UNIT_SHARDS,
} from './V4AssetRegistry';

export class IsoSpriteBank {
  private textures = new Map<string, Texture>();
  private legacyTextures = new Map<string, Texture>();
  private iconSheetTextures = new Map<SpriteBuildingNation, Texture>();
  private iconSubTextures = new Map<string, Texture>();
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
          this.legacyTextures.set(key, tex);
        }
      }
      this.loaded = true;
    }
    await this.loadFactions(factions ?? SPRITE_BUILDING_NATIONS);
  }

  /** Lazily load legacy building & unit atlases, then overlay v4 3D sharded atlases if present. */
  async loadFactions(factions: readonly SpriteBuildingNation[]): Promise<void> {
    const missing = [...new Set(factions)].filter((f) => !this.loadedFactions.has(f));
    if (missing.length === 0) return;

    await Promise.all(
      missing.map(async (f) => {
        const legacyUrls = [versionedAssetUrl(FACTION_BUILDING_ATLASES[f].json)];
        const unitPack = FACTION_UNIT_ATLASES[f];
        if (unitPack) {
          legacyUrls.push(
            versionedAssetUrl(unitPack.json),
            versionedAssetUrl(unitPack.tunicJson),
            versionedAssetUrl(unitPack.walkJson),
            versionedAssetUrl(unitPack.walkTunicJson),
          );
        }
        const soldierPack = FACTION_SOLDIER_ATLASES[f];
        if (soldierPack) {
          legacyUrls.push(
            versionedAssetUrl(soldierPack.json),
            versionedAssetUrl(soldierPack.tunicJson),
            versionedAssetUrl(soldierPack.walkJson),
            versionedAssetUrl(soldierPack.walkTunicJson),
          );
        }
        const iconSheetUrl = BUILDING_ICON_SHEETS[f];
        const iconSheetPromise = iconSheetUrl
          ? Assets.load<Texture>({ src: versionedAssetUrl(iconSheetUrl), loadParser: 'loadTextures' }).catch(() => null)
          : Promise.resolve(null);
        const legacySheets = await Promise.all(
          legacyUrls.map((u) => Assets.load<Spritesheet>(u).catch(() => null)),
        );
        let ok = false;
        for (const sheet of legacySheets) {
          if (!sheet?.textures) continue;
          ok = true;
          for (const [key, tex] of Object.entries(sheet.textures)) {
            this.textures.set(key, tex);
            this.legacyTextures.set(key, tex);
          }
        }

        const iconTex = await iconSheetPromise;
        if (iconTex) {
          const src = iconTex.source;
          if (src) {
            src.autoGenerateMipmaps = true;
            if (src.style) {
              src.style.scaleMode = 'linear';
              src.style.mipmapFilter = 'linear';
            }
            src.updateMipmaps?.();
          }
          this.iconSheetTextures.set(f, iconTex);
        }

        // Overlay Studio Pipeline v4 @3x sharded atlases seamlessly
        const v4Urls = this.collectV4Urls(f, null);
        if (v4Urls.length > 0) {
          const v4Sheets = await Promise.all(
            v4Urls.map((u) => Assets.load<Spritesheet>(u).catch(() => null)),
          );
          for (const sheet of v4Sheets) {
            if (!sheet?.textures) continue;
            this.enableV4Mipmaps(sheet);
            ok = true;
            for (const [key, tex] of Object.entries(sheet.textures)) {
              this.textures.set(key, tex);
            }
          }
        }

        if (ok) this.loadedFactions.add(f);
      }),
    );
  }

  private enableV4Mipmaps(sheet: Spritesheet): void {
    const src = sheet.textureSource;
    if (!src) return;
    src.autoGenerateMipmaps = true;
    if (src.style) {
      src.style.scaleMode = 'linear';
      src.style.mipmapFilter = 'linear';
    }
    src.updateMipmaps?.();
  }

  private collectV4Urls(f: SpriteBuildingNation, cacheBust: number | null): string[] {
    const ver = (u: string) => (cacheBust !== null ? `${u}?v=wb-${cacheBust}` : versionedAssetUrl(u));
    const out: string[] = [];
    for (const sh of V4_FACTION_BUILDING_SHARDS[f] ?? []) {
      out.push(ver(sh.json));
    }
    for (const sh of V4_FACTION_UNIT_SHARDS[f] ?? []) {
      out.push(ver(sh.json), ver(sh.tunicJson));
    }
    return out;
  }

  /** Hot-reload only the v4 sharded atlases for a faction (used by Browser Workbench after rebuild). */
  async reloadV4Faction(faction: SpriteBuildingNation, cacheBust: number): Promise<void> {
    const bust = (u: string) => `${u}?v=wb-${cacheBust}`;
    const manifestResp = await fetch(bust('/sprites/v4_manifest.json'), { cache: 'no-store' }).catch(() => null);
    let pairs: { json: string; image: string }[] = [];
    if (manifestResp?.ok) {
      const manifest = (await manifestResp.json()) as {
        factions?: Record<
          string,
          {
            buildingShards?: { json: string; image: string }[];
            unitShards?: { json: string; image: string; tunicJson: string; tunicImage: string }[];
          }
        >;
      };
      const fEntry = manifest.factions?.[faction];
      if (fEntry) {
        for (const sh of fEntry.buildingShards ?? []) {
          pairs.push({ json: sh.json, image: sh.image });
        }
        for (const sh of fEntry.unitShards ?? []) {
          pairs.push(
            { json: sh.json, image: sh.image },
            { json: sh.tunicJson, image: sh.tunicImage },
          );
        }
      }
    }
    if (pairs.length === 0) {
      pairs = [
        ...(V4_FACTION_BUILDING_SHARDS[faction] ?? []).map((sh) => ({ json: sh.json, image: sh.image })),
        ...(V4_FACTION_UNIT_SHARDS[faction] ?? []).flatMap((sh) => [
          { json: sh.json, image: sh.image },
          { json: sh.tunicJson, image: sh.tunicImage },
        ]),
      ];
    }

    const loadBustedSheet = async (jsonUrl: string, imageUrl: string): Promise<Spritesheet | null> => {
      try {
        const resp = await fetch(bust(jsonUrl), { cache: 'no-store' });
        if (!resp.ok) return null;
        const atlasJson = await resp.json();
        const tex = await Assets.load<Texture>({ src: bust(imageUrl), loadParser: 'loadTextures' });
        const sheet = new Spritesheet(tex, atlasJson);
        await sheet.parse();
        return sheet;
      } catch {
        return null;
      }
    };

    const sheets = await Promise.all(pairs.map((p) => loadBustedSheet(p.json, p.image)));
    for (const sheet of sheets) {
      if (!sheet?.textures) continue;
      this.enableV4Mipmaps(sheet);
      for (const [key, tex] of Object.entries(sheet.textures)) {
        this.textures.set(key, tex);
      }
    }
  }

  get(key: string): Texture {
    const tex = this.textures.get(key);
    return tex && !tex.destroyed && tex.source ? tex : Texture.EMPTY;
  }

  /** Return preserved legacy painted texture (pre-v4 overlay) for Workbench Before/After views. */
  getLegacy(key: string): Texture {
    const legacy = this.legacyTextures.get(key);
    if (legacy && !legacy.destroyed && legacy.source) return legacy;
    return this.get(key);
  }

  has(key: string): boolean {
    return this.textures.has(key);
  }

  /** Return true if a v4 overlay replaced the legacy sprite for this key. */
  hasV4Override(key: string): boolean {
    const cur = this.textures.get(key);
    const leg = this.legacyTextures.get(key);
    return cur !== undefined && cur !== leg;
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
   * Return authentic 3D-rendered construction stage sprite (`_build_1..3`) when
   * available for migrated v4 buildings, or `null` to fall back to painterly 5-stage construction.
   */
  buildingConstructionStageTexture(
    kind: BuildingType,
    nation: SpriteBuildingNation,
    progress: number,
    phase?: string,
  ): Texture | null {
    const key = this.buildingKey(kind, nation);
    if (!this.has(`${key}_build_1`)) return null;
    if (progress >= 1.0) return this.get(key);
    if (phase === 'digging' || phase === 'materials' || progress < 0.35) {
      return this.get(`${key}_build_1`);
    }
    if (progress < 0.70) {
      return this.has(`${key}_build_2`) ? this.get(`${key}_build_2`) : this.get(`${key}_build_1`);
    }
    return this.has(`${key}_build_3`) ? this.get(`${key}_build_3`) : this.get(`${key}_build_2`);
  }
  /** Map BuildingType + faction + constructionProgress to sprite texture. */
  buildingTexture(
    kind: BuildingType,
    nation: SpriteBuildingNation,
    constructionProgress: number,
  ): Texture {
    const key = this.buildingKey(kind, nation);
    if (constructionProgress < 1.0) {
      const stageTex = this.buildingConstructionStageTexture(kind, nation, constructionProgress);
      if (stageTex) return stageTex;
      const sil = getBuildingSilhouette(key);
      const vis = computeConstructionVisuals(sil, constructionProgress);
      if (vis.finishedSpriteAlpha >= 0.5) {
        return this.get(key);
      }
      const stageKey =
        vis.nextSpriteAlpha >= 0.5 && vis.nextSpriteKey
          ? vis.nextSpriteKey
          : (vis.baseSpriteKey ?? 'construct_0');
      return this.get(stageKey);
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
      case ResourceType.Offering: return 'ware_offering';
      case ResourceType.Tools: return 'ware_tools';
      case ResourceType.Weapons: return 'ware_weapons';
      default: return 'ware_wood';
    }
  }

  private resolveV4UnitKey(
    nation: SpriteBuildingNation | undefined,
    kind: UnitKind,
    state: UnitState,
    carrying: boolean,
    workTool: string | null | undefined,
    isBackFacing: boolean,
    idleFrame: number,
    workFrame: number,
    crouchFrame: number | null,
    actionDir4?: 'se' | 'ne',
    isDying?: boolean,
    deathFrame?: number,
    rank = 0,
  ): string | null {
    if (!nation) return null;
    const baseRole = resolveSettlerRole(kind, carrying, workTool);
    const rankedRole = resolveRankedUnitRole(baseRole, rank);
    const rolesToTry = rankedRole !== baseRole ? [rankedRole, baseRole] : [baseRole];
    const dir4: 'se' | 'ne' = actionDir4 ?? (isBackFacing ? 'ne' : 'se');

    for (const role of rolesToTry) {
      if (isDying && deathFrame !== undefined) {
        const dk = `${nation}_${role}_death_${dir4}_${deathFrame}`;
        if (this.has(dk)) return dk;
      }
      if (crouchFrame !== null && crouchFrame !== undefined) {
        const ck = `${nation}_${role}_crouch_${dir4}_${crouchFrame}`;
        if (this.has(ck)) return ck;
      }
      if (state === UnitState.Working || state === UnitState.Fighting) {
        const wk = `${nation}_${role}_work_${dir4}_${workFrame}`;
        if (this.has(wk)) return wk;
        const ik = `${nation}_${role}_idle_${dir4}_${idleFrame % 4}`;
        if (this.has(ik)) return ik;
      }
      if (state === UnitState.Idle && !isDying && (crouchFrame === null || crouchFrame === undefined)) {
        const ik = `${nation}_${role}_idle_${dir4}_${idleFrame}`;
        if (this.has(ik)) return ik;
      }
    }
    return null;
  }

  /** Choose 8-direction animated settler/soldier walk or v4 directional idle/crouch/work/death texture. */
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
    actionDir4?: 'se' | 'ne',
    isDying = false,
    deathFrame?: number,
    rank = 0,
  ): Texture {
    const v4Key = this.resolveV4UnitKey(
      nation, kind, state, carrying, workTool, isBackFacing,
      idleFrame, workFrame, crouchFrame, actionDir4, isDying, deathFrame, rank,
    );
    if (v4Key) return this.get(v4Key);

    const ranksToTry = rank >= 1 ? [rank, 0] : [0];
    for (const r of ranksToTry) {
      const key = resolveUnitSpriteKey(
        kind, state, carrying, workTool, isBackFacing,
        walkFrame, idleFrame, workFrame, crouchFrame, walkDir, r,
      );
      const fallbackWalk = resolveUnitSpriteKey(
        kind, state, carrying, workTool, isBackFacing,
        walkFrame, idleFrame, workFrame, crouchFrame, undefined, r,
      );
      const idleFallback = resolveUnitSpriteKey(
        kind, UnitState.Idle, carrying, workTool, isBackFacing, 0, idleFrame % 2, 0, null, undefined, r,
      );
      if (nation) {
        const p = `${nation}_`;
        if (this.has(p + key)) return this.get(p + key);
        if (this.has(p + fallbackWalk)) return this.get(p + fallbackWalk);
        if (this.has(p + idleFallback)) return this.get(p + idleFallback);
      }
      if (r === 0) {
        if (nation !== 'romans') {
          if (this.has(`romans_${key}`)) return this.get(`romans_${key}`);
          if (this.has(`romans_${fallbackWalk}`)) return this.get(`romans_${fallbackWalk}`);
          if (this.has(`romans_${idleFallback}`)) return this.get(`romans_${idleFallback}`);
        }
        if (this.has(key)) return this.get(key);
        if (this.has(fallbackWalk)) return this.get(fallbackWalk);
        return this.get(idleFallback);
      }
    }
    return Texture.EMPTY;
  }

  /** Matching grayscale shaded tunic overlay (`{key}_tunic`) tinted with the owning player's color. */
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
    actionDir4?: 'se' | 'ne',
    isDying = false,
    deathFrame?: number,
    rank = 0,
  ): Texture {
    const v4Key = this.resolveV4UnitKey(
      nation, kind, state, carrying, workTool, isBackFacing,
      idleFrame, workFrame, crouchFrame, actionDir4, isDying, deathFrame, rank,
    );
    if (v4Key && this.has(`${v4Key}_tunic`)) return this.get(`${v4Key}_tunic`);

    const ranksToTry = rank >= 1 ? [rank, 0] : [0];
    for (const r of ranksToTry) {
      const key = `${resolveUnitSpriteKey(
        kind, state, carrying, workTool, isBackFacing,
        walkFrame, idleFrame, workFrame, crouchFrame, walkDir, r,
      )}_tunic`;
      const fallbackWalk = `${resolveUnitSpriteKey(
        kind, state, carrying, workTool, isBackFacing,
        walkFrame, idleFrame, workFrame, crouchFrame, undefined, r,
      )}_tunic`;
      const idleFallback = `${resolveUnitSpriteKey(
        kind, UnitState.Idle, carrying, workTool, isBackFacing, 0, idleFrame % 2, 0, null, undefined, r,
      )}_tunic`;
      if (nation) {
        const p = `${nation}_`;
        if (this.has(p + key)) return this.get(p + key);
        if (this.has(p + fallbackWalk)) return this.get(p + fallbackWalk);
        if (this.has(p + idleFallback)) return this.get(p + idleFallback);
      }
      if (r === 0) {
        if (nation !== 'romans') {
          if (this.has(`romans_${key}`)) return this.get(`romans_${key}`);
          if (this.has(`romans_${fallbackWalk}`)) return this.get(`romans_${fallbackWalk}`);
          if (this.has(`romans_${idleFallback}`)) return this.get(`romans_${idleFallback}`);
        }
        if (this.has(key)) return this.get(key);
        if (this.has(fallbackWalk)) return this.get(fallbackWalk);
        return this.get(idleFallback);
      }
    }
    return Texture.EMPTY;
  }

  /** Hand-painted Settlers IV Grenzstein base texture. */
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

  /** Return cached 96x96 sub-texture for a faction building guild-sign icon (or Texture.EMPTY). */
  buildingIconTexture(nation: SpriteBuildingNation, iconId: BuildingIconId): Texture {
    const cacheKey = `${nation}:${iconId}`;
    const cached = this.iconSubTextures.get(cacheKey);
    if (cached) return cached;
    const baseTex = this.iconSheetTextures.get(nation);
    if (!baseTex || baseTex.destroyed || !baseTex.source) return Texture.EMPTY;
    const idx = BUILDING_ICON_INDEX[iconId];
    if (!idx) return Texture.EMPTY;
    const tile = BUILDING_ICON_GRID.tileSize;
    const sub = new Texture({
      source: baseTex.source,
      frame: new Rectangle(idx.col * tile, idx.row * tile, tile, tile),
    });
    this.iconSubTextures.set(cacheKey, sub);
    return sub;
  }
}
