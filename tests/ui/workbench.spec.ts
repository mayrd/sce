import { expect, test } from '@playwright/test';

const MOCK_CATALOG = {
  buildings: [
    {
      category: 'buildings',
      faction: 'romans',
      id: 'mill',
      target: 'romans/mill',
      key: 'romans_mill',
      sizeClass: 'medium',
      hasCustomGlb: false,
      spec: { params: { wallHeight: 1.24, roofHeight: 0.42, roofOverhang: 0.08, scaleMul: 1 } },
    },
    {
      category: 'buildings',
      faction: 'romans',
      id: 'woodcutter',
      target: 'romans/woodcutter',
      key: 'romans_woodcutter',
      sizeClass: 'small',
      hasCustomGlb: false,
      spec: { params: { wallHeight: 1.0, roofHeight: 0.36, roofOverhang: 0.08, scaleMul: 1 } },
    },
  ],
  units: [
    {
      category: 'units',
      faction: 'romans',
      id: 'settler',
      target: 'romans/settler',
      key: 'romans_settler',
      sizeClass: null,
      hasCustomGlb: false,
      spec: {
        proportions: {
          heightScale: 1,
          headScale: 1,
          shoulderWidth: 1,
          strideScale: 1,
          bobScale: 1,
          swingScale: 1,
        },
      },
    },
  ],
  materials: [],
  qaReport: {
    ok: true,
    errors: [],
    warnings: [],
    shards: [{ name: 'buildings_romans_v4_0', bytes: 102400, w: 1024, h: 1024, frames: 12 }],
    unitMetrics: {},
  },
};

