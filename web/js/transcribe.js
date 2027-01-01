// Live transcription for the web demo. One RecordingSession owns the microphone, the audio recording
// (kept locally for tap-to-play citations), the level meter, the clock, and one transcription engine:
//   - "browser":  the Web Speech API (free, no key). Chrome sends audio to Google; Safari uses Apple.
//   - "deepgram": Deepgram streaming over a WebSocket (your key). Speaker labels, any modern browser.
//   - "openai":   OpenAI transcription in ~12 s chunks (your key). Any modern browser; a few seconds behind.
//   - "device":   a speech model on this device (no key, nothing leaves the browser). See live.js and speech.js.
//   - "sample":   plays a built-in sample meeting (no mic, no key), so anyone can try the full flow.
import { LiveText, resampler } from "./live.js";
import { deepgramKeyterms, transcriptionPrompt } from "./vocab.js";

export const ENGINES = {
  browser: { label: "Browser speech recognition (free)", needsKey: false },
  device: { label: "On this device (free, private)", needsKey: false },
  deepgram: { label: "Deepgram live (your key, speaker labels)", needsKey: true },
  openai: { label: "OpenAI transcription (your key, ~12 s delay)", needsKey: true },
  sample: { label: "Sample meeting playback (no microphone)", needsKey: false },
};

