import { expect, test } from '@playwright/test';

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
});
