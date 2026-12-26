import { test, expect } from '@playwright/test';
import { seal, unseal } from '../../api/_sealed';
import { DELETE, POST } from '../../api/drive';

const SITE = 'https://mindmapnote.vercel.app';
const SCOPE = 'openid https://www.googleapis.com/auth/drive.file';
const realFetch = globalThis.fetch;
const realError = console.error;
test.beforeEach(() => { process.env.GOOGLE_CLIENT_SECRET = 'secret'; console.error = () => {}; });
test.afterEach(() => { globalThis.fetch = realFetch; console.error = realError; delete process.env.GOOGLE_CLIENT_SECRET; });

// Neon and Google, with one signed-in person and their row.
const world = (google: (form: URLSearchParams) => object) => {
  const state = { row: null as null | { refresh_token: string; email: string }, revoked: [] as string[], calls: 0 };
  globalThis.fetch = (async (address: string, init: RequestInit = {}) => {
    state.calls += 1;
    const url = new URL(address);
    const headers = new Headers(init.headers);
    if (url.pathname.endsWith('/get-session')) {
      if (headers.get('cookie') !== '__Secure-neon-auth.session_token=me') return Response.json(null);
      return Response.json({ user: { id: 'me' } }, { headers: { 'set-auth-jwt': 'jwt' } });
    }
    if (url.pathname.endsWith('/drive_links')) {
      if (headers.get('authorization') !== 'Bearer jwt') return new Response('', { status: 401 });
      if (init.method === 'POST') state.row = JSON.parse(String(init.body));
      if (init.method === 'DELETE') state.row = null;
      return init.method === 'GET' ? Response.json(state.row ? [state.row] : []) : new Response(null, { status: 204 });
    }
    if (url.pathname === '/token') return Response.json(google(init.body as URLSearchParams));
    if (url.pathname === '/revoke') { state.revoked.push((init.body as URLSearchParams).get('token')!); return Response.json({}); }
    return Response.json({ user: { emailAddress: 'd@example.com' } });
  }) as unknown as typeof fetch;
  return state;
};
const request = (method: string, body: object = {}, headers: Record<string, string> = {}) => new Request(`${SITE}/api/drive`, {
  method, body: JSON.stringify(body), headers: { origin: SITE, cookie: 'x=1; __Secure-neon-auth.session_token=me', ...headers },
});

test('links once, then renews, then unlinks', async () => {
  const state = world(form => (form.get('grant_type') === 'refresh_token'
    ? (form.get('refresh_token') === 'long' ? { access_token: 'second', expires_in: 3599 } : { error: 'invalid_grant' })
    : { access_token: 'first', refresh_token: 'long', expires_in: 3599, scope: SCOPE }));
  expect(await (await POST(request('POST'))).json()).toEqual({ status: 'unlinked' });
  const linked = await (await POST(request('POST', { code: 'c' }))).text();
  expect(JSON.parse(linked)).toEqual({ status: 'linked', accessToken: 'first', expiresIn: 3599, email: 'd@example.com' });
  expect(linked + JSON.stringify(state.row)).not.toContain('long');
  expect(await (await POST(request('POST'))).json()).toMatchObject({ status: 'linked', accessToken: 'second', email: 'd@example.com' });
  expect(await (await DELETE(request('DELETE'))).json()).toEqual({ status: 'unlinked' });
  expect(state.row).toBeNull();
  expect(state.revoked).toEqual(['long']);
});

test('needs the Drive box ticked, and a permission still in force', async () => {
  const state = world(form => (form.has('code') ? { access_token: 'a', refresh_token: 'r', scope: 'openid' } : { error: 'invalid_grant' }));
  expect(await (await POST(request('POST', { code: 'c' }))).json()).toEqual({ status: 'denied' });
  expect(state.row).toBeNull();
  state.row = { refresh_token: seal('withdrawn', 'secret', 'me', 'drive link'), email: '' };
  expect(await (await POST(request('POST'))).json()).toEqual({ status: 'unlinked' });
});

test('turns away other sites and the signed out, and is off without the secret', async () => {
  const state = world(() => ({ error: 'invalid_client' }));
  expect((await POST(request('POST', {}, { origin: 'https://elsewhere.example' }))).status).toBe(403);
  expect((await DELETE(request('DELETE', {}, { origin: 'null' }))).status).toBe(403);
  expect(state.calls).toBe(0);
  expect((await POST(request('POST', {}, { cookie: '' }))).status).toBe(401);
  expect((await POST(request('POST', { code: 'c' }))).status).toBe(502);
  delete process.env.GOOGLE_CLIENT_SECRET;
  expect(await (await POST(request('POST'))).json()).toEqual({ status: 'off' });
});

test('a stored permission opens only for its owner, unchanged, with the same secret', () => {
  const sealed = seal('long', 'secret', 'me', 'drive link');
  expect(unseal(sealed, 'secret', 'me', 'drive link')).toBe('long');
  expect(unseal(sealed, 'secret', 'you', 'drive link')).toBeNull();
  expect(unseal(sealed, 'other', 'me', 'drive link')).toBeNull();
  expect(unseal(`${sealed.slice(0, -2)}AA`, 'secret', 'me', 'drive link')).toBeNull();
  expect(unseal('', 'secret', 'me', 'drive link')).toBeNull();
});
