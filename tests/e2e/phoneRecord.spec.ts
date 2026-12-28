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
  // The test microphone beeps once a second.
  const tallest = () => page.locator('[data-sound-wave] rect').evaluateAll(bars => Math.max(...bars.map(bar => Number(bar.getAttribute('height')))));
  await expect.poll(tallest).toBeGreaterThan(8);
  await page.waitForTimeout(1200);
  await stop.tap();
  await expect(page.locator('.rich-editor-content h1')).toHaveText('筆記 手機錄的', { timeout: 20_000 });
  expect(fake.uploads).toHaveLength(1);
});

test('the menu opens the import window', async ({ page }) => {
  await new FakeVoice().connect(page.context());
  await openApp(page);
  await page.locator('header button[aria-label="更多選項"]').tap();
  await page.locator('[role=menuitem]:has-text("匯入錄音或逐字稿")').tap();
  await expect(page.locator('[role=tab]:has-text("匯入檔案")')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('或直接貼上逐字稿')).toBeVisible();
});

test('the microphone makes room while typing and without a key opens settings', async ({ page }) => {
  await openApp(page);
  const microphone = page.locator('header button[aria-label="開始錄音"]');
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
  await expect(page.locator('.recording-dock')).toBeInViewport();
  // Play is in the middle of the screen, its neighbours the same way off.
  const middle = async (label: string) => {
    const box = (await page.locator(`.recording-dock button[aria-label="${label}"]`).boundingBox())!;
    return Math.round(box.x + box.width / 2 - page.viewportSize()!.width / 2);
  };
  expect(Math.abs(await middle('暫停'))).toBe(0);
  expect(await middle('倒退 15 秒') + await middle('快轉 15 秒')).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a microphone that picks nothing up is pointed out', async ({ page }) => {
  await new FakeVoice().connect(page.context());
  await page.addInitScript(() => {
    AnalyserNode.prototype.getFloatTimeDomainData = samples => { samples.fill(0); };
  });
  await openApp(page);
  await page.locator('button[aria-label="開始錄音"]').tap();
  await expect(page.locator('[data-sound-wave]')).toBeVisible();
  await expect(page.getByText('一直沒有收到聲音')).toHaveCount(0);
  await expect(page.getByText('一直沒有收到聲音')).toBeVisible({ timeout: 20_000 });
});
