# -*- coding: utf-8 -*-
"""CDP 模拟演示信号变化，取证无人机是否出框（纯 DOM/像素断言，不访问 IIFE 内部变量）。"""
import json, os, subprocess, sys, tempfile, time, urllib.request
import websocket

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
HTML = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "small/assets/brainlink.html")
PORT = 9341
PROFILE = tempfile.mkdtemp(prefix="brainlink_qa_drone_")
DUR = float(sys.argv[2]) if len(sys.argv) > 2 else 10.0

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
                errors.append("EXCEPTION: " + json.dumps(msg["params"].get("exceptionDetails", {}), ensure_ascii=False)[:300])
            elif msg.get("method") == "Log.entryAdded" and msg["params"]["entry"].get("level") == "error":
                errors.append("CONSOLE: " + msg["params"]["entry"].get("text", "")[:300])
            if msg.get("id") == mid:
                return msg

    def ev(expr):
        r = call("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True})
        if "exceptionDetails" in r.get("result", {}):
            errors.append("EVAL: " + json.dumps(r["result"]["exceptionDetails"], ensure_ascii=False)[:300])
        return r.get("result", {}).get("result", {}).get("value")

    call("Runtime.enable"); call("Log.enable"); call("Page.enable")
    call("Page.navigate", {"url": "file:///" + HTML.replace("\\", "/")})
    time.sleep(2.0)
    ev("document.getElementById('btnDemo').click()")
    ev("document.querySelector('[data-eb-game=\"drone\"]').click()")
    time.sleep(0.3)

    SAMPLE = """(function(){
      var c=document.getElementById('ebGame'), x=c.getContext('2d');
      var d=x.getImageData(0,0,c.width,c.height).data;
      var sx=0,sy=0,n=0, ox=0,oy=0,on=0;
      for(var y=0;y<c.height;y++) for(var X=0;X<c.width;X++){
        var i=(y*c.width+X)*4, r=d[i],g=d[i+1],b=d[i+2];
        // 无人机纯蓝 #7fb8ff (127,184,255)
        if(Math.abs(r-127)<14 && Math.abs(g-184)<14 && Math.abs(b-255)<14){ sx+=X; sy+=y; n++; }
        // 障碍物绿/红圆（不含背景与 HUD）
        if((g>140 && b>130 && r<120) || (r>190 && g<140 && b<140)){ ox+=X; oy+=y; on++; }
      }
      return {w:c.width,h:c.height,ux:n?sx/n:null,uy:n?sy/n:null,upx:n,
              ox:on?ox/on:null,opx:on,
              att:+(document.getElementById('ebAttNum').textContent||0),
              med:+(document.getElementById('ebMedNum').textContent||0),
              score:+(document.getElementById('ebScore').textContent||0)};
    })()"""

    t0 = time.time(); samples = []
    while time.time() - t0 < DUR:
        s = ev(SAMPLE)
        s["t"] = round(time.time() - t0, 1)
        samples.append(s)
        time.sleep(0.5)

    w = samples[0]["w"]
    visible = [s for s in samples if s["ux"] is not None]
    max_ux = max((s["ux"] for s in visible), default=None)
    min_ux = min((s["ux"] for s in visible), default=None)
    lost = [s["t"] for s in samples if s["ux"] is None or s["ux"] > w - 40]
    xs = [round(s["ux"], 1) if s["ux"] is not None else None for s in samples]
    oxs = [round(s["ox"], 1) if s["ox"] is not None else None for s in samples]
    print("SAMPLES:", len(samples), "canvas_w=", w, "visible_frames=", len(visible))
    print("UAV_X:", xs)
    print("OBJ_X:", oxs)
    print("ATT :", [s["att"] for s in samples])
    print("MED :", [s["med"] for s in samples])
    print("SCORE:", [s["score"] for s in samples])
    print("UAV_X range:", min_ux, "->", max_ux, "lost_frames:", lost[:5], "count=", len(lost))
    print("ERRORS:", errors[:3])
    # 判据：无人机全程可见、不贴右边界、横向漂移 < 60px（横版跑酷主角应固定左侧）
    drift = (max_ux - min_ux) if (min_ux is not None and max_ux is not None) else 9999
    ok = (len(lost) == 0) and (len(visible) >= len(samples) * 0.8) and (drift < 60) and not errors
    print("RESULT:", "PASS" if ok else "FAIL", "| drift=", round(drift, 1))
    sys.exit(0 if ok else 1)
finally:
    try:
        call("Browser.close")
    except Exception:
        pass
    try:
        ws.close()
    except Exception:
        pass
    proc.terminate()
