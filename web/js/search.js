// Search across saved meetings: every word must match somewhere in the meeting; results are ranked
// (title > your notes / AI notes > transcript) and come with short snippets that say where the match was.
//
// Filters you can type:  with:priya   in:"Lectures"   before:2026-12-01   after:2026-11-01   "exact phrase"
// A filter word can also be a prefix: with:pri matches Priya.

const WEIGHT = { title: 8, attendees: 4, notes: 3, enhanced: 3, transcript: 1 };

/** Split a query into words, quoted phrases and filters. */
export function parseQuery(q) {
  const out = { terms: [], with: [], in: [], before: null, after: null };
  const re = /(\w+):(?:"([^"]*)"|(\S+))|"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(q || ""))) {
    const [, key, qv, v, phrase, word] = m;
    if (key) {
      const val = (qv ?? v ?? "").trim();
      const k = key.toLowerCase();
      if (!val) continue;
      if (k === "with" || k === "who") out.with.push(val.toLowerCase());
      else if (k === "in" || k === "folder") out.in.push(val.toLowerCase());
      else if (k === "before" || k === "after") {
        const t = dateValue(val, k === "before" ? 0 : 1);
        if (t != null) out[k] = t;
        else out.terms.push(`${key}:${val}`.toLowerCase());
      } else out.terms.push(`${key}:${val}`.toLowerCase());     // e.g. a time like 10:30, or a URL
    } else if (phrase != null) { if (phrase.trim()) out.terms.push(phrase.trim().toLowerCase()); }
    else if (word) out.terms.push(word.toLowerCase());
  }
  return out;
}

/** "2026-12-01" (or 2026-12) → local start of that day/month; endOffset 1 → start of the *next* day/month (for after:). */
function dateValue(v, endOffset) {
  const m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d] = m;
  return d ? new Date(+y, +mo - 1, +d + endOffset).getTime() : new Date(+y, +mo - 1 + endOffset, 1).getTime();
}

/** The searchable fields of a meeting, each with its own pieces of text (transcript pieces keep their timestamp). */
function fields(m) {
  const segStart = new Map((m.segments || []).map((s) => [s.idx, s.start]));
  return {
    title: [{ text: m.title || "" }],
    attendees: [{ text: (m.attendees || []).join(", ") }],
    notes: (m.notes || "").split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "").trim()).filter(Boolean).map((text) => ({ text })),
    enhanced: ((m.enhanced?.lines) || []).filter((l) => l.kind !== "heading" && l.body).map((l) => ({ text: l.body, start: segStart.get(l.citations?.[0]) ?? null, idx: l.citations?.[0] ?? null })),
    transcript: (m.segments || []).map((s) => ({ text: `${s.speaker ? s.speaker + ": " : ""}${s.text}`, start: s.start ?? null, idx: s.idx ?? null })),
  };
}

const meetingDate = (m) => m.calendar?.start ?? m.createdAt ?? 0;
const peopleOf = (m) => [...(m.attendees || []), ...(m.segments || []).map((s) => s.speaker || "")].map((x) => x.toLowerCase()).filter(Boolean);

/** Count non-overlapping occurrences of `t` in `s` (both lower case). */
function count(s, t) { let n = 0, i = 0; while ((i = s.indexOf(t, i)) !== -1) { n++; i += t.length; } return n; }

/** ~`width` characters of `text` around the first match of any term, with "…" where it was cut. */
export function snippet(text, terms, width = 140) {
  const lower = text.toLowerCase();
  let at = -1;
  for (const t of terms) { const i = lower.indexOf(t); if (i !== -1 && (at === -1 || i < at)) at = i; }
  if (text.length <= width || at === -1) return text.length <= width ? text : text.slice(0, width).replace(/\s+\S*$/, "") + "…";
  let start = Math.max(0, at - Math.floor(width / 3));
  if (start > 0) { const sp = text.indexOf(" ", start); if (sp !== -1 && sp < at) start = sp + 1; }
  let end = Math.min(text.length, start + width);
  if (end < text.length) { const sp = text.lastIndexOf(" ", end); if (sp > at) end = sp; }
  return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
}

/** Split text into [{text, hit}] runs so the caller can wrap hits in <mark> without using innerHTML. */
export function highlight(text, terms) {
  const lower = text.toLowerCase();
  const marks = new Array(text.length).fill(false);
  for (const t of terms.filter(Boolean)) { let i = 0; while ((i = lower.indexOf(t, i)) !== -1) { for (let k = i; k < i + t.length; k++) marks[k] = true; i += t.length; } }
  const out = [];
  for (let i = 0; i < text.length; i++) {
    if (out.length && out[out.length - 1].hit === marks[i]) out[out.length - 1].text += text[i];
    else out.push({ text: text[i], hit: marks[i] });
  }
  return out;
}

/**
 * Search meetings. Returns [{meeting, score, snippets: [{field, text, start, idx}]}], best first
 * (ties: newest first). With no search words, every meeting that passes the filters comes back in the order given.
 */
export function searchMeetings(meetings, query, { folder = null, maxSnippets = 3 } = {}) {
  const q = parseQuery(query);
  const res = [];
  for (const m of meetings) {
    if (folder != null && (m.folder || "") !== folder) continue;
    if (q.in.length && !q.in.some((f) => (m.folder || "").toLowerCase().startsWith(f))) continue;
    if (q.with.length && !q.with.every((w) => peopleOf(m).some((p) => p.startsWith(w) || p.split(/\s+/).some((part) => part.startsWith(w))))) continue;
    const d = meetingDate(m);
    if (q.before != null && d >= q.before) continue;
    if (q.after != null && d < q.after) continue;
    if (!q.terms.length) { res.push({ meeting: m, score: 0, snippets: [] }); continue; }
    const f = fields(m);
    let score = 0;
    const hits = [];
    const all = Object.values(f).flat().map((p) => p.text).join("\n").toLowerCase();
    if (!q.terms.every((t) => all.includes(t))) continue;          // every word must appear somewhere
    for (const [name, pieces] of Object.entries(f)) {
      for (const p of pieces) {
        const lower = p.text.toLowerCase();
        const n = q.terms.reduce((a, t) => a + count(lower, t), 0);
        if (!n) continue;
        const distinct = q.terms.filter((t) => lower.includes(t)).length;
        score += WEIGHT[name] * (n + 2 * (distinct - 1));
        if (name !== "title") hits.push({ field: name, text: snippet(p.text, q.terms), start: p.start ?? null, idx: p.idx ?? null, rank: distinct * 10 + WEIGHT[name] });
      }
    }
    hits.sort((a, b) => b.rank - a.rank);
    res.push({ meeting: m, score, snippets: hits.slice(0, maxSnippets).map(({ rank, ...h }) => h) });
  }
  return q.terms.length ? res.sort((a, b) => b.score - a.score || meetingDate(b.meeting) - meetingDate(a.meeting)) : res;
}

/** Folder names in use, with how many meetings each has, A→Z. */
export function folders(meetings) {
  const n = new Map();
  for (const m of meetings) if (m.folder) n.set(m.folder, (n.get(m.folder) || 0) + 1);
  return [...n.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Rough localStorage use. Browsers allow about 5 million characters per site; we count characters, not bytes. */
export const STORAGE_LIMIT_CHARS = 5_000_000;
export function storageUse(storage = localStorage) {
  let used = 0;
  for (let i = 0; i < storage.length; i++) { const k = storage.key(i); used += k.length + (storage.getItem(k) || "").length; }
  return { used, limit: STORAGE_LIMIT_CHARS, fraction: Math.min(1, used / STORAGE_LIMIT_CHARS) };
}
