// Sharing without a server. A note becomes either a link that carries the whole note after the "#" (browsers never
// send that part to any server), or one self-contained web page with no scripts in it.
// Whoever opens a link gets content a stranger could have written, so reading one is strict: it is size-capped,
// checked field by field, and only ever shown as plain text.
import { shortTs } from "./postprocess.js";
import { mark } from "./words.js";

/** Longer links get cut off or refused by some chat and mail apps, so longer notes are shared as a file. */
export const LINK_LIMIT = 8000;
const MAX = { packed: 200_000, json: 1_500_000, lines: 1500, segments: 6000, text: 4000, title: 200 };
const KINDS = { h: "heading", n: "noted", a: "ai", b: "blank" }, CODE = { heading: "h", noted: "n", ai: "a", blank: "b" };

const b64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Run bytes through a (de)compression stream, giving up once more than `max` bytes come out. */
async function pump(bytes, stream, max) {
  const out = [], reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel().catch(() => {}); throw new Error("too big"); }
    out.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of out) { all.set(part, at); at += part.length; }
  return all;
}

/** Exactly what gets shared: the title, the day, the full notes, and the transcript only when asked for. */
export function shareable(meeting, { transcript = false } = {}) {
  const segments = transcript ? (meeting.segments || []).map((s) => ({ start: Math.round(s.start || 0), speaker: s.speaker || "", text: s.text || "" })) : [];
  return {
    title: meeting.title || "Meeting notes", date: new Date(meeting.createdAt || Date.now()).toLocaleDateString("en-CA"), minutes: meeting.duration ? Math.max(1, Math.round(meeting.duration / 60)) : 0,
    lines: (meeting.enhanced?.lines || []).map((l) => ({ kind: l.kind, indent: (l.indent || "").replace(/\t/g, "  ").length, bullet: !!l.bullet, body: l.body || "", cites: transcript ? (l.citations || []).filter((i) => segments[i]).slice(0, 4) : [] })),
    segments,
  };
}

/** The part of a link after "#": "1.…" is compressed, "0.…" isn't (old browsers). */
export async function packLink(note) {
  const json = new TextEncoder().encode(JSON.stringify({ t: note.title, d: note.date, m: note.minutes, l: note.lines.map((l) => [CODE[l.kind] || "a", l.indent, l.bullet ? 1 : 0, l.body, ...(l.cites.length ? [l.cites] : [])]), ...(note.segments.length ? { s: note.segments.map((s) => [s.start, s.speaker, s.text]) } : {}) }));
  if (typeof CompressionStream === "undefined") return `0.${b64(json)}`;
  return `1.${b64(await pump(json, new CompressionStream("deflate-raw"), Infinity))}`;
}

// Control characters, and the invisible ones that can make text read backwards or hide parts of it.
const INVISIBLE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const text = (v, max = MAX.text) => { if (typeof v !== "string") throw new Error("not text"); return v.replace(INVISIBLE, "").slice(0, max); };
const whole = (v, max) => { if (!Number.isFinite(v) || v < 0 || v > max) throw new Error("not a number"); return Math.floor(v); };
const list = (v, max) => { if (!Array.isArray(v) || v.length > max) throw new Error("not a list"); return v; };

