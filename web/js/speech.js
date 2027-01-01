// Speech-to-text on this device: no key, and the audio never leaves the browser. The model is downloaded
// once (from huggingface.co) and kept by the browser. The model itself runs in speech-worker.js.
//
// Picked by measurement (see docs/ON_DEVICE.md): the larger model needs a graphics chip the browser can use
// (WebGPU); the smaller ones run on any device's processor.
const MB = 1e6;
export const SPEECH_MODELS = {
  accurate: { id: "accurate", label: "Best accuracy", size: 385 * MB, repo: "onnx-community/cohere-transcribe-2.0-nano-ONNX", revision: "772ddbc4c50b683b944afd58dc48e1bbc9040797", device: "webgpu", dtype: "q4f16", words: true,
    credit: "Cohere Transcribe 2 Nano", languages: ["en", "fr", "de", "it", "es", "pt", "el", "nl", "pl", "zh", "ja", "ko", "vi", "ar"] },
  small: { id: "small", label: "Smaller download", size: 88 * MB, repo: "onnx-community/whisper-base_timestamped", revision: "608c49e61301901684bc36cac8f74b95ff6b5a8e", device: "wasm", dtype: "q8", words: false, credit: "OpenAI Whisper base" },
  tiny: { id: "tiny", label: "Smallest download", size: 52 * MB, repo: "onnx-community/whisper-tiny_timestamped", revision: "517244293732ee2d58139af5814231b7e6830a0d", device: "wasm", dtype: "q8", words: false, credit: "OpenAI Whisper tiny" },
};
export const RATE = 16000;

