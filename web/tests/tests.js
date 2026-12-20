// Browser tests for the web demo. Run: python3 web/tools/run_tests.py  (headless Chrome), or open
// http://localhost:8123/web/tests/ while serving the repo root.
import { citationSegments, extractRefMarkers, linesFromBlocks, reconcile, toMarkdown, userNoteLines } from "../js/postprocess.js";
import { anthropicAccumulator, anthropicBody, generate, LLMError, readSSE, sortChatModels } from "../js/llm.js";
import { deepgramSegments, splitSentences } from "../js/transcribe.js";
import { PROMPTS, TEMPLATES, SAMPLE_MEETING } from "../js/data.js";

const results = [];
let current = "";
const eq = (a, b, msg) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  results.push({ ok, name: `${current}: ${msg}`, detail: ok ? "" : `\n    expected ${JSON.stringify(b)}\n    got      ${JSON.stringify(a)}` });
};
const ok = (cond, msg) => eq(!!cond, true, msg);
async function test(name, fn) {
  current = name;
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
    const r = reconcile(lines, c.notes);
    eq(toMarkdown(r.lines, parity.segments), c.expected_markdown, "markdown");
    eq(userNoteLines(c.notes), c.expected_user_lines, "user lines");
    eq(r.stats, c.expected_stats, "stats");
  });
}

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

await test("helpers", () => {
  eq(sortChatModels(["text-embedding-3", "whisper-1", "gpt-4o", "gpt-5", "o4-mini"]).slice(0, 2), ["gpt-5", "gpt-4o"], "chat models first");
  const segs = deepgramSegments({ channel: { alternatives: [{ transcript: "hi there yes", words: [
    { word: "hi", punctuated_word: "Hi", start: 1, end: 1.2, speaker: 0 }, { word: "there", punctuated_word: "there.", start: 1.2, end: 1.5, speaker: 0 },
    { word: "yes", punctuated_word: "Yes.", start: 2, end: 2.3, speaker: 1 }] }] } });
  eq(segs.map((s) => [s.speaker, s.text, s.start]), [["Speaker 1", "Hi there.", 1], ["Speaker 2", "Yes.", 2]], "deepgram speakers");
  const ss = splitSentences("First one. Second one here! Third?", 0, 9);
  eq(ss.map((s) => s.text), ["First one.", "Second one here!", "Third?"], "sentence split");
  ok(Math.abs(ss.at(-1).end - 9) < 1e-9, "times span the range");
  eq(TEMPLATES.length, 8, "8 templates bundled");
  ok(PROMPTS.enhance.includes("Headings the user wrote"), "enhance prompt has heading rule");
  ok(PROMPTS.fill && PROMPTS.catchUp && PROMPTS.ask, "all prompts bundled");
});

// ---------- end-to-end in an iframe with the offline AI ----------
await test("e2e sample → enhance → fill → detail → ask", async () => {
  const frame = document.getElementById("app");
  frame.src = "../index.html?demo=enhanced";
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const doc = () => frame.contentDocument;
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  ok(await until(() => doc().body.dataset.ready === "1"), "enhanced");
  const noted = doc().querySelectorAll(".nl.noted").length, ai = doc().querySelectorAll(".nl.ai").length;
  ok(noted >= 5, `noted lines shown (${noted})`);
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
  // More detail on the first AI line
  const before = app.meeting.enhanced.lines.length;
  const idx = app.meeting.enhanced.lines.findIndex((l) => l.kind === "noted");
  await app.addDetail(idx);
  ok(app.meeting.enhanced.lines.length > before, "more detail added lines");
  ok(doc().querySelectorAll(".nl.new").length >= 1, "new lines flashed");
  await app.ask("What did we decide?");
  ok(app.meeting.chat.length === 2 && app.meeting.chat[1].role === "assistant", "ask answered");
  ok(!app.meeting.chat[1].text.startsWith("⚠️"), "ask had no error");
  await app.catchUp();
  ok(!doc().getElementById("catchup").hidden, "catch-up card shown");
  ok(doc().querySelectorAll(".seg").length === 29, "transcript intact");
});

await test("e2e live sample playback → stop → enhance", async () => {
  localStorage.setItem("mn.settings.v1", JSON.stringify({ provider: "mock", model: "mock", engine: "browser" }));
  localStorage.removeItem("mn.meetings.v1");
  const frame = document.getElementById("app");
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
  doc().getElementById("btn-stop").click();
  ok(await until(() => !doc().getElementById("btn-record").hidden), "stopped");
  doc().getElementById("btn-enhance").click();
  ok(await until(() => doc().querySelectorAll(".nl.noted").length >= 4 && !frame.contentWindow.__app.meeting.enhanced === false), "enhanced after live playback");
  ok(doc().querySelector("#enhanced").textContent.includes("Transcript suggests finance approved"), "example notes flag the $15K vs $10K conflict");
  ok(await until(() => JSON.parse(localStorage.getItem("mn.meetings.v1") || "[]").length === 1), "meeting saved locally");
});

// ---------- report ----------
const failed = results.filter((r) => !r.ok);
const out = document.getElementById("results");
out.textContent = `${failed.length ? "FAIL" : "PASS"} ${results.length - failed.length}/${results.length}\n` +
  results.map((r) => `${r.ok ? "✓" : "✗"} ${r.name}${r.detail}`).join("\n");
out.className = failed.length ? "fail" : "pass";
document.body.dataset.done = failed.length ? "fail" : "pass";
