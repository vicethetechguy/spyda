const CACHE_NAME = "spyda-shell-v7";
const SHARED_CACHE = "spyda-shared";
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
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME && key !== SHARED_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Supabase and every other external service must always reach the network.
  // Caching those responses leaves balances, transactions, and auth state stale.
  if (url.origin !== self.location.origin) return;

  // "Share to Spyda" from another app: keep it here, then open the page that collects it.
  if (request.method === "POST" && url.pathname === "/shared") {
    event.respondWith(keepShared(request).catch(() => undefined).then(() => Response.redirect("/shared", 303)));
    return;
  }

  if (request.method !== "GET" || url.pathname.startsWith("/api/") || url.pathname.startsWith("/music-files/")) return;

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

async function keepShared(request) {
  const form = await request.formData();
  await caches.delete(SHARED_CACHE);
  const cache = await caches.open(SHARED_CACHE);
  const pictures = form.getAll("pictures").filter((file) => typeof file !== "string" && file.type.startsWith("image/")).slice(0, 10);
  await Promise.all(pictures.map((file, index) => cache.put(`/shared/${index}`, new Response(file, {
    headers: { "Content-Type": file.type, "X-Name": encodeURIComponent(file.name || "Shared picture") }
  }))));
  const text = ["url", "text", "title"].map((key) => form.get(key)).filter((value) => typeof value === "string").join(" ").trim();
  if (text && !pictures.length) await cache.put("/shared/text", new Response(text));
}
