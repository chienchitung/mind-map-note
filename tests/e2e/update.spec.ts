import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test, expect, signUp, appReady } from './helpers';
import type { Page } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

// Serves the build like the real site, and can "deploy" a next version whose
// page has another title and script.
// `before` serves the version as it was before sw-rescue.js, which answers with
// its saved copy of the page first.
// `stuck` keeps the old version's service worker busy for good.
const site = async ({ before = false, stuck = false } = {}) => {
  let deployed = false;
  const server = createServer(async (request, response) => {
    const name = new URL(request.url!, 'http://localhost').pathname.replace(/\/$/, '/index.html');
    try {
      const main = String(await readFile('dist/index.html')).match(/<script type="module"[^>]* src="(\/assets\/[^"]+)"/)![1];
      if (deployed && name === '/assets/next.js') {
        response.writeHead(200, { 'content-type': TYPES['.js'] }).end(`import ${JSON.stringify(main)};`);
        return;
      }
      let body: Buffer | string = await readFile(path.join('dist', path.normalize(name)));
      if (deployed && name === '/index.html') body = String(body).replace(/<title>.*?<\/title>/, '<title>Next version</title>').replace(main, '/assets/next.js');
      if (before && !deployed && name === '/sw.js') body = String(body).replace(/importScripts\("sw-rescue\.js"\),?/, '').replace('directoryIndex:"unused"', 'directoryIndex:"index.html"');
      if (stuck && !deployed && name === '/sw.js') body = `self.addEventListener('message', event => { if (event.data === 'hang') event.waitUntil(new Promise(() => {})); });${String(body)}`;
      if (deployed && name === '/sw.js') body = String(body).replace(/\{url:"index\.html",revision:"[^"]*/, '{url:"assets/next.js",revision:null},{url:"index.html",revision:"next');
      response.writeHead(200, { 'content-type': TYPES[path.extname(name)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>(resolve => { server.listen(0, 'localhost', resolve); });
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}/`,
    deploy: () => { deployed = true; },
    close: () => { server.closeAllConnections(); server.close(); },
  };
};

const OLD = 'MindMapNote';
const NEW = 'Next version';
const open = async (page: Page, url: string) => {
  await page.goto(url);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect(page).toHaveTitle(OLD);
};
// Resolves once the new version is downloaded and waiting.
const download = (page: Page) => page.evaluate(async () => {
  const registration = (await navigator.serviceWorker.getRegistration())!;
  await registration.update();
  while (!registration.waiting) await new Promise(resolve => setTimeout(resolve, 50));
});
const title = (page: Page) => page.evaluate(() => document.querySelector('title')!.textContent);

test('the sign-in page: moves to a new version when opened, not while in use', async ({ page }) => {
  const { url, deploy, close } = await site();
  try {
    await open(page, `${url}#signin`);
    const email = page.locator('main input[type=email]');
    await email.fill('half@example.com');
    deploy();
    await download(page);
    await page.waitForTimeout(2500);
    await expect(email).toHaveValue('half@example.com');
    expect(await title(page)).toBe(OLD);

    await page.reload();
    await expect(page).toHaveTitle(NEW);
  } finally {
    close();
  }
});

test('moves on even when the old version will not let go', async ({ page }) => {
  const { url, deploy, close } = await site({ stuck: true });
  try {
    await open(page, `${url}#signin`);
    deploy();
    await page.locator('main input[type=email]').fill('half@example.com');
    await download(page);
    await page.evaluate(() => navigator.serviceWorker.controller!.postMessage('hang'));
    await page.reload();
    await expect(page).toHaveTitle(NEW, { timeout: 15_000 });
    // And stays there, without loading again and again.
    await page.evaluate(() => { Object.assign(window, { same: true }); });
    await page.waitForTimeout(6000);
    expect(await title(page)).toBe(NEW);
    expect(await page.evaluate(() => 'same' in window)).toBe(true);
  } finally {
    close();
  }
});

test('opening the app shows the new version at once, and the saved one without a connection', async ({ page, context }) => {
  const { url, deploy, close } = await site();
  try {
    await open(page, `${url}#signin`);
    // Another tab in use can't hold it back.
    const other = await context.newPage();
    await other.goto(`${url}#signin`);
    await other.locator('main input[type=email]').fill('half@example.com');
    deploy();
    await page.goto('about:blank');
    await page.goto(`${url}#signin`);
    expect(await title(page)).toBe(NEW);
    await expect(other.locator('main input[type=email]')).toHaveValue('half@example.com');
    // It isn't loaded a second time once the rest is downloaded.
    await page.evaluate(() => { Object.assign(window, { same: true }); });
    await other.close();
    await page.waitForTimeout(5000);
    expect(await page.evaluate(() => 'same' in window)).toBe(true);
  } finally {
    close();
  }
  await page.reload();
  await expect(page.locator('main input[type=email]')).toBeVisible();
});

const isWaiting = (page: Page) => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())!.waiting));
const setVisible = (page: Page, state: 'visible' | 'hidden') => page.evaluate(value => {
  Object.defineProperty(document, 'visibilityState', { value, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);
// Leaves the page and comes back `seconds` later.
const goAway = async (page: Page, seconds: number) => {
  await setVisible(page, 'hidden');
  await page.evaluate(ms => { const now = Date.now; Date.now = () => now() + ms; }, seconds * 1000);
  await setVisible(page, 'visible');
};

test('the app: in use it stays; after a few minutes away it moves to the new version', async ({ page }) => {
  const { url, deploy, close } = await site();
  try {
    await open(page, url);
    await signUp(page);
    await appReady(page);
    await page.waitForTimeout(5500);
    await page.locator('.rich-editor-content').click();
    deploy();
    await download(page);
    // Off to copy something from another app.
    await goAway(page, 30);
    await page.waitForTimeout(2500);
    expect(await isWaiting(page)).toBe(true);
    await expect(page.locator('script[src="/assets/next.js"]')).toHaveCount(0);

    await goAway(page, 180);
    await expect(page.locator('script[src=\"/assets/next.js\"]')).toBeAttached( { timeout: 15_000 });
    await appReady(page);
  } finally {
    close();
  }
});

test('the app: tabs move to a new version one by one', async ({ page, context }) => {
  const { url, deploy, close } = await site();
  try {
    await open(page, url);
    await signUp(page);
    await appReady(page);
    const other = await context.newPage();
    await other.goto(url);
    await appReady(other);
    // In use, or a tab only just opened would move along by itself.
    await other.keyboard.press('Shift');
    deploy();
    await download(page);
    await other.evaluate(() => { Object.assign(window, { old: true }); });
    await goAway(page, 180);
    await expect(page.locator('script[src=\"/assets/next.js\"]')).toBeAttached( { timeout: 15_000 });
    await appReady(page);
    // The files the other tab may still need stay until it moves along too.
    await page.waitForTimeout(2500);
    expect(await isWaiting(page)).toBe(true);
    expect(await other.evaluate(() => 'old' in window)).toBe(true);

    await goAway(other, 180);
    await expect(other.locator('script[src=\"/assets/next.js\"]')).toBeAttached( { timeout: 15_000 });
    await appReady(other);
  } finally {
    close();
  }
});

test('a device stuck on a version from before moves on, whatever other tabs are open', async ({ page, context }) => {
  const { url, deploy, close } = await site({ before: true });
  try {
    await open(page, `${url}#signin`);
    expect(await page.evaluate(() => caches.has('mind-map-opens-newest'))).toBe(false);
    const other = await context.newPage();
    await other.goto(`${url}#signin`);
    await expect(other).toHaveTitle(OLD);
    // In use, so neither tab would let the new version in by itself.
    for (const tab of [page, other]) await tab.locator('main input[type=email]').fill('half@example.com');
    deploy();
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
    await expect.poll(() => page.evaluate(() => caches.has('mind-map-opens-newest'))).toBe(true);
    await expect.poll(() => page.evaluate(async () => {
      const { installing, waiting } = (await navigator.serviceWorker.getRegistration())!;
      return Boolean(installing || waiting);
    })).toBe(false);
    // Nothing typed is lost; the next reload has the new version.
    await expect(page.locator('main input[type=email]')).toHaveValue('half@example.com');
    await page.reload();
    await expect(page).toHaveTitle(NEW);
  } finally {
    close();
  }
});
