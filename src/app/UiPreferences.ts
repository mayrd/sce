/**
 * SCE — Persisted UI Preferences (Pure, Pixi/DOM-safe)
 *
 * Stores lightweight user-configurable HUD toggles in `localStorage` with safe
 * fallbacks for headless Node/Jest tests and restricted browser contexts.
 */

export const SHOW_PRODUCTION_BARS_STORAGE_KEY = 'sce_show_production_bars';

type StorageLike = Pick<Storage, 'getItem'> | null | undefined;
type WritableStorageLike = Pick<Storage, 'setItem'> | null | undefined;

export function loadShowProductionBarsPreference(storage?: StorageLike): boolean {
  try {
    const store = storage !== undefined ? storage : typeof localStorage !== 'undefined' ? localStorage : null;
    if (!store) return true;
    const raw = store.getItem(SHOW_PRODUCTION_BARS_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveShowProductionBarsPreference(enabled: boolean, storage?: WritableStorageLike): void {
  try {
    const store = storage !== undefined ? storage : typeof localStorage !== 'undefined' ? localStorage : null;
    if (!store) return;
    store.setItem(SHOW_PRODUCTION_BARS_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}
