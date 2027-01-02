/* ============================================================
   brick3d-core.js — 说明书站 / 贴纸工具 / 摆拍页 共用 3D 核心（唯一源文件）
   改 3D 展示只改这里，然后跑 ~/workspace/brick3d-core/sync.py：
   - 说明书站 show3d.html 与贴纸工具 sticker.html 引用 site/js/brick3d-core.js（同一文件）
   - 摆拍页是本地单文件，sync.py 把本文件整段注入标记之间（离线可用）
   内容：渲染材质/描边/软管判定/平滑法线/影棚环境 + IO 解析/移印贴纸烘焙
   ============================================================ */
var BRICK3D_CORE_VERSION='20270102.1';
function brickIsSilverColor(c,code){
  var name=String((c&&c.name)||'');
  if(/gold|copper|bronze/i.test(name))return false;
  return /silver|chrome/i.test(name)||[82,83,189,383].indexOf(Number(code))>=0;
}
function brickIsGoldColor(c,code){
  var name=String((c&&c.name)||'');
  return /gold/i.test(name)||[297,334].indexOf(Number(code))>=0;
}
function brickIsMetalColor(c,code){
  var name=String((c&&c.name)||'');
  if(/chrome|metal|gold|silver|pearl|copper|bronze/i.test(name))return true;
  return [82,83,84,85,189,297,298,299,300,334,383].indexOf(Number(code))>=0;
}
function brickIsHosePart(part){
  var pn=String((part&&part.pn)||'');
  if(/hose|tube|ribbed|flex|71949|71944|72853|71951|71917|57719|32278|32235|32202|softaxle|78c10|57519|57539|rb-57519-3713/i.test(pn))return true;
  // 无原生描边且面数极多的弯曲件（软管类）同样处理，避免自动补描边画乱、软管破损感
  return !(part&&part.edge&&part.edge.length)&&!!(part&&part.idx&&part.idx.length/3>15000);
}
function brickHexBright(hex){
  var h=String(hex||'').replace('#','');
  if(h.length!==6)return 1;
  var r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4,6),16);
  return (0.299*r+0.587*g+0.114*b)/255;
}
function brickEdgeMaterial(THREE,hex){
  var dark=brickHexBright(hex)<0.25;
  return new THREE.LineBasicMaterial({color:dark?0xc8ccd2:0x1a1a1a,transparent:true,opacity:dark?0.32:0.45});
}
/* 描边几何（三处统一，2026-12-28 系统修）：
   根源查清：IO 的 model2.ldr 内联零件自带 type-2 边（bike 4121段、MG72 9910段），
   解析器一直有读；但旧代码在 buildMpDataFromIo 里按 >=7LDU 过滤，
   bike 只剩965段、MG72只剩1380段，零件分界线大半被过滤掉，
   再靠锐边角度阈值补线，阈值怎么调都是排线与没分界二选一。
   Studio 2.0 原理就是画零件自带 type-2 边。改法：原生边全保留（去重），
   不再算锐边、不再调阈值。软管同样画原生边（Studio 同款）；
   无原生边的自定义网格件不画表面线，靠材质明暗区分。 */
