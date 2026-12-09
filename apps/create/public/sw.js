// Create's service worker: keeps the app on this device so it opens and works
// without a connection.
//
// - Pages (/ and /view): fetched fresh when online, from this device when not.
//   Each time a page is fetched, every script, style sheet and font it names is
//   stored too, so the next visit works offline in full.
// - /_next/static/ files: their names change whenever their contents do, so a
//   stored copy is always right. Served from this device first.
// - Dataset copies are not handled here. The page keeps them in their own cache
//   (loguebio-datasets-v1), which this worker never deletes.
//
// Registered only in production builds (components/OfflineSupport.tsx).

const SHELL = "loguebio-create-shell-v1";
const PAGES = ["/", "/view"];
const EXTRAS = ["/icon.svg", "/apple-icon.png", "/favicon.ico"];

const STATIC = /\/_next\/static\/[^"'\s)\\<>]+/g;
const BARE = /(?:^|["'\\(])(static\/(?:chunks|css|media)\/[^"'\s)\\<>]+)/g;

/** Every /_next/static address a page or style sheet names, including those inside Next's inline data. */
function assetsIn(text) {
  const out = new Set();
  for (const m of text.matchAll(STATIC)) out.add(m[0]);
  for (const m of text.matchAll(BARE)) out.add(`/_next/${m[1]}`);
  return out;
}

async function store(cache, url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  await cache.put(url, res.clone());
  return res;
}

/** Stores the pages, everything they name, and the fonts their style sheets name. */
async function refresh() {
  const cache = await caches.open(SHELL);
  const assets = new Set();
  await Promise.all(PAGES.map(async (p) => {
    const res = await store(cache, p);
    for (const a of assetsIn(await res.text())) assets.add(a);
  }));
  const missing = [];
  for (const a of assets) if (!(await cache.match(a))) missing.push(a);
  await Promise.all(missing.map(async (a) => {
    const res = await store(cache, a).catch(() => null);
    if (res && a.endsWith(".css")) {
      for (const f of assetsIn(await res.text())) if (!(await cache.match(f))) await store(cache, f).catch(() => null);
    }
  }));
  await Promise.all(EXTRAS.map((e) => store(cache, e).catch(() => null)));
  // Files from earlier versions of the app that no current page names.
  const fonts = new Set();
  for (const a of assets) if (a.endsWith(".css")) { const r = await cache.match(a); if (r) for (const f of assetsIn(await r.text())) fonts.add(f); }
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith("/_next/static/") && !assets.has(path) && !fonts.has(path)) await cache.delete(req);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(refresh().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("loguebio-create-shell-") && key !== SHELL) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "refresh") event.waitUntil(refresh().catch(() => undefined));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/datasets/")) return;

  if (req.mode === "navigate") {
    const page = PAGES.includes(url.pathname) ? url.pathname : "/";
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && PAGES.includes(url.pathname)) {
          const cache = await caches.open(SHELL);
          await cache.put(url.pathname, res.clone());
        }
        return res;
      } catch {
        return (await caches.match(page)) || (await caches.match("/")) || Response.error();
      }
    })());
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith((async () => {
      const hit = await caches.match(url.pathname);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) { const cache = await caches.open(SHELL); await cache.put(url.pathname, res.clone()); }
      return res;
    })());
    return;
  }

  if (EXTRAS.includes(url.pathname)) {
    event.respondWith(fetch(req).catch(async () => (await caches.match(url.pathname)) || Response.error()));
  }
});
