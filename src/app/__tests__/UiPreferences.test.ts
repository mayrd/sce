import {
  SHOW_BUILDING_NAMES_STORAGE_KEY,
  SHOW_PRODUCTION_BARS_STORAGE_KEY,
  loadShowBuildingNamesPreference,
  loadShowProductionBarsPreference,
  saveShowBuildingNamesPreference,
  saveShowProductionBarsPreference,
} from '../UiPreferences';

function makeMockStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('UiPreferences (showProductionBars)', () => {
  it('defaults to true when storage is empty or unavailable', () => {
    expect(loadShowProductionBarsPreference(null)).toBe(true);
    expect(loadShowProductionBarsPreference(makeMockStorage())).toBe(true);
  });

  it('persists false as "0" and true as "1"', () => {
    const storage = makeMockStorage();
    saveShowProductionBarsPreference(false, storage);
    expect(storage.data.get(SHOW_PRODUCTION_BARS_STORAGE_KEY)).toBe('0');
    expect(loadShowProductionBarsPreference(storage)).toBe(false);

    saveShowProductionBarsPreference(true, storage);
    expect(storage.data.get(SHOW_PRODUCTION_BARS_STORAGE_KEY)).toBe('1');
    expect(loadShowProductionBarsPreference(storage)).toBe(true);
  });

  it('handles boolean string representations and throwing storage gracefully', () => {
    expect(
      loadShowProductionBarsPreference(makeMockStorage({ [SHOW_PRODUCTION_BARS_STORAGE_KEY]: 'false' })),
    ).toBe(false);
    expect(
      loadShowProductionBarsPreference(makeMockStorage({ [SHOW_PRODUCTION_BARS_STORAGE_KEY]: 'true' })),
    ).toBe(true);

    const throwingGet = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
    const throwingSet = {
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadShowProductionBarsPreference(throwingGet)).toBe(true);
    expect(() => saveShowProductionBarsPreference(false, throwingSet)).not.toThrow();
  });
});

describe('UiPreferences (showBuildingNames)', () => {
  it('defaults to true when storage is empty or unavailable', () => {
    expect(loadShowBuildingNamesPreference(null)).toBe(true);
    expect(loadShowBuildingNamesPreference(makeMockStorage())).toBe(true);
  });

  it('persists false as "0" and true as "1"', () => {
    const storage = makeMockStorage();
    saveShowBuildingNamesPreference(false, storage);
    expect(storage.data.get(SHOW_BUILDING_NAMES_STORAGE_KEY)).toBe('0');
    expect(loadShowBuildingNamesPreference(storage)).toBe(false);

    saveShowBuildingNamesPreference(true, storage);
    expect(storage.data.get(SHOW_BUILDING_NAMES_STORAGE_KEY)).toBe('1');
    expect(loadShowBuildingNamesPreference(storage)).toBe(true);
  });

  it('handles boolean string representations, unknown values, and throwing storage gracefully', () => {
    expect(
      loadShowBuildingNamesPreference(makeMockStorage({ [SHOW_BUILDING_NAMES_STORAGE_KEY]: 'false' })),
    ).toBe(false);
    expect(
      loadShowBuildingNamesPreference(makeMockStorage({ [SHOW_BUILDING_NAMES_STORAGE_KEY]: 'true' })),
    ).toBe(true);
    expect(
      loadShowBuildingNamesPreference(makeMockStorage({ [SHOW_BUILDING_NAMES_STORAGE_KEY]: 'unexpected' })),
    ).toBe(true);

    const throwingGet = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
    const throwingSet = {
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadShowBuildingNamesPreference(throwingGet)).toBe(true);
    expect(() => saveShowBuildingNamesPreference(false, throwingSet)).not.toThrow();
  });
});
