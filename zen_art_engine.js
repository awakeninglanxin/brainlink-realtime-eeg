/* ===== 脑波作画引擎 ZenArt v2 =====
 * 算法依据（外网前沿 + 官方 ZenGarden2）：
 *  1) NeuroPhyllotaxis (ICAROB 2020/2021, Lin/Rajapakse/Tokuyama): Vogel 叶序 φ=n·α, r=c√n；注意力→发散角，冥想→色彩
 *  2) 官方 ZenGarden2 (Macrotellect): 8 种子 / 昼·夜·链接场景 / GROW_FACTOR 生长 / 8 频段驱动
 *  3) Zazen Flow Field (LNICST 2026, Azevedo 等): θ/α 作为流场“颜料”与形态
 *  4) Neural Resonance (Zenodo 2026, Onay/Turgut): α 幅度→分形流演化与粒子尺寸 + 镜像对称
 *  5) Khong Khro (ACM C&C 2022, Mosher): RGB 空间固定网格 Reynolds boids，β/θ 比→对齐/分离
 *  6) Alhambra Mandalas (Borg 2012) / Visualise Your Mind (Rui 2015): 极坐标谐波 + 曼陀罗对称
 * 全部纯 Canvas2D 离线实现，不上传任何数据。
 */
const za = {
  mode:'phyllotaxis', scene:'night', seed:1, sym:'auto', speed:1.2, density:1.0,
  att:50, med:50, sig:0, bands:[1000,1000,1000,1000,1000,1000,1000,1000],
  attE:50, medE:50, bE:[1000,1000,1000,1000,1000,1000,1000,1000],
  alphaTheta:1, betaTheta:1, growth:0, t:0, n:0, strokes:0, frames:0,
  lastFrame:0, live:false, badSignal:false,
  particles:[], grid:[], gallery:[], wash:0, seedName:'',
};
const ZA_MODE_NAMES = {
  phyllotaxis:'Vogel 叶序 · NeuroPhyllotaxis',
  tree:'禅定花树 · L-System 生长',
  flow:'脑波流场 · Zazen / Neural Resonance',
  boids:'色彩群游 · Khong Khro Boids',
  mandala:'谐波曼陀罗 · Alhambra'
};
const ZA_SCENES = {
  day:   {bg0:'#12333a', bg1:'#0c2228', hue:168, sat:62, light:58, glow:'rgba(255,214,140,.18)', ink:'#ffe3ae'},
  night: {bg0:'#0e1f2c', bg1:'#09141d', hue:220, sat:68, light:62, glow:'rgba(110,190,255,.14)', ink:'#a9d8ff'},
  cosmos:{bg0:'#17142b', bg1:'#0a0a18', hue:278, sat:72, light:64, glow:'rgba(196,140,255,.16)', ink:'#e0c4ff'}
};
const ZA_SEEDS = ['莲华','昙花','银杏','青竹','曼陀罗','蒲公英','星兰','菩提'];
const ZA_GKEY = 'brainlink_zenart_gallery_v2';
let zaCanvas=null, zaCtx=null, zaHue=200;