test.describe('Studio Asset Workbench v4', () => {
  test('?workbench=1 boots cleanly without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/?workbench=1');
    await expect(page.locator('.wb-shell')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.wb-title')).toContainText('Workbench v4');
    await expect(page.locator('.wb-stage-canvas')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('/workbench boots cleanly without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/workbench');
    await expect(page.locator('.wb-shell')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.wb-title')).toContainText('Workbench v4');
    await expect(page.locator('.wb-stage-canvas')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('main menu hides Workbench button when Workbench is disabled', async ({ page }) => {
    const statusPromise = page.waitForResponse((res) =>
      res.url().includes('/api/workbench/status'),
    );
    await page.goto('/');
    const statusRes = await statusPromise;
    expect(statusRes.status()).toBe(200);
    expect(await statusRes.json()).toEqual({ ok: true, enabled: false });

    await expect(page.getByTestId('main-menu')).toBeVisible();
    await expect(page.getByTestId('btn-open-workbench')).toHaveCount(0);
  });

  test('main menu shows localized Workbench button and navigates when enabled', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.route('**/api/workbench/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, enabled: true, rebuilding: false }),
      }),
    );

    await page.goto('/');
    const wbBtn = page.getByTestId('btn-open-workbench');
    await expect(wbBtn).toBeVisible();
    await expect(wbBtn).toHaveAttribute('href', '/workbench');
    await expect(wbBtn).toContainText('Asset Workbench');

    await page.getByTestId('lang-de').click();
    await expect(wbBtn).toContainText('Asset-Workbench');

    await wbBtn.click();
    await expect(page).toHaveURL(/\/workbench$/);
    await expect(page.locator('.wb-shell')).toBeVisible({ timeout: 15000 });
    expect(errors).toEqual([]);
  });

  test('desktop layout has non-overlapping panes and clickable controls', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.route('**/api/workbench/catalog', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_CATALOG),
      }),
    );

    await page.goto('/workbench');
    await expect(page.locator('.wb-shell')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.wb-sidebar .wb-item', { hasText: 'settler' })).toBeVisible();

    const pe = await page.locator('.wb-shell').evaluate((el) => getComputedStyle(el).pointerEvents);
    expect(pe).toBe('auto');

    const renderCanvasDisplay = await page
      .locator('#renderCanvas')
      .evaluate((el) => getComputedStyle(el).display);
    expect(renderCanvasDisplay).toBe('none');

    const boxes = await page.evaluate(() => {
      const rect = (q: string) => {
        const r = document.querySelector(q)!.getBoundingClientRect();
        return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      return {
        sidebar: rect('.wb-sidebar'),
        stageWrap: rect('.wb-stage-wrap'),
        stageCanvas: rect('.wb-stage-canvas'),
        inspector: rect('.wb-inspector'),
        timeline: rect('.wb-timeline'),
      };
    });

    expect(boxes.sidebar.x).toBe(0);
    expect(Math.abs(boxes.stageWrap.x - boxes.sidebar.right)).toBeLessThanOrEqual(1);
    expect(boxes.stageWrap.width).toBeGreaterThanOrEqual(600);
    expect(boxes.stageWrap.width).toBeGreaterThan(boxes.sidebar.width);
    expect(boxes.stageWrap.width).toBeGreaterThan(boxes.inspector.width);
    expect(Math.abs(boxes.inspector.x - boxes.stageWrap.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes.inspector.right - 1280)).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes.timeline.x - boxes.stageWrap.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes.timeline.width - boxes.stageWrap.width)).toBeLessThanOrEqual(1);
    expect(boxes.timeline.y).toBeGreaterThanOrEqual(boxes.stageWrap.bottom - 1);
    expect(Math.abs(boxes.stageCanvas.x - boxes.stageWrap.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes.stageCanvas.width - boxes.stageWrap.width)).toBeLessThanOrEqual(1);

    // Header mode buttons
    const singleBtn = page.locator('.wb-header .wb-btn', { hasText: 'Single' });
    const compareBtn = page.locator('.wb-header .wb-btn', { hasText: 'Before / After' });
    await singleBtn.click();
    await expect(singleBtn).toHaveClass(/active/);
    await expect(compareBtn).not.toHaveClass(/active/);

    // Stage HUD zoom & sockets
    const zoomBtn = page.locator('.wb-stage-hud .wb-btn', { hasText: '1.5×' });
    await zoomBtn.click();
    await expect(zoomBtn).toHaveClass(/active/);
    const socketsBtn = page.locator('.wb-stage-hud .wb-btn', { hasText: 'Sockets' });
    await expect(socketsBtn).toHaveClass(/active/);
    await socketsBtn.click();
    await expect(socketsBtn).not.toHaveClass(/active/);
    await socketsBtn.click();
    await expect(socketsBtn).toHaveClass(/active/);

    // Inspector tabs
    await page.locator('.wb-inspector .wb-btn', { hasText: /^JSON$/ }).click();
    await expect(page.locator('.wb-json-area')).toBeVisible();
    await page.locator('.wb-inspector .wb-btn', { hasText: /^QA/ }).click();
    await expect(page.locator('.wb-qa-card')).toContainText('PASS');
    await page.locator('.wb-inspector .wb-btn', { hasText: 'Params' }).click();
    await expect(page.locator('.wb-inspector .wb-field input[type="range"]').first()).toBeVisible();

    // Timeline controls (building mode)
    const pauseBtn = page.locator('.wb-timeline .wb-btn', { hasText: 'Pause' });
    await pauseBtn.click();
    await expect(page.locator('.wb-timeline .wb-btn', { hasText: 'Play' })).toBeVisible();
    const producingBtn = page.locator('.wb-timeline .wb-btn', { hasText: 'Producing' });
    await producingBtn.click();
    await expect(page.locator('.wb-timeline .wb-btn', { hasText: 'Idle' })).toBeVisible();

    // Sidebar unit selection unlocks 8-Dir / 10 Colors and color swatches
    const settlerItem = page.locator('.wb-sidebar .wb-item', { hasText: 'settler' });
    await settlerItem.click();
    await expect(settlerItem).toHaveClass(/selected/);
    const dir8Btn = page.locator('.wb-header .wb-btn', { hasText: '8-Dir' });
    await expect(dir8Btn).toBeEnabled();
    await dir8Btn.click();
    await expect(dir8Btn).toHaveClass(/active/);
    const colors10Btn = page.locator('.wb-header .wb-btn', { hasText: '10 Colors' });
    await expect(colors10Btn).toBeEnabled();

    const swatch2 = page.locator('.wb-timeline .wb-swatch').nth(1);
    await swatch2.click();
    await expect(swatch2).toHaveClass(/active/);

    expect(errors).toEqual([]);
  });

  test('mobile portrait layout stays within viewport and remains clickable', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/workbench/catalog', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_CATALOG),
      }),
    );

    await page.goto('/workbench');
    await expect(page.locator('.wb-shell')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.wb-sidebar .wb-item', { hasText: 'mill' })).toBeVisible();

    const boxes = await page.evaluate(() => {
      const rect = (q: string) => {
        const r = document.querySelector(q)!.getBoundingClientRect();
        return { x: r.x, right: r.right, width: r.width, height: r.height };
      };
      return {
        header: rect('.wb-header'),
        stageWrap: rect('.wb-stage-wrap'),
      };
    });

    expect(boxes.header.right).toBeLessThanOrEqual(390);
    expect(boxes.stageWrap.x).toBeGreaterThanOrEqual(0);
    expect(boxes.stageWrap.right).toBeLessThanOrEqual(390);
    expect(boxes.stageWrap.width).toBeGreaterThanOrEqual(350);
    expect(boxes.stageWrap.height).toBeGreaterThanOrEqual(240);

    const singleBtn = page.locator('.wb-header .wb-btn', { hasText: 'Single' });
    await singleBtn.click();
    await expect(singleBtn).toHaveClass(/active/);

    const pauseBtn = page.locator('.wb-timeline .wb-btn', { hasText: 'Pause' });
    await pauseBtn.click();
    await expect(page.locator('.wb-timeline .wb-btn', { hasText: 'Play' })).toBeVisible();

    expect(errors).toEqual([]);
  });
});
