// Action items across meetings, pulled out of each meeting's enhanced notes (or, before Enhance,
// out of the user's own "- [ ] …" / "TODO: …" lines). Deterministic, no AI call.
// Each item keeps its citations, so the UI can jump to the moment it was said.

const SECTION = /^(action items?|next steps?|commitments?|follow[- ]?ups?|to-?dos?|tasks?|changes we'?ll make)\b/i;
const NO_OWNER = /^(owner unclear|unclear|unassigned|tbd|tbc|\?+|someone|nobody|n\/a|none)$/i;
const NOTHING = /^(none|nothing(?: noted)?|no action items?(?: noted)?|n\/a|—|-)\.?$/i;   // the prompt writes "Nothing noted." in empty sections
const DAYS = "(?:mon|tues|wednes|thurs|fri|satur|sun)day";
const MONTHS = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DUE_WORDS = `(?:today|tonight|tomorrow|eod|eow|end of (?:the )?(?:day|week|month|quarter)|next week|this week|next month|${DAYS}|(?:next |this )${DAYS}|${MONTHS} \\d{1,2}(?:st|nd|rd|th)?|\\d{1,2} ${MONTHS}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|\\d{4}-\\d{2}-\\d{2}|q[1-4])`;
const DUE_PAREN = /\s*\((?:by |due |before )?([^()]{2,40})\)\s*\.?$/i;
const DUE_TAIL = new RegExp(`\\s*[,—–-]?\\s*\\b(?:by|due|before)\\s+(${DUE_WORDS})\\.?$`, "i");

const stripMd = (s) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|\s)\*(.+?)\*/g, "$1$2").replace(/`/g, "").trim();
export const normaliseText = (s) => stripMd(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Small stable hash (FNV-1a) so an item keeps its id (and done state) across reloads. */
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/**
 * Split "Priya: send the deck (by Friday)" into owner / task / due.
 * Owner must look like a name (≤ 4 words, no sentence punctuation); "Owner unclear" → null.
 */
export function parseItem(raw) {
  let text = stripMd(raw).replace(/^\[[ xX]\]\s*/, "").replace(/^(todo|to-do|action( item)?)\s*[:\-–]\s*/i, "").trim();
  let owner = null, due = null;
  const m = text.match(/^([^:]{1,40}?)\s*(?::|—|–)\s+(.+)$/);
  if (m) {
    const who = m[1].trim();
    const words = who.split(/\s+/);
    if (NO_OWNER.test(who)) { text = m[2]; }
    else if (words.length <= 4 && !/[.?!]/.test(who) && /^[\p{Lu}@]/u.test(who) && !/^(decision|note|update|question|risk|context|status|re)$/i.test(who)) { owner = who; text = m[2]; }
  }
  const p = text.match(DUE_PAREN);
  if (p && (new RegExp(`^${DUE_WORDS}$`, "i").test(p[1].trim()) || /\d/.test(p[1]) || /^(asap|next meeting)$/i.test(p[1].trim()))) { due = p[1].trim(); text = text.slice(0, p.index).trim(); }
  else {
    const t = text.match(DUE_TAIL);
    if (t) { due = t[1].trim(); text = text.slice(0, t.index).trim(); }
  }
  return { text: text.replace(/[\s.;,]+$/, ""), owner, due };
}

const headingLevel = (body) => (body.match(/^#+/) || ["##"])[0].length;
const headingText = (body) => stripMd(body.replace(/^#+\s*/, ""));

/** Action items in one meeting. */
export function extractActions(meeting) {
  const out = [];
  const seen = new Set();
  const segs = meeting.segments || [];
  const add = (raw, citations, source, ownerHint) => {
    const item = parseItem(raw);
    if (!item.text || NOTHING.test(item.text)) return;
    if (!item.owner && ownerHint) item.owner = ownerHint;
    const key = normaliseText(item.text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    const cites = (citations || []).filter((i) => Number.isInteger(i) && i >= 0 && i < segs.length);
    out.push({
      id: `${meeting.id}:${hash(key)}`, meetingId: meeting.id, meetingTitle: meeting.title || "Untitled meeting",
      date: meeting.createdAt || 0, ...item, source, citations: cites,
      at: cites.length ? segs[cites[0]].start ?? null : null,
      done: !!(meeting.actionsDone && meeting.actionsDone[`${meeting.id}:${hash(key)}`]),
    });
  };

  const lines = meeting.enhanced?.lines || [];
  if (lines.length) {
    let inSection = 0;            // heading level of the current action section, 0 = not in one
    let parentOwner = null;       // "- Priya:" followed by indented tasks
    for (const l of lines) {
      if (l.kind === "heading") {
        const lvl = headingLevel(l.body);
        if (SECTION.test(headingText(l.body))) { inSection = lvl; parentOwner = null; }
        else if (inSection && lvl <= inSection) inSection = 0;
        continue;
      }
      if (!inSection || l.kind === "blank") continue;
      const body = (l.body || "").trim();
      const nested = (l.indent || "").length > 0;
      if (!nested) {
        // "- **Priya**:" on its own introduces that person's tasks.
        const owner = stripMd(body).match(/^([^:]{1,40}):\s*$/);
        if (owner) { parentOwner = NO_OWNER.test(owner[1].trim()) ? null : owner[1].trim(); continue; }
        parentOwner = null;
        add(body, l.citations, l.kind);
      } else if (parentOwner !== null) add(body, l.citations, l.kind, parentOwner);
    }
  } else {
    // Not enhanced yet: the user's own checkboxes and TODOs.
    for (const line of (meeting.notes || "").split("\n")) {
      const m = line.match(/^\s*(?:[-*•]\s*)?(\[ \]\s*.+|(?:todo|to-do|action(?: item)?)\s*[:\-–]\s*.+)$/i);
      if (m) add(m[1], [], "noted");
    }
  }
  return out;
}

/** All action items across meetings, open first, newest meeting first. */
export function allActions(meetings) {
  return meetings.flatMap(extractActions).sort((a, b) => (a.done - b.done) || (b.date - a.date));
}

/** Owners for the filter menu, most items first; null (no owner) is reported as count only. */
export function owners(items) {
  const counts = new Map();
  for (const it of items) if (it.owner) counts.set(it.owner, (counts.get(it.owner) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}

/** "All open action items" as a Markdown checklist (Obsidian / GitHub / Notion all understand it). */
export function actionsMarkdown(items, { title = "Action items" } = {}) {
  const groups = new Map();
  for (const it of items) {
    const k = it.meetingId;
    if (!groups.has(k)) groups.set(k, { title: it.meetingTitle, date: it.date, items: [] });
    groups.get(k).items.push(it);
  }
  const out = [`# ${title}`, ""];
  for (const g of groups.values()) {
    out.push(`## ${g.title}${g.date ? ` (${new Date(g.date).toISOString().slice(0, 10)})` : ""}`);
    for (const it of g.items) out.push(`- [${it.done ? "x" : " "}] ${it.owner ? `**${it.owner}**: ` : ""}${it.text}${it.due ? ` (due ${it.due})` : ""}`);
    out.push("");
  }
  return out.join("\n").trim() + "\n";
}