function brickEdgeGeometry(THREE,geo,part){
  if(brickIsHosePart(part))return null; // 软管不描边：波纹原生边一圈圈画出来就是断节感（2026-12-30 用户放大判定）
  var native=(part&&part.edge)||[];
  if(!native.length)return null;
  var seen=new Set(),out=[];
  for(var i=0;i+5<native.length;i+=6){
    var a=Math.round(native[i]*50)+','+Math.round(native[i+1]*50)+','+Math.round(native[i+2]*50);
    var b=Math.round(native[i+3]*50)+','+Math.round(native[i+4]*50)+','+Math.round(native[i+5]*50);
    if(a===b)continue;
    var k=a<b?a+'|'+b:b+'|'+a;
    if(seen.has(k))continue;
    seen.add(k);
    out.push(native[i],native[i+1],native[i+2],native[i+3],native[i+4],native[i+5]);
  }
  if(!out.length)return null;
  var g=new THREE.BufferGeometry();
  g.addAttribute('position',new THREE.BufferAttribute(new Float32Array(out),3));
  return g;
}
/* 零件材质（三处统一）：银/金/金属/黑/软管/普通塑料的参数只在这里定 */
function brickMaterial(THREE,c,code,hose,env,vcol){
  var metal=!hose&&brickIsMetalColor(c,code)&&!(c.alpha<255); // 软管永不走金属/黑件高光参数
  var silver=metal&&brickIsSilverColor(c,code);
  var gold=metal&&brickIsGoldColor(c,code);
  var black=!metal&&/^black$/i.test(String(c.name||''));
  return new THREE.MeshStandardMaterial({color:vcol?'#ffffff':silver?'#D6DCE1':gold?'#C9971F':black?'#101012':c.hex,vertexColors:!!vcol,
    roughness:hose?0.82:silver?0.18:gold?0.14:metal?0.16:black?0.18:0.28,metalness:hose?0:silver?1.0:metal?0.92:0,
    envMap:(metal||black||hose)?(env||null):null,envMapIntensity:hose?0.12:silver?1.15:gold?1.6:metal?1.45:black?0.6:0,
    transparent:c.alpha<255,opacity:c.alpha<255?Math.max(0.25,c.alpha/255):1,
    side:hose?THREE.DoubleSide:THREE.FrontSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
}
/* 贴纸/移印原图材质（三处统一）：透明、alphaTest、贴面不抢深度 */
function brickPrintMaterial(THREE,tex){
  return new THREE.MeshBasicMaterial({map:tex,transparent:true,alphaTest:0.05,
    side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
}
function brickPrintVertexMaterial(THREE){
  return new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.2,metalness:0,side:THREE.DoubleSide});
}
/* mpdata 解码：旧版纯 JSON 文本；新版 MPB1 分块容器（2026-12-30 MG71 红软管修复）。
   软管全几何保留不减面，体积靠二进制分块：pos int16 量化 + idx 差分 int32，
   法线不存，解码时按焊接几何面积加权重算平滑法线（weldSmoothFull 同法）。
   容器 = 'MPB1' + u32le 头长 + 头 JSON + 二进制块；软管件在头里带 bin 描述。 */
function brickDecodeMpData(u8){
  if(!(u8&&u8.length>8&&u8[0]===0x4d&&u8[1]===0x50&&u8[2]===0x42&&u8[3]===0x31)){
    return JSON.parse(new TextDecoder('utf-8').decode(u8));
  }
  var dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
  var headLen=dv.getUint32(4,true);
  var scene=JSON.parse(new TextDecoder('utf-8').decode(u8.subarray(8,8+headLen)));
  var blobOff=8+headLen;
  (scene.parts||[]).forEach(function(p){
    if(!p.bin)return;
    var b=p.bin,verts=b.verts,scale=b.scale||50;
    var pos=new Float32Array(verts*3);
    for(var i=0;i<verts*3;i++)pos[i]=dv.getInt16(blobOff+b.posOff+i*2,true)/scale;
    var idx=new Uint32Array(b.idxCount),prev=0;
    for(var j=0;j<b.idxCount;j++){prev+=dv.getInt32(blobOff+b.idxOff+j*4,true);idx[j]=prev;}
    var nrm=new Float32Array(verts*3);
    for(var t=0;t<idx.length;t+=3){
      var a=idx[t]*3,bb=idx[t+1]*3,c=idx[t+2]*3;
      var ux=pos[bb]-pos[a],uy=pos[bb+1]-pos[a+1],uz=pos[bb+2]-pos[a+2];
      var vx=pos[c]-pos[a],vy=pos[c+1]-pos[a+1],vz=pos[c+2]-pos[a+2];
      var nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      nrm[a]+=nx;nrm[a+1]+=ny;nrm[a+2]+=nz;
      nrm[bb]+=nx;nrm[bb+1]+=ny;nrm[bb+2]+=nz;
      nrm[c]+=nx;nrm[c+1]+=ny;nrm[c+2]+=nz;
    }
    for(var k=0;k<nrm.length;k+=3){
      var l=Math.hypot(nrm[k],nrm[k+1],nrm[k+2])||1;
      nrm[k]/=l;nrm[k+1]/=l;nrm[k+2]/=l;
    }
    p.pos=pos;p.nrm=nrm;p.idx=idx;p.edge=[];
    delete p.bin;
  });
  return scene;
}
/* 贴纸原图纹理设置（三处统一） */
function brickSetupPrintTexture(THREE,tex,renderer){
  tex.premultiplyAlpha=false;
  if(THREE.RGBAFormat)tex.format=THREE.RGBAFormat;
  if(THREE.sRGBEncoding)tex.encoding=THREE.sRGBEncoding;
  try{tex.anisotropy=Math.min(16,renderer?renderer.capabilities.getMaxAnisotropy():8);}catch(e){}
  return tex;
}
function brickSmoothNormals(pos,idx,deg){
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
function brickStudioEnv(THREE){
  if(!THREE.CubeTexture||typeof document==='undefined')return null;
  function makeFace(top,bottom,gx,gy,gr,ga){
    var c=document.createElement('canvas');c.width=128;c.height=128;
    var ctx=c.getContext('2d');
    var g=ctx.createLinearGradient(0,0,0,128);g.addColorStop(0,top);g.addColorStop(1,bottom);
    ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
    var halo=ctx.createRadialGradient(gx,gy,2,gx,gy,gr);
    halo.addColorStop(0,'rgba(255,255,255,'+ga+')');
    halo.addColorStop(.4,'rgba(255,255,255,'+(ga*.4).toFixed(3)+')');
    halo.addColorStop(1,'rgba(255,255,255,0)');
    ctx.fillStyle=halo;ctx.fillRect(0,0,128,128);
    return c;
  }
  var tex=new THREE.CubeTexture([
    makeFace('#ffffff','#707070',40,22,80,.85),
    makeFace('#f2f2f2','#646464',92,40,74,.7),
    makeFace('#ffffff','#d9d9d9',64,34,78,.9),
    makeFace('#909090','#747474',64,104,60,.25),
    makeFace('#ffffff','#7a7a7a',48,26,82,.85),
    makeFace('#f5f5f5','#6a6a6a',96,54,76,.7)
  ]);
  tex.needsUpdate=true;
  if(THREE.sRGBEncoding)tex.encoding=THREE.sRGBEncoding;
  return tex;
}
/* ---------- IO 解析 / 移印贴纸烘焙（原 sticker-io.js） ---------- */
var _ioPrims=null,_ioSupp=null,_ioPrimCache={};
function ioInflateB64(b64){var bin=atob(b64),bytes=new Uint8Array(bin.length);
 for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
 return JSON.parse(pako.ungzip(bytes,{to:'string'}));}
function loadSupplement(){if(!_ioSupp)_ioSupp=ioInflateB64(IO_SUPP_B64);return _ioSupp;}
function loadAlias(){return {};}
function primLines(name,preferLow){
 if(!_ioPrims)_ioPrims=ioInflateB64(IO_PRIMS_B64);
 var key=String(name||'').toLowerCase().replace(/\\/g,'/').replace(/^\.\//,'');
 if(!key)return null;
 var cands=preferLow?[key,'8/'+key,'48/'+key]:[key,'48/'+key,'8/'+key];
 for(var i=0;i<cands.length;i++){var c=cands[i];
  if(_ioPrimCache[c]!==undefined)return _ioPrimCache[c];
  if(Object.prototype.hasOwnProperty.call(_ioPrims,c)){
   var lines=toLines(_ioPrims[c]);_ioPrimCache[c]=lines;return lines;}}
 return null;}
function sectionLines(sections,name,preferLow){
 var k=String(name||'').toLowerCase();
 if(k&&Object.prototype.hasOwnProperty.call(sections,k)&&sections[k])return sections[k];
 // 软轴32235/32202修复(2027-01-02): 杆身引用 __flexiblesubmodel_rope copy 4 copy 4
 // 与小节名 copy 4 对不上,杆身整段被丢只剩端头。柔性子模型逐层剥 copy 后缀匹配。
 if(k.indexOf('__flexiblesubmodel')>=0){var kk=k;
  while(/\s+copy(\s+\d+)?$/.test(kk)){kk=kk.replace(/\s+copy(\s+\d+)?$/,'');
   if(Object.prototype.hasOwnProperty.call(sections,kk)&&sections[kk])return sections[kk];}}
 return primLines(k,preferLow);}
const CONVERTER_VERSION=10;
const VERTEX_BUDGET=200000, DECIMATE_TARGET=60000;
function unzipEntries(buf){
 var u8=new Uint8Array(buf),dv=new DataView(buf);
 function u16(o){return dv.getUint16(o,true)} function u32(o){return dv.getUint32(o,true)}
 var eocd=-1;
 for(var i=u8.length-22;i>=Math.max(0,u8.length-22-65535);i--){if(u32(i)===0x06054b50){eocd=i;break}}
 if(eocd<0)throw new Error('不是有效的 .io（ZIP）文件');
 var count=u16(eocd+10),p=u32(eocd+16),out={},dec=new TextDecoder('utf-8',{ignoreBOM:true});
 for(var n=0;n<count;n++){
  if(u32(p)!==0x02014b50)break;
  var method=u16(p+10),compSize=u32(p+20),nameLen=u16(p+28),extraLen=u16(p+30),commentLen=u16(p+32),localOff=u32(p+42);
  var name=dec.decode(u8.subarray(p+46,p+46+nameLen));
  p+=46+nameLen+extraLen+commentLen;
  if(!/\.(ldr|dat)$/i.test(name))continue;
  if(u32(localOff)!==0x04034b50)continue;
  var lnLen=u16(localOff+26),leLen=u16(localOff+28);
  var start=localOff+30+lnLen+leLen;
  var comp=u8.subarray(start,start+compSize);
  var data=method===0?comp:pako.inflateRaw(comp);
  out[name]=dec.decode(data);
 }
 return out;
}
/** 归一化零件名：去掉 Studio 的 " copy" / " copy N" 复制后缀（几何与原名共用） */
function normalizePartName(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+copy(\s+\d+)?$/i, '');
}

/**
 * 几何去重键：必须用**原始名**（保留 Studio 的 " copy N" 后缀）。
 *
 * Studio 把同一个零件的多次使用写成 "71949.dat copy 5" … "copy 8"，但这些小节里的
 * 几何**并不相同** —— 本模型里这是 4 段弯曲走向各异的柔性软管（copy 5/6 是黑色、
 * copy 7/8 是草绿色，各自 bbox 都不一样）。旧逻辑用 normalizePartName 把 4 者合并成
 * "71949.dat"，于是 4 根软管全部套用第 1 份几何 → 形状/位置错乱。
 * 用原始名做键：形状相同的重复引用照样命中缓存（如 2780.dat 用 100 次只展平一次），
 * 形状不同的 copy 各自独立展平。
 */
function partKey(name) {
  return String(name || '').trim().toLowerCase();
}

/** 摆放矩阵的稳定比较键（取整到 1e-3 消掉浮点噪声，用于"同一位置"匹配） */
function xformKey(m) {
  let s = '';
  for (let i = 0; i < 12; i++) s += (i ? ',' : '') + Math.round(m[i] * 1000) / 1000;
  return s;
}

/**
 * 由零件名生成"可能的节名"候选（含去尾字母的 LDraw 变体名，如 3648b→3648）。
 *
 * 关键：**原样名必须排在归一化名之前**。Studio 导出 model.ldr / model2.ldr 时，把重名零件的
 * 几何写成 "<零件名> copy N" 小节（本模型里是 "71949.dat copy 5..8"）。若先归一化去掉
 * " copy N" 再去查小节，这些小节就永远命中不了 → 该零件被判为"无几何" → 回落成通用砖块，
 * 表现就是**缺件**（发动机的 4 根螺纹软管就是这么丢的）。
 * 同理 Studio 还会把与自定义件冲突的官方零件改名成 "rename_<零件名>"（本模型 rename_2853.dat
 * 就是发动机曲轴 2853.dat 的真实几何），所以补一个 rename_ 候选。
 */
function aliasVariants(pn) {
  const raw = String(pn || '').trim().toLowerCase();
  const n = normalizePartName(pn);
  const stems = [];
  if (raw && raw !== n) stems.push(raw); // 原样（保留 Studio 的 " copy N" 后缀）
  if (n) stems.push(n);
  if (n && n.indexOf('rename_') !== 0) stems.push('rename_' + n); // Studio 重命名件
  const m = n.match(/^(.*?)([a-z])\.dat$/);
  if (m && /^\d+$/.test(m[1])) stems.push(m[1] + '.dat');
  const out = [];
  stems.forEach(function (s) {
    out.push(s, 's/' + s, 'p/' + s, '48/' + s);
  });
  return out;
}

/** 把补全库条目转成几何对象 */
function geoFromSupplement(pn, s) {
  if (!s || !s.pos || !s.pos.length) return null;
  const n = s.pos.length / 3;
  let idx = (s.idx && s.idx.length) ? s.idx : null;
  if (!idx) { idx = []; for (let k = 0; k < n; k++) idx.push(k); }
  const nrm = (s.nrm && s.nrm.length === s.pos.length) ? s.nrm : new Array(s.pos.length).fill(0);
  return { pn: pn, pos: s.pos, nrm: nrm, idx: idx };
}

/**
 * 顶点聚类抽稀（vertex clustering）——只用于超高分辨率零件（Studio 柔性软管 ~85 万顶点）。
 *
 * 为什么不用"换低分辨率图元"：软管由 t01o0625.dat(3036 顶点)/t01i0769.dat(3264)/
 * t04o1250.dat(816) 等高精度图元构成，而这些图元在 LDraw 库里**只存在于根目录**、
 * 没有 8/ 与 48/ 变体（实测），换无可换。只能在已展平的三角网上做抽稀。
 *
 * 做法：按「空间网格单元 + 法线方向桶」聚类，同格同向的顶点合并为 1 个，位置/法线取均值。
 *   · "法线桶"是关键：软管管壁仅 ~0.5 LDU 厚，若只按空间合并，内壁与外壁会被并到同一点、
 *     管子被压成实心片；按法线分桶后内外壁方向相反 → 各自成组，壁厚得以保留。
 *   · 三角面按顶点映射重建，三个顶点落到同一输出点的（零面积）丢弃，并压缩到"被引用到"的顶点。
 */
function decimateByGrid(pos, nrm, idx, cell) {
  const nv = pos.length / 3;
  const inv = 1 / cell;
  const NB = 0.5;               // 法线量化步长 ≈ 30°
  const map = new Map();
  const op = [], on = [], cnt = [];
  const remap = new Int32Array(nv);
  for (let v = 0; v < nv; v++) {
    const px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
    const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
    const key = Math.round(px * inv) + ',' + Math.round(py * inv) + ',' + Math.round(pz * inv) + '|'
      + Math.round(nx / NB) + ',' + Math.round(ny / NB) + ',' + Math.round(nz / NB);
    let ci = map.get(key);
    if (ci === undefined) {
      ci = op.length / 3;
      map.set(key, ci);
      op.push(px, py, pz); on.push(nx, ny, nz); cnt.push(1);
    } else {
      const o = ci * 3;
      op[o] += px; op[o + 1] += py; op[o + 2] += pz;
      on[o] += nx; on[o + 1] += ny; on[o + 2] += nz;
      cnt[ci]++;
    }
    remap[v] = ci;
  }
  for (let i = 0; i < cnt.length; i++) {
    const o = i * 3, c = cnt[i];
    op[o] /= c; op[o + 1] /= c; op[o + 2] /= c;
    const x = on[o], y = on[o + 1], z = on[o + 2];
    const l = Math.hypot(x, y, z) || 1;
    on[o] = x / l; on[o + 1] = y / l; on[o + 2] = z / l;
  }
  const used = new Int32Array(cnt.length).fill(-1);
  const np = [], nn = [], ni = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = remap[idx[t]], b = remap[idx[t + 1]], c = remap[idx[t + 2]];
    if (a === b || b === c || a === c) continue;
    const tri = [a, b, c];
    for (let k = 0; k < 3; k++) {
      const v = tri[k];
      let m = used[v];
      if (m < 0) {
        m = np.length / 3; used[v] = m;
        np.push(op[v * 3], op[v * 3 + 1], op[v * 3 + 2]);
        nn.push(on[v * 3], on[v * 3 + 1], on[v * 3 + 2]);
      }
      ni.push(m);
    }
  }
  return { pos: np, nrm: nn, idx: ni };
}

/**
 * 抽稀到目标顶点数：网格从细到粗逐步放大（×1.7），取**第一个**达标的（保留最多细节）。
 * 上界 12 轮，必然终止。
 */
function decimateToTarget(geo, target) {
  const pos = geo.pos, nrm = geo.nrm, idx = geo.idx;
  let mnX = 1e9, mnY = 1e9, mnZ = 1e9, mxX = -1e9, mxY = -1e9, mxZ = -1e9;
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i] < mnX) mnX = pos[i]; if (pos[i] > mxX) mxX = pos[i];
    if (pos[i + 1] < mnY) mnY = pos[i + 1]; if (pos[i + 1] > mxY) mxY = pos[i + 1];
    if (pos[i + 2] < mnZ) mnZ = pos[i + 2]; if (pos[i + 2] > mxZ) mxZ = pos[i + 2];
  }
  const maxDim = Math.max(mxX - mnX, mxY - mnY, mxZ - mnZ, 1);
  let cell = maxDim / 512;
  let out = null;
  for (let i = 0; i < 12; i++) {
    out = decimateByGrid(pos, nrm, idx, cell);
    if (out.pos.length / 3 <= target) break;
    cell *= 1.7;
  }
  return (out && out.pos.length) ? out : geo;
}

