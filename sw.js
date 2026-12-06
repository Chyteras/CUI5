// 1. 升级版本号，让浏览器强制更新新的 SW
const CACHE_NAME = 'site-cache-v2'; 

// 2. 补全截图里的核心文件（建议把常用的 HTML 和核心文件放进来）
const ASSETS = [
  './',
  './index.html',
  './4to5.html',
  './5to4.html',
  './CUI4.html',
  './CUI5-OS.html',
  './manifest.webmanifest',
  './app.js',
  './TFont.ttf',
  './offline.html',
  './favicon.ico',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// 安装时缓存所有文件
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // 不使用 addAll，改用循环单独缓存，防止某个文件 404 导致整个 SW 安装失败
      return Promise.allSettled(
        ASSETS.map(url => cache.add(url).catch(err => console.warn('缓存失败:', url)))
      );
    }).then(() => self.skipWaiting())
  );
});

// 清理旧缓存
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

// 拦截请求
self.addEventListener('fetch', (event) => {
  // 只处理 GET 请求
  if (event.request.method !== 'GET') return;

  // 1. 处理页面跳转 (HTML)
  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        // 核心改变：如果有缓存，直接秒开（内存级体验）
        // 同时发起网络请求在后台更新缓存（Stale-While-Revalidate）
        const fetchPromise = fetch(event.request).then((networkResponse) => {
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, networkResponse.clone());
          });
          return networkResponse;
        }).catch(() => {
          // 网络彻底断了，且没有缓存，才返回离线页
          return caches.match('./offline.html');
        });

        // 如果有缓存直接返回缓存，否则等网络请求
        return cachedResponse || fetchPromise;
      })
    );
    return;
  }

  // 2. 处理其他资源（字体、图标、CSS、JS、音频等）
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      // 缓存优先（适合不经常变的资源）
      if (cachedResponse) {
        // 顺便在后台更新一下缓存
        fetch(event.request).then((networkResponse) => {
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, networkResponse));
        }).catch(() => {});
        return cachedResponse;
      }
      
      // 如果没缓存，去网络拿，拿到了顺手存进缓存（比如 .wav 音频文件）
      return fetch(event.request).then((networkResponse) => {
        return caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, networkResponse.clone());
          return networkResponse;
        });
      }).catch(() => {
        // 资源加载失败的兜底
      });
    })
  );
});