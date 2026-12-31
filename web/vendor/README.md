# Speech library

The only third-party code in the web app. It is served from this site (no CDN) and runs only inside the
`js/speech-worker.js` and `js/rank-worker.js` workers, which never receive API keys and have no access to the page or to `localStorage`.

The files are not kept in git. `python3 web/tools/vendor.py` downloads them from npm, checks them against pinned
checksums and puts them here. Every deploy does the same. The tests don't need them.

| File | From | Version | License |
|---|---|---|---|
| `transformers.web.min.js` | npm `@huggingface/transformers`, `dist/` | 4.4.0 | Apache-2.0 |
| `ort.webgpu.bundle.min.mjs`, `ort-wasm-simd-threaded.asyncify.{mjs,wasm}` | npm `onnxruntime-web`, `dist/` | 1.31.1 | MIT |

One change: in `transformers.web.min.js`, `from"onnxruntime-web/webgpu"` becomes `from"./ort.webgpu.bundle.min.mjs"`,
because workers can't use import maps. Licence texts: [LICENSES.txt](LICENSES.txt).
