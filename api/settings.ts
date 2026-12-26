// Reads and saves an account's settings. The AI API keys among them are
// stored encrypted, with a key only this server has: whoever sees the
// database sees nothing usable. They open only for the signed-in person they
// belong to, and go only to that person's own browser, which uses them.
//
//   POST {}                       the settings, or null if none were saved
//   POST { settings, changedAt }  saves them
//
// Needs GOOGLE_CLIENT_SECRET in Vercel (the encryption key is made from it);
// answers "off" without it, and keys then stay on the device. If that secret
// is ever replaced, stored keys can't be opened any more: they come back as
// null, and are saved again from a device that still has them.
import { answer, fromThisSite, ownRow, signedInPerson, type Person } from './_neon.js';
import { seal, unseal } from './_sealed.js';

const TABLE = 'user_settings';
// Tells a sealed key from one saved as plain text by an earlier version.
const MARK = 'sealed:';
const MAX_KEY_LENGTH = 500;

interface Row { gemini_api_key: string; groq_api_key: string; transcription_language: string; theme: string; updated_at: string }

const read = async (person: Person, secret: string): Promise<Response> => {
    const [row] = (await (await ownRow(person, TABLE, 'GET')).json()) as Row[];
    if (!row) return answer({ status: 'ok', settings: null });
    const open = (stored: string) => (stored.startsWith(MARK) ? unseal(stored.slice(MARK.length), secret, person.id, 'api keys') : stored);
    const isPlain = (stored: string) => stored !== '' && !stored.startsWith(MARK);
    if (isPlain(row.gemini_api_key) || isPlain(row.groq_api_key)) {
        const sealed = (stored: string) => (isPlain(stored) ? MARK + seal(stored, secret, person.id, 'api keys') : stored);
        // Unless they were changed meanwhile. Reading works either way.
        await ownRow(person, TABLE, 'PATCH', { gemini_api_key: sealed(row.gemini_api_key), groq_api_key: sealed(row.groq_api_key) },
            `&updated_at=eq.${encodeURIComponent(row.updated_at)}`)
            .catch(error => console.error('settings: encrypting:', error instanceof Error ? error.message : 'failed'));
    }
    return answer({
        status: 'ok',
        settings: {
            geminiApiKey: open(row.gemini_api_key), groqApiKey: open(row.groq_api_key),
            transcriptionLanguage: row.transcription_language, theme: row.theme, updatedAt: Date.parse(row.updated_at),
        },
    });
};

const save = async (person: Person, secret: string, settings: Record<string, unknown>, changedAt: unknown): Promise<Response> => {
    const { geminiApiKey, groqApiKey, transcriptionLanguage } = settings;
    const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
    if (!isText(geminiApiKey, MAX_KEY_LENGTH) || !isText(groqApiKey, MAX_KEY_LENGTH) || !isText(transcriptionLanguage, 20)
        || typeof changedAt !== 'number' || !(Math.abs(changedAt) <= 8.64e15)) return answer({ status: 'invalid' }, 400);
    const sealed = (key: string) => {
        // An earlier version of the app takes a sealed key for the key itself.
        const plain = key.startsWith(MARK) ? unseal(key.slice(MARK.length), secret, person.id, 'api keys') ?? '' : key;
        return plain && MARK + seal(plain, secret, person.id, 'api keys');
    };
    await ownRow(person, TABLE, 'POST', {
        user_id: person.id,
        gemini_api_key: sealed(geminiApiKey),
        groq_api_key: sealed(groqApiKey),
        transcription_language: transcriptionLanguage,
        updated_at: new Date(changedAt).toISOString(),
    });
    return answer({ status: 'ok' });
};

export const POST = async (request: Request): Promise<Response> => {
    const secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!secret) return answer({ status: 'off' });
    if (!fromThisSite(request)) return answer({ status: 'refused' }, 403);
    try {
        const person = await signedInPerson(request);
        if (!person) return answer({ status: 'signedOut' }, 401);
        const { settings, changedAt } = (await request.json().catch(() => ({}))) as { settings?: Record<string, unknown>; changedAt?: unknown };
        return settings ? await save(person, secret, settings, changedAt) : await read(person, secret);
    } catch (error) {
        // Never the keys: only which step failed.
        console.error('settings:', error instanceof Error ? error.message : 'failed');
        return answer({ status: 'failed' }, 502);
    }
};
