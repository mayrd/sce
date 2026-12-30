/**
 * S4WN — Handcrafted medieval inline SVG icons & heraldic faction emblems.
 * Zero external fetches; every icon carries aria-hidden="true" so accessible
 * button names remain clean localized text.
 */

import { FACTION_EMBLEM_ASSETS, versionedAssetUrl } from '../app/AssetManifest';
import type { CouchNation } from '../game/CouchMatchSetup';

export interface IconProps {
  size?: number;
}

/** Burnished-gold heraldic shield crest with a crenelated keep silhouette. */
export function CrestLogoIcon({ size = 38 }: IconProps) {
  return (
    <svg
      class="m-svg-crest"
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="s4-crest-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fff0bc" />
          <stop offset="50%" stop-color="#dfa43a" />
          <stop offset="100%" stop-color="#8a5a14" />
        </linearGradient>
        <linearGradient id="s4-crest-field" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#5d251e" />
          <stop offset="100%" stop-color="#2b120e" />
        </linearGradient>
      </defs>
      <path
        d="M20 2.5 L34.5 7.5 V19.5 C34.5 28.5 27.6 34.4 20 37.6 C12.4 34.4 5.5 28.5 5.5 19.5 V7.5 Z"
        fill="url(#s4-crest-rim)"
        stroke="#24160a"
        stroke-width="1.3"
      />
      <path
        d="M20 5.4 L31.6 9.4 V19.3 C31.6 26.6 26 31.6 20 34.4 C14 31.6 8.4 26.6 8.4 19.3 V9.4 Z"
        fill="url(#s4-crest-field)"
        stroke="#634014"
        stroke-width="0.9"
      />
      {/* Crenelated tower keep */}
      <path
        d="M13 26.5 V16 H15.2 V13.5 H17.4 V16 H18.9 V13.5 H21.1 V16 H22.6 V13.5 H24.8 V16 H27 V26.5 Z"
        fill="url(#s4-crest-rim)"
        stroke="#362109"
        stroke-width="0.9"
        stroke-linejoin="round"
      />
      <path d="M17.5 26.5 V21.8 C17.5 20.4 18.6 19.4 20 19.4 C21.4 19.4 22.5 20.4 22.5 21.8 V26.5 Z" fill="#2b120e" />
      <rect x="12" y="26.2" width="16" height="2" rx="0.8" fill="#f3cd70" />
    </svg>
  );
}

/** Hand-painted medieval heraldic nation emblem for Solo/Couch menu & standings. */
export function FactionEmblem({
  nation,
  size = 44,
}: {
  nation: CouchNation;
  size?: number;
}) {
  const src = versionedAssetUrl(
    FACTION_EMBLEM_ASSETS[nation] ?? FACTION_EMBLEM_ASSETS.romans,
  );
  return (
    <img
      class="m-faction-emblem"
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      decoding="async"
      draggable={false}
    />
  );
}

export function CastleIcon({ size = 16 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 20 V9 H6.5 V6 H9 V9 H10.7 V6 H13.3 V9 H15 V6 H17.5 V9 H20 V20 Z" fill="currentColor" fill-opacity="0.16" />
      <path d="M9.8 20 V15.2 C9.8 13.9 10.8 13 12 13 C13.2 13 14.2 13.9 14.2 15.2 V20" />
      <path d="M3 20 H21" />
    </svg>
  );
}

export function ScrollMapIcon({ size = 16 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 5.5 C5 4.4 5.9 3.5 7 3.5 H17 C18.1 3.5 19 4.4 19 5.5 V18.5 C19 19.6 18.1 20.5 17 20.5 H7 C5.9 20.5 5 19.6 5 18.5 Z" fill="currentColor" fill-opacity="0.14" />
      <path d="M8.5 8.5 H15.5 M8.5 12 H15.5 M8.5 15.5 H12.5" />
      <circle cx="15" cy="15.8" r="1.4" fill="currentColor" />
    </svg>
  );
}

