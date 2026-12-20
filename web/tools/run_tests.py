#!/usr/bin/env python3
"""Runs web/tests in headless Chrome and prints the results. Exit code 1 on failure.
Usage: python3 web/tools/run_tests.py   (needs Google Chrome or Chromium)"""
import functools
import http.server
import os
import re
import shutil
import subprocess
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CANDIDATES = [os.environ.get("CHROME", ""), "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
              shutil.which("google-chrome") or "", shutil.which("chromium") or "", shutil.which("chromium-browser") or ""]
chrome = next((c for c in CANDIDATES if c and Path(c).exists()), None)
if not chrome:
    sys.exit("Chrome not found (set CHROME=/path/to/chrome)")

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


handler = functools.partial(Quiet, directory=str(ROOT))
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_address[1]}/web/tests/index.html"
out = subprocess.run([chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--disable-extensions", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required",
                      f"--user-data-dir={ROOT / '.chrome-test-profile'}", "--virtual-time-budget=3000000", "--dump-dom", url],
                     capture_output=True, text=True, timeout=int(os.environ.get("WEB_TEST_TIMEOUT", "180"))).stdout
server.shutdown()
shutil.rmtree(ROOT / ".chrome-test-profile", ignore_errors=True)
m = re.search(r'<pre id="results"[^>]*>(.*?)</pre>', out, re.S)
text = m.group(1) if m else out[-2000:]
text = text.replace("&gt;", ">").replace("&lt;", "<").replace("&quot;", '"').replace("&amp;", "&")
print(text)
sys.exit(0 if text.startswith("PASS") else 1)
