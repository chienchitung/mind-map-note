// Voice recordings' audio, kept in the user's own Google Drive. Plain
// browser calls: Google's sign-in script for permission, then the Drive API.
// The drive.file permission reaches only files this app created.
import { isSavingStopped, onDeviceCleared } from './localData';

// Public, not a secret: the same OAuth client that signing in uses.
const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)
    || '899813876194-jvgh1ekpgo63gsj6oqvt9kuao9cqvksl.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_NAME = 'MindMapNote 錄音';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
// Google's permission lasts about an hour; kept that long, so closing the
// page doesn't end it early.
const TOKEN_KEY = 'mind-map-drive-token';

export type DriveErrorCode = 'expired' | 'closed' | 'popupBlocked' | 'denied' | 'full' | 'notEnabled' | 'failed';
export class DriveError extends Error {
    constructor(public code: DriveErrorCode, detail = '') {
        super(`Google Drive: ${code}${detail ? ` (${detail})` : ''}`);
        this.name = 'DriveError';
    }
}

interface TokenResponse { access_token?: string; expires_in?: number | string; scope?: string; error?: string }
interface GoogleIdentity {
    accounts: { oauth2: { initTokenClient: (config: {
        client_id: string; scope: string; login_hint?: string; prompt?: string;
        callback: (response: TokenResponse) => void;
        error_callback: (error: { type: string }) => void;
    }) => { requestAccessToken: () => void } } };
}
const identity = () => (window as unknown as { google?: GoogleIdentity }).google?.accounts?.oauth2;

let scriptPromise: Promise<void> | null = null;
// Loaded ahead of the click where possible: a browser may block the
// permission window if it opens long after the click.
export const loadGoogleScript = (): Promise<void> => {
    if (identity()) return Promise.resolve();
    scriptPromise ??= new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = SCRIPT_URL;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => {
            scriptPromise = null;
            script.remove();
            reject(new DriveError('failed', 'script'));
        };
        document.head.appendChild(script);
    });
    return scriptPromise;
};

interface Token { userId: string; value: string; expiresAt: number }
export const forgetToken = () => {
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* unavailable */ }
};
onDeviceCleared(forgetToken);

export const currentToken = (userId: string): Token | null => {
    try {
        const token = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null;
        return token && token.userId === userId && token.expiresAt > Date.now() ? token : null;
    } catch {
        return null;
    }
};

// Opens Google's window. Call it from a click.
export const requestPermission = async (userId: string, loginHint?: string): Promise<void> => {
    if (!identity()) await loadGoogleScript();
    const oauth = identity();
    if (!oauth) throw new DriveError('failed', 'script');
    const response = await new Promise<TokenResponse>((resolve, reject) => {
        oauth.initTokenClient({
            client_id: CLIENT_ID,
            scope: SCOPE,
            login_hint: loginHint,
            prompt: '',
            callback: resolve,
            error_callback: error => reject(new DriveError(error.type === 'popup_failed_to_open' ? 'popupBlocked' : 'closed', error.type)),
        }).requestAccessToken();
    });
    // The user can leave the Drive box unticked and still press Continue.
    if (response.error || !response.access_token || !response.scope?.split(' ').includes(SCOPE)) {
        throw new DriveError('denied', response.error);
    }
    if (isSavingStopped()) throw new DriveError('failed');
    const token: Token = {
        userId,
        value: response.access_token,
        expiresAt: Date.now() + (Number(response.expires_in) || 3600) * 1000 - 60_000,
    };
    localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
};

const call = async (userId: string, url: string, init: RequestInit = {}): Promise<Response> => {
    const token = currentToken(userId);
    if (!token) throw new DriveError('expired');
    const response = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token.value}` } });
    if (response.ok) return response;
    if (response.status === 401) {
        forgetToken();
        throw new DriveError('expired');
    }
    const body = await response.text();
    if (/storageQuotaExceeded/.test(body)) throw new DriveError('full');
    if (/accessNotConfigured|SERVICE_DISABLED/.test(body)) throw new DriveError('notEnabled');
    throw new DriveError('failed', String(response.status));
};
const json = (body: unknown): RequestInit => ({ headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(body) });

export const getDriveEmail = async (userId: string): Promise<string> => {
    const response = await call(userId, `${API}/about?fields=user(emailAddress)`);
    return ((await response.json()) as { user?: { emailAddress?: string } }).user?.emailAddress ?? '';
};

export interface DriveAudio {
    fileId: string;
    noteId: string;
    recordedAt: number;
    // In Drive's trash: deleted on purpose, so it isn't uploaded again.
    trashed: boolean;
}

interface DriveFile { id: string; size?: string; trashed?: boolean; appProperties?: Record<string, string> }
const listFiles = async (userId: string, query: string): Promise<DriveFile[]> => {
    const files: DriveFile[] = [];
    let pageToken = '';
    do {
        const params = new URLSearchParams({ q: query, pageSize: '1000', fields: 'nextPageToken,files(id,size,trashed,appProperties)' });
        if (pageToken) params.set('pageToken', pageToken);
        const page = (await (await call(userId, `${API}/files?${params}`)).json()) as { files?: DriveFile[]; nextPageToken?: string };
        files.push(...(page.files ?? []));
        pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return files;
};

export const listDriveAudio = async (userId: string): Promise<DriveAudio[]> =>
    (await listFiles(userId, `appProperties has { key='mmnOwner' and value='${userId.replace(/['\\]/g, '\\$&')}' }`)).map(file => ({
        fileId: file.id,
        noteId: file.appProperties?.mmnNote ?? '',
        recordedAt: Number(file.appProperties?.mmnRecordedAt),
        trashed: Boolean(file.trashed),
    }));

const getFolder = async (userId: string): Promise<string> => {
    const [existing] = await listFiles(userId, "appProperties has { key='mmnKind' and value='folder' } and trashed = false");
    if (existing) return existing.id;
    const response = await call(userId, `${API}/files?fields=id`, {
        method: 'POST', ...json({ name: FOLDER_NAME, mimeType: FOLDER_MIME, appProperties: { mmnKind: 'folder' } }),
    });
    return ((await response.json()) as DriveFile).id;
};

export const uploadDriveAudio = async (userId: string, audio: { noteId: string; recordedAt: number; name: string; blob: Blob }): Promise<DriveAudio> => {
    const folder = await getFolder(userId);
    const start = await call(userId, `${UPLOAD_API}/files?uploadType=resumable&fields=id,size`, {
        method: 'POST',
        ...json({
            name: audio.name,
            parents: [folder],
            appProperties: { mmnOwner: userId, mmnNote: audio.noteId, mmnRecordedAt: String(audio.recordedAt) },
        }),
    });
    const location = start.headers.get('Location');
    if (!location) throw new DriveError('failed', 'no upload address');
    const file = (await (await call(userId, location, { method: 'PUT', body: audio.blob })).json()) as DriveFile;
    // Only a complete copy counts: signing out relies on it.
    if (Number(file.size) !== audio.blob.size) throw new DriveError('failed', 'incomplete upload');
    return { fileId: file.id, noteId: audio.noteId, recordedAt: audio.recordedAt, trashed: false };
};

export const downloadDriveAudio = async (userId: string, fileId: string): Promise<Blob> =>
    (await call(userId, `${API}/files/${fileId}?alt=media`)).blob();

// To Drive's trash, where it can be recovered for 30 days.
export const trashDriveAudio = async (userId: string, fileId: string): Promise<void> => {
    await call(userId, `${API}/files/${fileId}?fields=id`, { method: 'PATCH', ...json({ trashed: true }) });
};
