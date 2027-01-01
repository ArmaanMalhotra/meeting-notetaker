// Who is talking, worked out on this device from the sound alone. Two small models run in voice-worker.js: one hears
// where one person stops and another starts, one turns a voice into a list of numbers. Here the voices are grouped, and
// each line of the transcript gets the person who talks most in it. A line that's shared or unclear gets no name.
// Settings were chosen on two meetings and checked once on four others: docs/ON_DEVICE.md.
export const VOICE_MODELS = {
  turns: { repo: "onnx-community/pyannote-segmentation-3.0", revision: "733a93b6473d019a773298e08cefa686894b1854" },
  prints: { repo: "onnx-community/wespeaker-voxceleb-resnet34-LM", revision: "6a61a1833ff2583aabeba044f5c8221f00b67ceb" },
  bytes: 8.2e6, download: "15 MB",
};
const RATE = 16000, WINDOW = 10, STEP = 0.1;
const LOCAL = ["", "1", "2", "3", "12", "13", "23"];           // what each digit from the first model means
const norm = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** Put voice prints of the same person together. Two people heard in the same ten seconds are never the same person. */
function group(items, same = 0.5) {
  const g = items.map((x) => ({ in: new Set([x.w]), sum: x.v.map((y) => y * x.d), d: x.d }));
  for (const a of g) a.unit = norm(a.sum);
  const clash = (a, b) => { for (const w of a.in) if (b.in.has(w)) return true; return false; }, sim = (a, b) => (clash(a, b) ? -1 : dot(a.unit, b.unit));
  const S = g.map((a, i) => g.map((b, j) => (i < j ? sim(a, b) : -2))), alive = new Set(g.keys());
  for (;;) {
    let bi = -1, bj = -1, best = same;
    for (const i of alive) for (const j of alive) if (i < j && S[i][j] > best) { best = S[i][j]; bi = i; bj = j; }
    if (bi < 0) break;
    const a = g[bi], b = g[bj];
    for (const w of b.in) a.in.add(w);
    a.sum = a.sum.map((x, k) => x + b.sum[k]); a.unit = norm(a.sum); a.d += b.d; alive.delete(bj);
    for (const k of alive) if (k !== bi) S[Math.min(k, bi)][Math.max(k, bi)] = sim(a, g[k]);
  }
  return [...alive].map((i) => g[i]).sort((a, b) => b.d - a.d);
}

/** From what was heard in each stretch ({t: start, s, e}) to how strongly each person is heard at each tenth of a second. */
export function whoWhen(heard, duration) {
  const items = heard.flatMap((w, i) => Object.entries(w.e).map(([k, x]) => ({ w: i, k, d: x.d, v: norm(x.v) })));
  const clear = items.filter((x) => x.d >= 2), groups = group(clear), all = clear.reduce((n, x) => n + x.d, 0);
  // Someone who says a word or two can't be told from noise, so a voice needs some time to count.
  let people = groups.filter((g) => g.d >= Math.max(6, 0.04 * all)); if (!people.length) people = groups.slice(0, 1);
  const name = new Map(), at = Array.from({ length: Math.ceil(duration / STEP) }, () => []);
  if (people.length) for (const x of items) name.set(`${x.w}|${x.k}`, people.map((p, i) => [dot(p.unit, x.v), i]).sort((a, b) => b[0] - a[0])[0][1]);
  heard.forEach((w, i) => {
    for (let f = 0; f < WINDOW / STEP; f++) {
      const k = Math.floor((w.t + (f + 0.5) * STEP) / STEP); if (k >= at.length) break;
      for (const who of LOCAL[+w.s[Math.floor(((f + 0.5) * STEP * w.s.length) / WINDOW)]] || "") { const p = name.get(`${i}|${who}`); if (p != null) at[k].push(p); }
    }
  });
  return { at, count: people.length };
}