/** Read a link. Anything that isn't exactly a shared note throws. */
export async function unpackLink(packed) {
  const m = /^([01])\.([A-Za-z0-9_-]+)$/.exec(packed || "");
  if (!m || packed.length > MAX.packed) throw new Error("not a shared note");
  const bytes = m[1] === "1" ? await pump(unb64(m[2]), new DecompressionStream("deflate-raw"), MAX.json) : unb64(m[2]);
  const d = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (!d || typeof d !== "object") throw new Error("not a shared note");
  const segments = list(d.s ?? [], MAX.segments).map((s) => ({ start: whole(list(s, 3)[0], 1e6), speaker: text(s[1], 80), text: text(s[2]) }));
  const lines = list(d.l, MAX.lines).map((l) => {
    const [kind, indent, bullet, body, cites = []] = list(l, 5);
    if (!Object.hasOwn(KINDS, kind)) throw new Error("unknown line");
    return { kind: KINDS[kind], indent: whole(indent, 40), bullet: !!bullet, body: text(body), cites: list(cites, 4).map((i) => whole(i, 1e5)).filter((i) => segments[i]) };
  });
  if (!/^\d{4}-\d\d-\d\d$/.test(d.d)) throw new Error("no date");
  return { title: text(d.t, MAX.title) || "Meeting notes", date: d.d, minutes: whole(d.m ?? 0, 1e5), lines, segments };
}

/** A shared note as a note of your own, for "Save to my notes". */
export function asMeeting(note, now = Date.now()) {
  const [y, mo, day] = note.date.split("-").map(Number), segs = note.segments.map((s, idx) => ({ idx, start: s.start, speaker: s.speaker || null, text: s.text }));
  return {
    id: crypto.randomUUID(), title: note.title, createdAt: new Date(y, mo - 1, day, 12).getTime() || now, updatedAt: now, duration: note.minutes * 60, notes: "", aiLines: [], segments: segs, chat: [], engine: "", shared: true, sharedAs: linkMark(note),
    enhanced: { lines: note.lines.map((l) => ({ kind: l.kind, indent: " ".repeat(l.indent), bullet: l.bullet, body: l.body, citations: l.cites, flags: [] })), edited: true, provider: "shared", model: "", templateId: "", createdAt: now,
      stats: { user_lines: 0, user_lines_preserved: 0, user_lines_restored: 0, ai_lines: note.lines.filter((l) => l.kind === "ai").length } },
  };
}

const body = (title, lines) => JSON.stringify([title, lines.map((l) => [l.kind, l.body])]);
/** A note saved from the same link before, if it's still here. What was in the link is compared, as it may have been changed since. */
export function alreadySaved(note, meetings) {
  const as = body(note.title, note.lines), day = asMeeting(note).createdAt;
  return meetings.find((m) => m.shared && (m.sharedAs ? m.sharedAs === linkMark(note) : m.createdAt === day && body(m.title, m.enhanced?.lines || []) === as)) || null;
}
/** A short mark of what a link holds (not its words). */
export const linkMark = (note) => mark(JSON.stringify(note));

// ---------- showing one ----------

