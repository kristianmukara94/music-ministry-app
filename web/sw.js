// The planner's service worker. It exists so the planner installs to a phone's home screen and keeps opening when the signal drops: pages, scripts,
// styles and images of this site are fetched from the network first (so a new release is never hidden behind an old copy) and the last good copy
// is used only when the network fails or takes more than a few seconds. The API is never touched: plans, songs and the session always come from
// the server, and a drafted plan is kept by the page itself (see js/mass-mobile.js), not here.
const CACHE = 'apccmma-shell-v1';
const SLOW_MS = 4000;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith('apccmma-shell-') && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

/** The network's answer, or the last good copy when it fails or is slow. */
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const fromCache = () => cache.match(request, { ignoreSearch: request.mode === 'navigate' });
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), SLOW_MS)),
    ]);
    if (response.ok && response.type === 'basic') cache.put(request, response.clone()).catch(() => undefined);
    return response;
  } catch {
    const copy = await fromCache();
    if (copy) return copy;
    // Slow but not failed: wait for the real answer rather than give none.
    return fetch(request);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/')) return;
  event.respondWith(networkFirst(request));
});
