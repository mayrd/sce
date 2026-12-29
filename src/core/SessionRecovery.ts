/**
 * SCE — Pure Browser-Refresh & Session Recovery Helpers
 *
 * Free of PixiJS / DOM imports so boot auto-resume decisions and sessionStorage
 * markers stay fast and unit-testable in Node/Jest.
 */

import type { ReconnectSessionInfo } from '../game/CouchCoopActions';

export const ACTIVE_SESSION_KEY = 'sce_active_session_v1';
export const ACTIVE_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export type ActiveSessionMode = 'solo' | 'campaign' | 'couch_mp';

export interface ActiveSessionMarker {
  mode: ActiveSessionMode;
  savedAt: number;
  wasPaused?: boolean;
  roomCode?: string;
  playerId?: 1 | 2 | 3 | 4;
  nation?: string;
}

export interface SavedCameraState {
  x: number;
  y: number;
  zoom: number;
}

export type AutoResumePlan =
  | { kind: 'autosave'; wasPaused: boolean }
  | { kind: 'couch_mp'; info: ReconnectSessionInfo }
  | { kind: 'none' };

function isValidMode(v: unknown): v is ActiveSessionMode {
  return v === 'solo' || v === 'campaign' || v === 'couch_mp';
}

export function markActiveSession(
  marker: Omit<ActiveSessionMarker, 'savedAt'>,
  storage?: Pick<Storage, 'setItem'> | null,
  nowMs = Date.now(),
): void {
  const s = storage ?? (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  if (!s) return;
  try {
    const payload: ActiveSessionMarker = { ...marker, savedAt: nowMs };
    s.setItem(ACTIVE_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota/privacy errors
  }
}

export function loadActiveSession(
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null,
  nowMs = Date.now(),
): ActiveSessionMarker | null {
  const s = storage ?? (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  if (!s) return null;
  try {
    const raw = s.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveSessionMarker>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !isValidMode(parsed.mode) ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      nowMs - parsed.savedAt > ACTIVE_SESSION_TTL_MS
    ) {
      s.removeItem(ACTIVE_SESSION_KEY);
      return null;
    }
    return {
      mode: parsed.mode,
      savedAt: parsed.savedAt,
      wasPaused: typeof parsed.wasPaused === 'boolean' ? parsed.wasPaused : undefined,
      roomCode: typeof parsed.roomCode === 'string' ? parsed.roomCode : undefined,
      playerId:
        parsed.playerId === 1 ||
        parsed.playerId === 2 ||
        parsed.playerId === 3 ||
        parsed.playerId === 4
          ? parsed.playerId
          : undefined,
      nation: typeof parsed.nation === 'string' ? parsed.nation : undefined,
    };
  } catch {
    try {
      s.removeItem(ACTIVE_SESSION_KEY);
    } catch {
      // ignore
    }
    return null;
  }
}

export function clearActiveSession(storage?: Pick<Storage, 'removeItem'> | null): void {
  const s = storage ?? (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
  if (!s) return;
  try {
    s.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // ignore
  }
}

export function shouldAutoResumeOnBoot(
  locationSearch: string,
  isWorkbench: boolean,
  marker: ActiveSessionMarker | null,
  hasAutosave: boolean,
  reconnectOffer: ReconnectSessionInfo | null,
): AutoResumePlan {
  if (isWorkbench) return { kind: 'none' };
  const params = new URLSearchParams(locationSearch.startsWith('?') ? locationSearch.slice(1) : locationSearch);
  if (params.has('room') && (params.get('room') ?? '').trim().length > 0) {
    return { kind: 'none' };
  }
  if (!marker) return { kind: 'none' };
  if (marker.mode === 'couch_mp' && reconnectOffer) {
    return { kind: 'couch_mp', info: reconnectOffer };
  }
  if ((marker.mode === 'solo' || marker.mode === 'campaign') && hasAutosave) {
    return { kind: 'autosave', wasPaused: Boolean(marker.wasPaused) };
  }
  return { kind: 'none' };
}
