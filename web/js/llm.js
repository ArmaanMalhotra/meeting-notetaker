// AI providers for the web demo. Keys go straight from the browser to the provider; there is no server.
// - Anthropic (Claude): Messages API, streaming, with the transcript as a citations-enabled document
//   (one block per segment), so every AI line links to the exact transcript moment. Mirrors the
//   iOS ClaudeClient (same API version, effort and fallback settings).
// - OpenAI and OpenAI-compatible services (Gemini, Grok, Mistral, DeepSeek, OpenRouter, Groq, Together,
//   Cerebras, or any custom URL): Chat Completions, streaming. These
//   have no native citations, so transcript lines are numbered and the model cites them as {#12}.
// - This device (default): no key, no network. See instant.js and ask.js. Gets the task as data rather than a prompt.
// - Mock: deterministic and offline, for tests and screenshots (?mock in the URL).
//
// Raw fetch on purpose: the page is static and dependency-free, so no third-party code ever runs on a
// page where people paste API keys.

import { exampleFor } from "./examples.js";
import { INSTANT_MODEL, instantCatchUp, instantEnhance, instantFill, instantTitle } from "./instant.js";
import { instantAsk, instantAskAll } from "./ask.js";
import { citationSegments, extractRefMarkers, formatTs, linesFromBlocks, tokens, userNoteLines } from "./postprocess.js";

export const ANTHROPIC_VERSION = "2026-10-21";
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";
// Server-side fallback is only sent for models we know support it (Haiku doesn't; older models may not).
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);
const usesFallback = (model) => FALLBACK_MODELS.has(model);

// keyPattern: what this provider's keys look like (used to spot a key pasted under the wrong provider).
export const PROVIDERS = {
  device: {
    label: "On this device (free, no key)", kind: "device", base: "", models: [INSTANT_MODEL], defaultModel: INSTANT_MODEL, keyHint: "", keyUrl: "",
  },
  anthropic: {
    label: "Anthropic (Claude)", kind: "anthropic", base: "https://api.anthropic.com/v1", keyPattern: /^sk-ant-/,
    models: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"], defaultModel: "claude-opus-5-5",
    keyHint: "sk-ant-…", keyUrl: "https://platform.claude.com/",
  },
  openai: {
    label: "OpenAI (ChatGPT models)", kind: "openai", base: "https://api.openai.com/v1", keyPattern: /^sk-(?!ant-|or-)/,
    models: [], defaultModel: "", keyHint: "sk-…", keyUrl: "https://platform.openai.com/api-keys",
  },
  gemini: {
    label: "Google Gemini (has a free tier)", kind: "openai", base: "https://generativelanguage.googleapis.com/v1beta/openai", keyPattern: /^AIza/,
    models: [], defaultModel: "", keyHint: "AIza…", keyUrl: "https://aistudio.google.com/apikey",
  },
  xai: {
    label: "xAI (Grok)", kind: "openai", base: "https://api.x.ai/v1", keyPattern: /^xai-/,
    models: [], defaultModel: "", keyHint: "xai-…", keyUrl: "https://console.x.ai/",
  },
  mistral: {
    label: "Mistral", kind: "openai", base: "https://api.mistral.ai/v1",
    models: [], defaultModel: "", keyHint: "your Mistral key", keyUrl: "https://console.mistral.ai/api-keys",
  },
  deepseek: {
    label: "DeepSeek", kind: "openai", base: "https://api.deepseek.com", keyPattern: /^sk-(?!ant-|or-)/,
    models: [], defaultModel: "", keyHint: "sk-…", keyUrl: "https://platform.deepseek.com/api_keys",
  },
  openrouter: {
    label: "OpenRouter (hundreds of models, one key)", kind: "openai", base: "https://openrouter.ai/api/v1", keyCheck: "/key", // its /models list is public
    keyPattern: /^sk-or-/, models: [], defaultModel: "", keyHint: "sk-or-…", keyUrl: "https://openrouter.ai/keys",
  },
  groq: {
    label: "Groq (fast open models)", kind: "openai", base: "https://api.groq.com/openai/v1", keyPattern: /^gsk_/,
    models: [], defaultModel: "", keyHint: "gsk_…", keyUrl: "https://console.groq.com/keys",
  },
  together: {
    label: "Together AI (open models)", kind: "openai", base: "https://api.together.xyz/v1",
    models: [], defaultModel: "", keyHint: "your Together key", keyUrl: "https://api.together.ai/settings/api-keys",
  },
  cerebras: {
    label: "Cerebras (fast open models)", kind: "openai", base: "https://api.cerebras.ai/v1", keyPattern: /^csk-/,
    models: [], defaultModel: "", keyHint: "csk-…", keyUrl: "https://cloud.cerebras.ai/",
  },
  custom: {
    label: "Other (Ollama, LM Studio, any OpenAI-compatible URL)", kind: "openai", base: "", custom: true, keyOptional: true,
    models: [], defaultModel: "", keyHint: "key (leave empty if the service needs none)", keyUrl: "",
  },
  mock: {
    label: "Test engine (canned output)", kind: "mock", base: "", models: ["mock"], defaultModel: "mock",
    keyHint: "", keyUrl: "",
  },
};

