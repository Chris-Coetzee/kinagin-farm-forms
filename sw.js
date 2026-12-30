// Kinagin Farm Forms service worker
// The app shell is precached and served cache-first so the app opens instantly
// with no signal, then refreshes in the background.
// Bump CACHE whenever any file below changes.
const CACHE = 'kinagin-v33';
const SHELL = [
  './',
  './index.html',
  './report.html',
  './setup-qr.html',
  './qr-scan.js',
  './service-due.js',
  './sounds.js',
  './ica30.js',
  './training.js',
  './prestart.js',
  './spray-calc.js',
  './vendor/jsQR.js',
  './vendor/qrcode-generator.js',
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

function shellKeyFor(url) {
  const path = url.pathname;
  if (/report\.html$/.test(path)) return './report.html';
  if (/setup-qr\.html$/.test(path)) return './setup-qr.html';
  return './index.html';
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Only this app's own files. Google Sheet sync and report requests always go to the network.
  if (url.origin !== self.location.origin) return;
  // Hash fragments such as #setup?key=... are never part of the request. A
  // navigation to the app still receives the cached index.html.

  event.respondWith((async function () {
    // config.json must be network-first so phones pick up a new farm sync URL.
    // A successful copy is kept only as an offline fallback; it is never served first when online.
    if (url.pathname.endsWith('/config.json') || url.pathname.endsWith('config.json')) {
      try {
        const response = await fetch(request, { cache: 'no-store' });
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          const cache = await caches.open(CACHE);
          await cache.put(request, copy);
        }
        return response;
      } catch (e) {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        return Response.error();
      }
    }
    // Page loads (including start_url './' or './?source=pwa'): serve the cached shell straight away.
    if (request.mode === 'navigate') {
      const key = shellKeyFor(url);
      const cached = await caches.match(key, { ignoreSearch: true });
      if (cached) {
        event.waitUntil(refresh(new Request(key)).catch(function () {}));
        return cached;
      }
      try { return await refresh(request); } catch (e) { return (await caches.match(key)) || (await caches.match('./index.html')) || Response.error(); }
    }
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) {
      event.waitUntil(refresh(request).catch(function () {}));
      return cached;
    }
    try { return await refresh(request); } catch (e) { return Response.error(); }
  })());
});