/** 在 sections / 补全库 / 别名表中解析零件几何，失败返回 null */
/**
 * 定点化 + 去重，但**保留给定索引**（不假设"三角面汤"）。
 * 抽稀后的顶点是网格均值，会产生 -119.03333333333333 这种长小数 →
 * 直接 JSON 序列化会让体积暴涨。这里把坐标/法线统一到 3 位小数并按 (pos|nrm) 去重。
 */
function weldIndexed(pos, nrm, idx) {
  const nv = pos.length / 3;
  const map = new Map();
  const op = [], on = [], remap = new Int32Array(nv).fill(-1);
  const ni = [];
  for (let t = 0; t < idx.length; t++) {
    const v = idx[t];
    let m = remap[v];
    if (m < 0) {
      const x = roundTo(pos[v * 3], 3), y = roundTo(pos[v * 3 + 1], 3), z = roundTo(pos[v * 3 + 2], 3);
      const nx = roundTo(nrm[v * 3], 3), ny = roundTo(nrm[v * 3 + 1], 3), nz = roundTo(nrm[v * 3 + 2], 3);
      const key = x + ',' + y + ',' + z + '|' + nx + ',' + ny + ',' + nz;
      m = map.get(key);
      if (m === undefined) {
        m = op.length / 3; map.set(key, m);
        op.push(x, y, z); on.push(nx, ny, nz);
      }
      remap[v] = m;
    }
    ni.push(m);
  }
  return { pos: op, nrm: on, idx: ni };
}

/**
 * 展平一个零件；超过 VERTEX_BUDGET 的（柔性软管等）做顶点聚类抽稀，压制 mpdata 体积。
 */

/**
 * 全几何位置焊接 + 平滑法线（软管修复 2026-12-25）。
 * 71949 软管原始 33.8 万面/84.6 万顶点（按位置焊接后 19.6 万顶点），
 * 旧顶点聚类抽稀压到 2.5-4.3 万面会压碎波纹管壁（用户截图红/绿软管破损），
 * 边折叠 QEM 同样会把 263 个独立波纹环压成线圈（实测）。
 * show3d 完整是因为其 mpdata 软管经离线处理保留波纹；浏览器直读 IO 时
 * 最可靠的是保留全几何：只按位置焊接去重、法线按面面积加权重算平滑，
 * 面数不变、管壁完整。渲染端 hose 用 p.nrm，这里给的就是平滑法线。
 */
function weldSmoothFull(pos, idx) {
  const map = new Map(), op = [], on = [];
  const remap = new Int32Array(pos.length / 3);
  for (let v = 0; v < pos.length / 3; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const key = x + ',' + y + ',' + z;
    let m = map.get(key);
    if (m === undefined) { m = op.length / 3; map.set(key, m); op.push(x, y, z); on.push(0, 0, 0); }
    remap[v] = m;
  }
  const oi = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = remap[idx[t]], b = remap[idx[t + 1]], c = remap[idx[t + 2]];
    if (a === b || b === c || a === c) continue;
    oi.push(a, b, c);
    const ax = op[a * 3], ay = op[a * 3 + 1], az = op[a * 3 + 2];
    const ux = op[b * 3] - ax, uy = op[b * 3 + 1] - ay, uz = op[b * 3 + 2] - az;
    const vx = op[c * 3] - ax, vy = op[c * 3 + 1] - ay, vz = op[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    on[a * 3] += nx; on[a * 3 + 1] += ny; on[a * 3 + 2] += nz;
    on[b * 3] += nx; on[b * 3 + 1] += ny; on[b * 3 + 2] += nz;
    on[c * 3] += nx; on[c * 3 + 1] += ny; on[c * 3 + 2] += nz;
  }
  for (let i = 0; i < on.length; i += 3) {
    const l = Math.hypot(on[i], on[i + 1], on[i + 2]) || 1;
    on[i] = Math.round(on[i] / l * 1000) / 1000;
    on[i + 1] = Math.round(on[i + 1] / l * 1000) / 1000;
    on[i + 2] = Math.round(on[i + 2] / l * 1000) / 1000;
  }
  return { pos: op, nrm: on, idx: oi };
}

function flattenWithBudget(sections, name) {
  let g = null;
  try { g = flattenGeometry(sections, name); } catch (e) { g = null; }
  if (g && g.pos.length / 3 > VERTEX_BUDGET) {
    try {
      if (g.idx.length / 3 <= 600000) {
        // 软管等超大件保留全几何（见 weldSmoothFull 说明），不抽稀不破管壁
        const w = weldSmoothFull(g.pos, g.idx);
        g = { pn: g.pn, pos: w.pos, nrm: w.nrm, idx: w.idx, edge: g.edge, texTris: g.texTris };
      } else {
        const d = decimateToTarget(g, 120000);
        const w = weldSmoothFull(d.pos, d.idx);
        g = { pn: g.pn, pos: w.pos, nrm: w.nrm, idx: w.idx, edge: g.edge, texTris: g.texTris };
      }
    } catch (e) { /* 处理异常则退回原始几何 */ }
  }
  return g;
}

function resolveGeometry(sections, pn, _depth) {
  const depth = _depth || 0;
  const tries = aliasVariants(pn);
  for (let i = 0; i < tries.length; i++) {
    let g = null;
    try { g = flattenWithBudget(sections, tries[i]); } catch (e) { g = null; }
    if (g) return g;
  }
  const sup = loadSupplement();
  const stems = aliasVariants(pn).filter(function (x) { return x.indexOf('/') < 0; });
  for (let i = 0; i < stems.length; i++) {
    const g2 = geoFromSupplement(pn, sup[stems[i]]);
    if (g2) return g2;
  }
  if (depth < 2) {
    const key = normalizePartName(pn);
    const target = loadAlias()[key];
    if (target && target !== key) return resolveGeometry(sections, target, depth + 1);
  }
  return null;
}

// G = diag(1,-1,-1)：LDraw(Y 向下) → 查看器约定（与历史 mp.json 一致：Y、Z 均取反）
const FLIP = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, -1, 0];

// 原始 LDraw 摆放（m9 = 行主序 3×3，平移在 m[3],m[7],m[11]）→ mpdata 实例矩阵（12 元素）
// 即 FLIP·M·FLIP（旋转）+ FLIP·(tx,ty,tz)（平移），FLIP = diag(1,-1,-1)。
// 注意 R[2][2] = (-1)·M22·(-1) = +M22（早期版本误写成 -M22，会让旋转矩阵失去正交性，
// 只要零件带绕 X/Y 的旋转就会明显倾斜/翻面 —— 3D 里表现为"破损"）。
function rawLdrToMp(m9, tx, ty, tz) {
  return [
    m9[0], -m9[1], -m9[2],  tx,
   -m9[3],  m9[4],  m9[5], -ty,
   -m9[6],  m9[7],  m9[8], -tz
  ];
}

function mulMat(A, B) {
  const r = new Array(12);
  for (let row = 0; row < 3; row++) {
    const a0 = A[row * 4], a1 = A[row * 4 + 1], a2 = A[row * 4 + 2], a3 = A[row * 4 + 3];
    for (let col = 0; col < 3; col++) {
      r[row * 4 + col] = a0 * B[col] + a1 * B[4 + col] + a2 * B[8 + col];
    }
    r[row * 4 + 3] = a0 * B[3] + a1 * B[7] + a2 * B[11] + a3;
  }
  return r;
}