export function CouchShieldsIcon({ size = 16 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M9 4 L15 6.2 V11.4 C15 15.4 12.4 18.1 9 19.5 C5.6 18.1 3 15.4 3 11.4 V6.2 Z" fill="currentColor" fill-opacity="0.16" />
      <path d="M15 4.5 L21 6.7 V11.8 C21 15.6 18.5 18.2 15.4 19.6" />
      <path d="M9 7.8 V15.2 M6.4 10.6 H11.6" stroke-width="1.5" />
    </svg>
  );
}

export function PlayIcon({ size = 15 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M6.5 4.8 C6.5 3.9 7.5 3.3 8.3 3.8 L19.2 11.1 C19.9 11.5 19.9 12.5 19.2 12.9 L8.3 20.2 C7.5 20.7 6.5 20.1 6.5 19.2 Z" />
    </svg>
  );
}

export function SaveIcon({ size = 15 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 4 H16.5 L20 7.5 V19 C20 19.8 19.3 20.5 18.5 20.5 H5.5 C4.7 20.5 4 19.8 4 19 V5.5 C4 4.7 4.7 4 5.5 4 Z" fill="currentColor" fill-opacity="0.14" />
      <path d="M8 4 V9 H15 V4" />
      <rect x="7.5" y="13.5" width="9" height="7" rx="0.8" />
    </svg>
  );
}

export function VolumeOnIcon({ size = 15 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M11 5.5 L6.8 9 H4 V15 H6.8 L11 18.5 Z" fill="currentColor" fill-opacity="0.2" />
      <path d="M15.2 9.2 C16.6 10.7 16.6 13.3 15.2 14.8" />
      <path d="M17.8 6.8 C20.6 9.6 20.6 14.4 17.8 17.2" />
    </svg>
  );
}

export function VolumeOffIcon({ size = 15 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M11 5.5 L6.8 9 H4 V15 H6.8 L11 18.5 Z" fill="currentColor" fill-opacity="0.2" />
      <path d="M15.5 9.5 L20.5 14.5 M20.5 9.5 L15.5 14.5" />
    </svg>
  );
}

export function MusicNoteIcon({ size = 15 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M9.5 17.5 V6.2 L18.5 4.4 V15.7" />
      <circle cx="7.2" cy="17.8" r="2.5" fill="currentColor" fill-opacity="0.25" />
      <circle cx="16.2" cy="16" r="2.5" fill="currentColor" fill-opacity="0.25" />
    </svg>
  );
}

export function SkipNextIcon({ size = 14 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M5 5.2 L15.2 12 L5 18.8 Z" />
      <rect x="17" y="5.5" width="2.4" height="13" rx="0.8" />
    </svg>
  );
}

export function TrophyIcon({ size = 32 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M9 5 H23 V12.5 C23 16.9 19.9 20.2 16 20.2 C12.1 20.2 9 16.9 9 12.5 Z" fill="#f2c459" stroke="#5f3b0c" stroke-width="1.6" stroke-linejoin="round" />
      <path d="M9 8 H5.5 C5.5 12 7 14 9 14.5 M23 8 H26.5 C26.5 12 25 14 23 14.5" stroke="#e4aa3c" stroke-width="1.9" stroke-linecap="round" />
      <path d="M16 20.2 V24.5 M11 26.8 H21 L19.6 24.2 H12.4 Z" fill="#e4aa3c" stroke="#5f3b0c" stroke-width="1.5" stroke-linejoin="round" />
      <path d="M12.5 8.6 V13" stroke="#fff4cc" stroke-width="1.4" stroke-linecap="round" opacity="0.8" />
    </svg>
  );
}

export function CrossedSwordsIcon({ size = 32 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M6.5 25.5 L23 9 L25.5 6.5" stroke="#e5b8b0" />
      <path d="M25.5 25.5 L9 9 L6.5 6.5" stroke="#e5b8b0" />
      <path d="M7.5 19.5 L12.5 24.5 M24.5 19.5 L19.5 24.5" stroke="#d9a03b" stroke-width="2.4" />
      <path d="M5.5 26.5 L8.8 23.2 M26.5 26.5 L23.2 23.2" stroke="#8a5a14" stroke-width="2.6" />
    </svg>
  );
}

export function CloseIcon({ size = 16 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
      <path d="M6.5 6.5 L17.5 17.5 M17.5 6.5 L6.5 17.5" />
    </svg>
  );
}

