/* =========================================================================
 * sw.js — Service Worker（离线可安装 PWA 的核心）
 *
 * 策略：
 *   - install：预缓存应用外壳（app shell），完成后 skipWaiting 立即激活。
 *   - activate：清理旧版本缓存，clients.claim 接管所有页面。
 *   - fetch：
 *       · 导航请求（HTML）→ network-first，失败回退缓存 './index.html'，再 offline.html。
 *       · 静态资产（/js/ /css/ /assets/）→ stale-while-revalidate。
 *       · 其余请求 → 直接走网络。
 * ========================================================================= */
'use strict';

// ⚠️ 改动 /js/ 下的文件时，除了给引用端 (?v=n) 递增，也要 +1 这个缓存名，
//    让 activate 里清理旧缓存的逻辑生效（旧缓存里可能存着同一个 URL 的旧版本）。
// v20：服务端关闭「裸链接全公开」，旧缓存里存着未授权时期抓到的数据，
//      必须换缓存名让 activate 把旧数据全部清掉，否则会看到过期内容。
var CACHE = 'lego-pwa-v26-white-edges';

// 预缓存清单（相对 sw.js 所在目录解析）
var PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/base.css',
  './css/app.css',
  './js/store.js',
  './js/backend-sync.js',
  './js/app.js',
  './js/pwa.js',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png'
];

// 静态资产目录前缀（用于 stale-while-revalidate）
var STATIC_DIRS = ['/js/', '/css/', '/assets/'];

/* ---------- install ---------- */
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // 缓存失败不影响安装（个别资源缺失仍可用其余）
      return cache.addAll(PRECACHE).catch(function () { return Promise.resolve(); });
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

/* ---------- activate ---------- */
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (k) {
          if (k !== CACHE) return caches.delete(k);
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

/* ---------- 工具：是否静态资产 ---------- */
function isStaticAsset(url) {
  return STATIC_DIRS.some(function (dir) {
    return url.pathname.indexOf(dir) !== -1;
  });
}

function isNavigation(req) {
  return req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') !== -1;
}

/* ---------- fetch ---------- */
self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 跨域不拦截

  // 导航请求：network-first
  if (isNavigation(req)) {
    event.respondWith(
      fetch(req)
        .then(function (res) {
          // 命中最新网络响应即写入缓存
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
          return res;
        })
        .catch(function () {
          return caches.match(req).then(function (cached) {
            if (cached) return cached;
            return caches.match('./index.html').then(function (idx) {
              return idx || caches.match('./offline.html');
            });
          });
        })
    );
    return;
  }

  // 静态资产：stale-while-revalidate
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.open(CACHE).then(function (cache) {
        return cache.match(req).then(function (cached) {
          var network = fetch(req).then(function (res) {
            cache.put(req, res.clone());
            return res;
          }).catch(function () { return cached; });
          return cached || network;
        });
      })
    );
    return;
  }

  // 其余：直接网络
  event.respondWith(fetch(req).catch(function () { return caches.match(req); }));
});

/* ---------- 接收 skipWaiting 指令 ---------- */
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