function applyMat(M, x, y, z) {
  return [
    M[0] * x + M[1] * y + M[2] * z + M[3],
    M[4] * x + M[5] * y + M[6] * z + M[7],
    M[8] * x + M[9] * y + M[10] * z + M[11]
  ];
}

function roundTo(v, d) {
  const f = Math.pow(10, d);
  const r = Math.round(v * f) / f;
  return r === 0 ? 0 : r;
}

/**
 * 顶点焊接 + 坐标取整（与历史 mp.json 一致：按 (位置|法线) 去重、坐标 4 位小数）。
 * 显著缩小 mpdata 体积（约 1/3），且不影响外观。
 */
function weldVertices(pos, nrm, idx) {
  // 软轴修复: 必须沿用传入 idx。旧版忽略 idx 按汤顺序重建,orientByVolume 的
  // 翻正丢失,32202 面朝内被背面剔除成扁带。
  const map = new Map();
  const op = [], on = [], remap = new Array(pos.length / 3);
  for (let v = 0; v < pos.length / 3; v++) {
    // 3 位小数 ≈ 1/1000 LDU（亚毫米），外观无差，但显著压缩 mpdata 体积（约 -20%）。
    const x = roundTo(pos[v * 3], 3), y = roundTo(pos[v * 3 + 1], 3), z = roundTo(pos[v * 3 + 2], 3);
    const nx = roundTo(nrm[v * 3], 3), ny = roundTo(nrm[v * 3 + 1], 3), nz = roundTo(nrm[v * 3 + 2], 3);
    const key = x + ',' + y + ',' + z + '|' + nx + ',' + ny + ',' + nz;
    let ni = map.get(key);
    if (ni === undefined) { ni = op.length / 3; map.set(key, ni); op.push(x, y, z); on.push(nx, ny, nz); }
    remap[v] = ni;
  }
  const oi = idx ? idx.map(function (v) { return remap[v]; }) : remap;
  return { pos: op, nrm: on, idx: oi };
}

function toLines(text) {
  return text.split('\n').map(function (s) { return s.replace(/\r$/, ''); });
}

/**
 * 把 LDraw 文本切成 { 小节名小写: 行数组 }（model2.ldr 内联了所有子文件）。
 * 主模型（首个 0 FILE 之前的内容）放在 '__main__' 下。
 */
function parseLdrSections(text) {
  const sections = Object.create(null);
  const lines = String(text).replace(/^\uFEFF/, '').split('\n');
  let key = '__main__', firstKey = null;
  sections[key] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (line.length && line.charCodeAt(line.length - 1) === 13) line = line.slice(0, -1);
    if (line.charCodeAt(0) === 48 && line.startsWith('0 FILE ')) {
      const nm = line.slice(7).trim().replace(/^\uFEFF/, '');
      key = nm.toLowerCase();
      if (!firstKey) firstKey = key;
      if (!sections[key]) sections[key] = [];
    } else if (key !== null) {
      sections[key].push(line);
    }
  }
  // Studio 导出：主模型是第一个 0 FILE 小节，__main__（首节之前）通常为空。
  // 旧逻辑靠 BOM 让首节误落入 __main__ 才工作；无 BOM 的 IO（如 MG45）主模型会丢。
  // 这里明确：__main__ 无零件引用时，用第一个小节作主模型。
  const mainHasParts = sections['__main__'].some(function (l) { return l && l.charCodeAt(0) === 49; });
  if (!mainHasParts && firstKey && sections[firstKey]) sections['__main__'] = sections[firstKey];
  return sections;
}

/**
 * 把某个零件（LDraw 名，如 "3001.dat"）展平为零件局部三角网格。
 * 返回 { pos:[], nrm:[], idx:[] } 或 null。
 * 几何以 FLIP 为基底（LDraw Y 向下 → 查看器约定）。
 *
 * ⚠️ BFC（背面剔除）约定：
 *   网页查看器（mp3d.js）对普通零件用 side:FrontSide，靠背面剔除换性能。
 *   因此三角面的缠绕必须是「从外部看逆时针（CCW）」。LDraw 用两个元指令控制这点：
 *     - 0 BFC CERTIFY CW / CCW   —— 声明本文件几何是顺时针还是逆时针
 *     - 0 BFC INVERTNEXT         —— 紧随其后的那条 type-1 子件引用要反转缠绕
 *   早期版本把 0 行全部当注释跳过，`model2.ldr` 里 500+ 处 INVERTNEXT 全部失效，
 *   约 1/4 零件的缠绕被倒置 —— 在查看器里被背面剔除，表现为车身「破损/缺面/穿模」。
 *   这里必须完整实现，最后再用整体有符号体积兜底。
 */
function flattenGeometry(sections, partName, opts) {
  // 上限放到 200 万：软管这类 ~85 万顶点的零件原始三角面可达 60 万以上，
  // 旧上限 60 万会**静默截断**软管尾部（表现为软管缺一截）。抽稀在 flattenWithBudget 里做。
  const maxTris = (opts && opts.maxTris) || 2000000;
  const preferLow = !!(opts && opts.lowRes);
  const pos = [], nrm = [], idx = [], edge = [], texTris = [];
  let tris = 0;

  /** 发射三角面；inv=true 时反转缠绕（法线随缠绕一起反转） */
  function emit(A, B, C, inv) {
    if (inv) { const sw = B; B = C; C = sw; }
    const e1x = B[0] - A[0], e1y = B[1] - A[1], e1z = B[2] - A[2];
    const e2x = C[0] - A[0], e2y = C[1] - A[1], e2z = C[2] - A[2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const base = pos.length / 3;
    pos.push(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2]);
    nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    idx.push(base, base + 1, base + 2);
    tris++;
  }

  /** 该文件是否声明了 0 BFC CERTIFY CW（顺时针几何 → 需要反转） */
  function certifyCW(lines) {
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (!raw || raw.charCodeAt(0) !== 48) continue;
      if (/BFC\s+CERTIFY\s+CCW/i.test(raw)) return false;
      if (/BFC\s+CERTIFY\s+CW/i.test(raw)) return true;
    }
    return false;
  }

  function walk(name, M, depth, inheritedInv, preferLow) {
    if (depth > 40 || tris > maxTris) return;
    const lines = sectionLines(sections, name, preferLow);
    if (!lines) return;
    const fileInv = inheritedInv !== certifyCW(lines);
    let invertNext = false, inFallback = false;
    for (let i = 0; i < lines.length; i++) {
      let raw = lines[i];
      if (!raw) continue;
      let t = raw.charCodeAt(0);
      if (t === 48) {
        const mm = raw.match(/^0\s+!:\s+(.*)$/);
        if (mm) { raw = mm[1]; t = raw.charCodeAt(0); }
        else {
          if (/BFC\s+INVERTNEXT/i.test(raw)) invertNext = true;
          if (/!TEXMAP\s+FALLBACK/i.test(raw)) inFallback = true;
          else if (/!TEXMAP\s+(END|START|NEXT)/i.test(raw)) inFallback = false;
          continue;
        }
      }
      if (inFallback && t >= 49 && t <= 53) { invertNext = false; continue; }
      if (t === 49) {         // 1 = 子文件引用
        if (tris > maxTris) return;
        const tk = raw.split(/\s+/);
        if (tk.length < 15) { invertNext = false; continue; }
        const x = +tk[2], y = +tk[3], z = +tk[4];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) { invertNext = false; continue; }
        const C = [
          +tk[5], +tk[6], +tk[7], x,
          +tk[8], +tk[9], +tk[10], y,
          +tk[11], +tk[12], +tk[13], z
        ];
        // 3x3 行列式 < 0 ⇒ 镜像放置，几何手性翻转 ⇒ 缠绕必须反转（LDraw BFC 规范）
        const d0 = +tk[5], d1 = +tk[6], d2 = +tk[7];
        const d3 = +tk[8], d4 = +tk[9], d5 = +tk[10];
        const d6 = +tk[11], d7 = +tk[12], d8 = +tk[13];
        const det = d0 * (d4 * d8 - d5 * d7)
                  - d1 * (d3 * d8 - d5 * d6)
                  + d2 * (d3 * d7 - d4 * d6);
        walk(tk.slice(14).join(' '), mulMat(M, C), depth + 1,
             fileInv !== invertNext !== (det < 0), preferLow);
        invertNext = false;
      } else if (t === 50) {  // 2 = LDraw 轮廓线（Studio 显示原理：画零件自带边线）
        invertNext = false;
        const tk = raw.split(/\s+/);
        if (tk.length < 8) continue;
        const A = applyMat(M, +tk[2], +tk[3], +tk[4]);
        const B = applyMat(M, +tk[5], +tk[6], +tk[7]);
        if (!A.concat(B).every(Number.isFinite)) continue;
        edge.push(A[0], A[1], A[2], B[0], B[1], B[2]);
      } else if (t === 51) {  // 3 = 三角形
        invertNext = false;
        if (tris > maxTris) return;
        const tk = raw.split(/\s+/);
        if (tk.length < 11) continue;
        const A = applyMat(M, +tk[2], +tk[3], +tk[4]);
        const B = applyMat(M, +tk[5], +tk[6], +tk[7]);
        const C = applyMat(M, +tk[8], +tk[9], +tk[10]);
        if (!A.concat(B, C).every(Number.isFinite)) continue;
        if (tk.length >= 17) { const uv = tk.slice(11,17).map(Number);
          /* 记下来源文件：自定义底件（如 lc-0922--.dat）自身三角也带 UV
             （Studio 图集 UV，值可超出 0–1），不能与贴纸面三角混在一起，
             否则整件面都套贴纸图、与正确贴纸面共面抢深度，图案断层错位
             （用户 2026-12-25 反馈 V12 红圈两处）。bakePrint 按来源过滤。 */
          if (uv.every(Number.isFinite)) texTris.push({pos:[A[0],-A[1],-A[2],B[0],-B[1],-B[2],C[0],-C[1],-C[2]], uv:uv, src:String(name||'').toLowerCase()}); }
        emit(A, B, C, fileInv);
      } else if (t === 52) {  // 4 = 四边形 → 两个三角形
        invertNext = false;
        if (tris > maxTris) return;
        const tk = raw.split(/\s+/);
        if (tk.length < 14) continue;
        const A = applyMat(M, +tk[2], +tk[3], +tk[4]);
        const B = applyMat(M, +tk[5], +tk[6], +tk[7]);
        const C = applyMat(M, +tk[8], +tk[9], +tk[10]);
        const D = applyMat(M, +tk[11], +tk[12], +tk[13]);
        if (!A.concat(B, C, D).every(Number.isFinite)) continue;
        emit(A, B, C, fileInv);
        emit(A, C, D, fileInv);
      } else {
        invertNext = false;
      }
    }
  }

  if (!sectionLines(sections, partName)) return null;
  walk(partName, FLIP, 0, false, preferLow);
  // 软轴兜底(2027-01-02): 杆身网格缺失/为空/没罩住两端时,按
  // FlexibleBrickControlPoint 路径生成16边均匀圆管,两端延伸进端头。
  (function flexTubeFallback(){
    const lines=sectionLines(sections,partName)||[];
    const cps=[];
    for(const raw of lines){const m=String(raw).match(/^0\s+FlexibleBrickControlPoint\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/);
      if(m)cps.push([+m[1],-+m[2],+m[3]]);} // 转到几何坐标(FLIP后)
    if(cps.length<2)return;
    let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
    for(let i=0;i<pos.length;i+=3)for(let a=0;a<3;a++){mn[a]=Math.min(mn[a],pos[i+a]);mx[a]=Math.max(mx[a],pos[i+a]);}
    const covered=[cps[0],cps[cps.length-1]].every(function(q){
      return q.every(function(v,a){return v>=mn[a]-14&&v<=mx[a]+14;});});
    if(tris>1000&&covered)return;
    const pts=cps.slice();
    function ext(a,b,d){const v=[a[0]-b[0],a[1]-b[1],a[2]-b[2]];const l=Math.hypot(v[0],v[1],v[2])||1;
      return [a[0]+v[0]/l*d,a[1]+v[1]/l*d,a[2]+v[2]/l*d];}
    pts.unshift(ext(cps[0],cps[1],10));pts.push(ext(cps[cps.length-1],cps[cps.length-2],10));
    const R=1.7,SEG=16,rings=[];
    let up=[0,0,1];
    for(let i=0;i<pts.length;i++){
      const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)];
      let t=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];const tl=Math.hypot(t[0],t[1],t[2])||1;t=t.map(function(v){return v/tl;});
      let n1=[t[1]*up[2]-t[2]*up[1],t[2]*up[0]-t[0]*up[2],t[0]*up[1]-t[1]*up[0]];
      let nl=Math.hypot(n1[0],n1[1],n1[2]);
      if(nl<0.01){up=[0,1,0];n1=[t[1]*up[2]-t[2]*up[1],t[2]*up[0]-t[0]*up[2],t[0]*up[1]-t[1]*up[0]];nl=Math.hypot(n1[0],n1[1],n1[2])||1;}
      n1=n1.map(function(v){return v/nl;});
      const n2=[t[1]*n1[2]-t[2]*n1[1],t[2]*n1[0]-t[0]*n1[2],t[0]*n1[1]-t[1]*n1[0]];
      up=n2;
      const ring=[];
      for(let k=0;k<SEG;k++){const th=k/SEG*Math.PI*2,co=Math.cos(th),si=Math.sin(th);
        ring.push([pts[i][0]+R*(co*n1[0]+si*n2[0]),pts[i][1]+R*(co*n1[1]+si*n2[1]),pts[i][2]+R*(co*n1[2]+si*n2[2])]);}
      rings.push(ring);
    }
    for(let i=0;i<rings.length-1;i++)for(let k=0;k<SEG;k++){
      const k2=(k+1)%SEG;
      emit(rings[i][k],rings[i+1][k],rings[i+1][k2],false);
      emit(rings[i][k],rings[i+1][k2],rings[i][k2],false);
    }
  })();
  if (!tris) return null;
  orientByVolume(pos, nrm, idx);
  const w = weldVertices(pos, nrm, idx);
  return { pn: partName, pos: w.pos, nrm: w.nrm, idx: w.idx, edge: edge, texTris: texTris };
}

