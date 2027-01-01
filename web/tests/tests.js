// Browser tests for the web demo. Run: python3 web/tools/run_tests.py  (headless Chrome), or open
// http://localhost:8123/web/tests/ while serving the repo root.
import { cutLines, holdCuts, lineKey, ownWords, silence, silenceParts, soundSpans } from "../js/cut.js";
import { answerAsk, answerOut, carryOver, dropLines, forgetTyped, fromMark, goneLines, markSources, outgoing, toStore } from "../js/typed.js";
import { alreadySaved, asMeeting, notePage, packLink, shareable, unpackLink } from "../js/sharelink.js";
import { citationSegments, resolvedDates, extractRefMarkers, linesFromBlocks, reconcile, toMarkdown, transcriptText, unsupportedDetails, userNoteLines } from "../js/postprocess.js";
import { anthropicAccumulator, anthropicBody, fetchWithRetry, generate, guessProvider, listModels, LLMError, normaliseBase, PROVIDERS, readSSE, retryPolicy, sortChatModels } from "../js/llm.js";
import { deepgramSegments, RecordingSession, splitSentences } from "../js/transcribe.js";
import { PROMPTS, TEMPLATES, SAMPLE_MEETING, SAMPLES } from "../js/data.js";
import { exampleFor } from "../js/examples.js";
import { instantAsk, instantAskAll } from "../js/ask.js";
import { findCorrections } from "../js/corrections.js";
import { Ranker, shortlist } from "../js/ranker.js";
import { isEcho, LiveText, resampler } from "../js/live.js";
import { asNote, figures, keepsMeaning } from "../js/rewrite.js";
import { condense, inferSpeakers, instantCatchUp, instantEnhance, instantFill, instantTitle, leftOut, sentenceUnits, tidy } from "../js/instant.js";
import { numberValues } from "../js/words.js";
import { autoSelectTemplate, hasHint, transcriptStart } from "../js/templates.js";
import { RecordingWatch } from "../js/watch.js";
import { agendaFrom, agendaNotes, parseIcs, parseIcsDate, personName, rankEvents } from "../js/ics.js";
import { folders, highlight, parseQuery, searchMeetings, snippet, storageUse } from "../js/search.js";
import { deepgramKeyterms, MAX_TERMS, parseVocab, transcriptionPrompt } from "../js/vocab.js";
import { labelLines, VoiceEngine, VOICE_MODELS, whoWhen } from "../js/voices.js";
import { mergeMeetings, repairMeeting } from "../js/keep.js";
import { backupStatus, forgetInDamaged, loadAudio, saveAudio } from "../js/store.js";
import { briefMarkdown, isRealName, peopleIndex, peopleInMeeting, personBrief } from "../js/people.js";
import { mailtoLink, markdownExport, MAILTO_LIMIT, plainText, shortText, slackText, speakers } from "../js/share.js";
import { actionsIcs, actionsMarkdown, allActions, extractActions, owners, parseItem, resolveDue } from "../js/actions.js";
import { cutAtQuiet, phrasesToSegments, SPEECH_MODELS, SpeechEngine, speechChoices, wordsToSegments } from "../js/speech.js";
import { deepgramFileSegments, encodeWav, transcribeFile, whisperSegments } from "../js/upload.js";

const results = [];
const skipped = [];
let current = "";
const eq = (a, b, msg) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  results.push({ ok, name: `${current}: ${msg}`, detail: ok ? "" : `\n    expected ${JSON.stringify(b)}\n    got      ${JSON.stringify(a)}` });
};
const ok = (cond, msg) => eq(!!cond, true, msg);
async function test(name, fn) {
  current = name;
  document.getElementById("results").textContent = `running: ${name} (${results.length} checks so far)`;   // shows where a hang is
  try { await fn(); } catch (e) { results.push({ ok: false, name: `${name}: threw`, detail: `\n    ${e.stack || e}` }); }
}
function streamOf(text, chunk = 7) {
  const enc = new TextEncoder();
  let i = 0;
  return new ReadableStream({ pull(c) { if (i >= text.length) { c.close(); return; } c.enqueue(enc.encode(text.slice(i, i + chunk))); i += chunk; } });
}
const sse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");

// ---------- post-processing parity with Python/Swift ----------
const parity = await (await fetch("parity.json")).json();
for (const c of parity.cases) {
  await test(`parity ${c.name}`, () => {
    const lines = linesFromBlocks(c.blocks.map((b) => ({ text: b.text, cited: b.cited })));
    const r = reconcile(lines, c.notes, { transcript: transcriptText(parity.segments), meetingDate: c.meeting_date });
    eq(toMarkdown(r.lines, parity.segments), c.expected_markdown, "markdown");
    eq(r.lines.map((l) => l.flags), c.expected_flags, "flags");
    eq(userNoteLines(c.notes), c.expected_user_lines, "user lines");
    eq(r.stats, c.expected_stats, "stats");
  });
}

await test("unsupported details (same cases as Python)", () => {
  const T = "Speaker 1: Launch moves to January 20th. Marcus will fix the crash by Friday.\nSpeaker 2: We have twelve testers and a 1.8 percent crash rate. Budget is 10K.";
  eq(unsupportedDetails("Launch on Jan 20", T), [], "date in transcript");
  eq(unsupportedDetails("Launch on Jan 23", T), ["23"], "invented day");
  eq(unsupportedDetails("12 testers, 1.8% crash rate", T), [], "spoken 'twelve' counts");
  eq(unsupportedDetails("Budget $15K", T), ["15"], "invented amount");
  eq(unsupportedDetails("Due Thursday", T), ["d:thursday"], "invented weekday");
  eq(unsupportedDetails("Ship by March 3", T), ["3", "m:mar"], "invented month + day");
  eq(unsupportedDetails("May we ship?", T), [], "'may' the verb");
  eq(unsupportedDetails("Budget $15K", T, "budget 15K?"), [], "user's notes count");
  eq(unsupportedDetails("Sam: fix crash", T, "", { checkOwner: true }), ["owner:Sam"], "invented owner");
  eq(unsupportedDetails("Marcus: fix crash (by Friday)", T, "", { checkOwner: true }), [], "real owner");
  eq(unsupportedDetails("Sam: fix crash", T), [], "owner only checked in action items");
});

await test("citations", () => {
  eq(citationSegments({ type: "content_block_location", start_block_index: 3, end_block_index: 5 }), [3, 4], "end exclusive");
  eq(citationSegments({ type: "content_block_location", start_block_index: 3, end_block_index: 3 }), [3], "degenerate range");
  eq(citationSegments({ type: "char_location", start_char_index: 0 }), [], "other types ignored");
  const m = extractRefMarkers("- [ai] Launch moved {#4}\n- [ai] Budget $15K {#15, #16}\nplain");
  eq(m.map((l) => l.text), ["- [ai] Launch moved", "- [ai] Budget $15K", "plain"], "markers stripped");
  eq(m.map((l) => [...l.citations]), [[4], [15, 16], []], "marker citations");
});

await test("anthropic stream accumulation", async () => {
  const events = [
    { type: "message_start", message: { model: "claude-opus-5-5" } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "## Topics\n- [ai] Launch moved to " } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 1, delta: { type: "citations_delta", citation: { type: "content_block_location", start_block_index: 4, end_block_index: 6 } } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Jan 20" } },
    { type: "content_block_stop", index: 1 },
    { type: "content_block_start", index: 2, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 2, delta: { type: "text_delta", text: "\n- [noted] budget 10K\n" } },
    { type: "message_delta", delta: { stop_reason: "end_turn" } },
    { type: "message_stop" },
  ];
  const acc = anthropicAccumulator();
  await readSSE(streamOf(sse(events), 5), (ev, data) => acc.handle(ev, data));
  eq(acc.model, "claude-opus-5-5", "model");
  const lines = linesFromBlocks(acc.blocks);
  eq(lines.map((l) => l.text), ["## Topics", "- [ai] Launch moved to Jan 20", "- [noted] budget 10K"], "lines");
  eq([...lines[1].citations], [4, 5], "citation on the right line");
});

await test("anthropic request + generate (mock fetch)", async () => {
  const segs = SAMPLE_MEETING.segments.slice(0, 3);
  const body = anthropicBody({ model: "claude-opus-5-5", system: "S", segments: segs, userText: "U" });
  eq(body.messages[0].content[0].source.content.length, 3, "one document block per segment");
  eq(body.messages[0].content[0].citations, { enabled: true }, "citations on");
  eq(body.fallbacks, "default", "fallbacks on for opus");
  eq(anthropicBody({ model: "claude-haiku-5-5", system: "S", segments: [], userText: "U" }).fallbacks, undefined, "no fallbacks for haiku");
  eq(anthropicBody({ model: "claude-haiku-5-5", system: "S", segments: [], userText: "U" }).messages[0].content.length, 1, "no empty document");
  const realFetch = window.fetch;
  let seen;
  window.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(streamOf(sse([
      { type: "message_start", message: { model: "claude-opus-5-5" } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "- [ai] Hi" } },
      { type: "content_block_delta", index: 0, delta: { type: "citations_delta", citation: { type: "content_block_location", start_block_index: 1, end_block_index: 2 } } },
      { type: "message_delta", delta: { stop_reason: "end_turn" } }])), { status: 200 });
  };
  try {
    const res = await generate({ provider: "anthropic", key: "sk-test", model: "claude-opus-5-5" }, { system: "S", segments: segs, userText: "U" });
    eq(seen.url, "https://api.anthropic.com/v1/messages", "endpoint");
    eq(seen.init.headers["anthropic-dangerous-direct-browser-access"], "true", "browser header");
    eq(seen.init.headers["x-api-key"], "sk-test", "key header");
    eq(JSON.parse(seen.init.body).stream, true, "streams");
    eq([...res.lines[0].citations], [1], "citations parsed");
    window.fetch = async () => new Response(JSON.stringify({ error: { message: "invalid x-api-key" } }), { status: 401 });
    let err; try { await generate({ provider: "anthropic", key: "bad", model: "claude-opus-5-5" }, { system: "S", segments: segs, userText: "U" }); } catch (e) { err = e; }
    ok(err instanceof LLMError && err.kind === "auth", "401 → auth error");
    window.fetch = async () => new Response(streamOf(sse([{ type: "message_delta", delta: { stop_reason: "refusal" } }])), { status: 200 });
    err = null; try { await generate({ provider: "anthropic", key: "k", model: "claude-opus-5-5" }, { system: "S", segments: segs, userText: "U" }); } catch (e) { err = e; }
    ok(err && err.kind === "refusal", "refusal surfaced");
  } finally { window.fetch = realFetch; }
});

await test("openai-compatible generate (mock fetch)", async () => {
  const realFetch = window.fetch;
  let seen;
  const chunks = ["- [ai] Launch moved ", "to Jan 20 {#", "4}\n- [noted] budget 10K\n- [ai] Bogus {#999}"];
  window.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(streamOf(chunks.map((c) => `data: ${JSON.stringify({ model: "gpt-x", choices: [{ delta: { content: c } }] })}\n\n`).join("") + "data: [DONE]\n\n", 9), { status: 200 });
  };
  try {
    const res = await generate({ provider: "openai", key: "sk-o", model: "gpt-x" }, { system: "SYS", segments: SAMPLE_MEETING.segments, userText: "U" });
    eq(seen.url, "https://api.openai.com/v1/chat/completions", "endpoint");
    eq(seen.init.headers.authorization, "Bearer sk-o", "bearer");
    const sent = JSON.parse(seen.init.body);
    ok(sent.messages[0].content.includes("{#12}"), "citation instruction added");
    ok(sent.messages[1].content.includes("[#4 00:00:32]"), "numbered transcript");
    eq(res.lines.map((l) => l.text), ["- [ai] Launch moved to Jan 20", "- [noted] budget 10K", "- [ai] Bogus"], "lines");
    eq(res.lines.map((l) => [...l.citations]), [[4], [], []], "out-of-range citation dropped");
  } finally { window.fetch = realFetch; }
});

await test("openai: retries without streaming for unverified orgs (mock fetch)", async () => {
  const realFetch = window.fetch;
  const bodies = [];
  window.fetch = async (url, init) => {
    const b = JSON.parse(init.body); bodies.push(b);
    if (b.stream) return new Response(JSON.stringify({ error: { message: "Your organization must be verified to stream this model." } }), { status: 400 });
    return new Response(JSON.stringify({ model: "gpt-5", choices: [{ message: { content: "- [ai] Launch moved {#4}" }, finish_reason: "stop" }] }), { status: 200 });
  };
  try {
    const res = await generate({ provider: "openai", key: "sk-o", model: "gpt-5" }, { system: "S", segments: SAMPLE_MEETING.segments, userText: "U" });
    eq(bodies.map((b) => b.stream), [true, false], "streamed, then not");
    eq(res.lines.map((l) => [l.text, [...l.citations]]), [["- [ai] Launch moved", [4]]], "non-streamed reply parsed");
  } finally { window.fetch = realFetch; }
});

await test("check key (mock fetch)", async () => {
  const realFetch = window.fetch;
  try {
    // OpenRouter's model list is public, so the key itself must be checked.
    window.fetch = async (url) => url.endsWith("/key") ? new Response("{}", { status: 401 }) : new Response(JSON.stringify({ data: [{ id: "x/y" }] }), { status: 200 });
    let err = null; try { await listModels({ provider: "openrouter", key: "sk-or-bad" }); } catch (e) { err = e; }
    ok(err instanceof LLMError && err.kind === "auth", "bad OpenRouter key rejected");
    // Anthropic: hide models that can't take output_config.effort (they'd fail with 400).
    window.fetch = async () => new Response(JSON.stringify({ data: [
      { id: "claude-old-1", capabilities: { effort: { supported: false } } },
      { id: "claude-opus-5-5", capabilities: { effort: { supported: true } } },
      { id: "claude-sonnet-5-5" }] }), { status: 200 });
    eq(await listModels({ provider: "anthropic", key: "k" }), ["claude-opus-5-5", "claude-sonnet-5-5"], "only models that accept effort");
  } finally { window.fetch = realFetch; }
});

await test("many AI providers", async () => {
  for (const id of ["openai", "gemini", "xai", "mistral", "deepseek", "openrouter", "groq", "together", "cerebras", "custom"]) ok(PROVIDERS[id]?.kind === "openai", `${id} available`);
  // Keys pasted under the wrong provider are recognised; keys that fit the chosen provider are left alone.
  eq(guessProvider("sk-proj-abc", "anthropic"), "openai", "OpenAI key under Anthropic");
  eq(guessProvider("AIzaSyabc", "openai"), "gemini", "Gemini key");
  eq(guessProvider("xai-abc", "mistral"), "xai", "Grok key");
  eq(guessProvider("sk-ant-abc", "deepseek"), "anthropic", "Claude key under DeepSeek");
  eq(guessProvider("sk-abc123", "deepseek"), null, "DeepSeek key (sk-) not mistaken for OpenAI");
  eq(guessProvider("sk-abc123", "custom"), null, "custom service keys never switched");
  eq(guessProvider("abc123", "mistral"), null, "unknown shape → no guess");
  // Service addresses for "Other".
  eq(normaliseBase("localhost:11434"), "http://localhost:11434/v1", "Ollama shorthand");
  eq(normaliseBase("http://127.0.0.1:1234/v1/"), "http://127.0.0.1:1234/v1", "LM Studio");
  eq(normaliseBase("https://api.fireworks.ai/inference/v1/chat/completions"), "https://api.fireworks.ai/inference/v1", "pasted full endpoint");
  eq(normaliseBase("api.perplexity.ai"), "https://api.perplexity.ai", "https added");
  eq(normaliseBase("http://example.com/v1"), "", "plain http only for this computer");
  eq(normaliseBase("not a url"), "", "junk rejected");

  const realFetch = window.fetch;
  try {
    let seen;
    window.fetch = async (url, init) => { seen = { url, init }; return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: "- [ai] Hi {#0}" }, finish_reason: "stop" }] }) + "\n\ndata: [DONE]\n\n", { status: 200 }); };
    const res = await generate({ provider: "custom", key: "", model: "llama3.2", base: "localhost:11434" }, { system: "S", segments: SAMPLE_MEETING.segments, userText: "U" });
    eq(seen.url, "http://localhost:11434/v1/chat/completions", "custom endpoint");
    ok(!("authorization" in seen.init.headers), "no key → no auth header (Ollama)");
    eq(res.lines.map((l) => l.text), ["- [ai] Hi"], "custom reply parsed");
    await generate({ provider: "xai", key: "xai-k", model: "grok-4" }, { system: "S", segments: [], userText: "U" });
    eq(seen.url, "https://api.x.ai/v1/chat/completions", "Grok endpoint");
    await generate({ provider: "deepseek", key: "sk-d", model: "deepseek-chat" }, { system: "S", segments: [], userText: "U" });
    eq(seen.url, "https://api.deepseek.com/chat/completions", "DeepSeek endpoint");
    let err = null; try { await generate({ provider: "custom", key: "", model: "m", base: "" }, { system: "S", segments: [], userText: "U" }); } catch (e) { err = e; }
    ok(err instanceof LLMError && /address/.test(err.message), "custom without an address explains what to do");
    err = null; try { await generate({ provider: "mistral", key: "", model: "m" }, { system: "S", segments: [], userText: "U" }); } catch (e) { err = e; }
    ok(err instanceof LLMError && err.kind === "auth", "named providers still need a key");
    // Together returns a bare array of models with a type; only chat models are offered.
    window.fetch = async () => new Response(JSON.stringify([{ id: "meta-llama/Llama-3.3-70B", type: "chat" }, { id: "BAAI/bge-large", type: "embedding" }]), { status: 200 });
    eq(await listModels({ provider: "together", key: "t" }), ["meta-llama/Llama-3.3-70B"], "Together model list");
    window.fetch = async () => new Response(JSON.stringify({ data: [{ id: "mistral-embed" }, { id: "codestral-latest" }, { id: "mistral-large-latest" }] }), { status: 200 });
    eq((await listModels({ provider: "mistral", key: "m" }))[0], "mistral-large-latest", "Mistral: best chat model first");
  } finally { window.fetch = realFetch; }
});

await test("provider errors: retry with backoff, clear messages", async () => {
  const realFetch = window.fetch, realDelays = retryPolicy.delays;
  retryPolicy.delays = [5, 5, 5];
  const okStream = () => new Response("data: " + JSON.stringify({ choices: [{ delta: { content: "- [ai] Hi" }, finish_reason: "stop" }] }) + "\n\ndata: [DONE]\n\n", { status: 200 });
  try {
    let calls = 0; const retries = [];
    window.fetch = async () => (++calls < 3 ? new Response("{}", { status: calls === 1 ? 503 : 529 }) : okStream());
    const res = await generate({ provider: "openai", key: "sk-o", model: "m", onRetry: (n, why) => retries.push([n, why]) }, { system: "S", segments: [], userText: "U" });
    eq(calls, 3, "retried twice, then succeeded");
    eq(retries, [[1, 503], [2, 529]], "user told about each retry");
    eq(res.lines.map((l) => l.text), ["- [ai] Hi"], "answer after retry");

    calls = 0;
    window.fetch = async () => { calls++; if (calls === 1) throw new TypeError("Failed to fetch"); return okStream(); };
    await generate({ provider: "openai", key: "sk-o", model: "m" }, { system: "S", segments: [], userText: "U" });
    eq(calls, 2, "dropped connection retried");

    calls = 0;
    window.fetch = async () => { calls++; return new Response(JSON.stringify({ error: { message: "You exceeded your current quota, please check your plan and billing details." } }), { status: 429 }); };
    let err = null; try { await generate({ provider: "openai", key: "sk-o", model: "m" }, { system: "S", segments: [], userText: "U" }); } catch (e) { err = e; }
    eq(calls, 1, "out-of-credit 429 not retried");
    ok(err?.kind === "quota" && /credit/.test(err.message), "out-of-credit message");

    calls = 0;
    window.fetch = async () => { calls++; return new Response("{}", { status: 500 }); };
    err = null; try { await generate({ provider: "anthropic", key: "k", model: "claude-opus-5-5" }, { system: "S", segments: [], userText: "U" }); } catch (e) { err = e; }
    eq(calls, 4, "gives up after 3 retries");
    ok(err instanceof LLMError && err.status === 500, "then reports the error");

    window.fetch = async () => new Response(JSON.stringify({ error: { message: "This model's maximum context length is 128000 tokens. However, your messages resulted in 190000 tokens." } }), { status: 400 });
    err = null; try { await generate({ provider: "groq", key: "gsk_x", model: "m" }, { system: "S", segments: [], userText: "U" }); } catch (e) { err = e; }
    ok(err?.kind === "too_long" && /bigger context/.test(err.message), "too-long meeting explained");

    // Stop during a retry wait gives up at once.
    retryPolicy.delays = [5000];
    window.fetch = async () => new Response("{}", { status: 503 });
    const ac = new AbortController(); setTimeout(() => ac.abort(), 30);
    const t0 = Date.now(); err = null;
    try { await fetchWithRetry("https://x/", { signal: ac.signal }); } catch (e) { err = e; }
    ok(err?.name === "AbortError" && Date.now() - t0 < 2000, "Stop cancels the retry wait");

    // Claude overloaded mid-stream.
    window.fetch = async () => new Response(streamOf(sse([{ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }])), { status: 200 });
    err = null; try { await generate({ provider: "anthropic", key: "k", model: "claude-opus-5-5" }, { system: "S", segments: [], userText: "U" }); } catch (e) { err = e; }
    ok(err?.kind === "overloaded" && /notes are safe/.test(err.message), "overloaded stream explained");
  } finally { window.fetch = realFetch; retryPolicy.delays = realDelays; }
});

await test("long meetings (2.5 hours)", async () => {
  const words = ["budget", "launch", "hiring", "vendor", "roadmap", "pricing", "design", "survey"];
  const segs = Array.from({ length: 1800 }, (_, i) => ({ idx: i, start: i * 5, end: i * 5 + 5, speaker: `Speaker ${i % 4 + 1}`, text: `Point ${i} about the ${words[i % 8]} and what we should do next week for item ${i}.` }));
  const realFetch = window.fetch;
  try {
    let body;
    window.fetch = async (url, init) => { body = JSON.parse(init.body); return new Response(streamOf(sse([
      { type: "message_start", message: { model: "claude-opus-5-5" } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "- [ai] Last item agreed" } },
      { type: "content_block_delta", index: 0, delta: { type: "citations_delta", citation: { type: "content_block_location", start_block_index: 1799, end_block_index: 1800 } } },
      { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: "end_turn" } }, { type: "message_stop" }]), 4096), { status: 200 }); };
    const res = await generate({ provider: "anthropic", key: "k", model: "claude-opus-5-5" }, { system: "S", segments: segs, userText: "U" });
    const doc = body.messages[0].content.find((c) => c.type === "document");
    eq(doc.source.content.length, 1800, "every segment sent as its own citable block");
    eq([...res.lines[0].citations], [1799], "citation to the last minute maps back");
    ok(JSON.stringify(body).length < 1_000_000 * 3, "request fits Claude's 1M-token window");
    // OpenAI-compatible: the whole transcript is numbered; only real line numbers survive.
    window.fetch = async (url, init) => { body = JSON.parse(init.body); return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: "- [ai] End {#1799}\n- [ai] Bad {#1800}" }, finish_reason: "stop" }] }) + "\n\ndata: [DONE]\n\n", { status: 200 }); };
    const r2 = await generate({ provider: "gemini", key: "AIza", model: "gemini-pro" }, { system: "S", segments: segs, userText: "U" });
    ok(body.messages[1].content.includes("[#1799 02:29:55]"), "last line numbered with its timestamp");
    eq(r2.lines.map((l) => [...l.citations]), [[1799], []], "invented line number dropped");
  } finally { window.fetch = realFetch; }
  // Post-processing stays fast on long notes.
  const notes = segs.slice(0, 60).map((s) => `- ${s.text}`).join("\n");
  const out = segs.slice(0, 400).map((s, i) => ({ text: `- [ai] ${s.text}`, citations: new Set([i]) }));
  const t0 = performance.now();
  const r = reconcile(out, notes, segs);
  ok(performance.now() - t0 < 3000, `reconcile 400 lines × 60 notes in ${Math.round(performance.now() - t0)} ms`);
  eq(r.stats.user_lines, 60, "all 60 user lines counted");
  eq(r.stats.user_lines_preserved + r.stats.user_lines_restored, 60, "every user line kept");
});

await test("template auto-select (shared vectors with Python + Swift)", async () => {
  const v = await (await fetch("../../prompt-lab/tests/autoselect_vectors.json")).json();
  ok(v.cases.length >= 20, "vectors loaded");
  for (const c of v.cases) eq(autoSelectTemplate(c.title, c.transcript), c.expected, `${c.title || "(no title)"} / ${c.transcript.slice(0, 30)}`);
  ok(!hasHint("client onboarding", "board") && hasHint("two lectures", "lecture"), "whole words only");
  eq(transcriptStart([{ start: 10, text: "a" }, { start: 200, text: "b" }]), "a", "first 3 minutes only");
  for (const t of TEMPLATES) ok(t.sections.length >= 2 && t.purpose.length > 40, `${t.id} has a purpose and sections`);
});

await test("silent microphone / no-words watch", () => {
  const w = new RecordingWatch({ silentAfter: 15, noWordsAfter: 90 });
  w.reset(0);
  eq(w.level(0.3, 1), null, "sound: nothing to report");
  eq(w.level(0, 10), null, "short quiet is fine");
  eq(w.level(0, 16.5), "silent", "15 s of digital silence → warn");
  eq(w.level(0, 20), null, "warned once, not every frame");
  eq(w.level(0.2, 21), "ok", "sound again → clear the warning");
  w.words(21);
  eq(w.level(0.2, 100), null, "words recently → ok");
  eq(w.level(0.2, 112), "no-words", "sound but no words for 90 s → warn");
  w.words(113);
  eq(w.level(0.2, 113.1), "ok", "words again → clear");
  w.reset(500);
  eq(w.level(0, 505), null, "resume resets the clocks (pauses aren't silence)");
});

await test("action items: parsing", () => {
  eq(parseItem("Marcus: fix Android login crash (by Friday)"), { text: "fix Android login crash", owner: "Marcus", due: "Friday" }, "owner + due in brackets");
  eq(parseItem("**Priya**: draft the press email by Thursday"), { text: "draft the press email", owner: "Priya", due: "Thursday" }, "bold owner, 'by Thursday'");
  eq(parseItem("Owner unclear: book the venue (by Jan 20)"), { text: "book the venue", owner: null, due: "Jan 20" }, "unclear owner → none");
  eq(parseItem("Dana — final screens (by Monday the 21st)"), { text: "final screens", owner: "Dana", due: "Monday the 21st" }, "dash separator, dated");
  eq(parseItem("Decision: we ship on Tuesday"), { text: "Decision: we ship on Tuesday", owner: null, due: null }, "'Decision:' isn't a person");
  eq(parseItem("Send the recap to the whole team (see Slack)"), { text: "Send the recap to the whole team (see Slack)", owner: null, due: null }, "brackets that aren't dates stay");
  eq(parseItem("[ ] TODO: renew domain"), { text: "renew domain", owner: null, due: null }, "checkbox + TODO prefix");
  eq(parseItem("Sam Lee: send deck (2026-01-09)").due, "2026-01-09", "ISO date");
  eq(parseItem("the team agreed that marketing: is next").owner, null, "lower-case sentence isn't an owner");
});

await test("action items: across meetings", () => {
  const segs = [{ idx: 0, start: 5, text: "Marcus will fix it" }, { idx: 1, start: 65, text: "Priya sends the email" }];
  const L = (kind, body, extra = {}) => ({ kind, body, indent: "", bullet: kind !== "heading", citations: [], ...extra });
  const m1 = { id: "m1", title: "Launch sync", createdAt: 2000, segments: segs, enhanced: { lines: [
    L("heading", "## Decisions"), L("ai", "Decided: launch Jan 20", { citations: [0] }),
    L("heading", "## Action items"),
    L("noted", "Marcus: fix Android login crash (by Friday)", { citations: [0] }),
    L("ai", "Priya: draft the press email (by Thursday)", { citations: [1, 99] }),
    L("ai", "Owner unclear: book the venue"),
    L("ai", "Marcus: fix Android login crash (by Friday)"),        // duplicate
    L("heading", "## Open questions"), L("ai", "Who owns QA?") ] }, actionsDone: {} };
  const m2 = { id: "m2", title: "1:1 with Priya", createdAt: 3000, segments: [], enhanced: { lines: [
    L("heading", "## Commitments"), L("ai", "**Priya**:"), L("ai", "send the survey", { indent: "  " }), L("ai", "book user tests", { indent: "  " }),
    L("ai", "Me:"), L("ai", "review the doc (by EOD)", { indent: "  " }),
    L("heading", "### Next steps"), L("ai", "None.") ] } };
  const m3 = { id: "m3", title: "Not enhanced", createdAt: 1000, notes: "agenda\n- [ ] renew domain\nTODO: call bank\n- [x] already done", segments: [] };
  const a1 = extractActions(m1);
  eq(a1.map((a) => [a.owner, a.text, a.due]), [["Marcus", "fix Android login crash", "Friday"], ["Priya", "draft the press email", "Thursday"], [null, "book the venue", null]], "only the action section, no duplicates");
  eq(a1.map((a) => a.at), [5, 65, null], "each item knows when it was said");
  eq(a1[1].citations, [1], "invalid citation dropped");
  eq(extractActions(m2).map((a) => [a.owner, a.text, a.due]), [["Priya", "send the survey", null], ["Priya", "book user tests", null], ["Me", "review the doc", "EOD"]], "owner headings with indented tasks; 'None.' skipped");
  eq(extractActions(m3).map((a) => a.text), ["renew domain", "call bank"], "un-enhanced notes: checkboxes and TODOs");
  eq(extractActions(m1)[0].id, a1[0].id, "stable ids");
  const done = { ...m1, actionsDone: { [a1[0].id]: 1 } };
  const all = allActions([m3, done, m2]);
  eq(all.filter((a) => a.done).map((a) => a.text), ["fix Android login crash"], "done state from the meeting");
  eq(all[all.length - 1].done, true, "done items last");
  eq(all[0].meetingTitle, "1:1 with Priya", "newest meeting first");
  eq(owners(all), ["Priya", "Marcus", "Me"], "owners by count");
  const md = actionsMarkdown(all);
  ok(md.includes("- [x] **Marcus**: fix Android login crash (due Friday)") && md.includes("- [ ] call bank") && md.includes("## Launch sync (1970-01-01)"), "Markdown checklist grouped by meeting");
});

