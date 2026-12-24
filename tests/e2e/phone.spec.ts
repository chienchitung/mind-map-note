import { devices, type Page } from '@playwright/test';
import { test, expect, openApp, importNotes } from './helpers';

const { defaultBrowserType: _, ...iPhone } = devices['iPhone 13'];
test.use(iPhone);

// The on-screen keyboard is imitated by making the window shorter. A real
// iPhone can still differ.
const KEYBOARD_TOP = 380;
const LONG = `# 長筆記\n\n一般段落，用來點進去打字。\n\n${Array.from({ length: 30 }, (_unused, i) => `## 第 ${i + 1} 節\n\n段落 ${i + 1}：讓筆記夠長可以捲動。`).join('\n\n')}`;
const TABLE = '# 表格\n\n| 品牌 | 年份 | 產區 | 價格 | 風味 | 備註 | 購買地點 |\n|---|---|---|---|---|---|---|\n| 皇家禮炮 | 21 年 | 斯貝賽 | 4200 元 | 果香與煙燻 | 適合送禮 | 機場免稅店與專賣店 |';

const header = (page: Page) => page.locator('header');
const formatBar = (page: Page) => page.locator('[role=toolbar]');
const more = (page: Page) => header(page).locator('button[aria-label="更多選項"]');
const openNote = async (page: Page, name: string) => {
  await page.locator('button[aria-label="切換側邊欄"]').first().tap();
  await page.locator('[data-node-row]', { hasText: name }).first().tap();
  await expect(header(page)).toContainText(name);
};
const scrollTo = (page: Page, selector: string, top: number) =>
  page.locator(selector).evaluate((element, y) => { element.scrollTop = y; }, top);
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 長筆記: LONG, 表格: TABLE });
  await openNote(page, '長筆記');
});

test('reading: one-row header that hides on the way down', async ({ page }) => {
  expect((await header(page).boundingBox())!.height).toBeLessThan(56);
  expect(await fitsAcross(page)).toBe(true);
  await expect(formatBar(page)).toHaveCount(0);
  await scrollTo(page, '.rich-editor-content', 20);
  await page.waitForTimeout(100);
  await scrollTo(page, '.rich-editor-content', 400);
  await expect.poll(async () => { const box = (await header(page).boundingBox())!; return box.y + box.height; }).toBeLessThanOrEqual(1);
  await scrollTo(page, '.rich-editor-content', 300);
  await expect.poll(async () => (await header(page).boundingBox())!.y).toBe(0);
});

test('more menu: fits the screen, copies, opens find', async ({ page }) => {
  await more(page).tap();
  const menu = page.locator('.mobile-menu');
  await expect(menu).toBeVisible();
  await expect.poll(async () => {
    const box = (await menu.boundingBox())!;
    const screen = page.viewportSize()!;
    return box.x >= 0 && box.x + box.width <= screen.width && box.y + box.height <= screen.height;
  }).toBe(true);
  await menu.locator('[role=menuitem]:has-text("複製內容")').tap();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('一般段落');
  await more(page).tap();
  await menu.locator('[role=menuitem]:has-text("尋找")').tap();
  await expect(page.locator('input[aria-label="尋找"]')).toBeFocused();
});

test('editing: format bar on the keyboard, text cursor in view', async ({ page }) => {
  const screen = page.viewportSize()!;
  await page.locator('.rich-editor-content p', { hasText: '一般段落' }).tap();
  await page.setViewportSize({ width: screen.width, height: KEYBOARD_TOP });
  await expect.poll(async () => { const bar = await formatBar(page).boundingBox(); return bar && Math.round(bar.y + bar.height); }).toBe(KEYBOARD_TOP);
  const bar = (await formatBar(page).boundingBox())!;
  const caretBottom = await page.evaluate(() => getSelection()!.getRangeAt(0).getClientRects()[0]?.bottom);
  expect(caretBottom).toBeLessThanOrEqual(bar.y);

  await formatBar(page).locator('button[aria-label="標題與引用"]').tap();
  await formatBar(page).locator('button:has-text("H2")').tap();
  const heading = page.locator('.rich-editor-content h2', { hasText: '一般段落' });
  await expect(heading).toHaveCount(1);
  await expect(formatBar(page)).toBeVisible();
  await header(page).locator('button[aria-label="復原"]').tap();
  await expect(heading).toHaveCount(0);
  await header(page).locator('button:has-text("完成")').tap();
  await page.setViewportSize(screen);
  await expect(formatBar(page)).toHaveCount(0);
  await expect(header(page).locator('button[aria-label="搜尋筆記"]')).toBeVisible();
});

test('preview: a wide table stays inside the screen', async ({ page }) => {
  await openNote(page, '表格');
  await more(page).tap();
  await page.locator('.mobile-menu button[aria-label="預覽模式"]').tap();
  await expect(page.locator('.note-scroll table')).toBeVisible();
  expect(await fitsAcross(page)).toBe(true);
  expect(await page.locator('.note-scroll').evaluate(element => element.scrollWidth <= innerWidth)).toBe(true);
});
