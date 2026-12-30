/**
 * S4WN v3 — Batched 5-Layer Building Animation Renderer
 *
 * Renders per-faction calibrated idle & production animations strictly from
 * `BuildingAnimationSpecs.ts` with multi-frame painterly FX cycling:
 *   Layer 0 (z 20.5): Windmill dynamic blade cast shadow
 *   Layer 2 (z 22–23): Calibrated doors, lit windows, banked/roaring hearths, mine tunnel fire
 *   Layer 3 (z 23.5–25): 8-frame iso windmill rotors, rolling mine carts + ore, saws/wheels,
 *                        waterworks streams
 *   Layer 4 (z 25.5–27.5): Multi-frame chimney smoke, steam, sparks, bees, roof birds, butterflies
 */

import { Graphics, Sprite, Texture } from 'pixi.js';
import { spriteNationKey, type SpriteBuildingNation } from '../app/AssetManifest';
import { BuildingType, ResourceType, buildingInputs } from '../economy/types';
import type { BuildingHealthStatus } from '../game/BuildCapabilities';
import type { BuildingData } from '../game/Economy';
import { MINE_FOODS, isFoodMine } from '../game/Economy';
import type { GameLoop } from '../game/GameLoop';
import { Terrain } from '../game/types';
import { getBuildingWorkLayout, resolveBuildingFlagTile } from '../game/WorkerActivity';
import { getMedicineResourceForNation } from '../game/TowerMedicine';
import { isTowerBuilding } from '../game/TowerWarfare';
import type { Locale } from '../i18n/types';
import { getBuildingAnimSpec } from './BuildingAnimationSpecs';
import {
  GROUND_WARE_SCALE,
  computeBuildingIndicatorAnchors,
  computeBuildingWorldIndicators,
  computeFireFlicker,
  computeMineCartVisual,
  computeSmokePuffs,
  createBuildingMillTrack,
  createRanchHerdTrack,
  getFlagInputWareSlotOffset,
  ranchAnimalSpeciesForBuilding,
  stepMillRotor,
  stepRanchHerd,
  type BuildingAnimState,
  type BuildingIdlePose,
  type BuildingMillTrack,
  type RanchHerdTrack,
} from './IsoAnimationMath';
import type { BuildingNamesMode } from '../app/UiPreferences';
import type { IsoBuildingLabelCache } from './IsoBuildingLabelCache';
import { isoDepth, tileToIso } from './IsoProjection';
import type { IsoSpriteBank } from './IsoSpriteBank';
import { getTerrainHeightfield } from './IsoTerrainHeight';
import { hasV4Building } from './V4AssetRegistry';
import { BUILDING_ICON_GRID, resolveBuildingIconId } from '../ui/BuildingIconRegistry';

const VARIANT_SIGN_BUILDINGS = new Set<BuildingType>([
  BuildingType.CoalMine,
  BuildingType.IronOreMine,
  BuildingType.GoldMine,
  BuildingType.SulfurMine,
  BuildingType.IronSmelter,
  BuildingType.GoldSmelter,
]);

export interface SpriteAcquirePool {
  acquire(tex: Texture): Sprite;
}

export interface GraphicsAcquirePool {
  acquire(): Graphics;
}

export interface BuildingAnimContext {
  sprites: IsoSpriteBank;
  worldPool: SpriteAcquirePool;
  doorPool: GraphicsAcquirePool;
  fxGfx: Graphics;
  wallElapsed: number;
  simElapsed: number;
  dt: number;
  isOwn: boolean;
  showProductionBars: boolean;
  healthStatus?: BuildingHealthStatus;
  buildingNamesMode: BuildingNamesMode;
  locale: Locale;
  labelPool?: SpriteAcquirePool;
  buildingLabels?: IsoBuildingLabelCache;
  drawWorkshopFleck: (x: number, y: number, color: number, seed: number) => void;
  drawFlickerGlow: (
    bx: number,
    by: number,
    gx: number,
    gy: number,
    baseScale: number,
    baseAlpha: number,
    seed: number,
    tint?: number,
    zBias?: number,
  ) => void;
}

/** Reset every transform/visual property on pooled sprites to eliminate reuse artifacts. */
function resetPooledSprite(sp: Sprite): void {
  sp.rotation = 0;
  sp.skew.set(0, 0);
  sp.alpha = 1;
  sp.tint = 0xffffff;
  sp.scale.set(1, 1);
  sp.anchor.set(0.5, 0.5);
}

/** Render a classic Settlers 2-style bronze-rimmed crimson medallion with warm-ivory pause bars (||). */
export function drawBuildingPauseBadge(fxGfx: Graphics, cx: number, cy: number): void {
  // Soft drop shadow
  fxGfx.circle(cx, cy + 1.4, 9.2).fill({ color: 0x0d0906, alpha: 0.48 });
  // Gilded-bronze medieval rim
  fxGfx
    .circle(cx, cy, 8.6)
    .fill({ color: 0xd6a34a, alpha: 0.96 })
    .stroke({ color: 0x38220e, width: 1.15, alpha: 0.95 });
  // Classic Settlers 2 crimson-burgundy medallion face + subtle gold inner ring
  fxGfx
    .circle(cx, cy, 6.8)
    .fill({ color: 0x6b1d18, alpha: 0.96 })
    .stroke({ color: 0xf7d782, width: 0.75, alpha: 0.65 });
  // Subtle dark recess behind pause bars
  fxGfx.roundRect(cx - 3.6, cy - 3.4, 2.5, 7.2, 0.8).fill({ color: 0x260907, alpha: 0.75 });
  fxGfx.roundRect(cx + 1.5, cy - 3.4, 2.5, 7.2, 0.8).fill({ color: 0x260907, alpha: 0.75 });
  // Bold warm-ivory pause bars (||)
  fxGfx.roundRect(cx - 3.9, cy - 3.8, 2.5, 7.2, 0.8).fill({ color: 0xfff3cf, alpha: 0.98 });
  fxGfx.roundRect(cx + 1.2, cy - 3.8, 2.5, 7.2, 0.8).fill({ color: 0xfff3cf, alpha: 0.98 });
}