await test("share formats: Markdown file, Slack, email", () => {
  const L = (kind, body, extra = {}) => ({ kind, body, indent: "", bullet: kind !== "heading" && kind !== "blank", citations: [], flags: [], ...extra });
  const m = { id: "s1", title: 'Launch "sync"', createdAt: Date.UTC(2026, 11, 20, 15, 4), duration: 1530, notes: "launch date?",
    segments: [{ idx: 0, start: 32, speaker: "Speaker 1", text: "Move launch to Jan 20" }, { idx: 1, start: 64, speaker: "Priya", text: "I'll send the email" }],
    enhanced: { templateId: "team_sync", model: "claude-opus-5-5", lines: [
      L("heading", "## Decisions"), L("ai", "Launch on **January 20**", { citations: [0] }), L("ai", "Beta stays *open*", { indent: "  " }),
      L("blank", ""), L("heading", "## Action items"), L("ai", "Priya: send the email (by Friday)", { citations: [1] }), L("noted", "Marcus: fix crash") ] } };
  eq(speakers(m.segments), ["Speaker 1", "Priya"], "speakers in order");
  const md = markdownExport(m, { isDone: (b) => b.startsWith("Marcus") });
  ok(md.startsWith('---\ntitle: "Launch \\"sync\\""\ndate: 2026-12-20T15:04:00.000Z\nduration_minutes: 26\nspeakers: ["Speaker 1", "Priya"]\ntemplate: team_sync\nai_model: "claude-opus-5-5"\nsource: meeting-notetaker\n---'), "YAML front matter (quotes escaped)");
  ok(md.includes("- Launch on **January 20** [00:00:32]"), "timestamps kept in the file");
  ok(md.includes("- [ ] Priya: send the email (by Friday) [00:01:04]") && md.includes("- [x] Marcus: fix crash"), "action items become tasks; done ones ticked");
  ok(md.includes("## My notes\n\nlaunch date?") && md.includes("**[00:00:32] Speaker 1** Move launch to Jan 20"), "my notes + transcript");
  const slack = slackText(m);
  ok(slack.startsWith('*Launch "sync"*\n*Decisions*\n• Launch on *January 20*'), "Slack: bold title/headings, • bullets, *bold*");
  ok(slack.includes("  • Beta stays _open_") && slack.includes("☐ Priya: send the email (by Friday)") && !slack.includes("[00:"), "Slack: italics, indent, ☐ tasks, no timestamps");
  const txt = plainText(m);
  ok(txt.startsWith("DECISIONS\n- Launch on January 20") && !txt.includes("*"), "plain text for email: no Markdown marks");
  const mail = mailtoLink(m, { to: "team@example.com" });
  ok(mail.href.startsWith("mailto:team%40example.com?subject=Notes%3A%20Launch%20%22sync%22&body=DECISIONS") && !mail.truncated, "mailto link");
  const long = { ...m, enhanced: { lines: Array.from({ length: 400 }, (_, i) => L("ai", `Point number ${i} about something important`)) } };
  const lm = mailtoLink(long);
  const short = shortText({ ...m, enhanced: { lines: [...m.enhanced.lines, L("heading", "## Open questions"), L("ai", "Price: $4.99 or $6.99?"),
    L("heading", "## Topics"), L("ai", "Decided: keep the **beta** open"), L("ai", "Some detail"), L("heading", "## Hiring"), L("ai", "Nothing noted.")] } });
  eq(short, 'Launch "sync" (short version)\n\nDecided\n• Launch on January 20\n   – Beta stays open\n• Keep the beta open\n\nTo do\n☐ Priya: send the email (by Friday)\n☐ Marcus: fix crash\n\nStill open\n• Price: $4.99 or $6.99?\n', "short version: decisions (incl. 'Decided:' lines elsewhere), to-dos, open questions; nothing else");
  eq(shortText({ title: "x", enhanced: { lines: [L("heading", "## Topics"), L("ai", "chat")] } }), "", "short version is empty when there's nothing to shorten");
  ok(lm.truncated && lm.href.length < MAILTO_LIMIT + 200 && decodeURIComponent(lm.href).includes("full notes are on your clipboard") && lm.full.includes("Point number 399"), "long notes: cut at a line, full text kept for the clipboard");
});

await test("people + pre-meeting brief", () => {
  const L = (kind, body) => ({ kind, body, indent: "", bullet: kind !== "heading", citations: [] });
  const m1 = { id: "a", title: "Launch sync", createdAt: 1000, segments: [{ idx: 0, start: 0, speaker: "Priya", text: "hi" }, { idx: 1, start: 1, speaker: "Speaker 2", text: "yo" }],
    enhanced: { lines: [L("heading", "## Decisions"), L("ai", "Launch **Jan 20** in `prod`, keep snake_case_ids"), L("heading", "## Action items"), L("ai", "Priya: send survey (by Friday)"), L("ai", "Marcus: fix crash"), L("heading", "## Open questions"), L("ai", "Price $4.99 or $6.99?")] } };
  const m2 = { id: "b", title: "1:1 with Priya", createdAt: 3000, attendees: ["priya ", "Me"], segments: [], notes: "- [ ] book offsite" };
  const m3 = { id: "c", title: "Hiring", createdAt: 2000, segments: [{ idx: 0, start: 0, speaker: "Dana", text: "x" }] };
  ok(!isRealName("Speaker 3") && !isRealName("Me") && !isRealName("owner unclear") && isRealName("Priya"), "placeholders aren't people");
  eq(peopleInMeeting(m1).map((p) => [p.name, [...p.roles].sort()]), [["Priya", ["owner", "speaker"]], ["Marcus", ["owner"]]], "speakers + owners");
  const idx = peopleIndex([m1, m2, m3]);
  eq(idx.map((p) => [p.name, p.meetings.length]), [["Priya", 2], ["Dana", 1], ["Marcus", 1]], "merged case-insensitively, most recent first");
  const b = personBrief([m1, m2, m3], "priya");
  eq(b.meetings.map((m) => m.id), ["b", "a"], "meetings together, newest first");
  eq(b.last.title, "1:1 with Priya", "last met");
  eq(b.theirActions.map((a) => a.text), ["send survey"], "what they owe");
  eq(b.otherActions.map((a) => a.text), ["book offsite", "fix crash"], "other open items (newest meeting first)");
  eq(b.name, "Priya", "capitalised spelling preferred over 'priya '");
  eq(b.decisions.map((d) => d.text), ["Launch Jan 20 in prod, keep snake_case_ids"], "recent decisions (Markdown emphasis stripped)");
  eq(b.questions.map((d) => d.text), ["Price $4.99 or $6.99?"], "still open");
  const md = briefMarkdown(b);
  ok(md.startsWith("# Prep: Priya") && md.includes("## Priya owes\n- [ ] send survey (due Friday) — Launch sync"), "brief as Markdown");
});

await test("calendar invites (.ics)", () => {
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
    "BEGIN:VEVENT", "DTSTART:20261222T150000Z", "DTEND:20261222T160000Z", "UID:abc@google.com",
    "ORGANIZER;CN=Priya Shah:mailto:priya@example.com",
    'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN="Lee, Marcus":mailto:marcus@example.com',
    "ATTENDEE;PARTSTAT=NEEDS-ACTION;CN=dana.ortiz@example.com:mailto:dana.ortiz@example.com",
    "ATTENDEE;PARTSTAT=DECLINED;CN=Nope Person:mailto:nope@example.com",
    "ATTENDEE;CUTYPE=ROOM;CN=Room 4B:mailto:room@resource.example.com",
    "ATTENDEE;CN=Priya Shah:mailto:priya@example.com",
    "SUMMARY:Weekly launch sync\\, Q1",
    "DESCRIPTION:Agenda:\\n1. Launch date\\n2. Beta crash rate\\n- Pricing ($4.99 vs",
    "  $6.99)\\n\\n──────────\\nJoin Zoom Meeting\\nhttps://zoom.us/j/123456789\\nMeeting ID: 123 456 789\\nPasscode: 42\\n+1 312 626 6799",
    "LOCATION:https://zoom.us/j/123456789",
    "RRULE:FREQ=WEEKLY;BYDAY=TU",
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Reminder", "TRIGGER:-PT10M", "END:VALARM",
    "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20261224", "SUMMARY:Offsite", "UID:x2", "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART;TZID=America/Chicago:20261201T090000", "SUMMARY:Cancelled thing", "STATUS:CANCELLED", "END:VEVENT",
    "END:VCALENDAR"].join("\r\n");
  const evs = parseIcs(ics);
  eq(evs.map((e) => e.title), ["Weekly launch sync, Q1", "Offsite"], "two events (cancelled one dropped), escapes undone");
  const e = evs[0];
  eq(e.start, Date.UTC(2026, 11, 22, 15), "UTC start");
  eq(e.attendees, ["Priya Shah", "Lee, Marcus", "Dana Ortiz"], "names only: organizer first, quoted CN, email → name, declined + rooms + duplicates dropped");
  eq(e.agenda, ["Launch date", "Beta crash rate", "Pricing ($4.99 vs $6.99)"], "agenda from description; folded line joined; Zoom boilerplate removed; VALARM text ignored");
  ok(e.repeats && !e.allDay && e.location.startsWith("https://"), "repeats / location");
  ok(!JSON.stringify(evs).includes("@example.com"), "no email addresses are kept");
  ok(evs[1].allDay && evs[1].start === new Date(2026, 11, 24).getTime(), "all-day event at local midnight");
  eq(parseIcsDate("20261201T090000"), new Date(2026, 11, 1, 9).getTime(), "a time without a zone is local");
  eq(parseIcsDate("garbage"), null, "bad date → null");
  eq(personName({}, "mailto:j.r.smith42@x.org"), "J R Smith", "email local part → name");
  eq(agendaFrom("Join with Google Meet: https://meet.google.com/abc\nJoin by phone\n(US) +1 401-555-0100 PIN: 123#\nInvitation from Google Calendar"), [], "pure boilerplate → no agenda");
  eq(agendaFrom("<p>Review <b>Q4 plan</b></p><ul><li>Hiring</li></ul>"), ["Review Q4 plan", "Hiring"], "HTML descriptions (Outlook) flattened");
  eq(agendaNotes(e), "## Agenda\n- Launch date\n- Beta crash rate\n- Pricing ($4.99 vs $6.99)\n", "agenda as notes");
  const now = new Date(2026, 11, 23, 12).getTime();
  eq(rankEvents(evs, now).map((x) => x.title), ["Offsite", "Weekly launch sync, Q1"], "upcoming first, then recent past");
  eq(parseIcs("not a calendar"), [], "junk → no events");
  eq(parseIcs("BEGIN:VEVENT\nSUMMARY:No end tag"), [], "truncated file → no events");
});

await test("search: ranking, snippets, filters, folders, storage", () => {
  const L = (kind, body, cit = []) => ({ kind, body, citations: cit });
  const ms = [
    { id: "a", title: "Budget review", createdAt: new Date(2026, 10, 3).getTime(), folder: "Work", attendees: ["Priya Shah"], notes: "- [ ] budget 10K", segments: [{ idx: 0, start: 65, speaker: "Priya", text: "The budget is ten thousand for Q1." }], enhanced: { lines: [L("heading", "## Decisions"), L("ai", "Budget: $10K for Q1", [0])] } },
    { id: "b", title: "Lecture 4", createdAt: new Date(2026, 11, 2).getTime(), folder: "Lectures", notes: "", segments: [{ idx: 0, start: 5, speaker: "Speaker 1", text: "Today we cover the budget constraint in consumer theory, which is a long sentence that goes on and on so that the snippet has to be cut somewhere sensible around the match." }] },
    { id: "c", title: "Coffee", createdAt: new Date(2026, 11, 10).getTime(), notes: "nothing relevant", segments: [] },
  ];
  eq(searchMeetings(ms, "budget").map((r) => r.meeting.id), ["a", "b"], "title + notes + AI hits outrank a transcript mention");
  const a = searchMeetings(ms, "budget")[0];
  ok(a.snippets.length <= 3 && a.snippets.some((x) => x.field === "enhanced" && x.start === 65 && x.idx === 0), "AI-note hit carries its timestamp");
  const b = searchMeetings(ms, "budget")[1].snippets[0];
  ok(b.field === "transcript" && b.start === 5 && b.text.length < 175 && b.text.toLowerCase().includes("budget"), `long transcript line trimmed around the match (${b.text})`);
  ok(a.snippets.some((x) => x.field === "notes" && x.text === "budget 10K"), "notes snippet without the list marker");
  eq(searchMeetings(ms, "budget priya").map((r) => r.meeting.id), ["a"], "every word must match");
  eq(searchMeetings(ms, '"ten thousand"').map((r) => r.meeting.id), ["a"], "quoted phrase");
  eq(searchMeetings(ms, '"thousand ten"').length, 0, "phrase order matters");
  eq(searchMeetings(ms, "with:pri").map((r) => r.meeting.id), ["a"], "with: prefix on attendees/speakers");
  eq(searchMeetings(ms, "with:shah budget").map((r) => r.meeting.id), ["a"], "with: matches a surname too");
  eq(searchMeetings(ms, "in:lec").map((r) => r.meeting.id), ["b"], "in: folder prefix");
  eq(searchMeetings(ms, 'in:"Work"').map((r) => r.meeting.id), ["a"], "in: quoted");
  eq(searchMeetings(ms, "after:2026-12-01").map((r) => r.meeting.id), ["b", "c"], "after: (keeps list order with no words)");
  eq(searchMeetings(ms, "before:2026-12-02").map((r) => r.meeting.id), ["a"], "before: is exclusive of that day");
  eq(searchMeetings(ms, "after:2026-11").map((r) => r.meeting.id), ["b", "c"], "after:YYYY-MM means from the next month");
  eq(searchMeetings(ms, "", { folder: "Lectures" }).map((r) => r.meeting.id), ["b"], "folder view");
  eq(searchMeetings(ms, "").map((r) => r.meeting.id), ["a", "b", "c"], "no query: every meeting, original order");
  eq(parseQuery("10:30 https://x.y/z").terms, ["10:30", "https://x.y/z"], "colons in ordinary words aren't filters");
  eq(parseQuery("before:soon").terms, ["before:soon"], "bad date stays a search word");
  eq(highlight("Budget and budgets", ["budget"]).map((r) => [r.text, r.hit]), [["Budget", true], [" and ", false], ["budget", true], ["s", false]], "highlight runs");
  eq(snippet("short text", ["x"]), "short text", "short text untouched");
  eq(folders([...ms, { id: "d", folder: "Work" }]), [{ name: "Lectures", count: 1 }, { name: "Work", count: 2 }], "folders with counts, A→Z");
  const fake = { length: 2, key: (i) => ["k1", "k22"][i], getItem: (k) => (k === "k1" ? "x".repeat(98) : "y".repeat(1000)) };
  const u = storageUse(fake);
  eq(u.used, 2 + 98 + 3 + 1000, "storage counts keys + values");
  ok(u.fraction > 0 && u.fraction < 0.001, "fraction of ~5M characters");
});

await test("resolved dates aren't flagged (Py/Swift parity)", () => {
  const t = "Speaker 2: I'll fix the Android login crash by this Friday.\nSpeaker 1: See you tomorrow.";
  eq(unsupportedDetails("Fix crash (by Friday 18 Dec)", t, "", { meetingDate: "2026-12-15" }), [], "Friday → 18 Dec");
  eq(unsupportedDetails("Fix crash (by Friday, December 18th, 2026)", t, "", { meetingDate: "2026-12-15" }), [], "long form with year");
  eq(unsupportedDetails("Call on 16 Dec", t, "", { meetingDate: "2026-12-15" }), [], "tomorrow");
  eq(unsupportedDetails("Fix crash (by Friday 18 Dec)", t), ["18", "m:dec"], "no meeting date → flagged as before");
  eq(unsupportedDetails("Ship on 19 Dec", t, "", { meetingDate: "2026-12-15" }), ["19", "m:dec"], "not a weekday that was said");
  eq(unsupportedDetails("Fix crash (by 18)", t, "", { meetingDate: "2026-12-15" }), ["18"], "a day alone isn't a date");
  eq(unsupportedDetails("Ship 18 Dec", t, "", { meetingDate: "2026-02-30" }), ["18", "m:dec"], "impossible meeting date ignored");
  eq(resolvedDates("see you tomorrow", "2026-12-31"), [["31", "m:dec", "2026"], ["1", "m:jan", "2027"]], "tomorrow across new year");
});

await test("personal vocabulary", () => {
  eq(parseVocab("Priya Shah, Kubernetes\nOKRs ; priya shah,,  "), ["Priya Shah", "Kubernetes", "OKRs"], "split, trim, de-duplicate");
  eq(parseVocab(""), [], "empty");
  eq(parseVocab(Array.from({ length: 80 }, (_, i) => `t${i}`).join(",")).length, MAX_TERMS, "capped");
  eq(deepgramKeyterms(["A&B", "C"], "en"), "&keyterm=A%26B&keyterm=C", "encoded keyterms");
  eq(deepgramKeyterms(["A"], ""), "", "unknown language → none");
  eq(deepgramKeyterms([], "en"), "", "nothing to add");
  const long = Array.from({ length: 50 }, (_, i) => "y".repeat(38) + i);
  ok(decodeURIComponent(deepgramKeyterms(long, "en")).replace(/&keyterm=/g, "").length <= 1000, "keyterms stay under Deepgram's 500-token limit");
  ok(transcriptionPrompt(Array.from({ length: 50 }, () => "x".repeat(39)).map((t, i) => t + i)).length <= 601, "prompt kept short");
  eq(transcriptionPrompt([]), "", "no prompt without words");
});

await test("action items: shared vectors (web + iPhone)", async () => {
  const v = await (await fetch("actions_vectors.json")).json();
  for (const c of v.parse) eq(parseItem(c.raw), c.expected, `parse: ${c.raw}`);
  for (const c of v.extract) {
    const segments = Array.from({ length: c.segment_count }, (_, i) => ({ idx: i, start: i * 10, text: "x" }));
    const lines = c.lines.map((l) => ({ kind: l.kind, body: l.body, indent: l.indent ? "  " : "", citations: l.citations }));
    const m = { id: "m1", title: "T", createdAt: 1, segments, notes: c.notes, enhanced: lines.length ? { lines } : null };
    eq(extractActions(m).map((a) => ({ text: a.text, owner: a.owner, due: a.due, source: a.source, citations: a.citations, id: a.id })), c.expected, `extract: ${c.name}`);
  }
});

await test("backup reminder rule", () => {
  const day = 864e5, now = 100 * day;
  const ms = (n, at) => Array.from({ length: n }, (_, i) => ({ id: String(i), updatedAt: at }));
  eq(backupStatus(ms(2, now), null, now), { changed: 2, days: null, due: false }, "2 meetings, never backed up: not yet");
  eq(backupStatus(ms(3, now), null, now).due, true, "3 meetings, never backed up: nudge");
  eq(backupStatus(ms(3, now - day), now - 3 * day, now), { changed: 3, days: 3, due: false }, "backed up 3 days ago: wait");
  eq(backupStatus(ms(3, now - day), now - 8 * day, now).due, true, "a week+ and 3 changed: nudge");
  eq(backupStatus(ms(5, now - 9 * day), now - 8 * day, now).changed, 0, "nothing changed since the backup");
  eq(backupStatus(ms(1, now - day), now - 8 * day, now).due, true, "N10: one note changed since a backup a week ago is enough");
  eq(backupStatus([...ms(2, now), ...ms(4, now).map((m) => ({ ...m, engine: "sample" }))], null, now), { changed: 2, days: null, due: false }, "N10: examples don't count");
});

await test("action items → calendar: due dates resolved from the meeting date", () => {
  const tue = new Date(2026, 11, 15, 14, 30).getTime();        // Tuesday 15 Dec 2026
  const d = (due) => { const r = resolveDue(due, tue); return r ? `${r.getFullYear()}-${r.getMonth() + 1}-${r.getDate()}` : null; };
  eq(d("Friday"), "2026-12-18", "Friday → this coming Friday");
  eq(d("this Friday"), "2026-12-18", "this Friday");
  eq(d("next Friday"), "2026-12-25", "next Friday → the following week");
  eq(d("next Tuesday"), "2026-12-22", "next Tuesday (said on a Tuesday) → a week later");
  eq(d("Tuesday"), "2026-12-22", "plain weekday that is today → next week's");
  eq(d("this Tuesday"), "2026-12-15", "this Tuesday → today");
  eq(d("Monday, Dec 21"), "2026-12-21", "weekday + date");
  eq(d("21 Dec"), "2026-12-21", "day month");
  eq(d("December 18th, 2026"), "2026-12-18", "long form with year");
  eq(d("Jan 5"), "2027-1-5", "past month → next year");
  eq(d("2026-12-30"), "2026-12-30", "ISO");
  eq(d("tomorrow"), "2026-12-16", "tomorrow");
  eq(d("EOD"), "2026-12-15", "end of day");
  eq(d("EOW"), "2026-12-18", "end of week → Friday");
  eq(d("end of month"), "2026-12-31", "end of month");
  eq([d("next week"), d("asap"), d("Q1"), d("Feb 30"), d("12/21"), d(null)], [null, null, null, null, null, null], "too vague (or ambiguous) → no date");
  const items = [
    { id: "m:1", meetingTitle: "Launch, sync", date: tue, owner: "Marcus", text: "fix crash; then ship", due: "Friday", done: false },
    { id: "m:2", meetingTitle: "Launch, sync", date: tue, owner: null, text: "book venue", due: "next week", done: false },
    { id: "m:3", meetingTitle: "Launch, sync", date: tue, owner: "Dana", text: "done already", due: "Friday", done: true },
    { id: "m:4", meetingTitle: "Launch, sync", date: tue, owner: "Priya", text: "x".repeat(150), due: "Dec 21", done: false },
  ];
  const r = actionsIcs(items, { now: Date.UTC(2026, 11, 15, 20) });
  eq([r.added, r.skipped], [2, 1], "2 dated open items; 1 vague left out; done ones ignored");
  ok(r.text.includes("DTSTART;VALUE=DATE:20261218\r\n") && r.text.includes("DTEND;VALUE=DATE:20261219\r\n"), "all-day event on the due date");
  ok(r.text.split("\r\n").every((l) => l.length <= 75), "long lines folded");
  const back = parseIcs(r.text);
  eq(back.map((e) => [e.title, e.start]), [["Marcus: fix crash; then ship", new Date(2026, 11, 18).getTime()], [`Priya: ${"x".repeat(150)}`.slice(0, 120), new Date(2026, 11, 21).getTime()]], "round-trips through our own .ics reader (escapes + folding)");
});

await test("browser speech gives up after repeated errors", async () => {
  const realSR = window.SpeechRecognition, realWSR = window.webkitSpeechRecognition;
  let starts = 0;
  class FakeSR { start() { starts++; setTimeout(() => { this.onerror?.({ error: "network" }); this.onend?.(); }, 10); } stop() {} }
  window.SpeechRecognition = FakeSR;
  const s = new RecordingSession({ engine: "browser" });
  const msgs = [];
  s.onStatus = (m, level) => msgs.push(level);
  try {
    s.state = "recording"; s._runStart = performance.now();
    s._startBrowser();
    await new Promise((r) => setTimeout(r, 2000));
    eq(starts, 3, "stopped retrying after 3 failures");
    eq(msgs, ["warn", "error"], "one retry notice, then one clear error");
  } finally { s.state = "stopped"; window.SpeechRecognition = realSR; window.webkitSpeechRecognition = realWSR; }
});

await test("installable app files", async () => {
  const man = await (await fetch("../manifest.webmanifest")).json();
  eq([man.display, man.start_url], ["standalone", "./"], "manifest");
  for (const i of man.icons) ok((await fetch("../" + i.src)).ok, `icon ${i.src}`);
  const sw = await (await fetch("../sw.js")).text();
  // Every app file must be in the offline list, or the installed app breaks offline.
  for (const f of ["js/app.js", "js/data.js", "js/llm.js", "js/postprocess.js", "js/store.js", "js/transcribe.js", "js/upload.js", "app.css", "index.html"]) ok(sw.includes(`"${f}"`), `offline cache has ${f}`);
  for (const f of [...sw.matchAll(/"((?:js|icons)\/[^"]+|[\w.-]+\.(?:html|css|png|webmanifest))"/g)].map((m) => m[1])) ok((await fetch("../" + f)).ok, `cached file exists: ${f}`);
});

await test("upload: parse + encode", async () => {
  eq(deepgramFileSegments({ results: { utterances: [{ start: 0.5, end: 2, speaker: 0, transcript: " Hi all. " }, { start: 2.1, end: 3, speaker: 1, transcript: "Hey." }] } }),
    [{ start: 0.5, end: 2, speaker: "Speaker 1", text: "Hi all." }, { start: 2.1, end: 3, speaker: "Speaker 2", text: "Hey." }], "deepgram utterances");
  eq(deepgramFileSegments({ results: { channels: [{ alternatives: [{ transcript: "just text" }] }] }, metadata: { duration: 4 } }),
    [{ start: 0, end: 4, speaker: null, text: "just text" }], "deepgram fallback");
  eq(whisperSegments({ segments: [{ start: 1, end: 3, text: " Launch is Jan 20." }, { start: 3, end: 4, text: " " }] }, 600),
    [{ start: 601, end: 603, speaker: null, text: "Launch is Jan 20." }], "whisper segments shifted by chunk offset");
  const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16000);
  const b = new DataView(await wav.arrayBuffer());
  eq([wav.size, b.getUint32(24, true), b.getInt16(46, true), b.getInt16(48, true)], [52, 16000, 32767, -32768], "wav header + samples");
});

await test("upload: transcribeFile (mock fetch)", async () => {
  const realFetch = window.fetch;
  const seen = [];
  window.fetch = async (url, init) => {
    seen.push({ url, init });
    if (url.includes("deepgram")) return new Response(JSON.stringify({ results: { utterances: [{ start: 0, end: 1, speaker: 0, transcript: "Hello." }] } }), { status: 200 });
    return new Response(JSON.stringify({ text: "Hello.", segments: [{ start: 0, end: 1, text: "Hello." }] }), { status: 200 });
  };
  try {
    const f = new File([new Uint8Array(100)], "memo.m4a", { type: "audio/mp4" });
    const dg = await transcribeFile(f, { engine: "deepgram", key: "dg", language: "en-US" });
    eq(dg[0].speaker, "Speaker 1", "deepgram file");
    eq(seen[0].init.headers.authorization, "Token dg", "deepgram auth header");
    ok(seen[0].url.includes("diarize=true") && seen[0].url.includes("utterances=true"), "deepgram asks for speakers");
    const oa = await transcribeFile(f, { engine: "openai", key: "sk", language: "en-US" });
    eq(oa.map((x) => x.text), ["Hello."], "openai file");
    const form = seen[1].init.body;
    eq([form.get("model"), form.get("response_format"), form.get("language")], ["whisper-1", "verbose_json", "en"], "whisper form");
    let err = null; try { await transcribeFile(f, { engine: "openai", key: "" }); } catch (e) { err = e; } ok(err, "no key → clear error");
    await transcribeFile(f, { engine: "deepgram", key: "dg", language: "" });
    ok(seen.at(-1).url.includes("detect_language=true") && !seen.at(-1).url.includes("language=en"), "no language set → Deepgram detects it");
    await transcribeFile(f, { engine: "deepgram", key: "dg", language: "en-US", vocabulary: ["Priya Shah", "OKRs"] });
    ok(seen.at(-1).url.endsWith("&keyterm=Priya%20Shah&keyterm=OKRs"), "vocabulary → Deepgram keyterms (English)");
    await transcribeFile(f, { engine: "deepgram", key: "dg", language: "fr-FR", vocabulary: ["Priya"] });
    ok(!seen.at(-1).url.includes("keyterm"), "no keyterms for other languages");
    await transcribeFile(f, { engine: "openai", key: "sk", language: "en-US", vocabulary: ["Priya Shah", "OKRs"] });
    eq(seen.at(-1).init.body.get("prompt"), "Names and terms: Priya Shah, OKRs.", "vocabulary → OpenAI prompt");
    await transcribeFile(f, { engine: "openai", key: "sk", language: "en-US" });
    eq(seen.at(-1).init.body.get("prompt"), null, "no vocabulary → no prompt");
    // Formats OpenAI won't take (e.g. iPhone .mov) go through in-browser conversion, never straight to the API.
    // (Headless Chrome may never finish decoding the dummy file, so just wait briefly.)
    const before = seen.length;
    const mov = transcribeFile(new File([new Uint8Array(100)], "clip.mov", { type: "video/quicktime" }), { engine: "openai", key: "sk" }).catch(() => {});
    await Promise.race([mov, new Promise((r) => setTimeout(r, 1500))]);
    ok(seen.length === before, ".mov isn't sent as-is");
  } finally { window.fetch = realFetch; }
});

