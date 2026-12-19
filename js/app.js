/* =========================================================================
 * app.js — 展示端（index.html）业务逻辑
 *
 * 功能：
 *   - hash 路由单页：'#/' 首页，'#/p/:productNo' 详情。
 *   - 首页：Banner 轮播（壁纸 type=banner）+ 分类胶囊筛选 + 产品卡片网格。
 *   - 详情：3D 区（manual.html iframe）+ 平面区（PDF/JPG）+ Tab 切换。
 *   - Blob URL 生命周期：维护注册表，重渲染前回收旧 URL，离开页面全量回收。
 *
 * 所有数据访问均通过 window.Store（store.js），不直连任何后端 /api。
 * ========================================================================= */
(function () {
  'use strict';

  var S = window.Store;
  var view = null;
  var toastEl = null;

  /* ---------- objectURL 生命周期（按页面分区）---------- */
  var homeUrls = [];
  var detailUrls = [];
  var bannerTimer = null;
  var renderToken = 0; // 防止异步回填时视图已切换导致的内存泄漏

  function track(list, url) { list.push(url); return url; }
  function revokeList(list) {
    list.forEach(function (u) { S.revokeUrl(u); });
    list.length = 0;
  }
  function revokeHome() { revokeList(homeUrls); if (bannerTimer) { clearInterval(bannerTimer); bannerTimer = null; } }
  function revokeDetail() { revokeList(detailUrls); }

  /* ---------- 通用 UI 工具 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var BRICK_SVG =
    '<svg class="ph" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<rect x="7" y="16" width="34" height="22" rx="5" fill="#1E563E"/>' +
    '<circle cx="18" cy="14" r="4.5" fill="#1E563E"/>' +
    '<circle cx="30" cy="14" r="4.5" fill="#1E563E"/>' +
    '</svg>';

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

  /* ---------- 状态栏时间 ---------- */
  function tickClock() {
    var el = $('#sb-time');
    if (!el) return;
    var d = new Date();
    var hh = ('0' + d.getHours()).slice(-2);
    var mm = ('0' + d.getMinutes()).slice(-2);
    el.textContent = hh + ':' + mm;
  }

  /* ---------- 设置默认 ---------- */
  function ensureSettings() {
    var s = S.lsGet('settings', null);
    if (!s) {
      S.lsSet('settings', {
        appName: '积木工程 · 3D 说明书',
        version: '1.0.0',
        themeColor: '#1E563E',
        backgroundColor: '#FAF8F2',
        createdAt: Date.now()
      });
    }
  }

  /* ====================================================================
   * 首页
   * ================================================================== */
  /* ====================================================================
   * 首页：居中标题 + 分类胶囊 + 大色块产品卡（整卡堆叠，文字左 / 渲染右）
   * ================================================================== */
  var GRADIENT_CLASSES = ['g-amber', 'g-blue', 'g-teal', 'g-rose', 'g-yellow'];

  function cardGradientClass(productNo) {
    var hash = 0;
    var s = String(productNo || '');
    for (var i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) & 0xffff;
    return GRADIENT_CLASSES[hash % GRADIENT_CLASSES.length];
  }

  function categoryNameOf(product, categories) {
    if (!product.categoryId) return '';
    for (var i = 0; i < categories.length; i++) {
      if (categories[i].id === product.categoryId) return categories[i].name || '';
    }
    return '';
  }

  function buildHeroCard(product, categories) {
    var grad = cardGradientClass(product.productNo);
    var sub = categoryNameOf(product, categories) || '积木工程系列';
    var tag = product.hasManual ? '<span class="hero-tag">3D</span>' : '';
    return '<a class="hero-card ' + grad + '" data-no="' + escapeHtml(product.productNo) + '" href="#/p/' + encodeURIComponent(product.productNo) + '">' +
      '<div class="hero-text">' +
        '<div>' +
          '<div class="hero-title">' + escapeHtml(product.name) + '</div>' +
          '<div class="hero-sub">' + escapeHtml(sub) + '</div>' +
        '</div>' +
        '<div class="hero-meta">NO.' + escapeHtml(product.productNo) + '</div>' +
      '</div>' +
      '<div class="hero-img" data-wall="' + escapeHtml(product.coverUrl || product.wallpaperId || '') + '">' +
        tag +
        '<div class="fallback">' + BRICK_SVG + '</div>' +
      '</div>' +
    '</a>';
  }

  function loadHeroImages(products) {
    var myToken = renderToken;
    $all('.hero-card .hero-img', view).forEach(function (box) {
      var wid = box.getAttribute('data-wall');
      if (!wid) return;
      if (wid.indexOf('/') !== -1) {
        var fb0 = box.querySelector('.fallback'); if (fb0) fb0.style.display = 'none';
        var img0 = document.createElement('img'); img0.alt = ''; img0.src = wid; box.appendChild(img0); return;
      }
      S.getBlob(wid).then(function (blob) {
        if (myToken !== renderToken || !box.isConnected) { return; }
        if (!blob) return;
        var fb = box.querySelector('.fallback');
        if (fb) fb.style.display = 'none';
        var img = document.createElement('img');
        img.alt = '';
        img.src = track(homeUrls, S.createUrl(blob));
        box.appendChild(img);
      }).catch(function () {});
    });
  }

  function applyFilterToHeroList(filter) {
    var all = S.lsGet('products', []) || [];
    var categories = S.lsGet('categories', []) || [];
    var list;
    if (filter === 'all') list = all;
    else if (filter === 'uncat') list = all.filter(function (p) {
      return !p.categoryId || !categories.some(function (c) { return c.id === p.categoryId; });
    });
    else list = all.filter(function (p) { return p.categoryId === filter; });
    var host = $('#heroList');
    if (!host) return;
    host.innerHTML = list.length
      ? list.map(function (p) { return buildHeroCard(p, categories); }).join('')
      : '<div class="empty">' + BRICK_SVG + '<div style="margin-top:8px">暂无该分类图纸</div></div>';
    loadHeroImages(list);
  }

  function renderHome() {
    renderToken++;
    revokeHome();
    var categories = S.lsGet('categories', []) || [];
    var products = S.lsGet('products', []) || [];

    var chips = '<button class="chip active" data-filter="all">全部</button>';
    categories.forEach(function (c) {
      chips += '<button class="chip" data-filter="' + escapeHtml(c.id) + '">' + escapeHtml(c.name) + '</button>';
    });
    chips += '<button class="chip" data-filter="uncat">未分类</button>';

    var searchSvg =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="20" height="20" aria-hidden="true">' +
      '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/></svg>';

    var headerHtml =
      '<div class="centered-header" id="homeHeader">' +
        '<span class="centered-title">图纸</span>' +
        '<span class="centered-action" id="searchToggle" role="button" aria-label="搜索">' + searchSvg + '</span>' +
      '</div>';

    var searchRowHtml =
      '<div class="search-row" id="searchRow" style="display:none">' +
        '<input id="searchInput" class="search-input" type="search" placeholder="搜索图纸名称" />' +
        '<span class="search-clear" id="searchClear" role="button" aria-label="清除">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
        '</span>' +
      '</div>';

    var listHtml = products.length
      ? '<div class="hero-list" id="heroList">' +
          products.map(function (p) { return buildHeroCard(p, categories); }).join('') +
        '</div>'
      : '<div class="empty">' + BRICK_SVG + '<div style="margin-top:8px">暂无图纸</div></div>';

    view.innerHTML =
      headerHtml +
      searchRowHtml +
      '<div class="category-row" id="catRow">' + chips + '</div>' +
      listHtml;

    bindHomeEvents(products, categories);
    loadHeroImages(products);
  }

  function bindHomeEvents(products, categories) {
    // 分类筛选
    var catRow = $('#catRow');
    if (catRow) {
      catRow.addEventListener('click', function (e) {
        var chip = e.target.closest('.chip');
        if (!chip) return;
        $all('.chip', catRow).forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        applyFilterToHeroList(chip.getAttribute('data-filter'));
      });
    }

    // 搜索图标：显示/隐藏搜索框
    var toggle = $('#searchToggle');
    var searchRow = $('#searchRow');
    var searchInput = $('#searchInput');
    var searchClear = $('#searchClear');
    if (toggle && searchRow && searchInput) {
      toggle.addEventListener('click', function () {
        var show = searchRow.style.display === 'none';
        searchRow.style.display = show ? 'flex' : 'none';
        if (show) {
          setTimeout(function () { searchInput.focus(); }, 50);
        } else {
          searchInput.value = '';
          applyFilterToHeroList('all');
          $all('.chip', catRow).forEach(function (c) { c.classList.toggle('active', c.getAttribute('data-filter') === 'all'); });
        }
      });
      // 实时按名称过滤
      searchInput.addEventListener('input', function () {
        var q = String(searchInput.value || '').trim().toLowerCase();
        if (!q) { applyFilterToHeroList('all'); return; }
        var all = S.lsGet('products', []) || [];
        var cats = S.lsGet('categories', []) || [];
        var list = all.filter(function (p) {
          return (p.name || '').toLowerCase().indexOf(q) >= 0 ||
                 (p.productNo || '').toLowerCase().indexOf(q) >= 0;
        });
        var host = $('#heroList');
        if (!host) return;
        host.innerHTML = list.length
          ? list.map(function (p) { return buildHeroCard(p, cats); }).join('')
          : '<div class="empty">' + BRICK_SVG + '<div style="margin-top:8px">没有匹配的图纸</div></div>';
        loadHeroImages(list);
      });
      if (searchClear) {
        searchClear.addEventListener('click', function () {
          searchInput.value = '';
          applyFilterToHeroList('all');
          $all('.chip', catRow).forEach(function (c) { c.classList.toggle('active', c.getAttribute('data-filter') === 'all'); });
        });
      }
    }
  }

  function onHomeClick(e) {
    // 大色块产品卡点击
    var card = e.target.closest('.hero-card');
    if (card) {
      var pno = card.getAttribute('data-no');
      if (pno) location.hash = '#/p/' + encodeURIComponent(pno);
      return;
    }
  }

  /* ====================================================================
   * 详情页
   * ================================================================== */
  function renderDetail(productNo) {
    renderToken++;
    revokeDetail();
    var products = S.lsGet('products', []) || [];
    var product = products.filter(function (p) { return p.productNo === productNo; })[0];

    if (!product) {
      view.innerHTML =
        '<div class="page-head"><h1>详情</h1></div>' +
        '<div class="empty">' + BRICK_SVG + '<div style="margin-top:8px">未找到该货号说明书</div></div>';
      return;
    }

    var flatDocs = (S.lsGet('flatDocs', []) || []).filter(function (d) {
      return d.productNo === productNo;
    });

    var has3D = !!product.hasManual && (!!product.manualId || !!product.manualUrl);
    var hasFlat = flatDocs.length > 0;

    var defaultTab = has3D ? 'tab3d' : (hasFlat ? 'tabflat' : 'tab3d');

    var html =
      '<div class="detail-nav">' +
        '<button class="back" id="backBtn" aria-label="返回">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>' +
        '</button>' +
        '<div class="title">' + escapeHtml(product.name) + '</div>' +
      '</div>' +
      '<div class="detail-tabs">' +
        '<button class="dtab' + (defaultTab === 'tab3d' ? ' active' : '') + '" data-tab="tab3d">3D 说明书</button>' +
        '<button class="dtab' + (defaultTab === 'tabflat' ? ' active' : '') + '" data-tab="tabflat">平面说明书</button>' +
      '</div>' +
      '<div class="detail-body">' +
        '<div class="detail-panel' + (defaultTab === 'tab3d' ? ' active' : '') + '" id="tab3d">' +
          (has3D
            ? '<iframe class="manual-frame" id="manualFrame" title="3D 说明书" allowfullscreen></iframe>'
            : emptyPanel('暂无 3D 说明书')) +
        '</div>' +
        '<div class="detail-panel' + (defaultTab === 'tabflat' ? ' active' : '') + '" id="tabflat">' +
          (hasFlat
            ? buildFlatPanel(flatDocs)
            : emptyPanel('暂无平面说明书')) +
        '</div>' +
      '</div>';

    view.innerHTML = html;

    // 返回
    var back = $('#backBtn');
    if (back) back.addEventListener('click', function () { location.hash = '#/'; });

    // Tab 切换
    $all('.detail-tabs .dtab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.getAttribute('data-tab');
        $all('.detail-tabs .dtab').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        $('#tab3d').classList.toggle('active', tab === 'tab3d');
        $('#tabflat').classList.toggle('active', tab === 'tabflat');
      });
    });

    // 异步回填 3D
    if (has3D) {
      var myToken = renderToken;
      var frame = $('#manualFrame');
      if (product.manualUrl) { frame.src = product.manualUrl; }
      else S.getBlob(product.manualId).then(function (blob) {
        if (myToken !== renderToken || !frame || !frame.isConnected) {
          if (blob) S.revokeUrl(S.createUrl(blob));
          return;
        }
        if (!blob) return;
        frame.src = track(detailUrls, S.createUrl(blob));
      }).catch(function () {});
    }

    // 异步回填平面
    if (hasFlat) bindFlatPanel(flatDocs);
  }

  function emptyPanel(text) {
    return '<div class="empty">' + BRICK_SVG + '<div style="margin-top:8px">' + escapeHtml(text) + '</div></div>';
  }

  function buildFlatPanel(docs) {
    // 取首条说明书记录展示
    var doc = docs[0];
    if (doc.kind === 'pdf') {
      return '<div class="flat-viewer"><iframe id="flatFrame" title="平面说明书"></iframe></div>';
    }
    // jpg 多图轮播
    var imgs = doc.fileIds.map(function (id, i) {
      return '<img data-flat="' + escapeHtml(id) + '" alt="平面说明书 ' + (i + 1) + '" />';
    }).join('');
    return '<div class="flat-carousel" id="flatCarousel">' +
      imgs +
      '<button class="fc-nav fc-prev" aria-label="上一张"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg></button>' +
      '<button class="fc-nav fc-next" aria-label="下一张"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></button>' +
      '<span class="fc-count" id="fcCount"></span>' +
      '</div>';
  }

  function bindFlatPanel(docs) {
    var doc = docs[0];
    var myToken = renderToken;

    if (doc.kind === 'pdf') {
      var frame = $('#flatFrame');
      if (!frame) return;
      S.getBlob(doc.fileIds[0]).then(function (blob) {
        if (myToken !== renderToken || !frame.isConnected) {
          if (blob) S.revokeUrl(S.createUrl(blob));
          return;
        }
        if (!blob) return;
        frame.src = track(detailUrls, S.createUrl(blob));
      }).catch(function () {});
      return;
    }

    // jpg 轮播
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

    // 逐张回填
    doc.fileIds.forEach(function (id, i) {
      S.getBlob(id).then(function (blob) {
        if (myToken !== renderToken || !imgs[i] || !imgs[i].isConnected) {
          if (blob) S.revokeUrl(S.createUrl(blob));
          return;
        }
        if (!blob) return;
        imgs[i].src = track(detailUrls, S.createUrl(blob));
      }).catch(function () {});
    });
  }

  /* ====================================================================
   * 路由
   * ================================================================== */
  /* ====================================================================
   * 我的页：工具与后台入口
   * ================================================================== */
  var SETTINGS_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="3.2"/>' +
    '<path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03z"/>' +
    '</svg>';

  function setTabActive(name) {
    $all('.tabbar .tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-name') === name);
    });
  }

  function renderMine() {
    renderToken++;
    revokeHome();
    view.innerHTML =
      '<div class="page-head"><h1>我的</h1><p>关于本站</p></div>' +
      '<div class="mine-card">' +
        '<a class="mine-item" href="https://zaomeng.us.ci/" target="_blank" rel="noopener">' +
          '<span class="mine-ico">' + SETTINGS_SVG + '</span>' +
          '<span class="mine-body">' +
            '<span class="mine-title">造梦工场</span>' +
            '<span class="mine-desc">AI 带货短视频代制作 · 产品广告片</span>' +
          '</span>' +
          '<span class="mine-arrow" aria-hidden="true"></span>' +
        '</a>' +
      '</div>' +
      '<div class="mine-note">本站为在线 3D 步骤说明书查看端，说明书可直接打开、旋转查看每一步。</div>';
  }

  /* ====================================================================
   * 教程页：左侧分类侧栏 + 右侧产品清单（缩略图 + 标题 + 货号 + 3D/平面标签）
   * ================================================================== */
  var TUT_STATE = { cat: 'all' };

  function buildTutItem(product, flatDocs) {
    var hasFlat = false;
    for (var i = 0; i < flatDocs.length; i++) {
      if (flatDocs[i].productNo === product.productNo) { hasFlat = true; break; }
    }
    var tags = '';
    if (product.hasManual) tags += '<span class="tut-tag tag-3d">3D</span>';
    if (hasFlat) tags += '<span class="tut-tag tag-flat">平面</span>';

    return '<a class="tut-item" href="#/p/' + encodeURIComponent(product.productNo) + '">' +
      '<div class="tut-thumb" data-wall="' + escapeHtml(product.coverUrl || product.wallpaperId || '') + '"><div class="fb">' + BRICK_SVG + '</div></div>' +
      '<div class="tut-body">' +
        '<div class="tut-name">' + escapeHtml(product.name) + '</div>' +
        '<div class="tut-no">NO.' + escapeHtml(product.productNo) + '</div>' +
        (tags ? '<div class="tut-tags">' + tags + '</div>' : '') +
      '</div>' +
    '</a>';
  }

  function loadTutThumbs() {
    var myToken = renderToken;
    $all('.tut-thumb', view).forEach(function (box) {
      var wid = box.getAttribute('data-wall');
      if (!wid) return;
      if (wid.indexOf('/') !== -1) {
        var fb1 = box.querySelector('.fb'); if (fb1) fb1.style.display = 'none';
        var img1 = document.createElement('img'); img1.alt = ''; img1.src = wid; box.appendChild(img1); return;
      }
      S.getBlob(wid).then(function (blob) {
        if (myToken !== renderToken || !box.isConnected) return;
        if (!blob) return;
        var fb = box.querySelector('.fb');
        if (fb) fb.style.display = 'none';
        var img = document.createElement('img');
        img.alt = '';
        img.src = track(homeUrls, S.createUrl(blob));
        box.appendChild(img);
      }).catch(function () {});
    });
  }

  function filterTutorials(catId) {
    TUT_STATE.cat = catId;
    var all = S.lsGet('products', []) || [];
    var flatDocs = S.lsGet('flatDocs', []) || [];
    var list;
    if (catId === 'all') list = all;
    else if (catId === 'uncat') list = all.filter(function (p) { return !p.categoryId; });
    else list = all.filter(function (p) { return p.categoryId === catId; });

    var host = $('#tutContent');
    if (!host) return;
    host.innerHTML = list.length
      ? list.map(function (p) { return buildTutItem(p, flatDocs); }).join('')
      : '<div class="empty" style="padding:40px 16px">' + BRICK_SVG + '<div style="margin-top:8px">该分类暂无教程</div></div>';
    loadTutThumbs();

    $all('.tut-side-item').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-cat') === catId);
    });
  }

  function renderTutorials() {
    renderToken++;
    revokeHome();
    revokeDetail();
    var categories = S.lsGet('categories', []) || [];

    var backSvg =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22" aria-hidden="true">' +
      '<path d="M15 18l-6-6 6-6"/></svg>';

    var sidebarItems = '<div class="tut-side-item active" data-cat="all">全部教程</div>';
    categories.forEach(function (c) {
      sidebarItems += '<div class="tut-side-item" data-cat="' + escapeHtml(c.id) + '">' + escapeHtml(c.name) + '</div>';
    });
    sidebarItems += '<div class="tut-side-item" data-cat="uncat">未分类</div>';

    view.innerHTML =
      '<div class="centered-header">' +
        '<span class="centered-back" id="tutBack" role="button" aria-label="返回">' + backSvg + '</span>' +
        '<span class="centered-title">教程</span>' +
      '</div>' +
      '<div class="tut-layout">' +
        '<div class="tut-sidebar" id="tutSidebar">' + sidebarItems + '</div>' +
        '<div class="tut-content" id="tutContent"></div>' +
      '</div>';

    filterTutorials(TUT_STATE.cat || 'all');

    $all('.tut-side-item').forEach(function (t) {
      t.addEventListener('click', function () { filterTutorials(t.getAttribute('data-cat')); });
    });

    var back = $('#tutBack');
    if (back) back.addEventListener('click', function () {
      if (history.length > 1) history.back();
      else location.hash = '#/';
    });
  }

  function router() {
    var hash = location.hash || '#/';
    if (hash === '#/tutorials') {
      revokeHome();
      revokeDetail();
      renderTutorials();
      setTabActive('tutorials');
      return;
    }
    if (hash === '#/mine') {
      revokeHome();
      revokeDetail();
      renderMine();
      setTabActive('mine');
      return;
    }
    var m = hash.match(/^#\/p\/(.+)$/);
    if (m) {
      revokeHome();
      renderDetail(decodeURIComponent(m[1]));
      setTabActive('blueprint');
    } else {
      revokeDetail();
      renderHome();
      setTabActive('blueprint');
    }
  }

  /* ---------- 启动 ---------- */
  function boot() {
    view = document.getElementById('view');
    toastEl = document.getElementById('toast');

    // 全局点击委托（绑定一次）：首页 Banner / 产品卡片跳转
    view.addEventListener('click', onHomeClick);

    // 状态栏时间
    tickClock();
    setInterval(tickClock, 30000);

    // 胶囊 → 后台
    var capsule = document.getElementById('capsule');
    if (capsule) capsule.addEventListener('click', function () { location.hash = '#/'; });

    // 底部 TabBar：四个 tab 都走 hash 路由，由 router 统一调度
    $all('.tabbar .tab').forEach(function (t) {
      t.addEventListener('click', function () {
        var name = t.getAttribute('data-name');
        if (name === 'blueprint')  { location.hash = '#/'; }
        else if (name === 'tutorials') { location.hash = '#/tutorials'; }
        else if (name === 'mine')   { location.hash = '#/mine'; }
        else { toast('「书架」模块为演示占位'); }
      });
    });

    ensureSettings();
    window.addEventListener('hashchange', router);
    window.addEventListener('pagehide', function () { S.revokeAll(); });
    fetch('data/catalog.json').then(function (r) { return r.json(); }).then(function (cat) {
      S.lsSet('categories', cat.categories || []);
      S.lsSet('products', cat.products || []);
      S.lsSet('wallpapers', cat.wallpapers || []);
      S.lsSet('flatDocs', cat.flatDocs || []);
    }).catch(function () {}).then(function () { router(); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
