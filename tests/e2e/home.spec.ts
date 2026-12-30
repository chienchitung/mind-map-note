import { test, expect, signInForm, signUp, appReady, openApp } from './helpers';

test('the home page says what this is and leads to signing in', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toContainText('兩種方式複習');
  await expect(signInForm(page)).toHaveCount(0);

  await page.locator('header a[href="#signin"]').click();
  await expect(signInForm(page).locator('button[type=submit]')).toHaveText('登入');
  await page.goBack();
  await expect(page.locator('h1')).toContainText('兩種方式複習');

  await page.locator('main a:text-is("免費註冊")').first().click();
  await expect(signInForm(page).locator('button[type=submit]')).toHaveText('註冊');
  await page.locator('a:text-is("回到首頁")').click();
  await expect(page.locator('h1')).toContainText('兩種方式複習');
  expect(new URL(page.url()).hash).toBe('');
});

test('someone signed in goes straight to their notes', async ({ page }) => {
  await page.goto('/#signup');
  await expect(signInForm(page)).toBeVisible();
  await signUp(page);
  await appReady(page);
  expect(new URL(page.url()).hash).toBe('');
  await page.reload();
  await appReady(page);
  await expect(page.locator('.home')).toHaveCount(0);
});

test('the example goes from recording to AI tasks, and stays where the reader puts it', async ({ page }) => {
  await page.goto('/');
  const demo = page.locator('[role=group][aria-label="從錄音到 AI 待辦"]');
  // It starts once it is on screen, below the opening picture.
  await demo.evaluate(element => element.scrollIntoView({ block: 'start' }));
  for (const step of ['錄音', '逐字稿', '筆記', '並排心智圖', 'AI 待辦']) await expect(demo.locator('[aria-pressed=true]')).toHaveText(step, { useInnerText: true });
  await demo.locator('button:text-is("筆記")').click();
  await page.waitForTimeout(4500);
  await expect(demo.locator('[aria-pressed=true]')).toHaveText('筆記');
});

for (const [name, width] of [['phone', 360], ['tablet', 768], ['computer', 1400]] as const) {
  test(`the home page fits a ${name}, with every picture, in both languages`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    for (const other of ['EN', '中文']) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      // Nothing in the cards under the pictures is cut off by their edges.
      expect(await page.locator('#features li').evaluateAll(cards => cards.filter(card => card.scrollWidth > card.clientWidth).length)).toBe(0);
      await expect(page.locator('#features li h3')).toHaveCount(9);
      await expect.poll(() => page.evaluate(async () => {
        const images = [...document.querySelectorAll('img')];
        images.forEach(image => { image.loading = 'eager'; });
        return images.length > 5 && images.every(image => image.complete && image.naturalWidth > 0);
      })).toBe(true);
      await page.locator('header button', { hasText: other }).click();
    }
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
  });
}

test('the headline breaks in the same place on every phone, and not at all from 768px', async ({ page }) => {
  await page.goto('/');
  const lines = () => page.locator('h1').evaluate(h1 => Math.round(h1.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight)));
  for (const other of ['EN', '中文']) {
    for (const width of [320, 360, 390, 430, 640, 767, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await lines(), `${width}px`).toBe(width < 768 ? 2 : 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px`).toBe(true);
    }
    await page.locator('header button', { hasText: other }).click();
  }
});

test('the home page looks the same whatever the theme, and leaves the sign-in form in the reader\'s own', async ({ page }) => {
  const background = (selector: string) => page.locator(selector).first().evaluate(element => getComputedStyle(element).backgroundColor);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    expect(await background('.home')).toMatch(/255, 255, 255|srgb 1 1 1/);
    expect(await page.locator('img[src*="-dark.webp"]').count()).toBe(0);
  }
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.locator('header a[href="#signin"]').click();
  await expect(signInForm(page)).toBeVisible();
  expect(await background('main')).not.toMatch(/255, 255, 255|srgb 1 1 1/);
  await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', '#0071e3');
});

test('shows the same words as they were said and as the note has them', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '會議逐字稿' })).toBeVisible();
  await expect(page.locator('s').first()).toHaveText('好，那我們來確認一下，');
  await expect(page.getByText('確認設計稿：Kevin，週三前')).toBeVisible();
});

test('each kind of day shows its own note', async ({ page }) => {
  await page.goto('/');
  const uses = page.locator('[role=group][aria-label="使用情境"]');
  await expect(page.getByText('職涯講座.m4a', { exact: true }).last()).toBeVisible();
  await uses.locator('button:text-is("開會")').click();
  await expect(page.getByText('週一產品會議.mp4')).toBeVisible();
  await expect(page.getByText('職涯講座.m4a', { exact: true })).toHaveCount(1);
});

test('answers open and close', async ({ page }) => {
  await page.goto('/');
  const question = page.locator('#faq button', { hasText: '要付費嗎？' });
  const answer = page.locator('#faq').getByText('目前免費');
  await expect(answer).toBeHidden();
  await question.click();
  await expect(answer).toBeVisible();
  await question.click();
  await expect(answer).toBeHidden();
});

test('the home logo returns to the top even when clicked again', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#faq');
  const logo = page.locator('header a[aria-label="MindMapNote"]');
  for (const section of ['#faq', '#features']) {
    await page.locator(section).scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await logo.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  }
});

test('editor logo restores the note and file list in place', async ({ page, context }) => {
  await openApp(page);
  const editor = page.locator('.rich-editor-content').first();
  await editor.click();
  await page.keyboard.insertText('週五上線前確認');
  await page.locator('main button[aria-label="大綱"]').click();
  await page.locator('header button[aria-label="心智圖模式"]').click();
  const logo = page.getByRole('button', { name: '回到筆記畫面' });
  await logo.locator('.logo-tile').click();
  await expect(editor).toContainText('週五上線前確認');
  await expect(page.locator('header button[aria-label="編輯模式"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mind-map-sidebar-tab')!))).toBe('files');
  await logo.locator('.wordmark').click();
  await expect(page.locator('.home')).toHaveCount(0);
  expect(context.pages()).toHaveLength(1);
});
