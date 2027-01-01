// Turns a spoken sentence into a short note: drops the talking-out-loud, puts numbers in figures, and says who
// ("I lean 6.99" → "Priya leans 6.99"). It may change how something is said and never what: every rewrite is
// checked, and if a number, a name, a "not" or a "maybe" would go missing, a plainer version is used instead.
import { isContent, isFiller, isVerb, numberValues, rawWords, stem } from "./words.js";

const NUMBER = "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million)";
const DIGIT = "(?:zero|one|two|three|four|five|six|seven|eight|nine)";
const ORDINAL = "(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)";
const RUN = new RegExp(`\\b(?:a (?=hundred|thousand|million))?${NUMBER}(?:(?:[ -]| and (?=${NUMBER}\\b))${NUMBER})*(?: point(?: ${DIGIT})+)?\\b(?!-| ${ORDINAL}\\b)`, "gi");
const MEASURED = /^ ?(?:percent|per cent|%|milligrams?|mg|dollars|pounds|euros|thousand|million|a\.?m\b|p\.?m\b)/i;
/** "seven thousand six hundred" → "7,600". Small numbers stay words unless they're measuring something. */
export function figures(text) {
  const big = numberValues(text).some((v) => v >= 1000);
  return text.replace(RUN, (m, at) => {
    const v = numberValues(m);
    // "fifteen thousand, not ten": "15,000, not 10" would look like ten. Said as a word, it still means what they meant.
    if (big && v[0] < 1000 && !MEASURED.test(text.slice(at + m.length))) return m;
    if (v.length !== 1 || (v[0] < 10 && Number.isInteger(v[0]) && !MEASURED.test(text.slice(at + m.length)))) return m;
    return v[0] >= 1e6 && v[0] % 1e5 === 0 ? `${v[0] / 1e6} million` : v[0].toLocaleString("en-US");
  })
    .replace(/\b(\d[\d,.]*) (?:percent|per cent)\b/gi, "$1%")
    .replace(/\b(\d[\d,.]*) milligrams?\b/gi, "$1 mg")
    .replace(/\b(\d{1,3}) to (\d{1,3}),000 dollars\b/gi, "$$$1 to $2 thousand")
    .replace(/\b(\d[\d,.]*) to (\d[\d,.]*) (thousand|million|billion) dollars\b/gi, "$$$1 to $2 $3")
    .replace(/\b(\d[\d,.]*) to (\d[\d,.]*) dollars\b/gi, "$$$1 to $$$2")
    .replace(/\b(\d[\d,.]*) (thousand|million|billion) dollars\b/gi, "$$$1 $2")
    .replace(/\b(\d[\d,.]*) dollars\b/gi, "$$$1");
}

