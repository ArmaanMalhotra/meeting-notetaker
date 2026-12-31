// The small language model that helps Ask find the right moment when a question is worded differently from what was
// said. It only scores transcript lines, so it can't make anything up. Downloaded once, then kept by the browser;
// Ask works without it, just less well. Measured in docs/ON_DEVICE.md.
export const RANK_MODEL = { repo: "Xenova/ms-marco-MiniLM-L-6-v2", revision: "a09144355adeed5f58c8ed011d209bf8ee5a1fec", bytes: 23.9e6, download: "31 MB" };

/** Which lines are worth scoring in a long meeting: the ones that share words with the question, spread out with their neighbours. */
export function shortlist(count, hints, max) {
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const picked = new Set();
  for (const i of hints) { for (let d = -2; d <= 4; d++) if (i + d >= 0 && i + d < count && picked.size < max) picked.add(i + d); if (picked.size >= max) break; }
  return [...picked].sort((a, b) => a - b);
}

export class Ranker {
  constructor({ worker } = {}) {
    this.makeWorker = worker || (() => new Worker(new URL("./rank-worker.js", import.meta.url), { type: "module" }));
    this.worker = null; this.loading = null; this.ready = false; this.waiting = new Map(); this.next = 1; this.share = 0;
  }

  /** Can this browser run it at all? */
  get possible() { return typeof Worker !== "undefined" && typeof WebAssembly !== "undefined"; }

  /** Download (once) and start. Calling it again returns the same promise; after a failure it tries again. */
  load(onProgress) {
    this.onProgress = onProgress || this.onProgress;
    this.loading ??= new Promise((resolve, reject) => {
      const worker = (this.worker = this.makeWorker()), files = new Map();
      const fail = (e) => { this.close(); reject(e); };
      worker.onerror = (e) => { e.preventDefault?.(); fail(new Error("couldn't start")); };
      worker.onmessage = ({ data }) => {
        if (data.op === "progress") { files.set(data.file, data.loaded || 0); this.share = Math.min(0.99, [...files.values()].reduce((a, b) => a + b, 0) / RANK_MODEL.bytes); this.onProgress?.(this.share); }
        else if (data.op === "ready") { this.ready = true; resolve(); }
        else if (data.op === "error" && data.id == null) fail(new Error(data.message));
        else { const w = this.waiting.get(data.id); this.waiting.delete(data.id); if (data.op === "error") w?.reject(new Error(data.message)); else w?.resolve(data.scores); }
      };
      worker.postMessage({ op: "load", model: RANK_MODEL.repo, revision: RANK_MODEL.revision });
    });
    return this.loading;
  }

  /** Lines it can score in about three seconds on this device. */
  get room() { return Math.max(24, Math.min(240, Math.floor(3000 / (2 * (this.pace || 35))))); }

  /** How well each line answers the question: [on its own, with the line before] per line, null for lines not scored. */
  async relevance(question, segments, { hints = [], max = this.room } = {}) {
    if (!this.ready || !segments.length) return null;
    const some = shortlist(segments.length, hints, max), text = (i) => (segments[i].text || "").slice(0, 600);
    // A word or two ("Yes.") means nothing alone, so that line is only read together with the one before.
    const alone = some.filter((i) => text(i).split(/\s+/).length > 2), passages = [...alone.map(text), ...some.map((i) => (i ? `${text(i - 1)} ` : "") + text(i))], t = performance.now();
    const scores = await new Promise((resolve, reject) => { const id = this.next++; this.waiting.set(id, { resolve, reject }); this.worker.postMessage({ op: "rank", id, question, passages }); });
    const out = segments.map(() => null);
    this.pace = (performance.now() - t) / passages.length;
    some.forEach((i, k) => { out[i] = [-11, scores[alone.length + k]]; });
    alone.forEach((i, k) => { out[i][0] = scores[k]; });
    return out;
  }

  close() {
    this.worker?.terminate();
    for (const w of this.waiting.values()) w.reject(new Error("closed"));
    this.waiting.clear(); this.worker = null; this.loading = null; this.ready = false; this.share = 0;
  }
}

export const ranker = new Ranker();
