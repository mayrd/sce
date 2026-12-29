/**
 * S4WN v3.1 — Lush Painterly PixiJS 8 Isometric World Renderer
 *
 * Renders a seamless, zero-grid-line classic Settlers IV world:
 * - Seamless overlapping terrain diamonds + rolling macro sunlit meadow variation
 * - 6-frame sparkling animated water + feathered sandy shores + 3-frame lapping surf foam
 * - Forest/mountain biome edge blends + ambient meadow wildflowers, ferns, reeds & bushes
 * - Y-sorted 4-frame swaying layered trees, 4-stage wheat fields & animated wildlife
 * - Rich 3-faction painterly buildings with 8-frame windmill sails, reciprocating sawmill saws,
 *   turning waterwheels, curling chimney smoke, flickering hearths & waving banners
 * - Animated decorations (4-frame fountains, glowing lanterns, blooming gardens, monuments)
 * - Expressive 4-direction (front + back) role-colored settlers carrying visible wares
 * - Workshop Wuselfaktor particle flecks, drifting sunlit cloud shadows & soft Fog of War
 */

import { Application, Container, Graphics, Sprite, Texture, UPDATE_PRIORITY } from 'pixi.js';
import { GameLoop } from '../game/GameLoop';
import { Economy, getBuildingVisualNation } from '../game/Economy';
import { BuildingType, ResourceType, isDecorationBuilding } from '../economy/types';
import { Terrain, UnitKind, UnitState } from '../game/types';
import { i18n } from '../i18n/i18n';
import type { Locale } from '../i18n/types';
import {
  FISHERMAN_WORK_TICKS,
  getForestTreeInfo,
  resolveBuildingFlagTile,
  type BuildingSpriteNation,
  type ForestTreeKind,
} from '../game/WorkerActivity';
import { getStoneDepositVisual, getTreeVisualScale } from '../game/WorldResources';
import { WildlifeSim } from '../game/WildlifeSim';
import {
  getPlayerColor,
  resolveSeatColorId,
  spriteNationKey,
  type SpriteBuildingNation,
} from '../app/AssetManifest';
import { BuildingAnimRenderer, drawBuildingPauseBadge } from './BuildingAnimRenderer';
import { getBuildingAnimSpec } from './BuildingAnimationSpecs';
import {
  BASE_ANIM_PACE,
  type BuildingAnimState,
  type BuildingIdleTrack,
  CARRIED_WARE_SCALE,
  CARRY_HAND_OFFSETS_8,
  type FishingRigPose,
  GROUND_WARE_SCALE,
  GROUND_WARE_VISUAL_CENTER_DY,
  IDLE_BOOK_SCALE,
  IDLE_ROPE_ANCHOR_Y,
  ROOF_ARCHER_SCALE,
  UNIT_WORLD_SCALE,
  type UnitMotionTrack,
  type UnitVisualPose,
  WILDLIFE_BIRD_SCALE,
  WILDLIFE_BUTTERFLY_SCALE,
  WILDLIFE_GRAZER_SCALE,
  type FoliageWindKind,
  computeBannerWaveFrame,
  computeBuildingAnimationState,
  computeDeathMistPuffs,
  computeFallingTreePose,
  computeFishingRigPose,
  computeFoliageWindTransform,
  computeGuardTowerRoofArcherPose,
  computeIdleBookVisual,
  computeIdleJumpRopeVisual,
  computeSproutSaplingScale,
  createBuildingIdleTrack,
  createUnitMotionTrack,
  getFlagInputWareSlotOffset,
  getFlagOutputWareSlotOffset,
  getGroundWareSlotOffset,
  getGuardTowerRoofArcherSlot,
  getSettlerRoleSpec,
  mixRgbHex,
  resolveRankedUnitRole,
  resolveSettlerRole,
  resolveUnitDeathFrame,
  resolveUnitV4Dir4,
  resolveV4IdleFrame,
  resolveV4WorkFrame,
  resolveVeinSignSpriteKey,
  stepBuildingIdleTrack,
  stepUnitMotionTrack,
  usesCarryPostureForIdleQuirk,
} from './IsoAnimationMath';
import { hasV4Unit } from './V4AssetRegistry';
import { IsoCamera } from './IsoCamera';
import { getRoundedTerritoryBorders } from './IsoBorderStones';
import { ISO_CIRCLE_RX_PER_TILE, ISO_CIRCLE_RY_PER_TILE } from './IsoFogMath';
import { IsoFogOverlay } from './IsoFogOverlay';
import { IsoBuildingGroundCache } from './IsoBuildingGroundCache';
import { IsoBuildingLabelCache } from './IsoBuildingLabelCache';
import { computeBuildingGroundBlend } from './IsoBuildingGroundMath';
import { IsoRoundedTileCache } from './IsoRoundedTileCache';
import {
  biomePrefixForTerrain,
  isFullInteriorShape,
  needsRoundedBiomeOverlay,
  needsRoundedDeepOverlay,
  needsRoundedWaterOverlay,
  resolveFlatBiomeVertexInfo,
  resolveWaterVertexInfo,
  type RoundedBiomePrefix,
} from './IsoTerrainShapes';
import { GEOLOGIST_MISSION_RADIUS, SCOUT_EXPLORE_RADIUS } from '../game/HQSpecialists';
import {
  PORTAL_ANCHOR_Y,
  PORTAL_GATE_LAYOUT,
  PORTAL_GATE_SPRITE,
  computePortalGateAnimation,
} from './IsoPortalGate';
import { ISO_HALF_H, ISO_HALF_W, isoDepth, tileToIso } from './IsoProjection';
import {
  FLAT_TERRAIN_ANCHOR_Y,
  FLAT_ZERO_SLOPE_INFO,
  SLOPE_TERRAIN_ANCHOR_Y,
  getTerrainHeightfield,
  resolveTerrainSpriteKey,
  type IsoTerrainHeightfield,
} from './IsoTerrainHeight';
import { IsoSpriteBank } from './IsoSpriteBank';
import {
  buildingSpriteKey,
  computeConstructionVisuals,
  getBuildingSilhouette,
  getConstructionFactionTint,
} from './BuildingSilhouettes';
import { isPointInBuildingSilhouette } from './IsoHitTest';
import {
  evaluateBuildingStatus,
  scanBuildSpotsInBounds,
  getBuildingFootprintRadius,
  getBuildingHelpSpriteKind,
  getBuildingInfluenceRadius,
  hasOutdoorWorkArea,
  isMineBuilding,
  isBuildingCompatibleWithTile,
  hasDecorationBuildingClearance,
} from '../game/BuildCapabilities';
import { DecorationTier } from '../game/Decorations';
import {
  FOOTPATH_VISIBLE_WEAR,
  PACKED_ROAD_WEAR_THRESHOLD,
} from '../game/RoadNetwork';
import { buildFootpathGeometry, type FootpathSample } from './IsoFootpathMath';
import { getSoldierRankSpec } from '../game/SoldierRanks';
import { getBuildingGarrisonBreakdown } from '../game/TowerWarfare';

export interface ActiveMapPing {
  x: number;
  y: number;
  ownerId: number;
  label?: string;
  intent?: 'look' | 'attack' | 'defend' | 'goods';
  age: number;
}

const PING_INTENT_COLORS: Record<string, number> = {
  attack: 0xff5a5a,
  defend: 0x4da6ff,
  goods: 0xf4c44e,
};

export interface GroundMarkerFx {
  x: number;
  y: number;
  color: number;
  age: number;
  kind: 'move' | 'attack' | 'heal' | 'spark';
}

export interface ArrowFx {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  age: number;
  duration: number;
  elevated?: boolean;
  isCrit?: boolean;
  buildingKind?: BuildingType;
  archerSlot?: number;
  nation?: SpriteBuildingNation;
}

export interface FallingTreeFx {
  x: number;
  y: number;
  age: number;
  duration: number;
  dir: 1 | -1;
  kind?: ForestTreeKind;
}

export interface PlantedSaplingFx {
  x: number;
  y: number;
  age: number;
  duration: number;
}

export interface WorkBurstFx {
  x: number;
  y: number;
  age: number;
  duration: number;
  kind: 'wood' | 'stone' | 'grain' | 'water' | 'produce';
}

export interface DeathMistFx {
  x: number;
  y: number;
  ownerId: number;
  age: number;
  duration: number;
  seed: number;
}

export interface RenderOverlayState {
  placingBuilding: BuildingType | null;
  placingDecoration: DecorationTier | 'fountain' | 'lantern' | 'flowers' | null;
  previewTile: { x: number; y: number } | null;
  selectedBuildingIndex: number | null;
  selectedUnitIds: ReadonlySet<number>;
  selectedVein?: { x: number; y: number } | null;
  selectedMountain?: { x: number; y: number } | null;
  selectedBorderStone?: { x: number; y: number; wx: number; wy: number } | null;
  settingWorkArea: boolean;
  pings: ActiveMapPing[];
  groundMarkers: GroundMarkerFx[];
  arrows: ArrowFx[];
  fallingTrees?: FallingTreeFx[];
  plantedSaplings?: PlantedSaplingFx[];
  workBursts?: WorkBurstFx[];
  deathMists?: DeathMistFx[];
  showProductionBars?: boolean;
  showBuildingNames?: boolean;
}

class SpritePool {
  private pool: Sprite[] = [];
  private activeCount = 0;

  constructor(private container: Container) {}

  beginFrame(): void {
    this.activeCount = 0;
  }

  acquire(texture: Texture): Sprite {
    const safeTex = texture && !texture.destroyed && texture.source ? texture : Texture.EMPTY;
    let sp: Sprite;
    if (this.activeCount < this.pool.length) {
      sp = this.pool[this.activeCount];
      sp.texture = safeTex;
      sp.visible = true;
    } else {
      sp = new Sprite(safeTex);
      this.pool.push(sp);
      this.container.addChild(sp);
    }
    sp.tint = 0xffffff;
    sp.alpha = 1;
    sp.scale.set(1, 1);
    sp.rotation = 0;
    sp.skew.set(0, 0);
    this.activeCount++;
    return sp;
  }

  endFrame(): void {
    for (let i = this.activeCount; i < this.pool.length; i++) {
      const sp = this.pool[i];
      sp.visible = false;
      if (sp.texture !== Texture.EMPTY) {
        sp.texture = Texture.EMPTY;
      }
    }
  }
}

class GraphicsPool {
  private pool: Graphics[] = [];
  private activeCount = 0;

  constructor(private container: Container) {}

  beginFrame(): void {
    this.activeCount = 0;
  }

  acquire(): Graphics {
    let g: Graphics;
    if (this.activeCount < this.pool.length) {
      g = this.pool[this.activeCount];
      g.clear();
      g.visible = true;
    } else {
      g = new Graphics();
      this.pool.push(g);
      this.container.addChild(g);
    }
    this.activeCount++;
    return g;
  }

  endFrame(): void {
    for (let i = this.activeCount; i < this.pool.length; i++) {
      this.pool[i].visible = false;
    }
  }
}

const TERRAIN_ANCHOR_Y = FLAT_TERRAIN_ANCHOR_Y;

/** Smooth continuous sunlit/emerald meadow warmth interpolation (zero stepped seams). */
function macroMeadowTint(tx: number, ty: number): number {
  const wave = Math.sin(tx * 0.21 + ty * 0.15) * Math.cos(tx * 0.11 - ty * 0.26);
  const r = Math.min(255, Math.max(240, Math.round(251 + wave * 4)));
  const g = Math.min(255, Math.max(242, Math.round(252 + wave * 3)));
  const b = Math.min(255, Math.max(236, Math.round(245 - wave * 6)));
  return (r << 16) | (g << 8) | b;
}

function isWater(t: Terrain | undefined): boolean {
  return t === Terrain.Water || t === Terrain.DeepWater;
}

function isMeadow(t: Terrain): boolean {
  return t === Terrain.Grass || t === Terrain.Forest;
}

export class IsoWorldRenderer {
  public readonly app: Application;
  public readonly sprites = new IsoSpriteBank();

  private worldRoot = new Container();
  private terrainLayer = new Container();
  private blendLayer = new Container();
  private buildingGroundLayer = new Container();
  private roadLayer = new Container();
  private roadGfx = new Graphics();
  private borderGfx = new Graphics();
  private overlayGfx = new Graphics();
  private helpLayer = new Container();
  private worldLayer = new Container();
  private cloudGfx = new Graphics();
  private fxGfx = new Graphics();
  private labelLayer = new Container();
  private fogOverlay: IsoFogOverlay | null = null;
  private roundedTiles = new IsoRoundedTileCache();
  private buildingGrounds = new IsoBuildingGroundCache();
  private buildingLabels = new IsoBuildingLabelCache();

  private terrainPool: SpritePool;
  private blendPool: SpritePool;
  private buildingGroundPool: SpritePool;
  private roadPool: SpritePool;
  private helpPool: SpritePool;
  private worldPool: SpritePool;
  private doorPool: GraphicsPool;
  private labelPool: SpritePool;

  private wallElapsed = 0;
  private elapsed = 0;
  private simElapsed = 0;
  private roadPendingDirty = true;
  private lastRoadRebuildTime = -10;
  private lastRoadMapRef: unknown = null;
  private lastRoadHfRef: IsoTerrainHeightfield | null = null;
  private lastRoadBlockerCount = -1;
  private cachedBuildSpots: Array<{ x: number; y: number; kind: 'small' | 'medium' | 'large' | 'mine' }> = [];
  private cachedBuildKey = '';
  private unitMotionTracks = new Map<number, UnitMotionTrack>();
  private buildingIdleTracks = new Map<number, BuildingIdleTrack>();
  private buildingAnimRenderer = new BuildingAnimRenderer();
  private doorVisualOpen = new Map<number, number>();
  private readonly idleSessionSalt = Math.floor(Math.random() * 0x7fffffff);
  private footDust: Array<{ x: number; y: number; age: number; maxAge: number; color: number }> = [];
  private initialized = false;
  private appInitialized = false;
  private disposed = false;
  private boundCanvas: HTMLCanvasElement | null = null;
  private readonly onAppPostRender = (): void => {
    this.roundedTiles.onPostRender();
  };

  constructor() {
    this.app = new Application();
    this.terrainPool = new SpritePool(this.terrainLayer);
    this.blendPool = new SpritePool(this.blendLayer);
    this.buildingGroundPool = new SpritePool(this.buildingGroundLayer);
    this.roadLayer.addChild(this.roadGfx);
    this.roadPool = new SpritePool(this.roadLayer);
    this.helpPool = new SpritePool(this.helpLayer);
    this.worldPool = new SpritePool(this.worldLayer);
    this.doorPool = new GraphicsPool(this.worldLayer);
    this.labelPool = new SpritePool(this.labelLayer);
    this.terrainLayer.sortableChildren = true;
    this.blendLayer.sortableChildren = true;
    this.buildingGroundLayer.sortableChildren = true;
    this.worldLayer.sortableChildren = true;
  }

  getUnitRenderPos(unitId: number): { x: number; y: number } | null {
    const tr = this.unitMotionTracks.get(unitId);
    return tr ? { x: tr.renderX, y: tr.renderY } : null;
  }

