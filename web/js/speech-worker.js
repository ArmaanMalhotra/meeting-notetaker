// Runs a speech-to-text model on this device, off the main thread. It imports third-party
// code (web/vendor), like rank-worker.js. It is given audio samples and nothing else: no keys, no notes, no page access.
// Messages in:  {op:"load", model, revision, device, dtype}   {op:"run", id, audio, words, language}
// Messages out: {op:"progress", file, loaded} · {op:"ready"} · {op:"result", id, chunks, text} · {op:"error", id, message}
import { env, pipeline } from "../vendor/transformers.web.min.js";

env.allowLocalModels = false;                       // weights come from huggingface.co and are kept in this browser's cache
env.backends.onnx.wasm.wasmPaths = new URL("../vendor/", import.meta.url).href;
if (self.name) { env.remoteHost = self.name; }      // tests point this at a local copy

let asr = null;

self.onmessage = async ({ data }) => {
  try {
    if (data.op === "load") {
      asr = await pipeline("automatic-speech-recognition", data.model, {
        revision: data.revision, device: data.device, dtype: data.dtype,
        progress_callback: (p) => { if (p.status === "progress") self.postMessage({ op: "progress", file: p.file, loaded: p.loaded }); },
      });
      self.postMessage({ op: "ready" });
    } else if (data.op === "run") {
      const options = { return_timestamps: data.words ? "word" : true };
      if (data.language) options.language = data.language;
      const r = await asr(data.audio, options);
      self.postMessage({ op: "result", id: data.id, text: r.text || "", chunks: (r.chunks || []).map((c) => ({ text: c.text, start: c.timestamp?.[0] ?? null, end: c.timestamp?.[1] ?? null })) });
    }
  } catch (e) { self.postMessage({ op: "error", id: data.id, message: String(e?.message || e) }); }
};
