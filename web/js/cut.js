// Deleting part of a transcript together with its sound. What was said there must not stay anywhere: not in the
// recording, the full notes, their earlier versions, to-dos, answers in Ask, or a backup made afterwards.
// The text part is pure. The sound is overwritten with silence, so every other time in the note still fits.
import { extractActions } from "./actions.js";
import { instantTitle } from "./instant.js";
import { dropLines, mentions, onlyIn, OURS, ownTitle, plain } from "./typed.js";
import { decodeTo16k, encodeWav } from "./upload.js";
import { terms } from "./words.js";

// ---------- the sound ----------

/**
 * The stretches to silence, in seconds on the note's own clock. Pauses next to a deleted line go with it, and a little of
 * the lines beside it: line times are only close, most of all where one stretch of speech was split into sentences.
 */
export function soundSpans(segments, gone) {
  const order = [...segments].map((s, i) => ({ s, gone: gone.has(i) })).sort((a, b) => a.s.start - b.s.start), out = [];
  const endOf = (s, limit) => Math.min(s.end ?? s.start + 1 + (s.text || "").split(/\s+/).length * 0.45, limit);
  for (let k = 0; k < order.length; k++) {
    if (!order[k].gone) continue;
    let z = k; while (order[z + 1]?.gone) z++;
    const from = order[k].s.start, before = order.slice(0, k).filter((x) => !x.gone), after = order[z + 1]?.s;
    const last = before.length ? Math.max(...before.map((x) => endOf(x.s, from))) : 0;
    const pad = (gap, a, b) => {                              // no gap at all: one stretch of speech, split by guesswork
      if (gap > 0.05) return 0.5;
      let x = a, y = b; while (order[x - 1] && Math.abs((order[x - 1].s.end ?? -9) - order[x].s.start) < 0.05) x--; while (order[y + 1] && Math.abs((order[y].s.end ?? -9) - order[y + 1].s.start) < 0.05) y++;
      return Math.min(6, Math.max(2, 0.1 * ((order[y].s.end ?? order[y].s.start) - order[x].s.start)));
    };
    const first = Math.max(0, last - (before.length ? pad(from - last, k, z) : 0));
    const stop = after ? after.start + pad(after.start - Math.max(...order.slice(k, z + 1).map((x) => endOf(x.s, after.start))), k, z) : Infinity;
    if (out.length && first <= out.at(-1)[1]) out.at(-1)[1] = Math.max(out.at(-1)[1], stop); else out.push([first, stop]);
    k = z;
  }
  return out;
}

const RATE = 16000, HEAD = 44;
/** Is this a plain WAV this app wrote? Then its samples can be overwritten in place, however long it is. */
async function ownWav(blob) {
  if (blob.size <= HEAD) return false;
  const v = new DataView(await blob.slice(0, HEAD).arrayBuffer()), word = (o) => String.fromCharCode(...[0, 1, 2, 3].map((k) => v.getUint8(o + k)));
  return word(0) === "RIFF" && word(8) === "WAVE" && word(12) === "fmt " && v.getUint32(16, true) === 16 && v.getUint16(20, true) === 1 && v.getUint16(22, true) === 1 && v.getUint32(24, true) === RATE && v.getUint16(34, true) === 16 && word(36) === "data" && v.getUint32(40, true) === blob.size - HEAD;
}

/** The same recording with these stretches (seconds from its start) silent. Anything but our own WAV is decoded and written again, at speech quality. */
export async function silence(blob, spans, decode = decodeTo16k) {
  if (!(await ownWav(blob))) {
    const { samples, rate } = await decode(blob);
    for (const [a, b] of spans) samples.fill(0, Math.max(0, Math.floor(a * rate)), Math.min(samples.length, Math.ceil(b * rate)));
    return encodeWav(samples, rate);
  }
  const at = (t) => HEAD + 2 * Math.min((blob.size - HEAD) >> 1, Math.max(0, Math.round(t * RATE))), pieces = [];
  let done = 0;
  for (const [a, b] of spans) { const x = at(a), y = b === Infinity ? blob.size : at(b); if (y <= x) continue; pieces.push(blob.slice(done, x), new Uint8Array(y - x)); done = y; }
  pieces.push(blob.slice(done));
  return new Blob([await new Blob(pieces).arrayBuffer()], { type: "audio/wav" });      // a real copy: nothing in it points at the old recording
}

/** New parts for a note's recording, [{offset, blob}], with the stretches silent. Parts they don't touch stay as they are. */
export async function silenceParts(parts, spans, decode) {
  const order = [...parts].sort((a, b) => a.offset - b.offset), out = [];
  for (const [k, p] of order.entries()) {
    const until = order[k + 1]?.offset ?? Infinity, mine = spans.filter(([a, b]) => a < until && b > p.offset).map(([a, b]) => [Math.max(0, a - p.offset), b >= until ? Infinity : b - p.offset]);
    out.push(mine.length ? { ...p, blob: await silence(p.blob, mine, decode) } : p);
  }
  return out;
}

