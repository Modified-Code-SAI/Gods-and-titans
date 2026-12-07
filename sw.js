// Service worker (DESIGN 11 "Offline"): the installed game, or a second visit, starts without a network.
//
// Network first, always: online, every file comes from the server exactly as before (a deploy is seen at
// once, and a tab never mixes old and new modules, because the bundle's file names carry their hash). Each
// good answer is also kept in the cache, and when the network fails the kept copy answers instead. So a game
// against the computer, the campaign or a replay plays offline; an online match still needs the network.
//
// On install the files the deployed page needs to start are fetched into the cache up front, from the list
// tools/build-site.mjs writes (precache.json); the unbundled source tree has no list and caches as it goes.
// Only this origin's GETs are touched: PeerJS signalling and anything else cross-origin go past untouched.
const CACHE = 'mythicwar-v1';
const PRECACHE = 'precache.json';
const PRECACHE_CONCURRENCY = 6;
let latestPrecache = null;

/** May this answer be kept? A whole (not a partial range), successful, same-origin answer. */
function keepable(res) {
  return !!res && res.status === 200 && (res.type === 'basic' || res.type === 'default');
}

/** True for immutable content-hashed bundles, versioned stylesheets (?v=) and vendored fonts. */
function isImmutable(url) {
  const u = new URL(url, self.location.href);
  return /\/src\/app\/[^/]+-[A-Za-z0-9_-]{6,}\.js$/.test(u.pathname)
    || (u.pathname.endsWith('.css') && u.searchParams.has('v'))
    || u.pathname.includes('/vendor/fonts/');
}

async function precache() {
  const cache = await caches.open(CACHE);
  let list = null;
  try {
    const res = await fetch(PRECACHE, { cache: 'no-store' });
    if (res.ok) {
      const parsed = await res.json();
      if (Array.isArray(parsed)) {
        list = parsed;
        if (keepable(res)) await cache.put(PRECACHE, res.clone());
      }
    }
  } catch {
    return; // no list (the source tree) or no network: cache as the page loads
  }
  const urls = list ? ['./', ...list] : ['./'];
  // Only record a precache set when precache.json loaded cleanly so a 404/503 never wipes cached bundles.
  if (list) latestPrecache = new Set(urls.map((u) => new URL(u, self.location.href).href));
  // Bounded parallel fetch, forgiving per file so one missing asset never breaks install.
  for (let i = 0; i < urls.length; i += PRECACHE_CONCURRENCY) {
    await Promise.all(urls.slice(i, i + PRECACHE_CONCURRENCY).map(async (url) => {
      try {
        if (isImmutable(url) && await cache.match(url)) return;
        const res = await fetch(url, { cache: 'no-cache' });
        if (keepable(res)) await cache.put(url, res);
      } catch { /* keep going */ }
    }));
  }
}

/** Drop superseded content-hashed bundle chunks and versioned stylesheets from previous deploys. */
async function pruneStale() {
  const cache = await caches.open(CACHE);
  if (typeof cache.keys !== 'function' || typeof cache.delete !== 'function') return;
  let keep = latestPrecache;
  if (!keep) {
    try {
      const saved = await cache.match(PRECACHE);
      if (saved && saved.ok) {
        const list = await saved.json();
        if (Array.isArray(list)) keep = new Set(['./', ...list].map((u) => new URL(u, self.location.href).href));
      }
    } catch { /* ignore unreadable saved manifest */ }
  }
  if (!keep) return;
  let multiTab = false;
  if (self.clients && typeof self.clients.matchAll === 'function') {
    try {
      const wins = await self.clients.matchAll({ type: 'window' });
      multiTab = wins.length > 1;
    } catch { /* ignore */ }
  }
  for (const req of await cache.keys()) {
    const href = typeof req === 'string' ? req : req.url;
    if (!href || keep.has(href)) continue;
    if (!isImmutable(href)) continue;
    // Keep old JS chunks alive while multiple tabs may still be running an older deploy.
    if (multiTab && /\/src\/app\/[^/]+\.js$/.test(new URL(href, self.location.href).pathname)) continue;
    await cache.delete(req);
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (keepable(res) && !req.headers.has('range')) cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.status >= 500) {
      const hit = (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true }));
      if (hit) return hit;
    }
    if (keepable(res) && !req.headers.has('range')) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true }));
    if (hit) return hit;
    // The page itself, by whatever URL it was opened (./, index.html, ?daily=…): the kept start page.
    if (req.mode === 'navigate') {
      const page = (await cache.match('./')) || (await cache.match('index.html', { ignoreSearch: true }));
      if (page) return page;
    }
    throw err;
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await pruneStale();
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(isImmutable(req.url) ? cacheFirst(req) : networkFirst(req));
});
