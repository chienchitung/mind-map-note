import type { Browser, Page } from '@playwright/test';
import { test, expect, guardContext, openMenu, importNotes, savedNotes, signIn, signUp, signInForm, appReady } from './helpers';
import { FakeCloud } from './fakeCloud';
import { FakeDrive } from './fakeDrive';

const errors: string[] = [];
test.afterEach(() => { expect(errors.splice(0)).toEqual([]); });

const device = async (browser: Browser, cloud: FakeCloud, drive: FakeDrive) => {
  const context = await browser.newContext();
  await guardContext(context, errors);
  await cloud.connect(context);
  await drive.connect(context);
  const page = await context.newPage();
  await page.goto('/');
  if (cloud.users.length) await signIn(page); else await signUp(page);
  await appReady(page);
  return page;
};
// As if a voice note had just been made for the note.
const addRecording = async (page: Page, noteId = 'note1') => {
  await page.evaluate(id => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('mind-map-voice-recordings', 1);
    open.onsuccess = () => {
      const tx = open.result.transaction('recordings', 'readwrite');
      tx.objectStore('recordings').put({ noteId: id, createdAt: 1_700_000_000_000, transcript: '會議逐字稿', segments: [new Blob(['audio'], { type: 'audio/webm' })], totalBytes: 5 });
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), noteId);
  await page.reload();
  await appReady(page);
};
const prompt = (page: Page) => page.locator('[aria-labelledby="drive-title"]');
const openRecordings = (page: Page) => page.locator('aside button:text-is("錄音紀錄")').click();
const state = (page: Page) => page.locator('[data-drive-status]');
const setup = async (browser: Browser) => {
  const cloud = new FakeCloud();
  const drive = new FakeDrive();
  const page = await device(browser, cloud, drive);
  await importNotes(page, { 會議: '# 會議\n\n- 重點' });
  await expect.poll(() => JSON.stringify(cloud.tables.workspaces), { timeout: 20_000 }).toContain('重點');
  await addRecording(page);
  return { cloud, drive, page };
};
const signOut = async (page: Page) => {
  await openMenu(page);
  await page.locator('[role=menu] button:has-text("登出")').click();
};
const catchDialogs = (page: Page, accept: boolean) => {
  page.context().removeAllListeners('dialog');
  const asked: string[] = [];
  page.on('dialog', dialog => { asked.push(dialog.message()); void (accept ? dialog.accept() : dialog.dismiss()); });
  return asked;
};

test('linked: audio goes to Drive, signing out needs no warning, another device plays it', async ({ browser }) => {
  const { cloud, drive, page } = await setup(browser);
  await prompt(page).locator('button:has-text("連結 Google 雲端硬碟")').click();
  await expect(prompt(page)).toHaveCount(0);
  await expect.poll(() => drive.audio().length).toBe(1);
  expect(drive.audio()[0].name).toMatch(/^2023-11-1\d 會議\.webm$/);
  await openRecordings(page);
  await expect(state(page)).toContainText('drive@example.com');
  await expect(page.getByText('已備份到 Google 雲端硬碟')).toBeVisible();
  // Opening the app again doesn't upload it again, or ask again.
  await page.reload();
  await expect(state(page)).toHaveAttribute('data-drive-status', 'ready');
  expect(drive.audio()).toHaveLength(1);
  expect(drive.requests).toBe(1);

  await expect.poll(() => cloud.tables.voice_transcripts.length).toBe(1);
  const asked = catchDialogs(page, true);
  await signOut(page);
  await expect(signInForm(page)).toBeVisible({ timeout: 20_000 });
  expect(asked).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('drive');

  const second = await device(browser, cloud, drive);
  await expect.poll(async () => Object.keys(await savedNotes(second)), { timeout: 20_000 }).toContain('會議');
  await openRecordings(second);
  await state(second).locator('button:has-text("連結 Google 雲端硬碟")').click();
  await second.getByRole('button', { name: '播放', exact: true }).click();
  await expect(second.locator('audio')).toBeAttached();
  expect(await second.evaluate(async () => (await fetch(document.querySelector('audio')!.src)).text())).toBe(drive.audio()[0].content.toString());

  // Deleting it there moves it to Drive's trash, and it isn't uploaded again.
  await second.locator('button:text-is("刪除")').click();
  await expect.poll(() => drive.audio().map(file => file.trashed)).toEqual([true]);
});

