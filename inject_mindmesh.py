"""Inject MindMesh module into existing brainlink.html with strict anchor assertions."""
import shutil, os

BASE = os.path.dirname(os.path.abspath(__file__))
HTML = os.path.join(BASE, "small", "assets", "brainlink.html")
BAK = os.path.join(BASE, "brainlink_before_mindmesh.html")
CSS = open(os.path.join(BASE, "mindmesh_style.css"), encoding="utf-8").read()
SEC = open(os.path.join(BASE, "mindmesh_section.html"), encoding="utf-8").read()
JS = open(os.path.join(BASE, "mindmesh_module.js"), encoding="utf-8").read()

if not os.path.exists(BAK):
    shutil.copy2(HTML, BAK)
    print("BACKUP", BAK)
src = open(BAK, encoding="utf-8").read()

def rep(s, old, new, label):
    n = s.count(old)
    assert n == 1, f"anchor {label} matched {n} times (expected 1)"
    print("ANCHOR OK", label)
    return s.replace(old, new, 1)

# 1. CSS
src = rep(src,
    "footer{text-align:center;font-size:11px;color:#5d7b80;margin:18px 0 4px;line-height:1.8}\n</style>",
    "footer{text-align:center;font-size:11px;color:#5d7b80;margin:18px 0 4px;line-height:1.8}\n" + CSS + "</style>",
    "css")

# 2. HTML section
src = rep(src,
    '\n<div class="card" style="margin-top:12px">\n  <details>',
    "\n" + SEC + '\n<div class="card" style="margin-top:12px">\n  <details>',
    "section")

# 3. render hook
src = rep(src,
    "  updateBD();\n}",
    "  updateBD();\n  if(typeof mmRender==='function') mmRender();\n}",
    "render_hook")

# 4. 80ms tick hook
src = rep(src,
    "setInterval(()=>{ drawWave();\n  const now=Date.now(), dt=(now-lastRate)/1000;",
    "setInterval(()=>{ drawWave();\n  if(typeof mmTick==='function') mmTick();\n  const now=Date.now(), dt=(now-lastRate)/1000;",
    "tick_hook")

# 5. JS module before final render()
src = rep(src,
    "\nrender();\n})();",
    "\n" + JS + "\nrender();\n})();",
    "js_module")

assert "mmCard" in src and "function mmStartRec" in src and "mmRender();" in src
open(HTML, "w", encoding="utf-8", newline="\n").write(src)
print("INJECTED", HTML, "bytes", os.path.getsize(HTML), "chars", len(src))
