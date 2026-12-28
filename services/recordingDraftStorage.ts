// A copy of the recording being made, saved piece by piece, so that a closed
// tab, a crash or a dead battery costs its last seconds and not all of it.
// Removed once its note and audio are saved (see useVoiceNotePipeline.ts).
import { isSavingStopped } from './localData';

const DB_NAME = 'mind-map-recording-drafts';
const DRAFTS = 'drafts';
const PIECES = 'pieces';
// The tab a draft belongs to holds this lock with the draft's id. The browser
// lets go of it however the tab ends, which is what makes a draft unfinished.
const LOCK_PREFIX = 'mind-map-recording-draft-';

export interface RecordingDraft {
    id: string;
    startedAt: number;
    seconds: number;
    mimeType: string;
}

export interface DraftHolder {
    add: (piece: Blob, seconds: number) => void;
    // Removes the draft: its note is saved, or the user threw it away.
    discard: () => Promise<void>;
    // Leaves the draft to be offered again.
    release: () => void;
}

const isAvailable = () => typeof indexedDB !== 'undefined';

const inTransaction = async <T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(DRAFTS, { keyPath: 'id' });
            request.result.createObjectStore(PIECES);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    try {
        return await new Promise<T | undefined>((resolve, reject) => {
            const tx = db.transaction([DRAFTS, PIECES], mode);
            const request = work(tx);
            tx.oncomplete = () => resolve(request ? request.result : undefined);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
};
const piecesOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);

const listeners = new Set<() => void>();
export const onDraftsChanged = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};
const notify = () => listeners.forEach(listener => listener());

export const deleteDraft = async (id: string): Promise<void> => {
    if (!isAvailable()) return;
    await inTransaction('readwrite', tx => {
        tx.objectStore(DRAFTS).delete(id);
        tx.objectStore(PIECES).delete(piecesOf(id));
    });
    notify();
};

const holdLock = (id: string): (() => void) => {
    let letGo = () => {};
    const held = new Promise<void>(resolve => { letGo = resolve; });
    navigator.locks?.request(LOCK_PREFIX + id, () => held).catch(() => {});
    return letGo;
};

// `mimeType` for a recording that starts now; without it, a draft from before.
export const holdDraft = (id: string, mimeType?: string): DraftHolder => {
    const letGo = holdLock(id);
    const startedAt = Date.now();
    let isClosed = false;
    let isFull = false;
    let count = 0;
    // One after another: a gap would make everything after it unplayable.
    let queue: Promise<void> = Promise.resolve();
    return {
        add: (piece, seconds) => {
            if (!mimeType || isClosed || !isAvailable()) return;
            queue = queue.then(async () => {
                if (isFull || isSavingStopped()) return;
                await inTransaction('readwrite', tx => {
                    tx.objectStore(DRAFTS).put({ id, startedAt, seconds, mimeType } satisfies RecordingDraft);
                    tx.objectStore(PIECES).put(piece, [id, count]);
                });
                count += 1;
            }).catch(error => {
                // Out of space, most likely. What is saved so far still plays.
                isFull = true;
                console.warn('Could not save the recording as it goes:', error);
            });
        },
        discard: async () => {
            if (isClosed) return;
            isClosed = true;
            await queue;
            await deleteDraft(id).catch(error => console.warn('Could not remove the recording draft:', error));
            letGo();
        },
        release: () => {
            if (isClosed) return;
            isClosed = true;
            void queue.then(() => {
                letGo();
                // The browser frees the lock a moment later.
                setTimeout(notify, 100);
            });
        },
    };
};

// Drafts no tab is working on, oldest first.
export const getUnfinishedDrafts = async (): Promise<RecordingDraft[]> => {
    if (!isAvailable() || isSavingStopped()) return [];
    const drafts = await inTransaction<RecordingDraft[]>('readonly', tx => tx.objectStore(DRAFTS).getAll()) ?? [];
    if (drafts.length === 0) return [];
    const { held = [] } = await navigator.locks?.query() ?? {};
    const inUse = new Set(held.map(lock => lock.name));
    return drafts.filter(draft => !inUse.has(LOCK_PREFIX + draft.id)).sort((a, b) => a.startedAt - b.startedAt);
};

export const readDraftAudio = async (draft: RecordingDraft): Promise<Blob> => {
    const pieces = await inTransaction<Blob[]>('readonly', tx => tx.objectStore(PIECES).getAll(piecesOf(draft.id)));
    return new Blob(pieces ?? [], { type: draft.mimeType });
};
