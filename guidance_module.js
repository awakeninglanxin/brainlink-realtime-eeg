/* ===== 三态用功引导：拿起 / 放下 / 松开（声音 + 中文语音 + 大字幕） ===== */
const GD_WORDS = {
  pickup:  { word:'拿起', desc:'需要更专注一些 · 把注意力轻轻收回来', speak:'拿起，需要更专注一些' },
  release: { word:'放下', desc:'有点紧绷 · 放轻一点，让身心松下来', speak:'放下，放轻放松一点' },
  loosen:  { word:'松开', desc:'专注与放松到位 · 松开用力，保持自然', speak:'松开，状态到位，保持自然' },
  wait:    { word:'等待脑波', desc:'连接脑环并收到有效脑波后，按专注 / 放松自动提示', speak:'' },
  signal:  { word:'调整电极', desc:'POOR_SIGNAL ≥ 100：重新贴合前额 Fp1 与耳部参考电极', speak:'' },
  off:     { word:'引导已关', desc:'点右上「引导：开」重新启用声音提示', speak:'' }
};
const gd = {
  enabled:true, state:'wait', cand:'wait', candSince:0,
  lastSpoken:0, count:0, lo:45, hi:65, hold:2, voice:'both', ctx:null
};
function gdCtx(){
  if(!gd.ctx){ try{ gd.ctx=new (window.AudioContext||window.webkitAudioContext)(); }catch(e){ return null; } }
  if(gd.ctx.state==='suspended'){ try{ gd.ctx.resume(); }catch(e){} }
  return gd.ctx;
}
function gdUnlock(){ gdCtx(); }
function gdTone(kind){
  if(gd.voice==='speech') return;
  const c=gdCtx(); if(!c) return;
  const seq = kind==='pickup'  ? [[523.25,0,.16],[783.99,.18,.22]]   // 上行：提起专注
            : kind==='release' ? [[783.99,0,.16],[523.25,.18,.22]]   // 下行：放下用力
            : [[659.25,0,.36]];                                      // 柔和单音：松开保持
  const now=c.currentTime;
  seq.forEach(([f,delay,dur])=>{
    const o=c.createOscillator(), g=c.createGain();
    o.type=(kind==='loosen')?'sine':'triangle';
    o.frequency.setValueAtTime(f,now+delay);
    g.gain.setValueAtTime(.0001,now+delay);
    g.gain.exponentialRampToValueAtTime(.16,now+delay+.02);
    g.gain.exponentialRampToValueAtTime(.0001,now+delay+dur);
    o.connect(g); g.connect(c.destination);
    o.start(now+delay); o.stop(now+delay+dur+.03);
  });
}
function gdSpeak(kind){
  if(gd.voice==='tone' || !GD_WORDS[kind].speak) return;
  if(!('speechSynthesis' in window)) return;
  try{
    window.speechSynthesis.cancel();
    const u=new SpeechSynthesisUtterance(GD_WORDS[kind].speak);
    u.lang='zh-CN'; u.rate=.95; u.volume=.9;
    window.speechSynthesis.speak(u);
  }catch(e){}
}
function gdAnnounce(kind){ gdTone(kind); gdSpeak(kind); }
function gdShow(kind, speak){
  const w=GD_WORDS[kind]||GD_WORDS.wait;
  const st=$('gdStage'); if(st) st.dataset.state=kind;
  const wd=$('gdWord'); if(wd) wd.textContent=w.word;
  const ds=$('gdDesc'); if(ds) ds.textContent=w.desc;
  if(speak){ gd.count++; gdAnnounce(kind); }
  const ct=$('gdCount'); if(ct) ct.textContent='已播报 '+gd.count+' 次';
}
function gdDecide(){
  const att=state.attention, med=state.meditation, sig=state.signal;
  if(sig!=null && sig>=100) return 'signal';
  if(att==null || med==null) return 'wait';
  if(att<gd.lo || (med-att)>=18) return 'pickup';    // 专注不足 / 放松占优 → 拿起（更专注）
  if(att>gd.hi || (att-med)>=25) return 'release';   // 过度紧绷 / 专注过高 → 放下（放轻）
  return 'loosen';                                   // 双者到位 → 松开（保持自然）
}
function gdOnData(){
  const att=state.attention, med=state.meditation, sig=state.signal;
  const meta=$('gdMeta');
  if(meta) meta.textContent='专注 '+(att==null?'--':att)+' · 放松 '+(med==null?'--':med)+' · 信号 '+(sig==null?'--':sig);
  // 状态文案同步：修正「已连接 · 等待脑波」静态挂起
  if(att!=null && $('statusText') && $('statusText').textContent==='已连接 · 等待脑波')
    $('statusText').textContent='已连接 · 脑波正常';
  if(!gd.enabled) return;
  const target=gdDecide(), now=Date.now();
  if(target==='wait' || target==='signal'){
    if(gd.state!==target){ gd.state=target; gd.cand=target; gdShow(target,false); }
    return;
  }
  if(target!==gd.cand){ gd.cand=target; gd.candSince=now; }
  if(target===gd.state) return;
  if(now-gd.candSince < gd.hold*1000) return;
  if(now-gd.lastSpoken < 1200) return;
  gd.state=target; gd.lastSpoken=now; gdShow(target,true);
}
function gdInit(){
  const t=$('gdToggle');
  if(t) t.onclick=()=>{
    gd.enabled=!gd.enabled;
    t.textContent=gd.enabled?'引导：开':'引导：关';
    if(gd.enabled){ gdUnlock(); gd.state='wait'; gd.cand='wait'; gd.candSince=Date.now(); gdShow('wait',false); }
    else { gdShow('off',false); }
  };
  const lo=$('gdLo'), hi=$('gdHi'), hold=$('gdHold'), voice=$('gdVoice');
  if(lo) lo.oninput=e=>{ gd.lo=+e.target.value; $('gdLoV').textContent=gd.lo; };
  if(hi) hi.oninput=e=>{ gd.hi=+e.target.value; $('gdHiV').textContent=gd.hi; };
  if(hold) hold.oninput=e=>{ gd.hold=+e.target.value; $('gdHoldV').textContent=gd.hold; };
  if(voice) voice.onchange=e=>{ gd.voice=e.target.value; };
  document.addEventListener('pointerdown',gdUnlock,{once:true});
  // 确定性信号测试钩子，供 CDP 回归验证三态与播报计数
  window.__gdDebug={
    set:(att,med,sig)=>{ if(att!=null) state.attention=att;
      if(med!=null) state.meditation=med; if(sig!=null) state.signal=sig;
      $('statusText').textContent='已连接 · 等待脑波'; render(); },
    get:()=>({enabled:gd.enabled,state:gd.state,cand:gd.cand,count:gd.count,
              lo:gd.lo,hi:gd.hi,hold:gd.hold,voice:gd.voice,word:$('gdWord').textContent})
  };
  gdShow('wait',false);
}
