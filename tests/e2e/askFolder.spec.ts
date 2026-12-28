import type { Page } from '@playwright/test';
import { test, expect, openApp, noteRow, savedNotes } from './helpers';
import { FakeVoice } from './fakeVoice';

const NOTES = {
  第一堂: '# 第一堂\n\n- 監督式學習要有標準答案',
  第二堂: '# 第二堂\n\n- 學習率太大會震盪',
  食譜: '# 食譜\n\n- 滷肉要小火',
};
// 機器學習, with two notes, and one note outside. 第一堂 is open.
const setup = async (page: Page, writes: (prompt: string) => string) => {
  const gemini = new FakeVoice();
  gemini.writes = writes;
  await gemini.connect(page.context());
  await openApp(page);
  const node = (id: string, type: string, parentId: string | null, childrenIds: string[] = []) => ({ id, name: id, type, parentId, childrenIds, createdAt: 1, updatedAt: 1 });
  const tree = Object.fromEntries([
    node('root', 'folder', null, ['機器學習', '食譜']), node('機器學習', 'folder', 'root', ['第一堂', '第二堂']),
    node('第一堂', 'file', '機器學習'), node('第二堂', 'file', '機器學習'), node('食譜', 'file', 'root'),
  ].map(item => [item.id, item]));
  await page.locator('header button[aria-label="帳號與雲端同步"]').click();
  await page.locator('[role=menu] button:has-text("帳號與備份")').click();
  await page.locator('[aria-labelledby="account-title"] input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'mind-map-note', version: 1, exportedAt: 1, tree, notes: NOTES, images: {} })),
  });
  await expect(page.getByText('已成功匯入備份')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.evaluate(() => { localStorage.setItem('mind-map-expanded-folders', '["機器學習"]'); sessionStorage.setItem('mind-map-tab-note-id', '第一堂'); });
  await page.reload();
  await expect(noteRow(page, '食譜')).toBeVisible();
};
const ask = async (page: Page, question: string) => {
  await page.locator('textarea[aria-label="向 AI 學習夥伴提問"]').fill(question);
  await page.keyboard.press('Enter');
};
const openNoteName = (page: Page) => page.locator('.rich-editor-content h1');

test('a folder is asked about as a whole, and answers open the note they come from', async ({ page }) => {
  const prompts: string[] = [];
  await setup(page, prompt => { prompts.push(prompt); return '太大會震盪。[[note:2]] 要有標準答案。[[note:1]]'; });
  await noteRow(page, '機器學習').click({ button: 'right' });
  await page.locator('[role=menuitem]:has-text("問 AI 這個資料夾")').click();
  await expect(page.getByText('我讀了 機器學習 的 2 篇筆記')).toBeVisible();
  await expect(page.locator('button[aria-pressed=true]:has-text("機器學習")')).toBeVisible();

  await ask(page, '學習率太大會怎樣？');
  const sources = page.locator('a.note-source');
  await expect(sources).toHaveText(['第二堂', '第一堂']);
  expect(prompts[0]).toContain('監督式學習要有標準答案');
  expect(prompts[0]).toContain('學習率太大會震盪');
  expect(prompts[0]).not.toContain('滷肉');

  // Looking up a source leaves the conversation where it was.
  await sources.first().click();
  await expect(openNoteName(page)).toHaveText('第二堂');
  await expect(sources).toHaveCount(2);

  // What was written since is read too.
  await page.locator('.ProseMirror li p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type('，太小會很慢');
  await ask(page, '那太小呢？');
  await expect(sources).toHaveCount(4);
  expect(prompts[1]).toContain('太小會很慢');

  // Put into a note, the source is a plain name.
  await page.locator('button:has-text("插入筆記")').last().click();
  await expect.poll(async () => JSON.stringify(await savedNotes(page))).toContain('太大會震盪。（第二堂） 要有標準答案。（第一堂）');

  // The note's own conversation is separate, and the folder's is kept.
  await page.locator('button[aria-pressed=false]:has-text("這篇筆記")').click();
  await expect(page.getByText('我已經閱讀完 第二堂 的內容了')).toBeVisible();
  await ask(page, '這篇在講什麼？');
  await expect.poll(() => prompts.length).toBe(3);
  expect(prompts[2]).not.toContain('監督式學習要有標準答案');
  await page.locator('button[aria-pressed=false]:has-text("機器學習")').click();
  await expect(sources).toHaveCount(4);
});

test('a note outside any folder: asks about all notes', async ({ page }) => {
  const prompts: string[] = [];
  await setup(page, prompt => { prompts.push(prompt); return '小火。[[note:3]]'; });
  await noteRow(page, '食譜').click();
  await page.locator('header button[aria-label*="AI"]').first().click();
  await page.locator('button[aria-pressed=false]:has-text("全部筆記")').click();
  await expect(page.getByText('我讀了 全部筆記 的 3 篇筆記')).toBeVisible();
  await ask(page, '滷肉怎麼煮？');
  await expect(page.locator('a.note-source')).toHaveText(['食譜']);
  expect(prompts[0]).toContain('監督式學習要有標準答案');
});
