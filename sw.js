/* Офлайн-оболочка: сам чат открывается без сети.
   Веса локальной модели кэширует WebLLM своим слоем, здесь их не трогаем. */
const CACHE = 'aichat-shell-v5';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  /* чистим ТОЛЬКО свои старые оболочки: кэш весов WebLLM (webllm/…) трогать нельзя,
     иначе модель качается заново при каждом запуске */
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('aichat-shell') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  /* чужие адреса (API, CDN, веса) не перехватываем — иначе ломаем стрим */
  if (u.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
