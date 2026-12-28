/**
 * SCE — Lazy @2x Organic Building Ground-Transition Apron Cache (PixiJS 8)
 *
 * Synthesizes soft feathered biome-matched verge/earth/contact-shadow aprons
 * once per (biome, variant) pair so every building dissolves gently into terrain
 * without bloating atlas WebPs or allocating per-frame Graphics geometry.
 */

import { CanvasSource, Texture } from 'pixi.js';
import {
  evaluateOrganicApronSample,
  getBuildingGroundPalette,
  type BuildingGroundBiome,
} from './IsoBuildingGroundMath';

const APRON_W = 240;
const APRON_H = 140;

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

function grainNoise(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class IsoBuildingGroundCache {
  private cache = new Map<string, Texture>();

  getApron(biome: BuildingGroundBiome, variant: number): Texture {
    const v = variant & 3;
    const key = `${biome}:${v}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const pal = getBuildingGroundPalette(biome);
    const [vr, vg, vb] = hexToRgb(pal.vergeColor);
    const [er, eg, eb] = hexToRgb(pal.earthColor);
    const [sr, sg, sb] = hexToRgb(pal.shadowColor);

    const out = new Uint8ClampedArray(APRON_W * APRON_H * 4);
    const halfW = APRON_W * 0.5;
    const halfH = APRON_H * 0.5;
    const seed = 97 + v * 41;

    for (let py = 0; py < APRON_H; py++) {
      const ny = (py + 0.5 - halfH) / halfH;
      for (let px = 0; px < APRON_W; px++) {
        const nx = (px + 0.5 - halfW) / halfW;
        const s = evaluateOrganicApronSample(nx, ny, v);
        const aVerge = s.verge * pal.vergeAlpha;
        const aEarth = s.earth * pal.earthAlpha;
        const aShadow = s.shadow * pal.shadowAlpha;
        if (aVerge <= 0.004 && aEarth <= 0.004 && aShadow <= 0.004) continue;

        // Subtle deterministic painterly soil/grass grain (±10% luminance)
        const grain = 0.90 + grainNoise(px >> 1, py >> 1, seed) * 0.20;

        // Porter-Duff source-over compositing: verge -> earth -> contact shadow
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;

        if (aVerge > 0.001) {
          r = vr * grain * aVerge;
          g = vg * grain * aVerge;
          b = vb * grain * aVerge;
          a = aVerge;
        }
        if (aEarth > 0.001) {
          const inv = 1 - aEarth;
          r = er * grain * aEarth + r * inv;
          g = eg * grain * aEarth + g * inv;
          b = eb * grain * aEarth + b * inv;
          a = aEarth + a * inv;
        }
        if (aShadow > 0.001) {
          const inv = 1 - aShadow;
          r = sr * aShadow + r * inv;
          g = sg * aShadow + g * inv;
          b = sb * aShadow + b * inv;
          a = aShadow + a * inv;
        }

        const idx = (py * APRON_W + px) * 4;
        if (a > 0.004) {
          out[idx] = Math.min(255, Math.round(r / a));
          out[idx + 1] = Math.min(255, Math.round(g / a));
          out[idx + 2] = Math.min(255, Math.round(b / a));
          out[idx + 3] = Math.min(255, Math.round(a * 255));
        }
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = APRON_W;
    canvas.height = APRON_H;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(new ImageData(out, APRON_W, APRON_H), 0, 0);
    }
    const source = new CanvasSource({
      resource: canvas,
      resolution: 2,
      scaleMode: 'linear',
    });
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
