const CACHE_NAME = "spyda-shell-v7";
const APP_SHELL = [
  "/",
  "/workspace",
  "/auth",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/assets/spyda-favicon-32.png",
  "/assets/spyda-icon-192.png",
  "/assets/spyda-icon-512.png",
  "/assets/spyda-icon-maskable-512.png",
  "/assets/spyda-apple-touch-icon.png",
  "/assets/spyda-logo-drive.webp"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(APP_SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Supabase and every other external service must always reach the network.
  // Caching those responses leaves balances, transactions, and auth state stale.
  if (url.origin !== self.location.origin) return;

  if (request.method !== "GET" || url.pathname.startsWith("/api/")) return;

  // Asked for fresh on purpose, such as the check for a new version.
  if (request.mode !== "navigate" && request.cache === "no-store") return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then((response) => {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("/", responseClone));
          return response;
        })
        .catch(() => caches.match("/") || caches.match("/workspace"))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      return (
        cachedResponse ||
        fetch(request).then((response) => {
          if (response.ok) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone));
          }
          return response;
        })
      );
    })
  );
});
