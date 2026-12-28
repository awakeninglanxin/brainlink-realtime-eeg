"""CDP runtime QA for ZenArt v2 + Excellent Brain training (isolated Chrome profile)."""
import json, os, subprocess, tempfile, time, urllib.request
import websocket

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
HTML = os.path.abspath("small/assets/brainlink.html")
PORT = 9335
PROFILE = tempfile.mkdtemp(prefix="brainlink_qa_upgrade_")

proc = subprocess.Popen([
    CHROME, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-port=%d" % PORT, "--user-data-dir=" + PROFILE,
    "--allow-file-access-from-files", "about:blank"
], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def wait_cdp():
    for _ in range(80):
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d/json" % PORT, timeout=1) as r:
                return json.load(r)
        except Exception:
            time.sleep(0.25)
    raise RuntimeError("CDP not ready")

try:
    page = next(t for t in wait_cdp() if t.get("type") == "page")
    ws = websocket.create_connection(page["webSocketDebuggerUrl"], timeout=20)
    mid = 0
    errors = []

    def call(method, params=None):
        global mid
        mid += 1
        ws.send(json.dumps({"id": mid, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(ws.recv())
            if msg.get("method") == "Runtime.exceptionThrown":
                errors.append("EXCEPTION: " + json.dumps(msg["params"].get("exceptionDetails", {}), ensure_ascii=False)[:400])
            elif msg.get("method") == "Log.entryAdded":
                e = msg["params"]["entry"]
                if e.get("level") == "error":
                    errors.append("CONSOLE: " + e.get("text", "")[:300])
            if msg.get("id") == mid:
                return msg

    def ev(expr):
        r = call("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True})
        if "exceptionDetails" in r.get("result", {}):
            errors.append("EVAL: " + json.dumps(r["result"]["exceptionDetails"], ensure_ascii=False)[:400])
        return r.get("result", {}).get("result", {}).get("value")

    def txt(id_):
        return ev("document.getElementById(%s).textContent" % json.dumps(id_))

    def sig(id_):
        # 采样 64x64 像素均值/方差/校验和，证明画布非空白且各模式不同
        return ev("""(function(){var c=document.getElementById(%s);var x=c.getContext('2d');
          var d=x.getImageData(0,0,c.width,c.height).data;var s=0,s2=0,cs=0,n=0;
          for(var i=0;i<d.length;i+=64){var v=d[i]+d[i+1]+d[i+2];s+=v;s2+=v*v;cs=(cs*31+v)%%99999991;n++;}
          var m=s/n;return [Math.round(m),Math.round(Math.sqrt(Math.max(0,s2/n-m*m))),cs];})()""" % json.dumps(id_))

    call("Runtime.enable"); call("Log.enable"); call("Page.enable")
    call("Page.navigate", {"url": "file:///" + HTML.replace("\\", "/")})
    time.sleep(2.2)

    checks = []
    def ck(name, cond, detail=""):
        checks.append((name, bool(cond)))
        print(("PASS " if cond else "FAIL ") + name + (" | " + str(detail) if detail else ""))

    ck("ZenArt card present", ev("!!document.getElementById('zaCard')"))
    ck("EB card present", ev("!!document.getElementById('ebCard')"))
    ck("5 art modes", ev("document.querySelectorAll('[data-za-mode]').length") == 5)
    ck("3 scenes / 8 seeds", ev("document.querySelectorAll('[data-za-scene]').length") == 3 and
                                ev("document.querySelectorAll('#zaSeed option').length") == 8)
    ck("6 minigames", ev("document.querySelectorAll('[data-eb-game]').length") == 6 and
                        ev("document.querySelectorAll('#ebSel option').length") == 6)

    # 未_connect 时即应有演示画面（修复老师截图全黑问题）
    s0 = sig("art")
    ck("demo canvas non-blank on load", s0[1] > 8 and s0[0] > 20, s0)
    ck("demo tag shown", "演示预览" in txt("zaLiveTag"), txt("zaLiveTag"))

    sigs = {}
    for m in ("phyllotaxis", "tree", "flow", "boids", "mandala"):
        ev("document.querySelector('[data-za-mode=%s]').click(); true" % m)
        time.sleep(0.9)
        sigs[m] = sig("art")
        ck("mode renders: " + m, sigs[m][1] > 5 and sigs[m][0] > 15, sigs[m])
    ck("modes visually distinct", len({v[2] for v in sigs.values()}) == 5, sigs)

    # 场景 / 种子 / 对称 / 滑条敏感度
    ev("document.querySelector('[data-za-mode=phyllotaxis]').click(); true")
    time.sleep(0.4)
    a = sig("art")
    ev("document.querySelector('[data-za-scene=cosmos]').click(); true")
    time.sleep(0.4)
    b = sig("art")
    ck("scene switch changes canvas", a != b, (a, b))
    ev("document.getElementById('zaSeed').value='7'; document.getElementById('zaSeed').dispatchEvent(new Event('change')); true")
    ev("document.getElementById('zaSym').value='12'; document.getElementById('zaSym').dispatchEvent(new Event('change')); true")
    ev("document.getElementById('zaSpeed').value='2.5'; document.getElementById('zaSpeed').dispatchEvent(new Event('input')); true")
    ck("controls responsive", ev("document.getElementById('zaSym').value") == "12" and txt("zaSpeedV") == "2.5×", (ev("document.getElementById('zaSym').value"), txt("zaSpeedV")))
    time.sleep(0.5)
    c = sig("art")
    ck("seed/sym changes canvas", b != c, (b, c))

    # 保存画作 → 画廊缩略图 + localStorage
    ev("document.getElementById('btnSaveArt').click(); true")
    time.sleep(0.4)
    ck("gallery thumbnail saved", ev("document.querySelectorAll('#zaGallery img').length") >= 1 and
                                    ev("(localStorage.getItem('brainlink_zenart_gallery_v2')||'').length") > 1000)

    # Excellent Brain HUD / 频段 / 问卷 / 游戏
    ev("document.getElementById('ebHudToggle').click(); true")
    time.sleep(0.3)
    ck("Brain Waves toggle", txt("ebHudToggle") == "Brain Waves" and ev("document.querySelectorAll('#ebBandWrap div').length") == 8)
    ev("document.querySelector('#ebSurvey [data-eb-s=\"5\"]').click(); true")
    time.sleep(0.2)
    ck("survey step advances", "第 2/3 步" in txt("ebSurvey"), txt("ebSurvey")[:60])

    ev("document.getElementById('ebDur').value='30'; document.querySelector('[data-eb-game=drone]').click(); true")
    time.sleep(1.2)
    gs = sig("ebGame")
    ck("drone game renders", gs[1] > 5 and len(txt("ebMsg") or "") > 4, (gs, txt("ebMsg")))
    ck("score advances", float(txt("ebScore") or 0) > 0, txt("ebScore"))
    ev("document.querySelector('[data-eb-game=ufo]').click(); true")
    time.sleep(1.0)
    us = sig("ebGame")
    ck("UFO lift game renders", us[1] > 5 and "悬浮飞碟" in txt("ebGameName"), (us, txt("ebGameName")))
    ev("document.getElementById('ebUfoSkin').value='classic'; document.getElementById('ebUfoSkin').dispatchEvent(new Event('change')); true")
    time.sleep(0.4)
    classic = sig("ebGame")
    ev("document.getElementById('ebUfoSkin').value='seg'; document.getElementById('ebUfoSkin').dispatchEvent(new Event('change')); true")
    time.sleep(0.6)
    seg = sig("ebGame")
    ck("SEG UFO skin switch changes sprite", ev("document.getElementById('ebUfoSkinWrap').style.display") == "block"
       and classic != seg and seg[1] > 5, (classic, seg))
    ev("document.querySelector('[data-eb-game=basket]').click(); true")
    time.sleep(0.6)
    ck("game switch works", "投篮" in txt("ebGameName"), txt("ebGameName"))
    ev("document.getElementById('ebPlay').click(); true")   # 停止当前未结算局
    time.sleep(0.2)
    ev("document.getElementById('ebPlay').click(); true")   # 开一局 30 秒
    time.sleep(1.2)
    ev("document.getElementById('ebPlay').click(); true")   # 结算入档
    time.sleep(0.3)
    ck("session recorded", txt("ebDone") != "0 次" and "★" in txt("ebMsg"), (txt("ebDone"), txt("ebMsg")))
    ck("no JS errors", not errors, errors[:3])

    print("SUMMARY %d/%d" % (sum(1 for _, ok in checks if ok), len(checks)))
    assert all(ok for _, ok in checks), "QA FAILED"
    assert not errors, "JS ERRORS: %s" % errors[:3]
finally:
    try:
        ws.close()
    except Exception:
        pass
    proc.terminate()