/** Render a matching Settlers 2-style bronze-rimmed amber medallion with a crisp hourglass glyph. */
export function drawBuildingWaitingBadge(fxGfx: Graphics, cx: number, cy: number): void {
  // Soft drop shadow
  fxGfx.circle(cx, cy + 1.4, 9.2).fill({ color: 0x0d0906, alpha: 0.48 });
  // Gilded-bronze medieval rim
  fxGfx
    .circle(cx, cy, 8.6)
    .fill({ color: 0xd6a34a, alpha: 0.96 })
    .stroke({ color: 0x38220e, width: 1.15, alpha: 0.95 });
  // Warm amber-umber medallion face + subtle gold inner ring
  fxGfx
    .circle(cx, cy, 6.8)
    .fill({ color: 0x6e4312, alpha: 0.96 })
    .stroke({ color: 0xf9dd84, width: 0.75, alpha: 0.72 });
  // Dark recess behind glass bulbs
  fxGfx
    .poly([cx - 2.9, cy - 3.1, cx + 3.5, cy - 3.1, cx + 0.3, cy + 0.3])
    .fill({ color: 0x2b1704, alpha: 0.7 });
  fxGfx
    .poly([cx + 0.3, cy + 0.3, cx + 3.5, cy + 3.7, cx - 2.9, cy + 3.7])
    .fill({ color: 0x2b1704, alpha: 0.7 });
  // Warm-ivory glass hourglass bulbs
  fxGfx
    .poly([cx - 3.1, cy - 3.4, cx + 3.1, cy - 3.4, cx, cy])
    .fill({ color: 0xfff3cf, alpha: 0.94 });
  fxGfx
    .poly([cx, cy, cx + 3.1, cy + 3.4, cx - 3.1, cy + 3.4])
    .fill({ color: 0xfff3cf, alpha: 0.9 });
  // Golden-amber sand wedges (upper & lower bulbs) + falling grain dot
  fxGfx
    .poly([cx - 2.0, cy - 2.2, cx + 2.0, cy - 2.2, cx, cy - 0.2])
    .fill({ color: 0xf5bd3a, alpha: 0.98 });
  fxGfx
    .poly([cx - 2.1, cy + 3.1, cx + 2.1, cy + 3.1, cx, cy + 1.5])
    .fill({ color: 0xf5bd3a, alpha: 0.98 });
  fxGfx.circle(cx, cy + 0.9, 0.55).fill({ color: 0xf5bd3a, alpha: 0.95 });
  // Ivory/gold top & bottom endcaps
  fxGfx.roundRect(cx - 3.6, cy - 4.5, 7.2, 1.35, 0.55).fill({ color: 0xf7e3a8, alpha: 0.98 });
  fxGfx.roundRect(cx - 3.6, cy + 3.2, 7.2, 1.35, 0.55).fill({ color: 0xf7e3a8, alpha: 0.98 });
}

export class BuildingAnimRenderer {
  private millTracks = new Map<number, BuildingMillTrack>();
  private smoothCartT = new Map<number, number>();
  private renderedCartT = new Map<number, number>();
  private ranchHerds = new Map<number, RanchHerdTrack>();

  getRenderedMineCartT(buildingIndex: number): number | undefined {
    return this.renderedCartT.get(buildingIndex);
  }

  prune(seenBuildings: Set<number>): void {
    for (const idx of this.millTracks.keys()) {
      if (!seenBuildings.has(idx)) {
        this.millTracks.delete(idx);
      }
    }
    for (const idx of this.smoothCartT.keys()) {
      if (!seenBuildings.has(idx)) {
        this.smoothCartT.delete(idx);
      }
    }
    for (const idx of this.renderedCartT.keys()) {
      if (!seenBuildings.has(idx)) {
        this.renderedCartT.delete(idx);
      }
    }
    for (const idx of this.ranchHerds.keys()) {
      if (!seenBuildings.has(idx)) {
        this.ranchHerds.delete(idx);
      }
    }
  }

