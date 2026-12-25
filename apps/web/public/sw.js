// BimbelDesk service worker: makes the app installable and keeps the static shell available.
//
// What it caches, and only this:
//   - the offline page, the icons and the manifest (versioned per build, see VERSI);
//   - content-hashed build files under /assets/ (cache-first: a hash never changes content).
// What it never caches: /api/* and every other response. Pages are always fetched from the
// network (network-first), so a new deploy is picked up on the next navigation, and no student,
// guardian or invoice data is ever left behind on a shared device.
//
// VERSI is replaced with a build id by the Vite build (vite.config.ts), so every deploy ships a
// byte-different sw.js; the browser installs it, and the new worker takes over straight away.
// That is safe because the worker never serves an old index.html: at worst an open tab keeps
// running the bundle it already loaded until it is next navigated or reloaded.
const VERSI = '__BUILD_ID__';
const SHELL = `bimbeldesk-shell-${VERSI}`;
const ASET = 'bimbeldesk-assets';
const ASET_MAKS = 300;
const OFFLINE = '/offline.html';
const PRA = [OFFLINE, '/icon.svg', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png'];
const STATIS = new Set(PRA);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(PRA.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    // Drop older shells and caches from earlier versions of this worker. Hashed assets are shared
    // across versions (a tab still on the previous bundle may lazy-load from them) and trimmed by size.
    const nama = await caches.keys();
    await Promise.all(nama.filter(k => k !== SHELL && k !== ASET).map(k => caches.delete(k)));
    await pangkas();
    await self.clients.claim();
  })());
});

/** Keeps the asset cache bounded: removes the oldest entries beyond ASET_MAKS. */
async function pangkas() {
  const c = await caches.open(ASET);
  const kunci = await c.keys();
  await Promise.all(kunci.slice(0, Math.max(0, kunci.length - ASET_MAKS)).map(k => c.delete(k)));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    // Network-first, never cached: offline shows the static offline page.
    e.respondWith(fetch(req).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()));
    return;
  }

  if (url.pathname.startsWith('/assets/') && !url.search) {
    e.respondWith((async () => {
      const ada = await caches.match(req, { cacheName: ASET });
      if (ada) return ada;
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const salinan = res.clone();
        e.waitUntil(caches.open(ASET).then(c => c.put(req, salinan)));
      }
      return res;
    })());
    return;
  }

  if (STATIS.has(url.pathname) && !url.search) {
    // Shell files: network first so a changed icon or manifest shows up, the cached copy offline.
    e.respondWith(fetch(req).catch(async () => (await caches.match(req, { cacheName: SHELL })) ?? Response.error()));
  }
  // Anything else goes to the network untouched.
});
