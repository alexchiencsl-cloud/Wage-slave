'use strict';

const CACHE_VERSION = 'shechang-v3';
const STATIC_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './questions.js',
  './app.js',
  './manifest.webmanifest',
  './assets/avatars/boss-1.webp',
  './assets/avatars/boss-2.webp',
  './assets/avatars/boss-3.webp',
  './assets/avatars/boss-4.webp',
  './assets/avatars/boss-5.webp',
  './assets/templates/promotion.webp',
  './assets/templates/termination.webp',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/og-cover.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // HTML 導覽採 NetworkFirst，確保玩家能拿到最新版本，離線時退回快取
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(request, copy));
          return res;
        })
        .catch(() => caches.match(request).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // 靜態資源（CSS、JS、WebP 圖片）採 CacheFirst，實現秒開與離線遊玩
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(request, copy));
        }
        return res;
      });
    })
  );
});