  renderBuilding(
    ctx: BuildingAnimContext,
    b: BuildingData,
    pos: { x: number; y: number },
    loop: GameLoop,
    animState: BuildingAnimState,
    idlePose: BuildingIdlePose,
    isSelected: boolean,
    doorP: number,
    seatNation: SpriteBuildingNation,
    flagTile?: { x: number; y: number },
  ): void {
    const spec = getBuildingAnimSpec(b.kind, seatNation);
    const resolvedFlag = flagTile ?? resolveBuildingFlagTile(loop.map, b);
    const wt = ctx.wallElapsed;
    const t = ctx.simElapsed;

    // ── Layer 2a: Calibrated Window Lantern Glows ───────────────────────────
    const isNightish = loop.state.dayPhase > 0.56 || loop.state.dayPhase < 0.14;
    const litWindows =
      animState.windowLit ||
      (animState.mechanismKind === 'residence' && isNightish) ||
      (animState.isProducing && animState.mechanismKind === 'mill');
    if (litWindows && spec.windows) {
      for (const win of spec.windows) {
        const wSp = ctx.worldPool.acquire(ctx.sprites.get('anim_window_glow'));
        resetPooledSprite(wSp);
        wSp.position.set(pos.x + win.x, pos.y + win.y);
        wSp.scale.set(win.scale ?? 0.48);
        wSp.alpha = animState.windowLit ? 0.34 : 0.22;
        wSp.zIndex = isoDepth(b.x, b.y, 23);
      }
    }

    // ── Layer 2b: Calibrated 2:1 Isometric Arched Doorway Swing & Spill ───────
    if (doorP > 0.02) {
      const layout = getBuildingWorkLayout(b.kind, seatNation);
      if (layout.doorPx.style !== 'open') {
        const { x: ox, y: oy, w, h, side, style } = layout.doorPx;
        const dx = pos.x + ox;
        const dy = pos.y + oy;
        const halfW = w * 0.5;
        const slope = side === 'right' ? -0.5 : 0.5;
        const jambH = h * 0.72;
        const archH = h - jambH;
        const xL = dx - halfW;
        const yL = dy - slope * halfW;
        const xR = dx + halfW;
        const yR = dy + slope * halfW;

        const archPts: number[] = [xL, yL];
        const archSteps = 6;
        for (let i = 0; i <= archSteps; i++) {
          const a = Math.PI - (i / archSteps) * Math.PI;
          const oxOff = Math.cos(a) * halfW;
          archPts.push(dx + oxOff, dy + slope * oxOff - jambH - Math.sin(a) * archH);
        }
        archPts.push(xR, yR);

        const dGfx = ctx.doorPool.acquire();
        dGfx.zIndex = isoDepth(b.x, b.y, 22);
        dGfx
          .poly(archPts, true)
          .fill({ color: 0x1b110b, alpha: (style === 'arch' ? 0.62 : 0.94) * doorP });
        dGfx
          .ellipse(dx, dy - h * 0.42, halfW * 0.68, h * 0.34)
          .fill({ color: 0xf8bd56, alpha: (style === 'arch' ? 0.28 : 0.36) * doorP });

        if (style === 'door') {
          dGfx
            .poly(archPts, true)
            .stroke({ color: 0x4b2f19, width: 1.0, alpha: 0.86 * doorP });
          const hx = side === 'right' ? xR : xL;
          const hy = side === 'right' ? yR : yL;
          const closedDx = side === 'right' ? -w : w;
          const closedDy = side === 'right' ? -slope * w : slope * w;
          const outX = side === 'right' ? 1 : -1;
          const outY = 0.5;
          const theta = doorP * (Math.PI * 0.56);
          const tipX = hx + Math.cos(theta) * closedDx + Math.sin(theta) * outX * w * 0.86;
          const tipY = hy + Math.cos(theta) * closedDy + Math.sin(theta) * outY * w * 0.86;
          const leafH = h * 0.90;
          dGfx
            .poly([hx, hy, tipX, tipY, tipX, tipY - leafH, hx, hy - leafH], true)
            .fill({ color: 0x764925, alpha: 0.96 * doorP })
            .stroke({ color: 0x3b2312, width: 0.95, alpha: 0.94 * doorP });
        }

        const dSp = ctx.worldPool.acquire(ctx.sprites.get('anim_door_glow'));
        resetPooledSprite(dSp);
        dSp.position.set(dx, dy - h * 0.16);
        dSp.scale.set(style === 'arch' ? 0.52 : 0.48);
        dSp.alpha = (style === 'arch' ? 0.26 : 0.30) * doorP;
        dSp.zIndex = isoDepth(b.x, b.y, 23);
      }
    }

    // ── Layer 2b+: Runtime Variant Guild Sign Overlay (Mines & Smelters) ────
    if (spec.sign && VARIANT_SIGN_BUILDINGS.has(b.kind)) {
      const iconId = resolveBuildingIconId(b.kind, seatNation);
      const signTex = ctx.sprites.buildingIconTexture(seatNation, iconId);
      if (signTex !== Texture.EMPTY) {
        const sSp = ctx.worldPool.acquire(signTex);
        resetPooledSprite(sSp);
        sSp.position.set(pos.x + spec.sign.x, pos.y + spec.sign.y);
        const sScale = spec.sign.sizePx / BUILDING_ICON_GRID.tileSize;
        sSp.scale.set(sScale * 0.88, sScale);
        sSp.skew.set(0, spec.sign.side === 'se' ? -0.46 : 0.46);
        sSp.tint = spec.sign.side === 'se' ? 0xdad2c4 : 0xf4eee4;
        sSp.zIndex = isoDepth(b.x, b.y, 22.4);
      }
    }

    // ── Waiting Flag Input Piles (left side of front player flag) ───────────
    this.renderInputPile(ctx, b, loop, seatNation, resolvedFlag);

    // ── Layer 2c: Calibrated Oven / Forge / Furnace / Torch / Brazier Fires ─
    if (spec.fires) {
      const militaryBrazierActive =
        isNightish || ((b.garrisonUnitIds?.length ?? 0) > 0);
      for (let i = 0; i < spec.fires.length; i++) {
        const fs = spec.fires[i];
        const fireActive =
          fs.kind === 'torch' || fs.kind === 'brazier'
            ? militaryBrazierActive || animState.isProducing
            : animState.isProducing;
        if (!fireActive && !fs.idleEmbers) continue;
        const fv = computeFireFlicker(wt, b.index + i * 3.7, fs.kind, fireActive);
        const bSpecificFireKey = `${seatNation}_${ctx.sprites.buildingSuffix(b.kind)}_fire_${((Math.floor(wt * 6.5 + b.index) % 4) + 4) % 4}`;
        const fTex = ctx.sprites.has(bSpecificFireKey)
          ? ctx.sprites.get(bSpecificFireKey)
          : ctx.sprites.get(fv.spriteKey);
        if (fTex !== Texture.EMPTY) {
          const fSp = ctx.worldPool.acquire(fTex);
          resetPooledSprite(fSp);
          fSp.anchor.set(0.5, ctx.sprites.has(bSpecificFireKey) ? 0.5 : 0.78);
          fSp.position.set(pos.x + fs.x, pos.y + fs.y + (ctx.sprites.has(bSpecificFireKey) ? 0 : 4));
          fSp.scale.set(fs.scale * fv.scale);
          fSp.alpha = fv.alpha;
          fSp.zIndex = isoDepth(b.x, b.y, 23.2 + i * 0.05);
        }
        ctx.drawFlickerGlow(
          b.x,
          b.y,
          pos.x + fs.x,
          pos.y + fs.y,
          fs.scale * (fireActive ? 0.78 : 0.52),
          fv.glowAlpha,
          b.index + i * 5,
          fv.tint,
          23,
        );
      }
    }

    // ── Layer 3: Articulated Per-Faction Mechanisms ─────────────────────────
    if (spec.millHub && animState.mechanismKind === 'mill') {
      this.renderWindmill(ctx, b, pos, animState, idlePose, seatNation, spec.millHub);
    }

    if (spec.mineRail && animState.mechanismKind === 'mine') {
      this.renderMine(ctx, b, pos, animState, seatNation, spec.mineRail);
    }

    if (spec.saw && animState.mechanismKind === 'sawmill') {
      this.renderSawmill(ctx, b, pos, animState, seatNation, spec.saw);
    }

    if (spec.waterSpouts && animState.mechanismKind === 'waterworks') {
      this.renderWaterworks(ctx, b, pos, animState, spec);
    }

    if (spec.paddock && animState.mechanismKind === 'ranch') {
      this.renderRanchLivestock(ctx, b, pos, animState, spec.paddock);
    }

    // ── Layer 4a: Multi-Frame Painterly Chimney Smoke (ONLY where chimneys exist!) ─
    if (spec.chimneys && spec.chimneys.length > 0) {
      const isIdleResidence = animState.mechanismKind === 'residence';
      const isOccupiedActive =
        b.isActive &&
        !b.targetPaused &&
        (b.assignedSettlers.length > 0 || (b.garrisonUnitIds?.length ?? 0) > 0);
      for (let ci = 0; ci < spec.chimneys.length; ci++) {
        const ch = spec.chimneys[ci];
        const useActivePlume =
          animState.isProducing ||
          isIdleResidence ||
          (isOccupiedActive && ch.style === 'light');
        const useIdleWisp =
          !useActivePlume && (isOccupiedActive || idlePose.variant === 'chimney_wisp');
        if (!useActivePlume && !useIdleWisp) continue;
        const idleFade = !useIdleWisp
          ? 1
          : isOccupiedActive
            ? (idlePose.variant === 'chimney_wisp' ? 1.0 : 0.88)
            : Math.sin(idlePose.progress * Math.PI) * 0.72;
        const effScale = Math.max(0.58, ch.scale);
        const puffs = computeSmokePuffs(wt, b.index + ci * 7, ch.style, useActivePlume, idleFade);
        for (let pi = 0; pi < puffs.length; pi++) {
          const pf = puffs[pi];
          const smTex = ctx.sprites.get(pf.spriteKey);
          if (smTex === Texture.EMPTY) continue;
          const smSp = ctx.worldPool.acquire(smTex);
          resetPooledSprite(smSp);
          smSp.anchor.set(0.5, 0.72);
          smSp.position.set(pos.x + ch.x + pf.offsetX, pos.y + ch.y + pf.offsetY);
          smSp.scale.set(effScale * pf.scale);
          smSp.rotation = pf.rotationRad;
          smSp.alpha = pf.alpha;
          smSp.zIndex = isoDepth(b.x, b.y, 25.4 + pi * 0.04);
        }
      }
    }

    // ── Layer 4b: Painterly Steam, Forge Sparks, Apiaries & Shoreline Ripples ─
    if (animState.isProducing) {
      if (spec.steam) {
        for (let si = 0; si < spec.steam.length; si++) {
          const st = spec.steam[si];
          const p = (wt * 0.56 + si * 0.37 + b.index * 0.13) % 1;
          const sf = Math.min(3, Math.floor(p * 4));
          const stTex = ctx.sprites.get(`steam_painterly_${sf}`);
          if (stTex === Texture.EMPTY) continue;
          const stSp = ctx.worldPool.acquire(stTex);
          resetPooledSprite(stSp);
          stSp.anchor.set(0.5, 0.75);
          stSp.position.set(pos.x + st.x + Math.sin(wt * 2.4 + si + b.index) * 2.0, pos.y + st.y - p * 12);
          stSp.scale.set(st.scale * (0.72 + p * 0.55));
          stSp.alpha = 0.52 * Math.sin(p * Math.PI);
          stSp.zIndex = isoDepth(b.x, b.y, 24.4 + si * 0.05);
        }
      }
      if (animState.mechanismKind === 'forge' && ((wt + b.index * 0.4) % 1.15) < 0.55 && spec.fires?.[0]) {
        ctx.drawWorkshopFleck(pos.x + spec.fires[0].x - 3, pos.y + spec.fires[0].y + 8, 0xffd058, b.index + Math.floor(t * 3));
      } else if (animState.mechanismKind === 'smelter' && spec.fires?.[0]) {
        ctx.drawWorkshopFleck(pos.x + spec.fires[0].x, pos.y + spec.fires[0].y + 2, 0xffaa38, b.index);
      } else if (animState.mechanismKind === 'ranch') {
        ctx.drawWorkshopFleck(pos.x + 14, pos.y + 2, 0xf4d862, b.index);
      } else if (animState.mechanismKind === 'fisherman') {
        this.renderShoreRipple(ctx, b, loop, t, 0.65);
      }
    }

    // Buzzing bees on Apiary (soft when idle, lively when producing)
    if (spec.bees) {
      const bf = ((Math.floor(wt * (animState.isProducing ? 7.5 : 3.2) + b.index) % 3) + 3) % 3;
      const beeTex = ctx.sprites.get(`anim_bees_${bf}`);
      if (beeTex !== Texture.EMPTY) {
        const beeSp = ctx.worldPool.acquire(beeTex);
        resetPooledSprite(beeSp);
        beeSp.position.set(
          pos.x + spec.bees.x + Math.sin(wt * 2.1 + b.index) * 3.5,
          pos.y + spec.bees.y + Math.cos(wt * 2.9 + b.index) * 2.2,
        );
        beeSp.scale.set(0.62);
        beeSp.alpha = animState.isProducing ? 0.92 : 0.48;
        beeSp.zIndex = isoDepth(b.x, b.y, 26.2);
      }
    }

    // ── Layer 4c: Idle Nature Vignettes (Roof Bird, Breeze Leaves, Butterflies) ─
    if (idlePose.variant === 'roof_bird') {
      this.renderRoofBird(ctx, b, pos, spec.roofRidgeY, idlePose);
    } else if (idlePose.variant === 'breeze_sway' && animState.mechanismKind !== 'mill') {
      const fade = Math.sin(idlePose.progress * Math.PI);
      for (let i = 0; i < 2; i++) {
        const lp = (idlePose.progress + i * 0.35) % 1;
        const lx = pos.x + (-18 + lp * 36) * idlePose.side;
        const ly = pos.y + spec.roofRidgeY * 0.65 + Math.sin(lp * Math.PI * 2 + i) * 4 + lp * 12;
        ctx.fxGfx.ellipse(lx, ly, 2.0, 1.0).fill({ color: i === 0 ? 0xd8cf7a : 0x9bc46c, alpha: 0.65 * fade });
      }
    } else if (idlePose.variant === 'courtyard_flutter') {
      if (animState.mechanismKind === 'fisherman') {
        this.renderShoreRipple(ctx, b, loop, t, 0.34 * Math.sin(idlePose.progress * Math.PI));
      } else {
        const fade = Math.sin(idlePose.progress * Math.PI);
        const bfF = Math.floor(t * 7 + b.index) & 1;
        const bfSp = ctx.worldPool.acquire(ctx.sprites.get(`butterfly_${bfF}`));
        resetPooledSprite(bfSp);
        bfSp.anchor.set(0.5, 0.7);
        bfSp.position.set(
          pos.x + Math.sin(idlePose.progress * Math.PI * 2) * 18 * idlePose.side,
          pos.y - 24 + Math.sin(idlePose.progress * Math.PI * 4) * 6 - fade * 6,
        );
        bfSp.scale.set((Math.cos(idlePose.progress * Math.PI * 2) < 0 ? -1 : 1) * 0.26, 0.26);
        bfSp.alpha = Math.min(1, fade * 1.35);
        bfSp.zIndex = isoDepth(b.x, b.y, 27);
      }
    }

    // ── Layer 5: Settlers 2 Pause / Waiting Hourglass Badge, Progress Bar & Name Pill ─
    const indicators = computeBuildingWorldIndicators({
      isOwn: ctx.isOwn,
      isConstructing: animState.isConstructing,
      isActive: b.isActive,
      constructionPaused: b.constructionPaused,
      isProducing: animState.isProducing,
      productionProgress: animState.productionProgress,
      showProductionBars: ctx.showProductionBars,
      healthStatus: ctx.healthStatus,
      noWorkSite: Boolean(b.noWorkSite),
      showBuildingNames: ctx.buildingNamesMode !== 'off',
    });
    const labelSize = ctx.buildingNamesMode === 'large' ? 'large' : 'small';
    const anchors = computeBuildingIndicatorAnchors(pos.y, spec.roofRidgeY, labelSize);
    if (indicators.showPauseBadge) {
      drawBuildingPauseBadge(ctx.fxGfx, pos.x, anchors.badgeY);
    } else if (indicators.showWaitingBadge) {
      drawBuildingWaitingBadge(ctx.fxGfx, pos.x, anchors.badgeY);
    } else if (indicators.showProgressBar) {
      const bw = isSelected ? 32 : 26;
      const bh = 4.5;
      const bx = pos.x - bw / 2;
      const by = anchors.progressBarY;
      ctx.fxGfx
        .roundRect(bx, by, bw, bh, 2)
        .fill({ color: 0x15120e, alpha: 0.86 })
        .stroke({ color: 0xc99c4a, width: 0.75, alpha: 0.68 });
      ctx.fxGfx
        .roundRect(bx + 1, by + 1, Math.max(1.5, (bw - 2) * indicators.progress), bh - 2, 1)
        .fill({ color: 0x6ce5ff, alpha: 0.96 });
    }
    if (indicators.showBuildingName && ctx.buildingNamesMode !== 'off' && ctx.labelPool && ctx.buildingLabels) {
      const lblTex = ctx.buildingLabels.getLabel(b.kind, ctx.locale, ctx.buildingNamesMode);
      if (lblTex !== Texture.EMPTY) {
        const lblSp = ctx.labelPool.acquire(lblTex);
        resetPooledSprite(lblSp);
        lblSp.anchor.set(0.5, 0.5);
        lblSp.position.set(pos.x, anchors.labelY);
        lblSp.scale.set(1);
      }
    }
  }