/** Guess which provider a key belongs to, or null. Never "corrects" a key that fits the current provider. */
export function guessProvider(key, current) {
  const cur = PROVIDERS[current];
  if (cur?.custom || cur?.keyPattern?.test(key)) return null;
  for (const id of ["anthropic", "openrouter", "groq", "gemini", "xai", "cerebras", "openai"]) if (PROVIDERS[id].keyPattern.test(key)) return id;
  return null;
}

/**
 * Normalise the address of an OpenAI-compatible service: accepts e.g. "http://localhost:11434",
 * ".../v1/" or a pasted ".../v1/chat/completions". Returns "" if it isn't a usable URL.
 * Plain http is only allowed for this computer (browsers block it from an https page otherwise).
 */
export function normaliseBase(url) {
  let u = (url || "").trim().replace(/\/+$/, "").replace(/\/(chat\/completions|models)$/, "");
  if (!u || /\s/.test(u)) return "";
  if (!/^[a-z]+:\/\//i.test(u)) u = (/^(localhost|127\.0\.0\.1)(:|$)/.test(u) ? "http://" : "https://") + u;
  let parsed; try { parsed = new URL(u); } catch { return ""; }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) return "";
  if (local && !/\/v\d/.test(parsed.pathname)) u += "/v1"; // Ollama / LM Studio serve the OpenAI API under /v1
  return u;
}

export class LLMError extends Error {
  constructor(message, { status, kind } = {}) { super(message); this.status = status; this.kind = kind; }
}

const CITE_INSTRUCTION = `

How to cite (this replaces any other citation method): the transcript lines are numbered like "[#12 00:03:14]". Wherever you are asked to cite a segment, end that line with its number in braces, for example {#12} or {#12,#13}. Use only numbers that appear in the transcript.`;

function transcriptText(segments) {
  return "<transcript>\n" + segments.map((s, i) => `[#${i} ${formatTs(s.start)}] ${s.speaker ? s.speaker + ": " : ""}${s.text}`).join("\n") + "\n</transcript>";
}

export function blockText(s) {
  return `[${formatTs(s.start)}] ${s.speaker ? s.speaker + ": " : ""}${s.text}`;
}

/** Build the Anthropic request body (exported for tests). */
export function anthropicBody({ model, system, segments, userText, maxTokens = 16000, effort = "medium", cite = true }) {
  const content = [];
  if (segments.length) {
    content.push({
      type: "document",
      source: { type: "content", content: segments.map((s) => ({ type: "text", text: blockText(s) })) },
      title: "Meeting transcript",
      citations: { enabled: cite },
      cache_control: { type: "ephemeral" },
    });
  }
  content.push({ type: "text", text: userText });
  const body = { model, max_tokens: maxTokens, system, messages: [{ role: "user", content }], output_config: { effort }, stream: true };
  if (usesFallback(model)) body.fallbacks = "default";
  return body;
}

