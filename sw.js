// Kinagin Farm Forms service worker
// App shell is precached, served cache-first (opens instantly, works with no signal) and
// refreshed in the background. Bump CACHE whenever any file below changes.
const CACHE = 'kinagin-v8';
const SHELL = [
  './',
  './index.html',
  './report.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // 'reload' skips the browser HTTP cache so we never precache a stale copy
      return Promise.all(SHELL.map(function (url) {
        return fetch(new Request(url, { cache: 'reload' })).then(function (response) {
          if (!response.ok) throw new Error(url + ' ' + response.status);
          return cache.put(url, response);
        });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) { return key !== CACHE; }).map(function (key) {
        return caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function refresh(request) {
  return fetch(request, { cache: 'no-cache' }).then(function (response) {
    if (response && response.ok && response.type === 'basic') {
      const copy = response.clone();
      return caches.open(CACHE).then(function (cache) { return cache.put(request, copy); }).then(function () { return response; });
    }
    return response;
  });
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Google Apps Script etc. go straight to the network

  event.respondWith((async function () {
    // Page loads (including start_url './' or './?source=pwa'): serve the cached shell straight away.
    if (request.mode === 'navigate') {
      const path = url.pathname;
      const isReport = /report\.html$/.test(path);
      const key = isReport ? './report.html' : './index.html';
      const cached = await caches.match(key);
      if (cached) {
        event.waitUntil(refresh(new Request(key)).catch(function () {}));
        return cached;
      }
      try { return await refresh(request); } catch (e) { return (await caches.match('./index.html')) || Response.error(); }
    }
    // Everything else same-origin: cached copy now, refresh in the background.
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) {
      event.waitUntil(refresh(request).catch(function () {}));
      return cached;
    }
    try { return await refresh(request); } catch (e) { return Response.error(); }
  })());
});