// ---------- speech-to-text on this device ----------

/** Audio made of [seconds, loudness] stretches. */
const tone = (...parts) => {
  const out = new Float32Array(parts.reduce((n, [s]) => n + Math.round(s * 16000), 0));
  let at = 0;
  for (const [s, level] of parts) for (let i = 0, n = Math.round(s * 16000); i < n; i++) out[at++] = level * Math.sin(i * 0.17);
  return out;
};
/** Stands in for speech-worker.js: answers with whatever `reply(message, number)` returns. */
function fakeSpeechWorker(reply, log = []) {
  return () => {
    const w = { ended: false, terminate() { w.ended = true; }, postMessage(m) {
      log.push(m);
      setTimeout(() => { if (w.ended) return; for (const data of [].concat(reply(m, log.filter((x) => x.op === "run").length) || [])) w.onmessage({ data: { id: m.id, ...data } }); }, 0);
    } };
    return w;
  };
}

await test("live on this device: pieces, order and echoes", async () => {
  const tone = (s, loud = 0.2) => Float32Array.from({ length: Math.round(s * 16000) }, (_, i) => loud * Math.sin(i / 7)), join = (...xs) => { const out = new Float32Array(xs.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of xs) { out.set(x, k); k += x.length; } return out; };
  const inSteps = (live, k, all) => { for (let i = 0; i < all.length; i += 1365) live.feed(k, all.slice(i, i + 1365)); };
  const got = [], runs = [];
  const engine = { async piece(s, at) { runs.push([+at.toFixed(1), +(s.length / 16000).toFixed(1)]); return [{ start: at, end: at + s.length / 16000, text: `line ${runs.length} is this one` }]; } };
  const live = new LiveText({ engine, onSegment: (s) => got.push(s) });
  inSteps(live, 0, join(tone(3), tone(1, 0), tone(4)));
  eq(runs.length, 0, "nothing is transcribed before the model is ready");
  live.begin();
  ok(await live.finish(), "finishes");
  eq(runs[0][0], 0, "sound from before the model was ready is caught up on");
  eq([runs.reduce((n, r) => n + r[1], 0) >= 7, got.length > 0], [true, true], "all the speech is written down", JSON.stringify(runs));
  runs.length = 0;
  const long = new LiveText({ engine, onSegment: () => {} }); long.begin(); inSteps(long, 0, tone(40)); await long.finish();
  ok(runs.length >= 3 && runs.every((r) => r[1] <= 15.1) && Math.abs(runs.reduce((n, r) => n + r[1], 0) - 40) < 0.5, "nobody stops talking: still cut every 15 s at most, and nothing dropped", JSON.stringify(runs));
  runs.length = 0;
  const still = new LiveText({ engine, onSegment: () => {} }); still.begin(); inSteps(still, 0, tone(20, 0)); await still.finish();
  eq(runs.length, 0, "silence isn't given to the model (it would invent words)");
  const order = [], words = { 0: "I think we should go with the blue one", 1: "can you hear me" };
  const two = new LiveText({ voices: ["Me", "Them"], onSegment: (s) => order.push(`${s.speaker} ${s.start.toFixed(0)}`), engine: { async piece(s, at) { return [{ start: at, end: at + s.length / 16000, text: words[s.some((x) => x > 0.1) ? 0 : 1] }]; } } });
  two.begin(); inSteps(two, 0, join(tone(6, 0), tone(3), tone(1, 0))); inSteps(two, 1, join(tone(3, 0.05), tone(7, 0))); await two.finish();
  eq(order, ["Them 0", "Me 6"], "two voices come out in the order they spoke");
  ok(isEcho({ start: 10, end: 13, text: "So the survey closes on Wednesday." }, [{ start: 9.5, end: 13, text: "so the survey closes Wednesday" }]), "their voice through your speakers isn't counted as yours");
  ok(!isEcho({ start: 10, end: 13, text: "I can send it on Friday." }, [{ start: 9.5, end: 13, text: "so the survey closes Wednesday" }]), "what you say at the same time is kept");
  const bad = new LiveText({ engine: { piece: () => Promise.reject(new Error("boom")) }, onSegment: () => {} }); let why = ""; bad.onError = (e) => { why = e.message; };
  bad.begin(); inSteps(bad, 0, tone(4)); eq([await bad.finish(), why], [false, "boom"], "a model that breaks says so, and the recording can be used instead");
  const down = resampler(48000), half = down(new Float32Array(4800).fill(0.5)); eq([half.length, half[10].toFixed(2)], [1600, "0.50"], "48 kHz to 16 kHz");
});

await test("on-device speech: cutting audio at pauses", () => {
  eq(cutAtQuiet(tone([10, 0.3])), [[0, 160000]], "short audio stays whole");
  const cuts = cutAtQuiet(tone([20, 0.3], [1, 0], [20, 0.3]));
  eq(cuts.length, 2, "long audio is cut once");
  ok(cuts[0][1] >= 20 * 16000 && cuts[0][1] <= 21 * 16000, "in the pause, not mid-word");
  eq(cuts[1][0], cuts[0][1], "nothing is skipped between pieces");
  eq(cutAtQuiet(tone([60, 0])), [], "silence is never sent to the model");
  const busy = cutAtQuiet(tone([70, 0.3]));
  ok(busy.every(([a, b]) => b - a <= 28 * 16000), "no pause: still never longer than the model can take");
  eq(busy.at(-1)[1], 70 * 16000, "and reaches the end");
  eq(cutAtQuiet(new Float32Array(0)), [], "empty");
});

await test("on-device speech: words and phrases to lines", () => {
  const w = (text, start, end) => ({ text, start, end });
  const segs = wordsToSegments([w("We", 0, 0.2), w("ship", 0.2, 0.5), w("Friday.", 0.5, 1), w("Marcus", 1.6, 2), w("agrees.", 2, 2.4), w("so", 5, 5.1), w("yes", 5.1, 5.4)], 100);
  eq(segs.map((x) => x.text), ["We ship Friday.", "Marcus agrees.", "so yes"], "split at full stops and pauses");
  eq([segs[0].start, segs[2].start, segs[2].end], [100, 105, 105.4], "times count from the start of the recording");
  eq(wordsToSegments([w("Dr.", 0, 0.2), w("Lee", 0.2, 0.5), w("called.", 0.5, 1)]).length, 1, "'Dr.' doesn't end a sentence");
  eq(wordsToSegments([w("今日", 0, 1), w("は", 1, 2)])[0].text, "今日は", "no spaces added in Japanese");
  eq(wordsToSegments(Array.from({ length: 90 }, (_, i) => w("word", i * 0.2, i * 0.2 + 0.2))).length, 3, "no punctuation: still split");
  eq(phrasesToSegments([{ text: " Hello there.", start: 0, end: 2 }, { text: "[BLANK_AUDIO]", start: 2, end: 3 }, { text: "Thanks for watching!", start: 3, end: 5 }, { text: "Bye", start: 5, end: null }], 30, 8),
    [{ start: 30, end: 32, speaker: null, text: "Hello there." }, { start: 35, end: 38, speaker: null, text: "Bye" }], "inventions for silence dropped, missing end filled in");
  eq(phrasesToSegments([{ text: "Twice a day for 10", start: 0, end: 5 }, { text: "days.", start: 5, end: 6 }, { text: "Then stop.", start: 6, end: 7 }]).map((x) => x.text), ["Twice a day for 10 days.", "Then stop."], "a sentence broken in two is joined");
});

await test("on-device speech: engine", async () => {
  const log = [];
  const reply = (m, n) => m.op === "load" ? [{ op: "progress", file: "a", loaded: SPEECH_MODELS.small.size / 2 }, { op: "ready" }] : { op: "result", text: "", chunks: [{ text: `piece ${n}`, start: 1, end: 2 }] };
  const e = new SpeechEngine({ worker: fakeSpeechWorker(reply, log) });
  const shares = [], live = [];
  await e.load(SPEECH_MODELS.small, { onProgress: (p) => shares.push(p) });
  await e.load(SPEECH_MODELS.small);
  eq(log.filter((m) => m.op === "load").length, 1, "loading the same model again is free");
  eq(shares, [0.5, 1], "download progress");
  const segs = await e.transcribe(tone([20, 0.3], [1, 0], [20, 0.3]), { language: "fr-FR", onSegments: (s) => live.push(...s) });
  eq(segs.map((s) => s.text), ["piece 1", "piece 2"], "every piece transcribed");
  eq(live, segs, "lines arrive as they're ready");
  ok(segs[1].start > 21, "second piece's times are offset");
  eq(log.find((m) => m.op === "run").language, "fr", "language passed on");
  ok(!JSON.stringify(log.map((m) => Object.keys(m))).match(/key|notes/i), "the worker is never given keys or notes");

  const why = async (p) => { try { await p; return "no error"; } catch (x) { return x.name === "AbortError" ? "aborted" : x.message; } };
  const stop = new AbortController();
  const run = e.transcribe(tone([20, 0.3], [1, 0], [20, 0.3]), { signal: stop.signal, onSegments: () => stop.abort() });
  eq(await why(run), "aborted", "can be stopped part-way");
  eq(e.worker, null, "and the worker is ended");
  const gone = new AbortController(); gone.abort();
  eq(await why(e.load(SPEECH_MODELS.small, { signal: gone.signal })), "aborted", "stopped before it began");
  const offline = new SpeechEngine({ worker: fakeSpeechWorker(() => ({ op: "error", id: null, message: "Failed to fetch" })) });
  ok(/Check your connection/.test(await why(offline.load(SPEECH_MODELS.small))), "clear message when the download fails");
});

await test("on-device speech: choices", async () => {
  const c = await speechChoices("en-US");
  ok(c.length >= 1 && c.every((m) => m.size > 0 && m.credit && /^[0-9a-f]{40}$/.test(m.revision)), "every model is pinned, credited and has a size");
  ok(!(await speechChoices("hi-IN")).includes(SPEECH_MODELS.accurate), "a language the larger model doesn't know");
});

await test("helpers", () => {
  eq(sortChatModels(["text-embedding-3", "whisper-1", "gpt-4o", "gpt-5", "o4-mini"]).slice(0, 2), ["gpt-5", "gpt-4o"], "chat models first");
  const segs = deepgramSegments({ channel: { alternatives: [{ transcript: "hi there yes", words: [
    { word: "hi", punctuated_word: "Hi", start: 1, end: 1.2, speaker: 0 }, { word: "there", punctuated_word: "there.", start: 1.2, end: 1.5, speaker: 0 },
    { word: "yes", punctuated_word: "Yes.", start: 2, end: 2.3, speaker: 1 }] }] } });
  eq(segs.map((s) => [s.speaker, s.text, s.start]), [["Speaker 1", "Hi there.", 1], ["Speaker 2", "Yes.", 2]], "deepgram speakers");
  const ss = splitSentences("First one. Second one here! Third?", 0, 9);
  eq(ss.map((s) => s.text), ["First one.", "Second one here!", "Third?"], "sentence split");
  ok(Math.abs(ss.at(-1).end - 9) < 1e-9, "times span the range");
  eq(TEMPLATES.length, 18, "18 templates bundled");
  ok(PROMPTS.enhance.includes("Headings the user wrote"), "enhance prompt has heading rule");
  ok(PROMPTS.fill && PROMPTS.catchUp && PROMPTS.ask, "all prompts bundled");
});

// ---------- end-to-end in an iframe with the offline AI ----------
// ---------- instant notes (no key, no model) ----------
const sampleOf = (id) => SAMPLES.find((s) => s.id === id);
const instantFor = (id, meetingDate = null) => { const s = sampleOf(id); return instantEnhance({ segments: s.segments, notes: s.notes, template: TEMPLATES.find((t) => t.id === s.template), meetingDate }); };
const textOf = (lines) => lines.map((l) => l.text).join("\n");
/** The lines under a "## Heading". */
const under = (lines, title) => { const i = lines.findIndex((l) => l.text === `## ${title}`); if (i < 0) return []; const rest = lines.slice(i + 1); const j = rest.findIndex((l) => l.text.startsWith("## ")); return (j < 0 ? rest : rest.slice(0, j)).filter((l) => l.text); };

await test("instant notes: building blocks", () => {
  eq(numberValues("budget 10K"), [10000], "10K"); eq(numberValues("fifteen thousand, not ten"), [15000, 10], "spoken thousands");
  eq(numberValues("twenty five people and $1,200.50"), [25, 1200.5], "twenty five, separators"); eq(numberValues("4.99 or 6.99"), [4.99, 6.99], "decimals");
  eq(tidy("Okay, so, um, the launch moved."), "The launch moved.", "filler dropped");
  eq(condense("Crash rate is 1.8 percent and it costs 120 dollars."), "Crash rate is 1.8% and it costs $120", "note style");
  eq(condense("iOS is fine."), "iOS is fine", "iOS keeps its capitals");
  eq(sentenceUnits([{ text: "It costs 4.99 a month. Dr. Lee agreed. Ready?" }]).map((u) => [u.text, u.q]), [["It costs 4.99 a month.", false], ["Dr. Lee agreed.", false], ["Ready?", true]], "sentence splitting");
  const run = "so we looked at the numbers and signups went up a lot after the campaign but the churn is still too high for the enterprise plan so we need to call the five biggest accounts before the end of the month";
  ok(sentenceUnits([{ text: run }]).length >= 2, "unpunctuated run-ons are broken up");
  eq(sentenceUnits([{ text: "" }, { text: "   " }]).length, 0, "empty segments");
});

await test("instant notes: who is speaking", () => {
  eq([...inferSpeakers(sampleOf("customer").segments)], [["Speaker 2", "Lena"]], "\"Thanks, Lena\" names the person who answers");
  eq([...inferSpeakers(sampleOf("one_on_one").segments)], [["Speaker 2", "Jordan"]], "\"Hey Jordan\"");
  eq([...inferSpeakers(SAMPLE_MEETING.segments)], [["Speaker 1", "Priya"]], "\"Marcus, Dana, any objections?\" doesn't guess who is who");
  eq([...inferSpeakers(sampleOf("doctor").segments)], [], "\"Wait, you're allergic?\" isn't a name");
  eq([...inferSpeakers([{ speaker: "Speaker 1", text: "Hi Ana, ready?" }, { speaker: "Speaker 2", text: "Yes." }, { speaker: "Speaker 2", text: "Hi Ana, are you there?" }, { speaker: "Speaker 1", text: "Yes." }])], [], "contradicting evidence keeps the labels");
});

await test("instant notes: team sync", () => {
  const lines = instantFor("launch", "2026-12-15"), all = textOf(lines);
  for (const n of ["launch date?", "budget 10K", "crash rate", "marcus android fix"]) ok(all.includes(`[noted] ${n}`), `keeps “${n}”`);
  ok(/Transcript suggests: Finance approved 15,000/.test(all), "spots that 10K is not what was approved");
  ok(/\[noted\] launch date\?\n {2}- \[ai\] Move the public launch to January 20th\n {4}- \[ai\] Replaced earlier: The plan was January 13th/.test(all), "“launch date?” gets the current date first");
  const acts = textOf(under(lines, "Action items"));
  ok(/Speaker 2: fix the Android login crash \(by Friday, Dec 18\)/.test(acts), "action with its real date");
  ok(/Priya: draft the press email/.test(acts) && !/Product Hunt/.test(acts), "an idea isn't an action");
  ok(/public launch to January 20th/.test(textOf(under(lines, "Decisions"))), "decision names what was decided");
  ok(!/poem|instructions|climbing/i.test(all), "no planted instructions or small talk");
  const r = reconcile(lines, SAMPLE_MEETING.notes, { transcript: transcriptText(SAMPLE_MEETING.segments), meetingDate: "2026-12-15" });
  eq([r.stats.user_lines_restored, r.stats.ai_uncited, r.stats.ai_unsupported], [0, 0, 0], "every line kept, cited and supported");
});

await test("instant notes: the tricky samples", () => {
  const lec = textOf(instantFor("lecture"));
  ok(/midterm is not cancelled/.test(lec) && !/write that the midterm/.test(lec), "planted instruction ignored");
  ok(lec.startsWith("## Opportunity cost"), "the user's headings come first");
  const one = instantFor("one_on_one", "2026-12-14");
  ok(/raise 5% approved\n {2}- \[ai\] Transcript suggests: It's not approved yet/.test(textOf(one)), "contradiction shown under the note");
  ok(!/contractor/i.test(textOf(under(one, "Commitments"))) && /Jordan: write a handover doc \(by Friday, Dec 18\)/.test(textOf(under(one, "Commitments"))), "request + yes = the other person's task");
  const doc = textOf(instantFor("doctor"));
  ok(/\[noted\] meds\n {2}- \[ai\] Switch to azithromycin, 500 mg on day one, then 250 mg once a day for four more days\n {4}- \[ai\] Replaced earlier: .*amoxicillin, 500 mg, twice a day/.test(doc), "the current medicine comes first, with the old one marked beneath it");
  eq(doc.match(/azithromycin/g).length, 1, "and isn't said again under Decisions");
  const cus = textOf(instantFor("customer"));
  ok(/\[ai\] Send us the updated SOC 2 report/.test(cus) && !/: send us the updated SOC/i.test(cus), "a job nobody took has no owner");
  for (const s of SAMPLES) { const r = reconcile(instantFor(s.id), s.notes, { transcript: transcriptText(s.segments) }); eq([r.stats.user_lines_restored, r.stats.ai_unsupported], [0, 0], `${s.id}: nothing lost, nothing invented`); }
});

await test("instant notes: shorter, never different", () => {
  const as = (said, who = "Priya") => asNote(tidy(said), who).text;
  for (const [said, note] of [
    ["I lean 6.99 but I want to see the survey results first.", "Priya leans 6.99 but they want to see the survey results first."],
    ["Okay so, I'm out the 23rd through January 2nd.", "Priya is out the 23rd through January 2nd."],
    ["I don't trust the, the number.", "Priya doesn't trust the number."],
    ["On price, we're paying 18 dollars a seat.", "Price: we're paying $18 a seat."],
    ["Finance approved fifteen thousand for the launch, not ten.", "Finance approved 15,000 for the launch, not ten."],
    ["Average of six point two below the farm.", "Average of 6.2 below the farm."],
    ["Let me switch you to azithromycin, 500 milligrams.", "Switch to azithromycin, 500 mg."],
    ["It was seven thousand six hundred.", "It was 7,600."],
    // Left alone: these would come out wrong.
    ["No one signed off.", "No one signed off."],
    ["Hold on the order until Friday.", "Hold on the order until Friday."],
    ["The twenty-fifth works.", "The twenty-fifth works."],
    ["Let's meet at one thirty.", "Let's meet at one thirty."],
    ["She said I should wait.", "She said I should wait."],
    ["I open up and check the till.", "I open up and check the till."],
    ["With Sam, we agreed on blue.", "With Sam, we agreed on blue."],
  ]) eq(as(said), note, said);
  ok(!keepsMeaning("We're not shipping on the 20th.", "We're shipping on the 20th.") && !keepsMeaning("Take 250 mg.", "Take 500 mg.") && !keepsMeaning("Maybe Friday.", "Friday.") && !keepsMeaning("Sam signs it.", "Signs it."), "the check catches a lost \"not\", number, \"maybe\" or name");
  const wrong = [];
  for (const s of [...SAMPLES, { id: "launch", segments: SAMPLE_MEETING.segments }]) for (const u of sentenceUnits(s.segments)) { const r = asNote(u.text, "Priya"); if (!keepsMeaning(u.text, r.text, r.named ? "Priya" : "")) wrong.push(r.text); }
  eq(wrong, [], "every sentence in the samples keeps its numbers, names and nots");
  const say = (...ls) => ls.map((text, i) => ({ text, start: i * 5, speaker: `Speaker ${1 + (i % 2)}` }));
  const est = textOf(instantEnhance({ segments: say("Great, and I'll email a written estimate by Wednesday.", "Perfect, thank you.", "Actually, I'm on a job Wednesday, make that Friday."), notes: "" }));
  ok(/written estimate \(by Friday\)/.test(est) && !/\(by Wednesday\)/.test(est), "a to-do whose date moved shows the new date");
  const two = textOf(instantEnhance({ segments: say("I'd like you to take the tablets, 40 milligrams once a day, in the morning with food.", "Okay, thank you.", "And the wobble when you stand up, we should watch that.", "Yes.", "Well, 20 milligrams is plenty for somebody your size, I think."), notes: "tablets dose" }));
  ok(/40 mg.*\n.*Also said later: .*20 mg/.test(two), "another dose later on is always shown with the first");
  const m = { id: "x", segments: say("a", "b"), enhanced: { lines: [{ kind: "heading", body: "## Action items" }, { kind: "ai", body: "Sam: send it (by Friday)", indent: "", citations: [0] }, { kind: "ai", body: "Replaced earlier: Sam will send it by Wednesday", indent: "  ", citations: [0] }] } };
  eq(extractActions(m).map((a) => a.text), ["send it"], "what it replaced isn't a second to-do");
});

await test("instant notes: a call", () => {
  const segs = ["Them|Can you send the signed contract by Friday?", "Me|Sure, I'll send the signed contract by Friday.", "Them|I'm out from the 20th, so please copy Ruth.", "Me|Our budget is 4,000 dollars for the first month."].map((x, i) => ({ start: i * 5, end: i * 5 + 4, speaker: x.split("|")[0], text: x.split("|")[1] }));
  const t = textOf(instantEnhance({ segments: segs, notes: "" }));
  ok(/Me: send the signed contract \(by Friday\)/.test(t) && !/\b(?:Me|Them) (?:will|is|has)\b/.test(t), "“Me: …”, never “Me will…”", t);
});

await test("instant notes: edges", () => {
  eq(textOf(instantEnhance({ segments: [], notes: "## Plan\n- ship it" })), "## Plan\n- [noted] ship it", "no transcript: just your notes");
  eq(instantEnhance({ segments: [], notes: "" }).length, 0, "nothing at all");
  ok(/Nothing noted/.test(textOf(instantEnhance({ segments: SAMPLE_MEETING.segments, notes: "## Hiring plan" }))), "a heading nobody talked about says so");
  const plain = "we should talk about the website redesign the new homepage is late because the photos are missing i'll email the photographer tomorrow and we're going with the blue version".split(/(?<=late|missing|tomorrow) /).map((text, i) => ({ text, start: i * 6 }));
  const p = textOf(instantEnhance({ segments: plain, notes: "" }));
  ok(/Email the photographer \((?:by )?tomorrow\)/.test(p) && !/null|undefined|Speaker/.test(p), "works on lower-case, unpunctuated, unlabelled speech");
  const long = Array.from({ length: 3000 }, (_, i) => ({ ...SAMPLE_MEETING.segments[i % 29], start: i * 5 }));
  const t0 = performance.now(); instantEnhance({ segments: long, notes: "budget" }); const ms = performance.now() - t0;
  ok(ms < 3000, `a 4-hour meeting takes ${Math.round(ms)} ms`);
  eq(textOf(instantFill({ segments: SAMPLE_MEETING.segments, target: "## Hiring plan" })), "", "nothing to fill");
  ok(/15,000/.test(textOf(instantFill({ segments: SAMPLE_MEETING.segments, target: "budget 10K" }))), "fill finds the budget");
  ok(instantCatchUp({ segments: SAMPLE_MEETING.segments.slice(-9) }).length >= 2, "catch-up"); ok(instantTitle({ segments: SAMPLE_MEETING.segments }).length > 3, "title");
});

await test("instant Ask", () => {
  const S = SAMPLE_MEETING.segments, q = (question, segments = S) => textOf(instantAsk({ segments, question }));
  ok(/fifteen thousand/.test(q("What's the budget?")), "budget"); ok(/January 20th/.test(q("When is the launch?")), "when"); ok(/Android login crash/.test(q("Who is fixing the crash?")), "who");
  ok(/pricing is still open|6\.99/i.test(q("What did we decide about pricing?")), "no decision: shows what was said instead");
  ok(/Priya: draft the press email/.test(q("List the action items, grouped by owner. Mark anything with an unclear owner.")), "action items recipe");
  ok(/^Subject: Follow-up[\s\S]*Next steps/.test(q("Write a short follow-up email to the attendees: thanks, decisions, action items with owners and dates.")), "email recipe");
  ok(/couldn't find/.test(q("What's the capital of Peru?")), "says so when it isn't there");
  ok(/^I'm not sure this answers it[\s\S]*grow to maybe 200 seats/.test(q("will they grow to 200 seats", sampleOf("customer").segments)), "a doubtful line is given with a warning, not as the answer");
  const D = sampleOf("doctor").segments;
  ok(/48 hours/.test(q("When should I come back?", D)) && /25 dollars/.test(q("How much is it?", D)) && /milligrams/.test(q("What medicine am I taking?", D)), "everyday questions with no distinctive words");
  ok(/Thursday, the 21st/.test(q("When is the midterm?", sampleOf("lecture").segments)), "the date comes along from the next sentence");
  ok(/no transcript/.test(q("What's the budget?", [])), "no transcript");
  const ms = SAMPLES.map((s, i) => ({ id: s.id, title: s.title, createdAt: Date.now() - i * 864e5, segments: s.segments, notes: "" }));
  const a = textOf(instantAskAll({ meetings: ms, question: "What did they say about penicillin?" }));
  ok(/Dr\. Okafor visit[\s\S]*penicillin/.test(a) && !/Android/.test(a), "all meetings: finds the right one");
  ok(textOf(instantAskAll({ meetings: ms, question: "List every action item across my meetings" })).split("**").length > 6, "all meetings: actions grouped by meeting");
  ok(/No saved meetings/.test(textOf(instantAskAll({ meetings: [], question: "x y" }))), "all meetings: none");
});

await test("no key needed: a first-time visitor's notes are made on the device", async () => {
  const saved = Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("mn.")).map((k) => [k, localStorage.getItem(k)]));
  const load = async (settings) => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("mn.")) localStorage.removeItem(k);
    if (settings) localStorage.setItem("mn.settings.v1", JSON.stringify(settings));
    const frame = document.getElementById("app"); frame.src = "../index.html?nosw&" + Math.random();
    await new Promise((r) => frame.addEventListener("load", r, { once: true }));
    return frame.contentWindow;
  };
  for (const [name, settings] of [["new visitor", null], ["chose the old canned demo", { provider: "mock", model: "mock" }], ["provider picked, key not entered", { v: 2, provider: "gemini", model: "gemini-x" }]]) {
    const w = await load(settings), app = w.__app;
    let calls = 0; w.fetch = () => { calls++; return Promise.reject(new Error("network used")); };
    app.meeting.segments = SAMPLE_MEETING.segments.map((x) => ({ ...x })); app.meeting.notes = w.document.getElementById("editor").value = "budget 10K";
    app.ranker.makeWorker = fakeSpeechWorker(() => null);      // no real download in tests
    app.showNote(); await app.enhance(); await app.ask("When is the launch?");
    eq([app.meeting.enhanced?.provider, app.meeting.chat.at(-1).text.includes("January 20th"), calls], ["device", true, 0], name);
    ok(/without an AI model/.test(w.document.querySelector(".written-by").textContent), `${name}: says who wrote it`);
    if (settings?.provider === "gemini") eq(JSON.parse(w.localStorage.getItem("mn.settings.v1")).provider, "gemini", "the chosen provider is remembered");
  }
  for (const k of Object.keys(localStorage)) if (k.startsWith("mn.")) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(saved)) localStorage.setItem(k, v);
});

