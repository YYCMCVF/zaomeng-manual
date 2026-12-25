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
  var baseCamDist = 400, modelSpan = 0, modelSpanH = 0;
  var floor, keyLight;
  var edgeCache = {};
  var printCache = {}, printMat = null;
  var edgeMaterial = null;
  var edgeMaterialWhite = null;
  // 5 款统一默认描边：浅色零件深色描边，黑色/深色零件白色描边。
  function edgeMaterialFor(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length !== 6) return edgeMaterial;
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    var bright = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return bright < 0.25 ? edgeMaterialWhite : edgeMaterial;
  }
  var autoRotate = false;
  var drag = false;
  // 71949 / 78c 是 LEGO 柔性软管（Studio 会展开成 71949.dat copy N 小节）。
  // 软管本体是橡胶质感，且体积过大已做过顶点聚类抽稀（可能残留极小的针孔），
  // 因此归入 soft：双面渲染 + 低粗糙度的橡胶材质，外观与鲁棒性都更好。
  var SOFT_RE = /(^|[^a-z])(hy-|chang-|u9053|75c|73590|71949|78c|soft|hose|flexhose|flex_|flex-)/i;
  function isHosePart(part) {
    var pn = String((part && part.pn) || '');
    if (/hose|tube|ribbed|flex|71949|71944|72853|57519|57539/i.test(pn)) return true;
    return !(part && part.edge && part.edge.length) && part && part.idx && part.idx.length / 3 > 15000;
  }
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
    // 高对比"摄影棚"环境：顶光/侧光柔光箱亮、地面暗。
    // 金属件只有反射出明亮高光 + 深暗块面，才会读成"金属"而非"塑料"。
    // 旧版是均匀灰渐变，金色金属反射后发灰没层次 → 塑料感。
    function makeFace(top, bottom, glowX, glowY, glowR, glowA) {
      var c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      var ctx = c.getContext('2d');
      var gradient = ctx.createLinearGradient(0, 0, 0, 128);
      gradient.addColorStop(0, top);
      gradient.addColorStop(1, bottom);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
      var halo = ctx.createRadialGradient(glowX, glowY, 2, glowX, glowY, glowR);
      halo.addColorStop(0, 'rgba(255,255,255,' + glowA + ')');
      halo.addColorStop(.4, 'rgba(255,255,255,' + (glowA * .4).toFixed(3) + ')');
      halo.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, 128, 128);
      return c;
    }
    var texture = new THREE.CubeTexture([
      makeFace('#ffffff', '#707070', 40, 22, 80, .85),
      makeFace('#f2f2f2', '#646464', 92, 40, 74, .70),
      makeFace('#ffffff', '#d9d9d9', 64, 34, 78, .90),
      makeFace('#909090', '#747474', 64, 104, 60, .25),
      makeFace('#ffffff', '#7a7a7a', 48, 26, 82, .85),
      makeFace('#f5f5f5', '#6a6a6a', 96, 54, 76, .70)
    ]);
    texture.needsUpdate = true;
    if (THREE.sRGBEncoding) texture.encoding = THREE.sRGBEncoding;
    return texture;
  }

  var studioEnv = createStudioEnv();

