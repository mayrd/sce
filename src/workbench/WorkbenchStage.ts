/**
 * Studio Asset Pipeline v4 — PixiJS 8 Live Workbench Stage
 *
 * Renders the selected building or settler on real isometric terrain tiles
 * with pan/zoom (`0.38x–2.1x`), 5 inspection modes (`single`, `compare`,
 * `turntable`, `colors10`, `diorama`), socket/anchor overlays, 10 player colors,
 * and instant v4 atlas hot-reload.
 */

import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { PLAYER_COLORS, PLAYER_COLOR_IDS, type SpriteBuildingNation } from '../app/AssetManifest';
import { BuildingType } from '../economy/types';
import { IsoSpriteBank } from '../iso/IsoSpriteBank';
import { getBuildingAnimSpec } from '../iso/BuildingAnimationSpecs';
import { UNIT_WORLD_SCALE } from '../iso/IsoAnimationMath';
import { ISO_HALF_H, ISO_HALF_W, tileToIso } from '../iso/IsoProjection';
import { V4_BUILDING_DOORS, hasV4Building } from '../iso/V4AssetRegistry';

export type WorkbenchMode = 'single' | 'compare' | 'turntable' | 'colors10' | 'diorama';
export type UnitActionName = 'walk' | 'idle' | 'crouch' | 'work' | 'death';

export interface WorkbenchStageState {
  category: 'buildings' | 'units';
  faction: SpriteBuildingNation;
  id: string;
  mode: WorkbenchMode;
  action: UnitActionName;
  dir: 's' | 'se' | 'e' | 'ne' | 'n' | 'nw' | 'w' | 'sw';
  frame: number;
  playing: boolean;
  speed: number;
  constructionPct: number; // 0..100
  producing: boolean;
  showSockets: boolean;
  colorId: number;
  zoom: number;
}

export class WorkbenchStage {
  public readonly sprites = new IsoSpriteBank();
  private app: Application | null = null;
  private world = new Container();
  private terrainLayer = new Container();
  private contentLayer = new Container();
  private overlayGfx = new Graphics();
  private panX = 0;
  private panY = 24;
  private dragging = false;
  private lastPt = { x: 0, y: 0 };
  private elapsed = 0;
  private frameAcc = 0;
  private state: WorkbenchStageState;
  private onFrameTick?: (frame: number) => void;
  private onZoomChange?: (zoom: number) => void;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private cleanupPointer: (() => void) | null = null;

  constructor(
    initial: WorkbenchStageState,
    opts?: { onFrameTick?: (f: number) => void; onZoomChange?: (z: number) => void },
  ) {
    this.state = { ...initial };
    this.onFrameTick = opts?.onFrameTick;
    this.onZoomChange = opts?.onZoomChange;
  }

