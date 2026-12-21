// Paste-ready versions of a meeting's notes: Markdown (with YAML front matter, Obsidian-friendly),
// Slack, plain-text email (mailto:), all from the enhanced lines. Pure functions, no DOM.
import { formatTs } from "./postprocess.js";

const ACTION_HEADING = /^(?:.*?(?:&|\band)\s+)?(action items?|next steps?|commitments?|follow[- ]?ups?|to-?dos?|tasks?)\b/i;
const headingText = (body) => body.replace(/^#+\s*/, "").replace(/^\*+|\*+$/g, "").trim();
const yaml = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ")}"`;
const isoDate = (ms) => new Date(ms || Date.now()).toISOString();

/** Speakers who said something, in order of first appearance ("Speaker 1" placeholders included). */
export function speakers(segments) {
  return [...new Set((segments || []).map((s) => s.speaker).filter(Boolean))];
}

/**
 * Walk enhanced lines with section awareness. fn(line, { inActions, depth }) returns the text to emit or null.
 */
function walk(lines, fn) {
  let inActions = false;
  const out = [];
  for (const l of lines || []) {
    if (l.kind === "heading") inActions = ACTION_HEADING.test(headingText(l.body));
    const r = fn(l, { inActions, depth: (l.indent || "").replace(/\t/g, "  ").length });
    if (r != null) out.push(r);
  }
  return out;
}

/**
 * Markdown for files (Obsidian, Notion import, any editor): YAML front matter, the enhanced notes with
 * timestamps, action items as "- [ ]" tasks (isDone(body) ticks them), then the user's notes and the transcript.
 */
export function markdownExport(meeting, { includeTranscript = true, isDone = () => false } = {}) {
  const e = meeting.enhanced;
  const fm = ["---", `title: ${yaml(meeting.title || "Meeting notes")}`, `date: ${isoDate(meeting.createdAt)}`];
  if (meeting.duration) fm.push(`duration_minutes: ${Math.max(1, Math.round(meeting.duration / 60))}`);
  const people = speakers(meeting.segments);
  if (people.length) fm.push(`speakers: [${people.map(yaml).join(", ")}]`);
  if (meeting.attendees?.length) fm.push(`attendees: [${meeting.attendees.map(yaml).join(", ")}]`);
  if (e?.templateId) fm.push(`template: ${e.templateId}`);
  if (e?.model) fm.push(`ai_model: ${yaml(e.model)}`);
  fm.push("source: meeting-notetaker", "---", "");
  const out = [...fm, `# ${meeting.title || "Meeting notes"}`, ""];
  if (e) {
    const segs = meeting.segments || [];
    out.push(...walk(e.lines, (l, { inActions }) => {
      if (l.kind === "blank") return "";
      if (l.kind === "heading") return l.body;
      const ts = (l.citations || []).filter((i) => segs[i]).slice(0, 4).map((i) => ` [${formatTs(segs[i].start)}]`).join("");
      const bullet = inActions ? `- [${isDone(l.body) ? "x" : " "}] ` : l.bullet ? "- " : "";
      return `${l.indent || ""}${bullet}${l.body}${ts}`;
    }), "");
  }
  if ((meeting.notes || "").trim()) out.push("## My notes", "", meeting.notes.trim(), "");
  if (includeTranscript && meeting.segments?.length) {
    out.push("## Transcript", "", ...meeting.segments.map((s) => `**[${formatTs(s.start)}]${s.speaker ? " " + s.speaker : ""}** ${s.text}  `));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** Slack's mrkdwn: *bold*, _italic_, • bullets, headings as bold lines, no timestamps. */
export function slackText(meeting) {
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "\u0000$1\u0000").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1_$2_").replace(/\u0000/g, "*");
  const body = walk(meeting.enhanced?.lines, (l, { inActions, depth }) => {
    if (l.kind === "blank") return "";
    if (l.kind === "heading") return `*${inline(headingText(l.body))}*`;
    const pad = " ".repeat(Math.min(depth, 6));
    return `${pad}${inActions ? "☐ " : l.bullet ? "• " : ""}${inline(l.body)}`;
  });
  return [`*${meeting.title || "Meeting notes"}*`, ...collapse(body)].join("\n").trim() + "\n";
}

/** Plain text (for email bodies): headings in their own lines, "- " bullets, no Markdown marks. */
export function plainText(meeting) {
  const strip = (s) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1$2");
  const body = walk(meeting.enhanced?.lines, (l, { depth }) => {
    if (l.kind === "blank") return "";
    if (l.kind === "heading") return `\n${strip(headingText(l.body)).toUpperCase()}`;
    return `${" ".repeat(Math.min(depth, 6))}${l.bullet ? "- " : ""}${strip(l.body)}`;
  });
  return collapse(body).join("\n").trim() + "\n";
}

const DECISION_HEADING = /\bdecisions?\b|\bdecided\b|\bagreed\b/i;
const OPEN_HEADING = /\bopen questions?\b|\bunresolved\b|\bstill open\b/i;
const NOTHING = /^nothing (noted|discussed|decided)\b/i;

/**
 * The short version people actually read: what was decided, who does what, what's still open.
 * Built from the enhanced notes' sections (no AI call). Lines starting "Decided:" count from any section.
 * Returns "" when the notes have none of these.
 */
export function shortText(meeting) {
  const strip = (s) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1$2").trim();
  const groups = { decided: [], todo: [], open: [] };
  let section = null;
  for (const l of meeting.enhanced?.lines || []) {
    if (l.kind === "heading") {
      const t = headingText(l.body);
      section = ACTION_HEADING.test(t) ? "todo" : DECISION_HEADING.test(t) ? "decided" : OPEN_HEADING.test(t) ? "open" : null;
      continue;
    }
    if (l.kind === "blank" || !l.body?.trim()) continue;
    const body = strip(l.body);
    if (NOTHING.test(body)) continue;
    const sub = (l.indent || "").length > 0;
    if (/^decided\b\s*:?\s*/i.test(body) && section !== "todo") { const d = body.replace(/^decided\b\s*:?\s*/i, ""); groups.decided.push(d.charAt(0).toUpperCase() + d.slice(1)); }
    else if (section) groups[section].push((sub ? "   " : "") + body);
  }
  const block = (title, items, mark) => items.length ? [title, ...[...new Set(items)].map((x) => x.startsWith("   ") ? `   – ${x.trim()}` : `${mark} ${x}`), ""] : [];
  const body = [...block("Decided", groups.decided, "•"), ...block("To do", groups.todo, "☐"), ...block("Still open", groups.open, "•")];
  if (!body.length) return "";
  return [`${meeting.title || "Meeting notes"} (short version)`, "", ...body].join("\n").trim() + "\n";
}

/** Collapse runs of blank lines. */
function collapse(lines) {
  const out = [];
  for (const l of lines) { if (l === "" && (out.length === 0 || out[out.length - 1] === "")) continue; out.push(l); }
  return out;
}

export const MAILTO_LIMIT = 1800;   // many mail apps truncate or refuse longer mailto: links

/**
 * A mailto: link with subject and body. Long notes are cut at a line break and end with a note to
 * paste the rest (the caller copies the full text to the clipboard). Returns { href, truncated, full }.
 */
export function mailtoLink(meeting, { to = "" } = {}) {
  const subject = `Notes: ${meeting.title || "our meeting"}`;
  const full = plainText(meeting);
  let body = full;
  let truncated = false;
  if (encodeURIComponent(body).length > MAILTO_LIMIT) {
    truncated = true;
    const tail = "\n[…the full notes are on your clipboard — paste them here]\n";
    let cut = body.length;
    while (cut > 0 && encodeURIComponent(body.slice(0, cut) + tail).length > MAILTO_LIMIT) cut = body.lastIndexOf("\n", cut - 1);
    body = body.slice(0, Math.max(cut, 0)) + tail;
  }
  return { href: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, truncated, full };
}