function zaClamp(v,a,b){ return v<a?a:(v>b?b:v); }
function zaSmooth(a,b,k){ return a+(b-a)*k; }
function zaRand(seed){ let x=Math.sin(seed*127.1+za.seed*31.7+za.t*0.017)*43758.5453; return x-Math.floor(x); }
function zaBandNorm(i){
  const v=za.bE[i]||1000;
  return zaClamp((Math.log10(v+10)-2.0)/3.2,0,1);
}
function zaPalette(k){
  const sc=ZA_SCENES[za.scene];
  return (sc.hue + (za.medE-za.attE)*1.1 + k*19 + 360)%360;
}
function zaLoadGallery(){
  try{ const g=JSON.parse(localStorage.getItem(ZA_GKEY)||'[]'); if(Array.isArray(g)) za.gallery=g.slice(0,12); }catch(e){ za.gallery=[]; }
}
function zaSaveGallery(item){
  za.gallery.unshift(item); za.gallery=za.gallery.slice(0,12);
  try{ localStorage.setItem(ZA_GKEY,JSON.stringify(za.gallery)); }catch(e){}
  zaRenderGallery();
}
function zaRenderGallery(){
  const el=$('zaGallery'); if(!el) return;
  if(!za.gallery.length){ el.innerHTML='<span style="font-size:11px;color:var(--sub)">暂无本地画廊，点「保存画作」后在此回看</span>'; return; }
  el.innerHTML=za.gallery.slice(0,4).map((g,i)=>
    '<div style="flex:1;min-width:0;text-align:center"><img src="'+g.thumb+'" alt="画作'+i+'" data-za-g="'+i+'" style="width:100%;height:58px;object-fit:cover;border-radius:8px;border:1px solid var(--line);cursor:pointer">'+
    '<div style="font-size:10px;color:var(--sub);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:3px">'+g.mode+' · '+g.time+'</div></div>').join('');
  el.querySelectorAll('[data-za-g]').forEach(img=>{
    img.onclick=()=>{ const g=za.gallery[+img.dataset.zaG]; if(!g)return;
      const a=document.createElement('a'); a.href=g.full||g.thumb; a.download='brainlink_zen_'+g.time.replace(/[: ]/g,'-')+'.png'; a.click(); };
  });
}
function zaBackground(soft, fade){
  const w=zaCanvas.width,h=zaCanvas.height, sc=ZA_SCENES[za.scene];
  const g=zaCtx.createLinearGradient(0,0,0,h);
  g.addColorStop(0,sc.bg0); g.addColorStop(1,sc.bg1);
  zaCtx.globalAlpha=soft?(fade||0.055):1;
  zaCtx.fillStyle=g; zaCtx.fillRect(0,0,w,h);
  zaCtx.globalAlpha=1;
}
function zaInitParticles(){
  za.particles=[];
  const N=Math.round(150*za.density);
  for(let i=0;i<N;i++) za.particles.push({
    x:zaRand(i+1)*zaCanvas.width, y:zaRand(i+99)*zaCanvas.height,
    life:zaRand(i+7)*160+60, band:i%8, w:0.6+zaRand(i+3)*1.6
  });
}
function zaInitGrid(){
  za.grid=[];
  for(let j=0;j<16;j++) for(let i=0;i<24;i++){
    za.grid.push({h:(zaPalette(i+j)+zaRand(i*37+j)*36)%360, s:55+zaRand(i+j*13)*25, l:46+zaRand(i*7+j)*18});
  }
}
function zaClear(){
  za.n=0; za.strokes=0; za.growth=0; za.wash=0;
  zaBackground(false);
  // 场景底光
  const sc=ZA_SCENES[za.scene], w=zaCanvas.width, h=zaCanvas.height;
  const rg=zaCtx.createRadialGradient(w/2,h*0.42,10,w/2,h*0.42,Math.min(w,h)*0.62);
  rg.addColorStop(0,sc.glow); rg.addColorStop(1,'rgba(0,0,0,0)');
  zaCtx.fillStyle=rg; zaCtx.fillRect(0,0,w,h);
  zaInitParticles(); zaInitGrid();
  zaSetStatus();
}
function zaSetStatus(){
  const tag=$('zaLiveTag'), nm=$('zaAlgorithm'), st=$('zaStats');
  if(tag){ tag.textContent=(za.live?'● 实时脑波':'○ 演示预览')+' · '+ZA_SEEDS[za.seed-1];
    tag.style.color=za.live?'var(--accent)':'var(--warn)'; }
  if(nm) nm.textContent=ZA_MODE_NAMES[za.mode];
  if(st) st.textContent='专注 '+Math.round(za.attE)+' · 放松 '+Math.round(za.medE)+
    ' · α/θ '+za.alphaTheta.toFixed(2)+' · β/θ '+za.betaTheta.toFixed(2)+
    ' · 生长 '+za.n+' / 笔触 '+za.strokes;
}
function zaOnData(){
  if(state.attention!=null) za.att=state.attention;
  if(state.meditation!=null) za.med=state.meditation;
  if(state.signal!=null) za.sig=state.signal;
  if(state.bands) za.bands=state.bands.slice(0,8);
  za.live=(!demoTimer)&&(state.attention!=null||state.bands!=null);
  za.badSignal=za.sig>=100;
}
function zaSynthetic(){
  // 未连接/演示态：多频段呼吸式合成波，保证画布始终有生命感，并显式标“演示预览”
  const t=za.t;
  za.att=zaClamp(52+22*Math.sin(t*0.19)+8*Math.sin(t*0.61),8,96);
  za.med=zaClamp(56+20*Math.sin(t*0.13+1.4)+7*Math.cos(t*0.43),8,96);
  za.bands=za.bands.map((_,i)=>Math.round(1400+5200*(0.5+0.5*Math.sin(t*(0.35+i*0.08)+i*1.1))));
  za.live=false; za.badSignal=false; za.sig=0;
}
function zaUpdateMetrics(){
  const k=za.live?0.14:0.08;
  za.attE=zaSmooth(za.attE,za.att,k);
  za.medE=zaSmooth(za.medE,za.med,k);
  for(let i=0;i<8;i++) za.bE[i]=zaSmooth(za.bE[i],za.bands[i]||1000,0.12);
  const th=Math.max(100,za.bE[1]), al=Math.max(100,(za.bE[2]+za.bE[3])/2),
        be=Math.max(100,(za.bE[4]+za.bE[5])/2);
  za.alphaTheta=zaSmooth(za.alphaTheta,al/th,0.06);
  za.betaTheta=zaSmooth(za.betaTheta,be/th,0.06);
  zaHue=zaPalette(0);
  const sc=ZA_SCENES[za.scene];
  document.documentElement.style.setProperty('--zaHue',String(sc.hue));
}

