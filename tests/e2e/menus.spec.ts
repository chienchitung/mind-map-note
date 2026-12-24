import { readFile } from 'node:fs/promises';
import { test, expect, openApp, importNotes, noteRow, markdown, openNote, editMode } from './helpers';

test('search palette', async ({ page }) => {
  await openApp(page);
  await importNotes(page, {
    決策樹筆記: '# 決策樹\n\n- **熵** 的筆記',
    會議筆記: { content: '# 會議\n\n週會', daysAgo: 3 },
    食譜: { content: '# 食譜\n\n番茄', daysAgo: 200 },
  });
  const palette = page.locator('[role=dialog][aria-label="搜尋所有筆記"]');
  const options = palette.locator('[role=option]');
  await page.locator('header button[aria-label="搜尋所有筆記"]').click();
  await expect(palette.locator('input')).toBeFocused();
  await expect(palette).toContainText('最近編輯');
  await expect(options).toHaveCount(3);

  await page.keyboard.type('筆記');
  await expect(options).toHaveCount(2);
  await expect(palette).toContainText('今天');
  await expect(palette).toContainText('過去 7 天');
  await expect(palette).not.toContainText('**');
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(palette).toHaveCount(0);
  await editMode(page, 'MD');
  await expect(markdown(page)).toHaveValue(/# 會議/);

  await page.keyboard.press('Control+k');
  await expect(palette.locator('input')).toHaveValue('');
  await page.keyboard.type('zzzqqq');
  await expect(palette).toContainText('無符合');
  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);
});

test('menu: theme, settings, help, backup download', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 備份我: '# 備份我' });
  const choose = async (item: string) => {
    await page.locator('header button[aria-label="選單"]').click();
    await page.locator(`[role=menu] button:has-text("${item}")`).click();
  };
  await choose('深色模式');
  await expect(page.locator('body')).toHaveClass(/dark/);
  await choose('淺色模式');
  await expect(page.locator('body')).not.toHaveClass(/dark/);
  await choose('設定');
  await expect(page.locator('[aria-labelledby="settings-modal-title"]')).toContainText('API');
  await page.keyboard.press('Escape');
  await choose('說明與快捷鍵');
  await expect(page.locator('[role=dialog]')).toBeVisible();
  await page.keyboard.press('Escape');
  await choose('帳號與備份');
  const download = page.waitForEvent('download');
  await page.locator('button:has-text("匯出備份")').click();
  expect(await readFile(await (await download).path(), 'utf8')).toContain('# 備份我');
  await page.keyboard.press('Escape');
  await openNote(page, '備份我');
  await expect(noteRow(page, '備份我')).toBeVisible();
});
