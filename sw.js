/* 孙子兵法 · 遇事不慌｜轻量在线学习版 L1.0：只缓存公开静态资源与学习内容，不接收或上报学习数据。 */
const RELEASE = 'l1.0.1';
const SHELL = 'sunzi-lite-shell-' + RELEASE;
const DATA = 'sunzi-lite-data-' + RELEASE;
const SHELL_FILES = ['./', './index.html', './app.js?v=l1.0.1', './search-engine.mjs?v=l1.0.1', './icon.svg?v=l1.0.1', './icon-192.png?v=l1.0.1', './icon-512.png?v=l1.0.1', './apple-touch-icon.png?v=l1.0.1', './manifest.webmanifest?v=l1.0.1'];
const absolute = (value) => new URL(value, self.registration.scope).href;

self.addEventListener('install', (event) => {
  // 完整内容由页面首次成功取得的同一份响应写入 DATA；此处不再重复下载约 1 MB 的内容包。
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(SHELL_FILES.map(absolute))).then(() => self.skipWaiting()));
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
