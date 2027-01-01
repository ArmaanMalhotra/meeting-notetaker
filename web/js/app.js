// Meeting Notetaker web demo: a home page of notes; each note records, transcribes and writes itself up; ask anything.
import { REPLACED, inferSpeakers, leftOut } from "./instant.js";
import { PROMPTS, SAMPLE_MEETING, SAMPLES, TEMPLATES } from "./data.js";
import { generate, guessProvider, listModels, LLMError, PROVIDERS } from "./llm.js";
import { describeDetail, formatTs, reconcile, shortTs, toMarkdown, transcriptText, unsupportedDetails } from "./postprocess.js";
import * as store from "./store.js";
import { mergeLines, repairMeeting } from "./keep.js";
import { autoSelectTemplate, transcriptStart } from "./templates.js";
import { browserSpeechSupported, ENGINES, RecordingSession } from "./transcribe.js";
import { decodeTo16k, DECODE_LIMIT, transcribeFile } from "./upload.js";
import { isDownloaded, isPhone, speech, speechChoices, SPEECH_MODELS } from "./speech.js";
import { VOICE_MODELS, voices } from "./voices.js";
import { instantAsk, likelyLines, needsSearch } from "./ask.js";
import { ranker, RANK_MODEL } from "./ranker.js";
import { RecordingWatch, WATCH_MESSAGES } from "./watch.js";
import { actionsIcs, actionsMarkdown, allActions, extractActions, normaliseText, owners, parseItem } from "./actions.js";
import { mailtoLink, markdownExport, shortText, slackText } from "./share.js";
import { cutLines, holdCuts, ownWords, silenceParts, soundSpans } from "./cut.js";
import { answerAsk, answerOut, dropAnswers, forgetTyped, fromMark, goneLines, markSources, outgoing, repeats, toStore } from "./typed.js";
import { dayOf, LINK_LIMIT, noteElements, notePage, packLink, shareable } from "./sharelink.js";
import { briefMarkdown, isRealName, peopleIndex, peopleInMeeting, personBrief, personKey } from "./people.js";
import { agendaNotes, parseIcs, rankEvents } from "./ics.js";
import { folders, highlight, parseQuery, searchMeetings, storageUse } from "./search.js";
import { parseVocab } from "./vocab.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

/** Tiny element builder: never uses innerHTML for user/AI text. */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
}

/** One of the line icons in index.html's sprite. */
function icon(name) {
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), use = document.createElementNS(NS, "use");
  svg.setAttribute("class", "i"); svg.setAttribute("aria-hidden", "true"); use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}
const setIcon = (id, name, label) => { $(id).replaceChildren(icon(name)); $(id).setAttribute("aria-label", label); $(id).title = label; };

// ---------------- state ----------------

let settings = store.loadSettings();
let keys = store.loadKeys();
let meeting = newMeeting();
let session = null;              // RecordingSession while recording
let sessionOffset = 0;           // transcript seconds already recorded before this session (continue recording)
let audioURL = null;
let busy = null;                 // label of the running AI job
let currentAbort = null;
const pendingAiLines = new Set();

function newMeeting() {
  return { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), title: "", createdAt: Date.now(), duration: 0,
    notes: "", aiLines: [], segments: [], enhanced: null, chat: [], engine: "" };
}

const escapeXml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The chosen provider, or this device while that provider has no key yet (so nothing ever dead-ends on a key). */
function activeProvider() {
  const p = PROVIDERS[settings.provider];
  if (!p) return "device";
  if (p.kind === "device" || p.kind === "mock" || keys[settings.provider] || (p.keyOptional && settings.customBase)) return settings.provider;
  return "device";
}
const onDevice = () => activeProvider() === "device";

function aiConfig() {
  const id = activeProvider(), p = PROVIDERS[id];
  if (id === "device") return { provider: "device", key: "", model: p.defaultModel };
  return { provider: settings.provider, key: keys[settings.provider] || "", model: settings.model || p.defaultModel, base: p.custom ? settings.customBase || "" : undefined,
    onRetry: (n, why) => toast(`${p.label} ${why === "network" ? "connection dropped" : why === 429 ? "is rate-limiting" : "is busy"} — retrying (${n}/3)…`) };
}

function sttKey() {
  if (settings.engine === "deepgram") return keys.deepgram || "";
  if (settings.engine === "openai") return keys.openaiStt || (settings.provider === "openai" ? keys.openai : "") || "";
  return "";
}

// ---------------- persistence ----------------

let saveTimer = null;
let warnedFull = false;
let savePending = null;
function save() {
  savePending = meeting;            // the meeting that changed — not whichever is open when the timer fires
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 400);
}
function flushSave() {
  clearTimeout(saveTimer);
  const m = savePending; savePending = null;
  if (!m) return;
  // A note nobody has put anything in isn't saved. One that was saved before is, even when it's empty now: taking text out counts.
  const something = m.notes.trim() || m.segments.length || m.enhanced || m.calendar || (m.title?.trim() && !m.autoTitle) || m.attendees?.length;
  if (!something && !store.isSaved(m.id)) return;
  const saved = store.saveOpen(m, asStored);
  if (saved.changed && m === meeting) showChanges();
  if (!saved.ok) toast("Browser storage is full. Back up your notes in Settings, then delete old ones.", true);
  else if (!warnedFull && storageUse().fraction >= 0.85) { warnedFull = true; toast("Browser storage is almost full. Settings has a backup button; then delete old notes.", true); }
  renderLibrary(); scheduleActionsCount();
}

// Lines that were in My notes since the note was opened or last settled. One that isn't there any more must not stay anywhere.
let noted = new Set(), elsewhere = "";
const keepLines = (m) => { for (const l of m.notes.split("\n")) if (l.trim()) noted.add(l); };
function asStored(m) {
  if (m !== meeting) return toStore(m, [], userNotes(m));
  keepLines(m); const gone = goneLines(noted, m.notes);
  if (gone.length && gone.join("\n") !== elsewhere) {
    elsewhere = gone.join("\n"); store.forgetLinesInDamaged(m.id, gone);
    const hit = repeats(gone, [transcriptText(m.segments), m.attendees?.join(" "), m.notes].join("\n")), left = dropAnswers(globalChat, hit);
    if (left.length !== globalChat.length) { globalChat = left; store.saveGlobalChat(globalChat); if (askScope === "all") renderChat(); }
  }
  return toStore(m, noted, userNotes(m));
}

/** Another tab changed this note: show its changes here, without moving the cursor or the page. */
function showChanges() {
  const at = editor.selectionStart, line = editor.value.slice(0, at).split("\n").at(-1);
  if (editor.value !== meeting.notes) {
    editor.value = meeting.notes; renderBackdrop();
    if (document.activeElement === editor) { const row = meeting.notes.lastIndexOf(line, at + line.length); const to = line && row >= 0 ? row + line.length : Math.min(at, meeting.notes.length); editor.setSelectionRange(to, to); }
  }
  if (document.activeElement !== $("title")) setTitle(meeting.title);
  renderMeta(); renderTranscript(); renderChat();
  if (!typing) renderEnhanced();
  renderStatus();
}
window.addEventListener("storage", (e) => {
  if (e.key === store.GLOBAL_CHAT) { globalChat = store.loadGlobalChat(); if (askScope === "all") renderChat(); return; }
  if (e.key !== store.MEETINGS && e.key !== null) return;
  const stored = store.loadMeetings().find((m) => m.id === meeting.id);
  const cuts = JSON.stringify(meeting.cuts || []);
  if (stored) { if (store.catchUpWith(meeting, stored)) showChanges(); if (JSON.stringify(meeting.cuts || []) !== cuts) { forgetMade(); loadMeetingAudio(); } }
  else if (store.forgotten(meeting.id) && !savePending && !session && !busy) { switchTo(newMeeting()); if (!atHome()) showHome(); toast("That note was deleted in another tab."); }
  if (atHome()) renderLibrary();
  scheduleActionsCount();
});

/** Switching meetings is only safe when nothing is recording or streaming into the current one. */
function canSwitch() {
  if (session) { toast("Stop the recording first."); return false; }
  if (busy) { toast("One moment, still working (tap the label above the bar to stop it)."); return false; }
  flushSave();
  return true;
}
function switchTo(m) { meeting = m; loadIntoUI(); }

// ---------------- home and note views ----------------

const atHome = () => document.body.dataset.view === "home";
const isWide = () => matchMedia("(min-width: 1100px)").matches;

/** Show the open note. Each note has its own address (#note=…), so Back and reload do what you'd expect. */
function showNote({ push = true } = {}) {
  const changed = atHome();
  document.body.dataset.view = "note"; $("library").hidden = true;
  const hash = `#note=${meeting.id}`;
  if (location.hash !== hash) history[push ? "pushState" : "replaceState"](null, "", hash);
  if (changed) { closePanel(); if (askScope !== "meeting") setAskScope("meeting"); scrollTo(0, 0); }
  sizeTitle(); renderStatus();
}

function showHome({ push = true } = {}) {
  flushSave();
  document.body.dataset.view = "home"; $("library").hidden = false;
  if (push && location.hash) history.pushState(null, "", location.pathname + location.search);
  closePanel(); $("people").hidden = true; $("actions").hidden = true;
  if (askScope !== "all") setAskScope("all");
  renderLibrary(); renderStatus(); scrollTo(0, 0);
  leaveExample();
}

/** Follow the address: a note we have, or home. */
function route() {
  const id = location.hash.match(/^#note=(.+)$/)?.[1];
  if (id && id !== meeting.id && !session && !busy) { const m = store.loadMeetings().find((x) => x.id === id); if (m) { flushSave(); store.opened(m); switchTo({ ...newMeeting(), ...m }); } }
  if (id && id === meeting.id) showNote({ push: false }); else showHome({ push: false });
}
window.addEventListener("popstate", route);

function openPanel() { $("panel").hidden = false; document.body.classList.add("panel-open"); $("btn-panel").setAttribute("aria-expanded", "true"); }
function closePanel() { $("panel").hidden = true; document.body.classList.remove("panel-open"); $("btn-panel").setAttribute("aria-expanded", "false"); }

/** Grow the title box to fit, so long titles wrap instead of being cut off. */
function sizeTitle() { const el = $("title"); el.style.height = "auto"; if (el.scrollHeight) el.style.height = `${el.scrollHeight}px`; }
function setTitle(v) { $("title").value = v; sizeTitle(); }

// ---------------- UI helpers ----------------

let toastTimer = null;
function toast(msg, isError = false, ms = 4200, action = null) {
  const t = $("toast");
  t.replaceChildren(msg, action ? h("button", { class: "link", onclick: () => { t.hidden = true; action.run(); } }, action.label) : ""); t.className = "toast" + (isError ? " error" : ""); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function banner(content, kind = "") {
  const b = $("banner");
  if (!content) { b.hidden = true; return; }
  b.replaceChildren(...(Array.isArray(content) ? content : [content])); b.className = "banner " + kind; b.hidden = false;
}

function setBusy(label) {
  busy = label;
  currentAbort = label ? new AbortController() : null;   // every AI job can be stopped (Esc, or tap the pill)
  for (const id of ["btn-enhance", "btn-fill", "btn-catchup"]) $(id).disabled = !!label;
  renderStatus();
}

/** False (with a hint) if an AI job is already running — so clicks never silently do nothing. */
function notBusy() {
  if (!busy) return true;
  toast(`${busy.replace(/…$/, "")}: wait for it to finish, or tap the label to stop it.`);
  return false;
}

/** Stop the running AI job. */
function stopAI() { if (currentAbort) currentAbort.abort(); }

function errorText(e) {
  if (e?.name === "AbortError") return "Stopped.";
  if (e instanceof LLMError) return e.message;
  if (e instanceof TypeError && /fetch|network/i.test(e.message)) return "Network error — check your connection (or the provider may not allow browser requests).";
  return e?.message || String(e);
}

function showTab(name) {
  for (const t of document.querySelectorAll("[data-tab]")) t.classList.toggle("active", t.dataset.tab === name);
  $("body-mine").hidden = name !== "mine";
  $("body-enhanced").hidden = name !== "enhanced";
}

/** Open the side panel on the transcript or on Ask. */
function showSide(name) {
  for (const t of document.querySelectorAll("[data-side]")) t.classList.toggle("active", t.dataset.side === name);
  $("body-transcript").hidden = name !== "transcript";
  $("body-ask").hidden = name !== "ask";
  openPanel();
}

/** What the full notes were made from, to tell whether they're out of date. */
const madeFrom = () => fromMark(meeting.segments.length, userNotes());

function renderStatus() {
  const note = !atHome(), live = !!session && (session.state === "recording" || session.state === "paused"), paused = session?.state === "paused";
  const talk = meeting.segments.length > 0, written = !!meeting.enhanced;
  const pill = $("status-pill");
  pill.hidden = !busy; pill.className = "pill busy"; pill.title = "Stop";
  if (busy) pill.replaceChildren(busy, h("b", {}, "Stop"));
  document.body.classList.toggle("recording", live && !paused);
  $("btn-record").hidden = live || !note;
  $("btn-call").hidden = live || !note || !canRecordCalls();
  const retry = !!meeting.unfinished && !written && !live && !busy && note && audioParts.some((p) => p.offset === meeting.unfinished.offset);
  $("retry-bar").hidden = !retry;
  $("retry-label").textContent = meeting.segments.length > (meeting.unfinished?.from ?? 0) ? "Some words are missing. The recording is saved." : "No words were picked up. The recording is saved.";
  $("record-label").textContent = talk ? "Continue" : "Record";
  for (const id of ["live", "btn-pause", "btn-stop"]) $(id).hidden = !live;
  $("example-bar").hidden = !live || session.engine !== "sample" || !note;
  setIcon("btn-pause", paused ? "mic" : "pause", paused ? "Resume" : "Pause");
  $("btn-panel").hidden = !note;
  // The button to write (or refresh) the full notes only shows when there's something new to write from.
  const stale = written && meeting.enhanced.from != null && meeting.enhanced.from !== madeFrom();
  $("btn-enhance").hidden = !note || live || !!busy || !(talk || (!onDevice() && userNotes().trim())) || (written && !stale);
  $("enhance-label").textContent = written ? "Update full notes" : "Write full notes";
  $("note-tabs").hidden = !written; $("share-menu").hidden = !written; $("btn-rewrite").hidden = !written;
  const bar = canTellApart(); $("voices-bar").hidden = !bar;
  if (bar) $("voices-text").textContent = `More than one person talking? Their lines can be told apart by sound, on this device (${VOICE_MODELS.download} to download, once).`;
  $("template-chip").hidden = !talk && !written; if (talk || written || live) $("met-before").hidden = true; $("btn-ics").hidden = talk || written || live || meeting.calendar?.start != null;
  $("btn-catchup").hidden = !talk;
  for (const id of ["btn-fill", "btn-fixword", "btn-cut"]) $(id).hidden = !talk || (id === "btn-cut" && (live || !!busy));
  if (cutting && (live || busy || !note)) stopPicking();
  renderTicker();
}

/** While recording, the last words heard, so you can see it's working without opening the transcript. */
function renderTicker() {
  const live = session && !atHome();
  const words = live ? $("interim").textContent || meeting.segments.at(-1)?.text || (session.state === "recording" ? "Listening…" : "") : "";
  $("ticker").textContent = words; $("ticker").hidden = !words;
  $("consent-strip").hidden = !live || session.engine === "sample" || !!settings.consentSkip || !session.remind;
}

function setupBanner() {
  if (settings.engine === "browser" && !browserSpeechSupported() && typeof Worker === "undefined") {
    banner([h("span", {}, "This browser can't transcribe live speech (Firefox doesn't have it). Use Chrome, Edge or Safari, or pick Deepgram/OpenAI transcription in Settings. The sample meetings work everywhere."),
      h("button", { class: "btn", onclick: () => openSettings() }, "Settings")], "warn");
  } else banner(null);
}

// ---------------- editor (my notes) ----------------

const editor = $("editor");
const backdrop = $("editor-backdrop");

function renderBackdrop() {
  const ai = new Set(meeting.aiLines.map((l) => l.trim()));
  const frag = document.createDocumentFragment();
  editor.value.split("\n").forEach((line, i, arr) => {
    const t = line.trim();
    if (t && (ai.has(t) || pendingAiLines.has(t))) {
      const lead = line.match(/^\s*/)[0];
      frag.append(lead, h("mark", { class: pendingAiLines.has(t) ? "pending" : "" }, line.slice(lead.length)));
    } else frag.append(line);
    if (i < arr.length - 1) frag.append("\n");
  });
  frag.append("\n");
  backdrop.replaceChildren(frag);
  backdrop.scrollTop = editor.scrollTop;
}

editor.addEventListener("input", () => {
  meeting.notes = editor.value;
  // An AI line the user edits becomes theirs (it no longer matches, so it's treated as their note).
  const present = new Set(editor.value.split("\n").map((l) => l.trim()));
  meeting.aiLines = meeting.aiLines.filter((l) => present.has(l.trim()));
  renderBackdrop(); save(); renderStatus();
});
editor.addEventListener("blur", () => { if (document.activeElement !== editor) settleTyped(); });      // done typing, not just another window in front
editor.addEventListener("scroll", () => { backdrop.scrollTop = editor.scrollTop; });
editor.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") { e.preventDefault(); fillAtCursor(); }
  // Keep bullet lists going on Enter
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    const pos = editor.selectionStart;
    const lineStart = editor.value.lastIndexOf("\n", pos - 1) + 1;
    const line = editor.value.slice(lineStart, pos);
    const m = line.match(/^(\s*)([-*•])\s+(.*)$/);
    if (m) {
      e.preventDefault();
      if (!m[3].trim()) { editor.setRangeText("", lineStart, pos, "end"); }
      else editor.setRangeText(`\n${m[1]}${m[2]} `, pos, editor.selectionEnd, "end");
      editor.dispatchEvent(new Event("input"));
    }
  }
});

/** The user's notes without unedited AI-inserted lines (those aren't theirs). */
function userNotes(m = meeting) {
  const ai = new Set(m.aiLines.map((l) => l.trim()));
  return m.notes.split("\n").filter((l) => !ai.has(l.trim()) || !l.trim()).join("\n");
}

