/* ===== 专注训练模块 · Excellent Brain 协议移植 =====
 * 依据 excellent-brain.com 与 Google Play com.ExcellentBrain.ebandroid 实证：
 *  - 硬件同源 Macrotellect BrainLink Lite / TGAM；~20 min/节，10 活动/节，每周 2 次，30 次疗程，10–15 次见效果
 *  - 注意力达标→游戏推进/加速/奖励；注意力下降→减速或暂停（达标才推进）
 *  - 活动后分数与星级、升级图表、分步问卷、传感器连接稳定性
 *  - 小游戏：Lift the Drone / Inflate The Ball / A Tour in the City / Basketball / Dinosaur Island
 * 纯离线，localStorage 存档，可接入 mindMesh 报告存档。
 */
const eb = {
  run:false, game:null, dur:120, left:120, score:0, mult:1, stars:0,
  thresh:55, level:1, last:0, t:0, obj:[], px:0, py:0, vx:0, vy:0,
  hit:0, attempt:0, sessions:[], survey:{sleep:3,mood:3,focus:3}, surveyStep:0,
  hudMode:'eeg', log:[], ufoSkin:'seg'
};
const EB_UFO_SRC = "__EB_UFO_B64__";
const EB_UFO_IMG = new Image();
EB_UFO_IMG.src = EB_UFO_SRC;
const EB_GAMES = {
  drone:  {name:'起飞无人机 · Lift the Drone', hint:'专注达标上升，收集光环，避开雷云'},
  balloon:{name:'气球升空 · Inflate The Ball', hint:'专注充气上升，放松让气球平稳穿圈'},
  city:   {name:'城市巡游 · A Tour in the City', hint:'专注维持车速与倍率，低专注自动减速'},
  basket: {name:'投篮挑战 · Basketball', hint:'专注稳定度决定命中率，连中加倍率'},
  island: {name:'恐龙岛 · Dinosaur Island', hint:'专注持续奔跑，放松积攒跳跃能量'},
  ufo:    {name:'悬浮飞碟 · Lift the Spaceship', hint:'专注产生升力把飞碟托在绿色目标带，放松稳定悬停，收集能量环'}
};
const EB_KEY='brainlink_eb_training_v1';
function ebLoad(){ try{ const o=JSON.parse(localStorage.getItem(EB_KEY)||'{}');
  eb.sessions=Array.isArray(o.sessions)?o.sessions:[]; eb.thresh=o.thresh||55; eb.level=o.level||1;
  if(o.survey) eb.survey=o.survey;
}catch(e){ eb.sessions=[]; } }
function ebSave(){ try{ localStorage.setItem(EB_KEY,JSON.stringify({
  sessions:eb.sessions.slice(-60), thresh:eb.thresh, level:eb.level, survey:eb.survey
})); }catch(e){} }
function ebAtt(){ return state.attention!=null?state.attention:(za?za.attE:50); }
function ebMed(){ return state.meditation!=null?state.meditation:(za?za.medE:50); }
function ebLive(){ return !demoTimer && (state.attention!=null||state.bands!=null); }
function ebSetStatus(txt){
  const el=$('ebMsg'); if(el) el.textContent=txt;
}
function ebHUD(){
  const att=ebAtt(), med=ebMed(), sig=state.signal==null?0:state.signal;
  const aEl=$('ebAttNum'), mEl=$('ebMedNum'), sEl=$('ebSigBars');
  if(aEl) aEl.textContent=Math.round(att);
  if(mEl) mEl.textContent=Math.round(med);
  if($('ebRingAtt')) $('ebRingAtt').setAttribute('stroke-dasharray',(zaClamp(att,0,100)*2.26).toFixed(1)+' 226');
  if($('ebRingMed')) $('ebRingMed').setAttribute('stroke-dasharray',(zaClamp(med,0,100)*2.26).toFixed(1)+' 226');
  if(sEl){
    const q=sig>=100?0:sig>=50?1:sig>=20?2:3;
    sEl.innerHTML='<span style="color:var(--bad)">信号</span> '+
      [1,2,3,4].map(i=>'<i style="display:inline-block;width:5px;height:'+(4+i*3)+'px;margin:0 1px;vertical-align:bottom;border-radius:2px;background:'+(i<=q?'var(--accent)':'#27424a')+'"></i>').join('');
  }
  const wl=$('ebBandWrap'); if(wl) wl.style.display=eb.hudMode==='bands'?'block':'none';
  if(eb.hudMode==='bands' && za && typeof zaRenderBands==='function') zaRenderBands('ebBandWrap');
}
function ebRenderStats(){
  const done=eb.sessions.length, mins=Math.round(eb.sessions.reduce((a,r)=>a+(r.dur||0),0)/60);
  if($('ebDone')) $('ebDone').textContent=done+' 次';
  if($('ebDone2')) $('ebDone2').textContent=done+' 次';
  if($('ebMins')) $('ebMins').textContent=mins+' 分';
  if($('ebLevel')) $('ebLevel').textContent='L'+eb.level+' · 阈值 '+Math.round(eb.thresh);
  if($('ebProgress')){
    let txt='疗程进度 '+Math.min(done,30)+'/30 次（每周 2 次，约 20 分钟/节）';
    if(done>=10&&done<15) txt+=' · 已进入常见见效区间（10–15 次）';
    else if(done>=15) txt+=' · 已达常见见效区间，建议继续巩固';
    $('ebProgress').textContent=txt;
  }
  const el=$('ebStars'); if(el){
    const avg=done?eb.sessions.reduce((a,r)=>a+(r.stars||0),0)/done:0;
    el.textContent=done?(avg.toFixed(1)+' ★ 平均'):'--';
  }
}
function ebSpeed(){ const att=ebAtt(); return att>=eb.thresh?(0.8+(att-eb.thresh)/40)*za.speed:0.08; }
eb.drawObj=function(c,step){
  // 横版跑酷统一约定：主角固定在左侧，障碍物从右向左移动并循环回收
  const w=ebCanvas.width,h=ebCanvas.height, speed=ebSpeed();
  for(let i=0;i<eb.obj.length;i++){
    const o=eb.obj[i];
    if(o.got){
      o.x+=speed*180*step;
      if(o.x>w+40){ o.x=w+24+(i*37)%80; o.y=h*(0.18+((i*29)%64)/100); o.got=false; }
      continue;
    }
    o.x-=speed*(72+i*7)*step;
    o.y+=Math.sin(eb.t*1.5+i)*12*step;
    if(o.x<-o.r-12){ o.x=w+30+(i*37)%90; o.y=h*(0.18+((i*29)%64)/100); o.got=false; }
    c.fillStyle=o.type?'rgba(255,122,122,.75)':'rgba(95,214,180,.65)';
    c.beginPath(); c.arc(o.x,o.y,o.r,0,Math.PI*2); c.fill();
    if(Math.abs(o.x-eb.px)<o.r+8 && Math.abs(o.y-eb.py)<o.r+8){
      o.got=true;
      eb.score=Math.max(0,eb.score+(o.type?-15:20)*eb.mult);
      ebSetStatus(o.type?'避开雷云！保持专注':'收集光环 +'+Math.round(20*eb.mult));
    }
  }
};
function ebResetObj(){
  const w=ebCanvas.width,h=ebCanvas.height;
  eb.px=w*0.18; eb.py=h*0.55; eb.vx=0; eb.vy=0; eb.hit=0; eb.attempt=0; eb.obj=[];
  for(let i=0;i<7;i++) eb.obj.push({x:w*(0.45+i*0.09),y:h*(0.2+0.6*((i*37)%10)/10),r:10+(i%3)*4,type:i%3===0?1:0,got:false});
}
let ebCanvas=null, ebCtx=null;
function ebStart(game){
  if(!EB_GAMES[game])return;
  eb.game=game; eb.run=true; eb.dur=+$('ebDur').value||120; eb.left=eb.dur;
  eb.score=0; eb.mult=1; eb.stars=0; eb.t=0; eb.last=0; ebResetObj();
  if(game==='ufo'){ eb.py=ebCanvas.height*0.82; eb.vy=0; }
  $('ebPlay').textContent='结束本局'; $('ebGameName').textContent=EB_GAMES[game].name;
  const skinWrap=$('ebUfoSkinWrap'); if(skinWrap) skinWrap.style.display=(game==='ufo')?'block':'none';
  ebSetStatus(EB_GAMES[game].hint+'（'+(ebLive()?'实时脑波':'演示驱动')+'）');
  log('开始专注训练：'+EB_GAMES[game].name+' · 阈值 '+Math.round(eb.thresh));
}
function ebStop(finished){
  if(!eb.run)return;
  eb.run=false; $('ebPlay').textContent='开始训练';
  if(finished && eb.score>0){
    const pct=eb.score/Math.max(1,eb.dur*3);
    eb.stars=eb.score>=eb.dur*2.2?3:(eb.score>=eb.dur*1.1?2:1);
    const rec={time:new Date().toLocaleString('zh-CN',{hour12:false}),game:eb.game,
      dur:eb.dur,score:eb.score,stars:eb.stars,att:Math.round(ebAtt()),med:Math.round(ebMed()),
      thresh:Math.round(eb.thresh),level:eb.level,pct:+pct.toFixed(2)};
    eb.sessions.push(rec);
    if(eb.sessions.length>60) eb.sessions=eb.sessions.slice(-60);
    // 自适应协议难度：连续达标上调阈值，未达标下调（官网「难度自适应」）
    if(eb.stars>=2 && eb.thresh<82){ eb.thresh=zaClamp(eb.thresh+2,35,85); eb.level=Math.min(5,eb.level+1); }
    else if(eb.stars===1 && eb.thresh>40){ eb.thresh=zaClamp(eb.thresh-2,35,85); eb.level=Math.max(1,eb.level-1); }
    ebSave(); ebRenderStats();
    if(typeof mmRecs!=='undefined' && typeof mmSave==='function'){
      mmRecs.push({time:rec.time,name:'专注训练·'+EB_GAMES[eb.game].name.split(' ')[0],dur:eb.dur,
        att:rec.att,med:rec.med,peakAtt:rec.att,peakMed:rec.med,rate:100,
        attVar:0,medVar:0,bands:(za?za.bands:[]).slice(0,8)});
      mmSave(); if(typeof mmRenderReport==='function') mmRenderReport();
    }
    ebSetStatus('完成！'+eb.stars+' ★ · 得分 '+eb.score+' · 新阈值 '+Math.round(eb.thresh)+'（L'+eb.level+'）· 已存入本地报告');
    log('训练完成：'+eb.stars+'★ 得分 '+eb.score+' 阈值→'+Math.round(eb.thresh));
    try{ if(audioOn) chirp(); }catch(e){}
  } else { ebSetStatus('已结束本局'); }
}
function ebDrawFrame(dt){
  const c=ebCtx,w=ebCanvas.width,h=ebCanvas.height,att=ebAtt(),med=ebMed();
  const ok=att>=eb.thresh;
  eb.mult=ok?zaClamp(1+Math.floor((att-eb.thresh)/10)+1,1,4):1;
  if(ok) eb.score+=dt/1000*10*eb.mult;
  c.fillStyle='#0c1b21'; c.fillRect(0,0,w,h);
  // 达标区光晕
  const g=c.createLinearGradient(0,0,0,h);
  g.addColorStop(0,ok?'rgba(95,214,180,.16)':'rgba(255,122,122,.10)');
  g.addColorStop(1,'rgba(0,0,0,0)'); c.fillStyle=g; c.fillRect(0,0,w,h);
  c.fillStyle=ok?'#5fd6b4':'#ffc46b'; c.font='600 12px sans-serif';
  c.fillText(ok?'专注达标 · 推进中':'专注未达标 · 减速/暂停，请回到呼吸',12,18);
  c.fillStyle='#e8f4f1'; c.font='600 13px sans-serif';
  c.fillText('Score '+Math.round(eb.score)+'   x'+eb.mult+'   '+Math.ceil(eb.left)+'s',w-186,18);
  const speed=ebSpeed();
  const step=dt/1000;
  if(eb.game==='drone'){
    eb.px=w*0.18+Math.sin(eb.t*0.9)*(1-med/100)*10;
    eb.vy+=((ok?-30:32)+Math.sin(eb.t*2)*8)*step; eb.vy*=0.94;
    eb.py=zaClamp(eb.py+eb.vy*step,28,h-24);
    eb.drawObj(c,step);
    c.fillStyle='#7fb8ff'; c.beginPath(); c.arc(eb.px,eb.py,9,0,Math.PI*2); c.fill();
    c.fillStyle='#5fd6b4'; c.fillRect(eb.px-14,eb.py-3,7,6);
  } else if(eb.game==='balloon'){
    eb.vy-=(ok?22:-12)*step; eb.vy*=0.97;
    eb.py=zaClamp(eb.py+eb.vy*step,26,h-28);
    eb.px=w*0.22+Math.sin(eb.t*0.7)*(1-med/100)*40;
    eb.drawObj(c,step);
    c.fillStyle='hsla('+(170+med)+',80%,62%,.9)';
    c.beginPath(); c.ellipse(eb.px,eb.py,14,18,0,0,Math.PI*2); c.fill();
    c.strokeStyle='#8fb0ae'; c.beginPath(); c.moveTo(eb.px,eb.py+18); c.lineTo(eb.px,eb.py+34); c.stroke();
  } else if(eb.game==='city'){
    eb.px=w*0.22+Math.sin(eb.t*0.5)*(1-med/100)*12;
    for(let i=0;i<7;i++){
      const o=eb.obj[i]; o.x-=speed*(70+i*9)*step;
      if(o.x<-30){ o.x=w+20; o.y=h*0.55+((i*53)%70); o.got=false; }
      c.fillStyle=o.type?'rgba(95,214,180,.35)':'rgba(127,184,255,.28)';
      c.fillRect(o.x,o.y,26,o.type?16:26);
      if(!o.got && Math.abs(o.x-eb.px)<24 && Math.abs(o.y-eb.py)<26){ o.got=true; o.x=w+40; eb.score+=15*eb.mult; }
    }
    c.fillStyle='#ff7a7a'; c.fillRect(eb.px-14,eb.py-10,28,20);
    c.fillStyle='#e8f4f1'; c.fillRect(eb.px-8,eb.py-6,8,5);
  } else if(eb.game==='basket'){
    eb.attempt++;
    const stable=Math.abs(att-eb.thresh)<18;
    const arc=Math.sin(Math.min(1,eb.attempt/90)*Math.PI);
    const bx=60+arc*(w-120), by=h*0.72-Math.sin(Math.min(1,eb.attempt/90)*Math.PI)*h*0.52;
    c.strokeStyle='#24414a'; c.lineWidth=3;
    c.beginPath(); c.moveTo(w-60,46); c.lineTo(w-60,66); c.stroke();
    c.strokeStyle='#ffc46b'; c.lineWidth=4; c.beginPath(); c.arc(w-60,70,14,0,Math.PI); c.stroke();
    c.fillStyle='#ff9f6b'; c.beginPath(); c.arc(bx,by,8,0,Math.PI*2); c.fill();
    if(eb.attempt>=90){
      eb.attempt=0;
      if(stable || att>=eb.thresh+5){ eb.hit++; eb.score+=30*eb.mult; ebSetStatus('命中！专注稳定度良好'); }
      else ebSetStatus('偏出：保持专注稳定再出手');
    }
  } else if(eb.game==='island'){
    eb.px=w*0.22;
    eb.vy+=(ok?-38:46)*step; eb.vy*=0.93;
    eb.py=zaClamp(eb.py+eb.vy*step,h*0.3,h*0.8);
    for(let i=0;i<eb.obj.length;i++){
      const o=eb.obj[i]; o.x-=speed*(70+i*5)*step;
      if(o.x<-20){ o.x=w+30+i*35; o.got=false; }
      const oy=h*0.78-o.type*28;
      c.fillStyle=o.type?'#ffc46b':'#4f8a76';
      c.fillRect(o.x,oy,14,o.type?44:16);
      if(!o.got && Math.abs(o.x-eb.px)<18 && Math.abs(oy-eb.py)<(o.type?28:14)){
        o.got=true; eb.score+=o.type?20*eb.mult:12*eb.mult;
      }
    }
    c.fillStyle='#5fd6b4'; c.beginPath(); c.arc(eb.px,eb.py,12,0,Math.PI*2); c.fill();
  } else if(eb.game==='ufo'){
    // Lift the Spaceship：注意力→升力，放松→稳定悬停；目标带内持续得分
    const bandY=h*0.42, bandH=34;
    const target=bandY;
    const lift=(att-eb.thresh)*1.6;
    eb.vy+=(68-lift)*step; eb.vy*=0.92;
    eb.py=zaClamp(eb.py+eb.vy*step,24,h-28);
    if(eb.py>h-30){ eb.py=h-30; eb.vy=-28; ebSetStatus('飞碟坠落：提升专注产生升力'); }
    // 星空 + 地球弧线
    c.fillStyle='rgba(127,184,255,.5)';
    for(let i=0;i<26;i++) c.fillRect((i*97+41)%w,(i*53+17)%(h*0.72),1.4,1.4);
    c.strokeStyle='rgba(95,214,180,.22)'; c.lineWidth=2;
    c.beginPath(); c.arc(w/2,h+300,340,Math.PI*1.18,Math.PI*1.82); c.stroke();
    // 目标悬停带
    c.fillStyle='rgba(95,214,180,.12)'; c.fillRect(0,target-bandH/2,w,bandH);
    c.strokeStyle='rgba(95,214,180,.45)'; c.lineWidth=1;
    c.beginPath(); c.moveTo(0,target-bandH/2); c.lineTo(w,target-bandH/2);
    c.moveTo(0,target+bandH/2); c.lineTo(w,target+bandH/2); c.stroke();
    c.fillStyle='#5fd6b4'; c.font='11px sans-serif'; c.fillText('目标悬停带',10,target-bandH/2-5);
    // 能量环 / 陨石
    for(let i=0;i<eb.obj.length;i++){
      const o=eb.obj[i]; o.x-=(28+i*6)*step;
      if(o.x<-20){ o.x=w+30+i*30; o.y=h*(0.22+((i*29)%50)/100); o.got=false; }
      c.strokeStyle=o.type?'rgba(255,122,122,.7)':'rgba(255,196,107,.8)'; c.lineWidth=2;
      c.beginPath(); c.arc(o.x,o.y,o.r,0,Math.PI*2); c.stroke();
      if(!o.got && Math.hypot(o.x-eb.px,o.y-eb.py)<o.r+14){
        o.got=true; eb.score+=(o.type?-15:25)*eb.mult;
        ebSetStatus(o.type?'避开陨石！调整专注':'收集能量环 +'+Math.round(25*eb.mult));
      }
    }
    // 飞碟本体 + 光束 + 升力尾焰（SEG 三明治贴图 / 经典 UFO 可选）
    const ux=eb.px, uy=eb.py, wobble=Math.sin(eb.t*2)*(1-med/100)*3;
    c.save(); c.translate(ux+wobble,uy);
    c.fillStyle='rgba(95,214,180,.18)'; c.beginPath(); c.moveTo(-10,6); c.lineTo(10,6); c.lineTo(26,46); c.lineTo(-26,46); c.closePath(); c.fill();
    if(ok){ c.fillStyle='rgba(255,196,107,.7)'; c.beginPath(); c.moveTo(-6,8); c.lineTo(6,8); c.lineTo(0,20+Math.sin(eb.t*12)*4); c.fill(); }
    if(eb.ufoSkin==='seg' && EB_UFO_IMG.complete && EB_UFO_IMG.naturalWidth>0){
      const dw=92, dh=34, tilt=Math.sin(eb.t*1.6)*(1-med/100)*0.08;
      c.rotate(tilt);
      c.shadowColor='rgba(180,140,255,.75)'; c.shadowBlur=14;
      c.drawImage(EB_UFO_IMG,-dw/2,-dh/2,dw,dh);
      c.shadowBlur=0;
    } else {
      c.fillStyle='#7fb8ff'; c.beginPath(); c.ellipse(0,0,20,7,0,0,Math.PI*2); c.fill();
      c.fillStyle='#a9d8ff'; c.beginPath(); c.arc(0,-5,9,Math.PI,0); c.fill();
      c.fillStyle='rgba(95,214,180,.9)'; c.beginPath(); c.arc(-8,0,2,0,Math.PI*2); c.arc(0,0,2,0,Math.PI*2); c.arc(8,0,2,0,Math.PI*2); c.fill();
    }
    c.restore();
    // 悬停精度奖励
    if(Math.abs(eb.py-target)<bandH/2){ eb.score+=dt/1000*6*eb.mult; eb.mult=zaClamp(eb.mult+0.01,1,4); }
  }
  // HUD 条：倍率进度
  c.fillStyle='#24414a'; c.fillRect(12,h-14,w-24,5);
  c.fillStyle='#5fd6b4'; c.fillRect(12,h-14,(w-24)*zaClamp((att-eb.thresh+20)/50,0,1),5);
}
function ebTick(now){
  if(!ebCanvas) return;
  ebHUD();
  if(!eb.run) return;
  const dt=eb.last?Math.min(100,now-eb.last):33; eb.last=now; eb.t+=dt/1000;
  eb.left-=dt/1000;
  ebDrawFrame(dt);
  if($('ebLeft')) $('ebLeft').textContent=Math.ceil(Math.max(0,eb.left))+'s';
  if($('ebScore')) $('ebScore').textContent=Math.round(eb.score);
  if($('ebMult')) $('ebMult').textContent='x'+eb.mult;
  if(eb.left<=0) ebStop(true);
}
function ebSurveyRender(){
  const q=$('ebSurvey'); if(!q) return;
  const labels=['昨晚睡眠','当前情绪','自评专注'];
  const keys=['sleep','mood','focus'];
  q.innerHTML='<div style="font-size:12px;color:var(--sub);margin-bottom:6px">训练前分步问卷 · 第 '+(eb.surveyStep+1)+'/3 步</div>'+
    (eb.surveyStep<3?
      '<div style="font-size:14px;margin-bottom:8px">'+labels[eb.surveyStep]+'（1 低 · 5 高）</div>'+
      '<div class="row">'+[1,2,3,4,5].map(v=>'<button class="btn ghost sm" data-eb-s="'+v+'" style="flex:1;'+(eb.survey[keys[eb.surveyStep]]===v?'border-color:var(--accent);color:var(--accent)':'')+'">'+v+'</button>').join('')+'</div>'
      :'<div style="font-size:13px;color:var(--accent)">问卷已完成：睡眠 '+eb.survey.sleep+' · 情绪 '+eb.survey.mood+' · 专注 '+eb.survey.focus+' <button class="btn ghost sm" id="ebSurveyReset" style="margin-left:8px">重填</button></div>');
  q.querySelectorAll('[data-eb-s]').forEach(b=>b.onclick=()=>{
    eb.survey[keys[eb.surveyStep]]=+b.dataset.ebS; eb.surveyStep++; ebSave(); ebSurveyRender();
  });
  const rst=$('ebSurveyReset'); if(rst) rst.onclick=()=>{ eb.surveyStep=0; ebSurveyRender(); };
}
function ebInit(){
  ebCanvas=$('ebGame'); if(!ebCanvas)return;
  ebCtx=ebCanvas.getContext('2d');
  ebLoad(); ebRenderStats(); ebSurveyRender();
  document.querySelectorAll('[data-eb-game]').forEach(b=>b.onclick=()=>{
    document.querySelectorAll('[data-eb-game]').forEach(x=>x.classList.toggle('on',x===b));
    ebStart(b.dataset.ebGame);
  });
  $('ebPlay').onclick=()=>{ if(eb.run) ebStop(true); else ebStart($('ebSel').value||'drone'); };
  $('ebUfoSkin').onchange=e=>{ eb.ufoSkin=e.target.value; };
  function ebSyncSkin(){ const w=$('ebUfoSkinWrap'); if(w) w.style.display=(eb.game==='ufo'||(!eb.run && $('ebSel').value==='ufo'))?'block':'none'; }
  ebSyncSkin();
  document.querySelectorAll('[data-eb-game]').forEach(b=>{ const o=b.onclick; b.onclick=function(){ o(); ebSyncSkin(); }; });
  const prevSel=$('ebSel').onchange;
  $('ebSel').onchange=function(){ if(prevSel) prevSel.apply(this,arguments); ebSyncSkin(); };
  $('ebSel').onchange=e=>{ if(!eb.run){ $('ebGameName').textContent=EB_GAMES[e.target.value].name;
    ebSetStatus(EB_GAMES[e.target.value].hint); } };
  $('ebHudToggle').onclick=()=>{ eb.hudMode=eb.hudMode==='eeg'?'bands':'eeg';
    $('ebHudToggle').textContent=eb.hudMode==='eeg'?'Raw EEG':'Brain Waves'; ebHUD(); };
  const loop=now=>{ try{ ebTick(now); }catch(e){} requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  // 只读/确定性步进测试钩子，供 CDP 模拟信号变化回归（不影响正常玩法）
  window.__ebDebug={
    get:()=>({game:eb.game,run:eb.run,px:eb.px,py:eb.py,vy:eb.vy,score:eb.score,thresh:eb.thresh,
              obj:eb.obj.map(o=>({x:o.x,y:o.y,r:o.r,type:o.type,got:o.got}))}),
    step:(ms,att,med)=>{ if(state.signal==null) state.signal=0;
      if(att!=null) state.attention=att; if(med!=null) state.meditation=med;
      eb.t+=ms/1000; ebDrawFrame(ms); }
  };
  ebHUD(); ebSetStatus(EB_GAMES[$('ebSel').value].hint+'（点击游戏卡片或「开始训练」）');
}
