// hooks/useFileSystem.ts
import { isSavingStopped } from '../services/localData';
import { useState, useCallback, useEffect, useRef } from 'react';
import { FileSystemTree, NotesContent, FileSystemNode, Images } from '../types';
import { deleteVoiceRecording } from '../services/voiceRecordingStorage';
import { deleteNoteVersions, getVersionImageIds, loadVersionImageIds, saveNoteVersion } from '../services/noteVersionStorage';
import { isImageStorageAvailable, loadAllImages, saveImageChanges } from '../services/imageStorage';
// A plain (non-hook) translator is used throughout this file rather than
// useTranslation() — getInitialFileSystem in particular runs inside a lazy
// useState initializer, outside the normal component render where hooks are
// allowed to be called, and the rest (createNode, flushToStorage) are
// useCallback-memoized with empty deps; translate() reads the current
// language fresh from localStorage on every call, so it's always correct
// without needing to be added as a dependency anywhere.
import { translate } from '../i18n/translations';

const TREE_STORAGE_KEY = 'mind-map-file-tree';
const NOTES_STORAGE_KEY = 'mind-map-notes-content';
const IMAGES_STORAGE_KEY = 'mind-map-images';

const generateId = () => `id_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

// Nodes saved before timestamps existed get them filled in: ids embed their
// creation time (see generateId), and the last update is unknown, so it
// starts out equal to the creation time.
const withTimestamps = (tree: FileSystemTree): FileSystemTree => {
    if (Object.values(tree).every(node => node.createdAt !== undefined)) return tree;
    const fallback = Date.now();
    const migrated: FileSystemTree = {};
    Object.values(tree).forEach(node => {
        const fromId = Number(/^id_(\d{12,})_/.exec(node.id)?.[1]);
        const createdAt = node.createdAt ?? (Number.isFinite(fromId) && fromId > 0 ? fromId : fallback);
        migrated[node.id] = { ...node, createdAt, updatedAt: node.updatedAt ?? createdAt };
    });
    return migrated;
};

const touch = (tree: FileSystemTree, nodeId: string): FileSystemTree =>
    tree[nodeId] ? { ...tree, [nodeId]: { ...tree[nodeId], updatedAt: Date.now() } } : tree;

// Writes to localStorage are debounced by this many ms so rapid successive
// edits (typing, dragging nodes, etc.) don't serialize the whole workspace
// — including any base64 images — on every single state change.
const PERSIST_DEBOUNCE_MS = 400;

// How long a trashed node sticks around before it's purged for good.
const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

// Matches `![alt](image://<id>)` references embedded in note markdown.
const IMAGE_REFERENCE_REGEX = /!\[.*?\]\(image:\/\/(.*?)\)/g;

const extractReferencedImageIds = (content: string): string[] => {
    const ids: string[] = [];
    const regex = new RegExp(IMAGE_REFERENCE_REGEX);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null) {
        ids.push(match[1]);
    }
    return ids;
};

// Removes any image no longer referenced by any note's content. Previously
// this only ran when a whole note was deleted, so an image orphaned by a
// regular edit — deleting just the image line, or undoing a paste — never
// got cleaned up and sat in storage forever. Returns the same `images`
// reference when nothing changed, so callers can skip an update.
const garbageCollectImages = (notes: NotesContent, images: Images): Images => {
    if (Object.keys(images).length === 0) return images;
    // Images a saved note version still uses are kept, so restoring that
    // version brings its pictures back too. Until the versions have been
    // read, nothing is collected.
    const versionImageIds = getVersionImageIds();
    if (!versionImageIds) return images;
    const stillReferenced = new Set<string>(versionImageIds);
    Object.keys(notes).forEach(id => {
        extractReferencedImageIds(notes[id]).forEach(imageId => stillReferenced.add(imageId));
    });
    const orphanedIds = Object.keys(images).filter(id => !stillReferenced.has(id));
    if (orphanedIds.length === 0) return images;
    const newImages = { ...images };
    orphanedIds.forEach(id => delete newImages[id]);
    return newImages;
};

