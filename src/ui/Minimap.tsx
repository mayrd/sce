import { useEffect, useRef } from 'preact/hooks';
import { GameStore } from '../app/GameStore';
import { Terrain } from '../game/types';
import { getPlayerColor } from '../app/AssetManifest';

const TERRAIN_HEX: Record<Terrain, string> = {
  [Terrain.Grass]: '#6ea448',
  [Terrain.Forest]: '#6ea448',
  [Terrain.Mountain]: '#858078',
  [Terrain.Water]: '#3c96c2',
  [Terrain.DeepWater]: '#266a96',
  [Terrain.Desert]: '#d4ba7e',
  [Terrain.Snow]: '#d8e4ee',
  [Terrain.Swamp]: '#526842',
};

export function Minimap({ store }: { store: GameStore }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const draw = () => {
      const canvas = canvasRef.current;
      const data = store.commands?.getMinimapData?.();
      if (!canvas || !data) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cw = canvas.width;
      const ch = canvas.height;
      const sx = cw / data.width;
      const sy = ch / data.height;

      const parseHexRgb = (hex: string): [number, number, number] => {
        const clean = hex.replace('#', '');
        const n = parseInt(clean.slice(0, 6), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      };

      const isMtn = (nx: number, ny: number): boolean => {
        if (nx < 0 || nx >= data.width || ny < 0 || ny >= data.height) return false;
        const nt = data.tiles[ny * data.width + nx]?.terrain;
        return nt === Terrain.Mountain || nt === Terrain.Snow;
      };

      const ownerRgbCache = new Map<number, [number, number, number]>();
      const getOwnerRgb = (ownerId: number): [number, number, number] => {
        let rgb = ownerRgbCache.get(ownerId);
        if (!rgb) {
          rgb = parseHexRgb(getPlayerColor(ownerId, data.seatColors).hex);
          ownerRgbCache.set(ownerId, rgb);
        }
        return rgb;
      };

      const img = ctx.createImageData(cw, ch);
      const px = img.data;
      const baseRgb: Record<Terrain, [number, number, number]> = {
        [Terrain.Grass]: parseHexRgb(TERRAIN_HEX[Terrain.Grass]),
        [Terrain.Forest]: parseHexRgb(TERRAIN_HEX[Terrain.Forest]),
        [Terrain.Mountain]: parseHexRgb(TERRAIN_HEX[Terrain.Mountain]),
        [Terrain.Water]: parseHexRgb(TERRAIN_HEX[Terrain.Water]),
        [Terrain.DeepWater]: parseHexRgb(TERRAIN_HEX[Terrain.DeepWater]),
        [Terrain.Desert]: parseHexRgb(TERRAIN_HEX[Terrain.Desert]),
        [Terrain.Snow]: parseHexRgb(TERRAIN_HEX[Terrain.Snow]),
        [Terrain.Swamp]: parseHexRgb(TERRAIN_HEX[Terrain.Swamp]),
      };

      for (let py = 0; py < ch; py++) {
        const ty = Math.min(data.height - 1, Math.floor((py / ch) * data.height));
        const rowOffset = ty * data.width;
        for (let pxx = 0; pxx < cw; pxx++) {
          const tx = Math.min(data.width - 1, Math.floor((pxx / cw) * data.width));
          const t = data.tiles[rowOffset + tx];
          const off = (py * cw + pxx) * 4;
          if (!t?.explored) {
            px[off] = 14;
            px[off + 1] = 23;
            px[off + 2] = 32;
            px[off + 3] = 255;
            continue;
          }

          let [r, g, b] = baseRgb[t.terrain] ?? baseRgb[Terrain.Grass];
          if (t.terrain === Terrain.Mountain || t.terrain === Terrain.Snow) {
            const nw = (isMtn(tx - 1, ty) ? 1 : 0) + (isMtn(tx, ty - 1) ? 1 : 0);
            const se = (isMtn(tx + 1, ty) ? 1 : 0) + (isMtn(tx, ty + 1) ? 1 : 0);
            if (se > nw) {
              if (t.terrain === Terrain.Snow) {
                r = 236; g = 244; b = 250;
              } else {
                r = 158; g = 152; b = 142;
              }
            } else if (nw > se) {
              if (t.terrain === Terrain.Snow) {
                r = 184; g = 202; b = 216;
              } else {
                r = 107; g = 103; b = 96;
              }
            }
          } else if (t.hasTree) {
            r = 57; g = 111; b = 48;
          } else if (t.terrain === Terrain.Grass || t.terrain === Terrain.Forest) {
            const adjMtn =
              (isMtn(tx - 1, ty) ? 1 : 0) +
              (isMtn(tx + 1, ty) ? 1 : 0) +
              (isMtn(tx, ty - 1) ? 1 : 0) +
              (isMtn(tx, ty + 1) ? 1 : 0);
            if (adjMtn >= 2) {
              r = 125; g = 146; b = 92;
            }
          }

          if (t.territory > 0) {
            const [tr, tg, tb] = getOwnerRgb(t.territory);
            r = Math.round(r * 0.67 + tr * 0.33);
            g = Math.round(g * 0.67 + tg * 0.33);
            b = Math.round(b * 0.67 + tb * 0.33);
          }

          if (!t.visible) {
            r = Math.round(r * 0.58 + 12 * 0.42);
            g = Math.round(g * 0.58 + 20 * 0.42);
            b = Math.round(b * 0.58 + 30 * 0.42);
          }

          px[off] = r;
          px[off + 1] = g;
          px[off + 2] = b;
          px[off + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);

      for (const b of data.buildings) {
        ctx.fillStyle = getPlayerColor(b.ownerId, data.seatColors).hex;
        const sz = b.isCastle ? 5 : 3;
        ctx.fillRect(b.x * sx - sz / 2, b.y * sy - sz / 2, sz, sz);
      }
      for (const u of data.units) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(u.x * sx - 1, u.y * sy - 1, 2, 2);
      }

      if (data.portalGate) {
        const gx = data.portalGate.x * sx;
        const gy = data.portalGate.y * sy;
        const pulse = 5.5 + Math.sin(Date.now() * 0.006) * 1.6;
        const isEnemy = data.portalGate.ownerId !== 0 && !data.portalGate.captured;
        if (isEnemy) {
          ctx.strokeStyle = '#ff5a4a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(gx, gy, pulse + 2, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = '#ffd859';
        ctx.strokeStyle = '#1c1810';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(gx, gy - pulse);
        ctx.lineTo(gx + pulse, gy);
        ctx.lineTo(gx, gy + pulse);
        ctx.lineTo(gx - pulse, gy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      if (data.pings && data.pings.length > 0) {
        for (const p of data.pings) {
          const pxPos = p.x * sx;
          const pyPos = p.y * sy;
          const pulse = (p.age * 2.2) % 1;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pxPos, pyPos, 3 + pulse * 10, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(pxPos, pyPos, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Camera crosshair scaled proportionally to map dimensions
      const boxW = Math.max(8, Math.min(22, Math.round((20 * 72) / data.width)));
      const boxH = Math.max(10, Math.min(26, Math.round((24 * 72) / data.height)));
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(data.cameraTile.x * sx - boxW / 2, data.cameraTile.y * sy - boxH / 2, boxW, boxH);
    };

    draw();
    const id = setInterval(draw, 350);
    return () => clearInterval(id);
  }, [store]);

  const jumpFromPointer = (e: PointerEvent) => {
    const canvas = canvasRef.current;
    const data = store.commands?.getMinimapData?.();
    if (!canvas || !data) return;
    const rect = canvas.getBoundingClientRect();
    const tx = Math.max(0, Math.min(data.width - 1, ((e.clientX - rect.left) / rect.width) * data.width));
    const ty = Math.max(0, Math.min(data.height - 1, ((e.clientY - rect.top) / rect.height) * data.height));
    store.commands.focusTile(tx, ty);
  };

  return (
    <canvas
      ref={canvasRef}
      width={180}
      height={180}
      class="m-minimap-canvas"
      onPointerDown={(e) => {
        dragging.current = true;
        jumpFromPointer(e);
      }}
      onPointerMove={(e) => {
        if (dragging.current) jumpFromPointer(e);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerLeave={() => {
        dragging.current = false;
      }}
    />
  );
}
