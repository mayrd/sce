import { ALERT_BANNER_DURATION_MS, GameStore, TOWER_ALERT_BANNER_DURATION_MS } from '../GameStore';
import type { GameAlert } from '../../game/AlertInbox';

function makeAlert(id: number, title = `Alert ${id}`): GameAlert {
  return {
    id,
    category: 'construction',
    title,
    detail: `Detail ${id}`,
    x: 10 + id,
    y: 20 + id,
    tick: id * 100,
    dedupeKey: `k-${id}`,
    read: false,
  };
}

describe('GameStore ephemeral top alert banner', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('new alert displays bannerAlert briefly and auto-hides while keeping alerts in list', () => {
    const store = new GameStore(false);
    const a1 = makeAlert(1);

    store.update({ screen: 'playing', alerts: [a1] });
    expect(store.state.bannerAlert?.id).toBe(1);
    expect(store.state.alerts).toHaveLength(1);

    // Re-syncing the same alert while visible must NOT reset the timer
    jest.advanceTimersByTime(ALERT_BANNER_DURATION_MS - 500);
    store.update({ alerts: [{ ...a1 }] });
    expect(store.state.bannerAlert?.id).toBe(1);

    jest.advanceTimersByTime(500);
    expect(store.state.bannerAlert).toBeNull();
    expect(store.state.alerts).toHaveLength(1);

    // Subsequent syncs with the expired alert must NOT re-show the banner
    store.update({ alerts: [{ ...a1 }] });
    expect(store.state.bannerAlert).toBeNull();
    expect(store.state.alerts).toHaveLength(1);
  });

  test('newer alert re-shows bannerAlert with a fresh timer', () => {
    const store = new GameStore(false);
    const a1 = makeAlert(1);
    const a2 = makeAlert(2);

    store.update({ screen: 'playing', alerts: [a1] });
    jest.advanceTimersByTime(ALERT_BANNER_DURATION_MS);
    expect(store.state.bannerAlert).toBeNull();

    store.update({ alerts: [a2, a1] });
    expect(store.state.bannerAlert?.id).toBe(2);

    jest.advanceTimersByTime(ALERT_BANNER_DURATION_MS - 1);
    expect(store.state.bannerAlert?.id).toBe(2);

    jest.advanceTimersByTime(1);
    expect(store.state.bannerAlert).toBeNull();
    expect(store.state.alerts.map((a) => a.id)).toEqual([2, 1]);
  });

  test('dismissAlertBanner hides banner immediately without removing alerts from Map list', () => {
    const store = new GameStore(false);
    const a1 = makeAlert(1);

    store.update({ screen: 'playing', alerts: [a1] });
    expect(store.state.bannerAlert?.id).toBe(1);

    store.dismissAlertBanner();
    expect(store.state.bannerAlert).toBeNull();
    expect(store.state.alerts).toHaveLength(1);

    // Advancing timers after manual dismiss causes no errors or state flicker
    jest.advanceTimersByTime(ALERT_BANNER_DURATION_MS * 2);
    expect(store.state.bannerAlert).toBeNull();
    expect(store.state.alerts).toHaveLength(1);
  });

  test('menu reset and empty alerts clear bannerAlert and reset ID tracking', () => {
    const store = new GameStore(false);
    const a1 = makeAlert(1);

    store.update({ screen: 'playing', alerts: [a1] });
    jest.advanceTimersByTime(ALERT_BANNER_DURATION_MS);
    expect(store.state.bannerAlert).toBeNull();

    // Returning to menu resets tracking so a new match's id:1 shows again
    store.update({ screen: 'menu' });
    expect(store.state.bannerAlert).toBeNull();
    expect(store.state.alerts).toHaveLength(0);

    store.update({ screen: 'playing', alerts: [a1] });
    expect(store.state.bannerAlert?.id).toBe(1);

    // Clearing alerts also hides the banner and resets tracking
    store.update({ alerts: [] });
    expect(store.state.bannerAlert).toBeNull();
    expect(store.state.alerts).toHaveLength(0);

    store.update({ alerts: [a1] });
    expect(store.state.bannerAlert?.id).toBe(1);
  });

  test('tower outcome alerts take priority over routine alerts, stay visible longer, and resist clobbering', () => {
    const store = new GameStore(false);
    const routine1 = makeAlert(1, 'Woodcutter complete');
    const towerWin: GameAlert = {
      ...makeAlert(2, 'Tower Captured!'),
      category: 'warfare',
      code: 'tower_captured',
    };
    const routine2 = makeAlert(3, 'Output full');
    const towerLoss: GameAlert = {
      ...makeAlert(4, 'Tower Lost!'),
      category: 'warfare',
      code: 'tower_lost',
    };

    // Routine newest alert sits at [0], tower capture in same batch at [1] -> tower capture wins
    store.update({ screen: 'playing', alerts: [routine2, towerWin, routine1] });
    expect(store.state.bannerAlert?.id).toBe(2);

    // Later routine alert must NOT overwrite active tower banner
    const routineLater = makeAlert(30, 'Mine depleted');
    store.update({ alerts: [routineLater, routine2, towerWin, routine1] });
    expect(store.state.bannerAlert?.id).toBe(2);

    // Tower banner stays visible past routine 4s window and hides at 6.5s
    jest.advanceTimersByTime(ALERT_BANNER_DURATION_MS + 100);
    expect(store.state.bannerAlert?.id).toBe(2);
    jest.advanceTimersByTime(TOWER_ALERT_BANNER_DURATION_MS - ALERT_BANNER_DURATION_MS - 100);
    expect(store.state.bannerAlert).toBeNull();

    // New tower loss immediately replaces an active tower capture banner
    const towerWin2: GameAlert = { ...towerWin, id: 35, dedupeKey: 'k-35' };
    const towerLoss2: GameAlert = { ...towerLoss, id: 36, dedupeKey: 'k-36' };
    store.update({ alerts: [towerWin2, routineLater] });
    expect(store.state.bannerAlert?.id).toBe(35);
    store.update({ alerts: [towerLoss2, towerWin2, routineLater] });
    expect(store.state.bannerAlert?.id).toBe(36);
  });
});
