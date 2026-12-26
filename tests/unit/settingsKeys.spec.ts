import { test, expect } from '@playwright/test';
import { seal, unseal } from '../../api/_sealed';
import { POST } from '../../api/settings';

const SITE = 'https://mindmapnote.vercel.app';
const realFetch = globalThis.fetch;
const realError = console.error;
let logged = '';
test.beforeEach(() => {
  process.env.GOOGLE_CLIENT_SECRET = 'secret';
  logged = '';
  console.error = (...parts: unknown[]) => { logged += parts.join(' '); };
});
test.afterEach(() => { globalThis.fetch = realFetch; console.error = realError; delete process.env.GOOGLE_CLIENT_SECRET; });

type Row = Record<string, string>;
// Neon with two people; like the real one, a person only reaches their row.
const world = () => {
  const state = { rows: {} as Record<string, Row>, calls: 0, broken: false };
  globalThis.fetch = (async (address: string, init: RequestInit = {}) => {
    state.calls += 1;
    const url = new URL(address);
    const headers = new Headers(init.headers);
    if (url.pathname.endsWith('/get-session')) {
      const id = headers.get('cookie')?.match(/session_token=(me|you)$/)?.[1];
      return id ? Response.json({ user: { id } }, { headers: { 'set-auth-jwt': id } }) : Response.json(null);
    }
    const id = headers.get('authorization')!.replace('Bearer ', '');
    if (state.broken) return new Response('gemini-plain', { status: 500 });
    const mine = state.rows[id];
    if (init.method === 'GET') return Response.json(mine ? [mine] : []);
    const body = JSON.parse(String(init.body)) as Row;
    if (init.method === 'POST') {
      if (body.user_id !== id) return new Response('', { status: 403 });
      state.rows[id] = { theme: '', ...mine, ...body };
    } else if (mine && url.searchParams.get('updated_at') === `eq.${mine.updated_at}`) Object.assign(mine, body);
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  return state;
};
const ask = async (body: object = {}, who = 'me', headers: Record<string, string> = {}) => {
  const response = await POST(new Request(`${SITE}/api/settings`, {
    method: 'POST', body: JSON.stringify(body), headers: { origin: SITE, cookie: `__Secure-neon-auth.session_token=${who}`, ...headers },
  }));
  return { code: response.status, ...(await response.json()) as { status: string; settings?: Record<string, unknown> | null } };
};
const settings = { geminiApiKey: 'gemini-plain', groqApiKey: 'groq-plain', transcriptionLanguage: 'zh' };

test('keys are stored encrypted, and come back to their owner only', async () => {
  const state = world();
  expect(await ask()).toEqual({ code: 200, status: 'ok', settings: null });
  expect(await ask({ settings, changedAt: 1000 })).toEqual({ code: 200, status: 'ok' });
  expect(JSON.stringify(state.rows)).not.toContain('plain');
  expect(state.rows.me.gemini_api_key).toMatch(/^sealed:/);
  expect((await ask()).settings).toEqual({ ...settings, theme: '', updatedAt: 1000 });
  expect((await ask({}, 'you')).settings).toBeNull();
  // Even copied into someone else's row, it doesn't open.
  state.rows.you = { ...state.rows.me };
  expect((await ask({}, 'you')).settings).toMatchObject({ geminiApiKey: null, groqApiKey: null });
});

test('keys saved as plain text before are encrypted when next read', async () => {
  const state = world();
  state.rows.me = { gemini_api_key: 'gemini-plain', groq_api_key: '', transcription_language: 'auto', theme: 'dark', updated_at: '2026-01-01T00:00:00+00:00' };
  const expected = { geminiApiKey: 'gemini-plain', groqApiKey: '', theme: 'dark', updatedAt: Date.parse('2026-01-01') };
  expect((await ask()).settings).toMatchObject(expected);
  expect(state.rows.me).toMatchObject({ groq_api_key: '', updated_at: '2026-01-01T00:00:00+00:00' });
  expect(state.rows.me.gemini_api_key).toMatch(/^sealed:/);
  expect((await ask()).settings).toMatchObject(expected);
  // An earlier version hands back what it read: no double wrapping.
  await ask({ settings: { ...settings, geminiApiKey: state.rows.me.gemini_api_key }, changedAt: 5 });
  expect((await ask()).settings).toMatchObject({ geminiApiKey: 'gemini-plain' });
});

test('refuses other sites, the signed out and nonsense; off without the secret', async () => {
  const state = world();
  expect((await ask({}, 'me', { origin: 'https://elsewhere.example' })).code).toBe(403);
  expect(state.calls).toBe(0);
  expect((await ask({}, 'nobody')).code).toBe(401);
  expect((await ask({ settings: { ...settings, groqApiKey: 5 }, changedAt: 1 })).code).toBe(400);
  expect((await ask({ settings: { ...settings, groqApiKey: 'x'.repeat(501) }, changedAt: 1 })).code).toBe(400);
  expect((await ask({ settings, changedAt: 'now' })).code).toBe(400);
  expect(state.rows).toEqual({});
  state.broken = true;
  expect((await ask({ settings, changedAt: 1 })).code).toBe(502);
  expect(logged).not.toContain('plain');
  delete process.env.GOOGLE_CLIENT_SECRET;
  expect(await ask({ settings, changedAt: 1 })).toEqual({ code: 200, status: 'off' });
});

test('after the secret is replaced a key comes back as unreadable', async () => {
  world();
  await ask({ settings, changedAt: 1 });
  process.env.GOOGLE_CLIENT_SECRET = 'replaced';
  expect((await ask()).settings).toMatchObject({ geminiApiKey: null, groqApiKey: null, transcriptionLanguage: 'zh' });
});

test('each use has its own encryption key', () => {
  expect(unseal(seal('k', 'secret', 'me', 'api keys'), 'secret', 'me', 'drive link')).toBeNull();
});