  private renderWindmill(
    ctx: BuildingAnimContext,
    b: BuildingData,
    pos: { x: number; y: number },
    animState: BuildingAnimState,
    idlePose: BuildingIdlePose,
    nation: SpriteBuildingNation,
    hub: NonNullable<ReturnType<typeof getBuildingAnimSpec>['millHub']>,
  ): void {
    let track = this.millTracks.get(b.index);
    if (!track) {
      track = createBuildingMillTrack(b.index, 0x51a3);
      this.millTracks.set(b.index, track);
    }
    const pose = stepMillRotor(track, ctx.dt, animState.isProducing, idlePose);

    // Layer 0 / 2.5: Soft cast blade shadow sweeping across tower masonry
    const shTex = ctx.sprites.get(`${nation}_mill_shadow_${pose.frame}`);
    if (shTex !== Texture.EMPTY) {
      const shSp = ctx.worldPool.acquire(shTex);
      resetPooledSprite(shSp);
      shSp.position.set(pos.x + (hub.shadowX ?? hub.x + 8), pos.y + (hub.shadowY ?? hub.y + 10));
      shSp.alpha = 0.24;
      shSp.zIndex = isoDepth(b.x, b.y, 21.4);
    }

    // Layer 3: Crisp 8-frame isometric rotating sails anchored directly on axle hub
    const blTex = ctx.sprites.get(`${nation}_mill_blades_${pose.frame}`);
    if (blTex !== Texture.EMPTY) {
      const blSp = ctx.worldPool.acquire(blTex);
      resetPooledSprite(blSp);
      blSp.position.set(pos.x + hub.x, pos.y + hub.y);
      blSp.zIndex = isoDepth(b.x, b.y, 24.5);
    }

    if (animState.isProducing) {
      if (hub.hoistX !== undefined && hub.hoistY !== undefined) {
        const bob = Math.sin(ctx.wallElapsed * 4.2 + b.index) * 2.5;
        ctx.fxGfx.circle(pos.x + hub.hoistX, pos.y + hub.hoistY + bob, 2.0).fill({ color: 0xf4e8c4, alpha: 0.78 });
      }
      ctx.drawWorkshopFleck(pos.x - 6, pos.y - 10, 0xfaf2dc, b.index);
    }
  }

