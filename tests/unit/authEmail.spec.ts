import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { renderEmail } from '../../api/_emailTemplate';
import { verifyWebhook } from '../../api/_webhook';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }];
const encode = (text: string) => Buffer.from(text).toString('base64url');
const NOW = 1_800_000_000_000;
const body = JSON.stringify({ event_type: 'send.otp', user: { email: 'a@example.com' }, event_data: { otp_code: '123456', otp_type: 'forget-password' } });
const sign = (text: string, timestamp = NOW, kid = 'k1') => {
  const head = encode('{"alg":"EdDSA"}');
  const signature = crypto.sign(null, Buffer.from(`${head}.${encode(`${timestamp}.${encode(text)}`)}`), privateKey).toString('base64url');
  return new Headers({ 'neon-better-auth-signature': `${head}..${signature}`, 'neon-better-auth-signature-kid': kid, 'neon-better-auth-timestamp': String(timestamp) });
};

test('only a request signed by Neon Auth, just now, sends an email', () => {
  expect(verifyWebhook(body, sign(body), keys, NOW).user?.email).toBe('a@example.com');
  expect(() => verifyWebhook(body.replace('a@', 'b@'), sign(body), keys, NOW)).toThrow();
  expect(() => verifyWebhook(body, sign(body, NOW - 6 * 60_000), keys, NOW)).toThrow();
  expect(() => verifyWebhook(body, sign(body, NOW, 'other'), keys, NOW)).toThrow();
  expect(() => verifyWebhook(body, new Headers(), keys, NOW)).toThrow();
});

test('the emails show the code, and nothing but a code', () => {
  for (const kind of ['email-verification', 'forget-password'] as const) {
    const { subject, html, text } = renderEmail(kind, '123456');
    for (const part of [subject, html, text]) expect(part).toContain('123456');
  }
  expect(() => renderEmail('forget-password', '<b>1</b>')).toThrow();
});