/** One person per line, as a number, or null when nobody clearly talks most in it. */
export function labelLines(lines, { at, count }) {
  return lines.map((l) => {
    const a = Math.floor(l.start / STEP), b = Math.max(a + 1, Math.ceil((l.end ?? l.start + 2) / STEP)), sum = new Array(count).fill(0);
    let talk = 0;
    for (let i = a; i < b && i < at.length; i++) { for (const p of at[i]) sum[p]++; if (at[i].length) talk++; }
    const total = sum.reduce((x, y) => x + y, 0), best = sum.indexOf(Math.max(...sum));
    return total && sum[best] / total >= 0.65 && talk * STEP >= 0.3 ? best : null;
  });
}

const aborted = () => new DOMException("Aborted", "AbortError");

/** Owns the worker. Nothing is downloaded until load() is called. */
export class VoiceEngine {
  constructor({ worker } = {}) {
    this.makeWorker = worker || (() => new Worker(new URL("./voice-worker.js", import.meta.url), { type: "module" }));
    this.worker = null; this.loading = null; this.waiting = new Map(); this.next = 1;
  }
  load(onProgress) {
    this.loading ??= new Promise((resolve, reject) => {
      const worker = (this.worker = this.makeWorker()), files = new Map();
      this.fail = (e) => { this.close(); reject(e); };
      worker.onerror = (e) => { e.preventDefault?.(); this.fail(new Error("Telling voices apart couldn't start in this browser.")); };
      worker.onmessage = ({ data }) => {
        if (data.op === "progress") { files.set(data.file, data.loaded || 0); onProgress?.(Math.min(0.99, [...files.values()].reduce((a, b) => a + b, 0) / VOICE_MODELS.bytes)); }
        else if (data.op === "ready") resolve();
        else if (data.op === "error" && data.id == null) this.fail(new Error(/fetch|network|load failed|Could not locate/i.test(data.message) ? "Couldn't download what's needed to tell voices apart. Check your connection and try again." : "Telling voices apart couldn't start on this device."));
        else { const w = this.waiting.get(data.id); this.waiting.delete(data.id); if (data.op === "error") w?.reject(new Error(data.message)); else w?.resolve({ s: data.s, e: data.e }); }
      };
      worker.postMessage({ op: "load", turns: VOICE_MODELS.turns, prints: VOICE_MODELS.prints });
    });
    return this.loading;
  }
  /** Listen to recordings ([{offset, samples}], 16 kHz mono) and say who each line belongs to: {who: [number|null per line], count}. */
  async tellApart(parts, lines, { onDownload, onProgress, signal } = {}) {
    const stop = () => { this.fail?.(aborted()); };
    if (signal?.aborted) throw aborted();
    signal?.addEventListener("abort", stop, { once: true });
    try {
      await this.load(onDownload);
      const todo = parts.flatMap((p) => Array.from({ length: Math.ceil((p.samples.length / RATE - 0.5) / WINDOW) }, (_, k) => ({ p, k }))), heard = [];
      for (const [n, { p, k }] of todo.entries()) {
        const audio = p.samples.slice(k * WINDOW * RATE, (k + 1) * WINDOW * RATE), id = this.next++;
        const r = await new Promise((resolve, reject) => { if (!this.worker) { reject(aborted()); return; } this.waiting.set(id, { resolve, reject }); this.worker.postMessage({ op: "listen", id, audio }, [audio.buffer]); });
        heard.push({ t: p.offset + k * WINDOW, ...r }); onProgress?.((n + 1) / todo.length);
      }
      const end = Math.max(0, ...parts.map((p) => p.offset + p.samples.length / RATE)), map = whoWhen(heard, end);
      return { who: labelLines(lines, map), count: map.count };
    } finally { signal?.removeEventListener("abort", stop); }
  }
  close() { this.worker?.terminate(); for (const w of this.waiting.values()) w.reject(aborted()); this.waiting.clear(); this.worker = null; this.loading = null; }
}
export const voices = new VoiceEngine();
