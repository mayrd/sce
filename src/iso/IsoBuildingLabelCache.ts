/**
 * SCE — Lazy @2x Cached Building Type Name Pill Renderer (PixiJS 8)
 *
 * Pre-renders localized medieval name plates once per (BuildingType, Locale)
 * onto offscreen @2x canvases so world-space building labels stay crisp and
 * GPU-batched without per-frame text layout or Graphics allocation.
 */

import { CanvasSource, Texture } from 'pixi.js';
import type { BuildingType } from '../economy/types';
import { tBuildingName } from '../i18n/gameNames';
import type { Locale } from '../i18n/types';

const FONT_SPEC = '700 18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PILL_H = 26;
const PAD_X = 11;
const RADIUS = 12;
const MARGIN = 4;

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class IsoBuildingLabelCache {
  private cache = new Map<string, Texture>();

  getLabel(kind: BuildingType, locale: Locale): Texture {
    const key = `${locale}:${kind}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    if (typeof document === 'undefined') {
      return Texture.EMPTY;
    }

    const text = tBuildingName(kind, locale);
    const canvas = document.createElement('canvas');
    const measureCtx = canvas.getContext('2d');
    if (!measureCtx) {
      return Texture.EMPTY;
    }

    measureCtx.font = FONT_SPEC;
    const textW = Math.ceil(measureCtx.measureText(text).width);
    const pillW = textW + PAD_X * 2;
    const canvasW = pillW + MARGIN * 2;
    const canvasH = PILL_H + MARGIN * 2;

    canvas.width = canvasW;
    canvas.height = canvasH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return Texture.EMPTY;
    }

    const px = MARGIN;
    const py = MARGIN - 1;

    // Soft drop shadow
    drawRoundedRectPath(ctx, px, py + 2, pillW, PILL_H, RADIUS);
    ctx.fillStyle = 'rgba(10, 7, 4, 0.55)';
    ctx.fill();

    // Warm dark medieval slate body + gilded bronze rim
    drawRoundedRectPath(ctx, px, py, pillW, PILL_H, RADIUS);
    ctx.fillStyle = 'rgba(24, 18, 13, 0.84)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(214, 163, 74, 0.72)';
    ctx.stroke();

    // Crisp outlined warm-ivory text
    ctx.font = FONT_SPEC;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = 'rgba(15, 10, 5, 0.88)';
    const tx = canvasW * 0.5;
    const ty = py + PILL_H * 0.5 + 0.5;
    ctx.strokeText(text, tx, ty);
    ctx.fillStyle = '#fff4d8';
    ctx.fillText(text, tx, ty);

    const source = new CanvasSource({ resource: canvas, resolution: 1 });
    const tex = new Texture({ source });
    this.cache.set(key, tex);
    return tex;
  }

  dispose(): void {
    for (const tex of this.cache.values()) {
      tex.destroy(true);
    }
    this.cache.clear();
  }
}