function anthropicHeaders(key, model) {
  const h = {
    "content-type": "application/json",
    "x-api-key": key,
    "anthropic-version": ANTHROPIC_VERSION,
    "anthropic-dangerous-direct-browser-access": "true",
  };
  if (model && usesFallback(model)) h["anthropic-beta"] = FALLBACK_BETA;
  return h;
}

async function httpError(res, providerLabel) {
  let msg = "";
  try { const j = await res.json(); msg = j?.error?.message || j?.message || JSON.stringify(j).slice(0, 300); } catch { msg = res.statusText; }
  if (TOO_LONG.test(msg) && (res.status === 400 || res.status === 413 || res.status === 422)) {
    return new LLMError(`This meeting is too long for the chosen ${providerLabel} model. Pick a model with a bigger context window (Claude and Gemini read about 1M tokens, enough for a full day of meetings). ${msg}`, { status: res.status, kind: "too_long" });
  }
  if (res.status === 402 || (res.status === 429 && QUOTA.test(msg))) return new LLMError(`${providerLabel}: out of credit or over your plan's limit. Add credit or check billing, then try again. ${msg}`, { status: res.status, kind: "quota" });
  if (res.status === 401 || res.status === 403) return new LLMError(`${providerLabel} rejected the API key (${res.status}). Check it in Settings. ${msg}`, { status: res.status, kind: "auth" });
  if (res.status === 429) return new LLMError(`${providerLabel} rate limit or credit limit reached. ${msg}`, { status: 429, kind: "rate" });
  if (res.status === 404) return new LLMError(`${providerLabel}: model not found. Pick another model in Settings. ${msg}`, { status: 404, kind: "model" });
  return new LLMError(`${providerLabel} error ${res.status}: ${msg}`, { status: res.status });
}

const TOO_LONG = /context.?(length|window)|too many tokens|maximum.{0,40}tokens|prompt is too long|too large|exceeds? the (maximum|limit)|reduce the length/i;
const QUOTA = /quota|credit|billing|insufficient|payment/i;
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504, 520, 522, 524, 529]);

/** Wait ms, but give up straight away if the user presses Stop. */
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  });
}

/**
 * fetch() that retries brief outages: rate limits, overloads (Anthropic 529), 5xx and dropped
 * connections. Only the request is retried, never a half-read stream, so text is never duplicated.
 * Out-of-credit 429s aren't retried (waiting won't help). Honours Retry-After up to 20 s.
 * `retryPolicy.delays` can be shortened by tests.
 */
export const retryPolicy = { delays: [1000, 3000, 8000] };
export async function fetchWithRetry(url, init, onRetry) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try { res = await fetch(url, init); } catch (e) {
      if (e?.name === "AbortError" || attempt >= retryPolicy.delays.length) throw e;
      onRetry?.(attempt + 1, "network");
      await sleep(retryPolicy.delays[attempt], init.signal); continue;
    }
    if (res.ok || !RETRYABLE.has(res.status) || attempt >= retryPolicy.delays.length) return res;
    if (res.status === 429) {
      const body = await res.clone().text().catch(() => "");
      if (QUOTA.test(body)) return res;
    }
    const after = Number(res.headers.get("retry-after"));
    const wait = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 20000) : retryPolicy.delays[attempt];
    onRetry?.(attempt + 1, res.status);
    await sleep(wait, init.signal);
  }
}

/** Parse a Server-Sent Events stream, calling onEvent(eventName, dataString) for each event. */
export async function readSSE(body, onEvent) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i).replace(/^\r?\n\r?\n/, "");
      let event = "message"; const data = [];
      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      }
      if (data.length) onEvent(event, data.join("\n"));
    }
    if (done) break;
  }
}

