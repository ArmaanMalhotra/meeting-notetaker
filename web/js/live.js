// Live transcription on this device. Takes microphone samples as they come, cuts them at pauses, and hands each
// piece to the speech model (speech.js). On a call it follows two voices, yours and the other side's, and puts
// their lines in the order they were said.
import { cutAtQuiet, RATE } from "./speech.js";

const HOP = RATE / 10;                       // loudness is measured every 0.1 s
const MIN = 2, MAX = 15, FIRST_CUT = 7;      // seconds: shortest piece, longest piece, earliest place to cut a long one
const PAUSE = 6, SILENCE = 0.0025;           // a pause is 0.6 s of quiet

/** Turns sound at any rate into 16 kHz, averaging so high notes don't fold back as noise. Keeps its place between calls. */
export function resampler(from) {
  const step = from / RATE;
  let left = 0, sum = 0, n = 0;
  return (input) => {
    if (step === 1) return input.slice();
    const out = [];
    for (let i = 0; i < input.length; i++) { sum += input[i]; n++; left++; if (left >= step) { out.push(sum / n); left -= step; sum = 0; n = 0; } }
    return Float32Array.from(out);
  };
}

const plain = (t) => (t.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []);
/** The microphone hears the other side through the speakers too: a line of yours that repeats theirs at the same moment isn't yours. */
export function isEcho(mine, theirs) {
  const words = plain(mine.text);
  if (words.length < 3) return theirs.some((t) => Math.abs(t.start - mine.start) < 2 && plain(t.text).join(" ").includes(words.join(" ")));
  const near = new Set(theirs.filter((t) => t.start < (mine.end ?? mine.start) + 2 && (t.end ?? t.start) > mine.start - 2).flatMap((t) => plain(t.text)));
  return words.filter((w) => near.has(w)).length / words.length >= 0.75;
}

class Voice {
  constructor(name) { this.name = name; this.parts = []; this.length = 0; this.at = 0; this.busy = false; }

  add(samples) { this.parts.push(samples); this.length += samples.length; }
  all() { if (this.parts.length > 1) { const b = new Float32Array(this.length); let k = 0; for (const p of this.parts) { b.set(p, k); k += p.length; } this.parts = [b]; } return this.parts[0] || new Float32Array(0); }
  drop(n) { const b = this.all().slice(n); this.parts = b.length ? [b] : []; this.length = b.length; this.at += n; }

  /** The next piece worth transcribing, {samples, start}; null when it's better to wait for more. */
  take(final) {
    const buf = this.all(), hops = Math.floor(buf.length / HOP);
    if (!hops) { if (final) this.drop(buf.length); return null; }
    const loud = [];
    for (let h = 0; h < hops; h++) { let s = 0; for (let i = h * HOP; i < (h + 1) * HOP; i++) s += buf[i] * buf[i]; loud.push(Math.sqrt(s / HOP)); }
    // A noisy room is never silent, so quiet means close to the quietest moments of this stretch.
    const floor = [...loud].sort((a, b) => a - b)[Math.floor(hops / 10)], peak = Math.max(...loud);
    const quiet = Math.max(SILENCE, Math.min(floor * 1.8, peak / 4));
    const first = loud.findIndex((l) => l > quiet);
    if (first < 0) { if (final) this.drop(buf.length); else if (hops > 3) this.drop((hops - 3) * HOP); return null; }      // nothing said: move on
    if (first > 5) { this.drop((first - 3) * HOP); return this.take(final); }
    const seconds = buf.length / RATE;
    let end = 0;
    if (seconds > MAX) end = cutAtQuiet(buf.subarray(0, MAX * RATE + 1), { min: FIRST_CUT, max: MAX })[0]?.[1] ?? MAX * RATE;
    else if (final || (seconds >= MIN && hops > PAUSE && loud.slice(-PAUSE).every((l) => l <= quiet))) end = buf.length;
    if (!end) return null;
    const piece = { samples: buf.slice(0, end), start: this.at / RATE };
    this.drop(end);
    return piece;
  }
}

export class LiveText {
  /**
   * @param {object} o
   * @param {{piece: Function}} o.engine  speech.js's engine
   * @param {string[]} [o.voices]  [null] for one microphone, ["Me","Them"] for a call
   */
  constructor({ engine, language = "", voices = [null], onSegment, onBusy = () => {} }) {
    Object.assign(this, { engine, language, onSegment, onBusy });
    this.voices = voices.map((v) => new Voice(v));
    this.waiting = []; this.said = [];                          // lines not shown yet; the other side's latest lines
    this.ready = false; this.running = null; this.ending = false; this.broken = false;
  }

  /** Nothing is lost while the model is still downloading: sound is kept and caught up on afterwards. */
  begin() { this.ready = true; this._pump(); }

  feed(k, samples) { this.voices[k].add(samples); if (!this.running) this._pump(); }

  /** Seconds of sound still to be written down. */
  behind() { return Math.max(...this.voices.map((v) => v.length)) / RATE; }

  _next() {
    // Whoever has waited longest goes first, so the two sides stay in step.
    for (const v of [...this.voices].sort((a, b) => a.at - b.at)) { const p = v.take(this.ending); if (p) return { v, p }; }
    return null;
  }

  _pump() {
    if (!this.ready || this.running) return;
    this.running = (async () => {
      for (let job; (job = this._next()); ) {
        const { v, p } = job;
        v.busy = p.start; this.onBusy(true);
        try { for (const s of await this.engine.piece(p.samples, p.start, this.language)) this.waiting.push({ ...s, speaker: v.name }); }
        finally { v.busy = false; }
        this._release();
      }
    })().catch((e) => { this.error = e; }).finally(() => { this.running = null; this.onBusy(false); this._release(); if (this.error) { const e = this.error; this.error = null; this.ready = false; this.broken = true; this.onError?.(e); } });
  }

  /** Show every line that nothing earlier can still arrive before. */
  _release() {
    const from = (v) => (v.busy === false ? v.at / RATE : v.busy);
    const mark = this.ending && !this.running ? Infinity : Math.min(...this.voices.map(from));
    this.waiting.sort((a, b) => a.start - b.start);
    const theirs = this.voices[1]?.name;
    if (theirs) this.said = [...this.said.slice(-12), ...this.waiting.filter((s) => s.speaker === theirs && !this.said.includes(s))];
    while (this.waiting.length && (this.voices.length === 1 || this.waiting[0].start < mark)) {
      const s = this.waiting.shift();
      if (theirs && s.speaker !== theirs && isEcho(s, this.said)) continue;
      this.onSegment(s);
    }
  }

  /** Write down what's left and wait for it. Returns false if the model never got ready. */
  async finish() {
    if (!this.ready) return false;
    this.ending = true;
    while (this.running || this.voices.some((v) => v.length)) { if (!this.ready) return false; this._pump(); await this.running; }
    this._release();
    return !this.broken;
  }
}