export const dayOf = (note) => { const [y, m, d] = note.date.split("-").map(Number); return `${new Date(y, m - 1, d).toLocaleDateString([], { dateStyle: "long" })}${note.minutes ? ` · ${note.minutes} min` : ""}`; };
/** "**bold** words" → [["bold", true], [" words", false]] */
const pieces = (s) => s.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((p) => (/^\*\*[^*]+\*\*$/.test(p) ? [p.slice(2, -2), true] : [p, false]));
// What a date or dose used to be stays crossed out, as in the app.
const OLD = "Replaced earlier:";
const wasOld = (l) => l.kind === "ai" && l.body.startsWith(OLD);
const level = (l) => Math.min(3, (/^#+/.exec(l.body) || ["##"])[0].length);

/** The note as page elements: text nodes only, so nothing in it can run or load anything. */
export function noteElements(note, doc = document, { transcript = true } = {}) {
  const el = (tag, cls, ...kids) => { const e = doc.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  const inline = (s) => pieces(s).map(([t, b]) => (b ? el("b", "", t) : doc.createTextNode(t)));
  const body = note.lines.map((l) => {
    if (l.kind === "blank") return el("div", "gap");
    if (l.kind === "heading") return el(`h${level(l) + 1}`, "", ...inline(l.body.replace(/^#+\s*/, "")));
    const p = el("p", `${l.kind === "noted" ? "mine" : "said"}${l.bullet ? " bullet" : ""}`, ...(wasOld(l) ? [`${OLD} `, el("s", "", ...inline(l.body.slice(OLD.length).trim()))] : inline(l.body)), ...l.cites.map((i) => el("span", "at", shortTs(note.segments[i].start))));
    p.style.marginLeft = `${(l.bullet ? 16 : 0) + l.indent * 9}px`;
    return p;
  });
  const talk = transcript && note.segments.length ? [el("h2", "", "Transcript"), ...note.segments.map((s) => el("p", "seg", el("span", "at", shortTs(s.start)), s.speaker ? el("b", "", `${s.speaker}: `) : "", s.text))] : [];
  return [...body, ...talk];
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const PAGE_CSS = `:root{color-scheme:light dark;--ink:#26231e;--soft:#6b665d;--line:#e5e1d8;--bg:#fbfaf7}@media(prefers-color-scheme:dark){:root{--ink:#ece8df;--soft:#a8a296;--line:#3a3731;--bg:#1d1b18}}body{margin:0 auto;max-width:680px;padding:32px 20px 60px;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}h1{font:500 32px/1.25 Georgia,serif;margin:0 0 4px}h2,h3,h4{font-family:Georgia,serif;font-weight:600;margin:26px 0 6px}p{margin:6px 0}.day,.said,.foot{color:var(--soft)}.bullet{position:relative}.bullet::before{content:"•";position:absolute;left:-15px}.at{color:var(--soft);font-size:12px;border:1px solid var(--line);border-radius:6px;padding:0 5px;margin:0 6px;text-decoration:none}a.at:target,p:target{background:var(--line)}audio{width:100%;margin:14px 0}.foot{border-top:1px solid var(--line);margin-top:36px;padding-top:12px;font-size:13px}`;

/** One web page with the whole note in it. No scripts, and it can't load anything from anywhere. `audio`: [{type, data: base64}] */
export function notePage(note, { audio = [], app = "" } = {}) {
  const inline = (s) => pieces(s).map(([t, b]) => (b ? `<b>${esc(t)}</b>` : esc(t))).join("");
  const body = note.lines.map((l) => {
    if (l.kind === "blank") return "";
    if (l.kind === "heading") return `<h${level(l) + 1}>${inline(l.body.replace(/^#+\s*/, ""))}</h${level(l) + 1}>`;
    return `<p class="${l.kind === "noted" ? "mine" : "said"}${l.bullet ? " bullet" : ""}" style="margin-left:${(l.bullet ? 16 : 0) + l.indent * 9}px">${wasOld(l) ? `${OLD} <s>${inline(l.body.slice(OLD.length).trim())}</s>` : inline(l.body)}${l.cites.map((i) => `<a class="at" href="#t${i}">${shortTs(note.segments[i].start)}</a>`).join("")}</p>`;
  });
  const talk = note.segments.map((s, i) => `<p id="t${i}"><span class="at">${shortTs(s.start)}</span>${s.speaker ? `<b>${esc(s.speaker)}:</b> ` : ""}${esc(s.text)}</p>`);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; media-src data:; base-uri 'none'; form-action 'none'">
<meta name="robots" content="noindex"><title>${esc(note.title)}</title><style>${PAGE_CSS}</style></head><body>
<h1>${esc(note.title)}</h1><p class="day">${esc(dayOf(note))}</p>
${audio.map((a) => `<audio controls src="data:${esc(a.type)};base64,${a.data}"></audio>`).join("\n")}
${[...body, ...(talk.length ? ["<h2>Transcript</h2>", ...talk] : [])].filter(Boolean).join("\n")}
<p class="foot">${note.lines.some((l) => l.kind === "noted") ? "Dark text was typed by the person who took the notes; grey text was" : "These notes were"} written from the conversation and can contain mistakes.${app ? ` Made with <a href="${esc(app)}">Meeting Notetaker</a>.` : ""}</p>
</body></html>
`;
}
