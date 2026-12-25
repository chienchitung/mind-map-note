// Sends the account emails (see _emailTemplate.ts) from the site's own Gmail
// account. Neon Auth calls this, as its "send.otp" webhook, in place of
// sending its own email. Runs on Vercel; needs GMAIL_USER and
// GMAIL_APP_PASSWORD there (see .env.example).
import nodemailer from 'nodemailer';
import { renderEmail } from './_emailTemplate.js';
import { verifyWebhook, type AuthEvent } from './_webhook.js';

const AUTH_URL = process.env.NEON_AUTH_BASE_URL
    || 'https://ep-still-violet-bimz7c8u.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth';

export async function POST(request: Request): Promise<Response> {
    const rawBody = await request.text();
    let event: AuthEvent;
    try {
        const response = await fetch(`${AUTH_URL}/.well-known/jwks.json`, { signal: AbortSignal.timeout(4000) });
        if (!response.ok) return new Response('Keys unavailable', { status: 503 });
        event = verifyWebhook(rawBody, request.headers, (await response.json()).keys ?? []);
    } catch {
        return new Response('Not from Neon Auth', { status: 401 });
    }

    const { otp_code: code, otp_type: kind } = event.event_data ?? {};
    const to = event.user?.email;
    // Nothing else is ever asked for by the app.
    if (event.event_type !== 'send.otp' || !to || !code || (kind !== 'email-verification' && kind !== 'forget-password')) {
        return new Response(null, { status: 204 });
    }

    const { GMAIL_USER: user, GMAIL_APP_PASSWORD: pass } = process.env;
    if (!user || !pass) {
        console.error('auth-email: GMAIL_USER or GMAIL_APP_PASSWORD is not set');
        return new Response('Not configured', { status: 500 });
    }
    try {
        const transport = nodemailer.createTransport({
            host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass: pass.replace(/\s/g, '') },
            connectionTimeout: 6000, greetingTimeout: 6000, socketTimeout: 8000,
        });
        await transport.sendMail({ from: { name: 'MindMapNote', address: user }, to: { name: '', address: to }, ...renderEmail(kind, code) });
        return new Response(null, { status: 204 });
    } catch (error) {
        // Neon tells the person nothing either way, so this log is the only
        // sign. Without the address or the code.
        console.error('auth-email: sending failed:', (error as { code?: string }).code ?? 'unknown');
        return new Response('Sending failed', { status: 500 });
    }
}
