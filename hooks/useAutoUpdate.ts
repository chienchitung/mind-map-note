import { useEffect, useRef } from 'react';
import { registerSW } from 'virtual:pwa-register';

// The browser only looks for a new version when the page loads. This also
// looks regularly, for a tab that stays open.
const CHECK_INTERVAL_MS = 45 * 60 * 1000;
// Away this long, coming back counts as opening the app again.
const AWAY_MS = 2 * 60 * 1000;
// How long after opening the page may still reload by itself.
const FRESH_MS = 20 * 1000;
// Taps and scrolling this soon after opening don't hold a new version back:
// on a phone they start at once. Typing always does.
const SETTLE_MS = 5 * 1000;
// The switch normally takes well under a second. But the browser waits for
// whatever the old version's service worker is still doing, for minutes.
const STUCK_MS = 4 * 1000;
const RELOADED_KEY = 'mind-map-update-reloaded-at';
const RELOAD_AGAIN_MS = 10 * 60 * 1000;
const ACTIVE_TAB_LOCK = 'mind-map-active-tab';

// Held by every tab that is on screen or busy. Switching versions removes the
// old version's files, which such a tab may still need. A tab left in the
// background doesn't count: it reloads itself after the switch.
const activeTabLock = () => {
    let release: (() => void) | null = null;
    return (active: boolean) => {
        if (active === Boolean(release)) return;
        if (!active) {
            release?.();
            release = null;
            return;
        }
        const held = new Promise<void>(resolve => { release = resolve; });
        navigator.locks?.request(ACTIVE_TAB_LOCK, { mode: 'shared' }, () => held).catch(() => {});
    };
};
const isOnlyActiveTab = async (): Promise<boolean> => {
    if (!navigator.locks) return true;
    const { held = [] } = await navigator.locks.query();
    return held.filter(lock => lock.name === ACTIVE_TAB_LOCK).length <= 1;
};

// Reloading normally brings the newest version. On a very slow connection it
// brings the saved copy again, so not over and over.
const reloadOnce = (): boolean => {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY)) < RELOAD_AGAIN_MS) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
    window.location.reload();
    return true;
};

// Whether this page is the version now on the site; null when it can't tell.
const isNewest = async (): Promise<boolean | null> => {
    const script = document.querySelector('script[type="module"][src]')?.getAttribute('src');
    if (!script) return null;
    try {
        // The address with a query isn't one the service worker answers.
        const response = await fetch('/?newest', { cache: 'no-store' });
        return response.ok ? (await response.text()).includes(script) : null;
    } catch {
        return null;
    }
};

// Opening the page gets the newest version by itself (see vite.config.ts).
// This is for a page that is already open, or was opened from the saved copy.
// Moves to a new version without asking, but only when it hardly shows: just
// after the page is opened (or returned to after a while), before it is
// really in use, and never while `isBusy`. Otherwise the new version waits
// for the next time. Use from one place only (AuthGate.tsx).
export const useAutoUpdate = (isBusy: () => boolean): void => {
    const isBusyRef = useRef(isBusy);
    useEffect(() => { isBusyRef.current = isBusy; });

    useEffect(() => {
        let registration: ServiceWorkerRegistration | undefined;
        let ready = false;
        let applying = false;
        let isCurrent = false;
        // The site has a newer version; everything this one needs is still here.
        let stale = false;
        // Another tab switched the version; this one still runs the old one.
        let outdated = false;
        let touched = false;
        let freshSince = Date.now();
        let hiddenSince: number | null = null;
        const isVisible = () => document.visibilityState === 'visible';
        const setActive = activeTabLock();

        const isFree = () => !isBusyRef.current() && !document.querySelector('[role="dialog"]');
        const isSafe = () => isVisible() && !touched && Date.now() - freshSince < FRESH_MS && isFree();
        const tryApply = async () => {
            setActive(isVisible() || isBusyRef.current());
            if (applying) return;
            if (outdated) {
                if (isSafe() || (!isVisible() && isFree())) {
                    applying = true;
                    window.location.reload();
                }
                return;
            }
            if (stale && isSafe() && reloadOnce()) return;
            if (!ready || !isSafe()) return;
            // The page is new already, only its service worker isn't: that
            // takes over without a reload.
            if (isCurrent) {
                if (!(await isOnlyActiveTab().catch(() => false)) || !ready) return;
                ready = false;
                void update(false);
                return;
            }
            if (!(await isOnlyActiveTab().catch(() => false)) || applying || !isSafe()) return;
            applying = true;
            void update(true);
            window.setTimeout(force, STUCK_MS);
        };
        const force = () => {
            // Reloaded by now, or the page is from the site if it does so here.
            if (!registration?.waiting || (isSafe() && reloadOnce())) return;
            // Now in use. If the switch comes later, it is treated like one
            // made by another tab: the page reloads only when it is free.
            applying = false;
            ready = false;
        };
        const check = () => {
            if (!isVisible() || !registration) return;
            registration.update().catch(() => {});
            // Quicker than waiting for the download of the whole new version.
            void isNewest().then(newest => {
                stale = newest === false;
                void tryApply();
            });
        };

        const wasControlled = Boolean(navigator.serviceWorker?.controller);
        const onSwitched = async () => {
            if (!wasControlled || applying || await isNewest()) return;
            outdated = true;
            void tryApply();
        };
        navigator.serviceWorker?.addEventListener('controllerchange', onSwitched);
        const update = registerSW({
            immediate: true,
            onNeedRefresh: () => {
                void isNewest().then(newest => {
                    isCurrent = newest === true;
                    ready = true;
                    void tryApply();
                });
            },
            onNeedReload: () => { if (applying) window.location.reload(); },
            onRegisteredSW: (_url, registered) => { registration = registered; },
        });

        const onVisibility = () => {
            if (!isVisible()) {
                hiddenSince = Date.now();
            } else {
                if (hiddenSince !== null && Date.now() - hiddenSince >= AWAY_MS) {
                    touched = false;
                    freshSince = Date.now();
                }
                hiddenSince = null;
                check();
            }
            void tryApply();
        };
        const onTouch = () => { if (Date.now() - freshSince > SETTLE_MS) touched = true; };
        const onType = () => { touched = true; };
        const listeners: [string, () => void][] = [['pointerdown', onTouch], ['wheel', onTouch], ['keydown', onType], ['input', onType]];
        const interval = window.setInterval(check, CHECK_INTERVAL_MS);
        // For a page that was busy for a moment, such as confirming the session.
        const retry = window.setInterval(() => { void tryApply(); }, 1000);
        document.addEventListener('visibilitychange', onVisibility);
        listeners.forEach(([name, listener]) => window.addEventListener(name, listener, { capture: true, passive: true }));
        void tryApply();
        return () => {
            window.clearInterval(interval);
            window.clearInterval(retry);
            setActive(false);
            navigator.serviceWorker?.removeEventListener('controllerchange', onSwitched);
            document.removeEventListener('visibilitychange', onVisibility);
            listeners.forEach(([name, listener]) => window.removeEventListener(name, listener, { capture: true }));
        };
    }, []);
};
