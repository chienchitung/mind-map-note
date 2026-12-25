// Passes the app's sign-in requests on to Neon Auth, so the session cookie
// belongs to this site. Set by neon.tech directly it is a third-party
// cookie, which Safari blocks: the person was signed out at every reload.
// vercel.json sends /api/auth/<path> here (vite.config.ts in development).
//
// Not a plain rewrite, because Neon Auth refuses the forwarded-host header
// that Vercel adds to those.
const AUTH_URL = process.env.NEON_AUTH_BASE_URL
    || 'https://ep-still-violet-bimz7c8u.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth';

const REQUEST_HEADERS = ['authorization', 'content-type', 'user-agent', 'x-neon-client-info'];
const RESPONSE_HEADERS = ['content-type', 'set-auth-jwt', 'set-auth-token', 'x-neon-ret-request-id'];
const COOKIE_PREFIX = '__Secure-neon-auth';

// First-party now, so it needn't be sent along from other sites.
const ownCookie = (cookie: string) =>
    `${cookie.split(';').map(part => part.trim()).filter(part => !/^(samesite=|partitioned$|domain=)/i.test(part)).join('; ')}; SameSite=Lax`;

const forward = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.searchParams.get('path') ?? url.pathname.replace(/^\/api\/auth\/?/, '');
    if (!/^[\w-]+(\/[\w-]+)*$/.test(path)) return new Response('Not found', { status: 404 });
    url.searchParams.delete('path');

    const headers = new Headers();
    REQUEST_HEADERS.forEach(name => {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
    });
    // As the browser gave it: Neon Auth turns away other sites by it.
    headers.set('origin', request.headers.get('origin') ?? url.origin);
    const cookies = (request.headers.get('cookie') ?? '').split(/;\s*/).filter(cookie => cookie.startsWith(COOKIE_PREFIX));
    if (cookies.length > 0) headers.set('cookie', cookies.join('; '));

    let answer: Response;
    try {
        answer = await fetch(`${AUTH_URL}/${path}${url.search}`, {
            method: request.method,
            headers,
            body: request.method === 'POST' ? await request.text() : undefined,
            redirect: 'manual',
            signal: AbortSignal.timeout(9000),
        });
    } catch {
        return Response.json({ code: 'UNAVAILABLE', message: 'Neon Auth could not be reached' }, { status: 502 });
    }
    const answerHeaders = new Headers({ 'cache-control': 'no-store' });
    RESPONSE_HEADERS.forEach(name => {
        const value = answer.headers.get(name);
        if (value) answerHeaders.set(name, value);
    });
    answer.headers.getSetCookie().forEach(cookie => answerHeaders.append('set-cookie', ownCookie(cookie)));
    return new Response(answer.body, { status: answer.status, headers: answerHeaders });
};

export const GET = forward;
export const POST = forward;
