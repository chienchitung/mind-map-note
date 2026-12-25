// Keeps an account's link to Google Drive, so the person gives permission
// once. Google's long-lived permission (a refresh token) is stored encrypted
// in the person's own row of drive_links; the browser only ever gets the
// one-hour kind made from it, and talks to Drive itself.
//
//   POST {}        a fresh one-hour permission, if the account is linked
//   POST { code }  links the account, with the code from Google's window
//   DELETE         unlinks it, and withdraws the permission at Google
//
// Needs GOOGLE_CLIENT_SECRET in Vercel; answers "off" without it, and the
// app then asks for the one-hour kind in the browser instead.
import { AUTH_URL, DATA_URL, authCookies } from './_neon.js';
import { seal, unseal } from './_sealed.js';

const CLIENT_ID = process.env.VITE_GOOGLE_CLIENT_ID
    || '899813876194-jvgh1ekpgo63gsj6oqvt9kuao9cqvksl.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const timeout = () => AbortSignal.timeout(8000);

interface Person { id: string; jwt: string }
const signedInPerson = async (request: Request): Promise<Person | null> => {
    const cookie = authCookies(request);
    if (!cookie) return null;
    const response = await fetch(`${AUTH_URL}/get-session`, { headers: { cookie }, signal: timeout() });
    if (!response.ok) throw new Error(`session check: ${response.status}`);
    const id = ((await response.json()) as { user?: { id?: string } } | null)?.user?.id;
    const jwt = response.headers.get('set-auth-jwt');
    return id && jwt ? { id, jwt } : null;
};

// As the person, so the database's own rules apply: only their row.
const row = async (person: Person, method: string, body?: unknown): Promise<Response> => {
    const query = method === 'POST' ? 'on_conflict=user_id' : `user_id=eq.${encodeURIComponent(person.id)}`;
    const response = await fetch(`${DATA_URL}/drive_links?${query}`, {
        method,
        headers: {
            authorization: `Bearer ${person.jwt}`,
            'content-type': 'application/json',
            ...(method === 'POST' && { prefer: 'resolution=merge-duplicates' }),
        },
        body: body && JSON.stringify(body),
        signal: timeout(),
    });
    if (!response.ok) throw new Error(`drive_links ${method}: ${response.status}`);
    return response;
};

interface GoogleTokens { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string }
const askGoogle = async (secret: string, fields: Record<string, string>): Promise<GoogleTokens> => {
    const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: secret, ...fields }),
        signal: timeout(),
    });
    return (await response.json()) as GoogleTokens;
};
const withdraw = async (token: string) => {
    await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }), signal: timeout() })
        .catch(() => { /* unlinking goes on regardless */ });
};

const link = async (person: Person, secret: string, code: string, origin: string): Promise<Response> => {
    let tokens = await askGoogle(secret, { grant_type: 'authorization_code', code, redirect_uri: origin });
    // Google's guide names the page's origin; its own libraries use this.
    if (tokens.error === 'redirect_uri_mismatch') {
        tokens = await askGoogle(secret, { grant_type: 'authorization_code', code, redirect_uri: 'postmessage' });
    }
    if (tokens.error === 'invalid_grant') return answer({ status: 'unlinked' });
    if (tokens.error || !tokens.access_token) throw new Error(`linking: ${tokens.error}`);
    // The Drive box can be left unticked.
    if (!tokens.scope?.split(' ').includes(SCOPE)) return answer({ status: 'denied' });
    if (!tokens.refresh_token) throw new Error('linking: no refresh token');

    const about = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
        headers: { authorization: `Bearer ${tokens.access_token}` }, signal: timeout(),
    });
    // Drive turned off for the project, say: the app words it, see DriveError.
    if (!about.ok) return answer({ status: 'failed', detail: /accessNotConfigured|SERVICE_DISABLED/.test(await about.text()) ? 'notEnabled' : 'failed' });
    const email = ((await about.json()) as { user?: { emailAddress?: string } }).user?.emailAddress ?? '';
    await row(person, 'POST', { user_id: person.id, refresh_token: seal(tokens.refresh_token, secret, person.id), email });
    return answer({ status: 'linked', accessToken: tokens.access_token, expiresIn: tokens.expires_in, email });
};

const renew = async (person: Person, secret: string): Promise<Response> => {
    const [saved] = (await (await row(person, 'GET')).json()) as { refresh_token: string; email: string }[];
    const refreshToken = saved && unseal(saved.refresh_token, secret, person.id);
    if (!refreshToken) return answer({ status: 'unlinked' });
    const tokens = await askGoogle(secret, { grant_type: 'refresh_token', refresh_token: refreshToken });
    // Withdrawn in the Google account, or unused for six months.
    if (tokens.error === 'invalid_grant') return answer({ status: 'unlinked' });
    if (!tokens.access_token) throw new Error(`renewing: ${tokens.error}`);
    return answer({ status: 'linked', accessToken: tokens.access_token, expiresIn: tokens.expires_in, email: saved.email });
};

const unlink = async (person: Person, secret: string): Promise<Response> => {
    const [saved] = (await (await row(person, 'GET')).json()) as { refresh_token: string }[];
    if (saved) {
        await row(person, 'DELETE');
        const refreshToken = unseal(saved.refresh_token, secret, person.id);
        if (refreshToken) await withdraw(refreshToken);
    }
    return answer({ status: 'unlinked' });
};

const handle = async (request: Request): Promise<Response> => {
    const secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!secret) return answer({ status: 'off' });
    const origin = request.headers.get('origin');
    // Another site must not be able to link or unlink someone.
    const host = request.headers.get('host') ?? new URL(request.url).host;
    if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return answer({ status: 'refused' }, 403);
    try {
        const person = await signedInPerson(request);
        if (!person) return answer({ status: 'signedOut' }, 401);
        if (request.method === 'DELETE') return await unlink(person, secret);
        const { code } = (await request.json().catch(() => ({}))) as { code?: unknown };
        return typeof code === 'string' && code ? await link(person, secret, code, origin) : await renew(person, secret);
    } catch (error) {
        // Never the tokens: only which step failed, and Google's error name.
        console.error('drive:', error instanceof Error ? error.message : 'failed');
        return answer({ status: 'failed' }, 502);
    }
};

export const POST = handle;
export const DELETE = handle;