/** Accumulates Anthropic stream events into text blocks with cited segment sets (exported for tests). */
export function anthropicAccumulator() {
  const blocks = [];
  const state = { model: "", stopReason: null, blocks };
  state.handle = (event, data) => {
    const ev = JSON.parse(data);
    switch (ev.type) {
      case "message_start": state.model = ev.message?.model || ""; break;
      case "content_block_start":
        if (ev.content_block?.type === "text") {
          const cited = new Set();
          for (const c of ev.content_block.citations || []) citationSegments(c).forEach((x) => cited.add(x));
          blocks[ev.index] = { text: ev.content_block.text || "", cited };
        }
        break;
      case "content_block_delta": {
        const b = blocks[ev.index];
        if (!b) break;
        if (ev.delta?.type === "text_delta") b.text += ev.delta.text;
        else if (ev.delta?.type === "citations_delta") citationSegments(ev.delta.citation).forEach((x) => b.cited.add(x));
        break;
      }
      case "message_delta": state.stopReason = ev.delta?.stop_reason ?? state.stopReason; break;
      case "error": throw ev.error?.type === "overloaded_error"
        ? new LLMError("Claude is overloaded right now. Wait a minute and try again (your notes are safe).", { kind: "overloaded", status: 529 })
        : new LLMError(`Anthropic stream error: ${ev.error?.message || data}`);
      default: break;
    }
  };
  state.text = () => blocks.filter(Boolean).map((b) => b.text).join("");
  return state;
}

/**
 * Generate text about a meeting.
 * @returns {Promise<{lines:{text:string,citations:Set<number>}[], text:string, model:string}>}
 * lines carry transcript-segment citations (indices into `segments`).
 */
