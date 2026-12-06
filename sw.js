const CACHE_NAME = 'site-cache-v4'; // 版本号升到 v4，强制覆盖旧版

// 缓存大小限制：64MB
const MAX_CACHE_SIZE = 64 * 1024 * 1024;

// 核心资产列表（绝不会被 64MB 清理机制误删）
const CORE = [
  './',
  './index.html',
  './4to5.html',
  './5to4.html',
  './CUI4.html',
  './CUI5-OS.html',
  './site.webmanifest',
  './manifest.webmanifest',
  './app.js',
  './TFont.ttf',
  './offline.html',
  './favicon.ico',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/web-app-manifest-192x192.png',
  './icons/web-app-manifest-512x512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.svg',
  './icons/favicon-96x96.png'
];

// ----------------- 安装与激活 -----------------

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // 使用 Promise.allSettled，防止某个文件 404 导致整个 SW 安装失败
      return Promise.allSettled(
        CORE.map(url => cache.add(url).catch(err => console.warn('缓存失败:', url)))
      );
    }).then(() => self.skipWaiting())
  );
});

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

// ----------------- 64MB 容量限制逻辑 -----------------

async function trimCache() {
  if (self.isTrimming) return;
  self.isTrimming = true;

  try {
    const cache = await caches.open(CACHE_NAME);
    const requests = await cache.keys();
    let totalSize = 0;
    const requestSizes = new Map();

    // 统计当前大小
    for (let req of requests) {
      const response = await cache.match(req);
      if (response) {
        const length = parseInt(response.headers.get('content-length'), 10) || 50 * 1024; 
        totalSize += length;
        requestSizes.set(req, length);
      }
    }

    if (totalSize > MAX_CACHE_SIZE) {
      console.warn(`[SW] 缓存超限 (${(totalSize / 1024 / 1024).toFixed(2)} MB)，开始清理非核心文件...`);
      const CORE_URLS = CORE.map(a => new URL(a, self.location.href).href);

      for (let req of requests) {
        if (totalSize <= MAX_CACHE_SIZE * 0.9) break; // 降到 57.6MB 以下就停手

        if (!CORE_URLS.includes(req.url)) { // 保护核心文件不被删
          const size = requestSizes.get(req) || 0;
          await cache.delete(req);
          totalSize -= size;
          console.log(`[SW] 已清理缓存: ${req.url.split('/').pop()}`);
        }
      }
    }
  } catch (error) {
    console.error('[SW] 清理缓存出错:', error);
  } finally {
    self.isTrimming = false;
  }
}

// ----------------- 拦截请求核心逻辑 -----------------

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 1. 非 GET 请求，直接放行
  if (event.request.method !== 'GET') return;

  // 2. 吸收新代码优点：只接管同源请求，第三方（Cloudflare Worker、wttr.in、cdnjs 等）直接放行！
  if (url.origin !== location.origin) return;

  // 3. 处理页面跳转 (HTML) —— 极致秒开策略
  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        // 如果有缓存，直接返回页面（秒开），后台静默去拉取最新页面
        const fetchPromise = fetch(event.request).then((networkResponse) => {
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, networkResponse.clone());
          });
          return networkResponse;
        }).catch(() => caches.match('./offline.html')); // 网络断了就显示离线页

        return cachedResponse || fetchPromise;
      })
    );
    return;
  }

  // 4. 处理其他同源资源（JS、CSS、字体、图片、音频）
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      // 如果有缓存：直接返回缓存，并在后台更新
      if (cachedResponse) {
        fetch(event.request).then((networkResponse) => {
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, networkResponse.clone());
            trimCache(); // 触发大小检查
          });
        }).catch(() => {}); // 后台更新失败就算了，不影响用户
        return cachedResponse;
      }

      // 如果没缓存：去网络拿。吸收新代码的 3 秒超时防卡死机制
      const networkFetch = fetch(event.request).then((networkResponse) => {
        return caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, networkResponse.clone());
          trimCache(); // 触发大小检查
          return networkResponse;
        });
      });

      // 超时炸弹：超过 3 秒没拿到，就放弃
      const timeoutFetch = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('网络超时')), 3000);
      });

      // 跑马圈地
      return Promise.race([networkFetch, timeoutFetch])
        .catch(() => {
          // 如果连网络都拿不到（且没缓存），什么都不返回（让它自然报错即可，或者返回占位图）
        });
    })
  );
});