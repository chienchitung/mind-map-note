import type { Browser, Page } from '@playwright/test';
import {
  test, expect, guardContext, openMenu, importNotes, savedNotes, openNote, editMode, markdown,
  signIn, signUp, signInForm, appReady, EMAIL,
} from './helpers';
import { FakeCloud } from './fakeCloud';

const account = (page: Page) => page.locator('[aria-labelledby="account-title"]');
const choosePrompt = (page: Page) => page.locator('[aria-labelledby="cloud-conflict-title"]');

const errors: string[] = [];
test.afterEach(() => { expect(errors.splice(0)).toEqual([]); });

// A browser of its own, at the sign-in page. `before` is put in its storage
// first, as if left there by an earlier version of the app.
const device = async (browser: Browser, cloud: FakeCloud, before: Record<string, string> = {}) => {
  const context = await browser.newContext();
  await guardContext(context, errors);
  await cloud.connect(context);
  const page = await context.newPage();
  if (Object.keys(before).length) {
    await page.route('**/seed', route => route.fulfill({ contentType: 'text/html', body: 'seed' }));
    await page.goto('/seed');
    await page.evaluate(items => Object.entries(items).forEach(([key, value]) => localStorage.setItem(key, value)), before);
  }
  await page.goto('/#signin');
  return page;
};
const signedInDevice = async (browser: Browser, cloud: FakeCloud) => {
  const page = await device(browser, cloud);
  if (cloud.users.length) await signIn(page); else await signUp(page);
  await appReady(page);
  return page;
};
const localNotes = (notes: Record<string, string>) => ({
  'mind-map-file-tree': JSON.stringify({
    root: { id: 'root', name: 'root', type: 'folder', parentId: null, childrenIds: Object.keys(notes) },
    ...Object.fromEntries(Object.keys(notes).map(name => [name, { id: name, name, type: 'file', parentId: 'root', childrenIds: [], createdAt: 1, updatedAt: 1 }])),
  }),
  'mind-map-notes-content': JSON.stringify(notes),
});
const openAccount = async (page: Page) => {
  await openMenu(page);
  await page.locator('[role=menu] button:has-text("帳號與備份")').click();
};
const signOut = async (page: Page) => {
  await openMenu(page);
  await page.locator('[role=menu] button:has-text("登出")').click();
};
// Everything of the account's still in this browser.
const leftBehind = (page: Page) => page.evaluate(async () => ({
  text: JSON.stringify(localStorage),
  databases: (await indexedDB.databases()).map(database => database.name),
}));
const write = async (page: Page, name: string, text: string) => {
  await openNote(page, name);
  if (!await markdown(page).isVisible()) await editMode(page, 'MD');
  await markdown(page).fill(text);
};
// The app checks the cloud when its tab comes back into view.
const lookAt = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
const cloudNotes = (cloud: FakeCloud) => JSON.stringify(cloud.tables.workspaces[0]?.data ?? {});

test('nothing opens without signing in', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await device(browser, cloud, localNotes({ 甲: '# 甲\n\n- 登入前的筆記', 乙: '# 乙' }));
  await expect(signInForm(page)).toBeVisible();
  await expect(page.locator('main')).toContainText('原有的筆記還在');
  await expect(page.locator('header')).toHaveCount(0);
  await expect(page.getByText('登入前的筆記')).toHaveCount(0);

  // Notes from before signing in go with the first account.
  await signUp(page);
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('登入前的筆記');
  expect((await savedNotes(page))['甲']).toContain('登入前的筆記');
});

