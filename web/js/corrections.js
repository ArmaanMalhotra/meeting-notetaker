// Spots facts that were changed later in the same meeting ("let me switch you to…", "actually, make that
// Thursday"), so notes and answers can lead with the current one and mark the old one as replaced.
// It needs a spoken sign of a change. Two different numbers alone are usually two different facts.
import { numberValues } from "./words.js";

const NUMBER_WORD = "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million)";
const digits = (t) => t.replace(/’/g, "'").replace(/(\d),(?=\d{3})/g, "$1").replace(new RegExp(`\\b(?:\\d+(?:\\.\\d+)? )?${NUMBER_WORD}(?:[ -]${NUMBER_WORD})*\\b`, "gi"), (m) => numberValues(m).join(" "));
const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec";
export const DRUG = /\b\p{L}+(?:cillin|mycin|oxacin|cycline|profen|statin|olol|pril|sartan|azole|triptyline|oxetine|azepam|formin|dipine|caine|sone|solone|tadine|rizine|parin|gliptin|floxin|setron|codone|morphone)\b/giu;

const KINDS = [
  ["dose", /\b(\d+(?:\.\d+)?)[ -]?(?:milligrams?|mgs?|ml|millilit\w+|micrograms?|mcg|puffs?|drops|tablets?|pills?|capsules?)\b/gi, (m) => m[1]],
  ["money", /\$ ?(\d+(?:\.\d+)?)(?: ?(k|thousand|million|grand)\b)?|\b(\d+(?:\.\d+)?)(?: ?(k|thousand|million|grand))? (?:dollars|bucks|pounds|euros)\b|\b(\d+(?:\.\d+)?) ?(k|grand)\b/gi, (m) => numberValues(m[0]).join(" ")],
  ["percent", /\b(\d+(?:\.\d+)?) ?(?:%|percent\b)/gi, (m) => m[1]],
  ["time", /\b(\d{1,2})(?:[: ](\d\d))? ?(?:[ap]\.?m\b\.?|o'clock)|\b(?:at|to|until|till|from) (\d{1,2})(?:[: ](\d\d))?(?! ?(?:percent|dollars|people|weeks?|days?|\d))(?=[\s,.?!]|$)|\b(noon|midnight)\b|\b(\d{1,2}):(\d\d)\b/gi, (m) => `${m[1] || m[3] || m[5] || m[6]}:${m[2] || m[4] || m[7] || "00"}`.toLowerCase()],
  ["date", new RegExp(`\\b(?:${MONTHS})\\.? (?:the )?(\\d{1,2})(?:st|nd|rd|th)?\\b|\\b(?:the )?(\\d{1,2})(?:st|nd|rd|th)\\b(?! (?:floor|time|grade|street|avenue|chapter|quarter|half|person|one))|\\b((?:mon|tues|wednes|thurs|fri|satur|sun)day)\\b(?!'s)`, "gi"), (m) => (m[1] || m[2] || m[3]).toLowerCase()],
  ["place", /\b(?:room|building|suite|gate|floor|hall|table) ([a-z]?\d+[a-z]?)\b/gi, (m) => m[1].toLowerCase()],
  ["drug", DRUG, (m) => m[0].toLowerCase()],
  ["rate", /\b(\d+(?:\.\d+)?) (?:an?|per|each|every) ([a-z]{3,})\b/gi, (m) => m[1], (m) => m[2].toLowerCase()],
  ["count", /\b(\d+(?:\.\d+)?) (?:(?:new|more|full|extra|of the|total) )?((?!percent|dollars|milligrams?|thousand|million|hundred|days? (?:one|two)|to |or |and |on |in |is |at |for |but |a )[a-z]{3,})\b/gi, (m) => m[1], (m) => m[2].toLowerCase().replace(/(?:es|s)$/, "")],
];

/** Dates, amounts, doses… in a sentence: {kind, value, at}. A number is only read as one kind. */
export function valuesIn(text) {
  const t = digits(text), taken = [], out = [];
  for (const [kind, re, value, noun] of KINDS) for (const m of t.matchAll(re)) {
    const a = m.index, b = a + m[0].length;
    if (taken.some(([x, y]) => a < y && b > x)) continue;
    taken.push([a, b]); out.push({ kind: noun ? `${kind}:${noun(m)}` : kind, value: value(m), at: a, end: b });
  }
  return Object.assign(out.sort((x, y) => x.at - y.at), { text: t });
}

// The value right after these is the old one: "not the 14th", "instead of 3", "from 500 to 750", "it was 40".
const OLD_BEFORE = /(?:\bnot(?: on| at| for)?|\binstead of|\brather than|\b(?:down|up|moved|changed|went|switch(?:ed|ing)?|goes) (?:\S+ ){0,2}from|\bused to be|\bwas|\bwere|\bhad said|\bi said|\boriginally|\bno longer|\bstop(?: taking)?|\bscrap|\bforget)(?: (?:on|at|for|the|my|our|your|just|only|about|like|going to be|supposed to be))*\s*$/i;
const CHANGE = /\b(?:actually|correction|scratch that|strike that|misspoke|i meant|my mistake|my bad|i was wrong|got that wrong|make (?:that|it)|instead|rather than|switch(?:ed|ing)?|chang(?:e|ed|ing) (?:it|that|the|to|your|my|our|from)|has changed|extended? (?:it )?(?:to|until|till)|brought forward|put back|made a mistake|got (?:it|that) wrong|no longer|not any ?more|(?:postpon|reschedul|delay)\w* (?:it|that|this|to|the|until)|moved?(?: (?:it|that|this|the|us))?(?: \S+){0,3} to|mov(?:e|ed|ing) (?:it|that|the)|push(?:ed|ing)? (?:it|that|the|to|back|out)|bump(?:ed|ing)?|revised?|updated? to|turns out|now it's|it's now|is now|are now|let's (?:do|say|go with|make)|(?:up|down) (?:from|to)|(?:increas|decreas|lower|rais|reduc|cut)(?:e|ed|ing)? (?:it|that|the|your|to)|wait,? (?:no|sorry)|no,? wait|sorry,? (?:it's|i|that's|not)|hold on|used to be|originally)\b/i;
const VAGUE = new Set("change switch instead actually correct meant make move push bump revise update turn extend start stop end time date day week month number people person percent dollar milligram twice once total new old plan today tomorrow".split(" "));

const subject = (u, words) => new Set(u.terms.filter((w) => !/\d/.test(w) && !VAGUE.has(w) && !words.has(w)));
const NUMBERISH = new Set(`${NUMBER_WORD.slice(3, -1).split("|").join(" ")} monday tuesday wednesday thursday friday saturday sunday ${MONTHS.replace("sept?", "sep sept").split("|").join(" ")} percent dollar milligram`.split(" "));

const OBJECT = /^(?:(?:oh|hmm|um|uh|sorry|but),? )*(?:no\b(?! (?:problem|worries))|wait\b|hang on|hold on|actually\b)|\b(?:can't (?:do|make)|won't work|doesn't work|clash\w*|not (?:the|that|on))\b/i;
/** Kinds of value both have, with nothing in common. */
const clashes = (a, b) => [...new Set(a.map((v) => v.kind))].filter((kind) => b.some((f) => f.kind === kind) && !a.some((v) => v.kind === kind && b.some((f) => f.kind === kind && f.value === v.value))).length;
const DOSING = /\b(?:prescrib\w*|start(?:ing)? (?:you )?(?:on|with)?|put you on|take|taking|give you|you're on)\b/i;

/** Map from the position of a sentence that no longer holds to the sentence that replaced it. */
export function findCorrections({ units, df = new Map() }) {
  const replaced = new Map(), read = units.map((u) => valuesIn(u.raw));
  const telling = (w) => (df.get(w) || 1) <= Math.max(5, units.length * 0.08);      // "meeting" ties nothing together, "deposit" does
  /** Mark a sentence as replaced, and the ones around it that gave the same old value. */
  const retire = (k, u) => {
    replaced.set(k, u);
    for (const b of units) if (!b.q && b.n < u.n && !replaced.has(b.n) && Math.abs(b.i - units[k].i) <= 3 && b.i !== u.i && read[b.n].some((v) => read[k].some((o) => o.kind === v.kind && o.value === v.value)) && clashes(read[b.n], read[u.n])) replaced.set(b.n, u);
  };
  units.forEach((u, n) => {
    if (u.q) return;
    // "Scratch that." / "Let's do Thursday.": the sign and the new value can sit in neighbouring sentences.
    const near = [units[n - 1], units[n - 2]].filter((x) => x && x.i === u.i && x.raw.length < 60);
    const cued = CHANGE.test(u.raw) || near.some((x) => CHANGE.test(x.raw) && !read[x.n].length);
    const text = read[n].text;
    const old = read[n].filter((v) => OLD_BEFORE.test(text.slice(0, v.at))), fresh = read[n].filter((v) => !old.includes(v));
    // "Tuesday the 18th." "Hang on, the choir's in on Tuesdays." "Right, Monday the 17th.": the objection is the sign.
    if (fresh.length && !cued && !old.length && subject(u, NUMBERISH).size === 0) {
      for (let k = n - 1; k >= 0 && u.i - units[k].i <= 6; k--) {
        if (units[k].q || replaced.has(k) || !clashes(read[k], fresh)) continue;
        if (units.slice(k + 1, n).some((x) => x.i !== units[k].i && OBJECT.test(x.raw))) { retire(k, u); break; }
      }
      return;
    }
    if (!fresh.length || !(cued || old.length) || /\b(?:also|another|separate(?:ly)?)\b/i.test(u.raw)) return;

    // A new medicine replaces the one named in the same breath, or else the last one prescribed.
    if (cued && fresh.some((v) => v.kind === "drug") && /\b(?:switch|instead|change|stop|rather)/i.test(u.raw)) {
      const now = fresh.filter((v) => v.kind === "drug").map((v) => v.value);
      const named = units.slice(Math.max(0, n - 4), n + 1).filter((x) => x.i === u.i).flatMap((x) => read[x.n]).filter((v) => v.kind === "drug" && !now.includes(v.value)).map((v) => v.value);
      const before = units.slice(0, n).filter((b) => !b.q && b.i !== u.i && read[b.n].some((v) => v.kind === "drug" && !now.includes(v.value)) && (DOSING.test(b.raw) || read[b.n].some((v) => v.kind === "dose")));
      const hit = before.filter((b) => read[b.n].some((v) => named.includes(v.value)));
      for (const b of hit.length ? hit : before.slice(-1)) replaced.set(b.n, u);
      return;
    }

    const mine = subject(u, NUMBERISH), loose = !mine.size || /^(?:it|it's|that's|they're|that)\b/i.test(u.text) || /\b(?:postpon|reschedul|mov|push|mak|chang|bump|delay)\w* (?:it|that|this|them)\b/i.test(u.raw) || (mine.size <= 2 && /\b(?:postpone|reschedule|move|push|bump) the \S+ to\b/i.test(u.raw));
    // "The deadline, hang on." "It says the 22nd.": what "it" is was said a breath earlier.
    if (loose) for (const x of units.slice(Math.max(0, n - 4), n)) if (x.i === u.i) for (const w of subject(x, NUMBERISH)) mine.add(w);
    let nearest = null, tied = false;
    for (let k = n - 1; k >= 0 && n - k <= 120; k--) {
      const b = units[k];
      if (b.q || replaced.has(k)) continue;
      const theirs = subject(b, NUMBERISH), tie = [...mine].filter((w) => theirs.has(w) && telling(w)).length;
      const named = read[k].some((v) => old.some((o) => o.kind === v.kind && o.value === v.value));
      const said = read[k].filter((v) => !OLD_BEFORE.test(read[k].text.slice(0, v.at)));
      const clash = clashes(said, fresh);
      if (named ? n - k <= 6 || tie : clash && cued && tie) { replaced.set(k, u); tied = true; }
      else if (clash && cued && loose && u.i - b.i <= 6 && (!nearest || clash > nearest.clash)) nearest = { k, clash };
    }
    // "Let's do 8:30": nothing says what it's about, so it can only be about what was said a moment ago.
    if (!tied && nearest) retire(nearest.k, u);
  });
  // A fact changed twice points at the last version.
  for (const k of replaced.keys()) { let v = replaced.get(k); while (replaced.has(v.n)) v = replaced.get(v.n); replaced.set(k, v); }
  return replaced;
}