export function GearIcon({ size = 18 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" fill="currentColor" fill-opacity="0.18" />
      <path d="M12 2.8 V5.2 M12 18.8 V21.2 M2.8 12 H5.2 M18.8 12 H21.2 M5.5 5.5 L7.2 7.2 M16.8 16.8 L18.5 18.5 M18.5 5.5 L16.8 7.2 M7.2 16.8 L5.5 18.5" />
      <circle cx="12" cy="12" r="6.8" />
    </svg>
  );
}

/* ── Bottom Dock Icons (20×20 uniform stroke weight) ──────────────── */

export function BuildHammerIcon({ size = 20 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M13.6 5.2 L18.8 10.4 L16 13.2 L10.8 8 Z" fill="currentColor" fill-opacity="0.2" />
      <path d="M11.6 10.2 L4.5 17.3 C3.9 17.9 3.9 18.9 4.5 19.5 C5.1 20.1 6.1 20.1 6.7 19.5 L13.8 12.4" />
      <path d="M16 4.5 L19.5 8" />
    </svg>
  );
}

export function SettlersGroupIcon({ size = 20 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="9.2" cy="8.2" r="3" fill="currentColor" fill-opacity="0.18" />
      <path d="M3.8 19 C4.1 15.2 6.3 13.2 9.2 13.2 C12.1 13.2 14.3 15.2 14.6 19" />
      <circle cx="16.2" cy="9.4" r="2.3" />
      <path d="M15.8 13.9 C18 14.1 19.7 15.6 20.2 18.5" />
    </svg>
  );
}

export function GoodsCrateIcon({ size = 20 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 8.5 L12 4.5 L20 8.5 V16.2 L12 20.2 L4 16.2 Z" fill="currentColor" fill-opacity="0.16" />
      <path d="M4 8.5 L12 12.5 L20 8.5 M12 12.5 V20.2" />
      <path d="M8 6.5 L16 10.5" />
    </svg>
  );
}

export function ArmySwordIcon({ size = 20 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5.5 18.5 L17 7 L19.5 4.5 L17 4.5 L14.5 7 L6.5 15" fill="currentColor" fill-opacity="0.18" />
      <path d="M18.5 18.5 L7 7 L4.5 4.5" />
      <path d="M5 14 L10 19 M19 14 L14 19" />
      <path d="M4 20 L6.5 17.5 M20 20 L17.5 17.5" />
    </svg>
  );
}

export function CompassMapIcon({ size = 20 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8.4" fill="currentColor" fill-opacity="0.14" />
      <polygon points="15.8,8.2 13.4,13.4 8.2,15.8 10.6,10.6" fill="currentColor" fill-opacity="0.35" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
    </svg>
  );
}

export function ChronicleScrollIcon({ size = 20 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M6.5 4.5 H18.5 C19.6 4.5 20.5 5.4 20.5 6.5 C20.5 7.6 19.6 8.5 18.5 8.5 H6.5 C5.4 8.5 4.5 7.6 4.5 6.5 C4.5 5.4 5.4 4.5 6.5 4.5 Z" fill="currentColor" fill-opacity="0.2" />
      <path d="M6.5 8.5 V17.5 C6.5 18.6 5.6 19.5 4.5 19.5 H16.5 C17.6 19.5 18.5 18.6 18.5 17.5 V8.5" fill="currentColor" fill-opacity="0.14" />
      <path d="M9.5 11.8 H15.5 M9.5 15 H13.8" />
    </svg>
  );
}

