import type { BrowserContext, Route } from '@playwright/test';

// A stand-in for Neon (accounts + Data API), kept in memory, so sign-in and
// sync can be tested without touching the real database. It only knows the
// requests services/cloudSync.ts makes. What the real database enforces is
// tested separately, in database/test.

type Row = Record<string, unknown>;
interface User { id: string; email: string; password: string; name: string; unverified?: boolean }

const KEYS: Record<string, string[]> = {
  workspaces: ['user_id'],
  workspace_history: ['id'],
  workspace_images: ['user_id', 'image_id'],
  voice_transcripts: ['user_id', 'note_id'],
  deleted_recordings: ['user_id', 'note_id'],
  user_settings: ['user_id'],
};

// What the database fills in for columns left out.
const DEFAULTS: Record<string, Row> = {
  user_settings: { gemini_api_key: '', groq_api_key: '', transcription_language: 'auto', theme: '', last_note_id: '' },
};

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

export class FakeCloud {
  users: User[] = [];
  // Codes "emailed" for a forgotten password, by address.
  codes = new Map<string, string>();
  // Neon Auth's "Verify at Sign-up".
  verifyEmails = false;
  tables: Record<string, Row[]> = Object.fromEntries(Object.keys(KEYS).map(name => [name, []]));
  // How many times deleting an account is first answered "not signed in",
  // as Neon sometimes does.
  deleteRefusals = 0;
  private clock = Date.now();
  private nextId = 1;

  // Every save gets a later timestamp, like now() in the database.
  private now = () => new Date(this.clock = Math.max(this.clock + 1, Date.now())).toISOString();