// Permanently removes one or more subtrees (each root plus every
// descendant) from a state snapshot: drops them from tree/notes, cleans up
// any voice recording saved against them, detaches each root from its
// parent's childrenIds (a no-op if it was already detached, as a trashed
// node already is), and garbage-collects any image left orphaned by the
// removed notes. Shared by permanentlyDeleteNode (an explicit "delete
// forever" from the trash) and the on-load expired-trash sweep.
const purgeNodesFromState = (
    state: { tree: FileSystemTree; notes: NotesContent; images: Images },
    rootIds: string[]
): { tree: FileSystemTree; notes: NotesContent; images: Images } => {
    const newTree = { ...state.tree };
    const newNotes = { ...state.notes };

    const nodesToDelete = new Set<string>();
    const queue = [...rootIds];
    while (queue.length > 0) {
        const currentId = queue.shift()!;
        if (nodesToDelete.has(currentId)) continue;
        nodesToDelete.add(currentId);
        newTree[currentId]?.childrenIds.forEach(childId => queue.push(childId));
    }

    nodesToDelete.forEach(id => {
        delete newTree[id];
        if (id in newNotes) {
            delete newNotes[id];
        }
    });

    // Best-effort cleanup of any voice recording saved against a deleted
    // note — IndexedDB deletes on a missing key are silent no-ops.
    nodesToDelete.forEach(id => { void deleteVoiceRecording(id, 'note'); });
    void deleteNoteVersions([...nodesToDelete]).catch(error => console.warn('Failed to delete note versions:', error));

    rootIds.forEach(rootId => {
        const node = state.tree[rootId];
        if (node?.parentId && newTree[node.parentId]) {
            const parent = newTree[node.parentId];
            newTree[parent.id] = { ...parent, childrenIds: parent.childrenIds.filter(id => id !== rootId) };
        }
    });

    const newImages = garbageCollectImages(newNotes, state.images);
    return { tree: newTree, notes: newNotes, images: newImages };
};

// When to keep a note's previous content as a version before saving over
// it: when most of it is replaced at once (pasting over the note, deleting
// a large part) or when its last version is over ten minutes old. Small
// edits in between are covered by the editor's own undo.
const VERSION_INTERVAL_MS = 10 * 60 * 1000;
const REPLACED_SHARE_FOR_VERSION = 0.4;
const lastVersionAt = new Map<string, number>();

const shouldKeepVersion = (noteId: string, previous: string, next: string): boolean => {
    if (previous === next || previous.trim().length < 20) return false;
    const shorter = Math.min(previous.length, next.length);
    let start = 0;
    while (start < shorter && previous[start] === next[start]) start++;
    let end = 0;
    while (end < shorter - start && previous[previous.length - 1 - end] === next[next.length - 1 - end]) end++;
    const replaced = previous.length - start - end;
    if (replaced >= previous.length * REPLACED_SHARE_FOR_VERSION) return true;
    return Date.now() - (lastVersionAt.get(noteId) ?? 0) > VERSION_INTERVAL_MS;
};

const getInitialFileSystem = () => {
    const savedTree = localStorage.getItem(TREE_STORAGE_KEY);
    const savedNotes = localStorage.getItem(NOTES_STORAGE_KEY);
    const savedImages = localStorage.getItem(IMAGES_STORAGE_KEY);

    if (savedTree && savedNotes) {
        try {
            return {
                tree: withTimestamps(JSON.parse(savedTree) as FileSystemTree),
                notes: JSON.parse(savedNotes) as NotesContent,
                images: savedImages ? (JSON.parse(savedImages) as Images) : {},
            };
        } catch (error) {
            console.error("Failed to parse file system from localStorage", error);
        }
    }

    // Create a default initial state
    const rootId = 'root';
    const initialNoteId = generateId();
    
    const now = Date.now();
    const initialTree: FileSystemTree = {
        [rootId]: { id: rootId, name: 'Root', type: 'folder', parentId: null, childrenIds: [initialNoteId], createdAt: now, updatedAt: now },
        [initialNoteId]: { id: initialNoteId, name: translate('app.firstNoteName'), type: 'file', parentId: rootId, childrenIds: [], createdAt: now, updatedAt: now },
    };

    const initialNotes: NotesContent = {
        [initialNoteId]: translate('app.welcomeNote'),
    };
    
    return { tree: initialTree, notes: initialNotes, images: {} };
};