  private renderMine(
    ctx: BuildingAnimContext,
    b: BuildingData,
    pos: { x: number; y: number },
    animState: BuildingAnimState,
    nation: SpriteBuildingNation,
    rail: NonNullable<ReturnType<typeof getBuildingAnimSpec>['mineRail']>,
  ): void {
    const rawTargetT = Math.max(0, Math.min(1, b.mineCartProgress ?? 0));
    const prevT = this.smoothCartT.get(b.index) ?? rawTargetT;
    const smoothT = Math.abs(rawTargetT - prevT) > 0.65
      ? rawTargetT
      : prevT + (rawTargetT - prevT) * Math.min(1, Math.max(0.18, ctx.dt * 8));
    this.smoothCartT.set(b.index, smoothT);
    this.renderedCartT.set(b.index, smoothT);

    const vis = computeMineCartVisual(b.mineCartPhase, smoothT, b.mineCartOre, animState.isProducing, ctx.wallElapsed, b.index);
    const isV4Mine = hasV4Building(`${nation}_mine`);

    // Subtle hanging entrance lantern glow always breathes softly at idle
    ctx.drawFlickerGlow(
      b.x,
      b.y,
      pos.x + rail.lanternX,
      pos.y + rail.lanternY,
      0.34,
      animState.isProducing ? 0.36 : 0.22,
      b.index + 17,
      0xffd878,
      23.1,
    );

    // Tunnel interior fire illumination when miner works underground (ramps smoothly on entry/exit)
    if (vis.fireAlpha > 0.02) {
      const mfTex = ctx.sprites.get(`${nation}_mine_fire_${vis.fireFrame}`);
      if (mfTex !== Texture.EMPTY) {
        const mfSp = ctx.worldPool.acquire(mfTex);
        resetPooledSprite(mfSp);
        mfSp.position.set(pos.x + rail.fireX, pos.y + rail.fireY);
        mfSp.alpha = vis.fireAlpha;
        mfSp.zIndex = isoDepth(b.x, b.y, 22.8);
      }
      if (animState.isProducing) {
        ctx.drawWorkshopFleck(pos.x + rail.archX, pos.y + rail.archY - 2, 0xc8ccd4, b.index);
      }
    }

    // Rolling faction mine cart + optional typed ore heap
    if (vis.visible) {
      const cx = pos.x + rail.outerX + (rail.archX - rail.outerX) * vis.railT;
      const cy = pos.y + rail.outerY + (rail.archY - rail.outerY) * vis.railT;
      const cartTex = ctx.sprites.get(`${nation}_minecart_${vis.wheelFrame}`);
      if (cartTex !== Texture.EMPTY) {
        const cSp = ctx.worldPool.acquire(cartTex);
        resetPooledSprite(cSp);
        cSp.anchor.set(0.5, 0.85);
        cSp.position.set(cx, isV4Mine ? cy : cy + 4);
        cSp.scale.set(isV4Mine ? 1.0 : 0.86);
        cSp.alpha = vis.alpha;
        cSp.zIndex = isoDepth(b.x, b.y, isV4Mine ? 23.8 - vis.railT * 0.6 : 23.6 - vis.railT * 0.4);
      }
      if (vis.oreKey) {
        const oreTex = ctx.sprites.get(vis.oreKey);
        if (oreTex !== Texture.EMPTY) {
          const oSp = ctx.worldPool.acquire(oreTex);
          resetPooledSprite(oSp);
          oSp.anchor.set(0.5, 0.72);
          oSp.position.set(cx, isV4Mine ? cy - 7.5 : cy - 3.5);
          oSp.scale.set(isV4Mine ? 0.74 : 0.76);
          oSp.alpha = vis.alpha;
          oSp.zIndex = isoDepth(b.x, b.y, isV4Mine ? 23.9 - vis.railT * 0.6 : 23.7 - vis.railT * 0.4);
        }
      }
    }
  }

