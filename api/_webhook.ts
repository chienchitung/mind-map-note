import crypto from 'node:crypto';

export interface AuthEvent {
    event_type: string;
    user?: { email?: string };
    event_data?: { otp_code?: string; otp_type?: string };
}

type Key = crypto.JsonWebKey & { kid?: string };
const MAX_AGE_MS = 5 * 60 * 1000;

// Checks that Neon Auth sent this, and just now: a detached Ed25519 JWS over
// "<timestamp>.<body>". Throws otherwise.
// https://neon.com/docs/auth/guides/webhooks#signature-verification
export const verifyWebhook = (rawBody: string, headers: Headers, keys: Key[], now = Date.now()): AuthEvent => {
    const signature = headers.get('neon-better-auth-signature') ?? '';
    const timestamp = headers.get('neon-better-auth-timestamp') ?? '';
    const key = keys.find(candidate => candidate.kid && candidate.kid === headers.get('neon-better-auth-signature-kid'));
    const [head, middle, signed] = signature.split('.');
    if (!key || !head || middle !== '' || !signed) throw new Error('unsigned');
    if (!(Math.abs(now - Number(timestamp)) <= MAX_AGE_MS)) throw new Error('too old');

    const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64url');
    const input = `${head}.${encode(`${timestamp}.${encode(rawBody)}`)}`;
    const publicKey = crypto.createPublicKey({ key, format: 'jwk' });
    if (publicKey.asymmetricKeyType !== 'ed25519' || !crypto.verify(null, Buffer.from(input), publicKey, Buffer.from(signed, 'base64url'))) {
        throw new Error('bad signature');
    }
    return JSON.parse(rawBody) as AuthEvent;
};
