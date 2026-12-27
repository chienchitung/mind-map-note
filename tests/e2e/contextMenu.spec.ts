import type { Page } from '@playwright/test';
import { test, expect, openApp, importNotes } from './helpers';

const names = Array.from({ length: 30 }, (_, i) => `筆記 ${String(i + 1).padStart(2, '0')}`);
const row = (page: Page, name: string) => page.locator('[draggable=true]').filter({ hasText: name });
const menu = (page: Page) => page.getByRole('menu').filter({ hasText: '重新命名' });
const rightClick = async (page: Page, name: string) => {
  await row(page, name).scrollIntoViewIfNeeded();
  const box = (await row(page, name).boundingBox())!;
  const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(menu(page)).toBeVisible();
  return { at, box: (await menu(page).boundingBox())! };
};

test('the right-click menu opens at the pointer, and always fits on screen', async ({ page }) => {
  await openApp(page);
  await importNotes(page, Object.fromEntries(names.map(name => [name, '# x'])));
  const { height } = page.viewportSize()!;

  for (const name of ['筆記 01', '筆記 08', '筆記 15']) {
    const { at, box } = await rightClick(page, name);
    expect(Math.abs(box.x - at.x), name).toBeLessThanOrEqual(2);
    expect(Math.abs(box.y - at.y), name).toBeLessThanOrEqual(2);
  }
  // At the bottom it moves up just enough, with every item on top and usable.
  const { at, box } = await rightClick(page, '筆記 30');
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  expect(box.y).toBeLessThanOrEqual(at.y);
  const top = (await row(page, '筆記 30').boundingBox())!.y;
  await menu(page).getByText('重新命名').click();
  await expect(menu(page)).toHaveCount(0);
  await expect(page.locator('[draggable=true] input')).toBeFocused();
  expect((await row(page, '').filter({ has: page.locator('input') }).boundingBox())!.y).toBeCloseTo(top, 0);
  await page.keyboard.press('Escape');

  await rightClick(page, '筆記 15');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  // Scrolling the list would leave it pointing at another note.
  await rightClick(page, '筆記 15');
  await page.mouse.move(100, 400);
  await page.mouse.wheel(0, -200);
  await expect(menu(page)).toHaveCount(0);
});

test('pointing at a note or renaming it moves no other note', async ({ page }) => {
  await openApp(page);
  await importNotes(page, Object.fromEntries(names.slice(0, 10).map(name => [name, '# x'])));
  await page.mouse.move(900, 500);
  const tops = () => page.locator('[data-node-row]').evaluateAll(rows => rows.map(row => row.getBoundingClientRect().top));
  const before = await tops();
  await row(page, '筆記 03').hover();
  await expect(row(page, '筆記 03').getByRole('button')).toHaveCount(2);
  expect(await tops()).toEqual(before);
  await row(page, '筆記 03').getByRole('button').first().click();
  await expect(page.locator('[draggable=true] input')).toBeFocused();
  expect(await tops()).toEqual(before);
});
