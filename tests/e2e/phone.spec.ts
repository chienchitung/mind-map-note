import { devices, type Page } from '@playwright/test';
import { test, expect, openApp, importNotes } from './helpers';

const { defaultBrowserType: _, ...iPhone } = devices['iPhone 13'];
test.use(iPhone);

// The on-screen keyboard is imitated by making the window shorter. A real
// iPhone can still differ.
const KEYBOARD_TOP = 380;
const LONG = `# 長筆記\n\n一般段落，用來點進去打字。\n\n${Array.from({ length: 30 }, (_unused, i) => `## 第 ${i + 1} 節\n\n段落 ${i + 1}：讓筆記夠長可以捲動。`).join('\n\n')}`;
const TABLE = '# 表格\n\n| 品牌 | 年份 | 產區 | 價格 | 風味 | 備註 | 購買地點 |\n|---|---|---|---|---|---|---|\n| 皇家禮炮 | 21 年 | 斯貝賽 | 4200 元 | 果香與煙燻 | 適合送禮 | 機場免稅店與專賣店 |';

const READER = '[data-note-reader]';
const edit = (page: Page) => page.locator('button:text-is("編輯")');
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
  await scrollTo(page, READER, 20);
  await page.waitForTimeout(100);
  await scrollTo(page, READER, 400);
  await expect.poll(async () => { const box = (await header(page).boundingBox())!; return box.y + box.height; }).toBeLessThanOrEqual(1);
  await scrollTo(page, READER, 300);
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
  await edit(page).tap();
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

test('reading: a tap on the text changes nothing, and editing starts on the same lines', async ({ page }) => {
  await page.locator(`${READER} p`, { hasText: '一般段落' }).tap();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await expect(page.locator('.rich-editor-content, .editor-textarea')).toHaveCount(0);

  await scrollTo(page, READER, 1500);
  await scrollTo(page, READER, 1400);
  const middle = await page.evaluate(() => {
    const heading = [...document.querySelectorAll('[data-note-reader] h2')].find(h2 => h2.getBoundingClientRect().top > 200)!;
    return { text: heading.textContent!, y: heading.getBoundingClientRect().top };
  });
  await edit(page).tap();
  const same = page.locator('.rich-editor-content h2', { hasText: middle.text });
  await expect.poll(async () => Math.abs((await same.boundingBox())!.y - middle.y)).toBeLessThan(40);
  await header(page).locator('button:has-text("完成")').tap();
  await expect.poll(async () => Math.abs((await page.locator(`${READER} h2`, { hasText: middle.text }).boundingBox())!.y - middle.y)).toBeLessThan(40);
});