test('signing out asks nobody again about what is already saved', async ({ browser }) => {
  const { cloud, drive, page } = await setup(browser);
  await prompt(page).locator('button:has-text("連結 Google 雲端硬碟")').click();
  await expect.poll(() => drive.audio().length).toBe(1);
  await page.reload();
  await openRecordings(page);
  await expect(state(page)).toHaveAttribute('data-drive-status', 'ready');
  await expect.poll(() => cloud.tables.voice_transcripts.length).toBe(1);
  // The checks at startup are over once nothing has been asked for a while.
  await page.waitForTimeout(3000);

  const asked: string[] = [];
  await page.context().route(/googleapis\.com|\/rest\/v1\/|\/api\/auth\/|\.neon\.tech/, async route => {
    if (route.request().method() !== 'OPTIONS') asked.push(new URL(route.request().url()).pathname);
    await new Promise(resolve => setTimeout(resolve, 700));
    await route.fallback();
  });
  const dialogs = catchDialogs(page, true);
  await signOut(page);
  await expect(signInForm(page)).toBeVisible({ timeout: 20_000 });
  expect(dialogs).toEqual([]);
  expect(asked.filter(path => !path.includes('/auth/'))).toEqual([]);
});

test('not linked: says the audio is only in this browser, and warns before signing out', async ({ browser }) => {
  const { drive, page } = await setup(browser);
  await expect(prompt(page)).toContainText('登出或清除瀏覽器資料後錄音檔就會消失');
  await prompt(page).locator('button:has-text("只存在這個瀏覽器")').click();
  await expect(prompt(page)).toHaveCount(0);
  await page.reload();
  await appReady(page);
  await openRecordings(page);
  await expect(state(page)).toContainText('錄音檔只存在這個瀏覽器');
  await expect(prompt(page)).toHaveCount(0);
  await page.getByRole('button', { name: '播放', exact: true }).click();
  await expect(page.locator('audio')).toBeAttached();
  const asked = catchDialogs(page, false);
  await signOut(page);
  await expect.poll(() => asked.join()).toContain('1 個錄音檔只存在這台裝置');
  await expect(page.locator('header')).toBeVisible();
  expect(drive.files).toEqual([]);
});

test('permission refused, then given, then run out', async ({ browser }) => {
  const { drive, page } = await setup(browser);
  const link = prompt(page).locator('button:has-text("連結 Google 雲端硬碟")');
  drive.answer = 'close';
  await link.click();
  await expect(prompt(page)).toContainText('沒有完成授權');
  drive.answer = 'untick';
  await link.click();
  await expect(prompt(page)).toContainText('勾選雲端硬碟');
  expect(drive.files).toEqual([]);
  drive.answer = 'allow';
  await link.click();
  await expect.poll(() => drive.audio().length).toBe(1);

  drive.expired = true;
  await addRecording(page, 'note2');
  await page.locator('button:has-text("重新連結")').first().click();
  await expect.poll(() => drive.audio().length).toBe(2);
});

test('linked for good: asked once, on one device', async ({ browser }) => {
  const cloud = new FakeCloud();
  const drive = new FakeDrive();
  drive.keepsLinks = true;
  const page = await device(browser, cloud, drive);
  await importNotes(page, { 會議: '# 會議\n\n- 重點' });
  await expect.poll(() => JSON.stringify(cloud.tables.workspaces), { timeout: 20_000 }).toContain('重點');
  await addRecording(page);
  await prompt(page).locator('button:has-text("連結 Google 雲端硬碟")').click();
  await expect.poll(() => drive.audio().length).toBe(1);

  // The hour is over: goes on by itself, page open or opened again.
  drive.expired = true;
  await addRecording(page, 'note2');
  await expect.poll(() => drive.audio().length).toBe(2);
  await page.evaluate(() => localStorage.removeItem('mind-map-drive-token'));
  await addRecording(page, 'note3');
  await expect.poll(() => drive.audio().length).toBe(3);

  // Another device needs only the sign-in.
  const second = await device(browser, cloud, drive);
  await openRecordings(second);
  await expect(state(second)).toHaveAttribute('data-drive-status', 'ready');
  await expect(state(second)).toContainText('drive@example.com');
  await addRecording(second, 'note4');
  await expect(prompt(second)).toHaveCount(0);
  await expect.poll(() => drive.audio().length).toBe(4);
  expect(drive.requests).toBe(1);

  // Unlinking there is for the account.
  catchDialogs(second, true);
  await second.locator('button:has-text("中斷連結")').click();
  await expect(state(second)).toHaveAttribute('data-drive-status', 'browser');
  expect(drive.linked).toBe(false);
});

// Another device with the same recording, audio included.
const secondDevice = async (browser: Browser, cloud: FakeCloud, drive: FakeDrive) => {
  const page = await device(browser, cloud, drive);
  await expect.poll(async () => Object.keys(await savedNotes(page)), { timeout: 20_000 }).toContain('會議');
  await addRecording(page);
  await prompt(page).locator('button:has-text("只存在這個瀏覽器")').click();
  await openRecordings(page);
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible();
  return page;
};
const recordingCount = (page: Page) => page.evaluate(() => new Promise<number>(resolve => {
  const open = indexedDB.open('mind-map-voice-recordings', 1);
  open.onsuccess = () => {
    const count = open.result.transaction('recordings').objectStore('recordings').count();
    count.onsuccess = () => { open.result.close(); resolve(count.result); };
  };
}));

