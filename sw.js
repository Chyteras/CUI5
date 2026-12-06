// 1. 升级版本号，让浏览器强制更新新的 SW
const CACHE_NAME = 'site-cache-v3'; 

// 2. 设置缓存大小限制：64MB (64 * 1024 * 1024 字节)
const MAX_CACHE_SIZE = 64 * 1024 * 1024;

// 核心资产列表（这些文件即使超出限制也不会被清理）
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

// 核心功能：清理超出的缓存空间
async function trimCache() {
  // 防止并发执行清理任务
  if (self.isTrimming) return;
  self.isTrimming = true;

  try {
    const cache = await caches.open(CACHE_NAME);
    const requests = await cache.keys();
    
    let totalSize = 0;
    const requestSizes = new Map();

    // 1. 计算当前缓存的总大小 (通过读取 headers 中的 content-length)
    for (let req of requests) {
      const response = await cache.match(req);
      if (response) {
        // 尝试获取文件大小，如果拿不到（比如跨域或没这个头），估算为 50KB
        const length = parseInt(response.headers.get('content-length'), 10) || 50 * 1024; 
        totalSize += length;
        requestSizes.set(req, length);
      }
    }

    console.log(`[SW] 当前缓存大小: ${(totalSize / 1024 / 1024).toFixed(2)} MB`);

    // 2. 如果超过 64MB，开始清理
    if (totalSize > MAX_CACHE_SIZE) {
      console.warn(`[SW] 缓存已超过 64MB 限制，开始清理早期音频文件...`);
      
      // 获取核心文件的完整 URL 用于比对，防止误删
      const CORE_URLS = ASSETS.map(a => new URL(a, self.location.href).href);

      // 遍历缓存（Cache API 默认按插入顺序返回，最早的排在最前）
      for (let req of requests) {
        // 降到了 90% (约 57.6MB) 就停止清理，保留一定的缓冲空间
        if (totalSize <= MAX_CACHE_SIZE * 0.9) break; 

        // 如果这个文件不在核心资产列表中（通常是 .wav），就删除它
        if (!CORE_URLS.includes(req.url)) {
          const size = requestSizes.get(req) || 0;
          await cache.delete(req);
          totalSize -= size;
          console.log(`[SW] 已清理旧缓存: ${req.url.split('/').pop()}`);
        }
      }
    }
  } catch (error) {
    console.error('[SW] 清理缓存出错:', error);
  } finally {
    self.isTrimming = false;
  }
}

// 拦截请求
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // 1. 处理页面跳转 (HTML) - 缓存优先，后台更新
  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        const fetchPromise = fetch(event.request).then((networkResponse) => {
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, networkResponse.clone());
          });
          return networkResponse;
        }).catch(() => caches.match('./offline.html'));

        return cachedResponse || fetchPromise;
      })
    );
    return;
  }

  // 2. 处理其他资源（字体、图标、CSS、JS、音频等）
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        // 有缓存直接返回，并在后台静默更新
        fetch(event.request).then((networkResponse) => {
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, networkResponse));
        }).catch(() => {});
        return cachedResponse;
      }
      
      // 没缓存，去网络拿，拿到了顺手存进缓存
      return fetch(event.request).then((networkResponse) => {
        return caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, networkResponse.clone());
          // 👉 重点：每次存入新文件（比如新听了段音频）后，触发空间检查
          trimCache(); 
          return networkResponse;
        });
      }).catch(() => {
        // 资源加载失败的兜底
      });
    })
  );
});