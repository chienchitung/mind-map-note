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
const FORCED_KEY = 'mind-map-update-forced-at';
const FORCE_AGAIN_MS = 10 * 60 * 1000;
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
            if (!ready || !isSafe()) return;
            if (!(await isOnlyActiveTab().catch(() => false)) || applying || !isSafe()) return;
            applying = true;
            void update(true);
            window.setTimeout(() => { void force(); }, STUCK_MS);
        };
        // Still on the old version: drops its service worker, so that the page
        // loads from the site itself and sets up the new one.
        const force = async () => {
            if (!registration?.waiting) return;
            const forcedAt = Number(sessionStorage.getItem(FORCED_KEY));
            // Without the site, there would be no page at all.
            const isOnline = await fetch('/sw.js', { method: 'HEAD', cache: 'no-store' }).then(response => response.ok, () => false);
            if (Date.now() - forcedAt > FORCE_AGAIN_MS && isOnline && isSafe() && await isOnlyActiveTab().catch(() => false)) {
                sessionStorage.setItem(FORCED_KEY, String(Date.now()));
                await registration.unregister();
                window.location.reload();
                return;
            }
            // Now in use. If the switch comes later, it is treated like one
            // made by another tab: the page reloads only when it is free.
            applying = false;
            ready = false;
        };
        const check = () => {
            if (isVisible()) registration?.update().catch(() => {});
        };

        const wasControlled = Boolean(navigator.serviceWorker?.controller);
        const onSwitched = () => {
            if (!wasControlled || applying) return;
            outdated = true;
            void tryApply();
        };
        navigator.serviceWorker?.addEventListener('controllerchange', onSwitched);
        const update = registerSW({
            immediate: true,
            onNeedRefresh: () => { ready = true; void tryApply(); },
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
