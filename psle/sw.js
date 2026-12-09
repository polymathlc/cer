// PSLE portal service worker: lets the page install as an app.
// It caches nothing, so buyers always get fresh papers, answers and codes.
const PSLE_SW_VERSION = '1.0.0';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><title>Offline</title><body style="font-family:system-ui;padding:2rem;text-align:center"><h1>You are offline</h1><p>Connect to the internet to open your PSLE papers.</p></body>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
