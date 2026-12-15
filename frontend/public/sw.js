const CACHE = 'prepnest-shell-v1';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const root = new URL('./', self.registration.scope);
    const shell = new URL('index.html', root);
    const response = await fetch(shell);
    if (!response.ok) throw new Error('Unable to cache app shell');
    const html = await response.clone().text();
    await cache.put(root, response);
    const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
      .map((match) => new URL(match[1], root))
      .filter((url) => url.origin === root.origin);
    assets.push(new URL('survival-preview.html', root));
    assets.push(new URL('survival-engineering.css', root));
    assets.push(new URL('survival-extra.js', root));
    assets.push(new URL('survival-engineering.js', root));
    await cache.addAll(assets);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (request.mode === 'navigate') {
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch { return (await cache.match(request, { ignoreSearch: true })) || (await cache.match(new URL('./', self.registration.scope))); }
    }
    return (await cache.match(request, { ignoreSearch: true })) || fetch(request).then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    });
  })());
});