/* 模式 1：Vogel 叶序（NeuroPhyllotaxis），注意力→发散角、冥想→生长与配色 */
function zaPhyllotaxis(){
  const c=zaCtx,w=zaCanvas.width,h=zaCanvas.height,cx=w/2,cy=h/2;
  const att=za.attE, med=za.medE;
  // 7 档注意力区间映射到发散角 137.3°..137.9°，跨档时螺旋家族发生可见相变
  const tier=Math.floor(zaClamp(att,0,100)/100*6.999);
  const alphaDeg=137.30+tier*0.10+(att/100-0.5)*0.06;
  const alpha=alphaDeg*Math.PI/180;
  const symOrder=za.sym==='auto'?Math.max(3,Math.min(6,Math.round(3+za.alphaTheta*1.4))):Math.min(6,+za.sym);
  const add=Math.max(1,Math.round((0.35+med/70)*za.speed*1.1));
  zaBackground(true, 0.008); // 缓慢淡出旧花瓣，形成活的长卷，避免过曝成白斑
  c.save();
  for(let s=0;s<add;s++){
    const n=za.n++, r=(Math.min(w,h)*0.024)*Math.sqrt(n+1);
    if(r>Math.min(w,h)*0.45){ za.n=Math.min(za.n,220); continue; }
    const phi=n*alpha+za.seed*0.19;
    const band=zaBandNorm(n%8);
    const sz=(2.6+band*5.4+med*0.025)*(0.8+za.seed*0.03);
    const hue=(zaPalette((n%8)*4)+360)%360;
    const petals=4+(za.seed%4)+Math.round(band*2);
    for(let k=0;k<symOrder;k++){
      const ang=phi+k*Math.PI*2/symOrder;
      const x=cx+Math.cos(ang)*r, y=cy+Math.sin(ang)*r;
      c.save(); c.translate(x,y); c.rotate(ang+Math.PI/2);
      const g=c.createRadialGradient(0,0,0,0,0,sz*1.5);
      g.addColorStop(0,'hsla('+hue+',92%,76%,.68)');
      g.addColorStop(0.55,'hsla('+hue+',78%,'+(48+band*12)+'%,.30)');
      g.addColorStop(1,'hsla('+hue+',70%,42%,0)');
      c.fillStyle=g; c.beginPath(); c.arc(0,0,sz*1.5,0,Math.PI*2); c.fill();
      c.beginPath();
      for(let p=0;p<petals;p++){
        const pa=p*Math.PI*2/petals, px=Math.cos(pa)*sz, py=Math.sin(pa)*sz;
        if(p===0) c.moveTo(px,py); else c.lineTo(px,py);
      }
      c.closePath();
      c.strokeStyle='hsla('+((hue+22)%360)+',88%,72%,.26)'; c.lineWidth=0.65; c.stroke();
      c.restore();
    }
    za.strokes+=symOrder;
  }
  c.restore();
  za.growth+=0.006*(0.5+med/60)*za.speed;
  zaSetStatus();
}

