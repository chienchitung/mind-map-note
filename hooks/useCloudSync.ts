import { useCallback, useEffect, useRef, useState } from 'react';
import { FileSystemTree, NotesContent, Images } from '../types';
import { parseBackup } from '../utils/backupValidation';
import { translations } from '../i18n/translations';
import {
    CloudConflictError, CloudMeta, CloudUser, WorkspaceData,
    deviceLabel, downloadHistoryEntry, downloadImages, downloadWorkspace, getCloudMeta, getCurrentUser,
    hasSignedInBefore, referencedImageIds, signOut as cloudSignOut, uploadMissingImages, uploadWorkspace,
} from '../services/cloudSync';

// What this device knows about its account's cloud copy: whose it is and
// the cloud copy's timestamp when this device last saved or restored it.
// A different timestamp in the cloud means another device saved since.
const SYNC_STATE_KEY = 'mind-map-cloud-sync';
const AUTO_BACKUP_DELAY_MS = 4000;

interface SyncState {
    userId: string;
    cloudUpdatedAt: string | null;
}

const readSyncState = (): SyncState | null => {
    try {
        const raw = localStorage.getItem(SYNC_STATE_KEY);
        return raw ? (JSON.parse(raw) as SyncState) : null;
    } catch {
        return null;
    }
};

const writeSyncState = (state: SyncState | null) => {
    try {
        if (state) localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
        else localStorage.removeItem(SYNC_STATE_KEY);
    } catch {
        // Storage full: the next start just asks again which copy to keep.
    }
};

export type CloudStatus =
    | 'signed-out'
    | 'checking'   // reading the session or the cloud copy
    | 'synced'     // the cloud copy matches this device
    | 'pending'    // changes waiting for the auto-backup delay
    | 'syncing'
    | 'conflict'   // the cloud and this device both have data; the user picks
    | 'error';

// first-link: this device hasn't synced with the account before.
// newer: another device saved to the cloud since this one last did.
export type CloudConflictReason = 'first-link' | 'newer';

interface UseCloudSyncOptions {
    tree: FileSystemTree;
    notes: NotesContent;
    images: Images;
    // The workspace to back up, including the active note's unsaved typing.
    getSnapshot: () => { tree: FileSystemTree; notes: NotesContent; images: Images };
    // Replaces the workspace (the caller keeps versions of what's replaced).
    onRestore: (data: { tree: FileSystemTree; notes: NotesContent; images: Images }) => void;
}

// A device that has only the untouched welcome note (a new browser or an
// incognito window) has nothing worth keeping: signing in there loads the
// account's copy straight away instead of asking which one to keep.
const isUntouchedStarter = (snapshot: { tree: FileSystemTree; notes: NotesContent; images: Images }): boolean => {
    const files = Object.values(snapshot.tree).filter(node => node.type === 'file' && !node.deletedAt);
    if (files.length !== 1 || Object.keys(snapshot.images).length > 0) return false;
    if (Object.values(snapshot.tree).some(node => node.type === 'folder' && node.parentId)) return false;
    const content = (snapshot.notes[files[0].id] ?? '').trim();
    return content === '' || Object.values(translations).some(language => language['app.welcomeNote'].trim() === content);
};