test('Markdown: read as it will look, edited as it is written', async ({ page }) => {
  await more(page).tap();
  await page.locator('.mobile-menu button:text-is("Markdown")').tap();
  await page.keyboard.press('Escape');
  await expect(page.locator(`${READER} h1`)).toHaveText('長筆記');
  await edit(page).tap();
  await expect(page.locator('.editor-textarea')).toHaveValue(/^# 長筆記/);
});

test('reading: a wide table stays inside the screen', async ({ page }) => {
  await openNote(page, '表格');
  await expect(page.locator(`${READER} table`)).toBeVisible();
  expect(await fitsAcross(page)).toBe(true);
  expect(await page.locator(READER).evaluate(element => element.scrollWidth <= innerWidth)).toBe(true);
});

test('a new note opens to be written and is named after its title', async ({ page }) => {
  await page.locator('button[aria-label="切換側邊欄"]').first().tap();
  await page.locator('button:has-text("新增筆記")').tap();
  await expect(page.locator('.rich-editor-content')).toBeFocused();
  await page.keyboard.type('買菜清單');
  // Another note opened without pressing Done.
  await page.locator('button[aria-label="切換側邊欄"]').first().tap();
  await expect(page.locator('[data-node-row]', { hasText: '表格' }).first()).toBeInViewport();
  await page.locator('[data-node-row]', { hasText: '表格' }).first().tap();
  await expect(header(page)).toContainText('表格');
  await expect(edit(page)).toBeVisible();
  await openNote(page, '買菜清單');
  await expect(page.locator(`${READER} h1`)).toHaveText('買菜清單');
});

test('sidebar buttons are large enough for a thumb', async ({ page }) => {
  await page.locator('button[aria-label="切換側邊欄"]').first().tap();
  const buttons = page.locator('button:has-text("新增筆記"), button[aria-label="新增資料夾"], button[aria-label^="排序"], button[aria-label="帳號與雲端同步"]');
  await expect(buttons).toHaveCount(4);
  for (const { width, height } of (await Promise.all((await buttons.all()).map(button => button.boundingBox()))).map(box => box!)) {
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  }
});

const mapTab = (page: Page) => page.locator('[role=tab]:text-is("心智圖")');
const nodes = (page: Page) => page.locator('g.node');

test('mind map: one tap away, a tree that fits across the screen, and not edited while reading', async ({ page }) => {
  await mapTab(page).tap();
  await expect(nodes(page).first()).toBeVisible();
  const root = nodes(page).filter({ hasText: /^長筆記$/ });
  await expect.poll(async () => (await root.boundingBox())!.y).toBeLessThan(140);
  const boxes = await nodes(page).evaluateAll(all => all.map(node => { const { left, right } = node.querySelector('rect')!.getBoundingClientRect(); return [left, right]; }));
  expect(Math.min(...boxes.map(([left]) => left))).toBeGreaterThanOrEqual(0);
  expect(Math.max(...boxes.map(([, right]) => right))).toBeLessThanOrEqual(page.viewportSize()!.width);
  const branch = nodes(page).filter({ hasText: /^第 1 節$/ });
  await branch.tap();
  await branch.dblclick();
  await expect(page.locator('g.node textarea')).toHaveCount(0);

  await edit(page).tap();
  await branch.tap();
  await page.locator('g.node textarea').fill('改過的一節');
  await page.keyboard.press('Enter');
  await header(page).locator('button:has-text("完成")').tap();
  await page.locator('[role=tab]:text-is("筆記")').tap();
  await expect(page.locator(`${READER} h2`).first()).toHaveText('改過的一節');
});

test('mind map: the phone and the computer each keep their layout', async ({ page }) => {
  await mapTab(page).tap();
  await more(page).tap();
  await expect(page.locator('[role=menuitemradio][aria-checked=true]')).toHaveText('樹狀圖');
  await page.locator('[role=menuitemradio]:has-text("組織圖")').tap();
  expect(await page.evaluate(() => [localStorage.getItem('mind-map-layout-phone'), localStorage.getItem('mind-map-layout')])).toEqual(['"ORGANIZATIONAL"', null]);
});

test('back closes what is open, topmost first, and only then leaves', async ({ page }) => {
  await page.evaluate(() => { (window as unknown as { stayed: boolean }).stayed = true; });
  const stayed = () => page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed);
  const drawer = page.locator('aside', { has: page.locator('[data-node-row]') });
  await page.locator('button[aria-label="切換側邊欄"]').first().tap();
  await expect(drawer).toBeInViewport();
  await page.goBack();
  await expect(drawer).not.toBeInViewport();

  await header(page).locator('button[aria-label="搜尋筆記"]').tap();
  const search = page.locator('[role=dialog] input, input[type=search], input[placeholder*="搜尋"]').first();
  await expect(search).toBeVisible();
  await page.goBack();
  await expect(search).toHaveCount(0);

  await edit(page).tap();
  await expect(header(page).locator('button:has-text("完成")')).toBeVisible();
  await page.goBack();
  await expect(edit(page)).toBeVisible();

  // Closed without the back button, nothing is left behind in the history.
  await edit(page).tap();
  await header(page).locator('button:has-text("完成")').tap();
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  expect(await stayed()).toBe(true);
});