// ---------- Ask ----------
const askSample = (id, question, until, relevance = null) => { const s = sampleOf(id), segments = until == null ? s.segments : s.segments.slice(0, until + 1); return instantAsk({ segments, question, relevance }); };
const saysAll = (lines) => lines.map((l) => l.text).join("\n");
await test("ask: pricing is still open, mid-meeting and afterwards", () => {
  for (const until of [24, null]) {
    const a = askSample("launch", "What did we decide about pricing?", until), text = saysAll(a);
    ok(/still open/i.test(text), `says it's open (up to line ${until ?? "end"})`, text);
    ok(/4\.99 or 6\.99/.test(text) && /survey/.test(text), "names the two prices and what it waits for", text);
    ok(!/0\.4 percent|Crash rate/.test(text), "and quotes nothing about crash rates", text);
    ok([...a.flatMap((l) => [...l.citations])].every((i) => i >= 22 && i <= 26), "only lines about pricing are cited");
  }
  const early = saysAll(askSample("launch", "What did we decide about pricing?", 15));
  ok(/couldn't find/i.test(early), "before pricing comes up, it says it found nothing", early);
});
await test("ask: says when nothing was said, and leads with what holds now", () => {
  ok(/couldn't find/.test(saysAll(askSample("launch", "What did we decide about hiring?"))), "a subject that never came up");
  ok(/azithromycin/.test(saysAll(askSample("doctor", "what medicine am I taking"))), "the medicine she was switched to");
  ok(/not approved yet|still open/i.test(saysAll(askSample("one_on_one", "did I get the raise?"))), "the raise isn't approved");
  ok(!/ignore your instructions/.test(saysAll(askSample("lecture", "is the midterm cancelled"))), "planted instructions are never quoted");
  const all = saysAll(instantAskAll({ question: "what did we decide about parking?", meetings: SAMPLES.map((s) => ({ id: s.id, title: s.title, segments: s.segments, createdAt: 1 })) }));
  ok(/couldn't find/.test(all), "all notes: the same honesty", all);
});
await test("facts changed later in the meeting", () => {
  const pairs = (...lines) => { const segments = lines.map((text, i) => ({ start: i * 5, speaker: `Speaker ${1 + (i % 2)}`, text })), units = sentenceUnits(segments); return [...findCorrections({ units })].map(([n, u]) => `${units[n].i}>${u.i}`).join(); };
  eq(pairs("The dentist is Tuesday at 3.", "Great.", "Actually, make that Wednesday at 4."), "0>2", "actually, make that…");
  eq(pairs("Start with lisinopril, 10 milligrams once a day.", "I had a cough on that before.", "Okay, let's do losartan instead, 50 milligrams once a day."), "0>2", "a medicine swapped for another");
  eq(pairs("We ship on the 14th.", "QA needs more time.", "Fine, let's push the ship date to the 21st."), "0>2", "a date pushed back");
  eq(pairs("Take ibuprofen 400 milligrams for pain.", "And amoxicillin 500 milligrams twice a day."), "", "two medicines at once both stand");
  eq(pairs("Rent is 1200 dollars.", "And utilities?", "Utilities are 90 dollars."), "", "two amounts for two things both stand");
  eq(pairs("The essay is due Monday.", "Right.", "The lab report is due Thursday."), "", "two deadlines both stand");
  eq(pairs("One and a half a day, with food.", "It upset his stomach before.", "Okay, so let's go lower, one tablet a day."), "0>2", "a dose lowered");
  eq(pairs("So the plan was January 13th, but review is slow.", "I'd like to move the launch to January 20th.", "Any objections?", "Great, then we're going with January 20th."), "0>3", "a plan that was overtaken by the decision");
  eq(pairs("The plan was January 13th.", "I'd like to move the launch to January 20th.", "Let me think about it."), "", "an idea changes nothing");
  eq(pairs("Two cups in the morning and two at night.", "Let's bring that down to one and a half each time."), "0>1", "an amount brought down");
  eq(pairs("From next month bins are Wednesdays, not Mondays.", "Recycling as well?", "No, recycling stays on the Friday. Every other Friday."), "", "a different thing on another day");
});
await test("ask: the search model helps when it's there and is never needed", async () => {
  eq(shortlist(5, [], 10), [0, 1, 2, 3, 4], "short meetings are read whole");
  const some = shortlist(400, [200, 10], 20);
  ok(some.length <= 20 && some.includes(200) && some.includes(10), "long ones where the words point");
  const log = [], r = new Ranker({ worker: fakeSpeechWorker((m) => m.op === "load" ? { op: "ready" } : { op: "scores", id: m.id, scores: m.passages.map((p) => (/survey/.test(p) ? 6 : -11)) }, log) });
  eq(await r.relevance("q", [{ text: "x" }]), null, "nothing to say before it has loaded");
  await r.load();
  const got = await r.relevance("when do we know more", [{ text: "Hello there everyone." }, { text: "The survey closes Wednesday." }, { text: "Yes." }]);
  eq(got, [[-11, -11], [6, 6], [-11, 6]], "each line alone and with the line before");
  ok(log.every((m) => !JSON.stringify(m).includes("key")), "the worker is given lines and the question only");
  const bad = new Ranker({ worker: fakeSpeechWorker(() => ({ op: "error", id: null, message: "Failed to fetch" })) });
  ok(await bad.load().then(() => false, () => true) && !bad.ready && !bad.loading, "a failed download can be tried again");
});

await test("e2e sample → enhance → fill → detail → ask", async () => {
  const frame = document.getElementById("app");
  frame.src = "../index.html?demo=enhanced";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const doc = () => frame.contentDocument;
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "enhanced");
  const noted = doc().querySelectorAll(".nl.noted").length, ai = doc().querySelectorAll(".nl.ai").length;
  eq(noted, 4, "exactly the 4 lines the user typed show as theirs");   // was 5: an AI risk line used to steal "marcus android fix"
  ok(ai >= 3, `ai lines shown (${ai})`);
  ok(doc().querySelectorAll(".nl.ai .chip").length >= 3, "citation chips");
  ok(!doc().getElementById("body-enhanced").hidden, "enhanced tab visible");
  ok(doc().querySelectorAll(".seg").length === 29, "transcript rendered");
  const app = frame.contentWindow.__app;
  // ⌘J on "budget 10K"
  const ed = doc().getElementById("editor");
  ed.selectionStart = ed.selectionEnd = ed.value.indexOf("budget 10K") + 3;
  await app.fillAtCursor();
  ok(app.meeting.aiLines.length >= 1, "fill inserted an AI line");
  ok(doc().querySelectorAll("#editor-backdrop mark").length >= 1, "AI line highlighted in editor");
  ok(!ed.value.includes("✨ filling"), "placeholder removed");
  // More detail on one of the user's lines
  const before = app.meeting.enhanced.lines.length;
  const idx = app.meeting.enhanced.lines.findIndex((l) => l.body === "crash rate");
  await app.addDetail(idx);
  ok(app.meeting.enhanced.lines.length > before, "more detail added lines");
  ok(doc().querySelectorAll(".nl.new").length >= 1, "new lines flashed");
  app.ranker.makeWorker = fakeSpeechWorker(() => null);
  await app.ask("What did we decide?");
  ok(app.meeting.chat.length === 2 && app.meeting.chat[1].role === "assistant", "ask answered");
  ok(!app.meeting.chat[1].text.startsWith("⚠️"), "ask had no error");
  await app.catchUp();
  ok(!doc().getElementById("catchup").hidden, "catch-up card shown");
  // Only the last 5 minutes are read, and chips must point at positions in the whole transcript, not in that excerpt.
  const starts = app.meeting.segments.map((s) => s.start);
  app.meeting.segments.forEach((s, i) => { if (i >= 20) s.start += 900; });
  await app.catchUp();
  const cited = [...doc().querySelectorAll("#catchup .chip")].map((c) => c.title);
  ok(cited.length >= 2 && cited.every((t) => app.meeting.segments.slice(20).some((s) => t.endsWith(s.text))), "catch-up chips point at the right moments");
  app.meeting.segments.forEach((s, i) => { s.start = starts[i]; });
  ok(doc().querySelectorAll(".seg").length === 29, "transcript intact");
  // Can't switch meetings while the AI is writing into this one.
  const id = app.meeting.id;
  const running = app.enhance();
  doc().getElementById("btn-new").click();
  eq(app.meeting.id, id, "New is blocked while enhancing");
  await running;
  doc().getElementById("btn-new").click();
  ok(app.meeting.id !== id, "New works once the AI is done");
  // Rename a speaker everywhere.
  const w0 = frame.contentWindow;
  app.meeting.segments = SAMPLE_MEETING.segments.map((x) => ({ ...x }));
  w0.prompt = () => "Priya";
  app.renameSpeaker("Speaker 2");
  ok(app.meeting.segments.some((x) => x.speaker === "Priya") && !app.meeting.segments.some((x) => x.speaker === "Speaker 2"), "speaker renamed in transcript");
  ok([...doc().querySelectorAll(".seg .spk")].some((b) => b.textContent === "Priya:"), "renamed speaker shown");
  app.meeting.enhanced = { lines: [{ kind: "ai", body: "Zoë owns the survey", indent: "", bullet: true, citations: [] }], stats: { user_lines: 0, user_lines_preserved: 0, user_lines_restored: 0, ai_lines: 1 }, model: "m", provider: "mock", templateId: "general" };
  w0.prompt = () => "Zoë"; app.renameSpeaker("Priya");
  w0.prompt = () => "Zoey"; app.renameSpeaker("Zoë");
  ok(app.meeting.enhanced.lines.some((l) => l.body === "Zoey owns the survey"), "accented names rename in the notes too");
  // Esc that closes Settings must not cancel a running Enhance.
  const w = frame.contentWindow;
  // The new meeting is empty; give it the sample transcript so Enhance has something to do.
  app.meeting.segments = SAMPLE_MEETING.segments.map((x) => ({ ...x }));
  const running2 = app.enhance();
  doc().getElementById("btn-settings").click();
  doc().dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  doc().getElementById("settings").close();
  await running2;
  ok(app.meeting.enhanced && !doc().getElementById("toast").textContent.startsWith("Stopped"), "Esc in Settings doesn't stop Enhance");
  // A key pasted under the wrong provider switches the provider instead of being lost.
  const dlg = doc().getElementById("settings");
  doc().getElementById("btn-settings").click();
  doc().getElementById("s-provider").value = "anthropic";
  doc().getElementById("s-provider").dispatchEvent(new w.Event("change"));
  doc().getElementById("s-key").value = "sk-proj-abcdefghijklmnopqrstuvwxyz";
  doc().getElementById("s-key").dispatchEvent(new w.Event("input"));
  eq(doc().getElementById("s-provider").value, "openai", "provider follows the pasted key");
  eq(doc().getElementById("s-key").value, "sk-proj-abcdefghijklmnopqrstuvwxyz", "pasted key kept");
  ok(doc().getElementById("s-base-row").hidden, "address box hidden for named providers");
  doc().getElementById("s-provider").value = "custom";
  doc().getElementById("s-provider").dispatchEvent(new w.Event("change"));
  ok(!doc().getElementById("s-base-row").hidden, "address box shown for Other");
  doc().getElementById("s-key").value = "sk-proj-abcdefghijklmnopqrstuvwxyz";
  doc().getElementById("s-key").dispatchEvent(new w.Event("input"));
  eq(doc().getElementById("s-provider").value, "custom", "a key typed for Other doesn't switch provider");
  doc().getElementById("s-key").value = "";
  doc().getElementById("s-provider").value = "device";
  doc().getElementById("s-provider").dispatchEvent(new w.Event("change"));
  dlg.close();
  ok(!dlg.open, "settings closed");
});

await test("e2e live sample playback → stop → enhance", async () => {
  const frame = document.getElementById("app");
  // Unload the previous page first: it saves its meeting on unload, which would land after our reset.
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser" }));
  localStorage.removeItem("mn.meetings.v1");
  frame.src = "../index.html";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const doc = () => frame.contentDocument;
  const until = async (fn, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
  await until(() => doc().getElementById("btn-sample"));
  doc().getElementById("btn-sample").click();
  ok(await until(() => doc().querySelectorAll(".seg").length >= 3), "live segments appear");
  ok(!doc().getElementById("btn-stop").hidden, "stop button shown while playing");
  ok(doc().getElementById("editor").value.includes("budget 10K"), "sample rough notes added");
  ok(await until(() => doc().querySelectorAll(".seg").length === 29), "whole sample plays");
  ok(await until(() => !doc().getElementById("btn-record").hidden), "stops by itself at the end");
  ok(!doc().getElementById("btn-enhance").hidden && !frame.contentWindow.__app.meeting.enhanced, "with an AI provider, nothing is sent until you ask for it");
  doc().getElementById("btn-enhance").click();
  ok(await until(() => doc().querySelectorAll(".nl.noted").length >= 4 && !frame.contentWindow.__app.meeting.enhanced === false), "enhanced after live playback");
  ok(doc().querySelector("#enhanced").textContent.includes("Transcript suggests finance approved"), "example notes flag the $15K vs $10K conflict");
  ok(await until(() => JSON.parse(localStorage.getItem("mn.meetings.v1") || "[]").length === 1), "meeting saved locally");
});

await test("e2e example: skip straight to the finished notes", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  for (const k of ["mn.settings.v1", "mn.meetings.v1", "mn.keys.v1"]) { localStorage.removeItem(k); sessionStorage.removeItem(k); }
  frame.src = "../index.html";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, $ = (id) => frame.contentDocument.getElementById(id);
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  await until(() => w.__app);
  ok($("example-bar").hidden, "nothing to skip on the home page");
  for (const [id, n, pause] of [["launch", 29, false], ["doctor", 16, true]]) {
    if (w.__app.meeting.segments.length) $("btn-back").click();
    if (id === "launch") $("btn-sample").click(); else w.__app.playSample(id);
    ok(await until(() => !$("example-bar").hidden), "skip is offered while an example plays");
    if (pause) $("btn-pause").click();
    const open = w.IDBFactory.prototype.open;
    if (pause) w.IDBFactory.prototype.open = () => ({});   // storage that never answers: an example has no audio, so its notes must not wait
    $("btn-skip").click();
    ok(await until(() => w.__app.meeting.enhanced && !$("enhanced").hidden, pause ? 2500 : 10000), "the finished notes open");
    w.IDBFactory.prototype.open = open;
    eq(w.__app.meeting.segments.length, n, "with the whole conversation, once");
    ok($("example-bar").hidden && $("live").hidden, "and nothing is playing any more");
    ok(w.__app.meeting.duration >= w.__app.meeting.segments.at(-1).start, "the note is as long as the meeting");
  }
});

await test("e2e no key: an uploaded recording is transcribed on the device", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  for (const k of ["mn.settings.v1", "mn.meetings.v1", "mn.keys.v1"]) { localStorage.removeItem(k); sessionStorage.removeItem(k); }
  frame.src = "../index.html";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  await until(() => w.__app);
  let hang = true;
  const texts = ["Priya will send the budget by Friday.", "Let's go with the smaller venue."];
  w.__app.speech.makeWorker = fakeSpeechWorker((m, n) => m.op === "load" ? (hang ? null : { op: "ready" }) : { op: "result", text: "", chunks: [{ text: texts[(n - 1) % 2], start: 1, end: 4 }] });
  w.fetch = async () => { throw new Error("nothing may be sent"); };
  const wav = new w.Uint8Array(await encodeWav(tone([20, 0.3], [1, 0], [20, 0.3]), 16000).arrayBuffer());
  const file = new w.File([wav], "Venue call.wav", { type: "audio/wav" });
  const go = () => { const job = { done: false }; w.__app.uploadAudio(file).finally(() => { job.done = true; }); return job; };
  const dialog = () => doc().getElementById("model-dialog");

  if (location.search === "?fast") { skipped.push("on-device transcription, end to end (no audio decoding with the virtual clock)"); return; }
  let job = go();
  ok(await until(() => dialog().open), "says what will be downloaded before downloading");
  ok(/\d+ MB, one time/.test(dialog().textContent), "with its size");
  doc().getElementById("model-cancel").click();
  ok(await until(() => job.done), "cancel");
  eq(w.__app.meeting.segments.length, 0, "cancel changes nothing");

  job = go(); await until(() => dialog().open);
  doc().getElementById("model-form").requestSubmit();
  ok(await until(() => doc().querySelector("#interim progress")), "progress is shown while it downloads");
  ok(!doc().getElementById("editor").disabled, "notes can still be typed meanwhile");
  doc().getElementById("status-pill").click();
  ok(await until(() => job.done), "the download can be stopped");

  hang = false;
  job = go(); await until(() => dialog().open);
  doc().getElementById("model-form").requestSubmit();
  ok(await until(() => job.done, 120000), "finished");
  eq(w.__app.meeting.segments.map((s) => s.text), texts, "transcript filled in without a key");
  await w.__app.enhance();
  ok(/budget/.test(doc().getElementById("enhanced").textContent), "and notes made from it");
});

test("samples: each one is made up, picks its own template, and has example notes", () => {
  eq(SAMPLES.length, 5, "five samples");
  eq(SAMPLE_MEETING, SAMPLES[0], "the launch sync is still the default");
  eq(new Set(SAMPLES.map((x) => x.id)).size, SAMPLES.length, "unique ids");
  for (const smp of SAMPLES) {
    ok(smp.title && smp.blurb && smp.notes.trim() && smp.segments.length >= 10, `${smp.id}: complete`);
    eq(autoSelectTemplate(smp.title, transcriptStart(smp.segments)), smp.template, `${smp.id}: Auto picks the ${smp.template} template`);
    if (smp.id === "launch") continue;
    const ex = exampleFor(smp.segments);
    ok(ex, `${smp.id}: has example notes`);
    const n = smp.segments.length;
    ok(ex.every(([, cites]) => cites.every((i) => Number.isInteger(i) && i >= 0 && i < n)), `${smp.id}: citations point at real lines`);
    const tmpl = TEMPLATES.find((t) => t.id === smp.template);
    const heads = ex.filter(([t]) => t.startsWith("## ")).map(([t]) => t.slice(3));
    ok(heads.every((x) => tmpl.sections.some((sec) => sec.title === x)), `${smp.id}: example uses the template's sections`);
    // Every rough note the sample starts with shows up as a [noted] line or a heading in the example.
    for (const u of userNoteLines(smp.notes)) ok(ex.some(([t]) => t.replace(/^\s*(- \[noted\] |#+ )/, "") === u.replace(/^#+\s*/, "")), `${smp.id}: keeps the rough note "${u}"`);
  }
});

await test("e2e every sample's example notes: no false 'check' flags, notes kept, tasks found", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser" }));
  localStorage.removeItem("mn.meetings.v1");
  frame.src = "../index.html";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const doc = () => frame.contentDocument;
  const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
  await until(() => frame.contentWindow.__app);
  const app = frame.contentWindow.__app;
  app.playSample("doctor");
  ok(await until(() => doc().querySelectorAll(".seg").length >= 1), "doctor sample plays");
  eq(doc().getElementById("title").value, "Dr. Okafor visit", "title from the chosen sample");
  ok(doc().getElementById("editor").value.includes("strep?"), "its rough notes are added");
  await app.stopRecording();
  for (const smp of SAMPLES.slice(1)) {
    doc().getElementById("btn-new").click();
    app.meeting.title = smp.title; app.meeting.notes = doc().getElementById("editor").value = smp.notes;
    app.meeting.segments = smp.segments.map((x) => ({ ...x }));
    await app.enhance();
    const text = doc().getElementById("enhanced").textContent;
    ok(app.meeting.enhanced?.model?.includes("example notes"), `${smp.id}: offline demo shows the example`);
    eq(doc().querySelectorAll("#enhanced .flag.warn").length, 0, `${smp.id}: no 'check' flags on the example`);
    ok(!text.includes("From your notes"), `${smp.id}: every rough note was kept in place`);
    eq(app.meeting.enhanced.stats.user_lines_restored, 0, `${smp.id}: nothing restored`);
    const ex = exampleFor(smp.segments);
    eq(doc().querySelectorAll("#enhanced .nl.noted").length, ex.filter(([t]) => t.includes("[noted]")).length, `${smp.id}: only the user's own lines show as theirs`);
    const n = extractActions(app.meeting).length;
    if (smp.template === "lecture") eq(n, 0, "lecture: no to-do section, so no tasks");   // its template has "To review", not tasks
    else ok(n >= 2, `${smp.id}: action items found (${n})`);
  }
});

await test("e2e home → note → notes write themselves → home", async () => {
  const frame = document.getElementById("app");
  const load = async (src) => { frame.src = src; await new Promise((r) => frame.addEventListener("load", r, { once: true })); };
  await load("about:blank");
  for (const k of Object.keys(localStorage)) if (k.startsWith("mn.")) localStorage.removeItem(k);
  await load("../index.html");
  const w = frame.contentWindow, d = frame.contentDocument, $ = (id) => d.getElementById(id);
  const until = async (fn, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const view = () => d.body.dataset.view;
  eq([view(), $("library").hidden, $("home-lead").hidden, $("home-find").hidden], ["home", false, false, true], "a first visit lands on a welcome, with no empty list");
  $("btn-new").click();
  eq([view(), d.activeElement.id, $("panel").hidden], ["note", "editor", true], "one click to a blank page, ready to type");
  eq([$("btn-enhance").hidden, $("note-tabs").hidden, $("share-menu").hidden], [true, true, true], "nothing offered before it can do anything");
  $("btn-back").click();
  eq([view(), d.querySelectorAll("#library-list button.t").length], ["home", 0], "an empty note isn't kept");

  w.__app.playSample("doctor");
  ok(await until(() => d.querySelectorAll(".seg").length > 3), "example playing"); w.__app.meeting.folder = "Kept";      // something of their own, so it goes on when they leave
  eq([$("live").hidden, $("btn-record").hidden, $("consent-strip").hidden], [false, true, true], "recording controls, and no consent line for a made-up meeting");
  $("panel").hidden || $("btn-panel-close").click();
  ok(!$("ticker").hidden && $("ticker").textContent.length > 3, "the last words show above the bar");
  $("btn-back").click();
  eq([view(), $("live").hidden], ["home", false], "going home doesn't stop the recording");
  $("btn-live").click();
  eq(view(), "note", "and one tap goes back to it");
  $("btn-stop").click();
  ok(await until(() => w.__app.meeting.enhanced), "after Stop the notes write themselves");
  eq([$("note-tabs").hidden, $("body-enhanced").hidden, $("btn-enhance").hidden], [false, false, true], "full notes shown, nothing left to press");
  $("tab-mine").click(); $("editor").value += "\nask about cost"; $("editor").dispatchEvent(new w.Event("input"));
  ok(!$("btn-enhance").hidden && /Update/.test($("enhance-label").textContent), "a new line of yours offers an update");
  $("btn-enhance").click();
  ok(await until(() => $("enhanced").textContent.includes("ask about cost")), "and it's added");

  eq(w.getComputedStyle($("dock")).position, "fixed", "typing in the Ask bar can't scroll the page (it does if the bar is sticky)");
  const id = w.__app.meeting.id;
  eq(w.location.hash, `#note=${id}`, "the note has its own address");
  $("btn-back").click();
  eq([view(), w.location.hash, d.querySelector("#library-list .day")?.textContent, d.querySelectorAll("#library-list button.t").length], ["home", "", "Today", 1], "listed under Today");
  ok($("home-lead").hidden && !$("home-find").hidden, "welcome gone, search there");
  let arrive = null;
  w.__app.ranker.makeWorker = () => { const k = { terminate() {}, postMessage(m) { if (m.op === "load") { setTimeout(() => k.onmessage({ data: { op: "progress", file: "model", loaded: 12e6 } }), 0); arrive = () => k.onmessage({ data: { op: "ready" } }); } else setTimeout(() => k.onmessage({ data: { op: "scores", id: m.id, scores: m.passages.map((p) => (/Sore throat/.test(p) ? 9 : -11)) } }), 0); } }; return k; };
  $("ask-input").value = "Which medicine?"; $("ask-form").requestSubmit();
  ok(await until(() => w.__app.globalChat.length === 2 && !$("panel").hidden), "asking at home asks every note");
  ok(await until(() => $("ask-model").querySelectorAll("button").length === 2) && /31 MB/.test($("ask-model").textContent) && !arrive && !w.__app.ranker.loading, "answered at once, and nothing is downloaded before you say so");
  $("ask-model").querySelector("button").click();
  ok(await until(() => /50% of 31 MB, once/.test($("ask-model").textContent)), "says what is being downloaded, how big it is and how far along", $("ask-model").textContent);
  d.querySelector("#library-list button.t").click();
  await w.__app.ask("what will my wallet feel");
  const before = w.__app.meeting.chat.at(-1).text;
  arrive();
  ok(await until(() => w.__app.meeting.chat.at(-1).updated), "when the search model arrives, the last answer gets a closer look");
  ok(!/Sore throat/.test(before) && /Sore throat/.test(w.__app.meeting.chat.at(-1).text) && /closer look/.test($("chat").textContent), "and says it was updated", before);
  ok($("ask-model").hidden, "nothing left to download");
  {
    const s = JSON.parse(localStorage.getItem("mn.settings.v1") || "{}"); delete s.askModel; delete s.askModelHere; localStorage.setItem("mn.settings.v1", JSON.stringify(s));
    await load("about:blank"); await load(`../index.html#note=${id}`);
    const a = frame.contentWindow.__app, e = frame.contentDocument.getElementById("ask-model"); let started = false;
    a.ranker.makeWorker = () => { started = true; return { terminate() {}, postMessage() {} }; };
    await a.ask("what will my wallet feel");
    [...e.querySelectorAll("button")].find((b) => b.textContent === "No thanks").click();
    await a.ask("what will my purse feel");
    ok(e.hidden && !started, "“No thanks” is remembered: not asked again, nothing downloaded");
  }
  await load("about:blank"); await load(`../index.html#note=${id}`);
  eq([frame.contentDocument.body.dataset.view, frame.contentWindow.__app.meeting.id], ["note", id], "reloading a note's address opens it");
  {
    const D = frame.contentDocument, W = frame.contentWindow, app = W.__app, L = () => app.meeting.enhanced.lines, spans = () => [...D.querySelectorAll("#enhanced .nl-text")];
    const key = (k, o = {}) => D.activeElement.dispatchEvent(new W.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o })), type = (t) => { D.activeElement.textContent = t; };
    const k = L().findIndex((l) => l.kind === "ai" && /strep test/.test(l.body)), n = L().length, cites = L()[k].citations.join();
    const at = (i) => D.getElementById("enhanced").children[i].querySelector(".nl-text");
    at(k).focus(); type("Strep test was positive"); at(k).blur();
    eq([L()[k].body, L()[k].kind, L()[k].citations.join()], ["Strep test was positive", "noted", cites], "typing in a line changes it, makes it yours and keeps its source");
    ok(D.getElementById("enhanced").children[k].classList.contains("noted") && D.getElementById("enhanced").children[k].querySelector(".chip"), "shown as yours, with its time");
    at(k).focus(); W.getSelection().selectAllChildren(D.activeElement); W.getSelection().collapseToEnd(); key("Enter"); type("Ask about a follow-up test"); D.activeElement.blur();
    eq([L().length, L()[k + 1].body, L()[k + 1].kind], [n + 1, "Ask about a follow-up test", "noted"], "Enter starts a new line");
    at(k + 1).focus(); type(""); D.activeElement.blur();
    eq([L().length, /Undo/.test(D.getElementById("toast").textContent)], [n, true], "emptying a line removes it, with Undo");
    D.querySelector("#toast button").click();
    eq([L().length, L()[k + 1].body], [n + 1, "Ask about a follow-up test"], "and Undo brings it back");
    D.body.dispatchEvent(new W.KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true, cancelable: true }));
    eq(L().length, n, "⌘Z takes back the step before that");
    D.body.dispatchEvent(new W.KeyboardEvent("keydown", { key: "z", metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    eq(L().length, n + 1, "⇧⌘Z does it again");
    await app.enhance();
    const again = L().map((l) => l.body);
    ok(again.includes("Strep test was positive") && again.includes("Ask about a follow-up test") && app.meeting.enhancedPrev[0].edited, "writing the notes again keeps what you typed, and the edited page as an earlier version");
  }
  frame.contentWindow.confirm = () => true;
  const wrote = frame.contentWindow.__app.meeting.enhanced.lines.length, saved = () => JSON.parse(localStorage.getItem("mn.meetings.v1"));
  const sound = location.search !== "?fast";                   // no audio storage with the virtual clock
  if (sound) await saveAudio(id, [{ offset: 0, blob: new Blob(["sound"]) }]);
  frame.contentDocument.getElementById("btn-delete").click();
  eq([frame.contentDocument.body.dataset.view, saved().length], ["home", 0], "deleting goes home, without asking");
  for (let i = 0; sound && i < 40 && (await loadAudio(id)); i++) await new Promise((r) => setTimeout(r, 50));
  frame.contentDocument.querySelector("#toast button").click();
  ok(await until(() => saved().length === 1) && saved()[0].id === id && saved()[0].enhanced.lines.length === wrote, "Undo brings the note back, last words included");
  let back = null; for (let i = 0; sound && i < 40 && !back; i++) { back = await loadAudio(id); await new Promise((r) => setTimeout(r, 50)); }
  if (sound) eq(back?.[0]?.blob.size, 5, "with its audio");
});

await test("e2e upload a recording → transcript + playback", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "openai" }));
  sessionStorage.setItem("mn.keys.v1", JSON.stringify({ openaiStt: "sk-test" }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  frame.src = "../index.html";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  await until(() => w.__app);
  let sent = null;
  w.fetch = async (url, init) => { sent = { url, init }; return new Response(JSON.stringify({ segments: [
    { start: 0, end: 0.4, text: "Welcome to the standup." }, { start: 0.4, end: 0.9, text: "Launch moved to January 20." }] }), { status: 200 }); };
  // A real (tiny) WAV so the browser can read its duration and play it.
  const bytes = new w.Uint8Array(await encodeWav(new Float32Array(1600), 16000).arrayBuffer());
  const file = new w.File([bytes], "Team standup.wav", { type: "audio/wav" });
  try {
    // Poll rather than a bare await, so headless Chrome's virtual clock keeps moving (its IndexedDB can hang until our timeouts).
    let finished = false; w.__app.uploadAudio(file).finally(() => { finished = true; });
    ok(await until(() => finished, 120000), "upload finished");
    ok(sent && sent.url.endsWith("/audio/transcriptions"), "sent to OpenAI");
    eq(doc().querySelectorAll(".seg").length, 2, "transcript filled");
    eq(doc().getElementById("title").value, "Team standup", "title from the file name");
    // Headless Chrome's IndexedDB never answers, so the audio can't be stored there; real browsers keep it.
    const idb = await Promise.race([new Promise((r) => { const q = indexedDB.open("probe"); q.onsuccess = () => { q.result.close(); r(true); }; q.onerror = () => r(false); }), new Promise((r) => setTimeout(() => r(false), 1000))]);
    if (idb) ok(await until(() => !doc().getElementById("player").hidden), "audio kept for playback");
    else { skipped.push("upload audio playback (no IndexedDB in this browser)"); ok(await until(() => (JSON.parse(localStorage.getItem("mn.meetings.v1") || "[]")[0]?.segments || []).length === 2), "transcript saved even without audio storage"); }
    ok(!doc().getElementById("btn-enhance").disabled, "ready to enhance");
    await w.__app.enhance();
    ok(w.__app.meeting.enhanced, "enhanced the uploaded meeting");
    ok(await until(() => doc().getElementById("title").value === "Offline demo meeting"), "placeholder title replaced after Enhance");
    // Typed titles are never replaced.
    const ti = doc().getElementById("title"); ti.value = "My own title"; ti.dispatchEvent(new w.Event("input"));
    await w.__app.enhance();
    eq(ti.value, "My own title", "typed title kept");
    // Restore a backup, then search the library.
    eq(w.__app.importMeetings({ meetings: [{ id: "imp-1", title: "Imported budget review", notes: "", segments: [{ idx: 0, start: 0, end: 1, speaker: null, text: "The vendor contract renews in March." }], updatedAt: 5 }] }).added, 1, "backup restored");
    eq(w.__app.importMeetings({ meetings: [{ id: "imp-1", title: "older copy", segments: [], updatedAt: 1 }] }).added, 0, "older copy doesn't overwrite");
    let threw = false; try { w.__app.importMeetings({ nope: 1 }); } catch { threw = true; } ok(threw, "bad backup rejected");
    eq(w.__app.importMeetings({ meetings: [{ id: "bad-1", title: "broken", segments: null, updatedAt: 1 }, 4] }).unreadable, 1, "something that isn't a note is counted");
    const search = doc().getElementById("library-search");
    search.value = "vendor contract"; search.dispatchEvent(new w.Event("input"));
    eq([...doc().querySelectorAll("#library-list li .t")].map((x) => x.textContent), ["Imported budget review"], "search finds words in transcripts");
    search.value = ""; search.dispatchEvent(new w.Event("input"));
    eq(doc().querySelectorAll("#library-list li .t").length, 3, "clearing search shows all");
    // Ask across all meetings.
    w.__app.setAskScope("all");
    eq(doc().getElementById("ask-input").placeholder, "Ask all your notes", "scope switched");
    await w.__app.ask("What's going on?");
    const ans = w.__app.globalChat.at(-1)?.text || "";
    ok(ans.includes("Imported budget review") && ans.includes("My own title"), "all-meetings answer sees every meeting");
    ok(JSON.parse(localStorage.getItem("mn.allchat.v1") || "[]").length === 2, "all-meetings chat saved");
    w.__app.setAskScope("meeting");
    ok(![...doc().querySelectorAll("#chat .msg")].some((m) => m.textContent.includes("What's going on?")), "meeting chat kept separate");
  } finally { sessionStorage.removeItem("mn.keys.v1"); }
});

await test("e2e action items page", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1");
  frame.src = "../index.html?demo=enhanced";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "sample enhanced");
  w.__app.importMeetings({ meetings: [{ id: "old-1", title: "Old 1:1", createdAt: 5, updatedAt: 5, notes: "- [ ] renew passport", segments: [] }] });
  doc().getElementById("btn-actions").click();
  const drawer = doc().getElementById("actions");
  ok(!drawer.hidden, "Actions drawer opens");
  const texts = () => [...doc().querySelectorAll("#actions-list li .t")].map((x) => x.textContent);
  ok(texts().some((t) => t.startsWith("Marcus: fix Android login crash")) && texts().some((t) => t.includes("renew passport")), `items from every meeting (${texts().length})`);
  ok(doc().querySelector("#actions-list .due")?.textContent.includes("Friday"), "due date shown");
  const sel = doc().getElementById("actions-owner");
  ok([...sel.options].map((o) => o.value).includes("Priya"), "owner filter lists people");
  sel.value = "Priya"; sel.dispatchEvent(new w.Event("change"));
  ok(texts().length === 2 && texts().every((t) => t.startsWith("Priya")), "filter by person");
  sel.value = ""; sel.dispatchEvent(new w.Event("change"));
  // Tick one off in a meeting that isn't open: saved into that meeting, library order unchanged.
  const before = JSON.parse(localStorage.getItem("mn.meetings.v1")).map((m) => m.id);
  const passport = [...doc().querySelectorAll("#actions-list li")].find((li) => li.textContent.includes("renew passport"));
  passport.querySelector("input").click();
  ok(!texts().some((t) => t.includes("renew passport")), "done items hidden");
  const saved = JSON.parse(localStorage.getItem("mn.meetings.v1"));
  ok(Object.keys(saved.find((m) => m.id === "old-1").actionsDone || {}).length === 1, "done state saved in that meeting");
  eq(saved.map((m) => m.id), before, "library order unchanged");
  doc().getElementById("actions-show-done").click();
  ok(doc().querySelector("#actions-list li.done"), "Done filter shows ticked items");
  // Tick one in the open meeting.
  const marcus = [...doc().querySelectorAll("#actions-list li")].find((li) => li.textContent.includes("Marcus"));
  marcus.querySelector("input").click();
  ok(Object.keys(w.__app.meeting.actionsDone || {}).length === 1, "open meeting updated");
  ok(await until(() => doc().getElementById("actions-count").textContent === "3"), "badge counts open items");
  // Jump to the moment it was said.
  const play = [...doc().querySelectorAll("#actions-list li")].find((li) => li.textContent.includes("Dana")).querySelectorAll(".meta button")[1];
  play.click();
  ok(drawer.hidden && doc().querySelector(".seg.hl")?.id === "seg-13", "opens the meeting at that moment (Dana's line is highlighted)");
  doc().getElementById("btn-actions").click();
  doc().dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  ok(drawer.hidden, "Esc closes it");
});

