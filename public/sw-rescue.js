// Part of the service worker (see vite.config.ts). Versions before this file
// could wait forever to be replaced while any other tab was open, even one in
// the background. A device coming from one of them switches right away, so its
// next reload shows the new version. From then on hooks/useAutoUpdate.ts
// chooses the moment.
const MARKER = 'mind-map-updates-itself';
self.addEventListener('install', event => {
  event.waitUntil(caches.has(MARKER).then(async known => {
    if (known) return;
    await caches.open(MARKER);
    // Not awaited: it may only settle once the installing is over.
    if (self.registration.active) void self.skipWaiting();
  }));
});
