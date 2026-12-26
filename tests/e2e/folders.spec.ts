import type { Page } from '@playwright/test';
import { test, expect, openApp, noteRow, openNote } from './helpers';

const FILES = { 會議: '工作', 報告: '專案', 食譜: null } as const;

// 工作 > 專案, each with a note, and one note outside.
const setup = async (page: Page) => {
  await openApp(page);
  const node = (id: string, type: string, parentId: string | null, childrenIds: string[] = []) => ({ id, name: id, type, parentId, childrenIds, createdAt: 1, updatedAt: 1 });
  const tree = Object.fromEntries([
    node('root', 'folder', null, ['工作', '食譜']), node('工作', 'folder', 'root', ['專案', '會議']), node('專案', 'folder', '工作', ['報告']),
    ...Object.entries(FILES).map(([name, folder]) => node(name, 'file', folder ?? 'root')),
  ].map(item => [item.id, item]));
  await page.locator('header button[aria-label="帳號與雲端同步"]').click();
  await page.locator('[role=menu] button:has-text("帳號與備份")').click();
  await page.locator('[aria-labelledby="account-title"] input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'mind-map-note', version: 1, exportedAt: 1, tree, notes: { 會議: '# 會議', 報告: '# 報告\n\n季度數字', 食譜: '# 食譜' }, images: {} })),
  });
  await expect(page.getByText('已成功匯入備份')).toBeVisible();
  if (await page.locator('[aria-labelledby="account-title"]').isVisible()) await page.keyboard.press('Escape');
  await page.waitForTimeout(1200);
  await page.evaluate(() => { localStorage.removeItem('mind-map-expanded-folders'); localStorage.setItem('mind-map-last-active-note-id', '"報告"'); });
  await page.reload();
  await expect(noteRow(page, '食譜')).toBeVisible();
};
const rows = (page: Page) => page.locator('[data-node-row]').evaluateAll(all => all.map(row => (row as HTMLElement).dataset.nodeRow));

test('folders start closed, show what is inside, and stay as left', async ({ page }) => {
  await setup(page);
  expect(await rows(page)).toEqual(['工作', '食譜']);
  await expect(noteRow(page, '工作')).toContainText('2');
  await noteRow(page, '工作').click();
  expect(await rows(page)).toEqual(['工作', '專案', '會議', '食譜']);
  await page.reload();
  await expect(noteRow(page, '會議')).toBeVisible();
  expect(await rows(page)).toEqual(['工作', '專案', '會議', '食譜']);
});

test('one button opens or closes every folder', async ({ page }) => {
  await setup(page);
  await page.locator('button[aria-label="展開全部資料夾"]').click();
  expect(await rows(page)).toEqual(['工作', '專案', '報告', '會議', '食譜']);
  await page.locator('button[aria-label="收合全部資料夾"]').click();
  expect(await rows(page)).toEqual(['工作', '食譜']);
  // By keyboard too.
  await page.locator('button[aria-label="展開「工作」"]').press('Enter');
  expect(await rows(page)).toEqual(['工作', '專案', '會議', '食譜']);
});

test('a note opened from search is shown in its folder', async ({ page }) => {
  await setup(page);
  await openNote(page, '食譜');
  expect(await rows(page)).toEqual(['工作', '食譜']);
  await page.keyboard.press('Control+k');
  await expect(page.locator('[role=dialog] input')).toBeFocused();
  await page.keyboard.type('季度數字');
  // The results, not the recent notes shown before them.
  await expect(page.locator('[role=dialog]').getByText('季度數字').first()).toBeVisible();
  await expect(page.locator('[role=dialog]').getByText('食譜')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(noteRow(page, '報告')).toBeVisible();
});