/* 模式 2：官方 ZenGarden2 风格 L-System 花树，GROW_FACTOR + 8 频段花朵 */
function zaTree(){
  const c=zaCtx,w=zaCanvas.width,h=zaCanvas.height,sc=ZA_SCENES[za.scene];
  zaBackground(true);
  const ground=h*0.86;
  c.save();
  c.strokeStyle='rgba(130,210,195,.16)'; c.lineWidth=1;
  c.beginPath(); c.moveTo(0,ground); c.lineTo(w,ground); c.stroke();
  const baseLen=(h*0.14)*(0.72+za.growth*0.32)*(0.8+za.seed*0.04);
  const branchAng=(16+za.seed*3.1+(za.attE-50)*0.28)*Math.PI/180;
  const sway=Math.sin(za.t*0.7)*(0.02+za.betaTheta*0.018);
  const depth=5+(za.seed%2);
  function branch(x,y,len,ang,d,idx){
    if(d<=0||len<3) return;
    const x2=x+Math.cos(ang)*len, y2=y+Math.sin(ang)*len;
    const b=zaBandNorm((idx+d)%8);
    c.strokeStyle='hsla('+(sc.hue+20+d*8)+',42%,'+(38+d*4)+'%,.78)';
    c.lineWidth=Math.max(0.7,d*1.15); c.lineCap='round';
    c.beginPath(); c.moveTo(x,y); c.quadraticCurveTo((x+x2)/2+sway*len,(y+y2)/2,x2,y2); c.stroke();
    if(d<=2){
      const hue=zaPalette(idx%8), rr=(2.0+b*3.8)*(1+za.medE*0.005);
      const g=c.createRadialGradient(x2,y2,0,x2,y2,rr*1.7);
      g.addColorStop(0,'hsla('+hue+',92%,76%,.55)');
      g.addColorStop(0.5,'hsla('+hue+',78%,56%,.22)');
      g.addColorStop(1,'hsla('+hue+',76%,48%,0)');
      c.fillStyle=g; c.beginPath(); c.arc(x2,y2,rr*1.7,0,Math.PI*2); c.fill();
      const np=5+(za.seed%3);
      c.fillStyle='hsla('+hue+',88%,78%,.48)';
      c.beginPath();
      for(let p=0;p<np;p++){ const pa=p*Math.PI*2/np+za.t*0.15;
        c.moveTo(x2,y2); c.arc(x2+Math.cos(pa)*rr*0.68,y2+Math.sin(pa)*rr*0.68,rr*0.44,0,Math.PI*2); }
      c.fill();
      za.strokes++;
    }
    const spread=branchAng*(0.85+b*0.45);
    branch(x2,y2,len*(0.72+b*0.08),ang-spread+sway*0.4,d-1,idx+1);
    branch(x2,y2,len*(0.72+b*0.08),ang+spread+sway*0.4,d-1,idx+2);
    if(d>=4 && za.seed>=5) branch(x2,y2,len*0.62,ang+sway*0.2,d-2,idx+3);
  }
  const trees=za.sym==='auto'?3:(+za.sym>=8?5:3);
  for(let t=0;t<trees;t++){
    const x=w*(t+1)/(trees+1), y=ground+4;
    branch(x,y,baseLen*(0.82+0.3*zaRand(t+2)),-Math.PI/2+(t-(trees-1)/2)*0.04,depth,t*7);
  }
  c.restore();
  za.growth=zaClamp(za.growth+0.0012*(0.4+za.medE/60)*za.speed,0,1.6);
  za.n=Math.round(za.growth*100);
  zaSetStatus();
}

