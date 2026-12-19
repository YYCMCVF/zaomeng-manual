/* =========================================================================
 * store.js — 全站唯一数据访问层（Data Layer）
 *
 * 职责：
 *   1. IndexedDB 存储二进制 Blob（图片 / PDF / JPG / manual.html）。
 *      - 库名 lego_pwa，版本 1，store `blobs`（keyPath = id）。
 *      - 记录结构 { id, kind, mime, name, blob, size, createdAt }。
 *      - kind ∈ image | pdf | jpg | manual。
 *   2. localStorage 存储元数据（JSON，命名空间前缀 `lego:`）。
 *      - lego:categories  [{ id, name, createdAt }]
 *      - lego:products    [{ productNo, name, categoryId, wallpaperId,
 *                           hasManual, manualId, manualName, createdAt, updatedAt }]
 *      - lego:wallpapers  [{ id, title, subtitle, productNo, type, createdAt }]
 *      - lego:flatDocs    [{ id, productNo, name, kind, fileIds:[...], createdAt, updatedAt }]
 *      - lego:settings    { appName, version, themeColor, backgroundColor, createdAt }
 *
 * 设计要点：
 *   - 原始 File（File 即 Blob）直接存入 IndexedDB，不转 base64；
 *     FileReader / objectURL 仅用于预览与渲染。
 *   - 对外暴露稳定 API，业务层（app.js / admin.js）不得直接触碰 IDB / localStorage。
 *   - objectURL 维护全局注册表，便于「离开页面时全量回收」避免内存泄漏。
 *
 * 兼容：无 IndexedDB / localStorage 的环境下（如纯 Node 跑片段）安全降级。
 * ========================================================================= */