export async function generate(cfg, { system, segments, userText, maxTokens = 16000, effort = "medium", onText, onRetry, signal, task }) {
  const p = PROVIDERS[cfg.provider];
  if (p?.kind === "device") return deviceGenerate(task);
  if (!p) throw new LLMError("Choose an AI provider in Settings.");
  onRetry = onRetry || cfg.onRetry;
  if (p.kind === "mock") return mockGenerate({ system, segments, userText, onText, signal });
  const key = (cfg.key || "").trim();
  if (!key && !p.keyOptional) throw new LLMError(`Add your ${p.label} API key in Settings first.`, { kind: "auth" });
  const base = baseFor(cfg, p);
  const model = (cfg.model || p.defaultModel || "").trim();
  if (!model) throw new LLMError(`Choose a ${p.label} model in Settings (press "Check key" to load the list).`, { kind: "model" });

  if (p.kind === "anthropic") {
    const res = await fetchWithRetry(`${p.base}/messages`, {
      method: "POST", signal, headers: anthropicHeaders(key, model),
      body: JSON.stringify(anthropicBody({ model, system, segments, userText, maxTokens, effort })),
    }, onRetry);
    if (!res.ok) throw await httpError(res, p.label);
    const acc = anthropicAccumulator();
    await readSSE(res.body, (event, data) => { acc.handle(event, data); if (onText) onText(acc.text()); });
    if (acc.stopReason === "refusal") throw new LLMError("Claude declined this request. Try rephrasing or another model.", { kind: "refusal" });
    return { lines: linesFromBlocks(acc.blocks.filter(Boolean)), text: acc.text(), model: acc.model || model, truncated: acc.stopReason === "max_tokens" };
  }

  // OpenAI-compatible
  const messages = [
    { role: "system", content: system + (segments.length ? CITE_INSTRUCTION : "") },
    { role: "user", content: (segments.length ? transcriptText(segments) + "\n\n" : "") + userText },
  ];
  const post = (stream) => fetchWithRetry(`${base}/chat/completions`, {
    method: "POST", signal,
    headers: { "content-type": "application/json", ...bearer(key) },
    body: JSON.stringify({ model, messages, stream }),
  }, onRetry);
  const done = (text, usedModel, finish) => {
    const lines = extractRefMarkers(text).map((l) => ({ text: l.text, citations: new Set([...l.citations].filter((i) => i >= 0 && i < segments.length)) }));
    return { lines, text: lines.map((l) => l.text).join("\n"), model: usedModel, truncated: finish === "length" };
  };
  const res = await post(true);
  if (!res.ok) {
    const err = await httpError(res, p.label);
    // OpenAI won't stream some models for unverified organisations; fall back to one non-streamed reply.
    if (res.status !== 400 || !/verif/i.test(err.message) || !/stream/i.test(err.message)) throw err;
    const r2 = await post(false);
    if (!r2.ok) throw await httpError(r2, p.label);
    const j = await r2.json();
    const ch = j.choices?.[0];
    const text = ch?.message?.content || "";
    if (onText) onText(text.replace(/\s*\{#[0-9#,\s]*\}?/g, ""));
    return done(text, j.model || model, ch?.finish_reason);
  }
  let text = "", finish = null, usedModel = model;
  await readSSE(res.body, (_event, data) => {
    if (data.trim() === "[DONE]") return;
    const j = JSON.parse(data);
    if (j.error) throw new LLMError(`${p.label}: ${j.error.message || JSON.stringify(j.error)}`);
    usedModel = j.model || usedModel;
    const ch = j.choices?.[0];
    if (ch?.delta?.content) { text += ch.delta.content; if (onText) onText(text.replace(/\s*\{#[0-9#,\s]*\}?/g, "")); }
    if (ch?.finish_reason) finish = ch.finish_reason;
  });
  return done(text, usedModel, finish);
}

/** The no-key engine: works from the task's data (notes, transcript, question), not from a prompt. */
const DEVICE_TASKS = { enhance: instantEnhance, fill: instantFill, catchUp: instantCatchUp, ask: instantAsk, askAll: instantAskAll, title: (t) => [{ text: instantTitle(t), citations: new Set() }] };
async function deviceGenerate(task) {
  const run = DEVICE_TASKS[task?.kind];
  if (!run) throw new LLMError("This needs an AI provider. Add one in Settings.", { kind: "auth" });
  const lines = run(task);
  return { lines, text: lines.map((l) => l.text).join("\n"), model: INSTANT_MODEL, truncated: false };
}

const bearer = (key) => (key ? { authorization: `Bearer ${key}` } : {});

function baseFor(cfg, p) {
  if (!p.custom) return p.base;
  const base = normaliseBase(cfg.base);
  if (!base) throw new LLMError(cfg.base ? "That service address doesn't look right. Use its https:// address, or http://localhost:… for an app on this computer." : "Enter the service's address in Settings (for example http://localhost:11434 for Ollama).", { kind: "model" });
  return base;
}

/** Check a key and list available models. */
export async function listModels(cfg) {
  const p = PROVIDERS[cfg.provider];
  if (p.kind === "mock" || p.kind === "device") return p.models;
  const key = (cfg.key || "").trim();
  if (!key && !p.keyOptional) throw new LLMError("Paste a key first.", { kind: "auth" });
  if (p.kind === "anthropic") {
    const res = await fetch(`${p.base}/models?limit=100`, { headers: anthropicHeaders(key) });
    if (!res.ok) throw await httpError(res, p.label);
    const j = await res.json();
    // Only offer models that accept what we send (output_config.effort); older ones would fail with 400.
    const ok = (j.data || []).filter((m) => m.capabilities?.effort?.supported !== false);
    const ids = ok.map((m) => m.id);
    return [...new Set([...p.models.filter((m) => ids.includes(m)), ...ids])];
  }
  const base = baseFor(cfg, p);
  if (p.keyCheck) {
    const kr = await fetch(`${base}${p.keyCheck}`, { headers: bearer(key) });
    if (!kr.ok) throw await httpError(kr, p.label);
  }
  const res = await fetch(`${base}/models`, { headers: bearer(key) });
  if (!res.ok) throw await httpError(res, p.label);
  const j = await res.json();
  // Most services return {data:[…]}; Together returns a bare array and marks each model's type.
  const list = Array.isArray(j) ? j : (j.data || j.models || []);
  const ids = list.filter((m) => !m.type || /chat|language/i.test(m.type))
    .map((m) => (m.id || m.name || "").replace(/^models\//, "")).filter(Boolean);
  return sortChatModels(ids);
}

/** Drop obviously non-chat models and put likely-good defaults first (exported for tests). */
export function sortChatModels(ids) {
  const skip = /(embed|whisper|tts|dall-e|image|audio|realtime|moderation|transcribe|search|babbage|davinci|guard|vision-preview|ocr|rerank)/i;
  const prefs = [/^gpt-5(\.\d+)?$/, /^gpt-5/, /^gpt-4\.1$/, /^gpt-4o$/, /gemini-.*pro/, /gemini-.*flash/, /claude/, /^grok-\d/, /^grok/, /mistral-(large|medium)-latest/, /mistral-(large|medium)/, /^deepseek-chat$/, /deepseek/, /llama-3\.3-70b/, /llama/, /qwen/];
  const rank = (id) => { const i = prefs.findIndex((r) => r.test(id)); return i < 0 ? prefs.length : i; };
  return ids.filter((id) => !skip.test(id)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

// ---------- offline mock (deterministic) ----------

function bestSegment(line, segments, used) {
  const t = tokens(line);
  let best = -1, score = 0;
  segments.forEach((s, i) => {
    let n = 0; tokens(s.text).forEach((w) => { if (t.has(w)) n++; });
    if (n > score && !used.has(i)) { best = i; score = n; }
  });
  return best;
}

async function mockGenerate({ system, segments, userText, onText, signal }) {
  const blocks = [];
  const used = new Set();
  const notes = (userText.match(/<user_notes>\n([\s\S]*?)\n<\/user_notes>/) || [])[1] || "";
  const add = (text, cite) => blocks.push({ text, cited: new Set(cite >= 0 ? [cite] : []) });
  const isEnhance = system.startsWith("You write meeting notes");
  const isFill = system.startsWith("You help the user take notes");
  if (system.startsWith("You answer questions across")) {
    const titles = [...userText.matchAll(/<meeting title="([^"]*)" date="([^"]*)"/g)].map((m) => `- ${m[1]} (${m[2]})`);
    add(`Offline demo: a real AI would answer from these ${titles.length} meeting(s):\n${titles.join("\n")}\n`);
    return streamMock(blocks, onText, signal, "offline-demo");
  }
  if (system.startsWith("Write a short title")) {
    const head = (userText.match(/^#{2,3}\s+(?!Topics|Decisions|Action items|Open questions|Also discussed|From your notes|About these notes)(.+)$/m) || [])[1];
    add(head ? head.replace(/\?$/, "").trim() : "Offline demo meeting");
    return streamMock(blocks, onText, signal, "offline-demo");
  }
  if (isEnhance && segments[0]?.text?.startsWith("Morning everyone. Did anyone actually")) {
    // The built-in sample meeting: show a hand-written example of what real notes look like.
    for (const [text, cites] of sampleExample(/hiring plan/i.test(notes))) blocks.push({ text, cited: new Set(cites) }, { text: "\n", cited: new Set() });
    return streamMock(blocks, onText, signal, "example notes (pre-written, offline)");
  }
  const example = isEnhance && exampleFor(segments);
  if (example) {
    // One of the other sample meetings: same idea, a hand-written example of real notes.
    for (const [text, cites] of example) blocks.push({ text, cited: new Set(cites) }, { text: "\n", cited: new Set() });
    return streamMock(blocks, onText, signal, "example notes (pre-written, offline)");
  }
  if (isEnhance) {
    add("## Topics\n");
    const userLines = notes.startsWith("(") ? [] : userNoteLines(notes.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
    for (const u of userLines) {
      add(`### ${u.replace(/\?$/, "")}\n- [noted] ${u}\n`);
      const i = bestSegment(u, segments, used);
      if (i >= 0) { used.add(i); add(`  - [ai] ${segments[i].text.slice(0, 110)}`, i); add("\n"); }
    }
    const extra = segments.map((_, i) => i).filter((i) => !used.has(i)).slice(0, 3);
    if (!userLines.length || extra.length) add("### Also discussed\n");
    for (const i of extra) { add(`- [ai] ${segments[i].text.slice(0, 110)}`, i); add("\n"); }
    add("## About these notes\n- [ai] Offline demo: connect a real AI provider in Settings for real notes.\n");   // not under "Action items", or it would show up as a task
  } else if (isFill) {
    const target = (userText.match(/<target>\n?([\s\S]*?)\n?<\/target>/) || [])[1] || "";
    const i = bestSegment(target, segments, used);
    if (i >= 0) { add(`- [ai] ${segments[i].text.slice(0, 120)}`, i); add("\n"); }
    else add("- [ai] Nothing noted yet.\n");
  } else {
    const last = segments.slice(-3);
    for (const s of last) { const i = segments.indexOf(s); add(`- ${s.text.slice(0, 100)}`, i); add("\n"); }
    if (!last.length) add("- Nothing yet — the transcript is empty.\n");
  }
  return streamMock(blocks, onText, signal, "offline-demo");
}

async function streamMock(blocks, onText, signal, model) {
  let shown = "";
  for (const b of blocks) {
    for (const ch of b.text.match(/.{1,12}/gs) || []) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      shown += ch; if (onText) onText(shown);
      await new Promise((r) => setTimeout(r, 4));
    }
  }
  return { lines: linesFromBlocks(blocks), text: shown, model, truncated: false };
}

/** Hand-written notes for the sample meeting, in the same tagged + cited form a real model returns. */
function sampleExample(withHiring) {
  return [
    ["## Status by project", []],
    ["### Launch", []],
    ["- [noted] Launch date: moved from Jan 13 to **Jan 20**", [4, 8]],
    ["  - [ai] Why: App Store review takes 4–6 days, leaving no buffer if it's rejected once", [3, 4]],
    ["- [noted] Budget: $10K", []],
    ["  - [ai] Transcript suggests finance approved **$15K**, not $10K (please confirm)", [15]],
    ["- [ai] Month-one signups: ~50K — explicitly a rough guess, not for decks", [18]],
    ["### Beta quality", []],
    ["- [noted] Crash rate: 1.8% across 412 beta testers, mostly one Android login bug", [9]],
    ["  - [ai] Launch target is under 1%; iOS already at 0.4%", [10, 12]],
    ["### Onboarding", []],
    ["- [ai] Three versions of the screens; final screens due Monday the 21st", [13]],
    ["### Pricing", []],
    ["- [ai] $4.99 vs $6.99/month still open — Priya leans $6.99 but wants the survey first (closes Wednesday)", [22, 23, 24, 25]],
    ...(withHiring ? [["## Hiring plan", []], ["- [ai] Nothing noted.", []]] : []),
    ["## Risks & mitigations", []],
    ["- [ai] Android login crash keeps the crash rate above the <1% launch target — Marcus fixing it by Friday", [9, 10]],
    ["- [ai] Pricing can't be finalised until the survey results are in", [25]],
    ["## Decisions", []],
    ["- [ai] Decided: public launch on **January 20th**", [8]],
    ["## Action items", []],
    ["- [noted] Marcus: fix Android login crash (by Friday)", [10]],
    ["- [ai] Dana: final onboarding screens (by Monday the 21st)", [13]],
    ["- [ai] Priya: bring survey results to next Tuesday's meeting", [26]],
    ["- [ai] Priya: draft the press email to the three newsletters (by Thursday)", [27]],
  ];
}
