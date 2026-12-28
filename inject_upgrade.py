"""Inject ZenArt v2 + Excellent Brain training into brainlink.html with strict anchor assertions."""
import os, shutil

BASE = os.path.dirname(os.path.abspath(__file__))
HTML = os.path.join(BASE, "small", "assets", "brainlink.html")
BAK = os.path.join(BASE, "brainlink_before_upgrade.html")
CSS = open(os.path.join(BASE, "zen_art_style.css"), encoding="utf-8").read()
SEC = open(os.path.join(BASE, "zen_art_section.html"), encoding="utf-8").read()
ZA_JS = open(os.path.join(BASE, "zen_art_engine.js"), encoding="utf-8").read()
EB_JS = open(os.path.join(BASE, "eb_training_module.js"), encoding="utf-8").read()
UFO_B64 = open(os.path.join(BASE, "seg_ufo_b64.txt"), encoding="utf-8").read().strip()
assert "__EB_UFO_B64__" in EB_JS
EB_JS = EB_JS.replace("__EB_UFO_B64__", "data:image/webp;base64," + UFO_B64)

if not os.path.exists(BAK):
    shutil.copy2(HTML, BAK)
    print("BACKUP", BAK)
src = open(BAK, encoding="utf-8").read()

def rep(s, old, new, label):
    n = s.count(old)
    assert n == 1, "anchor %s matched %d times (expected 1)" % (label, n)
    print("ANCHOR OK", label)
    return s.replace(old, new, 1)

OLD_CARD = """<div class="card">
  <div class="between" style="margin-bottom:8px"><b style="font-size:13px">脑波作画 · 禅定花园</b><button class="btn ghost sm" id="btnSaveArt">保存画作</button></div>
  <canvas id="art" width="600" height="420" style="width:100%;height:auto;border-radius:12px;background:#0d1a20"></canvas>
  <div class="hint" style="margin-top:6px">花朵随放松度、专注度与 8 频段能量实时生长；每次连接开一幅新画卷，不上传任何数据。</div>
</div>"""

OLD_PAINT = """function paintArt(){
  const w=art.width,h=art.height;
  const att=state.attention!=null?state.attention:50, med=state.meditation!=null?state.meditation:50;
  const bands=state.bands, hue=(180+(med-att)*1.6+360)%360;
  ax.save();
  ax.globalAlpha=0.14; ax.fillStyle='#0d1a20'; ax.fillRect(0,0,w,h);
  ax.globalAlpha=0.6; ax.translate(w/2,h/2); ax.rotate(bd.petal*0.025);
  const base=Math.min(w,h)*0.15;
  for(let i=0;i<8;i++){
    const e=bands?bands[i]:3000;
    const len=base+Math.min(125,Math.log10(e+1)*28);
    const a=i*Math.PI*2/8+(att-50)*0.004;
    ax.save(); ax.rotate(a); ax.beginPath(); ax.moveTo(0,0);
    ax.bezierCurveTo(len*.35,-len*.28,len*.8,-len*.18,len,0);
    ax.bezierCurveTo(len*.8,len*.18,len*.35,len*.28,0,0);
    ax.fillStyle='hsla('+((hue+i*14)%360)+',65%,'+(48+med*.18)+'%,.30)'; ax.fill();
    ax.strokeStyle='hsla('+((hue+i*14)%360)+',80%,72%,.28)'; ax.lineWidth=1; ax.stroke();
    ax.restore();
  }
  ax.beginPath(); ax.arc(0,0,9+med*.12,0,Math.PI*2);
  ax.fillStyle='hsla('+((hue+40)%360)+',80%,72%,.5)'; ax.fill();
  ax.restore(); bd.petal++;
}"""

src = rep(src, OLD_CARD, SEC, "zen_card")
src = rep(src, "\n</style>", "\n" + CSS + "</style>", "css")
src = rep(src, "const art=$('art'), ax=art.getContext('2d');\n" + OLD_PAINT,
          "/* legacy paintArt retired: replaced by ZenArt v2 engine */", "legacy_paint")
src = rep(src, "  if(state.attention!=null||state.bands) paintArt();",
          "  if(typeof zaOnData==='function') zaOnData();", "data_hook")
src = rep(src, "$('btnSaveArt').addEventListener('click',()=>{\n  try{ const a=document.createElement('a'); a.href=art.toDataURL('image/png'); a.download='brainlink_zen_art.png'; a.click(); }catch(e){}\n});",
          "/* btnSaveArt bound in zaInit() */", "legacy_save")
src = rep(src, "\nrender();\n})();",
          "\n" + ZA_JS + "\n" + EB_JS + "\nzaInit(); ebInit();\nrender();\n})();", "js_modules")

for marker in ("zaPhyllotaxis", "zaBoids", "zaMandala", "ebDrawFrame", "zaInit(); ebInit();", "btnSaveArt"):
    assert marker in src, "missing marker " + marker
assert "paintArt()" not in src, "legacy paintArt still referenced"
open(HTML, "w", encoding="utf-8", newline="\n").write(src)
print("INJECTED", HTML, "bytes", os.path.getsize(HTML), "chars", len(src))
