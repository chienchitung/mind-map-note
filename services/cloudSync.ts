// Account sign-in and cloud backup, on Neon: Managed Better Auth for the
// account, and the Neon Data API (PostgREST over Postgres) for the data.
// Every table is protected by row-level security keyed on the signed-in
// user's id, so each account only ever reads and writes its own rows:
//
//   workspaces         one row per user: { tree, notes } as JSON
//   workspace_history  earlier copies of that row, kept by a database
//                      trigger (at most one an hour, the latest 30)
//   workspace_images   note images, one row per image, never deleted, so
//                      any restored copy still finds its pictures
//   voice_transcripts  voice-note transcripts, one row per note (the audio
//                      itself stays on the device)
//   deleted_recordings which notes' recordings were deleted, so every other
//                      device deletes its copy too
//   user_settings      the account's own AI API keys (encrypted, through
//                      api/settings.ts), transcription language, theme
//                      and last opened note, so they follow it to every
//                      device; kept apart from
//                      workspaces so no history copy holds keys
//   drive_links        the link to Google Drive, used by api/drive.ts only
//
// The SDK is loaded on first use, so it doesn't delay opening the app.
import type { ThemeChoice } from '../hooks/useTheme';
import type { FileSystemTree, NotesContent, Images } from '../types';
import { translate, type TranslationKey } from '../i18n/translations';
import { unlinkDrive } from './googleDrive';
import { writeDeviceUser } from './localData';

// The public Neon database URL (not a connection string: it carries no
// credentials). The SDK derives the Data API URL from it; signing in goes
// through this site instead (api/auth.ts), for Safari to keep the session.
const NEON_URL = (import.meta.env.VITE_NEON_URL as string | undefined)
    || 'https://ep-still-violet-bimz7c8u.c-5.ap-southeast-1.aws.neon.tech/neondb';

// Set while this browser has (or is about to have, mid Google redirect) a
// signed-in session, so the SDK is only loaded at startup when it's needed.
const SIGNED_IN_FLAG_KEY = 'mind-map-cloud-signed-in';

export interface CloudUser {
    id: string;
    email: string;
    name: string;
    // Profile photo URL (from Google), if the account has one.
    image: string;
}

export interface CloudMeta {
    updatedAt: string;
    noteCount: number;
    device: string | null;
}

export interface CloudHistoryEntry {
    id: number;
    savedAt: string;
    noteCount: number;
    device: string | null;
}

export interface WorkspaceData {
    tree: FileSystemTree;
    notes: NotesContent;
}