/** ⌘J: fill the heading (or expand the line) at the cursor from the transcript. */
async function fillAtCursor() {
  if (!notBusy()) return;
  if (!meeting.segments.length) { toast("Nothing to fill from yet. Record first."); return; }
  showTab("mine");
  const text = editor.value;
  const pos = editor.selectionStart;
  const lineStart = text.lastIndexOf("\n", pos - 1) + 1;
  let lineEnd = text.indexOf("\n", pos); if (lineEnd < 0) lineEnd = text.length;
  const line = text.slice(lineStart, lineEnd);
  if (!line.trim()) { toast("Put your cursor on a heading (like “## Budget”) or a line, then press ⌘J."); return; }
  const isHeading = /^\s*#/.test(line);
  // Insert after the whole section for a heading, or right under the line otherwise.
  let insertAt = lineEnd;
  if (isHeading) {
    const rest = text.slice(lineEnd);
    const next = rest.search(/\n\s*#/);
    insertAt = next < 0 ? text.length : lineEnd + next;
    while (insertAt > lineEnd && text[insertAt - 1] === "\n") insertAt--;
  }
  const indent = isHeading ? "" : line.match(/^\s*/)[0] + (/^\s*[-*•]/.test(line) ? "  " : "");
  const target = line.trim();
  const placeholder = `${indent}- filling in “${target.replace(/^#+\s*/, "").slice(0, 40)}”…`;
  editor.setRangeText("\n" + placeholder, insertAt, insertAt, "preserve");
  pendingAiLines.add(placeholder.trim()); renderBackdrop();
  setBusy("Filling in…");
  try {
    const res = await generate(aiConfig(), {
      system: PROMPTS.fill, segments: meeting.segments, effort: "low", maxTokens: 8000, signal: currentAbort.signal, task: deviceTask("fill", { target, exclude: meeting.notes.split("\n").filter((l) => l.trim() !== target) }),
      userText: `<user_notes>\n${escapeXml(userNotes().trim() || "(empty)")}\n</user_notes>\n\n<target>\n${escapeXml(target)}\n</target>\n\nWrite the bullets for <target> now.`,
    });
    const bullets = res.lines.map((l) => l.text.trim()).filter(Boolean)
      .map((t) => t.replace(/^[-*•]\s*/, "").replace(/^\[(ai|noted)\]\s*/i, "").replace(/^[-*•]\s*/, ""))
      .filter((t) => t && !/^nothing noted/i.test(t));
    const v = editor.value;
    const at = v.indexOf("\n" + placeholder);
    if (at < 0) return; // user deleted the placeholder
    if (!bullets.length) {
      editor.setRangeText("", at, at + placeholder.length + 1, "preserve");
      toast(res.truncated ? "The AI ran out of room before answering — try again, or pick a different model." : `Nothing about “${target.replace(/^#+\s*/, "")}” in the transcript yet.`, res.truncated);
    } else {
      const lines = bullets.map((b) => `${indent}- ${b}`);
      editor.setRangeText("\n" + lines.join("\n"), at, at + placeholder.length + 1, "preserve");
      meeting.aiLines.push(...lines.map((l) => l.trim()));
    }
  } catch (e) {
    const v = editor.value; const at = v.indexOf("\n" + placeholder);
    if (at >= 0) editor.setRangeText("", at, at + placeholder.length + 1, "preserve");
    toast(errorText(e), true);
  } finally {
    pendingAiLines.delete(placeholder.trim());
    meeting.notes = editor.value; renderBackdrop(); save(); setBusy(null);
  }
}

// ---------------- transcript ----------------

function addSegment(seg) {
  const s = { idx: meeting.segments.length, start: seg.start, end: seg.end, speaker: seg.speaker || null, text: seg.text };
  meeting.segments.push(s);
  appendSegmentEl(s);
  if (s.start == null || s.start < 180) autoTemplate();   // the first minutes help pick a template
  $("transcript-empty").hidden = true;
  save(); renderTicker();
}

/** For voices told apart by sound, which can be wrong: give this line to someone else, or change a name everywhere. */
function whoPicker(s) {
  const all = [...new Set(meeting.segments.map((x) => x.speaker).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const sel = h("select", { class: `spk${s.speaker ? "" : " unsure"}`, "aria-label": "Who said this", title: s.speaker ? "Give this line to someone else, or change the name everywhere" : "It wasn't clear who said this. Pick someone if you know", onclick: (e) => e.stopPropagation() },
    h("option", { value: "" }, "Who?"), ...all.map((n) => h("option", { value: n }, n)), s.speaker ? h("option", { value: "\u0000" }, `Rename ${s.speaker} everywhere…`) : null);
  sel.value = s.speaker || "";
  sel.onchange = () => {
    if (editBlocked()) { sel.value = s.speaker || ""; return; }
    if (sel.value === "\u0000") { sel.value = s.speaker; renameSpeaker(s.speaker); return; }
    s.speaker = sel.value || null; if (meeting.enhanced) meeting.enhanced.from = "";     // the notes can be brought up to date
    save(); renderTranscript(); renderStatus();
  };
  return sel;
}

/** Offered for a recording of a few people in one room, on a computer. */
const canTellApart = () => !session && !busy && !isPhone() && typeof Worker !== "undefined" && audioParts.length > 0 && !meeting.voices && meeting.segments.length >= 8 && (meeting.duration || 0) >= 60 && !meeting.segments.some((s) => s.speaker);
async function tellVoicesApart() {
  if (!notBusy() || !canTellApart()) return;
  finishCut();
  const m = meeting; setBusy("Telling voices apart…");
  const signal = currentAbort.signal;
  try {
    showProgress("Opening the recording…", 0);
    const parts = [];
    for (const p of audioParts) { tooBig(p.blob); parts.push({ offset: p.offset, samples: (await decodeTo16k(p.blob)).samples }); }
    const { who, count } = await voices.tellApart(parts, m.segments, { signal, onDownload: (p) => showProgress(`Getting ready, one time only: ${Math.round(p * 100)}%`, p), onProgress: (p) => showProgress("Listening to who's talking, on this device…", p) });
    m.voices = true;
    if (count < 2) { toast("Only one voice stands out, so nothing was labelled."); return; }
    const order = [...new Set(who.filter((x) => x != null))], unsure = who.filter((x) => x == null).length;
    who.forEach((x, i) => { m.segments[i].speaker = x == null ? null : `Speaker ${order.indexOf(x) + 1}`; });
    if (m.enhanced) m.enhanced.from = "";                      // offers to write the notes again with who said what
    renderTranscript();
    toast(`${order.length} voices. Tap a name to change it.${unsure ? ` ${unsure} ${unsure === 1 ? "line has" : "lines have"} no name, because it wasn't clear.` : ""}`, false, 9000, { label: "Undo", run: () => { if (m !== meeting || busy) { toast("Open that note first."); return; } for (const s of m.segments) s.speaker = null; delete m.voices; save(); renderTranscript(); renderStatus(); } });
  } catch (e) { if (e.name !== "AbortError") toast(errorText(e), true, 9000); }
  finally { $("interim").textContent = ""; setBusy(null); save(); renderStatus(); }
}
$("btn-voices").onclick = tellVoicesApart;

function segmentEl(s) {
  return h("div", { class: "seg", id: `seg-${s.idx}`, title: "Play from here", onclick: () => playAt(s.start, s.idx) },
    h("span", { class: "ts" }, shortTs(s.start)),
    meeting.voices ? whoPicker(s) : s.speaker ? h("button", { class: "spk", title: Object.values(meeting.named || {}).includes(s.speaker) ? `“${s.speaker}” was worked out from what people called each other. Tap to change it everywhere` : `Rename “${s.speaker}” everywhere`, onclick: (e) => { e.stopPropagation(); renameSpeaker(s.speaker); } }, s.speaker + ":") : null,
    h("span", { class: "seg-text" }, s.text),
    s.edited ? h("span", { class: "edited", title: "You corrected this line" }, " (edited)") : null,
    h("button", { class: "seg-edit", title: "Correct this line", "aria-label": "Correct this line", onclick: (e) => { e.stopPropagation(); editSegment(s); } }, "✎"));
}

const editBlocked = () => { if (session || busy) { toast("Edit the transcript once the recording / AI has finished."); return true; } return false; };

/** Correct one transcript line in place: Enter (or leaving the box) saves, Esc cancels. */
function editSegment(s) {
  if (editBlocked()) return;
  const el = $(`seg-${s.idx}`);
  if (!el || el.querySelector("textarea")) return;
  const box = h("textarea", { class: "seg-input", rows: "2", "aria-label": "Transcript line" });
  box.value = s.text;
  let done = false;
  const finish = (keep) => {
    if (done) return; done = true;
    const v = box.value.replace(/\s+/g, " ").trim();
    if (keep && v !== s.text.trim()) {
      // Lines can't be deleted: AI-note citations point at lines by position, so removing one would shift them.
      if (!v) toast("The line was kept. To take it out with its sound:", false, 8000, { label: "Delete this line…", run: () => startPicking(s.idx) });
      else { s.text = v; s.edited = true; save(); }
    }
    renderTranscript();
  };
  box.addEventListener("click", (e) => e.stopPropagation());
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); finish(false); }
  });
  box.addEventListener("blur", () => finish(true));
  el.querySelector(".seg-text").replaceWith(box);
  el.querySelector(".seg-edit")?.remove();
  box.focus(); box.setSelectionRange(box.value.length, box.value.length);
}

// ---------------- delete part of the transcript, with its sound ----------------

const UNDO_SECONDS = 30;
let cutting = null;                                          // {from, to}: the lines picked, while picking
let undoCut = null;                                          // what Undo needs, in this page's memory only, for a short time

const picked = () => { if (cutting?.from == null) return []; const [a, b] = [cutting.from, cutting.to].sort((x, y) => x - y); return meeting.segments.slice(a, b + 1).map((s) => s.idx); };
function startPicking(idx = null) {
  $("more-menu").open = false;
  if (editBlocked() || !meeting.segments.length) return;
  cutting = { from: idx, to: idx }; showSide("transcript"); $("transcript").classList.add("picking"); showPicked();
  const el = idx != null ? $(`seg-${idx}`) : document.querySelector(".seg"); el?.focus(); el?.scrollIntoView({ block: "nearest" });
}
function stopPicking() { cutting = null; $("cut-bar").hidden = true; $("transcript").classList.remove("picking"); document.querySelectorAll(".seg").forEach((el) => { el.classList.remove("cutting"); for (const a of ["tabindex", "role", "aria-pressed"]) el.removeAttribute(a); }); }
function showPicked() {
  const on = new Set(picked()), n = on.size;
  for (const s of meeting.segments) { const el = $(`seg-${s.idx}`); if (!el) continue; el.classList.toggle("cutting", on.has(s.idx)); el.tabIndex = 0; el.setAttribute("role", "button"); el.setAttribute("aria-pressed", String(on.has(s.idx))); }
  $("cut-bar").hidden = false; $("cut-go").disabled = !n;
  $("cut-go").textContent = n ? `Delete ${n === 1 ? "1 line" : `${n} lines`}…` : "Delete…";
  $("cut-text").textContent = !n ? "Tap the first line to delete." : n === 1 ? "Tap the last line too, if there's more." : "Tap a line to start again.";
}
function pick(el) {
  const i = Number(el.id.slice(4));
  cutting = cutting.from == null || cutting.from !== cutting.to ? { from: i, to: i } : { from: cutting.from, to: i };
  showPicked();
}
$("transcript").addEventListener("click", (e) => { const el = cutting && e.target.closest(".seg"); if (!cutting) return; e.stopPropagation(); e.preventDefault(); if (el) pick(el); }, true);
$("transcript").addEventListener("keydown", (e) => { if (cutting && (e.key === "Enter" || e.key === " ") && e.target.matches(".seg")) { e.preventDefault(); e.stopPropagation(); pick(e.target); } });
$("btn-cut").onclick = () => startPicking();
$("cut-cancel").onclick = stopPicking;

/** Say exactly what goes, what can't be reached, and let them choose about their own words. */
$("cut-go").onclick = () => {
  const ids = picked(); if (!ids.length || editBlocked()) return;
  settleTyped({ ask: false }); flushSave();
  const gone = new Set(ids), m = meeting, lines = ids.map((i) => m.segments[i]), own = ownWords(m, gone), chosen = () => own.filter((_, k) => $(`cut-own-${k}`).checked), sound = audioParts.length > 0;
  const say = () => {
    const { count } = cutLines(m, gone, chosen()), also = [count.lines && `${count.lines} ${count.lines === 1 ? "line" : "lines"} of the full notes`, count.actions && `${count.actions} ${count.actions === 1 ? "to-do" : "to-dos"}`, count.answers && `${count.answers} ${count.answers === 1 ? "answer" : "answers"} in Ask`, globalChat.length && "the answers in “All notes” (they don't say where each came from)", (m.enhancedPrev || []).length && "the same things in earlier versions of the notes"].filter(Boolean);
    $("cut-what").textContent = `${sound ? "The words and their sound are deleted, with up to a few seconds on either side, because line times aren't exact. The rest of the recording is saved again at speech quality." : "These words are deleted."}${also.length ? ` Also deleted: ${also.length > 1 ? `${also.slice(0, -1).join(", ")} and ${also.at(-1)}` : also[0]}.` : ""}`;
  };
  $("cut-heading").textContent = ids.length === 1 ? "Delete this line?" : `Delete these ${ids.length} lines?`;
  $("cut-quote").replaceChildren(...lines.map((s) => h("p", {}, h("span", { class: "ts" }, `${shortTs(s.start)} `), s.speaker ? h("b", {}, `${s.speaker}: `) : null, s.text)));
  $("cut-own").hidden = !own.length;
  $("cut-own-list").replaceChildren(...own.map((x, k) => h("label", { class: "check" }, h("input", { type: "checkbox", id: `cut-own-${k}`, checked: x.on, onchange: say }), h("span", {}, `${x.where === "title" ? "The title: " : ""}“${x.text}”`))));
  const outside = [/^upload/.test(m.engine || "") && "the file you uploaded", "backups you already made", "anything you already shared or copied", (["browser", "deepgram", "openai"].includes(m.engine) || /^upload:(?:deepgram|openai)/.test(m.engine || "") || (m.enhanced && !["device", "mock", "shared"].includes(m.enhanced.provider))) && "what a speech or AI service was sent"].filter(Boolean);
  $("cut-copies").textContent = `This can't reach ${outside.slice(0, -1).join(", ")} or ${outside.at(-1)}.`;
  $("cut-warning").textContent = `You can undo it for ${UNDO_SECONDS} seconds, as long as this page stays open. After that it can't be brought back.`;
  $("cut-yes").textContent = "Delete"; let mode = "";
  say();
  $("cut-form").onsubmit = async (e) => {
    e.preventDefault(); if (busy || $("cut-yes").disabled) return;
    $("cut-yes").disabled = $("cut-close").disabled = true; $("cut-yes").textContent = "Deleting…";
    const problem = await deletePart(gone, chosen(), mode);
    $("cut-yes").disabled = $("cut-close").disabled = false; $("cut-yes").textContent = "Delete";
    if (!problem) { $("cut-dialog").close(); return; }
    $("cut-warning").textContent = problem.text; if (problem.offer) { mode = problem.offer; $("cut-yes").textContent = mode === "words" ? "Delete the words only" : "Delete it with the whole recording"; }
  };
  $("cut-dialog").showModal();
};
$("cut-close").onclick = () => $("cut-dialog").close();
$("cut-dialog").addEventListener("cancel", (e) => { if ($("cut-yes").disabled) e.preventDefault(); });
$("cut-dialog").addEventListener("close", () => { for (const id of ["cut-quote", "cut-own-list"]) $(id).replaceChildren(); });

/** Things this page still holds that were made from a note: undo steps, copies for sharing, the catch-up card. */
function forgetMade() { outSeen.clear(); past.length = ahead.length = 0; typing = null; later = null; lastShort = lastIcs = ""; lastMailto = null; sharing = null; $("catchup").hidden = true; $("catchup").replaceChildren(); $("popover").replaceChildren(); hidePopover(); $("ticker").textContent = ""; }

/** `mode`: "recording" deletes all of the sound, "words" none. The sound goes first. If that can't be done nothing is deleted, and the problem comes back as {text, offer}. */
async function deletePart(gone, own, mode = "") {
  const m = meeting, id = m.id, spans = soundSpans(m.segments, gone), noSound = mode === "recording"; let old = null;
  finishCut(); audio.pause(); setBusy("Deleting…");
  try {
    let stored;
    try { stored = await store.loadAudio(id); } catch { if (mode !== "words") return { text: "This browser's storage didn't answer, so the sound can't be deleted right now. Nothing was changed. Close this and try again, or delete only the words; a recording of them may then still be kept here.", offer: "words" }; }
    const parts = !stored ? [] : stored instanceof Blob ? [{ offset: 0, blob: stored }] : stored;
    if (parts.length) {
      try {
        if (!noSound) for (const p of parts) if (p.blob.type !== "audio/wav") tooBig(p.blob);
        const fresh = noSound ? [] : await silenceParts(parts, spans);
        old = await Promise.all(parts.map(async (p) => ({ ...p, blob: p.blob.size > 300e6 ? p.blob : new Blob([await p.blob.arrayBuffer()], { type: p.blob.type }) })));
        if (fresh.length) await store.saveAudio(id, fresh); else await store.deleteAudio(id);
      } catch { return noSound ? { text: "This browser's storage didn't answer, so the recording couldn't be deleted. Nothing was changed. Try again." } : { text: "The sound of this part couldn't be cut out of the recording (it may be too long, or this browser is short of space). Nothing was deleted yet. You can delete these lines together with the whole recording.", offer: "recording" }; }
    }
    const before = structuredClone(m), fresh = m.enhanced?.from === madeFrom(), { meeting: next, texts } = cutLines(m, gone, own), chat = globalChat;
    for (const k of Object.keys(m)) if (!(k in next)) delete m[k];
    Object.assign(m, next); if (fresh && m.enhanced) m.enhanced.from = madeFrom(); savePending = null;      // they're up to date: no need to offer writing them again
    const saved = store.saveOpen(m, asStored);
    if (!saved.ok) toast("Browser storage is full, so this couldn't be saved. Delete an old note and try again.", true, 9000);
    globalChat = []; store.saveGlobalChat(globalChat);
    const damaged = store.forgetInDamaged(id, texts);
    forgetMade();
    undoCut = { id, before, after: structuredClone(m), parts: old, chat, damaged, timer: setTimeout(() => finishCut(true), UNDO_SECONDS * 1000) };
    stopPicking(); loadAfterCut();
    const from = Math.max(0, spans[0][0] - 2), n = gone.size;
    banner([h("span", {}, `${n === 1 ? "1 line" : `${n} lines`} deleted${old ? (noSound ? ", with the whole recording" : ", with the sound") : mode === "words" ? ". A recording of it may still be kept here" : ""}. You have ${UNDO_SECONDS} seconds to undo it.`), old && !noSound ? h("button", { class: "btn", onclick: () => playAt(from) }, "Listen") : null, h("button", { class: "btn primary", onclick: undoLastCut }, "Undo")].filter(Boolean), "cut");
    return null;
  } catch (e) { return { text: errorText(e) }; }
  finally { setBusy(null); }
}
function loadAfterCut() { setTitle(meeting.title); editor.value = meeting.notes; renderBackdrop(); renderMeta(); renderTranscript(); renderEnhanced(); renderChat(); if (!meeting.enhanced) showTab("mine"); loadMeetingAudio(); renderLibrary(); scheduleActionsCount(); renderStatus(); }

/** From here on it can't be brought back: nothing of it is left, in storage or in this page. */
function finishCut(say = false) {
  if (!undoCut) return;
  clearTimeout(undoCut.timer); undoCut = null;
  if ($("banner").classList.contains("cut")) banner(null);
  if (say) toast("That part is gone for good.");
}
window.addEventListener("pagehide", () => finishCut());

async function undoLastCut() {
  const u = undoCut; if (!u) return;
  if (busy) { toast("One moment, still working."); return; }
  clearTimeout(u.timer); undoCut = null; banner(null); flushSave();
  const now = store.loadMeetings().find((x) => x.id === u.id); if (!now) { toast("That note is gone, so there's nothing to put back.", true); return; }
  if (u.parts) try { await store.saveAudio(u.id, u.parts); } catch { undoCut = u; u.timer = setTimeout(() => finishCut(true), UNDO_SECONDS * 1000); toast("The sound couldn't be put back. Try Undo again.", true); banner([h("span", {}, "Part of the transcript is deleted."), h("button", { class: "btn primary", onclick: undoLastCut }, "Undo")], "cut"); return; }
  // What they typed or changed since then stays.
  const back = { ...u.before, notes: mergeLines(u.after.notes, u.before.notes, now.notes) }, same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  for (const k of ["title", "attendees", "folder", "calendar"]) if (!same(now[k], u.after[k])) back[k] = now[k];
  store.patchMeeting(u.id, (x) => { for (const k of Object.keys(x)) delete x[k]; Object.assign(x, back); });
  store.putDamaged(u.damaged); globalChat = [...u.chat, ...globalChat]; store.saveGlobalChat(globalChat);
  if (meeting.id === u.id) { const saved = store.loadMeetings().find((x) => x.id === u.id); store.opened(saved); for (const k of Object.keys(meeting)) delete meeting[k]; Object.assign(meeting, newMeeting(), saved); forgetMade(); loadAfterCut(); } else renderLibrary();
  toast("Everything is back.");
}

/** Whole-word, case-insensitive pattern (also for accented / non-Latin words; \b only knows ASCII). */
const wordPattern = (w) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu");

/** Replace a misheard word everywhere in this meeting (transcript, AI notes, chat); offer to remember the spelling. */
function fixWord(from, to) {
  if (editBlocked()) return 0;
  from = (from ?? prompt("Which word or name was misheard? (as it appears in the transcript)") ?? "").trim();
  if (!from) return 0;
  to = (to ?? prompt(`Replace “${from}” with:`, from) ?? "").trim();
  if (!to || to === from) return 0;
  const re = wordPattern(from);
  let n = 0;
  for (const s of meeting.segments) { const t = s.text.replace(re, () => { n++; return to; }); if (t !== s.text) { s.text = t; s.edited = true; } }
  if (!n) { toast(`“${from}” isn't in this transcript.`); return 0; }
  if (meeting.enhanced) for (const l of meeting.enhanced.lines) if (l.body) l.body = l.body.replace(re, to);
  for (const m of meeting.chat) { m.text = m.text.replace(re, to); for (const l of m.lines || []) l.text = l.text.replace(re, to); }
  renderTranscript(); renderEnhanced(); renderChat(); save();
  const vocab = parseVocab(settings.vocabulary);
  if (!vocab.some((v) => v.toLowerCase() === to.toLowerCase()) && confirm(`Fixed ${n} place${n === 1 ? "" : "s"}. Add “${to}” to Words to get right, so it's spelled right next time?`)) {
    settings.vocabulary = [...vocab, to].join(", "); store.saveSettings(settings);
    toast(`Added “${to}” to Words to get right.`);
  } else toast(`Fixed ${n} place${n === 1 ? "" : "s"}.`);
  return n;
}
$("btn-fixword").onclick = () => fixWord();

/** The notes say "Priya" when it's clear who Speaker 1 is, so the transcript beside them should too. A name is tried once: one you change stays changed. */
function nameSpeakers() {
  const named = meeting.named || {}, taken = new Set(meeting.segments.map((s) => s.speaker));
  for (const [label, name] of inferSpeakers(meeting.segments, meeting.attendees || [])) {
    if (named[label] || taken.has(name)) continue;
    named[label] = name; meeting.named = named;
    for (const s of meeting.segments) if (s.speaker === label) s.speaker = name;
  }
  if (meeting.named) renderTranscript();
}

/** Rename a speaker in the transcript and in the enhanced notes (e.g. "Speaker 2" → "Priya"). */
function renameSpeaker(from) {
  if (session || busy) { toast("Rename speakers once the recording / AI has finished."); return; }
  const to = (prompt(`Who is “${from}”? This renames them everywhere in this meeting.`, from) || "").trim().slice(0, 60);
  if (!to || to === from) return;
  if (meeting.segments.some((x) => x.speaker === to) && !confirm(`“${to}” is already a speaker. Merge “${from}” into them?`)) return;
  for (const x of meeting.segments) if (x.speaker === from) x.speaker = to;
  // Whole-name matches, also for names with accents or non-Latin letters (\b only knows ASCII).
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu");
  if (meeting.enhanced) for (const l of meeting.enhanced.lines) if (l.body) l.body = l.body.replace(re, to);
  for (const m of meeting.chat) { m.text = m.text.replace(re, to); for (const l of m.lines || []) l.text = l.text.replace(re, to); }
  renderTranscript(); renderEnhanced(); renderChat(); save();
  toast(`Renamed “${from}” to “${to}”.`);
}

function appendSegmentEl(s) {
  const box = $("transcript");
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.append(segmentEl(s));
  if (atBottom) box.scrollTop = box.scrollHeight;
}

