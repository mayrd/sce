/**
 * SCE — Persisted UI Preferences (Pure, Pixi/DOM-safe)
 *
 * Stores lightweight user-configurable HUD toggles in `localStorage` with safe
 * fallbacks for headless Node/Jest tests and restricted browser contexts.
 */

export const SHOW_PRODUCTION_BARS_STORAGE_KEY = 'sce_show_production_bars';
export const SHOW_BUILDING_NAMES_STORAGE_KEY = 'sce_show_building_names';

type StorageLike = Pick<Storage, 'getItem'> | null | undefined;
type WritableStorageLike = Pick<Storage, 'setItem'> | null | undefined;

function loadBooleanPreference(key: string, defaultValue: boolean, storage?: StorageLike): boolean {
  try {
    const store = storage !== undefined ? storage : typeof localStorage !== 'undefined' ? localStorage : null;
    if (!store) return defaultValue;
    const raw = store.getItem(key);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
    return defaultValue;
  } catch {
    return defaultValue;
  }
}

function saveBooleanPreference(key: string, enabled: boolean, storage?: WritableStorageLike): void {
  try {
    const store = storage !== undefined ? storage : typeof localStorage !== 'undefined' ? localStorage : null;
    if (!store) return;
    store.setItem(key, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function loadShowProductionBarsPreference(storage?: StorageLike): boolean {
  return loadBooleanPreference(SHOW_PRODUCTION_BARS_STORAGE_KEY, true, storage);
}

export function saveShowProductionBarsPreference(enabled: boolean, storage?: WritableStorageLike): void {
  saveBooleanPreference(SHOW_PRODUCTION_BARS_STORAGE_KEY, enabled, storage);
}

export type BuildingNamesMode = 'off' | 'small' | 'large';

export function loadBuildingNamesModePreference(storage?: StorageLike): BuildingNamesMode {
  try {
    const store = storage !== undefined ? storage : typeof localStorage !== 'undefined' ? localStorage : null;
    if (!store) return 'small';
    const raw = store.getItem(SHOW_BUILDING_NAMES_STORAGE_KEY);
    if (raw === 'off' || raw === '0' || raw === 'false') return 'off';
    if (raw === 'large') return 'large';
    if (raw === 'small' || raw === '1' || raw === 'true') return 'small';
    return 'small';
  } catch {
    return 'small';
  }
}

export function saveBuildingNamesModePreference(mode: BuildingNamesMode, storage?: WritableStorageLike): void {
  try {
    const store = storage !== undefined ? storage : typeof localStorage !== 'undefined' ? localStorage : null;
    if (!store) return;
    store.setItem(SHOW_BUILDING_NAMES_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function loadShowBuildingNamesPreference(storage?: StorageLike): boolean {
  return loadBuildingNamesModePreference(storage) !== 'off';
}

export function saveShowBuildingNamesPreference(enabled: boolean, storage?: WritableStorageLike): void {
  saveBuildingNamesModePreference(enabled ? 'small' : 'off', storage);
}
