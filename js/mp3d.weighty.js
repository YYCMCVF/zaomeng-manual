'use strict';
/* mp3d.js — 高级产品展示模式：完整成品、可交互 3D、技术尺寸与产品信息 */
(function () {
  var canvas = document.getElementById('c3d');
  var no = decodeURIComponent((location.search.match(/no=([^&]+)/) || [])[1] || '');
  var els = {
    no: document.getElementById('no'),
    sideNo: document.getElementById('sideNo'),
    name: document.getElementById('productName'),
    category: document.getElementById('productCategory'),
    info: document.getElementById('info'),
    loading: document.getElementById('loading'),
    fail: document.getElementById('fail'),
    partCount: document.getElementById('partCount'),
    weight: document.getElementById('weightValue'),
    size: document.getElementById('sizeValue'),
    dimension: document.getElementById('dimensionOverlay'),
    dimWidth: document.getElementById('dimWidth'),
    dimDepth: document.getElementById('dimDepth'),
    dimHeight: document.getElementById('dimHeight'),
    dimWidthUnits: document.getElementById('dimWidthUnits'),
    dimDepthUnits: document.getElementById('dimDepthUnits'),
    dimHeightUnits: document.getElementById('dimHeightUnits'),
    reset: document.getElementById('resetBtn'),
    auto: document.getElementById('autoBtn'),
    autoTop: document.getElementById('autoTop'),
    fullscreen: document.getElementById('fullscreenBtn'),
    stage: document.getElementById('stage'),
    referenceBtn: document.getElementById('referenceBtn'),
    referencePanel: document.getElementById('referencePanel'),
    referenceClose: document.getElementById('referenceClose'),
    referenceFrame: document.getElementById('referenceFrame'),
    referenceImage: document.getElementById('referenceImage'),
    referenceEmpty: document.getElementById('referenceEmpty'),
    referenceMeta: document.getElementById('referenceMeta'),
    referenceZoom: document.getElementById('referenceZoom'),
    referenceLightbox: document.getElementById('referenceLightbox'),
    lightboxClose: document.getElementById('lightboxClose'),
    lightboxImage: document.getElementById('lightboxImage')
  };

  function showFail(message) {
    els.fail.textContent = message;
    els.fail.classList.add('show');
    els.loading.classList.add('hide');
    els.info.textContent = '模型暂不可用';
  }

  els.no.textContent = no ? ('NO.' + no) : 'NO.—';
  if (!no) {
    showFail('请在地址后添加产品货号，例如：?no=6666');
    return;
  }
  if (!window.THREE) {
    showFail('3D 渲染组件加载失败，请刷新页面重试。');
    return;
  }

  var scene = null;
  var product = null;
  var renderer, camera, group, pivot, scene3, meshes = [];
  var matCache = {}, softCache = {}, geoCache = {};
  var center, viewTarget, camDist = 400, initialCamDist = 400;
  // 预览调参：灯光引用 + 塑料材质清单（只改塑料，金属/软管保持各自既有质感）
  var ambLight, hemiLight, keyLight, fillLight, rimLight, topLight;
  var plasticMats = [];
  var tuneShadow = true, tuneSpec = 1, tuneContrast = 1, tuneTone = 'aces';
  var deepenBlack = true;  // 预览"重量感"默认把极暗色再压黑，让黑件读成真正的黑
  var baseCamDist = 400, modelSpan = 0;
  var floor, keyLight;
  var autoRotate = false;
  var drag = false;
  // 71949 / 78c 是 LEGO 柔性软管（Studio 会展开成 71949.dat copy N 小节）。
  // 软管本体是橡胶质感，且体积过大已做过顶点聚类抽稀（可能残留极小的针孔），
  // 因此归入 soft：双面渲染 + 低粗糙度的橡胶材质，外观与鲁棒性都更好。
  var SOFT_RE = /(^|[^a-z])(hy-|chang-|u9053|75c|73590|71949|78c|soft|hose|flexhose|flex_|flex-)/i;
  var BRICK_UNIT_LDU = 20;
  var BRICK_UNIT_MM = 8;
  var LDU_TO_MM = BRICK_UNIT_MM / BRICK_UNIT_LDU;
  var referenceUrl = '';
  var referenceOpen = false;
  var referenceLightboxOpen = false;

  function setProductInfo(data) {
    if (!data) {
      var fallbackName = '积木产品 ' + no;
      els.name.textContent = fallbackName;
      els.category.textContent = '产品编号 ' + no;
      els.weight.textContent = '--';
      els.sideNo.textContent = String(no).slice(-4).padStart(4, '0');
      configureReference('', fallbackName);
      return;
    }
    product = data;
    var name = data.name || ('积木产品 ' + no);
    els.name.textContent = name;
    els.sideNo.textContent = String(no).slice(-4).padStart(4, '0');
    els.category.textContent = data.categoryName && data.categoryName !== '未分类'
      ? data.categoryName
      : '产品编号 ' + no;
    var weight = Number(data.weightG);
    els.weight.textContent = Number.isFinite(weight) && weight > 0 ? String(weight) : '--';
    document.title = name + ' · 3D 产品展示';
    if (data.partCount != null) els.partCount.textContent = String(data.partCount);
    configureReference(data.coverUrl || '', name);
  }

  function showReferenceEmpty(message) {
    referenceUrl = '';
    els.referenceImage.hidden = true;
    els.referenceImage.removeAttribute('src');
    els.referenceEmpty.hidden = false;
    els.referenceFrame.classList.remove('has-image');
    els.referenceZoom.hidden = true;
    els.referenceZoom.disabled = true;
    if (message) {
      els.referenceEmpty.innerHTML = '<strong>' + message + '</strong>请在产品资料中上传封面或原图；上传后这里会自动显示。';
    }
    if (referenceLightboxOpen) setReferenceLightbox(false);
  }

  function configureReference(url, productName) {
    referenceUrl = '';
    els.referenceMeta.textContent = productName ? ('产品原图 · ' + productName) : '客户展示模式';
    if (!url) {
      showReferenceEmpty('');
      return;
    }

    try {
      referenceUrl = new URL(url, location.href).href;
    } catch (e) {
      referenceUrl = url;
    }

    els.referenceEmpty.hidden = true;
    els.referenceFrame.classList.add('has-image');
    els.referenceZoom.hidden = false;
    els.referenceZoom.disabled = false;
    els.referenceImage.hidden = false;
    els.referenceImage.onerror = function () {
      showReferenceEmpty('参考图加载失败');
    };
    els.referenceImage.src = referenceUrl;
  }

  function setReferenceOpen(value) {
    referenceOpen = !!value;
    els.referencePanel.hidden = !referenceOpen;
    els.referenceBtn.classList.toggle('on', referenceOpen);
    els.referenceBtn.setAttribute('aria-expanded', referenceOpen ? 'true' : 'false');
    els.stage.classList.toggle('ref-open', referenceOpen);
    if (!referenceOpen && referenceLightboxOpen) setReferenceLightbox(false);
    window.setTimeout(resize, 340);
  }

  function setReferenceLightbox(value) {
    var open = !!value && !!referenceUrl;
    referenceLightboxOpen = open;
    els.referenceLightbox.hidden = !open;
    if (open) {
      els.lightboxImage.src = referenceUrl;
      els.lightboxClose.focus();
    } else {
      els.lightboxImage.removeAttribute('src');
    }
  }

  function bindReferenceControls() {
    els.referenceBtn.setAttribute('aria-expanded', 'false');
    els.referenceBtn.addEventListener('click', function () {
      setReferenceOpen(!referenceOpen);
    });
    els.referenceClose.addEventListener('click', function () {
      setReferenceOpen(false);
    });
    els.referenceFrame.addEventListener('click', function () {
      if (referenceUrl) setReferenceLightbox(true);
    });
    els.referenceZoom.addEventListener('click', function (e) {
      e.stopPropagation();
      if (referenceUrl) setReferenceLightbox(true);
    });
    els.lightboxClose.addEventListener('click', function () {
      setReferenceLightbox(false);
    });
    els.referenceLightbox.addEventListener('click', function (e) {
      if (e.target === els.referenceLightbox) setReferenceLightbox(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (referenceLightboxOpen) setReferenceLightbox(false);
      else if (referenceOpen) setReferenceOpen(false);
    });
  }

  function createStudioEnv() {
    if (!THREE.CubeTexture || typeof document === 'undefined') return null;
    // 摄影棚环境：深色底 + 高对比柔光箱（顶棚大光板 + 侧向条形光）。
    // 塑料的"光泽"、金属的"高光条"全都来自这里反射到的亮部结构——
    // 环境本身没有亮暗结构，表面就只是一片平灰（=塑料感的根源）。
    var S = 256;
    function makeFace(top, bottom, opts) {
      opts = opts || {};
      var c = document.createElement('canvas');
      c.width = S;
      c.height = S;
      var ctx = c.getContext('2d');
      var g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, top);
      g.addColorStop(1, bottom);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      // 柔光箱亮区（径向）：glow = [x, y, 半径, 强度]，全部为 0~1 比例
      if (opts.glow) {
        var gl = opts.glow;
        var halo = ctx.createRadialGradient(gl[0] * S, gl[1] * S, 2, gl[0] * S, gl[1] * S, gl[2] * S);
        halo.addColorStop(0, 'rgba(255,255,255,' + gl[3] + ')');
        halo.addColorStop(.42, 'rgba(255,255,255,' + (gl[3] * .38).toFixed(3) + ')');
        halo.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, S, S);
      }
      // 条形柔光箱：横向渐隐的竖直亮条 → 在平面/圆柱上形成清晰的镜面高光条
      (opts.strips || []).forEach(function (st) {
        var sg = ctx.createLinearGradient(st[0] * S, 0, (st[0] + st[2]) * S, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0)');
        sg.addColorStop(.5, 'rgba(255,255,255,' + st[4] + ')');
        sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(st[0] * S, st[1] * S, st[2] * S, st[3] * S);
      });
      return c;
    }
    var texture = new THREE.CubeTexture([
      // +X 右：冷侧光 + 一条窄而亮的竖光条（在圆柱上切出清晰高光条）
      makeFace('#2e3850', '#080b10', { glow: [.5, .22, .34, 1.0], strips: [[.60, .03, .07, .92, 1.0], [.70, .03, .03, .92, .7]] }),
      // -X 左：中暗 + 窄光条
      makeFace('#222a36', '#070a0e', { glow: [.34, .28, .32, .8], strips: [[.18, .05, .07, .9, .8]] }),
      // +Y 顶：最亮的大光板（主光），收窄光斑让顶面有定向高光
      makeFace('#9aa6ba', '#2c343f', { glow: [.5, .3, .42, 1.0], strips: [[.15, .07, .5, .86, 1.0]] }),
      // -Y 地面：最暗（让金属/黑件下半部有深暗对比）
      makeFace('#06090d', '#010203', { glow: [.5, .84, .34, .16] }),
      // +Z 前：明亮正对相机 → 平面反射成高光带（收窄、加亮）
      makeFace('#485263', '#0c1118', { glow: [.42, .24, .38, 1.0], strips: [[.30, .05, .12, .9, 1.0], [.44, .05, .04, .9, .7]] }),
      // -Z 后：中暗
      makeFace('#323a47', '#080c11', { glow: [.7, .32, .36, .85] })
    ]);
    texture.needsUpdate = true;
    if (THREE.sRGBEncoding) texture.encoding = THREE.sRGBEncoding;
    return texture;
  }

  // 影棚背景：径向渐变（中心亮、边缘略暗）= 柔光箱打在无限背景上的"无影棚"效果，
  // 既给模型一个干净的浅色舞台（让颜色以满饱和度呈现、不再发闷），
  // 也让金属件反射到柔和的亮部/暗部层次（而非死黑或死白）。
  function makeStudioBackground() {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = 512; c.height = 512;
    var ctx = c.getContext('2d');
    // 暗调影棚：中心略亮（聚光感）、边缘压暗（暗角）→ 黑色零件读成"黑"、
    // 模型像被聚光打亮，比白底更有重量与戏剧感。
    var g = ctx.createRadialGradient(256, 205, 30, 256, 300, 480);
    g.addColorStop(0, '#2b313a');
    g.addColorStop(.5, '#161b22');
    g.addColorStop(1, '#080a0e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    var tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  var studioEnv = createStudioEnv();

  function deepenColor(hex) {
    var m = /^#([0-9a-fA-F]{6})$/.exec(hex || '');
    if (!m) return hex;
    var r = parseInt(m[1].slice(0, 2), 16);
    var g = parseInt(m[1].slice(2, 4), 16);
    var b = parseInt(m[1].slice(4, 6), 16);
    var lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (lum >= 0.16) return hex;          // 只压极暗色（黑/深灰），亮色不动
    var k = 0.30;                          // 把暗部往近黑压（保留极淡蓝，避免死黑成一团）
    r = Math.round(r * k); g = Math.round(g * k); b = Math.round(b * k);
    return '#' + [r, g, b].map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
  }

  // 切换"加深黑"后需要重算所有材质（缓存清空重取）
  function rebuildMaterials() {
    matCache = {}; softCache = {}; plasticMats = [];
    for (var i = 0; i < meshes.length; i++) {
      var inst = scene.instances[i];
      if (!inst) continue;
      var part = scene.parts[inst.p] || {};
      var isSoft = SOFT_RE.test(part.pn || '');
      var colorInfo = (scene.colors && scene.colors[inst.c]) || { hex: '#B0B0B0', alpha: 255, isTrans: false };
      var mi = materialsFor(colorInfo, isSoft);
      meshes[i].material = mi.normal;
    }
    for (var j = 0; j < meshes.length; j++) {
      if (meshes[j].material && !meshes[j].material.transparent) meshes[j].receiveShadow = tuneShadow;
    }
    applyTune();
  }

  function materialsFor(colorInfo, isSoft) {
    var info = colorInfo || {};
    var hex = info.hex || '#B0B0B0';
    var alpha = Number(info.alpha);
    if (!Number.isFinite(alpha)) alpha = 255;
    alpha = Math.max(0, Math.min(255, alpha));
    var isTrans = !!info.isTrans || alpha < 255;
    var name = String(info.name || '');
    var isMetal = /chrome|metal|metallic/i.test(name);
    var isGold = /gold/i.test(name);
    var cacheKey = hex.toLowerCase() + '|' + alpha + '|' + (isTrans ? 't' : isSoft ? 's' : 'n') + (isMetal ? '|m' : '') + (isGold ? '|g' : '');
    var cache = isSoft ? softCache : matCache;
    if (!cache[cacheKey]) {
      if (isTrans) {
        cache[cacheKey] = {
          transparent: true,
          normal: new THREE.MeshPhysicalMaterial({
            color: hex,
            roughness: .10,
            metalness: 0,
            clearcoat: .82,
            clearcoatRoughness: .08,
            envMap: studioEnv,
            envMapIntensity: .52,
            reflectivity: .68,
            transparent: true,
            opacity: Math.max(.26, Math.min(.56, alpha / 255 * .74)),
            depthWrite: false,
            side: THREE.FrontSide
          })
        };
      } else {
        // 加深黑：LEGO 黑色在色表里是 #1B2A34（深蓝灰），在暗场景里仍偏灰；
        // 预览"重量感"默认把极暗色再压黑，让黑件读成真正的黑、有分量。
        var useHex = deepenBlack ? deepenColor(hex) : hex;
        // 底层粗糙度 = 哑光注塑基色（车模/工程塑料的"漆下"质感）；
        // 真正决定"高级感"的是上面那层 clearcoat：粗糙度压到 .05 的硬清漆，
        // 在主光/环境亮条上切出锐利高光，是钢琴黑/车漆观感，而非玩具亮面。
        var baseRough = isGold ? .15 : isMetal ? .24 : isSoft ? .72 : .52;
        cache[cacheKey] = {
          transparent: false,
          normal: new THREE.MeshPhysicalMaterial({
            color: useHex,
            roughness: baseRough,
            metalness: isMetal ? 1.0 : 0,
            envMap: studioEnv,
            // 环境反射调强（0.95）：让 clearcoat 上的环境亮条真正"挂"在曲面上
            envMapIntensity: isGold ? 1.5 : isMetal ? 1.15 : isSoft ? .32 : .95,
            clearcoat: isMetal ? 0 : (isSoft ? 0 : 1.0),
            clearcoatRoughness: isMetal ? 0 : (isSoft ? 0 : .05),
            side: isSoft ? THREE.DoubleSide : THREE.FrontSide
          })
        };
      }
      // 记录塑料材质：预览调参时统一改粗糙度/环境反射强度（金属、软管各自保留参数）
      if (!isTrans && !isMetal && !isSoft && plasticMats.indexOf(cache[cacheKey].normal) < 0) {
        plasticMats.push(cache[cacheKey].normal);
      }
    }
    return cache[cacheKey];
  }

  function transformPoint(m, x, y, z) {
    return [
      m[0] * x + m[1] * y + m[2] * z + m[3],
      m[4] * x + m[5] * y + m[6] * z + m[7],
      m[8] * x + m[9] * y + m[10] * z + m[11]
    ];
  }

  function sceneBounds() {
    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
    var aabb = (scene.parts || []).map(function (p) {
      var pos = p.pos || [];
      var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      for (var i = 0; i < pos.length; i += 3) {
        for (var k = 0; k < 3; k++) {
          var v = pos[i + k];
          if (v < mn[k]) mn[k] = v;
          if (v > mx[k]) mx[k] = v;
        }
      }
      return [mn, mx];
    });

    (scene.instances || []).forEach(function (inst) {
      var box = aabb[inst.p];
      var m = inst.m;
      if (!box || !m) return;
      var mn = box[0], mx = box[1];
      for (var cx = 0; cx < 2; cx++) {
        for (var cy = 0; cy < 2; cy++) {
          for (var cz = 0; cz < 2; cz++) {
            var p = transformPoint(m, cx ? mx[0] : mn[0], cy ? mx[1] : mn[1], cz ? mx[2] : mn[2]);
            if (p[0] < minX) minX = p[0];
            if (p[0] > maxX) maxX = p[0];
            if (p[1] < minY) minY = p[1];
            if (p[1] > maxY) maxY = p[1];
            if (p[2] < minZ) minZ = p[2];
            if (p[2] > maxZ) maxZ = p[2];
          }
        }
      }
    });

    if (minX > maxX) return null;
    return {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      size: [maxX - minX, maxY - minY, maxZ - minZ]
    };
  }

  function showMetrics(bounds) {
    if (!bounds) return;
    var round1 = function (value) { return Math.round(value * 10) / 10; };
    var rawWidthUnits = bounds.size[0] / BRICK_UNIT_LDU;
    var rawDepthUnits = bounds.size[2] / BRICK_UNIT_LDU;
    var rawHeightUnits = bounds.size[1] / BRICK_UNIT_LDU;
    var widthUnits = round1(rawWidthUnits);
    var depthUnits = round1(rawDepthUnits);
    var heightUnits = round1(rawHeightUnits);
    var dimensions = {
      widthUnits: widthUnits,
      depthUnits: depthUnits,
      heightUnits: heightUnits,
      widthMm: round1(rawWidthUnits * BRICK_UNIT_MM),
      depthMm: round1(rawDepthUnits * BRICK_UNIT_MM),
      heightMm: round1(rawHeightUnits * BRICK_UNIT_MM),
      estimated: true,
      unit: 'mm',
      brickUnitMm: BRICK_UNIT_MM
    };
    els.dimWidth.textContent = dimensions.widthMm;
    els.dimDepth.textContent = dimensions.depthMm;
    els.dimHeight.textContent = dimensions.heightMm;
    els.dimWidthUnits.textContent = dimensions.widthUnits;
    els.dimDepthUnits.textContent = dimensions.depthUnits;
    els.dimHeightUnits.textContent = dimensions.heightUnits;
    els.size.textContent = Math.max(dimensions.widthMm, dimensions.depthMm, dimensions.heightMm);
    els.dimension.hidden = false;

    var partTotal = scene.partCount || product && product.partCount || (scene.instances || []).length;
    els.partCount.textContent = String(partTotal);
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: 'brick-product-metrics',
          productNo: no,
          dimensions: dimensions,
          partCount: partTotal
        }, location.origin);
      }
    } catch (e) { /* 跨域嵌入时忽略 */ }
  }

  function addCornerGuides(bounds) {
    if (!bounds) return;
    var min = bounds.min, max = bounds.max, size = bounds.size;
    var lens = [
      Math.min(size[0] * .18, 34),
      Math.min(size[1] * .18, 34),
      Math.min(size[2] * .18, 34)
    ];
    var positions = [];
    for (var x = 0; x < 2; x++) {
      for (var y = 0; y < 2; y++) {
        for (var z = 0; z < 2; z++) {
          var px = x ? max[0] : min[0];
          var py = y ? max[1] : min[1];
          var pz = z ? max[2] : min[2];
          positions.push(px, py, pz, px + (x ? -lens[0] : lens[0]), py, pz);
          positions.push(px, py, pz, px, py + (y ? -lens[1] : lens[1]), pz);
          positions.push(px, py, pz, px, py, pz + (z ? -lens[2] : lens[2]));
        }
      }
    }
    var guideGeo = new THREE.BufferGeometry();
    guideGeo.addAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    var guide = new THREE.LineSegments(guideGeo, new THREE.LineBasicMaterial({
      color: 0xffaa7b,
      transparent: true,
      opacity: .24
    }));
    guide.renderOrder = 9;
    group.add(guide);
  }

  function addFloor(bounds) {
    var raw = Math.max(bounds.size[0], bounds.size[1], bounds.size[2], 60);
    var cx = (bounds.min[0] + bounds.max[0]) / 2;
    var cz = (bounds.min[2] + bounds.max[2]) / 2;
    var cy = (bounds.min[1] + bounds.max[1]) / 2;
    // 模型已整体平移到原点（group.position = -center），地面/接触阴影随之归零，
    // 否则阴影会留在模型原来的绝对坐标处而脱节。
    var y = bounds.min[1] - raw * .055;

    // 影棚台面：浅色低粗糙度平面，承接环境微反射 + 真实投射阴影，
    // 让模型有"落在台面上"的纵深层次（替代原先透明 ShadowMaterial，观感更实、更产品图）。
    if (THREE.MeshStandardMaterial) {
      // 暗调反射地面：低粗糙度 + 一定金属度 → 承接模型倒影，
      // 模型"坐"在台面上产生重量感；比浅色台面更有影棚/车展氛围。
      floor = new THREE.Mesh(
        new THREE.PlaneGeometry(raw * 8, raw * 8),
        new THREE.MeshStandardMaterial({
          color: 0x0d1015,
          roughness: 0.38,
          metalness: 0.6,
          envMap: studioEnv,
          envMapIntensity: 0.55
        })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(0, y - cy, 0);
      floor.receiveShadow = true;
      scene3.add(floor);
    }

    if (THREE.CanvasTexture && THREE.MeshBasicMaterial) {
      var shadowCanvas = document.createElement('canvas');
      shadowCanvas.width = 256;
      shadowCanvas.height = 256;
      var shadowCtx = shadowCanvas.getContext('2d');
      var shadowGradient = shadowCtx.createRadialGradient(128, 128, 8, 128, 128, 124);
      shadowGradient.addColorStop(0, 'rgba(0,0,0,.45)');
      shadowGradient.addColorStop(.42, 'rgba(0,0,0,.26)');
      shadowGradient.addColorStop(.78, 'rgba(0,0,0,.08)');
      shadowGradient.addColorStop(1, 'rgba(0,0,0,0)');
      shadowCtx.fillStyle = shadowGradient;
      shadowCtx.fillRect(0, 0, 256, 256);
      var contactShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(raw * 1.7, raw * 1.08),
        new THREE.MeshBasicMaterial({
          map: new THREE.CanvasTexture(shadowCanvas),
          transparent: true,
          opacity: .62,
          depthWrite: false
        })
      );
      contactShadow.rotation.x = -Math.PI / 2;
      contactShadow.position.set(0, y - cy + .12, 0);
      contactShadow.renderOrder = 1;
      scene3.add(contactShadow);
    }
  }

  // 预览调参：把「接触阴影 / 塑料高光 / 光照对比 / 色调映射」四件事做成可实时切换，
  // 便于在同一台机器、同一模型上直接 A/B 比较，而不是靠文字描述猜效果。
  function applyTune() {
    var lightSets = [
      { amb: .26, hemi: .30, key: .92, fill: .30, rim: .40, top: .22 },   // 0 平光（接近原状）
      { amb: .12, hemi: .18, key: 1.30, fill: .22, rim: .66, top: .20 },  // 1 重量感（默认：暗部深、主光强、冷调背轮廓）
      { amb: .07, hemi: .11, key: 1.55, fill: .18, rim: .62, top: .18 }   // 2 强对比（最戏剧）
    ];
    var s = lightSets[tuneContrast] || lightSets[1];
    if (ambLight) ambLight.intensity = s.amb;
    if (hemiLight) hemiLight.intensity = s.hemi;
    if (keyLight) keyLight.intensity = s.key;
    if (fillLight) fillLight.intensity = s.fill;
    if (rimLight) rimLight.intensity = s.rim;
    if (topLight) topLight.intensity = s.top;

    var specs = [
      { r: .60, e: .45 },   // 0 哑光（漆下哑、清漆仍亮）
      { r: .52, e: .95 },   // 1 光泽（默认：克制底漆 + 锐利清漆高光 = 工程塑料/车模）
      { r: .42, e: 1.20 }   // 2 强高光
    ];
    var sp = specs[tuneSpec] || specs[1];
    for (var i = 0; i < plasticMats.length; i++) {
      plasticMats[i].roughness = sp.r;
      plasticMats[i].envMapIntensity = sp.e;
      plasticMats[i].needsUpdate = true;
    }

    if (keyLight) keyLight.castShadow = tuneShadow;
    for (var j = 0; j < meshes.length; j++) {
      var mm = meshes[j];
      if (mm.material && !mm.material.transparent) mm.receiveShadow = tuneShadow;
    }
    if (renderer && renderer.shadowMap) renderer.shadowMap.needsUpdate = true;

    if (renderer && 'toneMapping' in renderer && THREE.ACESFilmicToneMapping !== undefined) {
      renderer.toneMapping = tuneTone === 'aces' ? THREE.ACESFilmicToneMapping : THREE.LinearToneMapping;
      renderer.toneMappingExposure = tuneTone === 'aces' ? 1.02 : 0.92;
    }
  }

  function init() {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    if (THREE.PCFSoftShadowMap) renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputEncoding' in renderer && THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
    if ('toneMapping' in renderer && THREE.ACESFilmicToneMapping !== undefined) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
    }

    camera = new THREE.PerspectiveCamera(38, 1, 1, 20000);
    group = new THREE.Group();
    // pivot 作为旋转父节点：整组几何平移到原点后，旋转 pivot 即"绕模型自身中心"转，
    // 根除发动机包围盒中心离原点 1034 LDU 导致的"旋转飘走"。
    pivot = new THREE.Group();
    pivot.add(group);
    scene3 = new THREE.Scene();
    scene3.add(pivot);
    if (THREE.CanvasTexture) scene3.background = makeStudioBackground();

    ambLight = new THREE.AmbientLight(0xffffff, .12);
    scene3.add(ambLight);
    if (THREE.HemisphereLight) {
      // 暗调：天空冷色、地面近黑 → 暗部压到深、模型从暗背景里"浮"出来
      hemiLight = new THREE.HemisphereLight(0x9fb4d8, 0x0a0c10, .18);
      scene3.add(hemiLight);
    }

    keyLight = new THREE.DirectionalLight(0xfff4ea, 1.30);
    keyLight.position.set(240, 430, 320);
    if (keyLight.castShadow !== undefined) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 1536;
      keyLight.shadow.mapSize.height = 1536;
      keyLight.shadow.bias = -0.0005;
    }
    scene3.add(keyLight);
    if (keyLight.target) scene3.add(keyLight.target);

    fillLight = new THREE.DirectionalLight(0x8aa0d0, .22);
    fillLight.position.set(-320, 180, -280);
    scene3.add(fillLight);

    // 冷调背轮廓光：从模型后方打亮边缘，在暗背景上把黑件"勾"出来（否则黑件会糊进背景）
    rimLight = new THREE.DirectionalLight(0xbcd2ff, .66);
    rimLight.position.set(80, -120, -360);
    scene3.add(rimLight);

    topLight = new THREE.DirectionalLight(0xffffff, .20);
    topLight.position.set(-40, 420, -140);
    scene3.add(topLight);

    (scene.parts || []).forEach(function (p, pi) {
      var geo = new THREE.BufferGeometry();
      geo.addAttribute('position', new THREE.BufferAttribute(new Float32Array(p.pos), 3));
      geo.addAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.nrm), 3));
      geo.setIndex(new THREE.BufferAttribute(new Uint16Array(p.idx || []), 1));
      geoCache[pi] = geo;
    });

    (scene.instances || []).forEach(function (inst) {
      var geo = geoCache[inst.p];
      if (!geo) return;
      var part = scene.parts[inst.p] || {};
      var isSoft = SOFT_RE.test(part.pn || '');
      var colorInfo = (scene.colors && scene.colors[inst.c]) || { hex: '#B0B0B0', alpha: 255, isTrans: false };
      var materialInfo = materialsFor(colorInfo, isSoft);
      var mesh = new THREE.Mesh(geo, materialInfo.normal);
      if (materialInfo.transparent) {
        mesh.renderOrder = 2;
        mesh.castShadow = false;
      }
      var m = inst.m || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
      mesh.matrixAutoUpdate = false;
      mesh.matrix.set(
        m[0], m[1], m[2], m[3],
        m[4], m[5], m[6], m[7],
        m[8], m[9], m[10], m[11],
        0, 0, 0, 1
      );
      mesh.visible = true;
      mesh.castShadow = true;
      // 关键：让模型接收自身阴影 → 颗粒接缝处出现接触阴影（近似 AO）。
      // 这是"有体积、有层次"与"糊成一片"的分水岭（Studio 视口里就是这个暗部）。
      // 透明件排除，避免自阴影把玻璃/透明件弄脏。
      mesh.receiveShadow = !materialInfo.transparent;
      group.add(mesh);
      meshes.push(mesh);
    });

    var bounds = sceneBounds();
    if (!bounds) throw new Error('模型数据中没有可显示的零件');

    addCornerGuides(bounds);
    addFloor(bounds);
    showMetrics(bounds);

    center = new THREE.Vector3(
      (bounds.min[0] + bounds.max[0]) / 2,
      (bounds.min[1] + bounds.max[1]) / 2,
      (bounds.min[2] + bounds.max[2]) / 2
    );
    // 把整组几何平移到原点：模型包围盒中心将落在世界原点，
    // 这样旋转 pivot（而非 group）就是绕"模型自身中心"转，不再绕世界原点画大圈。
    group.position.set(-center.x, -center.y, -center.z);
    var raw = Math.max(bounds.size[0], bounds.size[1], bounds.size[2], 60);
    viewTarget = new THREE.Vector3(0, -raw * .18, 0);
    baseCamDist = Math.max(230, raw * 2.10);
    modelSpan = Math.sqrt(bounds.size[0] * bounds.size[0] + bounds.size[2] * bounds.size[2]) * .5;
    initialCamDist = frameDistance();
    camDist = initialCamDist;
    if (keyLight.target) keyLight.target.position.set(0, 0, 0);

    // 阴影相机必须覆盖整机：three.js 默认正交范围只有 ±5 LDU，而模型有数百 LDU，
    // 不铺开边界 = 只有原点附近有阴影（等于没有自阴影）。这里按模型尺寸设置，
    // 并把主光按同一比例摆到模型外，保证不同大小的模型（发动机 / 整车）都一致。
    if (keyLight && keyLight.shadow) {
      var L = raw * 1.7;
      keyLight.position.set(L * .41, L * .73, L * .55);
      var sc = keyLight.shadow.camera;
      if (sc) {
        var d = raw * .9;
        sc.left = -d; sc.right = d; sc.top = d; sc.bottom = -d;
        sc.near = 1; sc.far = L * 4;
        if (sc.updateProjectionMatrix) sc.updateProjectionMatrix();
      }
      // 抗阴影痤疮：法线偏移按模型尺寸给（r108 可能不支持 normalBias，做存在性判断）
      if ('normalBias' in keyLight.shadow) keyLight.shadow.normalBias = raw * .002;
    }

    applyTune();
    window.__studioTune = {
      state: function () {
        return { shadow: tuneShadow, spec: tuneSpec, contrast: tuneContrast, tone: tuneTone, deepen: deepenBlack };
      },
      shadow: function (on) { tuneShadow = !!on; applyTune(); },
      spec: function (lv) { tuneSpec = Math.max(0, Math.min(2, lv | 0)); applyTune(); },
      contrast: function (lv) { tuneContrast = Math.max(0, Math.min(2, lv | 0)); applyTune(); },
      tone: function (m) { tuneTone = m === 'aces' ? 'aces' : 'linear'; applyTune(); },
      deepen: function (on) { deepenBlack = !!on; rebuildMaterials(); },
      reset: function () { tuneShadow = true; tuneSpec = 1; tuneContrast = 1; tuneTone = 'aces'; deepenBlack = true; rebuildMaterials(); }
    };
    resetView();

    var partTotal = scene.partCount || product && product.partCount || (scene.instances || []).length;
    els.info.textContent = '完整成品 · ' + partTotal + ' 个积木颗粒';

    bindControls();
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 80); });
    els.loading.classList.add('hide');

    (function loop() {
      if (autoRotate && !drag) pivot.rotation.y += .0035;
      renderer.render(scene3, camera);
      requestAnimationFrame(loop);
    })();
  }

  function resetView() {
    if (!center || !camera) return;
    pivot.rotation.set(0, 0, 0);
    camDist = initialCamDist;
    updateCam();
  }

  function frameDistance() {
    if (!camera || !modelSpan) return initialCamDist;
    var aspect = Math.max(Number(camera.aspect) || 1, .35);
    var vHalf = (Number(camera.fov) || 38) * Math.PI / 360;
    var hHalf = Math.atan(Math.tan(vHalf) * aspect);
    var fitDistance = modelSpan / Math.sin(Math.max(hHalf, .20)) * 1.14;
    return Math.max(baseCamDist, fitDistance);
  }

  function updateCam() {
    var dir = new THREE.Vector3(.36, .46, 1).normalize();
    if (!viewTarget) viewTarget = center.clone();
    camera.position.copy(viewTarget).add(dir.clone().multiplyScalar(camDist));
    camera.lookAt(viewTarget);
  }

  function resize() {
    if (!renderer || !camera) return;
    var w = els.stage.clientWidth || canvas.clientWidth || 800;
    var h = els.stage.clientHeight || canvas.clientHeight || 520;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    var safeShiftX = Math.round(w * .10);
    var safeShiftY = Math.round(Math.min(h * .05, 27));
    camera.setViewOffset(w, h, safeShiftX, safeShiftY, w, h);
    camera.updateProjectionMatrix();
    var previous = initialCamDist;
    initialCamDist = frameDistance();
    if (previous > 0 && initialCamDist > 0) camDist *= initialCamDist / previous;
    if (center) updateCam();
  }

  function setAutoRotate(value) {
    autoRotate = !!value;
    els.auto.classList.toggle('on', autoRotate);
    els.autoTop.classList.toggle('on', autoRotate);
  }

  function bindControls() {
    var lx = 0, ly = 0, touchDistance = 0;

    els.reset.addEventListener('click', function () {
      resetView();
      setAutoRotate(false);
    });
    els.auto.addEventListener('click', function () { setAutoRotate(!autoRotate); });
    els.autoTop.addEventListener('click', function () { setAutoRotate(!autoRotate); });
    els.fullscreen.addEventListener('click', function () {
      var el = els.stage;
      if (document.fullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen();
      } else if (el.requestFullscreen) {
        el.requestFullscreen().catch(function () {});
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    });

    canvas.addEventListener('mousedown', function (e) {
      drag = true;
      lx = e.clientX;
      ly = e.clientY;
      setAutoRotate(false);
    });
    window.addEventListener('mousemove', function (e) {
      if (!drag) return;
      pivot.rotation.y += (e.clientX - lx) * .008;
      pivot.rotation.x = Math.max(-1.2, Math.min(1.2, pivot.rotation.x + (e.clientY - ly) * .008));
      lx = e.clientX;
      ly = e.clientY;
    });
    window.addEventListener('mouseup', function () { drag = false; });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      camDist = Math.max(80, Math.min(5000, camDist * (1 + e.deltaY * .0012)));
      updateCam();
    }, { passive: false });

    canvas.addEventListener('touchstart', function (e) {
      if (e.touches.length === 1) {
        drag = true;
        lx = e.touches[0].clientX;
        ly = e.touches[0].clientY;
        setAutoRotate(false);
      } else if (e.touches.length === 2) {
        drag = false;
        touchDistance = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    }, { passive: true });

    canvas.addEventListener('touchmove', function (e) {
      if (e.touches.length === 1 && drag) {
        var t = e.touches[0];
        pivot.rotation.y += (t.clientX - lx) * .008;
        pivot.rotation.x = Math.max(-1.2, Math.min(1.2, pivot.rotation.x + (t.clientY - ly) * .008));
        lx = t.clientX;
        ly = t.clientY;
      } else if (e.touches.length === 2 && touchDistance) {
        var nextDistance = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        camDist = Math.max(80, Math.min(5000, camDist * touchDistance / Math.max(1, nextDistance)));
        touchDistance = nextDistance;
        updateCam();
      }
    }, { passive: true });

    window.addEventListener('touchend', function () {
      drag = false;
      touchDistance = 0;
    });
    document.addEventListener('fullscreenchange', function () { setTimeout(resize, 60); });
  }

  if (typeof fetch === 'undefined') {
    showFail('当前环境不支持数据读取，请使用现代浏览器打开。');
    return;
  }

  bindReferenceControls();

  var productUrl = '/api/products/' + encodeURIComponent(no);
  var modelUrl = productUrl + '/mpdata';

  Promise.all([
    fetch(productUrl, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) return null;
      return r.json();
    }).then(function (json) { return json && json.data ? json.data : null; }).catch(function () { return null; }),
    fetch(modelUrl, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
  ]).then(function (results) {
    setProductInfo(results[0]);
    scene = results[1];
    try {
      init();
    } catch (e) {
      showFail('3D 初始化失败：' + e.message + '。请确认浏览器已启用 WebGL。');
    }
  }).catch(function (e) {
    showFail('产品模型加载失败：' + e.message);
  });
})();