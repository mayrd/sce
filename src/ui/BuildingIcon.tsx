/**
 * SCE — Faction-styled painterly building guild-sign icon component.
 * Renders directly from the per-faction 8x5 WebP plaque sprite sheet.
 */

import { getBuildingIconSheetUrl, versionedAssetUrl, type PlayableNation } from '../app/AssetManifest';
import { BuildingType } from '../economy/types';
import type { DecorationTier } from '../game/Decorations';
import {
  BUILDING_ICON_GRID,
  BUILDING_ICON_INDEX,
  resolveBuildingIconId,
  resolveDecorationIconId,
} from './BuildingIconRegistry';

export interface BuildingIconProps {
  kind?: BuildingType;
  decorTier?: DecorationTier;
  nation?: PlayableNation;
  size?: number;
  locked?: boolean;
  className?: string;
  title?: string;
}

export function BuildingIcon({
  kind,
  decorTier,
  nation,
  size,
  locked = false,
  className,
  title,
}: BuildingIconProps) {
  const iconId = decorTier
    ? resolveDecorationIconId(decorTier)
    : kind !== undefined
      ? resolveBuildingIconId(kind, nation)
      : 'residence_s';
  const { col, row } = BUILDING_ICON_INDEX[iconId];
  const { cols, rows } = BUILDING_ICON_GRID;
  const sheetUrl = versionedAssetUrl(getBuildingIconSheetUrl(nation));
  const posX = cols > 1 ? (col / (cols - 1)) * 100 : 0;
  const posY = rows > 1 ? (row / (rows - 1)) * 100 : 0;

  return (
    <span
      class={`m-build-icon${locked ? ' is-locked' : ''}${className ? ` ${className}` : ''}`}
      style={{
        ...(size !== undefined ? { width: `${size}px`, height: `${size}px` } : {}),
        backgroundImage: `url("${sheetUrl}")`,
        backgroundSize: `${cols * 100}% ${rows * 100}%`,
        backgroundPosition: `${posX}% ${posY}%`,
      }}
      title={title}
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
    >
      {locked && (
        <span class="m-build-icon-lock" aria-hidden="true">
          🔒
        </span>
      )}
    </span>
  );
}
