import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test, expect } from './helpers';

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

test('the sign-in page moves to a new version: at once, or on request once in use', async ({ page }) => {
  const { url, deploy, close } = await site();
  try {
    await page.goto(url);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page).toHaveTitle('MindMapNote');
    deploy();

    const email = page.locator('main input[type=email]');
    await email.fill('half@example.com');
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
    await expect(page.locator('button[aria-label*="新版本"]')).toBeVisible();
    await expect(email).toHaveValue('half@example.com');
    await expect(page).toHaveTitle('MindMapNote');

    await page.reload();
    await expect(page).toHaveTitle('Next version');
  } finally {
    close();
  }
});
