// Service worker mínimo: deixa o app instalável e abre a interface mesmo se
// o servidor demorar. Rede primeiro; a API e os livros nunca são cacheados.
const CACHE = "central-estudos-v1";
const ASSETS = [
  "/",
  "/index.html",
  "/style.css",
  "/icon.svg",
  "/manifest.webmanifest",
  "/js/app.js",
  "/js/core.js",
  "/js/books.js",
  "/js/library.js",
  "/js/reader.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/") || url.pathname.startsWith("/books/")) return;
  if (e.request.headers.has("range")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