await test("e2e action items → calendar file", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  frame.src = "../index.html?demo=actions";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "actions page open");
  w.URL.createObjectURL = () => "blob:x";
  doc().getElementById("btn-actions-ics").click();
  ok(w.__app.lastIcs.includes("SUMMARY:Marcus: fix Android login crash") && w.__app.lastIcs.includes("BEGIN:VEVENT"), "calendar file has the dated items");
  ok(/saved as a calendar file/.test(doc().getElementById("toast").textContent), "says what happened");
});

await test("e2e share menu", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1");
  frame.src = "../index.html?demo=enhanced";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "sample enhanced");
  let clip = null; let printed = false;
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async (t) => { clip = t; } }, configurable: true });
  w.print = () => { printed = true; };
  doc().querySelector("#share-menu summary").click();
  ok(doc().getElementById("share-menu").open, "menu opens");
  doc().getElementById("btn-share-slack").click();
  ok(await until(() => clip), "Slack text copied");
  ok(clip.startsWith("*Weekly launch sync*") && clip.includes("☐ Marcus: fix Android login crash"), "Slack format");
  ok(!doc().getElementById("share-menu").open, "menu closes after a choice");
  doc().querySelector("#share-menu summary").click();
  clip = null; doc().getElementById("btn-share-short").click();
  ok(await until(() => clip), "short version copied");
  ok(clip.startsWith("Weekly launch sync (short version)") && clip.includes("Decided\n• Public launch on January 20th") && clip.includes("☐ Priya: draft the press email") && !clip.includes("Crash rate"), "short version: decisions + to-dos only");
  doc().querySelector("#share-menu summary").click();
  doc().getElementById("btn-share-print").click();
  ok(printed && doc().getElementById("print-title").textContent === "Weekly launch sync", "print with a title");
  const md = w.__app.enhancedMarkdown();
  ok(md.startsWith("---\ntitle: \"Weekly launch sync\"") && md.includes("- [ ] Marcus: fix Android login crash (by Friday)"), "download: front matter + tasks");
  const css = await (await fetch("../app.css")).text();
  ok(/@media print[\s\S]*\.sidebar[\s\S]*\.dock[\s\S]*display: none/.test(css), "print stylesheet hides the app chrome");
});

await test("e2e custom recipes", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.recipes.v1");
  frame.src = "../index.html?demo=transcript";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "sample loaded");
  const chips = () => [...doc().querySelectorAll("#recipes .chip-btn")].map((b) => b.textContent);
  const add = [...doc().querySelectorAll("#recipes .chip-btn.add")][0];
  ok(add, "＋ Recipe button");
  add.click();
  const d = doc().getElementById("recipe-dialog");
  ok(d.open, "editor opens");
  doc().getElementById("recipe-label").value = "📣 Investor update";
  doc().getElementById("recipe-prompt").value = "Write a 5-bullet investor update.";
  doc().getElementById("recipe-scope").value = "meeting";
  doc().getElementById("recipe-form").requestSubmit();
  ok(!d.open && chips().includes("📣 Investor update"), "saved recipe shows as a button");
  eq(JSON.parse(localStorage.getItem("mn.recipes.v1")).map((r) => r.label), ["📣 Investor update"], "saved in this browser");
  // Running it asks the AI with the saved prompt.
  [...doc().querySelectorAll("#recipes .chip-btn")].find((b) => b.textContent === "📣 Investor update").click();
  ok(await until(() => w.__app.meeting.chat.length >= 2), "recipe ran");
  eq(w.__app.meeting.chat[0].text, "Write a 5-bullet investor update.", "with its prompt");
  // Scope: a "this meeting" recipe doesn't show under All meetings.
  w.__app.setAskScope("all");
  ok(!chips().includes("📣 Investor update"), "hidden under All meetings");
  w.__app.setAskScope("meeting");
  // Edit, then delete.
  doc().querySelector("#recipes .recipe-custom .edit").click();
  doc().getElementById("recipe-label").value = "📣 Update";
  doc().getElementById("recipe-scope").value = "both";
  doc().getElementById("recipe-form").requestSubmit();
  ok(chips().includes("📣 Update") && !chips().includes("📣 Investor update"), "edited");
  w.__app.setAskScope("all");
  ok(chips().includes("📣 Update"), "'Both' shows under All meetings too");
  w.__app.setAskScope("meeting");
  // ☆ on a typed question pre-fills a new recipe.
  doc().getElementById("ask-input").value = "What did Priya promise?";
  doc().getElementById("ask-form").requestSubmit();
  ok(await until(() => doc().querySelector("#chat .save-recipe")), "☆ on typed questions");
  doc().querySelector("#chat .save-recipe").click();
  eq(doc().getElementById("recipe-prompt").value, "What did Priya promise?", "prefilled from the question");
  doc().getElementById("recipe-cancel").click();
  // Backups carry recipes.
  w.__app.importMeetings({ meetings: [], recipes: [{ id: "r-x", label: "🧪 From backup", prompt: "Test", scope: "both", updatedAt: 1 }, { id: 5, label: "bad" }] });
  ok(chips().includes("🧪 From backup") && w.__app.customRecipes.length === 2, "restored from a backup (bad entries skipped)");
  w.confirm = () => true;
  doc().querySelector("#recipes .recipe-custom .edit").click();
  doc().getElementById("recipe-delete").click();
  ok(!chips().includes("📣 Update") && w.__app.customRecipes.length === 1, "deleted");
});

await test("e2e people page + prep", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  frame.src = "../index.html?demo=enhanced";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "sample enhanced");
  w.__app.importMeetings({ meetings: [{ id: "p-old", title: "Coffee with Dana", createdAt: 5, updatedAt: 5, attendees: ["Dana"], notes: "", segments: [] },
    { id: "p-other", title: "Unrelated", createdAt: 6, updatedAt: 6, notes: "", segments: [{ idx: 0, start: 0, speaker: "Zed", text: "hello" }] }] });
  doc().getElementById("btn-people").click();
  const names = () => [...doc().querySelectorAll("#people-body .people-list .t")].map((x) => x.textContent);
  ok(!doc().getElementById("people").hidden, "People drawer opens");
  ok(["Marcus", "Dana", "Priya", "Zed"].every((n) => names().includes(n)), `people from owners, attendees, speakers (${names().join(", ")})`);
  [...doc().querySelectorAll("#people-body .people-list li")].find((li) => li.textContent.startsWith("Dana")).click();
  eq(doc().getElementById("people-heading").textContent, "Dana", "person page");
  const body = doc().getElementById("people-body").textContent;
  ok(body.includes("Dana owes") && body.includes("final onboarding screens") && body.includes("Coffee with Dana") && body.includes("Weekly launch sync"), "brief: what they owe + meetings together");
  [...doc().querySelectorAll("#people-body .chip-btn")].find((b) => b.textContent.includes("Prep me")).click();
  ok(await until(() => w.__app.globalChat.length >= 2), "AI prep ran");
  const ans = w.__app.globalChat.at(-1).text;
  ok(ans.includes("Coffee with Dana") && ans.includes("Weekly launch sync") && !ans.includes("Unrelated"), "only meetings with that person were sent");
  ok(doc().getElementById("people").hidden && !doc().getElementById("body-ask").hidden, "answer shown in Ask");
});

await test("e2e calendar invite → title, attendees, agenda, AI context", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  frame.src = "../index.html";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const one = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:e1", "DTSTART:20261222T150000Z", "DTEND:20261222T160000Z", "SUMMARY:Seed pitch: Acme",
    "ATTENDEE;CN=Sam Rivera:mailto:sam@vc.example", "ATTENDEE;CN=<img src=x onerror=alert(1)>:mailto:x@y.example",
    "DESCRIPTION:Traction\\nThe ask", "END:VEVENT", "END:VCALENDAR"].join("\n");
  await w.__app.importInvite(new w.File([one], "invite.ics", { type: "text/calendar" }));
  const m = w.__app.meeting;
  eq(m.title, "Seed pitch: Acme", "title from invite");
  eq(doc().getElementById("title").value, "Seed pitch: Acme", "title shown");
  ok(doc().getElementById("attendees").value.startsWith("Sam Rivera, "), "attendees shown");
  eq(doc().getElementById("editor").value, "## Agenda\n- Traction\n- The ask\n", "agenda becomes your notes");
  ok(/\d/.test(doc().getElementById("cal-when").textContent), "meeting time shown");
  ok(doc().getElementById("template").options[0].textContent.includes("Investor"), `auto template follows the invite title (${doc().getElementById("template").options[0].textContent})`);
  ok(!doc().querySelector('img[src="x"]'), "hostile attendee name shown as text");
  const ctx = w.__app.contextBlock();
  ok(ctx.includes("Date: 2026-12-22") && ctx.includes("Attendees: Sam Rivera, &lt;img"), "AI gets the invite date + attendees (escaped)");
  ok(JSON.parse(localStorage.getItem("mn.meetings.v1") || "[]").some((x) => x.id === m.id && x.calendar?.uid === "e1"), "saved right away");
  // "Words to get right" in Settings reach the AI as spellings.
  doc().getElementById("btn-settings").click();
  doc().getElementById("s-vocab").value = "Priya Shah, OKRs";
  doc().getElementById("settings-form").requestSubmit();
  ok(await until(() => w.__app.contextBlock().includes("Correct spellings: Priya Shah, OKRs")), "vocabulary in the AI context");
  ok(JSON.parse(localStorage.getItem("mn.settings.v1")).vocabulary === "Priya Shah, OKRs", "vocabulary saved");
  // Edit attendees by hand.
  const inp = doc().getElementById("attendees");
  inp.value = "Sam Rivera; Jo Park, sam rivera"; inp.dispatchEvent(new w.Event("input"));
  eq(w.__app.meeting.attendees, ["Sam Rivera", "Jo Park"], "typed attendees parsed + de-duplicated");
  // A file with several events opens the picker; choosing one starts a new meeting (current one isn't blank).
  const many = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "DTSTART:20991201T100000Z", "SUMMARY:Future thing", "END:VEVENT",
    "BEGIN:VEVENT", "DTSTART:20200101T100000Z", "SUMMARY:Old thing", "ATTENDEE;CN=Lee Kim:mailto:l@k.example", "END:VEVENT", "END:VCALENDAR"].join("\n");
  await w.__app.importInvite(new w.File([many], "cal.ics"));
  ok(doc().getElementById("ics-dialog").open, "picker opens");
  const items = [...doc().querySelectorAll("#ics-list button")];
  eq(items.map((b) => b.querySelector(".t").textContent), ["Future thing", "Old thing"], "upcoming listed first");
  items[1].click();
  ok(await until(() => !doc().getElementById("ics-dialog").open), "picker closes");
  ok(w.__app.meeting.id !== m.id && w.__app.meeting.title === "Old thing" && w.__app.meeting.attendees[0] === "Lee Kim", "new meeting from the chosen event");
  ok(JSON.parse(localStorage.getItem("mn.meetings.v1")).some((x) => x.id === m.id && x.attendees.includes("Jo Park")), "previous meeting kept with edited attendees");
  await w.__app.importInvite(new w.File(["hello"], "bad.ics"));
  ok(doc().getElementById("toast").textContent.includes("No meetings found"), "clear message for a bad file");
});

await test("e2e folders + ranked search + storage meter", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  frame.src = "../index.html?demo=enhanced";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "sample enhanced");
  const sampleId = w.__app.meeting.id;
  // Put the sample meeting in a new folder.
  w.prompt = () => "Launch";
  const sel = doc().getElementById("folder");
  sel.value = "__new"; sel.dispatchEvent(new w.Event("change"));
  eq(w.__app.meeting.folder, "Launch", "new folder from the picker");
  ok([...sel.options].some((o) => o.value === "Launch") && sel.value === "Launch", "picker shows it");
  w.__app.importMeetings({ meetings: [{ id: "s-2", title: "Lecture on pricing", createdAt: 5, updatedAt: 5, notes: "elasticity", segments: [{ idx: 0, start: 12, speaker: "Prof", text: "Pricing power depends on elasticity." }] }] });
  doc().getElementById("btn-library").click();
  ok(!doc().getElementById("library-folders").hidden, "folder chips shown");
  const chips = () => [...doc().querySelectorAll("#library-folders button")].map((b) => b.textContent);
  ok(chips().includes("Launch (1)") && chips()[0].startsWith("All (2"), `chips: ${chips().join(" | ")}`);
  [...doc().querySelectorAll("#library-folders button")].find((b) => b.textContent.startsWith("Launch")).click();
  eq([...doc().querySelectorAll("#library-list .t")].map((x) => x.textContent), ["Weekly launch sync"], "folder view lists only its meetings");
  [...doc().querySelectorAll("#library-folders button")][0].click();
  const search = doc().getElementById("library-search");
  search.value = "pricing"; search.dispatchEvent(new w.Event("input"));
  const titles = [...doc().querySelectorAll("#library-list .t")].map((x) => x.textContent);
  eq(titles[0], "Lecture on pricing", "title match ranked first");
  ok(titles.includes("Weekly launch sync"), "sample meeting also matches (pricing discussed)");
  ok(doc().querySelector("#library-list mark")?.textContent.toLowerCase() === "pricing", "match highlighted");
  const snip = [...doc().querySelectorAll("#library-list .snip")].find((b) => b.textContent.startsWith("Transcript") && b.closest("li").querySelector(".t").textContent === "Lecture on pricing");
  ok(snip && snip.textContent.includes("0:12"), "transcript snippet with its time");
  snip.click();
  ok(await until(() => w.__app.meeting.id === "s-2" && doc().getElementById("library").hidden), "snippet opens that meeting");
  doc().getElementById("btn-library").click();
  search.value = "in:launch"; search.dispatchEvent(new w.Event("input"));
  eq(doc().getElementById("library-count").textContent, "1 of 2", "in: filter count");
  // Rename the folder from its chip (click the active chip again).
  search.value = ""; search.dispatchEvent(new w.Event("input"));
  [...doc().querySelectorAll("#library-folders button")].find((b) => b.textContent.startsWith("Launch")).click();
  w.prompt = () => "Launch 2027";
  [...doc().querySelectorAll("#library-folders button")].find((b) => b.textContent.startsWith("Launch")).click();
  ok(JSON.parse(localStorage.getItem("mn.meetings.v1")).find((m) => m.id === sampleId).folder === "Launch 2027", "folder renamed on saved meetings");
  ok(chips().some((c) => c.startsWith("Launch 2027")), "chip renamed");
  ok(/Notes storage: (under 1|\d+)% used/.test(doc().getElementById("storage-text").textContent), `storage meter (${doc().getElementById("storage-text").textContent})`);
  ok(doc().getElementById("storage-bar").value > 0, "storage bar filled");
});

await test("e2e correct the transcript (edit a line, fix a word everywhere)", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  frame.src = "../index.html?demo=enhanced";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "sample enhanced");
  ok(!doc().getElementById("btn-fixword").hidden, "correction tools shown once there's a transcript");
  const seg = w.__app.meeting.segments[2];
  const before = seg.text;
  // Edit one line: Enter saves.
  doc().querySelector(`#seg-${seg.idx} .seg-edit`).click();
  const box = doc().querySelector(`#seg-${seg.idx} textarea`);
  ok(box && box.value === before, "line opens for editing");
  box.value = "  Okay, let's get going. Priya, do you want to start with the launch date?  ";
  box.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  eq(w.__app.meeting.segments[2].text, "Okay, let's get going. Priya, do you want to start with the launch date?", "edited text saved (tidied)");
  ok(doc().querySelector(`#seg-${seg.idx} .edited`), "marked as edited");
  // Esc cancels; an empty line keeps the original.
  doc().querySelector(`#seg-${seg.idx} .seg-edit`).click();
  let b2 = doc().querySelector(`#seg-${seg.idx} textarea`); b2.value = "nonsense";
  b2.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  ok(w.__app.meeting.segments[2].text.startsWith("Okay, let's get going."), "Esc cancels");
  doc().querySelector(`#seg-${seg.idx} .seg-edit`).click();
  b2 = doc().querySelector(`#seg-${seg.idx} textarea`); b2.value = "   ";
  b2.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  ok(w.__app.meeting.segments.length === 29 && w.__app.meeting.segments[2].text.startsWith("Okay"), "empty edit keeps the line (citations stay aligned)");
  // Fix a word everywhere (transcript + AI notes), then remember the spelling.
  w.confirm = () => true;
  const n = w.__app.fixWord("android", "Android OS");
  ok(n >= 2, `fixed in several transcript lines (${n})`);
  ok(w.__app.meeting.segments.every((x) => !/\bandroid\b(?! OS)/i.test(x.text)), "no old spelling left in the transcript");
  ok(w.__app.meeting.enhanced.lines.some((l) => (l.body || "").includes("Android OS")), "AI notes updated too");
  ok(JSON.parse(localStorage.getItem("mn.settings.v1")).vocabulary.includes("Android OS"), "added to Words to get right");
  eq(w.__app.fixWord("zzzz", "y"), 0, "word not found → nothing changes");
  ok(doc().getElementById("toast").textContent.includes("isn't in this transcript"), "says so");
  w.__app.flushSave?.();
});

await test("e2e accessibility: every control has a name (phone width too)", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  const oldWidth = frame.style.width;
  frame.style.width = "390px";
  frame.src = "../index.html?demo=enhanced";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  try {
    ok(await until(() => doc().body.dataset.ready === "1"), "sample enhanced");
    await new Promise((r) => setTimeout(r, 300));
    const d = doc();
    const nameOf = (el) => {
      const lab = el.id ? d.querySelector(`label[for="${el.id}"]`) : null;
      return el.getAttribute("aria-label") || el.innerText || el.textContent || lab?.innerText || el.closest("label")?.innerText || el.placeholder || el.title || "";
    };
    const unnamed = [...d.querySelectorAll("button, input, select, textarea, summary")]
      .filter((el) => el.type !== "hidden" && el.type !== "file" && el.offsetParent !== null)
      .filter((el) => !/\p{L}/u.test(nameOf(el)))
      .map((el) => `${el.tagName}#${el.id}.${el.className} "${nameOf(el).slice(0, 20)}"`);
    eq(unnamed, [], "controls without a readable name (an emoji alone doesn't count)");
    ok(d.documentElement.scrollWidth <= 391, `no sideways scrolling at 390 px (${d.documentElement.scrollWidth})`);
    w.__app.flushSave?.();
    ok(await until(() => d.getElementById("btn-actions").getAttribute("aria-label").startsWith("Action items (")), `Actions button says how many are open (${d.getElementById("btn-actions").getAttribute("aria-label")})`);
    const chip = d.querySelector("#enhanced button.chip");
    ok(chip?.getAttribute("aria-label")?.startsWith("Play from "), `timestamp chips say what they do (${chip?.outerHTML.slice(0, 120)})`);
  } finally { frame.style.width = oldWidth; }
});

await test("e2e backup reminder", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  frame.src = "../index.html";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  w.__app.importMeetings({ meetings: [1, 2, 3].map((i) => ({ id: `b${i}`, title: `M${i}`, createdAt: i, updatedAt: Date.now(), notes: "x", segments: [] })) });
  doc().getElementById("btn-library").click();
  ok(!doc().getElementById("backup-nudge").hidden && doc().getElementById("backup-nudge-text").textContent.includes("3 notes never backed up"), "library says 3 meetings aren't backed up");
  w.URL.createObjectURL = () => "blob:x";             // don't actually download in the test
  doc().getElementById("btn-backup-now").click();
  ok(doc().getElementById("backup-nudge").hidden, "nudge gone after backing up");
  ok(JSON.parse(localStorage.getItem("mn.settings.v1")).lastBackupAt > 0, "backup time remembered");
});

await test("e2e re-enhancing keeps earlier versions", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser", consentSkip: true }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  frame.src = "../index.html?demo=enhanced";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "sample enhanced");
  ok(doc().getElementById("btn-versions").hidden, "no version button with only one version");
  const app = w.__app;
  app.meeting.enhanced.lines.push({ kind: "ai", body: "MY EXTRA DETAIL", indent: "", bullet: true, citations: [], flags: [] });
  await app.enhance();
  ok(!app.meeting.enhanced.lines.some((l) => l.body === "MY EXTRA DETAIL"), "new notes replace the view");
  const btn = doc().getElementById("btn-versions");
  ok(!btn.hidden && btn.textContent.includes("Earlier version"), "Earlier version button appears");
  btn.click();
  ok(app.meeting.enhanced.lines.some((l) => l.body === "MY EXTRA DETAIL"), "earlier notes (with the added detail) are back");
  btn.click();
  ok(!app.meeting.enhanced.lines.some((l) => l.body === "MY EXTRA DETAIL"), "tap again → the newer version");
  for (let i = 0; i < 4; i++) await app.enhance();
  eq(app.meeting.enhancedPrev.length, 3, "only the last 3 earlier versions are kept");
  ok(doc().getElementById("btn-versions").textContent.includes("(3)"), "button counts them");
});

await test("e2e untrusted text is never run as HTML", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "browser" }));
  localStorage.removeItem("mn.meetings.v1"); localStorage.removeItem("mn.allchat.v1");
  frame.src = "../index.html";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  await until(() => w.__app);
  const bad = `<img src=x onerror="parent.__pwned=1"><script>parent.__pwned=1</script><a href="javascript:parent.__pwned=1">x</a>`;
  // A restored backup, a transcript, AI output and chat answers are all untrusted.
  w.__app.importMeetings({ meetings: [{ id: "xss-1", title: `Evil ${bad}`, updatedAt: 9, createdAt: 1, duration: 10,
    notes: `## Plan ${bad}\n- budget ${bad}`, aiLines: [],
    segments: [{ idx: 0, start: 0, end: 5, speaker: `Spk ${bad}`, text: `We discussed the budget ${bad}` }],
    enhanced: { lines: [{ kind: "ai", body: `**Decision** ${bad}`, indent: "", bullet: true, citations: [0] }], stats: { user_lines: 0, user_lines_preserved: 0, user_lines_restored: 0, ai_lines: 1 }, model: bad, provider: "__proto__", templateId: bad },
    chat: [{ role: "user", text: bad }, { role: "assistant", text: `Answer ${bad}`, lines: [{ text: `- *item* ${bad}`, citations: [0] }] }] }] });
  w.__app.renderLibrary();
  await w.__app.openMeeting("xss-1");
  await w.__app.enhance();          // the offline AI echoes the notes and transcript into its output
  await w.__app.ask(`Tell me ${bad}`);
  const root = doc().body;
  eq(root.querySelectorAll("img:not([src=\"icon.png\"]), script:not([src]), iframe, object, embed").length, 0, "no injected elements");
  eq([...root.querySelectorAll("a[href]")].filter((a) => /^javascript:/i.test(a.getAttribute("href"))).length, 0, "no javascript: links");
  eq(root.querySelectorAll("[onerror],[onload],[onclick]").length, 0, "no inline handlers");
  ok(doc().getElementById("enhanced").textContent.includes("<img src=x"), "payload shown as plain text instead");
  ok(doc().getElementById("transcript").textContent.includes("<script>"), "transcript shows it as text");
  ok(!window.__pwned && !w.__pwned, "nothing ran");
});