test('automatic backup, reload, sign out clears this device, sign in brings it back', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await signedInDevice(browser, cloud);
  const otherTab = await page.context().newPage();
  await importNotes(page, { 雲端: '# 雲端\n\n- 第一點' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('第一點');
  await page.evaluate(() => localStorage.setItem('gemini-api-key', '"secret-key"'));
  await write(page, '雲端', '# 雲端\n\n- 第一點\n- 第二點');
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('第二點');

  await page.reload();
  await openAccount(page);
  await expect(account(page)).toContainText(EMAIL);
  await expect(account(page)).toContainText('已備份到雲端');
  await account(page).locator('button:has-text("雲端較早的備份")').click();
  await expect(account(page)).toContainText(/\d+ 篇筆記/);
  await page.keyboard.press('Escape');
  await otherTab.goto('/');
  await openNote(otherTab, '雲端');

  // Signing out right after typing: saved to the cloud first.
  await write(page, '雲端', '# 雲端\n\n- 最後一刻');
  await signOut(page);
  await expect(page.locator('main')).toContainText('這台裝置上的筆記已清除', { timeout: 20_000 });
  expect(cloudNotes(cloud)).toContain('最後一刻');
  await expect(signInForm(otherTab)).toBeVisible();
  await page.reload();
  await expect(page.locator('.home')).toBeVisible();
  const left = await leftBehind(page);
  for (const text of ['最後一刻', '第一點', EMAIL, 'secret-key', 'mind-map-cloud']) expect(left.text).not.toContain(text);
  expect(left.databases).toEqual([]);

  await signIn(page);
  await expect.poll(async () => (await savedNotes(page))['雲端'], { timeout: 20_000 }).toContain('最後一刻');
  await expect(choosePrompt(page)).toHaveCount(0);
});

test('signing out never drops unsaved notes or audio without asking', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await signedInDevice(browser, cloud);
  await importNotes(page, { 雲端: '# 雲端\n\n- 原本' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('原本');
  page.context().removeAllListeners('dialog');
  const asked: string[] = [];
  page.on('dialog', dialog => { asked.push(dialog.message()); void dialog.dismiss(); });

  // The cloud refuses the save: asked, declined, nothing lost.
  await page.route(/rest\/v1\/workspaces/, route => route.abort());
  await write(page, '雲端', '# 雲端\n\n- 還沒存');
  await signOut(page);
  await expect.poll(() => asked.join(), { timeout: 30_000 }).toContain('還沒備份到雲端');
  await expect.poll(async () => (await savedNotes(page))['雲端']).toContain('還沒存');
  await expect(page.locator('header')).toBeVisible();
  await page.unroute(/rest\/v1\/workspaces/);

  // Audio exists only here.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('mind-map-voice-recordings', 1);
    open.onsuccess = () => {
      const tx = open.result.transaction('recordings', 'readwrite');
      tx.objectStore('recordings').put({ noteId: 'note1', createdAt: 1, transcript: '', segments: [new Blob(['audio'])], totalBytes: 5 });
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  asked.length = 0;
  await signOut(page);
  await expect.poll(() => asked.join()).toContain('1 個錄音檔');
  await expect(page.locator('header')).toBeVisible();
  expect((await leftBehind(page)).databases).toContain('mind-map-voice-recordings');
});

test('offline: a signed-in device opens its notes, and cannot sign out halfway', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await signedInDevice(browser, cloud);
  await importNotes(page, { 離線: '# 離線\n\n- 打得開' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('打得開');
  await page.route(/\.neon\.tech\/|\/api\/auth\//, route => route.abort());
  await page.reload();
  await expect(page.locator('header')).toBeVisible();
  await write(page, '離線', '# 離線\n\n- 離線時寫的');
  await expect.poll(async () => (await savedNotes(page))['離線']).toContain('離線時寫的');
  await signOut(page);
  await expect(page.getByText('登出失敗')).toBeVisible({ timeout: 30_000 });
  expect((await savedNotes(page))['離線']).toContain('離線時寫的');

  await page.unroute(/\.neon\.tech\/|\/api\/auth\//);
  await lookAt(page);
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('離線時寫的');
});

test('a fault while checking the session does not sign out', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await signedInDevice(browser, cloud);
  await importNotes(page, { 保持: '# 保持\n\n- 登入' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('登入');
  let asked = 0;
  await page.route(/get-session/, route => { asked += 1; return route.fulfill({ status: 502, contentType: 'application/json', body: '{"code":"UNAVAILABLE"}' }); });
  await page.reload();
  await expect.poll(() => asked, { timeout: 20_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  await expect(page.locator('main')).not.toContainText('登入已過期');
  expect(Object.keys(await savedNotes(page))).toContain('保持');
});

test('an ended session asks to sign in again and keeps what was not saved yet', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await signedInDevice(browser, cloud);
  await importNotes(page, { 過期: '# 過期\n\n- 原本' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('原本');
  await page.route(/\.neon\.tech\//, route => route.abort());
  await write(page, '過期', '# 過期\n\n- 還沒同步');
  await expect.poll(async () => (await savedNotes(page))['過期']).toContain('還沒同步');
  await page.unroute(/\.neon\.tech\//);
  await page.route(/get-session/, route => route.fulfill({
    contentType: 'application/json', body: 'null',
    headers: { 'access-control-allow-origin': 'http://localhost:4173', 'access-control-allow-credentials': 'true' },
  }));
  await page.reload();
  await expect(page.locator('main')).toContainText('登入已過期', { timeout: 20_000 });
  await page.unroute(/get-session/);
  await signIn(page);
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('還沒同步');
});

test("another account never sees this device's notes", async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await device(browser, cloud, {
    ...localNotes({ 甲: '# 甲\n\n- 別人的祕密' }),
    'mind-map-cloud-sync': JSON.stringify({ userId: 'someone-else', cloudUpdatedAt: '2026-01-01T00:00:00Z' }),
  });
  await signUp(page);
  await expect(page.locator('main')).toContainText('另一個帳號的筆記');
  await expect(page.locator('header')).toHaveCount(0);
  await page.locator('button:has-text("改用其他帳號登入")').click();
  await expect(signInForm(page)).toBeVisible();
  expect((await savedNotes(page))['甲']).toContain('別人的祕密');

  await signIn(page);
  await page.locator('button:has-text("清除並繼續")').click();
  await appReady(page);
  expect((await leftBehind(page)).text).not.toContain('別人的祕密');
  await expect.poll(() => cloud.tables.workspaces.length, { timeout: 20_000 }).toBe(1);
  expect(cloudNotes(cloud)).not.toContain('別人的祕密');
});

test('the terms and privacy policy can be read without signing in', async ({ browser }) => {
  const page = await device(browser, new FakeCloud());
  const heading = page.locator('h1:visible');
  await page.locator('a:has-text("隱私權政策")').click();
  await expect(heading).toHaveText('MindMapNote 隱私權政策');
  await page.locator('a:text-is("服務條款")').click();
  await expect(heading).toHaveText('MindMapNote 服務條款');
  // A language picked here carries over to the other page.
  await page.locator('a:text-is("English")').click();
  await expect(heading).toHaveText('MindMapNote Terms of Service');
  await page.locator('a:text-is("Privacy Policy"):visible').first().click();
  await expect(heading).toHaveText('MindMapNote Privacy Policy');
});

test('signing up with a code: also when left and signed in later', async ({ browser }) => {
  const cloud = new FakeCloud();
  cloud.verifyEmails = true;
  const page = await device(browser, cloud);
  await signUp(page);
  await expect(page.locator('main')).toContainText('確認電子郵件');
  await page.locator('button:text-is("返回登入")').click();
  await signIn(page);
  const code = page.locator('input[autocomplete=one-time-code]');
  await code.fill('000000');
  await page.locator('button:has-text("完成註冊")').click();
  await expect(page.locator('main [role=alert]')).toContainText('驗證碼不正確');
  await code.fill(cloud.codes.get(EMAIL)!);
  await page.locator('button:has-text("完成註冊")').click();
  await appReady(page);
});

test('forgotten password: a code by email sets a new one', async ({ browser }) => {
  const cloud = new FakeCloud();
  await signedInDevice(browser, cloud);
  const page = await device(browser, cloud);
  await page.locator('main input[type=email]').fill(EMAIL);
  await page.locator('button:text-is("忘記密碼？")').click();
  await expect(page.locator('main input[type=email]')).toHaveValue(EMAIL);
  await page.locator('button:has-text("寄送驗證碼")').click();
  await expect(page.locator('main')).toContainText('5 分鐘內有效');
  const save = page.locator('button:has-text("重設密碼並登入")');
  await page.locator('input[autocomplete=one-time-code]').fill('000000');
  await page.locator('main input[type=password]').fill('Brand-new-6789');
  await save.click();
  await expect(page.locator('main [role=alert]')).toContainText('驗證碼不正確');
  await page.locator('input[autocomplete=one-time-code]').fill(cloud.codes.get(EMAIL)!);
  await save.click();
  await appReady(page);
  expect(cloud.users[0].password).toBe('Brand-new-6789');
});

test('wrong password shows an error and stays signed out', async ({ browser }) => {
  const cloud = new FakeCloud();
  await signedInDevice(browser, cloud);
  const page = await device(browser, cloud);
  await signIn(page, EMAIL, 'not-the-password');
  await expect(page.locator('main [role=alert]')).toBeVisible();
  await expect(page.locator('header')).toHaveCount(0);
});

test('a new device loads the cloud notes without asking', async ({ browser }) => {
  const cloud = new FakeCloud();
  const first = await signedInDevice(browser, cloud);
  await importNotes(first, { 雲端: '# 雲端\n\n- 來自第一台' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('來自第一台');
  const second = await signedInDevice(browser, cloud);
  await expect.poll(async () => (await savedNotes(second))['雲端'], { timeout: 20_000 }).toContain('來自第一台');
  await expect(choosePrompt(second)).toHaveCount(0);
});

test('a device with its own notes asks before replacing them', async ({ browser }) => {
  const cloud = new FakeCloud();
  const first = await signedInDevice(browser, cloud);
  await importNotes(first, { 雲端: '# 雲端\n\n- 來自第一台' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('來自第一台');
  const second = await device(browser, cloud, localNotes({ 自己的: '# 自己的\n\n- 這台寫的' }));
  await signIn(second);
  await expect(choosePrompt(second)).toContainText('這個帳號在雲端已有備份');
  expect(await savedNotes(second)).toEqual({ 自己的: '# 自己的\n\n- 這台寫的' });
  expect(cloudNotes(cloud)).toContain('來自第一台');
  await second.locator('button:has-text("使用雲端備份")').click();
  await expect.poll(async () => (await savedNotes(second))['雲端'], { timeout: 20_000 }).toContain('來自第一台');
});

test('two devices editing at once end up the same, and nothing is lost', async ({ browser }) => {
  test.setTimeout(90_000);
  const cloud = new FakeCloud();
  const a = await signedInDevice(browser, cloud);
  await importNotes(a, { 合併一: '# 合併一\n\n- 原始', 合併二: '# 合併二\n\n- 原始', 合併三: '# 合併三\n\n- 原始' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('合併三');
  const b = await signedInDevice(browser, cloud);
  await expect.poll(async () => (await savedNotes(b))['合併三'], { timeout: 20_000 }).toContain('原始');

  await Promise.all([write(a, '合併一', '# 合併一\n\n- A 改的'), write(b, '合併二', '# 合併二\n\n- B 改的')]);
  await expect(async () => {
    await Promise.all([lookAt(a), lookAt(b)]);
    for (const page of [a, b]) {
      const notes = await savedNotes(page);
      expect(notes['合併一']).toContain('A 改的');
      expect(notes['合併二']).toContain('B 改的');
    }
  }).toPass({ timeout: 30_000, intervals: [1000] });

  await Promise.all([write(a, '合併三', '# 合併三\n\n- A 的版本'), write(b, '合併三', '# 合併三\n\n- B 的版本')]);
  await expect(async () => {
    await Promise.all([lookAt(a), lookAt(b)]);
    const notes = await savedNotes(a);
    expect(await savedNotes(b)).toEqual(notes);
    expect(Object.keys(notes).filter(name => name.includes('另一台裝置'))).toHaveLength(1);
    const all = Object.values(notes).join('\n');
    expect(all).toContain('A 的版本');
    expect(all).toContain('B 的版本');
  }).toPass({ timeout: 30_000, intervals: [1000] });
  await expect(choosePrompt(a)).toHaveCount(0);
  await expect(choosePrompt(b)).toHaveCount(0);
});

test('deleting the account clears the cloud and this device', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await signedInDevice(browser, cloud);
  await importNotes(page, { 刪除: '# 刪除\n\n- 這台裝置的內容' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('這台裝置的內容');
  await openAccount(page);
  await account(page).locator('button:has-text("刪除帳號")').click();
  const confirm = page.locator('button:has-text("永久刪除")').last();
  const typed = page.locator('form input[type=text]').last();
  await expect(confirm).toBeDisabled();
  await typed.fill('wrong@example.com');
  await expect(confirm).toBeDisabled();
  await typed.fill(EMAIL.toUpperCase());
  // Refused every time: says so, and nothing is lost.
  cloud.deleteRefusals = 3;
  await confirm.click();
  await expect(page.getByText('刪除帳號失敗').first()).toBeVisible();
  expect(cloud.users).toHaveLength(1);
  // Refused at first: tried again without the person noticing.
  cloud.deleteRefusals = 2;
  await confirm.click();
  await expect(page.getByText('帳號已刪除').first()).toBeVisible();
  expect(cloud.deleteRefusals).toBe(0);
  expect(cloud.users).toEqual([]);
  expect(Object.values(cloud.tables).flat()).toEqual([]);
  await expect(signInForm(page)).toBeVisible();
  const left = await leftBehind(page);
  expect(left.text).not.toContain('這台裝置的內容');
  expect(left.databases).toEqual([]);
});

test('a new browser waits for the account\'s notes, never showing the welcome note first', async ({ browser }) => {
  const cloud = new FakeCloud();
  const first = await signedInDevice(browser, cloud);
  await importNotes(first, { 計畫: '# 計畫\n\n- 只在雲端' });
  await expect.poll(() => JSON.stringify(cloud.tables.workspaces), { timeout: 20_000 }).toContain('只在雲端');

  const page = await device(browser, cloud);
  let fails = true;
  await page.route(/rest\/v1\/workspaces/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    if (fails) return route.abort();
    await new Promise(resolve => setTimeout(resolve, 700));
    return route.fallback();
  });
  // What each frame shows in the editor.
  await page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const look = () => {
      const editor = document.querySelector('.rich-editor-content');
      if (editor?.checkVisibility({ visibilityProperty: true })) seen.add(editor.textContent ?? '');
      requestAnimationFrame(look);
    };
    look();
  });
  await signIn(page);
  await expect(page.locator('[role=alert]')).toContainText('無法載入你的筆記');
  fails = false;
  await page.locator('button:text-is("再試一次")').click();
  await expect(page.locator('[role=status]:has-text("正在載入你的筆記")')).toBeVisible();
  await expect(page.locator('.rich-editor-content')).toContainText('只在雲端');
  const seen = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
  expect(seen.filter(text => !text.includes('只在雲端'))).toEqual([]);
});

test('the light or dark choice follows the account, without touching the API keys', async ({ browser }) => {
  const cloud = new FakeCloud();
  const dark = (page: Page) => expect(page.locator('body')).toHaveClass(/dark/);
  const light = (page: Page) => expect(page.locator('body')).not.toHaveClass(/dark/);
  const choose = async (page: Page, name: string) => {
    await openMenu(page);
    await page.locator('[role=menu] button:has-text("設定")').first().click();
    await page.locator('[role=group][aria-label="外觀"]').getByText(name, { exact: true }).click();
    await page.keyboard.press('Escape');
  };
  const saved = () => cloud.tables.user_settings[0];

  const first = await signedInDevice(browser, cloud);
  await light(first);
  await choose(first, '深色');
  await dark(first);
  await expect.poll(() => saved()?.theme).toBe('dark');

  const second = await signedInDevice(browser, cloud);
  await dark(second);
  // The first device got a new key that this one hasn't seen.
  Object.assign(saved(), { gemini_api_key: 'new-key', updated_at: new Date(Date.now() + 1000).toISOString() });
  await choose(second, '淺色');
  await expect.poll(() => saved().theme).toBe('light');
  expect(saved().gemini_api_key).toBe('new-key');

  // Picked up on coming back to the first device, and kept after a reload.
  await first.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await light(first);
  await first.reload();
  await appReady(first);
  await light(first);
});

test('signing in opens the last opened note, on any device', async ({ browser }) => {
  const cloud = new FakeCloud();
  const saved = () => cloud.tables.user_settings[0]?.last_note_id;
  const shows = (page: Page, text: string) => expect(page.locator('.rich-editor-content')).toContainText(text);
  const first = await signedInDevice(browser, cloud);
  await importNotes(first, { 甲: '內容甲', 乙: '內容乙', 丙: '內容丙' });
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('內容丙');
  await openNote(first, '乙');
  await expect.poll(saved).toBe('note2');

  // A new device opens it, and so does the same one after signing out,
  // even right after opening another note.
  const second = await signedInDevice(browser, cloud);
  await shows(second, '內容乙');
  await openNote(second, '丙');
  await signOut(second);
  await expect(signInForm(second)).toBeVisible();
  expect(saved()).toBe('note3');
  await signIn(second);
  await shows(second, '內容丙');

  // A device that stayed signed in keeps its own note, and restarting it
  // doesn't make that the last opened one.
  await first.reload();
  await shows(first, '內容乙');
  await first.waitForTimeout(1500);
  expect(saved()).toBe('note3');

  // One that no longer exists: the first note.
  cloud.tables.user_settings[0].last_note_id = 'gone';
  await shows(await signedInDevice(browser, cloud), '內容甲');
});

test('a theme chosen before it was synced is saved to the account', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await device(browser, cloud, { theme: '"dark"' });
  await signUp(page);
  await appReady(page);
  await expect.poll(() => cloud.tables.user_settings[0]?.theme).toBe('dark');
  await expect(page.locator('body')).toHaveClass(/dark/);
});

test('an API key follows the account, and is never in the database as typed', async ({ browser }) => {
  const cloud = new FakeCloud();
  const sent: string[] = [];
  const first = await signedInDevice(browser, cloud);
  first.on('request', request => { if (request.url().includes('neon.tech')) sent.push(request.postData() ?? ''); });
  await openMenu(first);
  await first.locator('[role=menu] button:has-text("設定")').first().click();
  await first.locator('input[type=password]').first().fill('my-typed-key');
  await first.locator('[role=dialog] button:has-text("儲存")').click();
  await expect.poll(() => String(cloud.tables.user_settings[0]?.gemini_api_key)).toMatch(/^sealed:/);
  expect(sent.join()).not.toContain('my-typed-key');

  const second = await signedInDevice(browser, cloud);
  await expect.poll(() => second.evaluate(() => localStorage.getItem('gemini-api-key'))).toBe('"my-typed-key"');

  // Once saved, only its last four characters are shown.
  await openMenu(second);
  await second.locator('[role=menu] button:has-text("設定")').first().click();
  const field = second.locator('#gemini-api-key');
  await expect(field).toHaveValue('••••••••••••-key');
  const stored = () => second.evaluate(() => localStorage.getItem('gemini-api-key'));
  const dialog = second.locator('[role=dialog]');
  // Replacing it with nothing keeps it; with something changes it.
  await dialog.getByRole('button', { name: '更換', exact: true }).click();
  await expect(field).toHaveValue('');
  await dialog.locator('button:has-text("儲存")').click();
  expect(await stored()).toBe('"my-typed-key"');
  await openMenu(second);
  await second.locator('[role=menu] button:has-text("設定")').first().click();
  await dialog.getByRole('button', { name: '更換', exact: true }).click();
  await field.fill('another-key-9876');
  await dialog.locator('button:has-text("儲存")').click();
  await expect.poll(stored).toBe('"another-key-9876"');
  await openMenu(second);
  await second.locator('[role=menu] button:has-text("設定")').first().click();
  await expect(field).toHaveValue('••••••••••••9876');
  await dialog.getByRole('button', { name: '清除金鑰' }).first().click();
  await expect.poll(stored).toBe('""');
});

test('signing in: only the button pressed shows it is working', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await device(browser, cloud);
  const google = page.locator('button:has-text("Google")');
  const submit = signInForm(page).locator('button[type=submit]');
  // Answers only when let go, and then with a refusal.
  const hold = async (path: string) => {
    let release = () => {};
    const released = new Promise<void>(resolve => { release = resolve; });
    await page.route(`**/${path}`, async route => {
      await released;
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"no"}' });
    });
    return () => release();
  };

  const releaseGoogle = await hold('sign-in/social');
  await google.click();
  await expect(google).toHaveText('正在前往 Google…');
  await expect(google.locator('.animate-spin')).toBeVisible();
  await expect(submit.locator('.animate-spin')).toHaveCount(0);
  await expect(submit).toBeDisabled();
  releaseGoogle();
  await expect(google).toHaveText('使用 Google 帳號繼續');
  await expect(page.locator('[role=alert]')).toBeVisible();

  const releaseEmail = await hold('sign-in/email');
  await page.locator('input[type=email]').fill(EMAIL);
  await page.locator('input[type=password]').fill('password-1');
  await submit.click();
  await expect(submit.locator('.animate-spin')).toBeVisible();
  await expect(google.locator('.animate-spin')).toHaveCount(0);
  await expect(google).toBeDisabled();
  releaseEmail();
  await expect(submit).toBeEnabled();
  errors.length = 0; // The refusals above, as logged by the browser.
});
