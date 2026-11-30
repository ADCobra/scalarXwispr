const VERSION = 'jb-v8';
const SHELL = [
  '/', '/index.html', '/css/app.css', '/js/app.js', '/js/voice.js', '/js/queue.js',
  '/vendor/leaflet/leaflet.css', '/vendor/leaflet/leaflet.js',
  '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/api/localities'
];
const OFFLINE_API = { '/api/health': { ok: true, offline: true, keys: { wispr: false, gemini: false }, speech: 'browser', parser: 'offline' } };

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/stream') return;
    e.respondWith(
      fetch(req).then(res => {
        if (res.ok && url.pathname === '/api/localities') caches.open(VERSION).then(c => c.put(req, res.clone()));
        return res;
      }).catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        const body = OFFLINE_API[url.pathname] || { error: 'offline' };
        return new Response(JSON.stringify(body), { status: OFFLINE_API[url.pathname] ? 200 : 503, headers: { 'Content-Type': 'application/json' } });
      })
    );
    return;
  }

  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/index.html')));
    return;
  }

  e.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req).then(res => {
        if (res.ok && SHELL.includes(url.pathname)) caches.open(VERSION).then(c => c.put(req, res.clone()));
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
