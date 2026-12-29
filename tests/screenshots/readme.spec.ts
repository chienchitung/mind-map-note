import path from 'node:path';
import { test } from '@playwright/test';
import { translations } from '../../i18n/translations';
import { saveWebp } from './saveWebp';

// The home page as the README shows it. Taken after landing.spec.ts, whose
// pictures are on that page.
const OUT = path.resolve(import.meta.dirname, '../../docs/images');

for (const [language, locale] of [['zh', 'zh-TW'], ['en', 'en-US']] as const) {
  test.describe(language, () => {
    test.use({ locale, deviceScaleFactor: 2, viewport: { width: 1280, height: 1330 } });
    test('home page for the README', async ({ page }) => {
      await page.goto('/');
      // The last of recording, note and mind map.
      await page.locator('.home-demo button').last().click();
      await page.waitForTimeout(2500);
      await saveWebp(page, await page.screenshot(), path.join(OUT, `home-${language}.webp`));

      // Clear outside its rounded corners, for GitHub's dark theme.
      await page.addStyleTag({ content: 'header { display: none !important; } html, body, .home, .home > main, .home > main > section { background: transparent !important; }' });
      const compare = page.locator('.home-sky', { hasText: translations[language]['home.compareAfter'] }).locator('..');
      await compare.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await saveWebp(page, await compare.screenshot({ omitBackground: true }), path.join(OUT, `compare-${language}.webp`));
    });
  });
}