function renderTranscript() {
  const cuts = (meeting.cuts || []).map((c) => Math.min(...c.lines.map((k) => parseFloat(k)))).sort((a, b) => a - b), rows = [];
  const mark = () => { cuts.shift(); if (rows.at(-1)?.className !== "seg-cut") rows.push(h("div", { class: "seg-cut" }, "Part deleted")); };
  for (const s of meeting.segments) { while (cuts.length && cuts[0] <= s.start) mark(); rows.push(segmentEl(s)); }
  while (cuts.length) mark();
  $("transcript").replaceChildren(...rows); if (cutting) showPicked();
  $("transcript-empty").hidden = meeting.segments.length > 0;
  $("interim").textContent = "";
}

function highlightSegment(idx) {
  document.querySelectorAll(".seg.hl").forEach((el) => el.classList.remove("hl"));
  const el = $(`seg-${idx}`);
  if (el) { showSide("transcript"); el.classList.add("hl"); el.scrollIntoView({ block: "center", behavior: "smooth" }); }
}

// ---------------- audio playback ----------------

const audio = $("audio");
let audioParts = [];      // [{offset, blob}] — one per recording session
let partIndex = -1;

/** Stored audio is a list of parts; older saves were a single Blob. */
async function loadAudioParts(id) {
  const v = await store.loadAudio(id).catch(() => null);
  if (!v) return [];
  return v instanceof Blob ? [{ offset: 0, blob: v }] : v;
}

function usePart(i) {
  if (i === partIndex) return;
  if (audioURL) { URL.revokeObjectURL(audioURL); audioURL = null; }
  partIndex = i;
  audioURL = URL.createObjectURL(audioParts[i].blob);
  audio.src = audioURL;
  updateSeekMax();
}

/** Chrome's recorded WebM files report duration = Infinity, so fall back to the meeting timeline. */
function partLength(i) {
  if (isFinite(audio.duration) && audio.duration > 0) return audio.duration;
  const p = audioParts[i]; if (!p) return 1;
  const next = audioParts[i + 1]?.offset ?? meeting.duration ?? 0;
  return Math.max(1, next - p.offset);
}
function updateSeekMax() { $("seek").max = partLength(partIndex); }

async function loadMeetingAudio() {
  const id = meeting.id;
  audio.pause();
  if (audioURL) { URL.revokeObjectURL(audioURL); audioURL = null; }
  audio.removeAttribute("src"); audio.load();
  audioParts = []; partIndex = -1;
  $("player").hidden = true;
  const parts = await loadAudioParts(id);
  if (id !== meeting.id || !parts.length) return;   // switched meetings meanwhile, or no audio
  audioParts = parts.sort((a, b) => a.offset - b.offset);
  usePart(0);
  $("player").hidden = false; renderStatus();
}

function playAt(seconds, idx) {
  if (idx != null) highlightSegment(idx);
  if (!audioParts.length || seconds == null) return;
  let i = 0;
  audioParts.forEach((p, k) => { if (p.offset <= seconds) i = k; });
  usePart(i);
  const t = Math.max(0, seconds - audioParts[i].offset - 0.5);
  const go = () => { audio.currentTime = t; audio.play().catch(() => {}); };
  if (audio.readyState >= 1) go(); else audio.addEventListener("loadedmetadata", go, { once: true });
}

const SPEEDS = [1, 1.25, 1.5, 2];
function setSpeed(v) { const s = SPEEDS.includes(v) ? v : 1; audio.defaultPlaybackRate = audio.playbackRate = s; $("btn-speed").textContent = `${s}×`; $("btn-speed").setAttribute("aria-label", `Playback speed ${s}×`); }
$("btn-speed").onclick = () => { settings.playSpeed = SPEEDS[(SPEEDS.indexOf(audio.playbackRate) + 1) % SPEEDS.length]; store.saveSettings(settings); setSpeed(settings.playSpeed); };
/** While a recording plays, the line being said is marked, and kept in view if the transcript is open. */
function followAlong(at) {
  const s = meeting.segments.findLast((x) => x.start != null && x.start <= at + 0.3), el = s && $(`seg-${s.idx}`);
  if (!el || el.classList.contains("hl")) return;
  document.querySelectorAll(".seg.hl").forEach((x) => x.classList.remove("hl"));
  el.classList.add("hl"); if (!$("panel").hidden && !$("body-transcript").hidden) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
$("btn-play").onclick = () => (audio.paused ? audio.play() : audio.pause());
audio.addEventListener("play", () => setIcon("btn-play", "pause", "Pause"));
audio.addEventListener("pause", () => setIcon("btn-play", "play", "Play"));
audio.addEventListener("loadedmetadata", updateSeekMax);
audio.addEventListener("durationchange", updateSeekMax);
audio.addEventListener("timeupdate", () => { $("seek").value = audio.currentTime; const at = (audioParts[partIndex]?.offset || 0) + audio.currentTime; $("play-time").textContent = shortTs(at); if (!audio.paused) followAlong(at); });
setSpeed(settings.playSpeed);
$("seek").addEventListener("input", (e) => { audio.currentTime = +e.target.value; });

// ---------------- recording ----------------

let timerFrame = null;
function tickTimer() {
  if (!session) return;
  $("timer").textContent = shortTs(sessionOffset + session.transcriptTime());
  timerFrame = requestAnimationFrame(tickTimer);
}

/** The engine a recording will use. Where the browser can't do it (Firefox, or the other side of a call), this device does. */
const engineFor = (engine, call) => (engine === "browser" && (call || !browserSpeechSupported()) ? "device" : engine);
// Recording the computer's sound: Chrome and Edge on a computer.
const canRecordCalls = () => !!navigator.mediaDevices?.getDisplayMedia && !!navigator.mediaDevices.getSupportedConstraints?.().suppressLocalAudioPlayback && !/Android|Mobile/i.test(navigator.userAgent);

async function startRecording(engine = settings.engine, { call = false } = {}) {
  if (session || !notBusy()) return;   // e.g. an upload is still transcribing into this meeting
  finishCut(); stopPicking();
  engine = engineFor(engine, call);
  const key = engine === "sample" ? "" : sttKey();
  if (ENGINES[engine].needsKey && !key) { toast(`Add your ${engine === "deepgram" ? "Deepgram" : "OpenAI"} key in Settings first.`, true); openSettings("engine"); return; }
  if (meeting.segments.length && engine === "sample") { if (!canSwitch()) return; switchTo(newMeeting()); }
  // The reminder is a dialog the first time, and a line above the bar after that.
  const ask = engine !== "sample" && !settings.consentSkip && !settings.consentSeen;
  if (ask && !(await askConsent(call))) return;
  engine = engine === "sample" ? engine : engineFor(settings.engine, call);      // it can be changed in the reminder
  const model = engine === "device" ? await pickSpeechModel(call ? "Both sides of the call are turned into text here on your device, and the sound is never uploaded. That needs a speech model, downloaded once. You can start recording right away; the words catch up." : "What's said is turned into text here on your device, and the sound is never uploaded. That needs a speech model, downloaded once. You can start recording right away; the words catch up.") : null;
  if (engine === "device" && !model) return;
  if (call && !(await explainCall())) return;
  if (session || !notBusy()) return;   // something else started while the reminder was open
  const last = meeting.segments.at(-1);
  const offset = engine === "sample" || !last ? 0 : Math.max(meeting.duration || 0, (last.end ?? last.start ?? 0) + 1);
  sessionOffset = offset;
  showNote();
  session = new RecordingSession({ engine, key, language: settings.language || undefined, vocabulary: parseVocab(settings.vocabulary), sample: currentSample, sampleSpeed: 5, openaiModel: settings.openaiSttModel, call, speech, modelReady: model && readyForLive(model) });
  session.from = meeting.segments.length;
  session.remind = engine !== "sample" && !ask;
  session.onEnded = () => stopAndWrite();                   // a sample meeting has an end; real ones are stopped by hand
  const watch = new RecordingWatch();
  const now = () => performance.now() / 1000;
  session.onSegment = (s) => { watch.words(now()); addSegment({ ...s, start: (s.start ?? 0) + offset, end: s.end != null ? s.end + offset : null }); };
  session.onInterim = (t) => { if (t) watch.words(now()); $("interim").textContent = t; renderTicker(); if (t) $("transcript-empty").hidden = true; };
  session.onStatus = (msg, level) => { if (level === "error") toast(msg, true, 7000); else if (level === "warn") toast(msg); else $("interim").textContent = msg; };
  session.onLevel = (v) => {
    $("meter").firstElementChild.style.width = `${Math.round(v * 100)}%`;
    if (engine === "sample") return;
    if (session?.state !== "recording") { watch.reset(now()); return; }   // paused time isn't silence
    const change = watch.level(v, now());
    if (change) micWarning(change === "ok" ? null : WATCH_MESSAGES[change]);
  };
  meeting.consent = engine === "sample" ? meeting.consent : { remindedAt: Date.now(), skipped: !!settings.consentSkip };
  meeting.engine = engine;
  if (!meeting.title) { meeting.title = engine === "sample" ? currentSample.title : `Note ${new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`; meeting.autoTitle = engine !== "sample"; setTitle(meeting.title); autoTemplate(); }
  try {
    session.modelReady?.catch(() => {});
    await session.start();
  } catch (e) {
    session = null; renderStatus(); toast(errorText(e), true, 8000); return;
  }
  renderStatus(); tickTimer();
  if (engine === "sample") { if (isWide()) showSide("transcript"); } else editor.focus();
}

/** Load the speech model while the recording already runs. */
function readyForLive(model) {
  navigator.storage?.persist?.().catch(() => {});             // ask the browser to keep the model
  return isDownloaded(model).then((have) => speech.load(model, { onProgress: (p) => { if (session?.live && !session.live.ready) session.onInterim(have ? "Starting the speech model…" : `Recording. Getting the speech model: ${megabytes(p * model.size)} of ${megabytes(model.size)}, once`); } })).then(() => session?.onInterim(""));
}

/** The browser's own share window comes next, and it's easy to miss its sound switch. Resolves true to go on. */
function explainCall() {
  if (settings.callSeen) return true;
  const d = $("call-dialog");
  return new Promise((resolve) => {
    const done = (go) => { d.removeEventListener("close", onClose); if (go) { settings.callSeen = true; store.saveSettings(settings); } if (d.open) d.close(); resolve(go); };
    const onClose = () => done(false);
    d.addEventListener("close", onClose);
    $("call-cancel").onclick = () => done(false);
    $("call-form").onsubmit = (e) => { e.preventDefault(); done(true); };
    d.showModal();
  });
}
$("btn-call").onclick = () => startRecording(settings.engine, { call: true });

/** A warning banner while recording (mic silent / no words); null clears it. */
function micWarning(msg) {
  if (msg) {
    banner([h("span", {}, msg)], "warn mic");      // not also as a pop-up: that would cover the live words
  } else if ($("banner")?.classList.contains("mic")) banner(null);
}

/** The "tell everyone you're recording" reminder. Resolves true to go ahead. */
function askConsent(call) {
  const d = $("consent");
  $("consent-skip").checked = false;
  $("consent-line").textContent = consentLine();
  const where = () => { $("consent-speech").hidden = engineFor(settings.engine, call) !== "browser"; };
  where();
  $("consent-device").onclick = () => { settings.engine = "device"; store.saveSettings(settings); where(); toast("OK. The next step picks a speech model for this device."); };
  return new Promise((resolve) => {
    let settled = false;
    const done = (go) => {
      if (settled) return; settled = true;
      d.removeEventListener("close", onClose); d.removeEventListener("cancel", onClose);
      if (go) { settings.consentSeen = true; if ($("consent-skip").checked) settings.consentSkip = true; store.saveSettings(settings); }
      if (d.open) d.close();
      resolve(go);
    };
    const onClose = () => done(false);       // Esc fires "cancel" (then "close"); either means no
    d.addEventListener("cancel", onClose); d.addEventListener("close", onClose);
    $("consent-form").onsubmit = (e) => { e.preventDefault(); done(true); };
    $("consent-cancel").onclick = () => done(false);
    $("consent-copy").onclick = copyConsentLine;
    d.showModal();
  });
}

/** Something to say before recording. It only mentions AI when an AI provider will write the notes. */
const consentLine = () => `Heads up: I'm recording this conversation${onDevice() ? " to help me take notes" : ", and an AI service will help me write the notes"}. Let me know if you'd rather I didn't.`;
const copyConsentLine = () => navigator.clipboard.writeText(consentLine()).then(() => toast("Copied. Say it, or paste it in the meeting chat."), () => toast("Couldn't copy. Select the text instead.", true));
$("consent-strip-copy").onclick = () => { copyConsentLine(); if (session) session.remind = false; renderTicker(); };
$("consent-strip-off").onclick = () => { settings.consentSkip = true; store.saveSettings(settings); renderTicker(); };

/** Stop, then let the notes write themselves. With an AI provider that costs money and sends the transcript, so there it waits for a click. */
async function stopAndWrite() {
  const m = meeting;
  await stopRecording();
  if (m !== meeting) return;
  if (m.unfinished && onDevice() && !m.segments.length && speech.model) await retryOnDevice();      // the model was still downloading: carry on from the recording
  else if (!m.unfinished) await autoWrite();
}
async function autoWrite() {
  if (!meeting.segments.length || busy) return;
  if (meeting.enhanced?.edited) { toast("New words are in. Press Update full notes to add them; the lines you typed are kept.", false, 7000); return; }      // never write over a page someone edited
  if (onDevice()) await enhance(); else $("btn-enhance").classList.add("pulse");
}

let stopping = null;   // the in-flight stop, so a second Stop/Enhance click waits for the same one
function stopRecording() {
  if (!session) return Promise.resolve();
  if (!stopping) stopping = doStopRecording().finally(() => { stopping = null; });
  return stopping;
}

async function doStopRecording() {
  const s = session;
  cancelAnimationFrame(timerFrame);
  micWarning(null);
  $("btn-stop").disabled = true;
  await s.stop();
  $("btn-stop").disabled = false;
  const m = meeting;
  m.duration = Math.max(m.duration || 0, sessionOffset + s.transcriptTime(), m.segments.at(-1)?.end ?? m.segments.at(-1)?.start ?? 0);
  if (s.audioBlob && s.audioBlob.size) {
    try {
      // Each recording session is one audio part, placed at its offset on the meeting's timeline.
      const parts = await loadAudioParts(m.id);
      parts.push({ offset: sessionOffset, blob: s.audioBlob });
      await store.saveAudio(m.id, parts);
    } catch { toast("Couldn't save the audio in this browser (storage full?). The transcript is safe.", true); }
  }
  // Words are missing: remember from where, so they can be made from the saved recording.
  if (s.engine !== "sample" && s.audioBlob?.size && (s.unfinished || s.gaveUp || m.segments.length === s.from)) m.unfinished = { offset: sessionOffset, from: s.from };
  session = null;
  save();
  const loading = loadMeetingAudio();
  if (s.audioBlob?.size) await loading;   // nothing was recorded (an example): the notes need not wait for storage
  renderStatus();
  if (!m.unfinished && !meeting.segments.length) toast("Stopped. No words were heard, so there's only your own notes.");
}

/** Make the missing words from the saved recording, on this device. */
async function retryOnDevice() {
  const u = meeting.unfinished, part = audioParts.find((p) => p.offset === u?.offset);
  if (!part || session || !notBusy()) return;
  finishCut();
  const model = await pickSpeechModel("Your recording can be turned into text here on this device. It is never uploaded. That needs a speech model, which is downloaded once and then works offline.");
  if (!model || session || !notBusy()) return;
  const had = meeting.segments.slice(u.from);
  showSide("transcript"); setBusy("Transcribing…");
  let heard = false;
  try {
    meeting.segments.length = u.from; renderTranscript();
    const { segs } = await transcribeOnDevice(part.blob, model, currentAbort.signal, u.offset);
    heard = segs.length > 0;
    if (!heard) throw new Error("No speech was found in the recording. Check that the right microphone is chosen, then try a short test.");
    delete meeting.unfinished;
  } catch (e) {
    if (!heard) { meeting.segments.length = u.from; meeting.segments.push(...had); renderTranscript(); }
    toast(errorText(e), true, 9000);
  } finally { $("interim").textContent = ""; setBusy(null); save(); }
  if (heard) { if (!isWide()) closePanel(); await autoWrite(); }
}
$("btn-retry").onclick = retryOnDevice;

// ---------------- upload a recording ----------------

/** Which service transcribes uploaded files: the chosen live engine if it can, else whichever key we have, else this device. */
function uploadEngine() {
  const oa = keys.openaiStt || keys.openai || "";
  if (settings.engine === "deepgram" && keys.deepgram) return { engine: "deepgram", key: keys.deepgram };
  if (settings.engine === "openai" && oa) return { engine: "openai", key: oa };
  if (keys.deepgram) return { engine: "deepgram", key: keys.deepgram };
  if (oa) return { engine: "openai", key: oa };
  return { engine: "device" };
}

const megabytes = (n) => `${Math.round(n / 1e6)} MB`;

/**
 * The speech model to use on this device. The first time, says what will be downloaded and lets the user
 * choose; after that the same model is used without asking. Resolves null if they cancel.
 */
async function pickSpeechModel(why) {
  const choices = await speechChoices(settings.language || navigator.language || "");
  if (!choices.length) { toast("This browser can't run speech recognition on your device. Try a recent Chrome, Edge or Safari, or add a transcription key in Settings.", true, 9000); return null; }
  const saved = choices.find((m) => m.id === settings.speechModel);
  if (saved && (await isDownloaded(saved))) return saved;
  const d = $("model-dialog");
  $("model-why").textContent = why;
  $("model-choices").replaceChildren(...choices.map((m, i) => h("label", { class: "choice" },
    h("input", { type: "radio", name: "speech-model", value: m.id, checked: saved ? m === saved : i === 0 }),
    h("span", {}, h("b", {}, m.label), h("span", { class: "hint" }, `${megabytes(m.size)}, one time · ${m.credit}`)))));
  return new Promise((resolve) => {
    const done = (m) => { d.removeEventListener("close", onClose); if (d.open) d.close(); resolve(m); };
    const onClose = () => done(null);
    d.addEventListener("close", onClose);
    $("model-cancel").onclick = () => done(null);
    $("model-form").onsubmit = (e) => { e.preventDefault(); const m = SPEECH_MODELS[$("model-choices").querySelector("input:checked")?.value]; settings.speechModel = m.id; store.saveSettings(settings); done(m); };
    d.showModal();
  });
}

/** Progress under the transcript: a line of text and a bar (0–1). */
function showProgress(text, share) {
  $("interim").replaceChildren(h("div", { class: "progress" }, h("span", {}, text), h("progress", { max: "1", value: String(share) })));
}

/** Transcribe a file on this device, adding lines as they're recognised. */
const tooBig = (file) => { if (file.size > DECODE_LIMIT) throw new Error("That file is over 200 MB, which is too big to open in the browser. Export just the audio (for example as .m4a) and try again."); };
async function transcribeOnDevice(file, model, signal, offset = 0, opened = null) {
  tooBig(file);
  navigator.storage?.persist?.().catch(() => {});             // ask the browser to keep the model
  showProgress("Opening the recording…", 0);
  const { samples } = opened || await decodeTo16k(file);
  const have = await isDownloaded(model);
  await speech.load(model, { signal, onProgress: (p) => showProgress(have ? "Starting the speech model…" : `Downloading the speech model, one time only: ${megabytes(p * model.size)} of ${megabytes(model.size)}`, p) });
  const total = samples.length / 16000;
  const segs = await speech.transcribe(samples, { signal, language: settings.language || navigator.language || "",
    onSegments: (list) => { for (const sg of list) addSegment({ ...sg, start: sg.start + offset, end: sg.end == null ? null : sg.end + offset }); },
    onProgress: (p, at) => showProgress(`Transcribing on your device: ${shortTs(at)} of ${shortTs(total)}`, p) });
  return { segs, total };
}

async function uploadAudio(file) {
  if (!file) return;
  if (session) { toast("Stop the recording first."); return; }
  if (!notBusy()) return;
  const choice = uploadEngine();
  let opened = null;
  if (choice.engine === "device") {                            // find out that it can't be read before asking to download anything
    setBusy("Opening the recording…");
    try { tooBig(file); opened = await decodeTo16k(file); } catch (e) { toast(errorText(e), true, 9000); return; } finally { setBusy(null); }
  }
  const model = choice.engine === "device" ? await pickSpeechModel(`“${file.name}” is turned into text here on your device, so the recording is never uploaded. That needs a speech model, which is downloaded once and then works offline.`) : null;
  if (choice.engine === "device" && !model) return;
  if (atHome() || meeting.segments.length) { if (!canSwitch()) return; switchTo(newMeeting()); }  // inside a note, keep what was typed for it
  showNote();
  if (!meeting.title) { meeting.title = file.name.replace(/\.[^.]+$/, "").replace(/_+/g, " ").trim().slice(0, 120); meeting.autoTitle = true; setTitle(meeting.title); autoTemplate(); }
  meeting.engine = `upload:${choice.engine}`;
  showSide("transcript"); $("transcript-empty").hidden = true;
  const label = choice.engine === "deepgram" ? "Deepgram" : "OpenAI";
  if (!model) $("interim").textContent = `Sending “${file.name}” to ${label}… (long recordings take a minute)`;
  setBusy("Transcribing…");
  let done = false;
  try {
    let segs, total = 0;
    if (model) ({ segs, total } = await transcribeOnDevice(file, model, currentAbort.signal, 0, opened));
    else segs = await transcribeFile(file, { ...choice, language: settings.language || navigator.language || "", vocabulary: parseVocab(settings.vocabulary), signal: currentAbort.signal,
      onProgress: (i, n, msg) => { $("interim").textContent = msg || (n > 1 ? `Transcribing part ${Math.min(i + 1, n)} of ${n} with ${label}…` : `Transcribing with ${label}…`); } });
    if (!segs.length) throw new Error("No speech was found in that file.");
    if (!model) for (const sg of segs) addSegment(sg);
    const last = segs.at(-1);
    meeting.duration = Math.max(meeting.duration || 0, total, last.end ?? last.start ?? 0);
    $("timer").textContent = shortTs(meeting.duration);
    try { await store.saveAudio(meeting.id, [{ offset: 0, blob: file }]); }
    catch { toast("Couldn't keep the audio in this browser (storage full?). The transcript is saved.", true); }
    save(); await loadMeetingAudio();
    done = true;
  } catch (e) {
    toast(errorText(e), true, 9000);
  } finally { $("interim").textContent = ""; setBusy(null); $("transcript-empty").hidden = meeting.segments.length > 0; }
  if (done) { if (!isWide()) closePanel(); await autoWrite(); }
}

$("btn-upload").onclick = () => { if (!session && notBusy()) $("file-input").click(); };
$("file-input").addEventListener("change", (e) => { const f = e.target.files?.[0]; e.target.value = ""; uploadAudio(f); });
// Drop an audio/video file anywhere on the page.
const isMediaDrag = (e) => [...(e.dataTransfer?.items || [])].some((i) => i.kind === "file" && /^(audio|video)\//.test(i.type));
document.addEventListener("dragover", (e) => { if (isMediaDrag(e)) { e.preventDefault(); document.body.classList.add("dropping"); } });
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
document.addEventListener("drop", (e) => {
  document.body.classList.remove("dropping");
  const f = [...(e.dataTransfer?.files || [])].find((x) => /^(audio|video)\//.test(x.type));
  if (f) { e.preventDefault(); uploadAudio(f); }
});

// ---------------- calendar invite (.ics) + attendees ----------------

/** "Priya, marcus ; Dana" → ["Priya", "marcus", "Dana"] (case-insensitive duplicates dropped). */
function parseAttendees(v) {
  const seen = new Set();
  return v.split(/[,;\n]/).map((x) => x.trim().replace(/\s+/g, " ")).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
}

function eventWhen(ev) {
  if (ev.start == null) return "No date";
  const d = new Date(ev.start);
  return ev.allDay ? d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    : d.toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + (ev.zone ? ` (${ev.zone} time)` : "");
}

/** "Today", "Yesterday", or the date. */
function dayName(ms) {
  const d = new Date(ms), days = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(ms).setHours(12, 0, 0, 0)) / 864e5);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}

/** Before a meeting: for people you've met, when that was and what's still open. One tap opens the whole brief. */
function renderMetBefore() {
  const box = $("met-before"), names = (meeting.attendees || []).filter(isRealName).slice(0, 12);
  const before = !session && !meeting.segments.length && !meeting.enhanced && names.length ? store.loadMeetings().filter((m) => m.id !== meeting.id && m.engine !== "sample") : [];
  const known = before.length ? names.map((n) => personBrief(before, personKey(n))).filter((b) => b.last).sort((a, b) => b.last.date - a.last.date).slice(0, 3) : [];
  box.hidden = !known.length;
  box.replaceChildren(...known.map((b) => {
    const open = b.theirActions.length + b.otherActions.length + b.questions.length;
    return h("button", { onclick: () => { $("actions").hidden = true; renderPerson(b.key); $("people").hidden = false; } }, h("b", {}, b.name), ` · last met ${fmtDate(b.last.date)} in “${b.last.title}”${open ? ` · ${open} ${open === 1 ? "thing" : "things"} still open` : ""}`);
  }));
}

function renderMeta() {
  renderMetBefore();
  if (document.activeElement !== $("attendees")) $("attendees").value = (meeting.attendees || []).join(", ");
  const c = meeting.calendar;
  const place = c?.location && !/https?:\/\/|www\./i.test(c.location) ? ` · ${c.location}` : "";
  $("cal-when").replaceChildren(icon("calendar"), c?.start != null ? `${eventWhen(c)}${place}` : dayName(meeting.createdAt));
  const names = new Set(folders(store.loadMeetings()).map((f) => f.name));
  if (meeting.folder) names.add(meeting.folder);
  $("folder").replaceChildren(h("option", { value: "" }, "Add to folder"), ...[...names].sort((a, b) => a.localeCompare(b)).map((n) => h("option", { value: n }, n)), h("option", { value: "__new" }, "New folder…"));
  $("folder").value = meeting.folder || "";
}

$("folder").addEventListener("change", (e) => {
  let v = e.target.value;
  if (v === "__new") {
    const name = prompt("Name the new folder (for example: Lectures, Clients, 1:1s)");
    v = (name || "").trim().replace(/\s+/g, " ").slice(0, 40);
    if (!v) { renderMeta(); return; }
  }
  if (v) meeting.folder = v; else delete meeting.folder;
  save(); renderMeta();
  if (v) toast(`Moved to ${v}.`);
});

$("attendees").addEventListener("input", (e) => { meeting.attendees = parseAttendees(e.target.value); save(); });
$("attendees").addEventListener("change", () => { renderMeta(); scheduleActionsCount(); });

/** Fill the meeting from a calendar event. Uses the open meeting if it's still blank, otherwise starts a new one. */
function applyInvite(ev) {
  const blank = !meeting.segments.length && !meeting.notes.trim() && !meeting.enhanced;
  if (!blank) { if (!canSwitch()) return; switchTo(newMeeting()); }
  meeting.title = ev.title; meeting.autoTitle = false; delete meeting.titleMade;
  meeting.attendees = [...ev.attendees];
  meeting.calendar = { uid: ev.uid, start: ev.start, end: ev.end, allDay: ev.allDay, location: ev.location, ...(ev.zone ? { zone: ev.zone } : {}) };
  if (!meeting.notes.trim()) meeting.notes = agendaNotes(ev);
  loadIntoUI(); save(); flushSave(); showNote();
  showTab("mine");
  const bits = [ev.attendees.length && `${ev.attendees.length} ${ev.attendees.length === 1 ? "person" : "people"}`, ev.agenda.length && "the agenda"].filter(Boolean);
  toast(`Ready: “${ev.title}”${bits.length ? ` with ${bits.join(" and ")}` : ""}. Press Record when it starts.`);
}

function pickInvite(events) {
  const d = $("ics-dialog");
  $("ics-list").replaceChildren(...rankEvents(events).slice(0, 40).map((ev) => h("li", {},
    h("button", { type: "button", onclick: () => { d.close(); applyInvite(ev); } },
      h("span", { class: "t" }, ev.title),
      h("span", { class: "meta" }, [eventWhen(ev), ev.attendees.length && `${ev.attendees.length} ${ev.attendees.length === 1 ? "person" : "people"}`, ev.repeats && "repeats"].filter(Boolean).join(" · "))))));
  d.showModal();
}

/** Read a .ics file: one event fills the meeting straight away; several open a picker. */
async function importInvite(file) {
  if (!file) return;
  if (file.size > 5_000_000) { toast("That calendar file is too big. Use the invite.ics attached to the invitation email, or export just one event.", true); return; }
  let events = [];
  try { events = parseIcs(await file.text()); } catch { /* unreadable → handled below */ }
  if (!events.length) { toast("No meetings found in that file. Export a single event from your calendar as an .ics file.", true); return; }
  if (events.length === 1) applyInvite(events[0]); else pickInvite(events);
}

$("btn-ics").onclick = () => $("ics-input").click();
$("ics-input").addEventListener("change", (e) => { const f = e.target.files?.[0]; e.target.value = ""; importInvite(f); });
const isIcs = (f) => /\.ics$/i.test(f.name || "") || f.type === "text/calendar";
document.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === "file" && (i.type === "text/calendar" || i.type === ""))) e.preventDefault(); });
document.addEventListener("drop", (e) => {
  const f = [...(e.dataTransfer?.files || [])].find(isIcs);
  if (f) { e.preventDefault(); importInvite(f); }
});

