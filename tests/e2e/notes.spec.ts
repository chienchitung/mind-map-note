import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect, openApp, importNotes, openMenu, savedNotes, openNote, noteRow, editMode, markdown, richText } from './helpers';

// The worst thing this app could do is save one note's text into another,
// or lose what was typed. These try to make it happen.

const NOTES = {
  甲: '# 筆記甲\n\n- 甲 第一點\n- 甲 第二點',
  乙: '# 筆記乙\n\n- 乙 第一點\n- 乙 第二點',
  丙: '# 筆記丙\n\n- 丙 第一點\n- 丙 第二點',
};
const SAVE_DELAY = 1200; // longer than the app waits before saving

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await importNotes(page, NOTES);
});

const expectSaved = async (page: Page, changes: Record<string, unknown> = {}) => {
  await page.waitForTimeout(SAVE_DELAY); // a wrong save would come late, too
  expect(await savedNotes(page)).toEqual({ ...NOTES, ...changes });
};
const press = async (page: Page, key: string, times: number) => {
  for (let i = 0; i < times; i++) { await page.keyboard.press(key); await page.waitForTimeout(80); }
};

for (const mode of ['Aa', 'MD'] as const) {
  const editor = (page: Page) => (mode === 'Aa' ? richText(page) : markdown(page));

  test(`${mode}: undo and redo right after switching notes change nothing`, async ({ page }) => {
    await openNote(page, '甲');
    await editMode(page, mode);
    for (const name of ['乙', '丙', '乙']) { await openNote(page, name); await expect(page.getByText(`${name} 第一點`).or(editor(page)).first()).toBeVisible(); }
    await editor(page).click();
    await press(page, 'Control+z', 6);
    await press(page, 'Control+Shift+z', 6);
    await expectSaved(page);
  });

  test(`${mode}: typing, then switching at once, saves to the right note`, async ({ page }) => {
    await openNote(page, '甲');
    await editMode(page, mode);
    await editor(page).click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('快打');
    await openNote(page, '乙');
    await expectSaved(page, { 甲: expect.stringMatching(/甲 第二點\s*快打$/) });
  });
}

