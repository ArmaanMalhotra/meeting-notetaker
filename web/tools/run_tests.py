#!/usr/bin/env python3
"""Runs web/tests in headless Chrome and prints the results. Exit code 1 on failure.
Usage: python3 web/tools/run_tests.py          a few seconds, with Chrome's virtual clock (no microphone, audio decoding or IndexedDB)
       python3 web/tools/run_tests.py --real   about a minute in real time: everything, with a fake microphone (what CI runs)
Needs Google Chrome or Chromium."""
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

REAL = "--real" in sys.argv
report = threading.Event()
posted = []


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):                                       # the test page sends its results here in --real mode
        posted.append(self.rfile.read(int(self.headers["Content-Length"])).decode())
        self.send_response(204)
        self.end_headers()
        report.set()


handler = functools.partial(Quiet, directory=str(ROOT))
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_address[1]}/web/tests/index.html?{'report' if REAL else 'fast'}"
profile = ROOT / (".chrome-test-profile-real" if REAL else ".chrome-test-profile")
limit = int(os.environ.get("WEB_TEST_TIMEOUT", "240"))
args = [chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--disable-extensions", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required",
        f"--user-data-dir={profile}"]
if REAL:
    browser = subprocess.Popen([*args, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    report.wait(limit)
    browser.terminate()
    browser.wait(20)
    text = posted[0] if posted else f"FAIL: no results after {limit} seconds"
else:
    out = subprocess.run([*args, "--virtual-time-budget=3000000", "--dump-dom", url], capture_output=True, text=True, timeout=limit).stdout
    m = re.search(r'<pre id="results"[^>]*>(.*?)</pre>', out, re.S)
    text = m.group(1) if m else out[-2000:]
    text = text.replace("&gt;", ">").replace("&lt;", "<").replace("&quot;", '"').replace("&amp;", "&")
server.shutdown()
shutil.rmtree(profile, ignore_errors=True)
print(text)
sys.exit(0 if text.startswith("PASS") else 1)
