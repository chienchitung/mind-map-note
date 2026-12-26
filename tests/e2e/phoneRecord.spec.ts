import { devices } from '@playwright/test';
import { test, expect, openApp, importNotes, appReady } from './helpers';
import { FakeVoice, addRecording, wav } from './fakeVoice';

const { defaultBrowserType: _, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

test('one tap records, another makes the note', async ({ page }) => {
  const fake = new FakeVoice();
  await fake.connect(page.context());
  fake.answers = [{ text: '手機錄的' }];
  await openApp(page);
  const microphone = page.locator('button[aria-label="開始錄音"]');
  await microphone.tap();
  const stop = page.locator('button[aria-label="停止並生成筆記"]');
  await expect(stop).toBeVisible();
  await expect(microphone).toHaveCount(0);
  await page.waitForTimeout(1200);
  await stop.tap();
  await expect(page.locator('.rich-editor-content h1')).toHaveText('筆記 手機錄的', { timeout: 20_000 });
  expect(fake.uploads).toHaveLength(1);
});

test('the microphone is out of the way while typing and without a key opens settings', async ({ page }) => {
  await openApp(page);
  const microphone = page.locator('button[aria-label="開始錄音"]');
  // Under the open menu, not over it.
  await page.locator('header button[aria-label="更多選項"]').tap();
  const { x, y, width, height } = (await microphone.boundingBox())!;
  expect(await page.evaluate(([left, top]) => Boolean(document.elementFromPoint(left, top)?.closest('.mobile-menu')), [x + width / 2, y + height / 4])).toBe(true);
  await page.keyboard.press('Escape');
  await page.locator('.rich-editor-content p').first().tap();
  await expect(page.locator('[role=toolbar]')).toBeVisible();
  await expect(microphone).toHaveCount(0);
  await page.locator('header button:has-text("完成")').tap();
  await microphone.tap();
  await expect(page.getByText('請先在設定中填入 Gemini API 金鑰')).toBeVisible();
});

test('the note and transcript switch sits under the header and slides away with it', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 會議: `# 會議\n\n${'段落\n\n'.repeat(60)}` });
  await addRecording(page, 'note1', Array.from({ length: 80 }, (_unused, i) => `[00:${String(i % 60).padStart(2, '0')}] 第 ${i} 句`).join('\n'), wav(5));
  await appReady(page);
  await page.locator('[aria-labelledby="drive-title"] button:has-text("只存在這個瀏覽器")').tap();
  await page.locator('button[aria-label="切換側邊欄"]').first().tap();
  await page.locator('[data-node-row]', { hasText: '會議' }).first().tap();
  const bar = page.locator('.recording-bar');
  const top = async () => Math.round((await bar.boundingBox())!.y);
  await expect.poll(top).toBe(52);
  // The first line isn't under it.
  expect((await page.locator('.rich-editor-content h1').boundingBox())!.y).toBeGreaterThan(96);
  await bar.locator('button:text-is("逐字稿")').tap();
  const transcript = page.locator('.note-scroll');
  await expect(transcript).toContainText('第 79 句');
  await transcript.evaluate(element => { element.scrollTop = 20; });
  await page.waitForTimeout(100);
  await transcript.evaluate(element => { element.scrollTop = 500; });
  await expect.poll(top).toBeLessThan(-40);
  await transcript.evaluate(element => { element.scrollTop = 300; });
  await expect.poll(top).toBe(52);
  await bar.locator('button:has-text("播放錄音")').tap();
  // The player is in the page, and the microphone above it.
  const dock = (await page.locator('.recording-dock').boundingBox())!;
  const microphone = (await page.locator('button[aria-label="開始錄音"]').boundingBox())!;
  expect(microphone.y + microphone.height).toBeLessThanOrEqual(dock.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
