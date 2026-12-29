// The account's data kept in this browser, and removing it on sign-out.
import type { CloudUser } from './cloudSync';

// The account signed in on this device. Lets the app open right away, and
// offline, without asking the server first.
const USER_KEY = 'mind-map-cloud-user';
// Set just before the data is removed, to tell other open tabs.
const CLEARED_KEY = 'mind-map-data-cleared-at';
const NOTICE_KEY = 'mind-map-sign-in-notice';

// How the app looks, not whose it is. Anything not listed is removed, so a
// key added later is never left behind by accident.
const KEPT_KEYS = new Set([
    'theme', 'mind-map-language', 'mind-map-view-mode', 'mind-map-layout', 'mind-map-layout-phone', 'mind-map-editor-mode',
    'mind-map-sidebar-open', 'mind-map-sidebar-tab', 'mind-map-file-sort', 'mindmap-ai-panel-width',
    'voice-note-microphone-device-id', CLEARED_KEY,
]);
const DATABASES = ['mind-map-images', 'mind-map-note-versions', 'mind-map-voice-recordings', 'mind-map-recording-drafts'];

export const readDeviceUser = (): CloudUser | null => {
    try {
        const user = JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as CloudUser | null;
        return user?.id ? user : null;
    } catch {
        return null;
    }
};

export const writeDeviceUser = (user: CloudUser | null) => {
    try {
        if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
        else localStorage.removeItem(USER_KEY);
    } catch {
        // Storage full: the session is checked with the server next time.
    }
};

// Notes written here before signing in was required, still without an account.
export const hasUnownedNotes = (): boolean => {
    try {
        if (localStorage.getItem('mind-map-cloud-sync')) return false;
        return Object.keys(JSON.parse(localStorage.getItem('mind-map-notes-content') ?? '{}')).length > 1;
    } catch {
        return false;
    }
};

// Once the data is being removed, nothing still in memory may be saved
// back: an open note's text on the way out of the page, say.
let savingStopped = false;
const clearedListeners: (() => void)[] = [];
// For what's kept outside localStorage and IndexedDB.
export const onDeviceCleared = (listener: () => void) => { clearedListeners.push(listener); };
export const isSavingStopped = () => savingStopped;

const deleteDatabase = (name: string): Promise<void> => new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    // Another connection is still closing; the browser deletes it right after.
    request.onblocked = () => setTimeout(resolve, 2000);
});

// Removes everything of the account's from this browser. Only from this
// browser: nothing here is passed on to the cloud.
export const clearDeviceData = async (): Promise<void> => {
    savingStopped = true;
    clearedListeners.forEach(listener => listener());
    writeDeviceUser(null);
    try { localStorage.setItem(CLEARED_KEY, String(Date.now())); } catch { /* storage full */ }
    // Other tabs get the message and stop saving before anything goes.
    await new Promise(resolve => setTimeout(resolve, 150));
    // All in one go: what this device last synced must never outlive the
    // notes themselves, or the next sync would see them as deleted here.
    Object.keys(localStorage).filter(key => !KEPT_KEYS.has(key)).forEach(key => localStorage.removeItem(key));
    if (typeof indexedDB !== 'undefined') await Promise.all(DATABASES.map(deleteDatabase));
};

// Signed out in another tab: leave here too, saving nothing.
export const followSignOutInOtherTabs = (): (() => void) => {
    const handleStorage = (event: StorageEvent) => {
        if (event.key !== CLEARED_KEY || !event.newValue) return;
        savingStopped = true;
        clearedListeners.forEach(listener => listener());
        leaveToSignIn('signedOut');
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
};

// Something to say on the sign-in page after the page reloads.
export type SignInNotice = 'signedOut' | 'deleted' | 'expired' | 'clearFailed';
export const leaveToSignIn = (notice: SignInNotice) => {
    try { sessionStorage.setItem(NOTICE_KEY, notice); } catch { /* not essential */ }
    window.location.reload();
};
export const takeSignInNotice = (): SignInNotice | null => {
    try {
        const notice = sessionStorage.getItem(NOTICE_KEY) as SignInNotice | null;
        sessionStorage.removeItem(NOTICE_KEY);
        return notice;
    } catch {
        return null;
    }
};