// ---------------- templates ----------------

function fillTemplates() {
  const sel = $("template");
  sel.replaceChildren(h("option", { value: "auto" }, "Auto layout"), ...TEMPLATES.map((t) => h("option", { value: t.id }, t.name)));
  sel.value = settings.template || "auto";
}

const autoPick = () => autoSelectTemplate(meeting.title, transcriptStart(meeting.segments));
function autoTemplate() { $("template").options[0].textContent = `Auto: ${TEMPLATES.find((t) => t.id === autoPick())?.name}`; }

function chosenTemplate() {
  const v = $("template").value;
  const id = v === "auto" ? autoPick() : v;
  return TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];
}

function renderTemplate(t) {
  return [`<template name="${escapeXml(t.name)}">`, `<purpose>${escapeXml(t.purpose)}</purpose>`,
    ...t.sections.map((s) => `<section title="${escapeXml(s.title)}">${escapeXml(s.guidance)}</section>`), "</template>"].join("\n");
}

/** What the on-device engine works from. Dates are only worked out ("Friday" → "Friday, Dec 18") when we know the real day of the meeting. */
function deviceTask(kind, extra = {}) {
  const real = meeting.calendar?.start != null || !(meeting.engine === "sample" || /^upload/.test(meeting.engine || ""));
  return { kind, segments: meeting.segments, title: meeting.title, attendees: meeting.attendees || [], meetingDate: real ? meetingYmd() : null, ...extra };
}

/** The meeting's date as "YYYY-MM-DD" in local time (an imported invite knows the real date). */
function meetingYmd(m = meeting) {
  const d = new Date(m.calendar?.start ?? m.createdAt);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;  // local, not UTC
}

function contextBlock() {
  const rows = [];
  if (meeting.title) rows.push(`Title: ${meeting.title}`);
  const d = new Date(meeting.calendar?.start ?? meeting.createdAt);
  const ymd = meetingYmd();
  rows.push(`Date: ${ymd} (${d.toLocaleDateString("en-US", { weekday: "long" })})`);
  if (meeting.attendees?.length) rows.push(`Attendees: ${meeting.attendees.join(", ")}`);
  const vocab = parseVocab(settings.vocabulary);
  if (vocab.length) rows.push(`Correct spellings: ${vocab.join(", ")}`);
  const who = [["role", settings.role], ["company", settings.company]].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(", ");
  if (who) rows.push(`The user: ${who}`);
  return `<meeting_context>\n${escapeXml(rows.join("\n"))}\n</meeting_context>`;
}

// ---------------- full notes ----------------

async function enhance() {
  if (!notBusy()) return;
  if (session) {
    // Wait for the last transcript pieces before writing notes; block double clicks meanwhile.
    setBusy("Finishing the transcript…");
    try { await stopRecording(); } finally { setBusy(null); }
  }
  // What you typed straight into the full notes counts as your notes, so writing them again keeps it.
  const own = userNotes(), have = own.toLowerCase(), added = (meeting.enhanced?.lines || []).filter((l) => l.edited && l.kind === "noted" && l.body && !have.includes(l.body.toLowerCase())).map((l) => `${/^\s*[-*•]/.test(own) ? "- " : ""}${l.body}`);
  const notes = [own.trimEnd(), ...added].filter(Boolean).join("\n"), wasEdited = !!meeting.enhanced?.edited;
  if (!meeting.segments.length && !notes.trim()) { toast("Record something first."); return; }
  const tpl = chosenTemplate();
  if (onDevice()) nameSpeakers();
  showTab("enhanced");
  $("btn-enhance").classList.remove("pulse");
  const box = $("enhanced");
  $("enhanced-empty").hidden = true;
  const live = h("div", { class: "streaming thinking" }, "Reading the transcript and your notes…");
  box.replaceChildren(live);
  setBusy("Writing your notes…");
  try {
    const res = await generate(aiConfig(), {
      system: PROMPTS.enhance, segments: meeting.segments, effort: "medium", maxTokens: 16000, signal: currentAbort.signal, task: deviceTask("enhance", { notes, template: tpl }),
      userText: [contextBlock(), `<user_notes>\n${notes.trim() ? escapeXml(notes.trim()) : "(The user wrote no notes.)"}\n</user_notes>`, renderTemplate(tpl),
        "Write the notes now, using the template above. Before you write each [ai] line, find the transcript segment that supports it."].join("\n\n"),
      onText: (t) => { if (!t) return; live.classList.remove("thinking"); live.textContent = t; box.scrollTop = box.scrollHeight; },
    });
    const r = reconcile(res.lines, notes, { haveCitations: meeting.segments.length > 0, transcript: meeting.segments.length ? transcriptText(meeting.segments) : null, meetingDate: meetingYmd() });
    markSources(r.lines, own);
    for (const l of r.lines) if (l.kind === "noted" && !l.mine) l.edited = true;         // typed straight into the full notes, so My notes doesn't decide about it
    // Keep the last 3 versions: re-enhancing (e.g. with another template) shouldn't lose notes you had,
    // including lines added with "More detail" / "Fill more".
    if (meeting.enhanced) meeting.enhancedPrev = [meeting.enhanced, ...(meeting.enhancedPrev || [])].slice(0, MAX_VERSIONS);
    if (wasEdited) toast("Written again, with the lines you typed. The page you edited is under “Earlier version”.", false, 7000);
    meeting.enhanced = { lines: r.lines, stats: r.stats, model: res.model, provider: activeProvider(), templateId: tpl.id, createdAt: Date.now(), from: madeFrom() };
    save(); renderEnhanced();
    if (meeting.autoTitle && !res.truncated) await suggestTitle();
    if (res.truncated) toast("The notes were cut off (output limit). Try a shorter template or another model.", true);
    else if (r.stats.user_lines_restored) toast(`Kept all your notes — ${r.stats.user_lines_restored} line(s) the AI skipped are under “From your notes”.`);
    else { flushSave(); backupNudge(); }
  } catch (e) {
    renderEnhanced();
    toast(errorText(e), true, 9000);
    if (e instanceof LLMError && (e.kind === "auth" || e.kind === "model")) openSettings();
  } finally { setBusy(null); }
}

