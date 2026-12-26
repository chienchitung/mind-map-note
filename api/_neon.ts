// Where Neon Auth is, for the functions in this folder.
export const AUTH_URL = process.env.NEON_AUTH_BASE_URL
    || 'https://ep-still-violet-bimz7c8u.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth';
export const DATA_URL = AUTH_URL.replace('.neonauth.', '.apirest.').replace(/\/auth$/, '/rest/v1');

// The sign-in cookies among a request's cookies.
export const authCookies = (request: Request): string =>
    (request.headers.get('cookie') ?? '').split(/;\s*/).filter(cookie => cookie.startsWith('__Secure-neon-auth')).join('; ');

export const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
export const timeout = () => AbortSignal.timeout(8000);

export const fromThisSite = (request: Request): boolean => {
    const origin = request.headers.get('origin');
    const host = request.headers.get('host') ?? new URL(request.url).host;
    return Boolean(origin) && URL.canParse(origin!) && new URL(origin!).host === host;
};

export interface Person { id: string; jwt: string }
export const signedInPerson = async (request: Request): Promise<Person | null> => {
    const cookie = authCookies(request);
    if (!cookie) return null;
    const response = await fetch(`${AUTH_URL}/get-session`, { headers: { cookie }, signal: timeout() });
    if (!response.ok) throw new Error(`session check: ${response.status}`);
    const id = ((await response.json()) as { user?: { id?: string } } | null)?.user?.id;
    const jwt = response.headers.get('set-auth-jwt');
    return id && jwt ? { id, jwt } : null;
};

// The person's row of a table. Asked for as the person, so the database's
// own rules apply: only their row. `filter` narrows it further.
export const ownRow = async (person: Person, table: string, method: string, body?: unknown, filter = ''): Promise<Response> => {
    const query = method === 'POST' ? 'on_conflict=user_id' : `user_id=eq.${encodeURIComponent(person.id)}${filter}`;
    const response = await fetch(`${DATA_URL}/${table}?${query}`, {
        method,
        headers: {
            authorization: `Bearer ${person.jwt}`,
            'content-type': 'application/json',
            ...(method === 'POST' && { prefer: 'resolution=merge-duplicates' }),
        },
        body: body && JSON.stringify(body),
        signal: timeout(),
    });
    if (!response.ok) throw new Error(`${table} ${method}: ${response.status}`);
    return response;
};
