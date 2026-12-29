import type { Page } from '@playwright/test';
import { test, expect, openApp, importNotes } from './helpers';

const NOTE = '# 會議\n\n## 待辦\n\n- [ ] 寄報價單\n- [x] 訂會議室\n- 一般列點\n';
const saved = (page: Page) => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('mind-map-notes-content')!) as Record<string, string>).find(note => note.includes('# 會議')));
const view = (page: Page, label: string) => page.locator(`header button[aria-label="${label}"], header button[title="${label}"]`).first().click();

test('to-dos keep their boxes through editing, and can be ticked', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 會議: NOTE });
  const editor = page.locator('.rich-editor-content');
  const boxes = editor.locator('li[data-checked] input');
  await expect(boxes).toHaveCount(2);
  await expect(boxes.nth(1)).toBeChecked();
  // The toolbar follows the caret.
  const button = page.locator('button[aria-label="待辦清單"]');
  await editor.getByText('訂會議室').click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await editor.locator('h1').click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await boxes.first().click();
  await expect.poll(() => saved(page)).toBe('# 會議\n\n## 待辦\n\n- [x] 寄報價單\n- [x] 訂會議室\n\n- 一般列點');
  // Enter goes on with an open to-do.
  // Typed only once the browser has reported the caret's new place, which is
  // sooner than a person could.
  await editor.getByText('訂會議室').click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('約時間');
  await expect.poll(() => saved(page)).toContain('- [x] 訂會議室\n- [ ] 約時間\n');
  // Stays the same when read back and edited again.
  await page.reload();
  await expect(boxes).toHaveCount(3);
  await editor.locator('h1').click();
  await page.keyboard.press('End');
  await page.keyboard.type('一');
  await expect.poll(() => saved(page)).toBe('# 會議一\n\n## 待辦\n\n- [x] 寄報價單\n- [x] 訂會議室\n- [ ] 約時間\n\n- 一般列點');
});

test('the toolbar turns lines into to-dos and back', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 會議: '# 會議\n\n- 甲\n- 乙\n' });
  const editor = page.locator('.rich-editor-content');
  const button = page.locator('button[aria-label="待辦清單"]');
  await editor.getByText('甲').click();
  await page.keyboard.press('ControlOrMeta+a');
  await editor.getByText('甲').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+End');
  await button.click();
  await expect.poll(() => saved(page)).toBe('# 會議\n\n- [ ] 甲\n- [ ] 乙');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await button.click();
  await expect.poll(() => saved(page)).toBe('# 會議\n\n甲\n\n乙');
});

test('notes whose boxes an earlier edit spoiled get them back', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 會議: '# 會議\n\n- \\[ \\] 甲\n- \\[x\\] 乙\n\n1. [ ] 丙\n2. 丁\n\n- [ ]\n' });
  const editor = page.locator('.rich-editor-content');
  await expect(editor.locator('li[data-checked] input')).toHaveCount(4);
  await editor.locator('h1').click();
  await page.keyboard.press('End');
  await page.keyboard.type('一');
  await expect.poll(() => saved(page)).toContain('- [ ] 甲\n- [x] 乙');
  expect(await saved(page)).toMatch(/- \[ \] 丙\n\n2\. 丁\n\n- \[ \]/);
});

test('to-dos on the mind map', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 會議: NOTE });
  await expect(page.locator('.rich-editor-content li[data-checked]')).toHaveCount(2);
  await view(page, '心智圖模式');
  const box = page.getByRole('checkbox', { name: '標示為完成: 寄報價單' });
  await expect(box).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('[aria-label="待辦完成 1／2"]')).toBeVisible();
  await expect(page.locator('g.node', { hasText: '[ ]' })).toHaveCount(0);
  await box.click();
  await expect(box).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[aria-label="待辦完成 2／2"]')).toBeVisible();
  await expect.poll(() => saved(page)).toBe(NOTE.replace('[ ]', '[x]'));
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('a to-do can be ticked while reading, nothing else changes', async ({ page }) => {
    await openApp(page);
    await importNotes(page, { 會議: NOTE });
    const boxes = page.locator('[data-note-reader] input[type=checkbox]');
    await expect(boxes).toHaveCount(2);
    await boxes.first().tap();
    await expect(boxes.first()).toBeChecked();
    await expect.poll(() => saved(page)).toBe(NOTE.replace('[ ]', '[x]'));
    await page.locator('[data-note-reader]').getByText('一般列點').tap();
    expect(await saved(page)).toBe(NOTE.replace('[ ]', '[x]'));
  });
});
