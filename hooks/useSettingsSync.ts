import { useCallback, useEffect, useRef } from 'react';
import { CloudUser, getCloudSettings, saveCloudSettings } from '../services/cloudSync';
import type { TranscriptionLanguage } from '../utils/transcriptionLanguage';

// When this device's settings were last changed by hand (epoch ms): decides,
// on sign-in or on coming back to the app, whether this device's settings
// or the account's newer ones win.
const CHANGED_AT_KEY = 'mind-map-settings-changed-at';
const SAVE_DELAY_MS = 800;

interface Settings {
    geminiApiKey: string;
    groqApiKey: string;
    transcriptionLanguage: TranscriptionLanguage;
}

interface UseSettingsSyncOptions extends Settings {
    user: CloudUser | null;
    apply: (settings: Settings) => void;
}

const readChangedAt = (): number => Number(localStorage.getItem(CHANGED_AT_KEY) ?? 0) || 0;

// Keeps the AI API keys and transcription language with the account, so a
// new device signed in to it can use AI and voice notes straight away. The
// newer side wins: the account's copy, unless this device's settings were
// changed by hand after it was saved.
export const useSettingsSync = ({ user, geminiApiKey, groqApiKey, transcriptionLanguage, apply }: UseSettingsSyncOptions) => {
    const current = { geminiApiKey, groqApiKey, transcriptionLanguage };
    const currentRef = useRef(current);
    currentRef.current = current;
    const applyRef = useRef(apply);
    applyRef.current = apply;
    const readyRef = useRef(false);
    const savedRef = useRef('');

    const pull = useCallback(async () => {
        try {
            const cloud = await getCloudSettings();
            const local = currentRef.current;
            const changedAt = readChangedAt();
            if (cloud && cloud.updatedAt >= changedAt) {
                const next: Settings = {
                    geminiApiKey: cloud.geminiApiKey,
                    groqApiKey: cloud.groqApiKey,
                    transcriptionLanguage: (cloud.transcriptionLanguage || 'auto') as TranscriptionLanguage,
                };
                savedRef.current = JSON.stringify(next);
                if (JSON.stringify(local) !== savedRef.current) applyRef.current(next);
            } else if (cloud || local.geminiApiKey || local.groqApiKey || local.transcriptionLanguage !== 'auto') {
                await saveCloudSettings(local, changedAt || Date.now());
                savedRef.current = JSON.stringify(local);
            }
            readyRef.current = true;
        } catch (error) {
            console.warn('Settings sync failed:', error);
        }
    }, []);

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
};

// Call when the user changes a setting by hand.
export const markSettingsChanged = () => {
    try {
        localStorage.setItem(CHANGED_AT_KEY, String(Date.now()));
    } catch {
        // Storage full: the account's copy may win once.
    }
};