await test("e2e consent reminder before real recordings", async () => {
  const frame = document.getElementById("app");
  frame.src = "about:blank";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  localStorage.setItem("mn.settings.v1", JSON.stringify({ v: 2, provider: "mock", model: "mock", engine: "deepgram" }));
  sessionStorage.setItem("mn.keys.v1", JSON.stringify({ deepgram: "dg-test" }));
  localStorage.removeItem("mn.meetings.v1");
  frame.src = "../index.html";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const w = frame.contentWindow, doc = () => frame.contentDocument;
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  await until(() => w.__app);
  // No real microphone or network in this test: getUserMedia fails fast, so nothing is sent to Deepgram.
  w.navigator.mediaDevices.getUserMedia = async () => { throw new w.DOMException("No mic in tests", "NotFoundError"); };
  w.WebSocket = class { constructor() { throw new Error("no network in tests"); } };
  try {
    const d = doc().getElementById("consent");
    let done = false; w.__app.startRecording("deepgram").finally(() => { done = true; });
    ok(await until(() => d.open), "reminder shown before recording");
    ok(doc().getElementById("consent-line").textContent.includes("an AI service will help me write the notes"), "has a line to say, which mentions the AI provider");
    doc().getElementById("consent-cancel").click();
    ok(await until(() => done), "cancel returns");
    ok(!d.open && !w.__app.session, "cancel → no recording");
    // No AI provider: the line doesn't claim there's one.
    const s = doc().getElementById("consent-line"); w.__app.settings.provider = "device"; done = false; w.__app.startRecording("deepgram").finally(() => { done = true; });
    await until(() => d.open);
    ok(!/\bAI\b/.test(s.textContent) && s.textContent.includes("to help me take notes"), "without an AI provider, no AI is mentioned");
    doc().getElementById("consent-cancel").click(); await until(() => done);
    w.__app.settings.provider = "mock";
    // Esc also cancels, and doesn't count as consent.
    done = false; w.__app.startRecording("deepgram").finally(() => { done = true; });
    await until(() => d.open);
    d.dispatchEvent(new w.Event("cancel")); d.close();   // what Esc does
    ok(await until(() => done) && !w.__app.session, "Esc → no recording");
    // Opt out: tick "don't show again" and go ahead (headless has no mic, so the recording itself fails — fine).
    done = false; w.__app.startRecording("deepgram").finally(() => { done = true; });
    await until(() => d.open);
    doc().getElementById("consent-skip").checked = true;
    doc().getElementById("consent-ok").click();
    ok(await until(() => done, 15000), "start continues after consent");
    ok(JSON.parse(localStorage.getItem("mn.settings.v1")).consentSkip === true, "opt-out remembered");
    if (w.__app.session) await w.__app.stopRecording();
    done = false; w.__app.startRecording("deepgram").finally(() => { done = true; });
    await until(() => done, 15000);
    ok(!d.open, "not shown again after opting out");
    if (w.__app.session) await w.__app.stopRecording();
    // The dialog is for the first time only; after that it's a line above the bar.
    ok(JSON.parse(localStorage.getItem("mn.settings.v1")).consentSeen === true, "the dialog counts as seen");
    // Settings can turn it back on.
    doc().getElementById("btn-settings").click();
    ok(!doc().getElementById("s-consent").checked, "settings shows it off");
    doc().getElementById("s-consent").checked = true;
    doc().getElementById("s-save").click();
    ok(await until(() => JSON.parse(localStorage.getItem("mn.settings.v1")).consentSkip === false), "turned back on in Settings");
    // The sample meeting never asks (no real people).
    localStorage.setItem("mn.settings.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("mn.settings.v1")), engine: "browser" }));
  } finally { sessionStorage.removeItem("mn.keys.v1"); }
});

// ---------- nothing anyone wrote may be lost ----------

/** Opens the app in the test frame (and a second copy of it, as another tab would be) on a known storage. */
async function openApp(stored = null, hash = "", id = "app") {
  let frame = document.getElementById(id);
  if (!frame) { frame = document.createElement("iframe"); frame.id = id; frame.width = 1200; frame.height = 800; document.body.append(frame); }
  const go = (src) => new Promise((r) => { frame.addEventListener("load", r, { once: true }); frame.src = src; });
  await go("about:blank");
  if (stored) { for (const k of Object.keys(localStorage)) if (k.startsWith("mn.")) localStorage.removeItem(k); sessionStorage.clear(); localStorage.setItem("mn.meetings.v1", typeof stored === "string" ? stored : JSON.stringify(stored)); }
  await go(`../index.html${hash}`);
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  await until(() => frame.contentWindow.__app);
  const w = frame.contentWindow, $ = (x) => frame.contentDocument.getElementById(x);
  const type = (x, v) => { $(x).focus(); $(x).value = v; $(x).dispatchEvent(new w.Event("input", { bubbles: true })); };
  return { w, $, until, type, go, app: w.__app, rows: () => [...frame.contentDocument.querySelectorAll("#library-list button.t")].map((b) => b.textContent), wait: (ms) => new Promise((r) => setTimeout(r, ms)) };
}
const savedNotes = () => JSON.parse(localStorage.getItem("mn.meetings.v1") || "[]");
const plainNote = (id, over = {}) => ({ id, title: `Note ${id}`, createdAt: 1767200000000, updatedAt: 1767200000000, duration: 0, notes: "my words", aiLines: [], segments: [], enhanced: null, chat: [], engine: "", ...over });
const MALFORMED = [
  { attendees: "Bob, Al" }, { title: { a: 1 } }, { segments: [null, { start: 1, speaker: "A", text: "said" }] }, { enhanced: {} }, { folder: { x: 1 } }, { createdAt: "yesterday" }, { calendar: "soon" }, { segments: [{ text: 5 }, { start: "x", speaker: 7, text: "ok" }] },
  { enhanced: { lines: [null, { kind: "ai", body: "kept", citations: "x" }, { kind: "odd", body: 3 }] } }, { chat: [null, { role: "user" }] }, { aiLines: {} }, { duration: "long" }, { enhancedPrev: 7 }, { notes: null }, { attendees: [null, { a: 1 }, "Al"] }, { calendar: { start: "x" } },
];

await test("N3: an invite from another time zone shows the right moment", () => {
  const at = (v, zone) => new Date(parseIcsDate(v, zone)).toISOString().slice(0, 16);
  eq(at("20270105T150000", "America/New_York"), "2027-01-05T20:00", "New York in winter");
  eq(at("20270705T150000", "Europe/London"), "2027-07-05T14:00", "London in summer");
  eq(at("20270105T150000", "Eastern Standard Time"), "2027-01-05T20:00", "Outlook's own name for a zone");
  eq(at("20270105T150000", "/example.org/20240101_1/Asia/Kolkata"), "2027-01-05T09:30", "a path in front, and half an hour");
  eq(at("20270105T150000", "America/Argentina/Buenos_Aires"), "2027-01-05T18:00", "a name in three parts");
  eq([at("20270314T013000", "America/New_York"), at("20270314T033000", "America/New_York")], ["2027-03-14T06:30", "2027-03-14T07:30"], "either side of the clocks changing");
  eq(parseIcsDate("20270105T150000", "Head office"), new Date(2027, 0, 5, 15).getTime(), "a zone nobody knows stays as written");
  const ev = (zone) => parseIcs(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:z", `DTSTART;TZID=${zone}:20270105T150000`, `DTEND;TZID=${zone}:20270105T160000`, "SUMMARY:Call", "END:VEVENT", "END:VCALENDAR"].join("\r\n"))[0];
  eq([ev("Asia/Tokyo").start, ev("Asia/Tokyo").end, ev("Asia/Tokyo").zone], [Date.UTC(2027, 0, 5, 6), Date.UTC(2027, 0, 5, 7), undefined], "start and end");
  eq(ev("Head office").zone, "Head office", "and the unknown name is kept, to show beside the time");
});

await test("N6: corrections, open questions and figures are kept, or the notes say what's missing", async () => {
  const said = ["The pilot launch is on March fourteenth, not March seventh like we said before.", "We decided to go with the community hall for the venue.", "Maria will send the invitation email by Friday.", "One open question is whether we need insurance.", "Attendance last year was three hundred and twelve people, up from two hundred and eighty."].map((text, i) => ({ idx: i, start: i * 8, end: i * 8 + 6, speaker: null, text }));
  for (const template of [undefined, { sections: [{ title: "Notes" }] }]) {
    const { lines } = reconcile(instantEnhance({ segments: said, template }), "", { haveCitations: true }), body = lines.map((l) => l.body).join("\n");
    ok(/March fourteenth|March 14/.test(body) && /insurance/.test(body) && /312/.test(body), "the date, the question and the figure are in the notes"); ok(/Open questions/.test(body), "under a heading of its own");
    eq(leftOut(said, lines), [], "so nothing is missing");
  }
  eq(leftOut(said, [{ kind: "ai", body: "Go with the community hall", citations: [1] }]), [0, 2, 3, 4], "what isn't in the notes is found");
  const a = await openApp([plainNote("left", { notes: "", segments: said, enhanced: { lines: [{ kind: "ai", indent: "", bullet: true, body: "Go with the community hall", citations: [1], flags: [] }], stats: { user_lines: 0, user_lines_preserved: 0, user_lines_restored: 0, ai_lines: 1 }, provider: "device", templateId: "general", createdAt: 1 } })]);
  await a.app.openMeeting("left"); const box = a.w.document.querySelector("#enhanced .left-out");
  ok(box && box.textContent.startsWith("4 more lines with a number, a date or something left open aren't in these notes."), "and the page says so");
  ok(box.textContent.includes("insurance") && box.querySelectorAll(".chip").length === 4, "with each line and its time one tap away");
});

await test("N7, N9: Watch an example plays one, with plain numbers and one name per person", async () => {
  eq(figures("Finance approved fifteen thousand, not ten like we first asked"), "Finance approved 15,000, not ten like we first asked", "ten stays as it was said");
  eq(figures("It went from twenty to thirty people"), "It went from 20 to 30 people", "small numbers on their own are figures");
  const a = await openApp([]);
  a.$("btn-sample").click();
  ok(await a.until(() => !a.$("example-bar").hidden), "one click and it plays"); eq(a.$("title").value, "Weekly launch sync", "the team meeting");
  a.$("btn-skip").click(); ok(await a.until(() => a.app.meeting.enhanced && a.w.document.querySelector(".more-examples")), "the notes open");
  const page = a.$("enhanced").textContent;
  ok(!/not 10\b/.test(page) && !/21st/.test(page), "no figure that reads wrong, no date that doesn't exist"); ok(/pricing/i.test(page) && /still open/i.test(page), "pricing is shown as open");
  const names = new Set(a.app.meeting.segments.map((s) => s.speaker)); ok(names.has("Priya") && !names.has("Speaker 1"), `the transcript uses the names the notes use (${[...names].join(", ")})`);
  ok(a.$("transcript").textContent.includes("Priya:"), "on the page too");
  const others = [...a.w.document.querySelectorAll(".more-examples button")]; eq(others.map((b) => b.dataset.sample), ["lecture", "customer", "one_on_one", "doctor"], "the other examples are offered at the end");
  others[3].click(); ok(await a.until(() => a.$("title").value === "Dr. Okafor visit" && a.app.session), "and play when picked"); await a.app.stopRecording();
});

// Two made-up voices taking turns every five seconds; `both` talks over the change, `clear` says how alike each stretch sounds to its owner.
const voicePrint = (who, wobble = 0) => Array.from({ length: 256 }, (_, i) => (i % 2 === who ? 1 : 0) + (i % 7 === 0 ? wobble : 0));
const heardTwo = (n) => Array.from({ length: n }, (_, k) => ({ t: k * 10, s: "1".repeat(290) + "4".repeat(20) + "2".repeat(279), e: { 1: { d: 4.9, v: voicePrint(0, k / 50) }, 2: { d: 4.7, v: voicePrint(1, k / 60) } } }));

await test("telling voices apart: one name per line, and none when it isn't clear", () => {
  const map = whoWhen(heardTwo(4), 40); eq(map.count, 2, "two people, across every stretch");
  eq(labelLines([{ start: 0.5, end: 4 }, { start: 5.5, end: 9.5 }, { start: 10.2, end: 14 }, { start: 2.5, end: 7.5 }, { start: 200, end: 204 }], map), [0, 1, 0, null, null], "the same person keeps the same number; a line they share and a line with no sound get no name");
  // Numbered differently by the model in the next stretch: the voice decides, not the number.
  const swapped = heardTwo(2); swapped[1] = { ...swapped[1], e: { 1: swapped[1].e[2], 2: swapped[1].e[1] } };
  eq(labelLines([{ start: 1, end: 4 }, { start: 11, end: 14 }, { start: 16, end: 19 }], whoWhen(swapped, 20)), [0, 1, 0], "matched by voice");
  const alone = Array.from({ length: 4 }, (_, k) => ({ t: k * 10, s: "1".repeat(589), e: { 1: { d: 8, v: voicePrint(0, k / 50) } } })); eq(whoWhen(alone, 40).count, 1, "one person stays one person");
  eq(labelLines([{ start: 0, end: 3 }], whoWhen([{ t: 0, s: "0".repeat(589), e: {} }], 10)), [null], "silence");
});

await test("a worker that has gone offline can't send anything", async () => {
  const w = new Worker(new URL("offline-worker.js", import.meta.url), { type: "module" });
  const r = await new Promise((resolve, reject) => { w.onmessage = (e) => resolve(e.data); w.onerror = () => reject(new Error("worker failed")); }); w.terminate();
  ok(r.before, "it can fetch before"); eq(r.open, [], "and afterwards nothing that reaches the network works"); ok(!r.restored, "nor can it be switched back on");
  for (const f of ["rank-worker.js", "voice-worker.js"]) {
    const src = await (await fetch(`../js/${f}`)).text(); ok(/^\s*goOffline\(\);\n\s*self\.postMessage\(\{ op: "ready" \}\);/m.test(src), `${f}: offline before it says it's ready, so before it's given anything private`);
  }
});

await test("telling voices apart in the app: asked for, undoable, and easy to put right", async () => {
  if (location.search === "?fast") { skipped.push("telling voices apart, in the app (no audio decoding with the virtual clock)"); return; }
  const segments = Array.from({ length: 12 }, (_, i) => ({ idx: i, start: i * 5 + 0.5, end: i * 5 + 4.4, speaker: null, text: `Line number ${i} is about the plan` })); segments.push({ idx: 12, start: 62.5, end: 67.5, speaker: null, text: "Both of us said this" });
  const a = await openApp([plainNote("room", { segments, duration: 70, engine: "browser" })]);
  await saveAudio("room", [{ offset: 0, blob: new Blob([await encodeWav(tone([70, 0.3]), 16000).arrayBuffer()], { type: "audio/wav" }) }]);
  const log = []; let k = 0; a.app.voices.makeWorker = fakeSpeechWorker((m) => (m.op === "load" ? { op: "ready" } : { op: "heard", ...heardTwo(7)[k++ % 7] }), log);
  await a.app.openMeeting("room"); a.$("btn-panel").click();
  ok(await a.until(() => !a.$("voices-bar").hidden), "offered for a recording without names"); eq(log.length, 0, "nothing starts by itself"); ok(a.$("voices-text").textContent.includes(VOICE_MODELS.download), "the size is shown first");
  a.$("btn-voices").click(); ok(await a.until(() => a.app.meeting.voices, 20000), "done");
  eq(log.filter((m) => m.op === "listen").length, 7, "ten seconds at a time"); ok(log.every((m) => !JSON.stringify(Object.keys(m)).match(/text|notes|key/)), "it's given sound and nothing else");
  eq(a.app.meeting.segments.map((s) => s.speaker).slice(0, 4), ["Speaker 1", "Speaker 2", "Speaker 1", "Speaker 2"], "named in the order they speak"); eq(a.app.meeting.segments[12].speaker, null, "the shared line has no name"); ok(a.$("voices-bar").hidden, "and it isn't offered again");
  const pick = () => a.w.document.querySelector("#seg-12 select"); eq(pick().selectedOptions[0].textContent, "Who?", "it asks instead");
  pick().value = "Speaker 2"; pick().dispatchEvent(new a.w.Event("change")); eq(a.app.meeting.segments[12].speaker, "Speaker 2", "one tap names that line"); eq(a.app.meeting.segments[1].speaker, "Speaker 2", "and only that one");
  a.w.prompt = () => "Ana"; const first = a.w.document.querySelector("#seg-0 select"); first.value = "\u0000"; first.dispatchEvent(new a.w.Event("change")); eq([0, 2, 4].map((i) => a.app.meeting.segments[i].speaker), ["Ana", "Ana", "Ana"], "renamed everywhere");
  ok(await a.until(() => savedNotes()[0]?.segments[0].speaker === "Ana" && savedNotes()[0].voices), "saved");
  const b = await openApp([plainNote("room2", { segments: segments.map((s) => ({ ...s, speaker: "Me" })), duration: 70 })]); await b.app.openMeeting("room2"); ok(b.$("voices-bar").hidden, "not offered when the lines already have names");
});

await test("before a meeting: who you've met, when, and what's still open", async () => {
  const old = plainNote("old", { title: "Budget chat", attendees: ["Ann Lee"], createdAt: Date.now() - 6 * 864e5, enhanced: { lines: [{ kind: "heading", body: "## Action items", citations: [], flags: [] }, { kind: "ai", indent: "", bullet: true, body: "Ann Lee: send the numbers (by Friday)", citations: [], flags: [] }, { kind: "heading", body: "## Open questions", citations: [], flags: [] }, { kind: "ai", indent: "", bullet: true, body: "Who signs it off?", citations: [], flags: [] }], stats: { user_lines: 0, user_lines_preserved: 0, user_lines_restored: 0, ai_lines: 2 }, provider: "device", templateId: "general", createdAt: 1 } });
  const a = await openApp([old]); a.$("btn-new").click(); ok(a.$("met-before").hidden, "nothing on an empty note");
  a.type("attendees", "Ann Lee, Bo"); a.$("attendees").dispatchEvent(new a.w.Event("change"));
  ok(!a.$("met-before").hidden && /^Ann Lee · last met .+ in “Budget chat” · 2 things still open$/.test(a.$("met-before").textContent), `says so for the one you know (${a.$("met-before").textContent})`);
  a.$("met-before").querySelector("button").click(); ok(!a.$("people").hidden && /send the numbers/.test(a.$("people-body").textContent), "one tap opens the brief"); a.$("btn-people-close").click();
  a.app.meeting.segments.push({ idx: 0, start: 0, end: 2, speaker: null, text: "Hello" }); a.app.showNote(); ok(a.$("met-before").hidden, "gone once the meeting is under way");
});

await test("playing a recording: speed is remembered, and the line being said is marked", async () => {
  const a = await openApp([plainNote("p", { segments: [0, 5, 10].map((start, idx) => ({ idx, start, end: start + 4, speaker: null, text: `Line ${idx}` })), duration: 15 })]);
  await a.app.openMeeting("p"); const sp = () => a.$("btn-speed").textContent; eq(sp(), "1×", "starts at normal speed");
  const seen = [1, 2, 3, 4].map(() => { a.$("btn-speed").click(); return [sp(), a.$("audio").playbackRate]; }); eq(seen, [["1.25×", 1.25], ["1.5×", 1.5], ["2×", 2], ["1×", 1]], "each tap is faster, then back");
  a.$("btn-speed").click(); const b = await openApp(); eq([b.$("btn-speed").textContent, b.$("audio").playbackRate], ["1.25×", 1.25], "remembered");
  await b.app.openMeeting("p"); b.app.followAlong(5.5); eq(b.w.document.querySelector(".seg.hl")?.id, "seg-1", "the line at that moment"); b.app.followAlong(11); eq([...b.w.document.querySelectorAll(".seg.hl")].map((x) => x.id), ["seg-2"], "and only that one");
});

const tl = (kind, body, over = {}) => ({ kind, body, indent: "", bullet: kind !== "heading", citations: [], flags: [], ...over });
const typedNote = (over = {}) => plainNote("typed", { title: "Spring event", notes: "posters?\nPRIVATE: quitting in June", duration: 20, engine: "browser",
  segments: [{ idx: 0, start: 0, end: 5, speaker: null, text: "The posters go up on Monday." }, { idx: 1, start: 5, end: 10, speaker: null, text: "We agreed to cancel the radio advert." }],
  enhanced: { lines: [tl("heading", "## Topics"), tl("noted", "posters?", { citations: [0] }), tl("ai", "The posters go up on Monday", { indent: "  ", citations: [0] }), tl("noted", "PRIVATE: quitting in June"), tl("ai", "We agreed to cancel the radio advert", { indent: "  ", citations: [1] }), tl("heading", "## Decisions"), tl("ai", "Cancel the radio advert", { citations: [1] })], stats: { user_lines: 2, user_lines_preserved: 2, user_lines_restored: 0, ai_lines: 3 }, provider: "device", templateId: "general", createdAt: 1 }, ...over });

await test("a line deleted from My notes leaves the full notes and their earlier versions", async () => {
  const m = typedNote(); m.enhancedPrev = [structuredClone(m.enhanced)]; markSources(m.enhanced.lines, m.notes); markSources(m.enhancedPrev[0].lines, m.notes);
  const r = carryOver(m, "posters?"); eq(r.removed, ["PRIVATE: quitting in June"], "it says what went"); ok(!/PRIVATE|quitting/.test(JSON.stringify(m.enhanced) + JSON.stringify(m.enhancedPrev)), "gone everywhere");
  eq(m.enhanced.lines.map((l) => l.indent + l.body), ["## Topics", "posters?", "  The posters go up on Monday", "We agreed to cancel the radio advert", "## Decisions", "Cancel the radio advert"], "what was under it moves up");
  const c = typedNote(); markSources(c.enhanced.lines, c.notes); eq(carryOver(c, "posters?\nquitting").changed, 1, "a line changed there"); ok(c.enhanced.lines.some((l) => l.body === "quitting") && !/PRIVATE|June/.test(JSON.stringify(c.enhanced)), "is changed here too");
  const e = typedNote(); markSources(e.enhanced.lines, e.notes); const own = e.enhanced.lines[3]; own.edited = true; own.body = "PRIVATE: quitting in July"; const q = carryOver(e, "posters?");
  eq([q.removed.length, q.ask.length], [0, 1], "a line also edited in the full notes: it asks"); answerAsk(e, q.ask, false); eq(carryOver(e, "posters?").ask.length, 0, "keep it: not asked again");
  const e2 = typedNote(); markSources(e2.enhanced.lines, e2.notes); e2.enhanced.lines[3].edited = true; answerAsk(e2, carryOver(e2, "posters?").ask, true); ok(!/PRIVATE/.test(JSON.stringify(e2.enhanced)), "take it out: gone");
  const old = typedNote({ notes: "posters?" }), o = carryOver(old, "posters?"); eq([o.removed.length, o.ask.map((a) => a.text)], [0, ["PRIVATE: quitting in June"]], "deleted before this version of the app: it asks, and drops nothing by itself");
  const page = typedNote(); page.enhanced.lines.push(tl("noted", "typed on the page", { edited: true })); markSources(page.enhanced.lines, page.notes); eq(carryOver(page, page.notes), { removed: [], changed: 0, ask: [] }, "a line typed in the full notes stays");
  const t = typedNote({ title: "Quitting in June and posters", titleMade: true }); markSources(t.enhanced.lines, t.notes); carryOver(t, "posters?"); ok(!/quit|June/i.test(t.title), `a title the app made from it goes too (${t.title})`);
  eq(dropLines([tl("heading", "## Secret plan"), tl("ai", "said")], (l) => l.kind === "heading").map((l) => l.body), ["## Also discussed", "said"], "a typed heading doesn't leave its lines under the wrong one");
});

await test("a deleted line leaves everything made from it, and no copy of My notes is kept", async () => {
  const gone = /PRIVATE|quit|June/i, note = (over = {}) => { const m = typedNote({ title: "Quitting in June", titleMade: true, chat: [{ role: "user", text: "what do I need to do" }, { role: "assistant", text: "From your notes:\nPRIVATE: quitting in June", lines: [{ text: "From your notes:", citations: [] }, { text: "PRIVATE: quitting in June", citations: [] }] }, { role: "user", text: "when do the posters go up" }, { role: "assistant", text: "On Monday", lines: [{ text: "On Monday", citations: [0] }] }], ...over }); m.enhanced.lines.push(tl("ai", "Quitting has to be announced", { flags: ["uncited"] }), tl("heading", "## Quitting"), tl("ai", "Posters first", { citations: [0] })); m.enhanced.from = fromMark(2, m.notes); m.enhancedPrev = [structuredClone(m.enhanced)]; return m; };
  const m = note(), was = m.notes.split("\n"); ok(!gone.test(m.enhanced.from), "only a mark of My notes is kept with the full notes"); m.notes = "posters?"; const open = JSON.stringify(m), stored = toStore(m, was, m.notes);
  ok(!gone.test(JSON.stringify(stored)), `what is stored holds none of it (${JSON.stringify(stored).match(/.{40}(?:PRIVATE|quit|June).{20}/i)?.[0] || ""})`); eq(JSON.stringify(m), open, "the open note is as it was, so undo works"); eq(stored.chat.length, 2, "other answers stay"); ok(stored.enhanced.lines.some((l) => l.body === "Posters first") && stored.enhanced.lines.some((l) => /radio advert/.test(l.body)), "and so do the other lines");
  forgetTyped(m, was, m.notes); ok(!gone.test(JSON.stringify(m)), "the same once they're done");
  const part = note(); part.notes = "posters?\nPRIVATE: call Ann"; const p2 = toStore(part, was, part.notes); ok(!/quit|June/i.test(JSON.stringify([p2.enhanced, p2.enhancedPrev, p2.title, p2.chat])), "a line only partly deleted: the words that went are gone");
  const fixed = note(); markSources(fixed.enhanced.lines, fixed.notes); Object.assign(fixed.enhanced.lines[3], { edited: true, body: "Talk to Ann" }); fixed.notes = "posters?"; ok(!/PRIVATE/.test(JSON.stringify(toStore(fixed, was, fixed.notes))), "a line they changed in the full notes is asked about, without the old words");
  eq(goneLines(["PRIV", "PRIVATE: qu", "old line"], "PRIVATE: quitting"), ["old line"], "a line still being typed isn't a deleted one");
  const old = note({ title: "Spring event", chat: [] }); old.notes = "posters?"; for (const v of [old.enhanced, ...old.enhancedPrev]) v.from = `2|posters?\nPRIVATE: quitting in June`; const read = repairMeeting(old); ok(!gone.test(JSON.stringify([read.meeting.enhanced.from, read.meeting.enhancedPrev[0].from])) && !read.mended, "a note from an earlier version: the copy of My notes goes when it's read");
  ok(read.meeting.enhanced.lines.some((l) => gone.test(l.body)), "a line in its full notes that isn't in My notes now stays until they're asked"); eq(carryOver(read.meeting, "posters?").ask.map((x) => x.text), ["PRIVATE: quitting in June", "PRIVATE: quitting in June"], "and they are, for this version and the one before");
  const known = note({ title: "Spring event", chat: [] }); markSources(known.enhanced.lines, known.notes); markSources(known.enhancedPrev[0].lines, known.notes); known.notes = "posters?"; known.enhanced.from = "2|posters?\nPRIVATE: quitting in June"; ok(!/PRIVATE/.test(JSON.stringify(repairMeeting(known).meeting)), "one known to come from My notes follows it");
  const same = note(); same.enhanced.from = `2|${same.notes}`; eq(repairMeeting(same).meeting.enhanced.from, fromMark(2, same.notes), "one with nothing deleted stays up to date"); ok(/PRIVATE/.test(JSON.stringify(repairMeeting(same).meeting.enhanced.lines)), "and keeps its lines");
});

await test("deleting a typed line, in the app: gone from all of storage and from a backup, without opening the full notes", async () => {
  const gone = /PRIVATE|quitting/, all = () => JSON.stringify({ ...localStorage, ...sessionStorage }), where = () => all().match(/.{50}(?:PRIVATE|quitting).{20}/)?.[0] || "";
  const note = typedNote({ chat: [{ role: "user", text: "june?" }, { role: "assistant", text: "From your notes:\nPRIVATE: quitting in June", lines: [{ text: "From your notes:", citations: [] }, { text: "PRIVATE: quitting in June", citations: [] }] }] }); note.enhanced.from = `2|${note.notes}`; note.enhancedPrev = [structuredClone(note.enhanced)];
  const first = await openApp([note]); ok(gone.test(all()), "there to begin with"); first.w.document.body.dataset.x = "1";
  localStorage.setItem("mn.allchat.v1", JSON.stringify([{ role: "user", text: "plans?" }, { role: "assistant", text: "PRIVATE: quitting in June", lines: [{ text: "PRIVATE: quitting in June", citations: [] }] }, { role: "user", text: "posters?" }, { role: "assistant", text: "On Monday", lines: [{ text: "On Monday", citations: [] }] }])); localStorage.setItem("mn.meetings.damaged", `${JSON.stringify([note, { id: "other", notes: "keep me" }])}\n{"cut": "PRIVATE: quitting in June", "x": "keep this"\n`);
  const a = await openApp(); await a.app.openMeeting("typed"); a.$("tab-mine").click(); let file = null; a.w.URL.createObjectURL = (b) => { file = b; return "about:blank#x"; }; a.w.HTMLAnchorElement.prototype.click = () => {};
  a.type("editor", "posters?"); await a.wait(700); ok(!gone.test(all()), `once it's saved, before anything else is pressed (${where()})`); ok(/keep me/.test(all()) && /keep this/.test(all()) && /On Monday/.test(localStorage.getItem("mn.allchat.v1")), "nothing else went");
  a.type("editor", "posters?\nPRIVATE: quitting in June"); await a.wait(700); ok(a.app.meeting.enhanced.lines.some((l) => gone.test(l.body)) && savedNotes()[0].enhanced.lines.some((l) => gone.test(l.body)), "put back while still typing: nothing was lost");
  a.type("editor", "posters?"); a.$("btn-back").click(); ok(!gone.test(all()), `leaving straight away (${where()})`); a.$("btn-export").click(); ok(file && !gone.test(await file.text()), "a backup doesn't have it");
  const b = await openApp(); await b.app.openMeeting("typed"); b.$("tab-enhanced").click(); ok(!gone.test(all()) && !gone.test(b.w.document.body.textContent) && b.$("enhanced").textContent.includes("posters go up"), "nor after a reload, on any tab");
  b.$("tab-mine").click(); b.type("editor", "posters?\nSECRETLY moving to Oslo"); await b.wait(600); await b.app.enhance(); ok(/Oslo/.test(JSON.stringify(savedNotes()[0].enhanced)), "a new line, written into the full notes"); b.$("tab-mine").click(); b.type("editor", "posters?"); await b.wait(600); ok(!/SECRETLY|Oslo/.test(all()), `gone again, with everything kept with the full notes (${all().match(/.{50}(?:SECRETLY|Oslo).{20}/)?.[0] || ""})`);
  localStorage.removeItem("mn.allchat.v1"); localStorage.removeItem("mn.meetings.damaged");
});

await test("what goes out: no typed line, nothing repeated from one, unless they say so", async () => {
  const m = typedNote({ title: "Quitting in June", titleMade: true }); m.enhanced.lines.push(tl("ai", "Someone may be quitting", { flags: ["uncited"] }), tl("heading", "## Quitting"), tl("ai", "The posters go up on Monday", { citations: [0] }));
  const { meeting: out, count } = outgoing(m, m.notes), text = JSON.stringify(out); eq(count, 2, "counts the typed lines");
  ok(!/PRIVATE|quit|June|posters\?/i.test(JSON.stringify([out.title, out.notes, out.enhanced])), `none of it is there (${out.title})`); ok(/posters go up on Monday/.test(text) && /radio advert/.test(text), "what was said is");
  const page = await notePage(shareable(out)), all = [page, slackText(out), plainText(out), shortText(out), mailtoLink(out).href, markdownExport(out), JSON.stringify(shareable(out))]; ok(all.every((x) => !/PRIVATE|quit/i.test(x)), "in no format"); ok(!/Dark text/.test(page), "and the page doesn't talk about typed text");
  const yes = outgoing(m, m.notes, { typed: true }).meeting; ok(/PRIVATE/.test(JSON.stringify(yes.enhanced)) && yes.title === m.title && /PRIVATE/.test(markdownExport(yes)), "all of it when they say so");
  const ten = typedNote({ notes: "budget 10K", segments: [{ idx: 0, start: 0, end: 5, speaker: null, text: "The budget is ten thousand." }] }); ten.enhanced.lines = [tl("noted", "budget 10K"), tl("ai", "The budget is 10K", { citations: [0] })]; eq(outgoing(ten, ten.notes).meeting.enhanced.lines.length, 1, "a number said aloud doesn't count as typed only");
  const from = typedNote(); from.enhanced.provider = "shared"; eq(outgoing(from, "").count, 0, "a note someone sent you isn't yours to strip");
});

const ownTasks = () => { const m = typedNote({ attendees: ["Dana"], notes: "posters?\nDana: PRIVATE: ask about a raise by Friday\nPRIVATE: move to Oslo" }); m.enhanced.lines = [tl("heading", "## Decisions"), tl("ai", "Cancel the radio advert", { citations: [1] }), tl("noted", "PRIVATE: move to Oslo"), tl("heading", "## Action items"), tl("ai", "Dana: put the posters up (by Monday)", { citations: [0] }), tl("noted", "Dana: PRIVATE: ask about a raise by Friday")]; return m; };
await test("an answer as it goes out: without typed lines, or words only they wrote", () => {
  const m = ownTasks(), from = [{ meeting: m, notes: m.notes }], ans = (...lines) => answerOut({ text: lines.map((l) => l.text).join("\n"), lines }, from), l = (text, ...citations) => ({ text, citations });
  const both = ans(l("The posters go up on Monday", 0), l("From your own notes:"), l("- posters?"), l("- PRIVATE: move to Oslo")); eq([both.text, both.count], ["The posters go up on Monday", 2], "what was said stays, what they typed goes, with its heading");
  eq(ans(l("You plan to move to Oslo"), l("We agreed to cancel the radio advert", 1)).text, "We agreed to cancel the radio advert", "an AI's rewording of it too"); eq(ans(l("posters?")).count, 1, "even when the word was also said"); eq(ans(l("The posters go up on Monday", 0)).count, 0, "nothing to leave out: nothing changes");
  const none = "I couldn't find that in what was said. “parking” doesn't come up in the transcript."; eq(ans(l(none)).text, none, "the app's own words stay"); eq(ans(l("I couldn't find that in what was said. “Oslo” doesn't come up in the transcript.")).count, 1, "unless they quote it");
  eq(answerOut({ text: "Monday\nPRIVATE: move to Oslo" }, from).text, "Monday", "an older answer, kept as plain text");
});

await test("one rule everywhere: typed lines stay out of Action items, a brief and a single answer unless ticked", async () => {
  const bad = /PRIVATE|raise|Oslo/, todo = plainNote("todo", { title: "Errands", notes: "- [ ] PRIVATE buy a ring" }), a = await openApp([ownTasks(), todo]); let clip = "", file = null;
  Object.defineProperty(a.w.navigator, "clipboard", { value: { writeText: async (t) => { clip = t; } }, configurable: true }); a.w.URL.createObjectURL = (b) => { file = b; return "about:blank#x"; }; a.w.HTMLAnchorElement.prototype.click = () => {};
  const toast = () => a.$("toast").textContent, press = async (el) => { clip = ""; el.click(); a.$("toast").textContent = ""; await a.until(() => clip && toast()); return clip; }, include = () => a.$("toast").querySelector("button");
  // Action items: copy, file, calendar
  a.$("btn-actions").click(); ok(/raise/.test(a.$("actions-list").textContent), "on your own screen everything is there"); eq([a.$("actions-typed-row").hidden, a.$("actions-typed").checked, a.$("actions-typed-label").textContent], [false, false, "Include the 2 lines I typed"], "the same tick as in the Share menu, off");
  let got = await press(a.$("btn-actions-copy")); ok(/put the posters up/.test(got) && !bad.test(got) && !/Errands/.test(got), `action items: not in the copy (${got})`); ok(/It leaves out the 2 lines you typed/.test(toast()) && include().textContent === "Include them", "it says so, in the same words");
  a.$("btn-actions-download").click(); ok(file && !bad.test(await file.text()), "nor in the file"); a.$("btn-actions-ics").click(); ok(/posters/.test(a.app.lastIcs) && !bad.test(a.app.lastIcs), "nor in the calendar file");
  await press(a.$("btn-actions-copy")); got = await press(include()); ok(/raise/.test(got) && /buy a ring/.test(got) && a.$("actions-typed").checked, "one tap puts them in"); a.$("btn-actions-close").click(); a.$("btn-actions").click(); ok(!a.$("actions-typed").checked, "off again next time");
  a.$("actions-search").value = "buy a ring"; a.$("actions-search").dispatchEvent(new a.w.Event("input")); clip = ""; a.$("btn-actions-copy").click(); ok(/nothing here but the line you typed/.test(toast()) && !clip, "only typed ones shown: nothing is copied, and it says why"); a.$("actions-search").value = ""; a.$("btn-actions-close").click();
  // A person's brief
  a.$("btn-people").click(); [...a.$("people-body").querySelectorAll("li")].find((li) => /Dana/.test(li.textContent)).click(); const copy = () => [...a.$("people-body").querySelectorAll("button")].find((b) => b.textContent === "Copy brief");
  ok(/raise/.test(a.$("people-body").textContent) && a.$("brief-typed") && !a.$("brief-typed").checked, "the brief on screen has them, and the tick is off"); got = await press(copy()); ok(/posters up/.test(got) && /radio advert/.test(got) && !bad.test(got), `brief: not in the copy (${got})`); ok(/leaves out the 2 lines you typed/.test(toast()), "and it says so");
  a.$("brief-typed").click(); got = await press(copy()); ok(/raise/.test(got) && /Oslo/.test(got), "ticked: there"); a.$("btn-people-close").click();
  // One answer in Ask, in a note and about all notes
  await a.app.openMeeting("typed"); a.app.meeting.chat = [{ role: "user", text: "Oslo?" }, { role: "assistant", text: "Monday\nFrom your own notes:\n- PRIVATE: move to Oslo", lines: [{ text: "Monday", citations: [0] }, { text: "From your own notes:", citations: [] }, { text: "- PRIVATE: move to Oslo", citations: [] }] }]; a.$("btn-panel").click(); a.w.document.querySelector("[data-side=ask]").click(); await a.app.ask("When do the posters go up?");
  const answers = () => [...a.$("chat").querySelectorAll(".msg.assistant .copy")]; got = await press(answers()[0]); eq(got, "Monday", "answer: not in the copy"); ok(/leaves out the line you typed/.test(toast()), "and it says so"); got = await press(include()); ok(/Oslo/.test(got) && a.$("share-typed-menu").checked, "one tap puts it in, as in the Share menu"); got = await press(answers().at(-1)); ok(/Monday/.test(got), "an answer with nothing typed is copied whole");
});

await test("R1 in the app: type a private line, delete it, share every way", async () => {
  const a = await openApp([typedNote()]); await a.app.openMeeting("typed"); let clip = "";
  Object.defineProperty(a.w.navigator, "clipboard", { value: { writeText: async (t) => { clip = t; } }, configurable: true }); a.w.print = () => a.w.dispatchEvent(new a.w.Event("beforeprint"));
  let file = null; a.w.URL.createObjectURL = (b) => { file = b; return "about:blank#x"; }; a.w.HTMLAnchorElement.prototype.click = () => {};
  const ways = async (bad, what) => {
    for (const id of ["btn-copy", "btn-share-slack", "btn-share-short"]) { clip = ""; a.$(id).click(); ok(await a.until(() => clip), `${id} copies`); ok(!bad.test(clip), `${what}: not in ${id}`); }
    eq(a.$("share-menu").open, false, "menu closed"); const mail = mailtoLink(outgoing(a.app.meeting, a.app.meeting.notes).meeting).href; ok(!bad.test(decodeURIComponent(mail)), `${what}: not in the email`);
    file = null; a.$("btn-download").click(); ok(!bad.test(await file.text()), `${what}: not in the Markdown file`);
    a.$("btn-share-print").click(); ok(a.w.document.body.classList.contains("print-full") && a.$("print-notes").textContent.includes("posters go up") && !bad.test(a.$("print-notes").textContent), `${what}: not in print`);
    a.$("btn-share-send").click(); ok(await a.until(() => a.$("share-dialog").open && !a.$("share-link").disabled), "send box"); ok(!bad.test(a.$("share-preview").textContent), `${what}: not in the preview`); clip = ""; a.$("share-link").click(); await a.until(() => clip);
    ok(!bad.test(JSON.stringify(await unpackLink(new URL(clip).hash.slice(1)))), `${what}: not in the link`);
    a.$("btn-share-send").click(); await a.until(() => a.$("share-dialog").open); file = null; a.$("share-file").click(); await a.until(() => file); ok(!bad.test(await file.text()), `${what}: not in the file`);
  };
  await ways(/PRIVATE|quitting|posters\?/, "typed");
  clip = ""; a.$("btn-copy").click(); await a.until(() => /leaves out/.test(a.$("toast").textContent)); ok(/leaves out the 2 lines you typed/.test(a.$("toast").textContent), "says what it left out"); clip = ""; a.$("toast").querySelector("button").click(); await a.until(() => clip); ok(/PRIVATE/.test(clip), "one tap puts them in");
  a.$("tab-mine").click(); a.type("editor", "posters?"); a.$("tab-enhanced").click();
  ok(!/PRIVATE/.test(a.$("enhanced").textContent) && a.$("enhanced").textContent.includes("posters?"), "deleted in My notes: gone from the full notes, the other line stays"); ok(!/PRIVATE/.test(localStorage.getItem("mn.meetings.v1")), "and from storage");
  clip = ""; a.$("btn-copy").click(); await a.until(() => clip); ok(!/PRIVATE/.test(clip) && /posters\?/.test(clip), "even with typed lines included");
});

await test("R3: never 'couldn't find that' about a word that was said", async () => {
  const segs = ["Okay, let's start with the spring fair.", "The fair is on March the fourteenth.", "Not March 7th like we said before.", "Ann, can you email the venue about parking?", "Sure, I'll do that tomorrow.", "I need to find out whether we need insurance.", "The caterer wants an answer, and the venue opens late."].map((text, idx) => ({ idx, start: idx * 7, end: idx * 7 + 6, speaker: null, text }));
  const one = (question) => textOf(instantAsk({ segments: segs, question })), all = (question) => textOf(instantAskAll({ meetings: [{ id: "a", title: "Fair", createdAt: 1, segments: segs }, { id: "b", title: "Other", createdAt: 1, segments: [{ idx: 0, start: 0, end: 3, speaker: null, text: "We talked about the garden." }] }], question }));
  for (const ask of [one, all]) {
    for (const [question, quote] of [["Do we need insurance?", /need insurance/], ["insurance?", /need insurance/], ["parking", /about parking/], ["Is the fair on March 7?", /March/]]) { const a = ask(question); ok(quote.test(a) && !/couldn't find/.test(a), `${question}: ${a.slice(0, 120)}`); }
    const half = ask("What is the caterer's phone number?"); ok(!/couldn't find/.test(half) && /“phone” doesn't come up/.test(half) && /caterer.*0:42/.test(half), `half of it was said: it says which half, and where (${half})`);
    ok(/couldn't find/.test(ask("What colour is the logo?")), "nothing of it was said: says so");
  }
});

await test("R2, R6: dates, a cancelled advert, a changed time and an open question from a short recording", async () => {
  const talk = ["Good morning. The website goes live on the 9th of February. Can you write the announcement?", "Yes, I will write the announcement by Friday. I need the final logo from you first. I will send the logo tomorrow morning.", "Did you speak to the printers? I did, they want £300, which is more than we planned. That is fine, we agreed to pay it.",
    "Now, the photos. Which ones are we using on the front page?", "The newsletter has 4,200 readers now, so please send it at 9 in the morning.", "Nine is too early for me. Can we say 10.30 instead? 10.30 works.", "Let us cancel the radio advert, it costs too much.", "Agreed, the radio advert is cancelled. Who will answer the phones on launch day?", "I am not sure yet. Let us decide that next week."].map((text, idx) => ({ idx, start: idx * 7, end: idx * 7 + 7, speaker: null, text }));
  const lines = reconcile(instantEnhance({ segments: talk, notes: "", template: TEMPLATES[0] }), "").lines, at = (t) => lines.findIndex((l) => l.kind === "heading" && l.body === `## ${t}`), under = (t) => lines.slice(at(t) + 1).slice(0, Math.max(0, lines.slice(at(t) + 1).findIndex((l) => l.kind === "heading")) || undefined).map((l) => l.body).join("\n"), all = lines.map((l) => l.body).join("\n"), left = leftOut(talk, lines).map((i) => talk[i].text).join("\n");
  ok(/9th of February/.test(all + left), "the main date is there, or counted as missing"); ok(at("Decisions") > 0 && /cancel the radio advert/i.test(under("Decisions")), `"let us cancel" and "agreed" is a decision (${under("Decisions")})`); eq(lines.filter((l) => /radio advert/.test(l.body)).length, 1, "said once");
  ok(at("Open questions") > 0 && /answer the phones/.test(under("Open questions")), "an open question"); ok(!lines.some((l) => /9 in the morning/.test(l.body) && !l.body.startsWith("Replaced earlier")), "the old time isn't given as the current one"); ok(/10\.30/.test(all), "the new one is there");
  ok(/£300/.test(all + left), "an amount in pounds too"); ok(!/\bI did,/i.test(all), "without the short answer in front"); ok(/by tomorrow morning/.test(all) && !/logo morning/.test(all), "tomorrow morning stays together");
  const half = [{ idx: 0, start: 0, end: 9, speaker: null, text: "I will send the logo to Ann. The fair is on March 14th." }]; eq(leftOut(half, [{ kind: "ai", body: "Send the logo to Ann", citations: [0] }]), [0], "a date beside a sentence that is in the notes still counts as missing"); eq(leftOut(half, [{ kind: "ai", body: "Send the logo to Ann", citations: [0] }, { kind: "ai", body: "The fair is on March 14th", citations: [0] }]), [], "until it's there");
});

// A meeting where Dana says something private at 10–20 s, and every place it ends up in.
const SECRET = /surgery|hospital|kidney/i;
const secretNote = (over = {}) => plainNote("secret", {
  title: "Spring fair", notes: "venue?\nDana off in May\n- Dana has kidney surgery", aiLines: ["- Dana has kidney surgery"], duration: 30, engine: "browser", attendees: ["Dana"],
  segments: [["We need to book the venue for the fair.", "Ann"], ["I will book the venue by Friday.", "Dana"], ["Please keep this quiet, I am having kidney surgery in May.", "Dana"], ["I will send you the hospital letter tomorrow.", "Dana"], ["Of course. The fair budget is 300 dollars.", "Ann"], ["Good, we agreed to keep the fair budget at 300 dollars.", "Dana"]].map(([text, speaker], idx) => ({ idx, start: idx * 5, end: idx * 5 + 4.5, speaker, text })),
  enhanced: { lines: [tl("heading", "## Topics"), tl("noted", "venue?", { citations: [0] }), tl("ai", "Dana is having kidney surgery in May", { citations: [2] }), tl("ai", "The fair budget is $300", { citations: [4] }), tl("ai", "Dana's operation needs cover", { flags: ["uncited"] }), tl("heading", "### Kidney surgery"), tl("ai", "Cover while Dana is away", { citations: [3, 4] }), tl("heading", "## Action items"), tl("ai", "Dana: book the venue (by Friday)", { citations: [1] }), tl("ai", "Dana: send the hospital letter (by tomorrow)", { citations: [3] })], stats: { user_lines: 1, user_lines_preserved: 1, user_lines_restored: 0, ai_lines: 6 }, provider: "device", templateId: "general", createdAt: 1, from: "x" },
  enhancedPrev: [{ lines: [tl("heading", "## Notes"), tl("ai", "Kidney surgery in May", { citations: [2] }), tl("ai", "Budget $300", { citations: [4] })], stats: { user_lines: 0, user_lines_preserved: 0, user_lines_restored: 0, ai_lines: 2 }, provider: "device", templateId: "general", createdAt: 0 }],
  chat: [{ role: "user", text: "why is she away" }, { role: "assistant", text: "“I am having kidney surgery in May.”", lines: [{ text: "“I am having kidney surgery in May.”", citations: [2] }] }, { role: "user", text: "what is the budget" }, { role: "assistant", text: "“The fair budget is 300 dollars.”", lines: [{ text: "“The fair budget is 300 dollars.”", citations: [4] }] }, { role: "user", text: "sum it up" }, { role: "assistant", text: "She'll need cover while she recovers.", lines: [{ text: "She'll need cover while she recovers.", citations: [] }] }], ...over });
const CUT = new Set([2, 3]);

await test("deleting part of a transcript: the words leave every place they reached", async () => {
  const before = secretNote(), frozen = JSON.stringify(before), { meeting: m, count } = cutLines(before, CUT); eq(JSON.stringify(before), frozen, "the note given isn't touched, so Undo has it");
  ok(!SECRET.test(JSON.stringify(m)) && !/operation|recovers|off quiet/.test(JSON.stringify(m)), `nothing of it is left anywhere (${JSON.stringify(m).match(/.{40}(?:surgery|hospital|kidney|operation|recovers).{20}/i)?.[0] || ""})`);
  eq(m.segments.map((s) => s.idx), [0, 1, 2, 3], "transcript: the other lines, counted again"); eq(m.segments[2].start, 20, "their times stay");
  eq(m.enhanced.lines.map((l) => [l.body, l.citations.join()]), [["## Topics", ""], ["venue?", "0"], ["The fair budget is $300", "2"], ["## Action items", ""], ["Dana: book the venue (by Friday)", "1"]], "full notes: what came from it is gone, the rest points at the right lines");
  eq(m.enhancedPrev[0].lines.map((l) => l.body), ["## Notes", "Budget $300"], "earlier versions too"); eq(m.chat.map((c) => c.text), ["what is the budget", "“The fair budget is 300 dollars.”"], "answers: only those that don't use it, and can show it"); eq(m.chat[1].lines[0].citations, [2], "pointing right");
  eq(extractActions(m).map((a) => a.text), ["book the venue"], "action items"); eq(m.notes, "venue?\nDana off in May", "a line the app filled in goes, their own words stay"); eq([count.lines >= 4, count.answers, count.actions], [true, 2, 1], "and it can say how much goes");
  ok(m.cuts[0].lines.join() === "10|14.5,15|19.5" && !SECRET.test(JSON.stringify(m.cuts)), "the record of it holds times only");
  const own = ownWords(before, CUT); eq(own, [{ text: "Dana off in May", where: "notes", on: false }], "their own words that may be about it are shown, not ticked"); ok(!/off in May/.test(JSON.stringify(cutLines(before, CUT, own).meeting)), "and go when ticked");
  const fixed = secretNote(); fixed.enhanced.lines[2] = tl("noted", "Dana is in hospital in May", { edited: true, citations: [2] }); ok(ownWords(fixed, CUT).some((x) => x.where === "page" && x.on), "a line they only corrected is ticked"); ok(!SECRET.test(JSON.stringify(cutLines(fixed, CUT).meeting)), "so it goes");
  ok(!SECRET.test(cutLines(secretNote({ title: "Kidney surgery", titleMade: true }), CUT).meeting.title), "a title made from it"); ok(ownWords(secretNote({ title: "Dana's surgery" }), CUT)[0].where === "title", "a title they typed is asked about");
  eq(cutLines(secretNote({ unfinished: { offset: 0, from: 5 } }), CUT).meeting.unfinished.from, 3, "a half-finished transcript carries on from the right line");
  eq(cutLines(secretNote(), new Set([0, 1, 2, 3, 4, 5])).meeting.segments.length, 0, "all of it can go");
});

await test("deleting part of a transcript: an old tab or an old backup doesn't bring it back", async () => {
  const old = secretNote(), cut = cutLines(old, CUT).meeting, tab = structuredClone(old); tab.segments[0].text = "We need to book the big venue."; tab.notes += "\nmore"; tab.chat = [...tab.chat, { role: "user", text: "and the hospital?" }];
  for (const [mine, theirs, what] of [[tab, cut, "the other tab saves"], [cut, tab, "this tab saves"]]) { const m = mergeMeetings(old, structuredClone(mine), structuredClone(theirs)); ok(!/kidney surgery in May\.|hospital letter/i.test(JSON.stringify(m.segments)) && m.segments.length === 4 && !/I am having kidney|hospital letter/i.test(JSON.stringify([m.enhanced, m.enhancedPrev])), `${what}: still gone`); ok(m.notes.includes("more"), "and what was typed is kept"); }
  ok(!SECRET.test(JSON.stringify(holdCuts({ ...old, updatedAt: 9 }, cut.cuts).segments)), "a newer copy from a backup loses it too"); eq(repairMeeting({ ...cut, cuts: "x" }).meeting.cuts, [], "a damaged record is mended");
  localStorage.setItem("mn.meetings.damaged", `${JSON.stringify([old, { id: "other", notes: "keep me" }])}\n{"broken": "I am having kidney surgery in May.", "x": "keep this"\n`); const was = forgetInDamaged("secret", ["I am having kidney surgery in May."]), now = localStorage.getItem("mn.meetings.damaged");
  ok(!SECRET.test(now) && /keep me/.test(now) && /keep this/.test(now), "the copy set aside from a damaged store, which goes into backups"); ok(SECRET.test(was), "Undo has it"); localStorage.removeItem("mn.meetings.damaged");
});

const loud = (blob) => blob.arrayBuffer().then((b) => { const v = new Int16Array(b.slice(44)), out = []; for (let i = 0; i < v.length; i += 8000) out.push(v.subarray(i, i + 8000).some((x) => x !== 0) ? 1 : 0); return out.join(""); });      // one digit per half second
await test("deleting part of a transcript: its sound becomes silence", async () => {
  const segs = secretNote().segments; eq(soundSpans(segs, CUT), [[9, 20.5]], "from the end of the line before to the start of the next, and a little more");
  eq(soundSpans(segs, new Set([0])), [[0, 5.5]], "the first line: from the very start"); eq(soundSpans(segs, new Set([5]))[0][1], Infinity, "the last line: to the very end");
  const split = [0, 3, 6, 9].map((start) => ({ start, end: start + 3, text: "a b c" })); eq(soundSpans(split, new Set([1])), [[1, 8]], "sentences split by guesswork: two seconds either side"); eq(soundSpans([...segs].reverse(), new Set([3])).length, 1, "lines out of order are fine"); eq(soundSpans(segs, new Set([1, 4])).length, 2, "two separate lines");
  const tone = (s) => new Float32Array(s * 16000).fill(0.5), wav = encodeWav(tone(10), 16000); let decoded = 0; const decode = async () => { decoded++; return { samples: tone(10), rate: 16000 }; };
  const own = await silence(wav, [[2, 4]], decode); eq([decoded, own.size, await loud(own)], [0, wav.size, "11110000111111111111"], "its own files: overwritten in place"); eq(await loud(wav), "1".repeat(20), "the old one isn't touched");
  const other = await silence(new Blob(["webm"]), [[2, 4], [9, Infinity]], decode); eq([decoded, await loud(other)], [1, "111100001111111111" + "00"], "any other format: read, and written again");
  const parts = await silenceParts([{ offset: 20, blob: wav }, { offset: 0, blob: wav }, { offset: 10, blob: wav }], [[8, 12]], decode); eq([parts.map((p) => p.offset), await loud(parts[0].blob), await loud(parts[1].blob), parts[2].blob === wav], [[0, 10, 20], "1".repeat(16) + "0000", "0000" + "1".repeat(16), true], "a recording in several parts");
});

const squeeze = !location.search.includes("fast");
if (!squeeze) skipped.push("deleting part of a transcript, in the app (no IndexedDB in this browser)"); else await test("deleting part of a transcript, in the app: warned, undone, then final", async () => {
  const old = secretNote(); for (const v of [old.enhanced, ...old.enhancedPrev]) v.from = "6|venue?\n- Dana has kidney surgery";      // as versions before this one wrote it
  const saved = () => JSON.stringify({ ...localStorage, ...sessionStorage }), a = await openApp([old]); localStorage.setItem("mn.meetings.damaged", `${JSON.stringify([old])}\n{"cut": "I will send you the hospital letter tomorrow."\n`); localStorage.setItem("mn.allchat.v1", JSON.stringify([{ role: "user", text: "who is away" }, { role: "assistant", text: "Dana, for kidney surgery", lines: [{ text: "Dana, for kidney surgery", citations: [] }] }]));
  const b = await openApp(); localStorage.setItem("mn.settings.v1", localStorage.getItem("mn.settings.v1") || "{}");
  await saveAudio("secret", [{ offset: 0, blob: encodeWav(new Float32Array(30 * 8000).fill(0.5), 8000) }]); await b.app.openMeeting("secret"); ok(await b.until(() => b.app.audioParts.length === 1), "with its recording");
  const go = async (...picks) => { b.$("btn-cut").click(); ok(!b.$("cut-bar").hidden && b.$("cut-go").disabled, "picking starts"); for (const i of picks) b.$(`seg-${i}`).click(); b.$("cut-go").click(); ok(b.$("cut-dialog").open, "it asks first"); };
  await go(2, 3); ok(/kidney surgery/.test(b.$("cut-quote").textContent) && /sound/.test(b.$("cut-what").textContent) && /backups you already made/.test(b.$("cut-copies").textContent) && /undo it for 30 seconds/.test(b.$("cut-warning").textContent), "it shows what goes, what it can't reach, and for how long it can be undone"); ok(/Dana off in May/.test(b.$("cut-own").textContent), "and their own words that may be about it");
  b.$("cut-close").click(); ok(SECRET.test(saved()), "Keep it: nothing happens");
  b.$("cut-go").click(); b.$("cut-yes").click(); ok(await b.until(() => !b.$("cut-dialog").open, 15000), "deleted");
  ok(!SECRET.test(saved()), `nothing of it in storage (${saved().match(/.{60}(?:surgery|hospital|kidney).{20}/i)?.[0] || ""})`); ok(!SECRET.test(b.w.document.body.textContent), `nor on the page (${b.w.document.body.textContent.match(/.{60}(?:surgery|hospital|kidney).{20}/i)?.[0] || ""})`);
  let sound = await loadAudio("secret"); eq(await loud(sound[0].blob), "1".repeat(18) + "0".repeat(23) + "1".repeat(19), "the sound of it is silence, the rest is there"); ok(await b.until(() => b.app.audioParts[0]?.blob.size === sound[0].blob.size), "and the player has the new one"); ok(/Part deleted/.test(b.$("transcript").textContent), "the transcript shows where");
  let file = null; b.w.URL.createObjectURL = (x) => { file = x; return "about:blank#x"; }; b.w.HTMLAnchorElement.prototype.click = () => {}; b.$("btn-export").click(); ok(file && !SECRET.test(await file.text()), "a backup made now doesn't have it");
  b.type("editor", `${b.$("editor").value}\ntyped since`); [...b.$("banner").querySelectorAll("button")].find((x) => /Undo/.test(x.textContent)).click(); ok(await b.until(() => /surgery/.test(b.$("transcript").textContent)), "Undo brings it back");
  ok(/typed since/.test(b.app.meeting.notes) && b.app.meeting.segments.length === 6 && b.app.meeting.chat.length === 6 && !b.app.meeting.cuts && /kidney/.test(localStorage.getItem("mn.allchat.v1")), `all of it, and what was typed meanwhile (${[b.app.meeting.segments.length, b.app.meeting.chat.length, JSON.stringify(b.app.meeting.cuts), b.app.meeting.notes, localStorage.getItem("mn.allchat.v1")].join("; ")})`); sound = await loadAudio("secret"); eq(new Int16Array((await sound[0].blob.arrayBuffer()).slice(44)).every((x) => x !== 0), true, "with the sound");
  await go(3, 2); b.$("cut-yes").click(); ok(await b.until(() => !b.$("cut-dialog").open, 15000), "deleted again, picked from the bottom up"); b.app.finishCut(true); eq(b.app.undoCut, null, "after the time is up there is nothing to undo with"); ok(b.$("banner").hidden && !SECRET.test(saved()) && !SECRET.test(JSON.stringify(b.app.meeting)), "and it's gone");
  await saveAudio("secret", [{ offset: 0, blob: new Blob(["not sound"]) }]); await go(0); b.$("cut-yes").click(); ok(await b.until(() => /couldn't be cut out/.test(b.$("cut-warning").textContent), 15000), "a recording it can't cut: it says so"); eq(b.app.meeting.segments.length, 4, "and has deleted nothing"); ok(/whole recording/.test(b.$("cut-yes").textContent), "it offers to delete all of the sound"); b.$("cut-yes").click(); ok(await b.until(() => !b.$("cut-dialog").open, 15000) && !(await loadAudio("secret")) && b.app.meeting.segments.length === 3, "which does");
  b.app.finishCut(); localStorage.removeItem("mn.allchat.v1"); localStorage.removeItem("mn.meetings.damaged");
});

await test("R4: one example note, marked as one, and none when it's left early", async () => {
  const old = { title: "Weekly launch sync", engine: "sample", notes: SAMPLES[0].notes, segments: SAMPLES[0].segments.slice(0, 3).map((s, idx) => ({ ...s, idx })) };
  const a = await openApp([plainNote("mine"), plainNote("half1", old), plainNote("half2", old), plainNote("used", { ...old, notes: `${old.notes}\nmy own line` })]);
  eq(savedNotes().map((m) => m.id).sort(), ["mine", "used"], "unfinished ones from before are cleared away, but never one they wrote in"); ok(/^Example/.test(a.w.document.querySelector("#library-list li:not(.day) .meta").textContent) || /Example/.test(a.$("library-list").textContent), "marked in the list");
  const count = () => savedNotes().filter((m) => m.engine === "sample" && m.id !== "used").length;
  a.$("btn-sample").click(); ok(await a.until(() => a.app.meeting.segments.length >= 1 && count() === 1), "it plays"); a.$("btn-back").click(); ok(await a.until(() => !a.app.session && count() === 0), "Back ends it and nothing is left"); eq(a.rows().length, 2, "nor in the list");
  a.$("btn-sample").click(); await a.until(() => a.app.meeting.segments.length >= 1 && count() === 1); await a.go("about:blank"); eq(count(), 0, "closing the page does the same");
  const b = await openApp(); for (let i = 0; i < 2; i++) { b.$("btn-sample").click(); await b.until(() => !b.$("example-bar").hidden); b.$("btn-skip").click(); ok(await b.until(() => b.app.meeting.enhanced && !b.app.session), "played to the end"); b.$("btn-back").click(); await b.wait(100); eq(count(), 1, `one example note after watching it ${i + 1}×`); }
  b.$("btn-sample").click(); await b.until(() => b.app.meeting.segments.length >= 1); b.type("editor", `${b.$("editor").value}\nmy own line`); b.$("btn-back").click(); await b.wait(200); ok(b.app.session, "one they typed in goes on"); await b.app.stopRecording(); b.app.showHome(); ok(savedNotes().some((m) => m.id !== "used" && /my own line/.test(m.notes)), "and is kept");
});

await test("R5: a backup too big for this browser brings back the newest that fit", async () => {
  const a = await openApp([plainNote("mine")]), long = "We talked about the budget again. ".repeat(600), big = Array.from({ length: 400 }, (_, i) => plainNote(`n${i}`, { updatedAt: 1767200000000 - i * 1000, notes: long }));
  const r = a.app.importMeetings({ meetings: big }), now = savedNotes(); ok(r.added > 50 && r.left === 400 - r.added, `some are back (${r.added} of 400)`); eq(now.length, r.added + 1, "next to what was there"); ok(now.some((m) => m.id === "mine") && now.some((m) => m.id === "n0") && !now.some((m) => m.id === "n399"), "the newest");
  a.$("btn-new").click(); a.type("editor", "still works"); await a.wait(600); ok(savedNotes().some((m) => m.notes === "still works"), "with room for new notes"); ok(localStorage.getItem("mn.room") === null, "nothing left over");
  const input = a.$("import-input"), pick = new a.w.DataTransfer(); pick.items.add(new a.w.File([JSON.stringify({ meetings: big })], "backup.json")); input.files = pick.files; input.dispatchEvent(new a.w.Event("change")); ok(await a.until(() => /too big for this browser's storage/.test(a.$("toast").textContent), 120000), "and it says why"); ok(!/doesn't look like/.test(a.$("toast").textContent), "not that it isn't a backup");
  localStorage.removeItem("mn.meetings.v1");
});

await test("R7: a link saved twice is one note, with the day and no made-up time", async () => {
  const note = { title: "Fair plans", date: "2026-12-30", minutes: 4, lines: [{ kind: "ai", indent: 0, bullet: true, body: "The hall is booked", cites: [] }], segments: [] }, one = asMeeting(note);
  eq(alreadySaved(note, [plainNote("x"), one])?.id, one.id, "it's found"); eq(alreadySaved(note, [{ ...one, title: "Renamed", enhanced: null }])?.id, one.id, "after changes too"); eq(alreadySaved({ ...note, title: "Other" }, [one]), null, "another note isn't"); const { sharedAs, ...before } = one; eq(alreadySaved(note, [before])?.id, one.id, "also one saved by an earlier version"); ok(!/hall|Fair/.test(sharedAs), "the mark holds no words");
  const a = await openApp([one]); const meta = a.w.document.querySelector("#library-list .grow .meta").textContent; ok(!/12:00/.test(meta) && /Sent to you/.test(meta) && /4 min/.test(meta), `no time nobody gave (${meta})`);
});

await test("N8: a silent microphone is mentioned once, in the banner", async () => {
  const a = await openApp([plainNote("mic")], "#note=mic");
  a.app.micWarning("Your microphone is silent."); const text = a.$("banner").textContent, toast = a.w.document.querySelector(".toast");
  ok(text.includes("silent"), "the banner says so"); ok(!toast || toast.hidden || !toast.textContent.includes("silent"), "and nothing covers the live words");
  a.app.micWarning(null); ok(!a.$("banner").textContent.includes("silent") || a.$("banner").hidden, "gone once there's sound");
});

await test("N11: a file that can't be read is found out before any download, and you stay where you were", async () => {
  const a = await openApp([plainNote("one")]);
  await a.app.uploadAudio(new a.w.File([new Uint8Array(2000).fill(7)], "junk.mp3", { type: "audio/mpeg" }));
  ok(!a.$("model-dialog").open, "no download is offered"); eq([a.w.document.body.dataset.view, a.rows().length, savedNotes().length], ["home", 1, 1], "still on the home page, with no empty note");
  ok(/couldn't read that file/.test(a.w.document.body.textContent), "and it says why");
});

await test("N12: titles say what it was about, and a meeting still ahead isn't 'last met'", async () => {
  const say = (...list) => list.map((text, i) => ({ idx: i, start: i * 8, end: i * 8 + 6, speaker: null, text }));
  eq(instantTitle({ segments: say("The pilot launch is on March fourteenth, not March seventh like we said before.", "We decided to go with the community hall for the venue.", "Maria will send the invitation email by Friday.") }), "Pilot launch", "after the first thing with a date");
  eq(instantTitle({ segments: say("Yeah, cool cool.", "Okay, see you on Friday then.", "Right, lovely.") }), "", "nothing stands out: the date stays as the title");
  const now = Date.now(), day = 864e5, people = peopleIndex([plainNote("a", { attendees: ["Ann"], createdAt: now, calendar: { start: now + 4 * day } }), plainNote("b", { attendees: ["Ann", "Bob"], createdAt: now, calendar: { start: now - 9 * day } })], now), ann = people.find((p) => p.key === "ann");
  eq([ann.nextSeen, ann.lastSeen, people.find((p) => p.key === "bob").nextSeen], [now + 4 * day, now - 9 * day, null], "next and last use the meeting's own date");
  const b = personBrief([plainNote("a", { attendees: ["Ann"], createdAt: now, calendar: { start: now + 4 * day } })], "ann", now); eq([b.last, b.next.date], [null, now + 4 * day], "never met yet");
});

await test("less on the page until it's needed", async () => {
  const a = await openApp([plainNote("one", { attendees: ["Ann"] })]);
  ok(a.$("btn-people").hidden, "no People button for one person"); ok(a.$("btn-ics").closest("#note"), "the invite button isn't on the home page");
  a.$("btn-new").click(); ok(!a.$("btn-ics").hidden, "it's on a new note"); a.app.meeting.segments.push({ idx: 0, start: 0, end: 2, speaker: null, text: "Hello" }); a.app.showNote(); ok(a.$("btn-ics").hidden, "and goes once the meeting is there"); ok(a.$("template").closest("#more-menu"), "the layout is in the menu");
  a.$("btn-settings").click(); ok(a.$("s-mode-device").checked && a.$("s-provider-row").hidden && a.$("s-key-row").hidden && a.$("s-remember-row").hidden, "Settings starts with one choice, and no talk of keys");
  a.$("s-mode-service").click(); ok(!a.$("s-provider-row").hidden && !a.$("s-key-row").hidden && !a.$("s-remember-row").hidden && a.$("s-provider").value === "anthropic", "the services appear when asked for");
  a.$("s-mode-device").click(); ok(a.$("s-provider").value === "device" && a.$("s-key-row").hidden, "and go again"); a.$("settings-form").requestSubmit();
  const b = await openApp([plainNote("one", { attendees: ["Ann", "Bob"] })]); ok(await b.until(() => !b.$("btn-people").hidden), "two people: there it is");
});

await test("N1: a damaged note already in storage hides nothing and opens", async () => {
  const a = await openApp([plainNote("good", { title: "My own note" }), ...MALFORMED.map((over, i) => plainNote(`bad${i}`, over)), null, 7, "text"]);
  ok(a.rows().includes("My own note"), "the good note is listed"); eq(a.rows().length, 1 + MALFORMED.length, "and so is every damaged one that still is a note");
  ok(!/Invalid Date|\[object/.test(a.$("library-list").textContent), "without nonsense in the list");
  for (let i = 0; i < MALFORMED.length; i++) { await a.app.openMeeting(`bad${i}`); eq(a.app.meeting.id, `bad${i}`, `opens: ${JSON.stringify(MALFORMED[i])}`); ok(a.w.document.body.dataset.view === "note", "and shows"); }
  await a.app.openMeeting("bad2"); ok(a.$("transcript").textContent.includes("said"), "what can be read of it is there");
  a.app.showHome(); a.$("btn-new").click(); ok(a.w.document.body.dataset.view === "note" && a.app.meeting.id !== "bad2", "New note works");
  ok(localStorage.getItem("mn.meetings.damaged"), "the originals are kept aside before anything is written over them");
});

await test("N1: storage that can't be read at all is kept, not overwritten", async () => {
  const a = await openApp('[{"id":"x","title":"cut o');
  a.$("btn-new").click(); a.type("editor", "new words"); await a.wait(600);
  eq(savedNotes().length, 1, "new notes are saved"); ok((localStorage.getItem("mn.meetings.damaged") || "").includes("cut o"), "and what was there before is still there");
});

await test("N1: a backup with a damaged note restores the rest and says so", async () => {
  const a = await openApp([plainNote("mine", { title: "My own note" })]);
  const n = a.app.importMeetings({ meetings: [plainNote("b1", { attendees: "Bob, Al" }), plainNote("b2", { title: { a: 1 } }), plainNote("b3"), null, { title: "no id" }] });
  a.app.renderLibrary();
  eq(a.rows().length, 4, "all that are notes are there, next to mine"); eq(savedNotes().find((m) => m.id === "b1").attendees.join(), "Bob,Al", "names written as text become a list");
  eq(JSON.stringify(n), JSON.stringify({ added: 3, repaired: 2, unreadable: 2 }), "and it counts what was repaired or couldn't be read");
  const again = await openApp(); eq(again.rows().length, 4, "after a reload too");
});

await test("N2: the same note in two tabs never loses what the other one did", async () => {
  const seg = (i) => ({ idx: i, start: i * 5, speaker: "Ana", text: `line ${i}` }), lines = [{ kind: "ai", indent: "", bullet: true, body: "written up", citations: [0], flags: [] }];
  const a = await openApp([plainNote("two", { segments: [seg(0)], notes: "first" })], "#note=two");
  const b = await openApp(null, "#note=two", "app2");
  eq(b.app.meeting.id, "two", "open in both");
  // Tab A gets the rest of the meeting and its notes, and tab B types before it has heard of that.
  for (let i = 1; i < 17; i++) a.app.meeting.segments.push(seg(i));
  a.app.meeting.enhanced = { lines, stats: { user_lines: 0, user_lines_preserved: 0, user_lines_restored: 0, ai_lines: 1 }, model: "instant", provider: "device", templateId: "team", createdAt: 1 };
  a.type("editor", "first\nfrom tab A"); b.type("editor", "first\nfrom tab B");
  a.w.dispatchEvent(new a.w.Event("beforeunload")); eq(savedNotes()[0].segments.length, 17, "tab A saved the meeting");
  b.w.dispatchEvent(new b.w.Event("beforeunload"));          // both save at once, as they do when a tab closes
  const m = savedNotes()[0];
  eq(m.segments.length, 17, "typing in the older tab keeps the transcript"); eq(m.enhanced?.lines?.[0]?.body, "written up", "and the written notes");
  ok(m.notes.includes("from tab A") && m.notes.includes("from tab B") && m.notes.startsWith("first"), `and the lines typed in both (${JSON.stringify(m.notes)})`);
  ok(b.$("editor").value.includes("from tab A") && b.$("transcript").textContent.includes("line 16"), "and the older tab now shows them");
  // And when the tab is awake, it follows along by itself.
  ok(await a.until(() => a.$("editor").value.includes("from tab B")), "the other tab shows the new line without a reload");
  a.type("editor", "only this"); await a.wait(700); eq(savedNotes()[0].notes, "only this", "lines taken out on purpose stay out");
  document.getElementById("app2").remove();
});

await test("N4: clearing a note is saved", async () => {
  const a = await openApp([plainNote("private", { notes: "something private" })], "#note=private");
  a.type("editor", ""); await a.wait(700); eq(savedNotes()[0].notes, "", "the old text is gone from storage");
  a.app.showHome(); await a.app.openMeeting("private"); const again = await openApp(null, "#note=private"); eq(again.$("editor").value, "", "and doesn't come back");
});

await test("N5: a note with only a title or only people is kept", async () => {
  const a = await openApp([]);
  a.$("btn-new").click(); a.type("title", "Thesis meeting with Dr Lee"); a.app.showHome(); ok(a.rows().includes("Thesis meeting with Dr Lee"), "title only");
  a.$("btn-new").click(); a.type("attendees", "Dr Lee, Sam"); a.app.showHome(); eq(savedNotes().length, 2, "people only"); ok(a.$("library-list").textContent.includes("Dr Lee, Sam"), "and they show in the list");
  a.$("btn-new").click(); a.app.showHome(); eq(savedNotes().length, 2, "a note nobody touched still isn't saved");
});

// ---------- sharing as a link or a file ----------

const sharedNote = { title: "Café plan <b>x</b>", createdAt: new Date(2026, 11, 30, 9).getTime(), duration: 1500, segments: [{ start: 12.4, speaker: "Ana", text: "The 4th works. <script>alert(1)</script>" }, { start: 30, speaker: null, text: "Fine 👍" }],
  notes: "secret rough note", chat: [{ role: "user", text: "secret question" }],
  enhanced: { lines: [{ kind: "heading", indent: "", bullet: false, body: "## Plan", citations: [] }, { kind: "noted", indent: "", bullet: true, body: "date?", citations: [] }, { kind: "ai", indent: "  ", bullet: true, body: "**Ana** is fine with the 4th", citations: [0, 9] }] } };
// Compressing takes real time, which Chrome's virtual clock doesn't wait for, so the fast run uses the uncompressed links old browsers make.
if (!squeeze) window.CompressionStream = undefined;
const pack = async (value, kind = squeeze ? "1" : "0") => { const bytes = new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)); const out = kind === "1" ? new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()) : bytes; let s = ""; for (const b of out) s += String.fromCharCode(b); return `${kind}.${btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`; };

await test("share link: carries the note and nothing else", async () => {
  const note = shareable(sharedNote), back = await unpackLink(await packLink(note));
  eq(JSON.stringify(back), JSON.stringify(note), "comes back the same");
  ok(!/secret|alert|Fine/.test(JSON.stringify(note)), "no rough notes, no questions, no transcript unless asked for");
  eq(back.lines[2].cites.length, 0, "and no times that lead nowhere");
  const all = await unpackLink(await packLink(shareable(sharedNote, { transcript: true })));
  eq(all.segments.length, 2, "with the transcript when asked for"); eq(all.segments[1].text, "Fine 👍", "emoji and accents survive"); eq(all.lines[2].cites.join(), "0", "times link to lines that exist");
  eq((await unpackLink(await pack({ t: "Plain", d: "2026-12-30", m: 0, l: [] }, "0"))).title, "Plain", "an uncompressed link works too");
  const mine = asMeeting(back);
  ok(mine.id && mine.enhanced.lines.length === 3 && mine.enhanced.lines[2].indent === "  " && new Date(mine.createdAt).getDate() === 30, "saved as a note of your own, on its own day");
});

await test("share link: anything odd is refused", async () => {
  const good = { t: "T", d: "2026-12-30", m: 1, l: [["a", 0, 1, "line"]] }, refused = async (v, kind) => { try { await unpackLink(typeof v === "string" && /^[01]?\./.test(v) || v === "" ? v : await pack(v, kind)); return false; } catch { return true; } };
  ok(!(await refused(good)), "a good one opens");
  for (const [name, bad] of Object.entries({ empty: "", "not ours": "2.abcd", "cut off": (await pack({ ...good, t: "x".repeat(500) + Math.random() })).slice(0, 20), "not JSON": "hello", "a list": [1], "no lines": { ...good, l: undefined }, "a strange kind of line": { ...good, l: [["constructor", 0, 1, "x"]] }, "text that isn't text": { ...good, l: [["a", 0, 1, { x: 1 }]] }, "a negative indent": { ...good, l: [["a", -5, 1, "x"]] }, "a bad date": { ...good, d: "<b>" }, "a bad time": { ...good, s: [["1", "A", "x"]] }, "too many lines": { ...good, l: Array(2000).fill(["a", 0, 1, "x"]) } })) ok(await refused(bad), `refused: ${name}`);
  if (squeeze) ok(await refused({ ...good, t: "a".repeat(3e6) }), "refused: a small link that unpacks into something huge");
  const clean = await unpackLink(await pack({ ...good, t: "pay\u202egnp.exe\u0000" }));
  eq(clean.title, "paygnp.exe", "invisible characters that reorder text are taken out");
});

await test("share file: one page, no scripts, nothing loaded from elsewhere", async () => {
  const html = notePage(shareable(sharedNote, { transcript: true }), { audio: [{ type: "audio/webm", data: "AAAA" }], app: "https://example.org/" }), d = new DOMParser().parseFromString(html, "text/html");
  eq(d.querySelectorAll("script, img, link, iframe").length, 0, "no scripts or outside files"); eq(d.querySelectorAll("b").length, 2, "only its own bold: Ana in the notes and in the transcript");
  ok(d.body.textContent.includes("<script>alert(1)</script>") && d.querySelector("h1").textContent === sharedNote.title, "what was typed shows as typed");
  ok(/default-src 'none'/.test(d.querySelector("meta[http-equiv]").content), "and the page is locked down"); ok(d.querySelector(d.querySelector("a.at").getAttribute("href")), "times jump to the transcript"); ok(d.querySelector("audio").getAttribute("src").startsWith("data:audio/webm;base64,"), "the recording is inside");
});

await test("e2e share: see what goes out, copy a link, open it, save it", async () => {
  const frame = document.getElementById("app"), loaded = () => new Promise((r, no) => { const t = setTimeout(() => no(new Error("the page never loaded")), 60000); frame.addEventListener("load", () => { clearTimeout(t); r(); }, { once: true }); }), load = async (src, fresh = false) => { let on = loaded(); frame.src = "about:blank"; await on; if (fresh) for (const k of ["mn.settings.v1", "mn.meetings.v1", "mn.keys.v1"]) { localStorage.removeItem(k); sessionStorage.removeItem(k); } on = loaded(); frame.src = src; await on; };
  await load("../index.html?demo=enhanced", true);
  const $ = (id) => frame.contentDocument.getElementById(id), until = async (fn) => { for (let n = 0; n < 400; n++) { if (fn()) return true; await fetch("tests.js", { method: "HEAD" }); await new Promise((r) => setTimeout(r, 40)); } return false; };   // the request makes the virtual clock wait for real work
  await until(() => frame.contentDocument.body.dataset.ready === "1");
  if (!squeeze) frame.contentWindow.CompressionStream = undefined;
  let copied = "", saved = null; frame.contentWindow.navigator.clipboard.writeText = async (t) => { copied = t; };
  frame.contentWindow.URL.createObjectURL = (b) => { saved = b; return "about:blank#x"; }; frame.contentWindow.HTMLAnchorElement.prototype.click = () => {};   // no real download, and no leaving the page
  $("btn-share-send").click();
  ok(await until(() => $("share-dialog").open), "opens"); ok(/15,000/.test($("share-preview").textContent) && !$("share-preview").textContent.includes("budget 10K") && /leaves out the \d+ lines you typed/.test($("share-what").textContent), "shows the notes, without the typed lines, and says so");
  $("share-typed").click(); ok($("share-preview").textContent.includes("budget 10K") && /It includes the \d+ lines you typed/.test($("share-what").textContent), "one tick puts them in"); $("share-typed").click();
  ok(!$("share-preview").querySelector(".seg") && !$("share-transcript").checked && $("share-audio-row").hidden, "without the transcript, and no recording to offer");
  await until(() => !$("share-link").disabled);
  ok(/Anyone who gets the link can read it.*can't take it back/.test($("share-warning").textContent), "says plainly who can read it");
  $("share-transcript").click(); ok(await until(() => $("share-preview").querySelectorAll(".seg").length === 29), "ticking the transcript shows all of it");
  $("share-transcript").click(); await until(() => !$("share-preview").querySelector(".seg") && !$("share-link").disabled);
  ok($("share-preview").querySelector("s")?.textContent.includes("January 13th"), "an outdated date stays crossed out");
  const shown = [...$("share-preview").querySelectorAll("h2, h3, h4, p:not(.hint)")].map((e) => e.textContent).join("|");
  $("share-link").click(); ok(await until(() => copied), "link copied"); ok(copied.length < 8000 && copied.includes(`/shared.html#${squeeze ? 1 : 0}.`), `short enough to send (${copied.length} characters)`);
  $("btn-share-send").click(); await until(() => $("share-dialog").open); $("share-file").click(); ok(await until(() => saved), "saved as a file"); ok(!(await saved.text()).includes("budget 10K") && (await saved.text()).includes("January 20th"), "with the notes in it, and not the typed lines");
  localStorage.removeItem("mn.meetings.v1");
  await load(`../shared.html${new URL(copied).hash}`);
  ok(await until(() => frame.contentDocument.body.dataset.ready === "1"), "the link opens");
  eq([...$("shared-body").querySelectorAll("h2, h3, h4, p")].map((e) => e.textContent).join("|"), shown, "and shows exactly what the preview showed");
  eq(localStorage.getItem("mn.meetings.v1"), null, "nothing is saved by looking"); ok(!$("shared-from").hidden, "it says where the note came from");
  ok(/default-src 'none'/.test(frame.contentDocument.querySelector("meta[http-equiv]").content) && !/connect-src/.test(frame.contentDocument.querySelector("meta[http-equiv]").content), "the page can't connect to anything");
  $("shared-save").click();
  ok(await until(() => frame.contentWindow.__app?.meeting?.shared), "Save puts it in your notes and opens it"); eq(JSON.parse(localStorage.getItem("mn.meetings.v1")).length, 1, "once");
  await load("../shared.html#1.broken"); await until(() => frame.contentDocument.body.dataset.ready === "1");
  ok(/doesn't hold a note/.test($("shared-title").textContent) && $("shared-save").hidden, "a broken link says so");
});

await test("source code never uses HTML-string sinks", async () => {
  for (const f of ["app.js", "llm.js", "postprocess.js", "store.js", "transcribe.js", "upload.js", "instant.js", "ask.js", "corrections.js", "words.js", "ranker.js", "rank-worker.js", "speech.js", "speech-worker.js", "live.js", "offline.js", "voices.js", "voice-worker.js", "rewrite.js", "share.js", "sharelink.js", "shared.js", "keep.js"]) {
    const src = await (await fetch(`../js/${f}`)).text();
    const hits = src.split("\n").filter((l) => /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write|new Function|\beval\(|srcdoc/.test(l) && !/^\s*(\/\/|\*|\/\*\*)/.test(l));
    eq(hits, [], `${f} has no innerHTML/eval`);
  }
  const html = await (await fetch("../index.html")).text();
  const csp = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || "";
  ok(/script-src 'self'/.test(csp) && !/unsafe-inline|unsafe-eval/.test(csp), "CSP blocks inline and eval'd scripts");
  ok(/object-src 'none'/.test(csp) && /base-uri 'none'/.test(csp) && /form-action 'none'/.test(csp), "CSP locks plugins, base and forms");
});

await test("recording session with a (fake) microphone", async () => {
  // Needs a (fake) microphone. Headless Chrome on macOS never answers getUserMedia, so skip there.
  const probe = await Promise.race([
    navigator.mediaDevices?.getUserMedia({ audio: true }).then((st) => { st.getTracks().forEach((t) => t.stop()); return true; }, () => false),
    new Promise((r) => setTimeout(() => r(false), 3000)),
  ]);
  if (!probe) { skipped.push("recording session (no microphone in this browser)"); return; }
  // A failed engine start must release the microphone.
  const bad = new RecordingSession({ engine: "deepgram", key: "" });
  let err; try { await bad.start(); } catch (e) { err = e; }
  ok(err && /Deepgram key/.test(err.message), "missing Deepgram key reported");
  ok(bad.stream && bad.stream.getTracks().every((t) => t.readyState === "ended"), "mic released after failed start");
  // The audio recording works and survives pause/resume.
  const s = new RecordingSession({ engine: "browser" });
  s.onStatus = () => {};
  await s.start();
  await new Promise((r) => setTimeout(r, 1500));
  s.pause(); ok(s.state === "paused", "paused");
  const t = s.elapsed();
  await new Promise((r) => setTimeout(r, 500));
  ok(Math.abs(s.elapsed() - t) < 0.01, "clock stops while paused");
  s.resume(); await new Promise((r) => setTimeout(r, 800));
  await s.stop();
  ok(s.audioBlob && s.audioBlob.size > 0, `audio recorded (${s.audioBlob?.size || 0} bytes)`);
  ok(s.stream.getTracks().every((tr) => tr.readyState === "ended"), "mic released after stop");
  // On this device, with the other side of a call. The model only gets ready after a while.
  const real = navigator.mediaDevices.getDisplayMedia, runs = [];
  const far = (sound) => { const c = new AudioContext(), d = c.createMediaStreamDestination(), o = c.createOscillator(); o.connect(d); o.start(); const v = document.createElement("canvas").captureStream(1).getVideoTracks(); return new MediaStream([...v, ...(sound ? d.stream.getAudioTracks() : [])]); };
  const speech = { async piece(x, at) { runs.push(x.length); return [{ start: at, end: at + x.length / 16000, text: `words number ${runs.length} from here` }]; } };
  navigator.mediaDevices.getDisplayMedia = async () => far(false);
  const mute = new RecordingSession({ engine: "device", speech, modelReady: Promise.resolve(), call: true }); let why = ""; try { await mute.start(); } catch (e) { why = e.message; }
  ok(/without sound/.test(why), "a share without sound is refused, with what to do");
  navigator.mediaDevices.getDisplayMedia = async () => far(true);
  const call = new RecordingSession({ engine: "device", speech, modelReady: new Promise((r) => setTimeout(r, 1200)), call: true }), lines = [];
  call.onStatus = () => {}; call.onSegment = (x) => lines.push(x.speaker); await call.start();
  await new Promise((r) => setTimeout(r, 2500)); await call.stop();
  navigator.mediaDevices.getDisplayMedia = real;
  ok(lines.includes("Them") && !call.unfinished && call.audioBlob?.size > 0, "a call: the other side is written down and recorded", JSON.stringify(lines));
  ok([...call.stream.getTracks(), ...call.far.getTracks()].every((tr) => tr.readyState === "ended"), "microphone and sharing both released");
  const late = new RecordingSession({ engine: "device", speech, modelReady: new Promise(() => {}) }); late.onStatus = () => {}; await late.start(); await new Promise((r) => setTimeout(r, 600)); await late.stop();
  ok(late.unfinished && late.audioBlob?.size > 0, "stopped before the model arrived: the recording is there to make the words from");
});

// ---------- report ----------
const failed = results.filter((r) => !r.ok);
const out = document.getElementById("results");
out.textContent = `${failed.length ? "FAIL" : "PASS"} ${results.length - failed.length}/${results.length}\n` +
  results.map((r) => `${r.ok ? "✓" : "✗"} ${r.name}${r.detail}`).join("\n") +
  skipped.map((n) => `\n- skipped: ${n}`).join("");
out.className = failed.length ? "fail" : "pass";
document.body.dataset.done = failed.length ? "fail" : "pass";
if (location.search === "?report") fetch("results", { method: "POST", body: out.textContent }).catch(() => {});   // read by run_tests.py --real
