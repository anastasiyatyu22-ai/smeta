// Офлайн-режим: отдаём файлы из кэша сразу, а в фоне скачиваем свежую версию.
// Обновление приложения появится при следующем запуске.
const CACHE = 'smeta-v5';
const FILES = ['./', './index.html', './plan.js', './three.min.js', './manifest.json', './icon-192.png', './icon-512.png',
  './apple-touch-icon.png', './fonts/manrope-cyrillic.woff2', './fonts/manrope-latin.woff2', './fonts/manrope-latin-ext.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('smeta-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './index.html' : e.request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key, { ignoreSearch: true });
    const fresh = fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok && !r.redirected) cache.put(key, r.clone());
      return r;
    });
    if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
    return fresh;
  })());
});
