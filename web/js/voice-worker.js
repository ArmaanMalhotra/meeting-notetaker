// Runs the two small models that tell voices apart on this device, off the main thread. Third-party code (web/vendor),
// so it is kept away from everything else: it gets ten seconds of sound at a time and nothing else, and its network
// access is switched off once the models have loaded, before it is given any sound.
// Messages in:  {op:"load", turns, prints}   {op:"listen", id, audio}      audio: up to 10 s of 16 kHz mono
// Messages out: {op:"progress", file, loaded} · {op:"ready"} · {op:"heard", id, s, e} · {op:"error", id, message}
//   s: who is talking in each of ~590 moments, one digit each (see LOCAL in voices.js)   e: a voice print per person heard
import { AutoFeatureExtractor, AutoModel, AutoModelForAudioFrameClassification, AutoProcessor, env } from "../vendor/transformers.web.min.js";
import { goOffline } from "./offline.js";

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL("../vendor/", import.meta.url).href;
if (self.name) env.remoteHost = self.name;                  // tests point this at a local copy

const RATE = 16000, WINDOW = 10 * RATE;
let turnIn = null, turnModel = null, printIn = null, printModel = null;

async function listen(audio) {
  const x = new Float32Array(WINDOW); x.set(audio.subarray(0, WINDOW));
  const { logits } = await turnModel(await turnIn(x)), [, frames, kinds] = logits.dims, d = logits.data;
  let s = "";
  for (let i = 0; i < frames; i++) { let b = 0; for (let k = 1; k < kinds; k++) if (d[i * kinds + k] > d[i * kinds + b]) b = k; s += b; }
  const e = {}, size = WINDOW / frames;
  for (const who of ["1", "2", "3"]) {                       // only from moments when nobody else is talking
    const parts = []; let n = 0;
    for (let i = 0; i < frames;) {
      if (s[i] !== who) { i++; continue; }
      let j = i; while (s[j] === who) j++;
      const a = Math.round(i * size), b = Math.min(audio.length, Math.round(j * size));
      if ((j - i) * size > 0.25 * RATE && n < 8 * RATE && b > a) { parts.push(audio.subarray(a, b)); n += b - a; }
      i = j;
    }
    if (n < 0.6 * RATE) continue;
    const own = new Float32Array(n); let at = 0;
    for (const p of parts) { own.set(p, at); at += p.length; }
    const r = await printModel(await printIn(own));
    e[who] = { d: n / RATE, v: Array.from((r.last_hidden_state || r.logits || r.embeddings || Object.values(r)[0]).data).slice(-256) };
  }
  return { s, e };
}

self.onmessage = async ({ data }) => {
  try {
    if (data.op === "load") {
      const how = (m) => ({ revision: m.revision, dtype: "q8", device: "wasm", progress_callback: (p) => { if (p.status === "progress") self.postMessage({ op: "progress", file: `${m.repo}/${p.file}`, loaded: p.loaded }); } });
      [turnIn, turnModel, printIn, printModel] = await Promise.all([AutoProcessor.from_pretrained(data.turns.repo, how(data.turns)), AutoModelForAudioFrameClassification.from_pretrained(data.turns.repo, how(data.turns)),
        AutoFeatureExtractor.from_pretrained(data.prints.repo, how(data.prints)), AutoModel.from_pretrained(data.prints.repo, how(data.prints))]);
      await printModel(await printIn(new Float32Array(RATE))); await listen(new Float32Array(RATE));        // the first run sets things up
      goOffline();
      self.postMessage({ op: "ready" });
    } else if (data.op === "listen") self.postMessage({ op: "heard", id: data.id, ...(await listen(data.audio)) });
  } catch (e) { self.postMessage({ op: "error", id: data.id, message: String(e?.message || e) }); }
};
