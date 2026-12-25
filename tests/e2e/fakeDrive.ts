import type { BrowserContext } from '@playwright/test';

interface File { id: string; name: string; trashed: boolean; appProperties: Record<string, string>; content: Buffer }

// A stand-in for one person's Google Drive and Google's permission window.
export class FakeDrive {
  files: File[] = [];
  requests = 0;
  // What the next permission window answers.
  answer: 'allow' | 'untick' | 'close' = 'allow';
  // Set to turn away the permission already given.
  expired = false;

  // Whether the site's server keeps the link (api/drive.ts), and has it.
  keepsLinks = false;
  linked = false;

  audio = () => this.files.filter(file => file.appProperties.mmnNote);

  async connect(context: BrowserContext) {
    await context.route('**/api/drive', route => {
      if (!this.keepsLinks) return route.fulfill({ json: { status: 'off' } });
      if (route.request().method() === 'DELETE') this.linked = false;
      else if ((route.request().postDataJSON() as { code?: string }).code === 'code') this.linked = true;
      if (!this.linked) return route.fulfill({ json: { status: 'unlinked' } });
      this.expired = false;
      return route.fulfill({ json: { status: 'linked', accessToken: 'fake', expiresIn: 3600, email: 'drive@example.com' } });
    });
    await context.route('https://accounts.google.com/gsi/client', route => route.fulfill({
      contentType: 'text/javascript',
      body: `window.google = { accounts: { oauth2: { initTokenClient: config => ({ requestAccessToken: async () => {
        const answer = await (await fetch('https://www.googleapis.com/fake-permission')).text();
        if (answer === 'close') return config.error_callback({ type: 'popup_closed' });
        config.callback({ access_token: 'fake', expires_in: 3600, scope: answer === 'untick' ? 'openid' : config.scope });
      } }), initCodeClient: config => ({ requestCode: async () => {
        const answer = await (await fetch('https://www.googleapis.com/fake-permission')).text();
        if (answer === 'close') return config.error_callback({ type: 'popup_closed' });
        config.callback({ code: 'code' });
      } }) } } };`,
    }));
    await context.route('https://www.googleapis.com/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const reply = (status: number, body: unknown, extra: Record<string, string> = {}) => route.fulfill({
        status,
        headers: {
          'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type',
          'access-control-allow-methods': '*', 'access-control-expose-headers': 'location', ...extra,
        },
        contentType: 'application/json',
        body: body instanceof Buffer || typeof body === 'string' ? body : JSON.stringify(body),
      });
      if (request.method() === 'OPTIONS') return reply(200, '');
      if (url.pathname === '/fake-permission') {
        this.requests++;
        if (this.answer === 'allow') this.expired = false;
        return reply(200, this.answer);
      }
      if (this.expired || request.headers().authorization !== 'Bearer fake') return reply(401, {});
      if (url.pathname === '/drive/v3/about') return reply(200, { user: { emailAddress: 'drive@example.com' } });
      const describe = (file: File) => ({ id: file.id, size: String(file.content.length), trashed: file.trashed, appProperties: file.appProperties });
      const id = url.pathname.split('/files/')[1];
      const add = () => {
        const { name, appProperties } = request.postDataJSON() as File;
        const file: File = { id: `file${this.files.length + 1}`, name, appProperties, trashed: false, content: Buffer.alloc(0) };
        this.files.push(file);
        return file;
      };
      if (url.pathname.startsWith('/upload/')) {
        if (request.method() === 'POST') {
          return reply(200, '', { location: `https://www.googleapis.com/upload/drive/v3/files/${add().id}` });
        }
        const file = this.files.find(candidate => candidate.id === id)!;
        // Playwright can't read a Blob body, so only its size is faked.
        file.content = request.postDataBuffer() ?? Buffer.from('audio');
        return reply(200, describe(file));
      }
      if (request.method() === 'POST') return reply(200, describe(add()));
      const file = this.files.find(candidate => candidate.id === id);
      if (request.method() === 'PATCH') {
        Object.assign(file!, request.postDataJSON());
        return reply(200, describe(file!));
      }
      if (file) return reply(200, file.content);
      const [, key, value] = /key='(\w+)' and value='([^']+)'/.exec(url.searchParams.get('q') ?? '')!;
      const wanted = this.files.filter(candidate => candidate.appProperties[key] === value
        && !(url.searchParams.get('q')!.includes('trashed = false') && candidate.trashed));
      return reply(200, { files: wanted.map(describe) });
    });
  }
}
