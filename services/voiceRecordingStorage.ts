// Persists the raw audio segments and transcript behind each generated
// voice note, keyed by the note's own ID. Deliberately IndexedDB, not
// localStorage: localStorage is a synchronous, string-only, ~5-10MB-per-
// origin store — completely the wrong tool for potentially many megabytes
// of audio Blobs across possibly many notes. IndexedDB natively stores
// Blobs (no base64 inflation) and its quota is typically hundreds of MB to
// low GB, tracking available disk space.

import { isSavingStopped } from './localData';

const DB_NAME = 'mind-map-voice-recordings';
const STORE_NAME = 'recordings';
const DB_VERSION = 1;

export interface StoredVoiceRecording {
    noteId: string;
    createdAt: number;
    transcript: string;
    // Optional because recordings saved before this field existed simply
    // don't have it — consumers must fall back to `transcript`.
    timestampedTranscript?: string;
    segments: Blob[];
    totalBytes: number;
}

const isIndexedDbAvailable = (): boolean => typeof indexedDB !== 'undefined';

const openDb = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'noteId' });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
};

// Runs a single transaction against the store and resolves once it commits,
// closing the connection afterward — simpler to reason about than juggling
// a long-lived shared connection for a store this lightly used.
const runTransaction = async <T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> => {
    const db = await openDb();
    try {
        return await new Promise<T | undefined>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, mode);
            const store = tx.objectStore(STORE_NAME);
            const request = work(store);
            tx.onerror = () => reject(tx.error);
            tx.oncomplete = () => resolve(request ? (request as IDBRequest<T>).result : undefined);
        });
    } finally {
        db.close();
    }
};

export const saveVoiceRecording = async (noteId: string, transcript: string, timestampedTranscript: string, segments: Blob[]): Promise<void> => {
    if (!isIndexedDbAvailable()) return;
    const totalBytes = segments.reduce((sum, segment) => sum + segment.size, 0) + new Blob([transcript]).size + new Blob([timestampedTranscript]).size;
    const record: StoredVoiceRecording = { noteId, createdAt: Date.now(), transcript, timestampedTranscript, segments, totalBytes };
    await runTransaction('readwrite', store => store.put(record));
};

// Stores a recording as given, keeping its createdAt: used for a transcript
// downloaded from the cloud backup, which comes without audio.
export const putVoiceRecording = async (record: StoredVoiceRecording): Promise<void> => {
    if (!isIndexedDbAvailable() || isSavingStopped()) return;
    await runTransaction('readwrite', store => store.put(record));
};

// Told which recordings were deleted, so their cloud copies can be deleted
// too (see useTranscriptSync and useDriveAudio).
export type DeleteReason =
    | 'recording'       // the recording itself, by the user
    | 'note'            // its note was deleted for good
    | 'other-device';   // already deleted on another device
type DeleteListener = (noteIds: string[], reason: DeleteReason) => void;
const deleteListeners = new Set<DeleteListener>();
export const onVoiceRecordingsDeleted = (listener: DeleteListener): (() => void) => {
    deleteListeners.add(listener);
    return () => { deleteListeners.delete(listener); };
};

export const deleteVoiceRecording = async (noteId: string, reason: DeleteReason = 'recording'): Promise<void> => {
    if (!isIndexedDbAvailable()) return;
    await runTransaction('readwrite', store => store.delete(noteId));
    deleteListeners.forEach(listener => listener([noteId], reason));
};

export const clearAllVoiceRecordings = async (): Promise<void> => {
    if (!isIndexedDbAvailable()) return;
    const noteIds = (await runTransaction<IDBValidKey[]>('readonly', store => store.getAllKeys())) ?? [];
    await runTransaction('readwrite', store => store.clear());
    deleteListeners.forEach(listener => listener(noteIds.map(String), 'recording'));
};

export const getVoiceRecording = async (noteId: string): Promise<StoredVoiceRecording | undefined> => {
    if (!isIndexedDbAvailable()) return undefined;
    return runTransaction('readonly', store => store.get(noteId));
};

// What the recordings list shows for each recording. A full record holds the
// whole transcript (tens of thousands of characters for a long recording)
// twice over; putting every one of those on screen at once, even clamped to
// three lines, made opening the list take a second or more with many
// recordings. The full record is read only when it is downloaded.
export interface VoiceRecordingSummary {
    noteId: string;
    createdAt: number;
    totalBytes: number;
    transcriptPreview: string;
    // A note regenerated from an earlier transcript keeps no audio of its own.
    hasAudio: boolean;
}

// About what three clamped lines of the narrow sidebar can show.
const TRANSCRIPT_PREVIEW_CHARS = 150;

// Every stored recording's summary, newest first, read in one pass.
export const getVoiceRecordingSummaries = async (): Promise<VoiceRecordingSummary[]> => {
    if (!isIndexedDbAvailable()) return [];
    const db = await openDb();
    try {
        const summaries = await new Promise<VoiceRecordingSummary[]>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const cursorRequest = tx.objectStore(STORE_NAME).openCursor();
            const list: VoiceRecordingSummary[] = [];
            cursorRequest.onsuccess = () => {
                const cursor = cursorRequest.result;
                if (!cursor) {
                    resolve(list);
                    return;
                }
                const record = cursor.value as StoredVoiceRecording;
                list.push({
                    noteId: record.noteId,
                    createdAt: record.createdAt,
                    totalBytes: record.totalBytes ?? 0,
                    transcriptPreview: (record.transcript ?? '').slice(0, TRANSCRIPT_PREVIEW_CHARS),
                    hasAudio: (record.segments ?? []).some(segment => segment.size > 0),
                });
                cursor.continue();
            };
            cursorRequest.onerror = () => reject(cursorRequest.error);
        });
        return summaries.sort((a, b) => b.createdAt - a.createdAt);
    } finally {
        db.close();
    }
};
