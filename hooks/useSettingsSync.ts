import { useCallback, useEffect, useRef } from 'react';
import { CloudUser, getCloudSettings, saveCloudLastNote, saveCloudSettings, saveCloudTheme } from '../services/cloudSync';
import { isSavingStopped } from '../services/localData';
import type { ThemeChoice } from './useTheme';
import type { TranscriptionLanguage } from '../utils/transcriptionLanguage';

// When this device's settings were last changed by hand (epoch ms): decides,
// on sign-in or on coming back to the app, whether this device's settings
// or the account's newer ones win.
const CHANGED_AT_KEY = 'mind-map-settings-changed-at';
// The theme was chosen here and isn't saved to the account yet.
const THEME_UNSAVED_KEY = 'mind-map-theme-unsaved';
// The note this device last saved to the account as the last opened one.
const LAST_NOTE_SAVED_KEY = 'mind-map-last-note-saved';
const SAVE_DELAY_MS = 800;

interface Settings {
    geminiApiKey: string;
    groqApiKey: string;
    transcriptionLanguage: TranscriptionLanguage;
}

interface UseSettingsSyncOptions extends Settings {
    user: CloudUser | null;
    apply: (settings: Settings) => void;
    themeChoice: ThemeChoice;
    applyTheme: (theme: ThemeChoice) => void;
    openNoteId: string | null;
    // The account's notes aren't here yet: the open note is only the welcome note.
    isFirstLoad: boolean;
}

const readChangedAt = (): number => Number(localStorage.getItem(CHANGED_AT_KEY) ?? 0) || 0;

