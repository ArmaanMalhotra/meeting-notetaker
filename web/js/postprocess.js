// Deterministic post-processing of Enhance output: a port of prompt-lab/postprocess.py.
// It must agree with Python and Swift. web/tests checks it against the shared parity vectors.
//
// Why it exists: models are unreliable at tagging which lines are the user's own. So we decide that
// by word overlap, and guarantee that every line the user typed survives.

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

/** lines → {lines:[{kind,body,indent,bullet,citations,flags}], stats} */
export function reconcile(rawLines, userNotes, { haveCitations = true } = {}) {
  const users = userNoteLines(userNotes);
  const covered = users.map(() => false);
  const out = [];
  let retagToNoted = 0, retagToAi = 0;
  for (const nl of rawLines) {
    const ol = parseLine(nl);
    if (ol.kind === "heading") {
      // A heading the user typed ("## Pricing") that the notes kept as a section counts as preserved.
      users.forEach((u, i) => { if (!covered[i] && coverage(u, ol.body) >= OVERLAP_NOTED) covered[i] = true; });
    }
    if (ol.kind === "noted" || ol.kind === "ai" || ol.kind === "text") {
      let bestI = -1, best = 0;
      users.forEach((u, i) => { const c = coverage(u, ol.body); if (c > best) { best = c; bestI = i; } });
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
