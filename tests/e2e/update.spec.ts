import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test, expect, signUp, appReady } from './helpers';
import type { Page } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

// Serves the build like the real site, and can "deploy" a next version whose
// page has another title.
const site = async () => {
  let deployed = false;
  const server = createServer(async (request, response) => {
    const name = new URL(request.url!, 'http://localhost').pathname.replace(/\/$/, '/index.html');
    try {
      let body: Buffer | string = await readFile(path.join('dist', path.normalize(name)));
      if (deployed && name === '/index.html') body = String(body).replace(/<title>.*?<\/title>/, '<title>Next version</title>');
      if (deployed && name === '/sw.js') body = String(body).replace(/(url:"index\.html",revision:")[^"]*/, '$1next');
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
    await open(page, url);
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

test('the app: moves to a new version after a while away, once it is the only tab', async ({ page, context }) => {
  const { url, deploy, close } = await site();
  try {
    await open(page, url);
    await signUp(page);
    await appReady(page);
    const other = await context.newPage();
    await other.goto(url);
    await appReady(other);
    deploy();
    await download(page);

    const comeBack = () => page.evaluate(() => {
      const show = (state: string) => {
        Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      };
      const now = Date.now;
      show('hidden');
      Date.now = () => now() + 11 * 60_000;
      show('visible');
    });
    await comeBack();
    await page.waitForTimeout(2500);
    await expect(page.locator('.rich-editor-content')).toBeVisible();
    expect(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())!.waiting))).toBe(true);

    await other.close();
    await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())!.waiting)).catch(() => true), { timeout: 15_000 }).toBe(false);
    await appReady(page);
  } finally {
    close();
  }
});
