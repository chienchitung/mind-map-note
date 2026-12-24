import type { Browser, Page } from '@playwright/test';
import { test, expect, guardContext, openApp, importNotes, savedNotes, openNote, editMode, markdown } from './helpers';
import { FakeCloud } from './fakeCloud';

const EMAIL = 'someone@example.com';
const PASSWORD = 'Cloud-test-12345';
const account = (page: Page) => page.locator('[aria-labelledby="account-title"]');
const signInButton = (page: Page) => page.locator('header button:has-text("登入")');
const avatar = (page: Page) => page.locator('header button[aria-label="帳號與雲端同步"]');
const choosePrompt = (page: Page) => page.locator('[aria-labelledby="cloud-conflict-title"]');

const errors: string[] = [];
test.afterEach(() => { expect(errors.splice(0)).toEqual([]); });

const device = async (browser: Browser, cloud: FakeCloud) => {
  const context = await browser.newContext();
  await guardContext(context, errors);
  await cloud.connect(context);
  const page = await context.newPage();
  await openApp(page);
  return page;
};
const submit = async (page: Page, password = PASSWORD) => {
  await account(page).locator('input[type=email]').fill(EMAIL);
  await account(page).locator('input[type=password]').fill(password);
  await account(page).locator('form button[type=submit]').click();
};
const signIn = async (page: Page, password?: string) => { await signInButton(page).click(); await submit(page, password); };
const signUp = async (page: Page) => {
  await signInButton(page).click();
  await account(page).locator('button:has-text("註冊")').last().click();
  await submit(page);
  await expect(account(page)).toContainText('已備份到雲端', { timeout: 20_000 });
};
const openAccount = async (page: Page) => {
  await avatar(page).click();
  await page.locator('[role=menu] button:has-text("帳號與備份")').click();
};
const write = async (page: Page, name: string, text: string) => {
  await openNote(page, name);
  if (!await markdown(page).isVisible()) await editMode(page, 'MD');
  await markdown(page).fill(text);
};
// The app checks the cloud when its tab comes back into view.
const lookAt = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
const cloudNotes = (cloud: FakeCloud) => JSON.stringify(cloud.tables.workspaces[0]?.data ?? {});

test('sign up, automatic backup, reload, earlier backups, sign out', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await device(browser, cloud);
  await importNotes(page, { 雲端: '# 雲端\n\n- 第一點' });
  await signUp(page);
  await expect(account(page)).toContainText(EMAIL);
  expect(cloudNotes(cloud)).toContain('第一點');
  await page.keyboard.press('Escape');

  await write(page, '雲端', '# 雲端\n\n- 第一點\n- 第二點');
  await expect.poll(() => cloudNotes(cloud), { timeout: 20_000 }).toContain('第二點');

  await page.reload();
  await openAccount(page);
  await expect(account(page)).toContainText(EMAIL);
  await expect(account(page)).toContainText('已備份到雲端');
  await account(page).locator('button:has-text("雲端較早的備份")').click();
  await expect(account(page)).toContainText(/\d+ 篇筆記/);

  await account(page).locator('button:has-text("登出")').click();
  await expect(account(page)).toContainText('使用 Google 帳號繼續');
  await page.reload();
  await expect(signInButton(page)).toBeVisible();
  expect((await savedNotes(page))['雲端']).toContain('第二點');
});

test('wrong password shows an error and stays signed out', async ({ browser }) => {
  const cloud = new FakeCloud();
  await signUp(await device(browser, cloud));
  const page = await device(browser, cloud);
  await signIn(page, 'not-the-password');
  await expect(account(page).locator('[role=alert], .text-red-500, .text-danger').first()).toBeVisible();
  await expect(avatar(page)).toHaveCount(0);
});

test('a new device loads the cloud notes without asking', async ({ browser }) => {
  const cloud = new FakeCloud();
  const first = await device(browser, cloud);
  await importNotes(first, { 雲端: '# 雲端\n\n- 來自第一台' });
  await signUp(first);
  const second = await device(browser, cloud);
  await signIn(second);
  await expect.poll(async () => (await savedNotes(second))['雲端'], { timeout: 20_000 }).toContain('來自第一台');
  await expect(choosePrompt(second)).toHaveCount(0);
});

test('a device with its own notes asks before replacing them', async ({ browser }) => {
  const cloud = new FakeCloud();
  const first = await device(browser, cloud);
  await importNotes(first, { 雲端: '# 雲端\n\n- 來自第一台' });
  await signUp(first);
  const second = await device(browser, cloud);
  await importNotes(second, { 自己的: '# 自己的\n\n- 這台寫的' });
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
  const a = await device(browser, cloud);
  await importNotes(a, { 合併一: '# 合併一\n\n- 原始', 合併二: '# 合併二\n\n- 原始', 合併三: '# 合併三\n\n- 原始' });
  await signUp(a);
  await a.keyboard.press('Escape');
  const b = await device(browser, cloud);
  await signIn(b);
  await expect.poll(async () => (await savedNotes(b))['合併三'], { timeout: 20_000 }).toContain('原始');
  await b.keyboard.press('Escape');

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

test('deleting the account clears the cloud but not this device', async ({ browser }) => {
  const cloud = new FakeCloud();
  const page = await device(browser, cloud);
  await importNotes(page, { 保留: '# 保留\n\n- 這台裝置的內容' });
  await signUp(page);
  await account(page).locator('button:has-text("刪除帳號")').click();
  const confirm = page.locator('button:has-text("永久刪除")').last();
  const typed = page.locator('form input[type=text]').last();
  await expect(confirm).toBeDisabled();
  await typed.fill('wrong@example.com');
  await expect(confirm).toBeDisabled();
  await typed.fill(EMAIL.toUpperCase());
  await confirm.click();
  await expect(page.getByText('帳號已刪除').first()).toBeVisible();
  expect(cloud.users).toEqual([]);
  expect(Object.values(cloud.tables).flat()).toEqual([]);
  await page.reload();
  await expect(signInButton(page)).toBeVisible();
  expect((await savedNotes(page))['保留']).toContain('這台裝置的內容');
});