  private renderSawmill(
    ctx: BuildingAnimContext,
    b: BuildingData,
    pos: { x: number; y: number },
    animState: BuildingAnimState,
    nation: SpriteBuildingNation,
    saw: NonNullable<ReturnType<typeof getBuildingAnimSpec>['saw']>,
  ): void {
    // At idle, let the crisp hand-painted base sprite rest naturally with no ghost overlay
    if (!animState.isProducing) return;

    const sawHz = saw.kind === 'circular' ? 14.0 : 8.5;
    const sf = ((Math.floor(ctx.wallElapsed * sawHz + b.index) % 4) + 4) % 4;
    const sawTex = ctx.sprites.get(`${nation}_saw_${sf}`);
    if (sawTex !== Texture.EMPTY) {
      const sSp = ctx.worldPool.acquire(sawTex);
      resetPooledSprite(sSp);
      sSp.position.set(pos.x + saw.x, pos.y + saw.y);
      sSp.scale.set(saw.scale ?? 1.0);
      sSp.zIndex = isoDepth(b.x, b.y, 24.1);
    }
    if (saw.waterwheelX !== undefined && saw.waterwheelY !== undefined && nation === 'vikings') {
      const wf = ((Math.floor(ctx.wallElapsed * 5.2 + b.index) % 4) + 4) % 4;
      const wwTex = ctx.sprites.get(`vikings_waterwheel_${wf}`);
      if (wwTex !== Texture.EMPTY) {
        const wSp = ctx.worldPool.acquire(wwTex);
        resetPooledSprite(wSp);
        wSp.position.set(pos.x + saw.waterwheelX, pos.y + saw.waterwheelY);
        wSp.scale.set(1.0);
        wSp.zIndex = isoDepth(b.x, b.y, 24.2);
      }
    }
    ctx.drawWorkshopFleck(pos.x + saw.x, pos.y + saw.y + 2, 0xdca862, b.index);
  }

