// Two ways a note could get lost, and what stops them. Pure functions, no storage.
//   repairMeeting: a note with a damaged field (from a hand-edited backup, say) is mended, so it opens like any other.
//   mergeMeetings: the same note changed in two tabs is put together, so neither tab writes an old copy over the other.

import { holdCuts } from "./cut.js";
import { carryOver, cleanFrom } from "./typed.js";

const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const YEAR_9999 = 253402300799000;

/** A usable copy of a stored note, or null when it isn't a note at all. `mended` says whether anything had to change. */
export function repairMeeting(raw, now = Date.now()) {
  if (!isObject(raw) || typeof raw.id !== "string" || !raw.id) return { meeting: null, mended: true };
  const m = { ...raw };
  let mended = false;
  /** A missing field gets its default; a wrong one gets `better` (or goes), and the note counts as mended. */
  const fix = (key, ok, better) => { if (raw[key] === undefined ? better === undefined : ok(raw[key])) return; if (raw[key] !== undefined) mended = true; if (better === undefined) delete m[key]; else m[key] = better; };
  const time = (v) => Number.isFinite(v) && Math.abs(v) < YEAR_9999, text = (v) => typeof v === "string";
  const words = (v) => (typeof v === "number" ? String(v) : Array.isArray(v) ? v.filter(text).join("\n") : "");
  fix("title", text, words(raw.title)); fix("notes", text, words(raw.notes)); fix("engine", text, "");
  fix("updatedAt", time, undefined);
  fix("createdAt", time, text(raw.createdAt) && time(Date.parse(raw.createdAt)) ? Date.parse(raw.createdAt) : m.updatedAt ?? now);
  fix("duration", (v) => Number.isFinite(v) && v >= 0, 0);
  fix("folder", text, undefined);
  if (raw.attendees !== undefined) fix("attendees", (v) => Array.isArray(v) && v.every(text), (text(raw.attendees) ? raw.attendees.split(/[,;\n]/) : Array.isArray(raw.attendees) ? raw.attendees.filter(text) : []).map((x) => x.trim()).filter(Boolean));
  fix("aiLines", (v) => Array.isArray(v) && v.every(text), Array.isArray(raw.aiLines) ? raw.aiLines.filter(text) : []);
  const goodTurn = (c) => isObject(c) && (c.role === "user" || c.role === "assistant") && text(c.text) && (c.lines === undefined || (Array.isArray(c.lines) && c.lines.every((l) => isObject(l) && text(l.text))));
  fix("chat", (v) => Array.isArray(v) && v.every(goodTurn), Array.isArray(raw.chat) ? raw.chat.filter(goodTurn) : []);
  if (raw.calendar !== undefined) fix("calendar", (c) => c === null || (isObject(c) && time(c.start) && (c.end == null || time(c.end))), isObject(raw.calendar) && time(raw.calendar.start) ? { ...raw.calendar, end: null } : undefined);
  if (raw.cuts !== undefined) fix("cuts", (v) => Array.isArray(v) && v.every((c) => isObject(c) && Array.isArray(c.lines) && c.lines.every(text)), (Array.isArray(raw.cuts) ? raw.cuts : []).filter((c) => isObject(c) && Array.isArray(c.lines)).map((c) => ({ ...c, lines: c.lines.filter(text) })));
  fix("unfinished", (u) => u === null || (isObject(u) && Number.isFinite(u.offset) && Number.isFinite(u.from)), undefined);

  // The transcript. Lines that can't be read are left out, and the written notes keep pointing at the right ones.
  const goodLine = (s) => isObject(s) && text(s.text) && Number.isFinite(s.start) && (s.end == null || Number.isFinite(s.end)) && (s.speaker == null || text(s.speaker));
  let moved = null;
  if (raw.segments === undefined) m.segments = [];
  else if (!Array.isArray(raw.segments) || !raw.segments.every(goodLine)) {
    mended = true; moved = new Map(); m.segments = [];
    let at = 0;
    (Array.isArray(raw.segments) ? raw.segments : []).forEach((s, i) => {
      if (!isObject(s) || !text(s.text)) return;
      at = Number.isFinite(s.start) ? s.start : at;
      moved.set(i, m.segments.length);
      m.segments.push({ ...s, idx: m.segments.length, start: at, end: Number.isFinite(s.end) ? s.end : null, speaker: text(s.speaker) ? s.speaker : typeof s.speaker === "number" ? `Speaker ${s.speaker}` : null });
    });
  }

  const goodNotes = (e) => isObject(e) && Array.isArray(e.lines) && isObject(e.stats) && e.lines.every((l) => isObject(l) && text(l.kind) && text(l.body ?? "") && (l.citations === undefined || (Array.isArray(l.citations) && l.citations.every(Number.isInteger))));
  const mend = (e) => {
    if (!isObject(e) || !Array.isArray(e.lines)) return null;
    const lines = e.lines.filter((l) => isObject(l) && (l.kind === "blank" || text(l.body))).map((l) => ({ ...l, kind: ["heading", "noted", "ai", "blank"].includes(l.kind) ? l.kind : "ai", body: l.body ?? "", indent: text(l.indent) ? l.indent : "", flags: Array.isArray(l.flags) ? l.flags : [],
      citations: (Array.isArray(l.citations) ? l.citations : []).filter(Number.isInteger).map((i) => (moved ? moved.get(i) : i)).filter((i) => i !== undefined) }));
    if (!lines.length) return null;
    const ai = lines.filter((l) => l.kind === "ai").length;
    return { ...e, lines, stats: { user_lines: 0, user_lines_preserved: 0, user_lines_restored: 0, ai_lines: ai, ...(isObject(e.stats) ? e.stats : {}) } };
  };
  if (raw.enhanced != null && (moved || !goodNotes(raw.enhanced))) { mended = true; m.enhanced = mend(raw.enhanced); } else if (raw.enhanced === undefined) m.enhanced = null;
  if (raw.enhancedPrev !== undefined && (moved || !Array.isArray(raw.enhancedPrev) || !raw.enhancedPrev.every(goodNotes))) { mended = true; m.enhancedPrev = (Array.isArray(raw.enhancedPrev) ? raw.enhancedPrev : []).map(mend).filter(Boolean); }
  // Full notes written by an earlier version kept a copy of My notes. It goes.
  // Lines known to come from My notes follow it. Any other that isn't there now is asked about when the note is opened, never dropped here.
  const kept = [m.enhanced, ...(m.enhancedPrev || [])], copies = kept.some((v) => typeof v?.from === "string" && v.from && !/^\d+\|~[0-9a-z]+$/.test(v.from));
  if (copies) {
    if (m.enhanced) m.enhanced = structuredClone(m.enhanced); if (m.enhancedPrev) m.enhancedPrev = structuredClone(m.enhancedPrev);
    for (const v of [m.enhanced, ...(m.enhancedPrev || [])]) cleanFrom(v);
    const ai = new Set((m.aiLines || []).map((l) => l.trim()));
    carryOver(m, m.notes.split("\n").filter((l) => !ai.has(l.trim())).join("\n"));
  }
  return { meeting: m, mended };
}