// 曲面平滑法线：同位置顶点中，面法线夹角<40°的才互相平均（圆柱/曲面棱面变顺滑），
  // 直角/大角度边不平均，砖块棱角保持锐利。返回新的 normal 数组。
  function smoothNormals(pos,idx,deg){
    var nv=pos.length/3, vn=new Float32Array(pos.length), out=new Float32Array(pos.length);
    for(var t=0;t<idx.length;t+=3){
      var a=idx[t]*3,b=idx[t+1]*3,c=idx[t+2]*3;
      var ux=pos[b]-pos[a],uy=pos[b+1]-pos[a+1],uz=pos[b+2]-pos[a+2];
      var vx=pos[c]-pos[a],vy=pos[c+1]-pos[a+1],vz=pos[c+2]-pos[a+2];
      var nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      vn[a]+=nx;vn[a+1]+=ny;vn[a+2]+=nz;
      vn[b]+=nx;vn[b+1]+=ny;vn[b+2]+=nz;
      vn[c]+=nx;vn[c+1]+=ny;vn[c+2]+=nz;
    }
    var COS=Math.cos((deg||40)*Math.PI/180), map=new Map();
    for(var i=0;i<nv;i++){
      var k=Math.round(pos[i*3]*100)+','+Math.round(pos[i*3+1]*100)+','+Math.round(pos[i*3+2]*100);
      var g=map.get(k); if(g)g.push(i); else map.set(k,[i]);
    }
    map.forEach(function(g){
      if(g.length===1){var i=g[0]*3,l=Math.hypot(vn[i],vn[i+1],vn[i+2])||1;
        out[i]=vn[i]/l;out[i+1]=vn[i+1]/l;out[i+2]=vn[i+2]/l;return;}
      var clusters=[];
      g.forEach(function(vi){
        var i=vi*3,l=Math.hypot(vn[i],vn[i+1],vn[i+2])||1;
        var dx=vn[i]/l,dy=vn[i+1]/l,dz=vn[i+2]/l,placed=false;
        for(var ci=0;ci<clusters.length;ci++){
          var cl=clusters[ci],cl2=Math.hypot(cl[0],cl[1],cl[2])||1;
          if((cl[0]*dx+cl[1]*dy+cl[2]*dz)/cl2>COS){cl[0]+=vn[i];cl[1]+=vn[i+1];cl[2]+=vn[i+2];cl[3].push(vi);placed=true;break;}
        }
        if(!placed)clusters.push([vn[i],vn[i+1],vn[i+2],[vi]]);
      });
      clusters.forEach(function(cl){
        var l=Math.hypot(cl[0],cl[1],cl[2])||1;
        cl[3].forEach(function(vi){out[vi*3]=cl[0]/l;out[vi*3+1]=cl[1]/l;out[vi*3+2]=cl[2]/l;});
      });
    });
    return out;
  }
    function materialsFor(colorInfo, isSoft, isHose) {
    var info = colorInfo || {};
    var hex = info.hex || '#B0B0B0';
    var alpha = Number(info.alpha);
    if (!Number.isFinite(alpha)) alpha = 255;
    alpha = Math.max(0, Math.min(255, alpha));
    var isTrans = !!info.isTrans || alpha < 255;
    var name = String(info.name || '');
    var isMetal = /chrome|metal|metallic|gold|silver|pearl|copper|bronze/i.test(name);
    var isGold = /gold/i.test(name);
    var isSilver = isMetal && !isGold && /silver|chrome/i.test(name);
    var isBlack = !isMetal && /^black$/i.test(name);
    var cacheKey = hex.toLowerCase() + '|' + alpha + '|' + (isTrans ? 't' : isSoft ? 's' : 'n') + (isMetal ? '|m' : '') + (isGold ? '|g' : '') + (isSilver ? '|sv' : '') + (isHose ? '|hose' : '');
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
        cache[cacheKey] = {
          transparent: false,
          normal: new THREE.MeshStandardMaterial({
            color: isSilver ? '#C9CDD2' : isGold ? '#C9971F' : isBlack ? '#101012' : hex,
            // 金属：略加粗糙度让反射有"金属光泽"而非死镜面；强度调回适中，
            // 让金色本身的暖色透出来（过度 envMapIntensity 反而把金反射成灰=塑料感）。
            roughness: isSilver ? .08 : isGold ? .14 : isMetal ? .16 : isBlack ? .18 : isHose ? .68 : .45,
            metalness: isMetal ? .92 : 0,
            envMap: studioEnv,
            envMapIntensity: isSilver ? 1.9 : isGold ? 1.6 : isMetal ? 1.45 : isBlack ? .6 : isHose ? .28 : 0,
            side: isSoft ? THREE.DoubleSide : THREE.FrontSide
          })
        };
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

    if (THREE.ShadowMaterial) {
      floor = new THREE.Mesh(
        new THREE.PlaneGeometry(raw * 6, raw * 6),
        new THREE.ShadowMaterial({ color: 0x000000, opacity: .36 })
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
      shadowGradient.addColorStop(0, 'rgba(0,0,0,.62)');
      shadowGradient.addColorStop(.42, 'rgba(0,0,0,.34)');
      shadowGradient.addColorStop(.78, 'rgba(0,0,0,.10)');
      shadowGradient.addColorStop(1, 'rgba(0,0,0,0)');
      shadowCtx.fillStyle = shadowGradient;
      shadowCtx.fillRect(0, 0, 256, 256);
      var contactShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(raw * 1.7, raw * 1.08),
        new THREE.MeshBasicMaterial({
          map: new THREE.CanvasTexture(shadowCanvas),
          transparent: true,
          opacity: .38,
          depthWrite: false
        })
      );
      contactShadow.rotation.x = -Math.PI / 2;
      contactShadow.position.set(0, y - cy + .12, 0);
      contactShadow.renderOrder = 1;
      scene3.add(contactShadow);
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
    if ('toneMapping' in renderer && THREE.LinearToneMapping !== undefined) {
      renderer.toneMapping = THREE.LinearToneMapping;
      renderer.toneMappingExposure = 1.0;
    }

    camera = new THREE.PerspectiveCamera(38, 1, 1, 20000);
    group = new THREE.Group();
    edgeMaterial = new THREE.LineBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: .45 });
    edgeMaterialWhite = new THREE.LineBasicMaterial({ color: 0xc8ccd2, transparent: true, opacity: .32 });
    // pivot 作为旋转父节点：整组几何平移到原点后，旋转 pivot 即"绕模型自身中心"转，
    // 根除发动机包围盒中心离原点 1034 LDU 导致的"旋转飘走"。
    pivot = new THREE.Group();
    pivot.add(group);
    scene3 = new THREE.Scene();
    scene3.add(pivot);

    scene3.add(new THREE.AmbientLight(0xffffff, .55));
    if (THREE.HemisphereLight) {
      scene3.add(new THREE.HemisphereLight(0xffffff, 0x999999, .22));
    }

    keyLight = new THREE.DirectionalLight(0xffffff, .50);
    keyLight.position.set(240, 430, 320);
    if (keyLight.castShadow !== undefined) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 1536;
      keyLight.shadow.mapSize.height = 1536;
      keyLight.shadow.bias = -0.00015;
      if (keyLight.shadow.normalBias !== undefined) keyLight.shadow.normalBias = 2.5;
    }
    scene3.add(keyLight);
    if (keyLight.target) scene3.add(keyLight.target);

    var fill = new THREE.DirectionalLight(0xececec, .08);
    fill.position.set(-320, 180, -280);
    scene3.add(fill);

    var rim = new THREE.DirectionalLight(0xf2f2f2, .10);
    rim.position.set(80, -120, -360);
    scene3.add(rim);

    var top = new THREE.DirectionalLight(0xffffff, .06);
    top.position.set(-40, 420, -140);
    scene3.add(top);

    (scene.parts || []).forEach(function (p, pi) {
      var geo = new THREE.BufferGeometry();
      geo.addAttribute('position', new THREE.BufferAttribute(new Float32Array(p.pos), 3));
      geo.addAttribute('normal', new THREE.BufferAttribute(isHosePart(p)&&p.nrm?new Float32Array(p.nrm):smoothNormals(p.pos, p.idx || [], 40), 3));
      geo.setIndex(new THREE.BufferAttribute(new Uint16Array(p.idx || []), 1));
      geoCache[pi] = geo;
    });

    (scene.instances || []).forEach(function (inst) {
      var geo = geoCache[inst.p];
      if (!geo) return;
      var part = scene.parts[inst.p] || {};
      var isSoft = SOFT_RE.test(part.pn || '');
      var colorInfo = (scene.colors && scene.colors[inst.c]) || { hex: '#B0B0B0', alpha: 255, isTrans: false };
      var isHose = isHosePart(part);
      var materialInfo = materialsFor(colorInfo, isSoft, isHose);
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
      group.add(mesh);
      meshes.push(mesh);
      var pr = part.print;
      if (pr && pr.pos && pr.pos.length) {
        if (!printCache[inst.p]) {
          var pg = new THREE.BufferGeometry();
          pg.addAttribute('position', new THREE.BufferAttribute(new Float32Array(pr.pos), 3));
          pg.addAttribute('normal', new THREE.BufferAttribute(new Float32Array(pr.nrm), 3));
          if (pr.img && pr.uv) pg.addAttribute('uv', new THREE.BufferAttribute(new Float32Array(pr.uv), 2));
          else if (pr.col) pg.addAttribute('color', new THREE.BufferAttribute(new Float32Array(pr.col), 3));
          pg.setIndex(new THREE.BufferAttribute(new Uint32Array(pr.idx || []), 1));
          var pmat = null;
          if (pr.img && pr.uv) {
            var pimg = new Image(); var ptex = new THREE.Texture(pimg);
            ptex.premultiplyAlpha = false; if (THREE.RGBAFormat) ptex.format = THREE.RGBAFormat;
            if (THREE.sRGBEncoding) ptex.encoding = THREE.sRGBEncoding;
            try { ptex.anisotropy = 8; } catch (e) {}
            pimg.onload = function () { ptex.needsUpdate = true; }; pimg.src = pr.img;
            pmat = new THREE.MeshBasicMaterial({ map: ptex, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
          }
          printCache[inst.p] = { geo: pg, mat: pmat };
        }
        if (!printMat) printMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .2, metalness: 0, side: THREE.DoubleSide });
        var printMesh = new THREE.Mesh(printCache[inst.p].geo, printCache[inst.p].mat || printMat);
        printMesh.matrixAutoUpdate = false;
        printMesh.matrix.copy(mesh.matrix);
        group.add(printMesh);
      }
      if (!materialInfo.transparent && THREE.LineSegments && !isHose) {
        if (!edgeCache[inst.p]) {
          var partEdge = (scene.parts[inst.p] || {}).edge;
          var nativeSeg = partEdge ? partEdge.length / 6 : 0;
          if (nativeSeg >= 100) {
            var eg = new THREE.BufferGeometry();
            eg.addAttribute('position', new THREE.BufferAttribute(new Float32Array(partEdge), 3));
            edgeCache[inst.p] = eg;
          } else if (THREE.EdgesGeometry) {
            try {
              var supplement = new THREE.EdgesGeometry(geo, 15);
              var sp = supplement.attributes.position.array;
              var merged = new Float32Array((partEdge ? partEdge.length : 0) + sp.length);
              if (partEdge) merged.set(partEdge, 0);
              merged.set(sp, partEdge ? partEdge.length : 0);
              var mg = new THREE.BufferGeometry();
              mg.addAttribute('position', new THREE.BufferAttribute(merged, 3));
              edgeCache[inst.p] = mg;
            } catch (e) { edgeCache[inst.p] = null; }
          }
        }
        if (edgeCache[inst.p]) {
          var edge = new THREE.LineSegments(edgeCache[inst.p], edgeMaterialFor(colorInfo.hex));
          edge.matrixAutoUpdate = false;
          edge.matrix.copy(mesh.matrix);
          group.add(edge);
        }
      }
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
    viewTarget = new THREE.Vector3(0, -raw * .04, 0);
    // 底座距离只保留近裁剪安全下限；此前 raw*2.10 会把取景顶到极远，
    // 长条形产品在卡片里只占一半宽（2026-11-01 真机反馈「产品框尺寸太小」）。
    baseCamDist = 230;
    modelSpan = Math.sqrt(bounds.size[0] * bounds.size[0] + bounds.size[2] * bounds.size[2]) * .58;
    // 高度半跨度：取景要同时满足水平与垂直两个方向的包容。
    modelSpanH = bounds.size[1] * .5;
    initialCamDist = frameDistance();
    camDist = initialCamDist;
    if (keyLight.target) keyLight.target.position.set(0, 0, 0);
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
    // 水平（XZ 对角）与垂直（高度）两个方向都要包容，取更远者。
    var dH = modelSpan / Math.sin(Math.max(hHalf, .20)) * 1.02;
    var dV = modelSpanH > 0 ? modelSpanH / Math.sin(vHalf) * .95 : 0;
    return Math.max(baseCamDist, dH, dV);
  }

  function updateCam() {
    var dir = new THREE.Vector3(.36, .46, 1).normalize();
    if (!viewTarget) viewTarget = center.clone();
    camera.position.copy(viewTarget).add(dir.clone().multiplyScalar(camDist));
    camera.near=Math.max(0.5,camDist/200);camera.far=camDist*8+2000;camera.updateProjectionMatrix();
    camera.lookAt(viewTarget);
  }

  function resize() {
    if (!renderer || !camera) return;
    var w = els.stage.clientWidth || canvas.clientWidth || 800;
    var h = els.stage.clientHeight || canvas.clientHeight || 520;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    var safeShiftX = 0;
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

  var productUrl = '/api/products/' + encodeURIComponent(no) + '.json';
  var modelUrl = '/api/products/' + encodeURIComponent(no) + '/mpdata.json.gz';

  Promise.all([
    fetch(productUrl, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) return null;
      return r.json();
    }).then(function (json) { return json && json.data ? json.data : null; }).catch(function () { return null; }),
    fetch(modelUrl, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(function (buf) {
      var text = (typeof pako !== 'undefined')
        ? pako.ungzip(new Uint8Array(buf), { to: 'string' })
        : new TextDecoder().decode(buf);
      return JSON.parse(text);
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