test('undo takes back typing, but never reaches another note', async ({ page }) => {
  await openNote(page, '甲');
  await richText(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('暫時');
  await expect.poll(async () => (await savedNotes(page))['甲']).toContain('暫時');
  await page.keyboard.press('Control+z');
  await expectSaved(page);
  await openNote(page, '乙');
  await openNote(page, '甲');
  await richText(page).click();
  await press(page, 'Control+z', 4);
  await expectSaved(page);
});

test('mind map: undo after switching notes changes nothing', async ({ page }) => {
  await openNote(page, '甲');
  await page.locator('header button[aria-label="心智圖模式"]').click();
  await expect(page.locator('svg').getByText('甲 第一點').first()).toBeVisible();
  await openNote(page, '丙');
  await expect(page.locator('svg').getByText('丙 第一點').first()).toBeVisible();
  await press(page, 'Control+z', 4);
  await expectSaved(page);
});

test('renaming keeps the text', async ({ page }) => {
  await noteRow(page, '乙').hover();
  await noteRow(page, '乙').locator('button[aria-label="重新命名"]').click();
  await page.locator('[data-node-row] input').fill('新名字');
  await page.keyboard.press('Enter');
  await expect.poll(() => savedNotes(page)).toEqual({ 甲: NOTES.甲, 新名字: NOTES.乙, 丙: NOTES.丙 });
});

test('two tabs editing different notes keep both edits', async ({ page, context }) => {
  const other = await context.newPage();
  await openApp(other);
  await openNote(other, '丙');
  await editMode(other, 'MD');
  await openNote(page, '甲');
  await editMode(page, 'MD');
  await markdown(page).fill(`${NOTES.甲}\n- 分頁一`);
  await page.waitForTimeout(SAVE_DELAY);
  await markdown(other).fill(`${NOTES.丙}\n- 分頁二`);
  await other.waitForTimeout(SAVE_DELAY);
  await markdown(page).fill(`${NOTES.甲}\n- 分頁一\n- 再加`);
  await expectSaved(page, { 甲: `${NOTES.甲}\n- 分頁一\n- 再加`, 丙: `${NOTES.丙}\n- 分頁二` });
});

test('replace all changes only the open note, and can be undone', async ({ page }) => {
  await openNote(page, '甲');
  await editMode(page, 'MD');
  await markdown(page).click();
  await page.keyboard.press('Control+h');
  await page.locator('input[aria-label="尋找"]').fill('第一點');
  await page.locator('input[aria-label="取代為"], input[placeholder="取代為"]').first().fill('取代後');
  await page.locator('button', { hasText: '全部取代' }).click();
  await expectSaved(page, { 甲: NOTES.甲.replace('第一點', '取代後') });
  await page.keyboard.press('Escape');
  await markdown(page).click();
  await page.keyboard.press('Control+z');
  await expectSaved(page);
  await page.reload();
  await expectSaved(page);
});

// Typing is saved after a half-second pause. A note opened at that very
// moment once got the previous note's text saved over its own.
test('opening another note just as typing is being saved', async ({ page }) => {
  await openNote(page, '甲');
  await editMode(page, 'MD');
  const wrong = await page.evaluate(async () => {
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const row = (name: string) => [...document.querySelectorAll<HTMLElement>('[data-node-row]')].find(element => element.textContent?.includes(name))!;
    const textarea = () => document.querySelector<HTMLTextAreaElement>('textarea.editor-textarea')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    const mixedUp: number[] = [];
    for (let delay = 485; delay <= 515; delay += 2) {
      row('甲').click();
      await wait(100);
      setValue.call(textarea(), `# 筆記甲\n\n打到一半 ${delay}`);
      textarea().dispatchEvent(new Event('input', { bubbles: true }));
      await wait(delay);
      row('乙').click();
      await wait(700);
      if (!textarea().value.startsWith('# 筆記乙')) mixedUp.push(delay);
    }
    return mixedUp;
  });
  expect(wrong, 'pauses (ms) after which 乙 got the text of 甲').toEqual([]);
  await expectSaved(page, { 甲: '# 筆記甲\n\n打到一半 515' });
});

test('changing text back to how it was, then switching at once, is saved', async ({ page }) => {
  await openNote(page, '甲');
  await editMode(page, 'MD');
  await markdown(page).fill(`${NOTES.甲} 多打的`);
  await expect.poll(async () => (await savedNotes(page))['甲']).toContain('多打的');
  await markdown(page).fill(NOTES.甲);
  await openNote(page, '乙');
  await expectSaved(page);
});

// Images an earlier version of a note still shows are kept; this one isn't in any.
test('an image taken out of a note is cleaned up on leaving the note', async ({ page }) => {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const text = `# 圖\n\n${'這篇筆記夠長，刪掉圖片只算小修改。'.repeat(20)}`;
  await importNotes(page, { 圖: text, 別篇: '# 別篇\n\n![圖](image://pic2)' }, { pic1: pixel, pic2: pixel });
  const imageIds = async () => {
    await openMenu(page);
    await page.locator('[role=menu] button:has-text("帳號與備份")').click();
    const download = page.waitForEvent('download');
    await page.locator('button:has-text("匯出備份")').click();
    const backup = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    await page.keyboard.press('Escape');
    return Object.keys(backup.images).sort();
  };
  await openNote(page, '圖');
  await editMode(page, 'MD');
  await markdown(page).fill(`${text}\n\n![圖](image://pic1)`);
  await page.waitForTimeout(SAVE_DELAY);
  await markdown(page).fill(text);
  await page.waitForTimeout(SAVE_DELAY);
  expect(await imageIds()).toEqual(['pic1', 'pic2']); // undo could still bring it back
  await openNote(page, '別篇');
  await page.waitForTimeout(SAVE_DELAY);
  expect(await imageIds()).toEqual(['pic2']);
});

test('outline and mind map show plain text, and an untouched edit keeps the Markdown', async ({ page }) => {
  const content = '# 標題\n\n- \\[9/19\\] 說書的**發展**歷程\n- 其他';
  await importNotes(page, { 大綱: content });
  await openNote(page, '大綱');
  await page.getByRole('button', { name: '大綱', exact: true }).click();
  await expect(page.locator('.outline-view').getByText('[9/19] 說書的發展歷程', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+3');
  const node = page.locator('foreignObject, .node').getByText('[9/19] 說書的發展歷程', { exact: true }).first();
  await node.dblclick();
  await expect(page.locator('foreignObject textarea')).toBeVisible();
  await page.locator('foreignObject textarea').press('Enter');
  await expect(page.locator('foreignObject textarea')).toHaveCount(0);
  await page.waitForTimeout(1200);
  expect((await savedNotes(page))['大綱']).toBe(content);
});

// A save reaches other tabs as two events, the tree's and then the notes'.
// A re-render in between once made this tab delete the notes just added.
test('notes saved by another tab in quick succession are all kept', async ({ page }) => {
  await expectSaved(page);
  const added = await page.evaluate(async () => {
    const task = () => new Promise<void>(resolve => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); resolve(); }; c.port2.postMessage(0); });
    const save = (key: string, value: object) => {
      localStorage.setItem(key, JSON.stringify(value));
      window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
    };
    const tree = JSON.parse(localStorage.getItem('mind-map-file-tree')!);
    const notes = JSON.parse(localStorage.getItem('mind-map-notes-content')!);
    const names: string[] = [];
    for (let i = 0; i < 60; i++) {
      const id = `other${i}`;
      names.push(id);
      tree[id] = { id, name: id, type: 'file', parentId: 'root', childrenIds: [], createdAt: 1, updatedAt: 1 };
      tree.root = { ...tree.root, childrenIds: [...tree.root.childrenIds, id] };
      notes[id] = id;
      save('mind-map-file-tree', tree);
      for (let n = 0; n < i % 4; n++) await task();
      save('mind-map-notes-content', notes);
      for (let n = 0; n < i % 5; n++) await task();
    }
    return names;
  });
  await expectSaved(page, Object.fromEntries(added.map(name => [name, name])));
  await expect(page.locator('[data-node-row]', { hasText: 'other' })).toHaveCount(added.length);
});

