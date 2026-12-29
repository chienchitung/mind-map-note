import type { Page } from '@playwright/test';
import { test, expect, openApp, savedNotes, importNotes, openNote } from './helpers';
import { FakeVoice } from './fakeVoice';

const LONG = `# 長筆記\n\n${Array.from({ length: 40 }, (_, i) => `- 重點 ${i + 1}`).join('\n')}`;
const setup = async (page: Page) => {
  const gemini = new FakeVoice();
  gemini.writes = () => '- 補充甲\n- 補充乙';
  await gemini.connect(page.context());
  await openApp(page);
  await importNotes(page, { 長筆記: LONG });
  await openNote(page, '長筆記');
};
const insert = async (page: Page) => {
  await page.locator('header button[aria-label*="AI"]').first().click();
  await page.locator('textarea[aria-label="向 AI 學習夥伴提問"]').fill('補充');
  await page.keyboard.press('Enter');
  await page.locator('button:has-text("插入筆記")').last().click();
};
const message = (page: Page) => page.locator('.toast-stack', { hasText: '已加到「長筆記」的最後面' });

test('an inserted reply is shown at the end of the note, and can be taken out', async ({ page }) => {
  await setup(page);
  const editor = page.locator('.ProseMirror');
  await insert(page);
  await expect(message(page)).toBeVisible();
  await expect(editor.getByText('補充甲')).toBeInViewport();
  const lit = () => editor.evaluate(root => Array.from(root.querySelectorAll('li')).filter(item => item.getAnimations().length).map(item => item.textContent));
  expect(await lit()).toEqual(['補充甲', '補充乙']);
  await expect.poll(async () => (await savedNotes(page))['長筆記']).toMatch(/重點 40\n+- 補充甲/);

  await message(page).getByRole('button', { name: '復原' }).click();
  await expect(message(page)).toHaveCount(0);
  await expect(editor).not.toContainText('補充甲');
  await expect.poll(async () => (await savedNotes(page))['長筆記'].trim()).toBe(LONG);
});

test('taking a reply out keeps what was typed just before it', async ({ page }) => {
  await setup(page);
  const editor = page.locator('.ProseMirror');
  await page.locator('header button[aria-label*="AI"]').first().click();
  await page.locator('textarea[aria-label="向 AI 學習夥伴提問"]').fill('補充');
  await page.keyboard.press('Enter');
  const button = page.locator('button:has-text("插入筆記")').last();
  await expect(button).toBeVisible();
  await editor.locator('li p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type('，剛打的');
  await button.evaluate(element => (element as HTMLElement).click());
  await message(page).getByRole('button', { name: '復原' }).click();
  await expect(editor).not.toContainText('補充甲');
  await expect(editor).toContainText('重點 1，剛打的');

  // Typing after inserting: the offer goes, as it would take that back.
  await button.click();
  await expect(message(page)).toBeVisible();
  await editor.locator('li p').last().click();
  await page.keyboard.type('再加');
  await expect(message(page)).toHaveCount(0);
  await expect(editor).toContainText('補充甲');
});

test('as plain Markdown it scrolls to the reply too', async ({ page }) => {
  await setup(page);
  await page.locator('button:text-is("MD")').first().click();
  const textarea = page.locator('textarea.editor-textarea');
  await insert(page);
  await expect(textarea).toHaveValue(/補充乙/);
  await expect.poll(() => textarea.evaluate(element => element.scrollTop)).toBeGreaterThan(100);
});

test('on a phone the panel makes way for the note', async ({ page }) => {
  await setup(page);
  await page.locator('header button[aria-label*="AI"]').first().click();
  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator('textarea[aria-label="向 AI 學習夥伴提問"]').fill('補充');
  await page.keyboard.press('Enter');
  await page.locator('button:has-text("插入筆記")').last().click();
  await expect(page.locator('textarea[aria-label="向 AI 學習夥伴提問"]')).not.toBeInViewport();
  await expect(page.locator('[data-note-reader]').getByText('補充甲')).toBeInViewport();
  await expect(message(page).getByRole('button', { name: '復原' })).toBeVisible();
});

test('on a phone the AI panel covers the whole screen, and closes back to the note', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator('header button[aria-label="更多選項"]').click();
  await page.locator('header [role=menu] button', { hasText: 'AI' }).first().click();
  const panel = page.locator('aside', { has: page.locator('textarea[aria-label="向 AI 學習夥伴提問"]') });
  const box = () => panel.boundingBox();
  await expect(panel).toBeVisible();
  expect(await box()).toEqual({ x: 0, y: 0, width: 390, height: 800 });
  await expect(panel.locator('textarea')).toBeInViewport({ ratio: 1 });
  // A wide phone or small tablet held upright.
  await page.setViewportSize({ width: 700, height: 900 });
  await expect.poll(box).toEqual({ x: 0, y: 0, width: 700, height: 900 });
  await panel.getByRole('button', { name: '關閉', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('[data-note-reader]')).toBeVisible();
});
