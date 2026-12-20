#!/usr/bin/env python3
"""Saves headless-Chrome screenshots of the web demo (no keys, offline AI).
Usage: python3 web/tools/screenshot.py OUT.png "?demo=enhanced" [WIDTHxHEIGHT]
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


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_address[1]}/web/index.html{query}{'&' if '?' in query else '?'}nosw"
profile = ROOT / ".chrome-shot-profile"
subprocess.run([chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--hide-scrollbars",
                f"--user-data-dir={profile}", f"--window-size={size.replace('x', ',')}", "--virtual-time-budget=15000",
                f"--screenshot={out}", url], capture_output=True, timeout=90)
server.shutdown()
shutil.rmtree(profile, ignore_errors=True)
print(f"saved {out}" if out.exists() else "screenshot failed")
