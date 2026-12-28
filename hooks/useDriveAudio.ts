import { useCallback, useEffect, useRef, useState } from 'react';
import type { CloudUser } from '../services/cloudSync';
import { isSavingStopped } from '../services/localData';
import {
    currentToken, downloadDriveAudio, DriveAudio, DriveError, DriveErrorCode, forgetToken, listDriveAudio,
    loadGoogleScript, renewPermission, requestPermission, trashDriveAudio, unlinkDrive, uploadDriveAudio,
} from '../services/googleDrive';
import { extensionForMimeType } from '../services/groqTranscriptionService';
import { getVoiceRecording, getVoiceRecordingSummaries, onVoiceRecordingsDeleted, VoiceRecordingSummary } from '../services/voiceRecordingStorage';
import { sanitizeFilename } from '../utils/downloadBlob';

const STATE_KEY = 'mind-map-drive';

interface SavedState {
    userId: string;
    // Where this device's audio goes; undefined until the user has chosen.
    choice?: 'drive' | 'browser';
    email?: string;
    // Recordings last seen in Drive, for when it can't be asked.
    saved: string[];
    // Notes whose recordings were deleted here but maybe not in Drive yet.
    deletes: string[];
}

const readState = (userId: string): SavedState => {
    try {
        const state = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as SavedState | null;
        if (state?.userId === userId) return state;
    } catch { /* starts over */ }
    return { userId, saved: [], deletes: [] };
};

const keyOf = (recording: { noteId: string; createdAt: number }) => `${recording.noteId}:${recording.createdAt}`;

export type DriveStatus =
    | 'undecided'
    | 'browser'     // the user keeps audio in this browser only
    | 'reconnect'   // linked, but Google's permission has run out
    | 'ready'
    | 'working'
    | 'error';

interface UseDriveAudioOptions {
    user: CloudUser;
    // null while the device's recordings are still being read.
    recordings: VoiceRecordingSummary[] | null;
    getNoteTitle: (noteId: string) => string | undefined;
}