/**
 * 兜底朝向校正：以顶点均值为原点的有符号体积。
 * 体积明显为负 → 整件缠绕朝内 → 逐面反转（法线同步取反）。
 * |V| 相对包围盒尺度可忽略时（开放面片/纯平面）不做处理。
 */
function orientByVolume(pos, nrm, idx) {
  const nv = pos.length / 3;
  if (nv < 4 || idx.length < 12) return false;
  let cx = 0, cy = 0, cz = 0;
  let ax0 = 1e9, ay0 = 1e9, az0 = 1e9, bx0 = -1e9, by0 = -1e9, bz0 = -1e9;
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    cx += x; cy += y; cz += z;
    if (x < ax0) ax0 = x; if (x > bx0) bx0 = x;
    if (y < ay0) ay0 = y; if (y > by0) by0 = y;
    if (z < az0) az0 = z; if (z > bz0) bz0 = z;
  }
  cx /= nv; cy /= nv; cz /= nv;
  let V = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ax = pos[a] - cx, ay = pos[a + 1] - cy, az = pos[a + 2] - cz;
    const bx = pos[b] - cx, by = pos[b + 1] - cy, bz = pos[b + 2] - cz;
    const gx = pos[c] - cx, gy = pos[c + 1] - cy, gz = pos[c + 2] - cz;
    V += ax * (by * gz - bz * gy) - ay * (bx * gz - bz * gx) + az * (bx * gy - by * gx);
  }
  V /= 6;
  const boxVol = Math.max(1e-6, (bx0 - ax0) * (by0 - ay0) * (bz0 - az0));
  if (V >= 0 || Math.abs(V) < boxVol * 0.02) return false;
  for (let t = 0; t < idx.length; t += 3) {
    const sw = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = sw;
    for (let k = 0; k < 3; k++) {
      const o = (t + k) * 3;
      nrm[o] = -nrm[o]; nrm[o + 1] = -nrm[o + 1]; nrm[o + 2] = -nrm[o + 2];
    }
  }
  return true;
}

/** 顶点数超上限时按三角形切块（mp3d 用 Uint16Array 索引，单块顶点须 < 65536） */
function splitChunks(geo, maxVerts) {
  const pos = geo.pos, nrm = geo.nrm, idx = geo.idx;
  if (pos.length / 3 <= maxVerts) return [geo];
  const out = [];
  let cv = [], cn = [], ci = [], map = new Map();
  function flush() {
    if (!ci.length) return;
    out.push({ pn: geo.pn, pos: cv, nrm: cn, idx: ci, edge: out.length ? [] : (geo.edge || []), print: out.length ? null : (geo.print || null) });
    cv = []; cn = []; ci = []; map = new Map();
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    let add = 0;
    if (!map.has(a)) add++;
    if (!map.has(b) && b !== a) add++;
    if (!map.has(c) && c !== a && c !== b) add++;
    if (cv.length / 3 + add > maxVerts) flush();
    [a, b, c].forEach(function (v) {
      let ni = map.get(v);
      if (ni === undefined) {
        ni = cv.length / 3; map.set(v, ni);
        cv.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
        cn.push(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]);
      }
      ci.push(ni);
    });
  }
  flush();
  return out.length ? out : [geo];
}

/** 1×1 通用砖块（缺几何时的兜底；LDraw 约定：体 y∈[-24,0]，凸点 y∈[0,4]） */
function makeGenericBrick() {
  const x0 = -10, x1 = 10, z0 = -10, z1 = 10, yTop = 4, y0 = 0, yBot = -24;
  const V = [
    [x0, yTop, z0], [x1, yTop, z0], [x1, yTop, z1], [x0, yTop, z1],
    [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
    [x0, yBot, z0], [x1, yBot, z0], [x1, yBot, z1], [x0, yBot, z1]
  ];
  const F = [
    [0, 1, 2], [0, 2, 3],
    [0, 4, 5], [0, 5, 1],
    [1, 5, 6], [1, 6, 2],
    [2, 6, 7], [2, 7, 3],
    [3, 7, 4], [3, 4, 0],
    [4, 8, 9], [4, 9, 5],
    [5, 9, 10], [5, 10, 6],
    [6, 10, 11], [6, 11, 7],
    [7, 11, 8], [7, 8, 4],
    [8, 10, 9], [8, 11, 10]
  ];
  const pos = [], nrm = [], idx = [];
  F.forEach(function (f) {
    const A = V[f[0]], B = V[f[1]], C = V[f[2]];
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1];
    let ny = e1[2] * e2[0] - e1[0] * e2[2];
    let nz = e1[0] * e2[1] - e1[1] * e2[0];
    const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
    const base = pos.length / 3;
    pos.push(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2]);
    nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    idx.push(base, base + 1, base + 2);
  });
  const w = weldVertices(pos, nrm);
  return { pn: '__generic__', pos: w.pos, nrm: w.nrm, idx: w.idx };
}

