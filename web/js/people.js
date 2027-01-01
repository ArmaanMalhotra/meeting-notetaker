// People across meetings: who you met (named speakers, calendar attendees, action-item owners), a page per
// person, and a no-AI pre-meeting brief (last time you met, what's still open, recent decisions).
import { extractActions } from "./actions.js";

const PLACEHOLDER = /^(speaker\s*\d+|spk\s*\d+|unknown( speaker)?|me|i|you|we|us|team|everyone|all|others?|owner unclear|unclear|unassigned|tbd|someone|nobody)$/i;
export const personKey = (name) => name.trim().replace(/\s+/g, " ").toLowerCase();
export const isRealName = (name) => !!name && name.trim().length > 1 && name.trim().length <= 60 && !PLACEHOLDER.test(name.trim());

const DECISIONS = /^decisions?\b/i;
const QUESTIONS = /^(open questions?|questions|unresolved|open issues)\b/i;
const headingText = (body) => body.replace(/^#+\s*/, "").replace(/^\*+|\*+$/g, "").trim();

/** Of several spellings ("priya", "Priya"), prefer a capitalised one, then the most common. */
function bestName(spellings) {
  const counts = new Map();
  for (const n of spellings) counts.set(n, (counts.get(n) || 0) + 1);
  return [...counts.entries()].sort((a, b) => (/^\p{Lu}/u.test(b[0]) - /^\p{Lu}/u.test(a[0])) || b[1] - a[1])[0][0];
}

/** People in one meeting, with how they appear: speaker / attendee / owner. */
export function peopleInMeeting(m) {
  const found = new Map();
  const add = (name, role) => {
    if (!isRealName(name)) return;
    const k = personKey(name);
    if (!found.has(k)) found.set(k, { key: k, name: name.trim(), spellings: [], roles: new Set() });
    found.get(k).spellings.push(name.trim().replace(/\s+/g, " "));
    found.get(k).roles.add(role);
  };
  for (const s of m.segments || []) if (s.speaker) add(s.speaker, "speaker");
  for (const a of m.attendees || []) add(typeof a === "string" ? a : a?.name || "", "attendee");
  for (const it of extractActions(m)) if (it.owner) add(it.owner, "owner");
  return [...found.values()].map((p) => ({ key: p.key, name: bestName(p.spellings), spellings: p.spellings, roles: p.roles }));
}

/** When a meeting was, or will be: a calendar invite's own time, not the day it was added here. */
const dateOf = (m) => m.calendar?.start ?? m.createdAt ?? 0;

/** Everyone across meetings, most recently seen first. `nextSeen` is the soonest meeting still ahead, if any. */
export function peopleIndex(meetings, now = Date.now()) {
  const idx = new Map();
  for (const m of meetings) {
    for (const p of peopleInMeeting(m)) {
      if (!idx.has(p.key)) idx.set(p.key, { key: p.key, name: p.name, spellings: [], meetings: [], roles: new Set(), lastSeen: 0, nextSeen: null });
      const e = idx.get(p.key);
      e.spellings.push(...p.spellings);
      const date = dateOf(m);
      e.meetings.push({ id: m.id, title: m.title || "Untitled meeting", date });
      p.roles.forEach((r) => e.roles.add(r));
      if (date > now) e.nextSeen = Math.min(e.nextSeen ?? Infinity, date); else e.lastSeen = Math.max(e.lastSeen, date);
    }
  }
  for (const e of idx.values()) { e.meetings.sort((a, b) => b.date - a.date); e.name = bestName(e.spellings); delete e.spellings; }
  return [...idx.values()].sort((a, b) => b.lastSeen - a.lastSeen || a.name.localeCompare(b.name));
}

/** Drop Markdown emphasis (**bold**, _italic_, `code`) so brief lines read as plain text. */
const plain = (t) => t.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, "$1$2").replace(/`([^`]+)`/g, "$1").trim();

/** Lines under a matching heading in a meeting's enhanced notes. */
function section(m, re) {
  const out = []; let on = false;
  for (const l of m.enhanced?.lines || []) {
    if (l.kind === "heading") { on = re.test(headingText(l.body)); continue; }
    if (on && (l.kind === "ai" || l.kind === "noted") && l.body.trim() && !/^nothing noted/i.test(l.body)) out.push(plain(l.body));
  }
  return out;
}

/**
 * A pre-meeting brief for one person, built only from your saved notes (no AI):
 * meetings together, their open action items, other open items from those meetings,
 * recent decisions and unanswered questions.
 */
export function personBrief(meetings, key, now = Date.now()) {
  const shared = meetings.filter((m) => peopleInMeeting(m).some((p) => p.key === key)).sort((a, b) => dateOf(b) - dateOf(a)), met = shared.find((m) => dateOf(m) <= now), next = shared.filter((m) => dateOf(m) > now).at(-1);
  const brief = (m) => (m ? { id: m.id, title: m.title || "Untitled meeting", date: dateOf(m) } : null);
  const name = shared.length ? bestName(shared.flatMap((m) => peopleInMeeting(m).find((p) => p.key === key).spellings)) : key;
  const actions = shared.flatMap(extractActions).filter((a) => !a.done);
  const theirs = actions.filter((a) => a.owner && personKey(a.owner) === key);
  const others = actions.filter((a) => !(a.owner && personKey(a.owner) === key));
  const pick = (re) => shared.slice(0, 5).flatMap((m) => section(m, re).map((text) => ({ text, meetingId: m.id, meetingTitle: m.title || "Untitled meeting" }))).slice(0, 8);
  return {
    key, name,
    meetings: shared.map((m) => ({ id: m.id, title: m.title || "Untitled meeting", date: dateOf(m), enhanced: !!m.enhanced })),
    last: brief(met), next: brief(next),
    theirActions: theirs, otherActions: others,
    decisions: pick(DECISIONS), questions: pick(QUESTIONS),
  };
}

/** The brief as Markdown (to copy into a calendar invite or a doc). */
export function briefMarkdown(b) {
  const d = (ms) => new Date(ms).toISOString().slice(0, 10);
  const out = [`# Prep: ${b.name}`, ""];
  if (b.last) out.push(`Last met: ${b.last.title} (${d(b.last.date)}) · ${b.meetings.length} meeting(s) together`, "");
  if (b.theirActions.length) out.push(`## ${b.name} owes`, ...b.theirActions.map((a) => `- [ ] ${a.text}${a.due ? ` (due ${a.due})` : ""} — ${a.meetingTitle}`), "");
  if (b.otherActions.length) out.push("## Other open items from those meetings", ...b.otherActions.map((a) => `- [ ] ${a.owner ? a.owner + ": " : ""}${a.text}${a.due ? ` (due ${a.due})` : ""} — ${a.meetingTitle}`), "");
  if (b.decisions.length) out.push("## Recent decisions", ...b.decisions.map((x) => `- ${x.text} — ${x.meetingTitle}`), "");
  if (b.questions.length) out.push("## Still open", ...b.questions.map((x) => `- ${x.text} — ${x.meetingTitle}`), "");
  return out.join("\n").trim() + "\n";
}
