import type { Page } from '@playwright/test';
import { test, expect, openApp, importNotes } from './helpers';

const NOTE = `# 長筆記\n\n- [ ] 寄報價單\n  - 期限：週三\n\n${Array.from({ length: 40 }, (_, i) => `## 第 ${i + 1} 節\n\n這一節的內容。`).join('\n\n')}`;
const reader = (page: Page) => page.locator('[data-focus-reader]');
const top = (page: Page, selector: string) => page.evaluate(([s]) => {
  const scroller = document.querySelector(s)!;
  const heading = [...scroller.querySelectorAll('h2')].find(h => h.textContent === '第 20 節')!;
  return heading.getBoundingClientRect().top;
}, [selector]);

test('only the note is left, at the same place, and Esc leaves', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 長筆記: NOTE });
  const editor = page.locator('.rich-editor-content');
  await expect(editor.getByText('第 40 節')).toBeAttached();
  await editor.evaluate(el => {
    const heading = [...el.querySelectorAll('h2')].find(h => h.textContent === '第 20 節')!;
    el.scrollTop += heading.getBoundingClientRect().top - el.getBoundingClientRect().top;
  });
  await page.locator('header button[aria-label="沉浸閱讀"]').click();
  await expect(reader(page).getByRole('heading', { name: '第 20 節', exact: true })).toBeInViewport();
  await expect.poll(() => top(page, '[data-focus-reader]')).toBeLessThan(80);
  const exit = page.getByRole('button', { name: '離開', exact: true });
  await expect(exit).toHaveCSS('opacity', '1');
  // Typing changes nothing.
  await page.keyboard.type('abc');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  // The way out goes while reading on, and comes back.
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 300);
  await expect(exit).toHaveCSS('opacity', '0');
  await page.mouse.wheel(0, -200);
  await expect(exit).toHaveCSS('opacity', '1');
  // Back where the reading got to, whichever size the text is.
  await page.waitForTimeout(500);
  const readUpTo = await page.evaluate(() => [...document.querySelectorAll('[data-focus-reader] h2')].findLast(h => h.getBoundingClientRect().top <= 60)!.textContent!);
  await page.keyboard.press('Escape');
  await expect(reader(page)).toHaveCount(0);
  await expect.poll(() => editor.evaluate(el => [...el.querySelectorAll('h2')].findLast(h => h.getBoundingClientRect().top - el.getBoundingClientRect().top <= 60)!.textContent)).toBe(readUpTo);
  await expect(editor).not.toContainText('abc');
  // By keyboard, too.
  await page.keyboard.press('Control+4');
  await expect(reader(page)).toBeVisible();
  await exit.click();
  await expect(reader(page)).toHaveCount(0);
});

test('a done to-do is crossed out, not what is under it', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 長筆記: NOTE });
  await expect(page.locator('.rich-editor-content li[data-checked]')).toHaveCount(1);
  await page.keyboard.press('Control+4');
  await reader(page).getByRole('checkbox').click();
  await expect(reader(page).locator('.task-text')).toHaveCSS('text-decoration-line', 'line-through');
  await expect(reader(page).locator('.task-text')).toHaveText('寄報價單');
  await page.keyboard.press('Escape');
  const item = page.locator('.rich-editor-content li[data-checked="true"]');
  await expect(item.locator('p').first()).toHaveCSS('text-decoration-line', 'line-through');
  await expect(item.locator('li p')).toHaveCSS('text-decoration-line', 'none');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('from the menu, and back leaves', async ({ page }) => {
    await openApp(page);
    await importNotes(page, { 長筆記: NOTE });
    await expect(page.locator('[data-note-reader]')).toContainText('第 40 節');
    await page.getByRole('button', { name: '更多選項' }).tap();
    await page.getByRole('menuitem', { name: '沉浸閱讀' }).tap();
    await expect(reader(page)).toBeVisible();
    await page.goBack();
    await expect(reader(page)).toHaveCount(0);
    await expect(page.locator('[data-note-reader]')).toBeVisible();
  });
});