  // Connects one browser context (one "device") to this cloud.
  async connect(context: BrowserContext) {
    let userId: string | null = null;

    // Not set up to keep Google Drive linked; see FakeDrive.keepsLinks.
    await context.route('**/api/drive', route => route.fulfill({ json: { status: 'off' } }));
    // Stands in for api/settings.ts, tested in tests/unit/settingsKeys.spec.ts.
    await context.route('**/api/settings', route => {
      if (!userId) return route.fulfill({ status: 401, json: { status: 'signedOut' } });
      const { settings, changedAt } = route.request().postDataJSON();
      const mine = this.tables.user_settings.find(row => row.user_id === userId);
      const open = (key: unknown) => String(key).replace(/^sealed:(.*)$/, (_all, text) => Buffer.from(text, 'base64').toString());
      if (!settings) {
        return route.fulfill({ json: { status: 'ok', settings: mine ? {
          geminiApiKey: open(mine.gemini_api_key), groqApiKey: open(mine.groq_api_key),
          transcriptionLanguage: mine.transcription_language, theme: mine.theme, updatedAt: Date.parse(String(mine.updated_at)),
        } : null } });
      }
      const sealed = (key: string) => key && `sealed:${Buffer.from(key).toString('base64')}`;
      const saved = {
        gemini_api_key: sealed(settings.geminiApiKey), groq_api_key: sealed(settings.groqApiKey),
        transcription_language: settings.transcriptionLanguage, updated_at: new Date(changedAt).toISOString(),
      };
      if (mine) Object.assign(mine, saved);
      else this.tables.user_settings.push({ ...DEFAULTS.user_settings, user_id: userId, ...saved });
      return route.fulfill({ json: { status: 'ok' } });
    });
    await context.route(/\.neon\.tech\/|\/api\/auth\//, async route => {
      const request = route.request();
      const url = new URL(request.url());
      const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => route.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': request.headers().origin ?? '*',
          'access-control-allow-credentials': 'true',
          'access-control-expose-headers': '*, set-auth-jwt, content-range',
          'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
          'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
          ...headers,
        },
        body: body === undefined ? '' : JSON.stringify(body),
      });
      if (request.method() === 'OPTIONS') return reply(200, undefined);

      const user = this.users.find(candidate => candidate.id === userId);
      if (url.pathname.includes('/auth/')) {
        const action = url.pathname.split('/auth/')[1];
        const body = (request.postDataJSON() ?? {}) as Partial<User>;
        const email = String(body.email ?? '').toLowerCase();
        const signedIn = (account: User) => {
          const expiresAt = new Date(Date.now() + 3600_000);
          const token = `${base64url({ alg: 'none' })}.${base64url({ sub: account.id, role: 'authenticated', exp: Math.floor(expiresAt.getTime() / 1000) })}.x`;
          const created = new Date(0).toISOString();
          return {
            headers: { 'set-auth-jwt': token },
            body: {
              token,
              session: { id: `s-${account.id}`, userId: account.id, token, expiresAt: expiresAt.toISOString(), createdAt: created, updatedAt: created },
              user: { id: account.id, email: account.email, name: account.name, image: null, emailVerified: true, createdAt: created, updatedAt: created },
            },
          };
        };
        switch (action) {
          case 'sign-up/email': {
            if (this.users.some(candidate => candidate.email === email)) {
              return reply(422, { code: 'USER_ALREADY_EXISTS', message: 'User already exists' });
            }
            const account = { id: `user-${this.nextId++}`, email, password: String(body.password), name: String(body.name ?? '') };
            this.users.push(account);
            if (this.verifyEmails) {
              Object.assign(account, { unverified: true });
              this.codes.set(email, String(100_000 + this.nextId++));
              return reply(200, { token: null, user: signedIn(account).body.user });
            }
            userId = account.id;
            return reply(200, signedIn(account).body, signedIn(account).headers);
          }
          case 'sign-in/email': {
            const account = this.users.find(candidate => candidate.email === email && candidate.password === body.password);
            if (!account) return reply(401, { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' });
            if (account.unverified) return reply(403, { code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' });
            userId = account.id;
            return reply(200, signedIn(account).body, signedIn(account).headers);
          }
          case 'email-otp/verify-email': {
            const account = this.users.find(candidate => candidate.email === email);
            if (!account || this.codes.get(email) !== (body as { otp?: string }).otp) return reply(400, { code: 'INVALID_OTP', message: 'Invalid OTP' });
            account.unverified = false;
            userId = account.id;
            return reply(200, { status: true, ...signedIn(account).body }, signedIn(account).headers);
          }
          case 'get-session':
            return user ? reply(200, signedIn(user).body, signedIn(user).headers) : reply(200, null);
          case 'email-otp/send-verification-otp':
            if (this.users.some(candidate => candidate.email === email)) this.codes.set(email, String(100_000 + this.nextId++));
            return reply(200, { success: true });
          case 'email-otp/reset-password': {
            const account = this.users.find(candidate => candidate.email === email);
            if (!account || this.codes.get(email) !== (body as { otp?: string }).otp) return reply(400, { code: 'INVALID_OTP', message: 'Invalid OTP' });
            this.codes.delete(email);
            account.password = String(body.password);
            return reply(200, { success: true });
          }
          case 'sign-out':
            userId = null;
            return reply(200, { success: true });
          default:
            return reply(404, { message: `fake cloud: unknown auth action ${action}` });
        }
      }

      if (!user || !request.headers().authorization) return reply(401, { code: '42501', message: 'not signed in' });
      const table = url.pathname.split('/rest/v1/')[1] ?? '';
      if (table === 'rpc/delete_my_account') {
        if (this.deleteRefusals > 0) {
          this.deleteRefusals -= 1;
          return reply(403, { code: '42501', message: 'not signed in' });
        }
        for (const name of Object.keys(this.tables)) {
          this.tables[name] = this.tables[name].filter(row => row.user_id !== user.id);
        }
        this.users = this.users.filter(candidate => candidate !== user);
        return reply(200, null);
      }
      if (!(table in KEYS)) return reply(404, { message: `fake cloud: unknown path ${url.pathname}` });
      return this.handleTable(route, url, table, user.id, reply);
    });
  }

  private handleTable(route: Route, url: URL, table: string, userId: string,
    reply: (status: number, body: unknown) => Promise<void>) {
    const request = route.request();
    const headers = request.headers();
    const prefer = headers.prefer ?? '';
    const filters: ((row: Row) => boolean)[] = [];
    url.searchParams.forEach((value, column) => {
      if (value.startsWith('eq.')) filters.push(row => String(row[column]) === value.slice(3));
      if (value.startsWith('in.(')) {
        const wanted = value.slice(4, -1).split(',').map(item => item.replace(/^"|"$/g, ''));
        filters.push(row => wanted.includes(String(row[column])));
      }
    });
    const matches = (row: Row) => row.user_id === userId && filters.every(filter => filter(row));
    const send = (rows: Row[], status = 200) => {
      const columns = url.searchParams.get('select')?.split(',');
      const picked = columns ? rows.map(row => Object.fromEntries(columns.map(column => [column, row[column]]))) : rows;
      if (!headers.accept?.includes('vnd.pgrst.object')) return reply(status, picked);
      return picked.length === 1 ? reply(status, picked[0]) : reply(406, { code: 'PGRST116', message: 'not a single row', details: `The result contains ${picked.length} rows` });
    };

    switch (request.method()) {
      case 'GET': {
        const rows = this.tables[table].filter(matches);
        if (url.searchParams.get('order') === 'saved_at.desc') rows.reverse();
        const offset = Number(url.searchParams.get('offset') ?? 0);
        return send(rows.slice(offset, offset + Number(url.searchParams.get('limit') ?? 1000)));
      }
      case 'POST': {
        const body = request.postDataJSON() as Row | Row[];
        const saved: Row[] = [];
        for (const item of Array.isArray(body) ? body : [body]) {
          const row = { ...DEFAULTS[table], updated_at: this.now(), ...item, user_id: userId };
          const existing = this.tables[table].find(other => KEYS[table].every(key => other[key] === (row as Row)[key]));
          if (!existing) {
            this.tables[table].push(row);
            saved.push(row);
          } else if (prefer.includes('merge-duplicates')) {
            saved.push(this.update(table, existing, item));
          } else if (!prefer.includes('ignore-duplicates')) {
            return reply(409, { code: '23505', message: 'duplicate key' });
          }
        }
        return prefer.includes('return=representation') ? send(saved, 201) : reply(201, undefined);
      }
      case 'PATCH': {
        const rows = this.tables[table].filter(matches);
        rows.forEach(row => this.update(table, row, request.postDataJSON() as Row));
        return send(rows);
      }
      case 'DELETE':
        this.tables[table] = this.tables[table].filter(row => !matches(row));
        return reply(204, undefined);
      default:
        return reply(405, { message: 'fake cloud: unknown method' });
    }
  }

  private update(table: string, row: Row, changes: Row): Row {
    if (table === 'workspaces') {
      if (!this.tables.workspace_history.some(old => old.user_id === row.user_id)) {
        this.tables.workspace_history.push({ ...row, id: this.nextId++, saved_at: row.updated_at });
      }
      return Object.assign(row, changes, { updated_at: this.now() });
    }
    return Object.assign(row, changes);
  }
}