// ---------- the words ----------

/** A line's mark in the record of what was deleted: its times, never its words. */
export const lineKey = (s) => `${s.start}|${s.end ?? ""}`;
const bare = (s) => plain(s.replace(/^\s*[-*•]\s*/, ""));
const textOf = (segments) => segments.map((s) => `${s.speaker || ""} ${s.text}`).join("\n");

/** What decides whether a piece of text came from the deleted lines. */
function tracer(meeting, gone) {
  const lost = meeting.segments.filter((_, i) => gone.has(i)), kept = meeting.segments.filter((_, i) => !gone.has(i));
  const words = onlyIn(lost.map((s) => s.text).join("\n"), `${textOf(kept)}\n${(meeting.attendees || []).join(" ")}`), share = (t, s) => { const all = terms(s.text); return t.filter((w) => all.includes(w)).length / (t.length || 1); };
  const days = (x) => new Set(x.match(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)\b/g) || []), when = days(lost.map((s) => s.text).join("\n")), stays = days(textOf(kept));
  return {
    words,
    /** Names a day or month that only came up there. Too little to delete a line for, enough to ask about one. */
    sameDay: (text) => [...days(text)].some((d) => when.has(d) && !stays.has(d)),
    /** Says something only they said, or is closer to one of them than to anything that stays. */
    like: (text) => { const t = terms(text); return mentions(text, words) || (t.length > 1 && Math.max(0, ...lost.map((s) => share(t, s))) >= 0.6 && Math.max(0, ...lost.map((s) => share(t, s))) > Math.max(0, ...kept.map((s) => share(t, s)))); },
    cites: (l) => (l.citations || []).some((i) => gone.has(i)),
  };
}

/** Did they type this line of the full notes themselves, in My notes or on the page? */
const typedHere = (l, notes) => !!l.edited || (l.kind === "noted" && (!(l.citations || []).length || notes.has(plain(l.body))));

/**
 * Their own words that may be about the deleted part: {text, where: "title" | "notes" | "page", on}. Nothing they typed is
 * deleted without showing it first. `on` is ticked from the start: lines an AI wrote that they only corrected, and the title.
 */