/* 模式 3：Zazen 流场 + Neural Resonance 粒子（θ/α 定流场，α 定粒子尺寸） */
function zaFlow(){
  const c=zaCtx,w=zaCanvas.width,h=zaCanvas.height;
  zaBackground(true);
  const th=zaClamp(za.alphaTheta,0.3,3.0), al=zaBandNorm(2)+zaBandNorm(3);
  const curl=(0.7+th*0.9)*(za.seed*0.12+0.6);
  const step=(2.4+al*4.2)*za.speed;
  c.save(); c.globalCompositeOperation='lighter';
  function field(x,y){
    const u=x*0.0085,v=y*0.0085,t=za.t*0.22;
    return Math.sin(u*curl+t)*Math.cos(v*1.2-t*0.7)*2.1
         + Math.sin(v*curl*1.6-t*0.5+u*0.7)*1.4
         + Math.cos((u+v)*0.6+t*0.3)*0.8;
  }
  for(let i=0;i<za.particles.length;i++){
    const p=za.particles[i];
    const ang=field(p.x,p.y)*Math.PI;
    const nx=p.x+Math.cos(ang)*step, ny=p.y+Math.sin(ang)*step;
    const hue=zaPalette(p.band), b=zaBandNorm(p.band);
    c.strokeStyle='hsla('+hue+',88%,'+(58+b*20)+'%,'+(0.10+b*0.20)+')';
    c.lineWidth=p.w*(0.7+al*1.4);
    c.beginPath(); c.moveTo(p.x,p.y); c.lineTo(nx,ny); c.stroke();
    p.x=nx; p.y=ny; p.life-=1;
    if(p.life<=0||p.x<0||p.x>w||p.y<0||p.y>h){
      p.x=zaRand(i+za.frames)*w; p.y=zaRand(i*3+za.frames)*h; p.life=90+zaRand(i+9)*140;
    }
    za.strokes++;
  }
  c.restore();
}

/* 模式 4：Khong Khro (ACM C&C 2022) — RGB/HSL 色彩空间固定网格 boids
 * β/θ 高 → 对齐(alignment)强、分离(separation)弱 → 色场趋于统一单色（专注）
 * β/θ 低 → 对齐弱、分离强 → 色场分裂为斑驳多色（分心）
 */
function zaBoids(){
  const c=zaCtx,w=zaCanvas.width,h=zaCanvas.height;
  const cols=24, rows=16, cw=w/cols, ch=h/rows;
  const bt=zaClamp((za.betaTheta-0.4)/2.2,0,1);
  const align=0.04+bt*0.34, sep=0.30*(1-bt)+0.02;
  const targetHue=zaPalette(0);
  for(let j=0;j<rows;j++) for(let i=0;i<cols;i++){
    const idx=j*cols+i, b=za.grid[idx];
    // 邻域平均色（对齐）+ 与邻域的色差放大（分离）
    let hs=0,ss=0,ls=0,cnt=0;
    for(let dj=-1;dj<=1;dj++) for(let di=-1;di<=1;di++){
      const ni=i+di,nj=j+dj; if(ni<0||ni>=cols||nj<0||nj>=rows)continue;
      const nb=za.grid[nj*cols+ni]; hs+=nb.h; ss+=nb.s; ls+=nb.l; cnt++;
    }
    hs/=cnt; ss/=cnt; ls/=cnt;
    const band=zaBandNorm(idx%8);
    const dh=((b.h-hs+540)%360)-180;
    b.h=(b.h + dh*align + (dh>=0?1:-1)*sep*(1+band*3) + (targetHue-b.h)*bt*0.025 + 360)%360;
    b.s=zaClamp(b.s+(ss-b.s)*align + (1-bt)*band*0.8 - 8,18,72);
    b.l=zaClamp(b.l+(ls-b.l)*align + (band-0.5)*1.8,22,68);
    c.fillStyle='hsl('+b.h.toFixed(0)+','+b.s.toFixed(0)+'%,'+b.l.toFixed(0)+'%)';
    c.fillRect(i*cw+1,j*ch+1,cw-2,ch-2);
  }
  za.strokes+=cols*rows; za.n=cols*rows;
  zaSetStatus();
}

