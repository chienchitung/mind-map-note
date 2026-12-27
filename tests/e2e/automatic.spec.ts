import { test, expect, openApp, openMenu, signInForm } from './helpers';

const openSettings = async (page: import('@playwright/test').Page) => {
  await openMenu(page);
  await page.locator('[role=menu] button:has-text("設定")').click();
};

test('appearance follows the device until one is picked', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/#signin');
  await expect(signInForm(page)).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/dark/);
  await openApp(page);
  await expect(page.locator('body')).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('body')).not.toHaveClass(/dark/);

  await openSettings(page);
  const appearance = page.locator('[role=group][aria-label="外觀"]');
  await expect(appearance.locator('[aria-pressed=true]')).toHaveText('自動');
  await appearance.locator('button:text-is("深色")').click();
  await expect(page.locator('body')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/dark/);
  await page.keyboard.press('Escape');
  await openSettings(page);
  await appearance.locator('button:text-is("自動")').click();
  await expect(page.locator('body')).not.toHaveClass(/dark/);
});

test.describe('on a device that is not in Chinese', () => {
  test.use({ locale: 'en-US', colorScheme: 'dark' });

  test('the app and the policy pages are in English, and dark', async ({ page }) => {
    await page.goto('/#signin');
    await expect(page.locator('main a:text-is("Terms of service")')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.locator('main a:text-is("Privacy policy")').click();
    await expect(page.locator('h1:visible')).toHaveText('MindMapNote Privacy Policy');
    await expect(page).toHaveTitle('MindMapNote Privacy Policy');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(28, 28, 30)');
  });

  test('a language picked in the app wins, also on the policy pages', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mind-map-language', '"zh"'));
    await page.goto('/privacy.html');
    await expect(page.locator('h1:visible')).toHaveText('MindMapNote 隱私權政策');
    await page.goto('/#signin');
    await expect(page.locator('main a:text-is("服務條款")')).toBeVisible();
  });
});