export function ownWords(meeting, gone) {
  const t = tracer(meeting, gone), notes = new Set((meeting.notes || "").split("\n").map(bare).filter(Boolean)), ai = new Set((meeting.aiLines || []).map(bare)), out = new Map();
  const add = (text, where, on) => { const key = `${where}|${bare(text)}`; if (bare(text) && !out.has(key)) out.set(key, { text: text.replace(/^\s*(?:[-*•]|#+)\s*/, "").trim(), where, on }); };
  if (meeting.title && mentions(meeting.title, t.words) && !ownTitle(meeting, meeting.notes || "")) add(meeting.title, "title", !meeting.calendar);
  for (const l of (meeting.notes || "").split("\n")) if (!ai.has(bare(l)) && (t.like(l) || t.sameDay(l))) add(l, "notes", false);
  for (const v of [meeting.enhanced, ...(meeting.enhancedPrev || [])]) for (const l of v?.lines || []) {
    if (!l.body || !(l.kind === "noted" || l.edited) || !typedHere(l, notes) || !(t.cites(l) || t.like(l.body))) continue;
    const from = l.mine || l.body;
    if (notes.has(plain(from)) && !l.edited) add(from, "notes", false); else add(l.body, "page", t.cites(l) || (!l.edited && !notes.has(plain(l.body))));
  }
  return [...out.values()];
}

/**
 * Take the lines at these positions out of the note, and everything made from them. `own` holds the entries of ownWords to
 * delete as well (by default the ticked ones). Returns {meeting, texts, count}: a new note, the text that went, and how much went.
 */
export function cutLines(meeting, gone, own = ownWords(meeting, gone).filter((x) => x.on), now = Date.now()) {
  const m = structuredClone(meeting), t = tracer(meeting, gone), texts = meeting.segments.filter((_, i) => gone.has(i)).map((s) => s.text), count = { lines: 0, answers: 0, actions: 0 };
  const notes = new Set((meeting.notes || "").split("\n").map(bare).filter(Boolean)), off = { notes: new Set(), page: new Set(), title: false };
  for (const x of own) if (x.where === "title") off.title = true; else off[x.where].add(bare(x.text));
  const before = new Set(extractActions(meeting).map((a) => a.id));
  // The transcript, and where each line that stays has moved to.
  const to = new Map(); m.segments = [];
  meeting.segments.forEach((s, i) => { if (gone.has(i)) return; to.set(i, m.segments.length); m.segments.push({ ...structuredClone(s), idx: m.segments.length }); });
  const moved = (list) => (list || []).map((i) => to.get(i)).filter((i) => i !== undefined);
  m.cuts = [...(meeting.cuts || []), { at: now, lines: meeting.segments.filter((_, i) => gone.has(i)).map(lineKey) }];
  if (m.unfinished) m.unfinished.from -= [...gone].filter((i) => i < meeting.unfinished.from).length;
  // My notes: lines the app filled in from it, and their own lines they chose.
  const filled = new Set((meeting.aiLines || []).filter((l) => t.like(l)).map(bare));
  const leaves = (l) => bare(l) && (filled.has(bare(l)) || off.notes.has(bare(l)));
  texts.push(...(meeting.notes || "").split("\n").filter(leaves));
  m.notes = (meeting.notes || "").split("\n").filter((l) => !leaves(l)).join("\n"); m.aiLines = (meeting.aiLines || []).filter((l) => !filled.has(bare(l)));
  // The full notes and every earlier version. An AI line stays only when all it points to stays and it repeats no word that went.
  const version = (v) => {
    if (!v) return v;
    const out = (l) => {
      if (!l.body) return false;
      if (l.kind === "heading" && !l.edited && !l.mine) return !OURS.has(plain(l.body)) && mentions(l.body, t.words);
      if (typedHere(l, notes) || l.kind === "heading") return off.page.has(bare(l.body)) || off.notes.has(bare(l.mine || l.body));
      return t.cites(l) || t.like(l.body) || (!(l.citations || []).length && !/^nothing (?:noted|decided|discussed)/i.test(l.body));
    };
    const went = v.lines.filter(out), lines = dropLines(v.lines, out).map((l) => ({ ...l, ...(l.citations ? { citations: moved(l.citations) } : {}) }));
    texts.push(...went.map((l) => l.body)); if (v === meeting.enhanced) count.lines = went.length;
    if (!lines.some((l) => l.kind !== "heading" && l.body)) return null;
    const mine = lines.filter((l) => l.kind === "noted").length, s = v.stats || {};
    return { ...structuredClone(v), lines: structuredClone(lines), from: went.length || !/^\d+\|~/.test(v.from || "") ? "" : v.from, stats: { ...s, ai_lines: lines.filter((l) => l.kind === "ai").length, user_lines: Math.min(s.user_lines || 0, Math.max(mine, 0)), user_lines_preserved: Math.min(s.user_lines_preserved || 0, mine), user_lines_restored: Math.min(s.user_lines_restored || 0, mine) } };
  };
  m.enhanced = version(meeting.enhanced) ?? null;
  if (meeting.enhancedPrev) m.enhancedPrev = meeting.enhancedPrev.map(version).filter(Boolean);
  // Answers in Ask go with their question when they quote it, repeat it, or don't say where they came from.
  m.chat = [];
  for (let i = 0; i < (meeting.chat || []).length; i++) {
    const q = meeting.chat[i], a = q.role === "user" && meeting.chat[i + 1]?.role === "assistant" ? meeting.chat[i + 1] : null, pair = a ? [q, a] : [q];
    if (a) i++;
    const lines = pair.flatMap((c) => c.lines || []), empty = a && /^(?:I couldn't find|I didn't hear)/.test(a.text);
    if (pair.some((c) => t.like(c.text)) || lines.some((l) => t.cites(l)) || (a && !empty && !lines.some((l) => l.citations?.length)) || (!a && q.role === "assistant")) { texts.push(...pair.map((c) => c.text), ...lines.map((l) => l.text)); count.answers++; continue; }
    m.chat.push(...pair.map((c) => ({ ...structuredClone(c), ...(c.lines ? { lines: c.lines.map((l) => ({ ...l, ...(l.citations ? { citations: moved(l.citations) } : {}) })) } : {}) })));
  }
  if (off.title || (meeting.title && mentions(meeting.title, t.words) && ownTitle(meeting, meeting.notes || ""))) {
    texts.push(meeting.title); const made = instantTitle({ segments: m.segments, notes: m.notes });
    m.title = made && !mentions(made, t.words) ? made : "Meeting notes"; m.titleMade = true; m.autoTitle = false;
  }
  const after = new Set(extractActions(m).map((a) => a.id)); count.actions = [...before].filter((id) => !after.has(id)).length;
  if (m.actionsDone) for (const id of Object.keys(m.actionsDone)) if (!after.has(id)) delete m.actionsDone[id];
  return { meeting: m, texts: [...new Set(texts)].filter(Boolean), count };
}

/** Another copy of this note (an old tab, a backup) may still hold lines that were deleted here: take them out of it too. */
export function holdCuts(meeting, cuts = meeting.cuts) {
  if (!cuts?.length) return meeting;
  const keys = new Set(cuts.flatMap((c) => c.lines)), gone = new Set((meeting.segments || []).flatMap((s, i) => (keys.has(lineKey(s)) ? [i] : [])));
  if (!gone.size) return meeting.cuts === cuts ? meeting : { ...meeting, cuts };
  return { ...cutLines(meeting, gone).meeting, cuts };
}
