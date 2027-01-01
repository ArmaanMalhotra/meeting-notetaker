// Finds facts that changed during a meeting when people said so casually ("the hall people rang, so it's the library
// now"), which the rules in corrections.js mostly miss. An optional language model on this device suggests what
// changed, in the form "what: from X to Y". A suggestion counts only if the rules find X in one line of the
// transcript and Y in a later one (every number has to be there), X isn't said again afterwards as if it still held, and the
// model then says yes, clearly, to two questions about those lines. So it can miss things, but what it marks was said.
import { numberValues } from "./words.js";

const UNITS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(" ");
const ORDINAL = new Map(UNITS.map((w, i) => [w, i + 1]));
const NUMBERISH = /^(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half)$/;
const LITTLE = new Set("a an the of to in on at for from by with and or is was are be it its that this they we i you he she his her their our my me us not no so just as then will would can could do does did have has had been one place time date day amount number person people".split(" "));

/** The numbers in some text, however they're written: "the twenty first", "21st", "twenty one". */
function numbersIn(text) {
  const t = text.toLowerCase().replace(/(\d),(?=\d{3})/g, "$1").replace(/(\d+)(?:st|nd|rd|th)\b/g, "$1").replace(/(\d+):00\b/g, "$1")
    .replace(/\b(twenty|thirty)[- ](first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/g, (m, tens, unit) => String((tens === "twenty" ? 20 : 30) + ORDINAL.get(unit)))
    .replace(/\b[a-z]+\b/g, (w) => ORDINAL.get(w) ?? w);
  return new Set(numberValues(t).map(String));
}
const wordsIn = (text) => new Set(text.toLowerCase().replace(/[^\p{L}' ]/gu, " ").split(/\s+/).map((w) => w.replace(/'s$|'/g, "")).filter((w) => w.length > 1 && !LITTLE.has(w) && !NUMBERISH.test(w) && !ORDINAL.has(w)));

/** How well a line backs a phrase: 0 when a number is missing or less than half of its words are there. */
export function backing(phrase, line) {
  const want = numbersIn(phrase), have = numbersIn(line);
  for (const n of want) if (!have.has(n)) return 0;
  const words = [...wordsIn(phrase)], said = [...wordsIn(line)];
  if (!want.size && !words.length) return 0;
  const share = words.length ? words.filter((w) => said.some((s) => s === w || (w.length > 4 && s.slice(0, 5) === w.slice(0, 5)))).length / words.length : 0;
  return want.size ? 1 + share / 2 : share >= 0.5 ? share : 0;
}

// ---------- what the model is asked ----------

const SYSTEM = "You read meeting transcripts and find facts that changed during the meeting: something was settled earlier and then replaced by something different later.";
const ask = (kind) => `\n\nWhich ${kind} was settled early on and then replaced later? Answer with "what: from old to new", in the speakers' words.`;
const SHOWN = {
  place: ["Ana: The workshop is on the fourth, in room two.\nBen: I'll bring the twelve kits.\nAna: Hm, the hall people just rang. We've been put in the library.\nBen: Fine by me.", "the place of the workshop: from room two to the library"],
  person: ["Kit: Priya's doing the slides and I'll do the demo.\nRoz: I'll book the train, the ten fifteen.\nKit: Priya's off next week, isn't she?\nRoz: Oh yeah. Give them here, I'll do them.", "the person doing the slides: from Priya to Roz"],
  day: ["Lee: Viewing's Tuesday at four then.\nMo: Lovely. Rent is nine hundred?\nLee: It is. Oh, hang on, Tuesday I'm in court. Thursday's free.\nMo: Thursday, fine.", "the day of the viewing: from Tuesday to Thursday"],
  amount: ["Sam: Put me down for forty chairs.\nJo: And two tables. Is lunch included?\nSam: It is. Actually the Hendersons dropped out, so thirty five will do.\nJo: Done.", "the number of chairs: from forty to thirty five"],
};
const KINDS = [["thing", "place", "person", "day"], ["day, date or time", "place", "person", "day"], ["number, amount, price or dose", "person", "place", "amount"], ["person, place or choice", "day", "place", "person"]];
const suggestion = (kind, shown, text) => [{ role: "system", content: SYSTEM }, ...shown.flatMap((k) => [{ role: "user", content: SHOWN[k][0] + ask(kind) }, { role: "assistant", content: SHOWN[k][1] }]), { role: "user", content: text + ask(kind) }];
const checks = (a, b, x) => [
  `${a.around}\n...\n${b.around}\n\nAt first it was said: "${a.text}" Then later: "${b.text}"\nDid the later statement change the earlier plan? Answer Yes or No.`,
  `${a.around}\n...\n${b.around}\n\nIs this a correct summary of the conversation above: "${x.what} changed from ${x.from} to ${x.to}"? Answer Yes or No.`,
].map((content) => [{ role: "user", content }]);

/** How clearly the model has to say yes, over both questions. Set on development meetings (docs/ON_DEVICE.md). */
export const CLEAR = 5;
const WINDOW = 60, STEP = 40, EARLIER = 10;

/** Stretches of a long meeting, each with the few earlier lines that talk about the same things. */
export function stretches(segments) {
  if (segments.length <= WINDOW) return [segments.map((_, i) => i)];
  const words = segments.map((s) => wordsIn(s.text || "")), count = new Map(), out = [];
  for (const w of words) for (const x of w) count.set(x, (count.get(x) || 0) + 1);
  for (let at = 0; ; at += STEP) {
    const end = Math.min(segments.length, at + WINDOW), here = Array.from({ length: end - at }, (_, k) => at + k), about = new Set(here.flatMap((i) => [...words[i]]));
    const before = Array.from({ length: at }, (_, i) => ({ i, s: [...words[i]].filter((w) => about.has(w)).reduce((n, w) => n + 1 / count.get(w), 0) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, EARLIER).map((x) => x.i).sort((a, b) => a - b);
    out.push([...before, ...here]);
    if (end === segments.length) return out;
  }
}

/**
 * What changed in a conversation: [{old, now, what, from, to, sure}], `old` and `now` being positions in `segments`.
 * model.write(messages, max) gives text; model.yes(messages) gives how much likelier "Yes" is than "No" (log odds).
 */
export async function findChanges(segments, model, { onProgress, signal } = {}) {
  const lines = segments.map((s) => `${s.speaker ? `${s.speaker}: ` : ""}${s.text}`), found = new Map(), parts = stretches(segments);
  for (let p = 0; p < parts.length; p++) for (let k = 0; k < KINDS.length; k++) {
    signal?.throwIfAborted();
    onProgress?.((p + k / KINDS.length) / parts.length);
    const here = parts[p], [kind, ...shown] = KINDS[k];
    const said = (await model.write(suggestion(kind, shown, here.map((i) => lines[i]).join("\n")), 50)).match(/^(.*?):? from (.+?) to (.+?)[.]?$/m);
    if (!said) continue;
    const x = { what: said[1], from: said[2], to: said[3] }, pairs = [];
    const olds = here.map((i) => [i, backing(x.from, segments[i].text)]).filter((v) => v[1]), news = here.map((i) => [i, backing(x.to, lines[i])]).filter((v) => v[1]);
    for (const [a, s] of olds) for (const [b, t] of news) if (b > a && (!backing(x.from, segments[b].text) || /\b(?:not|no|don't|isn't|instead|was)\b/i.test(segments[b].text))) pairs.push({ a, b, s: s + t });
    // "Forty milligrams." "Forty. Is that the same box?": point at where it was said first, not at the echo.
    for (const pair of pairs) pair.a = olds.find(([i, v]) => i < pair.a && pair.a - i <= 3 && v >= 1 && !/\?\s*$/.test(segments[i].text))?.[0] ?? pair.a;
    pairs.sort((u, v) => v.s - u.s || u.a - v.a || u.b - v.b);
    for (const { a, b } of pairs.slice(0, 5)) {
      const key = `${a}>${b}`;
      if (found.has(key)) continue;
      // Said again later as if it still holds: then these are two different facts.
      if (segments.slice(b + 3).some((s) => backing(x.from, s.text) >= 1)) { found.set(key, null); continue; }
      const near = (i) => ({ text: segments[i].text, around: lines.slice(Math.max(0, i - 2), i + 3).join("\n") });
      let sure = 0;
      for (const c of checks(near(a), near(b), x)) sure += await model.yes(c);
      found.set(key, { old: a, now: b, ...x, sure });
    }
  }
  onProgress?.(1);
  const out = [];
  for (const c of [...found.values()].filter((v) => v && v.sure >= CLEAR).sort((a, b) => b.sure - a.sure)) if (!out.some((o) => o.old === c.old || o.now === c.now || o.now === c.old || o.old === c.now)) out.push(c);
  return out.sort((a, b) => a.old - b.old);
}
