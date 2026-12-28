# -*- coding: utf-8 -*-
"""增量注入三态声音引导 + 修复后的 Excellent Brain 游戏物理（严格锚点断言）。"""
import os, shutil

BASE = os.path.dirname(os.path.abspath(__file__))
HTML = os.path.join(BASE, "small", "assets", "brainlink.html")
BAK = os.path.join(BASE, "brainlink_before_guidance.html")
CSS = open(os.path.join(BASE, "guidance_style.css"), encoding="utf-8").read()
SEC = open(os.path.join(BASE, "guidance_section.html"), encoding="utf-8").read()
GD_JS = open(os.path.join(BASE, "guidance_module.js"), encoding="utf-8").read()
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

# 1) 用修复后的 EB 模块替换整段（含内嵌 SEG 飞碟 base64）
EB_START = "/* ===== 专注训练模块"
EB_END = "\nzaInit(); ebInit();"
i = src.find(EB_START)
assert i > 0 and src.find(EB_START, i + 1) < 0, "EB start anchor not unique"
j = src.find(EB_END, i)
assert j > i and src.find(EB_END, j + 1) < 0, "EB end anchor not unique"
old_eb = src[i:j]
assert "ebDrawFrame" in old_eb and "EB_UFO_SRC" in old_eb, "old EB segment unexpected"
src = src[:i] + EB_JS.rstrip("\n") + src[j:]
print("EB MODULE REPLACED: old=%d chars new=%d chars" % (len(old_eb), len(EB_JS)))

# 2) 注入引导卡片 / CSS / 数据钩子 / 模块 JS
src = rep(src, "\n<div class=\"card guide\" id=\"guide\">",
          "\n" + SEC + "\n<div class=\"card guide\" id=\"guide\">", "gd_section")
src = rep(src, "\n</style>", "\n" + CSS + "</style>", "gd_css")
src = rep(src, "  if(typeof mmRender==='function') mmRender();\n",
          "  if(typeof mmRender==='function') mmRender();\n  if(typeof gdOnData==='function') gdOnData();\n",
          "gd_data_hook")
src = rep(src, "zaInit(); ebInit();\nrender();\n})();",
          "\n" + GD_JS + "\nzaInit(); ebInit(); gdInit();\nrender();\n})();",
          "gd_js")

for marker in ("gdDecide", "gdAnnounce", "gdOnData", "gdInit", "gdStage", "window.__ebDebug",
               "eb.drawObj", "ebSpeed", "data-eb-game"):
    assert marker in src, "missing marker " + marker
assert "eb.px+=speed*42*step" not in src, "drone unbounded px still present"
assert "eb.px+=speed*95*step" not in src, "island unbounded px still present"
open(HTML, "w", encoding="utf-8", newline="\n").write(src)
print("INJECTED", HTML, "bytes", os.path.getsize(HTML), "chars", len(src))
