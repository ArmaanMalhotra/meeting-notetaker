#!/usr/bin/env python3
"""Saves headless-Chrome screenshots of the web demo (no keys, offline AI).
Usage: python3 web/tools/screenshot.py OUT.png "?demo=enhanced" [WIDTHxHEIGHT]
Phone sizes (e.g. 390x844) are rendered in an iframe of that width, since headless Chrome windows are at least 500 px.
Examples: "?demo=enhanced", "?demo=transcript", "?demo=consent", "?demo=actions" (see app.js demo hooks)."""
import functools
import http.server
import os
import shutil
import subprocess
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CANDIDATES = [os.environ.get("CHROME", ""), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
              shutil.which("google-chrome") or "", shutil.which("chromium") or ""]
chrome = next((c for c in CANDIDATES if c and Path(c).exists()), None)
if not chrome or len(sys.argv) < 3:
    sys.exit(__doc__)
out, query = Path(sys.argv[1]).resolve(), sys.argv[2]
size = sys.argv[3] if len(sys.argv) > 3 else "1280x860"


MIN_WINDOW = 500   # headless Chrome won't make a window narrower than this


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        # Phone sizes: show the app in an iframe of the exact width, then crop (see below).
        if self.path.startswith("/__frame"):
            w, h, src = FRAME
            body = (f'<!doctype html><body style="margin:0;background:#000"><iframe src="{src}" '
                    f'style="width:{w}px;height:{h}px;border:0;display:block;margin:0 auto"></iframe></body>').encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_address[1]}"
url = f"{base}/web/index.html{query}{'&' if '?' in query else '?'}nosw"
width, height = (int(x) for x in size.split("x"))
narrow = width < MIN_WINDOW
FRAME = (width, height, url)
profile = ROOT / ".chrome-shot-profile"
subprocess.run([chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--hide-scrollbars",
                f"--user-data-dir={profile}", f"--window-size={max(width, MIN_WINDOW)},{height}", "--virtual-time-budget=15000",
                f"--screenshot={out}", f"{base}/__frame" if narrow else url], capture_output=True, timeout=90)
server.shutdown()
if narrow and out.exists():   # sips crops around the centre, where the iframe is (macOS; elsewhere it stays 500 px wide)
    subprocess.run(["sips", "-c", str(height), str(width), str(out)], capture_output=True)
shutil.rmtree(profile, ignore_errors=True)
print(f"saved {out}" if out.exists() else "screenshot failed")
