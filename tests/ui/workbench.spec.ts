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
});