test('a recording deleted on one device goes from the others too, and stays gone', async ({ browser }) => {
  const { cloud, drive, page } = await setup(browser);
  await prompt(page).locator('button:has-text("連結 Google 雲端硬碟")').click();
  await expect.poll(() => drive.audio().length).toBe(1);
  await expect.poll(() => cloud.tables.voice_transcripts.length).toBe(1);
  const second = await secondDevice(browser, cloud, drive);

  await openRecordings(page);
  await page.locator('button:text-is("刪除")').click();
  await expect.poll(() => cloud.tables.voice_transcripts.length).toBe(0);
  await expect.poll(() => cloud.tables.deleted_recordings.map(row => row.with_note)).toEqual([false]);

  await second.reload();
  await expect.poll(() => recordingCount(second), { timeout: 20_000 }).toBe(0);
  await expect(second.locator('button:has-text("播放")')).toHaveCount(0);
  await second.waitForTimeout(2500);
  expect(cloud.tables.voice_transcripts).toEqual([]);
  expect(Object.keys(await savedNotes(second))).toContain('會議');
});

test('deleted along with its note elsewhere: kept where the note is still there', async ({ browser }) => {
  const { cloud, drive, page } = await setup(browser);
  await prompt(page).locator('button:has-text("只存在這個瀏覽器")').click();
  await expect.poll(() => cloud.tables.voice_transcripts.length).toBe(1);
  // As if an out-of-date device had emptied its trash.
  const userId = cloud.users[0].id;
  const noteId = cloud.tables.voice_transcripts[0].note_id;
  cloud.tables.voice_transcripts = [];
  cloud.tables.deleted_recordings.push({ user_id: userId, note_id: noteId, with_note: true });
  await page.reload();
  await expect.poll(() => cloud.tables.voice_transcripts.length, { timeout: 20_000 }).toBe(1);
  expect(await recordingCount(page)).toBe(1);
  expect(drive.files).toEqual([]);
});

test('a long recording can be moved to any point, in the narrow side bar too', async ({ browser }) => {
  const { page } = await setup(browser);
  await prompt(page).locator('button:has-text("只存在這個瀏覽器")').click();
  // Silence: 4,000 s as a file, or 2 s from the browser's recorder, whose
  // files don't say how long they are.
  const store = (kind: 'long' | 'recorded') => page.evaluate(async which => {
    let blob: Blob;
    if (which === 'long') {
      const rate = 3000;
      const size = rate * 4000;
      const view = new DataView(new ArrayBuffer(44));
      const text = (at: number, value: string) => [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
      text(0, 'RIFF'); view.setUint32(4, 36 + size, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true);
      view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate, true);
      view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, size, true);
      blob = new Blob([view.buffer, new Uint8Array(size).fill(128)], { type: 'audio/wav' });
    } else {
      const audio = new AudioContext();
      const target = audio.createMediaStreamDestination();
      const tone = audio.createOscillator();
      tone.connect(target);
      tone.start();
      const recorder = new MediaRecorder(target.stream);
      const stopped = new Promise<Blob>(resolve => { recorder.ondataavailable = event => resolve(event.data); });
      recorder.start();
      await new Promise(resolve => setTimeout(resolve, 2000));
      recorder.stop();
      blob = await stopped;
    }
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('mind-map-voice-recordings', 1);
      open.onsuccess = () => {
        const tx = open.result.transaction('recordings', 'readwrite');
        tx.objectStore('recordings').put({ noteId: 'note1', createdAt: 1, transcript: '會議逐字稿', segments: [blob], totalBytes: blob.size });
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, kind);
  const play = async () => {
    await page.reload();
    await appReady(page);
    await openRecordings(page);
    await page.getByRole('button', { name: '播放', exact: true }).click();
    await expect(slider).toBeEnabled();
  };
  const slider = page.locator('input[aria-label="播放位置"]');
  const position = () => page.locator('audio').evaluate((audio: HTMLAudioElement) => audio.currentTime);

  await store('long');
  await play();
  const box = (await slider.boundingBox())!;
  expect(box.width).toBeGreaterThan(180);
  await page.mouse.move(box.x + 8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(position).toBeGreaterThan(2900);
  expect(await position()).toBeLessThan(3150);
  const before = await position();
  await page.locator('button[aria-label="倒退 15 秒"]').click();
  await expect.poll(position).toBeLessThan(before - 10);
  await expect(page.locator('[aria-label="播放錄音"]')).toContainText('1:06:40');

  await store('recorded');
  await play();
  expect(Number(await slider.getAttribute('max'))).toBeLessThanOrEqual(3);
  await expect.poll(position).toBeLessThan(3);
  await expect.poll(() => page.locator('audio').evaluate((audio: HTMLAudioElement) => audio.played.length)).toBeGreaterThan(0);
});