/** 5-tier heraldic soldier rank badge (Stufe 1..5: Iron -> Bronze -> Silver -> Gold -> Royal Crown). */
export function RankBadge({ rank, size = 18 }: { rank: number; size?: number }) {
  const r = Math.max(0, Math.min(4, Math.floor(rank)));
  if (r === 0) {
    return (
      <svg class={`m-rank-badge is-r${r}`} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3 L19 6 V12 C19 16.5 16 19.6 12 21.5 C8 19.6 5 16.5 5 12 V6 Z" fill="#6b7684" stroke="#252c33" stroke-width="1.6" stroke-linejoin="round" />
        <path d="M12 5.4 L16.8 7.5 V11.9 C16.8 15 14.7 17.3 12 18.8 C9.3 17.3 7.2 15 7.2 11.9 V7.5 Z" fill="#8f9aa8" opacity="0.55" />
      </svg>
    );
  }
  if (r === 1) {
    return (
      <svg class={`m-rank-badge is-r${r}`} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3 L19 6 V12 C19 16.5 16 19.6 12 21.5 C8 19.6 5 16.5 5 12 V6 Z" fill="#8a5526" stroke="#2c1a0a" stroke-width="1.6" stroke-linejoin="round" />
        <path d="M8.5 14 L12 10 L15.5 14" stroke="#f0be7a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    );
  }
  if (r === 2) {
    return (
      <svg class={`m-rank-badge is-r${r}`} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3 L19 6 V12 C19 16.5 16 19.6 12 21.5 C8 19.6 5 16.5 5 12 V6 Z" fill="#4b647e" stroke="#1b2632" stroke-width="1.6" stroke-linejoin="round" />
        <circle cx="9.2" cy="11.5" r="2.2" fill="#edf4fc" stroke="#2c3e50" stroke-width="0.6" />
        <circle cx="14.8" cy="11.5" r="2.2" fill="#edf4fc" stroke="#2c3e50" stroke-width="0.6" />
        <path d="M8.8 16.2 L12 14.2 L15.2 16.2" stroke="#dce8f5" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    );
  }
  if (r === 3) {
    return (
      <svg class={`m-rank-badge is-r${r}`} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 2.8 L19.4 5.8 V12 C19.4 16.7 16.2 19.8 12 21.8 C7.8 19.8 4.6 16.7 4.6 12 V5.8 Z" fill="#9a2c24" stroke="#f5c654" stroke-width="1.8" stroke-linejoin="round" />
        <circle cx="12" cy="8.5" r="1.9" fill="#ffea92" />
        <circle cx="8.6" cy="13.2" r="1.75" fill="#ffd447" />
        <circle cx="15.4" cy="13.2" r="1.75" fill="#ffd447" />
        <path d="M8.6 17 L15.4 17" stroke="#ffea92" stroke-width="1.4" stroke-linecap="round" />
      </svg>
    );
  }
  return (
    <svg class={`m-rank-badge is-r${r}`} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#4f3308" stroke="#ffe072" stroke-width="1.6" />
      <path d="M5.6 16 L6.8 8.8 L9.8 12 L12 6.8 L14.2 12 L17.2 8.8 L18.4 16 Z" fill="#ffd740" stroke="#7d4f00" stroke-width="1.1" stroke-linejoin="round" />
      <rect x="5.8" y="16" width="12.4" height="2.2" rx="0.9" fill="#fff0a8" stroke="#7d4f00" stroke-width="0.8" />
      <circle cx="12" cy="5.6" r="1.1" fill="#fff7c4" />
    </svg>
  );
}

export function DownloadIcon({ size = 15 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 4 V15" />
      <path d="M7.5 10.5 L12 15 L16.5 10.5" />
      <path d="M4.5 17.5 V19.2 C4.5 20 5.2 20.5 6 20.5 H18 C18.8 20.5 19.5 20 19.5 19.2 V17.5" />
    </svg>
  );
}

export function BugIcon({ size = 15 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="8" y="8" width="8" height="11" rx="4" fill="currentColor" fill-opacity="0.16" />
      <path d="M9.5 8 V6.6 C9.5 5.2 10.6 4.2 12 4.2 C13.4 4.2 14.5 5.2 14.5 6.6 V8" />
      <path d="M12 8 V19" />
      <path d="M8 11.5 H4.5 M16 11.5 H19.5 M8.2 15.5 H5 M15.8 15.5 H19 M7.8 8.4 L5.5 6.6 M16.2 8.4 L18.5 6.6" />
    </svg>
  );
}

export function WorkbenchIcon({ size = 15 }: IconProps) {
  return (
    <svg class="m-svg-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3 L20 7.5 V16.5 L12 21 L4 16.5 V7.5 Z" fill="currentColor" fill-opacity="0.14" />
      <path d="M12 12 L20 7.5 M12 12 L4 7.5 M12 12 V21" />
    </svg>
  );
}
