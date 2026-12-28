// Part of the service worker (see vite.config.ts). Versions before this marker
// show their saved copy of the page first, and can wait for long to be
// replaced. A device coming from one of them switches right away, so its next
// reload shows the new version. From then on opening the page always gets the
// newest one, and hooks/useAutoUpdate.ts takes care of pages already open.
const MARKER = 'mind-map-opens-newest';
self.addEventListener('install', event => {
  event.waitUntil(caches.has(MARKER).then(async known => {
    if (known) return;
    await caches.open(MARKER);
    await caches.delete('mind-map-updates-itself');
    // Not awaited: it may only settle once the installing is over.
    if (self.registration.active) void self.skipWaiting();
  }));
});
