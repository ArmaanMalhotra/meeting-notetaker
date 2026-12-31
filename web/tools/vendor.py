#!/usr/bin/env python3
"""Downloads the speech library into web/vendor/ (about 29 MB, not kept in git).
The packages come from npm and must match the checksums below, or nothing is written.
Usage: python3 web/tools/vendor.py      The Pages deploy runs this; run it once to try transcription locally."""
import base64
import hashlib
import io
import subprocess
import sys
import tarfile
from pathlib import Path

VENDOR = Path(__file__).resolve().parents[1] / "vendor"
PACKAGES = [
    ("https://registry.npmjs.org/@huggingface/transformers/-/transformers-4.4.0.tgz",
     "QVUBzFXaUDpzPHCCNmSVSEUX/zWByHlJe4R0ci6uQaio0j8DAhHpzLjTESIfL6s5BMyIajmjTpc4YHPndVXOsw==",
     ["transformers.web.min.js"]),
    ("https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.1.tgz",
     "5GeH+bWQ+HxM10z7erGlsWqryrwMbSvm/1tkIsKTT48g0fI19VXVVC435t4t7VsPdSQeS7NmuZPXrQ73k82URw==",
     ["ort.webgpu.bundle.min.mjs", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]),
]
# Workers can't use import maps, so one import is pointed at the file next to it.
PATCH = {"transformers.web.min.js": (b'from"onnxruntime-web/webgpu"', b'from"./ort.webgpu.bundle.min.mjs"')}

files = {}
for url, sha512, names in PACKAGES:
    data = subprocess.run(["curl", "-sSfL", "--retry", "4", "--retry-all-errors", url], check=True, capture_output=True).stdout
    if base64.b64encode(hashlib.sha512(data).digest()).decode() != sha512:
        sys.exit(f"Checksum mismatch, nothing written: {url}")
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        for name in names:
            files[name] = tar.extractfile(f"package/dist/{name}").read()
for name, (old, new) in PATCH.items():
    if files[name].count(old) != 1:
        sys.exit(f"{name}: expected the import to change exactly once")
    files[name] = files[name].replace(old, new)
for name, body in files.items():
    (VENDOR / name).write_bytes(body)
    print(f"{name}  {len(body) / 1e6:.1f} MB")