// Keeps the AI API keys and transcription language with the account, so a
// new device signed in to it can use AI and voice notes straight away. The
// newer side wins: the account's copy, unless this device's settings were
// changed by hand after it was saved. The theme goes separately: a choice
// made here is saved to the account, otherwise the account's is used. So
// does the last opened note, which is only read on signing in (useCloudSync).
export const useSettingsSync = ({ user, geminiApiKey, groqApiKey, transcriptionLanguage, apply, themeChoice, applyTheme, openNoteId, isFirstLoad }: UseSettingsSyncOptions) => {
    const current = { geminiApiKey, groqApiKey, transcriptionLanguage };
    const currentRef = useRef(current);
    currentRef.current = current;
    const applyRef = useRef(apply);
    applyRef.current = apply;
    const themeRef = useRef(themeChoice);
    themeRef.current = themeChoice;
    const applyThemeRef = useRef(applyTheme);
    applyThemeRef.current = applyTheme;
    const readyRef = useRef(false);
    const savedRef = useRef('');

    const saveTheme = useCallback(async () => {
        const theme = themeRef.current;
        await saveCloudTheme(theme);
        // Switched again meanwhile: that one is still to be saved.
        if (themeRef.current === theme) localStorage.removeItem(THEME_UNSAVED_KEY);
    }, []);

    // Opened here and not saved to the account yet.
    const unsavedNoteRef = useRef<string | null>(null);
    const saveLastNote = useCallback(async () => {
        const noteId = unsavedNoteRef.current;
        // Not before the first pull: this could create the account's row,
        // whose empty API keys would then look newer than this device's.
        if (!noteId || !readyRef.current) return;
        try {
            await saveCloudLastNote(noteId);
            if (unsavedNoteRef.current === noteId) unsavedNoteRef.current = null;
            if (!isSavingStopped()) localStorage.setItem(LAST_NOTE_SAVED_KEY, noteId);
        } catch (error) {
            console.warn('Saving the last opened note failed:', error);
        }
    }, []);

    const pull = useCallback(async () => {
        try {
            const cloud = await getCloudSettings();
            const local = currentRef.current;
            const changedAt = readChangedAt();
            if (cloud && cloud.updatedAt >= changedAt) {
                const next: Settings = {
                    geminiApiKey: cloud.geminiApiKey ?? local.geminiApiKey,
                    groqApiKey: cloud.groqApiKey ?? local.groqApiKey,
                    transcriptionLanguage: (cloud.transcriptionLanguage || 'auto') as TranscriptionLanguage,
                };
                savedRef.current = JSON.stringify(next);
                if (JSON.stringify(local) !== savedRef.current) applyRef.current(next);
                // The account's copy can't be read any more: this device's
                // takes its place.
                if ((cloud.geminiApiKey === null && next.geminiApiKey) || (cloud.groqApiKey === null && next.groqApiKey)) {
                    await saveCloudSettings(next, cloud.updatedAt);
                }
            } else if (cloud || local.geminiApiKey || local.groqApiKey || local.transcriptionLanguage !== 'auto') {
                await saveCloudSettings(local, changedAt || Date.now());
                savedRef.current = JSON.stringify(local);
            }
            readyRef.current = true;
            // Also saves a theme chosen before it was kept with the account.
            if (localStorage.getItem(THEME_UNSAVED_KEY) || (!cloud?.theme && themeRef.current !== 'auto')) await saveTheme();
            else if (cloud?.theme && cloud.theme !== themeRef.current) applyThemeRef.current(cloud.theme);
        } catch (error) {
            console.warn('Settings sync failed:', error);
        }
        await saveLastNote();
    }, [saveTheme, saveLastNote]);

    useEffect(() => {
        readyRef.current = false;
        if (!user) return;
        void pull();
        const onVisible = () => { if (document.visibilityState === 'visible') void pull(); };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [user?.id, pull]);

    // A change made here is saved to the account a moment later.
    const snapshot = JSON.stringify(current);
    useEffect(() => {
        if (!user || !readyRef.current || snapshot === savedRef.current) return;
        const timer = setTimeout(() => {
            const changedAt = readChangedAt() || Date.now();
            saveCloudSettings(currentRef.current, changedAt)
                .then(() => { savedRef.current = JSON.stringify(currentRef.current); })
                .catch(error => console.warn('Saving settings failed:', error));
        }, SAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [user?.id, snapshot]);

    useEffect(() => {
        if (!user || !readyRef.current || !localStorage.getItem(THEME_UNSAVED_KEY)) return;
        const timer = setTimeout(() => {
            saveTheme().catch(error => console.warn('Saving the theme failed:', error));
        }, SAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [user?.id, themeChoice, saveTheme]);

    // Only a note opened here counts, not the one the app started with:
    // merely starting it must not replace what another device opened since.
    const seenNoteRef = useRef(openNoteId);
    const wasFirstLoadRef = useRef(isFirstLoad);
    useEffect(() => {
        const isStart = isFirstLoad || wasFirstLoadRef.current;
        wasFirstLoadRef.current = isFirstLoad;
        if (seenNoteRef.current === openNoteId) return;
        seenNoteRef.current = openNoteId;
        if (!user || !openNoteId || isStart) return;
        unsavedNoteRef.current = openNoteId;
        const timer = setTimeout(() => { void saveLastNote(); }, SAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [user?.id, openNoteId, isFirstLoad, saveLastNote]);

    // Before signing out: the note open now is the one to come back to. Not
    // sent again if it is known to be saved, so signing out stays quick.
    const saveOpenNote = useCallback(async () => {
        if (!unsavedNoteRef.current && localStorage.getItem(LAST_NOTE_SAVED_KEY) === seenNoteRef.current) return;
        unsavedNoteRef.current = seenNoteRef.current;
        await saveLastNote();
    }, [saveLastNote]);
    return { saveOpenNote };
};

// Call when the user changes a setting by hand.
export const markSettingsChanged = () => {
    try {
        localStorage.setItem(CHANGED_AT_KEY, String(Date.now()));
    } catch {
        // Storage full: the account's copy may win once.
    }
};

// Call when the user picks a theme by hand.
export const markThemeChanged = () => {
    try {
        localStorage.setItem(THEME_UNSAVED_KEY, '1');
    } catch {
        // Storage full: the account's theme may win once.
    }
};
