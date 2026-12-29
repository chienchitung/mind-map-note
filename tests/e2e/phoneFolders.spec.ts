import { readFileSync } from 'node:fs';
import { devices, type Page } from '@playwright/test';
import { test, expect, openApp, importNotes, noteRow } from './helpers';

const { defaultBrowserType: _, ...iPhone } = devices['iPhone 13'];
test.use(iPhone);

const LONG = '資料科學與機器學習課程筆記整理（2026 上學期）';
const more = (page: Page, name: string) => page.locator(`button[aria-label="「${name}」的更多操作"]`);
const sheet = (page: Page) => page.locator('.node-sheet');
const action = (page: Page, name: string) => sheet(page).locator(`button:text-is("${name}"), button:has(span:text-is("${name}"))`);
const parentOf = (page: Page, name: string) => page.evaluate(wanted => {
  const tree = JSON.parse(localStorage.getItem('mind-map-file-tree')!) as Record<string, { name: string; parentId: string }>;
  const found = Object.values(tree).find(node => node.name === wanted);
  return found && tree[found.parentId].name;
}, name);

// A folder with a long name, and two notes beside it.
test.beforeEach(async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 甲筆記: '# 甲筆記', 乙筆記: '# 乙筆記' });
  await page.locator('button[aria-label="切換側邊欄"]').first().tap();
  await page.locator('button[aria-label="新增資料夾"]').tap();
  await page.locator('[data-node-row] input').fill(LONG);
  await page.keyboard.press('Enter');
  await expect(noteRow(page, LONG)).toBeVisible();
});

test('rows are tall, show the whole name, and have no small buttons', async ({ page }) => {
  for (const name of [LONG, '甲筆記']) expect((await noteRow(page, name).boundingBox())!.height).toBe(48);
  expect(await noteRow(page, LONG).locator('span').first().evaluate(name => name.scrollHeight <= name.clientHeight + 1)).toBe(true);
  await noteRow(page, LONG).tap();
  await expect(page.locator('[data-node-row] button[aria-label="刪除"]')).toHaveCount(0);
  const button = (await more(page, LONG).boundingBox())!;
  expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
});

test('⋯ opens the actions without opening the row', async ({ page }) => {
  await more(page, '甲筆記').tap();
  await expect(sheet(page)).toContainText('甲筆記');
  await expect(action(page, '在這裡新增筆記')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(more(page, '甲筆記')).toBeInViewport();

  await more(page, '甲筆記').tap();
  await action(page, '移動到...').tap();
  await page.locator('[role=dialog]').getByText(LONG).tap();
  await expect.poll(() => parentOf(page, '甲筆記')).toBe(LONG);

  await more(page, '乙筆記').tap();
  await action(page, '重新命名').tap();
  await expect(page.locator('[data-node-row] input')).toBeFocused();
  await page.keyboard.type('丙筆記');
  await page.keyboard.press('Enter');
  await expect(noteRow(page, '丙筆記')).toBeVisible();

  await more(page, '丙筆記').tap();
  await action(page, '刪除').tap();
  await expect(noteRow(page, '丙筆記')).toHaveCount(0);
});

test('a folder: new note inside, and exports', async ({ page }) => {
  await more(page, LONG).tap();
  await expect(sheet(page)).toContainText(LONG);
  await action(page, '在這裡新增筆記').tap();
  // Opens to be written, and takes its name from what's typed as its title.
  await expect(page.locator('.rich-editor-content')).toBeFocused();
  await page.keyboard.type('裡面的筆記');
  await page.locator('header button:has-text("完成")').tap();
  await expect(page.locator('header')).toContainText('裡面的筆記');
  await page.locator('button[aria-label="切換側邊欄"]').first().tap();
  await expect(noteRow(page, '裡面的筆記')).toBeVisible();
  await expect.poll(() => parentOf(page, '裡面的筆記')).toBe(LONG);

  await more(page, LONG).tap();
  await action(page, '匯出資料夾').tap();
  const download = page.waitForEvent('download');
  await action(page, '匯出資料夾為 Markdown').tap();
  // The contents, not the name: Chromium drops Chinese file names on
  // machines without a UTF-8 locale.
  expect(readFileSync(await (await download).path(), 'utf8')).toContain('# 裡面的筆記');
  await expect(sheet(page)).toHaveCount(0);
});