/** 子模型分组（"submodel group N"）需要展开；普通零件(.dat)是叶子 */
function isSubmodel(name, sections) {
  const n = String(name || '').trim().toLowerCase();
  if (/submodel/i.test(n)) return true;
  if (/\.ldr$/i.test(n)) return true;
  if (/\.dat(\s|$)/i.test(n)) return false; // 普通零件（含 copy 后缀）是叶子
  // 改名分组（如 MG45-1、Group 1、中文组名）：无 .dat 扩展名且在文件里有定义小节，
  // 必须展开到零件级拿各自颜色；当叶子处理会整组套引用色（16→兜底黑）全黑。
  return !!(sections && sections[n]);
}

/** 从已解析的 sections 递归展开所有零件摆放（展开 submodel group，记录实际零件） */
function expandPlacements(sections) {
  const placements = [];
  function expand(name, M, depth, colorIn) {
    if (depth > 30) return;
    const lines = sections[name.toLowerCase()];
    if (!lines) return;
    for (const raw of lines) {
      if (!raw) continue;
      if (raw.charCodeAt(0) !== 49) continue; // 仅处理 type 1
      const tk = raw.split(/\s+/);
      if (tk.length < 15) continue;
      const rawColor = +tk[1];
      // LDraw 约定：16 = "主色"，继承引用它的父级颜色
      const color = ((rawColor === 16 || rawColor === -1) && colorIn != null) ? colorIn : rawColor;
      const x = +tk[2], y = +tk[3], z = +tk[4];
      const C = [+tk[5], +tk[6], +tk[7], x, +tk[8], +tk[9], +tk[10], y, +tk[11], +tk[12], +tk[13], z];
      const child = tk.slice(14).join(' ').trim();
      const childKey = child.toLowerCase();
      if (isSubmodel(childKey, sections)) {
        expand(childKey, mulMat(M, C), depth + 1, (rawColor===0||rawColor===16||rawColor===-1)?colorIn:color); // 子模型引用色0/16/-1不覆盖零件自身颜色
      } else {
        placements.push({ pn: child, color: color, m: mulMat(M, C) });
      }
    }
  }
  expand('__main__', [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], 0, null);
  return placements;
}

// LDraw 透明色范围（32–49 为对应基色的透明版）
const TRANS_CODES = (function () {
  const s = Object.create(null);
  for (let c = 32; c <= 49; c++) s[c] = true;
  [143, 147, 268, 287, 315, 316, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360].forEach(function (c) { s[c] = true; });
  return s;
})();

function colorEntry(code) {
  const c = COLORS[code];
  const isTrans = !!TRANS_CODES[code];
  if (c) return { name: c[0], hex: c[1], alpha: isTrans ? 150 : 255, isTrans: isTrans };
  return { name: '未知颜色 ' + code, hex: '#B0B0B0', alpha: isTrans ? 150 : 255, isTrans: isTrans };
}

/**
 * 从 .io 生成 mpdata（schema 3）。
 * @param {string} ioPath  .io 文件绝对路径
 * @param {object} [opts]  { name, source }
 */
function buildMpDataFromIo(entries, opts) {
  opts = opts || {};
  const names = Object.keys(entries);

  // 几何源：优先 model2.ldr（内联了全部零件几何，252 个 0 FILE 子节）
  const geoName = names.find(function (n) { return /(^|\/)model2\.ldr$/i.test(n); })
    || names.find(function (n) { return /(^|\/)model\.ldr$/i.test(n); })
    || names.find(function (n) { return /(^|\/)modelv2\.ldr$/i.test(n); });
  // 摆放/颜色树：优先 model.ldr / modelv2.ldr（使用标准 LDraw 颜色码），回退 model2.ldr（Studio 颜色码）
  const treeName = names.find(function (n) { return /(^|\/)model\.ldr$/i.test(n); })
    || names.find(function (n) { return /(^|\/)modelv2\.ldr$/i.test(n); })
    || geoName;
  if (!geoName) throw new Error('io 内无 model.ldr / model2.ldr / modelv2.ldr');

  const sectionsGeo = parseLdrSections(entries[geoName]);
  const sectionsTree = parseLdrSections(entries[treeName]);

  // 用 ZIP 内的自定义零件补齐（若展平文件未内联）
  names.forEach(function (n) {
    if (/^CustomParts\/.+\.dat$/i.test(n)) {
      const rel = n.slice('CustomParts/'.length).toLowerCase();
      const key = n.split('/').pop().toLowerCase();
      const lines = toLines(entries[n]);
      [rel, key].forEach(function(k){
        if (!sectionsGeo[k]) sectionsGeo[k] = lines;
        if (!sectionsTree[k]) sectionsTree[k] = lines;
      });
    }
  });

  // 合并：以几何源为底，叠加摆放树的主模型/子模型小节（保证颜色用标准 LDraw 码）
  const sections = Object.assign({}, sectionsGeo, sectionsTree);

  const placements = expandPlacements(sections);
  if (!placements.length) throw new Error('io 内未展开任何零件摆放');

  // 主色(16)兜底：仍未继承到父色的，用模型中出现最多的非 16 色替代（避免出现无名"主色"）
  (function resolveMainColor() {
    let has16 = false;
    const tally = Object.create(null);
    placements.forEach(function (p) {
      if (p.color === 16 || p.color === -1) has16 = true; else tally[p.color] = (tally[p.color] || 0) + 1;
    });
    if (!has16) return;
    let best = 71, bestN = -1; // 无可继承颜色时用浅灰，绝不兜底成黑
    Object.keys(tally).forEach(function (c) { if (tally[c] > bestN) { bestN = tally[c]; best = +c; } });
    placements.forEach(function (p) { if (p.color === 16 || p.color === -1) p.color = best; });
  })();

  // ---- 柔性件的"模板名 → 烘焙名"兜底索引（见 CONVERTER_VERSION 10 的说明）----
  // 摆放树用的是 model.ldr，但同一个柔性件在 model.ldr / model2.ldr 里可能是**两个不同编号**：
  //   model.ldr  写"编辑用模板件"（85543.dat = Rubber Belt Medium 3x3，本身无固定几何）
  //   model2.ldr 写"已按控制点烘焙出的实际件"（x71.dat = Rubber Belt Small 2x2，有真实几何）
  // 两者摆放矩阵逐位相同、展开顺序也一一对应，所以按"同矩阵 + 同序号"就能找回正确的几何名。
  const geoPlacements = (function () {
    try { return expandPlacements(sectionsGeo); } catch (e) { return []; }
  })();
  const geoAltByX = Object.create(null);   // 变换键 → 该位置的 model2 零件名（可能多个）
  geoPlacements.forEach(function (p) {
    const k = xformKey(p.m);
    (geoAltByX[k] || (geoAltByX[k] = [])).push(p.pn);
  });
  /** 为一个解析不出几何的摆放，找一个"同一位置"的 model2 零件名 */
  function altGeometryName(p, pi) {
    const k = xformKey(p.m);
    const cands = [];
    const same = geoPlacements[pi];
    if (same && xformKey(same.m) === k) cands.push(same.pn);
    (geoAltByX[k] || []).forEach(function (n) { if (cands.indexOf(n) < 0) cands.push(n); });
    const self = partKey(p.pn);
    for (let i = 0; i < cands.length; i++) {
      if (partKey(cands[i]) === self) continue;
      if (resolveGeometry(sections, cands[i])) return cands[i];
    }
    return null;
  }

  // 按零件名（归一化）去重几何，超顶点数切块
  const chunkIndex = Object.create(null);
  const partsLib = [];
  placements.forEach(function (p, pi) {
    const key = partKey(p.pn);
    if (key in chunkIndex) return;
    let geo = resolveGeometry(sections, p.pn);
    if (!geo) {
      const alt = altGeometryName(p, pi);
      if (alt) geo = resolveGeometry(sections, alt);
    }
    if (!geo) { chunkIndex[key] = null; return; }
    try { geo.print = bakePrint(sections, key, geo); } catch(e) { geo.print = null; }
    const chunks = splitChunks(geo, 320000);
    const list = [];
    chunks.forEach(function (c) {
      const e7 = [];
      const ea = c.edge || [];
      for (let ei = 0; ei + 5 < ea.length; ei += 6) {
        const dx = ea[ei+3]-ea[ei], dy = ea[ei+4]-ea[ei+1], dz = ea[ei+5]-ea[ei+2];
        if (dx*dx + dy*dy + dz*dz > 0.0001) e7.push(Math.round(ea[ei]*100)/100,Math.round(ea[ei+1]*100)/100,Math.round(ea[ei+2]*100)/100,Math.round(ea[ei+3]*100)/100,Math.round(ea[ei+4]*100)/100,Math.round(ea[ei+5]*100)/100);
      }
      const partOut = { pn: key, pos: c.pos, nrm: c.nrm, idx: c.idx, edge: e7 };
      if (brickIsHosePart(partOut)) partOut.flex = true; // 软轴/软管标记贯通渲染端
      if (c.print) partOut.print = c.print;
      partsLib.push(partOut);
      list.push(partsLib.length - 1);
    });
    chunkIndex[key] = list;
  });

  // 通用砖块兜底（给未解析出几何的零件）
  let genericIdx = -1;
  const missing = Object.keys(chunkIndex).filter(function (k) { return chunkIndex[k] === null; }).length;
  if (missing > 0) {
    partsLib.push(makeGenericBrick());
    genericIdx = partsLib.length - 1;
  }

  const instances = [];
  placements.forEach(function (p, pi) {
    const list = chunkIndex[partKey(p.pn)];
    const m9 = [p.m[0], p.m[1], p.m[2], p.m[4], p.m[5], p.m[6], p.m[8], p.m[9], p.m[10]];
    const m = rawLdrToMp(m9, p.m[3], p.m[7], p.m[11]);
    const targets = (list && list.length) ? list : (genericIdx >= 0 ? [genericIdx] : []);
    targets.forEach(function (gi) {
      // pn/color/mLdr/pi：原始摆放身份，贴纸工具导出 IO 时按此替换那一个零件
      instances.push({ p: gi, c: p.color, s: 0, m: m, pn: p.pn, color: p.color, mLdr: p.m, pi: pi });
    });
  });

  if (!instances.length) throw new Error('未生成任何实例');

  const colors = Object.create(null);
  placements.forEach(function (p) {
    if (!(p.color in colors)) colors[p.color] = colorEntry(p.color);
  });

  return {
    schema: 3,
    conv: CONVERTER_VERSION,
    name: opts.name || '',
    source: opts.source || 'io',
    partCount: placements.length,
    // 本转换器不做步骤还原（原 Python 流水线的步骤编号无法逐位复现），
    // 置 0 表示"无步骤信息"，由调用方回退到轻量 scene 的 stepCount，避免显示错误的步骤数
    stepCount: 0,
    uniqueParts: partsLib.length,
    missingParts: missing,
    colors: colors,
    parts: partsLib,
    instances: instances,
    steps: []
  };
}