test('each tab reopens its own note after a reload; the logo leaves it open', async ({ page, context }) => {
  const heading = (tab: Page) => richText(tab).locator('h1');
  await openNote(page, '丙');
  await page.waitForTimeout(SAVE_DELAY);
  await page.locator('header .wordmark').click();
  await expect(heading(page)).toHaveText('筆記丙');

  const other = await context.newPage();
  await other.goto('/');
  await expect(heading(other)).toHaveText('筆記丙'); // a new tab starts from the last one opened
  await openNote(other, '乙');
  await page.reload();
  await expect(heading(page)).toHaveText('筆記丙');
  await other.reload();
  await expect(heading(other)).toHaveText('筆記乙');
});

test('a tab opened before the last note was saved still goes to it', async ({ page, context }) => {
  await openNote(page, '丙');
  await page.waitForTimeout(SAVE_DELAY);
  // The new tab first finds storage as it was before the import.
  const keys = ['mind-map-file-tree', 'mind-map-notes-content'];
  const saved = await page.evaluate(names => names.map(name => localStorage.getItem(name)!), keys);
  await context.route('**/blank', route => route.fulfill({ contentType: 'text/html', body: '' }));
  const storage = await context.newPage();
  await storage.goto('/blank');
  await page.close();
  const write = (values: string[]) => storage.evaluate(([names, all]) => names.forEach((name, i) => localStorage.setItem(name, all[i])), [keys, values]);
  const node = { id: 'old', name: '舊的', type: 'file', parentId: 'root', childrenIds: [], createdAt: 1, updatedAt: 1 };
  await write([
    JSON.stringify({ root: { id: 'root', name: 'root', type: 'folder', parentId: null, childrenIds: ['old'] }, old: node }),
    JSON.stringify({ old: '# 舊的' }),
  ]);
  const other = await context.newPage();
  await other.goto('/');
  await expect(richText(other).locator('h1')).toHaveText('舊的');
  await write(saved);
  await expect(richText(other).locator('h1')).toHaveText('筆記丙');
});
