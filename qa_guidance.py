# -*- coding: utf-8 -*-
"""CDP QA：三态声音引导（拿起/放下/松开）+ 6 游戏确定性信号回归。"""
import json, os, subprocess, sys, tempfile, time, urllib.request
import websocket

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
HTML = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "small/assets/brainlink.html")
PORT = 9342
PROFILE = tempfile.mkdtemp(prefix="brainlink_qa_guidance_")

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

    checks = []
    def ck(name, cond, detail=""):
        checks.append((name, bool(cond)))
        print(("PASS " if cond else "FAIL ") + name + (" | " + str(detail) if detail else ""))

    # 基础 DOM
    ck("gd_card_exists", ev("!!document.getElementById('gdCard')"))
    ck("gd_initial_wait", ev("document.getElementById('gdWord').textContent") == "等待脑波")
    # 稳定时间调 1 秒便于确定性回归
    ev("(function(){var e=document.getElementById('gdHold');e.value=1;e.dispatchEvent(new Event('input'));})()")
    ck("gd_hold_set", ev("window.__gdDebug.get().hold") == 1)

    def drive(att, med, sig, rounds=7):
        for _ in range(rounds):
            ev("window.__gdDebug.set(%d,%d,%d)" % (att, med, sig))
            time.sleep(0.22)
        return ev("window.__gdDebug.get()")

    before = ev("window.__gdDebug.get().count")
    g1 = drive(30, 70, 0)
    ck("pickup_on_low_attention", g1["state"] == "pickup" and g1["word"] == "拿起" and g1["count"] > before, g1)
    ck("status_now_live", ev("document.getElementById('statusText').textContent") == "已连接 · 脑波正常")

    g2 = drive(88, 30, 0)
    ck("release_on_high_attention", g2["state"] == "release" and g2["word"] == "放下" and g2["count"] > g1["count"], g2)

    g3 = drive(58, 55, 0)
    ck("loosen_on_balanced", g3["state"] == "loosen" and g3["word"] == "松开" and g3["count"] > g2["count"], g3)

    g4 = drive(58, 55, 200, rounds=2)
    ck("signal_poor_guard", g4["state"] == "signal" and g4["word"] == "调整电极", g4)

    ev("document.getElementById('gdToggle').click()")
    ck("gd_toggle_off", ev("document.getElementById('gdWord').textContent") == "引导已关")
    ev("document.getElementById('gdToggle').click()")
    ck("gd_toggle_on", ev("document.getElementById('gdWord').textContent") == "等待脑波")

    # 6 游戏确定性信号扫描：主角 x 全程在画布内，无 NaN
    for game in ("drone", "balloon", "city", "basket", "island", "ufo"):
        ev("document.querySelector('[data-eb-game=\"%s\"]').click()" % game)
        xs, oks = [], True
        for att, med in ((30, 80), (60, 50), (85, 25), (45, 60)):
            for _ in range(12):
                ev("window.__ebDebug.step(33,%d,%d)" % (att, med))
            d = ev("window.__ebDebug.get()")
            xs.append(round(d["px"], 1))
            if not (0 < d["px"] < 600 and -20 < d["py"] < 500 and d["score"] >= 0):
                oks = False
        ck("game_" + game + "_bounded", oks, xs)

    # 截图实看
    shot = call("Page.captureScreenshot", {"format": "jpeg", "quality": 80})
    if shot.get("result", {}).get("data"):
        out = os.path.join(BASE := os.path.dirname(os.path.abspath(__file__)), "guidance_qa_shot.jpg")
        open(out, "wb").write(__import__("base64").b64decode(shot["result"]["data"]))
        print("SHOT:", out)

    ck("no_js_errors", not errors, errors[:2])
    passed = sum(1 for _, ok in checks if ok)
    print("SUMMARY: %d/%d PASS" % (passed, len(checks)))
    sys.exit(0 if passed == len(checks) else 1)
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
