// Sol.16 Candles app: keeps the shop opening on slow or no internet.
// Pages always come fresh from the internet first; the saved copy is only a fallback.
const CACHE = 'sol16-v2';
const CORE = ['/', '/app.css', '/app.js', '/qr.js', '/products.js', '/live.js', '/img/cover4.jpg', '/img/logo.png', '/icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.pathname.startsWith('/api/')) return; // orders are never cached
  const font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (u.origin !== location.origin && !font) return;

  if (r.mode === 'navigate') {
    const key = u.pathname === '/index.html' ? '/' : u.pathname;
    e.respondWith(fetch(r).then(res => {
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))); }
      return res;
    }).catch(async () => (await caches.match(key)) || (await caches.match('/')) || Response.error()));
    return;
  }
  if (u.pathname === '/products.js') { // prices: always the newest when online
    e.respondWith(fetch(r).then(res => {
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(r, copy))); }
      return res;
    }).catch(async () => (await caches.match(r)) || Response.error()));
    return;
  }
  // Photos, styles, scripts: show the saved copy at once and refresh it in the background.
  const fresh = fetch(r).then(async res => {
    if (res.ok || res.type === 'opaque') { const copy = res.clone(); await (await caches.open(CACHE)).put(r, copy); }
    return res;
  });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.match(r).then(hit => hit || fresh));
});
