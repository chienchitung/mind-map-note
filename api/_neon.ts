// Where Neon Auth is, for the functions in this folder.
export const AUTH_URL = process.env.NEON_AUTH_BASE_URL
    || 'https://ep-still-violet-bimz7c8u.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth';
export const DATA_URL = AUTH_URL.replace('.neonauth.', '.apirest.').replace(/\/auth$/, '/rest/v1');

// The sign-in cookies among a request's cookies.
export const authCookies = (request: Request): string =>
    (request.headers.get('cookie') ?? '').split(/;\s*/).filter(cookie => cookie.startsWith('__Secure-neon-auth')).join('; ');
