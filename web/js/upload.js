// Transcribe an uploaded audio/video file (e.g. an iPhone Voice Memo or a Zoom recording).
//   - Deepgram: the whole file in one request, with speaker labels.
//   - OpenAI:   whisper-1 with segment timestamps. Files over ~24 MB are decoded in the browser,
//               turned into 16 kHz mono WAV pieces of 10 minutes and sent one by one.
// The browser's free speech recognition can't read files, so a Deepgram or OpenAI key is needed.
import { deepgramKeyterms, transcriptionPrompt } from "./vocab.js";

const OPENAI_LIMIT = 24 * 1024 * 1024;     // OpenAI accepts up to 25 MB per request
const CHUNK_SECONDS = 600;                 // 10 min of 16 kHz 16-bit mono WAV ≈ 19 MB
const DECODE_LIMIT = 200 * 1024 * 1024;    // decoding bigger files in the browser can run a phone out of memory
const OPENAI_TYPES = /\.(flac|mp3|mp4|mpeg|mpga|m4a|ogg|oga|wav|webm)$/i;   // what OpenAI accepts as-is

/** Turn Deepgram prerecorded results into segments (exported for tests). */
export function deepgramFileSegments(json) {
  const utts = json?.results?.utterances;
  if (Array.isArray(utts) && utts.length) {
    return utts.filter((u) => u.transcript?.trim()).map((u) => ({
      start: u.start, end: u.end, speaker: u.speaker == null ? null : `Speaker ${u.speaker + 1}`, text: u.transcript.trim(),
    }));
  }
  // No utterances (older API shapes): fall back to paragraphs, then the plain transcript.
  const alt = json?.results?.channels?.[0]?.alternatives?.[0];
  const paras = alt?.paragraphs?.paragraphs || [];
  if (paras.length) {
    return paras.flatMap((p) => (p.sentences || []).map((s) => ({ start: s.start, end: s.end, speaker: p.speaker == null ? null : `Speaker ${p.speaker + 1}`, text: s.text })));
  }
  return alt?.transcript?.trim() ? [{ start: 0, end: json?.metadata?.duration ?? null, speaker: null, text: alt.transcript.trim() }] : [];
}

/** Turn whisper verbose_json into segments, shifted by `offset` seconds (exported for tests). */
export function whisperSegments(json, offset = 0) {
  const segs = Array.isArray(json?.segments) ? json.segments : [];
  if (!segs.length) return json?.text?.trim() ? [{ start: offset, end: offset + (json.duration || 0), speaker: null, text: json.text.trim() }] : [];
  return segs.filter((s) => s.text?.trim()).map((s) => ({ start: offset + s.start, end: offset + s.end, speaker: null, text: s.text.trim() }));
}

/** 16-bit PCM WAV from mono float samples (exported for tests). */
export function encodeWav(samples, rate) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) { const x = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  return new Blob([buf], { type: "audio/wav" });
}

/** Decode any audio the browser can play, as 16 kHz mono. */
async function decodeTo16k(file) {
  const rate = 16000;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  // A 16 kHz context resamples while decoding, which uses ~3× less memory than decoding at 48 kHz first.
  let ctx;
  try { ctx = new Ctx({ sampleRate: rate }); } catch { ctx = new Ctx(); }
  let decoded;
  try { decoded = await ctx.decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error("This browser couldn't read that file. Try an .m4a, .mp3, .wav or .webm file."); }
  finally { ctx.close?.(); }
  if (decoded.sampleRate === rate) {
    const n = decoded.numberOfChannels, out = decoded.getChannelData(0);
    if (n === 1) return { samples: out, rate, duration: decoded.duration };
    const mono = new Float32Array(decoded.length);
    for (let c = 0; c < n; c++) { const ch = decoded.getChannelData(c); for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / n; }
    return { samples: mono, rate, duration: decoded.duration };
  }
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  return { samples: out.getChannelData(0), rate, duration: decoded.duration };
}

async function apiError(res, label) {
  let msg = res.statusText;
  try { const j = await res.json(); msg = j?.error?.message || j?.err_msg || j?.message || JSON.stringify(j).slice(0, 200); } catch { /* keep statusText */ }
  if (res.status === 401 || res.status === 403) return new Error(`${label} rejected the key (${res.status}). Check it in Settings.`);
  if (res.status === 413) return new Error(`${label}: the file is too large.`);
  return new Error(`${label} error ${res.status}: ${msg}`);
}

async function deepgramFile(file, { key, language, signal, vocabulary = [] }) {
  // No language set: let Deepgram detect it rather than assuming English.
  const lang = !language ? "" : language.toLowerCase().startsWith("en") ? "en" : language.split("-")[0];
  const url = `https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&punctuate=true&diarize=true&utterances=true&${lang ? `language=${encodeURIComponent(lang)}` : "detect_language=true"}${deepgramKeyterms(vocabulary, lang)}`;
  let res;
  try {
    res = await fetch(url, { method: "POST", signal, headers: { authorization: `Token ${key}`, "content-type": file.type || "application/octet-stream" }, body: file });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new Error("Couldn't reach Deepgram from this browser. Check your connection, or use an OpenAI key for uploads.");
  }
  if (!res.ok) throw await apiError(res, "Deepgram");
  return deepgramFileSegments(await res.json());
}

async function whisperRequest(blob, name, { key, language, signal, vocabulary = [] }) {
  const form = new FormData();
  form.append("file", blob, name);
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");
  if (language) form.append("language", language.split("-")[0].toLowerCase());
  const prompt = transcriptionPrompt(vocabulary);
  if (prompt) form.append("prompt", prompt);
  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", signal, headers: { authorization: `Bearer ${key}` }, body: form });
  if (!res.ok) throw await apiError(res, "OpenAI");
  return res.json();
}

async function openaiFile(file, { key, language, signal, onProgress, vocabulary = [] }) {
  if (file.size <= OPENAI_LIMIT && OPENAI_TYPES.test(file.name || "")) {
    onProgress?.(0, 1);
    const j = await whisperRequest(file, file.name || "audio", { key, language, signal, vocabulary });
    onProgress?.(1, 1);
    return whisperSegments(j);
  }
  if (file.size > DECODE_LIMIT) throw new Error("That file is too big to prepare in the browser for OpenAI. Use a Deepgram key for long recordings (it takes the whole file), or upload just the audio (e.g. .m4a).");
  onProgress?.(0, 1, "Preparing the audio…");
  const { samples, rate } = await decodeTo16k(file);
  const per = CHUNK_SECONDS * rate;
  const n = Math.ceil(samples.length / per);
  const out = [];
  for (let i = 0; i < n; i++) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    onProgress?.(i, n);
    const wav = encodeWav(samples.subarray(i * per, Math.min(samples.length, (i + 1) * per)), rate);
    const j = await whisperRequest(wav, `part-${i + 1}.wav`, { key, language, signal, vocabulary });
    out.push(...whisperSegments(j, i * CHUNK_SECONDS));
  }
  onProgress?.(n, n);
  return out;
}

/**
 * Transcribe a file. engine: "deepgram" | "openai".
 * @returns {Promise<{start:number,end:number|null,speaker:string|null,text:string}[]>}
 */
export async function transcribeFile(file, { engine, key, language, signal, onProgress, vocabulary = [] }) {
  if (!key) throw new Error("Add a Deepgram or OpenAI key in Settings to transcribe files.");
  if (engine === "deepgram") return deepgramFile(file, { key, language, signal, vocabulary });
  if (engine === "openai") return openaiFile(file, { key, language, signal, onProgress, vocabulary });
  throw new Error("Pick Deepgram or OpenAI to transcribe files.");
}