/** Replace a placeholder title ("Meeting Dec 20, 3:04 PM", a file name) with one based on the notes. Best effort. */
async function suggestTitle() {
  const m = meeting;
  try {
    const md = toMarkdown(m.enhanced.lines, m.segments, { tagged: false, chips: false });
    const res = await generate(aiConfig(), { system: PROMPTS.title, segments: [], effort: "low", maxTokens: 2000, signal: currentAbort?.signal, task: deviceTask("title", { notes: userNotes() }),
      userText: `<notes>\n${escapeXml(md.slice(0, 12000))}\n</notes>\n\nWrite the title now.` });
    const t = (res.text.split("\n").find((l) => l.trim()) || "").replace(/^[#*\s"“'`]+|["”'`.*\s]+$/g, "").slice(0, 80);
    if (t && m.autoTitle) {   // the user may have typed a title meanwhile
      m.title = t; m.autoTitle = false; m.titleMade = true;
      if (m === meeting) { setTitle(t); autoTemplate(); }
      save();
    }
  } catch { /* keep the placeholder title */ }
}

function renderInline(text) {
  // **bold** and *italic* only; everything else is plain text
  const out = []; const re = /\*\*(.+?)\*\*|\*(.+?)\*/g; let last = 0, m;
  while ((m = re.exec(text))) { out.push(text.slice(last, m.index), m[1] ? h("b", {}, m[1]) : h("i", {}, m[2])); last = re.lastIndex; }
  out.push(text.slice(last));
  return out;
}

function chips(citations) {
  return citations.filter((i) => meeting.segments[i]).slice(0, 4).map((i) => {
    const s = meeting.segments[i];
    return h("button", { class: "chip", "aria-label": `Play from ${shortTs(s.start)}`, title: `${formatTs(s.start)} ${s.speaker ? s.speaker + ": " : ""}${s.text}`,
      onclick: (e) => { e.stopPropagation(); playAt(s.start, i); },
      onpointerenter: (e) => { if (e.pointerType === "mouse") showPopover(e.target, s); }, onpointerleave: hidePopover }, shortTs(s.start));
  });
}

function showPopover(anchor, s) {
  const p = $("popover");
  p.replaceChildren(h("div", { class: "ts" }, `${formatTs(s.start)}${s.speaker ? " · " + s.speaker : ""}${audio.src ? " · click to play" : ""}`), h("div", {}, `“${s.text}”`));
  const r = anchor.getBoundingClientRect();
  p.hidden = false;
  p.style.left = `${Math.min(window.innerWidth - p.offsetWidth - 8, Math.max(8, r.left - 20))}px`;
  p.style.top = `${r.bottom + 6}px`;
}
function hidePopover() { $("popover").hidden = true; }

function unsupportedTitle(body) {
  const d = unsupportedDetails(body, transcriptText(meeting.segments), meeting.notes, { checkOwner: true, meetingDate: meetingYmd() }).map(describeDetail);
  return `${d.length ? `Mentions ${d.join(", ")}` : "Mentions a detail"} that isn't in the transcript or your notes. The AI may have made it up. Double-check it.`;
}

/** What was deleted from or changed in My notes goes from the full notes too. Where that line was also changed in the full notes, it asks. */
function settleTyped({ ask = true } = {}) {
  if (busy || session) return;
  if (meeting.enhanced) keepTyping();
  keepLines(meeting);
  const all = () => JSON.stringify([meeting.enhanced?.lines, meeting.enhancedPrev, meeting.chat, meeting.title]), before = all(), r = forgetTyped(meeting, noted, userNotes());
  if (all() !== before) {
    for (const list of [past, ahead]) for (let i = list.length - 1; i >= 0; i--) if (list[i].id === meeting.id) list.splice(i, 1);      // ⌘Z would bring it back
    save(); flushSave(); setTitle(meeting.title); renderEnhanced(); renderChat(); scheduleActionsCount();
  } else if (savePending === meeting) flushSave();
  noted = new Set(); keepLines(meeting); elsewhere = "";
  if (r.removed.length) toast(r.removed.length === 1 ? `“${r.removed[0].slice(0, 60)}” is out of the full notes too.` : `${r.removed.length} lines you deleted are out of the full notes too.`);
  if (ask && r.ask.length) {
    const texts = [...new Set(r.ask.map((a) => a.text))], n = texts.length, m = meeting, answer = (out) => { banner(null); if (m !== meeting) return; answerAsk(m, r.ask, out); save(); flushSave(); renderEnhanced(); scheduleActionsCount(); };
    banner([h("span", {}, n === 1 ? `“${texts[0].slice(0, 80)}” isn't in My notes any more, but it's still in the full notes.` : `${n} lines aren't in My notes any more, but they're still in the full notes: ${texts.map((x) => `“${x.slice(0, 40)}”`).join(", ")}.`),
      h("button", { class: "btn primary", onclick: () => answer(true) }, n === 1 ? "Take it out" : "Take them out"), h("button", { class: "btn", onclick: () => answer(false) }, n === 1 ? "Keep it" : "Keep them")], "warn typed");
  }
}

const MAX_VERSIONS = 3;
const versionLabel = (v) => `${new Date(v.createdAt || 0).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}, ${TEMPLATES.find((t) => t.id === v.templateId)?.name || "notes"}`;

/** Cycle through kept versions: the oldest kept one comes up next, and the current one joins the end of the list. */
function switchVersion() {
  if (busy || !meeting.enhancedPrev?.length) return;
  const [next, ...rest] = meeting.enhancedPrev;
  meeting.enhancedPrev = [...rest, meeting.enhanced];
  meeting.enhanced = next;
  save(); renderEnhanced(); scheduleActionsCount();
  toast(`Showing the notes from ${versionLabel(next)}. Tap again for the next version.`);
}
$("btn-versions").onclick = switchVersion;

function renderEnhanced(newIds = new Set()) {
  const box = $("enhanced");
  const e = meeting.enhanced;
  const versions = meeting.enhancedPrev?.length || 0;
  $("btn-versions").hidden = !e || !versions;
  $("btn-versions").textContent = versions === 1 ? "Earlier version" : `Other versions (${versions})`;
  $("enhanced-empty").hidden = !!e; renderStatus();
  if (!e) { box.replaceChildren(); return; }
  const els = e.lines.map((l, i) => lineEl(l, newIds.has(i)));
  const p = PROVIDERS[e.provider];
  const kept = `${e.stats.user_lines_preserved + e.stats.user_lines_restored}/${e.stats.user_lines} of your lines kept`;
  const tplName = TEMPLATES.find((t) => t.id === e.templateId)?.name || e.templateId;
  els.push(e.provider === "shared"
    ? h("p", { class: "hint written-by" }, "Saved from a link someone sent you. The dark lines are what they typed themselves.")
    : e.provider === "device"
    ? h("p", { class: "hint written-by" }, h("b", {}, "Your own lines stand out."), ` Grey ones come from the conversation; tap a time to check one, or any line to change it. Put together on this device by picking out what was said and shortening it, without an AI model. ${tplName} template${e.stats.user_lines ? ` · ${kept}` : ""}. `, h("button", { class: "link", onclick: () => openSettings() }, "Use an AI model instead"))
    : h("p", { class: "hint written-by" }, h("b", {}, "Your own lines stand out."), ` Grey ones are the AI's; tap a time to check one, or any line to change it. Written by ${p ? p.label : e.provider} (${e.model}) with the “${tplName}” template · ${kept} · ${e.stats.ai_lines} AI lines`));
  const out = e.provider === "device" ? leftOut(meeting.segments, e.lines) : [];
  if (out.length) els.push(h("details", { class: "left-out" },
    h("summary", {}, `${out.length === 1 ? "1 more line" : `${out.length} more lines`} with a number, a date or something left open ${out.length === 1 ? "isn't" : "aren't"} in these notes. `, h("span", { class: "link" }, out.length === 1 ? "Show it" : "Show them")),
    ...out.map((i) => h("p", {}, meeting.segments[i].speaker ? `${meeting.segments[i].speaker}: ` : "", meeting.segments[i].text, ...chips([i])))));
  if (meeting.engine === "sample" && !session) els.push(h("div", { class: "more-examples" }, h("h2", {}, "Other examples"),
    ...SAMPLES.filter((x) => x.title !== meeting.title).map((x) => h("button", { "data-sample": x.id, onclick: () => playSample(x) }, h("b", {}, x.title), h("span", {}, x.blurb)))));
  box.replaceChildren(...els);
}

function lineEl(l, fresh) {
    if (l.kind === "blank") return h("div", { style: { height: "6px" } });
    if (l.kind === "heading") {
      const level = Math.min(3, (l.body.match(/^#+/) || ["##"])[0].length);
      return h("div", { class: `nl h${level}${fresh ? " new" : ""}` }, typed(l, renderInline(l.body.replace(/^#+\s*/, ""))),
        h("span", { class: "actions" }, h("button", { title: "Add more from the transcript to this section", onclick: () => addDetail(meeting.enhanced.lines.indexOf(l)) }, "More")));
    }
    const indent = (l.indent || "").replace(/\t/g, "  ").length;
    const old = l.kind === "ai" && l.body.startsWith(REPLACED);   // what a dose or date used to be: quieter, and crossed out
    return h("div", { class: `nl ${l.kind}${old ? " old" : ""}${l.bullet ? " bullet" : ""}${fresh ? " new" : ""}`, style: { marginLeft: `${(l.bullet ? 16 : 0) + indent * 9}px` } },
      typed(l, old ? [`${REPLACED} `, h("s", {}, ...renderInline(l.body.slice(REPLACED.length).trim()))] : renderInline(l.body)), ...chips(l.citations || []),
      (l.flags || []).includes("restored") ? h("span", { class: "flag", title: "The AI left this out, so it was put back. Your notes are never dropped." }, "from your notes") : null,
      (l.flags || []).includes("uncited") ? h("span", { class: "flag", title: "No supporting transcript segment — double-check it" }, "no source") : null,
      (l.flags || []).includes("unsupported") ? h("span", { class: "flag warn", title: unsupportedTitle(l.body) }, "check") : null,
      h("span", { class: "actions" }, h("button", { title: "Add detail under this line from the transcript", onclick: () => addDetail(meeting.enhanced.lines.indexOf(l)) }, "More detail")));
  }

// ---- typing in the full notes ----

const rawLine = (l) => l.body.replace(/^#+\s*/, "");
/** A line's words, which can be typed in like any page. A line you change becomes one of yours. */
const typed = (l, kids) => h("span", { class: "nl-text", contenteditable: "true", spellcheck: "true", role: "textbox", "aria-label": l.kind === "heading" ? "Heading" : "Line" }, ...kids);
let typing = null;                                           // {line, el, was}: the line the cursor is in
const past = [], ahead = [];                                 // earlier and undone states of the full notes, for undo
const snapshot = () => ({ id: meeting.id, lines: JSON.stringify(meeting.enhanced.lines) });
function remember() { past.push(snapshot()); if (past.length > 60) past.shift(); ahead.length = 0; }
function timeTravel(from, to) {
  const s = from.at(-1);
  if (!s || s.id !== meeting.id || !meeting.enhanced) return false;
  from.pop(); to.push(snapshot());
  typing = null; meeting.enhanced.lines = JSON.parse(s.lines); meeting.enhanced.edited = true;
  save(); renderEnhanced(); scheduleActionsCount();
  return true;
}
const elOf = (l) => $("enhanced").children[meeting.enhanced.lines.indexOf(l)];
/** Put the cursor in a line: at its start, its end, or after `at` characters. */
function typeIn(l, at = Infinity) {
  const span = elOf(l)?.querySelector(".nl-text"); if (!span) return;
  span.focus();
  const node = span.firstChild, sel = getSelection();
  if (node?.nodeType === 3) sel.collapse(node, Math.min(at, node.length)); else sel.collapse(span, 0);
}
const textOf = (el) => el.textContent.replace(/[\n\u00a0]+/g, " ");
/** Keep what was typed in the current line. Returns false when the line was left empty and so removed. */
function keepTyping() {
  const t = typing; typing = null;
  if (!t || !meeting.enhanced?.lines.includes(t.line)) return true;
  const { line, el } = t, text = textOf(el).trim(), lines = meeting.enhanced.lines, whole = elOf(line);
  if (!text && (line.kind !== "heading" || rawLine(line))) {
    if (rawLine(line) || !t.added) remember();
    const had = !!rawLine(line);
    lines.splice(lines.indexOf(line), 1); whole?.remove();
    meeting.enhanced.edited = true; save(); scheduleActionsCount();
    if (had) toast("Line deleted. ", false, 7000, { label: "Undo", run: () => timeTravel(past, ahead) });
    return false;
  }
  if (text !== rawLine(line)) {
    if (!t.added) remember();
    line.body = line.kind === "heading" ? `${(line.body.match(/^#+/) || ["##"])[0]} ${text}` : text;
    if (line.kind !== "heading") line.kind = "noted";
    line.edited = true; line.flags = []; meeting.enhanced.edited = true;
    save(); scheduleActionsCount();
  }
  whole?.replaceWith(lineEl(line));
  return true;
}
const before = (el) => { const s = getSelection(); if (!s.rangeCount) return 0; const r = s.getRangeAt(0).cloneRange(); r.selectNodeContents(el); r.setEnd(s.focusNode, s.focusOffset); return r.toString().length; };
const canType = (l) => l && l.kind !== "blank";
{
  const box = $("enhanced");
  box.addEventListener("focusin", (e) => {
    const el = e.target.closest?.(".nl-text"); if (!el || typing?.el === el) return;
    if (busy) { el.blur(); toast("You can edit once this is finished."); return; }
    const line = meeting.enhanced.lines[[...box.children].indexOf(el.closest(".nl"))]; if (!line) return;
    typing = { line, el };
    if (el.children.length) { const at = before(el); el.textContent = rawLine(line); typeIn(line, at); }      // **bold** shows its stars while you type
  });
  box.addEventListener("focusout", (e) => { if (typing?.el === e.target) keepTyping();
    setTimeout(() => {                                         // lines opened and left empty
      const ls = meeting.enhanced?.lines; if (typing || !ls?.some((l) => l.edited && !l.body)) return;
      meeting.enhanced.lines = ls.filter((l) => !l.edited || l.body); save(); renderEnhanced();
    }, 0);
  });
  box.addEventListener("paste", (e) => { if (!typing) return; e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain").replace(/\s*\n\s*/g, " ")); });
  box.addEventListener("keydown", (e) => {
    if (!typing || e.isComposing) return;
    const { line, el } = typing, lines = meeting.enhanced.lines, i = lines.indexOf(line), at = before(el), text = textOf(el);
    const step = (dir) => { let k = i + dir; while (lines[k] && !canType(lines[k])) k += dir; return lines[k]; };
    if (e.key === "Enter") {
      e.preventDefault();
      if (!text.trim()) { el.blur(); return; }                 // Enter on an empty line: done
      const rest = text.slice(at).trim(), heading = line.kind === "heading";
      remember();
      el.textContent = text.slice(0, at); typing.added = true;
      if (!textOf(el).trim()) { typing = null; el.textContent = text; lines.splice(i, 0, { kind: "noted", body: "", indent: line.indent || "", bullet: !heading, citations: [], flags: [], edited: true }); el.closest(".nl").before(lineEl(lines[i])); typing = { line, el }; return; }
      keepTyping();
      const next = { kind: "noted", body: rest, indent: heading ? "" : line.indent || "", bullet: true, citations: [], flags: [], edited: true };
      lines.splice(i + 1, 0, next); elOf(line).after(lineEl(next)); meeting.enhanced.edited = true; save();
      typeIn(next, 0); if (typing) typing.added = true;
    } else if (e.key === "Backspace" && at === 0 && getSelection().isCollapsed) {
      const prev = step(-1); if (!prev || (prev.kind === "heading" && text.trim())) return;
      e.preventDefault();
      const end = rawLine(prev).length, join = text.trim();
      remember(); typing.added = true; el.textContent = ""; typing.line.body = line.kind === "heading" ? "## " : ""; keepTyping();
      if (join) { prev.body += (end ? " " : "") + join; prev.kind = "noted"; prev.edited = true; prev.citations = [...new Set([...(prev.citations || []), ...(line.citations || [])])]; elOf(prev).replaceWith(lineEl(prev)); save(); }
      typeIn(prev, join && end ? end + 1 : end);
    } else if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation(); el.textContent = rawLine(line); el.blur();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const up = e.key === "ArrowUp", r = getSelection().getRangeAt(0).getClientRects()[0], box2 = el.getBoundingClientRect();
      const edge = !r || (up ? r.top - box2.top < r.height * 0.7 : box2.bottom - r.bottom < r.height * 0.7);
      const to = edge && !e.shiftKey && step(up ? -1 : 1);
      if (to) { e.preventDefault(); typeIn(to, at); }
    }
  });
  // ⌘Z inside a line you're typing in is the browser's; once the line is as it was, it undoes the step before.
  document.addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || $("body-enhanced").hidden || atHome()) return;
    const inLine = typing && document.activeElement === typing.el;
    if (inLine ? textOf(typing.el) !== rawLine(typing.line) : /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
    if (e.shiftKey ? timeTravel(ahead, past) : timeTravel(past, ahead)) e.preventDefault();
  });
}

// Phones: tap a line to reveal its actions.
$("enhanced").addEventListener("click", (e) => {
  const line = e.target.closest(".nl");
  if (!line || e.target.closest("button")) return;
  document.querySelectorAll(".nl.sel").forEach((el) => { if (el !== line) el.classList.remove("sel"); });
  line.classList.toggle("sel");
});

/** "More detail" / "More" on a line of the enhanced notes. */
async function addDetail(lineIndex) {
  if (!meeting.enhanced || !notBusy()) return;
  if (!meeting.segments.length) { toast("There's no transcript to pull detail from."); return; }
  const lines = meeting.enhanced.lines;
  const target = lines[lineIndex];
  const isHeading = target.kind === "heading";
  let insertAt = lineIndex + 1;
  if (isHeading) { while (insertAt < lines.length && lines[insertAt].kind !== "heading") insertAt++; while (insertAt > lineIndex + 1 && lines[insertAt - 1].kind === "blank") insertAt--; }
  else { const ind = (target.indent || "").length; while (insertAt < lines.length && lines[insertAt].kind !== "heading" && (lines[insertAt].indent || "").length > ind) insertAt++; }
  const baseIndent = isHeading ? "" : (target.indent || "") + "  ";
  const plain = toMarkdown(lines, meeting.segments, { tagged: false, chips: false });
  setBusy("Adding detail…");
  try {
    const res = await generate(aiConfig(), {
      system: PROMPTS.fill, segments: meeting.segments, effort: "low", maxTokens: 8000, signal: currentAbort.signal, task: deviceTask("fill", { target: target.body, near: [target, ...lines.slice(lineIndex + 1, insertAt)].flatMap((l) => l.citations || []), exclude: lines.filter((l) => l.kind === "ai" || l === target).map((l) => l.body) }),
      userText: `<user_notes>\n${escapeXml(plain)}\n</user_notes>\n\n<target>\n${escapeXml(target.body)}\n</target>\n\nWrite the bullets for <target> now.`,
    });
    const add = res.lines.filter((l) => l.text.trim()).map((l) => {
      const body = l.text.trim().replace(/^[-*•]\s*/, "").replace(/^\[(ai|noted)\]\s*/i, "").replace(/^[-*•]\s*/, "");
      return { kind: "ai", body, indent: baseIndent, bullet: true, citations: [...l.citations].sort((a, b) => a - b), flags: l.citations.size ? [] : ["uncited"] };
    }).filter((l) => l.body && !/^nothing noted/i.test(l.body));
    if (!add.length) { toast(res.truncated ? "The AI ran out of room before answering — try again, or pick a different model." : "Nothing more about that in the transcript.", res.truncated); return; }
    lines.splice(insertAt, 0, ...add);
    meeting.enhanced.stats.ai_lines += add.length;
    save(); renderEnhanced(new Set(add.map((_, k) => insertAt + k)));
  } catch (e) { toast(errorText(e), true); } finally { setBusy(null); }
}

/** The note as it goes out. Lines they typed are left out until they say otherwise, each time a note is opened. */
let sendTyped = false;
const going = () => outgoing(meeting, userNotes(), { typed: sendTyped });
const countTyped = () => outgoing(meeting, userNotes()).count;
const typedLines = (n) => (n === 1 ? "the line you typed" : `the ${n} lines you typed`);
/** Copy something made from the note, and say what was left out, with a button to put it in. */
async function copyOut(make, said, sorry = "Couldn't copy.") {
  settleTyped(); $("share-menu").open = false;
  const n = countTyped(), { meeting: out } = going(), text = make(out);
  if (!text) return toast(said.empty);
  const without = n && !sendTyped;
  try { await navigator.clipboard.writeText(text); toast(`${said.done}${without ? ` It leaves out ${typedLines(n)}. ` : ""}`, false, without ? 8000 : 4200, without ? { label: n === 1 ? "Include it" : "Include them", run: () => { setSendTyped(true); copyOut(make, said, sorry); } } : null); return text; }
  catch { toast(sorry, true); }
}
// The same rule for what's copied from Action items, a person's brief, or one answer.
let pageTyped = false;                                       // the tick on those two pages; off again each time one opens
const outSeen = new Map();                                   // so filtering a long list stays quick; emptied each time a page opens
const withoutTyped = (m) => {
  if (m === meeting) return outgoing(m, userNotes(m)).meeting;
  const was = outSeen.get(m.id); if (was && was.at === m.updatedAt) return was.out;
  const out = outgoing(m, userNotes(m)).meeting; outSeen.set(m.id, { at: m.updatedAt, out }); return out;
};
const putAway = (said, n, typed, again) => toast(`${said}${n && !typed ? ` It leaves out ${typedLines(n)}.` : ""}`, false, n && !typed ? 8000 : 4200, n && !typed ? { label: n === 1 ? "Include it" : "Include them", run: again } : null);
/** Nothing is left without them: say so instead of copying an empty text. */
const onlyTypedHere = (n, again) => toast(`There's nothing here but ${typedLines(n)}, so nothing was copied or saved.`, false, 8000, { label: n === 1 ? "Include it" : "Include them", run: again });
const setPageTyped = (yes) => { pageTyped = yes; for (const id of ["actions-typed", "brief-typed"]) if ($(id)) $(id).checked = yes; };
const includeLabel = (n) => (n === 1 ? "Include the line I typed" : `Include the ${n} lines I typed`);
/** The to-dos shown, as they go out: {items, n}. */
function actionsOut(typed = pageTyped) {
  const shown = shownActions(), from = new Set(shown.map((a) => a.meetingId)), kept = new Map(allActions(everyMeeting().filter((m) => from.has(m.id)).map(withoutTyped)).map((a) => [a.id, a])), items = shown.filter((a) => kept.has(a.id)).map((a) => ({ ...kept.get(a.id), done: a.done }));
  return { items: typed ? shown : items, n: shown.length - items.length };
}
/** A person's brief, as it goes out: {brief, n}. */
function briefOut(key, typed = pageTyped) {
  const every = everyMeeting(), all = personBrief(every, key), out = personBrief(every.map(withoutTyped), key), rows = (b) => [...b.theirActions, ...b.otherActions, ...b.decisions, ...b.questions].map((x) => `${x.meetingId}|${x.text}`), have = new Set(rows(out)), n = rows(all).filter((x) => !have.has(x)).length;
  return { brief: typed ? all : out, n, empty: !typed && n > 0 && !have.size };
}
async function copyAnswer(answer, typed = askScope !== "all" && sendTyped) {
  const all = askScope === "all", { text, count: n } = answerOut(answer, (all ? everyMeeting() : [meeting]).map((m) => ({ meeting: m, notes: userNotes(m) }))), again = () => { if (!all) setSendTyped(true); copyAnswer(answer, true); };
  if (!typed && !text) return onlyTypedHere(n, again);
  try { await navigator.clipboard.writeText(typed ? answer.text : text); putAway("Copied.", n, typed, again); } catch { toast("Couldn't copy.", true); }
}
function setSendTyped(yes) { sendTyped = yes; $("share-typed").checked = $("share-typed-menu").checked = yes; }
$("share-typed").onchange = (e) => { setSendTyped(e.target.checked); prepareShare(); };
$("share-typed-menu").onchange = (e) => setSendTyped(e.target.checked);
$("share-menu").addEventListener("toggle", () => {
  if (!$("share-menu").open) return;
  settleTyped(); const n = countTyped();
  $("typed-menu-row").hidden = !n; $("share-typed-menu-label").textContent = n === 1 ? "Include the line I typed" : `Include the ${n} lines I typed`; $("share-typed-menu").checked = sendTyped;
});

/** The file version: YAML front matter, notes with timestamps, action items as ticked/unticked tasks, transcript. */
function enhancedMarkdown() {
  const done = new Set(extractActions(meeting).filter((a) => a.done).map((a) => normaliseText(a.text)));
  return markdownExport(going().meeting, { isDone: (body) => done.has(normaliseText(parseItem(body).text)) });
}

$("btn-copy").onclick = () => copyOut((m) => toMarkdown(m.enhanced?.lines || [], m.segments, { tagged: false, chips: false }), { done: "Copied as Markdown." }, "Couldn't copy — use Download instead.");
$("btn-download").onclick = () => {
  settleTyped(); $("share-menu").open = false;
  saveFile(new Blob([enhancedMarkdown()], { type: "text/markdown" }), "md");
  const n = countTyped(); if (n && !sendTyped) toast(`Saved, without ${typedLines(n)}. To keep them in the file, tick “Include” at the top of the Share menu.`, false, 7000);
};
function saveFile(blob, ending) {
  const a = h("a", { href: URL.createObjectURL(blob), download: `${(meeting.title || "meeting").replace(/[^\p{L}\p{N}_\- ]+/gu, "").trim() || "meeting"}.${ending}` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("btn-share-short").onclick = async () => { lastShort = (await copyOut(shortText, { done: "Copied the short version: decisions, to-dos and open questions.", empty: "These notes have no decisions, to-dos or open questions to shorten to — use Copy for the full notes." })) || lastShort; };
$("btn-share-slack").onclick = () => copyOut(slackText, { done: "Copied — paste it into Slack." });
$("btn-share-email").onclick = async () => {
  settleTyped(); $("share-menu").open = false;
  const m = mailtoLink(going().meeting), n = countTyped(), without = n && !sendTyped ? `The email leaves out ${typedLines(n)}.` : "";
  if (m.truncated) { try { await navigator.clipboard.writeText(m.full); } catch { /* the email still has the first part */ } toast(`Long notes: the email has the start, and the full notes are on your clipboard to paste in. ${without}`, false, 7000); }
  else if (without) toast(without, false, 7000);
  lastMailto = m.href;
  location.href = m.href;
};
// ---- as a link that carries the note, or as a self-contained page ----

const APP_URL = "https://armaanmalhotra.github.io/meeting-notetaker/";
const AUDIO_LIMIT = 60e6;                                    // a bigger page is slow to open and hard to send
let sharing = null;                                          // {note, link, parts}: what the open share window would send
async function prepareShare() {
  const mine = (sharing = { ...sharing, link: null, note: shareable(going().meeting, { transcript: $("share-transcript").checked }) });
  const { note } = mine, n = countTyped();
  $("share-what").textContent = `This is exactly what they'll see. ${!n ? "" : sendTyped ? `It includes ${typedLines(n)} (the dark text). ` : `It leaves out ${typedLines(n)} and anything written from ${n === 1 ? "it" : "them"}. `}Your “My notes” page and your questions in Ask aren't sent.`;
  $("share-link").disabled = true;                            // until the link matches what's ticked
  $("share-warning").textContent = "Anyone you send it to can read it, and you can't take it back.";
  $("share-preview").replaceChildren(h("h1", {}, note.title), h("p", { class: "hint" }, dayOf(note)), ...noteElements(note));
  const url = new URL("shared.html", location.href); url.search = ""; url.hash = await packLink(note);
  if (sharing !== mine) return;
  mine.link = url.href;
  const fits = url.href.length <= LINK_LIMIT, audio = !$("share-audio-row").hidden && $("share-audio").checked;
  $("share-link").disabled = !fits || audio;
  $("share-link").classList.toggle("primary", fits && !audio); $("share-file").classList.toggle("primary", !fits || audio);
  $("share-warning").textContent = audio ? "A recording doesn't fit in a link, so send the file. Anyone who has it can read and hear this, and you can't take it back."
    : !fits ? `${note.segments.length ? "With the transcript, this note is" : "This note is"} too long for a link, so send the file. Anyone who has it can read it, and you can't take it back.`
      : "The link holds the whole note; nothing is uploaded. Anyone who gets the link can read it, and you can't take it back or change it later.";
}
$("btn-share-send").onclick = async () => {
  settleTyped(); $("share-menu").open = false; flushSave();
  const typedN = countTyped(); $("share-typed-row").hidden = !typedN; $("share-typed").checked = sendTyped; $("share-typed-label").textContent = typedN === 1 ? "Include the line I typed" : `Include the ${typedN} lines I typed`;
  const n = meeting.segments.length, size = audioParts.reduce((a, p) => a + p.blob.size, 0);
  $("share-transcript").checked = $("share-audio").checked = false;
  $("share-transcript").closest("label").hidden = !n;
  $("share-transcript-label").textContent = `Include the transcript: everything that was said (${n} ${n === 1 ? "line" : "lines"})`;
  $("share-audio-row").hidden = !size || size > AUDIO_LIMIT;
  $("share-audio-label").textContent = `Include the recording (${Math.max(0.1, size / 1e6).toFixed(1)} MB, in a file only)`;
  sharing = { parts: audioParts };
  const ready = prepareShare();                              // the page shows at once; the link follows
  $("share-dialog").showModal(); $("share-preview").scrollTop = 0;
  await ready;
};
$("share-transcript").onchange = $("share-audio").onchange = () => prepareShare();
$("share-dialog").addEventListener("close", () => { sharing = null; $("share-preview").replaceChildren(); });
$("share-link").onclick = async () => {
  try { await navigator.clipboard.writeText(sharing.link); toast("Link copied. Whoever you send it to can open it right away, without an account."); $("share-dialog").close(); }
  catch { toast("Couldn't copy the link. Save it as a file instead.", true); }
};
const asBase64 = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(",")[1] || ""); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
$("share-file").onclick = async () => {
  const { note, parts } = sharing, audio = [];
  if (!$("share-audio-row").hidden && $("share-audio").checked) for (const p of parts) audio.push({ type: p.blob.type || "audio/webm", data: await asBase64(p.blob) });
  saveFile(new Blob([notePage(note, { audio, app: APP_URL })], { type: "text/html" }), "html");
  toast("Saved as a web page. It opens in any browser, even offline.");
  $("share-dialog").close();
};
function setPrintHeader() {
  settleTyped({ ask: false });
  const { meeting: m } = going();
  document.body.classList.toggle("print-full", !!meeting.enhanced);
  $("print-notes").replaceChildren(...(meeting.enhanced ? noteElements({ lines: m.enhanced.lines.map((l) => ({ ...l, body: l.body || "", indent: (l.indent || "").length, cites: (l.citations || []).filter((i) => m.segments[i]).slice(0, 4) })), segments: m.segments.map((x) => ({ start: x.start })) }, document, { transcript: false }) : []));
  $("print-title").textContent = (meeting.enhanced ? m.title : meeting.title) || "Meeting notes";
  $("print-meta").textContent = `${new Date(meeting.createdAt).toLocaleString([], { dateStyle: "long", ...(meeting.shared ? {} : { timeStyle: "short" }) })}${meeting.duration ? ` · ${Math.max(1, Math.round(meeting.duration / 60))} min` : ""}`;
}
window.addEventListener("beforeprint", setPrintHeader);   // ⌘P too, not just the menu
window.addEventListener("afterprint", () => { const n = meeting.enhanced && !sendTyped ? countTyped() : 0; $("print-notes").replaceChildren(); if (n) toast(`The printed page leaves out ${typedLines(n)}. To print them too, tick “Include” at the top of the Share menu.`, false, 7000); });
$("btn-share-print").onclick = () => { $("share-menu").open = false; setPrintHeader(); window.print(); };
let lastShort = "";
let lastMailto = null;   // for tests (headless Chrome can't open a mail app)
document.addEventListener("click", (e) => { if (!e.target.closest("#share-menu")) $("share-menu").open = false; });

// ---------------- catch me up ----------------

async function catchUp() {
  if (!notBusy()) return;
  const now = session ? sessionOffset + session.transcriptTime() : (meeting.segments.at(-1)?.end ?? meeting.segments.at(-1)?.start ?? 0);
  const recent = meeting.segments.filter((s) => (s.start ?? 0) >= now - 300);
  const segs = recent.length ? recent : meeting.segments.slice(-12);
  if (!segs.length) { toast("Nothing to catch up on yet."); return; }
  const card = $("catchup");
  const body = h("div", { class: "streaming" });
  card.replaceChildren(h("h4", {}, "The last few minutes"), h("button", { class: "icon-btn close", onclick: () => { card.hidden = true; }, "aria-label": "Close" }, "✕"), body);
  card.hidden = false;
  setBusy("Catching up…");
  try {
    const res = await generate(aiConfig(), { system: PROMPTS.catchUp, segments: segs, effort: "low", maxTokens: 6000, signal: currentAbort.signal, task: deviceTask("catchUp", { segments: segs }),
      userText: `<user_notes>\n${escapeXml(userNotes().trim() || "(none)")}\n</user_notes>\n\nCatch me up on the transcript above.`, onText: (t) => { body.textContent = t; } });
    // Citations index into the excerpt we sent; map them back to positions in the full transcript.
    const lines = res.lines.map((l) => ({ text: l.text, citations: new Set([...l.citations].map((i) => segs[i]?.idx).filter((i) => i != null)) }));
    body.className = ""; body.replaceChildren(markdownBlock(lines));
    if (res.truncated) body.append(h("p", { class: "hint" }, "(Cut off — the AI hit its output limit.)"));
  } catch (e) { body.className = "err"; body.textContent = errorText(e); } finally { setBusy(null); }
}

/** Minimal Markdown (bullets/paragraphs/headings) with optional citation chips. */
function markdownBlock(lines) {
  const root = h("div");
  let ul = null;
  for (const l of lines) {
    const t = l.text.replace(/\s+$/, "");
    const cites = l.citations ? [...l.citations].sort((a, b) => a - b) : [];
    const b = t.match(/^\s*[-*•]\s+(.*)$/);
    if (b) { if (!ul) { ul = h("ul"); root.append(ul); } ul.append(h("li", {}, ...renderInline(b[1]), ...chips(cites))); continue; }
    ul = null;
    if (!t.trim()) continue;
    const hd = t.match(/^#+\s*(.*)$/);
    root.append(hd ? h("p", {}, h("b", {}, hd[1])) : h("p", {}, ...renderInline(t), ...chips(cites)));
  }
  return root;
}

// ---------------- ask ----------------

const RECIPES = [
  ["Follow-up email", "Write a short follow-up email to the attendees: thanks, decisions, action items with owners and dates."],
  ["Action items", "List the action items, grouped by owner. Mark anything with an unclear owner."],
  ["What did I miss?", "What were the most important moments I might have missed? Lead with anything that needs my reply."],
  ["Summary for my manager", "Write a 5-line summary for my manager: outcome, decisions, risks, next steps."],
  ["Open questions", "What questions were raised but not answered?"],
];

const RECIPES_ALL = [
  ["This week", "What happened in my meetings over the last 7 days? Group by meeting, newest first: decisions, commitments, open issues."],
  ["All open action items", "List every action item across my meetings that isn't clearly done yet, grouped by owner, with the meeting it came from."],
  ["Recurring topics", "Which topics keep coming up across meetings? For each: how it has changed over time, and where it stands now."],
  ["Unresolved questions", "Which questions were raised in my meetings and never answered?"],
];

let askScope = "meeting";          // "meeting" | "all"
let globalChat = store.loadGlobalChat();
const chatList = () => (askScope === "all" ? globalChat : meeting.chat);

function setAskScope(scope) {
  askScope = scope;
  for (const b of document.querySelectorAll("[data-scope]")) { const on = b.dataset.scope === scope; b.classList.toggle("active", on); b.setAttribute("aria-checked", String(on)); }
  $("ask-input").placeholder = scope === "all" ? "Ask all your notes" : "Ask anything";
  renderRecipes(); renderChat();
}

let customRecipes = store.loadRecipes();

function renderRecipes() {
  const mine = customRecipes.filter((r) => r.scope === "both" || r.scope === askScope);
  $("recipes").replaceChildren(...(askScope === "all" ? RECIPES_ALL : RECIPES).map(([label, q]) => h("button", { class: "chip-btn", onclick: () => ask(q, label) }, label)),
    ...mine.map((r) => h("span", { class: "recipe-custom" },
      h("button", { class: "chip-btn", title: r.prompt, onclick: () => ask(r.prompt, r.label) }, r.label),
      h("button", { class: "chip-btn edit", title: `Edit “${r.label}”`, "aria-label": `Edit recipe ${r.label}`, onclick: () => editRecipe(r) }, "✎"))),
    h("button", { class: "chip-btn add", title: "Save a question you ask often as a button", onclick: () => editRecipe(null) }, "New shortcut"));
}

/** Create (r = null, optionally prefilled) or edit a custom recipe. */
function editRecipe(r, prefill = "") {
  const d = $("recipe-dialog");
  $("recipe-heading").textContent = r ? "Edit recipe" : "New recipe";
  $("recipe-label").value = r?.label || "";
  $("recipe-prompt").value = r?.prompt || prefill;
  $("recipe-scope").value = r?.scope || askScope;
  $("recipe-delete").hidden = !r;
  $("recipe-form").onsubmit = (e) => {
    e.preventDefault();
    const label = $("recipe-label").value.trim(), prompt = $("recipe-prompt").value.trim();
    if (!label || !prompt) { toast("Give the recipe a label and a prompt.", true); return; }
    const next = { id: r?.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())), label, prompt, scope: $("recipe-scope").value, createdAt: r?.createdAt || Date.now(), updatedAt: Date.now() };
    customRecipes = r ? customRecipes.map((x) => (x.id === r.id ? next : x)) : [...customRecipes, next];
    if (!store.saveRecipes(customRecipes)) toast("Browser storage is full — couldn't save the recipe.", true);
    d.close(); renderRecipes(); toast(r ? "Recipe updated." : `Saved “${label}”.`);
  };
  $("recipe-delete").onclick = () => {
    if (!r || !confirm(`Delete the recipe “${r.label}”?`)) return;
    customRecipes = customRecipes.filter((x) => x.id !== r.id); store.saveRecipes(customRecipes);
    d.close(); renderRecipes(); toast("Recipe deleted.");
  };
  $("recipe-cancel").onclick = () => d.close();
  d.showModal();
  $("recipe-label").focus();
}

function renderChat() {
  $("chat").replaceChildren(...chatList().map((m) => m.role === "user"
    ? h("div", { class: "msg user" }, m.label || m.text,
      m.label ? null : h("button", { class: "save-recipe", title: "Save this question as a recipe button", "aria-label": "Save as recipe", onclick: () => editRecipe(null, m.text) }, "☆"))
    : h("div", { class: "msg assistant" }, m.updated ? h("p", { class: "hint updated" }, "Updated after a closer look") : null,
      h("button", { class: "chip-btn copy", onclick: () => copyAnswer(m) }, "Copy"),
      markdownBlock((m.lines || [{ text: m.text }]).map((l) => ({ text: l.text, citations: new Set(l.citations || []) }))))));
  $("chat").scrollTop = $("chat").scrollHeight;
}

// The small search model for Ask. Answers never wait for it: until it's here, the words alone decide. It is only
// downloaded after a yes (settings.askModel: undefined = not asked yet, true, false).
let offered = false;                                         // the question is on screen
let later = null;                                            // {id, question, text}: the last quick answer, to look at again
const onMobileData = () => navigator.connection?.saveData === true || navigator.connection?.type === "cellular";
/** Score the lines of these meetings against the question; null when the model isn't there (yet). */
async function closerLook(question, meetings) {
  if (!onDevice() || !ranker.ready || !needsSearch(question)) return null;
  try {
    const out = new Map(), share = Math.ceil(ranker.room / meetings.length);
    for (const m of meetings) if (m.segments?.length) out.set(m.id, await ranker.relevance(question, m.segments, { hints: likelyLines(question, m), max: share }));
    return out;
  } catch { return null; }
}
function betterLater(m, question) {
  later = { id: m.id, question, text: m.chat.at(-1).text };
  wantAskModel();
}
/** After a quick answer: fetch the model if that was agreed to, or ask, once. */
function wantAskModel() {
  if (settings.askModel || settings.askModelHere) getAskModel();
  else if (settings.askModel === undefined) {                  // after the first answer, and once more when one comes back empty
    const empty = !(meeting.chat.at(-1)?.lines || []).some((l) => l.citations?.length), before = settings.askOffers || 0;
    offered = before === 0 || (before === 1 && empty);
    if (offered) { settings.askOffers = before + 1; store.saveSettings(settings); }
    renderAskModel();
  }
}
function answerAskModel(yes) {
  offered = false; settings.askModel = yes; store.saveSettings(settings);
  if (yes) getAskModel(); else { later = null; renderAskModel(); toast("OK. You can change this in Settings."); }
}
function getAskModel() {
  if (!ranker.possible || ranker.ready) return;
  ranker.load(renderAskModel).then(async () => { if (!settings.askModelHere) { settings.askModelHere = true; store.saveSettings(settings); } renderAskModel(); await lookAgain(); }, () => { ranker.failed = true; renderAskModel(); });
  ranker.failed = false; renderAskModel();
}
/** The model has arrived: go over the last quick answer again, and say so if it changed. */
async function lookAgain() {
  const l = later; later = null;
  const same = () => l && l.id === meeting.id && meeting.chat.at(-1)?.text === l.text && !busy;
  if (!same()) return;
  const search = await closerLook(l.question, [meeting]);
  if (!search || !same()) return;
  const lines = instantAsk({ ...deviceTask("ask", { question: l.question, notes: userNotes(), relevance: search.get(meeting.id) }), segments: meeting.segments }).map((x) => ({ text: x.text, citations: [...x.citations] }));
  if (lines.map((x) => x.text).join("\n") === l.text) return;
  Object.assign(meeting.chat.at(-1), { lines, text: lines.map((x) => x.text).join("\n"), updated: true });
  if (askScope === "meeting") renderChat();
  save();
}
function renderAskModel() {
  const el = $("ask-model"), loading = !!ranker.loading && !ranker.ready;
  el.hidden = ranker.ready || !ranker.possible || !(loading || ranker.failed || offered);
  if (el.hidden) return;
  if (loading) el.replaceChildren(`Getting better at finding answers: ${Math.round(ranker.share * 100)}% of ${RANK_MODEL.download}, once. It stays on this device.`);
  else if (ranker.failed) el.replaceChildren("The search model didn't download, so answers go by the words alone. ", h("button", { class: "link", onclick: getAskModel }, "Try again"));
  else el.replaceChildren(h("span", {}, `This answer comes from matching words. A small search model (${RANK_MODEL.download}, once) finds the right moment more often, on this device.${onMobileData() ? " You seem to be on mobile data." : ""}`),
    h("span", { class: "choices" }, h("button", { class: "btn primary", onclick: () => answerAskModel(true) }, `Download ${RANK_MODEL.download}`), h("button", { class: "btn", onclick: () => answerAskModel(false) }, "No thanks")));
}

async function ask(question, label) {
  if (askScope === "all") return askAll(question, label);
  if (!notBusy()) return false;
  if (!meeting.segments.length && !meeting.notes.trim()) { toast("Record or write something first. Ask answers from this note."); return; }
  showSide("ask");
  meeting.chat.push({ role: "user", text: question, label });
  const live = h("div", { class: "msg assistant streaming" });
  renderChat(); $("chat").append(live);
  setBusy("Answering…");
  const asked = meeting, search = await closerLook(question, [meeting]);
  const history = meeting.chat.slice(-7, -1).map((m) => `${m.role === "user" ? "User" : "You"}: ${m.text}`).join("\n\n");
  const enhancedMd = meeting.enhanced ? toMarkdown(meeting.enhanced.lines, meeting.segments, { tagged: false, chips: false }) : "";
  try {
    const res = await generate(aiConfig(), { system: PROMPTS.ask, segments: meeting.segments, effort: "medium", maxTokens: 12000, signal: currentAbort.signal, task: deviceTask("ask", { question, notes: userNotes(), relevance: search?.get(asked.id) || null }),
      userText: [contextBlock(), `<user_notes>\n${escapeXml(userNotes().trim() || "(none)")}\n</user_notes>`,
        enhancedMd ? `<enhanced_notes>\n${escapeXml(enhancedMd)}\n</enhanced_notes>` : "",
        history ? `<conversation_so_far>\n${escapeXml(history)}\n</conversation_so_far>` : "",
        `<question>\n${escapeXml(question)}\n</question>`].filter(Boolean).join("\n\n"),
      onText: (t) => { live.textContent = t; $("chat").scrollTop = $("chat").scrollHeight; } });
    const lines = res.lines.map((l) => ({ text: l.text, citations: [...l.citations] }));
    if (res.truncated) lines.push({ text: "_(Cut off — the AI hit its output limit.)_", citations: [] });
    meeting.chat.push({ role: "assistant", text: lines.map((l) => l.text).join("\n"), lines });
    if (onDevice() && !search && needsSearch(question)) betterLater(asked, question);
  } catch (e) {
    meeting.chat.push({ role: "assistant", text: errorText(e) });
  } finally { setBusy(null); if (askScope === "meeting") renderChat(); save(); }
}

/** Every saved meeting (with the open one's latest state), newest first, as text blocks within a size budget. */
/** Every saved meeting, with the open one's latest (possibly unsaved) state. */
function everyMeeting() {
  flushSave();
  const list = store.loadMeetings().filter((m) => m.id !== meeting.id);
  if (meeting.notes.trim() || meeting.segments.length || meeting.enhanced) list.push(meeting);
  return list;
}

function allMeetingsContext(budget = 300000, only = null) {
  const list = everyMeeting().filter((m) => !only || only(m));
  list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const blocks = []; let used = 0, skipped = 0;
  for (const m of list) {
    const d = new Date(m.createdAt || Date.now());
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    let body;
    if (m.enhanced?.lines?.length) body = toMarkdown(m.enhanced.lines, m.segments || [], { tagged: false, chips: false });
    else {
      const tr = (m.segments || []).map((x) => `[${shortTs(x.start)}] ${x.speaker ? x.speaker + ": " : ""}${x.text}`).join("\n");
      body = `Notes:\n${m.notes?.trim() || "(none)"}\n\nTranscript:\n${tr.length > 40000 ? tr.slice(0, 40000) + "\n[… transcript shortened]" : tr || "(none)"}`;
    }
    const block = `<meeting title="${escapeXml(m.title || "Untitled meeting")}" date="${date}">\n${escapeXml(body.trim())}\n</meeting>`;
    if (used + block.length > budget) { skipped++; continue; }
    blocks.push(block); used += block.length;
  }
  return { text: blocks.join("\n\n"), count: blocks.length, skipped };
}

async function askAll(question, label, { only = null } = {}) {
  if (!notBusy()) return false;
  const ctx = allMeetingsContext(300000, only);
  if (!ctx.count) { toast("No notes yet. Make one first, then ask about it."); return; }
  showSide("ask");
  globalChat = store.loadGlobalChat();                        // another tab may have cleared it
  globalChat.push({ role: "user", text: question, label });
  const live = h("div", { class: "msg assistant streaming" });
  renderChat(); $("chat").append(live);
  setBusy("Reading all your notes…");
  const every = everyMeeting().filter((m) => !only || only(m)), withTalk = every.filter((m) => m.segments?.length).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const search = withTalk.length && withTalk.length <= 6 ? await closerLook(question, withTalk) : null;
  const history = globalChat.slice(-7, -1).map((m) => `${m.role === "user" ? "User" : "You"}: ${m.text}`).join("\n\n");
  const today = new Date();
  try {
    const res = await generate(aiConfig(), { system: PROMPTS.askAll, segments: [], effort: "medium", maxTokens: 12000, signal: currentAbort.signal, task: { kind: "askAll", question, meetings: every, relevance: search },
      userText: [`<meetings count="${ctx.count}">\n${ctx.text}\n</meetings>`,
        `Today is ${today.toLocaleDateString("en-CA")} (${today.toLocaleDateString("en-US", { weekday: "long" })}).${ctx.skipped ? ` ${ctx.skipped} older meeting(s) didn't fit and were left out.` : ""}`,
        history ? `<conversation_so_far>\n${escapeXml(history)}\n</conversation_so_far>` : "",
        `<question>\n${escapeXml(question)}\n</question>`].filter(Boolean).join("\n\n"),
      onText: (t) => { live.textContent = t; $("chat").scrollTop = $("chat").scrollHeight; } });
    const lines = res.lines.map((l) => ({ text: l.text, citations: [] }));
    if (res.truncated) lines.push({ text: "_(Cut off — the AI hit its output limit.)_", citations: [] });
    globalChat.push({ role: "assistant", text: lines.map((l) => l.text).join("\n"), lines });
    if (onDevice() && !search && needsSearch(question)) wantAskModel();
  } catch (e) {
    globalChat.push({ role: "assistant", text: errorText(e) });
  } finally { setBusy(null); store.saveGlobalChat(globalChat); if (askScope === "all") renderChat(); }
}

for (const b of document.querySelectorAll("[data-scope]")) b.onclick = () => setAskScope(b.dataset.scope);

// Downloaded on an earlier visit: have it ready by the time the question is typed.
$("ask-input").addEventListener("focus", () => { if (onDevice() && settings.askModelHere && settings.askModel !== false) getAskModel(); });
$("ask-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("ask-input").value.trim();
  if (q && notBusy()) { $("ask-input").value = ""; ask(q); }   // keep the typed question if we can't send it yet
});

// ---------------- library ----------------

let libraryFolder = null;   // folder shown in the library (null = all meetings)

const FIELD_NAME = { notes: "My notes", enhanced: "Full notes", transcript: "Transcript", attendees: "People" };
const marked = (text, terms) => highlight(text, terms).map((r) => (r.hit ? h("mark", {}, r.text) : r.text));

function deleteFromLibrary(m) {
  if (m.id === meeting.id && (session || busy)) { toast("Stop the recording first."); return false; }
  if (m.id === meeting.id && savePending === meeting) flushSave();      // so Undo brings back the last words typed too
  if (undoCut?.id === m.id) finishCut();
  const putBack = store.deleteMeeting(m.id);
  if (m.id === meeting.id) { if (savePending === meeting) savePending = null; switchTo(newMeeting()); }
  renderLibrary(); scheduleActionsCount();
  toast(`Deleted “${m.title || "New note"}”. `, false, 10000, { label: "Undo", run: async () => {
    const ok = await putBack().catch(() => false);
    renderLibrary(); scheduleActionsCount();
    toast(ok ? "Your note is back." : "It couldn't be put back completely. This browser may be out of space.", !ok);
  } });
  return true;
}

/** Open a search hit; transcript/AI-note hits also jump to that moment. */
async function openHit(m, sn) {
  if (m.id !== meeting.id) { await openMeeting(m.id); if (meeting.id !== m.id) return; }
  showNote();
  if (sn?.field === "enhanced") showTab("enhanced");
  if (sn?.start != null || sn?.idx != null) { showSide("transcript"); playAt(sn.start, sn.idx); }
}

function renameFolder(name) {
  const v = prompt(`Rename the folder “${name}”.\nLeave it empty to remove the folder (its meetings are kept).`, name);
  if (v == null) return;
  const next = v.trim().replace(/\s+/g, " ").slice(0, 40);
  flushSave();
  const list = store.loadMeetings();
  for (const m of list) if (m.folder === name) { if (next) m.folder = next; else delete m.folder; }
  if (!store.saveMeetings(list)) { toast("Browser storage is full. Back up your notes in Settings, then delete old ones.", true); return; }
  if (meeting.folder === name) { if (next) meeting.folder = next; else delete meeting.folder; }
  libraryFolder = next || null;
  renderLibrary(); renderMeta();
}

const when = (m) => m.calendar?.start ?? m.createdAt ?? 0;

function renderLibrary() {
  const q = $("library-search").value.trim();
  const all = store.loadMeetings();
  const fl = folders(all);
  if (libraryFolder != null && !fl.some((f) => f.name === libraryFolder)) libraryFolder = null;
  $("library-folders").hidden = !fl.length;
  $("library-folders").replaceChildren(
    h("button", { class: `chip-btn${libraryFolder == null ? " on" : ""}`, "aria-pressed": String(libraryFolder == null), onclick: () => { libraryFolder = null; renderLibrary(); } }, `All (${all.length})`),
    ...fl.map((f) => h("button", { class: `chip-btn${libraryFolder === f.name ? " on" : ""}`, "aria-pressed": String(libraryFolder === f.name),
      title: libraryFolder === f.name ? "Click again to rename or remove this folder" : `Show only “${f.name}”`,
      onclick: () => { if (libraryFolder === f.name) renameFolder(f.name); else { libraryFolder = f.name; renderLibrary(); } } }, `${f.name} (${f.count})`)));
  const results = searchMeetings(all, q, { folder: libraryFolder });
  const terms = parseQuery(q).terms;
  $("library-count").textContent = q || libraryFolder != null ? `${results.length} of ${all.length}` : "";
  const first = !all.length;
  $("home-title").textContent = first ? "Write a little. Get the whole meeting." : "Notes";
  $("home-lead").hidden = !first; $("home-find").hidden = first; $("library").classList.toggle("first-run", first);
  const byDay = !q;                                          // search results are ranked, so they aren't grouped by day
  let day = "";
  const rows = [];
  for (const { meeting: m, snippets } of byDay ? [...results].sort((a, b) => when(b.meeting) - when(a.meeting)) : results) {
    const at = new Date(when(m)), label = dayName(at.getTime());
    if (byDay && label !== day) { day = label; rows.push(h("li", { class: "day" }, label)); }
    const mins = Math.round((m.duration || 0) / 60);
    const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    rows.push(h("li", { class: m.id === meeting.id ? "current" : "", onclick: () => openHit(m, null) },
      h("span", { class: "doc" }, icon("note")),
      h("div", { class: "grow" },
        h("button", { class: "t", type: "button", onclick: (e) => { e.stopPropagation(); openHit(m, null); } }, marked(m.title || "New note", terms)),
        h("div", { class: "meta" }, [m.engine === "sample" && "Example", m.shared ? (byDay ? "Sent to you" : label) : byDay ? time : `${label}, ${time}`, mins && `${mins} min`, m.attendees?.length && m.attendees.slice(0, 3).join(", "), m.folder && libraryFolder == null && m.folder].filter(Boolean).join(" · ")),
        ...snippets.map((sn) => h("button", { type: "button", class: "snip", title: sn.start != null ? `Open at ${shortTs(sn.start)}` : "Open",
          onclick: (e) => { e.stopPropagation(); openHit(m, sn); } },
          h("span", { class: "from" }, `${FIELD_NAME[sn.field] || "Note"} `), ...marked(sn.text, terms), sn.start != null ? h("span", { class: "ts" }, ` ${shortTs(sn.start)}`) : null))),
      h("button", { class: "icon-btn del", title: "Delete", "aria-label": `Delete ${m.title || "note"}`, onclick: (e) => { e.stopPropagation(); deleteFromLibrary(m); } }, icon("trash"))));
  }
  if (!rows.length && !first) rows.push(h("li", { class: "meta" }, "No notes match."));
  $("library-list").replaceChildren(...rows);
  renderStorage(); renderBackupNudge(all);
}

/** How full this browser's notes storage is (localStorage; audio is stored separately and not counted). */
function renderStorage() {
  const u = storageUse();
  const pct = Math.round(u.fraction * 100);
  $("storage-bar").value = u.fraction;
  $("storage-text").textContent = pct >= 80 ? `Notes storage ${pct}% full — back up, then delete old meetings.` : `Notes storage: ${pct < 1 ? "under 1" : pct}% used (this browser only).`;
  $("storage-meter").classList.toggle("warn", pct >= 80);
}

async function openMeeting(id) {
  if (id === meeting.id) { showNote(); return; }
  if (!canSwitch()) return;
  const m = store.loadMeetings().find((x) => x.id === id);
  if (!m) return;
  store.opened(m); switchTo({ ...newMeeting(), ...m });
  showNote();
}

function loadIntoUI() {
  setTitle(meeting.title);
  renderMeta();
  editor.value = meeting.notes; renderBackdrop(); noted = new Set(); elsewhere = "";
  renderTranscript(); renderEnhanced(); renderChat(); autoTemplate();
  $("catchup").hidden = true; setSendTyped(false); if ($("banner").classList.contains("typed")) banner(null);
  settleTyped({ ask: false });                              // a line deleted just before the page was closed
  showTab(meeting.enhanced ? "enhanced" : "mine");
  $("timer").textContent = shortTs(meeting.duration);
  renderStatus(); renderLibrary(); loadMeetingAudio();
}

$("library-search").addEventListener("input", renderLibrary);

/** Download every meeting (notes, transcript, enhanced notes, chat — not audio) as one JSON file. */
$("btn-export").onclick = () => {
  flushSave();
  const data = { app: "meeting-notetaker", version: 1, exportedAt: new Date().toISOString(), meetings: store.loadMeetings(), recipes: customRecipes, ...(store.damagedText() ? { damaged: store.damagedText() } : {}) };
  if (!data.meetings.length && !data.recipes.length) { toast("No meetings to back up yet."); return; }
  const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" })), download: `meeting-notes-backup-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  settings.lastBackupAt = Date.now(); store.saveSettings(settings);
  renderBackupNudge();
  toast(`Downloaded ${data.meetings.length} meeting(s). Audio isn't included. Keep the file somewhere safe (iCloud Drive, Google Drive…).`);
};
$("btn-backup-now").onclick = () => $("btn-export").click();

/** "3 meetings changed since your last backup" notice at the top of the library. */
function renderBackupNudge(all = store.loadMeetings()) {
  const b = store.backupStatus(all, settings.lastBackupAt);
  $("backup-nudge").hidden = !b.due;
  if (b.due) $("backup-nudge-text").textContent = `${b.changed} note${b.changed === 1 ? "" : "s"} ${b.days == null ? "never backed up" : `changed since your last backup (${b.days} days ago)`}. Notes live only in this browser.`;
  return b.due;
}
let nudgedThisSession = false;
/** One gentle reminder per session, after a meeting is enhanced. */
function backupNudge() {
  if (nudgedThisSession || !store.backupStatus(store.loadMeetings(), settings.lastBackupAt).due) return false;
  nudgedThisSession = true;
  toast("Notes live only in this browser. Back them up now and then in Settings.", false, 8000);
  return true;
}
$("btn-import").onclick = () => $("import-input").click();
$("import-input").addEventListener("change", async (e) => {
  const f = e.target.files?.[0]; e.target.value = "";
  if (!f) return;
  try {
    const r = importMeetings(JSON.parse(await f.text())), some = (k) => `${k} ${k === 1 ? "note" : "notes"}`;
    renderLibrary();
    toast([r.left ? `This backup is too big for this browser's storage. ${r.added ? `The newest ${r.added} of ${r.added + r.left} notes are back. The others are still in the file.` : "None of it fits. Delete some old notes and try again."}` : r.added ? `Restored ${some(r.added)}.` : "Nothing new in that backup.", r.repaired && `${some(r.repaired)} had a damaged part, which was mended or left out.`, r.unreadable && `${some(r.unreadable)} couldn't be read.`].filter(Boolean).join(" "), !!r.left, r.left ? 15000 : r.repaired || r.unreadable ? 9000 : undefined);
  } catch (err) { toast(`That doesn't look like a Meeting Notetaker backup (${err.message}).`, true); }
});

/** Merge a backup into this browser: new meetings are added; a meeting that exists is replaced only if the backup is newer. */
function importMeetings(data) {
  const incoming = Array.isArray(data) ? data : data?.meetings;
  if (!Array.isArray(incoming)) throw new Error("no meetings list");
  if (Array.isArray(data?.recipes)) importRecipes(data.recipes);
  const have = new Map(store.loadMeetings().map((m) => [m.id, m])), fresh = [];
  const n = { added: 0, repaired: 0, unreadable: 0 }, age = (m) => m.updatedAt || m.createdAt || 0;
  for (const raw of incoming) {
    const { meeting: m, mended } = repairMeeting(raw);
    if (!m) { n.unreadable++; continue; }
    const cur = have.get(m.id);
    if (cur && (cur.updatedAt || 0) >= (m.updatedAt || 0)) continue;
    if (m.id === meeting.id) continue;   // never overwrite the open meeting underneath the user
    fresh.push({ m: holdCuts({ ...newMeeting(), ...m }, [...(cur?.cuts || []), ...(m.cuts || [])]), mended });
  }
  // Newest first. If they don't all fit, as many as do, with some room left to go on taking notes.
  fresh.sort((a, b) => age(b.m) - age(a.m));
  const before = [...have.values()], put = (k) => { const all = new Map(have); for (const { m } of fresh.slice(0, k)) all.set(m.id, m); return store.saveMeetings([...all.values()].sort((a, b) => age(b) - age(a))); };
  let fits = fresh.length;
  if (fits && !put(fits)) {
    let low = 0, high = fits - 1;
    while (low < high) { const mid = Math.ceil((low + high) / 2); if (put(mid) && store.hasRoom()) low = mid; else high = mid - 1; }
    fits = low; if (!fits) store.saveMeetings(before); else put(fits);
    n.left = fresh.length - fits;
  }
  n.added = fits; n.repaired = fresh.slice(0, fits).filter((x) => x.mended).length;
  return n;
}

// ---------------- action items (across meetings) ----------------

function shownActions() {
  const all = allActions(everyMeeting());
  const who = $("actions-owner").value, q = $("actions-search").value.trim().toLowerCase(), showDone = $("actions-show-done").checked;
  return all.filter((it) => (showDone || !it.done)
    && (who === "" || (who === "\u0000none" ? !it.owner : it.owner === who))
    && (!q || `${it.owner || ""} ${it.text} ${it.meetingTitle} ${it.due || ""}`.toLowerCase().includes(q)));
}

// The badge re-reads every meeting, so it's refreshed a moment after saving, not on every keystroke.
let actionsCountTimer = null;
function scheduleActionsCount() { clearTimeout(actionsCountTimer); actionsCountTimer = setTimeout(updateActionsCount, 1500); }
function updateActionsCount() {
  clearTimeout(actionsCountTimer);
  const every = everyMeeting(), open = allActions(every).filter((it) => !it.done).length;
  $("btn-people").hidden = peopleIndex(every).length < 2;       // a page about one person, or nobody, isn't worth a button
  $("actions-count").textContent = String(open); $("actions-count").hidden = !open;
  $("btn-actions").setAttribute("aria-label", open ? `Action items (${open} open)` : "Action items");
}

function renderActions() {
  const all = allActions(everyMeeting());
  const sel = $("actions-owner"), keep = sel.value;
  const people = owners(all);
  sel.replaceChildren(h("option", { value: "" }, "Everyone"), ...people.map((p) => h("option", { value: p }, p)),
    all.some((it) => !it.owner) ? h("option", { value: "\u0000none" }, "No owner yet") : null);
  sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
  const items = shownActions();
  $("actions-list").replaceChildren(...(items.length ? items.map((it) => h("li", { class: it.done ? "done" : "" },
    h("input", { type: "checkbox", checked: it.done, "aria-label": `Done: ${it.text}`, onchange: (e) => setActionDone(it, e.target.checked) }),
    h("div", { class: "grow" },
      h("div", { class: "t" }, it.owner ? h("span", { class: "who" }, `${it.owner}: `) : null, it.text, it.due ? h("span", { class: "due" }, it.due) : null),
      h("div", { class: "meta" },
        h("button", { title: "Open this meeting", onclick: () => openAction(it) }, it.meetingTitle),
        ` · ${new Date(it.date).toLocaleDateString([], { dateStyle: "medium" })}`,
        it.at != null ? [" · ", h("button", { title: "Open the meeting at the moment this was said", onclick: () => openAction(it, true) }, shortTs(it.at))] : null))))
    : [h("li", { class: "meta" }, all.length ? "Nothing matches — try “Everyone” or tick “Done”." : "No action items yet. Jobs people take on in your meetings show up here.")]));
  const { n } = actionsOut(); $("actions-typed-row").hidden = !n; $("actions-typed-label").textContent = includeLabel(n); $("actions-typed").checked = pageTyped;
  updateActionsCount();
}

/** Tick an item off. Saved in that meeting (so backups carry it), without reordering the library. */
function setActionDone(it, done) {
  const apply = (m) => { m.actionsDone = { ...(m.actionsDone || {}) }; if (done) m.actionsDone[it.id] = Date.now(); else delete m.actionsDone[it.id]; };
  if (it.meetingId === meeting.id) { apply(meeting); save(); flushSave(); }
  else if (!store.patchMeeting(it.meetingId, apply)) { toast("Browser storage is full — couldn't save that.", true); return; }
  renderActions();
}

async function openAction(it, play = false) {
  if (it.meetingId !== meeting.id) { await openMeeting(it.meetingId); if (meeting.id !== it.meetingId) return; }
  $("actions").hidden = true; showNote();
  showTab("enhanced");
  if (play && it.at != null) { showSide("transcript"); playAt(it.at, it.citations[0]); }
}

$("btn-actions").onclick = () => { $("people").hidden = true; settleTyped({ ask: false }); pageTyped = false; outSeen.clear(); renderActions(); $("actions").hidden = false; };
$("actions-typed").onchange = (e) => setPageTyped(e.target.checked);
$("btn-actions-close").onclick = () => { $("actions").hidden = true; };
$("actions-owner").onchange = renderActions;
$("actions-show-done").onchange = renderActions;
$("actions-search").oninput = renderActions;
const withThem = (button) => () => { setPageTyped(true); $(button).click(); };
$("btn-actions-copy").onclick = () => {
  const { items, n } = actionsOut(); if (n && !items.length) return onlyTypedHere(n, withThem("btn-actions-copy"));
  navigator.clipboard.writeText(actionsMarkdown(items)).then(() => putAway("Copied as a checklist.", n, pageTyped, withThem("btn-actions-copy")), () => toast("Couldn't copy — use Download instead.", true));
};
$("btn-actions-download").onclick = () => {
  const { items, n } = actionsOut(); if (n && !items.length) return onlyTypedHere(n, withThem("btn-actions-download"));
  if (n && !pageTyped) putAway("Saved.", n, false, withThem("btn-actions-download"));
  const a = h("a", { href: URL.createObjectURL(new Blob([actionsMarkdown(items)], { type: "text/markdown" })), download: `action-items-${new Date().toISOString().slice(0, 10)}.md` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

$("btn-actions-ics").onclick = () => {
  const { items, n } = actionsOut(); if (n && !items.length) return onlyTypedHere(n, withThem("btn-actions-ics"));
  const r = actionsIcs(items);
  if (!r.added) { toast("None of the open items shown has a clear due date (like “Friday” or “Dec 21”).", true); return; }
  const a = h("a", { href: URL.createObjectURL(new Blob([r.text], { type: "text/calendar" })), download: `action-items-${new Date().toISOString().slice(0, 10)}.ics` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  lastIcs = r.text;
  toast(`${r.added} item${r.added === 1 ? "" : "s"} with due dates saved as a calendar file. Open it to add them to your calendar.${r.skipped ? ` ${r.skipped} without a clear date ${r.skipped === 1 ? "was" : "were"} left out.` : ""}${n && !pageTyped ? ` It leaves out ${typedLines(n)}.` : ""}`, false, 8000, n && !pageTyped ? { label: n === 1 ? "Include it" : "Include them", run: withThem("btn-actions-ics") } : null);
};
let lastIcs = "";

/** Recipes from a backup: new ones are added, a newer copy of one we have replaces it. */
function importRecipes(list) {
  const have = new Map(customRecipes.map((r) => [r.id, r]));
  for (const r of list) {
    if (!r || typeof r.id !== "string" || typeof r.label !== "string" || typeof r.prompt !== "string") continue;
    const cur = have.get(r.id);
    if (cur && (cur.updatedAt || 0) >= (r.updatedAt || 0)) continue;
    have.set(r.id, { id: r.id, label: r.label.slice(0, 40), prompt: r.prompt.slice(0, 4000), scope: ["meeting", "all", "both"].includes(r.scope) ? r.scope : "both", createdAt: r.createdAt || Date.now(), updatedAt: r.updatedAt || Date.now() });
  }
  customRecipes = [...have.values()]; store.saveRecipes(customRecipes); renderRecipes();
}

// ---------------- people ----------------

const fmtDate = (ms) => new Date(ms).toLocaleDateString([], { dateStyle: "medium" });

function renderPeople() {
  $("people-heading").textContent = "People";
  const all = peopleIndex(everyMeeting());
  $("people-body").replaceChildren(
    h("p", { class: "hint" }, "Everyone named in your meetings: renamed speakers, action-item owners and calendar attendees. Click a person for a brief before you meet them again."),
    h("ul", { class: "library-list people-list" }, ...(all.length ? all.map((p) => h("li", { onclick: () => renderPerson(p.key) },
      h("div", { class: "grow" }, h("div", { class: "t" }, p.name),
        h("div", { class: "meta" }, `${p.meetings.length} meeting${p.meetings.length === 1 ? "" : "s"} ${p.nextSeen ? ` · next ${fmtDate(p.nextSeen)}` : ""}${p.lastSeen ? ` · last ${fmtDate(p.lastSeen)}` : ""}`))))
      : [h("li", { class: "meta" }, "No names yet. Click a speaker label in a transcript (e.g. “Speaker 2:”) to name them, or record a meeting with action items.")])));
}

async function copyBrief(key) {
  const { brief, n, empty } = briefOut(key), again = () => { setPageTyped(true); copyBrief(key); }; if (empty) return onlyTypedHere(n, again);
  try { await navigator.clipboard.writeText(briefMarkdown(brief)); putAway("Brief copied.", n, pageTyped, again); } catch { toast("Couldn't copy.", true); }
}

function renderPerson(key) {
  settleTyped({ ask: false }); pageTyped = false; outSeen.clear();
  const b = personBrief(everyMeeting(), key), { n: typedN } = briefOut(key);
  $("people-heading").textContent = b.name;
  const actionLi = (a, withOwner) => h("li", {}, withOwner && a.owner ? h("b", {}, `${a.owner}: `) : null, a.text, a.due ? h("span", { class: "due" }, ` ${a.due}`) : null, " ",
    h("button", { class: "back-btn src", title: "Open that meeting", onclick: () => { $("people").hidden = true; openMeeting(a.meetingId); } }, `— ${a.meetingTitle}`));
  const textLi = (x) => h("li", {}, x.text, " ", h("span", { class: "src" }, `— ${x.meetingTitle}`));
  $("people-body").replaceChildren(
    h("button", { class: "back-btn", onclick: renderPeople }, "← Everyone"),
    h("div", { class: "brief" },
      h("p", { class: "hint" }, [b.next && `Next: “${b.next.title}”, ${fmtDate(b.next.date)}`, b.last && `Last met ${fmtDate(b.last.date)} in “${b.last.title}”`, `${b.meetings.length} meeting${b.meetings.length === 1 ? "" : "s"} together`].filter(Boolean).join(" · ")),
      h("div", { class: "brief-tools" },
        h("button", { class: "chip-btn", title: "Ask the AI for a short brief from every meeting with this person", onclick: () => prepWithAI(b) }, "Prep me"),
        h("button", { class: "chip-btn", onclick: () => copyBrief(key) }, "Copy brief")),
      typedN ? h("label", { class: "check small" }, h("input", { type: "checkbox", id: "brief-typed", onchange: (e) => setPageTyped(e.target.checked) }), h("span", {}, includeLabel(typedN))) : null,
      b.theirActions.length ? [h("h3", {}, `${b.name} owes`), h("ul", {}, ...b.theirActions.map((a) => actionLi(a, false)))] : null,
      b.otherActions.length ? [h("h3", {}, "Other open items from your meetings together"), h("ul", {}, ...b.otherActions.map((a) => actionLi(a, true)))] : null,
      b.decisions.length ? [h("h3", {}, "Recent decisions"), h("ul", {}, ...b.decisions.map(textLi))] : null,
      b.questions.length ? [h("h3", {}, "Still open"), h("ul", {}, ...b.questions.map(textLi))] : null,
      h("h3", {}, "Meetings"),
      h("ul", { class: "library-list" }, ...b.meetings.map((m) => h("li", { onclick: () => { $("people").hidden = true; openMeeting(m.id); } },
        h("div", { class: "grow" }, h("div", { class: "t" }, m.title), h("div", { class: "meta" }, `${fmtDate(m.date)}`)))))));
}

/** "Prep me": Ask across only the meetings with this person, in the All-meetings chat. */
function prepWithAI(b) {
  $("people").hidden = true;
  if (!atHome()) showHome();
  setAskScope("all"); showSide("ask");
  askAll(`Prepare me for my next conversation with ${b.name}. In under 200 words: what we last discussed and when, what they're waiting on from me, what they owe me, open questions, and one or two smart things to raise. Cite the meeting for each point.`,
    `Prep me: ${b.name}`, { only: (m) => peopleInMeeting(m).some((p) => p.key === b.key) });
}

$("btn-people").onclick = () => { $("actions").hidden = true; renderPeople(); $("people").hidden = false; };
$("btn-people-close").onclick = () => { $("people").hidden = true; };

// ---------------- settings ----------------

const dlg = $("settings");
let draftKeys = {};          // keys typed in the dialog but not saved yet, per provider
let shownProvider = null;
const needsKey = (p) => p.kind !== "mock" && p.kind !== "device";
function openSettings(focus) {
  draftKeys = { ...keys }; shownProvider = null;
  const sp = $("s-provider");
  sp.replaceChildren(...Object.entries(PROVIDERS).filter(([id]) => id !== "mock" || settings.provider === "mock").map(([id, p]) => h("option", { value: id, hidden: id === "device" }, p.label)));
  sp.value = settings.provider;
  $("s-engine").replaceChildren(...Object.entries(ENGINES).filter(([id]) => id !== "sample").map(([id, e]) => h("option", { value: id }, e.label + (id === "browser" && !browserSpeechSupported() ? " — not in this browser" : ""))));
  $("s-engine").value = settings.engine === "sample" ? "browser" : settings.engine;
  $("s-deepgram").value = keys.deepgram || ""; $("s-openai").value = keys.openaiStt || "";
  $("s-language").value = settings.language || ""; $("s-role").value = settings.role || ""; $("s-company").value = settings.company || "";
  $("s-remember").checked = !!settings.rememberKeys;
  $("s-consent").checked = !settings.consentSkip;
  $("s-askmodel").checked = settings.askModel ?? !!settings.askModelHere;
  $("s-vocab").value = settings.vocabulary || "";
  syncProviderFields(true); syncEngineFields();
  $("s-check-result").textContent = "";
  dlg.showModal();
  if (focus === "engine") $("s-engine").focus(); else if (!$("s-key-row").hidden && !keys[settings.provider]) $("s-key").focus();
}

function syncProviderFields(initial = false) {
  if (shownProvider && needsKey(PROVIDERS[shownProvider])) {
    const typed = $("s-key").value.trim();
    const g = guessProvider(typed, shownProvider);
    if (typed && g && g !== shownProvider && typed !== (keys[shownProvider] || "")) {
      draftKeys[g] = typed;                                 // it was really this provider's key
      draftKeys[shownProvider] = keys[shownProvider] || "";
    } else draftKeys[shownProvider] = typed;
  }
  const id = $("s-provider").value; const p = PROVIDERS[id];
  shownProvider = id;
  const service = id !== "device";
  $("s-mode-device").checked = !service; $("s-mode-service").checked = service; $("s-provider-row").hidden = !service;
  syncKeyRows();
  $("s-key-row").hidden = !needsKey(p); $("s-model-row").hidden = !needsKey(p);
  $("s-base-row").hidden = !p.custom;
  $("s-key").value = draftKeys[id] || ""; $("s-key").placeholder = p.keyHint;
  $("s-key-help").replaceChildren(...(p.kind === "device" ? ["Your notes and the transcript are organised right here, without an AI model, and nothing is sent anywhere."]
    : p.kind === "mock" ? ["Canned output for testing."]
    : p.custom ? ["For any service that speaks the OpenAI API. Examples: Ollama on this computer → http://localhost:11434 (start it with OLLAMA_ORIGINS=* so browsers may connect); LM Studio → http://localhost:1234; Azure, Fireworks, Perplexity… → the https:// address in their docs. Then press Check key."]
    : ["Get a key: ", h("a", { href: p.keyUrl, target: "_blank", rel: "noopener" }, p.keyUrl.replace(/^https:\/\//, "")),
      id === "anthropic" ? " → API keys. Add a few dollars of credit; a 1-hour meeting costs roughly 5–30¢."
      : id === "gemini" ? " → Create API key. Free to start (Google may use free-tier data to improve its products). Then press Check key."
      : ". Then press Check key to load the model list."]));
  $("s-models").replaceChildren(...p.models.map((m) => h("option", { value: m })));
  $("s-model").value = initial && id === settings.provider ? (settings.model || p.defaultModel) : p.defaultModel;
  $("s-model").placeholder = p.kind === "openai" ? "Press Check key, then pick a model" : "";
  if (initial) $("s-base").value = settings.customBase || "";
}

/** Nothing about keys until something that needs one is chosen. */
function syncKeyRows() {
  const needed = needsKey(PROVIDERS[$("s-provider").value]) || ENGINES[$("s-engine").value]?.needsKey || Object.values(keys).some(Boolean);
  for (const x of ["s-remember-row", "s-keys-hint", "s-forget"]) $(x).hidden = !needed;
}

function syncEngineFields() {
  const e = $("s-engine").value;
  syncKeyRows();
  $("s-dg-row").hidden = $("s-dg-help").hidden = e !== "deepgram";
  $("s-oai-row").hidden = e !== "openai";
  $("s-engine-help").textContent = {
    browser: browserSpeechSupported() ? "Free, built into Chrome, Edge and Safari (including iPhone). Chrome sends audio to Google to transcribe; Safari uses Apple. No speaker labels." : "Not available in this browser, so recordings are turned into text on this device instead.",
    device: "Free and private: a speech model runs on this device and the sound never leaves it. Downloaded once (52 to 385 MB, you choose), then works offline. Words appear a few seconds after you stop for breath.",
    deepgram: "Streams audio to Deepgram with your key. Accurate, fast, labels speakers (Speaker 1, 2…). Also used for recordings you upload.",
    openai: "Sends ~12-second audio chunks to OpenAI with your key. Accurate; text appears a few seconds behind. Also used for recordings you upload.",
  }[e] || "";
}

$("s-provider").addEventListener("change", () => syncProviderFields());
$("s-mode-device").addEventListener("change", () => { $("s-provider").value = "device"; syncProviderFields(); });
$("s-mode-service").addEventListener("change", () => { $("s-provider").value = Object.keys(PROVIDERS).find((id) => needsKey(PROVIDERS[id]) && (draftKeys[id] || keys[id])) || "anthropic"; syncProviderFields(); $("s-key").focus(); });
// Pasted e.g. an OpenAI key while "Anthropic" is selected? Switch the provider to match.
$("s-key").addEventListener("input", () => {
  const key = $("s-key").value.trim();
  const g = guessProvider(key, $("s-provider").value);
  if (!g || key.length < 20 || g === $("s-provider").value) return;
  $("s-provider").value = g; syncProviderFields();
  const out = $("s-check-result"); out.className = "hint"; out.textContent = `That looks like a ${PROVIDERS[g].label} key, so the provider was switched.`;
});
$("s-engine").addEventListener("change", syncEngineFields);
$("s-check").addEventListener("click", async () => {
  const id = $("s-provider").value;
  const out = $("s-check-result");
  out.className = "hint"; out.textContent = "Checking…";
  try {
    const models = await listModels({ provider: id, key: $("s-key").value, base: $("s-base").value });
    $("s-models").replaceChildren(...models.map((m) => h("option", { value: m })));
    if (!$("s-model").value || !models.includes($("s-model").value)) $("s-model").value = models[0] || "";
    out.className = "hint ok"; out.textContent = `✓ Key works. ${models.length} models available — using ${$("s-model").value}.`;
  } catch (e) { out.className = "hint err"; out.textContent = errorText(e); }
});
$("s-forget").addEventListener("click", () => { store.forgetKeys(); keys = {}; draftKeys = {}; $("s-key").value = ""; $("s-deepgram").value = ""; $("s-openai").value = ""; toast("Keys forgotten."); });
$("s-wipe").addEventListener("click", () => {
  if (session || busy) { toast("Stop the recording / AI first."); return; }
  if (!confirm("Delete all meetings saved in this browser? This can't be undone.")) return;
  finishCut(); for (const m of store.loadMeetings()) store.deleteMeeting(m.id);
  globalChat = []; store.saveGlobalChat(globalChat);
  savePending = null; switchTo(newMeeting()); renderChat(); toast("All meetings deleted.");
});
// Close in JS too, rather than relying on <form method="dialog"> under a strict CSP (form-action 'none').
$("settings-form").addEventListener("submit", (e) => { e.preventDefault(); applySettings(); dlg.close(); });
// Saved on Done and again on close (Esc / backdrop); applying twice is harmless.
dlg.addEventListener("close", () => applySettings());
function applySettings() {
  const id = $("s-provider").value;
  settings.provider = id;
  settings.model = $("s-model").value.trim() || PROVIDERS[id].defaultModel;
  settings.engine = $("s-engine").value;
  settings.language = $("s-language").value.trim();
  settings.role = $("s-role").value.trim(); settings.company = $("s-company").value.trim();
  settings.rememberKeys = $("s-remember").checked;
  if (settings.consentSkip && $("s-consent").checked) settings.consentSeen = false;
  settings.consentSkip = !$("s-consent").checked;
  if ($("s-askmodel").checked !== (settings.askModel ?? !!settings.askModelHere)) { settings.askModel = $("s-askmodel").checked; offered = false; renderAskModel(); }
  settings.vocabulary = $("s-vocab").value.trim();
  settings.customBase = $("s-base").value.trim();
  if (needsKey(PROVIDERS[id])) draftKeys[id] = $("s-key").value.trim();
  for (const pid of Object.keys(PROVIDERS)) { if (!needsKey(PROVIDERS[pid])) continue; if (draftKeys[pid]) keys[pid] = draftKeys[pid]; else delete keys[pid]; }
  const dg = $("s-deepgram").value.trim(); if (dg) keys.deepgram = dg; else delete keys.deepgram;
  const oa = $("s-openai").value.trim(); if (oa) keys.openaiStt = oa; else delete keys.openaiStt;
  store.saveSettings(settings); store.saveKeys(keys, settings.rememberKeys);
  setupBanner();
}

// ---------------- wiring ----------------

$("btn-record").onclick = () => startRecording();
let currentSample = SAMPLE_MEETING;
/** An example they have put nothing of their own in. Only these are ever cleared away. */
function untouchedExample(m) {
  const s = m.engine === "sample" && SAMPLES.find((x) => x.title === m.title);
  return !!s && m.notes === s.notes && !m.enhanced?.edited && !m.chat?.length && !m.attendees?.length && !m.folder && !m.calendar && !Object.keys(m.actionsDone || {}).length && !m.cuts && !m.segments.some((x) => x.edited);
}
const leftEarly = (m) => untouchedExample(m) && !m.enhanced && m.segments.length < SAMPLES.find((x) => x.title === m.title).segments.length;
/** Take examples off the list: unfinished ones, and the last copy of one that is played again. */
function clearExamples(which) {
  const all = store.loadMeetings(), stay = all.filter((m) => !which(m));
  if (stay.length === all.length) return;
  store.saveMeetings(stay); if (savePending && which(savePending)) savePending = null;
  if (!stay.some((m) => m.id === meeting.id) && which(meeting)) switchTo(newMeeting());
  scheduleActionsCount();
}
/** Going back while one plays ends it, and it leaves no half a note behind. */
async function leaveExample() {
  const m = meeting; if (session?.engine !== "sample" || !untouchedExample(m)) return;
  await stopRecording(); flushSave();
  if (leftEarly(m)) { clearExamples((x) => x.id === m.id); if (atHome()) { renderLibrary(); renderStatus(); } }
}
window.addEventListener("pagehide", () => { if (session?.engine === "sample" && leftEarly(meeting)) { const id = meeting.id; savePending = null; store.saveMeetings(store.loadMeetings().filter((m) => m.id !== id)); } });
function playSample(sample = SAMPLE_MEETING) {
  if (session || !notBusy()) return;
  currentSample = sample;
  flushSave(); clearExamples((m) => leftEarly(m) || (untouchedExample(m) && m.title === sample.title));
  if (atHome() || meeting.segments.length) { if (!canSwitch()) return; switchTo(newMeeting()); }
  if (!meeting.notes.trim()) { editor.value = meeting.notes = sample.notes; renderBackdrop(); }
  startRecording("sample");
}
$("btn-sample").onclick = () => playSample();
$("btn-pause").onclick = () => { if (!session) return; if (session.state === "paused") session.resume(); else session.pause(); renderStatus(); };
$("btn-stop").onclick = stopAndWrite;
$("btn-skip").onclick = () => { session?.finishSample(); };
$("btn-live").onclick = () => showNote();
$("btn-panel").onclick = $("ticker").onclick = () => { if ($("panel").hidden) showSide("transcript"); else closePanel(); };
$("btn-panel-close").onclick = closePanel;
$("btn-back").onclick = () => showHome();
$("btn-rewrite").onclick = enhance;
$("btn-upload-here").onclick = () => $("btn-upload").click();
$("btn-delete").onclick = () => { const m = meeting; if (deleteFromLibrary(m)) showHome(); };
$("btn-enhance").onclick = enhance;
$("btn-fill").onclick = fillAtCursor;
$("btn-catchup").onclick = catchUp;
$("btn-settings").onclick = () => openSettings();
$("btn-library").onclick = () => showHome();
$("btn-new").onclick = () => { if (!canSwitch()) return; switchTo(newMeeting()); showNote(); editor.focus(); };
$("title").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); editor.focus(); } });
$("title").addEventListener("input", (e) => { if (/\n/.test(e.target.value)) e.target.value = e.target.value.replace(/\s*\n\s*/g, " "); sizeTitle(); meeting.title = e.target.value; meeting.autoTitle = false; delete meeting.titleMade; autoTemplate(); save(); });
$("template").addEventListener("change", (e) => {
  settings.template = e.target.value; store.saveSettings(settings);
  if (meeting.enhanced && onDevice() && !session && !busy) enhance();      // instant and free here, so just show it
});
// Menus close once something is picked, or on a click elsewhere.
document.addEventListener("click", (e) => { const m = $("more-menu"); if (m.open && (!m.contains(e.target) || e.target.closest(".menu-list button"))) m.open = false; });
document.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); showHome(); $("library-search").focus(); } });
window.addEventListener("resize", sizeTitle);
for (const t of document.querySelectorAll("[data-tab]")) t.onclick = () => { if (t.dataset.tab === "enhanced") settleTyped(); showTab(t.dataset.tab); };
for (const t of document.querySelectorAll("[data-side]")) t.onclick = () => showSide(t.dataset.side);
window.addEventListener("beforeunload", (e) => { flushSave(); if (session && session.engine !== "sample") { e.preventDefault(); e.returnValue = ""; } });
document.addEventListener("visibilitychange", () => { if (document.hidden) flushSave(); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.isComposing) return;
  if (dlg.open || $("consent").open || $("recipe-dialog").open || $("ics-dialog").open || $("model-dialog").open) return;             // Esc closes the dialog — nothing else
  const drawers = !$("popover").hidden || !$("actions").hidden || !$("people").hidden, closing = drawers || (!busy && !$("panel").hidden);
  hidePopover(); $("actions").hidden = true; $("people").hidden = true;
  if (!drawers && !busy) closePanel();
  if (!closing && !e.defaultPrevented) stopAI();          // Esc on its own stops the running AI job
});
$("status-pill").addEventListener("click", () => { if (busy) stopAI(); });

// ---------------- start ----------------

// Offline / installable app. Not inside iframes (the tests run the app in one) or on file:// pages.
if ("serviceWorker" in navigator && location.protocol !== "file:" && !params.has("nosw") && !window.frameElement) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

store.cleanOld();
clearExamples((m) => leftEarly(m) && Date.now() - (m.updatedAt || 0) > 120000);      // not one playing in another tab right now
fillTemplates(); renderRecipes(); loadIntoUI(); route(); setupBanner(); updateActionsCount();

// Demo/screenshot hooks: ?demo=enhanced (sample + offline AI, enhanced) · ?demo=transcript (sample loaded) · ?demo=consent · ?demo=actions · ?demo=people · ?demo=sample-doctor (or -lecture, -customer, -one_on_one)
if (params.get("demo")) {
  banner(null);
  meeting = newMeeting(); meeting.engine = "sample"; meeting.title = SAMPLE_MEETING.title; meeting.notes = SAMPLE_MEETING.notes;
  meeting.segments = SAMPLE_MEETING.segments.map((s) => ({ ...s })); meeting.duration = 160;
  loadIntoUI(); showNote({ push: false });
  if (params.get("demo") === "enhanced") enhance().then(() => { document.body.dataset.ready = "1"; });
  else if (params.get("demo") === "people") enhance().then(() => { flushSave(); $("btn-people").click(); renderPerson("priya"); document.body.dataset.ready = "1"; });
  else if (params.get("demo") === "search") enhance().then(() => {
    meeting.folder = "Launch"; flushSave();
    importMeetings({ meetings: [{ id: "demo-lecture", title: "Econ 201: pricing & elasticity", createdAt: Date.now() - 864e5, folder: "Lectures", notes: "## Elasticity\n- pricing power", segments: [{ idx: 0, start: 754, speaker: "Professor", text: "Pricing power comes down to how elastic demand is for your product." }] }] });
    $("btn-library").click(); $("library-search").value = "pricing"; renderLibrary(); document.body.dataset.ready = "1";
  });
  else if (params.get("demo") === "edit") enhance().then(() => { meeting.segments[1].edited = true; renderTranscript(); editSegment(meeting.segments[2]); document.body.dataset.ready = "1"; });
  else if (params.get("demo") === "share") enhance().then(() => { $("share-menu").open = true; document.body.dataset.ready = "1"; });
  else if (params.get("demo") === "actions") enhance().then(() => { flushSave(); $("btn-actions").click(); document.body.dataset.ready = "1"; });
  else document.body.dataset.ready = "1";
  if (params.get("demo") === "consent") $("consent").showModal();
  const pick = SAMPLES.find((x) => params.get("demo") === `sample-${x.id}`);   // e.g. ?demo=sample-doctor
  if (pick) {
    meeting = newMeeting(); meeting.engine = "sample"; meeting.title = pick.title; meeting.notes = pick.notes; meeting.segments = pick.segments.map((x) => ({ ...x }));
    meeting.duration = Math.ceil(pick.segments.at(-1).start + 5); loadIntoUI(); showNote({ push: false });
    enhance().then(() => { document.body.dataset.ready = "1"; });
  }
  if (params.get("demo") === "invite") {
    const day = (n, hr) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(hr, 0, 0, 0); return d.getTime(); };
    pickInvite([
      { uid: "1", title: "Weekly launch sync", start: day(0, 10), end: day(0, 11), allDay: false, location: "", attendees: ["Priya Shah", "Marcus Lee", "Dana Ortiz"], agenda: ["Launch date", "Beta crash rate", "Pricing"], repeats: true },
      { uid: "2", title: "Coffee with Sam (investor)", start: day(1, 15), end: day(1, 16), allDay: false, location: "Blue Bottle", attendees: ["Sam Rivera"], agenda: [], repeats: false },
      { uid: "3", title: "Design review", start: day(-1, 14), end: day(-1, 15), allDay: false, location: "", attendees: ["Dana Ortiz", "Lee Kim"], agenda: [], repeats: false },
    ]);
  }
}
window.__app = { finishCut, startPicking, get undoCut() { return undoCut; }, micWarning, followAlong, voices, tellVoicesApart, get audioParts() { return audioParts; }, playSample: (id) => playSample(SAMPLES.find((x) => x.id === id)), get settings() { return settings; }, showHome, showNote, stopAndWrite, get meeting() { return meeting; }, switchVersion, get lastIcs() { return lastIcs; }, editSegment, fixWord, applyInvite, importInvite, contextBlock, renderPerson, get customRecipes() { return customRecipes; }, get lastMailto() { return lastMailto; }, get lastShort() { return lastShort; }, enhancedMarkdown, renderActions, get session() { return session; }, startRecording, stopRecording, openMeeting, setAskScope, get globalChat() { return globalChat; }, enhance, fillAtCursor, addDetail, ask, catchUp, uploadAudio, speech, ranker, renameSpeaker, importMeetings, renderLibrary }; // for tests