  /** Force an immediate PixiJS renderer resize to match the game container bounds. */
  syncViewportSize(): boolean {
    if (!this.appInitialized || this.disposed) return false;
    const target = this.boundCanvas?.parentElement ?? this.boundCanvas;
    const rect = target?.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect && rect.width > 0 ? rect.width : window.innerWidth));
    const h = Math.max(1, Math.round(rect && rect.height > 0 ? rect.height : window.innerHeight));
    if (Math.round(this.app.screen.width) !== w || Math.round(this.app.screen.height) !== h) {
      this.app.renderer.resize(w, h);
      return true;
    }
    return false;
  }

  /** Force an immediate PixiJS renderer resize after fullscreen/orientation transitions. */
  resizeNow(): void {
    this.syncViewportSize();
  }

  async ensureFactionsLoaded(factions: readonly BuildingSpriteNation[]): Promise<void> {
    if (this.disposed || factions.length === 0) return;
    await this.sprites.loadFactions(factions);
  }

  async init(
    canvas: HTMLCanvasElement,
    activeNations?: readonly BuildingSpriteNation[],
  ): Promise<void> {
    if (this.disposed) return;
    if (this.initialized) {
      if (activeNations?.length) await this.sprites.loadFactions(activeNations);
      return;
    }
    this.boundCanvas = canvas;
    const baseOpts = {
      canvas,
      resizeTo: canvas.parentElement ?? window,
      background: '#111e2a',
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    };
    try {
      await this.app.init({ ...baseOpts, preference: 'webgl' });
    } catch {
      await this.app.init(baseOpts);
    }
    this.appInitialized = true;
    if (this.disposed) {
      this.destroyApp();
      return;
    }
    this.app.ticker.add(this.onAppPostRender, undefined, UPDATE_PRIORITY.UTILITY);

    this.worldRoot.addChild(
      this.terrainLayer,
      this.blendLayer,
      this.buildingGroundLayer,
      this.roadLayer,
      this.borderGfx,
      this.overlayGfx,
      this.helpLayer,
      this.worldLayer,
      this.cloudGfx,
      this.fxGfx,
      this.labelLayer,
    );
    this.fogOverlay = new IsoFogOverlay();
    this.app.stage.addChild(this.worldRoot);
    this.app.stage.addChild(this.fogOverlay.sprite);

    await this.sprites.load(activeNations);
    if (this.disposed) return;
    this.initialized = true;
  }

  render(
    dt: number,
    loop: GameLoop,
    wildlife: WildlifeSim,
    camera: IsoCamera,
    overlay: RenderOverlayState,
  ): void {
    if (!this.initialized) return;
    this.syncViewportSize();
    const paused = loop.state.isPaused;
    const speedMult = Math.min(3.0, Math.max(0.5, loop.state.gameSpeed));
    if (!paused) {
      const animDt = dt * speedMult * BASE_ANIM_PACE;
      this.wallElapsed += dt;
      this.elapsed += dt * BASE_ANIM_PACE;
      this.simElapsed += animDt;
      for (const mote of this.footDust) mote.age += animDt;
      this.footDust = this.footDust.filter((m) => m.age < m.maxAge);
    }

    camera.setViewport(this.app.screen.width, this.app.screen.height);
    camera.update(dt, loop.map.width, loop.map.height);

    this.worldRoot.scale.set(camera.zoom);
    this.worldRoot.position.set(
      this.app.screen.width * 0.5 - camera.x * camera.zoom,
      this.app.screen.height * 0.5 - camera.y * camera.zoom,
    );

    const bounds = camera.getVisibleBounds(loop.map.width, loop.map.height);
    loop.viewCuller.setCenter((bounds.minX + bounds.maxX) * 0.5, (bounds.minY + bounds.maxY) * 0.5);

    const waterPos = this.wallElapsed * 3.6;
    const waterFrame = Math.floor(waterPos) % 6;
    const waterNextFrame = (waterFrame + 1) % 6;
    const waterBlend = waterPos - Math.floor(waterPos);
    const windWt = this.wallElapsed;

    this.roundedTiles.beginFrame();
    this.terrainPool.beginFrame();
    this.blendPool.beginFrame();
    this.buildingGroundPool.beginFrame();
    this.roadPool.beginFrame();
    this.helpPool.beginFrame();
    this.worldPool.beginFrame();
    this.doorPool.beginFrame();
    this.labelPool.beginFrame();
    this.borderGfx.clear();
    this.overlayGfx.clear();
    this.cloudGfx.clear();
    this.fxGfx.clear();

    const map = loop.map;
    const hf = getTerrainHeightfield(map);
    const localPlayerId = loop.localPlayerId;
    const fallingTreeTiles = new Set<string>();
    for (const ft of overlay.fallingTrees ?? []) {
      fallingTreeTiles.add(`${Math.round(ft.x)},${Math.round(ft.y)}`);
    }
    const plantedSaplingTiles = new Set<string>();
    for (const sap of overlay.plantedSaplings ?? []) {
      plantedSaplingTiles.add(`${Math.round(sap.x)},${Math.round(sap.y)}`);
    }

    const getTerrain = (x: number, y: number): Terrain | undefined => map.get(x, y)?.terrain;

    const renderBaseTerrainTile = (
      tx: number,
      ty: number,
      terrain: Terrain,
      tileInfo: ReturnType<typeof hf.getTileInfo>,
      tilePos: { x: number; y: number },
      animateCrossfade: boolean,
    ): void => {
      const zBase = tx + ty;
      const wInfo = resolveWaterVertexInfo(getTerrain, tx, ty);

      if (isWater(terrain)) {
        if (isFullInteriorShape(wInfo.water)) {
          const wSp = this.terrainPool.acquire(this.sprites.get(`water_${waterFrame}`));
          wSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          wSp.position.set(tilePos.x, tilePos.y);
          wSp.zIndex = zBase;
          if (animateCrossfade && waterBlend > 0.03) {
            const wNextSp = this.blendPool.acquire(this.sprites.get(`water_${waterNextFrame}`));
            wNextSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
            wNextSp.position.set(tilePos.x, tilePos.y);
            wNextSp.alpha = waterBlend;
            wNextSp.zIndex = -1000 + zBase;
          }
        } else if (needsRoundedWaterOverlay(wInfo.water)) {
          const uKey = resolveTerrainSpriteKey(
            wInfo.underlayTerrain,
            tx,
            ty,
            waterFrame,
            FLAT_ZERO_SLOPE_INFO,
          );
          const uSp = this.terrainPool.acquire(this.sprites.get(uKey));
          uSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          uSp.position.set(tilePos.x, tilePos.y);
          uSp.zIndex = zBase;
          if (isMeadow(wInfo.underlayTerrain)) {
            uSp.tint = macroMeadowTint(tx, ty);
          }

          const wsSp = this.blendPool.acquire(
            this.roundedTiles.getWaterTile(this.sprites, wInfo.water, waterFrame),
          );
          wsSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          wsSp.position.set(tilePos.x, tilePos.y);
          wsSp.zIndex = -1200 + zBase;
          if (animateCrossfade && waterBlend > 0.03) {
            const wsNextSp = this.blendPool.acquire(
              this.roundedTiles.getWaterTile(this.sprites, wInfo.water, waterNextFrame),
            );
            wsNextSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
            wsNextSp.position.set(tilePos.x, tilePos.y);
            wsNextSp.alpha = waterBlend;
            wsNextSp.zIndex = -1100 + zBase;
          }
        } else {
          const wSp = this.terrainPool.acquire(this.sprites.get(`water_${waterFrame}`));
          wSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          wSp.position.set(tilePos.x, tilePos.y);
          wSp.zIndex = zBase;
        }

        if (isFullInteriorShape(wInfo.deep) || needsRoundedDeepOverlay(wInfo.deep)) {
          const dsSp = this.blendPool.acquire(
            this.roundedTiles.getDeepWaterTile(this.sprites, wInfo.deep, waterFrame),
          );
          dsSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          dsSp.position.set(tilePos.x, tilePos.y);
          dsSp.zIndex = -400 + zBase;
        }
        return;
      }

      const ownPrefix =
        !tileInfo.isSloped && tileInfo.baseElev === 0 ? biomePrefixForTerrain(terrain) : null;
      if (ownPrefix) {
        const bSpec = resolveFlatBiomeVertexInfo(getTerrain, tx, ty, ownPrefix);
        if (isFullInteriorShape(bSpec)) {
          const tKey = resolveTerrainSpriteKey(terrain, tx, ty, waterFrame, tileInfo);
          const tSp = this.terrainPool.acquire(this.sprites.get(tKey));
          tSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          tSp.position.set(tilePos.x, tilePos.y);
          tSp.zIndex = zBase;
        } else {
          const gKey = resolveTerrainSpriteKey(Terrain.Grass, tx, ty, waterFrame, FLAT_ZERO_SLOPE_INFO);
          const gSp = this.terrainPool.acquire(this.sprites.get(gKey));
          gSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          gSp.position.set(tilePos.x, tilePos.y);
          gSp.zIndex = zBase;
          gSp.tint = macroMeadowTint(tx, ty);
          const bsSp = this.blendPool.acquire(
            this.roundedTiles.getBiomeTile(this.sprites, ownPrefix, bSpec),
          );
          bsSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          bsSp.position.set(tilePos.x, tilePos.y);
          bsSp.zIndex = -2000 + zBase;
        }
      } else {
        const tKey = resolveTerrainSpriteKey(terrain, tx, ty, waterFrame, tileInfo);
        const tSp = this.terrainPool.acquire(this.sprites.get(tKey));
        tSp.anchor.set(0.5, tileInfo.isSloped ? SLOPE_TERRAIN_ANCHOR_Y : FLAT_TERRAIN_ANCHOR_Y);
        tSp.position.set(tilePos.x, tilePos.y);
        tSp.zIndex = zBase;
        if (isMeadow(terrain) && !tileInfo.isSloped) {
          tSp.tint = macroMeadowTint(tx, ty);
          if (tileInfo.baseElev === 0) {
            let adjBiomes: Set<RoundedBiomePrefix> | null = null;
            for (let oy = -1; oy <= 1; oy++) {
              for (let ox = -1; ox <= 1; ox++) {
                if (ox === 0 && oy === 0) continue;
                const nt = getTerrain(tx + ox, ty + oy);
                if (!nt) continue;
                const p = biomePrefixForTerrain(nt);
                if (!p) continue;
                if (adjBiomes === null) adjBiomes = new Set();
                adjBiomes.add(p);
              }
            }
            if (adjBiomes) {
              for (const prefix of adjBiomes) {
                const bSpec = resolveFlatBiomeVertexInfo(getTerrain, tx, ty, prefix);
                if (!needsRoundedBiomeOverlay(bSpec)) continue;
                const bsSp = this.blendPool.acquire(
                  this.roundedTiles.getBiomeTile(this.sprites, prefix, bSpec),
                );
                bsSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
                bsSp.position.set(tilePos.x, tilePos.y);
                bsSp.zIndex = -2000 + zBase;
              }
            }
          }
        }
      }

      if (!tileInfo.isSloped && tileInfo.baseElev === 0 && needsRoundedWaterOverlay(wInfo.water)) {
        const shoreSp = this.blendPool.acquire(
          this.roundedTiles.getWaterTile(this.sprites, wInfo.water, waterFrame),
        );
        shoreSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
        shoreSp.position.set(tilePos.x, tilePos.y);
        shoreSp.zIndex = -1200 + zBase;
        if (animateCrossfade && waterBlend > 0.03) {
          const shoreNextSp = this.blendPool.acquire(
            this.roundedTiles.getWaterTile(this.sprites, wInfo.water, waterNextFrame),
          );
          shoreNextSp.anchor.set(0.5, FLAT_TERRAIN_ANCHOR_Y);
          shoreNextSp.position.set(tilePos.x, tilePos.y);
          shoreNextSp.alpha = waterBlend;
          shoreNextSp.zIndex = -1100 + zBase;
        }
      }
    };

    // ── 1. Seamless Terrain, Rounded Sub-Tile Shores, Roads & Swaying Nature ──
    for (let ty = bounds.minY; ty <= bounds.maxY; ty++) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx++) {
        const tile = map.get(tx, ty);
        if (!tile) continue;

        const explored = loop.state.showFullMap || map.isExplored(tx, ty);
        const curIsWater = isWater(tile.terrain);
        const tileInfo = curIsWater ? FLAT_ZERO_SLOPE_INFO : hf.getTileInfo(tx, ty);
        const tilePos = tileToIso(tx, ty, tileInfo.baseElev);
        const pos = tileToIso(tx, ty, tileInfo.centerElev);

        if (!explored) {
          const band = this.unexploredBand(map, tx, ty);
          if (band === 0) continue;
          renderBaseTerrainTile(tx, ty, tile.terrain, tileInfo, tilePos, false);
          continue;
        }

        renderBaseTerrainTile(tx, ty, tile.terrain, tileInfo, tilePos, true);

        // Cardinal land/mountain checks (shore reed placement & flat scree edge blends)
        const nT = map.get(tx, ty - 1)?.terrain;
        const eT = map.get(tx + 1, ty)?.terrain;
        const sT = map.get(tx, ty + 1)?.terrain;
        const wT = map.get(tx - 1, ty)?.terrain;
        const neighbors: Array<['n' | 'e' | 's' | 'w', Terrain | undefined, number, number]> = [
          ['n', nT, tx, ty - 1],
          ['e', eT, tx + 1, ty],
          ['s', sT, tx, ty + 1],
          ['w', wT, tx - 1, ty],
        ];

        let touchesWater = false;

        if (!curIsWater) {
          for (const [side, nt, nx, ny] of neighbors) {
            if (!nt) continue;
            if (isWater(nt)) {
              touchesWater = true;
            } else if (
              isMeadow(tile.terrain) &&
              nt === Terrain.Mountain &&
              !tileInfo.isSloped &&
              tileInfo.baseElev === 0
            ) {
              const nInfo = hf.getTileInfo(nx, ny);
              if (!nInfo.isSloped && nInfo.baseElev === 0) {
                const mSp = this.blendPool.acquire(this.sprites.get(`scree_edge_${side}`));
                mSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
                mSp.position.set(pos.x, pos.y);
                mSp.alpha = 0.65;
                mSp.zIndex = 10;
              }
            }
          }
        }

        // Organic footpaths are rendered via cached continuous splines in syncOrganicFootpaths()
        const roadWear = loop.roadNetwork.getWear(tx, ty);
        const isMainRoad = roadWear >= PACKED_ROAD_WEAR_THRESHOLD;

        // Animated Nature, Living Trees (Sapling -> Mature / Stump), Shrinking Stone Boulders & Continuous 60 FPS Wind
        const blocked = map.isBlockedByBuilding(tx, ty) || isMainRoad;
        if (!blocked && !curIsWater) {
          const hash = Math.abs((tx * 73 + ty * 31) ^ (tx * 17)) & 31;
          const tileKey = `${tx},${ty}`;
          const tree = map.worldResources.getTreeAt(map, tx, ty);
          const stone = map.worldResources.getStoneAt(map, tx, ty);

          if (tree) {
            if (tree.stage === 'stump') {
              const stSp = this.worldPool.acquire(this.sprites.get('stump'));
              stSp.anchor.set(0.5, 0.74);
              stSp.position.set(pos.x + tree.jitterX, pos.y + tree.jitterY);
              stSp.scale.set(getTreeVisualScale(tree));
              stSp.zIndex = isoDepth(tx, ty, 3);
            } else if (tree.stage === 'sapling') {
              if (!plantedSaplingTiles.has(tileKey)) {
                const sapScale = getTreeVisualScale(tree);
                const w = computeFoliageWindTransform(windWt, tx, ty, 'sapling');
                const sapSp = this.worldPool.acquire(this.sprites.get('sapling'));
                sapSp.anchor.set(0.5, 0.8);
                sapSp.position.set(pos.x + tree.jitterX, pos.y + tree.jitterY);
                sapSp.skew.set(w.skewX, 0);
                sapSp.scale.set(sapScale, sapScale * w.scaleYMul);
                sapSp.zIndex = isoDepth(tx, ty, 5);
              }
            } else if (tree.stage !== 'mature' || !fallingTreeTiles.has(tileKey)) {
              const treeScale = getTreeVisualScale(tree);
              const windKind: FoliageWindKind =
                tree.kind === 'birch' || tree.kind === 'palm' || tree.kind === 'pine' ? tree.kind : 'oak';
              const w = computeFoliageWindTransform(windWt, tx, ty, windKind);
              const treeSp = this.worldPool.acquire(this.sprites.get(`${tree.kind}_3`));
              treeSp.anchor.set(0.5, 0.87);
              treeSp.position.set(pos.x + tree.jitterX, pos.y + tree.jitterY);
              treeSp.skew.set(w.skewX, 0);
              treeSp.scale.set(treeScale, treeScale * w.scaleYMul);
              treeSp.zIndex = isoDepth(tx, ty, 6);
            }
          }

          if (stone) {
            const vis = getStoneDepositVisual(stone);
            if (vis) {
              const rockSp = this.worldPool.acquire(this.sprites.get(vis.spriteKey));
              rockSp.anchor.set(0.5, vis.anchorY);
              rockSp.position.set(pos.x, pos.y);
              rockSp.scale.set(vis.scaleX, vis.scaleY);
              rockSp.zIndex = isoDepth(tx, ty, 4);
            }
          }

          if (!tree && !stone && isMeadow(tile.terrain) && roadWear < FOOTPATH_VISIBLE_WEAR) {
            const flip = ((tx * 3 + ty * 7) & 1) === 1 ? -1 : 1;
            if (touchesWater && hash < 14) {
              // Smoothly swaying cattail reeds along lakeshores & streams
              const w = computeFoliageWindTransform(windWt, tx, ty, 'reeds');
              const rdSp = this.worldPool.acquire(this.sprites.get('shore_reeds_0'));
              rdSp.anchor.set(0.5, 0.74);
              rdSp.position.set(pos.x, pos.y);
              rdSp.skew.set(w.skewX, 0);
              rdSp.scale.set(flip, w.scaleYMul);
              rdSp.zIndex = isoDepth(tx, ty, 4);
            } else if (tile.terrain === Terrain.Forest && (hash === 19 || hash === 20)) {
              const w = computeFoliageWindTransform(windWt, tx, ty, 'fern');
              const pSp = this.worldPool.acquire(this.sprites.get('tuft_fern_0'));
              pSp.anchor.set(0.5, 0.72);
              pSp.position.set(pos.x, pos.y);
              pSp.skew.set(w.skewX, 0);
              pSp.scale.set(flip, w.scaleYMul);
              pSp.zIndex = isoDepth(tx, ty, 3);
            } else if (tile.terrain === Terrain.Forest && hash === 22) {
              const pSp = this.worldPool.acquire(this.sprites.get('fallen_log'));
              pSp.anchor.set(0.5, 0.72);
              pSp.position.set(pos.x, pos.y);
              if (flip < 0) pSp.scale.x = -1;
              pSp.zIndex = isoDepth(tx, ty, 3);
            } else if (hash === 2 || hash === 15) {
              const w = computeFoliageWindTransform(windWt, tx, ty, 'flowers');
              const flSp = this.worldPool.acquire(this.sprites.get('tuft_flowers_0'));
              flSp.anchor.set(0.5, 0.72);
              flSp.position.set(pos.x, pos.y);
              flSp.skew.set(w.skewX, 0);
              flSp.scale.set(flip, w.scaleYMul);
              flSp.zIndex = isoDepth(tx, ty, 2);
            } else if (hash === 7) {
              const w = computeFoliageWindTransform(windWt, tx, ty, 'bush');
              const bSp = this.worldPool.acquire(this.sprites.get('meadow_bush'));
              bSp.anchor.set(0.5, 0.74);
              bSp.position.set(pos.x, pos.y);
              bSp.skew.set(w.skewX, 0);
              bSp.scale.set(flip, w.scaleYMul);
              bSp.zIndex = isoDepth(tx, ty, 4);
            } else if (hash === 23) {
              const stSp = this.worldPool.acquire(this.sprites.get('mossy_stones'));
              stSp.anchor.set(0.5, 0.74);
              stSp.position.set(pos.x, pos.y);
              if (flip < 0) stSp.scale.x = -1;
              stSp.zIndex = isoDepth(tx, ty, 3);
            }
          }
        }
      }
    }

    // ── 1b. Rounded Territory Ground Ribbon & Evenly Spaced Grenzsteine ──
    this.renderRoundedTerritoryBorders(map, hf, bounds, loop.state.showFullMap, loop.seatColors, loop.seatNations);

    // ── 2. Geologist Ore Signposts & Surveyed Mountain Pegs ─────────
    const livingBuildingsForVeins = loop.economy.buildings
      .filter((b) => b.hp > 0)
      .map((b) => {
        const bPos = tileToIso(b.x, b.y, hf.getTileElevation(b.x, b.y));
        const bNation = spriteNationKey(getBuildingVisualNation(b, loop.seatNations));
        return {
          b,
          r: getBuildingFootprintRadius(b.kind),
          index: b.index,
          worldX: bPos.x,
          worldY: bPos.y,
          zIndex: isoDepth(b.x, b.y, 21),
          ownerId: b.ownerId,
          isHostile: false,
          silhouette: getBuildingSilhouette(buildingSpriteKey(b.kind, bNation)),
          constructionProgress: b.constructionProgress,
        };
      });

    const veinTileKeys = new Set<string>();
    for (const vein of loop.geologist.getDiscoveredVeins()) {
      veinTileKeys.add(`${vein.x},${vein.y}`);
      if (vein.x < bounds.minX || vein.x > bounds.maxX || vein.y < bounds.minY || vein.y > bounds.maxY) continue;
      const coveredByFootprint =
        map.isBlockedByBuilding(vein.x, vein.y) ||
        livingBuildingsForVeins.some(
          (bh) => Math.abs(vein.x - Math.round(bh.b.x)) <= bh.r && Math.abs(vein.y - Math.round(bh.b.y)) <= bh.r,
        );
      if (coveredByFootprint) continue;
      const elev = hf.getTileElevation(vein.x, vein.y);
      const pos = tileToIso(vein.x, vein.y, elev);
      const signKey = resolveVeinSignSpriteKey(vein.resource, vein.remaining);
      let veinZ = isoDepth(vein.x, vein.y, 12);
      for (const bh of livingBuildingsForVeins) {
        if (Math.abs(bh.b.x - vein.x) > 2 || Math.abs(bh.b.y - vein.y) > 2) continue;
        if (
          isPointInBuildingSilhouette({ x: pos.x, y: pos.y - 6 }, bh, 4) ||
          isPointInBuildingSilhouette({ x: pos.x, y: pos.y - 14 }, bh, 4)
        ) {
          veinZ = Math.min(veinZ, bh.zIndex - 2);
        }
      }
      const sp = this.worldPool.acquire(this.sprites.get(signKey));
      sp.anchor.set(0.5, 0.84);
      sp.position.set(pos.x, pos.y);
      sp.zIndex = veinZ;
      if (
        overlay.selectedVein &&
        overlay.selectedVein.x === vein.x &&
        overlay.selectedVein.y === vein.y
      ) {
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, 0xffe066, 0.28, 0xffe066, 2.5);
      }
    }
    for (const tile of loop.geologist.getSurveyedTiles()) {
      if (veinTileKeys.has(`${tile.x},${tile.y}`)) continue;
      if (tile.x < bounds.minX || tile.x > bounds.maxX || tile.y < bounds.minY || tile.y > bounds.maxY) continue;
      if (map.isBlockedByBuilding(tile.x, tile.y)) continue;
      const mt = map.get(tile.x, tile.y);
      if (!mt || (mt.terrain !== Terrain.Mountain && mt.terrain !== Terrain.Snow)) continue;
      const pos = tileToIso(tile.x, tile.y, hf.getTileElevation(tile.x, tile.y));
      const sp = this.worldPool.acquire(this.sprites.get('sign_empty'));
      sp.anchor.set(0.5, 0.84);
      sp.scale.set(0.66, 0.66);
      sp.alpha = 0.78;
      sp.position.set(pos.x, pos.y);
      sp.zIndex = isoDepth(tile.x, tile.y, 11);
    }

    // 2b. Selected Mountain (golden survey diamond + radius) & Border Stone (Guard-Tower scouting preview)
    if (overlay.selectedMountain) {
      const m = overlay.selectedMountain;
      const mPos = tileToIso(m.x, m.y, hf.getTileElevation(m.x, m.y));
      this.drawIsoDiamond(this.overlayGfx, mPos.x, mPos.y, 0xf4c44e, 0.30, 0xffe066, 2.4);
      this.overlayGfx
        .ellipse(
          mPos.x,
          mPos.y,
          GEOLOGIST_MISSION_RADIUS * ISO_CIRCLE_RX_PER_TILE,
          GEOLOGIST_MISSION_RADIUS * ISO_CIRCLE_RY_PER_TILE,
        )
        .stroke({ color: 0xf4c44e, width: 1.6, alpha: 0.38 });
    }
    if (overlay.selectedBorderStone) {
      const bs = overlay.selectedBorderStone;
      const pCol = getPlayerColor(localPlayerId, loop.seatColors).num;
      const sPos = tileToIso(bs.wx, bs.wy, hf.getElevationAt(bs.wx, bs.wy));
      const rx = SCOUT_EXPLORE_RADIUS * ISO_CIRCLE_RX_PER_TILE;
      const ry = SCOUT_EXPLORE_RADIUS * ISO_CIRCLE_RY_PER_TILE;
      this.overlayGfx.ellipse(sPos.x, sPos.y, rx, ry).fill({ color: pCol, alpha: 0.06 });
      this.overlayGfx.ellipse(sPos.x, sPos.y, rx, ry).stroke({ color: pCol, width: 2.2, alpha: 0.68 });
      this.overlayGfx.ellipse(sPos.x, sPos.y - 3, 12, 7).stroke({ color: pCol, width: 2.4, alpha: 0.95 });
    }

    // Collect active building sites currently being leveled or hammered by assigned diggers/builders
    const activeBuildingSites = new Set<number>();
    for (const u of loop.unitManager.getAliveUnits()) {
      if (u.state !== UnitState.Working) continue;
      if (u.assignedBuilding !== null) {
        activeBuildingSites.add(u.assignedBuilding);
      }
      if (u.constructionTargetSite !== null) {
        activeBuildingSites.add(u.constructionTargetSite);
      }
    }

    // ── 3. Animated Painterly Buildings + Wuselfaktor Mechanisms & FX ─
    const seenBuildings = new Set<number>();
    const buildingFlagTiles = new Set<string>();
    const localTools = loop.economy.getResource(ResourceType.Tools, localPlayerId);
    const activeLocale = i18n.getLocale();
    const showBuildingNames = overlay.showBuildingNames ?? true;
    const tickAlpha = loop.getTickAlpha();
    for (const b of loop.economy.buildings) {
      if (b.hp <= 0) continue;
      if (b.x < bounds.minX - 2 || b.x > bounds.maxX + 2 || b.y < bounds.minY - 2 || b.y > bounds.maxY + 2) continue;
      const tile = map.get(b.x, b.y);
      const explored = loop.state.showFullMap || map.isExplored(b.x, b.y);
      const visible = loop.state.showFullMap || (tile?.visibility ?? 0) > 0;
      if (!explored) continue;
      const isShroudedEnemy = !visible && !loop.diplomacy.areAllies(localPlayerId, b.ownerId);

      seenBuildings.add(b.index);
      const elev = hf.getTileElevation(b.x, b.y);
      const pos = tileToIso(b.x, b.y, elev);
      const flagTile = resolveBuildingFlagTile(map, b);
      buildingFlagTiles.add(`${flagTile.x},${flagTile.y}`);
      const seatNation = spriteNationKey(getBuildingVisualNation(b, loop.seatNations));

      // Soft biome-matched organic ground-transition apron beneath every building (v4 & legacy @2x)
      const groundSil = getBuildingSilhouette(buildingSpriteKey(b.kind, seatNation));
      const groundSpec = computeBuildingGroundBlend(
        b.kind,
        tile?.terrain,
        b.constructionProgress,
        b.index,
        b.x,
        b.y,
        visible,
        groundSil,
      );
      const groundSp = this.buildingGroundPool.acquire(
        this.buildingGrounds.getApron(groundSpec.biome, groundSpec.variant),
      );
      groundSp.rotation = 0;
      groundSp.skew.set(0, 0);
      groundSp.tint = 0xffffff;
      groundSp.anchor.set(0.5, 0.54);
      groundSp.position.set(pos.x + groundSpec.offsetX, pos.y + groundSpec.offsetY);
      groundSp.scale.set(groundSpec.flipX ? -groundSpec.scaleX : groundSpec.scaleX, groundSpec.scaleY);
      groundSp.alpha = groundSpec.alpha;
      groundSp.zIndex = isoDepth(b.x, b.y, 0);

      const isSelected = overlay.selectedBuildingIndex === b.index;
      if (isSelected) {
        const isHostileSel = b.ownerId !== localPlayerId && loop.diplomacy.isHostile(localPlayerId, b.ownerId);
        const selCol = isHostileSel ? 0xff5a5a : 0xffe066;
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, selCol, 0.25, selCol, 2.5);
        const workR = getBuildingInfluenceRadius(b.kind);
        if (workR > 0) {
          const isOutdoor = hasOutdoorWorkArea(b.kind);
          const wx = isOutdoor ? (b.workCenterX ?? b.x) : b.x;
          const wy = isOutdoor ? (b.workCenterY ?? b.y) : b.y;
          const wPos = tileToIso(wx, wy, hf.getTileElevation(wx, wy));
          this.overlayGfx.ellipse(wPos.x, wPos.y, workR * ISO_HALF_W, workR * ISO_HALF_H);
          this.overlayGfx.stroke({ color: 0xf4c44e, width: 2, alpha: isOutdoor ? 0.78 : 0.45 });
          if (isOutdoor) {
            const fSp = this.helpPool.acquire(this.sprites.get('help_flag'));
            fSp.anchor.set(0.5, 0.5);
            fSp.position.set(wPos.x, wPos.y - 12);
            fSp.scale.set(0.75);
          }
          if (isMineBuilding(b.kind)) {
            const summary = loop.geologist.getMineVeinSummary(b.kind, b.x, b.y);
            if (summary) {
              for (const mv of summary.veins) {
                if (mv.x < bounds.minX || mv.x > bounds.maxX || mv.y < bounds.minY || mv.y > bounds.maxY) continue;
                const vPos = tileToIso(mv.x, mv.y, hf.getTileElevation(mv.x, mv.y));
                const ringCol =
                  mv.remaining <= 0
                    ? 0x7a8088
                    : mv.resource === ResourceType.GoldOre
                      ? 0xf4c44e
                      : mv.resource === ResourceType.IronOre
                        ? 0x89b4e8
                        : mv.resource === ResourceType.Sulfur
                          ? 0xd8d054
                          : 0xb0b8c4;
                this.overlayGfx
                  .ellipse(vPos.x, vPos.y, 14, 7)
                  .stroke({ color: ringCol, width: 1.8, alpha: mv.remaining > 0 ? 0.85 : 0.45 });
              }
            }
          }
        }
      }

      const animState = computeBuildingAnimationState(b, activeBuildingSites.has(b.index));

      if (!animState.isConstructing) {
        const bTex = this.sprites.buildingTexture(b.kind, seatNation, b.constructionProgress);
        const bSp = this.worldPool.acquire(bTex);
        bSp.anchor.set(0.5, 0.78);
        bSp.position.set(pos.x, pos.y);
        bSp.zIndex = isoDepth(b.x, b.y, 21);

        const prevDoor = this.doorVisualOpen.get(b.index) ?? animState.doorOpenProgress;
        const doorBlend = Math.min(1, Math.max(0.18, dt * 12));
        const rawDoorP = prevDoor + (animState.doorOpenProgress - prevDoor) * doorBlend;
        const doorP = rawDoorP < 0.005 && animState.doorOpenProgress === 0 ? 0 : rawDoorP;
        this.doorVisualOpen.set(b.index, doorP);

        let bTrack = this.buildingIdleTracks.get(b.index);
        if (!bTrack) {
          bTrack = createBuildingIdleTrack(b.index, this.idleSessionSalt ^ (b.index * 104729));
          this.buildingIdleTracks.set(b.index, bTrack);
        }
        const idlePose = stepBuildingIdleTrack(
          bTrack,
          this.simElapsed,
          animState.mechanismKind,
          b.kind,
          animState.isProducing,
          seatNation,
        );
        const isOwn = b.ownerId === localPlayerId;
        const healthStatus = isOwn
          ? evaluateBuildingStatus(
              b,
              loop.economy.getBuildingOutputTotal(b, flagTile.x, flagTile.y),
              Economy.BUILDING_OUTPUT_LIMIT,
              localTools,
            )
          : undefined;
        this.buildingAnimRenderer.renderBuilding(
          {
            sprites: this.sprites,
            worldPool: this.worldPool,
            doorPool: this.doorPool,
            fxGfx: this.fxGfx,
            wallElapsed: this.wallElapsed,
            simElapsed: this.simElapsed,
            dt,
            isOwn,
            showProductionBars: overlay.showProductionBars ?? true,
            healthStatus,
            showBuildingNames,
            locale: activeLocale,
            labelPool: this.labelPool,
            buildingLabels: this.buildingLabels,
            drawWorkshopFleck: (x, y, color, seed) => this.drawWorkshopFleck(x, y, color, seed),
            drawFlickerGlow: (bx, by, gx, gy, baseScale, baseAlpha, seed, tint, zBias) =>
              this.drawFlickerGlow(bx, by, gx, gy, baseScale, baseAlpha, seed, tint, zBias),
          },
          b,
          pos,
          loop,
          animState,
          idlePose,
          isSelected,
          doorP,
          seatNation,
          flagTile,
        );

        // Compact tower garrison pips (steel sword pips + amber bow pips) & visible rooftop archers
        if (
          !isShroudedEnemy &&
          (b.kind === BuildingType.GuardTower ||
            b.kind === BuildingType.Fortress ||
            b.kind === BuildingType.DarkFortress)
        ) {
          const g = getBuildingGarrisonBreakdown(b, loop.unitManager);
          const towerSpec = getBuildingAnimSpec(b.kind, seatNation);
          if (b.kind === BuildingType.GuardTower && g.bowmen.length > 0) {
            const roofBowmen = g.bowmen.slice(0, 2);
            for (let slot = 0; slot < roofBowmen.length; slot++) {
              const bowman = roofBowmen[slot];
              const roofPose = computeGuardTowerRoofArcherPose({
                nation: seatNation,
                slot,
                towerX: b.x,
                towerY: b.y,
                targetX: bowman.projectileTargetX,
                targetY: bowman.projectileTargetY,
                towerFireAnimTicks: bowman.towerFireAnimTicks,
                tickAlpha,
                wallElapsed: this.wallElapsed,
                unitId: bowman.id,
                buildingIndex: b.index,
              });
              const unitNation = spriteNationKey(loop.seatNations[bowman.ownerId] ?? seatNation);
              const unitRank = bowman.rank;
              const v4Role = resolveRankedUnitRole('archer', unitRank);
              const isV4 = hasV4Unit(unitNation, v4Role);
              const v4Dir4 = resolveUnitV4Dir4(roofPose.backFacing);
              const effectiveState = roofPose.isFiring ? UnitState.Fighting : UnitState.Idle;
              const workFrame = isV4 ? roofPose.v4WorkFrame : roofPose.workFrame;
              const idleFrame = isV4 ? resolveV4IdleFrame(this.wallElapsed, bowman.id) : roofPose.idleFrame;
              const rankScale = getSoldierRankSpec(unitRank).visualScale;
              const aScale = ROOF_ARCHER_SCALE * rankScale;
              const ax = pos.x + roofPose.x;
              const ay = pos.y + roofPose.y + roofPose.bobY;
              const aZ = isoDepth(b.x, b.y, 23.5 + slot * 0.05);

              const aTex = this.sprites.unitTexture(
                UnitKind.Bowman,
                effectiveState,
                false,
                null,
                roofPose.backFacing,
                0,
                idleFrame,
                workFrame,
                null,
                null,
                unitNation,
                v4Dir4,
                false,
                undefined,
                unitRank,
              );
              const aSp = this.worldPool.acquire(aTex);
              aSp.anchor.set(0.5, 0.88);
              aSp.position.set(ax, ay);
              aSp.scale.set((roofPose.facingFlip ? -1 : 1) * aScale, aScale);
              aSp.zIndex = aZ;

              const tTex = this.sprites.unitTunicTexture(
                UnitKind.Bowman,
                effectiveState,
                false,
                null,
                roofPose.backFacing,
                0,
                idleFrame,
                workFrame,
                null,
                null,
                unitNation,
                v4Dir4,
                false,
                undefined,
                unitRank,
              );
              if (tTex !== Texture.EMPTY) {
                const tSp = this.worldPool.acquire(tTex);
                tSp.anchor.set(0.5, 0.88);
                tSp.position.set(ax, ay);
                tSp.scale.set((roofPose.facingFlip ? -1 : 1) * aScale, aScale);
                tSp.tint = getPlayerColor(bowman.ownerId, loop.seatColors).num;
                tSp.zIndex = aZ + 0.01;
              }

              if (roofPose.isFiring && roofPose.isReleaseApex) {
                this.drawToolGlintArc(
                  pos.x + roofPose.arrowOriginX,
                  pos.y + roofPose.arrowOriginY,
                  roofPose.facingFlip,
                  unitRank >= 4 ? 0xffe072 : 0xffe898,
                  roofPose.workFrame,
                );
              }
            }
          }
          const pipCount = g.limits.maxSwordsmen + g.limits.maxBowmen;
          const pipGap = 4.5;
          const totalW = pipCount * pipGap + 6;
          const px0 = pos.x - totalW * 0.5;
          const py =
            b.kind === BuildingType.GuardTower
              ? pos.y + Math.min(-78, towerSpec.roofRidgeY - 16)
              : pos.y - 78;
          this.fxGfx.roundRect(px0, py - 2.5, totalW, 6.5, 3).fill({ color: 0x0f1419, alpha: 0.78 });
          let cx = px0 + 4;
          for (let i = 0; i < g.limits.maxSwordsmen; i++) {
            const filled = i < g.swordsmen.length;
            const wanted = i < g.desiredSwordsmen;
            this.fxGfx.circle(cx, py + 0.8, 1.65).fill({
              color: filled ? 0xcfdbe6 : wanted ? 0x617a94 : 0x313c47,
              alpha: filled ? 0.98 : 0.7,
            });
            cx += pipGap;
          }
          cx += 2;
          for (let i = 0; i < g.limits.maxBowmen; i++) {
            const filled = i < g.bowmen.length;
            const wanted = i < g.desiredBowmen;
            this.fxGfx.circle(cx, py + 0.8, 1.65).fill({
              color: filled ? 0xf5b942 : wanted ? 0x8d6c2c : 0x3b3529,
              alpha: filled ? 0.98 : 0.7,
            });
            cx += pipGap;
          }
        }

        // Dense 4-stage swaying golden wheat plots synced smoothly around Farms
        if (b.kind === BuildingType.Farm) {
          const stage = animState.isProducing
            ? Math.min(3, Math.floor(animState.productionProgress * 4))
            : Math.min(3, Math.floor((this.simElapsed * 0.16 + b.index) % 4));
          const plotOffsets = [[-2, 0], [-2, 1], [-1, 2], [2, 1]];
          for (const [dx, dy] of plotOffsets) {
            const fx = b.x + dx;
            const fy = b.y + dy;
            const ft = map.get(fx, fy);
            if (!ft || ft.terrain !== Terrain.Grass || map.isBlockedByBuilding(fx, fy)) continue;
            const fPos = tileToIso(fx, fy, hf.getTileElevation(fx, fy));
            const wSp = this.roadPool.acquire(this.sprites.get(`wheat_${stage}`));
            wSp.anchor.set(0.5, TERRAIN_ANCHOR_Y);
            wSp.position.set(fPos.x, fPos.y);
          }
          if (animState.isProducing) {
            this.drawWorkshopFleck(pos.x + 12, pos.y + 4, 0xf6d868, b.index + 3);
          }
        }
      } else {
        this.renderBuildingUnderConstruction(
          b,
          pos,
          loop,
          seatNation,
          animState,
          true,
          flagTile,
          showBuildingNames,
          activeLocale,
        );
      }

      // Grounded front player flag (input wares sit left, output wares sit right)
      if (b.ownerId > 0 && !(isDecorationBuilding(b.kind) && !animState.isConstructing)) {
        const flagElev = hf.getElevationAt(flagTile.x, flagTile.y);
        const flagPos = tileToIso(flagTile.x, flagTile.y, flagElev);
        this.overlayGfx
          .ellipse(flagPos.x, flagPos.y - 0.5, 5.2, 2.5)
          .fill({ color: 0x6c573c, alpha: visible ? 0.24 : 0.14 });
        this.overlayGfx
          .ellipse(flagPos.x + 1.5, flagPos.y - 0.5, 5.5, 2.5)
          .fill({ color: 0x14100a, alpha: visible ? 0.26 : 0.15 });
        const bv = computeBannerWaveFrame(this.wallElapsed, b.index);
        const bnTex = this.sprites.get(bv.spriteKey);
        const bnSp = this.worldPool.acquire(bnTex !== Texture.EMPTY ? bnTex : this.sprites.get('anim_banner_0'));
        bnSp.anchor.set(0.22, 0.92);
        bnSp.position.set(flagPos.x, flagPos.y - 1);
        bnSp.skew.set(0, bv.skewY);
        bnSp.scale.set(0.88 * bv.scaleX, 0.88);
        bnSp.tint = getPlayerColor(b.ownerId, loop.seatColors).num;
        bnSp.alpha = visible ? 1 : 0.72;
        bnSp.zIndex = isoDepth(flagTile.x, flagTile.y, 14.5);
      }

      if (!isShroudedEnemy && b.hp < b.maxHp) {
        const bw = 40;
        const bx = pos.x - bw / 2;
        const by = pos.y - 70;
        const ratio = Math.max(0, b.hp / b.maxHp);
        const col = ratio > 0.5 ? 0x52d17c : ratio > 0.25 ? 0xf2b84b : 0xe5534b;
        this.fxGfx.roundRect(bx, by, bw, 5, 2).fill({ color: 0x151a20, alpha: 0.85 });
        this.fxGfx.roundRect(bx + 1, by + 1, Math.max(2, (bw - 2) * ratio), 3, 1.5).fill({ color: col });
      }
    }
    if (this.buildingIdleTracks.size > loop.economy.buildings.length + 16) {
      for (const idx of this.buildingIdleTracks.keys()) {
        if (!seenBuildings.has(idx)) {
          this.buildingIdleTracks.delete(idx);
          this.doorVisualOpen.delete(idx);
        }
      }
      this.buildingAnimRenderer.prune(seenBuildings);
    }

    // ── 4. Legacy Decorations (Zierobjekte) ──────────────────────────
    for (const dec of loop.decorations.getDecorations()) {
      if (dec.x < bounds.minX || dec.x > bounds.maxX || dec.y < bounds.minY || dec.y > bounds.maxY) continue;
      if (!loop.state.showFullMap && !map.isExplored(dec.x, dec.y)) continue;
      const elev = hf.getTileElevation(dec.x, dec.y);
      const pos = tileToIso(dec.x, dec.y, elev);
      const nat = spriteNationKey(dec.nation);
      const texKey = `${nat}_decor_${dec.tier}`;
      const dSp = this.worldPool.acquire(this.sprites.get(texKey));
      dSp.anchor.set(0.5, 0.78);
      dSp.position.set(pos.x, pos.y);
      dSp.zIndex = isoDepth(dec.x, dec.y, 16);
    }

    // ── 4b. Settlers II-Style Ancient Portal Gate Landmark ───────────
    if (loop.portalGate) {
      const g = loop.portalGate;
      if (
        g.x >= bounds.minX - 2 &&
        g.x <= bounds.maxX + 2 &&
        g.y >= bounds.minY - 2 &&
        g.y <= bounds.maxY + 2 &&
        (loop.state.showFullMap || map.isExplored(g.x, g.y))
      ) {
        const gt = map.get(g.x, g.y);
        const visible = loop.state.showFullMap || (gt?.visibility ?? 0) > 0;
        const pos = tileToIso(g.x, g.y, hf.getTileElevation(g.x, g.y));
        this.renderPortalGate(g, pos, localPlayerId, visible);
      }
    }

    // ── 5. Stacked Ground Resource Crates (right side of building flags) ─
    const pileCounts = new Map<string, number>();
    for (const item of loop.economy.logistics.getItems()) {
      if (item.x < bounds.minX || item.x > bounds.maxX || item.y < bounds.minY || item.y > bounds.maxY) continue;
      if (!loop.state.showFullMap && !map.isExplored(Math.round(item.x), Math.round(item.y))) continue;
      const key = `${Math.round(item.x)},${Math.round(item.y)}`;
      const isFlagTile = buildingFlagTiles.has(key);
      const stackIdx = pileCounts.get(key) ?? 0;
      pileCounts.set(key, stackIdx + 1);
      if (stackIdx >= (isFlagTile ? 8 : 6)) continue;

      const elev = hf.getElevationAt(item.x, item.y);
      const pos = tileToIso(item.x, item.y, elev);
      const slot = isFlagTile ? getFlagOutputWareSlotOffset(stackIdx) : getGroundWareSlotOffset(stackIdx);
      const sp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(item.type)));
      sp.anchor.set(0.5, 0.7);
      sp.position.set(pos.x + slot.ox, pos.y + slot.oy);
      sp.scale.set(GROUND_WARE_SCALE);
      sp.zIndex = isoDepth(item.x, item.y, (isFlagTile ? 14.8 : 14) + stackIdx * 0.08);
    }

    // ── 6. Animated Wildlife (Deer, Sheep, Birds, Butterflies) ───────
    const wildWt = this.wallElapsed;
    for (let i = 0; i < wildlife.grazers.length; i++) {
      const g = wildlife.grazers[i];
      const tx = Math.round(g.x);
      const ty = Math.round(g.z);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      if (!loop.state.showFullMap && (map.get(tx, ty)?.visibility ?? 0) <= 0) continue;
      const elev = hf.getElevationAt(g.x, g.z);
      const pos = tileToIso(g.x, g.z, elev);
      const gaitPhase = wildWt * 5.5 + i * 1.3;
      const bobY = -Math.abs(Math.sin(gaitPhase)) * 1.6;
      const pitchSkew = Math.sin(gaitPhase) * 0.04;
      const flip = Math.cos(g.yaw) < 0 ? -1 : 1;
      const z = isoDepth(g.x, g.z, 15);
      const blend = 0.5 + 0.5 * Math.sin(gaitPhase * 0.85);
      const sp0 = this.worldPool.acquire(this.sprites.get(`${g.species}_0`));
      sp0.anchor.set(0.5, 0.78);
      sp0.position.set(pos.x, pos.y + bobY);
      sp0.scale.set(flip * WILDLIFE_GRAZER_SCALE, WILDLIFE_GRAZER_SCALE);
      sp0.skew.set(pitchSkew, 0);
      sp0.zIndex = z;
      if (blend > 0.08) {
        const sp1 = this.worldPool.acquire(this.sprites.get(`${g.species}_1`));
        sp1.anchor.set(0.5, 0.78);
        sp1.position.set(pos.x, pos.y + bobY);
        sp1.scale.set(flip * WILDLIFE_GRAZER_SCALE, WILDLIFE_GRAZER_SCALE);
        sp1.skew.set(pitchSkew, 0);
        sp1.alpha = blend * 0.75;
        sp1.zIndex = z + 0.01;
      }
    }

    for (let i = 0; i < wildlife.butterflies.length; i++) {
      const bf = wildlife.butterflies[i];
      const tx = Math.round(bf.x);
      const ty = Math.round(bf.z);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      if (!loop.state.showFullMap && (map.get(tx, ty)?.visibility ?? 0) <= 0) continue;
      const elev = hf.getElevationAt(bf.x, bf.z);
      const pos = tileToIso(bf.x, bf.z, elev);
      const flutter = Math.sin(wildWt * 22 + i * 2.1);
      const sp = this.worldPool.acquire(this.sprites.get(flutter >= 0 ? 'butterfly_0' : 'butterfly_1'));
      sp.anchor.set(0.5, 0.7);
      sp.position.set(pos.x, pos.y - 12 - Math.sin(wildWt * 5.2 + i) * 3.5);
      sp.scale.set(WILDLIFE_BUTTERFLY_SCALE * (0.65 + 0.35 * Math.abs(flutter)), WILDLIFE_BUTTERFLY_SCALE);
      sp.skew.set(flutter * 0.08, 0);
      sp.zIndex = isoDepth(bf.x, bf.z, 30);
    }

    for (let i = 0; i < wildlife.birds.length; i++) {
      const bd = wildlife.birds[i];
      const tx = Math.round(bd.x);
      const ty = Math.round(bd.z);
      if (tx < bounds.minX || tx > bounds.maxX || ty < bounds.minY || ty > bounds.maxY) continue;
      if (!loop.state.showFullMap && !map.isExplored(tx, ty)) continue;
      const elev = hf.getElevationAt(bd.x, bd.z);
      const pos = tileToIso(bd.x, bd.z, elev);
      const flap = Math.sin(wildWt * 14 + i * 1.7);
      const flip = Math.cos(bd.yaw) < 0 ? -1 : 1;
      const sp = this.worldPool.acquire(this.sprites.get(flap >= 0 ? 'bird_0' : 'bird_1'));
      sp.anchor.set(0.5, 0.5);
      sp.position.set(pos.x, pos.y - 44 + Math.sin(wildWt * 3.8 + i) * 2.5);
      sp.scale.set(flip * WILDLIFE_BIRD_SCALE, WILDLIFE_BIRD_SCALE * (0.82 + 0.18 * Math.abs(flap)));
      sp.skew.set(0, Math.sin(bd.yaw) * 0.06);
      sp.zIndex = isoDepth(bd.x, bd.z, 65);
    }

    // ── 7. Expressive 4-Direction Settlers, Soldiers & Carried Wares ─
    const simTick = loop.state.ticks;
    const seenUnits = new Set<number>();
    for (const u of loop.unitManager.units) {
      const isDying = !u.isAlive() && u.dyingTimer !== null && u.dyingTimer > 0;
      if (!u.isAlive() && !isDying) continue;
      if (u.isGarrisoned() || u.isInsideBuilding) continue;
      if (u.x < bounds.minX - 1 || u.x > bounds.maxX + 1 || u.y < bounds.minY - 1 || u.y > bounds.maxY + 1) continue;
      const ut = map.get(Math.round(u.x), Math.round(u.y));
      const visible = loop.state.showFullMap || (ut?.visibility ?? 0) > 0;
      if (!visible && !loop.diplomacy.areAllies(localPlayerId, u.ownerId)) continue;

      seenUnits.add(u.id);
      let track = this.unitMotionTracks.get(u.id);
      if (!track) {
        track = createUnitMotionTrack(u.x, u.y, simTick, this.idleSessionSalt ^ (u.id * 7919));
        this.unitMotionTracks.set(u.id, track);
      }

      // Resolve work, pickup/put-down, or combat target coordinates for purposeful smooth turning
      let aimX: number | null = u.actionCue !== 'none' ? u.actionCueX : (u.workTargetX ?? null);
      let aimY: number | null = u.actionCue !== 'none' ? u.actionCueY : (u.workTargetY ?? null);
      if (u.attackTargetId !== null) {
        const enemy = loop.unitManager.getUnit(u.attackTargetId);
        if (enemy) {
          aimX = enemy.x;
          aimY = enemy.y;
        }
      } else if (u.attackBuildingIndex !== null) {
        const tb = loop.economy.getBuilding(u.attackBuildingIndex);
        if (tb && tb.hp > 0) {
          aimX = tb.x;
          aimY = tb.y;
        }
      } else if (
        aimX === null &&
        (u.assignedBuilding !== null || u.constructionTargetSite !== null) &&
        u.state === UnitState.Working
      ) {
        const siteIdx = u.assignedBuilding ?? u.constructionTargetSite;
        const ab = siteIdx !== null ? loop.economy.getBuilding(siteIdx) : undefined;
        if (ab) {
          aimX = ab.x;
          aimY = ab.y;
        }
      }

      const activeCue = u.actionCueTimer > 0 ? u.actionCue : 'none';
      const cueDuration = Math.max(1, u.actionCueDuration || 3);
      const cueProgress =
        activeCue !== 'none'
          ? Math.max(0, Math.min(1, (cueDuration - u.actionCueTimer + tickAlpha) / cueDuration))
          : 0;
      const effectiveTool =
        u.workTool ??
        (u.workPhase === 'mine_pushing_in' || u.workPhase === 'mine_pushing_out'
          ? 'pickaxe'
          : u.constructionRole === 'builder' && u.state === UnitState.Working
            ? 'hammer'
            : u.constructionRole === 'digger' && u.state === UnitState.Working
              ? 'pickaxe'
              : null);
      const unitRole = resolveSettlerRole(u.kind, Boolean(u.carrying), effectiveTool);

      let terrainSlope = 0;
      if (u.state === UnitState.Moving) {
        const vdx = u.x - track.prevX;
        const vdy = u.y - track.prevY;
        const vLen = Math.hypot(vdx, vdy);
        if (vLen > 0.01) {
          const h0 = hf.getElevationAt(track.renderX, track.renderY);
          const h1 = hf.getElevationAt(
            track.renderX + (vdx / vLen) * 0.45,
            track.renderY + (vdy / vLen) * 0.45,
          );
          terrainSlope = Math.max(-1, Math.min(1, (h1 - h0) * 0.85));
        }
      }

      const pose = stepUnitMotionTrack(
        track,
        u.x,
        u.y,
        u.state,
        simTick,
        tickAlpha,
        this.simElapsed,
        u.id,
        aimX,
        aimY,
        unitRole,
        effectiveTool,
        activeCue,
        cueProgress,
        terrainSlope,
      );

      let elev = hf.getElevationAt(pose.renderX, pose.renderY);
      let pos = tileToIso(pose.renderX, pose.renderY, elev);
      let mineTunnelAlpha = 1;
      let mineOverrideZ: number | null = null;
      if (
        !isDying &&
        u.assignedBuilding !== null &&
        (u.workPhase === 'mine_pushing_in' ||
          u.workPhase === 'mine_pushing_out' ||
          u.workPhase === 'exiting_door' ||
          u.workPhase === 'entering_door')
      ) {
        const ab = loop.economy.getBuilding(u.assignedBuilding);
        if (ab) {
          const bElev = hf.getTileElevation(ab.x, ab.y);
          if (u.workPhase === 'exiting_door' || u.workPhase === 'entering_door') {
            elev = bElev;
            pos = tileToIso(pose.renderX, pose.renderY, bElev);
          } else {
            const bNation = spriteNationKey(getBuildingVisualNation(ab, loop.seatNations));
            const rail = getBuildingAnimSpec(ab.kind, bNation).mineRail;
            if (rail) {
              const bPos = tileToIso(ab.x, ab.y, bElev);
              const cartT = this.buildingAnimRenderer.getRenderedMineCartT(ab.index) ?? ab.mineCartProgress ?? 0;
              const minerRailT =
                u.workPhase === 'mine_pushing_in'
                  ? cartT - 0.28
                  : Math.min(1.05, cartT + 0.24);
              pos = {
                x: bPos.x + rail.outerX + (rail.archX - rail.outerX) * minerRailT,
                y: bPos.y + rail.outerY + (rail.archY - rail.outerY) * minerRailT,
              };
              mineTunnelAlpha = minerRailT > 0.78 ? Math.max(0, 1 - (minerRailT - 0.78) / 0.26) : 1;
              mineOverrideZ =
                u.workPhase === 'mine_pushing_in'
                  ? isoDepth(ab.x, ab.y, 24.1 - cartT * 0.6)
                  : isoDepth(ab.x, ab.y, 23.4 - cartT * 0.6);
            }
          }
        }
      }
      const pCol = getPlayerColor(u.ownerId || 1, loop.seatColors).num;

      // Spawn subtle biome-tinted alternating ground footstep dust motes on stride crossings or jump-rope landings
      if (
        !paused &&
        !isDying &&
        ut &&
        !isWater(ut.terrain) &&
        this.footDust.length < 96 &&
        (pose.steppedNow || (pose.idleFx === 'dust' && Math.random() < 0.25))
      ) {
        const dustOffsetX = pose.steppedNow
          ? pose.stepSide === 'left'
            ? -2.2
            : 2.2
          : pose.facingFlip
            ? 2
            : -2;
        const dustColor =
          ut.terrain === Terrain.Mountain || ut.terrain === Terrain.Snow
            ? 0xd4dce4
            : ut.terrain === Terrain.Desert
              ? 0xe2cf9e
              : ut.terrain === Terrain.Swamp
                ? 0x8e8468
                : 0xc6bd9c;
        this.footDust.push({
          x: pos.x + dustOffsetX,
          y: pos.y + 1,
          age: 0,
          maxAge: 0.55,
          color: dustColor,
        });
      }

      // Crisp player-colored ground ring (subtle on civilians so meadow stays natural)
      if (!isDying) {
        if (overlay.selectedUnitIds.has(u.id)) {
          this.overlayGfx.ellipse(pos.x, pos.y + 1, 10, 5).stroke({ color: 0xffe066, width: 2.0 });
        } else if (u.kind === UnitKind.Scout) {
          this.overlayGfx.ellipse(pos.x, pos.y + 1, 9.5, 4.8).stroke({ color: pCol, width: 1.8, alpha: 0.85 });
        } else if (u.canFight() || (u.ownerId && u.ownerId !== localPlayerId)) {
          this.overlayGfx.ellipse(pos.x, pos.y + 1, 6.8, 3.4).stroke({ color: pCol, width: 1.1, alpha: 0.45 });
        } else {
          this.overlayGfx.ellipse(pos.x, pos.y + 1, 6.0, 3.0).stroke({ color: pCol, width: 0.9, alpha: 0.24 });
        }
      }

      const visualWalkActive =
        pose.isMoving &&
        pose.crouchFrame === null &&
        u.state !== UnitState.Fighting &&
        u.state !== UnitState.Working;
      const effectiveState = visualWalkActive ? UnitState.Moving : u.state;
      const idleUsesCarryPosture =
        !isDying &&
        !visualWalkActive &&
        activeCue === 'none' &&
        u.state === UnitState.Idle &&
        usesCarryPostureForIdleQuirk(u.kind, pose.idleVariant, Boolean(u.carrying));

      // Show carry-hands posture when holding a crate or cradling an open book while idle
      const visualCarrying =
        activeCue !== 'none'
          ? pose.wareVisibleDuringAction
          : Boolean(u.carrying) || idleUsesCarryPosture;
      const isRankedSoldier =
        u.kind === UnitKind.Swordsman ||
        u.kind === UnitKind.Bowman ||
        u.kind === UnitKind.SquadLeader;
      const unitRank = isRankedSoldier ? u.rank : 0;
      const unitNation = spriteNationKey(loop.seatNations[u.ownerId] ?? 'romans');
      const v4Role = resolveRankedUnitRole(
        resolveSettlerRole(u.kind, visualCarrying, effectiveTool),
        unitRank,
      );
      const isV4UnitRole = hasV4Unit(unitNation, v4Role);
      const v4Dir4 = resolveUnitV4Dir4(pose.backFacing);
      const deathFrameV4 = isDying && u.dyingTimer !== null ? resolveUnitDeathFrame(u.dyingTimer) : undefined;
      const effectiveWorkFrame = isV4UnitRole && !visualWalkActive && (u.state === UnitState.Working || u.state === UnitState.Fighting)
        ? resolveV4WorkFrame(pose.workFrame + pose.workFrameBlend)
        : pose.workFrame;
      const effectiveIdleFrame = isV4UnitRole && !visualWalkActive && u.state === UnitState.Idle
        ? resolveV4IdleFrame(this.wallElapsed, u.id)
        : pose.idleFrame;
      const hasV4DeathSprite =
        isDying &&
        deathFrameV4 !== undefined &&
        this.sprites.has(`${unitNation}_${v4Role}_death_${v4Dir4}_${deathFrameV4}`);

      const uTex = this.sprites.unitTexture(
        u.kind,
        effectiveState,
        visualCarrying,
        effectiveTool,
        pose.backFacing,
        pose.walkFrame,
        effectiveIdleFrame,
        effectiveWorkFrame,
        pose.crouchFrame,
        visualWalkActive ? pose.walkDir : null,
        unitNation,
        v4Dir4,
        isDying,
        deathFrameV4,
        unitRank,
      );
      const rankSpec = isRankedSoldier ? getSoldierRankSpec(u.rank) : null;
      const rankScale = rankSpec ? rankSpec.visualScale : 1;
      const unitScale = UNIT_WORLD_SCALE * rankScale;

      const uSp = this.worldPool.acquire(uTex);
      uSp.anchor.set(0.5, visualWalkActive ? 0.89 : 0.88);
      uSp.position.set(pos.x, pos.y + pose.bobY * unitScale);
      const spriteMirrorX = visualWalkActive ? pose.walkMirrorX : pose.facingFlip;
      uSp.scale.set((spriteMirrorX ? -1 : 1) * pose.scaleX * unitScale, pose.scaleY * unitScale);
      uSp.rotation = pose.rotationRad;
      uSp.skew.set(pose.skewX, 0);

      let fishingPose: FishingRigPose | null = null;
      let fishingWaterRelX = 0;
      let fishingWaterTileX = u.x;
      let fishingWaterTileY = u.y;
      if (!isDying && effectiveTool === 'rod' && !visualCarrying) {
        const isFishingNow =
          u.state === UnitState.Working && u.workTargetX !== null && u.workTargetY !== null;
        const fishingProgress = isFishingNow
          ? Math.max(0, Math.min(1, (FISHERMAN_WORK_TICKS - u.workTimer + tickAlpha) / FISHERMAN_WORK_TICKS))
          : 0;
        let waterRelY = 0;
        if (isFishingNow) {
          fishingWaterTileX = u.workTargetX!;
          fishingWaterTileY = u.workTargetY!;
          const waterElev = hf.getElevationAt(fishingWaterTileX, fishingWaterTileY);
          const wPos = tileToIso(fishingWaterTileX, fishingWaterTileY, waterElev);
          fishingWaterRelX = wPos.x - pos.x;
          waterRelY = wPos.y - pos.y;
        }
        fishingPose = computeFishingRigPose(
          isFishingNow,
          fishingProgress,
          fishingWaterRelX,
          waterRelY,
          spriteMirrorX,
          this.simElapsed,
          u.id,
        );
        uSp.rotation += fishingPose.bodyLeanRad;
      }

      // Progressive S2×S4 visual rank regalia (pips/crown/aura lifted clear of sculpted/painted helms & plumes)
      if (!isDying && rankSpec && u.rank >= 1) {
        const crestY = pos.y - 29 * rankScale + pose.bobY * unitScale;
        const pulse = 0.5 + 0.5 * Math.sin(this.wallElapsed * 4.5 + u.id);
        if (u.rank === 1) {
          this.fxGfx
            .moveTo(pos.x - 3.2, crestY + 1.5)
            .lineTo(pos.x, crestY - 1.2)
            .lineTo(pos.x + 3.2, crestY + 1.5)
            .stroke({ color: 0xcd8f4d, width: 1.7, alpha: 0.95 });
        } else if (u.rank === 2) {
          this.fxGfx.ellipse(pos.x, crestY + 1.2, 4.5, 2).fill({ color: 0x16202b, alpha: 0.55 });
          this.fxGfx.circle(pos.x - 2.3, crestY, 1.3).fill({ color: 0xe3ecf5 });
          this.fxGfx.circle(pos.x + 2.3, crestY, 1.3).fill({ color: 0xe3ecf5 });
        } else if (u.rank === 3) {
          this.overlayGfx
            .ellipse(pos.x, pos.y + 1, 9.5, 4.8)
            .fill({ color: 0xffcf48, alpha: 0.14 + pulse * 0.08 });
          this.fxGfx.ellipse(pos.x, crestY + 0.5, 6.2, 2.5).fill({ color: 0x22160a, alpha: 0.65 });
          this.fxGfx.circle(pos.x - 3.4, crestY + 0.4, 1.3).fill({ color: 0xffd54f });
          this.fxGfx.circle(pos.x, crestY - 0.8, 1.55).fill({ color: 0xffea8a });
          this.fxGfx.circle(pos.x + 3.4, crestY + 0.4, 1.3).fill({ color: 0xffd54f });
        } else if (u.rank >= 4) {
          this.overlayGfx
            .ellipse(pos.x, pos.y + 1, 11.5 + pulse * 1.4, 5.8 + pulse * 0.7)
            .stroke({ color: 0xffe072, width: 2.0, alpha: 0.55 + pulse * 0.35 });
          this.overlayGfx
            .ellipse(pos.x, pos.y + 1, 9.5, 4.8)
            .fill({ color: 0xffd24c, alpha: 0.22 + pulse * 0.1 });
          const cw = 5.4;
          this.fxGfx
            .moveTo(pos.x - cw, crestY + 2.2)
            .lineTo(pos.x - cw + 0.8, crestY - 2.2)
            .lineTo(pos.x - cw * 0.35, crestY + 0.2)
            .lineTo(pos.x, crestY - 3.4)
            .lineTo(pos.x + cw * 0.35, crestY + 0.2)
            .lineTo(pos.x + cw - 0.8, crestY - 2.2)
            .lineTo(pos.x + cw, crestY + 2.2)
            .closePath()
            .fill({ color: 0xffd740 })
            .stroke({ color: 0x7c4e00, width: 1.0 });
          this.fxGfx.circle(pos.x, crestY - 3.8, 1.1).fill({ color: 0xfff5c0 });
        }
      }
      if (isDying && u.dyingTimer !== null) {
        const dp = 1 - Math.max(0, Math.min(1, u.dyingTimer));
        uSp.alpha = hasV4DeathSprite ? Math.max(0, 1 - Math.max(0, dp - 0.45) / 0.55) : Math.max(0, 1 - dp);
        if (!hasV4DeathSprite) {
          uSp.rotation = (spriteMirrorX ? -1 : 1) * dp * 1.15;
          uSp.position.y += dp * 3.5;
        }
      } else if (mineTunnelAlpha < 1) {
        uSp.alpha = mineTunnelAlpha;
      }
      let unitZ = mineOverrideZ ?? isoDepth(pose.renderX, pose.renderY, 19);
      if (
        mineOverrideZ === null &&
        !isDying &&
        u.assignedBuilding !== null &&
        (u.workPhase === 'exiting_door' ||
          u.workPhase === 'entering_door' ||
          u.workPhase === 'walking_to_door')
      ) {
        const ab = loop.economy.getBuilding(u.assignedBuilding);
        if (ab && Math.hypot(pose.renderX - ab.x, pose.renderY - ab.y) <= 1.45) {
          unitZ = Math.max(unitZ, isoDepth(ab.x, ab.y, 24));
        }
      }
      uSp.zIndex = unitZ;

      const tTex = this.sprites.unitTunicTexture(
        u.kind,
        effectiveState,
        visualCarrying,
        effectiveTool,
        pose.backFacing,
        pose.walkFrame,
        effectiveIdleFrame,
        effectiveWorkFrame,
        pose.crouchFrame,
        visualWalkActive ? pose.walkDir : null,
        unitNation,
        v4Dir4,
        isDying,
        deathFrameV4,
        unitRank,
      );
      if (tTex !== Texture.EMPTY) {
        const tSp = this.worldPool.acquire(tTex);
        tSp.anchor.set(0.5, uSp.anchor.y);
        tSp.position.set(uSp.position.x, uSp.position.y);
        tSp.scale.set(uSp.scale.x, uSp.scale.y);
        tSp.rotation = uSp.rotation;
        tSp.skew.set(pose.skewX, 0);
        tSp.alpha = uSp.alpha;
        tSp.tint = pCol;
        tSp.zIndex = unitZ + 0.01;
      }

      // Smooth 60 FPS sub-frame crossfade overlay for legacy @2x units only.
      // V4 units already carry full 12-frame walks / 8-frame work cycles / 4-frame idles,
      // and stacking a white-base next frame above tSp caused ~10-15 Hz white strobe flicker.
      if (!isDying && !isV4UnitRole) {
        let nextWalk = pose.walkFrame;
        let nextIdle = effectiveIdleFrame;
        let nextWork = effectiveWorkFrame;
        let nextCrouch: number | null = pose.crouchFrame;
        let subBlend = 0;

        if (pose.crouchFrame !== null && pose.crouchFrameNext !== null) {
          nextCrouch = pose.crouchFrameNext;
          subBlend = pose.crouchFrameBlend;
        } else if (visualWalkActive) {
          nextWalk = pose.walkFrameNext;
          subBlend = pose.walkFrameBlend;
        } else if (u.state === UnitState.Working || u.state === UnitState.Fighting) {
          nextWork = pose.workFrameNext;
          subBlend = pose.workFrameBlend;
        } else {
          nextIdle = pose.idleFrameNext;
          subBlend = pose.idleFrameBlend;
        }

        const changedFrame =
          nextWalk !== pose.walkFrame ||
          nextIdle !== effectiveIdleFrame ||
          nextWork !== effectiveWorkFrame ||
          nextCrouch !== pose.crouchFrame;

        if (changedFrame && subBlend > 0.04) {
          const blendAlpha = uSp.alpha * subBlend * 0.65;
          const uNextTex = this.sprites.unitTexture(
            u.kind,
            effectiveState,
            visualCarrying,
            effectiveTool,
            pose.backFacing,
            nextWalk,
            nextIdle,
            nextWork,
            nextCrouch,
            visualWalkActive ? pose.walkDir : null,
            unitNation,
            v4Dir4,
            false,
            undefined,
            unitRank,
          );
          if (uNextTex !== uTex && uNextTex !== Texture.EMPTY) {
            const uNextSp = this.worldPool.acquire(uNextTex);
            uNextSp.anchor.set(0.5, uSp.anchor.y);
            uNextSp.position.set(uSp.position.x, uSp.position.y);
            uNextSp.scale.set(uSp.scale.x, uSp.scale.y);
            uNextSp.rotation = uSp.rotation;
            uNextSp.skew.set(pose.skewX, 0);
            uNextSp.alpha = blendAlpha;
            uNextSp.zIndex = unitZ + 0.005;

            const tNextTex = this.sprites.unitTunicTexture(
              u.kind,
              effectiveState,
              visualCarrying,
              effectiveTool,
              pose.backFacing,
              nextWalk,
              nextIdle,
              nextWork,
              nextCrouch,
              visualWalkActive ? pose.walkDir : null,
              unitNation,
              v4Dir4,
              false,
              undefined,
              unitRank,
            );
            if (tNextTex !== Texture.EMPTY) {
              const tNextSp = this.worldPool.acquire(tNextTex);
              tNextSp.anchor.set(0.5, uSp.anchor.y);
              tNextSp.position.set(uSp.position.x, uSp.position.y);
              tNextSp.scale.set(uSp.scale.x, uSp.scale.y);
              tNextSp.rotation = uSp.rotation;
              tNextSp.skew.set(pose.skewX, 0);
              tNextSp.alpha = blendAlpha;
              tNextSp.tint = pCol;
              tNextSp.zIndex = unitZ + 0.02;
            }
          }
        }
      }

      // Charming classic Settlers IV idle vignettes rendered as Y-sorted painterly sprites
      if (!isDying && pose.idleFx !== 'none') {
        this.renderSettlerIdleVignette(pos, pose, u.id, unitZ, unitScale, idleUsesCarryPosture);
      }

      // Fisherman bamboo rod, cast line, bobber, water splashes & wriggling caught fish
      if (!isDying && fishingPose) {
        this.renderFishingRig(
          pos,
          unitZ,
          pose.backFacing,
          fishingPose,
          fishingWaterRelX,
          fishingWaterTileX,
          fishingWaterTileY,
          this.wallElapsed,
          u.id,
        );
      }

      // Waterworks worker wooden water bucket dipping gently toward shore
      if (!isDying && effectiveTool === 'bucket' && !visualCarrying) {
        const isDrawing = u.state === UnitState.Working;
        const dip = isDrawing ? Math.max(0, Math.sin(this.simElapsed * 3.8 + u.id)) : 0;
        const dir = spriteMirrorX ? -1 : 1;
        const bSp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(ResourceType.Water)));
        bSp.anchor.set(0.5, 0.5);
        bSp.position.set(pos.x + dir * (4.8 + dip * 2.5), pos.y - 9.0 + dip * 4.2);
        bSp.scale.set(CARRIED_WARE_SCALE * 0.78);
        bSp.rotation = dir * dip * 0.25;
        bSp.zIndex = unitZ + (pose.backFacing ? -0.4 : 1.0);
        if (isDrawing && u.workTargetX !== null && u.workTargetY !== null) {
          const wElev = hf.getElevationAt(u.workTargetX, u.workTargetY);
          const wPos = tileToIso(u.workTargetX, u.workTargetY, wElev);
          const ripGfx = this.doorPool.acquire();
          ripGfx.zIndex = isoDepth(u.workTargetX, u.workTargetY, 6);
          const rp = (this.wallElapsed * 1.4 + u.id * 0.23) % 1;
          ripGfx.ellipse(wPos.x, wPos.y, 4 + rp * 8, 2 + rp * 4).stroke({
            color: 0xbfeaff,
            width: 1.0,
            alpha: 0.55 * (1 - rp),
          });
        }
      }

      // Action tool / weapon strike arcs + tactile impact sparks on apex frame
      if (!isDying && pose.isStrikeApex) {
        if (u.state === UnitState.Fighting) {
          const isArcher = u.kind === UnitKind.Bowman;
          const strikeColor =
            u.rank >= 4 ? 0xffe072 : isArcher ? 0xffe898 : 0xeef6ff;
          this.drawToolGlintArc(
            pos.x + (pose.facingFlip ? -6 : 6),
            pos.y - 10,
            pose.facingFlip,
            strikeColor,
            pose.workFrame,
          );
        } else if (
          u.state === UnitState.Working &&
          effectiveTool !== 'rod' &&
          effectiveTool !== 'bucket'
        ) {
          const arcColor =
            effectiveTool === 'axe'
              ? 0xf5e2b8
              : effectiveTool === 'pickaxe'
                ? 0xdce6f2
                : effectiveTool === 'saw'
                  ? 0xeaf3ff
                  : effectiveTool === 'scythe'
                    ? 0xfff0a0
                    : 0xf4c44e;
          this.drawToolGlintArc(
            pos.x + (pose.facingFlip ? -5.5 : 5.5),
            pos.y - 8.5,
            pose.facingFlip,
            arcColor,
            pose.workFrame,
          );
          const sparkColor =
            effectiveTool === 'axe' || effectiveTool === 'saw'
              ? 0xdca862
              : effectiveTool === 'pickaxe'
                ? 0xd8dce4
                : effectiveTool === 'scythe'
                  ? 0xf4d862
                  : 0xf7d26c;
          this.drawWorkshopFleck(pos.x + (pose.facingFlip ? -6 : 6), pos.y - 6.5, sparkColor, u.id);
        }
      }

      // Visible carried ware held in front of carrier, smoothly lifted/lowered onto the exact ground slot
      const depositAlreadyReleased =
        u.workPhase === 'depositing' &&
        !u.carrying &&
        (!u.pendingWorkshopOutputs || u.pendingWorkshopOutputs.length === 0);
      const visibleWareRes =
        activeCue !== 'none'
          ? pose.wareVisibleDuringAction && !depositAlreadyReleased
            ? (u.actionCueResource ?? u.carrying?.resource ?? null)
            : null
          : (u.carrying?.resource ?? null);
      if (!isDying && visibleWareRes !== null) {
        const wareSp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(visibleWareRes)));
        wareSp.anchor.set(0.5, 0.5);
        const roleSpec = getSettlerRoleSpec(pose.role);
        const useWalkCarryAnchor = u.state === UnitState.Moving && activeCue === 'none';
        const carryAnchor = CARRY_HAND_OFFSETS_8[pose.walkDir];
        const handX = useWalkCarryAnchor
          ? pos.x + (pose.walkMirrorX ? -carryAnchor.x : carryAnchor.x)
          : pos.x + (pose.facingFlip ? -roleSpec.handOffsetPx.x : roleSpec.handOffsetPx.x);
        const handY = useWalkCarryAnchor
          ? pos.y + carryAnchor.y
          : pos.y + roleSpec.handOffsetPx.y;
        const wareInFront = useWalkCarryAnchor ? carryAnchor.inFront : !pose.backFacing;
        let wareX = handX + pose.wareOffsetX * UNIT_WORLD_SCALE;
        let wareY = handY + pose.wareOffsetY * UNIT_WORLD_SCALE;
        let wareScale = CARRIED_WARE_SCALE;

        if (
          (activeCue === 'put_down' || activeCue === 'pick_up') &&
          u.actionCueX !== null &&
          u.actionCueY !== null &&
          Math.hypot(u.actionCueX - u.x, u.actionCueY - u.y) <= 1.35
        ) {
          const gx = Math.round(u.actionCueX);
          const gy = Math.round(u.actionCueY);
          const targetElev = hf.getElevationAt(u.actionCueX, u.actionCueY);
          const targetPos = tileToIso(u.actionCueX, u.actionCueY, targetElev);
          const isFractionalCue =
            Math.abs(u.actionCueX - gx) > 0.01 || Math.abs(u.actionCueY - gy) > 0.01;
          const isFlagCue = buildingFlagTiles.has(`${gx},${gy}`);
          const slot = isFractionalCue
            ? { ox: 0, oy: 0 }
            : isFlagCue
              ? getFlagOutputWareSlotOffset(Math.min(7, pileCounts.get(`${gx},${gy}`) ?? 0))
              : getGroundWareSlotOffset(Math.min(5, pileCounts.get(`${gx},${gy}`) ?? 0));
          const destX = targetPos.x + slot.ox;
          const destY = targetPos.y + slot.oy + GROUND_WARE_VISUAL_CENTER_DY;
          if (activeCue === 'put_down') {
            const dropT = Math.max(0, Math.min(1, cueProgress / 0.5));
            const eased = dropT * dropT * (3 - 2 * dropT);
            wareX = handX + (destX - handX) * eased;
            wareY = handY + (destY - handY) * eased;
            wareScale = CARRIED_WARE_SCALE + (GROUND_WARE_SCALE - CARRIED_WARE_SCALE) * eased;
          } else {
            const liftT = Math.max(0, Math.min(1, (cueProgress - 0.42) / 0.48));
            const eased = liftT * liftT * (3 - 2 * liftT);
            wareX = destX + (handX - destX) * eased;
            wareY = destY + (handY - destY) * eased;
            wareScale = GROUND_WARE_SCALE + (CARRIED_WARE_SCALE - GROUND_WARE_SCALE) * eased;
          }
        }

        wareSp.scale.set(wareScale);
        wareSp.position.set(wareX, wareY);
        wareSp.zIndex = unitZ + (wareInFront ? 1 : -1);
      }

      // Player-colored HP bar above injured or selected fighting units
      if (!isDying && u.canFight() && (u.hp < u.getMaxHp() || overlay.selectedUnitIds.has(u.id))) {
        const barW = 16;
        const hpRatio = Math.max(0, u.hp / Math.max(1, u.getMaxHp()));
        this.fxGfx.rect(pos.x - barW / 2, pos.y - 27, barW, 2.6).fill({ color: 0x11161c, alpha: 0.85 });
        this.fxGfx.rect(pos.x - barW / 2, pos.y - 27, barW * hpRatio, 2.6).fill({ color: pCol });
      }
    }
    if (this.unitMotionTracks.size > loop.unitManager.units.length + 32) {
      for (const id of this.unitMotionTracks.keys()) {
        if (!seenUnits.has(id)) this.unitMotionTracks.delete(id);
      }
    }

    // ── 7b. Cached Organic Slender Footpaths & Packed Cobble Lanes ──
    this.syncOrganicFootpaths(loop, hf);

    // ── 8. Subtle Drifting Sunlit Cloud Shadows ──────────────────────
    this.renderDriftingClouds(camera);

    // ── 9. Settlers IV Build-Help Spots & Placement / Road Previews ──
    this.renderBuildAndRoadHelpers(loop, hf, bounds, overlay);

    // ── 10. Combat Arrows, Order Chevrons & Ally Map Pings ───────────
    this.renderEffects(loop, hf, overlay);

    this.terrainPool.endFrame();
    this.blendPool.endFrame();
    this.buildingGroundPool.endFrame();
    this.roadPool.endFrame();
    this.helpPool.endFrame();
    this.worldPool.endFrame();
    this.doorPool.endFrame();
    this.labelPool.endFrame();
    this.roundedTiles.endFrame();

    // ── 11. Smooth GPU-Filtered Rounded Fog-of-War & Soft Visibility Rim ──
    this.fogOverlay?.update(
      loop,
      hf,
      camera,
      this.app.screen.width,
      this.app.screen.height,
      this.unitMotionTracks,
    );
  }

  private syncOrganicFootpaths(loop: GameLoop, hf: IsoTerrainHeightfield): void {
    if (loop.roadNetwork.consumeDirty()) {
      this.roadPendingDirty = true;
    }
    let aliveCount = 0;
    for (const b of loop.economy.buildings) {
      if (b.hp > 0) aliveCount++;
    }
    const blockerSig = loop.economy.buildings.length * 1024 + aliveCount;
    const forceRebuild =
      this.lastRoadMapRef !== loop.map ||
      this.lastRoadHfRef !== hf ||
      this.lastRoadBlockerCount !== blockerSig;

    if (!forceRebuild && (!this.roadPendingDirty || this.wallElapsed - this.lastRoadRebuildTime < 0.20)) {
      return;
    }

    this.roadPendingDirty = false;
    this.lastRoadRebuildTime = this.wallElapsed;
    this.lastRoadMapRef = loop.map;
    this.lastRoadHfRef = hf;
    this.lastRoadBlockerCount = blockerSig;

    const g = this.roadGfx;
    g.clear();

    const geom = buildFootpathGeometry(loop.roadNetwork, loop.map);
    if (
      geom.chains.length === 0 &&
      geom.junctions.length === 0 &&
      geom.isolated.length === 0 &&
      geom.details.length === 0
    ) {
      return;
    }

    const proj = (wx: number, wy: number) => tileToIso(wx, wy, hf.getElevationAt(wx, wy));

    const wearT = (w: number): number =>
      Math.max(0, Math.min(1, (w - FOOTPATH_VISIBLE_WEAR) / (PACKED_ROAD_WEAR_THRESHOLD - FOOTPATH_VISIBLE_WEAR)));

    const drawRibbonPass = (
      layer: 'verge' | 'dirt' | 'core',
      colorFn: (w: number) => number,
      alphaFn: (w: number, taper: number) => number,
    ): void => {
      const halfL = (s: FootpathSample): number =>
        layer === 'verge' ? s.vergeHalfL : layer === 'dirt' ? s.dirtHalfL : s.coreHalfL;
      const halfR = (s: FootpathSample): number =>
        layer === 'verge' ? s.vergeHalfR : layer === 'dirt' ? s.dirtHalfR : s.coreHalfR;

      for (const chain of geom.chains) {
        const pts = chain.samples;
        const m = pts.length;
        if (m < 2) continue;
        const segCount = chain.closed ? m : m - 1;
        for (let i = 0; i < segCount; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % m];
          const w = (a.wear + b.wear) * 0.5;
          const taper = (a.taper + b.taper) * 0.5;
          const alpha = alphaFn(w, taper);
          if (alpha <= 0.01) continue;

          const la = proj(a.wx + a.nx * halfL(a), a.wy + a.ny * halfL(a));
          const ra = proj(a.wx - a.nx * halfR(a), a.wy - a.ny * halfR(a));
          const lb = proj(b.wx + b.nx * halfL(b), b.wy + b.ny * halfL(b));
          const rb = proj(b.wx - b.nx * halfR(b), b.wy - b.ny * halfR(b));

          g.poly([la.x, la.y, lb.x, lb.y, rb.x, rb.y, ra.x, ra.y]);
          g.fill({ color: colorFn(w), alpha });
        }
      }
    };

    const drawOrganicHub = (
      wx: number,
      wy: number,
      radius: number,
      seed: number,
      color: number,
      alpha: number,
      sides = 10,
    ): void => {
      if (alpha <= 0.01 || radius <= 0.005) return;
      const poly: number[] = [];
      for (let i = 0; i < sides; i++) {
        const ang = (i / sides) * Math.PI * 2;
        const r = radius * (0.90 + 0.14 * Math.sin(ang * 3 + seed));
        const p = proj(wx + Math.cos(ang) * r, wy + Math.sin(ang) * r);
        poly.push(p.x, p.y);
      }
      g.poly(poly);
      g.fill({ color, alpha });
    };

    // Pass 1 — Soft Grass-to-Dirt Verge
    drawRibbonPass(
      'verge',
      () => 0x7a6c3c,
      (w, taper) => (0.16 + wearT(w) * 0.14) * Math.min(1, 0.35 + taper * 0.65),
    );
    for (const j of geom.junctions) {
      drawOrganicHub(j.wx, j.wy, j.vergeRadius, j.tx * 3.1 + j.ty * 5.7, 0x7a6c3c, 0.18 + wearT(j.wear) * 0.14);
    }
    for (const iso of geom.isolated) {
      drawOrganicHub(iso.wx, iso.wy, iso.radius * 1.45, iso.angle, 0x7a6c3c, 0.14 + wearT(iso.wear) * 0.12, 8);
    }

    // Pass 2 — Slender Main Beaten-Earth Track
    drawRibbonPass(
      'dirt',
      (w) => (w >= PACKED_ROAD_WEAR_THRESHOLD ? 0x9b8053 : w >= 0.45 ? 0x94794d : 0x856d41),
      (w, taper) => (0.36 + wearT(w) * 0.46) * Math.min(1, 0.25 + taper * 0.75),
    );
    for (const j of geom.junctions) {
      const col = j.wear >= PACKED_ROAD_WEAR_THRESHOLD ? 0x9b8053 : j.wear >= 0.45 ? 0x94794d : 0x856d41;
      drawOrganicHub(j.wx, j.wy, j.dirtRadius, j.tx * 2.3 + j.ty * 4.1, col, 0.38 + wearT(j.wear) * 0.44);
    }
    for (const iso of geom.isolated) {
      drawOrganicHub(iso.wx, iso.wy, iso.radius, iso.angle, 0x8c7146, 0.30 + wearT(iso.wear) * 0.36, 8);
    }

    // Pass 3 — Sunlit Dusty Center Track
    drawRibbonPass(
      'core',
      () => 0xae9163,
      (w, taper) => (0.20 + wearT(w) * 0.32) * Math.min(1, 0.2 + taper * 0.8),
    );
    for (const j of geom.junctions) {
      drawOrganicHub(j.wx, j.wy, j.coreRadius, j.tx * 4.7 + j.ty * 1.9, 0xae9163, 0.22 + wearT(j.wear) * 0.30, 8);
    }

    // Pass 4 — Sparse Surface Pebbles & Packed-Road Flagstones
    for (const d of geom.details) {
      const p = proj(d.wx, d.wy);
      const rxPx = d.rx * ISO_HALF_W * 1.4;
      const ryPx = d.ry * ISO_HALF_H * 1.4;
      if (d.isCobble) {
        g.ellipse(p.x, p.y + 0.5, rxPx + 0.65, ryPx + 0.45);
        g.fill({ color: d.rimColor, alpha: d.alpha * 0.62 });
      }
      g.ellipse(p.x, p.y, rxPx, ryPx);
      g.fill({ color: d.color, alpha: d.alpha });
    }
  }

  private renderPortalGate(
    gate: NonNullable<GameLoop['portalGate']>,
    pos: { x: number; y: number },
    localPlayerId: number,
    visible: boolean,
  ): void {
    const anim = computePortalGateAnimation(
      this.wallElapsed,
      gate.ownerId,
      gate.captured,
      localPlayerId,
      visible,
    );
    const { vortexOffset, runeOffset, brazierOffsets, pedimentOffset } = PORTAL_GATE_LAYOUT;

    // 1. Hand-painted Settlers-II-style stone portal gate monument
    const gateSp = this.worldPool.acquire(this.sprites.get(PORTAL_GATE_SPRITE));
    gateSp.anchor.set(0.5, PORTAL_ANCHOR_Y);
    gateSp.position.set(pos.x, pos.y);
    gateSp.zIndex = isoDepth(gate.x, gate.y, 21);

    // 2. Layered swirling portal vortex with smooth sub-frame crossfade
    const vOuter = this.worldPool.acquire(this.sprites.get(anim.vortexKey));
    vOuter.anchor.set(0.5, 0.5);
    vOuter.position.set(pos.x + vortexOffset.x, pos.y + vortexOffset.y);
    vOuter.tint = anim.outerColor;
    vOuter.alpha = anim.vortexAlpha;
    vOuter.zIndex = isoDepth(gate.x, gate.y, 21.2);
    if (anim.vortexBlend > 0.04 && anim.vortexNextKey !== anim.vortexKey) {
      const vOuterN = this.worldPool.acquire(this.sprites.get(anim.vortexNextKey));
      vOuterN.anchor.set(0.5, 0.5);
      vOuterN.position.set(vOuter.position.x, vOuter.position.y);
      vOuterN.tint = anim.outerColor;
      vOuterN.alpha = anim.vortexAlpha * anim.vortexBlend;
      vOuterN.zIndex = isoDepth(gate.x, gate.y, 21.25);
    }

    const vInner = this.worldPool.acquire(this.sprites.get(anim.vortexInnerKey));
    vInner.anchor.set(0.5, 0.5);
    vInner.position.set(pos.x + vortexOffset.x, pos.y + vortexOffset.y);
    vInner.scale.set(0.72 * anim.vortexPulseScale);
    vInner.tint = anim.coreColor;
    vInner.alpha = anim.vortexInnerAlpha;
    vInner.zIndex = isoDepth(gate.x, gate.y, 21.35);
    if (anim.vortexBlend > 0.04 && anim.vortexInnerNextKey !== anim.vortexInnerKey) {
      const vInnerN = this.worldPool.acquire(this.sprites.get(anim.vortexInnerNextKey));
      vInnerN.anchor.set(0.5, 0.5);
      vInnerN.position.set(vInner.position.x, vInner.position.y);
      vInnerN.scale.set(0.72 * anim.vortexPulseScale);
      vInnerN.tint = anim.coreColor;
      vInnerN.alpha = anim.vortexInnerAlpha * anim.vortexBlend;
      vInnerN.zIndex = isoDepth(gate.x, gate.y, 21.4);
    }

    // 3. Pulsing arcane arch bounce light with smooth sub-frame crossfade
    const runeSp = this.worldPool.acquire(this.sprites.get(anim.runeKey));
    runeSp.anchor.set(0.5, 0.5);
    runeSp.position.set(pos.x + runeOffset.x, pos.y + runeOffset.y);
    runeSp.tint = anim.outerColor;
    runeSp.alpha = anim.runeAlpha;
    runeSp.zIndex = isoDepth(gate.x, gate.y, 21.5);
    if (anim.runeBlend > 0.04 && anim.runeNextKey !== anim.runeKey) {
      const runeN = this.worldPool.acquire(this.sprites.get(anim.runeNextKey));
      runeN.anchor.set(0.5, 0.5);
      runeN.position.set(runeSp.position.x, runeSp.position.y);
      runeN.tint = anim.outerColor;
      runeN.alpha = anim.runeAlpha * anim.runeBlend;
      runeN.zIndex = isoDepth(gate.x, gate.y, 21.55);
    }

    // 4. Staggered crossfaded flames & smooth firelight pools in both flanking bronze braziers
    const flameKeys = [anim.flameKeyLeft, anim.flameKeyRight] as const;
    const flameNextKeys = [anim.flameNextKeyLeft, anim.flameNextKeyRight] as const;
    for (let i = 0; i < 2; i++) {
      const bOff = brazierOffsets[i];
      const bx = pos.x + bOff.x;
      const by = pos.y + bOff.y;
      this.drawFlickerGlow(gate.x, gate.y, bx, by - 5, 0.52, anim.brazierGlowAlpha, i * 3.1, 0xffa43c, 21.65);

      const fSp = this.worldPool.acquire(this.sprites.get(flameKeys[i]));
      fSp.anchor.set(0.5, 0.85);
      fSp.position.set(bx, by);
      fSp.scale.set(anim.flameScale);
      fSp.alpha = anim.dimAlpha;
      fSp.zIndex = isoDepth(gate.x, gate.y, 21.7);
      if (anim.flameBlend > 0.04 && flameNextKeys[i] !== flameKeys[i]) {
        const fNext = this.worldPool.acquire(this.sprites.get(flameNextKeys[i]));
        fNext.anchor.set(0.5, 0.85);
        fNext.position.set(bx, by);
        fNext.scale.set(anim.flameScale);
        fNext.alpha = anim.dimAlpha * anim.flameBlend;
        fNext.zIndex = isoDepth(gate.x, gate.y, 21.75);
      }
    }

    // 5. Soft smooth atmospheric portal aura
    this.drawFlickerGlow(
      gate.x,
      gate.y,
      pos.x + vortexOffset.x,
      pos.y + vortexOffset.y,
      1.22,
      anim.haloAlpha,
      7.4,
      anim.outerColor,
      21.9,
    );

    // 6. Subtle vertical golden shimmer pillar above the crest when captured
    if (anim.beamAlpha > 0) {
      const bx = pos.x + pedimentOffset.x;
      const by = pos.y + pedimentOffset.y;
      for (let i = 0; i < 4; i++) {
        const segAlpha = anim.beamAlpha * (1 - i * 0.23);
        const segW = 10 + i * 2.5;
        this.fxGfx
          .rect(bx - segW * 0.5, by - (i + 1) * 18, segW, 18)
          .fill({ color: anim.coreColor, alpha: segAlpha });
      }
    }

    // 7. Rising mystic energy motes floating upward from the threshold
    for (const mote of anim.motes) {
      this.fxGfx
        .circle(pos.x + mote.dx, pos.y + mote.dy, mote.radius)
        .fill({ color: anim.coreColor, alpha: mote.alpha });
    }
  }

  private drawWorkshopFleck(x: number, y: number, color: number, seed: number): void {
    const count = 5;
    for (let i = 0; i < count; i++) {
      const phase = (this.wallElapsed * 2.9 + seed * 0.43 + i / count) % 1;
      const ang = seed * 1.3 + i * ((Math.PI * 2) / count) + Math.sin(seed + i) * 0.35;
      const dist = phase * 13.5;
      const px = x + Math.cos(ang) * dist;
      const py = y - Math.sin(phase * Math.PI) * 10.5 + phase * phase * 4.5 + Math.sin(ang) * dist * 0.25;
      this.fxGfx.circle(px, py, Math.max(0.7, 2.0 - phase * 0.9)).fill({
        color,
        alpha: Math.max(0, (1 - phase) * 0.92),
      });
    }
  }

  private renderDriftingClouds(camera: IsoCamera): void {
    const driftX = (this.wallElapsed * 14) % 900;
    const driftY = (this.wallElapsed * 5) % 600;
    const baseX = Math.floor(camera.x / 450) * 450;
    const baseY = Math.floor(camera.y / 300) * 300;
    for (let i = -1; i <= 2; i++) {
      const cx = baseX + i * 380 + driftX - 450;
      const cy = baseY + ((i * 190) % 400) + driftY - 250;
      this.cloudGfx.ellipse(cx, cy, 130, 58).fill({ color: 0x0b1a24, alpha: 0.055 });
      this.cloudGfx.ellipse(cx + 55, cy + 12, 85, 40).fill({ color: 0x0b1a24, alpha: 0.045 });
    }
  }

  private renderBuildAndRoadHelpers(
    loop: GameLoop,
    hf: IsoTerrainHeightfield,
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    overlay: RenderOverlayState,
  ): void {
    const map = loop.map;
    const localPlayerId = loop.localPlayerId;

    if (overlay.placingBuilding !== null) {
      const placingKind = overlay.placingBuilding;
      const isMine = isMineBuilding(placingKind);
      const helpKind = getBuildingHelpSpriteKind(placingKind);
      // Quantize viewport bounds outward to world-fixed 4-tile chunks so the uniform 1×1
      // isometric build grid stays pinned to exact tile coordinates while scrolling.
      const cMinX = Math.max(0, Math.floor((bounds.minX - 2) / 4) * 4);
      const cMaxX = Math.min(map.width - 1, Math.ceil((bounds.maxX + 2) / 4) * 4);
      const cMinY = Math.max(0, Math.floor((bounds.minY - 2) / 4) * 4);
      const cMaxY = Math.min(map.height - 1, Math.ceil((bounds.maxY + 2) / 4) * 4);
      let activeBuildingHash = 0;
      for (const b of loop.economy.buildings) {
        if (b.hp > 0) {
          activeBuildingHash = (activeBuildingHash * 31 + b.index * 7 + b.x * 13 + b.y * 17) | 0;
        }
      }
      const cacheKey = `${placingKind}:${localPlayerId}:${loop.economy.buildings.length}:${activeBuildingHash}:${cMinX},${cMaxX},${cMinY},${cMaxY}:${Math.floor(loop.state.ticks / 4)}`;
      if (cacheKey !== this.cachedBuildKey) {
        this.cachedBuildKey = cacheKey;
        const spots = scanBuildSpotsInBounds(
          map,
          loop.economy.buildings,
          placingKind,
          cMinX,
          cMaxX,
          cMinY,
          cMaxY,
          localPlayerId,
          1,
          loop.economy.blockedLandmark,
        );
        this.cachedBuildSpots = spots.map((s) => ({
          x: s.x,
          y: s.y,
          kind: s.cap === 'mine' ? 'mine' : helpKind,
        }));
      }

      const pulse = 0.88 + Math.sin(this.elapsed * 4.5) * 0.08;
      const cellFill = isMine ? 0x62b4ff : 0x5be88a;
      const cellStroke = isMine ? 0x8ccaff : 0x88f5ad;
      for (const s of this.cachedBuildSpots) {
        if (s.x < bounds.minX - 1 || s.x > bounds.maxX + 1 || s.y < bounds.minY - 1 || s.y > bounds.maxY + 1) continue;
        const elev = hf.getTileElevation(s.x, s.y);
        const pos = tileToIso(s.x, s.y, elev);
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, cellFill, 0.08, cellStroke, 1.0, 0.28);
        const hSp = this.helpPool.acquire(this.sprites.get(`help_${s.kind}`));
        hSp.anchor.set(0.5, 0.5);
        hSp.position.set(pos.x, pos.y);
        hSp.scale.set(0.48 * pulse);
        hSp.alpha = 0.88;
      }
    }

    if (overlay.previewTile && (overlay.placingBuilding !== null || overlay.placingDecoration !== null)) {
      const { x, y } = overlay.previewTile;
      const tile = map.get(x, y);
      if (tile) {
        const pos = tileToIso(x, y, hf.getTileElevation(x, y));
        const valid =
          overlay.placingBuilding !== null
            ? isBuildingCompatibleWithTile(
                overlay.placingBuilding,
                map,
                loop.economy.buildings,
                x,
                y,
                localPlayerId,
                loop.economy.blockedLandmark,
              )
            : Boolean(
                tile.territory === localPlayerId &&
                  map.isBuildable(x, y) &&
                  map.isPassable(x, y) &&
                  hasDecorationBuildingClearance(x, y, loop.economy.buildings, loop.economy.blockedLandmark),
              );
        this.drawIsoDiamond(this.overlayGfx, pos.x, pos.y, valid ? 0x4be37b : 0xff5a5a, 0.42, valid ? 0x7effa8 : 0xff8080, 2.5);

        if (overlay.placingBuilding !== null) {
          const nat = spriteNationKey(loop.seatNations[localPlayerId] ?? 'romans');
          const gSp = this.worldPool.acquire(this.sprites.buildingTexture(overlay.placingBuilding, nat, 1.0));
          gSp.anchor.set(0.5, 0.78);
          gSp.position.set(pos.x, pos.y);
          gSp.alpha = 0.74;
          gSp.tint = valid ? 0xd8ffe4 : 0xff9a9a;
          gSp.zIndex = isoDepth(x, y, 40);
        }
      }
    }
  }

  private unexploredBand(map: GameLoop['map'], tx: number, ty: number): 0 | 1 | 2 {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx !== 0 || dy !== 0) && map.isExplored(tx + dx, ty + dy)) return 1;
      }
    }
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === 2 && map.isExplored(tx + dx, ty + dy)) return 2;
      }
    }
    return 0;
  }

  private drawFlickerGlow(
    bx: number,
    by: number,
    gx: number,
    gy: number,
    baseScale: number,
    baseAlpha: number,
    seed: number,
    tint = 0xffffff,
    zBias = 23,
  ): void {
    const t = this.wallElapsed;
    const flick = Math.sin(t * 7.8 + seed) * 0.6 + Math.cos(t * 13.4 + seed * 1.7) * 0.4;
    const glSp = this.worldPool.acquire(this.sprites.get('anim_glow_0'));
    glSp.anchor.set(0.5, 0.5);
    glSp.position.set(gx, gy);
    glSp.scale.set(baseScale * (1 + flick * 0.09));
    glSp.tint = tint;
    glSp.alpha = Math.max(0.05, Math.min(1, baseAlpha + flick * 0.10));
    glSp.zIndex = isoDepth(bx, by, zBias);
  }

  /**
   * Render charming classic Settlers IV idle vignette props as Y-sorted painterly
   * `@2x` sprites inside `worldLayer` so books, braided jump ropes, bubblegum, notes,
   * pebbles, and sweat match the character art style and occlude accurately behind
   * buildings, trees, and the settler's own body.
   */
  private renderSettlerIdleVignette(
    pos: { x: number; y: number },
    pose: UnitVisualPose,
    unitId: number,
    unitZ: number,
    unitScale: number,
    usesCarryPosture: boolean,
  ): void {
    const dir = pose.facingFlip ? -1 : 1;
    const p = pose.idleProgress;
    const spec = getSettlerRoleSpec(pose.role);
    const scaleRatio = unitScale / UNIT_WORLD_SCALE;
    const bodyY = pos.y + pose.bobY * unitScale;
    const mouthX = pos.x + dir * spec.mouthOffsetPx.x * scaleRatio;
    const mouthY = bodyY + spec.mouthOffsetPx.y * scaleRatio;

    switch (pose.idleFx) {
      case 'bubblegum': {
        if (pose.backFacing) return;
        if (p >= 0.24 && p < 0.78) {
          const bTex = this.sprites.get('idle_bubble_0');
          if (bTex === Texture.EMPTY) return;
          const inflate = Math.min(1, (p - 0.24) / 0.50);
          const wobble = Math.sin(p * Math.PI * 12) * 0.18;
          const r = 0.8 + inflate * 2.9 + wobble;
          const sp = this.worldPool.acquire(bTex);
          sp.anchor.set(0.5, 0.5);
          sp.position.set(mouthX + dir * (r * 0.85), mouthY + 0.4 * scaleRatio);
          const s = ((r * 2.0) / 12.0) * scaleRatio;
          sp.scale.set(s, s);
          sp.alpha = 0.94;
          sp.zIndex = unitZ + 0.06;
        } else if (p >= 0.78 && p < 0.92) {
          const pTex = this.sprites.get('idle_bubble_1');
          if (pTex === Texture.EMPTY) return;
          const popT = (p - 0.78) / 0.14;
          const sp = this.worldPool.acquire(pTex);
          sp.anchor.set(0.5, 0.5);
          sp.position.set(mouthX + dir * 2.6 * scaleRatio, mouthY + 0.4 * scaleRatio);
          const s = (0.55 + popT * 0.40) * scaleRatio;
          sp.scale.set(s, s);
          sp.rotation = dir * popT * 0.25;
          sp.alpha = (1 - popT) * 0.95;
          sp.zIndex = unitZ + 0.06;
        }
        break;
      }
      case 'book': {
        const vis = computeIdleBookVisual(pose, usesCarryPosture);
        if (!vis.visible) return;
        const bTex = this.sprites.get(vis.spriteKey);
        if (bTex === Texture.EMPTY) return;
        const sp = this.worldPool.acquire(bTex);
        sp.anchor.set(0.5, 0.5);
        sp.position.set(pos.x + vis.offsetX * scaleRatio, bodyY + vis.offsetY * scaleRatio);
        sp.scale.set(dir * IDLE_BOOK_SCALE * scaleRatio, IDLE_BOOK_SCALE * scaleRatio);
        sp.rotation = vis.rotationRad;
        sp.alpha = vis.alpha;
        sp.zIndex = unitZ + (vis.inFront ? 0.06 : -0.05);
        break;
      }
      case 'jumprope': {
        const vis = computeIdleJumpRopeVisual(pose);
        if (!vis.visible) return;
        const rTex = this.sprites.get(vis.ropeKey);
        if (rTex !== Texture.EMPTY) {
          const rSp = this.worldPool.acquire(rTex);
          rSp.anchor.set(0.5, IDLE_ROPE_ANCHOR_Y);
          // Ground-anchored so the rope sweeps under the airborne boots while hand ends track the hop
          rSp.position.set(pos.x, pos.y);
          rSp.scale.set(dir * unitScale, unitScale);
          rSp.alpha = vis.alpha;
          rSp.zIndex = unitZ + (vis.inFront ? 0.06 : -0.04);
        }
        const hTex = this.sprites.get('idle_rope_handles');
        if (hTex !== Texture.EMPTY) {
          const hSp = this.worldPool.acquire(hTex);
          hSp.anchor.set(0.5, 0.5);
          hSp.position.set(
            pos.x + vis.wristOffsetX * dir * scaleRatio,
            bodyY - 7.14 * scaleRatio + vis.wristOffsetY * scaleRatio,
          );
          hSp.scale.set(dir * unitScale, unitScale);
          hSp.alpha = vis.handlesAlpha;
          hSp.zIndex = unitZ + (pose.backFacing ? -0.05 : 0.05);
        }
        break;
      }
      case 'whistle': {
        // Two warm hand-painted golden-parchment musical notes floating upward from the mouth
        for (let n = 0; n < 2; n++) {
          const np = (p * 1.45 + n * 0.48) % 1;
          if (p < 0.08 + n * 0.14 || p > 0.94) continue;
          const nTex = this.sprites.get(n === 0 ? 'idle_note_0' : 'idle_note_1');
          if (nTex === Texture.EMPTY) continue;
          const sp = this.worldPool.acquire(nTex);
          sp.anchor.set(0.5, 0.5);
          sp.position.set(
            mouthX + dir * (2.5 + np * 5.2) * scaleRatio + Math.sin(np * Math.PI * 2 + unitId + n) * 1.8,
            mouthY - (2.0 + np * 13.5) * scaleRatio,
          );
          const s = (n === 0 ? 0.48 : 0.44) * scaleRatio;
          sp.scale.set(s, s);
          sp.rotation = Math.sin(np * Math.PI * 2 + unitId + n) * 0.14;
          sp.alpha = Math.sin(np * Math.PI) * 0.94;
          sp.zIndex = unitZ + 0.06;
        }
        break;
      }
      case 'pebble': {
        // Casual boot-kick sending a painted meadow pebble bouncing across the ground
        if (p >= 0.36 && p <= 0.84) {
          const pebTex = this.sprites.get('idle_pebble');
          if (pebTex === Texture.EMPTY) return;
          const kp = (p - 0.36) / 0.48;
          const bounce =
            kp < 0.62
              ? Math.sin((kp / 0.62) * Math.PI) * 3.8
              : Math.sin(((kp - 0.62) / 0.38) * Math.PI) * 1.4;
          const sp = this.worldPool.acquire(pebTex);
          sp.anchor.set(0.5, 0.5);
          sp.position.set(
            pos.x + dir * (2.5 + kp * 13.5) * scaleRatio,
            pos.y + (1.2 - bounce) * scaleRatio,
          );
          const s = 0.46 * scaleRatio;
          sp.scale.set(s, s);
          sp.rotation = kp * Math.PI * 2 * dir;
          sp.alpha = Math.min(1, (1 - kp) * 2.2) * 0.92;
          sp.zIndex = unitZ + 0.04;
        }
        break;
      }
      case 'sweat': {
        // Painterly sky-ivory sweat droplet arcing off the forehead
        const sTex = this.sprites.get('idle_sweat');
        if (sTex === Texture.EMPTY) return;
        const st = Math.max(0, Math.min(1, (p - 0.32) / 0.46));
        const sp = this.worldPool.acquire(sTex);
        sp.anchor.set(0.5, 0.5);
        sp.position.set(
          mouthX + dir * (2.2 + st * 4.5) * scaleRatio,
          mouthY + (-3.5 + st * st * 6.5 - st * 1.5) * scaleRatio,
        );
        const s = 0.44 * scaleRatio;
        sp.scale.set(dir * s, s);
        sp.rotation = dir * (0.28 + st * 0.35);
        sp.alpha = (1 - st) * 0.92;
        sp.zIndex = unitZ + 0.06;
        break;
      }
      case 'sigh': {
        const st = Math.max(0, Math.min(1, (p - 0.42) / 0.26));
        const sx = mouthX + dir * (1.8 + st * 2.5) * scaleRatio;
        const sy = mouthY - (1.5 + st * 2.8) * scaleRatio;
        this.fxGfx
          .circle(sx, sy, (1.1 + st * 0.65) * scaleRatio)
          .fill({ color: 0xf7f2de, alpha: (1 - st) * 0.34 });
        break;
      }
      case 'glint': {
        const gt = Math.sin(Math.max(0, Math.min(1, (p - 0.30) / 0.40)) * Math.PI);
        const gx = pos.x + dir * 4.5 * scaleRatio;
        const gy = bodyY - 10 * scaleRatio;
        const arm = 1.65 * gt * scaleRatio;
        if (arm > 0.25) {
          this.fxGfx
            .moveTo(gx - arm, gy)
            .lineTo(gx + arm, gy)
            .moveTo(gx, gy - arm)
            .lineTo(gx, gy + arm)
            .stroke({ color: 0xfff6d2, width: 0.95, alpha: 0.72 * gt });
        }
        break;
      }
      default:
        break;
    }
  }

  private renderFishingRig(
    pos: { x: number; y: number },
    unitZ: number,
    backFacing: boolean,
    rig: FishingRigPose,
    waterRelX: number,
    waterTileX: number,
    waterTileY: number,
    wallElapsed: number,
    unitId: number,
  ): void {
    // 1. Water ripples & splash droplets at cast plop / bite / fish emergence
    if (rig.splashStrength > 0.04 && rig.phase !== 'carry') {
      const wx = pos.x + rig.waterX;
      const wy = pos.y + rig.waterY;
      const ripGfx = this.doorPool.acquire();
      ripGfx.zIndex = isoDepth(waterTileX, waterTileY, 6);
      const s = rig.splashStrength;
      const ringCount = s > 0.45 ? 2 : 1;
      for (let r = 0; r < ringCount; r++) {
        const rp = (wallElapsed * (s > 0.45 ? 2.4 : 1.1) + r * 0.5 + unitId * 0.19) % 1;
        const rad = 3.2 + rp * (s > 0.45 ? 11.5 : 7.0);
        ripGfx.ellipse(wx, wy, rad, rad * 0.5).stroke({
          color: s > 0.55 ? 0xe8f9ff : 0xbceaff,
          width: s > 0.55 ? 1.35 : 0.95,
          alpha: s * 0.78 * (1 - rp),
        });
      }
      if (s > 0.42 && (rig.phase === 'cast' || rig.phase === 'bite' || rig.phase === 'reel')) {
        const dropCount = rig.phase === 'reel' ? 4 : 3;
        for (let d = 0; d < dropCount; d++) {
          const dp = (wallElapsed * 3.2 + d * 0.27 + unitId * 0.11) % 1;
          const ang = -Math.PI * 0.85 + (d / Math.max(1, dropCount - 1)) * Math.PI * 0.7;
          const dx = Math.cos(ang) * (3.5 + dp * 8.5);
          const dy = -Math.sin(dp * Math.PI) * (5.5 + s * 4.5);
          ripGfx.circle(wx + dx, wy + dy, 1.35 - dp * 0.45).fill({
            color: 0xdcf6ff,
            alpha: s * 0.85 * (1 - dp),
          });
        }
      }
    }

    // 2. Curved wooden bamboo rod, fishing line & two-tone red/white cork bobber
    const hx = pos.x + rig.handX;
    const hy = pos.y + rig.handY;
    const rmx = pos.x + rig.rodMidX;
    const rmy = pos.y + rig.rodMidY;
    const rtx = pos.x + rig.rodTipX;
    const rty = pos.y + rig.rodTipY;
    const rGfx = this.doorPool.acquire();
    rGfx.zIndex = unitZ + (backFacing ? -0.5 : 1.2);

    // Subtle dark grip shadow + dark outline shaft + warm bamboo inner shaft
    rGfx.moveTo(hx, hy).quadraticCurveTo(rmx, rmy, rtx, rty).stroke({
      color: 0x3a2410,
      width: 2.3,
      alpha: 0.94,
    });
    rGfx.moveTo(hx, hy).quadraticCurveTo(rmx, rmy, rtx, rty).stroke({
      color: 0xc89a5c,
      width: 1.3,
      alpha: 0.98,
    });
    const gx = hx + (rtx - hx) * 0.22;
    const gy = hy + (rty - hy) * 0.22;
    rGfx.moveTo(hx, hy).lineTo(gx, gy).stroke({ color: 0x5c3818, width: 2.0, alpha: 0.98 });

    if (rig.lineVisible) {
      const lmx = pos.x + rig.lineMidX;
      const lmy = pos.y + rig.lineMidY;
      const lex = pos.x + rig.lineEndX;
      const ley = pos.y + rig.lineEndY;
      rGfx.moveTo(rtx, rty).quadraticCurveTo(lmx, lmy, lex, ley).stroke({
        color: 0x1b2b38,
        width: 1.45,
        alpha: 0.35,
      });
      rGfx.moveTo(rtx, rty).quadraticCurveTo(lmx, lmy, lex, ley).stroke({
        color: 0xf0f6ff,
        width: 0.85,
        alpha: 0.92,
      });

      if (rig.bobberVisible) {
        const sub = Math.max(0, Math.min(1, rig.bobberSubmerge));
        const bobAlpha = 1 - sub * 0.42;
        const bobR = 1.65 - sub * 0.3;
        rGfx.circle(lex, ley, bobR).fill({ color: 0xffffff, alpha: bobAlpha });
        rGfx.circle(lex, ley - bobR * 0.35, bobR * 0.72).fill({ color: 0xd93838, alpha: bobAlpha });
        rGfx.circle(lex, ley, bobR).stroke({ color: 0x261a14, width: 0.55, alpha: 0.75 * bobAlpha });
      }
    }

    // 3. Wriggling caught Fish arcing cleanly out of the water into the Fisherman's hands
    if (rig.fishVisible) {
      const fSp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(ResourceType.Fish)));
      fSp.anchor.set(0.5, 0.5);
      fSp.position.set(pos.x + rig.fishX, pos.y + rig.fishY);
      const fishDir = waterRelX < 0 ? -1 : 1;
      const fScale = CARRIED_WARE_SCALE * rig.fishScaleMul;
      fSp.scale.set(fishDir * fScale, fScale);
      fSp.rotation = rig.fishRotRad;
      fSp.zIndex = Math.max(unitZ, isoDepth(waterTileX, waterTileY, 16)) + 1.4;
    }
  }

  private drawToolGlintArc(x: number, y: number, flip: boolean, color: number, frameIdx: number): void {
    const sweep = frameIdx === 1 ? 0.9 : 1.0;
    const dir = flip ? -1 : 1;
    this.fxGfx
      .moveTo(x - dir * 3.8, y - 5.5 * sweep)
      .quadraticCurveTo(x + dir * 4.5, y - 1.2, x + dir * 1.4, y + 5.0)
      .stroke({ color, width: 1.6, alpha: 0.78 });
  }

  private renderEffects(loop: GameLoop, hf: IsoTerrainHeightfield, overlay: RenderOverlayState): void {
    // Ground footstep dust motes
    for (const mote of this.footDust) {
      const p = Math.min(1, mote.age / mote.maxAge);
      this.fxGfx.circle(mote.x, mote.y - p * 3.0, 0.9 + p * 1.0).fill({
        color: mote.color,
        alpha: 0.42 * (1 - p),
      });
    }

    // Player-colored rising & fading death mist for fallen combat soldiers
    for (const mist of overlay.deathMists ?? []) {
      const mt = loop.map.get(Math.round(mist.x), Math.round(mist.y));
      const visible =
        loop.state.showFullMap ||
        (mt?.visibility ?? 0) > 0 ||
        loop.diplomacy.areAllies(loop.localPlayerId, mist.ownerId);
      if (!visible) continue;

      const elev = hf.getElevationAt(mist.x, mist.y);
      const pos = tileToIso(mist.x, mist.y, elev);
      const baseCol = getPlayerColor(mist.ownerId, loop.seatColors).num;
      const g = mist.age / Math.max(0.01, mist.duration);

      if (g > 0 && g < 0.5) {
        const hp = g / 0.5;
        const gSp = this.worldPool.acquire(this.sprites.get('anim_smoke_0'));
        gSp.anchor.set(0.5, 0.68);
        gSp.position.set(pos.x, pos.y - 2 - hp * 6);
        gSp.scale.set(2.1 + hp * 1.5, 0.95 + hp * 0.65);
        gSp.tint = mixRgbHex(baseCol, 0xffffff, 0.12);
        gSp.alpha = 0.72 * Math.min(1, hp / 0.15) * (1 - hp);
        gSp.zIndex = isoDepth(mist.x, mist.y, 31.5);
      }

      const puffs = computeDeathMistPuffs(mist.age, mist.duration, mist.seed);
      for (let i = 0; i < puffs.length; i++) {
        const puff = puffs[i];
        const sp = this.worldPool.acquire(
          this.sprites.get(puff.sprite === 'smoke' ? 'anim_smoke_0' : 'anim_steam_0'),
        );
        sp.anchor.set(0.5, puff.sprite === 'smoke' ? 0.68 : 0.66);
        sp.position.set(pos.x + puff.offsetX, pos.y + puff.offsetY);
        sp.scale.set(puff.scale);
        sp.rotation = puff.rotationRad;
        sp.tint = mixRgbHex(baseCol, 0xffffff, puff.highlightMix);
        sp.alpha = puff.alpha;
        sp.zIndex = isoDepth(mist.x, mist.y, 32 + i * 0.15);
      }
    }

    // Falling timber trees felled by woodcutters
    for (const ft of overlay.fallingTrees ?? []) {
      const ix = Math.round(ft.x);
      const iy = Math.round(ft.y);
      const elev = hf.getElevationAt(ft.x, ft.y);
      const pos = tileToIso(ft.x, ft.y, elev);
      const { angleRad, alpha, impactProgress } = computeFallingTreePose(ft.age, ft.duration);
      const treeKind = ft.kind ?? getForestTreeInfo(ix, iy)?.kind ?? 'oak';
      const sp = this.worldPool.acquire(this.sprites.get(`${treeKind}_0`));
      sp.anchor.set(0.5, 0.87);
      sp.position.set(pos.x, pos.y);
      sp.rotation = ft.dir * angleRad;
      sp.alpha = alpha;
      sp.zIndex = isoDepth(ft.x, ft.y, 24);
      if (impactProgress > 0) {
        const dustR = 6 + impactProgress * 20;
        this.fxGfx.ellipse(pos.x + ft.dir * 26, pos.y + 4, dustR, dustR * 0.45).fill({
          color: 0xd4c8a2,
          alpha: 0.45 * (1 - impactProgress),
        });
      }
    }

    // Elastic sprouting saplings planted by foresters
    for (const sap of overlay.plantedSaplings ?? []) {
      const elev = hf.getElevationAt(sap.x, sap.y);
      const pos = tileToIso(sap.x, sap.y, elev);
      const sc = computeSproutSaplingScale(sap.age, sap.duration);
      const sp = this.worldPool.acquire(this.sprites.get('sapling'));
      sp.anchor.set(0.5, 0.8);
      sp.position.set(pos.x, pos.y);
      sp.scale.set(sc);
      sp.zIndex = isoDepth(sap.x, sap.y, 18);
      const p = Math.min(1, sap.age / Math.max(0.01, sap.duration));
      this.fxGfx.circle(pos.x, pos.y - 12 - p * 10, 2.2).fill({ color: 0x8ef588, alpha: (1 - p) * 0.85 });
    }

    // Wood/stone/grain/produce particle bursts
    for (const wb of overlay.workBursts ?? []) {
      const p = Math.min(1, wb.age / Math.max(0.01, wb.duration));
      const elev = hf.getElevationAt(wb.x, wb.y);
      const pos = tileToIso(wb.x, wb.y, elev);
      const col =
        wb.kind === 'produce'
          ? 0xffea75
          : wb.kind === 'stone'
            ? 0xd8dce4
            : wb.kind === 'water'
              ? 0x9fe4ff
              : wb.kind === 'grain'
                ? 0xf4d862
                : 0xdca862;
      const count = wb.kind === 'produce' ? 6 : 4;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + wb.x;
        const spread = wb.kind === 'produce' ? 14 : 11;
        const bx = pos.x + Math.cos(ang) * spread * p;
        const by = pos.y - 16 - (wb.kind === 'produce' ? p * 22 : Math.sin(p * Math.PI) * 11) + Math.sin(ang) * 4 * p;
        this.fxGfx.circle(bx, by, 2.2 - p * 0.8).fill({ color: col, alpha: 1 - p });
      }
    }

    for (const fx of overlay.groundMarkers) {
      const t = Math.min(1, fx.age / 0.7);
      const elev = hf.getElevationAt(fx.x, fx.y);
      const pos = tileToIso(fx.x, fx.y, elev);
      const r = 8 + t * 18;
      this.fxGfx.ellipse(pos.x, pos.y, r, r * 0.5).stroke({ color: fx.color, width: 2.5, alpha: 1 - t });
    }

    for (const ar of overlay.arrows) {
      const dur = Math.max(0.05, ar.duration);
      const t = Math.min(1, ar.age / dur);
      const p1 = tileToIso(ar.fromX, ar.fromY, hf.getElevationAt(ar.fromX, ar.fromY));
      const p2 = tileToIso(ar.toX, ar.toY, hf.getElevationAt(ar.toX, ar.toY));
      const isTowerRoofArrow =
        ar.buildingKind === BuildingType.GuardTower && ar.archerSlot !== undefined;
      const roofSlot = isTowerRoofArrow
        ? getGuardTowerRoofArcherSlot(ar.nation ?? 'romans', ar.archerSlot!)
        : null;
      const x1 = roofSlot ? p1.x + roofSlot.x : p1.x;
      const startOffY = roofSlot ? roofSlot.y - 11 : ar.elevated ? -30 : -10;
      const arcH = roofSlot ? 22 : ar.elevated ? 40 : 34;
      const y1 = p1.y + startOffY;
      const y2 = p2.y - 8;
      const ax = x1 + (p2.x - x1) * t;
      const ay = y1 + (y2 - y1) * t - Math.sin(t * Math.PI) * arcH;
      // Tangent vector from derivative of the parabola
      const dx = p2.x - x1;
      const dy = (y2 - y1) - Math.cos(t * Math.PI) * Math.PI * arcH;
      const len = Math.max(1e-3, Math.hypot(dx, dy));
      const ux = dx / len;
      const uy = dy / len;
      const tailX = ax - ux * 11;
      const tailY = ay - uy * 11;
      const tipX = ax + ux * 3.5;
      const tipY = ay + uy * 3.5;
      if (ar.isCrit) {
        this.fxGfx
          .moveTo(tailX, tailY)
          .lineTo(tipX, tipY)
          .stroke({ color: 0xffcf40, width: 4.5, alpha: 0.45 });
        this.fxGfx.circle(ax, ay, 4.2).fill({ color: 0xffe67a, alpha: 0.45 });
      }
      // Subtle dark outline shaft for crisp readability over grass/towers
      this.fxGfx
        .moveTo(tailX, tailY)
        .lineTo(tipX, tipY)
        .stroke({ color: 0x3b2814, width: 2.2, alpha: 0.92 });
      this.fxGfx
        .moveTo(tailX, tailY)
        .lineTo(ax, ay)
        .stroke({ color: ar.isCrit ? 0xffe07a : 0xcfa46a, width: 1.3, alpha: 0.98 });
      // White fletching feathers at tail
      const nx = -uy;
      const ny = ux;
      this.fxGfx
        .moveTo(tailX - nx * 2.2, tailY - ny * 2.2)
        .lineTo(tailX + ux * 2.5, tailY + uy * 2.5)
        .lineTo(tailX + nx * 2.2, tailY + ny * 2.2)
        .stroke({ color: ar.isCrit ? 0xffef9f : 0xf4f1e6, width: 1.2, alpha: 0.92 });
      // Bright steel/gold arrowhead tip
      this.fxGfx.circle(tipX, tipY, ar.isCrit ? 2.1 : 1.65).fill({
        color: ar.isCrit ? 0xfff3a8 : 0xeef4fa,
      });
    }

    for (const ping of overlay.pings) {
      const elev = hf.getElevationAt(ping.x, ping.y);
      const pos = tileToIso(ping.x, ping.y, elev);
      const pulse = (ping.age * 2.2) % 1;
      const col = ping.intent
        ? PING_INTENT_COLORS[ping.intent] ?? getPlayerColor(ping.ownerId, loop.seatColors).num
        : getPlayerColor(ping.ownerId, loop.seatColors).num;
      // Soft steady halo on ground
      this.fxGfx.ellipse(pos.x, pos.y, 18, 9).fill({ color: col, alpha: 0.18 });
      // Primary pulsing ring
      this.fxGfx.ellipse(pos.x, pos.y, 12 + pulse * 30, 6 + pulse * 15).stroke({
        color: col,
        width: 3,
        alpha: 1 - pulse,
      });
      // Second staggered pulse ring for high-urgency attack/defend alerts
      if (ping.intent === 'attack' || ping.intent === 'defend') {
        const pulse2 = (ping.age * 2.2 + 0.5) % 1;
        this.fxGfx.ellipse(pos.x, pos.y, 12 + pulse2 * 30, 6 + pulse2 * 15).stroke({
          color: col,
          width: 2.2,
          alpha: (1 - pulse2) * 0.85,
        });
      }
      const bSp = this.helpPool.acquire(this.sprites.get('ping_beacon'));
      bSp.anchor.set(0.5, 0.5);
      bSp.position.set(pos.x, pos.y - 16 - Math.sin(ping.age * 7) * 4);
      bSp.tint = col;
    }
  }

  private renderBuildingUnderConstruction(
    b: GameLoop['economy']['buildings'][number],
    pos: { x: number; y: number },
    loop: GameLoop,
    seatNation: BuildingSpriteNation,
    animState: BuildingAnimState,
    visible: boolean,
    flagTile: { x: number; y: number },
    showBuildingNames: boolean,
    locale: Locale,
  ): void {
    this.doorVisualOpen.set(b.index, 0);

    const bKey = this.sprites.buildingKey(b.kind, seatNation);
    const sil = getBuildingSilhouette(bKey);
    const site = loop.constructionManager.sites.get(b.index);
    const v4StageTex = this.sprites.buildingConstructionStageTexture(
      b.kind,
      seatNation,
      b.constructionProgress,
      site?.phase,
    );
    const vis = computeConstructionVisuals(
      sil,
      b.constructionProgress,
      site?.phase,
      site?.diggingProgress,
    );

    const isBuildPaused = Boolean(b.constructionPaused);
    if (v4StageTex && v4StageTex !== Texture.EMPTY) {
      const bSp = this.worldPool.acquire(v4StageTex);
      bSp.anchor.set(0.5, 0.78);
      bSp.position.set(pos.x, pos.y);
      bSp.tint = visible ? 0xffffff : 0x9aa8b8;
      bSp.zIndex = isoDepth(b.x, b.y, 21);
    } else {
      const resetSp = (sp: Sprite): void => {
        sp.rotation = 0;
        sp.skew.set(0, 0);
        sp.alpha = 1;
        sp.tint = 0xffffff;
        sp.scale.set(1, 1);
        sp.anchor.set(0.5, 0.78);
      };

      // 1. Hand-painted construction stage sprites (`construct_0..3`) crossfading smoothly into target building
      const stageTint = visible ? getConstructionFactionTint(seatNation) : 0x9aa8b8;
      if (vis.baseSpriteKey && vis.baseSpriteAlpha > 0.01) {
        const baseTex = this.sprites.get(vis.baseSpriteKey);
        if (baseTex !== Texture.EMPTY) {
          const sp = this.worldPool.acquire(baseTex);
          resetSp(sp);
          sp.position.set(pos.x, pos.y);
          sp.scale.set(vis.siteScale, vis.siteScale);
          sp.alpha = vis.baseSpriteAlpha;
          sp.tint = stageTint;
          sp.zIndex = isoDepth(b.x, b.y, 20.8);
        }
      }

      if (vis.nextSpriteKey && vis.nextSpriteAlpha > 0.01) {
        const nextTex = this.sprites.get(vis.nextSpriteKey);
        if (nextTex !== Texture.EMPTY) {
          const sp = this.worldPool.acquire(nextTex);
          resetSp(sp);
          sp.position.set(pos.x, pos.y);
          sp.scale.set(vis.siteScale, vis.siteScale * vis.incomingScaleY);
          sp.alpha = vis.nextSpriteAlpha;
          sp.tint = stageTint;
          sp.zIndex = isoDepth(b.x, b.y, 21.0);
        }
      }

      if (vis.finishedSpriteAlpha > 0.01) {
        const targetTex = this.sprites.get(bKey);
        if (targetTex !== Texture.EMPTY) {
          const sp = this.worldPool.acquire(targetTex);
          resetSp(sp);
          sp.position.set(pos.x, pos.y);
          sp.scale.set(1, vis.incomingScaleY);
          sp.alpha = vis.finishedSpriteAlpha;
          sp.tint = visible ? vis.builtTint : 0x9aa8b8;
          sp.zIndex = isoDepth(b.x, b.y, 21.1);
        }
      }

      // 2. Delivered construction materials (planks / stone crates) stacked on left side of front flag
      if (site) {
        const hf = getTerrainHeightfield(loop.map);
        const flagPos = tileToIso(flagTile.x, flagTile.y, hf.getElevationAt(flagTile.x, flagTile.y));
        const consumeFactor =
          site.phase === 'materials' || site.phase === 'digging'
            ? 1
            : Math.max(0, 1 - b.constructionProgress / 0.85);
        const queued: ResourceType[] = [];
        for (const req of site.requiredMaterials) {
          const delivered = site.deliveredMaterials[req.resource] ?? 0;
          const shown = Math.min(4, Math.ceil(delivered * consumeFactor));
          for (let i = 0; i < shown && queued.length < 6; i++) {
            queued.push(req.resource);
          }
          if (queued.length >= 6) break;
        }
        for (let idx = 0; idx < queued.length; idx++) {
          const slot = getFlagInputWareSlotOffset(idx);
          const wSp = this.worldPool.acquire(this.sprites.get(this.sprites.wareKey(queued[idx])));
          resetSp(wSp);
          wSp.anchor.set(0.5, 0.7);
          wSp.position.set(flagPos.x + slot.ox, flagPos.y + slot.oy);
          wSp.scale.set(GROUND_WARE_SCALE);
          wSp.tint = visible ? 0xffffff : 0x9aa8b8;
          wSp.zIndex = isoDepth(flagTile.x, flagTile.y, 14.8 + idx * 0.08);
        }
      }

      // 3. Soft painterly dust puffs & sawdust/mortar flecks (no vector scaffolding)
      if (!isBuildPaused && (animState.isProducing || vis.transitionDust > 0.05)) {
        const dustTint = vis.stage === 'digging' ? 0xd5be96 : 0xe8dcc2;
        const baseAlpha = animState.isProducing ? 0.30 : 0.12;
        for (let pi = 0; pi < 3; pi++) {
          const phase = (this.wallElapsed * 0.58 + pi * 0.33 + b.index * 0.19) % 1;
          const frame = Math.min(3, Math.floor(phase * 4));
          const dTex = this.sprites.get(`smoke_wisp_${frame}`);
          if (dTex === Texture.EMPTY) continue;
          const spreadX = (pi - 1) * 14 * vis.siteScale + Math.sin(this.wallElapsed * 1.9 + b.index + pi * 2.1) * 4;
          const dSp = this.worldPool.acquire(dTex);
          resetSp(dSp);
          dSp.anchor.set(0.5, 0.72);
          dSp.position.set(pos.x + spreadX, pos.y + vis.workZoneRelY - phase * 11);
          dSp.scale.set((0.48 + phase * 0.34) * vis.siteScale);
          dSp.tint = visible ? dustTint : 0x9aa8b8;
          dSp.alpha = Math.min(0.62, (baseAlpha + vis.transitionDust * 0.36) * Math.sin(phase * Math.PI));
          dSp.zIndex = isoDepth(b.x, b.y, 22.0 + pi * 0.05);
        }
        if (animState.isProducing) {
          const fleckColor = vis.stage === 'digging' ? 0xc4b08b : 0xf2d99a;
          const swayX = Math.sin(this.simElapsed * 5.2 + b.index) * 10 * vis.siteScale;
          this.drawWorkshopFleck(pos.x + swayX, pos.y + vis.workZoneRelY, fleckColor, b.index);
          this.drawWorkshopFleck(
            pos.x - swayX * 0.65,
            pos.y + vis.workZoneRelY + 4,
            0xe6d3aa,
            b.index + 7,
          );
        }
      }
    }

    // 4. Stage-tracking progress bar & Settlers 2 pause medallion
    const barW = 36;
    const barX = pos.x - barW / 2;
    const barY = pos.y + vis.barRelY;
    if (isBuildPaused && b.ownerId === loop.localPlayerId) {
      drawBuildingPauseBadge(this.fxGfx, pos.x, barY - 12);
    }
    this.fxGfx.roundRect(barX, barY, barW, 5, 2).fill({ color: 0x151a20, alpha: 0.85 });
    this.fxGfx
      .roundRect(barX + 1, barY + 1, Math.max(2, (barW - 2) * b.constructionProgress), 3, 1.5)
      .fill({ color: isBuildPaused ? 0x8e99a6 : 0xf4c44e });
    if (showBuildingNames && b.ownerId === loop.localPlayerId) {
      const lblTex = this.buildingLabels.getLabel(b.kind, locale);
      if (lblTex !== Texture.EMPTY) {
        const lblSp = this.labelPool.acquire(lblTex);
        lblSp.anchor.set(0.5, 0.5);
        lblSp.position.set(pos.x, barY + 13);
        lblSp.scale.set(0.5);
      }
    }
  }

  private drawIsoDiamond(
    g: Graphics,
    cx: number,
    cy: number,
    fillColor: number,
    fillAlpha: number,
    strokeColor?: number,
    strokeWidth = 1,
    strokeAlpha = 0.9,
  ): void {
    g.poly([
      cx, cy - ISO_HALF_H,
      cx + ISO_HALF_W, cy,
      cx, cy + ISO_HALF_H,
      cx - ISO_HALF_W, cy,
    ]).fill({ color: fillColor, alpha: fillAlpha });
    if (strokeColor !== undefined) {
      g.stroke({ color: strokeColor, width: strokeWidth, alpha: strokeAlpha });
    }
  }

  private renderRoundedTerritoryBorders(
    map: GameLoop['map'],
    hf: IsoTerrainHeightfield,
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    showFullMap: boolean,
    seatColors: Readonly<Record<number, number>>,
    seatNations: Record<number, string>,
  ): void {
    const rounded = getRoundedTerritoryBorders(map);
    const minBx = bounds.minX - 2;
    const maxBx = bounds.maxX + 2;
    const minBy = bounds.minY - 2;
    const maxBy = bounds.maxY + 2;

    for (const contour of rounded.contours) {
      const pCol = getPlayerColor(contour.ownerId, seatColors).num;
      const pts = contour.points;
      if (pts.length < 2) continue;

      const visibleFlags = pts.map((p) => {
        const tx = Math.round(p.wx);
        const ty = Math.round(p.wy);
        if (tx < minBx || tx > maxBx || ty < minBy || ty > maxBy) return false;
        return showFullMap || map.isExplored(tx, ty);
      });

      const strokeRun = (run: Array<{ x: number; y: number }>, close: boolean): void => {
        if (run.length < 2) return;
        this.borderGfx.moveTo(run[0].x, run[0].y);
        for (let i = 1; i < run.length; i++) {
          this.borderGfx.lineTo(run[i].x, run[i].y);
        }
        if (close) this.borderGfx.closePath();
        this.borderGfx.stroke({ color: pCol, width: 6, alpha: 0.10, cap: 'round', join: 'round' });

        this.borderGfx.moveTo(run[0].x, run[0].y);
        for (let i = 1; i < run.length; i++) {
          this.borderGfx.lineTo(run[i].x, run[i].y);
        }
        if (close) this.borderGfx.closePath();
        this.borderGfx.stroke({ color: pCol, width: 2.4, alpha: 0.28, cap: 'round', join: 'round' });
      };

      if (contour.closed && visibleFlags.every(Boolean)) {
        const isoRun = pts.map((p) => tileToIso(p.wx, p.wy, hf.getElevationAt(p.wx, p.wy)));
        strokeRun(isoRun, true);
      } else {
        const startOffset = contour.closed ? visibleFlags.indexOf(false) : 0;
        const safeStart = startOffset >= 0 ? startOffset : 0;
        let run: Array<{ x: number; y: number }> = [];
        for (let k = 0; k < pts.length; k++) {
          const idx = contour.closed ? (safeStart + k) % pts.length : k;
          if (visibleFlags[idx]) {
            const p = pts[idx];
            run.push(tileToIso(p.wx, p.wy, hf.getElevationAt(p.wx, p.wy)));
          } else if (run.length >= 2) {
            strokeRun(run, false);
            run = [];
          } else {
            run = [];
          }
        }
        if (run.length >= 2) strokeRun(run, false);
      }
    }

    for (const st of rounded.stones) {
      const tx = Math.round(st.wx);
      const ty = Math.round(st.wy);
      if (tx < minBx || tx > maxBx || ty < minBy || ty > maxBy) continue;
      if (!showFullMap && !map.isExplored(tx, ty)) continue;
      const stoneElev = hf.getElevationAt(st.wx, st.wy);
      const spPos = tileToIso(st.wx, st.wy, stoneElev);
      const stoneColorId = resolveSeatColorId(st.ownerId, seatColors);
      const nation = spriteNationKey(seatNations[st.ownerId] ?? 'romans');
      const stoneZ = isoDepth(st.wx, st.wy, 4);
      const sx = spPos.x + st.jitterX;
      const sy = spPos.y + st.jitterY;
      const sp = this.worldPool.acquire(this.sprites.borderStoneTexture(stoneColorId, st.variant, nation));
      sp.anchor.set(0.5, 0.85);
      sp.position.set(sx, sy);
      sp.scale.set(st.scale, st.scale);
      sp.zIndex = stoneZ;

      const tintTex = this.sprites.borderStoneTintTexture(nation, st.variant);
      if (tintTex) {
        const tSp = this.worldPool.acquire(tintTex);
        tSp.anchor.set(0.5, 0.85);
        tSp.position.set(sx, sy);
        tSp.scale.set(st.scale, st.scale);
        tSp.tint = getPlayerColor(st.ownerId, seatColors).num;
        tSp.zIndex = stoneZ + 0.01;
      }
    }
  }

  private destroyApp(): void {
    if (!this.appInitialized) return;
    this.appInitialized = false;
    const oldCanvas = this.boundCanvas;
    this.boundCanvas = null;
    try {
      this.app.ticker?.remove(this.onAppPostRender);
    } catch {
      // Ignore ticker teardown errors during rapid shutdown
    }
    try {
      this.app.destroy(false, { children: true });
    } catch {
      // Ignore secondary destroy errors during rapid teardown
    }
    if (oldCanvas) {
      try {
        const gl =
          (oldCanvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
          (oldCanvas.getContext('webgl') as WebGLRenderingContext | null);
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // Ignore if context was already released
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.initialized = false;
    if (this.appInitialized) {
      try {
        this.app.ticker?.stop();
      } catch {
        // Ignore ticker stop errors during teardown
      }
    }
    this.fogOverlay?.dispose();
    this.fogOverlay = null;
    this.roundedTiles.dispose();
    this.buildingGrounds.dispose();
    this.buildingLabels.dispose();
    this.destroyApp();
  }
}
