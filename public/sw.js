// Keeps the app, map data and textures available offline. Live API calls always go to the network.
// Replaced with a fresh stamp by every production build (vite.config.ts).
const CACHE = 'atlas-__BUILD__';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  const stamped = url.pathname.startsWith('/assets/');
  // Pages and map data must match the code that reads them, so ask the server first.
  const networkFirst = request.mode === 'navigate' || url.pathname.startsWith('/data/');
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(request);
      // Hashed build files never change; everything else is refreshed in the background.
      if (hit && stamped) return hit;
      const fresh = fetch(request, networkFirst ? { cache: 'no-cache' } : undefined).then((response) => {
        if (response.ok) void cache.put(request, response.clone());
        return response;
      });
      if (!hit) return fresh;
      event.waitUntil(fresh.catch(() => undefined));
      return networkFirst ? fresh.catch(() => hit) : hit;
    }),
  );
});