// ---------- one note, two tabs ----------

const same = (a, b) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Lines typed in both places are all kept, in order; a line taken out in either place stays out. */
export function mergeLines(base, mine, theirs) {
  const b = new Set(base.split("\n")), t = theirs.split("\n"), inTheirs = new Set(t), own = new Set(mine.split("\n"));
  const out = mine.split("\n").filter((l) => !l.trim() || !b.has(l) || inTheirs.has(l));
  // What they added goes after the line it follows in their version.
  let after = -1;
  for (const l of t) {
    const at = out.indexOf(l, Math.max(0, after));
    if (at >= 0 && l.trim()) { after = at; continue; }
    if (!l.trim() || b.has(l) || own.has(l)) continue;
    out.splice(after < 0 ? 0 : after + 1, 0, l); after = after < 0 ? 0 : after + 1;
  }
  return out.join("\n");
}

/**
 * This tab's note, with what another tab saved meanwhile. `base` is the note as this tab last read or wrote it.
 * A field changed in only one place is taken from there. Changed in both: nothing written is dropped.
 */
export function mergeMeetings(base, mine, theirs, versions = 3) {
  const out = { ...mine }, was = base || {};
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(was)])) {
    if (key === "updatedAt" || same(mine[key], theirs[key])) continue;
    if (same(mine[key], was[key])) { if (theirs[key] === undefined) delete out[key]; else out[key] = theirs[key]; continue; }
    if (same(theirs[key], was[key])) continue;
    if (key === "notes") out.notes = mergeLines(was.notes || "", mine.notes || "", theirs.notes || "");
    else if (key === "segments") { if ((theirs.segments || []).length > (mine.segments || []).length) out.segments = theirs.segments; }
    else if (key === "chat") { const have = new Set((mine.chat || []).map((c) => JSON.stringify(c))); out.chat = [...(mine.chat || []), ...(theirs.chat || []).filter((c) => !have.has(JSON.stringify(c)))]; }
    else if (key === "enhanced") { if (!mine.enhanced) out.enhanced = theirs.enhanced; else if (theirs.enhanced) out.enhancedPrev = [theirs.enhanced, ...(out.enhancedPrev || [])].slice(0, versions); }
    else if (key === "cuts") out.cuts = [...(mine.cuts || []), ...(theirs.cuts || []).filter((c) => !(mine.cuts || []).some((x) => same(x, c)))];
    else if (key === "duration") out.duration = Math.max(mine.duration || 0, theirs.duration || 0);
  }
  return holdCuts(out);                                       // what was deleted in either place stays deleted
}
