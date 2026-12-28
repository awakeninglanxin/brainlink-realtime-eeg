/* ===== 脑能网 MindMesh 功能移植（增量模块，数据来自现有 ThinkGear state） ===== */
const MM_KEY='brainlink_mindmesh_v1', MM_MED_NAMES=['呼吸','声音','身体','时空'];
let mmTab='test', mmRankType='att', mmGame='wrestle', mmWMetric='att', mmMedType=0, mmRepType='person';
let mmWin=5000, mmRecs=[], mmSlots=[], mmRankExtra=[], mmRec=null;
let mmTrend=[], mmLastSample=0, mmSelectedRec=null;
const mmW={run:false,a:0,b:0,round:0,scoreA:0,scoreB:0,base:50,lastAt:0};
const mmMotor={run:false,start:0,prog:0};
const mmTotem={start:0,cont:0,pts:0,maxCont:0};
try{
  const raw=localStorage.getItem(MM_KEY);
  if(raw){ const o=JSON.parse(raw); mmRecs=o.recs||[]; mmSlots=o.slots||[]; mmRankExtra=o.extra||[]; }
}catch(e){}
function mmSave(){ try{ localStorage.setItem(MM_KEY,JSON.stringify({recs:mmRecs,slots:mmSlots,extra:mmRankExtra})); }catch(e){} }
function mmFmt(ms){ const s=Math.max(0,Math.floor(ms/1000));
  return String(Math.floor(s/3600)).padStart(2,'0')+':'+String(Math.floor(s%3600/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0'); }
function mmAvg(arr){ return arr.length?arr.reduce((a,b)=>a+b,0)/arr.length:null; }
function mmVar(arr){ if(arr.length<2)return 0; const m=mmAvg(arr); return arr.reduce((a,b)=>a+(b-m)*(b-m),0)/arr.length; }
function mmAnchor(){ return $('mmCard'); }

function mmStartRec(){
  const now=Date.now();
  mmRec={start:now,pauseAt:0,pausedMs:0,name:($('mmStuName').value||'当前学员').trim(),
    attS:0,attN:0,medS:0,medN:0,bandS:[0,0,0,0,0,0,0,0],bandN:0,
    valid:0,total:0,peakAtt:0,peakMed:0,samples:[]};
  mmTrend=[]; mmLastSample=0;
  $('mmStart').disabled=true; $('mmPause').disabled=false; $('mmEnd').disabled=false;
  $('mmPause').textContent='暂停';
  log('[MindMesh] 开始检测 · 学员 '+mmRec.name);
  mmRender();
}
function mmPauseRec(){
  if(!mmRec)return;
  if(mmRec.pauseAt){ mmRec.pausedMs+=Date.now()-mmRec.pauseAt; mmRec.pauseAt=0; $('mmPause').textContent='暂停'; log('[MindMesh] 继续检测'); }
  else{ mmRec.pauseAt=Date.now(); $('mmPause').textContent='继续'; log('[MindMesh] 已暂停'); }
}
function mmEndRec(){
  if(!mmRec)return;
  const r=mmRec, end=Date.now();
  const dur=end-r.start-r.pausedMs-(r.pauseAt?end-r.pauseAt:0);
  const attAvg=r.attN?r.attS/r.attN:null, medAvg=r.medN?r.medS/r.medN:null;
  if(r.total>=3 && (attAvg!=null||medAvg!=null)){
    const rec={id:end,name:r.name,time:new Date(end).toISOString(),dur:Math.round(dur/1000),
      att:attAvg==null?null:Math.round(attAvg),med:medAvg==null?null:Math.round(medAvg),
      peakAtt:r.peakAtt,peakMed:r.peakMed,valid:r.valid,total:r.total,
      rate:Math.round(r.valid/r.total*100),bands:r.bandN?r.bandS.map(v=>Math.round(v/r.bandN)):null,
      attVar:Math.round(mmVar(r.samples.map(s=>s.att))*10)/10,
      medVar:Math.round(mmVar(r.samples.map(s=>s.med))*10)/10};
    mmRecs.unshift(rec); mmRecs=mmRecs.slice(0,300); mmSelectedRec=rec.id; mmSave();
    log('[MindMesh] 检测结束并存档：专注 '+rec.att+' / 放松 '+rec.med+' · 有效率 '+rec.rate+'%');
  }else{ log('[MindMesh] 有效数据不足，未存档'); }
  mmRec=null; $('mmStart').disabled=false; $('mmPause').disabled=true; $('mmEnd').disabled=true;
  mmRender(); mmRenderRank(); mmRenderReport();
}
function mmWindow(){
  const arr=mmTrend, now=Date.now();
  return mmWin?arr.filter(s=>now-s.t<=mmWin):arr;
}
function mmDrawTrend(){
  const cv=$('mmTrend'), g=cv.getContext('2d'), w=cv.width, h=cv.height;
  g.clearRect(0,0,w,h);
  g.strokeStyle='#1b3540'; g.lineWidth=1;
  for(let i=1;i<4;i++){ const y=h*i/4; g.beginPath(); g.moveTo(0,y); g.lineTo(w,y); g.stroke(); }
  g.fillStyle='#5b7c82'; g.font='10px ui-monospace,monospace'; g.fillText('100',4,12); g.fillText('0',4,h-5);
  const arr=mmTrend.slice(-120); if(arr.length<2)return;
  const step=w/119;
  function line(key,color){
    g.strokeStyle=color; g.lineWidth=2; g.beginPath();
    arr.forEach((s,i)=>{ const x=w-arr.length*step+i*step+step, y=h-8-(s[key]/100)*(h-20);
      i?g.lineTo(x,y):g.moveTo(x,y); });
    g.stroke();
  }
  line('med','#4fc3ff'); line('att','#ff9f43');
}
function mmRender(){
  const d=state;
  $('mmMed').textContent=d.meditation==null?'--':Math.round(d.meditation);
  $('mmAtt').textContent=d.attention==null?'--':Math.round(d.attention);
  $('mmMedArc').style.width=(d.meditation==null?0:d.meditation)+'%';
  $('mmAttArc').style.width=(d.attention==null?0:d.attention)+'%';
  const w=mmWindow(), wa=mmAvg(w.map(s=>s.att).filter(v=>v!=null)), wm=mmAvg(w.map(s=>s.med).filter(v=>v!=null));
  $('mmWinAtt').textContent=wa==null?'--':Math.round(wa);
  $('mmWinMed').textContent=wm==null?'--':Math.round(wm);
  $('mmValidRate').textContent=mmRec&&mmRec.total?Math.round(mmRec.valid/mmRec.total*100)+'%':'--';
  $('mmClock').textContent=mmRec?mmFmt(Date.now()-mmRec.start-mmRec.pausedMs-(mmRec.pauseAt?Date.now()-mmRec.pauseAt:0))+' · '+(mmRec.pauseAt?'已暂停':'检测中'):'00:00:00 · 等待开始';
  const wear=$('mmWear');
  if(d.signal==null){ wear.className='mm-wear'; wear.textContent='等待脑波数据 · 请确认头环已开机并正确佩戴（前额 Fp1 贴眉心上方无发区）'; }
  else if(d.signal>=100){ wear.className='mm-wear bad'; wear.textContent='佩戴不正确 / 无有效脑波数据（POOR_SIGNAL='+d.signal+'）· 请重新贴合前额与耳部电极'; }
  else if(d.signal>50){ wear.className='mm-wear'; wear.textContent='信号一般（POOR_SIGNAL='+d.signal+'）· 建议调整额前电极'; }
  else{ wear.className='mm-wear ok'; wear.textContent='电极贴合良好（POOR_SIGNAL='+d.signal+'）· 脑波数据有效'; }
  $('mmSig').textContent=d.signal==null?'--':d.signal;
  $('mmChan').textContent=(/SPP/.test($('deviceTag').textContent||'')?'SPP':(/BLE/.test($('deviceTag').textContent||'')?'BLE':'--'));
  $('mmBat').textContent='--';
  $('mmOnline').textContent=(d.attention!=null||d.meditation!=null)?'在线 1':'在线 0';
  mmDrawTrend();
}
function mmTick(){
  const d=state, now=Date.now();
  if(mmRec && !mmRec.pauseAt && (d.attention!=null||d.meditation!=null)){
    mmRec.total++;
    if(d.signal!=null && d.signal<=50) mmRec.valid++;
    if(d.attention!=null){ mmRec.attS+=d.attention; mmRec.attN++; if(d.attention>mmRec.peakAtt)mmRec.peakAtt=d.attention; }
    if(d.meditation!=null){ mmRec.medS+=d.meditation; mmRec.medN++; if(d.meditation>mmRec.peakMed)mmRec.peakMed=d.meditation; }
    if(d.bands){ d.bands.forEach((v,i)=>{ mmRec.bandS[i]+=v; }); mmRec.bandN++; }
    if(d.attention!=null&&d.meditation!=null) mmRec.samples.push({t:now,att:d.attention,med:d.meditation});
  }
  if(now-mmLastSample>=500 && (d.attention!=null||d.meditation!=null)){
    mmLastSample=now;
    mmTrend.push({t:now,att:d.attention,med:d.meditation});
    if(mmTrend.length>240) mmTrend=mmTrend.slice(-240);
    mmDrawTrend(); mmTickGames(now);
  }
  if(mmRec) mmRender();
}
function mmTickGames(now){
  const d=state;
  // 掰手腕：每 500ms 判定 A/B 一次，分差达 ±10 记一局
  const wKey=mmWMetric==='att'?'attention':'meditation';
  if(mmW.run && (d[wKey]!=null)){
    const a=d[wKey], b=mmW.base;
    mmW.a=a; mmW.b=b;
    if(mmW.lastAt){
      if(a>b) mmW.scoreA++; else if(a<b) mmW.scoreB++;
      if(Math.abs(mmW.scoreA-mmW.scoreB)>=10){
        const aWin=mmW.scoreA>mmW.scoreB;
        if(aWin) mmW.round++;
        $('mmWrestleState').textContent='第 '+mmW.round+' 局 '+(aWin?'A 胜':'B 胜')+' · 局分 A '+(mmW.round)+' : '+mmW.scoreB+' · 3 局 2 胜';
        mmW.scoreA=0; mmW.scoreB=0;
        if(mmW.round>=2){ mmW.run=false; $('mmWrestleStart').textContent='再来一局'; log('[MindMesh] 掰手腕：A 获胜'); }
      }
    }
    mmW.lastAt=now;
    $('mmWa').textContent=Math.round(a); $('mmWaBar').style.width=a+'%';
    $('mmWb').textContent=b; $('mmWbBar').style.width=b+'%';
    if(mmW.run) $('mmWrestleState').textContent='对抗中 · A '+mmW.scoreA+' : '+mmW.scoreB+' B · 已胜 '+mmW.round+' 局';
  }
  // 摩托赛：60 秒，专注驱动加速、放松稳定
  if(mmMotor.run){
    const el=now-mmMotor.start;
    if(d.attention!=null&&d.meditation!=null) mmMotor.prog+=Math.max(0,(d.attention*0.6+d.meditation*0.4-25))*0.018;
    if(mmMotor.prog>=100){ mmMotor.prog=100; mmMotor.run=false; $('mmMotorStart').textContent='再跑一次'; log('[MindMesh] 摩托赛到达终点'); }
    if(el>=60000){ mmMotor.run=false; $('mmMotorStart').textContent='再跑一次'; }
    $('mmMotorBar').style.width=Math.min(100,mmMotor.prog).toFixed(1)+'%';
    $('mmMotorPct').textContent=Math.min(100,Math.round(mmMotor.prog))+'%';
    $('mmMotorTime').textContent='剩余 '+Math.max(0,Math.ceil((60000-el)/1000))+' 秒';
  }
  // 冥想图腾：放松>=60 且信号<=50 连续累积；曼陀罗按 8 频段均衡度
  const deep=d.meditation!=null && d.meditation>=60 && d.signal!=null && d.signal<=50;
  if(deep){ if(!mmTotem.start)mmTotem.start=now; mmTotem.cont=(now-mmTotem.start)/1000;
    mmTotem.pts+=Math.round(d.meditation/10); if(mmTotem.cont>mmTotem.maxCont)mmTotem.maxCont=mmTotem.cont; }
  else{ mmTotem.start=0; mmTotem.cont=0; }
  const pct=Math.min(100,mmTotem.cont/60*100);
  $('mmTotemBar').style.width=pct.toFixed(1)+'%'; $('mmTotemPct').textContent=Math.round(pct)+'%';
  $('mmTotemSec').textContent=Math.round(mmTotem.cont)+'s'; $('mmEnergyPts').textContent=mmTotem.pts;
  $('mmMedName').textContent=MM_MED_NAMES[mmMedType];
  let bal=0;
  if(d.bands){ const avg=mmAvg(d.bands); if(avg>0) bal=Math.max(0,100-Math.sqrt(mmVar(d.bands))/avg*100); }
  $('mmMandalaBar').style.width=bal.toFixed(1)+'%'; $('mmMandalaPct').textContent=Math.round(bal)+'%';
}
function mmRenderSlots(){
  const box=$('mmSlots'); box.innerHTML='';
  const d=state, live=(d.attention!=null||d.meditation!=null);
  const first=document.createElement('div'); first.className='mm-slot'+(live?' on':'');
  first.innerHTML='<span class="no">01</span><span class="nm">当前脑环 · '+($('mmStuName').value||'当前学员')+'</span>'+
    '<span class="bat">'+(d.signal==null?'--':'SIG '+d.signal)+'</span><span class="st">'+(live?'Connected':'OFF')+'</span>';
  box.appendChild(first);
  mmSlots.forEach((nm,i)=>{
    const e=document.createElement('div'); e.className='mm-slot';
    e.innerHTML='<span class="no">'+String(i+2).padStart(2,'0')+'</span><span class="nm">'+nm.replace(/</g,'&lt;')+'</span>'+
      '<span class="bat">--</span><span class="st">OFF</span>';
    box.appendChild(e);
  });
}
function mmRenderRank(){
  const rows=mmRecs.map(r=>({name:r.name,att:r.att,med:r.med,var:r.attVar,medVar:r.medVar,time:r.time,dur:r.dur}))
    .concat(mmRankExtra);
  const key=mmRankType==='var'?'var':(mmRankType==='med'?'med':'att');
  const sc=v=>{
    if(mmRankType==='var') return typeof v.var==='number'?Math.round(Math.max(0,100-v.var)):null;
    if(mmRankType==='total') return (v.att!=null&&v.med!=null)?v.att+v.med:null;
    return v[key]!=null?v[key]:null;
  };
  const sorted=rows.filter(v=>sc(v)!=null).sort((a,b)=>sc(b)-sc(a)).slice(0,10);
  const box=$('mmRankList'); box.innerHTML='';
  if(!sorted.length){ box.innerHTML='<div class="mm-wear">暂无成绩。结束一次检测并存档，或点「记入成绩」录入。</div>'; }
  sorted.forEach((v,i)=>{
    const e=document.createElement('div'); e.className='mm-rank'+(i<3?' top':'');
    const lbl=mmRankType==='var'?('稳定 '+(sc(v))):(mmRankType==='total'?('综合 '+sc(v)):(mmRankType==='med'?('放松 '+v.med):('专注 '+v.att)));
    e.innerHTML='<span class="no">'+(i+1)+'</span><span class="nm">'+String(v.name||'学员').replace(/</g,'&lt;')+'</span>'+
      '<span class="sc">'+lbl+'</span><span style="color:var(--sub);font-size:10px">'+(v.att!=null&&v.med!=null?('A'+v.att+' M'+v.med):'')+'</span>';
    box.appendChild(e);
  });
  const aa=mmAvg(rows.map(v=>v.att).filter(v=>v!=null)), am=mmAvg(rows.map(v=>v.med).filter(v=>v!=null));
  $('mmRankAttAvg').textContent=aa==null?'--':Math.round(aa);
  $('mmRankMedAvg').textContent=am==null?'--':Math.round(am);
  $('mmRankCnt').textContent=rows.length;
}
function mmRenderReport(){
  $('mmRecCount').textContent=mmRecs.length+' 条';
  const aa=mmAvg(mmRecs.map(r=>r.att).filter(v=>v!=null)), am=mmAvg(mmRecs.map(r=>r.med).filter(v=>v!=null));
  const best=mmRecs.map(r=>(r.att||0)+(r.med||0)).sort((a,b)=>b-a)[0];
  $('mmRepAtt').textContent=aa==null?'--':Math.round(aa);
  $('mmRepMed').textContent=am==null?'--':Math.round(am);
  $('mmRepBest').textContent=best==null?'--':best;
  const body=$('mmRepBody'), tb=$('mmRecTable');
  tb.innerHTML='<tr><th>时间</th><th>学员</th><th>时长</th><th>专注</th><th>放松</th><th>有效率</th><th>操作</th></tr>';
  mmRecs.slice(0,30).forEach(r=>{
    const tr=document.createElement('tr');
    const t=new Date(r.time).toLocaleString('zh-CN',{hour12:false});
    tr.innerHTML='<td>'+t.slice(5)+'</td><td>'+String(r.name||'').replace(/</g,'&lt;')+'</td><td>'+r.dur+'s</td>'+
      '<td><b>'+(r.att==null?'--':r.att)+'</b></td><td><b>'+(r.med==null?'--':r.med)+'</b></td><td>'+r.rate+'%</td>'+
      '<td><button class="op" data-id="'+r.id+'">查看</button></td>';
    tb.appendChild(tr);
  });
  if(!mmRecs.length){ body.innerHTML='暂无记录。点击「检测台 → 开始检测 → 结束并存档」后生成报告。'; return; }
  if(mmRepType==='team'){
    const map={}; mmRecs.forEach(r=>{ const k=r.name||'未命名'; if(!map[k])map[k]={n:0,attS:0,attN:0,medS:0,medN:0,dur:0};
      const o=map[k]; o.n++; o.dur+=r.dur; if(r.att!=null){o.attS+=r.att;o.attN++;} if(r.med!=null){o.medS+=r.med;o.medN++;} });
    body.innerHTML='<b>团队汇总报告</b>（共 '+mmRecs.length+' 次 / '+Object.keys(map).length+' 人）<br>'+
      Object.keys(map).map(k=>{ const o=map[k]; return '· '+k.replace(/</g,'&lt;')+'：'+o.n+' 次 · 时长 '+o.dur+'s · 平均专注 '+
        (o.attN?Math.round(o.attS/o.attN):'--')+' · 平均放松 '+(o.medN?Math.round(o.medS/o.medN):'--'); }).join('<br>');
  }else{
    const r=mmRecs.find(x=>x.id===mmSelectedRec)||mmRecs[0];
    const bands=(r.bands||[]).map((v,i)=>BANDS[i].split(' ')[0]+' '+v).join(' / ');
    body.innerHTML='<b>个人脑波报告 · '+String(r.name||'当前学员').replace(/</g,'&lt;')+'</b><br>'+
      '时间：'+new Date(r.time).toLocaleString('zh-CN',{hour12:false})+' · 时长：'+r.dur+' 秒 · 有效率：'+r.rate+'%<br>'+
      '专注度：均值 '+(r.att==null?'--':r.att)+' / 峰值 '+r.peakAtt+' / 方差 '+r.attVar+'<br>'+
      '放松度：均值 '+(r.med==null?'--':r.med)+' / 峰值 '+r.peakMed+' / 方差 '+r.medVar+'<br>'+
      '8 频段均值：'+(bands||'--');
  }
}
/* ---------- MindMesh 事件绑定 ---------- */
$('mmTabs').addEventListener('click',e=>{
  const b=e.target.closest('button[data-mm]'); if(!b)return;
  mmTab=b.dataset.mm;
  document.querySelectorAll('#mmTabs button').forEach(x=>x.classList.toggle('on',x===b));
  document.querySelectorAll('.mm-panel').forEach(p=>p.classList.toggle('on',p.id==='mmPanel'+mmTab.charAt(0).toUpperCase()+mmTab.slice(1)));
  if(mmTab==='dev') mmRenderSlots();
  if(mmTab==='rank') mmRenderRank();
  if(mmTab==='report') mmRenderReport();
});
$('mmStart').addEventListener('click',mmStartRec);
$('mmPause').addEventListener('click',mmPauseRec);
$('mmEnd').addEventListener('click',mmEndRec);
$('mmWin').addEventListener('click',e=>{
  const b=e.target.closest('button[data-win]'); if(!b)return;
  mmWin=Number(b.dataset.win)*1000;
  document.querySelectorAll('#mmWin button').forEach(x=>x.classList.toggle('on',x===b));
  $('mmWindowInfo').textContent='窗口 '+(mmWin?b.dataset.win+'s':'全程');
  mmRender();
});
$('mmAddSlot').addEventListener('click',()=>{
  const v=$('mmSlotName').value.trim(); if(!v)return;
  mmSlots.push(v); mmSlots=mmSlots.slice(0,24); $('mmSlotName').value=''; mmSave(); mmRenderSlots();
});
$('mmSaveScore').addEventListener('click',()=>{
  const nm=($('mmStuName').value||'当前学员').trim();
  const att=state.attention==null?null:Math.round(state.attention);
  const med=state.meditation==null?null:Math.round(state.meditation);
  if(att==null && med==null){ log('[MindMesh] 暂无实时脑波，无法记入成绩'); return; }
  mmRankExtra.push({name:nm,att:att,med:med,var:0,time:new Date().toISOString()}); mmRankExtra=mmRankExtra.slice(-100);
  mmSave(); mmRenderRank(); $('mmRankTypes').querySelector('[data-rt="total"]').click();
  log('[MindMesh] 已记入 '+nm+'：专注 '+att+' / 放松 '+med);
});
$('mmRankTypes').addEventListener('click',e=>{
  const b=e.target.closest('button[data-rt]'); if(!b)return; mmRankType=b.dataset.rt;
  document.querySelectorAll('#mmRankTypes button').forEach(x=>x.classList.toggle('on',x===b)); mmRenderRank();
});
$('mmGameTabs').addEventListener('click',e=>{
  const b=e.target.closest('button[data-gm]'); if(!b)return; mmGame=b.dataset.gm;
  document.querySelectorAll('#mmGameTabs button').forEach(x=>x.classList.toggle('on',x===b));
  ['Wrestle','Motor','Totem'].forEach(k=>$('mmGame'+k).style.display=(k.toLowerCase()===mmGame?'block':'none'));
});
$('mmWrestleMetric').addEventListener('click',e=>{
  const b=e.target.closest('button[data-metric]'); if(!b)return; mmWMetric=b.dataset.metric;
  document.querySelectorAll('#mmWrestleMetric button').forEach(x=>x.classList.toggle('on',x===b));
  $('mmWbTitle').textContent='B · 基准 '+mmW.base+'（'+(mmWMetric==='att'?'专注':'放松')+'）';
});
$('mmWrestleBase').addEventListener('click',()=>{
  const best=Math.round(mmAvg(mmRecs.map(r=>r[mmWMetric]).filter(v=>v!=null))||0); // r.att / r.med 存档键名
  const seq=[50,60,70,best||50]; const i=(seq.indexOf(mmW.base)+1)%seq.length; mmW.base=seq[i];
  $('mmWrestleBase').textContent='对手基准：'+(mmW.base)+(mmW.base===best&&best?'（历史均值）':'');
  $('mmWbTitle').textContent='B · 基准 '+mmW.base+'（'+(mmWMetric==='att'?'专注':'放松')+'）';
});
$('mmWrestleStart').addEventListener('click',()=>{
  mmW.run=true; mmW.round=0; mmW.scoreA=0; mmW.scoreB=0; mmW.lastAt=0;
  $('mmWrestleStart').textContent='重新开局'; $('mmWrestleState').textContent='对抗中 · A 0 : 0 B · 3 局 2 胜';
});
$('mmMotorStart').addEventListener('click',()=>{
  mmMotor.run=true; mmMotor.start=Date.now(); mmMotor.prog=0; $('mmMotorStart').textContent='重新比赛';
});
$('mmMedTypes').addEventListener('click',e=>{
  const b=e.target.closest('button[data-mt]'); if(!b)return; mmMedType=Number(b.dataset.mt);
  document.querySelectorAll('#mmMedTypes button').forEach(x=>x.classList.toggle('on',x===b));
});
$('mmRepTypes').addEventListener('click',e=>{
  const b=e.target.closest('button[data-rp]'); if(!b)return; mmRepType=b.dataset.rp;
  document.querySelectorAll('#mmRepTypes button').forEach(x=>x.classList.toggle('on',x===b)); mmRenderReport();
});
$('mmRecTable').addEventListener('click',e=>{
  const b=e.target.closest('button[data-id]'); if(!b)return;
  mmSelectedRec=Number(b.dataset.id); $('mmRepTypes').querySelector('[data-rp="person"]').click();
});
$('mmExportCsv').addEventListener('click',()=>{
  const head='time,name,duration_s,attention_avg,meditation_avg,attention_peak,meditation_peak,valid_rate,attention_var,meditation_var';
  const lines=mmRecs.map(r=>[r.time,r.name,r.dur,r.att,r.med,r.peakAtt,r.peakMed,r.rate,r.attVar,r.medVar].join(','));
  const blob=new Blob(['\ufeff'+head+'\n'+lines.join('\n')],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='MindMesh_脑波检测记录.csv';
  document.body.appendChild(a); a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),3000);
});
$('mmPrintRep').addEventListener('click',()=>{ try{ window.print(); }catch(e){} });
$('mmClearRec').addEventListener('click',()=>{
  if(!confirm('确认清空全部本地检测记录？此操作不可撤销。'))return;
  mmRecs=[]; mmRankExtra=[]; mmSelectedRec=null; mmSave(); mmRenderRank(); mmRenderReport();
});
mmRenderSlots(); mmRenderRank(); mmRenderReport();
