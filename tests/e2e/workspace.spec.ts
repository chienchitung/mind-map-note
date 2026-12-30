import { FakeVoice, addRecording, wav } from './fakeVoice';
import { test, expect, openApp, importNotes, openNote, appReady } from './helpers';

test('favorites survive reload and recently opened notes follow the reader', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 產品會議: '# 產品會議\n\n正式上線', 課程筆記: '# 課程筆記\n\n複習' });
  await openNote(page, '產品會議');
  await page.getByRole('button', { name: '加入我的最愛', exact: true }).click();
  await openNote(page, '課程筆記');
  const nav = page.locator('.workspace-side');
  await nav.getByText('最近開啟').click();
  await expect(nav.locator('button[aria-pressed=true]').last()).toHaveText('課程筆記');
  await page.reload();
  await appReady(page);
  await nav.getByText('我的最愛').click();
  await expect(nav.getByText('課程筆記')).toHaveCount(0);
  await nav.getByText('產品會議').click();
  await expect(page.locator('.rich-editor-content')).toContainText('正式上線');
  await page.getByRole('button', { name: '移除最愛' }).click();
  await expect(nav.getByText('產品會議')).toHaveCount(0);
  await page.locator('header button[aria-label="並排預覽"]').click();
  await expect(page.locator('.mindmap-pane svg').first()).toBeVisible();
  await expect(page.locator('.rich-editor-content')).toBeVisible();
});

test('AI task cards only link a unique line in the current recording', async ({ page }) => {
  const voice = new FakeVoice();
  voice.writes = () => '1. **確認設計稿**：Kevin，週三前\n2. **測試手機版**：Ryan，週四前';
  await voice.connect(page.context());
  await openApp(page);
  await importNotes(page, { 產品會議: '# 產品會議\n\n- 確認設計稿\n- 測試手機版' });
  await openNote(page, '產品會議');
  await page.evaluate(() => sessionStorage.setItem('mind-map-tab-note-id', 'note1'));
  await addRecording(page, 'note1', '[00:02] Kevin，設計稿週三前確認。\n[00:06] Ryan，測試手機版。\n[00:10] Ryan 還在測試手機版。', wav(15));
  await page.locator('[aria-labelledby="drive-title"] button', { hasText: '只存在這個瀏覽器' }).click();
  await page.locator('header [data-assistant]').click();
  await page.locator('.ai-quick button:text-is("整理待辦")').click();
  await expect(page.locator('.reply-task')).toHaveCount(2);
  await expect(page.locator('.reply-task button')).toHaveText(['00:02']);
  await page.locator('.reply-task button').click();
  await expect(page.locator('[data-transcript] [aria-current]')).toContainText('00:02');
});
