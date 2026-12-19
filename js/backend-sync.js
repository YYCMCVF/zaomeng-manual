'use strict';
/* backend-sync.js — 消费者端 ↔ 后端数据桥（合并语义，非覆盖）
 * 从 /api/products + /api/wallpapers 拉取厂家数据，合并进本地 IndexedDB/localStorage：
 *   分类/产品/壁纸/平面说明书 → 立即落盘（不依赖 IndexedDB，任何环境都能同步）
 *   封面/说明书 blob → 异步写 IndexedDB（失败保留本地旧引用，不阻塞元数据同步）
 * 幂等：按 id/url 去重；后端没有的不清空本地引用；本地独有产品保留。
 */
(function (global) {
  'use strict';
  var S = global.Store;

  function sync() {
    if (typeof fetch === 'undefined') return Promise.resolve({ synced: 0, reason: 'no-fetch' });
    return Promise.all([
      fetch('/api/products.json', { cache: 'no-store' }).then(function (r) { return r.json(); }),
      fetch('/api/wallpapers.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).catch(function () { return { data: [] }; }),
    ]).then(function (results) {
      var json = results[0];
      var wallJson = results[1];
      var server = (json && json.data) || [];
      var serverWalls = (wallJson && wallJson.data) || [];
      if (!server.length && !serverWalls.length) return { synced: 0 };

      /* 1) 分类（按名称幂等合并） */
      var cats = S.lsGet('categories', []) || [];
      var nameToId = {};
      server.forEach(function (p) {
        if (!p.categoryName || p.categoryName === '未分类') return;
        var id = 'cat_' + p.categoryName;
        nameToId[p.categoryName] = id;
        if (!cats.some(function (c) { return c.id === id; })) {
          cats.push({ id: id, name: p.categoryName, createdAt: Date.now() });
        }
      });
      S.lsSet('categories', cats);

      /* 2) 产品：合并（本地独有保留；后端字段更新；封面/说明书引用不因缺失被清空） */
      var oldProducts = S.lsGet('products', []) || [];
      var byNo = {};
      oldProducts.forEach(function (p) { byNo[p.productNo] = p; });
      var products = server.map(function (p) {
        var rec = byNo[p.productNo] || {
          productNo: p.productNo,
          categoryId: '',
          wallpaperId: '',
          hasManual: false,
          manualId: '',
          manualName: '',
          createdAt: Date.now(),
        };
        var prevCoverUrl = rec.coverUrl;
        var prevManualUrl = rec.manualUrl;
        rec.name = p.name;
        rec.categoryId = nameToId[p.categoryName] || rec.categoryId || '';
        rec.partCount = p.partCount || 0;
        rec.stepCount = p.stepCount || 0;
        rec.weightG = Number.isFinite(p.weightG) ? p.weightG : null;
        rec.dimensions = p.dimensions || null;
        rec.has3D = !!p.has3D || !!p.mpUrl || !!p.sceneUrl;
        rec.hasManual = !!p.manualUrl || !!rec.hasManual;
        rec.manualUrl = p.manualUrl || '';
        rec.mpUrl = p.mpUrl || '';
        rec.coverUrl = p.coverUrl || '';
        rec.bannerLink = p.bannerLink || '';
        rec.flatDocs = (p.flatDocs || []).map(function (d) {
          return { id: d.id, kind: d.kind, name: d.name, url: d.url };
        });
        rec.updatedAt = Date.now();
        rec._needCover = !!p.coverUrl && (!rec.wallpaperId || prevCoverUrl !== p.coverUrl);
        rec._needManual = !!p.manualUrl && (!rec.manualId || prevManualUrl !== p.manualUrl);
        return rec;
      });
      server.forEach(function (p) { delete byNo[p.productNo]; });
      Object.keys(byNo).forEach(function (no) { products.push(byNo[no]); });

      /* 3) 壁纸（广告位）：以后端为准合并（立即落盘，不依赖 IDB） */
      var wallpapers = S.lsGet('wallpapers', []) || [];
      var serverWallIds = {};
      serverWalls.forEach(function (w) {
        serverWallIds[w.id] = true;
        var existing = wallpapers.filter(function (x) { return x.id === w.id; })[0];
        if (existing) {
          existing.title = w.title;
          existing.subtitle = w.subtitle;
          existing.link = w.link;
          existing.productNo = w.productNo;
          existing.type = w.type;
          existing.url = w.url;
        } else {
          wallpapers.push({ id: w.id, title: w.title, subtitle: w.subtitle, productNo: w.productNo, type: w.type, link: w.link, url: w.url, createdAt: Date.now() });
        }
      });
      wallpapers = wallpapers.filter(function (w) { return w.type !== 'banner' || serverWallIds[w.id] || !w.url; });

      /* 4) 平面说明书：合并去重（按 productNo+name） */
      var flatDocs = S.lsGet('flatDocs', []) || [];
      server.forEach(function (p) {
        (p.flatDocs || []).forEach(function (d) {
          if (flatDocs.some(function (x) { return x.productNo === p.productNo && x.name === d.name; })) return;
          flatDocs.push({ id: S.newId('flat_'), productNo: p.productNo, name: d.name, kind: d.kind, fileIds: [], url: d.url, createdAt: Date.now(), updatedAt: Date.now() });
        });
      });

      /* 元数据立即落盘（不依赖 IndexedDB） */
      products.forEach(function (rec) { delete rec._needCover; delete rec._needManual; });
      S.lsSet('products', products);
      S.lsSet('wallpapers', wallpapers);
      S.lsSet('flatDocs', flatDocs);

      /* 5) 封面/说明书 blob：异步写 IndexedDB（失败保留本地旧引用，不阻塞） */
      var stats = { synced: products.length, covers: 0, manuals: 0, skipped: 0 };
      var seq = Promise.resolve();
      server.forEach(function (p) {
        var rec = products.filter(function (x) { return x.productNo === p.productNo; })[0];
        if (!rec) return;

        if (rec._needCover) {
          seq = seq.then(function () {
            return fetch(p.coverUrl).then(function (r) { return r.blob(); }).then(function (blob) {
              var oldWall = wallpapers.filter(function (w) { return w.productNo === p.productNo && w.type === 'product'; })[0];
              wallpapers = wallpapers.filter(function (w) { return w.productNo !== p.productNo || w.type !== 'product'; });
              var wid = S.newId('wp_');
              return S.putBlob(wid, blob, { kind: 'image', name: p.name + '.cover' }).then(function () {
                wallpapers.push({ id: wid, title: p.name, subtitle: '', productNo: p.productNo, type: 'product', createdAt: Date.now() });
                rec.wallpaperId = wid;
                if (oldWall && oldWall.id && oldWall.id !== wid) S.deleteBlob(oldWall.id);
                stats.covers++;
              });
            }).catch(function () { stats.skipped++; });
          });
        } else if (p.coverUrl) {
          stats.skipped++;
        }

        if (rec._needManual) {
          seq = seq.then(function () {
            return fetch(p.manualUrl).then(function (r) { return r.text(); }).then(function (html) {
              var mid = S.newId('man_');
              var oldManualId = rec.manualId;
              return S.putBlob(mid, new Blob([html], { type: 'text/html' }), { kind: 'manual', name: p.name + '.manual.html' }).then(function () {
                if (oldManualId && oldManualId !== mid) S.deleteBlob(oldManualId);
                rec.manualId = mid;
                rec.manualName = p.name + '.manual.html';
                stats.manuals++;
              });
            }).catch(function () { stats.skipped++; });
          });
        } else if (p.manualUrl) {
          stats.skipped++;
        }
      });

      return seq.then(function () {
        S.lsSet('wallpapers', wallpapers);
        S.lsSet('products', products);
        return stats;
      });
    });
  }

  global.BackendSync = { sync: sync };
})(typeof window !== 'undefined' ? window : this);