/* 模式 5：极坐标谐波曼陀罗（Alhambra Mandalas / Visualise Your Mind） */
function zaMandala(){
  const c=zaCtx,w=zaCanvas.width,h=zaCanvas.height,cx=w/2,cy=h/2;
  zaBackground(true);
  const R=Math.min(w,h)*0.42;
  const symOrder=za.sym==='auto'?Math.max(6,Math.min(16,Math.round(6+za.attE*0.09))):+za.sym;
  const med=za.medE/100;
  c.save(); c.translate(cx,cy);
  for(let layer=0;layer<3;layer++){
    const rr=R*(0.42+layer*0.25)*(0.75+med*0.35);
    c.beginPath();
    for(let k=0;k<=480;k++){
      const th=k*Math.PI/240;
      let rad=rr;
      for(let b=0;b<8;b++){
        const w8=zaBandNorm(b);
        rad+=w8*rr*0.055*Math.cos((b+1)*symOrder*th + za.t*(0.3+b*0.06)+b);
      }
      const x=Math.cos(th)*rad, y=Math.sin(th)*rad;
      if(k===0)c.moveTo(x,y); else c.lineTo(x,y);
    }
    c.closePath();
    const hue=zaPalette(layer*5);
    c.strokeStyle='hsla('+hue+',82%,'+(52+layer*5)+'%,'+(0.30+med*0.18)+')';
    c.lineWidth=1.0+zaBandNorm(layer*2)*1.4;
    c.stroke(); za.strokes++;
  }
  // 中心花蕊 + 8 频段放射花瓣
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4+za.t*0.08, b=zaBandNorm(i), len=R*(0.18+b*0.38);
    c.save(); c.rotate(a);
    const g=c.createLinearGradient(0,0,len,0);
    const hue=zaPalette(i);
    g.addColorStop(0,'hsla('+hue+',84%,70%,.34)'); g.addColorStop(1,'hsla('+hue+',80%,52%,0)');
    c.fillStyle=g; c.beginPath(); c.moveTo(0,0);
    c.quadraticCurveTo(len*0.5,-len*0.16,len,0);
    c.quadraticCurveTo(len*0.5,len*0.16,0,0); c.fill();
    c.restore(); za.strokes++;
  }
  c.restore(); za.n+=3;
  zaSetStatus();
}