const ASIDE = /,? (?:what was it|what is it|what's the word|how do you say|you know|i mean|sort of|kind of|like|um+|uh+|hang on|right|let me see|let's see)(?=,)/gi;
const TAIL = /, (?:right|okay|ok|you know|and stuff|if that makes sense|so|anyway|by the way|actually|honestly|to be honest|sorry)[.?!]*$/i;
const KEEP_TWICE = /^(?:that|had|very|really|no|so|bye|\d+)$/i;
/** Take out stumbles, "the, the" and "we we've", and asides like ", what was it,". */
export function unstumble(text) {
  let s = text.replace(ASIDE, "");
  for (let i = 0; i < 3; i++) s = s.replace(/\b([\p{L}']+)(?:,|\.\.\.|…)? \1\b(?!')/giu, (m, w) => (KEEP_TWICE.test(w) ? m : w)).replace(TAIL, "");
  return s.replace(/\s+([,.?!])/g, "$1").replace(/,{2,}/g, ",").trim();
}

// ---------- "I" → the person ----------

const PAST = new Set("was had did went got said told sent bought asked made took came saw knew thought found gave left met ran read put set let cut hit felt heard kept held paid spent wrote spoke began brought built chose drove ate forgot lost could can will would should might must may".split(" "));
const ODD = { have: "has", do: "does", go: "goes", "don't": "doesn't", "haven't": "hasn't" };
/** "lean" → "leans"; past tense and helper verbs stay. */
function withS(v) {
  const w = v.toLowerCase();
  if (ODD[w]) return ODD[w];
  if (PAST.has(w) || /(?:ed|n't)$/.test(w) && w !== "need") return v;
  if (/(?:s|sh|ch|x|z)$/.test(w)) return `${v}es`;
  return /[^aeiou]y$/.test(w) ? `${v.slice(0, -1)}ies` : `${v}s`;
}
const START = [
  [/^I(?:'m| am) (?:going to|gonna) (?=\w)/i, "is going to "], [/^I(?:'m| am)\b/i, "is"], [/^I'll\b/i, "will"], [/^I've got to\b/i, "has to"], [/^I've\b/i, "has"],
  [/^I'd (?=(?:really |also |rather )*(?:like|love|prefer|want|say|need|be|try|go|do|push|suggest|keep|rather)\b)/i, "would "],
];
const LATER = [[/\bI'm\b/g, "they're"], [/\bI am\b/g, "they are"], [/\bI was\b/g, "they were"], [/\bI'll\b/g, "they'll"], [/\bI've\b/g, "they've"], [/\bI'd\b/g, "they'd"], [/\bI\b/g, "they"], [/\bmyself\b/gi, "themselves"], [/\bmy\b/gi, "their"], [/\bmine\b/gi, "theirs"], [/\bme\b/g, "them"]];
/** The rest of a sentence once its speaker has been named: "as soon as I hear" → "as soon as they hear". */
export const later = (s) => LATER.reduce((t, [re, to]) => t.replace(re, to), s);
// Turning these around would come out wrong: someone quoted, "Sam and I", "let me know", "am I".
const TANGLED = /["“]|\b(?:he|she|they) (?:said|says|told|asked)\b|(?<!,) and I\b|\blet me\b|\b(?:am|was|do|did|have) I\b/i;
/** "I lean 6.99 but I want the survey" + Priya → "Priya leans 6.99 but they want the survey". Null when it can't be done cleanly. */
export function inThirdPerson(text, who) {
  if (TANGLED.test(text)) return null;
  // "It's not settled, so I'll know by the 31st": name them where they first turn up.
  const at = text.search(/(?<= )I(?=\b)/);
  if (at > 0 && /(?:[,;:]|\b(?:so|but|because|if|that|when|what|where|than|until|till|as|think|once|before|after)) $/i.test(text.slice(0, at)) && !/^(?:I|my)\b/i.test(text)) { const tail = /\b(?:my|me|mine|myself)\b/i.test(text.slice(0, at)) ? null : inThirdPerson(text.slice(at), who); return tail && text.slice(0, at) + tail; }
  if (/^my /i.test(text)) return `${who}'s ${later(text.slice(3))}`;
  for (const [re, to] of START) if (re.test(text)) return `${who} ${later(text.replace(re, to))}`;
  const m = text.match(/^I ((?:also |just |still |really |already |only |never |usually |always |probably |definitely |actually )*)([\p{L}']+)/iu);
  if (!m || /^(?:mean|guess)$/i.test(m[2])) return null;
  const verb = withS(m[2]), rest = text.slice(m[0].length);
  // "I open up and check the till": the second verb would need changing too.
  if (verb !== m[2] && !/^(?:doesn't|has)$/.test(verb) && [...rest.matchAll(/\b(?:and|or|then) (\p{L}+)/giu)].some((x) => isVerb(stem(x[1].toLowerCase())))) return null;
  return `${who} ${m[1]}${verb}${later(rest)}`;
}

// ---------- the shape of the sentence ----------

const NO_TOPIC = /^(?:example|instance|now|sure|once|me|us|you|that|this|it|real|good|fun|free|top|time|average|holiday|sick|call|purpose|track|board|hold|\p{L}+day|the other|one|and|but|so|what|how|when|where|who|why|which|most|many|some|all|any|every|anyone|everyone|people|reference|context|starters|certain|both|(?:second|minute|hour|day|week|month|year|age)s?)\b|\b(?:and|or|is|are|ago|we|i|you)\b/iu;
/** "On price, we're paying $18 a seat" → "Price: we're paying $18 a seat". A name stays put: "Sam: …" would read as Sam talking. */
const leadTopic = (s) => s.replace(/^(?:on|for|about|as for|regarding|speaking of) (?:the |our |a |an )?(\p{L}[\p{L} -]{2,26}), (?=(?:we|i|it|you|they|there|he|she|the|that|this)\b)/iu, (m, x) => (NO_TOPIC.test(x) || /^\p{Lu}\p{Ll}/u.test(x) ? m : `${x[0].toUpperCase()}${x.slice(1)}: `));
const PLAIN = [
  [/^let me switch (?:you|him|her|them) (?:over )?to\b/i, "Switch to"], [/^(?:let's go|we(?:'re| are) going|we'll go) with\b/i, "Going with"], [/^let's (?:say|do|make it) (?=(?:the )?\d|\p{L}+day\b)/iu, ""],
  [/^it (?:turns|turned) out(?: that)?,? /i, ""], [/^(?:just )?so (?:you|we) know,? /i, ""], [/^(?:i )?(?:just )?wanted to (?:say|mention)(?: that)? /i, ""],
];

const HEDGES = /\b(?:maybe|might|probably|possibly|perhaps|guess|think|roughly|about(?= \$?\d)|around|almost|basically|nearly|depends|if|unless|until|could|should|must|cannot|never|no|not|none|nobody|nothing|\p{L}+n't)\b/giu;
const same = (a, b) => { const x = [...a].sort(), y = [...b].sort(); return x.length === y.length && x.every((v, i) => v === y[i]); };
const FREE = new Set("switch go let turn mention actually honest".split(" ").map(stem));
const UNITS = /^(?:percent|dollar|milligram|mg|cent)$/;
/** Nothing that matters may be lost or added: numbers, names, negations, hedges and every other word that carries meaning. */
export function keepsMeaning(before, after0, who = "") {
  const after = who ? after0.replace(who, "") : after0;
  if (!same(new Set(numberValues(before)), new Set(numberValues(after)))) return false;
  const hedges = (t) => (figures(t).toLowerCase().replace(/\bthinks\b/g, "think").match(HEDGES) || []).map((w) => (/n't$|^cannot$/.test(w) ? "not" : w));
  if (!same(new Set(hedges(before)), new Set(hedges(after))) || hedges(before).filter((w) => w === "not").length !== hedges(after).filter((w) => w === "not").length) return false;
  const words = (t) => new Set(rawWords(figures(t)).filter((w) => isContent(w) && !isFiller(w) && !/\d/.test(w)).map(stem));
  const a = words(before), b = words(after);
  for (const w of b) if (!a.has(w) && !FREE.has(w) && !UNITS.test(w)) return false;
  for (const w of a) if (!b.has(w) && !FREE.has(w) && !UNITS.test(w)) return false;
  return (before.match(/(?<=[\p{L},] )\p{Lu}\p{L}+/gu) || []).every((n) => after.includes(n));
}

/** A tidied sentence (see tidy) as a note. `who` said it, or null when nobody knows. `named` says whether the note names them. */
export function asNote(tidied, who = null) {
  const plain = figures(unstumble(tidied));
  let s = leadTopic(plain);
  for (const [re, to] of PLAIN) s = s.replace(re, to);
  s = s.trim();
  const at = /^[\p{L} -]{3,28}: /u.test(s) ? s.indexOf(": ") + 2 : 0;
  const third = who ? inThirdPerson(s.slice(at), who) : null;
  for (const [text, named] of [[third && s.slice(0, at) + third, true], [s, false], [plain, false]]) if (text && keepsMeaning(tidied, text, named ? who : "")) return { text, named };
  return { text: tidied, named: false };
}
