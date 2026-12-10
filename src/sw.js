const { version, urls } = __BUILD_CONFIG__;
const scope = self.registration.scope;
const cachePrefix = `subcarrier:${encodeURIComponent(new URL(scope).pathname)}:`;
const cacheName = `${cachePrefix}${version}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(urls)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      const obsolete = keys.filter((key) => key.startsWith(cachePrefix) && key !== cacheName);
      return Promise.all(obsolete.map((key) => caches.delete(key)));
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;

  if (request.mode === 'navigate') {
    // Keep the offline HTML paired with the assets from this build.
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(cacheName);
      return (await cache.match('./index.html')) ?? Response.error();
    }));
    return;
  }

  event.respondWith(caches.open(cacheName).then(async (cache) => {
    // Precached build files have one representation for every same-origin request.
    return (await cache.match(request, { ignoreVary: true })) ?? fetch(request);
  }));
});
