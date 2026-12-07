/* Офлайн-оболочка: сам чат открывается без сети.
   Веса локальной модели кэширует WebLLM своим слоем, здесь их не трогаем.

   6.2.0: раньше index.html отдавался из кэша всегда (cache-first), из-за чего
   после обновления на сервере человек продолжал видеть старую версию — вплоть
   до бесконечности. Теперь для самой страницы сеть важнее кэша, а кэш остаётся
   запасным вариантом на случай, когда сети нет. */
const CACHE = 'aichat-shell-v2';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  /* чистим только свои старые оболочки: веса моделей лежат в webllm/model,
     и их удаление заставляло качать 300 МБ заново */
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith('aichat-shell') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  /* чужие адреса (API, CDN, веса) не перехватываем — иначе ломаем стрим */
  if (u.origin !== location.origin) return;

  const isPage = e.request.mode === 'navigate' || u.pathname.endsWith('/') || u.pathname.endsWith('/index.html');

  if (isPage) {
    /* сеть → кэш. Обновление доезжает сразу, а без сети страница всё равно откроется */
    e.respondWith(
      fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match(e.request).then(hit => hit || caches.match('./index.html')))
    );
    return;
  }

  /* остальное — из кэша, иначе из сети */
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      return res;
    }))
  );
});
