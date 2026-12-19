/* =========================================================================
 * app.js — 展示端（index.html）业务逻辑 · 费乐 FEELO 风
 *
 * 页面（hash 路由）：
 *   '#/'            图纸：居中标题 + 搜索入口 + 彩色横幅卡 + 分类 + 双列产品卡
 *   '#/tutorial'    教程：搜索框 + 左侧分类栏 + 右侧列表（3D / 平面标签）
 *   '#/bookshelf'   书架：收藏的产品（♥ 持久化于 lego:favorites）
 *   '#/mine'        我的：资料卡 + 统计 + 菜单（后台 / 刷新 / 关于）
 *   '#/p/:no'       产品详情：完整 3D 成品 / 原图 / 同屏对比
 *
 * 数据访问一律通过 window.Store（store.js），不直连后端 /api。
 * ========================================================================= */
(function () {
  'use strict';

  var S = window.Store;
  var view = null;
  var toastEl = null;

  var pageUrls = [];      // 当前页 objectURL 注册表
  var renderToken = 0;    // 防止异步回填时视图已切换导致泄漏
  var bannerTimer = null; // 横幅轮播定时器

  var FAV_KEY = 'favorites';
  var TAGLINES = ['复刻经典机械奇迹', '探索机械奥秘', '仿真车型，演绎机械之美', '点亮想象空间', '小手拼出大世界', '快乐搭建每一刻'];
  var BC_COLORS = ['bc-yellow', 'bc-blue', 'bc-teal', 'bc-red'];

  /* ---------- 客户分享模式（只展示指定产品） ---------- */
  function getQueryParam(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(location.search || '');
    if (!m) return '';
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); }
    catch (e) { return m[1]; }
  }

  function hashProductNo(hash) {
    var m = /^#\/p\/(.+)$/.exec(hash || '');
    if (!m) return '';
    try { return decodeURIComponent(m[1]); }
    catch (e) { return m[1]; }
  }

  function shareUrlFor(no, token) {
    var encoded = encodeURIComponent(no);
    var tokenPart = token ? '&token=' + encodeURIComponent(token) : '';
    if (typeof URL === 'function') {
      try {
        var url = new URL(location.href);
        url.searchParams.set('share', '1');
        url.searchParams.set('no', String(no));
        if (token) url.searchParams.set('token', String(token));
        else url.searchParams.delete('token');
        url.hash = '#/p/' + encoded;
        return url.toString();
      } catch (e) { /* 回退到字符串拼接 */ }
    }
    var base = location.href.split('#')[0];
    var sep = base.indexOf('?') >= 0 ? '&' : '?';
    return base + sep + 'share=1&no=' + encoded + tokenPart + '#/p/' + encoded;
  }

  function requestShareToken(no) {
    if (typeof fetch === 'undefined') return Promise.resolve('');
    return fetch('/api/share-links/' + encodeURIComponent(no), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (json) { return (json && json.data && json.data.token) || ''; })
      .catch(function () { return ''; });
  }

  var SHARE_MODE = getQueryParam('share') === '1';
  var SHARE_TARGET_NO = SHARE_MODE ? (hashProductNo(location.hash) || getQueryParam('no')) : '';

  /* ---------- 工具 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function toast(msg, type) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.className = 'toast show' + (type ? ' ' + type : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.className = 'toast'; }, 2200);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function track(url) { if (url) pageUrls.push(url); return url; }
  function revokePage() {
    pageUrls.forEach(function (u) { S.revokeUrl(u); });
    pageUrls.length = 0;
    if (bannerTimer) { clearInterval(bannerTimer); bannerTimer = null; }
  }

  function thumbFallback(name, idx) {
    var ch = String(name || '').trim().charAt(0) || '积';
    return '<span class="thumb-fb fb-' + ((idx == null ? 0 : idx) % 4) + '">' + escapeHtml(ch) + '</span>';
  }

  function brickSvg(color) {
    color = color || '#D7DBE8';
    return '<svg class="ph" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<rect x="7" y="16" width="34" height="22" rx="5" fill="' + color + '"/>' +
      '<circle cx="18" cy="14" r="4.5" fill="' + color + '"/>' +
      '<circle cx="30" cy="14" r="4.5" fill="' + color + '"/></svg>';
  }

  var SEARCH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>';
  var BACK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';
  var ARROW_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>';
  var HEART_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.8-10-9.3C.4 8.6 2.1 5 5.6 5c2 0 3.5 1.1 4.4 2.7C10.9 6.1 12.4 5 14.4 5 17.9 5 19.6 8.6 18 11.7 15.5 16.2 12 21 12 21z"/></svg>';
  var GEAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg>';
  var REFRESH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 5v6h-6"/></svg>';
  var INFO_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>';

  /* ---------- 状态栏时间 ---------- */
  function tickClock() {
    var el = $('#sb-time');
    if (!el) return;
    var d = new Date();
    var hh = ('0' + d.getHours()).slice(-2);
    var mm = ('0' + d.getMinutes()).slice(-2);
    el.textContent = hh + ':' + mm;
  }

  function ensureSettings() {
    var s = S.lsGet('settings', null);
    if (!s) {
      S.lsSet('settings', {
        appName: '积木工程 · 3D 产品展示',
        version: '2.0.0',
        themeColor: '#FF4D2E',
        backgroundColor: '#F6F7FB',
        createdAt: Date.now()
      });
    }
  }

  /* ---------- 数据快照 ---------- */
  function data() {
    return {
      products: S.lsGet('products', []) || [],
      categories: S.lsGet('categories', []) || [],
      wallpapers: S.lsGet('wallpapers', []) || [],
      flatDocs: S.lsGet('flatDocs', []) || []
    };
  }

  function flatByNo(flatDocs) {
    var map = {};
    (flatDocs || []).forEach(function (d) {
      map[d.productNo] = (map[d.productNo] || 0) + 1;
    });
    return map;
  }

  /* ---------- 收藏 ---------- */
  function getFavs() {
    var f = S.lsGet(FAV_KEY, null);
    return Array.isArray(f) ? f : [];
  }
  function isFav(no) { return getFavs().indexOf(no) !== -1; }
  function toggleFav(no) {
    var f = getFavs();
    var i = f.indexOf(no);
    if (i >= 0) { f.splice(i, 1); toast('已取消收藏'); }
    else { f.push(no); toast('已加入书架 ♥'); }
    S.lsSet(FAV_KEY, f);
    return isFav(no);
  }

  /* ---------- 产品卡片 ---------- */
  function prodMeta(p, flatCount) {
    var tags = '';
    if (p.hasManual && (p.manualId || p.manualUrl)) tags += '<span class="tag">3D</span>';
    if (flatCount > 0) tags += '<span class="tag flat">平面</span>';
    var stats = '';
    if (p.partCount) {
      stats = p.partCount + 'P';
    }
    return { tags: tags, stats: stats };
  }

  function productCardHtml(p, flatCount, fav, idx) {
    var thumb;
    if (p.wallpaperId) thumb = '<img data-wall="' + escapeHtml(p.wallpaperId) + '" alt="' + escapeHtml(p.name) + '"/>';
    else if (p.coverUrl) thumb = '<img src="' + escapeHtml(p.coverUrl) + '" alt="' + escapeHtml(p.name) + '"/>';
    else thumb = thumbFallback(p.name, idx);
    var meta = prodMeta(p, flatCount);
    var flag = (p.hasManual && (p.manualId || p.manualUrl)) ? '<span class="p-flag">3D</span>' : '';
    var favHtml = '<button class="p-fav' + (fav ? ' on' : '') + '" data-no="' + escapeHtml(p.productNo) + '" aria-label="收藏">' + HEART_SVG + '</button>';
    return '<div class="product-card" data-no="' + escapeHtml(p.productNo) + '">' +
      '<div class="p-thumb">' + flag + favHtml + thumb + '</div>' +
      '<div class="p-meta">' +
        '<div class="p-name">' + escapeHtml(p.name) + '</div>' +
        '<div class="p-no">NO.' + escapeHtml(p.productNo) + '</div>' +
        (meta.tags ? '<div class="p-tags">' + meta.tags + '</div>' : '') +
        (meta.stats ? '<div class="p-stats">' + meta.stats + '</div>' : '') +
      '</div></div>';
  }

  function buildProductGrid(products, categories, filter, flatCounts) {
    var list;
    if (filter === 'all') {
      list = products;
    } else if (filter === 'uncat') {
      list = products.filter(function (p) {
        return !p.categoryId || !categories.some(function (c) { return c.id === p.categoryId; });
      });
    } else {
      list = products.filter(function (p) { return p.categoryId === filter; });
    }
    if (!list.length) {
      return '<div class="empty" style="grid-column:1/-1">' + brickSvg('#D7DBE8') +
        '<div style="margin-top:8px">暂无该分类图纸</div></div>';
    }
    return list.map(function (p, i) {
      return productCardHtml(p, flatCounts[p.productNo] || 0, isFav(p.productNo), i);
    }).join('');
  }

  /* ---------- 缩略图异步回填（通用） ---------- */
  /* ---- 轮播横幅数据与运行 ---- */
  function buildBannerSlides(products, wallpapers) {
    var slides = [];
    var usedNo = {};
    (wallpapers || []).filter(function (w) { return w.type === 'banner'; }).forEach(function (w) {
      slides.push({ kind: 'wallpaper', id: w.id, title: w.title || '', subtitle: w.subtitle || '', productNo: w.productNo || '', link: w.link || '', url: w.url || '' });
      if (w.productNo) usedNo[w.productNo] = true;
    });
    var picks = products.slice().sort(function (a, b) {
      var sa = ((a.wallpaperId || a.coverUrl) ? 2 : 0) + (a.hasManual && (a.manualId || a.manualUrl) ? 1 : 0);
      var sb = ((b.wallpaperId || b.coverUrl) ? 2 : 0) + (b.hasManual && (b.manualId || b.manualUrl) ? 1 : 0);
      return sb - sa;
    }).filter(function (p) { return !usedNo[p.productNo]; }).slice(0, 4);
    picks.forEach(function (p, i) {
      slides.push({ kind: 'product', p: p, color: BC_COLORS[i % BC_COLORS.length] });
    });
    return slides.slice(0, 6);
  }

  function loadBannerImages(slides) {
    var myToken = renderToken;
    slides.forEach(function (s) {
      if (s.kind !== 'wallpaper' || s.url) return;
      var el = $('[data-banner="' + s.id + '"]', view);
      if (!el) return;
      S.getBlob(s.id).then(function (blob) {
        if (myToken !== renderToken || !el.isConnected) {
          if (blob) S.revokeUrl(S.createUrl(blob));
          return;
        }
        if (!blob) return;
        el.src = track(S.createUrl(blob));
      }).catch(function () {});
    });
  }

  function startBannerCarousel(count) {
    if (count <= 1) return;
    var idx = 0;
    bannerTimer = setInterval(function () {
      idx = (idx + 1) % count;
      var track = $('#bannerTrack');
      var dots = $all('#bannerDots .dot');
      if (track) track.style.transform = 'translateX(' + (-idx * 100) + '%)';
      dots.forEach(function (d, i) { d.classList.toggle('active', i === idx); });
    }, 3500);
  }

  function loadThumbs(root) {
    var myToken = renderToken;
    $all('img[data-wall]', root).forEach(function (img) {
      var id = img.getAttribute('data-wall');
      S.getBlob(id).then(function (blob) {
        if (myToken !== renderToken || !img.isConnected) {
          if (blob) S.revokeUrl(S.createUrl(blob));
          return;
        }
        if (!blob) return;
        img.src = track(S.createUrl(blob));
      }).catch(function () {});
    });
  }

  /* ====================================================================
   * 图纸页（首页）
   * ================================================================== */
  function renderHome() {
    renderToken++;
    revokePage();
    var d = data();
    var flatCounts = flatByNo(d.flatDocs);
    var products = d.products;
    var categories = d.categories;

    var html = '';
    html += '<div class="home-head"><h1>图纸</h1>' +
      '<button class="icon-btn" id="homeSearch" aria-label="搜索">' + SEARCH_SVG + '</button></div>';

    // 轮播横幅：后台 banner 壁纸（带链接）+ 产品横幅卡
    var slides = buildBannerSlides(products, d.wallpapers);
    if (slides.length) {
      var slidesHtml = slides.map(function (s, i) {
        if (s.kind === 'wallpaper') {
          var wimg = s.url
            ? '<img src="' + escapeHtml(s.url) + '" alt="' + escapeHtml(s.title) + '"/>'
            : '<img data-banner="' + escapeHtml(s.id) + '" alt="' + escapeHtml(s.title) + '"/>';
          return '<div class="banner-slide" data-link="' + escapeHtml(s.link) + '" data-no="' + escapeHtml(s.productNo) + '">' +
            wimg +
            '<div class="banner-caption"><div class="b-title">' + escapeHtml(s.title) + '</div>' +
            '<div class="b-sub">' + escapeHtml(s.subtitle) + '</div></div>' +
            '</div>';
        }
        var p = s.p;
        var img;
        if (p.wallpaperId) img = '<img data-wall="' + escapeHtml(p.wallpaperId) + '" alt=""/>';
        else if (p.coverUrl) img = '<img src="' + escapeHtml(p.coverUrl) + '" alt=""/>';
        else img = thumbFallback(p.name, i);
        return '<div class="banner-card banner-slide ' + s.color + '" data-link="' + escapeHtml(p.bannerLink || '') + '" data-no="' + escapeHtml(p.productNo) + '">' +
          '<div class="bc-inner"><div class="bc-txt">' +
            '<div class="bc-title">' + escapeHtml(p.name) + '</div>' +
            '<div class="bc-sub">' + TAGLINES[i % TAGLINES.length] + '</div>' +
            '<span class="bc-no">NO.' + escapeHtml(p.productNo) + '</span>' +
          '</div><div class="bc-img">' + img + '</div></div>' +
          '</div>';
      }).join('');
      var dots = slides.map(function (_, i) {
        return '<span class="dot' + (i === 0 ? ' active' : '') + '"></span>';
      }).join('');
      html += '<section class="banner-section">' +
        '<div class="banner-viewport"><div class="banner-track" id="bannerTrack">' + slidesHtml + '</div>' +
        '<div class="banner-dots" id="bannerDots">' + dots + '</div></div></section>';
      view.__bannerSlides = slides;
    }

    html += '<div class="section-row"><h2>全部图纸</h2><span class="section-more" id="goTutorial">教程列表 ›</span></div>';

    var chips = '<button class="chip active" data-filter="all">全部</button>';
    categories.forEach(function (c) {
      chips += '<button class="chip" data-filter="' + escapeHtml(c.id) + '">' + escapeHtml(c.name) + '</button>';
    });
    chips += '<button class="chip" data-filter="uncat">未分类</button>';
    html += '<div class="category-row" id="catRow">' + chips + '</div>';

    html += '<div class="product-grid" id="grid">' +
      buildProductGrid(products, categories, 'all', flatCounts) + '</div>';

    view.innerHTML = html;
    if (view.__bannerSlides) {
      loadBannerImages(view.__bannerSlides);
      startBannerCarousel(view.__bannerSlides.length);
      view.__bannerSlides = null;
    }
    loadThumbs(view);
  }

  /* ====================================================================
   * 教程页
   * ================================================================== */
  function buildTutList(products, categories, flatCounts, cat, q) {
    var list = products.filter(function (p) {
      var okCat = cat === 'all' ||
        (cat === 'uncat'
          ? (!p.categoryId || !categories.some(function (c) { return c.id === p.categoryId; }))
          : p.categoryId === cat);
      if (!okCat) return false;
      if (!q) return true;
      var key = (p.name || '') + ' ' + (p.productNo || '');
      return key.toLowerCase().indexOf(q.toLowerCase()) !== -1;
    });

    if (!list.length) {
      return '<div class="empty">' + brickSvg('#D7DBE8') + '<div style="margin-top:8px">未找到相关教程</div></div>';
    }

    return list.map(function (p, i) {
      var thumb;
      if (p.wallpaperId) thumb = '<img data-wall="' + escapeHtml(p.wallpaperId) + '" alt=""/>';
      else if (p.coverUrl) thumb = '<img src="' + escapeHtml(p.coverUrl) + '" alt=""/>';
      else thumb = thumbFallback(p.name, i);
      var meta = prodMeta(p, flatCounts[p.productNo] || 0);
      var tags = meta.tags || '<span class="tag plain">说明书</span>';
      return '<div class="tut-item" data-no="' + escapeHtml(p.productNo) + '">' +
        '<div class="tut-thumb">' + thumb + '</div>' +
        '<div class="tut-info">' +
          '<div class="tut-name">' + escapeHtml(p.name) + '</div>' +
          '<div class="tut-no">NO.' + escapeHtml(p.productNo) + '</div>' +
          '<div class="tut-tags">' + tags + '</div>' +
        '</div>' +
        '<div class="tut-go">' + ARROW_SVG + '</div>' +
      '</div>';
    }).join('');
  }

  function renderTutorial() {
    renderToken++;
    revokePage();
    var d = data();
    var flatCounts = flatByNo(d.flatDocs);
    var products = d.products;
    var categories = d.categories;

    var catList = [{ id: 'all', name: '全部教程' }];
    categories.forEach(function (c) { catList.push({ id: c.id, name: c.name }); });
    var hasUncat = products.some(function (p) {
      return !p.categoryId || !categories.some(function (c) { return c.id === p.categoryId; });
    });
    if (hasUncat) catList.push({ id: 'uncat', name: '其他' });

    var html = '';
    html += '<div class="tut-head"><div class="search-bar" id="tutSearchBar">' + SEARCH_SVG +
      '<input id="tutSearch" type="search" placeholder="搜索积木关键词" autocomplete="off"/>' +
      '<button class="search-clear" id="tutClear" aria-label="清除">×</button></div></div>';

    html += '<div class="tut-body">';
    html += '<div class="tut-side" id="tutSide">';
    catList.forEach(function (c) {
      html += '<button class="tut-cat' + (c.id === 'all' ? ' active' : '') + '" data-cat="' + escapeHtml(c.id) + '">' + escapeHtml(c.name) + '</button>';
    });
    html += '</div>';
    html += '<div class="tut-list" id="tutList">' +
      buildTutList(products, categories, flatCounts, 'all', '') + '</div>';
    html += '</div>';

    view.innerHTML = html;

    // 搜索
    var input = $('#tutSearch');
    var bar = $('#tutSearchBar');
    var clear = $('#tutClear');
    if (input && bar && clear) {
      input.addEventListener('input', function () {
        bar.classList.toggle('has-text', !!input.value);
        var list = $('#tutList');
        if (list) list.innerHTML = buildTutList(products, categories, flatCounts, currentCat(), input.value);
        loadThumbs(view);
      });
      clear.addEventListener('click', function () {
        input.value = '';
        bar.classList.remove('has-text');
        var list = $('#tutList');
        if (list) list.innerHTML = buildTutList(products, categories, flatCounts, currentCat(), '');
        loadThumbs(view);
        input.focus();
      });
    }

    function currentCat() {
      var act = $('.tut-cat.active', view);
      return act ? act.getAttribute('data-cat') : 'all';
    }

    loadThumbs(view);
  }

  /* ====================================================================
   * 书架页
   * ================================================================== */
  function renderBookshelf() {
    renderToken++;
    revokePage();
    var d = data();
    var flatCounts = flatByNo(d.flatDocs);
    var favs = getFavs();
    var products = d.products.filter(function (p) { return favs.indexOf(p.productNo) !== -1; });

    var html = '';
    html += '<div class="bookshelf-head"><h1>书架</h1>' +
      '<span class="bookshelf-count">共 ' + products.length + ' 本收藏</span></div>';

    if (!products.length) {
      html += '<div class="empty">' + brickSvg('#D7DBE8') +
        '<div style="margin-top:8px">书架还是空的<br>去图纸 / 教程里点 ♥ 收藏喜欢的产品吧</div></div>';
    } else {
      html += '<div class="product-grid">' + products.map(function (p) {
        return productCardHtml(p, flatCounts[p.productNo] || 0, true);
      }).join('') + '</div>';
    }

    view.innerHTML = html;
    loadThumbs(view);
  }

  /* ====================================================================
   * 我的页
   * ================================================================== */
  function menuItem(action, color, svg, label, value) {
    return '<button class="menu-item" data-action="' + action + '">' +
      '<span class="menu-ico ' + color + '">' + svg + '</span>' +
      '<span class="menu-label">' + label + '</span>' +
      '<span class="menu-value">' + escapeHtml(value) + '</span>' +
      '<span class="menu-arrow">' + ARROW_SVG + '</span></button>';
  }

  function renderMine() {
    renderToken++;
    revokePage();
    var d = data();
    var settings = S.lsGet('settings', {}) || {};
    var appName = settings.appName || '积木工程 · 3D 产品展示';
    var ver = settings.version || '1.0.0';
    var favCount = getFavs().length;
    var prodCount = d.products.length;
    var catCount = d.categories.length;

    var html = '<div class="mine-wrap">';

    html += '<div class="profile-card">' +
      '<div class="profile-avatar">' + brickSvg('#FF4D2E') + '</div>' +
      '<div class="profile-info">' +
        '<div class="profile-name">' + escapeHtml(appName) + '</div>' +
        '<div class="profile-sub">费乐风格 · 3D 积木产品展示</div>' +
      '</div></div>';

    html += '<div class="profile-stats">' +
      '<div class="pstat"><b>' + favCount + '</b><span>收藏</span></div>' +
      '<div class="pstat"><b>' + prodCount + '</b><span>图纸</span></div>' +
      '<div class="pstat"><b>' + catCount + '</b><span>分类</span></div>' +
      '</div>';

    html += '<div class="menu-list">' +
      menuItem('refresh', 'teal', REFRESH_SVG, '刷新数据', '同步后端最新内容') +
      menuItem('about', 'orange', INFO_SVG, '关于', 'v' + ver) +
      '</div>';

    html += '</div>';
    view.innerHTML = html;
  }

  /* ====================================================================
   * 详情页
   * ================================================================== */
  function emptyPanel(text) {
    return '<div class="empty">' + brickSvg('#D7DBE8') + '<div style="margin-top:8px">' + escapeHtml(text) + '</div></div>';
  }

  function buildFlatPanel(docs) {
    var doc = docs[0];
    if (doc.kind === 'pdf') {
      return '<div class="flat-viewer"><iframe id="flatFrame" title="资料附件"></iframe></div>';
    }
    var imgs = doc.fileIds.map(function (id, i) {
      return '<img data-flat="' + escapeHtml(id) + '" alt="资料附件 ' + (i + 1) + '" />';
    }).join('');
    return '<div class="flat-carousel" id="flatCarousel">' + imgs +
      '<button class="fc-nav fc-prev" aria-label="上一张">' + BACK_SVG + '</button>' +
      '<button class="fc-nav fc-next" aria-label="下一张">' + ARROW_SVG + '</button>' +
      '<span class="fc-count" id="fcCount"></span></div>';
  }

  function bindFlatPanel(docs) {
    var doc = docs[0];
    var myToken = renderToken;

    if (doc.kind === 'pdf') {
      var frame = $('#flatFrame');
      if (!frame) return;
      if (doc.url && (!doc.fileIds || !doc.fileIds[0])) {
        frame.src = doc.url;
        return;
      }
      S.getBlob(doc.fileIds[0]).then(function (blob) {
        if (myToken !== renderToken || !frame.isConnected) {
          if (blob) S.revokeUrl(S.createUrl(blob));
          return;
        }
        if (!blob) return;
        frame.src = track(S.createUrl(blob));
      }).catch(function () {});
      return;
    }

    var carousel = $('#flatCarousel');
    if (!carousel) return;
    var imgs = $all('img[data-flat]', carousel);
    var idx = 0;
    var countEl = $('#fcCount');

    function show(i) {
      idx = (i + imgs.length) % imgs.length;
      imgs.forEach(function (im, k) { im.style.display = k === idx ? 'block' : 'none'; });
      if (countEl) countEl.textContent = (idx + 1) + ' / ' + imgs.length;
    }
    show(0);

    var prev = $('.fc-prev', carousel);
    var next = $('.fc-next', carousel);
    if (prev) prev.addEventListener('click', function () { show(idx - 1); });
    if (next) next.addEventListener('click', function () { show(idx + 1); });

    if (doc.fileIds && doc.fileIds.length) {
      doc.fileIds.forEach(function (id, i) {
        S.getBlob(id).then(function (blob) {
          if (myToken !== renderToken || !imgs[i] || !imgs[i].isConnected) {
            if (blob) S.revokeUrl(S.createUrl(blob));
            return;
          }
          if (!blob) {
            if (doc.url && imgs[i]) imgs[i].src = doc.url;
            return;
          }
          imgs[i].src = track(S.createUrl(blob));
        }).catch(function () {});
      });
    } else if (doc.url && imgs[0]) {
      imgs[0].src = doc.url;
    }
  }

  function formatWebWeight(weightG) {
    return Number.isFinite(weightG) ? weightG + ' g' : '未提供';
  }

  function formatWebDimensions(dimensions) {
    if (!dimensions || !Number.isFinite(dimensions.widthMm)) return '见 3D 尺寸标注';
    return dimensions.widthMm + ' × ' + dimensions.depthMm + ' × ' + dimensions.heightMm + ' mm（估算）';
  }

  function renderDetail(productNo) {
    renderToken++;
    revokePage();
    var d = data();
    var products = d.products;
    var product = products.filter(function (p) { return p.productNo === productNo; })[0];

    if (!product) {
      view.innerHTML =
        '<div class="detail-nav">' +
          '<button class="back" id="backBtn" aria-label="返回">' + BACK_SVG + '</button>' +
          '<div class="title">产品详情</div><span style="width:40px"></span>' +
        '</div>' +
        '<div class="empty">' + brickSvg('#D7DBE8') + '<div style="margin-top:8px">未找到该产品</div></div>';
      var back0 = $('#backBtn');
      if (back0) back0.addEventListener('click', function () { location.hash = '#/'; });
      return;
    }

    var flatDocs = d.flatDocs.filter(function (x) { return x.productNo === productNo; });
    var has3D = !!(product.has3D || product.hasManual || product.mpUrl || product.sceneUrl);
    var hasFlat = flatDocs.length > 0;
    var fav = isFav(productNo);
    var cover = product.coverUrl || '';
    var thumb = product.wallpaperId
      ? '<img data-wall="' + escapeHtml(product.wallpaperId) + '" alt=""/>'
      : (cover ? '<img src="' + escapeHtml(cover) + '" alt=""/>' : thumbFallback(product.name, 0));
    var viewerSrc = 'show3d.html?no=' + encodeURIComponent(productNo) + '&embed=1';
    var compareViewerSrc = 'mp3d.html?no=' + encodeURIComponent(productNo) + '&mode=product&embed=1';
    var dimensions = product.dimensions || null;
    var tags = '';
    if (has3D) tags += '<span class="tag">3D 可操纵</span>';
    if (cover) tags += '<span class="tag">含原图</span>';
    if (hasFlat) tags += '<span class="tag flat">资料</span>';

    var html = '';
    html += '<div class="detail-nav">' +
      '<button class="back" id="backBtn" aria-label="返回">' + BACK_SVG + '</button>' +
      '<div class="title">' + escapeHtml(product.name) + '</div>' +
      '<button class="fav-btn' + (fav ? ' on' : '') + '" id="detailFav" aria-label="收藏">' + HEART_SVG + '</button>' +
      '</div>';

    html += '<div class="detail-hero">' +
      '<div class="hero-img">' + thumb + '</div>' +
      '<div class="hero-info">' +
        '<div class="hero-name">' + escapeHtml(product.name) + '</div>' +
        '<div class="hero-no">NO.' + escapeHtml(product.productNo) + '</div>' +
        '<div class="hero-tags">' + tags + '</div>' +
      '</div></div>';

    html += '<div class="product-metrics">' +
      '<div class="metric"><div class="metric-value">' + (product.partCount || 0) + '</div><div class="metric-label">积木颗粒数</div></div>' +
      '<div class="metric"><div class="metric-value">' + formatWebWeight(product.weightG) + '</div><div class="metric-label">产品重量</div></div>' +
      '<div class="metric metric-wide"><div class="metric-value" id="metricDimensions">' + formatWebDimensions(dimensions) + '</div><div class="metric-label">长 × 宽 × 高（模型几何估算）</div></div>' +
      '</div>';

    var hasManualViewer = !!(product.hasManual && product.manualUrl);
    html += '<div class="detail-tabs">' +
      '<button class="dtab' + (has3D ? ' active' : '') + '" data-tab="tabmodel">3D 模型</button>' +
      '<button class="dtab' + (!has3D && cover ? ' active' : '') + '" data-tab="tabimage">原图</button>' +
      (hasManualViewer ? '<button class="dtab" data-tab="tabmanual">说明书</button>' : '') +
      '<button class="dtab" data-tab="tabcompare">同屏对比</button>' +
      '</div>';

    html += '<div class="detail-body">' +
      '<div class="detail-panel' + (has3D ? ' active' : '') + '" id="tabmodel">' +
        (has3D
          ? '<div class="mp3d-bar">' +
              (product.manualUrl ? '<button class="btn sm light" id="openManual" type="button">查看拼搭过程 ↗</button>' : '') +
              '<button class="btn sm light" id="shareProduct" type="button">分享给客户</button>' +
            '</div>' +
            '<div class="stage-wrap"><iframe class="manual-frame" id="mpiframe" title="3D 产品展示" allowfullscreen src="' + escapeHtml(viewerSrc) + '"></iframe>' +
              '<div class="stage-hint">拖动旋转 · 双指/滚轮缩放</div>' +
              '<button class="stage-fs" id="stageFs" type="button">全屏看 3D</button></div>'
          : emptyPanel('暂无 3D 产品模型')) +
      '</div>' +
      '<div class="detail-panel' + (!has3D && cover ? ' active' : '') + '" id="tabimage">' +
        (cover
          ? '<div class="product-original"><img src="' + escapeHtml(cover) + '" alt="' + escapeHtml(product.name) + ' 原图"/></div>'
          : emptyPanel('暂无原图')) +
      '</div>' +
      '<div class="detail-panel" id="tabcompare">' +
        (has3D || cover
          ? '<div class="compare-grid">' +
              '<div class="compare-item"><div class="compare-label">3D 成品模型</div>' +
                (has3D ? '<iframe class="compare-frame" title="3D 成品模型" allowfullscreen data-src="' + escapeHtml(compareViewerSrc) + '"></iframe>' : emptyPanel('暂无 3D 模型')) +
              '</div>' +
              '<div class="compare-item"><div class="compare-label">原图</div>' +
                (cover ? '<img class="compare-img" src="' + escapeHtml(cover) + '" alt="原图"/>' : emptyPanel('暂无原图')) +
              '</div>' +
            '</div>'
          : emptyPanel('暂无可对比内容')) +
      '</div>' +
      (hasManualViewer ? '<div class="detail-panel" id="tabmanual">' +
        '<iframe class="manual-frame" title="拼搭说明书" allowfullscreen data-src="' + escapeHtml(product.manualUrl) + '"></iframe>' +
      '</div>' : '') +
      (hasFlat ? '<div class="detail-section-title">资料附件</div>' + buildFlatPanel(flatDocs) : '') +
      '</div>';

    view.innerHTML = html;
    loadThumbs(view);

    var back = $('#backBtn');
    if (back) back.addEventListener('click', function () { location.hash = '#/'; });

    var favBtn = $('#detailFav');
    if (favBtn) favBtn.addEventListener('click', function () {
      var on = toggleFav(productNo);
      favBtn.classList.toggle('on', on);
    });

    $all('.detail-tabs .dtab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.getAttribute('data-tab');
        $all('.detail-tabs .dtab').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        ['tabmodel', 'tabimage', 'tabcompare', 'tabmanual'].forEach(function (id) {
          var panel = $('#' + id);
          if (panel) panel.classList.toggle('active', id === tab);
        });
        // 同屏对比/说明书是隐藏页签：点开时才加载，避免详情页一打开就和
        // 3D 交互模型抢带宽（丰田对比模型 4.7MB + 说明书 4.8MB）。
        var activePanel = $('#' + tab);
        if (activePanel) {
          var lazy = activePanel.querySelector('iframe[data-src]');
          if (lazy && !lazy.getAttribute('src')) lazy.setAttribute('src', lazy.getAttribute('data-src'));
        }
      });
    });

    if (product.manualUrl) {
      var om = $('#openManual');
      if (om) om.addEventListener('click', function () { window.open(product.manualUrl, '_blank'); });
    }
    var stageFs = $('#stageFs');
    if (stageFs) stageFs.addEventListener('click', function () {
      var f = $('#mpiframe');
      if (f && f.requestFullscreen) f.requestFullscreen();
      else window.open(viewerSrc.replace('&embed=1',''), '_blank');
    });
    var share = $('#shareProduct');
    if (share) share.addEventListener('click', function () {
      var originalText = share.textContent;
      share.disabled = true;
      share.textContent = '生成中…';
      requestShareToken(productNo).then(function (token) {
        var customerUrl = shareUrlFor(productNo, token);
        if (navigator.share) {
          return navigator.share({ title: product.name, url: customerUrl }).catch(function () {});
        }
        if (navigator.clipboard) {
          return navigator.clipboard.writeText(customerUrl).then(function () { toast('客户链接已复制', 'ok'); });
        }
        toast('请复制地址栏链接分享', 'ok');
        return null;
      }).catch(function () {
        toast('分享链接生成失败', 'err');
      }).then(function () {
        share.disabled = false;
        share.textContent = originalText;
      });
    });

    if (has3D && typeof fetch !== 'undefined') {
      var myToken = renderToken;
      fetch('/api/products/' + encodeURIComponent(productNo) + '/metrics.json', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (json) {
          if (myToken !== renderToken || !json || !json.data) return;
          var el = $('#metricDimensions');
          if (el) el.textContent = formatWebDimensions(json.data.dimensions);
        })
        .catch(function () {});
    }

    if (hasFlat) bindFlatPanel(flatDocs);
  }

  /* ====================================================================
   * 路由 / 全局点击委托
   * ================================================================== */
  function onViewClick(e) {
    // 收藏按钮（产品卡内）
    var favBtn = e.target.closest('.p-fav');
    if (favBtn) {
      e.preventDefault();
      e.stopPropagation();
      var favNo = favBtn.getAttribute('data-no');
      toggleFav(favNo);
      if (location.hash === '#/bookshelf') {
        renderBookshelf();
      } else {
        favBtn.classList.toggle('on', isFav(favNo));
      }
      return;
    }

    // 教程分类
    var cat = e.target.closest('.tut-cat');
    if (cat) {
      var input = $('#tutSearch');
      var q = input ? input.value : '';
      $all('.tut-cat', view).forEach(function (c) { c.classList.remove('active'); });
      cat.classList.add('active');
      var list = $('#tutList');
      if (list) {
        list.innerHTML = buildTutList(
          S.lsGet('products', []) || [],
          S.lsGet('categories', []) || [],
          flatByNo(S.lsGet('flatDocs', []) || []),
          cat.getAttribute('data-cat'), q);
        loadThumbs(view);
      }
      return;
    }

    // 图纸页分类胶囊
    var chip = e.target.closest('.chip');
    if (chip) {
      var catRow = $('#catRow');
      if (catRow) {
        $all('.chip', catRow).forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        var filter = chip.getAttribute('data-filter');
        var grid = $('#grid');
        if (grid) {
          grid.innerHTML = buildProductGrid(
            S.lsGet('products', []) || [],
            S.lsGet('categories', []) || [],
            filter,
            flatByNo(S.lsGet('flatDocs', []) || []));
          loadThumbs(view);
        }
      }
      return;
    }

    // 图纸页搜索图标 / 「教程列表」
    if (e.target.closest('#homeSearch') || e.target.closest('#goTutorial')) {
      location.hash = '#/tutorial';
      return;
    }

    // 我的页菜单
    var menu = e.target.closest('.menu-item');
    if (menu) {
      var action = menu.getAttribute('data-action');
      if (action === 'refresh') {
        if (window.BackendSync) {
          window.BackendSync.sync().then(function () {
            router();
            toast('数据已刷新', 'ok');
          }).catch(function () { toast('刷新失败', 'error'); });
        } else {
          toast('当前无后端可用', 'error');
        }
      } else if (action === 'about') {
        var settings = S.lsGet('settings', {}) || {};
        toast('积木工程 · 3D 产品展示 v' + (settings.version || '1.0.0'));
      }
      return;
    }

    // 横幅轮播：有链接跳外部（广告），无链接进详情
    var banner = e.target.closest('.banner-slide');
    if (banner) {
      var link = banner.getAttribute('data-link');
      if (link) {
        try { window.open(link, '_blank'); } catch (err) { location.href = link; }
        return;
      }
      var no = banner.getAttribute('data-no');
      if (no) location.hash = '#/p/' + encodeURIComponent(no);
      return;
    }
    var card = e.target.closest('.product-card');
    if (card) {
      var no2 = card.getAttribute('data-no');
      if (no2) location.hash = '#/p/' + encodeURIComponent(no2);
      return;
    }
    var item = e.target.closest('.tut-item');
    if (item) {
      var no3 = item.getAttribute('data-no');
      if (no3) location.hash = '#/p/' + encodeURIComponent(no3);
    }
  }

  function setTab(name) {
    $all('.tabbar .tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-name') === name);
    });
  }

  function router() {
    if (SHARE_MODE) {
      var shareNo = SHARE_TARGET_NO || hashProductNo(location.hash);
      if (!shareNo) {
        renderToken++;
        revokePage();
        view.innerHTML = '<div class="empty">' + brickSvg('#D7DBE8') + '<div style="margin-top:8px">分享链接无效</div></div>';
        return;
      }
      SHARE_TARGET_NO = shareNo;
      var desiredHash = '#/p/' + encodeURIComponent(shareNo);
      if (location.hash !== desiredHash) {
        var desiredUrl = location.pathname + location.search + desiredHash;
        try { history.replaceState(null, '', desiredUrl); }
        catch (e) { location.replace(desiredUrl); }
      }
      setTab('blueprint');
      renderDetail(shareNo);
      return;
    }

    var hash = location.hash || '#/';
    var m;

    if (hash === '#/tutorial') { setTab('tutorial'); renderTutorial(); return; }
    if (hash === '#/bookshelf') { setTab('bookshelf'); renderBookshelf(); return; }
    if (hash === '#/mine') { setTab('mine'); renderMine(); return; }

    m = hash.match(/^#\/p\/(.+)$/);
    if (m) {
      setTab('blueprint');
      renderDetail(decodeURIComponent(m[1]));
      return;
    }

    setTab('blueprint');
    renderHome();
  }

  /* ---------- 启动 ---------- */
  function boot() {
    view = document.getElementById('view');
    toastEl = document.getElementById('toast');

    if (SHARE_MODE) document.documentElement.classList.add('share-mode');

    view.addEventListener('click', onViewClick);

    tickClock();
    setInterval(tickClock, 30000);


    if (!SHARE_MODE) {
      $all('.tabbar .tab').forEach(function (t) {
        t.addEventListener('click', function () {
          var name = t.getAttribute('data-name');
          if (name === 'blueprint') location.hash = '#/';
          else if (name === 'tutorial') location.hash = '#/tutorial';
          else if (name === 'bookshelf') location.hash = '#/bookshelf';
          else if (name === 'mine') location.hash = '#/mine';
        });
      });
    }

    ensureSettings();
    window.addEventListener('hashchange', router);
    window.addEventListener('pagehide', function () { S.revokeAll(); });
    router();

    if (window.BackendSync) {
      try {
        window.BackendSync.sync().then(function () { router(); }).catch(function () {});
      } catch (e) { /* 无 fetch / 网络异常时保持纯本地模式 */ }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
