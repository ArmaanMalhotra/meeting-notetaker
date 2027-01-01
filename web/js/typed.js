// The lines someone typed themselves: what happens to them in the full notes when they're deleted from "My notes",
// and what goes out when a note is shared. Pure functions, no DOM. "Typed" is anything dark on the page.
import { coverage, OVERLAP_NOTED, transcriptText, userNoteLines } from "./postprocess.js";
import { instantTitle } from "./instant.js";
import { TEMPLATES } from "./data.js";
import { mark, numberValues, terms } from "./words.js";

export const plain = (s) => (s || "").replace(/^#+\s*/, "").replace(/\s+/g, " ").trim().toLowerCase();
export const OURS = new Set([...TEMPLATES.flatMap((t) => t.sections.map((s) => s.title)), "Topics", "Decisions", "Action items", "Open questions", "Also discussed", "From your notes", "About these notes"].map(plain));
const hashes = (l) => (l.body.match(/^#+/) || ["##"])[0];
const depth = (l) => (l.indent || "").replace(/\t/g, "  ").length;

/** Take lines out. What was under one moves up a level; a heading goes when nothing is left under it. */
export function dropLines(lines, gone) {
  const out = [];
  let under = null, head = null;                             // head: {at, had, left} for the section being built
  const close = () => { if (head && !head.left && (head.had || head.renamed)) out.splice(head.at); };
  for (const l of lines) {
    if (l.kind === "heading") {
      close(); under = null;
      head = { at: out.length, had: false, left: false, renamed: gone(l) };
      out.push(head.renamed ? { ...l, body: `${hashes(l)} Also discussed`, mine: undefined, edited: undefined } : l);
      continue;
    }
    if (l.kind === "blank") { under = null; out.push(l); continue; }
    if (head) head.had = true;
    const d = depth(l);
    if (under && d <= under.depth) under = null;
    if (gone(l)) { under ??= { depth: d, by: null }; continue; }
    if (head) head.left = true;
    if (under) { under.by ??= d - under.depth; out.push({ ...l, indent: " ".repeat(Math.max(under.depth, d - under.by)) }); } else out.push(l);
  }
  close();
  return out.filter((l, i, all) => l.kind !== "blank" || (i > 0 && i < all.length - 1 && all[i - 1].kind !== "blank"));
}

/** Did they type this line? (A note saved from someone's link holds the sender's lines, not theirs.) */
export function isTyped(l, enhanced, users = []) {
  if (l.edited) return true;
  if (enhanced?.provider === "shared") return false;
  if (l.kind === "noted") return !(l.citations || []).length || !users.length || users.some((u) => plain(u) === plain(l.body) || (coverage(u, l.body) > 0.99 && coverage(l.body, u) > 0.99));   // otherwise an AI wrote it around what they typed
  return l.kind === "heading" && !OURS.has(plain(l.body)) && (!!l.mine || users.some((u) => coverage(u, l.body) >= OVERLAP_NOTED));
}

/** Remember which line of My notes each dark line came from. Lines that already know are left alone. */
export function markSources(lines, notes) {
  const users = userNoteLines(notes), taken = new Set(lines.map((l) => plain(l.mine)).filter(Boolean));
  for (const l of lines) {
    if (l.mine || l.edited || l.kept || !(l.kind === "noted" || (l.kind === "heading" && !OURS.has(plain(l.body))))) continue;
    const best = users.filter((u) => !taken.has(plain(u))).map((u) => [coverage(u, l.body), u]).sort((a, b) => b[0] - a[0])[0];
    if (best?.[0] >= OVERLAP_NOTED) { l.mine = best[1]; taken.add(plain(best[1])); }
  }
}

/** Words that are in `text` and nowhere in `elsewhere`. */
export const onlyIn = (text, elsewhere) => {
  const have = new Set(terms(elsewhere)), said = new Set(numberValues(elsewhere)), known = (w) => /\d/.test(w) && numberValues(w).length > 0 && numberValues(w).every((n) => said.has(n));   // "10K" was said as "ten thousand"
  return new Set(terms(text).filter((w) => !have.has(w) && !known(w)));
};
export const mentions = (text, words) => terms(text).some((w) => words.has(w));
const said = (m) => `${transcriptText(m.segments || [])}\n${(m.attendees || []).join(" ")}`;
/** Was this title worked out by the app? Older notes don't say, but the same working gives the same title. */
export const ownTitle = (m, notes) => !!m.titleMade || (!!m.title && m.title === instantTitle({ segments: m.segments || [], notes }));

/**
 * A line deleted from or changed in My notes changes the same way in the full notes, and in their earlier versions.
 * Lines that were also changed in the full notes are returned as `ask`: {text, lines}. `notes` is My notes as it is now.
 */
export function carryOver(meeting, notes) {
  const done = { removed: [], changed: 0, ask: [] }, e = meeting.enhanced;
  if (!e || e.provider === "shared") return done;
  const users = userNoteLines(notes), have = new Set(users.map(plain));
  for (const v of [e, ...(meeting.enhancedPrev || [])]) {
    if (v.provider === "shared") continue;
    markSources(v.lines, notes);
    const claimed = new Set(v.lines.map((l) => plain(l.mine)).filter((x) => x && have.has(x))), gone = new Set();
    for (const l of v.lines) {
      if (l.kept || (l.mine ? have.has(plain(l.mine)) : l.kind !== "noted" || l.edited || !l.body)) continue;
      const now = l.mine && users.filter((u) => !claimed.has(plain(u))).map((u) => [Math.max(coverage(l.mine, u), coverage(u, l.mine)), u]).sort((a, b) => b[0] - a[0])[0];
      if (!l.mine || l.edited) { done.ask.push({ text: l.body.replace(/^#+\s*/, ""), line: l }); continue; }
      if (now?.[0] >= 0.5) { claimed.add(plain(now[1])); l.mine = now[1]; l.body = l.kind === "heading" ? `${hashes(l)} ${now[1]}` : now[1]; done.changed++; }
      else { gone.add(l); done.removed.push(l.mine); }
    }
    if (gone.size) v.lines = dropLines(v.lines, (l) => gone.has(l));
  }
  done.removed = [...new Set(done.removed)];
  if (done.removed.length) retitle(meeting, done.removed.join("\n"), notes);
  return done;
}

/** What full notes were written from, to tell when they're out of date: how many transcript lines, and a mark of My notes (not its words). */
export const fromMark = (count, notes) => `${count}|~${mark((notes || "").trim())}`;
/** Versions before this one kept My notes itself there. Replaces it by the mark (in place). */
export function cleanFrom(v) {
  if (typeof v?.from !== "string" || !v.from || /^\d+\|~[0-9a-z]+$/.test(v.from)) return;
  const [, count, notes] = /^(\d+)\|([^]*)$/.exec(v.from) || [, 0, v.from]; v.from = fromMark(count, notes);
}

const bullet = (s) => plain((s || "").replace(/^\s*[-*•]\s*/, ""));
/** Lines of My notes that were there before and aren't now. The start of a line that is still being typed isn't one. */
export function goneLines(before, notes) {
  const now = (notes || "").split("\n").map(bullet).filter(Boolean), have = new Set(now);
  return [...before].filter((l) => { const p = bullet(l); return p && !have.has(p) && !now.some((n) => n.startsWith(p)); });
}
/** Does this text repeat one of these deleted lines, or say a word that was only in them? */
export function repeats(gone, elsewhere) {
  const words = onlyIn(gone.join("\n"), elsewhere), whole = gone.map(bullet).filter((p) => p.includes(" "));
  return (text, cited = false) => mentions(text, words) || (!cited && whole.some((p) => plain(text).includes(p)));
}
/** Questions with their answers, without the ones that repeat it. */
export function dropAnswers(chat, hit) {
  const out = [];
  for (let i = 0; i < (chat || []).length; i++) {
    const q = chat[i], pair = q.role === "user" && chat[i + 1]?.role === "assistant" ? [q, chat[++i]] : [q];
    if (!pair.some((c) => (c.role === "user" || !c.lines?.length ? hit(c.text, c.role !== "assistant") : c.lines.some((l) => hit(l.text, !!l.citations?.length))))) out.push(...pair);
  }
  return out;
}

/**
 * Lines deleted from or changed in My notes leave everything that was made from them: the full notes with their earlier
 * versions, the title, and answers in Ask. `before` holds lines that were in My notes. Changes the note; returns what carryOver does.
 */
export function forgetTyped(meeting, before, notes) {
  const gone = goneLines(before, notes), versions = [meeting.enhanced, ...(meeting.enhancedPrev || [])].filter((v) => v && v.provider !== "shared");
  // A dark line that came from a deleted one, and wasn't changed since, needs no question.
  const old = new Set(gone.map(bullet)); for (const v of versions) for (const l of v.lines) if (!l.mine && !l.edited && !l.kept && l.kind !== "blank" && !OURS.has(plain(l.body)) && l.kind !== "ai" && old.has(bullet(l.body))) l.mine = l.body;
  const done = carryOver(meeting, notes), all = [...gone, ...done.removed]; done.gone = all;
  if (!all.length) return done;
  const hit = repeats(all, `${said(meeting)}\n${notes}`);
  for (const v of versions) {
    const out = (l) => !l.edited && !l.kept && !!l.body && l.kind !== "blank" && !OURS.has(plain(l.body)) && hit(l.body, true);
    if (v.lines.some(out)) v.lines = dropLines(v.lines, out);
  }
  done.ask = done.ask.filter((a) => versions.some((v) => v.lines.includes(a.line)));
  meeting.chat = dropAnswers(meeting.chat, hit);
  retitle(meeting, all.join("\n"), notes);
  return done;
}
/** The note as it is stored while they may still be typing: already without what they took out. `meeting` itself stays as it is, so ⌘Z works. */
export function toStore(meeting, before, notes) {
  if (!meeting.enhanced && !meeting.chat?.length) return meeting;
  const m = { ...meeting, enhanced: structuredClone(meeting.enhanced), ...(meeting.enhancedPrev ? { enhancedPrev: structuredClone(meeting.enhancedPrev) } : {}), chat: [...(meeting.chat || [])] };
  for (const a of forgetTyped(m, before, notes).ask) if (a.line.mine) a.line.mine = "(changed)";      // still asked about, without the old words
  return m;
}

/** The title goes too when the app made it from words that are now gone. */
function retitle(m, gone, notes) {
  const words = onlyIn(gone, `${said(m)}\n${notes}`);
  if (!mentions(m.title, words) || !(m.titleMade || ownTitle(m, `${gone}\n${notes}`) || ownTitle(m, `${gone.split("\n").map((l) => `# ${l}`).join("\n")}\n${notes}`))) return;
  m.title = instantTitle({ segments: m.segments || [], notes }) || "Meeting notes"; m.titleMade = true;
}

/** What to do with the lines carryOver asked about: take them out everywhere, or keep them and not ask again. */
export function answerAsk(meeting, ask, takeOut) {
  const lines = new Set(ask.map((a) => a.line));
  for (const v of [meeting.enhanced, ...(meeting.enhancedPrev || [])]) {
    if (!v) continue;
    if (takeOut) v.lines = dropLines(v.lines, (l) => lines.has(l));
    else for (const l of v.lines) if (lines.has(l)) { l.kept = true; delete l.mine; }
  }
}

/**
 * The note as it goes out, by link, file, copy, Slack, email, print or Markdown. Unless `typed` is true it holds none of the
 * lines they typed, no AI line that repeats a word only they wrote, and not a title the app made from one.
 * Returns {meeting, count}: how many typed lines there are. `notes` is My notes without the AI's own lines.
 */
export function outgoing(meeting, notes, { typed = false } = {}) {
  const e = meeting.enhanced, lines = e?.lines || [], users = userNoteLines(notes);
  const mine = lines.filter((l) => l.body && isTyped(l, e, users)), count = mine.length;
  if (typed) return { meeting: { ...meeting, notes }, count };
  const words = onlyIn([notes, ...mine.map((l) => l.body)].join("\n"), said(meeting));
  const out = (l) => isTyped(l, e, users) || (e.provider !== "shared" && (l.kind === "ai" || l.kind === "noted" || (l.kind === "heading" && !OURS.has(plain(l.body)))) && mentions(l.body, words));
  const title = ownTitle(meeting, notes) && mentions(meeting.title, words) ? instantTitle({ segments: meeting.segments || [] }) || "Meeting notes" : meeting.title;
  return { meeting: { ...meeting, title, notes: "", ...(e ? { enhanced: { ...e, lines: dropLines(lines, out).map((l) => (l.kind === "noted" && e.provider !== "shared" ? { ...l, kind: "ai" } : l)) } } : {}) }, count };
}

/**
 * An answer from Ask as it goes out: without lines that repeat what they typed, or that say a word only they wrote.
 * `sources` are the notes it may have used: [{meeting, notes}]. Returns {text, count}: how many lines were left out.
 */
export function answerOut(answer, sources) {
  const typed = sources.flatMap(({ meeting: m, notes }) => { const users = userNoteLines(notes); return [...(notes || "").split("\n"), ...(m.enhanced?.lines || []).filter((l) => l.body && isTyped(l, m.enhanced, users)).map((l) => l.body)]; }).filter((l) => bullet(l));
  const same = new Set(typed.map(bullet)), hit = repeats(typed, sources.map(({ meeting: m, notes }) => `${said(m)}\n${outgoing(m, notes).meeting.title}`).join("\n"));
  const lines = answer.lines?.length ? answer.lines : answer.text.split("\n").map((text) => ({ text })), out = [];
  let own = false, count = 0, left = false;
  for (const l of lines) {
    if (/^From your (?:own )?notes:$/.test(l.text.trim())) { own = true; continue; }
    const cited = !!l.citations?.length, ours = /^I (?:couldn't find that in|didn't hear a clear answer)/.test(l.text) && !cited;      // the app's own sentence: only what it quotes can be theirs
    if (l.text.trim() && ((own && !cited) || (!cited && same.has(bullet(l.text))) || hit(ours ? (l.text.match(/“[^”]*”/g) || []).join(" ") : l.text, cited))) { left = true; if (!ours) count++; continue; }
    out.push(l.text);
  }
  return left ? { text: out.join("\n").trim(), count: count || 1 } : { text: answer.text, count };
}
