import type { Page } from '@playwright/test';
import { test, expect, openApp, importNotes, openNote, savedNotes, appReady } from './helpers';
import { FakeVoice, addRecording, audioFile, textFile, wav } from './fakeVoice';

const voice = (page: Page) => page.locator('[aria-labelledby="voice-note-modal-title"]');
const choose = async (page: Page, files: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) => {
  if (!await voice(page).isVisible()) await page.locator('header button[aria-label="語音筆記"]').click();
  await voice(page).locator('[role=tab]:has-text("匯入檔案")').click();
  await voice(page).locator('input[type=file]').setInputFiles(files);
};
const statuses = (page: Page) => voice(page).locator('[data-import-status]').evaluateAll(rows => rows.map(row => row.getAttribute('data-import-status')));
const keepInBrowser = (page: Page) => page.locator('[aria-labelledby="drive-title"] button:has-text("只存在這個瀏覽器")').click();
const start = async (page: Page) => {
  const fake = new FakeVoice();
  await fake.connect(page.context());
  await openApp(page);
  return fake;
};

test('several files become notes one after the other; the ones that fail can go on', async ({ page }) => {
  const fake = await start(page);
  fake.answers = [{ text: '甲內容' }, { error: '壞掉的檔案' }];
  fake.refuses = '拒絕這篇';
  await choose(page, [
    audioFile('a.mp3'), audioFile('b.mp3'),
    textFile('c.srt', '1\n00:01:05,000 --> 00:01:07,000\n丙內容\n\n2\n01:02:03,000 --> 01:02:05,000\n<i>第二句</i>\n'),
    textFile('d.txt', '拒絕這篇'), textFile('e.txt', Buffer.from([0xa4, 0xa4, 0xa4, 0xe5])), textFile('f.pdf', 'x'),
  ]);
  await expect.poll(() => statuses(page), { timeout: 20_000 }).toEqual(['done', 'failed', 'done', 'failed', 'done', 'failed']);
  await expect(voice(page)).toContainText('已完成 3 / 6，3 個未完成');
  await expect(voice(page)).toContainText('壞掉的檔案');
  expect(fake.uploads).toEqual(['a.mp3', 'b.mp3']);
  // Big5 text is read as such.
  await expect.poll(async () => Object.keys(await savedNotes(page))).toEqual(expect.arrayContaining(['筆記 甲內容', '筆記 丙內容', '筆記 中文']));

  fake.refuses = '';
  await voice(page).locator('button:has-text("繼續未完成的 3 個")').click();
  await expect.poll(() => statuses(page), { timeout: 20_000 }).toEqual(['done', 'done', 'done', 'done', 'done', 'failed']);
  expect(fake.uploads).toEqual(['a.mp3', 'b.mp3', 'b.mp3']);

  await voice(page).locator('li', { hasText: 'c.srt' }).locator('button').click();
  await keepInBrowser(page);
  // The subtitles' times are kept with the note.
  await expect(voice(page)).toHaveCount(0);
  await page.locator('main [role=tab]:has-text("逐字稿")').click();
  await expect(page.locator('[data-transcript]')).toContainText('1:02:03');
  await expect(page.locator('[data-transcript]')).toContainText('第二句');
});

test('a failed note is written again without transcribing again', async ({ page }) => {
  const fake = await start(page);
  fake.refuses = 'a.mp3';
  await choose(page, [audioFile('a.mp3'), audioFile('b.mp3')]);
  await expect.poll(() => statuses(page), { timeout: 20_000 }).toEqual(['failed', 'done']);
  fake.refuses = '';
  await voice(page).locator('button:has-text("繼續未完成的 1 個")').click();
  await expect.poll(() => statuses(page), { timeout: 20_000 }).toEqual(['done', 'done']);
  expect(fake.uploads).toEqual(['a.mp3', 'b.mp3']);
  // Its audio is kept too.
  await voice(page).locator('li', { hasText: 'a.mp3' }).locator('button').click();
  await expect(page.locator('main button:has-text("播放錄音")')).toBeVisible();
});

test('a used-up limit is waited out, then only the rest is transcribed', async ({ page }) => {
  const fake = await start(page);
  fake.answers = [{ limited: { seconds: 1200, done: '前半' } }, { text: '後半' }];
  await page.clock.install();
  await choose(page, audioFile('long.mp3'));
  await expect(voice(page)).toContainText(/(20:00|19:5\d) 後自動重試（已完成 1 \/ 2 段/);
  await voice(page).locator('button[aria-label="縮小到背景"]').click();
  await expect(page.locator('button[aria-label^="回到語音筆記"]')).toContainText('後重試');
  await page.clock.fastForward(1_201_000);
  await expect.poll(async () => Object.keys(await savedNotes(page)), { timeout: 20_000 }).toContain('筆記 前半 後半');
  expect(fake.uploads).toEqual(['long.mp3', 'long.mp3+1']);
  await keepInBrowser(page);
  await page.locator('main [role=tab]:has-text("逐字稿")').click();
  // The second half's times go on from the first's ten minutes.
  await expect(page.locator('[data-transcript] button')).toHaveText(['01:05', '11:05']);
});

