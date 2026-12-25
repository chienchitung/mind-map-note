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
const openRecordings = (page: Page) => page.locator('button:text-is("錄音")').click();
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
  await second.locator('button:has-text("播放")').click();
  await expect(second.locator('audio')).toBeVisible();
  expect(await second.evaluate(async () => (await fetch(document.querySelector('audio')!.src)).text())).toBe(drive.audio()[0].content.toString());

  // Deleting it there moves it to Drive's trash, and it isn't uploaded again.
  await second.locator('button:text-is("刪除")').click();
  await expect.poll(() => drive.audio().map(file => file.trashed)).toEqual([true]);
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
  await page.locator('button:has-text("播放")').click();
  await expect(page.locator('audio')).toBeVisible();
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

// Another device with the same recording, audio included.
const secondDevice = async (browser: Browser, cloud: FakeCloud, drive: FakeDrive) => {
  const page = await device(browser, cloud, drive);
  await expect.poll(async () => Object.keys(await savedNotes(page)), { timeout: 20_000 }).toContain('會議');
  await addRecording(page);
  await prompt(page).locator('button:has-text("只存在這個瀏覽器")').click();
  await openRecordings(page);
  await expect(page.locator('button:has-text("播放")')).toBeVisible();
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
