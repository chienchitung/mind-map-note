// Encrypts what is stored for someone, so the database alone doesn't give
// it away. Bound to that person: moved to another's row, it won't open.
import crypto from 'node:crypto';

const keyFrom = (secret: string) => Buffer.from(crypto.hkdfSync('sha256', secret, '', 'mind-map-note drive link', 32));

export const seal = (text: string, secret: string, userId: string): string => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv).setAAD(Buffer.from(userId));
    const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64url');
};

// null if it was changed, belongs to someone else, or the secret is another.
export const unseal = (sealed: string, secret: string, userId: string): string | null => {
    try {
        const bytes = Buffer.from(sealed, 'base64url');
        const decipher = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), bytes.subarray(0, 12), { authTagLength: 16 })
            .setAAD(Buffer.from(userId)).setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    } catch {
        return null;
    }
};