// Several tabs can have the app open, each holding the whole tree and all
// notes in memory and saving them as one value. Saving or adopting it whole
// made one tab's stale copy of a note overwrite what another tab had just
// saved to it. Instead, changes are merged per note (and per tree node):
// starting from what is stored now, only the entries this tab has changed
// since it last saved or adopted (`base`) are applied on top.
const mergeChanges = <T,>(
    stored: Record<string, T>,
    ours: Record<string, T>,
    base: Record<string, T>,
    same: (a: T | undefined, b: T | undefined) => boolean,
): Record<string, T> => {
    const merged = { ...stored };
    new Set([...Object.keys(ours), ...Object.keys(base)]).forEach(id => {
        if (same(ours[id], base[id])) return;
        if (id in ours) merged[id] = ours[id];
        else delete merged[id];
    });
    return merged;
};
const sameNote = (a: string | undefined, b: string | undefined) => a === b;
const sameNode = (a: FileSystemNode | undefined, b: FileSystemNode | undefined) =>
    a === b || JSON.stringify(a) === JSON.stringify(b);

export const useFileSystem = () => {
    const [{ tree, notes, images }, setState] = useState(getInitialFileSystem);
    // Surfaced to the UI so a full storage quota doesn't fail silently —
    // without this, edits keep "working" on screen but stop persisting,
    // and the user only finds out after losing them on the next reload.
    const [storageError, setStorageError] = useState<string | null>(null);

    // Keep a ref to the latest state so the unload flush (below) and the
    // debounce timer always write the most current data, not a stale closure.
    const latestStateRef = useRef({ tree, notes, images });
    useEffect(() => {
        latestStateRef.current = { tree, notes, images };
    });

    // What storage held when this tab last saved or adopted it: `base` is
    // that tree and notes as this tab holds them, `raw` the stored strings,
    // used to tell whether another tab has saved since.
    const syncBaseRef = useRef<{ tree: FileSystemTree; notes: NotesContent }>({ tree, notes });
    const syncRawRef = useRef<{ tree: string | null; notes: string | null }>({
        tree: localStorage.getItem(TREE_STORAGE_KEY),
        notes: localStorage.getItem(NOTES_STORAGE_KEY),
    });

    useEffect(() => {
        loadVersionImageIds().catch(error => console.warn('Failed to read note versions:', error));
    }, []);

    // Images go to IndexedDB (see services/imageStorage.ts), falling back to
    // localStorage only when IndexedDB is unavailable or fails to open.
    // `persistedImagesRef` is what IndexedDB is known to hold; it stays null
    // until the initial load finishes, and image saves wait until then so a
    // save can never treat not-yet-loaded images as deleted.
    const imagesInLocalStorageRef = useRef(!isImageStorageAvailable());
    const persistedImagesRef = useRef<Images | null>(null);

    const persistImageChanges = useCallback((images: Images) => {
        const previous = persistedImagesRef.current;
        if (!previous || previous === images) return;
        const put: Images = {};
        Object.keys(images).forEach(id => { if (previous[id] !== images[id]) put[id] = images[id]; });
        const remove = Object.keys(previous).filter(id => !(id in images));
        persistedImagesRef.current = images;
        saveImageChanges(put, remove).catch(error => {
            console.error('Failed to save images to IndexedDB', error);
            persistedImagesRef.current = previous;
            setStorageError(translate('app.storageSaveError'));
        });
    }, []);

    useEffect(() => {
        if (imagesInLocalStorageRef.current) return;
        let cancelled = false;
        (async () => {
            try {
                const stored = await loadAllImages();
                // One-time move of images saved by earlier versions; the old
                // key is only removed once the copy has been committed.
                const legacyRaw = localStorage.getItem(IMAGES_STORAGE_KEY);
                const legacy: Images = legacyRaw ? JSON.parse(legacyRaw) : {};
                const missing: Images = {};
                Object.keys(legacy).forEach(id => { if (!(id in stored)) missing[id] = legacy[id]; });
                await saveImageChanges(missing, []);
                localStorage.removeItem(IMAGES_STORAGE_KEY);
                if (cancelled) return;
                const persisted = { ...stored, ...missing };
                // Updated together, synchronously: a save that runs before
                // React renders the merge must see the loaded images too, or
                // its diff would read every one of them as deleted.
                latestStateRef.current = {
                    ...latestStateRef.current,
                    images: { ...persisted, ...latestStateRef.current.images },
                };
                persistedImagesRef.current = persisted;
                setState(prev => ({ ...prev, images: { ...persisted, ...prev.images } }));
            } catch (error) {
                console.error('Failed to load images from IndexedDB; keeping them in localStorage', error);
                imagesInLocalStorageRef.current = true;
            }
        })();
        return () => { cancelled = true; };
    }, []);

    const flushToStorage = useCallback(() => {
        if (isSavingStopped()) return;
        try {
            let { tree, notes } = latestStateRef.current;
            const { images } = latestStateRef.current;
            const storedTreeRaw = localStorage.getItem(TREE_STORAGE_KEY);
            const storedNotesRaw = localStorage.getItem(NOTES_STORAGE_KEY);
            // Another tab saved since: keep its entries, apply only ours.
            if (storedTreeRaw && storedNotesRaw
                && (storedTreeRaw !== syncRawRef.current.tree || storedNotesRaw !== syncRawRef.current.notes)) {
                const base = syncBaseRef.current;
                tree = mergeChanges(withTimestamps(JSON.parse(storedTreeRaw) as FileSystemTree), tree, base.tree, sameNode);
                notes = mergeChanges(JSON.parse(storedNotesRaw) as NotesContent, notes, base.notes, sameNote);
                latestStateRef.current = { ...latestStateRef.current, tree, notes };
                setState(prev => ({ ...prev, tree, notes }));
            }
            const treeRaw = JSON.stringify(tree);
            const notesRaw = JSON.stringify(notes);
            localStorage.setItem(TREE_STORAGE_KEY, treeRaw);
            localStorage.setItem(NOTES_STORAGE_KEY, notesRaw);
            syncBaseRef.current = { tree, notes };
            syncRawRef.current = { tree: treeRaw, notes: notesRaw };
            if (imagesInLocalStorageRef.current) {
                localStorage.setItem(IMAGES_STORAGE_KEY, JSON.stringify(images));
            } else {
                persistImageChanges(images);
            }
            setStorageError(null);
        } catch (error) {
            console.error("Failed to save notes to local storage — it may be full. Try removing large images.", error);
            const isQuotaError = error instanceof DOMException &&
                (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED');
            setStorageError(
                isQuotaError
                    ? translate('app.storageFullError')
                    : translate('app.storageSaveError')
            );
        }
    }, [persistImageChanges]);

    // Debounce persistence so a burst of edits results in one write, not one per keystroke.
    useEffect(() => {
        const timeoutId = setTimeout(flushToStorage, PERSIST_DEBOUNCE_MS);
        return () => clearTimeout(timeoutId);
    }, [tree, notes, images, flushToStorage]);

    // Make sure the latest changes are still written if the tab closes before the debounce fires.
    useEffect(() => {
        window.addEventListener('beforeunload', flushToStorage);
        return () => window.removeEventListener('beforeunload', flushToStorage);
    }, [flushToStorage]);

    // Another tab saved: adopt its tree/notes so this tab's next save doesn't
    // write its own stale copy over them. (Writing back an identical value
    // fires no further storage event, so tabs don't ping-pong.) Images it
    // added are merged in from IndexedDB too.
    const [externalChange, setExternalChange] = useState<{ version: number; previousNotes: NotesContent }>({ version: 0, previousNotes: {} });
    useEffect(() => {
        const handleStorage = (event: StorageEvent) => {
            if (event.storageArea !== localStorage) return;
            if (event.key !== TREE_STORAGE_KEY && event.key !== NOTES_STORAGE_KEY) return;
            try {
                const savedTree = localStorage.getItem(TREE_STORAGE_KEY);
                const savedNotes = localStorage.getItem(NOTES_STORAGE_KEY);
                if (!savedTree || !savedNotes) return;
                const storedTree = withTimestamps(JSON.parse(savedTree) as FileSystemTree);
                const storedNotes = JSON.parse(savedNotes) as NotesContent;
                const previousNotes = latestStateRef.current.notes;
                // Adopt the other tab's save, keeping this tab's own changes
                // that haven't been saved yet; they go out with the next save.
                const base = syncBaseRef.current;
                const tree = mergeChanges(storedTree, latestStateRef.current.tree, base.tree, sameNode);
                const notes = mergeChanges(storedNotes, latestStateRef.current.notes, base.notes, sameNote);
                syncBaseRef.current = { tree: storedTree, notes: storedNotes };
                syncRawRef.current = { tree: savedTree, notes: savedNotes };
                latestStateRef.current = { ...latestStateRef.current, tree, notes };
                setState(prev => ({ ...prev, tree, notes }));
                setExternalChange(prev => ({ version: prev.version + 1, previousNotes }));
            } catch (error) {
                console.error('Failed to read notes saved by another tab', error);
            }
            if (!imagesInLocalStorageRef.current && persistedImagesRef.current) {
                loadAllImages().then(stored => {
                    const newIds = Object.keys(stored).filter(id => !(id in latestStateRef.current.images));
                    if (newIds.length === 0) return;
                    const added: Images = {};
                    newIds.forEach(id => { added[id] = stored[id]; });
                    latestStateRef.current = { ...latestStateRef.current, images: { ...latestStateRef.current.images, ...added } };
                    if (persistedImagesRef.current) persistedImagesRef.current = { ...persistedImagesRef.current, ...added };
                    setState(prev => ({ ...prev, images: { ...prev.images, ...added } }));
                }).catch(error => console.error('Failed to load images saved by another tab', error));
            }
        };
        window.addEventListener('storage', handleStorage);
        return () => window.removeEventListener('storage', handleStorage);
    }, []);

    // Synchronously writes one note's latest text — for a page that's about
    // to unload, where a state update would never get to render and persist.
    const saveNoteImmediately = useCallback((noteId: string, content: string) => {
        const current = latestStateRef.current;
        if (!current.tree[noteId] || current.notes[noteId] === content) return;
        const tree = touch(current.tree, noteId);
        latestStateRef.current = { ...current, tree, notes: { ...current.notes, [noteId]: content } };
        flushToStorage();
        setState(prev => (prev.tree[noteId] ? { ...prev, tree: touch(prev.tree, noteId), notes: { ...prev.notes, [noteId]: content } } : prev));
    }, [flushToStorage]);

    const addImage = useCallback((dataUrl: string): string => {
        const id = generateId();
        setState(prevState => ({
            ...prevState,
            images: { ...prevState.images, [id]: dataUrl },
        }));
        // Saved right away rather than on the debounced flush: an IndexedDB
        // write started while the page unloads isn't guaranteed to finish.
        if (!imagesInLocalStorageRef.current && persistedImagesRef.current) {
            persistedImagesRef.current = { ...persistedImagesRef.current, [id]: dataUrl };
            saveImageChanges({ [id]: dataUrl }, []).catch(error => {
                console.error('Failed to save image to IndexedDB', error);
                if (persistedImagesRef.current) {
                    const { [id]: _unsaved, ...rest } = persistedImagesRef.current;
                    persistedImagesRef.current = rest;
                }
            });
        }
        return id;
    }, []);

    const createNode = useCallback((type: 'file' | 'folder', parentId: string | null = 'root') => {
        const id = generateId();
        const defaultName = type === 'file' ? translate('app.untitledNoteName') : translate('app.newFolderName');
        const now = Date.now();
        const newNode: FileSystemNode = { id, name: defaultName, type, parentId, childrenIds: [], createdAt: now, updatedAt: now };
        
        setState(prevState => {
            const newTree = { ...prevState.tree, [id]: newNode };
            if (parentId && newTree[parentId]) {
                newTree[parentId] = { ...newTree[parentId], childrenIds: [...newTree[parentId].childrenIds, id] };
            }
            
            let newNotes = prevState.notes;
            if (type === 'file') {
                newNotes = { ...prevState.notes, [id]: `# ${defaultName}\n\n` };
            }

            return { tree: newTree, notes: newNotes, images: prevState.images };
        });
        return id;
    }, []);

    // `collectGarbage` defaults to false: App.tsx calls this on every typing
    // pause while the user is still actively editing the same note, and
    // undo/redo (see useHistory in App.tsx) only time-travels through the
    // note's text — it doesn't know about `images` at all, and `images`
    // itself isn't part of that history. Garbage-collecting eagerly here
    // used to mean that deleting an image line and immediately hitting Undo
    // brought the `image://<id>` reference back in the text with no data
    // left to resolve it to (permanently stuck on the "loading" placeholder
    // in RichTextEditor's ImageNodeView) — the image was gone before the
    // user ever got a chance to undo. Callers that are done with a note for
    // good (switching away — which is also when useHistory's undo stack for
    // it gets reset, so recoverability is moot from that point on — or
    // finishing a one-off write like a freshly generated voice note) pass
    // `collectGarbage: true` to still reclaim storage from images that are
    // genuinely no longer referenced anywhere.
    const updateNote = useCallback((noteId: string, content: string, options?: { collectGarbage?: boolean }) => {
        const previous = latestStateRef.current.notes[noteId];
        if (previous !== undefined && shouldKeepVersion(noteId, previous, content)) {
            lastVersionAt.set(noteId, Date.now());
            void saveNoteVersion(noteId, previous).catch(error => console.warn('Failed to save a note version:', error));
        }
        setState(prevState => {
            // Guard against resurrecting a note that's been deleted since this
            // update was queued (e.g. a debounced flush racing a deletion) —
            // without this, a stale write silently recreates an orphaned
            // entry in `notes` with no corresponding tree node, which then
            // persists to storage forever with no way to see or remove it.
            if (!prevState.tree[noteId]) return prevState;
            if (prevState.notes[noteId] === content && !options?.collectGarbage) return prevState;
            const contentChanged = prevState.notes[noteId] !== content;
            const newNotes = { ...prevState.notes, [noteId]: content };
            const newImages = options?.collectGarbage
                ? garbageCollectImages(newNotes, prevState.images)
                : prevState.images;
            const newTree = contentChanged ? touch(prevState.tree, noteId) : prevState.tree;
            return { tree: newTree, notes: newNotes, images: newImages };
        });
    }, []);

    const renameNode = useCallback((nodeId: string, newName: string) => {
        if (!newName.trim()) return;
        setState(prevState => {
            const newTree = { ...prevState.tree };
            if (newTree[nodeId] && newTree[nodeId].name !== newName.trim()) {
                newTree[nodeId] = { ...newTree[nodeId], name: newName.trim(), updatedAt: Date.now() };
            }
            return { ...prevState, tree: newTree };
        });
    }, []);

    // Moves a node (and, implicitly, its whole subtree) to the trash: marks
    // it with a deletedAt timestamp and detaches it from its parent's
    // childrenIds so it disappears from the normal file tree, but leaves
    // it — and every descendant, its notes, and any voice recording —
    // completely untouched otherwise, so it can be restored intact later.
    // Descendants aren't individually marked; they stay attached under the
    // trashed root and come back automatically when it's restored.
    const deleteNode = useCallback((nodeId: string) => {
        setState(prevState => {
            const nodeToDelete = prevState.tree[nodeId];
            if (!nodeToDelete) return prevState;

            const newTree = { ...prevState.tree, [nodeId]: { ...nodeToDelete, deletedAt: Date.now() } };
            if (nodeToDelete.parentId && newTree[nodeToDelete.parentId]) {
                const parent = newTree[nodeToDelete.parentId];
                newTree[parent.id] = { ...parent, childrenIds: parent.childrenIds.filter(id => id !== nodeId) };
            }

            return { ...prevState, tree: newTree };
        });
    }, []);

    // Brings a trashed node back: re-attaches it to its original parent's
    // childrenIds (or to root, if that parent no longer exists or is
    // itself currently trashed) and clears deletedAt.
    const restoreNode = useCallback((nodeId: string) => {
        setState(prevState => {
            const node = prevState.tree[nodeId];
            if (!node || !node.deletedAt) return prevState;

            const newTree = { ...prevState.tree };
            const originalParent = node.parentId ? newTree[node.parentId] : undefined;
            const targetParentId = originalParent && !originalParent.deletedAt ? node.parentId as string : 'root';

            const { deletedAt, ...restoredNode } = node;
            newTree[nodeId] = { ...restoredNode, parentId: targetParentId };

            const targetParent = newTree[targetParentId];
            if (targetParent) {
                newTree[targetParentId] = { ...targetParent, childrenIds: [...targetParent.childrenIds, nodeId] };
            }

            return { ...prevState, tree: newTree };
        });
    }, []);

    // Deletes a trashed node for good — same hard-delete behavior deleteNode
    // used to have directly, now reserved for an explicit "delete forever"
    // from the trash (or the expired-trash sweep below).
    const permanentlyDeleteNode = useCallback((nodeId: string) => {
        setState(prevState => (prevState.tree[nodeId] ? purgeNodesFromState(prevState, [nodeId]) : prevState));
    }, []);

    // Sweeps anything that's been sitting in the trash past the retention
    // window and purges it for good. Runs once per app load — trashed
    // items are also swept next time the app is opened, so nothing needs a
    // running timer while the tab stays open.
    useEffect(() => {
        setState(prevState => {
            const now = Date.now();
            const expiredRootIds = Object.values(prevState.tree)
                .filter(node => node.deletedAt !== undefined && now - node.deletedAt > TRASH_RETENTION_MS)
                .map(node => node.id);
            return expiredRootIds.length > 0 ? purgeNodesFromState(prevState, expiredRootIds) : prevState;
        });
    }, []);

    // Moves (or reorders) a node. With no `beforeNodeId`, it's appended to the
    // end of the new parent's children — the original "move into this
    // folder" behavior. Passing `beforeNodeId` inserts it immediately ahead
    // of that sibling instead, which is what lets a node be reordered among
    // its siblings (including within the same parent, previously a no-op).
    const moveNode = useCallback((nodeId: string, newParentId: string | null, beforeNodeId?: string | null) => {
        setState(prevState => {
            const newTree = { ...prevState.tree };
            const nodeToMove = newTree[nodeId];
            if (!nodeToMove) return prevState;
            if (nodeToMove.parentId === newParentId && beforeNodeId === undefined) return prevState;
            // A node can never be its own anchor: this happens when dropping
            // just after a node's own immediate predecessor, since that
            // predecessor's "next sibling" is the node itself. It's already
            // in the requested position, so treat it as a no-op rather than
            // falling through to indexOf(beforeNodeId) below, which would
            // fail (the node is removed from the array first) and push the
            // node to the end instead of leaving it where it was.
            if (beforeNodeId === nodeId) return prevState;

            // Prevent moving a folder into itself or one of its own descendants.
            let tempParentId = newParentId;
            while(tempParentId) {
                if(tempParentId === nodeId) return prevState;
                tempParentId = newTree[tempParentId].parentId;
            }

            // Remove from old parent
            if (nodeToMove.parentId && newTree[nodeToMove.parentId]) {
                const oldParent = newTree[nodeToMove.parentId];
                newTree[oldParent.id] = { ...oldParent, childrenIds: oldParent.childrenIds.filter(id => id !== nodeId) };
            }

            // Add to new parent — spliced in just ahead of beforeNodeId if
            // given and still present (post-removal), otherwise appended.
            if (newParentId && newTree[newParentId]) {
                const newParent = newTree[newParentId];
                const children = [...newParent.childrenIds];
                const insertAt = beforeNodeId ? children.indexOf(beforeNodeId) : -1;
                if (insertAt === -1) {
                    children.push(nodeId);
                } else {
                    children.splice(insertAt, 0, nodeId);
                }
                newTree[newParent.id] = { ...newParent, childrenIds: children };
            }

            // Update moved node's parentId
            newTree[nodeId] = { ...nodeToMove, parentId: newParentId };

            return { ...prevState, tree: newTree };
        });
    }, []);

    // Wholesale replace of the workspace, used to restore a backup. Callers
    // are responsible for confirming with the user first — this has no undo.
    const restoreFromBackup = useCallback((data: { tree: FileSystemTree; notes: NotesContent; images: Images }) => {
        // Importing replaces every note at once; each note's current content
        // is kept as a version first, so an import of the wrong file can be
        // undone note by note from version history.
        const current = latestStateRef.current.notes;
        Object.keys(current).forEach(noteId => {
            if (current[noteId].trim() && current[noteId] !== data.notes[noteId]) {
                void saveNoteVersion(noteId, current[noteId]).catch(error => console.warn('Failed to save a note version:', error));
            }
        });
        setState({ ...data, tree: withTimestamps(data.tree) });
    }, []);

    return { tree, notes, images, externalChange, createNode, updateNote, saveNoteImmediately, renameNode, deleteNode, restoreNode, permanentlyDeleteNode, moveNode, addImage, restoreFromBackup, storageError, dismissStorageError: () => setStorageError(null) };
};