/* 遇事不慌 · 孙子兵法｜轻量在线学习版 L1.0：只缓存公开静态资源与学习内容，不接收或上报学习数据。 */
const RELEASE = 'l1.0.0';
const SHELL = 'sunzi-lite-shell-' + RELEASE;
const DATA = 'sunzi-lite-data-' + RELEASE;
const SHELL_FILES = ['./', './index.html', './styles.css', './app.js', './search-engine.mjs', './icon.svg', './icon-192.png', './apple-touch-icon.png', './manifest.webmanifest'];
const DATA_FILES = ['./data/content.json', './data/meta.json'];
const absolute = (value) => new URL(value, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(Promise.all([
    caches.open(SHELL).then((cache) => cache.addAll(SHELL_FILES.map(absolute))),
    caches.open(DATA).then((cache) => cache.addAll(DATA_FILES.map(absolute)))
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('sunzi-lite-') && ![SHELL, DATA].includes(key)).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

async function refresh(request, cacheName) {
  const response = await fetch(request);
  if (response && response.ok) await (await caches.open(cacheName)).put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/data/')) {
    event.respondWith(refresh(request, DATA).catch(async () => (await caches.match(request)) || new Response(JSON.stringify({ offline: true, error: '当前没有可用的离线内容缓存。' }), { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } })));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(refresh(request, SHELL).catch(async () => (await caches.match(absolute('./index.html'))) || (await caches.match(absolute('./'))) || new Response('离线且尚无缓存', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })));
    return;
  }
  event.respondWith(caches.match(request).then((cached) => cached || refresh(request, SHELL)));
});
