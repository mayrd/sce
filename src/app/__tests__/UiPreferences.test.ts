import {
  SHOW_PRODUCTION_BARS_STORAGE_KEY,
  loadShowProductionBarsPreference,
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
