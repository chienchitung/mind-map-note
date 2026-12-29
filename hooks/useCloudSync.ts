import { useCallback, useEffect, useRef, useState } from 'react';
import { FileSystemTree, NotesContent, Images } from '../types';
import { parseBackup } from '../utils/backupValidation';
import { translate, translations } from '../i18n/translations';
import { SyncBase, makeSyncBase, mergeWorkspaces } from '../utils/workspaceMerge';
import {
    CloudConflictError, CloudMeta, CloudUser, WorkspaceData,
    deviceLabel, downloadHistoryEntry, downloadImages, downloadWorkspace, getCloudLastNote, getCloudMeta, getCurrentUser,
    deleteAccount as cloudDeleteAccount, referencedImageIds, uploadMissingImages, uploadWorkspace,
} from '../services/cloudSync';
import { isSavingStopped, writeDeviceUser } from '../services/localData';

// What this device knows about its account's cloud copy: whose it is and
// the cloud copy's timestamp when this device last saved or restored it.
// A different timestamp in the cloud means another device saved since.
const SYNC_STATE_KEY = 'mind-map-cloud-sync';
const SYNC_BASE_KEY = 'mind-map-cloud-sync-base';
const AUTO_BACKUP_DELAY_MS = 4000;
// While the tab is open and visible: how often to look for changes saved
// from another device.
const REMOTE_CHECK_INTERVAL_MS = 30000;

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
    if (isSavingStopped()) return;
    try {
        if (state) localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
        else localStorage.removeItem(SYNC_STATE_KEY);
    } catch {
        // Storage full: the next start just asks again which copy to keep.
    }
};

// What this device last saved to or loaded from the cloud (an outline of
// it), the common ancestor for merging changes from two devices.
const readSyncBase = (userId: string): SyncBase | null => {
    try {
        const raw = localStorage.getItem(SYNC_BASE_KEY);
        const stored = raw ? (JSON.parse(raw) as { userId: string; base: SyncBase }) : null;
        return stored?.userId === userId ? stored.base : null;
    } catch {
        return null;
    }
};

const writeSyncBase = (userId: string, data: WorkspaceData | null) => {
    if (isSavingStopped()) return;
    try {
        if (data) localStorage.setItem(SYNC_BASE_KEY, JSON.stringify({ userId, base: makeSyncBase(data) }));
        else localStorage.removeItem(SYNC_BASE_KEY);
    } catch {
        // Storage full: changes from another device then ask before merging.
    }
};

// Whose notes this device holds, if they were ever synced to an account.
export const deviceDataOwner = (): string | null => readSyncState()?.userId ?? null;

export type CloudStatus =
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
    signedInUser: CloudUser;
    tree: FileSystemTree;
    notes: NotesContent;
    images: Images;
    // The workspace to back up, including the active note's unsaved typing.
    getSnapshot: () => { tree: FileSystemTree; notes: NotesContent; images: Images };
    // Replaces the workspace (the caller keeps versions of what's replaced).
    // `lastNoteId`: the account's last opened note, to open if the one open
    // here is replaced.
    onRestore: (data: { tree: FileSystemTree; notes: NotesContent; images: Images }, lastNoteId?: string | null) => void;
    // The server says this device is no longer signed in.
    onSessionEnded: () => void;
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

