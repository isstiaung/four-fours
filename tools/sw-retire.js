// The off switch for offline play. See "Offline" in the README.
//
// Copied over sw.js, this takes the place of the worker that browsers already
// have, throws away what it kept, and removes itself. It answers no requests,
// so the page comes from the network, as it did before there was a worker.
//
// It has to stay in place as sw.js for as long as a browser that still has the
// old worker might come back. Never delete sw.js.

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('four-fours-')) await caches.delete(name);
      }
      await self.registration.unregister();
    })(),
  );
});
