// Earlier versions of each note, so an accidental overwrite (pasting one
// note over another, deleting a section by mistake) can be undone after the
// editor's own undo history is gone: it only lives in memory and is reset
// on every note switch and page reload. Kept in IndexedDB, apart from the
// notes themselves, and pruned to the most recent MAX_VERSIONS_PER_NOTE per
// note. Images are not copied: a version keeps its `image://<id>`
// references, and the image garbage collector (see useFileSystem) keeps any
// image a stored version still uses.

import { isSavingStopped } from './localData';

const DB_NAME = 'mind-map-note-versions';
const STORE_NAME = 'versions';
const DB_VERSION = 1;
const NOTE_INDEX = 'noteId';

export const MAX_VERSIONS_PER_NOTE = 20;

export interface NoteVersion {
    id: number;
    noteId: string;
    savedAt: number;
    content: string;
}

const isAvailable = (): boolean => typeof indexedDB !== 'undefined';

const openDb = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                const store = db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
                store.createIndex(NOTE_INDEX, 'noteId');
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

const IMAGE_REFERENCE_REGEX = /!\[.*?\]\(image:\/\/(.*?)\)/g;

// Image ids that some stored version still references; null until the
// first read finishes. Kept in memory because image garbage collection runs
// synchronously and can't wait on IndexedDB.
let versionImageIds: Set<string> | null = isAvailable() ? null : new Set();

export const getVersionImageIds = (): Set<string> | null => versionImageIds;

const refreshVersionImageIds = async (db: IDBDatabase): Promise<void> => {
    const ids = new Set<string>();
    await new Promise<void>((resolve, reject) => {
        const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).openCursor();
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) {
                resolve();
                return;
            }
            for (const match of (cursor.value as NoteVersion).content.matchAll(IMAGE_REFERENCE_REGEX)) ids.add(match[1]);
            cursor.continue();
        };
        request.onerror = () => reject(request.error);
    });
    versionImageIds = ids;
};

const withDb = async <T>(work: (db: IDBDatabase) => Promise<T>): Promise<T> => {
    const db = await openDb();
    try {
        return await work(db);
    } finally {
        db.close();
    }
};

const getVersionsForNote = (db: IDBDatabase, noteId: string): Promise<NoteVersion[]> =>
    new Promise((resolve, reject) => {
        const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).index(NOTE_INDEX).getAll(noteId);
        request.onsuccess = () => resolve((request.result as NoteVersion[]).sort((a, b) => b.savedAt - a.savedAt));
        request.onerror = () => reject(request.error);
    });

const deleteIds = (db: IDBDatabase, ids: number[]): Promise<void> =>
    new Promise((resolve, reject) => {
        if (ids.length === 0) {
            resolve();
            return;
        }
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        ids.forEach(id => store.delete(id));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });

// Reads which images stored versions use, so garbage collection can start
// keeping them. Called once at startup.
export const loadVersionImageIds = async (): Promise<void> => {
    if (!isAvailable()) return;
    await withDb(refreshVersionImageIds);
};

export const listNoteVersions = async (noteId: string): Promise<NoteVersion[]> => {
    if (!isAvailable()) return [];
    return withDb(db => getVersionsForNote(db, noteId));
};

// Saves `content` as a version of the note, unless it is the same as the
// newest one, then drops the oldest beyond the limit.
export const saveNoteVersion = async (noteId: string, content: string): Promise<void> => {
    if (!isAvailable() || isSavingStopped()) return;
    await withDb(async db => {
        const existing = await getVersionsForNote(db, noteId);
        if (existing[0]?.content === content) return;
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).add({ noteId, savedAt: Date.now(), content });
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
        await deleteIds(db, existing.slice(MAX_VERSIONS_PER_NOTE - 1).map(version => version.id));
        await refreshVersionImageIds(db);
    });
};

export const deleteNoteVersions = async (noteIds: string[]): Promise<void> => {
    if (!isAvailable() || noteIds.length === 0) return;
    await withDb(async db => {
        for (const noteId of noteIds) {
            await deleteIds(db, (await getVersionsForNote(db, noteId)).map(version => version.id));
        }
        await refreshVersionImageIds(db);
    });
};