export const useCloudSync = ({ signedInUser: initialUser, tree, notes, images, getSnapshot, onRestore, onSessionEnded }: UseCloudSyncOptions) => {
    // May be known only from last time, so the app works before (or without)
    // reaching the server; userRef is set once the session is confirmed.
    const [user, setUser] = useState<CloudUser>(initialUser);
    const [status, setStatus] = useState<CloudStatus>('checking');
    const [conflict, setConflict] = useState<{ reason: CloudConflictReason; meta: CloudMeta } | null>(null);
    const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    // Notes changed on both devices in the last merge (kept twice).
    const [mergedCopies, setMergedCopies] = useState(0);

    // A browser new to this account has only the welcome note until the
    // account's own notes arrive (or turn out not to exist yet).
    const [isFirstLoad, setIsFirstLoad] = useState(() => deviceDataOwner() !== initialUser.id && isUntouchedStarter(getSnapshot()));
    const isFirstLoadRef = useRef(isFirstLoad);
    isFirstLoadRef.current = isFirstLoad;
    useEffect(() => {
        if (status === 'synced' || status === 'conflict') setIsFirstLoad(false);
    }, [status]);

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
    const mergeRef = useRef<() => Promise<boolean>>(async () => false);

    // Records that this device and the cloud copy now match.
    const recordSynced = useCallback((userId: string, updatedAt: string, data: WorkspaceData) => {
        writeSyncState({ userId, cloudUpdatedAt: updatedAt });
        writeSyncBase(userId, data);
        lastUploadedJsonRef.current = JSON.stringify(data);
        setLastSyncedAt(updatedAt);
    }, []);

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
        let mergeAfter = false;
        setStatus('syncing');
        try {
            // Images first, so a saved workspace never refers to an image
            // the cloud doesn't have.
            await uploadMissingImages(currentUser.id, currentImages);
            const updatedAt = await uploadWorkspace(workspace, deviceLabel(), expected, force);
            recordSynced(currentUser.id, updatedAt, workspace);
            setErrorMessage(null);
            setConflict(null);
            setStatus('synced');
            return true;
        } catch (error) {
            if (error instanceof CloudConflictError && expected !== null && readSyncBase(currentUser.id)) {
                // Another device saved meanwhile: merge its changes in, then
                // save the result.
                mergeAfter = true;
            } else if (error instanceof CloudConflictError) {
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
            if (mergeAfter) {
                uploadAgainRef.current = false;
                void mergeRef.current();
            } else if (uploadAgainRef.current) {
                uploadAgainRef.current = false;
                if (statusRef.current === 'synced') void upload();
            }
        }
    }, [snapshotWorkspace, enterConflict, recordSynced]);

    const applyRestore = useCallback(async (data: WorkspaceData, lastNoteId?: string | null) => {
        const ids = referencedImageIds(data.notes);
        const cloudImages = await downloadImages(ids);
        const parsed = parseBackup({ tree: data.tree, notes: data.notes, images: { ...getSnapshot().images, ...cloudImages } });
        if (!parsed) throw new Error('The cloud copy is damaged');
        skipNextChangeRef.current = true;
        onRestore(parsed, lastNoteId);
    }, [getSnapshot, onRestore]);

    // Replaces this device's workspace with the account's cloud copy.
    const restoreFromCloud = useCallback(async (): Promise<boolean> => {
        const currentUser = userRef.current;
        if (!currentUser) return false;
        setStatus('syncing');
        try {
            const [cloud, lastNoteId] = await Promise.all([
                downloadWorkspace(),
                // Not worth failing for: the first note opens instead.
                getCloudLastNote().catch(error => { console.warn('Reading the last opened note failed:', error); return null; }),
            ]);
            if (!cloud) {
                setStatus('synced');
                return false;
            }
            await applyRestore(cloud.data, lastNoteId);
            recordSynced(currentUser.id, cloud.updatedAt, cloud.data);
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
    }, [applyRestore, recordSynced]);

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
            recordSynced(currentUser.id, updatedAt, data);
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
    }, [applyRestore, recordSynced]);

    // Brings in what another device saved since this one last synced,
    // keeping this device's own changes: per note, whichever side changed
    // it; changed on both, this device's version stays and the other's is
    // added as a copy (utils/workspaceMerge.ts). Then saves the result.
    const mergeWithCloud = useCallback(async (): Promise<boolean> => {
        const currentUser = userRef.current;
        if (!currentUser) return false;
        const base = readSyncBase(currentUser.id);
        if (!base) {
            const meta = await getCloudMeta().catch(() => null);
            if (meta) enterConflict('newer', meta);
            return false;
        }
        setStatus('syncing');
        try {
            const cloud = await downloadWorkspace();
            if (!cloud) return upload();
            const localImages = getSnapshot().images;
            const cloudImages = await downloadImages(referencedImageIds(cloud.data.notes).filter(id => !localImages[id]));
            if (userRef.current?.id !== currentUser.id) return false;

            // From here on synchronous, so typing can't slip in between
            // reading this device's notes and replacing them.
            const snapshot = getSnapshot();
            const merged = mergeWorkspaces(
                { tree: snapshot.tree, notes: snapshot.notes },
                cloud.data,
                base,
                name => translate('cloud.mergedCopyName', { name }),
            );
            if (merged.changedLocally) {
                const parsed = parseBackup({ tree: merged.tree, notes: merged.notes, images: { ...snapshot.images, ...cloudImages } });
                if (!parsed) throw new Error('The cloud copy is damaged');
                onRestore(parsed);
            }
            recordSynced(currentUser.id, cloud.updatedAt, cloud.data);
            setConflict(null);
            setErrorMessage(null);
            if (merged.conflictCount > 0) setMergedCopies(merged.conflictCount);
            setStatus('synced');
            // What this device adds is saved next: by the auto-backup once
            // the merged notes are in place, or right away if nothing here
            // had to change.
            if (!merged.changedLocally) return upload();
            return true;
        } catch (error) {
            console.error('Cloud merge failed:', error);
            setErrorMessage(error instanceof Error ? error.message : String(error));
            setStatus('error');
            return false;
        }
    }, [enterConflict, upload, getSnapshot, onRestore, recordSynced]);
    mergeRef.current = mergeWithCloud;

    // After sign-in (or at startup with a session): decides whether this
    // device can just keep backing up, or whether the user has to pick
    // between this device's notes and the cloud copy first.
    const connect = useCallback(async (signedInUser: CloudUser) => {
        userRef.current = signedInUser;
        setUser(signedInUser);
        writeDeviceUser(signedInUser);
        setStatus('checking');
        try {
            const meta = await getCloudMeta();
            const state = readSyncState();
            const linked = state?.userId === signedInUser.id;
            if (!meta) {
                writeSyncState({ userId: signedInUser.id, cloudUpdatedAt: null });
                await upload();
            } else if (linked && meta.updatedAt === state.cloudUpdatedAt) {
                // Devices synced before merging existed have no record of
                // what they last synced; the unchanged cloud copy is it.
                if (!readSyncBase(signedInUser.id)) {
                    const cloud = await downloadWorkspace();
                    if (cloud) writeSyncBase(signedInUser.id, cloud.data);
                }
                setLastSyncedAt(meta.updatedAt);
                setStatus('synced');
                // Saves anything edited while signed in but offline.
                void upload();
            } else if (!linked && isUntouchedStarter(getSnapshot())) {
                await restoreFromCloud();
            } else if (linked && readSyncBase(signedInUser.id)) {
                await mergeWithCloud();
            } else {
                enterConflict(linked ? 'newer' : 'first-link', meta);
            }
        } catch (error) {
            console.error('Cloud check failed:', error);
            setErrorMessage(error instanceof Error ? error.message : String(error));
            setStatus('error');
        }
    }, [upload, enterConflict, getSnapshot, restoreFromCloud, mergeWithCloud]);

    const confirmingRef = useRef(false);
    const confirmSession = useCallback(async () => {
        if (confirmingRef.current || userRef.current) return;
        confirmingRef.current = true;
        try {
            const currentUser = await getCurrentUser();
            if (!currentUser) {
                onSessionEnded();
            } else if (currentUser.id !== initialUser.id) {
                // Another account's session: the sign-in page sorts out
                // whose notes these are.
                writeDeviceUser(null);
                window.location.reload();
            } else {
                await connect(currentUser);
            }
        } catch (error) {
            console.error('Failed to read the session:', error);
            setErrorMessage(error instanceof Error ? error.message : String(error));
            setStatus('error');
        } finally {
            confirmingRef.current = false;
        }
    }, [connect, onSessionEnded, initialUser.id]);
    const retryFirstLoad = useCallback(() => {
        if (userRef.current) void connect(userRef.current);
        else {
            setStatus('checking');
            void confirmSession();
        }
    }, [connect, confirmSession]);
    useEffect(() => {
        void confirmSession();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Before signing out: saves whatever isn't in the cloud yet. True only
    // if the cloud now has exactly what this device has.
    const saveEverything = useCallback(async (): Promise<boolean> => {
        const giveUpAt = Date.now() + 20000;
        while (userRef.current && Date.now() < giveUpAt) {
            if (statusRef.current === 'conflict') return false;
            const saved = await upload();
            if (saved && snapshotWorkspace().json === lastUploadedJsonRef.current) return true;
            await new Promise(resolve => setTimeout(resolve, 300));
            if (statusRef.current === 'error') return false;
        }
        return false;
    }, [upload, snapshotWorkspace]);

    const deleteAccount = useCallback(async (): Promise<boolean> => {
        const currentUser = userRef.current;
        if (!currentUser) return false;
        // Stops auto-backup first, so nothing is saved again mid-delete.
        userRef.current = null;
        setStatus('syncing');
        try {
            await cloudDeleteAccount();
        } catch (error) {
            console.error('Account deletion failed:', error);
            userRef.current = currentUser;
            setErrorMessage(error instanceof Error ? error.message : String(error));
            setStatus('error');
            return false;
        }
        return true;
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
            if (document.visibilityState !== 'visible') return;
            if (!userRef.current) {
                void confirmSession();
                return;
            }
            const current = statusRef.current;
            if (current === 'error') {
                if (isFirstLoadRef.current) retryFirstLoad();
                else void upload();
                return;
            }
            if (current !== 'synced') return;
            const state = readSyncState();
            getCloudMeta()
                .then(meta => {
                    if (meta && state?.cloudUpdatedAt && meta.updatedAt !== state.cloudUpdatedAt && statusRef.current === 'synced') {
                        void mergeRef.current();
                    }
                })
                .catch(() => { /* offline: checked again next time */ });
        };
        document.addEventListener('visibilitychange', check);
        window.addEventListener('online', check);
        const timer = window.setInterval(check, REMOTE_CHECK_INTERVAL_MS);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', check);
            window.removeEventListener('online', check);
        };
    }, [upload, confirmSession, retryFirstLoad]);

    return {
        user,
        status,
        conflict,
        lastSyncedAt,
        errorMessage,
        saveEverything,
        deleteAccount,
        backupNow: () => upload(),
        keepThisDevice: () => upload(true),
        restoreFromCloud,
        restoreFromHistory,
        isFirstLoad,
        retryFirstLoad,
        skipFirstLoad: () => setIsFirstLoad(false),
        mergedCopies,
        dismissMergedCopies: () => setMergedCopies(0),
        dismissConflict: () => setConflict(null),
    };
};
