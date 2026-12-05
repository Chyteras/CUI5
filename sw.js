const CACHE_NAME = 'site-cache-v1';
const ASSETS = [
  './',
  './index.html',
  './4to5.html',
  './5to4.html',
  './CUI4.html',
  './CUI5-OS.html',
  './TFont.ttf',
  './offline.html',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// 安装时缓存所有文件
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

// 清理旧缓存
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// 拦截请求
self.addEventListener('fetch', (event) => {
  // 如果是页面跳转（比如打开 4to5.html）
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() =>
        caches.match(event.request).then((cached) => {
          return cached || caches.match('./offline.html');
        })
      )
    );
    return;
  }

  // 其他资源（字体、图标、CSS等）优先用缓存
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});