  private renderWaterworks(
    ctx: BuildingAnimContext,
    b: BuildingData,
    pos: { x: number; y: number },
    animState: BuildingAnimState,
    spec: ReturnType<typeof getBuildingAnimSpec>,
  ): void {
    const wt = ctx.wallElapsed;
    if (spec.waterSpouts) {
      for (const sp of spec.waterSpouts) {
        if (animState.isProducing) {
          const pf = ((Math.floor(wt * 8.0 + b.index) % 4) + 4) % 4;
          const wpTex = ctx.sprites.get(`water_pour_${pf}`);
          if (wpTex !== Texture.EMPTY) {
            const wSp = ctx.worldPool.acquire(wpTex);
            resetPooledSprite(wSp);
            wSp.anchor.set(0.5, 0.08);
            wSp.position.set(pos.x + sp.x, pos.y + sp.y);
            wSp.scale.set(0.42, Math.max(0.32, sp.dropH / 16));
            wSp.alpha = 0.88;
            wSp.zIndex = isoDepth(b.x, b.y, 24.0);
          }
          for (let r = 0; r < 2; r++) {
            const rp = (wt * 1.45 + r * 0.5 + b.index * 0.13) % 1;
            const ripR = 2.6 + rp * 6.5;
            ctx.fxGfx.ellipse(pos.x + sp.basinX, pos.y + sp.basinY, ripR, ripR * 0.48).stroke({
              color: 0xdaf6ff,
              width: 1.2,
              alpha: 0.65 * (1 - rp),
            });
          }
        } else {
          // Gentle single idle droplet shimmer
          const dp = (wt * 0.65 + b.index * 0.29) % 1;
          ctx.fxGfx.ellipse(pos.x + sp.basinX, pos.y + sp.basinY, 2.2 + dp * 3.5, 1.1 + dp * 1.7).stroke({
            color: 0xdaf6ff,
            width: 0.9,
            alpha: 0.30 * (1 - dp),
          });
        }
      }
    }
    if (spec.well && animState.isProducing) {
      const wellBob = Math.sin(wt * 2.4 + b.index) * spec.well.bobAmp;
      ctx.fxGfx.circle(pos.x + spec.well.x, pos.y + spec.well.y + wellBob, 1.8).fill({ color: 0xc2eeff, alpha: 0.65 });
    }
  }