export class CloudConflictError extends Error {
    constructor() {
        super('The cloud copy changed since this device last synced');
        this.name = 'CloudConflictError';
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NeonClient = any;
let clientPromise: Promise<NeonClient> | null = null;

const getClient = (): Promise<NeonClient> => {
    if (!clientPromise) {
        clientPromise = import('@neon/neon-js')
            .then(({ createClient }) => createClient(NEON_URL, { auth: { url: `${window.location.origin}/api/auth` } }))
            .catch(error => {
                clientPromise = null;
                throw error;
            });
    }
    return clientPromise;
};

export const hasSignedInBefore = (): boolean => {
    try {
        return localStorage.getItem(SIGNED_IN_FLAG_KEY) === '1';
    } catch {
        return false;
    }
};

const setSignedInFlag = (on: boolean) => {
    try {
        if (on) localStorage.setItem(SIGNED_IN_FLAG_KEY, '1');
        else localStorage.removeItem(SIGNED_IN_FLAG_KEY);
    } catch {
        // Storage full or blocked: only costs a skipped session check.
    }
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toUser = (user: any): CloudUser | null =>
    user?.id ? { id: String(user.id), email: String(user.email ?? ''), name: String(user.name ?? ''), image: String(user.image ?? '') } : null;

// Throws when the server can't be reached: that is not being signed out.
export const getCurrentUser = async (): Promise<CloudUser | null> => {
    const client = await getClient();
    const result = await client.auth.getSession();
    // Only these mean there is no session; anything else is a passing fault.
    if (result?.error && ![400, 401].includes(result.error.status)) throw result.error;
    const user = result?.data?.session ? toUser(result.data.user) : null;
    setSignedInFlag(Boolean(user));
    if (!user) writeDeviceUser(null);
    return user;
};

export const signInWithEmail = async (email: string, password: string): Promise<CloudUser | null> => {
    const client = await getClient();
    await client.auth.signIn.email({ email, password });
    return getCurrentUser();
};

// null when the address has to be confirmed first (see verifyEmail), which
// Neon Auth asks for once "Verify at Sign-up" is on.
export const signUpWithEmail = async (email: string, password: string, name: string): Promise<CloudUser | null> => {
    const client = await getClient();
    await client.auth.signUp.email({ email, password, name });
    return getCurrentUser();
};

// Leaves the page for Google's consent screen; the session is picked up by
// getCurrentUser once Google sends the browser back here.
export const signInWithGoogle = async (): Promise<void> => {
    const client = await getClient();
    setSignedInFlag(true);
    const callbackURL = window.location.origin + window.location.pathname;
    const { error } = await client.auth.signIn.social({ provider: 'google', callbackURL, errorCallbackURL: callbackURL });
    if (error) throw error;
};

// Whether signing in failed only because the address isn't confirmed yet.
export const isUnverifiedEmail = (error: unknown): boolean =>
    (error as { code?: string } | null)?.code === 'email_not_confirmed';

export const sendVerifyCode = async (email: string): Promise<void> => {
    const client = await getClient();
    const { error } = await client.auth.emailOtp.sendVerificationOtp({ email, type: 'email-verification' });
    if (error) throw error;
};

export const verifyEmail = async (email: string, otp: string, password: string): Promise<CloudUser | null> => {
    const client = await getClient();
    const { error } = await client.auth.emailOtp.verifyEmail({ email, otp });
    if (error) throw error;
    return (await getCurrentUser()) ?? signInWithEmail(email, password);
};

// Forgotten password: emails a six-digit code, valid for five minutes. The
// server answers the same whether or not the address has an account.
export const sendResetCode = async (email: string): Promise<void> => {
    const client = await getClient();
    const { error } = await client.auth.emailOtp.sendVerificationOtp({ email, type: 'forget-password' });
    if (error) throw error;
};

export const resetPassword = async (email: string, otp: string, password: string): Promise<void> => {
    const client = await getClient();
    const { error } = await client.auth.emailOtp.resetPassword({ email, otp, password });
    if (error) throw error;
};

export const signOut = async (): Promise<void> => {
    const client = await getClient();
    await client.auth.signOut();
    setSignedInFlag(false);
};

// Deletes the signed-in account for good: every note, earlier backup,
// image, transcript and setting saved to the cloud, and the login itself
// (database function public.delete_my_account, which only ever acts on
// the caller's own account). Notes on this device are left alone.
export const deleteAccount = async (): Promise<void> => {
    const client = await getClient();
    // While there is still an account to look the link up by.
    await unlinkDrive().catch(error => console.warn('Google Drive was not unlinked:', error));
    // Neon sometimes takes the first request after a quiet spell for a
    // signed-out one (42501). The function checks that before it deletes
    // anything, so asking again is safe; a plain read first clears it up.
    for (let attempt = 1; ; attempt += 1) {
        const { error } = await client.rpc('delete_my_account');
        if (!error) break;
        if (error.code !== '42501' || attempt === 3) throwIfError(error);
        await getCloudMeta().catch(() => {});
        await new Promise(resolve => setTimeout(resolve, attempt * 500));
    }
    setSignedInFlag(false);
    // The account is gone, so this only clears the session on this device.
    await client.auth.signOut().catch(() => {});
};

// Maps the SDK's normalized auth error codes to translation keys. The code
// checks have no normalized code, so the server's own is read for those.
const authErrorKey = (error: unknown): TranslationKey | null => {
    const { code, error: body } = (error ?? {}) as { code?: string; error?: { code?: string } };
    switch (body?.code) {
        case 'INVALID_OTP':
            return 'cloud.errorCodeInvalid';
        case 'OTP_EXPIRED':
            return 'cloud.errorCodeExpired';
        case 'TOO_MANY_ATTEMPTS':
            return 'cloud.errorCodeAttempts';
    }
    switch (code) {
        case 'INVALID_OTP':
            return 'cloud.errorCodeInvalid';
        case 'OTP_EXPIRED':
            return 'cloud.errorCodeExpired';
        case 'TOO_MANY_ATTEMPTS':
            return 'cloud.errorCodeAttempts';
        case 'invalid_credentials':
        case 'user_not_found':
            return 'cloud.errorInvalidCredentials';
        case 'user_already_exists':
        case 'email_exists':
            return 'cloud.errorEmailExists';
        case 'weak_password':
            return 'cloud.errorWeakPassword';
        case 'email_address_invalid':
            return 'cloud.errorEmailInvalid';
        case 'over_request_rate_limit':
            return 'cloud.errorRateLimit';
        default:
            return null;
    }
};

export const describeAuthError = (error: unknown, fallback: TranslationKey = 'cloud.errorGeneric'): string => {
    const key = authErrorKey(error);
    return key ? translate(key) : translate(fallback, { message: error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? error) });
};

const throwIfError = (error: { message?: string } | null) => {
    if (error) throw new Error(error.message || 'Cloud request failed');
};

export const getCloudMeta = async (): Promise<CloudMeta | null> => {
    const client = await getClient();
    const { data, error } = await client.from('workspaces').select('updated_at, note_count, device').maybeSingle();
    throwIfError(error);
    return data ? { updatedAt: data.updated_at, noteCount: data.note_count, device: data.device } : null;
};

export const downloadWorkspace = async (): Promise<{ data: WorkspaceData; updatedAt: string } | null> => {
    const client = await getClient();
    const { data, error } = await client.from('workspaces').select('data, updated_at').maybeSingle();
    throwIfError(error);
    return data ? { data: data.data as WorkspaceData, updatedAt: data.updated_at } : null;
};

const countNotes = (workspace: WorkspaceData) =>
    Object.values(workspace.tree).filter(node => node.type === 'file' && !node.deletedAt).length;

// Saves the workspace. `expectedUpdatedAt` is the cloud copy's timestamp
// this device last saw: the write only applies if the cloud copy still has
// that timestamp, so a change saved meanwhile from another device is never
// overwritten silently (CloudConflictError instead). null means this device
// has no cloud copy on record (first backup); `force` overwrites whatever
// is there. Returns the new cloud timestamp.
export const uploadWorkspace = async (
    workspace: WorkspaceData,
    device: string,
    expectedUpdatedAt: string | null,
    force = false,
): Promise<string> => {
    const client = await getClient();
    const row = { data: workspace, note_count: countNotes(workspace), device };

    if (force) {
        const { data, error } = await client.from('workspaces').upsert(row, { onConflict: 'user_id' }).select('updated_at').single();
        throwIfError(error);
        return data.updated_at;
    }

    if (expectedUpdatedAt === null) {
        const { data, error } = await client.from('workspaces').insert(row).select('updated_at').single();
        // 23505: a row already exists, i.e. another device backed up first.
        if (error?.code === '23505') throw new CloudConflictError();
        throwIfError(error);
        return data.updated_at;
    }

    const { data, error } = await client
        .from('workspaces')
        .update(row)
        .eq('updated_at', expectedUpdatedAt)
        .select('updated_at');
    throwIfError(error);
    if (!data || data.length === 0) throw new CloudConflictError();
    return data[0].updated_at;
};

// Image ids already in the cloud, cached per user for the session.
let knownImageIds: { userId: string; ids: Set<string> } | null = null;

const listCloudImageIds = async (userId: string): Promise<Set<string>> => {
    if (knownImageIds?.userId === userId) return knownImageIds.ids;
    const client = await getClient();
    const ids = new Set<string>();
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await client.from('workspace_images').select('image_id').range(from, from + pageSize - 1);
        throwIfError(error);
        (data ?? []).forEach((row: { image_id: string }) => ids.add(row.image_id));
        if (!data || data.length < pageSize) break;
    }
    knownImageIds = { userId, ids };
    return ids;
};

// Uploads the images the cloud doesn't have yet, a few MB per request.
export const uploadMissingImages = async (userId: string, images: Images): Promise<void> => {
    const cloudIds = await listCloudImageIds(userId);
    const missing = Object.entries(images).filter(([id]) => !cloudIds.has(id));
    if (missing.length === 0) return;
    const client = await getClient();
    const maxBatchChars = 3 * 1024 * 1024;
    let batch: { image_id: string; data_url: string }[] = [];
    let batchChars = 0;
    const flush = async () => {
        if (batch.length === 0) return;
        const { error } = await client
            .from('workspace_images')
            .upsert(batch, { onConflict: 'user_id,image_id', ignoreDuplicates: true });
        throwIfError(error);
        batch.forEach(row => cloudIds.add(row.image_id));
        batch = [];
        batchChars = 0;
    };
    for (const [id, dataUrl] of missing) {
        if (batchChars + dataUrl.length > maxBatchChars) await flush();
        batch.push({ image_id: id, data_url: dataUrl });
        batchChars += dataUrl.length;
    }
    await flush();
};

// Downloads the given images (those a restored workspace refers to).
export const downloadImages = async (ids: string[]): Promise<Images> => {
    const images: Images = {};
    if (ids.length === 0) return images;
    const client = await getClient();
    const pageSize = 20;
    for (let i = 0; i < ids.length; i += pageSize) {
        const { data, error } = await client
            .from('workspace_images')
            .select('image_id, data_url')
            .in('image_id', ids.slice(i, i + pageSize));
        throwIfError(error);
        (data ?? []).forEach((row: { image_id: string; data_url: string }) => { images[row.image_id] = row.data_url; });
    }
    return images;
};

export const listCloudHistory = async (): Promise<CloudHistoryEntry[]> => {
    const client = await getClient();
    const { data, error } = await client
        .from('workspace_history')
        .select('id, saved_at, note_count, device')
        .order('saved_at', { ascending: false });
    throwIfError(error);
    return (data ?? []).map((row: { id: number; saved_at: string; note_count: number; device: string | null }) => ({
        id: row.id, savedAt: row.saved_at, noteCount: row.note_count, device: row.device,
    }));
};

export const downloadHistoryEntry = async (id: number): Promise<WorkspaceData | null> => {
    const client = await getClient();
    const { data, error } = await client.from('workspace_history').select('data').eq('id', id).maybeSingle();
    throwIfError(error);
    return data ? (data.data as WorkspaceData) : null;
};

export interface CloudTranscriptMeta {
    noteId: string;
    recordedAt: number;
}

export interface CloudTranscript extends CloudTranscriptMeta {
    transcript: string;
    timestampedTranscript: string;
}

export const listCloudTranscripts = async (): Promise<CloudTranscriptMeta[]> => {
    const client = await getClient();
    const { data, error } = await client.from('voice_transcripts').select('note_id, recorded_at');
    throwIfError(error);
    return (data ?? []).map((row: { note_id: string; recorded_at: number | string }) => ({
        noteId: row.note_id, recordedAt: Number(row.recorded_at),
    }));
};

export const downloadTranscript = async (noteId: string): Promise<CloudTranscript | null> => {
    const client = await getClient();
    const { data, error } = await client
        .from('voice_transcripts')
        .select('note_id, recorded_at, transcript, timestamped_transcript')
        .eq('note_id', noteId)
        .maybeSingle();
    throwIfError(error);
    return data ? {
        noteId: data.note_id, recordedAt: Number(data.recorded_at),
        transcript: data.transcript, timestampedTranscript: data.timestamped_transcript,
    } : null;
};

export const uploadTranscript = async (transcript: CloudTranscript, audioBytes: number): Promise<void> => {
    const client = await getClient();
    const { error } = await client.from('voice_transcripts').upsert({
        note_id: transcript.noteId,
        recorded_at: transcript.recordedAt,
        transcript: transcript.transcript,
        timestamped_transcript: transcript.timestampedTranscript,
        audio_bytes: audioBytes,
        device: deviceLabel(),
        updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,note_id' });
    throwIfError(error);
};

export const deleteCloudTranscripts = async (noteIds: string[]): Promise<void> => {
    if (noteIds.length === 0) return;
    const client = await getClient();
    const { error } = await client.from('voice_transcripts').delete().in('note_id', noteIds);
    throwIfError(error);
};

// A recording deleted on one of the account's devices.
export interface DeletedRecording {
    noteId: string;
    // Deleted along with its note, not on its own: another device where the
    // note is still there (restored meanwhile, say) then keeps its copy.
    withNote: boolean;
}

export const listDeletedRecordings = async (): Promise<DeletedRecording[]> => {
    const client = await getClient();
    const deleted: DeletedRecording[] = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await client.from('deleted_recordings').select('note_id, with_note').order('note_id').range(from, from + pageSize - 1);
        throwIfError(error);
        (data ?? []).forEach((row: { note_id: string; with_note: boolean }) => deleted.push({ noteId: row.note_id, withNote: row.with_note }));
        if (!data || data.length < pageSize) return deleted;
    }
};

// Tells the other devices, then deletes the cloud transcripts.
export const reportDeletedRecordings = async (recordings: DeletedRecording[]): Promise<void> => {
    const client = await getClient();
    // Deleting the note later mustn't soften an earlier deletion of its own.
    for (const withNote of [true, false]) {
        const rows = recordings.filter(recording => recording.withNote === withNote).map(({ noteId }) => ({ note_id: noteId, with_note: withNote }));
        if (rows.length === 0) continue;
        const { error } = await client.from('deleted_recordings').upsert(rows, { onConflict: 'user_id,note_id', ignoreDuplicates: withNote });
        throwIfError(error);
    }
    await deleteCloudTranscripts(recordings.map(recording => recording.noteId));
};

interface SavedSettings {
    geminiApiKey: string;
    groqApiKey: string;
    transcriptionLanguage: string;
}
export interface CloudSettings {
    // null when the account has one that can't be read here.
    geminiApiKey: string | null;
    groqApiKey: string | null;
    transcriptionLanguage: string;
    // '' until the person has chosen one.
    theme: '' | ThemeChoice;
    updatedAt: number;
}

// Settings go through the site's server, which encrypts the API keys before
// they reach the database (api/settings.ts).
const askSettings = async (body: object): Promise<{ status: string; settings?: CloudSettings | null }> => {
    const response = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    // No such address when developing.
    if (response.status === 404) return { status: 'off' };
    if (!response.ok) throw new Error(`Settings: server ${response.status}`);
    return response.json();
};

export const getCloudSettings = async (): Promise<CloudSettings | null> => {
    const answer = await askSettings({});
    if (answer.status !== 'off') return answer.settings ?? null;
    const client = await getClient();
    const { data, error } = await client.from('user_settings').select('transcription_language, theme, updated_at').maybeSingle();
    throwIfError(error);
    return data ? {
        geminiApiKey: null, groqApiKey: null,
        transcriptionLanguage: data.transcription_language, theme: data.theme, updatedAt: Date.parse(data.updated_at),
    } : null;
};

export const saveCloudSettings = async (settings: SavedSettings, changedAt: number): Promise<void> => {
    const { geminiApiKey, groqApiKey, transcriptionLanguage } = settings;
    const answer = await askSettings({ settings: { geminiApiKey, groqApiKey, transcriptionLanguage }, changedAt });
    if (answer.status !== 'off') return;
    // Without the server to encrypt them, keys stay on this device.
    const client = await getClient();
    const { error } = await client.from('user_settings').upsert({ transcription_language: transcriptionLanguage }, { onConflict: 'user_id' });
    throwIfError(error);
};

// On its own, so switching to dark on a device that hasn't seen the newest
// API keys yet doesn't save its old ones over them.
export const saveCloudTheme = async (theme: ThemeChoice): Promise<void> => {
    const client = await getClient();
    const { error } = await client.from('user_settings').upsert({ theme }, { onConflict: 'user_id' });
    throwIfError(error);
};

// The note opened last on any of the account's devices, to open first where
// someone signs in. Also on its own, for the same reason as the theme.
export const getCloudLastNote = async (): Promise<string | null> => {
    const client = await getClient();
    const { data, error } = await client.from('user_settings').select('last_note_id').maybeSingle();
    throwIfError(error);
    return data?.last_note_id || null;
};

export const saveCloudLastNote = async (noteId: string): Promise<void> => {
    const client = await getClient();
    const { error } = await client.from('user_settings').upsert({ last_note_id: noteId }, { onConflict: 'user_id' });
    throwIfError(error);
};

// Image ids a workspace's notes refer to (`image://<id>`).
export const referencedImageIds = (notes: NotesContent): string[] => {
    const ids = new Set<string>();
    Object.values(notes).forEach(content => {
        for (const match of content.matchAll(/image:\/\/([\w-]+)/g)) ids.add(match[1]);
    });
    return [...ids];
};

// A short label for where a backup came from, e.g. "Mac · Chrome".
export const deviceLabel = (): string => {
    const ua = navigator.userAgent;
    const os = /iPhone/.test(ua) ? 'iPhone'
        : /iPad/.test(ua) ? 'iPad'
        : /Android/.test(ua) ? 'Android'
        : /Mac OS X/.test(ua) ? 'Mac'
        : /Windows/.test(ua) ? 'Windows'
        : /Linux/.test(ua) ? 'Linux'
        : '';
    const browser = /Edg\//.test(ua) ? 'Edge'
        : /Firefox\//.test(ua) ? 'Firefox'
        : /Chrome\//.test(ua) ? 'Chrome'
        : /Safari\//.test(ua) ? 'Safari'
        : '';
    return [os, browser].filter(Boolean).join(' · ') || 'Browser';
};
