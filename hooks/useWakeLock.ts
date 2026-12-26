import { useEffect } from 'react';

// Keeps the screen (and so the page) awake while `active`. Best effort: not
// every browser can, and the device may still refuse, e.g. on low battery.
export const useWakeLock = (active: boolean): void => {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let ended = false;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(granted => {
        if (ended) void granted.release();
        else lock = granted;
      }).catch(() => { /* refused */ });
    };
    request();
    // The browser drops it whenever the page is hidden.
    document.addEventListener('visibilitychange', request);
    return () => {
      ended = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release().catch(() => {});
    };
  }, [active]);
};