export function browserSpeechSupported() {
  return typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/** Split a final transcript into sentence-sized segments spread across [start, end]. */
export function splitSentences(text, start, end) {
  const parts = (text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || []).map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return [{ start, end, text: text.trim() }];
  const total = parts.reduce((n, p) => n + p.length, 0);
  let t = start;
  return parts.map((p) => {
    const d = ((end - start) * p.length) / total;
    const seg = { start: t, end: t + d, text: p };
    t += d;
    return seg;
  });
}

/** Group Deepgram words into segments at speaker changes (exported for tests). */
export function deepgramSegments(msg) {
  const alt = msg?.channel?.alternatives?.[0];
  if (!alt || !alt.transcript?.trim()) return [];
  const words = alt.words || [];
  if (!words.length) return [{ start: msg.start ?? 0, end: (msg.start ?? 0) + (msg.duration ?? 0), speaker: null, text: alt.transcript.trim() }];
  const out = [];
  for (const w of words) {
    const speaker = w.speaker == null ? null : `Speaker ${w.speaker + 1}`;
    const last = out[out.length - 1];
    const word = w.punctuated_word || w.word;
    if (last && last.speaker === speaker) { last.text += " " + word; last.end = w.end; }
    else out.push({ start: w.start, end: w.end, speaker, text: word });
  }
  return out;
}

export class RecordingSession {
  /**
   * @param {object} o
   * @param {string} o.engine  one of ENGINES
   * @param {string} [o.key]   Deepgram/OpenAI key
   * @param {string} [o.language] BCP-47, e.g. "en-US"
   * @param {object} [o.sample] {segments:[{start,end,speaker,text}]}
   * @param {object} [o.speech]  engine "device": the speech engine, with o.modelReady resolving once its model can be used
   * @param {boolean} [o.call]   also record the computer's sound: your voice is "Me", the other side "Them"
   * @param {number} [o.sampleSpeed] playback speed for the sample
   */
  constructor(o) {
    Object.assign(this, { engine: o.engine, key: o.key || "", language: o.language || navigator.language || "en-US", vocabulary: o.vocabulary || [],
      sample: o.sample, sampleSpeed: o.sampleSpeed || 4, openaiModel: o.openaiModel || "gpt-4o-transcribe",
      speech: o.speech, modelReady: o.modelReady, call: !!o.call });
    this.onSegment = () => {}; this.onInterim = () => {}; this.onStatus = () => {}; this.onLevel = () => {};
    this.state = "idle"; // idle | recording | paused | stopped
    this._acc = 0; this._runStart = 0;
    this._chunks = []; this.audioBlob = null; this.audioType = "";
    this._timers = [];
  }

  elapsed() { return this._acc + (this.state === "recording" ? (performance.now() - this._runStart) / 1000 : 0); }

  async start() {
    if (this.engine !== "sample") {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't access the microphone. Try Chrome, Edge or Safari over https.");
      if (this.call) await this._openFarSide();                // first, because browsers only allow it right after a click
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch (e) {
        this.far?.getTracks().forEach((t) => t.stop());
        throw new Error(e.name === "NotAllowedError" ? "Microphone permission was denied. Allow it in the address bar, then try again." : `Couldn't open the microphone: ${e.message}`);
      }
      this._startMeter();
      // Safari (and sometimes Chrome) create AudioContexts suspended; a suspended context feeds silence.
      // Don't wait forever: resume() can stay pending (e.g. no output device), which would freeze Record.
      if (this.audioCtx?.state === "suspended") {
        await Promise.race([this.audioCtx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 400))]);
      }
      this._startRecorder();
    }
    this.state = "recording"; this._runStart = performance.now();
    try {
      if (this.engine === "browser") this._startBrowser();
      else if (this.engine === "deepgram") await this._startDeepgram();
      else if (this.engine === "openai") this._startOpenAI();
      else if (this.engine === "device") this._startDevice();
      else if (this.engine === "sample") this._startSample();
    } catch (e) {
      this._release();   // never leave the microphone open after a failed start
      this.state = "idle";
      throw e;
    }
  }

  _release() {
    this._timers.forEach(clearTimeout); this._timers = [];
    clearInterval(this._keepAlive); clearInterval(this._chunkTimer);
    try { if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop(); } catch { /* fine */ }
    try { this.ws?.close(); } catch { /* fine */ }
    this.ws = null;
    this._micOff();
    this.audioCtx?.close().catch(() => {});
    cancelAnimationFrame(this._meterFrame);
    this.onLevel(0);
  }

  _micOff() { for (const s of [this.stream, this.far]) s?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); }

  /** Ask for the sound of a tab or the screen. The browser makes you share a picture too; it isn't used or saved. */
  async _openFarSide() {
    if (!navigator.mediaDevices.getDisplayMedia) throw new Error("This browser can't record the computer's sound. Use Chrome or Edge on a computer.");
    try {
      this.far = await navigator.mediaDevices.getDisplayMedia({ video: { width: 320, frameRate: 1 }, audio: { suppressLocalAudioPlayback: false }, systemAudio: "include", selfBrowserSurface: "exclude" });
    } catch (e) { throw new Error(e.name === "NotAllowedError" ? "Nothing was shared, so the call can't be heard. Press Call again and pick the tab or screen with your call." : `Couldn't record the computer's sound: ${e.message}`); }
    if (!this.far.getAudioTracks().length) { this.far.getTracks().forEach((t) => t.stop()); this.far = null; throw new Error("That share came without sound. Press Call again, pick the tab with your call, and switch on “Also share tab audio”."); }
    this.far.getAudioTracks()[0].onended = () => { if (this.state === "recording" || this.state === "paused") this.onStatus("Sharing stopped, so only your microphone is recorded now.", "warn"); };
  }

  pause() {
    if (this.state !== "recording") return;
    this._acc = this.elapsed(); this.state = "paused";
    if (this.recorder?.state === "recording") this.recorder.pause();
    if (this.rec) { const r = this.rec; this.rec = null; try { r.stop(); } catch { /* already stopped */ } }
    if (this.engine === "openai") this._flushOpenAIChunk();
    this.onInterim("");
  }

  resume() {
    if (this.state !== "paused") return;
    this.state = "recording"; this._runStart = performance.now();
    if (this.recorder?.state === "paused") this.recorder.resume();
    if (this.engine === "browser") this._startBrowser();
    if (this.engine === "openai") this._startOpenAIChunk();
    if (this.engine === "sample") this._scheduleSample();
  }

  /** Stops everything; resolves once the last transcript pieces and the audio blob are in. */
  async stop() {
    if (this.state === "idle" || this.state === "stopped") return;
    this._acc = this.elapsed();
    this.state = "stopped";
    this._timers.forEach(clearTimeout); this._timers = [];
    clearInterval(this._keepAlive); clearInterval(this._chunkTimer);
    const waits = [];
    if (this.rec) { const r = this.rec; this.rec = null; try { r.stop(); } catch { /* fine */ } waits.push(new Promise((res) => setTimeout(res, 800))); }
    if (this.ws) waits.push(this._closeDeepgram());
    if (this.engine === "openai") waits.push(this._flushOpenAIChunk(true));
    if (this.recorder && this.recorder.state !== "inactive") {
      waits.push(new Promise((r) => { this.recorder.addEventListener("stop", r, { once: true }); this.recorder.stop(); }));
    }
    await Promise.all(waits);
    this._micOff();                                            // the microphone goes off before the last words are written down
    if (this.live) this.unfinished = !(await this._finishDevice());
    if (this._chunks.length) this.audioBlob = new Blob(this._chunks, { type: this.audioType || "audio/webm" });
    this.audioCtx?.close().catch(() => {});
    cancelAnimationFrame(this._meterFrame);
    this.onInterim(""); this.onLevel(0);
  }

  _emit(seg) { if (seg.text && seg.text.trim()) this.onSegment({ ...seg, text: seg.text.trim() }); }

  // ---------- audio recording + level meter ----------

  _startRecorder() {
    if (typeof MediaRecorder === "undefined") { this.onStatus("Audio playback won't be available: this browser can't record audio.", "warn"); return; }
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
    try {
      this.recorder = new MediaRecorder(this.mixed || this.stream, type ? { mimeType: type } : undefined);
      this.audioType = this.recorder.mimeType || type;
      this.recorder.ondataavailable = (e) => { if (e.data.size) this._chunks.push(e.data); };
      this.recorder.start(1000);
    } catch (e) { this.onStatus(`Audio won't be saved (${e.message}).`, "warn"); }
  }

  _startMeter() {
    try {
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const mic = this.audioCtx.createMediaStreamSource(this.stream);
      let src = mic;
      this._voices = [mic];
      if (this.far) {                                          // both sides together for the recording and the meter
        const far = this.audioCtx.createMediaStreamSource(new MediaStream(this.far.getAudioTracks())), out = this.audioCtx.createMediaStreamDestination();
        src = this.audioCtx.createGain(); mic.connect(src); far.connect(src); src.connect(out);
        this.mixed = out.stream; this._voices = [mic, far];
      }
      const an = this.audioCtx.createAnalyser(); an.fftSize = 512; src.connect(an);
      this._source = src;
      const data = new Uint8Array(an.fftSize);
      const tick = () => {
        an.getByteTimeDomainData(data);
        let sum = 0; for (const v of data) { const x = (v - 128) / 128; sum += x * x; }
        this.onLevel(this.state === "recording" ? Math.min(1, Math.sqrt(sum / data.length) * 4) : 0);
        this._meterFrame = requestAnimationFrame(tick);
      };
      tick();
    } catch { /* meter is cosmetic */ }
  }

  // ---------- browser speech ----------

  _startBrowser() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { this.onStatus("This browser has no built-in speech recognition. Use Chrome, Edge or Safari — or pick Deepgram/OpenAI in Settings.", "error"); return; }
    const rec = new SR();
    rec.continuous = true; rec.interimResults = true; rec.lang = this.language;
    let utteranceStart = null;
    rec.onresult = (e) => {
      this._srErrors = 0;   // it works — reset the failure count
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (utteranceStart == null) utteranceStart = Math.max(0, this.elapsed() - 1.5);
        if (r.isFinal) {
          const end = this.elapsed();
          for (const s of splitSentences(r[0].transcript, utteranceStart, end)) this._emit({ ...s, speaker: null });
          utteranceStart = null;
        } else interim += r[0].transcript;
      }
      this.onInterim(interim);
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      const giveUp = (msg) => { if (this.rec === rec) this.rec = null; this.gaveUp = true; this.onStatus(msg, "error"); };
      const other = " The recording goes on: when you stop, it can be turned into text on this device.";
      if (e.error === "not-allowed" || e.error === "service-not-allowed") return giveUp("Speech recognition was blocked. The recording goes on: when you stop, it can be turned into text on this device.");
      if (e.error === "language-not-supported") return giveUp(`Speech recognition doesn't support the language “${this.language}”. Change it in Settings.`);
      if (e.error === "audio-capture") return giveUp("Speech recognition couldn't use the microphone (another app or tab may have it)." + other);
      // Some browsers (e.g. Brave, Opera) expose the API but it always fails — don't retry forever.
      this._srErrors = (this._srErrors || 0) + 1;
      if (this._srErrors >= 3) return giveUp((e.error === "network" ? "This browser's speech recognition isn't working (it needs Google's servers, which some browsers block)." : `Speech recognition keeps failing (${e.error}).`) + other);
      if (this._srErrors === 1) this.onStatus(e.error === "network" ? "Speech recognition needs an internet connection in this browser. Retrying…" : `Speech recognition: ${e.error}. Retrying…`, "warn");
    };
    // Browsers end recognition after silence or ~60 s; restart while we're recording — but only if this
    // recognizer is still the current one (a pause/resume may already have started a new one).
    rec.onend = () => {
      if (this.rec !== rec || this.state !== "recording") return;
      setTimeout(() => { if (this.rec === rec && this.state === "recording") this._startBrowser(); }, 250);
    };
    this.rec = rec;
    try { rec.start(); } catch (e) { this.onStatus(`Couldn't start speech recognition: ${e.message}`, "error"); }
  }

  // ---------- on this device ----------

  _startDevice() {
    if (!this._voices) throw new Error("This browser can't read the microphone's sound.");
    const live = (this.live = new LiveText({ engine: this.speech, language: this.language, voices: this.call ? ["Me", "Them"] : [null],
      onSegment: (s) => this._emit(s), onBusy: (b) => { if (this.state === "recording") this.onInterim(b ? "Writing that down…" : ""); } }));
    live.onError = (e) => this.onStatus(`${e.message} The recording goes on, and you can turn it into text afterwards.`, "error");
    this.modelReady.then(() => live.begin(), (e) => live.onError(e));
    const ctx = this.audioCtx, mute = ctx.createGain(); mute.gain.value = 0; mute.connect(ctx.destination);
    this._procs = this._voices.map((node, k) => {
      const proc = ctx.createScriptProcessor(4096, 1, 1), down = resampler(ctx.sampleRate);
      proc.onaudioprocess = (e) => { if (this.state === "recording") live.feed(k, down(e.inputBuffer.getChannelData(0))); };
      node.connect(proc); proc.connect(mute);
      return proc;
    });
  }

  async _finishDevice() {
    const tick = setInterval(() => { const s = Math.round(this.live.behind()); this.onInterim(s > 1 ? `Writing down the last ${s} seconds…` : "Writing down the last words…"); }, 300);
    try { return await this.live.finish(); } finally { clearInterval(tick); }
  }

  // ---------- Deepgram (streaming, linear16 PCM) ----------

  async _startDeepgram() {
    if (!this.key) throw new Error("Add your Deepgram key in Settings (free credit at deepgram.com).");
    const rate = 16000;
    const lang = this.language.toLowerCase().startsWith("en") ? "en" : this.language.split("-")[0];
    const url = `wss://api.deepgram.com/v1/listen?model=nova-3&language=${encodeURIComponent(lang)}&smart_format=true&punctuate=true&interim_results=true&diarize=true&encoding=linear16&sample_rate=${rate}&channels=1${deepgramKeyterms(this.vocabulary, lang)}`;
    const ws = new WebSocket(url, ["token", this.key]);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error("Couldn't connect to Deepgram. Check your key (and that it has streaming access)."));
    });
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type !== "Results") return;
      if (msg.is_final) { for (const s of deepgramSegments(msg)) this._emit(s); this.onInterim(""); }
      else this.onInterim(msg.channel?.alternatives?.[0]?.transcript || "");
    };
    ws.onclose = (ev) => { if (this.state === "recording" || this.state === "paused") this.onStatus(`Deepgram disconnected (${ev.code}${ev.reason ? ": " + ev.reason : ""}). Audio is still being recorded.`, "error"); };
    this._keepAlive = setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: "KeepAlive" })); }, 5000);
    // Capture PCM: downsample the mic to 16 kHz mono Int16.
    const ctx = this.audioCtx;
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const ratio = ctx.sampleRate / rate;
    proc.onaudioprocess = (e) => {
      if (this.state !== "recording" || ws.readyState !== 1) return;
      const input = e.inputBuffer.getChannelData(0);
      const out = new Int16Array(Math.floor(input.length / ratio));
      for (let i = 0; i < out.length; i++) {
        const s = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      ws.send(out.buffer);
    };
    this._source.connect(proc);
    const mute = ctx.createGain(); mute.gain.value = 0; proc.connect(mute); mute.connect(ctx.destination);
    this._proc = proc;
  }

  _closeDeepgram() {
    const ws = this.ws; this.ws = null;
    return new Promise((resolve) => {
      if (!ws || ws.readyState > 1) return resolve();
      const done = () => resolve();
      ws.addEventListener("close", done, { once: true });
      setTimeout(() => { try { ws.close(); } catch { /* fine */ } resolve(); }, 2500);
      try { ws.send(JSON.stringify({ type: "CloseStream" })); } catch { resolve(); }
    });
  }

  // ---------- OpenAI (chunked uploads) ----------

  _startOpenAI() {
    if (!this.key) throw new Error("Add your OpenAI key in Settings.");
    this._queue = Promise.resolve();
    this._startOpenAIChunk();
    this.onStatus("OpenAI transcribes in ~12-second pieces, so text appears a little behind.", "info");
  }

  /** Starts a new chunk recorder and the 12 s rotation timer (called on start and on resume). */
  _startOpenAIChunk() {
    if (this.state !== "recording") return;
    this._newOpenAIRecorder();
    clearInterval(this._chunkTimer);
    // Rotate: close the current chunk (it's transcribed in the background queue) and start the next one
    // immediately, so no audio falls between chunks.
    this._chunkTimer = setInterval(() => {
      if (this.state !== "recording") return;
      this._flushOpenAIChunk();
      this._newOpenAIRecorder();
    }, 12000);
  }

  _newOpenAIRecorder() {
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
    const parts = [];
    const r = new MediaRecorder(this.mixed || this.stream, type ? { mimeType: type } : undefined);
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    this._chunk = { r, parts, startAt: this.elapsed(), type: r.mimeType || type };
    r.start();
    this.onInterim("(listening…)");
  }

  /** Closes the current chunk and queues its transcription. Pause/stop also stop the rotation timer. */
  _flushOpenAIChunk(final = false) {
    if (final || this.state !== "recording") clearInterval(this._chunkTimer);
    const c = this._chunk; this._chunk = null;
    if (!c || c.r.state === "inactive") return this._queue || Promise.resolve();
    const endAt = this.elapsed();
    const stopped = new Promise((r) => { c.r.addEventListener("stop", r, { once: true }); c.r.stop(); });
    this._queue = this._queue.then(async () => {
      await stopped;
      const blob = new Blob(c.parts, { type: c.type });
      if (blob.size < 2000) return;
      try {
        const text = await this._openAITranscribe(blob, c.type);
        for (const s of splitSentences(text, c.startAt, endAt)) this._emit({ ...s, speaker: null });
      } catch (e) { this.onStatus(e.message, "error"); }
      if (!final && this.state === "recording") this.onInterim("(listening…)");
    });
    return this._queue;
  }

  async _openAITranscribe(blob, type) {
    const ext = type.includes("mp4") ? "mp4" : "webm";
    for (const model of [this.openaiModel, "whisper-1"]) {
      const form = new FormData();
      form.append("file", blob, `chunk.${ext}`);
      form.append("model", model);
      if (this.language) form.append("language", this.language.split("-")[0]);
      const prompt = transcriptionPrompt(this.vocabulary);
      if (prompt) form.append("prompt", prompt);
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { authorization: `Bearer ${this.key}` }, body: form });
      if (res.ok) { this.openaiModel = model; return (await res.json()).text || ""; }   // remember a working model
      const err = await res.json().catch(() => ({}));
      if ((res.status === 400 || res.status === 404) && model !== "whisper-1") continue; // model unavailable: fall back
      throw new Error(`OpenAI transcription error ${res.status}: ${err?.error?.message || res.statusText}`);
    }
    return "";
  }

  // ---------- sample playback ----------

  _startSample() { this._samplePos = 0; this._scheduleSample(); }

  _scheduleSample() {
    const segs = this.sample?.segments || [];
    const gen = (this._sampleGen = (this._sampleGen || 0) + 1);   // a quick pause/resume must not leave two loops
    const step = () => {
      if (this.state !== "recording" || gen !== this._sampleGen) return;
      const s = segs[this._samplePos];
      if (!s) { this.onInterim(""); this.onEnded?.(); return; }
      const now = this.elapsed() * this.sampleSpeed;
      if (now >= (s.end ?? s.start + 4)) {
        this._emit({ start: s.start, end: s.end, speaker: s.speaker, text: s.text });
        this._samplePos++;
        this.onInterim("");
      } else if (now >= s.start) {
        const frac = (now - s.start) / Math.max(0.5, (s.end ?? s.start + 4) - s.start);
        const words = s.text.split(" ");
        this.onInterim(words.slice(0, Math.max(1, Math.ceil(words.length * frac))).join(" "));
      }
      this._timers.push(setTimeout(step, 120));
    };
    step();
  }

  /** Jump to the end of the example: everything still to be said arrives at once, then it ends as usual. */
  finishSample() {
    if (this.engine !== "sample" || !["recording", "paused"].includes(this.state)) return;
    this._sampleGen = (this._sampleGen || 0) + 1;
    const rest = (this.sample?.segments || []).slice(this._samplePos);
    for (const s of rest) this._emit({ start: s.start, end: s.end, speaker: s.speaker, text: s.text });
    this._samplePos += rest.length;
    this.onInterim(""); this.onEnded?.();
  }

  /** Recording time in transcript seconds (the sample plays faster than real time). */
  transcriptTime() { return this.engine === "sample" ? this.elapsed() * this.sampleSpeed : this.elapsed(); }
}
