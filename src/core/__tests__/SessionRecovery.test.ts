/**
 * Unit tests for pure browser-refresh & session recovery helpers.
 */

import {
  ACTIVE_SESSION_KEY,
  ACTIVE_SESSION_TTL_MS,
  clearActiveSession,
  loadActiveSession,
  markActiveSession,
  shouldAutoResumeOnBoot,
} from '../SessionRecovery';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

describe('SessionRecovery', () => {
  it('marks, loads, and clears active session markers', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    expect(loadActiveSession(storage, now)).toBeNull();

    markActiveSession({ mode: 'solo', wasPaused: true }, storage, now);
    expect(loadActiveSession(storage, now + 5_000)).toEqual({
      mode: 'solo',
      savedAt: now,
      wasPaused: true,
      roomCode: undefined,
      playerId: undefined,
      nation: undefined,
    });

    markActiveSession(
      { mode: 'couch_mp', roomCode: 'K7MP', playerId: 2, nation: 'vikings' },
      storage,
      now + 10_000,
    );
    expect(loadActiveSession(storage, now + 11_000)).toEqual({
      mode: 'couch_mp',
      savedAt: now + 10_000,
      wasPaused: undefined,
      roomCode: 'K7MP',
      playerId: 2,
      nation: 'vikings',
    });

    clearActiveSession(storage);
    expect(loadActiveSession(storage, now + 12_000)).toBeNull();
  });

  it('expires stale markers and clears corrupted or invalid payloads', () => {
    const storage = createMemoryStorage();
    const now = 1_700_000_000_000;

    markActiveSession({ mode: 'campaign', wasPaused: false }, storage, now);
    expect(loadActiveSession(storage, now + ACTIVE_SESSION_TTL_MS)).not.toBeNull();
    expect(loadActiveSession(storage, now + ACTIVE_SESSION_TTL_MS + 1)).toBeNull();
    expect(storage.getItem(ACTIVE_SESSION_KEY)).toBeNull();

    storage.setItem(ACTIVE_SESSION_KEY, '{broken json');
    expect(loadActiveSession(storage, now)).toBeNull();
    expect(storage.getItem(ACTIVE_SESSION_KEY)).toBeNull();

    storage.setItem(ACTIVE_SESSION_KEY, JSON.stringify({ mode: 'invalid', savedAt: now }));
    expect(loadActiveSession(storage, now)).toBeNull();
    expect(storage.getItem(ACTIVE_SESSION_KEY)).toBeNull();
  });

  it('decides boot auto-resume cleanly for workbench, room links, solo, campaign, and couch MP', () => {
    const now = 1_700_000_000_000;
    const reconnectOffer = { roomCode: 'AB12', playerId: 1 as const, nation: 'romans' as const, savedAt: now };

    expect(
      shouldAutoResumeOnBoot(
        '',
        true,
        { mode: 'solo', savedAt: now, wasPaused: false },
        true,
        reconnectOffer,
      ),
    ).toEqual({ kind: 'none' });

    expect(
      shouldAutoResumeOnBoot(
        '?room=K7MP',
        false,
        { mode: 'solo', savedAt: now, wasPaused: false },
        true,
        reconnectOffer,
      ),
    ).toEqual({ kind: 'none' });

    expect(shouldAutoResumeOnBoot('', false, null, true, reconnectOffer)).toEqual({ kind: 'none' });

    expect(
      shouldAutoResumeOnBoot(
        '?room=',
        false,
        { mode: 'solo', savedAt: now, wasPaused: true },
        true,
        null,
      ),
    ).toEqual({ kind: 'autosave', wasPaused: true });

    expect(
      shouldAutoResumeOnBoot(
        '',
        false,
        { mode: 'campaign', savedAt: now, wasPaused: false },
        true,
        null,
      ),
    ).toEqual({ kind: 'autosave', wasPaused: false });

    expect(
      shouldAutoResumeOnBoot(
        '',
        false,
        { mode: 'solo', savedAt: now, wasPaused: false },
        false,
        null,
      ),
    ).toEqual({ kind: 'none' });

    expect(
      shouldAutoResumeOnBoot(
        '',
        false,
        { mode: 'couch_mp', savedAt: now },
        false,
        reconnectOffer,
      ),
    ).toEqual({ kind: 'couch_mp', info: reconnectOffer });

    expect(
      shouldAutoResumeOnBoot(
        '',
        false,
        { mode: 'couch_mp', savedAt: now },
        true,
        null,
      ),
    ).toEqual({ kind: 'none' });
  });
});
