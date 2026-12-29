import { readFile } from 'node:fs/promises';
import { devices, type BrowserContext, type Page } from '@playwright/test';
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
  await expect(page.locator('[data-note-reader] h1')).toHaveText('筆記 手機錄的', { timeout: 20_000 });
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

test('the microphone makes room while editing, and without keys asks for them and goes on to record', async ({ page }) => {
  await new FakeVoice().connect(page.context());
  await page.addInitScript(() => {
    if (sessionStorage.getItem('keys-taken')) return;
    sessionStorage.setItem('keys-taken', '1');
    localStorage.setItem('gemini-api-key', '""');
    localStorage.setItem('groq-api-key', '""');
  });
  await openApp(page);
  const microphone = page.locator('header button[aria-label="開始錄音"]');
  await page.locator('button:text-is("編輯")').tap();
  await expect(microphone).toHaveCount(0);
  await page.locator('header button:has-text("完成")').tap();
  await microphone.tap();
  const guide = page.locator('[aria-labelledby="key-guide-title"]');
  await expect(guide).toContainText('錄音前，先接上兩個服務');
  const done = guide.locator('button:text-is("完成，開始錄音")');
  await expect(done).toBeDisabled();
  await guide.locator('input[aria-label="Groq API 金鑰"]').fill('gsk_test');
  await expect(done).toBeDisabled();
  // Kept on the way to getting the other one.
  await page.context().route('https://aistudio.google.com/**', route => route.fulfill({ contentType: 'text/html', body: 'Keys' }));
  const other = page.context().waitForEvent('page');
  await guide.locator('a:has-text("Google AI Studio")').tap();
  const keyPage = await other;
  await keyPage.waitForLoadState();
  await keyPage.close();
  await expect(guide).toContainText('已接上');
  await guide.locator('input[aria-label="Gemini API 金鑰"]').fill('gemini-test');
  // At the bottom of the screen, nothing cut off at the sides.
  const screen = page.viewportSize()!;
  await expect.poll(async () => { const box = (await guide.boundingBox())!; return [box.x, box.width, Math.round(box.y + box.height)]; }).toEqual([0, screen.width, screen.height]);
  await done.tap();
  await expect(page.locator('button[aria-label="停止並生成筆記"]')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('groq-api-key'), localStorage.getItem('gemini-api-key')])).toEqual(['"gsk_test"', '"gemini-test"']);
});