export const isPhone = () => /iPhone|iPod|Android.*Mobile/i.test(navigator.userAgent) || (/iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let gpu = null;
/** Can the browser use the graphics chip, with the half-precision maths the model needs? */
export function hasGpu() {
  gpu ??= (async () => { try { return !!(await navigator.gpu?.requestAdapter())?.features.has("shader-f16"); } catch { return false; } })();
  return gpu;
}

/** Models this device can run for this language, best first. */
export async function speechChoices(language = "") {
  if (typeof Worker === "undefined" || typeof WebAssembly === "undefined") return [];
  if (isPhone()) return [SPEECH_MODELS.tiny, { ...SPEECH_MODELS.small, label: "More accurate" }];
  const lang = language.split("-")[0].toLowerCase();
  const big = (await hasGpu()) && (!lang || SPEECH_MODELS.accurate.languages.includes(lang)) && (navigator.deviceMemory ?? 8) >= 8;
  return big ? [SPEECH_MODELS.accurate, SPEECH_MODELS.small] : [SPEECH_MODELS.small];
}

/** Already downloaded to this browser? (A browser whose storage never answers counts as "no".) */
export function isDownloaded(model) {
  const look = async () => {
    const mine = (await (await caches.open("transformers-cache")).keys()).filter((r) => r.url.includes(model.repo));
    return mine.some((r) => /encoder_model/.test(r.url)) && mine.some((r) => /decoder_model/.test(r.url));
  };
  return Promise.race([look().catch(() => false), new Promise((r) => setTimeout(() => r(false), 3000))]);
}

// ---------- audio → pieces ----------

const loudness = (s, a, b) => { let sum = 0; for (let i = a; i < b; i++) sum += s[i] * s[i]; return Math.sqrt(sum / Math.max(1, b - a)); };

/**
 * Cut audio into pieces of up to `max` seconds at the quietest moment after `min` seconds, so words aren't
 * sliced in half. Pieces with no sound at all are dropped (speech models invent words when given silence).
 */
export function cutAtQuiet(samples, { rate = RATE, min = 16, max = 28, silence = 0.0025 } = {}) {
  const out = [];
  const hop = Math.round(rate * 0.1);
  let a = 0;
  while (a < samples.length) {
    let b = Math.min(samples.length, a + Math.round(max * rate));
    if (b < samples.length) {
      let best = Infinity, at = b;
      for (let i = a + Math.round(min * rate); i + 3 * hop <= b; i += hop) {
        const l = loudness(samples, i, i + 3 * hop);
        if (l <= best) { best = l; at = i + Math.round(1.5 * hop); }
      }
      b = at;
    }
    let peak = 0;
    for (let i = a; i < b; i += hop) peak = Math.max(peak, loudness(samples, i, Math.min(b, i + hop)));
    if (peak > silence && b - a > rate * 0.2) out.push([a, b]);
    a = b;
  }
  return out;
}

/** Word timings → sentence-sized transcript lines, split at full stops and long pauses. */
export function wordsToSegments(words, offset = 0, { pause = 1.1, maxWords = 40 } = {}) {
  const out = [];
  let cur = null;
  for (const w of words) {
    const text = (w.text || "").trim();
    if (!text) continue;
    const joined = /^[\u3040-\u30ff\u3400-\u9fff]/u.test(text);     // Chinese and Japanese have no spaces
    if (cur && ((w.start != null && cur.end != null && w.start - cur.end > pause) || cur.n >= maxWords)) { out.push(cur); cur = null; }
    if (!cur) cur = { start: (w.start ?? 0), end: w.end ?? w.start ?? 0, text, n: 1 };
    else { cur.text += (joined ? "" : " ") + text; cur.end = w.end ?? cur.end; cur.n++; }
    if (/[.?!。？！]["')\]]*$/u.test(text) && !/^(?:Dr|Mr|Mrs|Ms|St|vs|etc)\.$/i.test(text)) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  // One-word answers ("Okay.") stay on their own line only if there's a pause after them.
  const merged = [];
  for (const s of out) {
    const prev = merged.at(-1);
    if (prev && prev.n <= 2 && s.start - prev.end < 0.35) { prev.text += " " + s.text; prev.end = s.end; prev.n += s.n; } else merged.push(s);
  }
  return merged.map((s) => ({ start: s.start + offset, end: s.end + offset, speaker: null, text: s.text }));
}

// What Whisper tends to write when it hears only noise.
const PHANTOM = /^[\s.♪]*(?:\[[^\]]*\]|\([^)]*\)|thanks? (?:you )?for watching[.!]*|(?:please )?(?:like and )?subscribe.*|♪+)?[\s.♪]*$/i;
/** Whisper's timed phrases → transcript lines. Joins a sentence it broke in two, and drops its inventions for silence. */
export function phrasesToSegments(chunks, offset = 0, length = 30) {
  const out = [];
  for (const c of chunks) {
    const text = c.text?.trim();
    if (!text || PHANTOM.test(text)) continue;
    const seg = { start: offset + (c.start ?? 0), end: offset + (c.end ?? length), speaker: null, text }, prev = out.at(-1);
    if (prev && !/[.?!。？！…]["')]*$/u.test(prev.text) && /^\p{Ll}/u.test(text) && seg.start - prev.end < 1 && prev.text.length < 200) { prev.text += " " + text; prev.end = seg.end; } else out.push(seg);
  }
  return out;
}

// ---------- the engine ----------

const aborted = () => new DOMException("Aborted", "AbortError");

/** Owns one worker with one loaded model. Loading again with the same model is free. */
export class SpeechEngine {
  constructor({ worker } = {}) {
    this.makeWorker = worker || (() => new Worker(new URL("./speech-worker.js", import.meta.url), { type: "module" }));
    this.worker = null; this.model = null; this.loading = null; this.waiting = new Map(); this.next = 1;
  }

  /** Download (once) and start a model. onProgress gets a 0–1 share of the download. */
  load(model, { onProgress, signal } = {}) {
    if (this.model === model && this.loading) return this.loading;
    this.close();
    this.model = model;
    const worker = (this.worker = this.makeWorker());
    this.loading = new Promise((resolve, reject) => {
      const files = new Map();
      if (signal?.aborted) { this.close(); reject(aborted()); return; }
      const fail = (e) => { if (this.worker === worker) this.close(e); reject(e); };
      signal?.addEventListener("abort", () => fail(aborted()), { once: true });
      worker.onerror = (e) => { e.preventDefault?.(); fail(new Error("The speech model couldn't start in this browser.")); };
      worker.onmessage = ({ data }) => {
        if (data.op === "progress") { files.set(data.file, data.loaded || 0); let sum = 0; for (const v of files.values()) sum += v; onProgress?.(Math.min(0.99, sum / model.size)); }
        else if (data.op === "ready") { onProgress?.(1); resolve(); }
        else if (data.op === "error" && data.id == null) fail(new Error(/fetch|network|load failed|Could not locate/i.test(data.message) ? "Couldn't download the speech model. Check your connection and try again." : `The speech model couldn't start on this device. ${data.message.slice(0, 160)}`));
        else { const w = this.waiting.get(data.id); if (!w) return; this.waiting.delete(data.id); if (data.op === "error") w.reject(new Error(data.message)); else w.resolve(data); }
      };
      worker.postMessage({ op: "load", model: model.repo, revision: model.revision, device: model.device, dtype: model.dtype });
    });
    this.loading.catch(() => {});
    return this.loading;
  }

  run(audio, language) {
    return new Promise((resolve, reject) => {
      if (!this.worker) { reject(aborted()); return; }
      const id = this.next++;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ op: "run", id, audio, words: this.model.words, language }, [audio.buffer]);
    });
  }

  /** One piece of up to 30 s, starting at `offset` seconds, as transcript lines. */
  async piece(samples, offset, language = "") {
    const length = samples.length / RATE;
    // The larger model works out the language itself.
    const r = await this.run(samples, this.model.words ? "" : language.split("-")[0].toLowerCase() || "en");
    return this.model?.words && r.chunks.length ? wordsToSegments(r.chunks, offset) : phrasesToSegments(r.chunks.length ? r.chunks : [{ text: r.text, start: 0 }], offset, length);
  }

  /** Transcribe 16 kHz mono samples. onSegments gets each piece's lines as they're ready. */
  async transcribe(samples, { language = "", onSegments, onProgress, signal } = {}) {
    const pieces = cutAtQuiet(samples);
    const stop = () => this.close(aborted());                 // the model can't be interrupted, so its worker is ended
    signal?.addEventListener("abort", stop, { once: true });
    const all = [];
    try {
      for (let k = 0; k < pieces.length; k++) {
        if (signal?.aborted) throw aborted();
        const [a, b] = pieces[k];
        onProgress?.(a / samples.length, a / RATE);
        const segs = await this.piece(samples.slice(a, b), a / RATE, language);
        if (segs.length) { all.push(...segs); onSegments?.(segs); }
      }
      onProgress?.(1, samples.length / RATE);
      return all;
    } finally { signal?.removeEventListener("abort", stop); }
  }

  close(why = aborted()) {
    this.worker?.terminate();
    for (const w of this.waiting.values()) w.reject(why);
    this.waiting.clear(); this.worker = null; this.model = null; this.loading = null;
  }
}

export const speech = new SpeechEngine();
