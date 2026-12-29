/**
 * SCE — Faction-styled painterly 5-tier soldier portrait component.
 * Renders directly from the per-faction 5×2 WebP soldier portrait sprite sheet.
 */

import { getSoldierPortraitSheetUrl, versionedAssetUrl, type PlayableNation } from '../app/AssetManifest';

export interface SoldierPortraitProps {
  kind: 'swordsman' | 'bowman' | 'archer';
  rank: number;
  nation?: PlayableNation;
  size?: number;
  className?: string;
  title?: string;
}

export function SoldierPortrait({
  kind,
  rank,
  nation,
  size = 28,
  className,
  title,
}: SoldierPortraitProps) {
  const clampedRank = Number.isFinite(rank) ? Math.max(0, Math.min(4, Math.floor(rank))) : 0;
  const col = clampedRank;
  const row = kind === 'swordsman' ? 0 : 1;
  const cols = 5;
  const rows = 2;
  const sheetUrl = versionedAssetUrl(getSoldierPortraitSheetUrl(nation));
  const posX = cols > 1 ? (col / (cols - 1)) * 100 : 0;
  const posY = rows > 1 ? (row / (rows - 1)) * 100 : 0;

  return (
    <span
      class={`m-soldier-portrait m-soldier-tier-${clampedRank}${className ? ` ${className}` : ''}`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        backgroundImage: `url("${sheetUrl}")`,
        backgroundSize: `${cols * 100}% ${rows * 100}%`,
        backgroundPosition: `${posX}% ${posY}%`,
      }}
      title={title}
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
    />
  );
}
