import { test, expect } from '@playwright/test';

test.describe('S4WN v3 — Mobile Isometric Settlers IV (Portrait & Desktop E2E)', () => {
  test('portrait phone (390x844): boots menu, starts solo match, opens S4 bottom drawers, places building & saves with zero errors', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');

    // 1. Portrait Main Menu renders cleanly with Solo & Couch tabs
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.getByTestId('tab-solo')).toBeVisible();
    await expect(page.getByTestId('tab-couch')).toBeVisible();

    // 2. Test Couch Multiplayer tab renders Host & Room Code UI
    await page.getByTestId('tab-couch').click();
    await expect(page.getByTestId('btn-host-couch')).toBeVisible();
    await expect(page.getByTestId('input-room-code')).toBeVisible();

    // 3. Switch back to Solo, verify enlarged map sizes (128/160/208, default 160), pick Vikings + Player Color #5, and launch settlement
    await page.getByTestId('tab-solo').click();
    await expect(page.getByTestId('map-size-128')).toBeVisible();
    await expect(page.getByTestId('map-size-160')).toHaveClass(/active/);
    await expect(page.getByTestId('map-size-208')).toBeVisible();
    await page.getByTestId('nation-vikings').click();
    for (let cid = 1; cid <= 10; cid++) {
      await expect(page.getByTestId(`player-color-${cid}`)).toBeVisible();
    }
    await page.getByTestId('player-color-5').click();
    await page.getByTestId('btn-start-solo').click();

    // 4. Live PixiJS isometric canvas + Slim TopBar + 5-Tab S4 Bottom Dock render cleanly
    await expect(page.locator('#renderCanvas')).toBeVisible();
    await expect(page.getByTestId('topbar-resources')).toBeVisible({ timeout: 15000 });
    const startedMapDim = await page.evaluate(() => {
      const m = (window as unknown as {
        s4wnSession?: { loop?: { map?: { width: number; height: number } } };
      }).s4wnSession?.loop?.map;
      return m ? { width: m.width, height: m.height } : null;
    });
    expect(startedMapDim).toEqual({ width: 160, height: 160 });
    const assignedColors = await page.evaluate(() => {
      const s = (window as unknown as { s4wnSession?: { loop: { seatColors: Record<number, number> } } }).s4wnSession;
      return s?.loop.seatColors ?? {};
    });
    expect(assignedColors[1]).toBe(5);
    expect(assignedColors[2]).not.toBe(5);
    await expect(page.getByTestId('free-settlers-badge')).toBeVisible();
    await expect(page.getByTestId('dock-build')).toBeVisible();
    await expect(page.getByTestId('dock-settlers')).toBeVisible();
    await expect(page.getByTestId('dock-economy')).toBeVisible();
    await expect(page.getByTestId('dock-army')).toBeVisible();
    await expect(page.getByTestId('dock-map')).toBeVisible();

    // 4b. Verify mobile Fullscreen & Wake Lock buttons fit cleanly inside 390px portrait viewport
    const fsBtn = page.getByTestId('btn-fullscreen');
    const wlBtn = page.getByTestId('btn-wakelock');
    await expect(fsBtn).toBeVisible();
    await expect(wlBtn).toBeVisible();
    const fsBox = await fsBtn.boundingBox();
    const wlBox = await wlBtn.boundingBox();
    const stripBox = await page.getByTestId('topbar-resources').boundingBox();
    expect(fsBox && fsBox.x >= 0 && fsBox.x + fsBox.width <= 390).toBe(true);
    expect(wlBox && wlBox.x >= 0 && wlBox.x + wlBox.width <= 390).toBe(true);
    expect(stripBox && fsBox && stripBox.x + stripBox.width <= fsBox.x).toBe(true);

    // Verify TopBar speed button cycles cleanly through 1× -> 1.5× -> 2× -> 4× -> 8× -> 1× without mobile overflow
    const speedBtn = page.getByTestId('btn-speed');
    await expect(speedBtn).toBeVisible();
    await expect(speedBtn).toHaveText('1×');
    await speedBtn.click();
    await expect(speedBtn).toHaveText('1.5×');
    const speedBox15 = await speedBtn.boundingBox();
    const stripBox15 = await page.getByTestId('topbar-resources').boundingBox();
    const fsBox15 = await fsBtn.boundingBox();
    expect(speedBox15 && speedBox15.x + speedBox15.width <= 390).toBe(true);
    expect(stripBox15 && fsBox15 && stripBox15.x + stripBox15.width <= fsBox15.x).toBe(true);
    await speedBtn.click();
    await expect(speedBtn).toHaveText('2×');
    await speedBtn.click();
    await expect(speedBtn).toHaveText('4×');
    await speedBtn.click();
    await expect(speedBtn).toHaveText('8×');
    await speedBtn.click();
    await expect(speedBtn).toHaveText('1×');

    // 4c. Verify continuous background / screen-off catch-up advances ticks & gameTime
    await expect
      .poll(() =>
        page.evaluate(() => Boolean((window as unknown as { s4wnSession?: { renderer?: { initialized?: boolean } } }).s4wnSession?.renderer?.initialized)),
        { timeout: 15000 },
      )
      .toBe(true);
    const bgAdvance = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: { state: { ticks: number; gameTime: number; isPaused: boolean } };
          stepBackgroundSimulation: (wallNowMs: number) => number;
          bgClock: { reset: (ms: number) => void; getPendingCatchUpSec: () => number };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      s.loop.state.isPaused = false;
      const now = Date.now();
      s.bgClock.reset(now);
      const beforeTicks = s.loop.state.ticks;
      const beforeTime = s.loop.state.gameTime;
      const future = now + 15000;
      let guard = 0;
      while (guard < 40) {
        s.stepBackgroundSimulation(future + guard * 10);
        if (s.bgClock.getPendingCatchUpSec() <= 0.01) break;
        guard++;
      }
      return {
        deltaTicks: s.loop.state.ticks - beforeTicks,
        deltaTime: s.loop.state.gameTime - beforeTime,
      };
    });
    expect(bgAdvance.deltaTicks).toBeGreaterThanOrEqual(30);
    expect(bgAdvance.deltaTime).toBeGreaterThanOrEqual(14);

    // 4d. Verify opening the top resource menu layers cleanly above alert pills & moves toast out of the way
    await page.getByTestId('topbar-resources').click();
    await expect(page.getByTestId('resource-popover')).toBeVisible();
    await expect(page.getByTestId('resource-grid')).toBeVisible();
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: {
            state: { ticks: number };
            alertInbox: { push: (input: Record<string, unknown>, cooldownTicks?: number) => unknown };
          };
          store: { showToast: (msg: string, durationMs?: number) => void };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      s.loop.alertInbox.push(
        {
          category: 'economy',
          title: 'Test Alert Banner',
          detail: 'Overlap check',
          x: 10,
          y: 10,
          tick: s.loop.state.ticks,
          dedupeKey: 'e2e-resource-popover-overlap',
        },
        0,
      );
      s.syncStore();
      s.store.showToast('Test Toast Banner', 12000);
    });
    await expect(page.getByTestId('alert-pill')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('hud-toast')).toBeVisible();

    const layering = await page.evaluate(() => {
      const topbar = document.querySelector('.m-topbar') as HTMLElement | null;
      const popover = document.querySelector('[data-testid="resource-popover"]') as HTMLElement | null;
      const grid = document.querySelector('[data-testid="resource-grid"]') as HTMLElement | null;
      const alertPill = document.querySelector('[data-testid="alert-pill"]') as HTMLElement | null;
      const toast = document.querySelector('[data-testid="hud-toast"]') as HTMLElement | null;
      if (!topbar || !popover || !grid || !alertPill || !toast) {
        throw new Error('Missing HUD elements for layering check');
      }
      const alertRect = alertPill.getBoundingClientRect();
      const gridRect = grid.getBoundingClientRect();
      const toastRect = toast.getBoundingClientRect();
      const sampleX = alertRect.left + alertRect.width * 0.5;
      const sampleY = alertRect.top + alertRect.height * 0.5;
      const hit = document.elementFromPoint(sampleX, sampleY);
      return {
        topbarZ: Number(getComputedStyle(topbar).zIndex),
        popoverZ: Number(getComputedStyle(popover).zIndex),
        alertZ: Number(getComputedStyle(alertPill).zIndex),
        hitInsidePopover: Boolean(hit?.closest('[data-testid="resource-popover"]')),
        hitInsideAlert: Boolean(hit?.closest('[data-testid="alert-pill"]')),
        toastOverlapsGrid: !(toastRect.top >= gridRect.bottom || toastRect.bottom <= gridRect.top),
        toastClassBottom: toast.classList.contains('m-toast-bottom'),
      };
    });
    expect(layering.popoverZ).toBeGreaterThan(layering.alertZ);
    expect(layering.topbarZ).toBeGreaterThan(layering.popoverZ);
    expect(layering.hitInsidePopover).toBe(true);
    expect(layering.hitInsideAlert).toBe(false);
    expect(layering.toastClassBottom).toBe(true);
    expect(layering.toastOverlapsGrid).toBe(false);
    await expect(page.getByTestId('resource-grid')).toContainText('Gold Ore');
    await expect(page.getByTestId('resource-grid')).toContainText('Gold Bars');

    // Topbar remains clickable above popover to close it cleanly
    await page.getByTestId('topbar-resources').click();
    await expect(page.getByTestId('resource-popover')).not.toBeVisible();
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          store: { update: (patch: { toast: string | null }) => void };
        };
      }).s4wnSession;
      s?.store.update({ toast: null });
    });

    // 4e. Verify watchtower capture & loss banners show title + detail, distinct colors, jump/dismiss, and MapDrawer entries
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: {
            state: { ticks: number };
            alertInbox: { push: (input: Record<string, unknown>, cooldownTicks?: number) => unknown };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      s.loop.alertInbox.push(
        {
          category: 'warfare',
          code: 'tower_captured',
          params: { buildingKind: 18, x: 26, y: 18 },
          title: 'Tower Captured!',
          detail: 'Your soldiers captured a Guard Tower at (26, 18)',
          x: 26,
          y: 18,
          tick: s.loop.state.ticks,
          dedupeKey: 'e2e-tower-cap',
        },
        0,
      );
      s.syncStore();
    });
    const capPill = page.getByTestId('alert-pill');
    await expect(capPill).toBeVisible();
    await expect(capPill).toHaveClass(/is-tower-captured/);
    await expect(capPill).toContainText('Tower Captured!');
    await expect(capPill).toContainText('(26, 18)');
    await capPill.click();
    await expect(capPill).toBeHidden();

    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: {
            state: { ticks: number };
            alertInbox: { push: (input: Record<string, unknown>, cooldownTicks?: number) => unknown };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      s.loop.alertInbox.push(
        {
          category: 'warfare',
          code: 'tower_lost',
          params: { buildingKind: 18, x: 14, y: 22, destroyed: true },
          title: 'Tower Lost!',
          detail: 'Enemy forces destroyed your Guard Tower at (14, 22)',
          x: 14,
          y: 22,
          tick: s.loop.state.ticks,
          dedupeKey: 'e2e-tower-lost',
        },
        0,
      );
      s.syncStore();
    });
    await expect(capPill).toBeVisible();
    await expect(capPill).toHaveClass(/is-tower-lost/);
    await expect(capPill).toContainText('Tower Lost!');
    await expect(capPill).toContainText('(14, 22)');
    await page.getByTestId('dock-map').click();
    await expect(page.getByTestId('map-drawer')).toBeVisible();
    await expect(page.getByTestId('alert-item').nth(0)).toHaveClass(/is-tower-lost/);
    await expect(page.getByTestId('alert-item').nth(0)).toContainText('destroyed');
    await expect(page.getByTestId('alert-item').nth(1)).toHaveClass(/is-tower-captured/);
    await expect(page.getByTestId('alert-item').nth(1)).toContainText('captured');
    await capPill.click();
    await page.getByTestId('dock-map').click();
    await page.evaluate(() => {
      const s = (window as unknown as { s4wnSession?: { focusCastle?: () => void; commands?: { focusCastle?: () => void } } }).s4wnSession;
      if (s?.commands?.focusCastle) s.commands.focusCastle();
      else s?.focusCastle?.();
    });

    // 5. Open Build Drawer, verify compact flat layout, zero scroll on 7-item tabs, built + constructing badges & categories
    await page.getByTestId('dock-build').click();
    await expect(page.getByTestId('build-drawer')).toBeVisible();
    await expect(page.getByTestId('chain-filter-bar')).toHaveCount(0);
    await expect(page.getByTestId('build-chain-planks')).toHaveCount(0);
    const drawerMetrics = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="build-drawer"]') as HTMLElement | null;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { height: rect.height, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
    });
    expect(drawerMetrics, 'Missing build-drawer metrics').not.toBeNull();
    expect(drawerMetrics!.height).toBeLessThanOrEqual(320);
    expect(drawerMetrics!.scrollHeight).toBeLessThanOrEqual(drawerMetrics!.clientHeight + 2);

    await expect(page.getByTestId('build-btn-12')).toBeVisible(); // Woodcutter
    await expect(page.getByTestId('build-btn-71')).toBeVisible(); // Forester
    await expect(page.getByTestId('build-btn-1')).toBeVisible(); // Sawmill
    await expect(page.getByTestId('build-btn-62')).toBeVisible(); // CoalMine
    await expect(page.getByTestId('build-btn-63')).toBeVisible(); // IronOreMine
    await expect(page.getByTestId('build-btn-61')).toBeVisible(); // GoldMine
    for (const testId of ['build-btn-12', 'build-btn-1']) {
      const box = await page.getByTestId(testId).boundingBox();
      expect(box, `Missing boundingBox for ${testId}`).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      expect(box!.height).toBeGreaterThanOrEqual(44);
      const iconBox = await page.getByTestId(testId).locator('.m-build-card-icon').boundingBox();
      expect(iconBox, `Missing icon boundingBox for ${testId}`).not.toBeNull();
      expect(iconBox!.width).toBeGreaterThanOrEqual(40);
      expect(iconBox!.height).toBeGreaterThanOrEqual(40);
    }

    // Verify live built & under-construction badges per building type
    await expect(page.getByTestId('build-count-12')).toHaveText('0');
    await expect(page.getByTestId('build-constructing-12')).toHaveCount(0);
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: {
            economy: {
              nextBuildingIndex: number;
              buildings: Array<Record<string, unknown>>;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const econ = s.loop.economy;
      const makeWc = (progress: number, idxOffset: number) => ({
        index: econ.nextBuildingIndex++,
        kind: 12, // BuildingType.Woodcutter
        x: 2 + idxOffset,
        y: 2,
        hp: 40,
        maxHp: 40,
        constructionProgress: progress,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 1,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
        _e2eTempWc: true,
      });
      econ.buildings.push(makeWc(1.0, 0), makeWc(0.25, 1), makeWc(0.5, 2));
      s.syncStore();
    });
    await expect(page.getByTestId('build-count-12')).toHaveText('1');
    await expect(page.getByTestId('build-count-12')).toHaveClass(/has-built/);
    await expect(page.getByTestId('build-constructing-12')).toHaveText('+2');
    await expect(page.getByTestId('build-counts-12')).toHaveAttribute('title', 'Built: 1 · Building: 2');
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: { economy: { buildings: Array<Record<string, unknown>> } };
        };
      }).s4wnSession;
      if (!s) return;
      s.loop.economy.buildings = s.loop.economy.buildings.filter((b) => !b._e2eTempWc);
      s.syncStore();
    });
    await expect(page.getByTestId('build-count-12')).toHaveText('0');
    await expect(page.getByTestId('build-constructing-12')).toHaveCount(0);

    await page.getByTestId('build-subtab-food').click();
    await expect(page.getByTestId('build-btn-11')).toBeVisible(); // Fisherman
    await expect(page.getByTestId('build-btn-14')).toBeVisible(); // Waterworks
    await expect(page.getByTestId('build-btn-10')).toBeVisible(); // Farm
    await expect(page.getByTestId('build-btn-9')).toBeVisible(); // Mill
    await expect(page.getByTestId('build-btn-7')).toBeVisible(); // BuildingType.Bakery
    const bakeryBox = await page.getByTestId('build-btn-7').boundingBox();
    expect(bakeryBox, 'Missing boundingBox for Bakery').not.toBeNull();
    expect(bakeryBox!.x).toBeGreaterThanOrEqual(0);
    expect(bakeryBox!.x + bakeryBox!.width).toBeLessThanOrEqual(390);
    expect(bakeryBox!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByTestId('build-btn-88')).toHaveCount(0); // Brewery removed
    await expect(page.getByTestId('build-btn-74')).toBeVisible(); // BuildingType.PigRanch (Vikings)
    await expect(page.getByTestId('build-btn-8')).toBeVisible(); // BuildingType.Butcher
    await expect(page.getByTestId('build-btn-4')).toHaveCount(0); // Toolsmith moved to Smiths

    await page.getByTestId('build-subtab-smiths').click();
    await expect(page.getByTestId('build-btn-66')).toBeVisible(); // IronSmelter
    await expect(page.getByTestId('build-btn-65')).toBeVisible(); // GoldSmelter
    await expect(page.getByTestId('build-btn-4')).toBeVisible(); // Toolsmith
    await expect(page.getByTestId('build-btn-5')).toBeVisible(); // Weaponsmith
    await expect(page.getByTestId('build-btn-61')).toHaveCount(0); // GoldMine stays in Raw
    await expect(page.getByTestId('build-btn-62')).toHaveCount(0); // CoalMine stays in Raw
    await expect(page.getByTestId('build-btn-63')).toHaveCount(0); // IronOreMine stays in Raw

    await page.getByTestId('build-subtab-settlement').click();
    await expect(page.getByTestId('build-btn-82')).toBeVisible(); // SmallResidence
    await expect(page.getByTestId('build-housing-82')).toContainText('+10');
    await expect(page.getByTestId('build-housing-83')).toContainText('+30');
    await expect(page.getByTestId('build-btn-81')).toBeVisible(); // StorageYard
    await expect(page.getByTestId('build-btn-18')).toHaveCount(0); // GuardTower moved to Military

    await page.getByTestId('build-subtab-military').click();
    await expect(page.getByTestId('build-btn-18')).toBeVisible(); // GuardTower
    await expect(page.getByTestId('build-btn-19')).toBeVisible(); // Fortress
    await expect(page.getByTestId('build-btn-16')).toHaveCount(0); // Barracks removed
    await expect(page.getByTestId('build-btn-72')).toHaveCount(0); // Healer replaced by medicine chain
    await expect(page.getByTestId('build-btn-27')).toBeVisible(); // Apiary (Vikings)
    await expect(page.getByTestId('build-btn-28')).toBeVisible(); // MeadMaker (Vikings)
    await expect(page.getByTestId('build-btn-85')).toHaveCount(0); // Roman SmallTemple only
    await expect(page.getByTestId('build-btn-86')).toHaveCount(0); // Roman LargeTemple only

    await page.getByTestId('build-subtab-decor').click();
    await expect(page.getByTestId('build-btn-85')).toHaveCount(0); // Roman SmallTemple only
    await expect(page.getByTestId('build-btn-86')).toHaveCount(0); // Roman LargeTemple only
    await expect(page.getByTestId('decor-count-small')).toHaveText('0');
    await expect(page.getByTestId('decor-courage-small')).toContainText('+5');
    await expect(page.getByTestId('build-btn-90')).toBeVisible(); // BuildingType.DecorSmall = 90
    await expect(page.getByTestId('build-btn-road')).toHaveCount(0);
    await page.getByTestId('build-btn-90').click();
    await expect(page.getByTestId('placement-bar')).toBeVisible();
    await page.getByTestId('btn-cancel-mode').click();
    await expect(page.getByTestId('placement-bar')).not.toBeVisible();

    const wasPausedBeforeDecor = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            state: { isPaused: boolean };
            localPlayerId: number;
            map: {
              get: (x: number, y: number) => { territory: number; terrain: number } | null;
              isBuildable: (x: number, y: number) => boolean;
            };
            economy: {
              buildings: Array<{ ownerId: number; kind: number; x: number; y: number }>;
            };
          };
          dispatchCommand: (cmd: { type: string; payload: Record<string, unknown> }) => void;
        };
      }).s4wnSession!;
      const prevPaused = s.loop.state.isPaused;
      s.loop.state.isPaused = true;
      const castle = s.loop.economy.buildings.find((b) => b.ownerId === s.loop.localPlayerId && b.kind === 0)!;
      for (let dy = 3; dy <= 8; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const tx = Math.floor(castle.x) + dx;
          const ty = Math.floor(castle.y) + dy;
          const tile = s.loop.map.get(tx, ty);
          if (tile && tile.territory === s.loop.localPlayerId && s.loop.map.isBuildable(tx, ty)) {
            s.dispatchCommand({ type: 'place_decoration', payload: { tier: 'small', x: tx, y: ty } });
            if (s.loop.economy.buildings.some((b) => b.kind === 90 && b.x === tx && b.y === ty)) {
              return prevPaused;
            }
          }
        }
      }
      return prevPaused;
    });
    await expect(page.getByTestId('selection-sheet')).toBeVisible();
    await expect(page.getByTestId('construction-materials')).toBeVisible();
    await page.getByTestId('btn-close-selection').click();
    await page.getByTestId('dock-build').click();
    await page.getByTestId('build-subtab-decor').click();
    await expect(page.getByTestId('decor-count-small')).toHaveText('0');
    await expect(page.getByTestId('decor-constructing-small')).toHaveText('+1');
    await page.evaluate((prevPaused) => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          selectedBuildingIndex: number | null;
          loop: {
            state: { isPaused: boolean };
            economy: { buildings: Array<{ index: number; kind: number }> };
            constructionManager: { removeSite: (idx: number) => void };
          };
        };
      }).s4wnSession;
      if (!s) return;
      for (const b of s.loop.economy.buildings.filter((x) => x.kind === 90)) {
        s.loop.constructionManager.removeSite(b.index);
      }
      s.loop.economy.buildings = s.loop.economy.buildings.filter((x) => x.kind !== 90);
      s.selectedBuildingIndex = null;
      s.loop.state.isPaused = prevPaused;
      s.syncStore();
    }, wasPausedBeforeDecor);
    await expect(page.getByTestId('decor-constructing-small')).toHaveCount(0);

    await page.getByTestId('build-subtab-raw').click();
    await page.getByTestId('build-btn-12').click(); // BuildingType.Woodcutter = 12
    await expect(page.getByTestId('placement-bar')).toBeVisible();

    // Tap near the Castle (center of viewport) -> blocked/too close so Confirm remains disabled, then cancel cleanly
    await page.mouse.click(195, 422);
    await expect(page.getByTestId('btn-confirm-place')).toBeDisabled();
    await page.getByTestId('btn-cancel-mode').click();
    await expect(page.getByTestId('placement-bar')).not.toBeVisible();

    // 5b. Select Player Castle -> 5/40 stationed, 0 loose soldiers, Castle Gold-only Promotion Card (0->3) works
    const looseStartCount = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            unitManager: { getAliveUnits: () => Array<{ canFight: () => boolean; isGarrisoned: () => boolean }> };
          };
        };
      }).s4wnSession!;
      return s.loop.unitManager.getAliveUnits().filter((u) => u.canFight() && !u.isGarrisoned()).length;
    });
    expect(looseStartCount).toBe(0);

    await page.mouse.click(195, 422);
    await expect(page.getByTestId('selection-sheet')).toBeVisible();
    await expect(page.getByTestId('selection-sheet')).toContainText('5/40');
    await expect(page.getByTestId('castle-tabs')).toBeVisible();
    await expect(page.getByTestId('btn-castle-tab-storage')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('btn-castle-tab-military')).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByTestId('storage-inventory-card')).toBeVisible();
    await expect(page.getByTestId('storage-stocked-chips')).toHaveCount(0);
    await expect(page.getByTestId('castle-promotion-card')).toHaveCount(0);
    await expect(page.getByTestId('storage-summary')).toContainText('114 stored · max 100/good');
    const woodStorageBtn = page.getByTestId('storage-row-0');
    await expect(woodStorageBtn).toHaveAttribute('data-stored', '30');
    await expect(woodStorageBtn).toContainText('30/100');
    await expect(page.getByTestId('storage-row-11')).toHaveAttribute('data-stored', '22');
    await expect(page.getByTestId('storage-row-3')).toHaveAttribute('data-stored', '4');
    await expect(page.getByTestId('storage-row-5')).toHaveCount(0); // Sulfur omitted
    await expect(woodStorageBtn).toHaveAttribute('data-allowed', 'true');
    await woodStorageBtn.click();
    await expect(woodStorageBtn).toHaveAttribute('data-allowed', 'false');
    await woodStorageBtn.click();
    await expect(woodStorageBtn).toHaveAttribute('data-allowed', 'true');
    const castleSheet = await page.evaluate(() => {
      const sheet = document.querySelector('[data-testid="selection-sheet"]') as HTMLElement | null;
      const topbar = document.querySelector('.m-topbar') as HTMLElement | null;
      const dock = document.querySelector('.m-bottom-dock') as HTMLElement | null;
      if (!sheet || !topbar || !dock) throw new Error('Missing Castle sheet, topbar, or dock');
      const sr = sheet.getBoundingClientRect();
      const tr = topbar.getBoundingClientRect();
      const dr = dock.getBoundingClientRect();
      return {
        scrollHeight: sheet.scrollHeight,
        clientHeight: sheet.clientHeight,
        top: sr.top,
        bottom: sr.bottom,
        topbarBottom: tr.bottom,
        dockTop: dr.top,
        maxHeightPx: parseFloat(getComputedStyle(sheet).maxHeight),
      };
    });
    // With #250 Castle hosts the full 22-resource warehouse inventory grid on the Storage tab,
    // so verify it uses the raised height budget cleanly between TopBar and BottomDock.
    expect(castleSheet.clientHeight).toBeGreaterThanOrEqual(550);
    expect(castleSheet.top).toBeGreaterThanOrEqual(castleSheet.topbarBottom);
    expect(castleSheet.bottom).toBeLessThanOrEqual(castleSheet.dockTop + 1);
    expect(castleSheet.maxHeightPx).toBeGreaterThanOrEqual(550);

    // Switch to Military tab -> lists all 5 numbered tiers for Swordsmen and Bowmen
    await page.getByTestId('btn-castle-tab-military').click();
    await expect(page.getByTestId('btn-castle-tab-military')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('storage-inventory-card')).toHaveCount(0);
    await expect(page.getByTestId('castle-recruit-card')).toBeVisible();
    await expect(page.getByTestId('castle-recruit-weapons')).toBeVisible();
    await expect(page.getByTestId('btn-train-swordsman')).toBeVisible();
    await expect(page.getByTestId('btn-train-archer')).toBeVisible();
    await expect(page.getByTestId('castle-promotion-card')).toBeVisible();
    await expect(page.getByTestId('castle-military-swordsman')).toBeVisible();
    await expect(page.getByTestId('castle-military-bowman')).toBeVisible();
    const expectedRanks = ['Recruit (1)', 'Private (2)', 'Sergeant (3)', 'Captain (4)', 'General (5)'];
    for (let r = 0; r <= 4; r++) {
      await expect(page.getByTestId(`castle-promo-row-swordsman-${r}`)).toContainText(expectedRanks[r]);
      await expect(page.getByTestId(`castle-promo-row-bowman-${r}`)).toContainText(expectedRanks[r]);
    }
    await expect(page.getByTestId('castle-promo-gold')).toHaveText('4');
    await expect(page.getByTestId('btn-promote-swordsman-0')).toBeEnabled();
    await expect(page.getByTestId('btn-promote-swordsman-0')).toHaveText(/↑\s*1$/);
    await expect(page.getByTestId('castle-promo-row-swordsman-0')).toHaveAttribute('data-count', '3');
    await expect(page.getByTestId('castle-promo-row-bowman-0')).toHaveAttribute('data-count', '2');
    await expect(page.getByTestId('btn-promote-swordsman-1')).toBeDisabled();
    await expect(page.getByTestId('btn-promote-bowman-0')).toBeEnabled();
    await page.getByTestId('btn-promote-swordsman-0').click();
    await expect(page.getByTestId('castle-promo-row-swordsman-0')).toHaveAttribute('data-count', '2');
    await expect(page.getByTestId('castle-promo-row-swordsman-1')).toHaveAttribute('data-count', '1');
    await expect(page.getByTestId('btn-promote-swordsman-1')).toBeEnabled();
    await expect(page.getByTestId('castle-promo-gold')).toHaveText('3');

    // Empty Castle warehouse Gold (global stock remains > 0): button disables & warehouse hint shows
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: { economy: { buildings: Array<{ ownerId: number; kind: number; hp: number; inputBuffer: number[] }> } };
        };
      }).s4wnSession;
      const castle = s?.loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
      if (castle) castle.inputBuffer[3] = 0; // ResourceType.Gold = 3
      s?.syncStore();
    });
    await expect(page.getByTestId('castle-promo-gold')).toHaveText('0');
    await expect(page.getByTestId('btn-promote-swordsman-1')).toBeDisabled();
    await expect(page.getByTestId('castle-promo-warehouse-hint')).toBeVisible();

    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: { economy: { buildings: Array<{ ownerId: number; kind: number; hp: number; inputBuffer: number[] }> } };
        };
      }).s4wnSession;
      const castle = s?.loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
      if (castle) castle.inputBuffer[3] = 3;
      s?.syncStore();
    });
    await expect(page.getByTestId('castle-promo-gold')).toHaveText('3');
    await expect(page.getByTestId('btn-promote-swordsman-1')).toBeEnabled();

    // Switch back to Storage tab -> verify Gold deduction reflected in warehouse grid & summary
    await page.getByTestId('btn-castle-tab-storage').click();
    await expect(page.getByTestId('storage-row-3')).toHaveAttribute('data-stored', '3');
    await expect(page.getByTestId('storage-summary')).toContainText('113 stored · max 100/good');

    // 5c. Add friendly GuardTower near enemy GuardTower -> test 3/2 role staffing UI & S2 Attack Planner
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            economy: {
              nextBuildingIndex: number;
              buildings: Array<{
                index: number;
                kind: number;
                x: number;
                y: number;
                hp: number;
                maxHp: number;
                constructionProgress: number;
                isActive: boolean;
                productionProgress: number;
                productionCounter: number;
                inputBuffer: number[];
                outputBuffer: number[];
                assignedSettlers: number[];
                maxSettlers: number;
                destructionTimer: number | null;
                destructionProgress: number | null;
                ownerId: number;
                garrisonUnitIds: number[];
                desiredSwordsmen?: number;
                desiredBowmen?: number;
              }>;
              garrisonUnit: (bIdx: number, uId: number) => boolean;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                garrison: (bIdx: number) => void;
              };
            };
          };
        };
      }).s4wnSession!;
      const enemyTower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId !== 1 && b.hp > 0)!;
      const friendlyTower = {
        index: s.loop.economy.nextBuildingIndex++,
        kind: 18,
        x: Math.max(4, enemyTower.x - 10),
        y: enemyTower.y,
        hp: 300,
        maxHp: 300,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [] as number[],
        desiredSwordsmen: 2,
        desiredBowmen: 1,
      };
      s.loop.economy.buildings.push(friendlyTower);
      const swIds: number[] = [];
      for (let i = 0; i < 2; i++) {
        const sw = s.loop.unitManager.spawnUnit(1, friendlyTower.x, friendlyTower.y);
        sw.ownerId = 1;
        sw.rank = i === 0 ? 3 : 0;
        sw.hp = sw.getMaxHp();
        s.loop.economy.garrisonUnit(friendlyTower.index, sw.id);
        sw.garrison(friendlyTower.index);
        swIds.push(sw.id);
      }
      const bw = s.loop.unitManager.spawnUnit(2, friendlyTower.x, friendlyTower.y);
      bw.ownerId = 1;
      s.loop.economy.garrisonUnit(friendlyTower.index, bw.id);
      bw.garrison(friendlyTower.index);

      const castle = s.loop.economy.buildings.find((b) => b.kind === 0 && b.ownerId === 1)!;
      const castleHigh = s.loop.unitManager.spawnUnit(1, castle.x, castle.y);
      castleHigh.ownerId = 1;
      castleHigh.rank = 4;
      castleHigh.hp = castleHigh.getMaxHp();
      s.loop.economy.garrisonUnit(castle.index, castleHigh.id);
      castleHigh.garrison(castle.index);

      const castleLow = s.loop.unitManager.spawnUnit(1, castle.x, castle.y);
      castleLow.ownerId = 1;
      castleLow.rank = 1;
      castleLow.hp = castleLow.getMaxHp();
      s.loop.economy.garrisonUnit(castle.index, castleLow.id);
      castleLow.garrison(castle.index);

      (window as unknown as {
        __exactTransferTestIds?: {
          towerSendId: number;
          towerStayId: number;
          castleStayId: number;
          castleCallId: number;
          castleIndex: number;
          towerIndex: number;
        };
      }).__exactTransferTestIds = {
        towerSendId: swIds[0],
        towerStayId: swIds[1],
        castleStayId: castleHigh.id,
        castleCallId: castleLow.id,
        castleIndex: castle.index,
        towerIndex: friendlyTower.index,
      };

      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = friendlyTower.index;
      s.syncStore();
    });
    const exactIds = await page.evaluate(
      () =>
        (window as unknown as {
          __exactTransferTestIds: {
            towerSendId: number;
            towerStayId: number;
            castleStayId: number;
            castleCallId: number;
            castleIndex: number;
            towerIndex: number;
          };
        }).__exactTransferTestIds,
    );
    await expect(page.getByTestId('tower-garrison-card')).toBeVisible();
    await expect(page.getByTestId('tower-medicine-status')).toBeVisible();
    await expect(page.getByTestId('tower-stationed-list')).toBeVisible();
    await expect(page.getByTestId('tower-castle-reserve-list')).toBeVisible();
    await expect(page.getByTestId('tower-rank-row-swordsman-3')).toBeVisible();
    await expect(page.getByTestId('castle-rank-row-swordsman-1')).toBeVisible();
    const towerSheet = await page.evaluate(() => {
      const sheet = document.querySelector('[data-testid="selection-sheet"]') as HTMLElement | null;
      const topbar = document.querySelector('.m-topbar') as HTMLElement | null;
      const dock = document.querySelector('.m-bottom-dock') as HTMLElement | null;
      if (!sheet || !topbar || !dock) throw new Error('Missing tower sheet, topbar, or dock');
      const sr = sheet.getBoundingClientRect();
      const tr = topbar.getBoundingClientRect();
      const dr = dock.getBoundingClientRect();
      return {
        isTower: sheet.classList.contains('is-tower'),
        top: sr.top,
        bottom: sr.bottom,
        topbarBottom: tr.bottom,
        dockTop: dr.top,
        maxHeightPx: parseFloat(getComputedStyle(sheet).maxHeight),
      };
    });
    expect(towerSheet.isTower).toBe(true);
    expect(towerSheet.top).toBeGreaterThanOrEqual(towerSheet.topbarBottom);
    expect(towerSheet.bottom).toBeLessThanOrEqual(towerSheet.dockTop + 1);
    expect(towerSheet.maxHeightPx).toBeGreaterThanOrEqual(620);

    // Send exact Rank 3 Swordsman from tower to Castle (keep Rank 0 in tower)
    await page.getByTestId('btn-tower-send-rank-swordsman-3').click();
    const afterSend = await page.evaluate((ids) => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            economy: { buildings: Array<{ index: number; garrisonUnitIds?: number[] }> };
            unitManager: { getUnit: (id: number) => { garrisonTargetBuildingIndex: number | null; garrisonBuildingIndex: number | null } | undefined };
          };
        };
      }).s4wnSession!;
      const tw = s.loop.economy.buildings.find((b) => b.index === ids.towerIndex)!;
      const sent = s.loop.unitManager.getUnit(ids.towerSendId)!;
      return {
        sentTarget: sent.garrisonTargetBuildingIndex,
        sentGarrison: sent.garrisonBuildingIndex,
        stayInTower: Boolean(tw.garrisonUnitIds?.includes(ids.towerStayId)),
        sentRemovedFromTower: !tw.garrisonUnitIds?.includes(ids.towerSendId),
      };
    }, exactIds);
    expect(afterSend.sentTarget).toBe(exactIds.castleIndex);
    expect(afterSend.sentGarrison).toBeNull();
    expect(afterSend.stayInTower).toBe(true);
    expect(afterSend.sentRemovedFromTower).toBe(true);

    // Call one Rank 1 Swordsman from Castle to tower (keep Rank 4 General in Castle)
    const beforeCall = await page.evaluate((ids) => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            economy: { buildings: Array<{ index: number; garrisonUnitIds?: number[] }> };
            unitManager: {
              getUnit: (id: number) => { kind: number; rank: number; garrisonTargetBuildingIndex: number | null } | undefined;
              getAliveUnits: () => Array<{ ownerId: number; kind: number; rank: number; garrisonTargetBuildingIndex: number | null }>;
            };
          };
        };
      }).s4wnSession!;
      const castle = s.loop.economy.buildings.find((b) => b.index === ids.castleIndex)!;
      const rank1InCastle = (castle.garrisonUnitIds ?? []).filter((uid) => {
        const u = s.loop.unitManager.getUnit(uid);
        return u && u.kind === 1 && u.rank === 1;
      }).length;
      return { rank1InCastle };
    }, exactIds);
    await page.getByTestId('btn-tower-call-rank-swordsman-1').click();
    const afterCall = await page.evaluate((ids) => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            economy: { buildings: Array<{ index: number; garrisonUnitIds?: number[] }> };
            unitManager: {
              getUnit: (id: number) => { kind: number; rank: number; garrisonTargetBuildingIndex: number | null; garrisonBuildingIndex: number | null } | undefined;
              getAliveUnits: () => Array<{ ownerId: number; kind: number; rank: number; garrisonTargetBuildingIndex: number | null; garrisonBuildingIndex: number | null }>;
            };
          };
        };
      }).s4wnSession!;
      const castle = s.loop.economy.buildings.find((b) => b.index === ids.castleIndex)!;
      const rank1InCastle = (castle.garrisonUnitIds ?? []).filter((uid) => {
        const u = s.loop.unitManager.getUnit(uid);
        return u && u.kind === 1 && u.rank === 1;
      }).length;
      const rank1EnRouteToTower = s.loop.unitManager.getAliveUnits().filter(
        (u) =>
          u.ownerId === 1 &&
          u.kind === 1 &&
          u.rank === 1 &&
          u.garrisonBuildingIndex === null &&
          u.garrisonTargetBuildingIndex === ids.towerIndex,
      ).length;
      return {
        rank1InCastle,
        rank1EnRouteToTower,
        highStaysInCastle: Boolean(castle.garrisonUnitIds?.includes(ids.castleStayId)),
      };
    }, exactIds);
    expect(afterCall.rank1InCastle).toBe(beforeCall.rank1InCastle - 1);
    expect(afterCall.rank1EnRouteToTower).toBeGreaterThanOrEqual(1);
    expect(afterCall.highStaysInCastle).toBe(true);

    // Scalability check: 20 Swordsmen in Castle render at most 5 compact rank rows (not 20 rows)
    const castleCount20 = await page.evaluate((ids) => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: {
            state: { isPaused: boolean };
            economy: {
              buildings: Array<{
                index: number;
                x: number;
                y: number;
                garrisonUnitIds?: number[];
                desiredSwordsmen?: number;
              }>;
              garrisonUnit: (bIdx: number, uId: number) => boolean;
              ungarrisonUnit: (bIdx: number, uId: number) => boolean;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                rank: number;
                hp: number;
                getMaxHp: () => number;
                garrison: (bIdx: number) => void;
              };
            };
          };
        };
      }).s4wnSession!;
      const prevPaused = s.loop.state.isPaused;
      s.loop.state.isPaused = true;
      const castle = s.loop.economy.buildings.find((b) => b.index === ids.castleIndex)!;
      const tower = s.loop.economy.buildings.find((b) => b.index === ids.towerIndex)!;
      const prevDesiredSw = tower.desiredSwordsmen;
      const existing = [...(castle.garrisonUnitIds ?? [])];
      const tempIds: number[] = [];
      for (const uid of existing) {
        s.loop.economy.ungarrisonUnit(castle.index, uid);
      }
      for (let i = 0; i < 20; i++) {
        const sw = s.loop.unitManager.spawnUnit(1, castle.x, castle.y);
        sw.ownerId = 1;
        sw.rank = i % 5;
        sw.hp = sw.getMaxHp();
        s.loop.economy.garrisonUnit(castle.index, sw.id);
        sw.garrison(castle.index);
        tempIds.push(sw.id);
      }
      (window as unknown as {
        __tempCastleReserve?: {
          existing: number[];
          tempIds: number[];
          prevPaused: boolean;
          prevDesiredSw?: number;
        };
      }).__tempCastleReserve = {
        existing,
        tempIds,
        prevPaused,
        prevDesiredSw,
      };
      s.syncStore();
      return castle.garrisonUnitIds?.length ?? 0;
    }, exactIds);
    expect(castleCount20).toBe(20);
    await expect(page.getByTestId('tower-castle-reserve-list').locator('.m-status-pill')).toHaveText('20');
    const reserveRowCount = await page
      .getByTestId('tower-castle-reserve-list')
      .locator('[data-testid^="castle-rank-row-"]')
      .count();
    expect(reserveRowCount).toBeLessThanOrEqual(5);
    await expect(page.getByTestId('btn-tower-call-rank-swordsman-4')).toBeEnabled();
    await page.getByTestId('btn-tower-call-rank-swordsman-4').click();
    await expect(page.getByTestId('tower-castle-reserve-list').locator('.m-status-pill')).toHaveText('19');
    await page.evaluate((ids) => {
      const w = window as unknown as {
        __tempCastleReserve?: {
          existing: number[];
          tempIds: number[];
          prevPaused: boolean;
          prevDesiredSw?: number;
        };
        s4wnSession?: {
          syncStore: () => void;
          loop: {
            state: { isPaused: boolean };
            economy: {
              buildings: Array<{
                index: number;
                garrisonUnitIds?: number[];
                desiredSwordsmen?: number;
              }>;
              garrisonUnit: (bIdx: number, uId: number) => boolean;
              ungarrisonUnit: (bIdx: number, uId: number) => boolean;
            };
            unitManager: {
              units: Array<{ id: number; garrison: (bIdx: number) => void }>;
            };
          };
        };
      };
      const s = w.s4wnSession!;
      const saved = w.__tempCastleReserve;
      if (!saved) return;
      const castle = s.loop.economy.buildings.find((b) => b.index === ids.castleIndex)!;
      const tower = s.loop.economy.buildings.find((b) => b.index === ids.towerIndex)!;
      const tempSet = new Set(saved.tempIds);
      for (const uid of [...(castle.garrisonUnitIds ?? [])]) {
        s.loop.economy.ungarrisonUnit(castle.index, uid);
      }
      s.loop.unitManager.units = s.loop.unitManager.units.filter((u) => !tempSet.has(u.id));
      for (const uid of saved.existing) {
        const u = s.loop.unitManager.units.find((x) => x.id === uid);
        if (u) {
          s.loop.economy.garrisonUnit(castle.index, uid);
          u.garrison(castle.index);
        }
      }
      tower.desiredSwordsmen = saved.prevDesiredSw;
      s.loop.state.isPaused = saved.prevPaused;
      delete w.__tempCastleReserve;
      s.syncStore();
    }, exactIds);

    // Verify a GuardTower with only 1 stationed soldier disables withdrawal buttons and shows hint
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            economy: {
              nextBuildingIndex: number;
              buildings: Array<Record<string, unknown>>;
              garrisonUnit: (bIdx: number, uId: number) => boolean;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                rank: number;
                garrison: (bIdx: number) => void;
              };
            };
          };
        };
      }).s4wnSession!;
      const castle = s.loop.economy.buildings.find((b) => b.kind === 0 && b.ownerId === 1) as { x: number; y: number };
      const soloTower = {
        index: s.loop.economy.nextBuildingIndex++,
        kind: 18,
        x: Math.max(4, castle.x - 6),
        y: Math.max(4, castle.y - 6),
        hp: 300,
        maxHp: 300,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [] as number[],
        desiredSwordsmen: 1,
        desiredBowmen: 0,
      };
      s.loop.economy.buildings.push(soloTower);
      const sole = s.loop.unitManager.spawnUnit(1, soloTower.x, soloTower.y);
      sole.ownerId = 1;
      sole.rank = 0;
      s.loop.economy.garrisonUnit(soloTower.index, sole.id);
      sole.garrison(soloTower.index);
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = soloTower.index;
      s.syncStore();
    });
    await expect(page.getByTestId('btn-tower-sword-minus')).toBeDisabled();
    await expect(page.getByTestId('btn-tower-send-rank-swordsman-0')).toBeDisabled();
    await expect(page.getByTestId('tower-keep-last-hint')).toBeVisible();

    // Ensure friendlyTower still has 2 stationed Swordsmen for the subsequent S2 assault test
    await page.evaluate((ids) => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            economy: {
              buildings: Array<{ index: number; x: number; y: number; desiredSwordsmen?: number; desiredBowmen?: number }>;
              garrisonUnit: (bIdx: number, uId: number) => boolean;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => { id: number; ownerId: number; garrison: (bIdx: number) => void };
            };
          };
        };
      }).s4wnSession!;
      const tw = s.loop.economy.buildings.find((b) => b.index === ids.towerIndex)!;
      const extra = s.loop.unitManager.spawnUnit(1, tw.x, tw.y);
      extra.ownerId = 1;
      s.loop.economy.garrisonUnit(tw.index, extra.id);
      extra.garrison(tw.index);
      tw.desiredSwordsmen = 2;
      tw.desiredBowmen = 1;
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = ids.towerIndex;
      s.syncStore();
    }, exactIds);
    await page.getByTestId('btn-tower-sword-plus').click();
    await expect(page.getByTestId('tower-sword-target')).toHaveText('3');
    await page.getByTestId('btn-tower-bow-plus').click();
    await expect(page.getByTestId('tower-bow-target')).toHaveText('2');

    // Select hostile enemy GuardTower -> S2 Tower Assault Planner dispatches spare Swordsmen (keeps >= 1 defender)
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            economy: { buildings: Array<{ index: number; kind: number; ownerId: number; hp: number }> };
          };
        };
      }).s4wnSession!;
      const enemyTower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId !== 1 && b.hp > 0)!;
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = enemyTower.index;
      s.syncStore();
    });
    await expect(page.getByTestId('tower-attack-card')).toBeVisible();
    await expect(page.getByTestId('btn-attack-building')).toBeVisible();
    await page.getByTestId('btn-attack-building').click();

    const assaultCheck = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          clearSelection: () => void;
          loop: {
            economy: { buildings: Array<{ index: number; kind: number; ownerId: number; garrisonUnitIds?: number[] }> };
            unitManager: { getAliveUnits: () => Array<{ ownerId: number; assaultTargetBuildingIndex: number | null }> };
          };
        };
      }).s4wnSession!;
      const enemyTower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId !== 1)!;
      const friendlyTower = s.loop.economy.buildings.find((b) => b.kind === 18 && b.ownerId === 1)!;
      const marching = s.loop.unitManager
        .getAliveUnits()
        .filter((u) => u.ownerId === 1 && u.assaultTargetBuildingIndex === enemyTower.index).length;
      s.clearSelection();
      return {
        marching,
        remainingInFriendlyTower: friendlyTower.garrisonUnitIds?.length ?? 0,
      };
    });
    expect(assaultCheck.marching).toBeGreaterThan(0);
    expect(assaultCheck.remainingInFriendlyTower).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('selection-sheet')).not.toBeVisible();

    // 5d. Select a local Sawmill with inputs, output stack, and active worker -> production telemetry renders accurately
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          clearSelection: () => void;
          loop: {
            map: { width: number; height: number; get: (x: number, y: number) => { territory: number } | undefined };
            update: (dt: number) => void;
            economy: {
              buildings: Array<{
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isComplete?: boolean;
                isActive: boolean;
                targetPaused?: boolean;
                inputBuffer: number[];
                assignedSettlers: number[];
              }>;
              addResource: (res: number, amt: number, ownerId?: number) => void;
              tryPlaceBuilding: (kind: number, x: number, y: number, map: unknown, ownerId: number) => {
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isComplete?: boolean;
                isActive: boolean;
                targetPaused?: boolean;
                inputBuffer: number[];
                assignedSettlers: number[];
              } | null;
              logistics: {
                spawnItem: (res: number, x: number, y: number) => void;
              };
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                assignTo: (idx: number) => void;
                workPhase: string;
                workTimer: number;
              };
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const econ = s.loop.economy;
      let sm = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 1 && b.hp > 0) ?? null;
      if (!sm) {
        econ.addResource(11, 20, 1);
        econ.addResource(4, 20, 1);
        const castle = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
        const cx = castle ? castle.x : 18;
        const cy = castle ? castle.y : 18;
        outer: for (let r = 3; r <= 14; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const tx = Math.round(cx + dx);
              const ty = Math.round(cy + dy);
              if (s.loop.map.get(tx, ty)?.territory !== 1) continue;
              const placed = econ.tryPlaceBuilding(1, tx, ty, s.loop.map, 1);
              if (placed) {
                sm = placed;
                break outer;
              }
            }
          }
        }
      }
      if (!sm) throw new Error('Failed to place/locate Sawmill for production telemetry E2E check');
      sm.constructionProgress = 1.0;
      sm.isComplete = true;
      sm.isActive = true;
      sm.targetPaused = false;
      sm.inputBuffer[0] = Math.max(sm.inputBuffer[0] ?? 0, 2);
      if (sm.assignedSettlers.length === 0) {
        const w = s.loop.unitManager.spawnUnit(0, sm.x, sm.y + 0.6);
        w.ownerId = 1;
        w.assignTo(sm.index);
        w.workPhase = 'inside';
        w.workTimer = 0;
        sm.assignedSettlers.push(w.id);
      }
      econ.logistics.spawnItem(11, sm.x, sm.y + 1);
      for (let t = 0; t < 3; t++) {
        s.loop.update(0.4);
      }
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = sm.index;
      s.syncStore();
    });
    await expect(page.getByTestId('prod-info')).toBeVisible();
    await expect(page.getByTestId('prod-state')).toContainText(/Producing/);
    await expect(page.getByTestId('prod-eta')).toContainText(/Next:\s*\d+s/);
    await expect(page.getByTestId('prod-inputs')).toContainText(/\d+\/8/);
    await expect(page.getByTestId('prod-input-0')).toContainText(/\d+\/8/);
    await expect(page.getByTestId('prod-outputs')).toContainText(/\d+\/8/);
    await expect(page.getByTestId('btn-work-area')).toBeHidden();

    // All mine types must always display all 3 foods (Bread=14, Fish=6, Meat=8) at 0/2 and output 0/8
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            economy: {
              nextBuildingIndex: number;
              buildings: Array<{
                index: number;
                kind: number;
                x: number;
                y: number;
                hp: number;
                maxHp: number;
                constructionProgress: number;
                isActive: boolean;
                productionProgress: number;
                productionCounter: number;
                inputBuffer: number[];
                outputBuffer: number[];
                assignedSettlers: number[];
                maxSettlers: number;
                destructionTimer: null;
                destructionProgress: null;
                ownerId: number;
                garrisonUnitIds: number[];
              }>;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const econ = s.loop.economy;
      const castle = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
      const gm = {
        index: econ.nextBuildingIndex++,
        kind: 61, // BuildingType.GoldMine
        x: (castle?.x ?? 20) + 4,
        y: (castle?.y ?? 20) + 4,
        hp: 40,
        maxHp: 40,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 1,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      };
      econ.buildings.push(gm);
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = gm.index;
      s.syncStore();
    });
    await expect(page.getByTestId('prod-input-14')).toContainText('0/8'); // Bread
    await expect(page.getByTestId('prod-input-6')).toContainText('0/8');  // Fish (GoldMine favorite)
    await expect(page.getByTestId('prod-input-8')).toContainText('0/8');  // Meat
    await expect(page.getByTestId('prod-outputs')).toContainText('0/8');
    await expect(page.getByTestId('prod-outputs').locator('[title="Gold Ore"]')).toBeVisible();
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          loop: { economy: { buildings: Array<{ index: number }> } };
        };
      }).s4wnSession;
      if (!s) return;
      const idx = s.loop.economy.buildings.findIndex((b) => b.index === s.selectedBuildingIndex);
      if (idx >= 0) s.loop.economy.buildings.splice(idx, 1);
      s.selectedBuildingIndex = null;
    });

    // Verify GoldSmelter takes Gold Ore (24) + Coal (2) (never Gold Bars 3) and outputs Gold Bars
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            economy: {
              nextBuildingIndex: number;
              buildings: Array<Record<string, unknown>>;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const econ = s.loop.economy;
      const castle = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && (b.hp as number) > 0);
      const gs = {
        index: econ.nextBuildingIndex++,
        kind: 65, // BuildingType.GoldSmelter
        x: ((castle?.x as number) ?? 20) + 5,
        y: ((castle?.y as number) ?? 20) + 4,
        hp: 40,
        maxHp: 40,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 1,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      };
      econ.buildings.push(gs);
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = gs.index;
      s.syncStore();
    });
    await expect(page.getByTestId('prod-input-24')).toHaveAttribute('title', 'Gold Ore');
    await expect(page.getByTestId('prod-input-2')).toHaveAttribute('title', 'Coal');
    await expect(page.getByTestId('prod-input-3')).toHaveCount(0);
    await expect(page.getByTestId('prod-outputs').locator('[title="Gold Bars"]')).toBeVisible();
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          loop: { economy: { buildings: Array<{ index: number }> } };
        };
      }).s4wnSession;
      if (!s) return;
      const idx = s.loop.economy.buildings.findIndex((b) => b.index === s.selectedBuildingIndex);
      if (idx >= 0) s.loop.economy.buildings.splice(idx, 1);
      s.selectedBuildingIndex = null;
    });

    // Castle must NOT show Work Area; completed outdoor Woodcutter MUST show "Work Area"
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          syncStore: () => void;
          loop: {
            economy: {
              buildings: Array<{ index: number; kind: number; ownerId: number; hp: number }>;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const castle = s.loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
      if (castle) {
        s.selectedBuildingIndex = castle.index;
        s.syncStore();
      }
    });
    await expect(page.getByTestId('selection-sheet')).toBeVisible();
    await expect(page.getByTestId('btn-work-area')).toBeHidden();

    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          syncStore: () => void;
          loop: {
            map: { get: (x: number, y: number) => { territory: number } | undefined };
            economy: {
              buildings: Array<{
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isComplete?: boolean;
              }>;
              addResource: (res: number, amt: number, ownerId?: number) => void;
              tryPlaceBuilding: (kind: number, x: number, y: number, map: unknown, ownerId: number) => {
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isComplete?: boolean;
              } | null;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const econ = s.loop.economy;
      let wc = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 12 && b.hp > 0) ?? null;
      if (!wc) {
        econ.addResource(11, 20, 1);
        econ.addResource(4, 20, 1);
        const castle = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
        const cx = castle ? castle.x : 18;
        const cy = castle ? castle.y : 18;
        outer: for (let r = 3; r <= 14; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const tx = Math.round(cx + dx);
              const ty = Math.round(cy + dy);
              if (s.loop.map.get(tx, ty)?.territory !== 1) continue;
              const placed = econ.tryPlaceBuilding(12, tx, ty, s.loop.map, 1);
              if (placed) {
                wc = placed;
                break outer;
              }
            }
          }
        }
      }
      if (!wc) throw new Error('Missing or unplaceable Woodcutter for Work Area E2E check');
      wc.constructionProgress = 1.0;
      wc.isComplete = true;
      s.selectedBuildingIndex = wc.index;
      s.syncStore();
    });
    await expect(page.getByTestId('btn-work-area')).toBeVisible();
    await expect(page.getByTestId('btn-work-area')).toContainText('Work Area');

    await page.evaluate(() => {
      (window as unknown as { s4wnSession?: { clearSelection: () => void } }).s4wnSession?.clearSelection();
    });
    await expect(page.getByTestId('selection-sheet')).toBeHidden();

    // 5e. Tapping a discovered mountain mineral vein opens the ore deposit menu with resource & amount
    const veinCheck = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          handleTapTile: (tx: number, ty: number) => void;
          loop: {
            state: { isPaused: boolean };
            refreshVisibility: () => void;
            map: {
              get: (x: number, y: number) => { visibility: number; territory: number } | undefined;
            };
            geologist: {
              getAllVeins: () => Array<{
                x: number;
                y: number;
                resource: number;
                richness: number;
                remaining: number;
                maxAmount: number;
                discovered: boolean;
              }>;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const v = s.loop.geologist.getAllVeins()[0];
      if (!v) throw new Error('No mineral veins seeded on map');
      const prevPaused = s.loop.state.isPaused;
      s.loop.state.isPaused = true;
      v.discovered = true;
      const t = s.loop.map.get(v.x, v.y);
      if (t) {
        t.territory = 1;
      }
      s.loop.refreshVisibility();
      s.handleTapTile(v.x, v.y);
      return { remaining: v.remaining, maxAmount: v.maxAmount, prevPaused };
    });
    await expect(page.getByTestId('vein-info')).toBeVisible();
    await expect(page.getByTestId('vein-title')).toContainText(/Ore Vein/);
    await expect(page.getByTestId('vein-amount')).toContainText(
      `${veinCheck.remaining}/${veinCheck.maxAmount}`,
    );
    await expect(page.getByTestId('btn-build-vein-mine')).toBeVisible();
    await page.getByTestId('btn-close-selection').click();
    await expect(page.getByTestId('selection-sheet')).toBeHidden();
    await page.evaluate((prevPaused) => {
      const s = (window as unknown as { s4wnSession?: { loop: { state: { isPaused: boolean } } } }).s4wnSession;
      if (s) s.loop.state.isPaused = prevPaused;
    }, veinCheck.prevPaused);

    // 5e-2. Place a Coal Mine over a discovered Coal vein + foreground overlapping Coal vein 1 tile SE:
    // clicking the Mine must select the Mine (not the vein) and sum all matching in-range deposits.
    const multiVeinInfo = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          handleTapTile: (tx: number, ty: number, worldPt?: { x: number; y: number }) => void;
          loop: {
            map: {
              get: (x: number, y: number) => { terrain: string; territory: number; elevation: number } | undefined;
              syncBuildingBlockers: (b: Array<{ x: number; y: number; hp: number; radius?: number }>) => void;
            };
            geologist: {
              ensureVein: (x: number, y: number, r: number, rich: number) => { discovered: boolean; remaining: number; maxAmount: number };
              getMineVeinSummary: (k: number, bx: number, by: number) => { veinCount: number; activeVeinCount: number; remaining: number; maxAmount: number } | null;
            };
            economy: {
              buildings: Array<{ index: number; kind: number; x: number; y: number; hp: number; constructionProgress: number; isActive: boolean }>;
              tryPlaceBuilding: (k: number, x: number, y: number, m: unknown, owner: number) => { index: number; constructionProgress: number; isActive: boolean } | null;
              removeBuilding: (idx: number) => boolean;
            };
            refreshVisibility: () => void;
          };
        };
      }).s4wnSession!;
      const mx = 36;
      const my = 18;
      const savedTiles: Array<{ x: number; y: number; terrain: string; territory: number; elevation: number }> = [];
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const tile = s.loop.map.get(mx + dx, my + dy);
          if (tile) {
            savedTiles.push({ x: mx + dx, y: my + dy, terrain: tile.terrain, territory: tile.territory, elevation: tile.elevation });
            tile.terrain = 'mountain';
            tile.territory = 1;
            tile.elevation = 2;
          }
        }
      }
      const COAL = 2;
      const vMain = s.loop.geologist.ensureVein(mx, my, COAL, 2); // 40 Coal
      const vNear = s.loop.geologist.ensureVein(mx + 2, my, COAL, 1); // 20 Coal
      const vFg = s.loop.geologist.ensureVein(mx, my + 1, COAL, 1); // 20 Coal foreground overlapping
      vMain.discovered = true;
      vNear.discovered = true;
      vFg.discovered = true;
      const mine = s.loop.economy.tryPlaceBuilding(62, mx, my, s.loop.map, 1); // 62 = CoalMine
      if (!mine) throw new Error('Failed to place test CoalMine');
      mine.constructionProgress = 1.0;
      mine.isActive = true;
      s.loop.map.syncBuildingBlockers(
        s.loop.economy.buildings.map((b) => ({
          x: b.x,
          y: b.y,
          hp: b.hp,
          radius: b.kind === 0 || b.kind === 19 || b.kind === 59 ? 1 : 0,
        })),
      );
      s.loop.refreshVisibility();
      const worldPt = { x: (mx - my) * 32, y: (mx + my) * 16 - 2 * 10 };
      const expected = s.loop.geologist.getMineVeinSummary(62, mx, my)!;
      s.handleTapTile(mx, my, { x: worldPt.x, y: worldPt.y - 12 });
      return {
        mineIndex: mine.index,
        savedTiles,
        expectedRem: expected.remaining,
        expectedMax: expected.maxAmount,
        expectedActive: expected.activeVeinCount,
        expectedTotal: expected.veinCount,
      };
    });
    await expect(page.getByTestId('vein-info')).toBeHidden();
    await expect(page.getByTestId('mine-veins-card')).toBeVisible();
    await expect(page.getByTestId('mine-veins-count')).toContainText(
      `${multiVeinInfo.expectedActive}/${multiVeinInfo.expectedTotal}`,
    );
    await expect(page.getByTestId('mine-veins-amount')).toContainText(
      `${multiVeinInfo.expectedRem}/${multiVeinInfo.expectedMax}`,
    );
    await expect(page.getByTestId('mine-vein-chips')).toBeVisible();
    await page.getByTestId('btn-close-selection').click();
    await page.evaluate(({ mineIndex, savedTiles }) => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            map: {
              get: (x: number, y: number) => { terrain: string; territory: number; elevation: number } | undefined;
              syncBuildingBlockers: (b: Array<{ x: number; y: number; hp: number; radius?: number }>) => void;
            };
            economy: {
              buildings: Array<{ x: number; y: number; hp: number; kind: number }>;
              removeBuilding: (i: number) => boolean;
            };
          };
        };
      }).s4wnSession!;
      s.loop.economy.removeBuilding(mineIndex);
      for (const st of savedTiles) {
        const t = s.loop.map.get(st.x, st.y);
        if (t) {
          t.terrain = st.terrain;
          t.territory = st.territory;
          t.elevation = st.elevation;
        }
      }
      s.loop.map.syncBuildingBlockers(
        s.loop.economy.buildings.map((b) => ({
          x: b.x,
          y: b.y,
          hp: b.hp,
          radius: b.kind === 0 || b.kind === 19 || b.kind === 59 ? 1 : 0,
        })),
      );
    }, { mineIndex: multiVeinInfo.mineIndex, savedTiles: multiVeinInfo.savedTiles });

    // 5f. Verify mountain mines can be placed tightly (2 tiles apart) while 1-tile overlap is rejected
    const mineSpacing = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          store: { state: { placingBuilding: number | null }; update: (p: { placingBuilding: number | null }) => void };
          isPlacementTileValid: (x: number, y: number) => boolean;
          loop: {
            map: { get: (x: number, y: number) => { terrain: string; territory: number } | undefined };
            economy: {
              tryPlaceBuilding: (kind: number, x: number, y: number, map: unknown, ownerId: number) => { index: number } | null;
              removeBuilding: (idx: number) => boolean;
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const map = s.loop.map;
      const savedTiles: Array<{ x: number; y: number; terrain: string; territory: number }> = [];
      const cx = 42;
      const cy = 18;
      for (let dx = 0; dx <= 2; dx++) {
        const t = map.get(cx + dx, cy);
        if (t) {
          savedTiles.push({ x: cx + dx, y: cy, terrain: t.terrain, territory: t.territory });
          t.terrain = 'Mountain';
          t.territory = 1;
        }
      }
      const prevPlacing = s.store.state.placingBuilding;
      const coal = s.loop.economy.tryPlaceBuilding(62, cx, cy, map, 1); // BuildingType.CoalMine
      s.store.update({ placingBuilding: 63 }); // BuildingType.IronOreMine
      const adjValid = s.isPlacementTileValid(cx + 1, cy);
      const twoTilesValid = s.isPlacementTileValid(cx + 2, cy);
      const adjPlaced = s.loop.economy.tryPlaceBuilding(63, cx + 1, cy, map, 1);
      const closePlaced = s.loop.economy.tryPlaceBuilding(63, cx + 2, cy, map, 1);

      if (coal) s.loop.economy.removeBuilding(coal.index);
      if (adjPlaced) s.loop.economy.removeBuilding(adjPlaced.index);
      if (closePlaced) s.loop.economy.removeBuilding(closePlaced.index);
      s.store.update({ placingBuilding: prevPlacing });
      for (const st of savedTiles) {
        const t = map.get(st.x, st.y);
        if (t) {
          t.terrain = st.terrain;
          t.territory = st.territory;
        }
      }
      return {
        coalOk: coal !== null,
        adjValid,
        twoTilesValid,
        adjRejected: adjPlaced === null,
        closeOk: closePlaced !== null,
      };
    });
    expect(mineSpacing).toEqual({
      coalOk: true,
      adjValid: false,
      twoTilesValid: true,
      adjRejected: true,
      closeOk: true,
    });

    // 6. Exercise Settlers, Goods, Army, and Map drawers
    await page.getByTestId('dock-settlers').click();
    await expect(page.getByTestId('settlers-drawer')).toBeVisible();
    await expect(page.getByTestId('settlers-housing-summary')).toHaveText('28/28');

    // Complete a SmallResidence -> immediately 38/38 + housing-info card (+10), then demolish -> 28/28
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          selectedBuildingIndex: number | null;
          selectedUnitIds: Set<number>;
          syncStore: () => void;
          loop: {
            update: (dt: number) => void;
            economy: {
              nextBuildingIndex: number;
              buildings: Array<{
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                maxHp: number;
                x: number;
                y: number;
                constructionProgress: number;
                isActive: boolean;
                productionProgress: number;
                productionCounter: number;
                inputBuffer: number[];
                outputBuffer: number[];
                assignedSettlers: number[];
                maxSettlers: number;
                destructionTimer: null;
                destructionProgress: null;
                garrisonUnitIds: number[];
              }>;
            };
          };
        };
      }).s4wnSession!;
      const castle = s.loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0)!;
      const idx = s.loop.economy.nextBuildingIndex++;
      s.loop.economy.buildings.push({
        index: idx,
        kind: 82, // BuildingType.SmallResidence
        x: castle.x + 5,
        y: castle.y + 1,
        hp: 150,
        maxHp: 150,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      });
      const prevState = {
        isPaused: (s.loop as unknown as { state: { isPaused: boolean; gameSpeed: number } }).state.isPaused,
        gameSpeed: (s.loop as unknown as { state: { isPaused: boolean; gameSpeed: number } }).state.gameSpeed,
      };
      (window as unknown as { __prevHouseSimState?: typeof prevState }).__prevHouseSimState = prevState;
      const st = (s.loop as unknown as { state: { isPaused: boolean; gameSpeed: number } }).state;
      st.isPaused = false;
      st.gameSpeed = 1;
      s.loop.update(0.401);
      st.isPaused = true;
      s.selectedUnitIds.clear();
      s.selectedBuildingIndex = idx;
      s.syncStore();
    });
    await expect(page.getByTestId('settlers-housing-summary')).toHaveText('28/38');

    // Close settlers drawer so SelectionPanel shows the SmallResidence housing card & live spawning bar
    await page.getByTestId('dock-settlers').click();
    await expect(page.getByTestId('housing-info')).toBeVisible();
    await expect(page.getByTestId('housing-info')).toContainText('+10');
    await expect(page.getByTestId('housing-prod-state')).toBeVisible();
    await expect(page.getByTestId('housing-prod-bar')).toBeVisible();

    // Advance 6 ticks (stepped individually at 1x) -> 1 settler emerges (29/38)
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: { state: { isPaused: boolean; gameSpeed: number }; update: (dt: number) => void };
        };
      }).s4wnSession!;
      s.loop.state.isPaused = false;
      s.loop.state.gameSpeed = 1;
      for (let i = 0; i < 6; i++) s.loop.update(0.401);
      s.loop.state.isPaused = true;
      s.syncStore();
    });
    await page.getByTestId('dock-settlers').click();
    await expect(page.getByTestId('settlers-housing-summary')).toHaveText('29/38');
    await page.getByTestId('dock-settlers').click();

    // Advance 60 more ticks -> all 10 settlers moved in (38/38), spawning bar hides
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: { state: { isPaused: boolean; gameSpeed: number }; update: (dt: number) => void };
        };
      }).s4wnSession!;
      s.loop.state.isPaused = false;
      s.loop.state.gameSpeed = 1;
      for (let i = 0; i < 60; i++) s.loop.update(0.401);
      s.loop.state.isPaused = true;
      s.syncStore();
    });
    await expect(page.getByTestId('housing-prod-bar')).toBeHidden();
    await page.getByTestId('dock-settlers').click();
    await expect(page.getByTestId('settlers-housing-summary')).toHaveText('38/38');
    await page.getByTestId('dock-settlers').click();

    await page.locator('.m-action-btn.danger').click();
    await page.locator('.m-action-btn.danger').click();
    await expect(page.getByTestId('selection-sheet')).toBeHidden();

    await page.getByTestId('dock-settlers').click();
    await expect(page.getByTestId('settlers-housing-summary')).toHaveText('28/28');
    await page.evaluate(() => {
      const w = window as unknown as {
        __prevHouseSimState?: { isPaused: boolean; gameSpeed: number };
        s4wnSession?: { loop: { state: { isPaused: boolean; gameSpeed: number } } };
      };
      if (w.s4wnSession && w.__prevHouseSimState) {
        w.s4wnSession.loop.state.isPaused = w.__prevHouseSimState.isPaused;
        w.s4wnSession.loop.state.gameSpeed = w.__prevHouseSimState.gameSpeed;
        delete w.__prevHouseSimState;
      }
    });

    await page.getByTestId('dock-economy').click();
    await expect(page.getByTestId('economy-drawer')).toBeVisible();
    await expect(page.getByTestId('economy-drawer')).not.toContainText(/Brewery|Brauerei/i);
    await expect(page.getByTestId('economy-drawer')).toContainText(/Bakery|Bäckerei/i);
    // Coal must list all 4 consumers and every visible rule must have exactly 1 active priority button
    await expect(page.getByTestId('dist-row-2-66')).toBeVisible(); // Coal -> IronSmelter (default 4)
    await expect(page.getByTestId('dist-row-2-65')).toBeVisible(); // Coal -> GoldSmelter (default 3)
    await expect(page.getByTestId('dist-row-2-5')).toBeVisible(); // Coal -> Weaponsmith (default 4)
    await expect(page.getByTestId('dist-row-2-4')).toBeVisible(); // Coal -> Toolsmith (default 3)
    await expect(page.getByTestId('dist-row-14-62')).toBeVisible(); // Bread -> CoalMine (default 4)
    const activeAudit = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('[data-testid^="dist-row-"]'));
      return {
        rowCount: rows.length,
        badRows: rows
          .filter((r) => r.querySelectorAll('.m-dist-prio-btn.active').length !== 1)
          .map((r) => r.getAttribute('data-testid')),
      };
    });
    expect(activeAudit.rowCount).toBeGreaterThanOrEqual(15);
    expect(activeAudit.badRows).toEqual([]);
    await expect(page.getByTestId('btn-dist-prio-2-66-4')).toHaveClass(/active/);
    await expect(page.getByTestId('btn-dist-prio-2-5-4')).toHaveClass(/active/);
    await expect(page.getByTestId('btn-dist-prio-14-62-4')).toHaveClass(/active/);
    await page.getByTestId('btn-dist-prio-2-65-5').click();
    await expect(page.getByTestId('btn-dist-prio-2-65-5')).toHaveClass(/active/);
    await page.getByTestId('btn-dist-reset-priorities').click();
    await expect(page.getByTestId('btn-dist-prio-2-65-3')).toHaveClass(/active/);
    await page.getByTestId('btn-economy-tab-targets').click();
    await expect(page.getByTestId('dist-target-val-12')).toHaveText('∞');
    await page.getByTestId('btn-dist-target-plus-12').click();
    await expect(page.getByTestId('dist-target-val-12')).toHaveText('5');
    await page.getByTestId('btn-dist-reset-targets').click();
    await expect(page.getByTestId('dist-target-val-12')).toHaveText('∞');

    await page.getByTestId('dock-army').click();
    await expect(page.getByTestId('army-drawer')).toBeVisible();
    await expect(page.getByTestId('army-need-barracks')).toHaveCount(0);
    await expect(page.getByTestId('btn-focus-barracks')).toHaveCount(0);
    await expect(page.getByTestId('army-drawer')).not.toContainText('Train Sword');
    await expect(page.getByTestId('army-drawer')).not.toContainText('Train Archer');
    await expect(page.getByTestId('army-courage-card')).toBeVisible();
    await expect(page.getByTestId('army-rank-breakdown')).toBeVisible();
    await expect(page.getByTestId('army-courage-score')).toHaveText('0/100');
    await expect(page.getByTestId('army-courage-bonuses')).toContainText('+0%');
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: { economy: { grantCourageFromOffering: (ownerId: number, count: number) => number } };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      s.loop.economy.grantCourageFromOffering(1, 5);
      s.syncStore();
    });
    await expect(page.getByTestId('army-courage-score')).toHaveText('50/100');
    await expect(page.getByTestId('army-courage-bonuses')).toContainText('+20%');
    await expect(page.getByTestId('army-courage-bonuses')).toContainText('+15%');
    await page.getByTestId('btn-army-tab-towers').click();
    await expect(page.getByTestId('army-towers-list')).toBeVisible();
    await expect(page.getByTestId('btn-all-towers-minimal')).toBeVisible();
    await expect(page.getByTestId('btn-all-towers-balanced')).toBeVisible();
    await expect(page.getByTestId('btn-all-towers-full')).toBeVisible();
    await page.getByTestId('btn-army-tab-doctrine').click();
    await page.getByTestId('btn-doctrine-order-weakest').click();
    await page.getByTestId('btn-doctrine-fill-balanced').click();
    await expect(page.getByTestId('btn-doctrine-order-weakest')).toHaveClass(/active/);
    await expect(page.getByTestId('btn-doctrine-fill-balanced')).toHaveClass(/active/);
    const updatedDoctrine = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: { loop: { getMilitaryDoctrine: (pid: number) => { staffingOrder: string; defaultTowerFill: string } } };
      }).s4wnSession!;
      return s.loop.getMilitaryDoctrine(1);
    });
    expect(updatedDoctrine).toEqual({ staffingOrder: 'weakest', defaultTowerFill: 'balanced' });
    await page.getByTestId('btn-army-tab-overview').click();

    // Verify invalid building index recruitment is rejected, clear Castle Weapons to test 0 -> 2 -> 1 flow
    const recruitBaseline = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          focusCastle: (instant?: boolean) => void;
          recruitUnit: (role: 'swordsman' | 'archer' | 'geologist', buildingIndex?: number) => void;
          syncStore: () => void;
          loop: {
            state: { isPaused: boolean };
            economy: {
              resources: Record<number, number>;
              buildings: Array<{
                index: number;
                kind: number;
                ownerId: number;
                hp: number;
                inputBuffer: Record<number, number>;
                garrisonUnitIds: number[];
              }>;
            };
            unitManager: {
              getAliveUnits: () => Array<{ ownerId: number; kind: number }>;
            };
          };
        };
      }).s4wnSession!;
      const prevPaused = s.loop.state.isPaused;
      s.loop.state.isPaused = true;
      const econ = s.loop.economy;
      const castle = econ.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
      if (!castle) throw new Error('Castle missing for recruitment E2E check');
      const countSwords = () =>
        s.loop.unitManager.getAliveUnits().filter((u) => u.ownerId === 1 && u.kind === 1).length;
      const before = countSwords();
      // Invalid buildingIndex must fail without creating a soldier
      s.recruitUnit('swordsman', -1);
      const afterInvalidAttempt = countSwords();
      if (afterInvalidAttempt !== before) {
        throw new Error(`Expected no soldier with invalid index, got ${before} -> ${afterInvalidAttempt}`);
      }
      // Clear Castle + global Weapons so live carriers don't race the 0 disabled & 2 -> 1 assertions
      castle.inputBuffer[13] = 0; // ResourceType.Weapons = 13
      econ.resources[13] = 0;
      s.focusCastle(true);
      s.syncStore();
      return { before, prevPaused };
    });

    await page.getByTestId('btn-focus-castle').click();
    await page.mouse.click(195, 422);
    await expect(page.getByTestId('selection-sheet')).toBeVisible();
    await page.getByTestId('btn-castle-tab-military').click();
    await expect(page.getByTestId('castle-recruit-card')).toBeVisible();
    await expect(page.getByTestId('castle-recruit-weapons')).toContainText('0');
    await expect(page.getByTestId('btn-train-swordsman')).toBeDisabled();
    await expect(page.getByTestId('btn-train-archer')).toBeDisabled();

    // Deliver 2 physical Weapons into Castle warehouse -> buttons enable
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          syncStore: () => void;
          loop: {
            economy: {
              resources: Record<number, number>;
              buildings: Array<{ kind: number; ownerId: number; hp: number; inputBuffer: Record<number, number> }>;
            };
          };
        };
      }).s4wnSession!;
      const castle = s.loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
      if (!castle) throw new Error('Castle missing');
      castle.inputBuffer[13] = 2; // ResourceType.Weapons = 13
      s.loop.economy.resources[13] = 2;
      s.syncStore();
    });
    await expect(page.getByTestId('castle-recruit-weapons')).toContainText('2');
    await expect(page.getByTestId('btn-train-swordsman')).toBeEnabled();
    await expect(page.getByTestId('btn-train-archer')).toBeEnabled();

    await page.getByTestId('btn-train-swordsman').click();

    // Immediately after click, Settler is walking (not instantaneously converted)
    const afterClick = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            unitManager: {
              getAliveUnits: () => Array<{
                id: number;
                ownerId: number;
                kind: number;
                recruitBarracksIndex: number | null;
              }>;
            };
          };
        };
      }).s4wnSession!;
      const units = s.loop.unitManager.getAliveUnits().filter((u) => u.ownerId === 1);
      const rec = units.find((u) => u.recruitBarracksIndex !== null) ?? null;
      return {
        swords: units.filter((u) => u.kind === 1).length,
        recruiting: units.filter((u) => u.recruitBarracksIndex !== null).length,
        recruitUnitId: rec?.id ?? null,
        recruitKind: rec?.kind ?? null,
      };
    });
    expect(afterClick.swords).toBe(recruitBaseline.before);
    expect(afterClick.recruiting).toBe(1);
    expect(afterClick.recruitUnitId).not.toBeNull();
    expect(afterClick.recruitKind).toBe(0);

    // Step simulation until the tracked settler walks to Castle door, consumes 1 weapon, trains & graduates inside Castle garrison
    const resultAfterTraining = await page.evaluate(
      ({ recruitUnitId, prevPaused }: { recruitUnitId: number; prevPaused: boolean }) => {
        const s = (window as unknown as {
          s4wnSession?: {
            clearSelection: () => void;
            loop: {
              state: { isPaused: boolean };
              update: (dt: number) => void;
              economy: {
                buildings: Array<{
                  index: number;
                  kind: number;
                  ownerId: number;
                  hp: number;
                  inputBuffer: Record<number, number>;
                  garrisonUnitIds: number[];
                }>;
              };
              unitManager: {
                getAliveUnits: () => Array<{
                  id: number;
                  ownerId: number;
                  kind: number;
                  recruitBarracksIndex: number | null;
                  garrisonBuildingIndex: number | null;
                  garrisonTargetBuildingIndex: number | null;
                }>;
              };
            };
          };
        }).s4wnSession!;
        const findTracked = () =>
          s.loop.unitManager.getAliveUnits().find((u) => u.id === recruitUnitId) ?? null;
        s.loop.state.isPaused = false;
        for (let i = 0; i < 200; i++) {
          s.loop.update(0.4);
          const u = findTracked();
          if (u && u.kind === 1 && u.recruitBarracksIndex === null) break;
        }
        s.loop.state.isPaused = prevPaused;
        const castle = s.loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === 0 && b.hp > 0);
        const rec = findTracked();
        const graduated = Boolean(rec && rec.kind === 1 && rec.recruitBarracksIndex === null);
        const weaponsLeft = castle?.inputBuffer[13] ?? 0;
        const inCastleGarrison = Boolean(
          rec && castle && rec.garrisonBuildingIndex === castle.index && castle.garrisonUnitIds.includes(rec.id),
        );
        const dispatchedFromCastle = Boolean(rec && rec.garrisonTargetBuildingIndex !== null);
        s.clearSelection();
        return { graduated, weaponsLeft, inCastleGarrison, dispatchedFromCastle };
      },
      { recruitUnitId: afterClick.recruitUnitId!, prevPaused: recruitBaseline.prevPaused },
    );
    expect(resultAfterTraining.graduated).toBe(true);
    expect(resultAfterTraining.weaponsLeft).toBe(1);
    expect(resultAfterTraining.inCastleGarrison || resultAfterTraining.dispatchedFromCastle).toBe(true);

    // 6b. Verify Castle HQ Geologist (via Mountain panel) and Scout (via Border Stone panel)
    const geoTarget = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            map: {
              width: number;
              height: number;
              get: (x: number, y: number) => { terrain: string; explored: boolean; territory: number } | undefined;
            };
            unitManager: {
              getAliveUnits: () => Array<{ id: number; ownerId: number; kind: number; x: number; y: number; isInsideBuilding: boolean }>;
            };
          };
          focusTile: (x: number, y: number) => void;
          selectedMountainCoord: { x: number; y: number } | null;
          selectedBorderStoneCoord: { x: number; y: number; wx: number; wy: number } | null;
          syncStore: () => void;
        };
      }).s4wnSession!;
      const p1Castle = s.loop.unitManager.getAliveUnits().find((u) => u.ownerId === 1 && u.kind === 5);
      if (!p1Castle) throw new Error('Missing starting HQ Geologist');
      const p1Scout = s.loop.unitManager.getAliveUnits().find((u) => u.ownerId === 1 && u.kind === 12);
      if (!p1Scout) throw new Error('Missing starting HQ Scout');
      const startInside = p1Castle.isInsideBuilding && p1Scout.isInsideBuilding;

      let bestMtn: { x: number; y: number; d: number } | null = null;
      for (let y = 2; y < s.loop.map.height - 2; y++) {
        for (let x = 2; x < s.loop.map.width - 2; x++) {
          const t = s.loop.map.get(x, y);
          if (!t || (t.terrain !== 'Mountain' && t.terrain !== 'Snow')) continue;
          const d = Math.hypot(x - p1Castle.x, y - p1Castle.y);
          if (!bestMtn || d < bestMtn.d) bestMtn = { x, y, d };
        }
      }
      if (!bestMtn) throw new Error('No mountain tile found on map');
      const mTile = s.loop.map.get(bestMtn.x, bestMtn.y)!;
      mTile.explored = true;
      (s as unknown as { selectedMountainCoord: { x: number; y: number } | null }).selectedMountainCoord = {
        x: bestMtn.x,
        y: bestMtn.y,
      };
      s.syncStore();
      return { startInside, mtnX: bestMtn.x, mtnY: bestMtn.y };
    });
    expect(geoTarget.startInside).toBe(true);
    await expect(page.getByTestId('mountain-panel')).toBeVisible();
    await page.getByTestId('btn-send-geologist').click();

    const geoSurveyed = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            geologist: { getSurveyedTileCount: () => number };
            unitManager: {
              getAliveUnits: () => Array<{ id: number; ownerId: number; kind: number; x: number; y: number; isInsideBuilding: boolean }>;
            };
            update: (dt: number) => void;
          };
        };
      }).s4wnSession!;
      const geo = s.loop.unitManager.getAliveUnits().find((u) => u.ownerId === 1 && u.kind === 5)!;
      const exited = !geo.isInsideBuilding;
      for (let t = 0; t < 240; t++) {
        s.loop.update(0.4);
      }
      return { exited, surveyedCount: s.loop.geologist.getSurveyedTileCount() };
    });
    expect(geoSurveyed.exited).toBe(true);
    expect(geoSurveyed.surveyedCount).toBeGreaterThanOrEqual(1);

    // Select a player border stone adjacent to unexplored fog and dispatch Scout
    const scoutSetup = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            map: {
              width: number;
              height: number;
              get: (x: number, y: number) => { territory: number; explored: boolean } | undefined;
              isExplored: (x: number, y: number) => boolean;
            };
          };
          selectedBorderStoneCoord: { x: number; y: number; wx: number; wy: number } | null;
          syncStore: () => void;
        };
      }).s4wnSession!;
      const map = s.loop.map;
      let chosen: { x: number; y: number } | null = null;
      let exploredBefore = 0;
      for (let y = 1; y < map.height - 1; y++) {
        for (let x = 1; x < map.width - 1; x++) {
          if (map.isExplored(x, y)) exploredBefore++;
          if (chosen) continue;
          const t = map.get(x, y);
          if (!t || t.territory !== 1) continue;
          // Ensure unexplored fog exists within radius 10
          let unexp = 0;
          for (let dy = -10; dy <= 10; dy++) {
            for (let dx = -10; dx <= 10; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
              if (dx * dx + dy * dy <= 100 && !map.isExplored(nx, ny)) unexp++;
            }
          }
          if (unexp > 5) chosen = { x, y };
        }
      }
      if (!chosen) throw new Error('No border stone near fog found');
      (s as unknown as {
        selectedBorderStoneCoord: { x: number; y: number; wx: number; wy: number } | null;
      }).selectedBorderStoneCoord = {
        x: chosen.x,
        y: chosen.y,
        wx: chosen.x,
        wy: chosen.y,
      };
      s.syncStore();
      return { exploredBefore };
    });
    await expect(page.getByTestId('border-stone-panel')).toBeVisible();
    await expect(page.getByTestId('btn-send-scout')).toBeEnabled();
    await page.getByTestId('btn-send-scout').click();

    const scoutResult = await page.evaluate((before) => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            map: { width: number; height: number; isExplored: (x: number, y: number) => boolean };
            unitManager: {
              getAliveUnits: () => Array<{ id: number; ownerId: number; kind: number; isInsideBuilding: boolean }>;
            };
            update: (dt: number) => void;
          };
        };
      }).s4wnSession!;
      const scout = s.loop.unitManager.getAliveUnits().find((u) => u.ownerId === 1 && u.kind === 12)!;
      const exited = !scout.isInsideBuilding;
      for (let t = 0; t < 350; t++) {
        s.loop.update(0.4);
      }
      let exploredAfter = 0;
      for (let y = 0; y < s.loop.map.height; y++) {
        for (let x = 0; x < s.loop.map.width; x++) {
          if (s.loop.map.isExplored(x, y)) exploredAfter++;
        }
      }
      return { exited, exploredDelta: exploredAfter - before };
    }, scoutSetup.exploredBefore);
    expect(scoutResult.exited).toBe(true);
    expect(scoutResult.exploredDelta).toBeGreaterThan(0);

    await page.getByTestId('dock-map').click();
    await expect(page.getByTestId('map-drawer')).toBeVisible();

    // 7. Open Pause Menu, Save Settlement, Return to Menu & Continue Saved Game
    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toBeVisible();
    await page.getByTestId('pause-modal').getByRole('button', { name: /Save/i }).click();
    await expect(page.getByTestId('pause-modal')).toBeHidden();

    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toBeVisible();
    const progBarBtn = page.getByTestId('pause-btn-progress-bars');
    await expect(progBarBtn).toBeVisible();
    await expect(progBarBtn).toHaveAttribute('aria-pressed', 'true');
    await progBarBtn.click();
    await expect(progBarBtn).toHaveAttribute('aria-pressed', 'false');
    await progBarBtn.click();
    await expect(progBarBtn).toHaveAttribute('aria-pressed', 'true');
    const bldgNamesOffBtn = page.getByTestId('pause-btn-building-names-off');
    const bldgNamesSmallBtn = page.getByTestId('pause-btn-building-names-small');
    const bldgNamesLargeBtn = page.getByTestId('pause-btn-building-names-large');
    await expect(bldgNamesOffBtn).toBeVisible();
    await expect(bldgNamesSmallBtn).toBeVisible();
    await expect(bldgNamesLargeBtn).toBeVisible();
    await expect(bldgNamesOffBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(bldgNamesSmallBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(bldgNamesLargeBtn).toHaveAttribute('aria-pressed', 'false');
    await bldgNamesOffBtn.click();
    await expect(bldgNamesOffBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(bldgNamesSmallBtn).toHaveAttribute('aria-pressed', 'false');
    await bldgNamesLargeBtn.click();
    await expect(bldgNamesLargeBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(bldgNamesOffBtn).toHaveAttribute('aria-pressed', 'false');
    await bldgNamesSmallBtn.click();
    await expect(bldgNamesSmallBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(bldgNamesLargeBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('pause-btn-fullscreen')).toBeVisible();
    await expect(page.getByTestId('pause-btn-wakelock')).toBeVisible();
    await expect(page.getByTestId('bg-sim-note')).toBeVisible();
    await expect(page.getByTestId('btn-download-debug-dump')).toBeVisible();
    await expect(page.getByTestId('btn-report-github-issue')).toBeVisible();
    const [debugDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('btn-download-debug-dump').click(),
    ]);
    expect(debugDownload.suggestedFilename()).toMatch(/^sce-debug-dump-\d{8}-\d{6}-t\d+\.json$/);
    const debugStream = await debugDownload.createReadStream();
    expect(debugStream).not.toBeNull();
    const debugChunks: Buffer[] = [];
    for await (const chunk of debugStream!) debugChunks.push(Buffer.from(chunk));
    const parsedDump = JSON.parse(Buffer.concat(debugChunks).toString('utf8'));
    expect(parsedDump.meta?.schemaVersion).toBe(1);
    expect(parsedDump.actionLog?.entries?.some((e: { type: string }) => e.type === 'session_start')).toBe(true);
    expect(parsedDump.actionLog?.entries?.some((e: { type: string }) => e.type === 'session_save')).toBe(true);
    expect(parsedDump.diagnostics).toBeTruthy();
    expect(parsedDump.snapshot?.buildings?.length).toBeGreaterThan(0);
    await page.getByTestId('pause-modal').getByRole('button', { name: /Menu|Quit/i }).click();
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.getByTestId('btn-continue-save')).toBeVisible();

    await page.getByTestId('btn-continue-save').click();
    await expect(page.getByTestId('topbar-resources')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#renderCanvas')).toBeVisible();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = (window as unknown as {
              s4wnSession?: {
                renderer?: { initialized?: boolean; terrainLayer?: { children?: unknown[] } };
                loop?: { seatNations?: Record<number, string> };
              };
            }).s4wnSession;
            return Boolean(
              s?.renderer?.initialized &&
                (s.renderer.terrainLayer?.children?.length ?? 0) > 0 &&
                s.loop?.seatNations?.[1] === 'vikings',
            );
          }),
        { timeout: 15000 },
      )
      .toBe(true);

    // 8. Verify zero HTTP 4xx/5xx, page errors, or console errors
    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('switching language to German translates Main Menu, Dock, Build Drawer & Pause Modal live', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');
    await expect(page.getByTestId('main-menu')).toBeVisible();

    await page.getByTestId('lang-de').click();
    await expect(page.getByTestId('tab-solo')).toContainText('Solo gegen KI');
    await expect(page.getByTestId('main-menu')).toContainText('Spielerfarbe');
    await expect(page.getByTestId('btn-start-solo')).toContainText('Siedlung starten');

    await page.getByTestId('btn-start-solo').click();
    await expect(page.locator('#renderCanvas')).toBeVisible();
    await expect(page.getByTestId('dock-build')).toBeVisible({ timeout: 15000 });

    await expect(page.getByTestId('dock-build')).toContainText('Bauen');
    await expect(page.getByTestId('dock-settlers')).toContainText('Siedler');
    await expect(page.getByTestId('dock-economy')).toContainText('Waren');
    await expect(page.getByTestId('dock-army')).toContainText('Armee');
    await expect(page.getByTestId('dock-map')).toContainText('Karte');

    await page.getByTestId('dock-build').click();
    await expect(page.getByTestId('build-subtab-raw')).toContainText('Rohstoffe');
    await expect(page.getByTestId('build-subtab-food')).toContainText('Nahrung');
    await expect(page.getByTestId('build-subtab-smiths')).toContainText('Schmiede');
    await expect(page.getByTestId('build-subtab-settlement')).toContainText('Stadt');
    await expect(page.getByTestId('build-subtab-military')).toContainText('Militär');
    await expect(page.getByTestId('build-subtab-decor')).toContainText('Mut');
    await expect(page.getByTestId('build-btn-12')).toContainText('Holzfällerhütte');
    await expect(page.getByTestId('build-btn-71')).toContainText('Försterhütte');
    await expect(page.getByTestId('build-btn-1')).toContainText('Sägewerk');
    await expect(page.getByTestId('build-counts-12')).toHaveAttribute('title', 'Errichtet: 0');
    await page.getByTestId('build-subtab-military').click();
    await expect(page.getByTestId('build-btn-80')).toContainText('Weinbauer');
    await expect(page.getByTestId('build-btn-89')).toContainText('Winzer');
    await expect(page.getByTestId('build-btn-85')).toHaveCount(0);
    await expect(page.getByTestId('build-btn-86')).toHaveCount(0);
    await page.getByTestId('build-subtab-decor').click();
    await expect(page.getByTestId('build-btn-85')).toContainText('Opferschrein');
    await expect(page.getByTestId('build-btn-86')).toContainText('Pantheon');
    await expect(page.getByTestId('build-btn-90')).toBeVisible();
    await expect(page.getByTestId('decor-courage-small')).toContainText('+5');

    // Emit a structured settlement alert and verify German alert pill & MapDrawer translation
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            state: { ticks: number };
            alertInbox: { push: (a: Record<string, unknown>, cd?: number) => void };
          };
          syncStore: () => void;
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      s.loop.alertInbox.push(
        {
          category: 'construction',
          code: 'building_complete',
          params: { buildingKind: 12, x: 18, y: 20 },
          title: 'Woodcutter complete',
          detail: 'Finished at (18, 20)',
          x: 18,
          y: 20,
          tick: s.loop.state.ticks + 1000,
          dedupeKey: 'e2e-alert-woodcutter',
        },
        0,
      );
      s.syncStore();
    });

    await expect(page.getByTestId('alert-pill')).toContainText('Holzfällerhütte fertiggestellt');

    await page.getByTestId('dock-map').click();
    await expect(page.getByTestId('alert-item').first()).toContainText('Holzfällerhütte fertiggestellt');

    // Top alert banner auto-hides after ~4s while remaining viewable in the bottom-right Map drawer
    await expect(page.getByTestId('alert-pill')).toBeHidden({ timeout: 6500 });
    await expect(page.getByTestId('alert-item').first()).toContainText('Holzfällerhütte fertiggestellt');

    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toContainText('Spielmenü');
    await expect(page.getByTestId('pause-modal')).toContainText('Fortschrittsbalken');
    await expect(page.getByTestId('pause-btn-building-names-off')).toHaveText('Aus');
    await expect(page.getByTestId('pause-btn-building-names-small')).toHaveText('Klein');
    await expect(page.getByTestId('pause-btn-building-names-small')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('pause-btn-building-names-large')).toHaveText('Groß');
    await expect(page.getByTestId('pause-modal')).toContainText('Fortsetzen');

    await page.getByTestId('pause-lang-en').click();
    await expect(page.getByTestId('pause-modal')).toContainText('Game Menu');
    await expect(page.getByTestId('pause-modal')).toContainText('Production Bars');
    await expect(page.getByTestId('pause-btn-building-names-off')).toHaveText('Off');
    await expect(page.getByTestId('pause-btn-building-names-small')).toHaveText('Small');
    await expect(page.getByTestId('pause-btn-building-names-large')).toHaveText('Large');
    await expect(page.getByTestId('pause-modal')).toContainText('Resume');
    await page.getByRole('button', { name: /Resume/i }).click();
    await expect(page.getByTestId('alert-item').first()).toContainText('Woodcutter complete');

    // A fresh alert re-appears briefly in English
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            state: { ticks: number };
            alertInbox: { push: (a: Record<string, unknown>, cd?: number) => void };
          };
          syncStore: () => void;
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      s.loop.alertInbox.push(
        {
          category: 'construction',
          code: 'building_complete',
          params: { buildingKind: 12, x: 18, y: 20 },
          title: 'Woodcutter complete',
          detail: 'Finished at (18, 20)',
          x: 18,
          y: 20,
          tick: s.loop.state.ticks + 1001,
          dedupeKey: 'e2e-alert-woodcutter-en',
        },
        0,
      );
      s.syncStore();
    });
    await expect(page.getByTestId('alert-pill')).toContainText('Woodcutter complete');

    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('portrait phone (390x844): Settlers II campaign Chapters 1 & 2 flow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.getByTestId('first-time-campaign-banner')).toBeVisible();
    await page.getByTestId('tab-campaign').click();
    await expect(page.getByTestId('campaign-card-c1_beginning')).toBeVisible();
    await expect(page.getByTestId('campaign-card-c2_neighbor_gate')).toBeVisible();

    // Launch Chapter I (peaceful learning mission with 7 narrative stages & bottom-bar Chronicle)
    await page.getByTestId('btn-start-campaign-c1_beginning').click();
    await expect(page.getByTestId('dock-campaign')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('campaign-hud')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('campaign-story')).toBeVisible();
    await expect(page.getByTestId('campaign-direction')).toBeVisible();
    await expect(page.getByTestId('btn-focus-gate')).toBeVisible();
    await expect(page.getByTestId('btn-campaign-go')).toBeVisible();

    // Verify 6-tab bottom dock fits cleanly without horizontal overflow on 390x844
    const dockMetrics = await page.evaluate(() => {
      const dock = document.querySelector('.m-bottom-dock') as HTMLElement | null;
      if (!dock) return null;
      const btns = Array.from(dock.querySelectorAll('.m-dock-btn')) as HTMLElement[];
      return {
        count: btns.length,
        scrollWidth: dock.scrollWidth,
        clientWidth: dock.clientWidth,
        minHeight: Math.min(...btns.map((b) => b.getBoundingClientRect().height)),
      };
    });
    expect(dockMetrics?.count).toBe(6);
    expect(dockMetrics!.scrollWidth).toBeLessThanOrEqual(dockMetrics!.clientWidth + 1);
    expect(dockMetrics!.minHeight).toBeGreaterThanOrEqual(44);

    // Switch to Captain's Log subtab and verify Entry 1 is visible, then switch back
    await page.getByTestId('campaign-tab-log').click();
    await expect(page.getByTestId('campaign-chronicle-log')).toBeVisible();
    await expect(page.getByTestId('campaign-log-entry-1')).toBeVisible();
    await page.getByTestId('campaign-tab-current').click();
    await expect(page.getByTestId('campaign-story')).toBeVisible();

    // Go CTA closes Chronicle and displays compact 1-line campaign goal bar above map
    await page.getByTestId('btn-campaign-go').click();
    await expect(page.getByTestId('campaign-hud')).not.toBeVisible();
    await expect(page.getByTestId('campaign-goal-bar')).toBeVisible();

    // Woodcutter is unlocked at Stage 1 with ★ recommendation badge, GuardTower/Weaponsmith/Decor locked
    await page.getByTestId('dock-build').click();
    await expect(page.getByTestId('campaign-hud')).not.toBeVisible();
    await expect(page.getByTestId('build-btn-12')).toHaveAttribute('data-locked', 'false');
    await expect(page.getByTestId('build-rec-12')).toBeVisible();
    await page.getByTestId('build-subtab-military').click();
    await expect(page.getByTestId('build-btn-18')).toHaveAttribute('data-locked', 'true');
    await page.getByTestId('build-btn-18').click();
    await expect(page.getByTestId('placement-bar')).not.toBeVisible();

    // Reopen Chronicle from bottom dock
    await page.getByTestId('dock-campaign').click();
    await expect(page.getByTestId('campaign-hud')).toBeVisible();

    // Claim Ancient Portal Gate inside Chapter I to trigger victory, epilogue & Continue CTA
    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: {
            portalGate: { x: number; y: number; ownerId: number; captured: boolean } | null;
            economy: {
              nextBuildingIndex: number;
              buildings: Array<Record<string, unknown>>;
              garrisonUnit: (bIdx: number, uId: number) => boolean;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                garrison: (bIdx: number) => void;
              };
            };
            territoryManager: { updateTerritory: () => void };
            update: (dt: number) => void;
          };
          syncStore: () => void;
        };
      }).s4wnSession;
      if (!s || !s.loop.portalGate) throw new Error('Missing campaign session or portalGate');
      const g = s.loop.portalGate;
      const bIdx = s.loop.economy.nextBuildingIndex++;
      const tx = g.x - 4;
      const ty = g.y;
      s.loop.economy.buildings.push({
        index: bIdx,
        kind: 18, // GuardTower
        x: tx,
        y: ty,
        hp: 400,
        maxHp: 400,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 0,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      });
      const guard = s.loop.unitManager.spawnUnit(1, tx, ty); // Swordsman
      guard.ownerId = 1;
      s.loop.economy.garrisonUnit(bIdx, guard.id);
      guard.garrison(bIdx);
      s.loop.territoryManager.updateTerritory();
      s.loop.update(0.41);
      s.syncStore();
    });

    await expect(page.getByTestId('outcome-modal')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('campaign-epilogue')).toBeVisible();
    await expect(page.getByTestId('btn-next-campaign')).toBeVisible();

    // Advance directly to Chapter II — 6 narrative stages, all buildings unlocked, gate starts in Viking territory
    await page.getByTestId('btn-next-campaign').click();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = (window as unknown as {
              s4wnSession?: {
                loop: {
                  campaignState?: { missionId: string } | null;
                  portalGate?: { ownerId: number; captured: boolean } | null;
                };
              };
            }).s4wnSession;
            return s?.loop.campaignState?.missionId ?? null;
          }),
        { timeout: 15000 },
      )
      .toBe('c2_neighbor_gate');

    const ch2Gate = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: { portalGate?: { ownerId: number; captured: boolean } | null };
        };
      }).s4wnSession;
      return s?.loop.portalGate ?? null;
    });
    expect(ch2Gate?.ownerId).toBe(2);
    expect(ch2Gate?.captured).toBe(false);

    await expect(page.getByTestId('dock-campaign')).toBeVisible();
    await expect(page.getByTestId('campaign-hud')).toBeVisible();
    await expect(page.getByTestId('campaign-hud')).toContainText('1/6');
    await expect(page.getByTestId('campaign-story')).toBeVisible();
    await page.getByTestId('dock-build').click();
    await page.getByTestId('build-subtab-military').click();
    await expect(page.getByTestId('build-btn-18')).toHaveAttribute('data-locked', 'false');
    await expect(page.getByTestId('build-btn-19')).toHaveAttribute('data-locked', 'false');
    await expect(page.getByTestId('build-btn-16')).toHaveCount(0);

    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('portrait phone (390x844): exact visual click selects settler near Castle & shows profession, ware, activity', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');
    await page.getByTestId('btn-start-solo').click();
    await expect(page.locator('#renderCanvas')).toBeVisible();
    await expect(page.getByTestId('dock-build')).toBeVisible({ timeout: 20000 });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = (window as unknown as {
              s4wnSession?: { camera: { y: number } };
            }).s4wnSession;
            return s?.camera.y ?? 0;
          }),
        { timeout: 15000 },
      )
      .toBeGreaterThan(0);

    const clickTarget = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          camera: {
            worldToScreen: (wx: number, wy: number) => { x: number; y: number };
            zoom: number;
          };
          renderer: { getUnitRenderPos: (id: number) => { x: number; y: number } | null };
          syncStore: () => void;
          loop: {
            state: { isPaused: boolean };
            map: {
              getHeightAt: (x: number, y: number) => number;
              get: (x: number, y: number) => { elevation: number } | undefined;
            };
            economy: {
              nextBuildingIndex: number;
              buildings: Array<{
                index: number;
                kind: number;
                x: number;
                y: number;
                hp: number;
                maxHp: number;
                constructionProgress: number;
                isActive: boolean;
                productionProgress: number;
                productionCounter: number;
                inputBuffer: number[];
                outputBuffer: number[];
                assignedSettlers: number[];
                maxSettlers: number;
                destructionTimer: number | null;
                destructionProgress: number | null;
                ownerId: number;
                garrisonUnitIds: number[];
              }>;
            };
            unitManager: {
              spawnUnit: (kind: number, x: number, y: number) => {
                id: number;
                ownerId: number;
                assignedBuilding: number | null;
                state: number;
                workPhase: string;
                carrying: { resource: number; amount: number } | null;
                x: number;
                y: number;
              };
            };
          };
        };
      }).s4wnSession;
      if (!s) throw new Error('Missing window.s4wnSession');
      const castle = s.loop.economy.buildings.find((b) => b.kind === 0 && b.ownerId === 1);
      if (!castle) throw new Error('Missing player Castle');

      // Pause sim so the worker holds position right beside the Castle silhouette
      s.loop.state.isPaused = true;

      const farmIdx = s.loop.economy.nextBuildingIndex++;
      s.loop.economy.buildings.push({
        index: farmIdx,
        kind: 10, // BuildingType.Farm
        x: castle.x + 6,
        y: castle.y + 4,
        hp: 200,
        maxHp: 200,
        constructionProgress: 1.0,
        isActive: true,
        productionProgress: 0,
        productionCounter: 0,
        inputBuffer: new Array(29).fill(0),
        outputBuffer: new Array(29).fill(0),
        assignedSettlers: [],
        maxSettlers: 1,
        destructionTimer: null,
        destructionProgress: null,
        ownerId: 1,
        garrisonUnitIds: [],
      });

      const tx = castle.x - 1.2;
      const ty = castle.y + 1.0;
      const worker = s.loop.unitManager.spawnUnit(3, tx, ty); // UnitKind.Worker
      worker.ownerId = 1;
      worker.assignedBuilding = farmIdx;
      worker.state = 1; // UnitState.Moving
      worker.workPhase = 'walking_to_door';
      worker.carrying = { resource: 0, amount: 1 }; // ResourceType.Wood
      s.syncStore();

      const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
      const rect = canvas.getBoundingClientRect();
      const rp = { x: tx, y: ty };
      const elev = s.loop.map.getHeightAt(rp.x, rp.y) / 0.6;
      const wx = (rp.x - rp.y) * 32;
      const wy = (rp.x + rp.y) * 16 - elev * 10 - 10;
      const sp = s.camera.worldToScreen(wx, wy);

      // Empty ground spot well inside the 390x844 viewport and away from Castle/Farm/units
      const ex = castle.x - 4.0;
      const ey = castle.y - 4.0;
      const eElev = s.loop.map.getHeightAt(ex, ey) / 0.6;
      const esp = s.camera.worldToScreen((ex - ey) * 32, (ex + ey) * 16 - eElev * 10);

      return {
        unitX: rect.left + sp.x,
        unitY: rect.top + sp.y,
        emptyX: rect.left + esp.x,
        emptyY: rect.top + esp.y,
      };
    });

    await page.waitForTimeout(150);
    await page.mouse.click(clickTarget.unitX, clickTarget.unitY);

    await expect(page.getByTestId('unit-inspector-card')).toBeVisible();
    await expect(page.getByTestId('unit-profession')).toContainText('Farmer');
    await expect(page.getByTestId('unit-carrying')).toContainText('Wood');
    await expect(page.getByTestId('unit-activity')).toContainText('Going to Farm');

    // Switch live to German and confirm localized profession, ware, and activity
    await page.getByTestId('btn-menu').click();
    await page.getByTestId('pause-lang-de').click();
    await page.getByRole('button', { name: /Fortsetzen/i }).click();

    await expect(page.getByTestId('unit-profession')).toContainText('Bauer');
    await expect(page.getByTestId('unit-carrying')).toContainText('Holz');
    await expect(page.getByTestId('unit-activity')).toContainText('Geht zur Getreidefarm');

    // Restore English for test isolation
    await page.getByTestId('btn-menu').click();
    await page.getByTestId('pause-lang-en').click();
    await page.getByRole('button', { name: /Resume/i }).click();

    // Tapping open ground away from buildings clears selection instead of grabbing nearby Castle
    await page.mouse.click(clickTarget.emptyX, clickTarget.emptyY);
    await expect(page.getByTestId('selection-sheet')).toBeHidden();

    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('portrait phone (390x844): shows all 6 factions cleanly in 3x2 grid and launches Egyptians match with zero errors', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');
    await expect(page.getByTestId('main-menu')).toBeVisible();

    const nations = ['romans', 'vikings', 'incas', 'egyptians', 'ottomans', 'greeks'] as const;
    for (const id of nations) {
      const btn = page.getByTestId(`nation-${id}`);
      await expect(btn).toBeVisible();
      const box = await btn.boundingBox();
      expect(box, `Missing boundingBox for nation-${id}`).not.toBeNull();
      expect(box!.x, `nation-${id} clipped on left`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `nation-${id} overflows 390px viewport`).toBeLessThanOrEqual(390);
      expect(box!.height, `nation-${id} below 44px touch target`).toBeGreaterThanOrEqual(44);
    }

    await page.getByTestId('nation-egyptians').click();
    await page.getByTestId('btn-start-solo').click();
    await expect(page.locator('#renderCanvas')).toBeVisible();
    await expect(page.getByTestId('topbar-resources')).toBeVisible({ timeout: 15000 });
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(
            (
              window as unknown as {
                s4wnSession?: { renderer?: { initialized?: boolean } };
              }
            ).s4wnSession?.renderer?.initialized,
          ),
        ),
        { timeout: 15000 },
      )
      .toBe(true);

    expect(failedResponses, `Failed HTTP responses:\n${failedResponses.join('\n')}`).toEqual([]);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });

  test('URL deep-link ?room=K7MP pre-fills the Couch Join input automatically', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?room=K7MP');
    await expect(page.getByTestId('input-room-code')).toHaveValue('K7MP');
  });

  test('portrait phone (390x844): F5 browser refresh restores active match seamlessly and returning to menu clears auto-resume', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByTestId('main-menu')).toBeVisible();

    await page.getByTestId('nation-vikings').click();
    await page.getByTestId('btn-start-solo').click();
    await expect(page.getByTestId('topbar-resources')).toBeVisible({ timeout: 15000 });
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(
            (
              window as unknown as {
                s4wnSession?: { renderer?: { initialized?: boolean } };
              }
            ).s4wnSession?.renderer?.initialized,
          ),
        ),
        { timeout: 15000 },
      )
      .toBe(true);

    // Move camera slightly & pause so camera + pause state are persisted via autosave
    const expectedCamera = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          camera: { x: number; y: number; zoom: number };
          loop: { state: { isPaused: boolean } };
          saveAutosaveSnapshot: () => boolean;
        };
      }).s4wnSession!;
      s.camera.x += 120;
      s.camera.y -= 45;
      s.loop.state.isPaused = true;
      s.saveAutosaveSnapshot();
      return { x: s.camera.x, y: s.camera.y, zoom: s.camera.zoom };
    });

    await page.reload();

    await expect(page.getByTestId('topbar-resources')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('main-menu')).toBeHidden();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = (window as unknown as {
              s4wnSession?: {
                renderer?: { initialized?: boolean };
                loop?: { seatNations?: Record<number, string>; state?: { isPaused?: boolean } };
                camera?: { x: number; y: number; zoom: number };
              };
            }).s4wnSession;
            return {
              init: Boolean(s?.renderer?.initialized),
              nation: s?.loop?.seatNations?.[1] ?? null,
              paused: s?.loop?.state?.isPaused ?? null,
              x: s?.camera?.x ?? 0,
              y: s?.camera?.y ?? 0,
            };
          }),
        { timeout: 15000 },
      )
      .toMatchObject({
        init: true,
        nation: 'vikings',
        paused: true,
      });

    const restoredCamera = await page.evaluate(() => {
      const s = (window as unknown as { s4wnSession?: { camera: { x: number; y: number; zoom: number } } })
        .s4wnSession!;
      return { x: s.camera.x, y: s.camera.y, zoom: s.camera.zoom };
    });
    expect(Math.abs(restoredCamera.x - expectedCamera.x)).toBeLessThan(1);
    expect(Math.abs(restoredCamera.y - expectedCamera.y)).toBeLessThan(1);

    // Returning to menu explicitly clears the active-session marker so F5 stays on menu
    await page.getByTestId('btn-menu').click();
    await expect(page.getByTestId('pause-modal')).toBeVisible();
    await page.getByTestId('pause-modal').getByRole('button', { name: /Menu|Quit/i }).click();
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.getByTestId('btn-continue-save')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('main-menu')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('btn-continue-save')).toBeVisible();
  });

  test('desktop (1600x900): panning across 160x160 map to bottom-right triggers zero alphaMode errors and keeps renderer ticking (#316)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/');
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await page.getByTestId('nation-romans').click();
    await page.getByTestId('btn-start-solo').click();
    await expect(page.getByTestId('topbar-resources')).toBeVisible({ timeout: 15000 });

    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(
            (
              window as unknown as {
                s4wnSession?: { renderer?: { initialized?: boolean } };
              }
            ).s4wnSession?.renderer?.initialized,
          ),
        ),
        { timeout: 15000 },
      )
      .toBe(true);

    const stops: Array<[number, number]> = [
      [25, 25],
      [75, 65],
      [125, 125],
      [145, 145],
      [30, 135],
      [135, 30],
      [140, 140],
    ];

    await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          loop: { state: { showFullMap: boolean } };
          camera: { zoom: number; setZoomCentered?: (z: number) => void };
        };
      }).s4wnSession!;
      s.loop.state.showFullMap = true;
      s.camera.zoom = 0.72;
    });

    for (const [tx, ty] of stops) {
      await page.evaluate(
        ([x, y]) => {
          const s = (window as unknown as {
            s4wnSession?: {
              loop: { map: { width: number; height: number } };
              camera: { focusTile: (tx: number, ty: number, elev?: number, instant?: boolean) => void };
            };
          }).s4wnSession!;
          const cx = Math.min(s.loop.map.width - 1, Math.max(0, x));
          const cy = Math.min(s.loop.map.height - 1, Math.max(0, y));
          s.camera.focusTile(cx, cy, 0, true);
        },
        [tx, ty],
      );
      await page.waitForTimeout(140);
    }

    const stateBefore = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          renderer?: {
            roundedTiles?: { size?: number };
            app?: { ticker?: { started?: boolean }; renderer?: { tick?: number } };
          };
          loop?: { map?: { width?: number; height?: number } };
        };
      }).s4wnSession!;
      return {
        mapW: s.loop?.map?.width ?? 0,
        mapH: s.loop?.map?.height ?? 0,
        tickerStarted: Boolean(s.renderer?.app?.ticker?.started),
        renderTick: s.renderer?.app?.renderer?.tick ?? -1,
        cacheSize: s.renderer?.roundedTiles?.size ?? 0,
      };
    });

    expect(stateBefore.mapW).toBeGreaterThanOrEqual(160);
    expect(stateBefore.mapH).toBeGreaterThanOrEqual(160);
    expect(stateBefore.tickerStarted).toBe(true);
    expect(stateBefore.renderTick).toBeGreaterThan(0);

    await page.waitForTimeout(250);

    const stateAfter = await page.evaluate(() => {
      const s = (window as unknown as {
        s4wnSession?: {
          renderer?: {
            app?: { ticker?: { started?: boolean }; renderer?: { tick?: number } };
          };
        };
      }).s4wnSession!;
      return {
        tickerStarted: Boolean(s.renderer?.app?.ticker?.started),
        renderTick: s.renderer?.app?.renderer?.tick ?? -1,
      };
    });

    expect(stateAfter.tickerStarted).toBe(true);
    expect(stateAfter.renderTick).toBeGreaterThan(stateBefore.renderTick);
    expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
  });
});
