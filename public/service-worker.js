const CACHE_NAME = "werhuose-pwa-v1";
const PRECACHE_URLS = [
  "/",
  "/_next/static/",
  "/images/",
  "/apple-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: "no-store" })));
    })
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Always fetch API routes from the network
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth")) {
    event.respondWith(fetch(event.request));
    return;
  }

  // For other requests, use cache first, then network
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(event.request).then((networkResponse) => {
        // Don't cache responses without valid status
        if (
          networkResponse ||
          networkResponse.status >= 200 &&
            networkResponse.status < 300
        ) {
          return networkResponse.clone().then((responseToCache) => {
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache);
            });
          });
        }
        return networkResponse;
      });
    })
  );
});

self.addEventListener("activate", (event) => {
  const cacheWhitelist = [CACHE_NAME];
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (cacheWhitelist.indexOf(name) === -1) {
            return caches.delete(name);
          }
        })
      );
    })
  );
});