(function (global) {
  'use strict';

  var DB_NAME = 'lego_pwa';
  var DB_VERSION = 1;
  var STORE_BLOBS = 'blobs';
  var LS_PREFIX = 'lego:';

  /** 5 个 localStorage key（含前缀）。 */
  var LS_KEYS = {
    categories: 'lego:categories',
    products: 'lego:products',
    wallpapers: 'lego:wallpapers',
    flatDocs: 'lego:flatDocs',
    settings: 'lego:settings'
  };

  /** IndexedDB 连接 Promise 缓存（懒加载 + 单例）。 */
  var _dbPromise = null;

  /* ----------------------------------------------------------------------
   * 1. IndexedDB 基础操作
   * -------------------------------------------------------------------- */

  /**
   * 打开（或创建）IndexedDB 连接。幂等，多次调用返回同一 Promise。
   * @returns {Promise<IDBDatabase>}
   */
  function openDB() {
    if (_dbPromise) return _dbPromise;

    _dbPromise = new Promise(function (resolve, reject) {
      if (typeof global.indexedDB === 'undefined') {
        reject(new Error('当前环境不支持 IndexedDB'));
        return;
      }
      var req = global.indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS, { keyPath: 'id' });
        }
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error || new Error('IndexedDB 打开失败'));
      };
    });
    return _dbPromise;
  }

  /**
   * 写入一条二进制记录。直接存原始 File（Blob 原生支持）。
   * @param {string} id        记录主键（建议用 newId 生成）
   * @param {File|Blob} file   原始文件对象
   * @param {{kind?:string,name?:string}} [meta] 附加元信息
   * @returns {Promise<object>} 写入后的记录
   */
  function putBlob(id, file, meta) {
    meta = meta || {};
    return openDB().then(function (db) {
      var record = {
        id: id,
        kind: meta.kind || 'image',
        mime: file.type || 'application/octet-stream',
        name: meta.name || file.name || id,
        blob: file, // File 即 Blob，IndexedDB 原生存储，无需转 base64
        size: file.size,
        createdAt: Date.now()
      };
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_BLOBS, 'readwrite');
        tx.objectStore(STORE_BLOBS).put(record);
        tx.oncomplete = function () { resolve(record); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  /**
   * 读取二进制记录中的 Blob。
   * @param {string} id
   * @returns {Promise<Blob|undefined>}
   */
  function getBlob(id) {
    if (id == null) return Promise.resolve(undefined);
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_BLOBS, 'readonly');
        var req = tx.objectStore(STORE_BLOBS).get(id);
        req.onsuccess = function () {
          var rec = req.result;
          resolve(rec ? rec.blob : undefined);
        };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  /**
   * 删除一条二进制记录。
   * @param {string} id
   * @returns {Promise<void>}
   */
  function deleteBlob(id) {
    if (id == null) return Promise.resolve();
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_BLOBS, 'readwrite');
        tx.objectStore(STORE_BLOBS).delete(id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  /**
   * 备份用：取全部 Blob 记录（可按 kind 过滤）。
   * @param {string} [kind]
   * @returns {Promise<Array<object>>}
   */
  function getAllBlobs(kind) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_BLOBS, 'readonly');
        var req = tx.objectStore(STORE_BLOBS).getAll();
        req.onsuccess = function () {
          var list = req.result || [];
          if (kind) list = list.filter(function (r) { return r.kind === kind; });
          resolve(list);
        };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  /* ----------------------------------------------------------------------
   * 2. localStorage 元数据
   * -------------------------------------------------------------------- */

  /**
   * 读取某个元数据数组 / 对象。
   * @param {string} key      不含前缀的键名（如 'categories'）
   * @param {*} [fallback]    缺失或解析失败时的兜底值（默认 null）
   * @returns {*}
   */
  function lsGet(key, fallback) {
    if (fallback === undefined) fallback = null;
    try {
      var raw = global.localStorage.getItem(LS_PREFIX + key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  /**
   * 写入某个元数据（自动加前缀 + JSON 序列化）。
   * @param {string} key
   * @param {*} val
   * @returns {*} 入参 val（便于链式）
   */
  function lsSet(key, val) {
    try {
      global.localStorage.setItem(LS_PREFIX + key, JSON.stringify(val));
    } catch (e) {
      // 容量超限等：抛出以便上层提示
      throw e;
    }
    return val;
  }

  /* ----------------------------------------------------------------------
   * 3. 工具：id 生成 / objectURL 生命周期
   * -------------------------------------------------------------------- */

  /**
   * 生成业务唯一 id。形如 `wp_ld8f3k_abc123`。
   * @param {string} [prefix] 前缀，默认 'id_'
   * @returns {string}
   */
  function newId(prefix) {
    prefix = prefix || 'id_';
    var ts = Date.now().toString(36);
    var rand = Math.random().toString(36).slice(2, 8);
    return prefix + ts + '_' + rand;
  }

  /** objectURL 全局注册表，用于回收。 */
  var _urlRegistry = new Set();

  /**
   * 为 Blob 创建 objectURL 并登记，便于统一回收。
   * @param {Blob} blob
   * @returns {string}
   */
  function createUrl(blob) {
    if (!blob) return '';
    var url = global.URL.createObjectURL(blob);
    _urlRegistry.add(url);
    return url;
  }

  /**
   * 回收单个 objectURL（幂等）。
   * @param {string} url
   */
  function revokeUrl(url) {
    if (!url) return;
    if (_urlRegistry.has(url)) {
      global.URL.revokeObjectURL(url);
      _urlRegistry.delete(url);
    }
  }

  /**
   * 全量回收所有已登记的 objectURL（离开页面 / 重载时调用）。
   */
  function revokeAll() {
    _urlRegistry.forEach(function (u) { global.URL.revokeObjectURL(u); });
    _urlRegistry.clear();
  }

  /* ----------------------------------------------------------------------
   * 4. 对外 API
   * -------------------------------------------------------------------- */
  var Store = {
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    LS_KEYS: LS_KEYS,
    // IndexedDB
    openDB: openDB,
    putBlob: putBlob,
    getBlob: getBlob,
    deleteBlob: deleteBlob,
    getAllBlobs: getAllBlobs,
    // localStorage
    lsGet: lsGet,
    lsSet: lsSet,
    // 工具
    newId: newId,
    createUrl: createUrl,
    revokeUrl: revokeUrl,
    revokeAll: revokeAll
  };

  global.Store = Store;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Store;
  }
})(typeof window !== 'undefined' ? window : globalThis);
