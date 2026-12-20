// "Words to get right": names, product names and jargon the user lists once in Settings.
// They go to the transcription service as hints (Deepgram keyterms / an OpenAI prompt) and to the AI as
// correct spellings. Browser speech recognition has no reliable way to take hints, so it gets none.

export const MAX_TERMS = 50;
const MAX_TERM_LENGTH = 40;
const MAX_PROMPT_CHARS = 600;     // OpenAI's prompt is short (whisper-1 reads ~224 tokens)

/** "Priya, Kubernetes\nOKRs, priya" → ["Priya", "Kubernetes", "OKRs"] (trimmed, de-duplicated, capped). */
export function parseVocab(text) {
  const seen = new Set(), out = [];
  for (const raw of String(text || "").split(/[,;\n]/)) {
    const t = raw.trim().replace(/\s+/g, " ").slice(0, MAX_TERM_LENGTH);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase()); out.push(t);
    if (out.length >= MAX_TERMS) break;
  }
  return out;
}

/**
 * Deepgram Nova-3 "keyterm prompting" as extra query parameters ("&keyterm=Priya&keyterm=OKRs").
 * Only sent for English, where Deepgram documents support for it, so other languages never risk an error.
 */
export function deepgramKeyterms(terms, lang) {
  if (!terms?.length || !/^en\b/i.test(lang || "")) return "";
  return terms.map((t) => `&keyterm=${encodeURIComponent(t)}`).join("");
}

/** A short prompt for OpenAI transcription that nudges spellings ("Names and terms: Priya, OKRs."). */
export function transcriptionPrompt(terms) {
  if (!terms?.length) return "";
  let s = "Names and terms: ";
  for (const [i, t] of terms.entries()) {
    const next = (i ? ", " : "") + t;
    if (s.length + next.length + 1 > MAX_PROMPT_CHARS) break;
    s += next;
  }
  return s + ".";
}
