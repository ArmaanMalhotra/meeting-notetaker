// Template auto-select: the same rules as prompt-lab/templates.py (auto_select) and
// NotepadCore Templates.swift (autoSelect). Shared cases: prompt-lab/tests/autoselect_vectors.json.
import { TEMPLATES } from "./data.js";

export const TRANSCRIPT_START_SECONDS = 180;
const wordChar = (c) => /[\p{L}\p{N}]/u.test(c);

/** Whole-word (or phrase) match allowing a plural "s": "lecture" matches "lectures", not "lectureship". */
export function hasHint(text, hint) {
  let start = text.indexOf(hint);
  while (start >= 0) {
    let end = start + hint.length;
    const beforeOk = start === 0 || !wordChar(text[start - 1]);
    if (end < text.length && text[end] === "s") end++;
    const afterOk = end >= text.length || !wordChar(text[end]);
    if (beforeOk && afterOk) return true;
    start = text.indexOf(hint, start + 1);
  }
  return false;
}

/**
 * Pick a template from the title and the first few minutes of transcript. Each matched hint scores its
 * word count ("user interview" beats "interview"); title matches count 3×; a score of 2+ is needed so one
 * stray word in the transcript doesn't switch it; ties go to the alphabetically first id.
 */
export function autoSelectTemplate(title, transcriptStart = "", templates = TEMPLATES) {
  const t = (title || "").toLowerCase(), x = (transcriptStart || "").toLowerCase();
  let best = "general", bestScore = 0;
  for (const tpl of [...templates].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (tpl.id === "general") continue;
    let score = 0;
    for (const raw of tpl.auto_select_hints || []) {
      const h = raw.toLowerCase();
      const w = h.split(/\s+/).filter(Boolean).length;
      if (hasHint(t, h)) score += 3 * w;
      if (hasHint(x, h)) score += w;
    }
    if (score > bestScore) { best = tpl.id; bestScore = score; }
  }
  return bestScore >= 2 ? best : "general";
}

/** Text of the first few minutes of a transcript (first 40 lines if there are no timestamps). */
export function transcriptStart(segments) {
  return segments.filter((s, i) => (s.start != null ? s.start < TRANSCRIPT_START_SECONDS : i < 40)).map((s) => s.text).join(" ");
}