// Backs up this device's voice recordings to the user's own Google Drive,
// once they link it, and reaches the ones made on other devices.
export const useDriveAudio = ({ user, recordings, getNoteTitle }: UseDriveAudioOptions) => {
    const userId = user.id;
    const [state, setState] = useState<SavedState>(() => readState(userId));
    // Taken to be so until Google or the server says otherwise.
    const [connected, setConnected] = useState(() => state.choice === 'drive');
    // Whether the account is linked already isn't known yet.
    const [checking, setChecking] = useState(!state.choice);
    const [working, setWorking] = useState(false);
    const [error, setError] = useState<DriveErrorCode | null>(null);
    const [files, setFiles] = useState<DriveAudio[]>([]);
    const filesRef = useRef(files);
    filesRef.current = files;
    const getNoteTitleRef = useRef(getNoteTitle);
    getNoteTitleRef.current = getNoteTitle;

    const update = useCallback((change: (state: SavedState) => Partial<SavedState>) => {
        const current = readState(userId);
        const next = { ...current, ...change(current) };
        if (!isSavingStopped()) {
            try { localStorage.setItem(STATE_KEY, JSON.stringify(next)); } catch { /* storage full */ }
        }
        setState(next);
    }, [userId]);

    const fail = useCallback((reason: unknown) => {
        const code = reason instanceof DriveError ? reason.code : 'failed';
        if (code === 'expired') setConnected(false);
        else {
            console.warn('Google Drive:', reason);
            setError(code);
        }
    }, []);

    const syncOnce = useCallback(async () => {
        let known = await listDriveAudio(userId);
        const publish = () => {
            setFiles(known);
            update(() => ({ saved: known.filter(file => !file.trashed).map(file => `${file.noteId}:${file.recordedAt}`) }));
        };
        const deletes = readState(userId).deletes;
        for (const file of known.filter(file => !file.trashed && deletes.includes(file.noteId))) {
            await trashDriveAudio(userId, file.fileId);
            known = known.map(other => (other === file ? { ...file, trashed: true } : other));
        }
        update(current => ({ deletes: current.deletes.filter(noteId => !deletes.includes(noteId)) }));
        publish();

        for (const summary of await getVoiceRecordingSummaries()) {
            if (!summary.hasAudio || known.some(file => file.noteId === summary.noteId && file.recordedAt === summary.createdAt)) continue;
            // Unlinked, or signed out, since this started.
            if (isSavingStopped() || readState(userId).choice !== 'drive') return;
            const recording = await getVoiceRecording(summary.noteId);
            if (!recording) continue;
            const type = recording.segments[0]?.type || 'audio/webm';
            const day = new Date(recording.createdAt).toLocaleDateString('sv-SE');
            const title = sanitizeFilename(getNoteTitleRef.current(summary.noteId) || 'voice-note');
            const file = await uploadDriveAudio(userId, {
                noteId: summary.noteId,
                recordedAt: summary.createdAt,
                name: `${day} ${title}.${extensionForMimeType(type)}`,
                blob: new Blob(recording.segments, { type }),
            });
            known = [...known, file];
            publish();
        }
    }, [userId, update]);

    const runningRef = useRef<Promise<void> | null>(null);
    const againRef = useRef(false);
    // Brings Drive up to date with this device; resolves when done or failed.
    const sync = useCallback((): Promise<void> => {
        if (readState(userId).choice !== 'drive') return Promise.resolve();
        againRef.current = true;
        runningRef.current ??= (async () => {
            setWorking(true);
            try {
                while (againRef.current) {
                    againRef.current = false;
                    // One tab at a time, or both would upload the same file.
                    if (navigator.locks) await navigator.locks.request('mind-map-drive', syncOnce);
                    else await syncOnce();
                }
                setConnected(true);
                setError(null);
            } catch (reason) {
                fail(reason);
            } finally {
                runningRef.current = null;
                setWorking(false);
            }
        })();
        return runningRef.current;
    }, [userId, syncOnce, fail]);

    // A device new to the account uses the link made on another.
    useEffect(() => {
        if (readState(userId).choice) return;
        renewPermission(userId)
            .then(email => {
                if (email === null || readState(userId).choice) return;
                update(() => ({ choice: 'drive', email }));
                setConnected(true);
            })
            .catch(reason => console.warn('Google Drive:', reason))
            .finally(() => setChecking(false));
    }, [userId, update]);

    // At startup, and whenever a recording is added.
    const audioKey = (recordings ?? []).filter(recording => recording.hasAudio).map(keyOf).join();
    useEffect(() => {
        if (recordings !== null && connected) void sync();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [recordings === null, audioKey, connected, sync]);

    useEffect(() => {
        const retry = () => { if (document.visibilityState === 'visible') void sync(); };
        window.addEventListener('online', retry);
        document.addEventListener('visibilitychange', retry);
        const stopListening = onVoiceRecordingsDeleted(noteIds => {
            if (readState(userId).choice !== 'drive') return;
            update(current => ({ deletes: [...new Set([...current.deletes, ...noteIds])] }));
            void sync();
        });
        return () => {
            window.removeEventListener('online', retry);
            document.removeEventListener('visibilitychange', retry);
            stopListening();
        };
    }, [userId, sync, update]);

    useEffect(() => {
        const token = connected ? currentToken(userId) : null;
        if (!token) return;
        // Renews it, or finds that it has to be asked for again.
        const timer = setTimeout(() => { void sync(); }, token.expiresAt - Date.now());
        return () => clearTimeout(timer);
    }, [connected, userId, sync]);

    // Found out ahead of the click: linked already, on another device.
    const linkedEmailRef = useRef<string | null>(null);
    const authorize = useCallback(async () => {
        // An email account's address may not be a Google one, so it's only
        // suggested when its photo shows it is.
        const hint = readState(userId).email || (/googleusercontent\.com/.test(user.image) ? user.email : undefined);
        const email = linkedEmailRef.current !== null && currentToken(userId) ? linkedEmailRef.current : await requestPermission(userId, hint);
        update(() => ({ choice: 'drive', email }));
        setError(null);
        setConnected(true);
    }, [userId, user.image, user.email, update]);

    // Links Drive, or renews the permission. Call it from a click.
    const connect = useCallback(async (): Promise<boolean> => {
        try {
            await authorize();
            void sync();
            return true;
        } catch (reason) {
            fail(reason);
            return false;
        }
    }, [authorize, sync, fail]);

    // For the whole account, if it was linked.
    const keepInBrowser = useCallback(async () => {
        try {
            if (readState(userId).choice === 'drive') await unlinkDrive();
        } catch (reason) {
            fail(reason);
            return;
        }
        forgetToken();
        linkedEmailRef.current = null;
        setConnected(false);
        setError(null);
        setFiles([]);
        update(() => ({ choice: 'browser' }));
    }, [userId, update, fail]);

    // Audio made on another device. Call it from a click: it may have to
    // ask Google again first.
    const getAudio = useCallback(async (recording: VoiceRecordingSummary): Promise<Blob | null> => {
        try {
            if (!connected) await authorize();
            const find = () => filesRef.current.find(file => !file.trashed && file.noteId === recording.noteId && file.recordedAt === recording.createdAt);
            let file = find();
            if (!file) {
                const listed = await listDriveAudio(userId);
                filesRef.current = listed;
                setFiles(listed);
                file = find();
            }
            return file ? await downloadDriveAudio(userId, file.fileId) : null;
        } catch (reason) {
            fail(reason);
            return null;
        }
    }, [userId, connected, authorize, fail]);

    // As last recorded, so it's right straight after a sync too.
    const isSaved = useCallback((recording: VoiceRecordingSummary) => {
        const current = readState(userId);
        return current.choice === 'drive' && current.saved.includes(keyOf(recording));
    }, [userId]);

    // Whether Drive has all of this device's audio, and its deletions too.
    const isUpToDate = useCallback((all: VoiceRecordingSummary[]) => (
        readState(userId).deletes.length === 0 && all.every(recording => !recording.hasAudio || isSaved(recording))
    ), [userId, isSaved]);

    const status: DriveStatus = !state.choice ? 'undecided'
        : state.choice === 'browser' ? 'browser'
        : !connected ? 'reconnect'
        : working ? 'working'
        : error ? 'error' : 'ready';

    // Ready for a click on "link": Google's script, and whether the server
    // keeps links, are both needed the moment it comes.
    const prepare = useCallback(async () => {
        await Promise.all([loadGoogleScript(), renewPermission(userId).then(email => { linkedEmailRef.current = email; }).catch(() => { /* asks Google instead */ })]);
    }, [userId]);

    return {
        status,
        checking,
        email: state.email ?? '',
        error,
        clearError: () => setError(null),
        unsavedCount: (recordings ?? []).filter(recording => recording.hasAudio && !(state.choice === 'drive' && state.saved.includes(keyOf(recording)))).length,
        prepare,
        connect,
        keepInBrowser,
        sync,
        getAudio,
        isSaved,
        isUpToDate,
    };
};
export type DriveAudioControls = ReturnType<typeof useDriveAudio>;