test('stopping keeps the finished notes and can go on later', async ({ page }) => {
  const fake = await start(page);
  fake.answers = [{ text: '第一個' }, { limited: { seconds: 3000 } }];
  await choose(page, ['1.mp3', '2.mp3', '3.mp3'].map(audioFile));
  await expect.poll(() => statuses(page), { timeout: 20_000 }).toEqual(['done', 'active', 'waiting']);
  await voice(page).locator('button:text-is("停止")').click();
  await expect.poll(() => statuses(page)).toEqual(['done', 'stopped', 'stopped']);
  await voice(page).locator('button:has-text("繼續未完成的 2 個")').click();
  await expect.poll(() => statuses(page), { timeout: 20_000 }).toEqual(['done', 'done', 'done']);
  await voice(page).locator('button:text-is("完成")').click();
  await expect(voice(page)).toHaveCount(0);
  await expect(page.locator('button[aria-label^="回到語音筆記"]')).toHaveCount(0);
});

test('a reply that arrives after stopping is not taken for the next file', async ({ page }) => {
  const fake = await start(page);
  let release = () => {};
  fake.hold = new Promise<void>(resolve => { release = resolve; });
  await choose(page, [textFile('1.txt', '一號'), textFile('2.txt', '二號')]);
  await expect.poll(() => fake.written).toBe(1);
  await voice(page).locator('button:text-is("停止")').click();
  await voice(page).locator('button:has-text("繼續未完成的 2 個")').click();
  await expect.poll(() => fake.written).toBe(2);
  release();
  await expect.poll(() => statuses(page), { timeout: 20_000 }).toEqual(['done', 'done']);
  await expect.poll(async () => Object.keys(await savedNotes(page)).sort()).toEqual(['我的第一篇筆記', '筆記 一號', '筆記 二號'].sort());
});

test('a pasted transcript becomes a note, without a Groq key', async ({ page }) => {
  const fake = await start(page);
  await page.context().addInitScript(() => localStorage.setItem('groq-api-key', '""'));
  await page.evaluate(() => localStorage.setItem('mind-map-settings-changed-at', String(Date.now() + 60_000)));
  await page.reload();
  await appReady(page);
  await page.locator('header button[aria-label="語音筆記"]').click();
  await expect(voice(page)).toContainText('要先填入 Groq API 金鑰');
  await voice(page).locator('[role=tab]:has-text("匯入檔案")').click();
  await voice(page).locator('button:has-text("貼上逐字稿")').click();
  await voice(page).locator('textarea').fill('貼上的內容');
  await voice(page).locator('button:text-is("產生筆記")').click();
  await expect(voice(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('.rich-editor-content h1')).toHaveText('筆記 貼上的內容');
  expect(fake.uploads).toEqual([]);
});

test('note and transcript side by side: switch, play, jump to a time', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 會議: '# 會議\n\n- 重點', 其他: '# 其他\n\n一般筆記' });
  await expect.poll(async () => Object.keys(await savedNotes(page))).toContain('會議');
  await addRecording(page, 'note1', '[00:00] 開場\n[00:20] 第二段', wav(40));
  await appReady(page);
  await keepInBrowser(page);
  const tabs = page.locator('main [role=tablist]');
  await openNote(page, '其他');
  await expect(tabs).toHaveCount(0);
  await openNote(page, '會議');
  await tabs.locator('button:text-is("逐字稿")').click();
  await expect(page.locator('[data-transcript]')).toContainText('第二段');
  await page.locator('[data-transcript] button:text-is("00:20")').click();
  const time = () => page.locator('main audio').evaluate(audio => (audio as HTMLAudioElement).currentTime);
  await expect.poll(time).toBeGreaterThanOrEqual(20);
  // Keeps playing on the note, stops on another.
  await tabs.locator('button:text-is("筆記")').click();
  await expect(page.locator('[data-transcript]')).toHaveCount(0);
  await expect(page.locator('main audio')).toBeAttached();
  await openNote(page, '其他');
  await expect(page.locator('main audio')).toHaveCount(0);
});

test('the transcript follows the recording until the reader scrolls away', async ({ page }) => {
  await openApp(page);
  await importNotes(page, { 長會議: '# 長會議\n\n- 重點' });
  const lines = Array.from({ length: 120 }, (_unused, i) => `[${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}] 第 ${i} 句`);
  await addRecording(page, 'note1', lines.join('\n'), wav(120));
  await appReady(page);
  await keepInBrowser(page);
  await openNote(page, '長會議');
  await page.locator('main [role=tablist] button:text-is("逐字稿")').click();
  const current = page.locator('[data-transcript] [aria-current]');
  await expect(current).toHaveCount(0);
  await page.locator('main button:has-text("播放錄音")').click();
  await expect(current).toContainText('第 2 句');
  // Far down, out of view until it follows.
  await page.locator('input[aria-label="播放位置"]').fill('90');
  await expect(current).toContainText('第 91 句');
  await expect(current).toBeInViewport();
  // Reading elsewhere is left alone, until asked.
  await page.locator('[data-transcript]').hover();
  await page.mouse.wheel(0, -3000);
  const back = page.locator('button:text-is("回到播放位置")');
  await expect(back).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(current).not.toBeInViewport();
  await back.click();
  await expect(current).toBeInViewport();
  await expect(back).toHaveCount(0);
});
