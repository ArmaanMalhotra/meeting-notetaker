// Action items across meetings, pulled out of each meeting's enhanced notes (or, before Enhance,
// out of the user's own "- [ ] …" / "TODO: …" lines). Deterministic, no AI call.
// Each item keeps its citations, so the UI can jump to the moment it was said.

const SECTION = /^(?:.*?(?:&|\band)\s+)?(action items?|next steps?|commitments?|follow[- ]?ups?|to-?dos?|tasks?|changes we'?ll make)\b/i;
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
      date: meeting.calendar?.start ?? meeting.createdAt ?? 0, ...item, source, citations: cites,
      at: cites.length ? segs[cites[0]].start ?? null : null,
      done: !!(meeting.actionsDone && meeting.actionsDone[`${meeting.id}:${hash(key)}`]),
    });
  };

  const lines = meeting.enhanced?.lines || [];
  if (lines.length) {
    let inSection = 0;            // heading level of the current action section, 0 = not in one
    let parentOwner = null;       // "- Priya:" followed by indented tasks
    for (const l of lines) {
      if (/^replaced earlier:/i.test((l.body || "").trim())) continue;      // what a task used to say isn't a task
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

// ---------- due dates → calendar (.ics) ----------

const DAY_INDEX = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const MONTH_INDEX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const MON = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";

/**
 * Turn a due phrase into a calendar day, counting from the meeting's date. Returns a local-midnight Date, or
 * null when it's too vague to put on a calendar ("next week", "ASAP", "Q1").
 *   "Friday" → the next Friday after the meeting   · "this Friday" → that week's Friday (today counts)
 *   "next Friday" → the Friday of the following week (7–13 days ahead)
 *   "Dec 21" / "21 December 2026" / "Monday, Dec 21" / "2026-12-21" → that date ("Dec 3" long past → next year)
 *   "today" / "EOD" · "tomorrow" · "EOW" / "end of week" → Friday · "end of month" → its last day
 */
export function resolveDue(due, meetingDate) {
  if (!due) return null;
  const base = new Date(meetingDate || Date.now()); base.setHours(0, 0, 0, 0);
  const plus = (n) => { const d = new Date(base); d.setDate(d.getDate() + n); return d; };
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due.trim());
  if (iso) { const d = new Date(+iso[1], +iso[2] - 1, +iso[3]); return d.getMonth() === +iso[2] - 1 ? d : null; }
  const s = due.toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  let m = new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:\\s+(\\d{4}))?`).exec(s);
  let mon = null, day = null, year = null;
  if (m) { mon = MONTH_INDEX[m[1]]; day = +m[2]; year = m[3] ? +m[3] : null; }
  else if ((m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\b(?:\\s+(\\d{4}))?`).exec(s))) { day = +m[1]; mon = MONTH_INDEX[m[2]]; year = m[3] ? +m[3] : null; }
  if (mon != null) {
    const y = year ?? base.getFullYear();
    let d = new Date(y, mon, day);
    if (d.getMonth() !== mon) return null;                         // e.g. "Feb 30"
    if (year == null && d < plus(-30)) d = new Date(y + 1, mon, day); // "Jan 5" in a December meeting
    return d;
  }
  if (/^(today|tonight|eod|end of (?:the )?day)$/.test(s)) return plus(0);
  if (s === "tomorrow") return plus(1);
  if (/^(eow|end of (?:the )?week|this week)$/.test(s)) return plus((5 - base.getDay() + 7) % 7);
  if (/^end of (?:the )?month$/.test(s)) return new Date(base.getFullYear(), base.getMonth() + 1, 0);
  m = /^(this |next )?(sun|mon|tues|wednes|thurs|fri|satur)day$/.exec(s);
  if (m) {
    const diff = (DAY_INDEX[`${m[2]}day`] - base.getDay() + 7) % 7;   // 0–6
    if (m[1] === "this ") return plus(diff);
    const ahead = diff || 7;                                          // plain "Friday": the next one (1–7 days)
    return plus(m[1] === "next " && ahead < 7 ? ahead + 7 : ahead);
  }
  return null;
}

const icsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
/** Fold long lines (RFC 5545 says 75 octets; 60 characters keeps multi-byte text safely under). */
const fold = (line) => line.length <= 60 ? line : line.match(/.{1,60}/gu).join("\r\n ");

/**
 * Open action items with a clear due date as all-day calendar events (Google Calendar, Outlook and Apple
 * Calendar all import .ics). Returns {text, added, skipped}; skipped = open items without a clear date.
 */
export function actionsIcs(items, { now = Date.now() } = {}) {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Meeting Notetaker//Action items//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  let added = 0, skipped = 0;
  for (const it of items) {
    if (it.done) continue;
    const d = resolveDue(it.due, it.date);
    if (!d) { skipped++; continue; }
    const next = new Date(d); next.setDate(next.getDate() + 1);
    out.push("BEGIN:VEVENT", `UID:${it.id}@meeting-notetaker`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(d)}`, `DTEND;VALUE=DATE:${ymd(next)}`,
      fold(`SUMMARY:${icsText(`${it.owner ? `${it.owner}: ` : ""}${it.text}`)}`),
      fold(`DESCRIPTION:${icsText(`Action item from “${it.meetingTitle}”. Said due: ${it.due}.`)}`),
      "TRANSP:TRANSPARENT", "END:VEVENT");
    added++;
  }
  out.push("END:VCALENDAR");
  return { text: out.join("\r\n") + "\r\n", added, skipped };
}
