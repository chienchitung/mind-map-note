import { test as base, expect, type Page } from '@playwright/test';

export { expect };

// Every test: no request leaves this machine unless the test answers it
// (fakeCloud.ts), and an uncaught error on the page fails the test.
export const test = base.extend<{ guard: void }>({
  guard: [async ({ context }, use) => {
    const errors: string[] = [];
    await guardContext(context, errors);
    await use();
    expect(errors, 'uncaught errors on the page').toEqual([]);
  }, { auto: true }],
});

export const guardContext = async (context: import('@playwright/test').BrowserContext, errors: string[]) => {
  await context.route(url => url.hostname !== 'localhost', route => route.abort());
  context.on('weberror', error => errors.push(error.error().message));
  context.on('dialog', dialog => dialog.accept());
};

export const openApp = async (page: Page) => {
  await page.goto('/');
  await expect(page.locator('.rich-editor-content p').first()).toBeVisible();
};

type NoteOptions = { content: string; daysAgo?: number };

// Loads the given notes through the app's own backup import.
export const importNotes = async (page: Page, notes: Record<string, string | NoteOptions>, images: Record<string, string> = {}) => {
  const now = Date.now();
  const entries = Object.entries(notes).map(([name, note], i) => {
    const { content, daysAgo = 0 } = typeof note === 'string' ? { content: note } : note;
    return { id: `note${i + 1}`, name, content, at: now - daysAgo * 86_400_000 };
  });
  const backup = {
    app: 'mind-map-note',
    version: 1,
    exportedAt: now,
    tree: Object.fromEntries([
      ['root', { id: 'root', name: 'root', type: 'folder', parentId: null, childrenIds: entries.map(e => e.id) }],
      ...entries.map(e => [e.id, { id: e.id, name: e.name, type: 'file', parentId: 'root', childrenIds: [], createdAt: e.at, updatedAt: e.at }]),
    ]),
    notes: Object.fromEntries(entries.map(e => [e.id, e.content])),
    images,
  };
  await page.locator('header button[aria-label="選單"]').click();
  await page.locator('[role=menu] button:has-text("帳號與備份")').click();
  await page.locator('[aria-labelledby="account-title"] input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.getByText('已成功匯入備份')).toBeVisible();
  if (await page.locator('[aria-labelledby="account-title"]').isVisible()) await page.keyboard.press('Escape');
};

// What's saved in this browser, by note name (trash left out).
export const savedNotes = (page: Page): Promise<Record<string, string>> => page.evaluate(() => {
  const tree = JSON.parse(localStorage.getItem('mind-map-file-tree') ?? '{}');
  const notes = JSON.parse(localStorage.getItem('mind-map-notes-content') ?? '{}');
  return Object.fromEntries(Object.keys(notes)
    .filter(id => tree[id]?.type === 'file' && !tree[id].deletedAt)
    .map(id => [tree[id].name, notes[id]]));
});

export const noteRow = (page: Page, name: string) => page.locator('[data-node-row]', { hasText: name }).first();
export const openNote = (page: Page, name: string) => noteRow(page, name).click();
export const richText = (page: Page) => page.locator('.rich-editor-content .ProseMirror, .ProseMirror').first();
export const markdown = (page: Page) => page.locator('textarea.editor-textarea');

export const editMode = async (page: Page, mode: 'MD' | 'Aa') => {
  await page.locator(mode === 'MD' ? 'button:text-is("MD")' : 'button[aria-label="格式化模式"]').locator('visible=true').first().click();
  await expect(mode === 'MD' ? markdown(page) : richText(page)).toBeVisible();
};
