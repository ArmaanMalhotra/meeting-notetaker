// Runs the small ranking model behind Ask on this device, off the main thread. Third-party code (web/vendor) again,
// so it is kept away from everything else: it gets the question and the transcript lines, never keys or notes, and its
// network access is switched off once the model has loaded, before it is given any text.
// Messages in:  {op:"load", model, revision}   {op:"rank", id, question, passages}
// Messages out: {op:"progress", file, loaded} · {op:"ready"} · {op:"scores", id, scores} · {op:"error", id, message}
import { AutoModelForSequenceClassification, AutoTokenizer, env } from "../vendor/transformers.web.min.js";

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL("../vendor/", import.meta.url).href;
if (self.name) env.remoteHost = self.name;                  // tests point this at a local copy

let tokenizer = null, model = null;

function goOffline() {
  const no = () => { throw new Error("This worker is offline."); };
  for (const k of ["fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebTransport", "EventSource", "importScripts", "BroadcastChannel", "Worker"]) {
    if (k in self) Object.defineProperty(self, k, { value: no, writable: false, configurable: false });
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.op === "load") {
      const options = { revision: data.revision, dtype: "q8", device: "wasm", progress_callback: (p) => { if (p.status === "progress") self.postMessage({ op: "progress", file: p.file, loaded: p.loaded }); } };
      [tokenizer, model] = await Promise.all([AutoTokenizer.from_pretrained(data.model, options), AutoModelForSequenceClassification.from_pretrained(data.model, options)]);
      await model(tokenizer(["ready?"], { text_pair: ["Ready."] }));        // the first run sets things up
      goOffline();
      self.postMessage({ op: "ready" });
    } else if (data.op === "rank") {
      // Similar lengths together, so short lines aren't padded to the longest one.
      const order = data.passages.map((p, i) => [p.length, i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]), scores = new Array(order.length);
      for (let k = 0; k < order.length; k += 16) {
        const some = order.slice(k, k + 16);
        const { logits } = await model(tokenizer(some.map(() => data.question), { text_pair: some.map((i) => data.passages[i]), padding: true, truncation: true, max_length: 256 }));
        some.forEach((i, j) => { scores[i] = logits.data[j]; });
      }
      self.postMessage({ op: "scores", id: data.id, scores });
    }
  } catch (e) { self.postMessage({ op: "error", id: data.id, message: String(e?.message || e) }); }
};
