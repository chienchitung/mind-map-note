import { useEffect, useRef } from 'react';
import { registerSW } from 'virtual:pwa-register';

// The browser only looks for a new version when the page loads. This also
// looks regularly, for a tab that stays open.
const CHECK_INTERVAL_MS = 45 * 60 * 1000;
// Away this long, coming back counts as opening the app again.
const AWAY_MS = 10 * 60 * 1000;
// How long after opening the page may still reload by itself.
const FRESH_MS = 20 * 1000;
const TAB_LOCK = 'mind-map-tab';

// Every open tab holds this lock, so they can be counted. Switching versions
// removes the old version's files, which another tab may still need.
const holdTabLock = () => {
    navigator.locks?.request(TAB_LOCK, { mode: 'shared' }, () => new Promise(() => {})).catch(() => {});
};
const isOnlyTab = async (): Promise<boolean> => {
    if (!navigator.locks) return true;
    const { held = [] } = await navigator.locks.query();
    return held.filter(lock => lock.name === TAB_LOCK).length <= 1;
};

// Moves to a new version without asking, but only when nobody would notice:
// just after the page is opened (or returned to after a while), before
// anything on it is touched, and never while `isBusy`. Otherwise the new
// version waits for the next time. Use from one place only (AuthGate.tsx).
export const useAutoUpdate = (isBusy: () => boolean): void => {
    const isBusyRef = useRef(isBusy);
    useEffect(() => { isBusyRef.current = isBusy; });

    useEffect(() => {
        let registration: ServiceWorkerRegistration | undefined;
        let ready = false;
        let applying = false;
        let touched = false;
        let freshSince = Date.now();
        let hiddenSince: number | null = null;

        const isSafe = () => !touched && Date.now() - freshSince < FRESH_MS && document.visibilityState === 'visible'
            && !isBusyRef.current() && !document.querySelector('[role="dialog"]');
        const tryApply = async () => {
            if (!ready || applying || !isSafe()) return;
            if (!(await isOnlyTab().catch(() => false)) || applying || !isSafe()) return;
            applying = true;
            void update(true);
        };
        const check = () => {
            if (document.visibilityState === 'visible') registration?.update().catch(() => {});
        };

        holdTabLock();
        const update = registerSW({
            immediate: true,
            onNeedRefresh: () => { ready = true; void tryApply(); },
            // Also called when another tab switched the version: this one then
            // keeps running until it's reloaded.
            onNeedReload: () => { if (applying) window.location.reload(); },
            onRegisteredSW: (_url, registered) => { registration = registered; },
        });

        const onVisibility = () => {
            if (document.visibilityState !== 'visible') {
                hiddenSince = Date.now();
                return;
            }
            if (hiddenSince !== null && Date.now() - hiddenSince >= AWAY_MS) {
                touched = false;
                freshSince = Date.now();
            }
            hiddenSince = null;
            void tryApply();
            check();
        };
        const onTouch = () => { touched = true; };
        const touches = ['pointerdown', 'keydown', 'input', 'wheel'];
        const interval = window.setInterval(check, CHECK_INTERVAL_MS);
        // For a page that was busy for a moment, such as confirming the session.
        const retry = window.setInterval(() => { void tryApply(); }, 1000);
        document.addEventListener('visibilitychange', onVisibility);
        touches.forEach(name => window.addEventListener(name, onTouch, { capture: true, passive: true }));
        return () => {
            window.clearInterval(interval);
            window.clearInterval(retry);
            document.removeEventListener('visibilitychange', onVisibility);
            touches.forEach(name => window.removeEventListener(name, onTouch, { capture: true }));
        };
    }, []);
};