function zaStep(now){
  const dt=now-za.lastFrame;
  if(dt<33) return; // 约 30fps，兼顾 Android WebView 性能
  za.lastFrame=now; za.frames++; za.t+=dt/1000;
  zaOnData();
  if(!za.live && !demoTimer && state.attention==null && !state.bands) zaSynthetic();
  if(za.live && !demoTimer && state.attention==null && state.bands==null) zaSynthetic();
  zaUpdateMetrics();
  if(za.badSignal){
    const st=$('zaStats'); if(st) st.textContent='电极接触差（POOR_SIGNAL≥100），已暂停生长，请调整贴合';
    return;
  }
  if(za.mode==='phyllotaxis') zaPhyllotaxis();
  else if(za.mode==='tree') zaTree();
  else if(za.mode==='flow') zaFlow();
  else if(za.mode==='boids') zaBoids();
  else zaMandala();
  if(za.frames%10===0) zaRenderBands();
}
function zaRenderBands(targetId){
  const el=$(targetId||'zaBands'); if(!el) return;
  el.innerHTML=BANDS.map((n,i)=>{
    const v=zaBandNorm(i), hue=(zaPalette(i*5)+360)%360;
    return '<div style="display:flex;align-items:center;gap:5px;font-size:10px;color:var(--sub)">'+
      '<span style="width:58px;flex:none">'+n.split(' ')[0]+'</span>'+
      '<span style="flex:1;height:6px;border-radius:4px;background:#0d1c21;overflow:hidden;display:block">'+
      '<i style="display:block;height:100%;width:'+Math.round(v*100)+'%;background:hsl('+hue+',80%,62%)"></i></span>'+
      '<span style="width:34px;text-align:right;font-variant-numeric:tabular-nums">'+Math.round(za.bands[i]||0)+'</span></div>';
  }).join('');
}
function zaSave(){
  const w=zaCanvas.width,h=zaCanvas.height, out=document.createElement('canvas');
  out.width=w*2; out.height=h*2+88;
  const c=out.getContext('2d');
  c.fillStyle='#081216'; c.fillRect(0,0,out.width,out.height);
  c.drawImage(zaCanvas,0,0,out.width,h*2);
  c.fillStyle='#0d1d23'; c.fillRect(0,h*2,out.width,88);
  c.fillStyle='#e8f4f1'; c.font='600 22px sans-serif';
  c.fillText('脑环 · 脑波作画 | '+ZA_MODE_NAMES[za.mode],24,h*2+32);
  c.fillStyle='#8fb0ae'; c.font='16px sans-serif';
  const dt=new Date().toLocaleString('zh-CN',{hour12:false});
  c.fillText(dt+'  ·  种子 '+ZA_SEEDS[za.seed-1]+'  ·  专注 '+Math.round(za.attE)+' 放松 '+Math.round(za.medE)+
    '  ·  α/θ '+za.alphaTheta.toFixed(2)+' β/θ '+za.betaTheta.toFixed(2)+
    '  ·  '+(za.live?'实时脑波':'演示预览')+'  ·  本地离线生成',24,h*2+64);
  try{
    const full=out.toDataURL('image/png');
    const th=document.createElement('canvas'); th.width=240; th.height=168;
    th.getContext('2d').drawImage(out,0,0,240,168);
    zaSaveGallery({time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
      mode:za.mode, seed:ZA_SEEDS[za.seed-1], thumb:th.toDataURL('image/jpeg',0.72), full:full});
    const a=document.createElement('a'); a.href=full;
    a.download='brainlink_zenart_'+za.mode+'_'+Date.now()+'.png'; a.click();
    log('画作已保存（2x 高清 PNG，含脑波元数据）');
  }catch(e){ log('保存画作失败：'+e); }
}
function zaInit(){
  zaCanvas=$('art'); if(!zaCanvas) return;
  zaCtx=zaCanvas.getContext('2d');
  zaLoadGallery(); zaRenderGallery();
  const modeBtns=document.querySelectorAll('[data-za-mode]');
  modeBtns.forEach(b=>b.onclick=()=>{
    za.mode=b.dataset.zaMode;
    modeBtns.forEach(x=>x.classList.toggle('on',x===b));
    zaClear(); zaSetStatus(); log('脑波作画切换：'+ZA_MODE_NAMES[za.mode]);
  });
  const sceneBtns=document.querySelectorAll('[data-za-scene]');
  sceneBtns.forEach(b=>b.onclick=()=>{
    za.scene=b.dataset.zaScene;
    sceneBtns.forEach(x=>x.classList.toggle('on',x===b));
    zaClear();
  });
  $('zaSeed').onchange=e=>{ za.seed=+e.target.value; zaClear(); };
  $('zaSym').onchange=e=>{ za.sym=e.target.value; zaClear(); };
  $('zaSpeed').oninput=e=>{ za.speed=+e.target.value; $('zaSpeedV').textContent=za.speed.toFixed(1)+'×'; };
  $('zaDensity').oninput=e=>{ za.density=+e.target.value; $('zaDensityV').textContent=za.density.toFixed(1)+'×'; zaInitParticles(); };
  $('btnClearArt').onclick=()=>{ zaClear(); log('已开新画卷'); };
  $('btnSaveArt').onclick=zaSave;
  $('zaModeInfo').textContent='Vogel 叶序（注意力→发散角 / 冥想→生长配色）';
  zaClear();
  const loop=now=>{ try{ zaStep(now); }catch(e){} requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