test('with a transcript at hand only the Gemini key is needed', async ({ page }) => {
  await openApp(page);
  await page.locator('header button[aria-label="開始錄音"]').tap();
  const guide = page.locator('[aria-labelledby="key-guide-title"]');
  await guide.locator('button:text-is("我已經有逐字稿，只需要 Gemini")').tap();
  await expect(guide).toContainText('整理逐字稿前，先接上 Gemini');
  await expect(guide.locator('input')).toHaveCount(1);
  await guide.locator('input').fill('gemini-test');
  await guide.locator('button:text-is("完成，繼續匯入")').tap();
  await expect(page.getByText('或直接貼上逐字稿')).toBeVisible();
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
  expect((await page.locator('[data-note-reader] h1').boundingBox())!.y).toBeGreaterThan(100);
  await bar.locator('button:text-is("逐字稿")').tap();
  const transcript = page.locator('.note-scroll:not([data-note-reader])');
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
  // The small label says so too.
  await page.locator('button[aria-label="縮小到背景"]').tap();
  const pill = page.locator('button[title="回到語音筆記"]');
  await expect(pill).toBeVisible();
  await expect(pill.getByText('沒有收到聲音')).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

const draftTitle = '上次的錄音還沒整理成筆記';
const pieces = (page: Page) => page.evaluate(async () => {
  if (!(await indexedDB.databases()).some(({ name }) => name === 'mind-map-recording-drafts')) return 0;
  return new Promise<number>(resolve => {
    const open = indexedDB.open('mind-map-recording-drafts');
    open.onsuccess = () => {
      const count = open.result.transaction('pieces').objectStore('pieces').count();
      count.onsuccess = () => { open.result.close(); resolve(count.result); };
    };
  });
});
// Records for a little over ten seconds, then the tab is gone without a word.
const recordAndCrash = async (page: Page, context: BrowserContext) => {
  await page.locator('button[aria-label="開始錄音"]').tap();
  await expect(page.locator('button[aria-label="停止並生成筆記"]')).toBeVisible();
  await expect.poll(() => pieces(page), { timeout: 15_000 }).toBe(1);
  // While it is being recorded, another tab doesn't offer it.
  const other = await context.newPage();
  await other.goto('/');
  await appReady(other);
  await other.waitForTimeout(500);
  await expect(other.getByText(draftTitle)).toHaveCount(0);
  await page.close({ runBeforeUnload: false });
  await other.reload();
  await appReady(other);
  return other;
};

test('a recording cut off by a closed tab becomes a note afterwards', async ({ page, context }) => {
  const fake = new FakeVoice();
  await fake.connect(context);
  fake.answers = [{ error: '壞了' }, { text: '救回來的' }];
  await openApp(page);
  const again = await recordAndCrash(page, context);
  await expect(again.getByText(draftTitle)).toBeVisible();
  await expect(again.getByText(/大約 1\d 秒/)).toBeVisible();

  // What was saved is sound that plays.
  const [download] = await Promise.all([again.waitForEvent('download'), again.locator('button:has-text("下載錄音")').tap()]);
  const audio = (await readFile(await download.path())).toString('base64');
  const seconds = await again.evaluate(async base64 => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    return (await new AudioContext().decodeAudioData(bytes.buffer)).duration;
  }, audio);
  expect(seconds).toBeGreaterThan(8);

  // It is still there when the first attempt fails.
  await again.locator('button:has-text("整理成筆記")').tap();
  await again.locator('button:has-text("重試")').tap();
  await again.locator('[role=dialog] button[aria-label="關閉"]').tap();
  await expect(again.getByText(draftTitle)).toBeVisible();
  await again.locator('button:has-text("整理成筆記")').tap();
  await expect(again.locator('[data-note-reader] h1')).toHaveText('筆記 救回來的', { timeout: 20_000 });
  expect(fake.uploads).toHaveLength(2);
  await expect.poll(() => pieces(again)).toBe(0);
  await again.reload();
  await appReady(again);
  await again.waitForTimeout(500);
  await expect(again.getByText(draftTitle)).toHaveCount(0);
});

test('an unfinished recording can wait, or be deleted', async ({ page, context }) => {
  await new FakeVoice().connect(context);
  await openApp(page);
  const again = await recordAndCrash(page, context);
  await again.locator('button:has-text("先不要")').tap();
  await expect(again.getByText(draftTitle)).toHaveCount(0);
  await again.reload();
  await appReady(again);
  await again.locator('button:text-is("刪除")').tap();
  await again.locator('button:has-text("確定刪除")').tap();
  await expect(again.getByText(draftTitle)).toHaveCount(0);
  expect(await pieces(again)).toBe(0);
});

test('a finished or discarded recording leaves no copy behind', async ({ page, context }) => {
  const fake = new FakeVoice();
  await fake.connect(context);
  await openApp(page);
  const microphone = page.locator('button[aria-label="開始錄音"]');
  await microphone.tap();
  await page.waitForTimeout(1500);
  await page.locator('button[aria-label="停止並生成筆記"]').tap();
  await expect(page.locator('[data-note-reader] h1')).toContainText('筆記', { timeout: 20_000 });
  await expect(page.locator('[data-note-reader] h1')).toContainText('逐字稿');
  await expect.poll(() => pieces(page)).toBe(0);

  // The first recording brings up the question about Google Drive.
  await page.locator('[aria-labelledby="drive-title"] button:has-text("只存在這個瀏覽器")').tap();
  await microphone.tap();
  await expect.poll(() => pieces(page), { timeout: 15_000 }).toBe(1);
  await page.locator('button:has-text("取消並捨棄")').tap();
  await page.locator('button:has-text("確定捨棄")').tap();
  await expect.poll(() => pieces(page)).toBe(0);
  await page.waitForTimeout(500);
  await expect(page.getByText(draftTitle)).toHaveCount(0);
});

// An iPhone being locked: the page is hidden, the microphone muted, and
// asking for it again refused.
const pretendLockable = (page: Page) => page.addInitScript(() => {
  const devices = navigator.mediaDevices;
  const ask = devices.getUserMedia.bind(devices);
  const tracks: MediaStreamTrack[] = [];
  const phone = { locked: false, asked: 0 };
  devices.getUserMedia = async constraints => {
    phone.asked += 1;
    if (phone.locked) throw new DOMException('locked', 'InvalidStateError');
    const stream = await ask(constraints);
    tracks.push(...stream.getAudioTracks());
    return stream;
  };
  const show = (state: string) => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const mute = (muted: boolean) => tracks.filter(track => track.readyState === 'live').forEach(track => {
    Object.defineProperty(track, 'muted', { value: muted, configurable: true });
    track.dispatchEvent(new Event(muted ? 'mute' : 'unmute'));
  });
  Object.assign(window, {
    phone,
    lock: () => { phone.locked = true; show('hidden'); mute(true); },
    unlock: (soundReturns: boolean) => { phone.locked = false; show('visible'); if (soundReturns) mute(false); },
  });
});
const lockFor = async (page: Page, ms: number, soundReturns: boolean) => {
  await page.evaluate(() => (window as unknown as { lock: () => void }).lock());
  await page.waitForTimeout(ms);
  await page.evaluate(returns => (window as unknown as { unlock: (returns: boolean) => void }).unlock(returns), soundReturns);
};

for (const soundReturns of [true, false]) {
  test(`locking the phone doesn't end the recording (the sound ${soundReturns ? 'returns' : 'has to be asked for'})`, async ({ page, context }) => {
    const fake = new FakeVoice();
    await fake.connect(context);
    await pretendLockable(page);
    await openApp(page);
    await page.locator('button[aria-label="開始錄音"]').tap();
    const stop = page.locator('button[aria-label="停止並生成筆記"]');
    await expect(stop).toBeVisible();
    await expect(page.getByText('請保持螢幕開著')).toBeVisible();
    await page.waitForTimeout(1000);
    await lockFor(page, 9000, soundReturns);
    await expect(page.locator('[role=dialog]').getByText(/大約 (9|1\d) 秒沒有錄到聲音/)).toBeVisible();
    await expect(stop).toBeVisible();
    expect(fake.uploads).toHaveLength(0);
    // Asked for once to begin with, and again only if it has to be.
    expect(await page.evaluate(() => (window as unknown as { phone: { asked: number } }).phone.asked)).toBe(soundReturns ? 1 : 2);
    const tallest = () => page.locator('[data-sound-wave] rect').evaluateAll(bars => Math.max(...bars.slice(-10).map(bar => Number(bar.getAttribute('height')))));
    await expect.poll(tallest).toBeGreaterThan(8);
    await stop.tap();
    await expect(page.locator('[data-note-reader] h1')).toContainText('逐字稿', { timeout: 20_000 });
    expect(fake.uploads).toHaveLength(1);
  });
}