  async mount(canvas: HTMLCanvasElement): Promise<void> {
    const app = new Application();
    await app.init({
      canvas,
      resizeTo: canvas.parentElement ?? undefined,
      backgroundColor: 0x26341f,
      antialias: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      autoDensity: true,
    });
    if (this.disposed) {
      app.destroy(false, { children: true });
      return;
    }
    await this.sprites.load(['romans']);
    if (this.disposed) {
      app.destroy(false, { children: true });
      return;
    }
    this.app = app;

    this.world.addChild(this.terrainLayer);
    this.world.addChild(this.contentLayer);
    this.world.addChild(this.overlayGfx);
    app.stage.addChild(this.world);

    this.buildTerrainGrid();
    this.bindPointer(canvas);
    if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.app && !this.disposed) {
          this.app.resize();
          this.redraw();
        }
      });
      this.resizeObserver.observe(canvas.parentElement);
    }
    this.redraw();

    app.ticker.add((ticker) => {
      const dt = ticker.deltaMS / 1000;
      this.elapsed += dt;
      if (this.state.playing) {
        const fps = this.state.category === 'units'
          ? (this.state.action === 'walk' ? 10 : this.state.action === 'idle' ? 2.5 : 6)
          : 5;
        this.frameAcc += dt * fps * this.state.speed;
        const maxF = this.getMaxFrames();
        if (this.frameAcc >= 1) {
          const step = Math.floor(this.frameAcc);
          this.frameAcc -= step;
          this.state.frame = (this.state.frame + step) % Math.max(1, maxF);
          this.onFrameTick?.(this.state.frame);
        }
      }
      this.redraw();
    });
  }

  public getMaxFrames(): number {
    if (this.state.category === 'buildings') return 8;
    if (this.state.action === 'walk') return 12;
    if (this.state.action === 'work') return 8;
    if (this.state.action === 'death') return 6;
    return 4;
  }

  public setState(patch: Partial<WorkbenchStageState>): void {
    const viewChanged =
      (patch.mode !== undefined && patch.mode !== this.state.mode) ||
      (patch.category !== undefined && patch.category !== this.state.category) ||
      (patch.id !== undefined && patch.id !== this.state.id);
    Object.assign(this.state, patch);
    if (viewChanged) {
      this.panX = 0;
      this.panY = 24;
    }
    this.redraw();
  }

  public async reloadFaction(faction: SpriteBuildingNation, cacheBust: number): Promise<void> {
    await this.sprites.reloadV4Faction(faction, cacheBust);
    this.redraw();
  }

  public dispose(): void {
    this.disposed = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.cleanupPointer?.();
    this.cleanupPointer = null;
    this.app?.destroy(false, { children: true });
    this.app = null;
  }

  private bindPointer(canvas: HTMLCanvasElement): void {
    this.cleanupPointer?.();
    const onDown = (e: PointerEvent) => {
      this.dragging = true;
      this.lastPt = { x: e.clientX, y: e.clientY };
    };
    const onMove = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.panX += e.clientX - this.lastPt.x;
      this.panY += e.clientY - this.lastPt.y;
      this.lastPt = { x: e.clientX, y: e.clientY };
    };
    const onUp = () => {
      this.dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const next = Math.max(0.38, Math.min(2.6, this.state.zoom * (e.deltaY < 0 ? 1.12 : 0.9)));
      this.state.zoom = Math.round(next * 100) / 100;
      this.onZoomChange?.(this.state.zoom);
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    this.cleanupPointer = () => {
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }

  private buildTerrainGrid(): void {
    this.terrainLayer.removeChildren();
    for (let ty = -5; ty <= 5; ty++) {
      for (let tx = -5; tx <= 5; tx++) {
        const isRoad = ty === 0 && tx >= -4 && tx <= 4;
        const key = isRoad ? 'road_stone' : `grass_${((ty % 4) + 4) % 4 * 4 + ((tx % 4) + 4) % 4}`;
        const tex = this.sprites.has(key) ? this.sprites.get(key) : this.sprites.get('grass_0');
        const sp = new Sprite(tex);
        sp.anchor.set(0.5, 0.375);
        const p = tileToIso(tx, ty, 0);
        sp.position.set(p.x, p.y);
        this.terrainLayer.addChild(sp);
      }
    }
  }

  private clearContent(): void {
    for (const c of this.contentLayer.removeChildren()) {
      c.destroy();
    }
    this.overlayGfx.clear();
  }

  private resolveDirAndMirror(dir: WorkbenchStageState['dir']): { cdir: 's' | 'se' | 'e' | 'ne' | 'n'; mirror: boolean } {
    if (dir === 'sw') return { cdir: 'se', mirror: true };
    if (dir === 'w') return { cdir: 'e', mirror: true };
    if (dir === 'nw') return { cdir: 'ne', mirror: true };
    return { cdir: dir, mirror: false };
  }

  private resolveActionTex(legacy: boolean, dirOverride?: WorkbenchStageState['dir'], frameOverride?: number): { base: Texture; tunic: Texture; mirror: boolean } {
    const { faction, id, action } = this.state;
    const { cdir, mirror } = this.resolveDirAndMirror(dirOverride ?? this.state.dir);
    const fr = frameOverride ?? this.state.frame;
    const dir4: 'se' | 'ne' = cdir === 'ne' || cdir === 'n' ? 'ne' : 'se';

    let baseKey = '';
    if (legacy) {
      if (action === 'walk') baseKey = `${faction}_${id}_walk_${cdir}_${fr % 12}`;
      else if (action === 'work') baseKey = `${faction}_${id}_work_${fr % 6}`;
      else if (action === 'crouch') baseKey = `${faction}_${id}_crouch_${dir4 === 'ne' ? 'back' : 'front'}_${fr % 4}`;
      else baseKey = `${faction}_${id}_idle_${dir4 === 'ne' ? 'back' : 'front'}_${fr % 2}`;
      return {
        base: this.sprites.getLegacy(baseKey),
        tunic: this.sprites.getLegacy(`${baseKey}_tunic`),
        mirror,
      };
    }

    if (action === 'walk') baseKey = `${faction}_${id}_walk_${cdir}_${fr % 12}`;
    else if (action === 'work') baseKey = `${faction}_${id}_work_${dir4}_${fr % 8}`;
    else if (action === 'death') baseKey = `${faction}_${id}_death_${dir4}_${fr % 6}`;
    else baseKey = `${faction}_${id}_${action}_${dir4}_${fr % 4}`;

    if (!this.sprites.has(baseKey)) {
      baseKey = `${faction}_${id}_walk_${cdir}_${fr % 12}`;
    }
    return {
      base: this.sprites.get(baseKey),
      tunic: this.sprites.get(`${baseKey}_tunic`),
      mirror,
    };
  }

  private drawUnitAt(x: number, y: number, colorHexNum: number, scaleMul: number, legacy: boolean, dir?: WorkbenchStageState['dir'], frame?: number): void {
    const { base, tunic, mirror } = this.resolveActionTex(legacy, dir, frame);
    const sc = UNIT_WORLD_SCALE * scaleMul;
    const bSp = new Sprite(base);
    bSp.anchor.set(0.5, 0.89);
    bSp.position.set(x, y);
    bSp.scale.set((mirror ? -1 : 1) * sc, sc);
    this.contentLayer.addChild(bSp);

    if (tunic !== Texture.EMPTY) {
      const tSp = new Sprite(tunic);
      tSp.anchor.set(0.5, 0.89);
      tSp.position.set(x, y);
      tSp.scale.set((mirror ? -1 : 1) * sc, sc);
      tSp.tint = colorHexNum;
      this.contentLayer.addChild(tSp);
    }

    if (this.state.showSockets) {
      this.overlayGfx.circle(x, y, 2.5).fill({ color: 0x00ff88 });
      this.overlayGfx.ellipse(x, y, 10 * scaleMul, 5 * scaleMul).stroke({ color: 0x56d8ff, width: 1 });
    }
  }

  private drawBuildingAt(x: number, y: number, legacy: boolean, showLabel?: string): void {
    const key = `${this.state.faction}_${this.state.id}`;
    const pct = this.state.constructionPct;
    let tex = legacy ? this.sprites.getLegacy(key) : this.sprites.get(key);
    if (!legacy && pct < 100) {
      const st = pct < 34 ? 1 : pct < 67 ? 2 : 3;
      const sk = `${key}_build_${st}`;
      if (this.sprites.has(sk)) tex = this.sprites.get(sk);
    }
    const bSp = new Sprite(tex);
    bSp.anchor.set(0.5, this.state.id.startsWith('decor_') ? 0.80 : 0.78);
    bSp.position.set(x, y);
    this.contentLayer.addChild(bSp);

    // Live mechanisms when finished & producing (exact 3D-projected sockets!)
    if (!legacy && pct >= 100 && this.state.producing) {
      const f8 = Math.floor(this.elapsed * 4) % 8;
      if (this.state.id === 'mill') {
        const spec = getBuildingAnimSpec(BuildingType.Mill, this.state.faction);
        const blKey = `${this.state.faction}_mill_blades_${f8}`;
        if (this.sprites.has(blKey) && spec.millHub) {
          const blSp = new Sprite(this.sprites.get(blKey));
          blSp.anchor.set(0.5, 0.5);
          blSp.position.set(x + spec.millHub.x, y + spec.millHub.y);
          this.contentLayer.addChild(blSp);
        }
      } else if (this.state.id === 'sawmill') {
        const spec = getBuildingAnimSpec(BuildingType.Sawmill, this.state.faction);
        const sKey = `${this.state.faction}_saw_${Math.floor(this.elapsed * 10) % 4}`;
        if (this.sprites.has(sKey) && spec.saw) {
          const sSp = new Sprite(this.sprites.get(sKey));
          sSp.anchor.set(0.5, 0.5);
          sSp.position.set(x + spec.saw.x, y + spec.saw.y);
          this.contentLayer.addChild(sSp);
        }
      } else if (this.state.id === 'bakery') {
        const spec = getBuildingAnimSpec(BuildingType.Bakery, this.state.faction);
        const fiKey = `${this.state.faction}_bakery_fire_${Math.floor(this.elapsed * 6) % 4}`;
        const fs = spec.fires?.[0];
        if (this.sprites.has(fiKey) && fs) {
          const fSp = new Sprite(this.sprites.get(fiKey));
          fSp.anchor.set(0.5, 0.5);
          fSp.position.set(x + fs.x, y + fs.y);
          fSp.scale.set(fs.scale);
          this.contentLayer.addChild(fSp);
        }
      } else if (this.state.id === 'mine') {
        const spec = getBuildingAnimSpec(BuildingType.Mine, this.state.faction);
        const rail = spec.mineRail;
        if (rail) {
          const mfKey = `${this.state.faction}_mine_fire_${Math.floor(this.elapsed * 6) % 4}`;
          if (this.sprites.has(mfKey)) {
            const mfSp = new Sprite(this.sprites.get(mfKey));
            mfSp.anchor.set(0.5, 0.5);
            mfSp.position.set(x + rail.fireX, y + rail.fireY);
            mfSp.alpha = 0.86;
            this.contentLayer.addChild(mfSp);
          }
          const mcKey = `${this.state.faction}_minecart_${Math.floor(this.elapsed * 8) % 2}`;
          if (this.sprites.has(mcKey)) {
            const isV4Mine = hasV4Building(`${this.state.faction}_mine`);
            const railT = 0.5 - 0.5 * Math.cos(this.elapsed * 1.6);
            const cx = x + rail.outerX + (rail.archX - rail.outerX) * railT;
            const cy = y + rail.outerY + (rail.archY - rail.outerY) * railT;
            const cSp = new Sprite(this.sprites.get(mcKey));
            cSp.anchor.set(0.5, 0.85);
            cSp.position.set(cx, isV4Mine ? cy : cy + 4);
            cSp.scale.set(isV4Mine ? 1.0 : 0.86);
            this.contentLayer.addChild(cSp);
          }
        }
      }
    }

    if (this.state.showSockets) {
      this.overlayGfx.poly([x, y - ISO_HALF_H, x + ISO_HALF_W, y, x, y + ISO_HALF_H, x - ISO_HALF_W, y]).stroke({ color: 0xffd25a, width: 1.5, alpha: 0.7 });
      this.overlayGfx.circle(x, y, 3).fill({ color: 0x00ff88 });
      const door = V4_BUILDING_DOORS[key];
      if (door) {
        const dx = x + door.x;
        const dy = y + door.y;
        const dw = door.w ?? 8;
        const dh = door.h ?? 12;
        const halfW = dw * 0.5;
        const slope = door.side === 'se' ? -0.5 : 0.5;
        const jambH = dh * 0.72;
        const archH = dh - jambH;
        const pts: number[] = [dx - halfW, dy - slope * halfW];
        for (let i = 0; i <= 6; i++) {
          const a = Math.PI - (i / 6) * Math.PI;
          const ox = Math.cos(a) * halfW;
          pts.push(dx + ox, dy + slope * ox - jambH - Math.sin(a) * archH);
        }
        pts.push(dx + halfW, dy + slope * halfW);
        this.overlayGfx.poly(pts, true).stroke({ color: 0x4ea1ff, width: 1.4, alpha: 0.92 });
        this.overlayGfx.circle(dx, dy, 2.8).fill({ color: 0x4ea1ff });
      }
    }
    if (showLabel) {
      const lbl = new Text({ text: showLabel, style: { fill: 0xf4e8c4, fontSize: 12, fontWeight: '600' } });
      lbl.anchor.set(0.5, 0);
      lbl.position.set(x, y + 26);
      this.contentLayer.addChild(lbl);
    }
  }

  private redraw(): void {
    if (!this.app) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    this.world.position.set(w * 0.5 + this.panX, h * 0.55 + this.panY);
    this.world.scale.set(this.state.zoom);
    this.clearContent();

    const pColor = (PLAYER_COLORS[this.state.colorId as 1] ?? PLAYER_COLORS[1]).num;
    const { mode, category } = this.state;

    if (mode === 'compare') {
      if (category === 'buildings') {
        this.drawBuildingAt(-105, 0, true, 'Legacy 2D');
        this.drawBuildingAt(105, 0, false, 'New 3D v4 (@3x)');
      } else {
        this.drawUnitAt(-58, 12, pColor, 2.2, true);
        this.drawUnitAt(58, 12, pColor, 2.2, false);
        const l1 = new Text({ text: 'Legacy 2D', style: { fill: 0xdfd3b8, fontSize: 11 } });
        l1.anchor.set(0.5, 0); l1.position.set(-58, 22);
        const l2 = new Text({ text: 'New 3D v4 (@3x)', style: { fill: 0xa9f0a4, fontSize: 11 } });
        l2.anchor.set(0.5, 0); l2.position.set(58, 22);
        this.contentLayer.addChild(l1, l2);
      }
      return;
    }

    if (mode === 'turntable' && category === 'units') {
      const dirs: WorkbenchStageState['dir'][] = ['s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw'];
      dirs.forEach((d, idx) => {
        const ang = (idx / 8) * Math.PI * 2;
        const x = Math.cos(ang) * 98;
        const y = Math.sin(ang) * 44;
        this.drawUnitAt(x, y, pColor, 1.5, false, d);
        const lbl = new Text({ text: d.toUpperCase(), style: { fill: 0xf4e8c4, fontSize: 10 } });
        lbl.anchor.set(0.5, 0); lbl.position.set(x, y + 6);
        this.contentLayer.addChild(lbl);
      });
      return;
    }

    if (mode === 'colors10' && category === 'units') {
      PLAYER_COLOR_IDS.forEach((cid, idx) => {
        const col = idx % 5;
        const row = Math.floor(idx / 5);
        const x = (col - 2) * 56;
        const y = (row - 0.5) * 68 + 14;
        const entry = PLAYER_COLORS[cid];
        this.drawUnitAt(x, y, entry.num, 1.55, false);
        const lbl = new Text({ text: entry.name, style: { fill: entry.num, fontSize: 9, fontWeight: '700' } });
        lbl.anchor.set(0.5, 0); lbl.position.set(x, y + 5);
        this.contentLayer.addChild(lbl);
      });
      return;
    }

    if (mode === 'diorama') {
      if (category === 'buildings') {
        this.drawBuildingAt(0, 0, false);
        this.drawUnitAt(-38, 22, pColor, 1.0, false, 'se');
        this.drawUnitAt(44, 18, PLAYER_COLORS[2].num, 1.0, false, 'sw');
        this.drawUnitAt(0, 38, pColor, 1.0, false, 'e');
      } else {
        this.drawBuildingAt(0, -18, false);
        this.drawUnitAt(0, 26, pColor, 1.0, false);
      }
      return;
    }

    // Default: single live view
    if (category === 'buildings') {
      this.drawBuildingAt(0, 10, false);
    } else {
      this.drawUnitAt(0, 18, pColor, 2.35, false);
    }
  }
}
