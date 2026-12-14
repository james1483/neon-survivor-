/* Neon Survivor service worker: offline play + fast repeat loads. */
const VERSION = 'mxnwr81s';
const SHELL = `ns-shell-${VERSION}`;
const ASSETS = `ns-assets-${VERSION}`;
const CORE = ['./', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png', 'icon-512.png'];

// Cache the page plus every script, style and font it references, so the game works offline after one visit.
async function precache() {
  const shell = await caches.open(SHELL);
  await shell.addAll(CORE);
  const res = await shell.match('./');
  if (!res) return;
  const html = await res.text();
  const urls = new Set();
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const u = new URL(m[1], self.registration.scope);
    if (u.origin === self.location.origin && /\.(js|css|woff2?|png|svg)$/.test(u.pathname)) urls.add(u.href);
  }
  const assets = await caches.open(ASSETS);
  await Promise.all([...urls].map((u) => assets.add(u).catch(() => {})));
  // Fonts are referenced from the stylesheet, not the page.
  const fonts = new Set();
  for (const u of urls) {
    if (!u.endsWith('.css')) continue;
    const css = await assets.match(u).then((r) => (r ? r.text() : ''));
    for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      const f = new URL(m[1], u);
      if (f.origin === self.location.origin && /\.woff2$/.test(f.pathname)) fonts.add(f.href);
    }
  }
  await Promise.all([...fonts].map((u) => assets.add(u).catch(() => {})));
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // leaderboard API etc. go straight to the network

  // Pages: network first so new versions ship immediately, cached copy when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(SHELL).then((c) => c.put('./', res.clone()));
          return res;
        })
        .catch(() => caches.match('./', { cacheName: SHELL }).then((r) => r || Response.error())),
    );
    return;
  }

  // Hashed build files, fonts and icons: cache first, fill on miss.
  event.respondWith(
    caches.match(req, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(ASSETS).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