  private renderRanchLivestock(
    ctx: BuildingAnimContext,
    b: BuildingData,
    pos: { x: number; y: number },
    animState: BuildingAnimState,
    paddock: NonNullable<ReturnType<typeof getBuildingAnimSpec>['paddock']>,
  ): void {
    let track = this.ranchHerds.get(b.index);
    if (!track || track.animals.length !== paddock.activeCount) {
      track = createRanchHerdTrack(b.index, paddock);
      this.ranchHerds.set(b.index, track);
    }

    const species = ranchAnimalSpeciesForBuilding(b.kind);
    const poses = stepRanchHerd(track, ctx.dt, paddock, species, animState.isProducing);

    for (let i = 0; i < poses.length; i++) {
      const a = poses[i];
      const tex = ctx.sprites.get(a.spriteKey);
      if (tex === Texture.EMPTY) continue;

      const z = isoDepth(b.x, b.y, 22.8 + (a.y + 30) * 0.015);
      const sx = a.facingX * paddock.animalScale * a.scaleMul;
      const sy = paddock.animalScale * a.scaleMul;

      const sp = ctx.worldPool.acquire(tex);
      resetPooledSprite(sp);
      sp.anchor.set(0.5, 0.84);
      sp.position.set(pos.x + a.x, pos.y + a.y + a.bobY);
      sp.scale.set(sx, sy);
      sp.rotation = a.rotationRad;
      sp.alpha = a.alpha;
      sp.zIndex = z;

      if (a.nextSpriteKey && a.crossfade > 0.06) {
        const nextTex = ctx.sprites.get(a.nextSpriteKey);
        if (nextTex !== Texture.EMPTY) {
          const nSp = ctx.worldPool.acquire(nextTex);
          resetPooledSprite(nSp);
          nSp.anchor.set(0.5, 0.84);
          nSp.position.set(pos.x + a.x, pos.y + a.y + a.bobY);
          nSp.scale.set(sx, sy);
          nSp.rotation = a.rotationRad;
          nSp.alpha = a.alpha * a.crossfade;
          nSp.zIndex = z + 0.004;
        }
      }
    }
  }

  private renderInputPile(
    ctx: BuildingAnimContext,
    b: BuildingData,
    loop: GameLoop,
    nation: SpriteBuildingNation,
    flagTile: { x: number; y: number },
  ): void {
    const ownerNation = spriteNationKey(loop.seatNations[b.ownerId] ?? nation);
    const inputKinds = isFoodMine(b.kind)
      ? MINE_FOODS
      : b.kind === BuildingType.Barracks
        ? [ResourceType.Weapons]
        : isTowerBuilding(b.kind)
          ? [getMedicineResourceForNation(ownerNation)]
          : buildingInputs(b.kind).map((i) => i.resource);
    if (inputKinds.length === 0) return;

    const queuedInputs: ResourceType[] = [];
    for (const r of inputKinds) {
      const avail = b.inputBuffer[r as number] ?? 0;
      for (let c = 0; c < avail && queuedInputs.length < 8; c++) {
        queuedInputs.push(r);
      }
      if (queuedInputs.length >= 8) break;
    }
    if (queuedInputs.length === 0) return;

    const fElev = getTerrainHeightfield(loop.map).getElevationAt(flagTile.x, flagTile.y);
    const fPos = tileToIso(flagTile.x, flagTile.y, fElev);
    for (let k = 0; k < queuedInputs.length; k++) {
      const slot = getFlagInputWareSlotOffset(k);
      const sp = ctx.worldPool.acquire(ctx.sprites.get(ctx.sprites.wareKey(queuedInputs[k])));
      resetPooledSprite(sp);
      sp.anchor.set(0.5, 0.7);
      sp.scale.set(GROUND_WARE_SCALE);
      sp.position.set(fPos.x + slot.ox, fPos.y + slot.oy);
      sp.zIndex = isoDepth(flagTile.x, flagTile.y, 14.8 + k * 0.08);
    }
  }

  private renderRoofBird(
    ctx: BuildingAnimContext,
    b: BuildingData,
    pos: { x: number; y: number },
    roofRidgeY: number,
    idlePose: BuildingIdlePose,
  ): void {
    const p = idlePose.progress;
    const side = idlePose.side;
    const ridgeY = pos.y + roofRidgeY;
    let bx = pos.x + side * 6;
    let by = ridgeY;
    let wingF = 0;
    let flipX = side < 0 ? 1 : -1;
    let alpha = 1;

    if (p < 0.22) {
      const ap = p / 0.22;
      bx = pos.x + side * (26 - 20 * ap);
      by = ridgeY - (1 - ap) * 18;
      wingF = Math.floor(ctx.simElapsed * 10) & 1;
    } else if (p < 0.78) {
      const pp = (p - 0.22) / 0.56;
      bx = pos.x + side * (6 - pp * 8);
      by = ridgeY - Math.abs(Math.sin(pp * Math.PI * 2)) * 3.5;
      flipX = pp < 0.5 ? -side : side;
    } else {
      const dp = (p - 0.78) / 0.22;
      bx = pos.x - side * (2 + dp * 24);
      by = ridgeY - dp * 20;
      wingF = Math.floor(ctx.simElapsed * 10) & 1;
      flipX = -side;
      alpha = 1 - dp;
    }

    const birdSp = ctx.worldPool.acquire(ctx.sprites.get(`bird_${wingF}`));
    resetPooledSprite(birdSp);
    birdSp.anchor.set(0.5, 0.7);
    birdSp.position.set(bx, by);
    birdSp.scale.set(flipX * 0.30, 0.30);
    birdSp.alpha = alpha;
    birdSp.zIndex = isoDepth(b.x, b.y, 27);
  }

  private renderShoreRipple(
    ctx: BuildingAnimContext,
    b: BuildingData,
    loop: GameLoop,
    t: number,
    alphaMul: number,
  ): void {
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1]]) {
      const wt = loop.map.get(b.x + dx, b.y + dy);
      if (wt && (wt.terrain === Terrain.Water || wt.terrain === Terrain.DeepWater)) {
        const wPos = tileToIso(b.x + dx, b.y + dy, 0);
        const rp = (t * 1.4 + b.index) % 1;
        ctx.fxGfx.ellipse(wPos.x, wPos.y, 4 + rp * 12, 2 + rp * 6).stroke({
          color: 0xd4f4ff,
          width: 1.4,
          alpha: (1 - rp) * alphaMul,
        });
        break;
      }
    }
  }
}
