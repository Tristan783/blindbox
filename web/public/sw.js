// Minimal service worker to enable PWA installability without aggressively caching catalog.json.
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Pass through network requests directly so catalog.json and app updates stay fresh.
  if (event.request.method !== 'GET') return;
});
