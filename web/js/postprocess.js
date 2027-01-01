// Deterministic post-processing of Enhance output: a port of prompt-lab/postprocess.py.
// It must agree with Python and Swift. web/tests checks it against the shared parity vectors.
//
// Why it exists: models are unreliable at tagging which lines are the user's own. So we decide that
// by word overlap, and guarantee that every line the user typed survives.

import { numberValues } from "./words.js";

export const OVERLAP_NOTED = 0.6;
export const OVERLAP_WEAK = 0.3;

const STOP = new Set("a an the and or of to in on for with at by is are was were be it this that as from we i you they he she our".split(" "));
const LABEL_ONLY = new Set(["agenda", "notes", "todo", "to do", "questions", "my notes", "prep"]);
const TAG = /^(\s*)(?:([-*+]|\d+[.)])\s+)?\[(noted|ai)\]\s*(?:([-*+])\s+)?(.*)$/i;
// A bullet needs whitespace after it, so "1.5M revenue" isn't mistaken for a numbered item.
const BULLET = /^\s*(?:(?:[-*+•]|\d+[.)])\s+|#+\s*)/;
const PLAIN_BULLET = /^\s*(?:[-*+]|\d+[.)])\s+/;

export function formatTs(seconds) {
  if (seconds == null || isNaN(seconds)) return "--:--:--";
  const t = Math.floor(seconds);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(Math.floor(t / 3600))}:${p(Math.floor((t % 3600) / 60))}:${p(t % 60)}`;
}

export function shortTs(seconds) {
  if (seconds == null || isNaN(seconds)) return "--:--";
  const t = Math.floor(seconds);
  const p = (n) => String(n).padStart(2, "0");
  return t >= 3600 ? `${Math.floor(t / 3600)}:${p(Math.floor((t % 3600) / 60))}:${p(t % 60)}` : `${Math.floor(t / 60)}:${p(t % 60)}`;
}

/** Claude citation → set of transcript segment indices (end index is exclusive). */
export function citationSegments(c) {
  if (!c || c.type !== "content_block_location" || c.start_block_index == null) return [];
  const start = c.start_block_index;
  let end = c.end_block_index ?? start;
  if (!(end > start)) end = start + 1;
  const out = [];
  for (let i = start; i < end; i++) out.push(i);
  return out;
}

/** blocks: [{text, cited:Set<number>|number[]}] → lines [{text, citations:Set<number>}] */
export function linesFromBlocks(blocks) {
  const lines = [{ text: "", citations: new Set() }];
  for (const b of blocks) {
    const cites = new Set(b.cited || []);
    const parts = (b.text || "").split("\n");
    parts.forEach((part, i) => {
      if (i > 0) lines.push({ text: "", citations: new Set() });
      const cur = lines[lines.length - 1];
      cur.text += part;
      // An empty cited block with no newline still belongs to the line it sits on.
      if (cites.size && (part.trim() || parts.length === 1)) cites.forEach((c) => cur.citations.add(c));
    });
    // A cited block that ends exactly at a newline belongs to the line it ended on.
    if (cites.size && parts.length > 1 && !parts[parts.length - 1].trim() && lines.length >= 2) {
      cites.forEach((c) => lines[lines.length - 2].citations.add(c));
    }
  }
  while (lines.length && !lines[lines.length - 1].text.trim()) lines.pop();
  return lines;
}

export function tokens(text) {
  return new Set(((text || "").toLowerCase().match(/[a-z0-9%]+/g) || []).filter((t) => !STOP.has(t)));
}

/** The user's meaningful lines (bullet/heading marks stripped; bare labels like "Agenda" skipped). */
export function userNoteLines(notes) {
  const out = [];
  for (const raw of (notes || "").split(/\r?\n/)) {
    const line = raw.replace(BULLET, "").trim();
    if (line && tokens(line).size && !LABEL_ONLY.has(line.toLowerCase().replace(/:+$/, ""))) out.push(line);
  }
  return out;
}

export function coverage(userLine, outLine) {
  const u = tokens(userLine);
  if (!u.size) return 0;
  const o = tokens(outLine);
  let n = 0;
  u.forEach((t) => { if (o.has(t)) n++; });
  return n / u.size;
}

// ---------- unsupported details (invented numbers, dates, owners) ----------
// Same rules as prompt-lab/postprocess.py (unsupported_details) and PostProcess.swift; parity vectors check all three.

const MONTHS = { january: "jan", february: "feb", march: "mar", april: "apr", may: "may", june: "jun",
  july: "jul", august: "aug", september: "sep", october: "oct", november: "nov", december: "dec" };
const MONTH_ABBR = new Set(["jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"]);
const WEEKDAYS = new Set(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);
const NUMBER_WORDS = Object.fromEntries([..."zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ").map((w, i) => [w, String(i)]),
  ["thirty", "30"], ["forty", "40"], ["fifty", "50"], ["sixty", "60"], ["seventy", "70"], ["eighty", "80"], ["ninety", "90"]]);
const NOT_OWNERS = new Set(["me", "i", "we", "us", "you", "team", "everyone", "all", "owner unclear", "unclear", "unassigned", "tbd",
  "decision", "decided", "note", "update", "question", "risk", "context", "status", "next", "action", "todo"]);
const ACTION_HEADING = /^(?:.*?(?:&|\band)\s+)?(action items?|next steps?|commitments?|follow[- ]?ups?|to-?dos?|tasks?)\b/i;
const OWNER = /^\**([A-Z]\p{L}*(?: [A-Z]\p{L}*){0,2})\**\s*:\s+\S/u;
const words = (text) => (text || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const startsWithDigit = (w) => w != null && /^\p{Nd}/u.test(w);

/** Numbers ("1,200" → "1200"), months ("m:jan") and weekdays ("d:friday"); spoken=true also reads "twenty" → "20". */
export function detailTokens(text, { spoken = false } = {}) {
  const out = new Set();
  const low = (text || "").toLowerCase();
  for (const n of low.match(/\d+(?:[.,]\d+)*/g) || []) out.add(n.replace(/,/g, ""));
  const ws = words(low);
  ws.forEach((w, i) => {
    if (Object.prototype.hasOwnProperty.call(MONTHS, w)) {
      // "may" is usually the verb: only a month next to a number ("May 5", "5 May")
      if (w !== "may" || startsWithDigit(ws[i + 1]) || startsWithDigit(ws[i - 1])) out.add("m:" + MONTHS[w]);
    } else if (MONTH_ABBR.has(w) && (startsWithDigit(ws[i + 1]) || startsWithDigit(ws[i - 1]))) out.add("m:" + w.slice(0, 3));
    else if (WEEKDAYS.has(w)) out.add("d:" + w);
    else if (spoken && Object.prototype.hasOwnProperty.call(NUMBER_WORDS, w)) out.add(NUMBER_WORDS[w]);
  });
  // "fifteen thousand" said out loud backs up "15,000" in the notes.
  if (spoken) for (const n of numberValues(low)) out.add(String(n));
  return out;
}

/** "Marcus: fix the crash" → "Marcus" (a capitalised name of up to 3 words), else null. */
export function ownerOf(body) {
  const m = (body || "").trim().match(OWNER);
  return m && !NOT_OWNERS.has(m[1].toLowerCase()) ? m[1] : null;
}

/** The transcript as one string ("Speaker 1: text" per line). */
export function transcriptText(segments) {
  return segments.map((s) => (s.speaker ? `${s.speaker}: ${s.text}` : s.text)).join("\n");
}

const RELATIVE_DAYS = [["today", 0], ["tonight", 0], ["tomorrow", 1], ["yesterday", -1]];
const MONTH_KEYS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];   // Date#getUTCDay order
export const DATE_WINDOW = [-14, 42];

/**
 * The prompt tells the AI to turn "Friday" / "tomorrow" into real dates using the meeting date.
 * Returns [day, "m:mon", year] for the meeting date, today/tomorrow/yesterday if said, and every date in
 * DATE_WINDOW whose weekday was said, so those resolved dates aren't flagged.
 */
export function resolvedDates(transcript, meetingDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((meetingDate || "").trim());
  if (!m) return [];
  const base = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const check = new Date(base);
  if (check.getUTCFullYear() !== +m[1] || check.getUTCMonth() !== +m[2] - 1 || check.getUTCDate() !== +m[3]) return [];
  const said = new Set(words(transcript));
  const offs = new Set([0]);
  for (const [w, off] of RELATIVE_DAYS) if (said.has(w)) offs.add(off);
  for (let off = DATE_WINDOW[0]; off <= DATE_WINDOW[1]; off++) if (said.has(DAY_NAMES[new Date(base + off * 864e5).getUTCDay()])) offs.add(off);
  return [...offs].sort((a, b) => a - b).map((off) => { const d = new Date(base + off * 864e5); return [String(d.getUTCDate()), "m:" + MONTH_KEYS[d.getUTCMonth()], String(d.getUTCFullYear())]; });
}

/**
 * Details in an AI line found nowhere in the transcript or notes, e.g. ["23", "m:jan", "owner:Sam"].
 * meetingDate ("YYYY-MM-DD"): a day + month in the line that is the real date of a weekday or "tomorrow"
 * said in the transcript counts as supported (the AI was told to write absolute dates).
 */
export function unsupportedDetails(body, transcript, notes = "", { checkOwner = false, meetingDate = null } = {}) {
  const hay = transcript + "\n" + notes;
  const have = detailTokens(hay, { spoken: true });
  const bodyTokens = detailTokens(body);
  const missingSet = new Set([...bodyTokens].filter((t) => !have.has(t)));
  for (const [day, month, year] of resolvedDates(transcript, meetingDate)) {
    if (bodyTokens.has(day) && bodyTokens.has(month)) { missingSet.delete(day); missingSet.delete(month); missingSet.delete(year); }
  }
  const missing = [...missingSet].sort();
  const owner = checkOwner ? ownerOf(body) : null;
  if (owner) { const hw = new Set(words(hay)); if (!words(owner).every((w) => hw.has(w))) missing.push("owner:" + owner); }
  return missing;
}

/** "23" / "m:jan" / "d:friday" / "owner:Sam" → words for a tooltip. */
export function describeDetail(t) {
  if (t.startsWith("owner:")) return `owner “${t.slice(6)}”`;
  if (t.startsWith("m:")) return t.slice(2).replace(/^./, (c) => c.toUpperCase());
  if (t.startsWith("d:")) return t.slice(2).replace(/^./, (c) => c.toUpperCase());
  return t;
}

function parseLine(nl) {
  const text = nl.text.replace(/\s+$/, "");
  const cites = [...nl.citations].sort((a, b) => a - b);
  if (!text.trim()) return { kind: "blank", body: "", indent: "", bullet: false, citations: [], flags: [] };
  if (text.trimStart().startsWith("#")) return { kind: "heading", body: text.trim(), indent: "", bullet: false, citations: [], flags: [] };
  const m = text.match(TAG);
  if (m) return { kind: m[3].toLowerCase(), body: m[5].trim(), indent: m[1] || "", bullet: !!(m[2] || m[4]), citations: cites, flags: [] };
  const bullet = PLAIN_BULLET.test(text);
  const body = text.replace(PLAIN_BULLET, "").trim();
  const indent = text.match(/^\s*/)[0];
  return { kind: "text", body, indent, bullet, citations: cites, flags: [] };
}

/** lines → {lines:[{kind,body,indent,bullet,citations,flags}], stats}. Pass transcript (transcriptText) to flag invented details. */
export function reconcile(rawLines, userNotes, { haveCitations = true, transcript = null, meetingDate = null } = {}) {
  const users = userNoteLines(userNotes);
  const covered = users.map(() => false);
  // A user line that a model-tagged [noted] line matches is reserved for it (see postprocess.py).
  const parsed = rawLines.map(parseLine);
  const reserved = users.map((u) => parsed.some((p) => p.kind === "noted" && coverage(u, p.body) >= OVERLAP_NOTED));
  const out = [];
  let retagToNoted = 0, retagToAi = 0, inActions = false;
  for (const nl of rawLines) {
    const ol = parseLine(nl);
    if (ol.kind === "heading") {
      inActions = ACTION_HEADING.test(ol.body.replace(/^#+/, "").trim().replace(/^\*+|\*+$/g, ""));
      // A heading the user typed ("## Pricing") that the notes kept as a section counts as preserved.
      users.forEach((u, i) => { if (!covered[i] && coverage(u, ol.body) >= OVERLAP_NOTED) covered[i] = true; });
    }
    if (ol.kind === "noted" || ol.kind === "ai" || ol.kind === "text") {
      let bestI = -1, best = 0;
      // Each user line makes at most one AI line "theirs" (see postprocess.py).
      users.forEach((u, i) => { if ((covered[i] || reserved[i]) && ol.kind !== "noted") return; const c = coverage(u, ol.body); if (c > best) { best = c; bestI = i; } });
      if (best >= OVERLAP_NOTED) {
        covered[bestI] = true;
        if (ol.kind !== "noted") retagToNoted++;
        ol.kind = "noted";
      } else if (ol.kind === "noted" && best < OVERLAP_WEAK) {
        ol.kind = "ai"; retagToAi++; ol.flags.push("claimed-as-user-note");
      } else if (ol.kind === "text") {
        ol.kind = "ai"; ol.flags.push("untagged");
      }
      if (ol.kind === "ai" && haveCitations && !ol.citations.length && !ol.body.toLowerCase().startsWith("nothing noted")) {
        ol.flags.push("uncited");
      }
      if (ol.kind === "ai" && transcript != null && unsupportedDetails(ol.body, transcript, userNotes, { checkOwner: inActions, meetingDate }).length) {
        ol.flags.push("unsupported");
      }
    }
    out.push(ol);
  }
  const missing = users.filter((_, i) => !covered[i]);
  if (missing.length) {
    out.push({ kind: "blank", body: "", indent: "", bullet: false, citations: [], flags: [] });
    out.push({ kind: "heading", body: "## From your notes", indent: "", bullet: false, citations: [], flags: [] });
    for (const u of missing) out.push({ kind: "noted", body: u, indent: "", bullet: true, citations: [], flags: ["restored"] });
  }
  const ai = out.filter((l) => l.kind === "ai");
  const stats = {
    user_lines: users.length,
    user_lines_preserved: covered.filter(Boolean).length,
    user_lines_restored: missing.length,
    noted_lines: out.filter((l) => l.kind === "noted").length,
    ai_lines: ai.length,
    ai_uncited: ai.filter((l) => l.flags.includes("uncited")).length,
    ai_unsupported: ai.filter((l) => l.flags.includes("unsupported")).length,
    retagged_ai_to_noted: retagToNoted,
    retagged_noted_to_ai: retagToAi,
  };
  return { lines: out, stats };
}

export function toMarkdown(lines, segments, { tagged = true, chips = true } = {}) {
  const out = [];
  for (const l of lines) {
    if (l.kind === "blank") out.push("");
    else if (l.kind === "heading") out.push(l.body);
    else {
      const tag = tagged ? `[${l.kind}] ` : "";
      const c = chips ? l.citations.filter((i) => i >= 0 && i < segments.length).map((i) => ` [${formatTs(segments[i].start)}]`).join("") : "";
      out.push(`${l.indent}${l.bullet ? "- " : ""}${tag}${l.body}${c}`);
    }
  }
  return out.join("\n").trim() + "\n";
}

/** For models without native citations: "{#12}" / "{#3,#4}" markers → citations; markers removed. */
export function extractRefMarkers(text) {
  const lines = text.split("\n").map((line) => {
    const cites = new Set();
    const cleaned = line.replace(/\s*\{#\s*([0-9#,\s]+)\}/g, (_, list) => {
      for (const n of list.split(/[,\s#]+/)) if (n !== "" && !isNaN(+n)) cites.add(+n);
      return "";
    });
    return { text: cleaned, citations: cites };
  });
  while (lines.length && !lines[lines.length - 1].text.trim()) lines.pop();
  return lines;
}
