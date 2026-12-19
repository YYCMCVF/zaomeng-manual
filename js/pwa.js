/* =========================================================================
 * pwa.js — Service Worker 注册 + 更新提示（index / admin 共用，最后加载）
 *
 * 行为：
 *   - 注册 './sw.js'（scope 为当前目录）。
 *   - 监听 onupdatefound：当非首次安装（已有旧 SW 在等待）时，
 *     显示「新版本可用，点击刷新」提示条，点击后 skipWaiting + reload。
 * ========================================================================= */
(function () {
  'use strict';

  var isFirstInstall = false;

  function showUpdateBar() {
    if (document.getElementById('pwa-update-bar')) return;
    var bar = document.createElement('div');
    bar.id = 'pwa-update-bar';
    bar.setAttribute('role', 'button');
    bar.tabIndex = 0;
    bar.textContent = '新版本可用，点击刷新';
    bar.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:calc(16px + env(safe-area-inset-bottom,0px))',
      'transform:translateX(-50%)',
      'padding:10px 18px',
      'border-radius:999px',
      'background:#FF4D2E',
      'color:#fff',
      'font:600 13px/1 system-ui,sans-serif',
      'box-shadow:0 4px 20px rgba(0,0,0,.18)',
      'cursor:pointer',
      'z-index:9999'
    ].join(';');
    function refresh() {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        // 通知等待中的 worker 立即生效
        var busy = false;
        navigator.serviceWorker.getRegistration().then(function (reg) {
          if (reg && reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            busy = true;
          }
          // 若已无 controller（首次）则不刷新
          if (busy || navigator.serviceWorker.controller) {
            setTimeout(function () { location.reload(); }, 120);
          }
        });
      } else {
        location.reload();
      }
    }
    bar.addEventListener('click', refresh);
    bar.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') refresh();
    });
    document.body.appendChild(bar);
  }

  function register() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').then(function (reg) {
        // 首次安装时 waiting 为 null，视为首装
        isFirstInstall = !reg.active;

        reg.addEventListener('updatefound', function () {
          var installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', function () {
            // 新 worker 安装完成且存在旧 controller → 提示更新
            if (installing.state === 'installed') {
              if (navigator.serviceWorker.controller) {
                showUpdateBar();
              }
            }
          });
        });
      }).catch(function (err) {
        // 注册失败不影响页面核心功能，仅打印
        console.warn('[PWA] Service Worker 注册失败：', err);
      });
    });
  }

  // SW 收到 SKIP_WAITING 后自行激活
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      // 由刷新动作触发，避免重复刷新
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', register);
  } else {
    register();
  }
})();
