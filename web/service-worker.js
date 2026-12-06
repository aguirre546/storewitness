/* This worker keeps only an unavailable page and its presentation assets.
   Status, history, API calls, store URLs and private credentials stay network-only. */
const CACHE_PREFIX = 'storewitness-offline-';
const CACHE_NAME = CACHE_PREFIX + '2026-12-06-v1';
const OFFLINE_URL = '/offline';
const OFFLINE_ASSETS = [OFFLINE_URL, '/mobile.css', '/icons/app-192.png', '/icons/app-512.png', '/icons/apple-touch-icon.png', '/icons/maskable-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(OFFLINE_ASSETS)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  // Updates activate only after the user chooses Refresh. Never interrupt a camera.
  if (event.data?.type === 'ACTIVATE_UPDATE') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(new Request(request, {cache: 'no-store'})); }
      catch {
        return (await caches.match(OFFLINE_URL, {cacheName: CACHE_NAME})) || new Response('Store status unavailable. Connect to the internet and try again.', {status:503, headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}});
      }
    })());
    return;
  }
  // An exact allowlist excludes query strings and any future private endpoints.
  if (url.search || !OFFLINE_ASSETS.includes(url.pathname)) return;
  event.respondWith(fetch(request).catch(async () => (await caches.match(url.pathname, {cacheName:CACHE_NAME})) || Response.error()));
});
