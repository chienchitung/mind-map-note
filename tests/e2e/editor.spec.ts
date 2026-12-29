import { test, expect, openApp, importNotes, savedNotes, openNote, noteRow, editMode } from './helpers';

test('code block language picker', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 程式碼: '# 程式碼\n\n```\nplain text block\n```\n' });
  await openNote(page, '程式碼');
  const block = page.locator('.rich-editor-content .code-block');
  const language = block.locator('.code-block-language');
  const search = block.locator('.code-language-search');
  await expect(language).toHaveText('純文字');
  await language.click();
  await expect(search).toBeFocused();
  await page.keyboard.type('py');
  await expect(block.locator('.code-language-option').first()).toHaveText('Python');
  await page.keyboard.press('Enter');
  await expect(language).toHaveText('Python');
  await expect.poll(async () => (await savedNotes(page))['程式碼']).toContain('```python\nplain text block');

  await language.click();
  await expect(search).toBeFocused();
  await page.keyboard.type('c#');
  await expect(block.locator('.code-language-option').first()).toHaveText('C#');
  await page.keyboard.press('Escape');
  await expect(search).toHaveCount(0);
  await expect(language).toHaveText('Python');
  expect((await savedNotes(page))['程式碼']).not.toContain('c#');
});

test('a heading pasted as a note name loses its Markdown', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 舊名: '# 舊名' });
  await noteRow(page, '舊名').hover();
  await noteRow(page, '舊名').locator('button[aria-label="重新命名"]').click();
  const input = page.locator('[data-node-row] input');
  await input.evaluate((element: HTMLInputElement) => {
    element.select();
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '# \\[10/1\\] Python **資料**視覺化');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(input).toHaveValue('[10/1] Python 資料視覺化');
});

test('formulas render, and their library loads only when needed', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (/katex-.*\.js/.test(request.url())) requests.push(request.url()); });
  await openApp(page);
  await page.waitForTimeout(1000);
  expect(requests).toEqual([]);
  await importNotes(page, { 數學: '# 數學\n\n質能 $E=mc^2$ 與\n\n$$\\frac{a}{b}$$\n' });
  await openNote(page, '數學');
  await expect(page.locator('.rich-editor-content .katex')).not.toHaveCount(0);
  await editMode(page, 'MD');
  await page.locator('header button[aria-label="並排預覽"]').click();
  await expect(page.locator('.markdown-preview .katex').nth(1)).toBeVisible();
  await expect(page.locator('.math-pending')).toHaveCount(0);
});

test('the preview stands beside Markdown only', async ({ page }) => {
  await openApp(page);
  const preview = page.locator('header button[aria-label="並排預覽"]');
  await expect(preview).toHaveCount(0);
  await editMode(page, 'MD');
  await preview.click();
  await expect(page.locator('.note-scroll .markdown-preview')).toBeVisible();
  await expect(page.locator('textarea.editor-textarea')).toBeVisible();
  await editMode(page, 'Aa');
  await expect(page.locator('.note-scroll .markdown-preview')).toHaveCount(0);
  await expect(preview).toHaveCount(0);
});

test('a script inside a note never runs', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 可疑: '# 可疑\n\n<img src=x onerror="window.hacked = 1">\n\n<script>window.hacked = 1</script>\n\n[連結](javascript:window.hacked=1)\n\n結尾' });
  await openNote(page, '可疑');
  await editMode(page, 'MD');
  await page.locator('header button[aria-label="並排預覽"]').click();
  await expect(page.locator('.note-scroll .markdown-preview')).toContainText('結尾');
  expect(await page.locator('.markdown-preview a[href^="javascript:"]').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
});

test('text column is centered at a comfortable width, toolbar on one row', async ({ page }) => {
  await openApp(page);
  for (const width of [1440, 1024, 800]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => (await page.locator('.rich-editor-content p').first().boundingBox())!.width).toBeLessThanOrEqual(721);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow at ${width}`).toBe(true);
    expect((await page.locator('[role=toolbar], .scroll-row').first().boundingBox())!.height, `toolbar at ${width}`).toBeLessThan(56);
  }
});
