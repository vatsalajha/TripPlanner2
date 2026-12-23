// Keeps the app and every answer it has already fetched readable without a signal.
// Pages and trip data go to the network first, so nothing stale shows while online.
const VERSION = "v1";
const SHELL = `shell-${VERSION}`;
const DATA = `data-${VERSION}`;
const MAX_DATA = 120;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.add("/")).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// The Cache API only stores GET requests. A POST is filed under a hash of what it asked.
async function keyFor(req) {
  if (req.method === "GET") return req.url;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(await req.clone().text()));
  return `${req.url}#${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("")}`.replace("#", "?h=");
}

async function networkFirst(req) {
  const key = await keyFor(req);
  const cache = await caches.open(DATA);
  try {
    const res = await fetch(req);
    if (res.ok) {
      await cache.put(key, res.clone());
      const keys = await cache.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DATA))) await cache.delete(k);
    }
    return res;
  } catch (e) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok && url.pathname === "/") {
        const copy = res.clone();
        e.waitUntil(caches.open(SHELL).then((c) => c.put("/", copy)));
      }
      return res;
    }).catch(() => caches.match("/")));
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/vendor/")) {
    e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        e.waitUntil(caches.open(SHELL).then((c) => c.put(e.request, copy)));
      }
      return res;
    })));
  } else if (url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/places") && url.pathname !== "/api/health") {
    e.respondWith(networkFirst(e.request));
  }
});
