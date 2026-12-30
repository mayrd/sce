/**
 * SCE — Lazy @3x Cached Boxless Building Type Label Renderer (PixiJS 8)
 *
 * Pre-renders compact, boxless outlined building type names once per
 * (BuildingType, Locale) onto transparent offscreen @3x canvases so
 * world-space labels stay razor-sharp and unobtrusive without background pills.
 */

import { CanvasSource, Texture } from 'pixi.js';
import type { BuildingType } from '../economy/types';
import { tBuildingName } from '../i18n/gameNames';
import type { Locale } from '../i18n/types';

export type BuildingLabelSize = 'small' | 'large';

export const BUILDING_LABEL_STYLES = {
  small: {
    fontPx: 16,
    resolution: 3,
    padX: 8,
    canvasH: 26,
    lineWidth: 3.6,
    shadowBlur: 3,
    shadowOffsetY: 1.5,
    hasBackgroundBox: false,
  },
  large: {
    fontPx: 27,
    resolution: 3,
    padX: 12,
    canvasH: 40,
    lineWidth: 5.2,
    shadowBlur: 4,
    shadowOffsetY: 2.0,
    hasBackgroundBox: false,
  },
} as const;

export const BUILDING_LABEL_STYLE = BUILDING_LABEL_STYLES.small;

export class IsoBuildingLabelCache {
  private cache = new Map<string, Texture>();

  getLabel(kind: BuildingType, locale: Locale, size: BuildingLabelSize = 'small'): Texture {
    const key = `${locale}:${size}:${kind}`;
    const existing = this.cache.get(key);
    if (existing && !existing.destroyed && existing.source) return existing;

    if (typeof document === 'undefined') {
      return Texture.EMPTY;
    }

    const style = BUILDING_LABEL_STYLES[size];
    const fontSpec = `700 ${style.fontPx}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

    const text = tBuildingName(kind, locale);
    const canvas = document.createElement('canvas');
    const measureCtx = canvas.getContext('2d');
    if (!measureCtx) {
      return Texture.EMPTY;
    }

    measureCtx.font = fontSpec;
    const textW = Math.ceil(measureCtx.measureText(text).width);
    const canvasW = textW + style.padX * 2;
    const canvasH = style.canvasH;

    canvas.width = canvasW;
    canvas.height = canvasH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return Texture.EMPTY;
    }

    // Crisp boxless warm-ivory text with dark outline & subtle drop shadow
    ctx.font = fontSpec;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = style.lineWidth;
    ctx.strokeStyle = 'rgba(12, 8, 4, 0.92)';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = style.shadowBlur;
    ctx.shadowOffsetY = style.shadowOffsetY;

    const tx = canvasW * 0.5;
    const ty = canvasH * 0.5;
    ctx.strokeText(text, tx, ty);

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#fff6df';
    ctx.fillText(text, tx, ty);

    const source = new CanvasSource({
      resource: canvas,
      resolution: style.resolution,
      scaleMode: 'linear',
    });
    const tex = new Texture({ source });
    this.cache.set(key, tex);
    return tex;
  }

  dispose(): void {
    for (const tex of this.cache.values()) {
      if (!tex.destroyed) tex.destroy(true);
    }
    this.cache.clear();
  }
}