/** 仅用 scene（通用砖块）的兜底 mpdata —— 保证永不 404（当连 .io 都无法解析时） */
function genericMpData(scene) {
  const placements = (scene && scene.parts) || [];
  const g = makeGenericBrick();
  const instances = placements.map(function (p) {
    const m9 = (p.m && p.m.length >= 9) ? p.m : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    return {
      p: 0,
      c: (p.color != null ? p.color : 16),
      s: (p.step != null ? p.step : 0),
      m: rawLdrToMp(m9, p.x || 0, p.y || 0, p.z || 0)
    };
  });
  return {
    schema: 3,
    name: (scene && scene.name) || '',
    source: (scene && scene.source) || '',
    partCount: (scene && scene.partCount) || placements.length,
    stepCount: (scene && scene.stepCount) || 1,
    uniqueParts: 1,
    colors: Object.create(null),
    parts: [g],
    instances: instances,
    steps: (scene && scene.steps) || []
  };
}


/* ===== 移印烘焙：print_baker.py 移植（PE_TEX_INFO 内嵌 PNG → 彩色三角面） ===== */
function decodePng(data){
 if(data[0]!==0x89||data[1]!==0x50)throw new Error('不是 PNG');
 var pos=8,width=0,height=0,depth=0,ctype=0,idat=[];
 function u32(o){return ((data[o]<<24)|(data[o+1]<<16)|(data[o+2]<<8)|data[o+3])>>>0}
 while(pos<data.length){
  var ln=u32(pos),typ=String.fromCharCode(data[pos+4],data[pos+5],data[pos+6],data[pos+7]);
  var chunk=data.subarray(pos+8,pos+8+ln);
  if(typ==='IHDR'){width=u32(pos+8);height=u32(pos+12);depth=chunk[8];ctype=chunk[9];}
  else if(typ==='IDAT')idat.push(chunk);
  else if(typ==='IEND')break;
  pos+=12+ln;
 }
 if(depth!==8)throw new Error('仅支持8位PNG');
 var bpp={0:1,2:3,4:2,6:4}[ctype];
 if(!bpp)throw new Error('不支持的PNG颜色类型'+ctype);
 var total=0;idat.forEach(function(c){total+=c.length});
 var joined=new Uint8Array(total),off=0;
 idat.forEach(function(c){joined.set(c,off);off+=c.length});
 var raw=pako.inflate(joined);
 var stride=width*bpp,out=new Uint8Array(height*stride),prev=new Uint8Array(stride),p=0;
 for(var y=0;y<height;y++){
  var f=raw[p++],line=raw.subarray(p,p+stride);p+=stride;
  var cur=out.subarray(y*stride,(y+1)*stride);
  for(var i=0;i<stride;i++){
   var a=i>=bpp?cur[i-bpp]:0,b=prev[i],c=i>=bpp?prev[i-bpp]:0,v=line[i];
   if(f===1)v=(v+a)&255;else if(f===2)v=(v+b)&255;
   else if(f===3)v=(v+((a+b)>>1))&255;
   else if(f===4){var pa=Math.abs(b-c),pb=Math.abs(a-c),pc=Math.abs(a+b-2*c);
    v=(v+(pa<=pb&&pa<=pc?a:pb<=pc?b:c))&255;}
   cur[i]=v;
  }
  prev=cur;
 }
 if(ctype===6)return{width:width,height:height,rgba:out};
 var rgba=new Uint8Array(width*height*4);
 for(var j=0;j<width*height;j++){
  if(ctype===0){rgba[j*4]=rgba[j*4+1]=rgba[j*4+2]=out[j];rgba[j*4+3]=255;}
  else if(ctype===4){rgba[j*4]=rgba[j*4+1]=rgba[j*4+2]=out[j*2];rgba[j*4+3]=out[j*2+1];}
  else{rgba[j*4]=out[j*3];rgba[j*4+1]=out[j*3+1];rgba[j*4+2]=out[j*3+2];rgba[j*4+3]=255;}
 }
 return{width:width,height:height,rgba:rgba};
}
function extractTexInfo(text){
 var m=text.match(/^\s*0\s+PE_TEX_INFO\s+(.+)$/im);
 if(!m)return null;
 var toks=m[1].trim().split(/\s+/),start=-1;
 for(var i=0;i<toks.length;i++)if(toks[i].indexOf('iVBOR')===0){start=i;break}
 if(start<0)return null;
 try{var bin=atob(toks.slice(start).join(''));
  var bytes=new Uint8Array(bin.length);
  for(var k=0;k<bin.length;k++)bytes[k]=bin.charCodeAt(k);
  return bytes;}catch(e){return null}
}
var _paletteRgb=null,_quantCache={};
function paletteRgb(){
 if(_paletteRgb)return _paletteRgb;
 _paletteRgb=Object.keys(COLORS).map(function(code){
  var h=COLORS[code][1];return[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];});
 return _paletteRgb;
}
function quantizeRgb(rgb){
 var key=rgb.join(','),hit=_quantCache[key];
 if(hit)return hit;
 var best=rgb,bd=1e18,pal=paletteRgb();
 for(var i=0;i<pal.length;i++){var p=pal[i];
  var d=(p[0]-rgb[0])*(p[0]-rgb[0])+(p[1]-rgb[1])*(p[1]-rgb[1])+(p[2]-rgb[2])*(p[2]-rgb[2]);
  if(d<bd){bd=d;best=p;}}
 _quantCache[key]=best;return best;
}
function printTexture(png){
 var w=png.width,h=png.height,rgba=png.rgba,stride=w*4;
 var buckets={},stepX=Math.max(1,Math.floor(w/48)),stepY=Math.max(1,Math.floor(h/48));
 for(var v=0;v<h;v+=stepY)for(var u=0;u<w;u+=stepX){
  var o=v*stride+u*4;if(rgba[o+3]<128)continue;
  var key=Math.floor(rgba[o]/24)*24+','+Math.floor(rgba[o+1]/24)*24+','+Math.floor(rgba[o+2]/24)*24;
  (buckets[key]||(buckets[key]=[])).push(o);
 }
 var bg=[200,200,200],top=null;
 Object.keys(buckets).forEach(function(k){if(!top||buckets[k].length>buckets[top].length)top=k;});
 if(top){var offs=buckets[top],r=0,g=0,b=0;
  offs.forEach(function(o){r+=rgba[o];g+=rgba[o+1];b+=rgba[o+2];});
  bg=[Math.floor(r/offs.length),Math.floor(g/offs.length),Math.floor(b/offs.length)];}
 return{width:w,height:h,bg:bg,sample:function(u,v){
  if(u<0||u>=1||v<0||v>=1)return null;
  var px=Math.min(w-1,Math.floor(u*w)),py=Math.min(h-1,Math.floor(v*h));
  var o=(py*w+px)*4;if(rgba[o+3]<128)return null;
  var rgb=[rgba[o],rgba[o+1],rgba[o+2]];
  var d=Math.sqrt((rgb[0]-bg[0])*(rgb[0]-bg[0])+(rgb[1]-bg[1])*(rgb[1]-bg[1])+(rgb[2]-bg[2])*(rgb[2]-bg[2]));
  return d<=42?null:rgb;
 }};
}
function cross2(o,a,b){return(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);}
function pointInTri(p,a,b,c){
 var d1=cross2(p,a,b),d2=cross2(p,b,c),d3=cross2(p,c,a);
 var neg=d1<0||d2<0||d3<0,pos=d1>0||d2>0||d3>0;
 return!(neg&&pos);
}
function bary2(p,a,b,c){
 var den=cross2(a,b,c);
 if(Math.abs(den)<1e-12)return[1,0,0];
 return[cross2(p,b,c)/den,cross2(p,c,a)/den,cross2(p,a,b)/den];
}
function triNormal(pos9){
 var ux=pos9[3]-pos9[0],uy=pos9[4]-pos9[1],uz=pos9[5]-pos9[2];
 var vx=pos9[6]-pos9[0],vy=pos9[7]-pos9[1],vz=pos9[8]-pos9[2];
 var nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
 var l=Math.hypot(nx,ny,nz);if(l<1e-9)return null;
 return[nx/l,ny/l,nz/l];
}
function flatSurfaces(geo){
 /* geo.pos 为 mp 坐标(x,-y,-z)，还原 LDraw 原始坐标 */
 var pos=geo.pos,idx=geo.idx,clusters={};
 for(var t=0;t<idx.length;t+=3){
  var tri=[];
  for(var k=0;k<3;k++){var vi=idx[t+k]*3;tri.push(pos[vi],-pos[vi+1],-pos[vi+2]);}
  var n=triNormal(tri);if(!n||Math.abs(n[1])<0.985)continue;
  var plane=Math.round(tri[1]*1000)/1000;
  (clusters[plane]||(clusters[plane]=[])).push(tri);
 }
 var best=null,bestArea=-1;
 Object.keys(clusters).forEach(function(pl){
  var area=0;
  clusters[pl].forEach(function(tri){
   var ux=tri[3]-tri[0],uy=tri[4]-tri[1],uz=tri[5]-tri[2];
   var vx=tri[6]-tri[0],vy=tri[7]-tri[1],vz=tri[8]-tri[2];
   area+=0.5*Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx);});
  if(area>bestArea){bestArea=area;best=pl;}
 });
 if(best===null)return[];
 return clusters[best].map(function(tri){
  return{pos:tri,p2:[[tri[0],tri[2]],[tri[3],tri[5]],[tri[6],tri[8]]]};
 });
}
function rasterizePrint(tex,surfaces,half){
 var tris=[],colors=[];
 var minU=1e18,maxU=-1e18,minV=1e18,maxV=-1e18;
 surfaces.forEach(function(s){s.p2.forEach(function(p){
  minU=Math.min(minU,p[0]);maxU=Math.max(maxU,p[0]);
  minV=Math.min(minV,p[1]);maxV=Math.max(maxV,p[1]);});});
 var extU=Math.max(maxU-minU,1e-6),extV=Math.max(maxV-minV,1e-6);
 var lo=[1e18,1e18,1e18],hi=[-1e18,-1e18,-1e18];
 surfaces.forEach(function(s){for(var k=0;k<9;k+=3)for(var a=0;a<3;a++){
  lo[a]=Math.min(lo[a],s.pos[k+a]);hi[a]=Math.max(hi[a],s.pos[k+a]);}});
 var extent3=Math.max(hi[0]-lo[0],hi[1]-lo[1],hi[2]-lo[2],1e-3);
 var n=Math.min(96,Math.max(8,Math.round(extent3/1.2)));
 if(half)n=Math.max(4,Math.floor(n/2));
 var nU=extU>=extV?n:Math.max(1,Math.round(n*extU/extV));
 var nV=extV>=extU?n:Math.max(1,Math.round(n*extV/extU));
 var cellU=extU/nU,cellV=extV/nV,invU=nU/extU,invV=nV/extV;
 function sampleAt(u,v){
  var rgb=tex.sample((u-minU)/extU,(v-minV)/extV);
  return rgb?quantizeRgb(rgb):null;
 }
 surfaces.forEach(function(s){
  var normal=triNormal(s.pos);if(!normal)return;
  var a=s.p2[0],b=s.p2[1],c=s.p2[2];
  var i0=Math.max(0,Math.floor((Math.min(a[0],b[0],c[0])-minU)*invU));
  var i1=Math.min(nU-1,Math.floor((Math.max(a[0],b[0],c[0])-minU)*invU));
  var j0=Math.max(0,Math.floor((Math.min(a[1],b[1],c[1])-minV)*invV));
  var j1=Math.min(nV-1,Math.floor((Math.max(a[1],b[1],c[1])-minV)*invV));
  function map2d(p){
   var w=bary2(p,a,b,c),pos3=s.pos;
   return[w[0]*pos3[0]+w[1]*pos3[3]+w[2]*pos3[6]+normal[0]*0.10,
          w[0]*pos3[1]+w[1]*pos3[4]+w[2]*pos3[7]+normal[1]*0.10,
          w[0]*pos3[2]+w[1]*pos3[5]+w[2]*pos3[8]+normal[2]*0.10];
  }
  for(var j=j0;j<=j1;j++){
   var vLo=minV+j*cellV,vHi=minV+(j+1)*cellV,vC=(vLo+vHi)/2;
   var runs=[],curStart=null,curColor=null;
   for(var i=i0;i<=i1;i++){
    var uC=minU+(i+0.5)*cellU,color=null;
    if(pointInTri([uC,vC],a,b,c))color=sampleAt(uC,vC);
    if(color&&curColor&&color.join()===curColor.join()&&curStart!==null)continue;
    if(curStart!==null&&curColor)runs.push([curStart,i-1,curColor]);
    curStart=color?i:null;curColor=color;
   }
   if(curStart!==null&&curColor)runs.push([curStart,i1,curColor]);
   runs.forEach(function(run){
    var uA=minU+run[0]*cellU,uB=minU+(run[1]+1)*cellU;
    var q=[[uA,vLo],[uB,vLo],[uB,vHi],[uA,vHi]].map(map2d);
    tris.push([q[0],q[1],q[2]],[q[0],q[2],q[3]]);
    colors.push(run[2],run[2]);
   });
  }
 });
 return{tris:tris,colors:colors};
}
function bakePrint(sections,partName,geo){
 var text=null,tries=aliasVariants(partName);
 for(var i=0;i<tries.length;i++){
  var lines=sections[tries[i]];
  if(lines){text=lines.join('\n');break;}
 }
 if(!text)return null;
 var pngBytes=extractTexInfo(text);
 if(!pngBytes)return null;
 /* 只认 *tex.dat 里的贴纸面三角；底件自身带 UV 的三角（lc-0922--.dat
    这类自定义件）混进来会整件套图、与贴纸面共面抢深度造成断层错位。
    没有 tex.dat 来源时（如官方移印三角写在零件本文件）退回全部。 */
 var texTris=(geo.texTris||[]).filter(function(tt){return /tex\.dat$/.test(tt.src||'');});
 if(!texTris.length)texTris=geo.texTris||[];
 /* 本工具导出的贴纸件（Author: ZaomengStickerTool）：贴图面三角带 UV，
    直接用内嵌原图做纹理，不走下面的栅格烘焙。栅格烘焙最高 96 格 +
    颜色量化到乐高色板，保存 IO 再打开贴纸就变颗粒/色带（用户 2026-12-25 反馈）。
    官方移印保持原烘焙路径，不回归。UV 与贴时预览一致（v=1 为图案顶边），
    坐标变换与贴时预览/零件几何一致：(x,-y,-z) + 交换 B/C。
    不能用烘焙输出的 (x,-y,z)：z 不取反会把贴纸翻到零件背面，
    从正面看文字镜像（用户 2026-12-25 反馈「贴纸都变成镜像了」）。 */
 if(texTris.length&&/ZaomengStickerTool/.test(text)){
  var tpos=[],tnrm=[],tuv=[],tidx=[];
  texTris.forEach(function(tt){
   var order=[0,2,1],verts=[];
   order.forEach(function(k){
    var p=[tt.pos[k*3],-tt.pos[k*3+1],-tt.pos[k*3+2]];
    verts.push(p);tpos.push(p[0],p[1],p[2]);tuv.push(tt.uv[k*2],tt.uv[k*2+1]);
   });
   var ux=verts[1][0]-verts[0][0],uy=verts[1][1]-verts[0][1],uz=verts[1][2]-verts[0][2];
   var vx=verts[2][0]-verts[0][0],vy=verts[2][1]-verts[0][1],vz=verts[2][2]-verts[0][2];
   var nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
   var L=Math.hypot(nx,ny,nz)||1;
   for(var q=0;q<3;q++){tnrm.push(nx/L,ny/L,nz/L);tidx.push(tidx.length);}
  });
  var b64s='';
  for(var bi=0;bi<pngBytes.length;bi+=8192)
   b64s+=String.fromCharCode.apply(null,pngBytes.subarray(bi,bi+8192));
  return{pos:tpos,nrm:tnrm,uv:tuv,idx:tidx,
   img:'data:image/png;base64,'+btoa(b64s)};
 }
 var tex=printTexture(decodePng(pngBytes));
 var surfaces;
 if(texTris.length){
  surfaces=texTris.map(function(tt){
   return{pos:tt.pos,p2:[[tt.uv[0],tt.uv[1]],[tt.uv[2],tt.uv[3]],[tt.uv[4],tt.uv[5]]]};
  });
 }else surfaces=flatSurfaces(geo);
 if(!surfaces.length)return null;
 var r=rasterizePrint(tex,surfaces,false);
 if(r.tris.length>4096){var r2=rasterizePrint(tex,surfaces,true);
  if(r2.tris.length&&r2.tris.length<=4096)r=r2;}
 if(!r.tris.length||r.tris.length>4096)return null;
 /* 与 bake_prints.py 一致：(x,-y,z) + 交换 B/C */
 var pos=[],nrm=[],col=[],idx=[],cache={};
 r.tris.forEach(function(tri,ti){
  var c=r.colors[ti];
  var verts=[[tri[0][0],-tri[0][1],tri[0][2]],[tri[2][0],-tri[2][1],tri[2][2]],[tri[1][0],-tri[1][1],tri[1][2]]];
  var ux=verts[1][0]-verts[0][0],uy=verts[1][1]-verts[0][1],uz=verts[1][2]-verts[0][2];
  var vx=verts[2][0]-verts[0][0],vy=verts[2][1]-verts[0][1],vz=verts[2][2]-verts[0][2];
  var nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
  var L=Math.hypot(nx,ny,nz)||1;nx/=L;ny/=L;nz/=L;
  verts.forEach(function(v){
   var key=Math.round(v[0]*1000)+','+Math.round(v[1]*1000)+','+Math.round(v[2]*1000)+','+c.join(',');
   var id=cache[key];
   if(id===undefined){
    id=pos.length/3;cache[key]=id;
    pos.push(Math.round(v[0]*1000)/1000,Math.round(v[1]*1000)/1000,Math.round(v[2]*1000)/1000);
    nrm.push(Math.round(nx*1000)/1000,Math.round(ny*1000)/1000,Math.round(nz*1000)/1000);
    col.push(Math.round(c[0]/255*1000)/1000,Math.round(c[1]/255*1000)/1000,Math.round(c[2]/255*1000)/1000);
   }
   idx.push(id);
  });
 });
 return idx.length?{pos:pos,nrm:nrm,col:col,idx:idx}:null;
}

