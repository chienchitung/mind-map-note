import { test, expect } from '@playwright/test';
import { GET, POST } from '../../api/auth';

const SITE = 'https://mindmapnote.vercel.app';
const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; });

const answerWith = (answer: () => Response) => {
  const calls: { url: string; init: RequestInit & { headers: Headers } }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit & { headers: Headers }) => {
    calls.push({ url, init });
    return answer();
  }) as unknown as typeof fetch;
  return calls;
};

test('the session cookie becomes this site\'s own', async () => {
  answerWith(() => {
    const headers = new Headers({ 'content-type': 'application/json' });
    headers.append('set-cookie', '__Secure-neon-auth.session_token=a%2Bb.c; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=None; Partitioned');
    headers.append('set-cookie', '__Secure-neon-auth.session_challenge=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=None; Partitioned');
    return new Response('{}', { headers });
  });
  const answer = await GET(new Request(`${SITE}/api/auth/get-session?path=get-session`));
  expect(answer.headers.getSetCookie()).toEqual([
    '__Secure-neon-auth.session_token=a%2Bb.c; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Lax',
    '__Secure-neon-auth.session_challenge=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax',
  ]);
  expect(answer.headers.get('cache-control')).toBe('no-store');
});

test('passes on the request with only the sign-in cookies', async () => {
  const calls = answerWith(() => new Response('null'));
  await GET(new Request(`${SITE}/api/auth/get-session?neon_auth_session_verifier=v1&path=get-session`, {
    headers: { cookie: 'other=1; __Secure-neon-auth.session_token=abc', 'x-forwarded-host': 'mindmapnote.vercel.app' },
  }));
  expect(calls[0].url).toMatch(/\.neon\.tech\/neondb\/auth\/get-session\?neon_auth_session_verifier=v1$/);
  expect(calls[0].init.headers.get('cookie')).toBe('__Secure-neon-auth.session_token=abc');
  expect(calls[0].init.headers.has('x-forwarded-host')).toBe(false);

  await POST(new Request(`${SITE}/api/auth/sign-in/email`, { method: 'POST', headers: { origin: 'https://elsewhere.example' }, body: '{"a":1}' }));
  expect(calls[1].url).toMatch(/\/auth\/sign-in\/email$/);
  expect(calls[1].init.body).toBe('{"a":1}');
  expect(calls[1].init.headers.get('origin')).toBe('https://elsewhere.example');
});

test('reaches nothing but Neon Auth, and says when that is down', async () => {
  const calls = answerWith(() => { throw new Error('down'); });
  for (const path of ['../rest', 'https://elsewhere.example', '']) {
    expect((await GET(new Request(`${SITE}/api/auth?path=${encodeURIComponent(path)}`))).status).toBe(404);
  }
  expect(calls).toHaveLength(0);
  expect((await GET(new Request(`${SITE}/api/auth/get-session`))).status).toBe(502);
});
