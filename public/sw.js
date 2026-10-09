const CACHE_NAME = 'meu-chamado-v3';
const ASSETS_TO_CACHE = [
  '/',
  '/manifest.json',
  '/icons/icon-512x512.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin || event.request.method !== 'GET') {
    return;
  }

  const isRestricted = url.pathname.startsWith('/api/') ||
                       url.pathname.startsWith('/painel') ||
                       url.pathname.startsWith('/central-pastoral') ||
                       url.pathname.startsWith('/pessoas') ||
                       url.pathname.startsWith('/admin') ||
                       url.pathname.startsWith('/_next/data/');

  const isStaticAsset = url.pathname.startsWith('/_next/static/') ||
                        url.pathname.startsWith('/icons/') ||
                        url.pathname.match(/\.(png|jpg|jpeg|svg|gif|woff2?|css|js)$/i);

  event.respondWith(
    fetch(event.request)
      .then((fetchResponse) => {
        if (fetchResponse.status === 200 && isStaticAsset && !isRestricted) {
          const responseClone = fetchResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return fetchResponse;
      })
      .catch((err) => {
        return caches.match(event.request).then((response) => {
          if (response) {
            return response;
          }
          if (event.request.mode === 'navigate' && !isRestricted) {
            return caches.match('/');
          }
          throw err;
        });
      })
  );
});