export const useCloudSync = ({ tree, notes, images, getSnapshot, onRestore }: UseCloudSyncOptions) => {
    const [user, setUser] = useState<CloudUser | null>(null);
    const [status, setStatus] = useState<CloudStatus>(hasSignedInBefore() ? 'checking' : 'signed-out');
    const [conflict, setConflict] = useState<{ reason: CloudConflictReason; meta: CloudMeta } | null>(null);
    const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const userRef = useRef<CloudUser | null>(null);
    const statusRef = useRef(status);
    statusRef.current = status;
    // The JSON last saved to (or restored from) the cloud, so an unchanged
    // workspace isn't uploaded again.
    const lastUploadedJsonRef = useRef<string | null>(null);
    const uploadingRef = useRef(false);
    const uploadAgainRef = useRef(false);
    // Set right after a restore so the state change it causes isn't taken
    // for a local edit to upload.
    const skipNextChangeRef = useRef(false);

    const snapshotWorkspace = useCallback((): { workspace: WorkspaceData; images: Images; json: string } => {
        const snapshot = getSnapshot();
        const workspace = { tree: snapshot.tree, notes: snapshot.notes };
        return { workspace, images: snapshot.images, json: JSON.stringify(workspace) };
    }, [getSnapshot]);

    const enterConflict = useCallback((reason: CloudConflictReason, meta: CloudMeta) => {
        setConflict({ reason, meta });
        setStatus('conflict');
    }, []);

    // Saves the workspace to the cloud. `force` overwrites the cloud copy
    // even if another device changed it (the user chose this device's copy).
    const upload = useCallback(async (force = false): Promise<boolean> => {
        const currentUser = userRef.current;
        if (!currentUser) return false;
        if (uploadingRef.current) {
            uploadAgainRef.current = true;
            return false;
        }
        const { workspace, images: currentImages, json } = snapshotWorkspace();
        const state = readSyncState();
        const expected = state?.userId === currentUser.id ? state.cloudUpdatedAt : null;
        if (!force && expected !== null && json === lastUploadedJsonRef.current) {
            setStatus('synced');
            return true;
        }
        uploadingRef.current = true;
        setStatus('syncing');
        try {
            // Images first, so a saved workspace never refers to an image
            // the cloud doesn't have.
            await uploadMissingImages(currentUser.id, currentImages);
            const updatedAt = await uploadWorkspace(workspace, deviceLabel(), expected, force);
            writeSyncState({ userId: currentUser.id, cloudUpdatedAt: updatedAt });
            lastUploadedJsonRef.current = json;
            setLastSyncedAt(updatedAt);
            setErrorMessage(null);
            setConflict(null);
            setStatus('synced');
            return true;
        } catch (error) {
            if (error instanceof CloudConflictError) {
                const meta = await getCloudMeta().catch(() => null);
                if (meta) enterConflict(expected === null ? 'first-link' : 'newer', meta);
                else setStatus('error');
            } else {
                console.error('Cloud backup failed:', error);
                setErrorMessage(error instanceof Error ? error.message : String(error));
                setStatus('error');
            }
            return false;
        } finally {
            uploadingRef.current = false;
            if (uploadAgainRef.current) {
                uploadAgainRef.current = false;
                if (statusRef.current === 'synced') void upload();
            }
        }
    }, [snapshotWorkspace, enterConflict]);

    const applyRestore = useCallback(async (data: WorkspaceData) => {
        const ids = referencedImageIds(data.notes);
        const cloudImages = await downloadImages(ids);
        const parsed = parseBackup({ tree: data.tree, notes: data.notes, images: { ...getSnapshot().images, ...cloudImages } });
        if (!parsed) throw new Error('The cloud copy is damaged');
        skipNextChangeRef.current = true;
        onRestore(parsed);
    }, [getSnapshot, onRestore]);

    // Replaces this device's workspace with the account's cloud copy.
    const restoreFromCloud = useCallback(async (): Promise<boolean> => {
        const currentUser = userRef.current;
        if (!currentUser) return false;
        setStatus('syncing');
        try {
            const cloud = await downloadWorkspace();
            if (!cloud) {
                setStatus('synced');
                return false;
            }
            await applyRestore(cloud.data);
            writeSyncState({ userId: currentUser.id, cloudUpdatedAt: cloud.updatedAt });
            lastUploadedJsonRef.current = JSON.stringify(cloud.data);
            setLastSyncedAt(cloud.updatedAt);
            setConflict(null);
            setErrorMessage(null);
            setStatus('synced');
            return true;
        } catch (error) {
            console.error('Cloud restore failed:', error);
            setErrorMessage(error instanceof Error ? error.message : String(error));
            setStatus('error');
            return false;
        }
    }, [applyRestore]);

    // Restores one of the earlier cloud copies, then saves it as the
    // current cloud copy so other devices pick it up too.
    const restoreFromHistory = useCallback(async (id: number): Promise<boolean> => {
        const currentUser = userRef.current;
        if (!currentUser) return false;
        setStatus('syncing');
        try {
            const data = await downloadHistoryEntry(id);
            if (!data) throw new Error('That backup no longer exists');
            await applyRestore(data);
            const updatedAt = await uploadWorkspace(data, deviceLabel(), null, true);
            writeSyncState({ userId: currentUser.id, cloudUpdatedAt: updatedAt });
            lastUploadedJsonRef.current = JSON.stringify(data);
            setLastSyncedAt(updatedAt);
            setConflict(null);
            setErrorMessage(null);
            setStatus('synced');
            return true;
        } catch (error) {
            console.error('Cloud history restore failed:', error);
            setErrorMessage(error instanceof Error ? error.message : String(error));
            setStatus('error');
            return false;
        }
    }, [applyRestore]);

    // After sign-in (or at startup with a session): decides whether this
    // device can just keep backing up, or whether the user has to pick
    // between this device's notes and the cloud copy first.
    const connect = useCallback(async (signedInUser: CloudUser) => {
        userRef.current = signedInUser;
        setUser(signedInUser);
        setStatus('checking');
        try {
            const meta = await getCloudMeta();
            const state = readSyncState();
            const linked = state?.userId === signedInUser.id;
            if (!meta) {
                writeSyncState({ userId: signedInUser.id, cloudUpdatedAt: null });
                await upload();
            } else if (linked && meta.updatedAt === state.cloudUpdatedAt) {
                setLastSyncedAt(meta.updatedAt);
                setStatus('synced');
                // Saves anything edited while signed in but offline.
                void upload();
            } else if (!linked && isUntouchedStarter(getSnapshot())) {
                await restoreFromCloud();
            } else {
                enterConflict(linked ? 'newer' : 'first-link', meta);
            }
        } catch (error) {
            console.error('Cloud check failed:', error);
            setErrorMessage(error instanceof Error ? error.message : String(error));
            setStatus('error');
        }
    }, [upload, enterConflict, getSnapshot, restoreFromCloud]);

    useEffect(() => {
        if (!hasSignedInBefore()) return;
        let cancelled = false;
        getCurrentUser()
            .then(currentUser => {
                if (cancelled) return;
                if (currentUser) void connect(currentUser);
                else setStatus('signed-out');
            })
            .catch(error => {
                console.error('Failed to read the session:', error);
                if (!cancelled) setStatus('error');
            });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const signOut = useCallback(async () => {
        try {
            await cloudSignOut();
        } finally {
            userRef.current = null;
            setUser(null);
            setConflict(null);
            setLastSyncedAt(null);
            lastUploadedJsonRef.current = null;
            setStatus('signed-out');
        }
    }, []);

    // Auto-backup: a few seconds after the last change.
    useEffect(() => {
        if (skipNextChangeRef.current) {
            skipNextChangeRef.current = false;
            return;
        }
        if (!userRef.current) return;
        const current = statusRef.current;
        if (current !== 'synced' && current !== 'pending' && current !== 'error') return;
        setStatus(previous => (previous === 'synced' ? 'pending' : previous));
        const timer = setTimeout(() => { void upload(); }, AUTO_BACKUP_DELAY_MS);
        return () => clearTimeout(timer);
    }, [tree, notes, images, upload]);

    // Coming back to the tab (or back online): checks whether another
    // device saved meanwhile, and retries a failed backup.
    useEffect(() => {
        const check = () => {
            if (document.visibilityState !== 'visible' || !userRef.current) return;
            const current = statusRef.current;
            if (current === 'error') {
                void upload();
                return;
            }
            if (current !== 'synced') return;
            const state = readSyncState();
            getCloudMeta()
                .then(meta => {
                    if (meta && state?.cloudUpdatedAt && meta.updatedAt !== state.cloudUpdatedAt && statusRef.current === 'synced') {
                        enterConflict('newer', meta);
                    }
                })
                .catch(() => { /* offline: checked again next time */ });
        };
        document.addEventListener('visibilitychange', check);
        window.addEventListener('online', check);
        return () => {
            document.removeEventListener('visibilitychange', check);
            window.removeEventListener('online', check);
        };
    }, [upload, enterConflict]);

    return {
        user,
        status,
        conflict,
        lastSyncedAt,
        errorMessage,
        connect,
        signOut,
        backupNow: () => upload(),
        keepThisDevice: () => upload(true),
        restoreFromCloud,
        restoreFromHistory,
        dismissConflict: () => setConflict(null),
    };
};
