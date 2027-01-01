// Spots facts that were changed later in the same meeting ("let me switch you to…", "actually, make that
// Thursday"), so notes and answers can lead with the current one and mark the old one as replaced.
// It needs a spoken sign of a change. Two different numbers alone are usually two different facts.
import { numberValues } from "./words.js";

const NUMBER_WORD = "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million)";
const ORDINALS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(" ");
const ORDINAL_RE = new RegExp(`\\b(the |(?:jan|febr)uary |march |april |may |june |july |august |(?:septem|octo|novem|decem)ber )(?:(twenty|thirty)[- ])?(${ORDINALS.join("|")}|thirtieth)\\b(?! (?:floor|time|thing|one|two|step|half|quarter|grade|person|option|item|question|point|draft|version|round|week|day|month|year))`, "gi");
/** "May ninth" → "May 9th", "the twenty-fourth" → "the 24th". "The second thing" stays. */
const dates = (t) => t.replace(ORDINAL_RE, (m, lead, tens, unit) => (!tens && /^the /i.test(lead) && /^(?:first|second|third)$/i.test(unit) && !/ of (?:the month|[A-Z])/.test(t.slice(t.indexOf(m) + m.length, t.indexOf(m) + m.length + 12)) ? m : `${lead}${(tens ? (/^tw/i.test(tens) ? 20 : 30) : 0) + (/^thirtieth$/i.test(unit) ? 30 : ORDINALS.indexOf(unit.toLowerCase()) + 1)}th`));
const HOUR = "(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|1[0-2]|[1-9])";
const CLOCK = new RegExp(`\\b(?:(half)(?: past)?|(quarter|five|ten|twenty(?:[- ]five)?)(?: minutes)? (past|to)) ${HOUR}\\b(?! (?:an?|of|dozen|hours?|days?|weeks?|minutes?)\\b)`, "gi");
const MINS = { quarter: 15, five: 5, ten: 10, twenty: 20 };
/** "half two" → "2:30", "ten past four" → "4:10", "once a day" → "1 times a day". */
const spoken = (t) => t.replace(CLOCK, (m, half, mins, way, hour) => { const h = numberValues(hour)[0], n = half ? 30 : /five/i.test(mins) && mins.length > 5 ? 25 : MINS[mins.toLowerCase()]; return /to/i.test(way || "") ? `${h === 1 ? 12 : h - 1}:${60 - n}` : `${h}:${String(n).padStart(2, "0")}`; })
  .replace(new RegExp(`\\b${HOUR} o'?clock\\b`, "gi"), (m, hour) => `${numberValues(hour)[0]}:00`)
  .replace(/\b(once|twice) (?=a day|daily|a week|a month)/gi, (m, w) => `${/once/i.test(w) ? 1 : 2} times `);
const digits = (t) => dates(spoken(t.replace(/’/g, "'"))).replace(/(\d),(?=\d{3})/g, "$1").replace(new RegExp(`\\b(?:\\d+(?:\\.\\d+)? )?${NUMBER_WORD}(?:[ -]${NUMBER_WORD})*(?: point(?: ${NUMBER_WORD})+)?(?: and a half)?\\b`, "gi"), (m) => numberValues(m).join(" "));
const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec";
export const DRUG = /\b\p{L}+(?:cillin|mycin|oxacin|cycline|profen|statin|olol|pril|sartan|azole|triptyline|oxetine|azepam|formin|dipine|caine|sone|solone|tadine|rizine|parin|gliptin|floxin|setron|codone|morphone)\b/giu;

const KINDS = [
  ["dose", /\b(\d+(?:\.\d+)?)[ -]?(?:milligrams?|mgs?|ml|millilit\w+|micrograms?|mcg|puffs?|drops|tablets?|pills?|capsules?)\b/gi, (m) => m[1]],
  ["money", /[$£€] ?(\d+(?:\.\d+)?)(?: ?(k|thousand|million|grand)\b)?|\b(\d+(?:\.\d+)?)(?: ?(k|thousand|million|grand))? (?:dollars|bucks|pounds|euros)\b|\b(\d+(?:\.\d+)?) ?(k|grand)\b/gi, (m) => numberValues(m[0]).join(" ")],
  ["percent", /\b(\d+(?:\.\d+)?) ?(?:%|percent\b)/gi, (m) => m[1]],
  ["time", /\b(\d{1,2})(?:[: ](\d\d))? ?(?:[ap]\.?m\b\.?|o'clock)|\b(?:at|to|until|till|from) (\d{1,2})(?:[: ](\d\d))?(?! ?(?:percent|dollars|people|weeks?|days?|\d))(?=[\s,.?!]|$)|\b(noon|midnight)\b|\b(\d{1,2}):(\d\d)\b/gi, (m) => `${m[1] || m[3] || m[5] || m[6]}:${m[2] || m[4] || m[7] || "00"}`.toLowerCase()],
  ["date", new RegExp(`\\b(?:${MONTHS})\\.? (?:the )?(\\d{1,2})(?:st|nd|rd|th)?\\b|\\b(?:the )?(\\d{1,2})(?:st|nd|rd|th)\\b(?! (?:floor|time|grade|street|avenue|chapter|quarter|half|person|one))|\\b((?:mon|tues|wednes|thurs|fri|satur|sun)day)\\b(?!')`, "gi"), (m) => (m[1] || m[2] || m[3]).toLowerCase()],
  ["weekly", /\b((?:mon|tues|wednes|thurs|fri|satur|sun)day)s\b/gi, (m) => m[1].toLowerCase()],
  ["place", /\b(?:room|building|suite|gate|floor|hall|table) ([a-z]?\d+[a-z]?)\b/gi, (m) => m[1].toLowerCase()],
  ["drug", DRUG, (m) => m[0].toLowerCase()],
  ["times", /\b(\d+) times (?:a |per |each )?(?:day|daily|week|month)\b/gi, (m) => m[1]],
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
// …and so is one right before these: "Wednesday, make that Friday".
const OLD_AFTER = /^[\s,.…-]*(?:(?:no|actually|sorry|wait|or),? )*(?:make (?:that|it)|scratch that|let's (?:do|say|make it)|i mean(?:t)?)\b/i;
const CHANGE = /\b(?:actually|correction|scratch that|strike that|misspoke|i meant|my mistake|my bad|i was wrong|got that wrong|scratch (?:what|all)|ignore what|stick with|swap(?:ped|ping)?|forget (?:what|that|the)|take (?:it|that) back|let's call it|make (?:that|it)|instead|switch(?:ed|ing)?|chang(?:e|ed|ing) (?:it|that|the|to|your|my|our|from)|has changed|extended? (?:it )?(?:to|until|till)|brought forward|put back|made a mistake|got (?:it|that) wrong|no longer|not any ?more|(?:postpon|reschedul|delay)\w* (?:it|that|this|to|the|until)|moved?(?: (?:it|that|this|the|us))?(?: \S+){0,3} to|mov(?:e|ed|ing) (?:it|that|the)|push(?:ed|ing)? (?:it|that|the|to|back|out)|bump(?:ed|ing)?|revised?|updated? to|turns out|(?<!so )now it's|it's now|is now|are now|let's (?:do|say|go with|make)|(?:up|down) (?:from|to)|(?:increas|decreas|lower|rais|reduc|cut)(?:e|ed|ing)? (?:it|that|the|your|to)|wait,? (?:no|sorry)|no,? wait|sorry,? (?:it's|i|that's|not)|hold on|used to be|originally|the old (?:one|stuff|number|date|time|price|dose))\b|\bnow[.!]*$/i;
const VAGUE = new Set("change switch instead actually correct meant make move push bump revise update turn extend start stop end time date day week month number people person percent dollar milligram twice once total new old plan today tomorrow".split(" "));

const subject = (u, words) => new Set(u.terms.filter((w) => !/\d/.test(w) && !VAGUE.has(w) && !words.has(w)));
const NUMBERISH = new Set(`${NUMBER_WORD.slice(3, -1).split("|").join(" ")} monday tuesday wednesday thursday friday saturday sunday ${MONTHS.replace("sept?", "sep sept").split("|").join(" ")} percent dollar milligram half quarter o'clock thirtieth ${ORDINALS.join(" ")}`.split(" "));

const OBJECT = /^(?:(?:oh|hmm|um|uh|sorry|but),? )*(?:no\b(?! (?:problem|worries))|wait\b|hang on|hold on|actually\b)|\b(?:can't (?:do|make)|won't work|doesn't work|clash\w*|not (?:the|that|on))\b/i;
/** Kinds of value both have, with nothing in common. */
const clashes = (a, b) => [...new Set(a.map((v) => v.kind))].filter((kind) => b.some((f) => f.kind === kind) && !a.some((v) => v.kind === kind && b.some((f) => f.kind === kind && f.value === v.value))).length;
// "Let's bring that down to one and a half": what "that" is can only be the last amount mentioned.
const STEP = /\b(?:(?:go|going) (?:a bit |a little |even |down |up )?(?:lower|higher|down to|up to)|(?:bring|drop|cut|turn|lower|raise|knock|increase|reduce|halve|double) (?:that|it|this|them|those|the dose)(?: \S+)? ?(?:down|up|to|back)?)\b/i;
const AMOUNT = /\b(?:a day|each|daily|weekly|at night|in the morning|a week|a month|per|every|milligrams?|mg|ml|percent|dollars|pounds|cups?|tablets?|pills?|drops|times|%)\b|\$/i;
// "The plan was the 13th…" and later "we're going with the 20th". An idea ("I'd like to move it") settles nothing by itself.
const SETTLED = /\b(?:go(?:ing)? with|(?:we(?:'ve| have)? |it's |that's )(?:decided|agreed|settled)|locked in|confirmed)\b/i;
const IDEA = /\b(?:i'd (?:like|love|prefer) to|i would like to|i (?:propose|suggest)|how about|what if|we could|maybe we)\b/i;
const PLANNED = /\b(?:plan|date|idea|target|deadline|goal|launch|budget|quote|estimate|time) (?:was|had been)(?: (?:on|at|for|the|about|originally))*\s*$/i;
const LASTING = /^(?:date|time$|times|money|dose|percent|place)/;
const ASKED_CHANGE = /\binstead\b|\b(?:can|could|shall|should) we (?:move|push|make|change|switch|do)\b|\bwhat (?:about|if)\b/i;
const AGREED = /^(?:(?:oh|um|uh|yeah|ok|okay|and),? )*(?:yes|yep|yeah|sure|perfect|great|good|fine|works|that works|deal|done|sounds good|lovely|brilliant|okay|ok|let's do|no problem|i can do)\b/i;
const AGAINST = /\b(?:can't|cannot|won't|doesn't work|if|unless|taken|away|holiday|off sick|busy|out (?:on|the|that|from)|off (?:on|the|that|from)|clash\w*|(?:we're|i'm|he's|she's|they're) .{0,30}until)\b/i;
const DOSING = /\b(?:prescrib\w*|start(?:ing)? (?:you )?(?:on|with)?|put you on|take|taking|give you|you're on)\b/i;

// "Nine is too early for me. Can we say ten thirty instead?" "Ten thirty works."
const TOO = /\b(\d{1,2})(?:[:. ]?\d\d)? ?(?:[ap]\.?m\.?|o'clock)?(?: is|'s| would be| might be| feels) (?:a (?:bit|little) |far |way |much )?too (?:early|late)\b/i;
const RATHER = /\b(?:say|do|make it|go for|about|try|at) (?:half )?(\d{1,2})(?:[:. ]?(\d\d))?\b(?=.*\binstead\b|\s*[?.])/i;
/** A time turned down and another one agreed: [sentence with the old time, sentence that settles the new one] pairs. */
function swappedTimes(units, read) {
  const out = [];
  units.forEach((u, n) => {
    const old = read[n].text.match(TOO)?.[1]; if (!old) return;
    const ask = units.slice(n, n + 3).find((x) => RATHER.test(read[x.n].text)), fresh = ask && read[ask.n].text.match(RATHER); if (!fresh || fresh[1] === old) return;
    const yes = units.slice(ask.n + 1, ask.n + 3).find((x) => !x.q && (AGREED.test(x.raw) || new RegExp(`\\b${fresh[1]}[:. ]?${fresh[2] || ""}\\b.*\\b(?:works|is (?:fine|good|better|perfect)|it is)\\b`, "i").test(read[x.n].text))); if (!yes) return;
    const was = units.slice(0, n).reverse().find((x) => !x.q && u.i - x.i <= 8 && read[x.n].some((v) => v.kind === "time" && v.value.split(":")[0] === old));
    if (was) out.push([was, read[yes.n].text.includes(fresh[1]) ? yes : ask]);
  });
  return out;
}

/** Map from the position of a sentence that no longer holds to the sentence that replaced it. */
export function findCorrections({ units, df = new Map() }) {
  const replaced = new Map(), read = units.map((u) => valuesIn(u.raw));
  const telling = (w) => (df.get(w) || 1) <= Math.max(5, units.length * 0.08);      // "meeting" ties nothing together, "deposit" does
  /** Mark a sentence as replaced, and the ones around it that gave the same old value. */
  const retire = (k, u) => {
    replaced.set(k, u);
    for (const b of units) if (!b.q && b.n < u.n && !replaced.has(b.n) && Math.abs(b.i - units[k].i) <= 3 && b.i !== u.i && read[b.n].some((v) => read[k].some((o) => o.kind === v.kind && o.value === v.value)) && clashes(read[b.n], read[u.n])) replaced.set(b.n, u);
  };
  // "The ninth is taken" isn't the plan, it's why the plan changes: what it's about was said earlier, with the same value.
  const plan = (k) => (!AGAINST.test(units[k].raw) ? k : units.slice(0, k).reverse().find((x) => !x.q && !replaced.has(x.n) && !AGAINST.test(x.raw) && read[x.n].some((v) => read[k].some((o) => o.kind === v.kind && o.value === v.value)))?.n ?? -1);
  units.forEach((u, n) => {
    if (u.nums.length > 4) return;                            // a worked example, not a fact
    // "Tuesday the 19th instead?" "Perfect." is a change; the question alone isn't.
    const next = units.slice(n + 1).find((x) => x.i !== u.i);
    if ((u.q && !(ASKED_CHANGE.test(u.raw) && next && (AGREED.test(next.raw) || /\b(?:perfect|great|works|lovely|sounds good)[.!]*$/i.test(next.raw)))) || IDEA.test(u.raw)) return;
    if (SETTLED.test(u.raw) && read[n].length) {
      const b = units.slice(0, n).reverse().find((x) => !x.q && !replaced.has(x.n) && u.i - x.i <= 12 && read[x.n].some((v) => PLANNED.test(read[x.n].text.slice(0, v.at)) && read[n].some((f) => f.kind === v.kind && f.value !== v.value)));
      if (b) { replaced.set(b.n, u); return; }
    }
    // "Scratch that." / "Let's do Thursday.": the sign and the new value can sit in neighbouring sentences.
    const near = [units[n - 1], units[n - 2]].filter((x) => x && x.i === u.i && x.raw.length < 60);
    const cued0 = CHANGE.test(u.raw) || near.some((x) => CHANGE.test(x.raw) && !read[x.n].length);
    const after = units.slice(n + 1, n + 3).some((x) => x.i === u.i && /\b(?:the old (?:one|stuff)|meant|made a mistake|got (?:it|that) wrong)\b/i.test(x.raw));
    const text = read[n].text;
    const cued = cued0 || after;
    const old = read[n].filter((v) => OLD_BEFORE.test(text.slice(0, v.at)) || OLD_AFTER.test(text.slice(v.end))), fresh = read[n].filter((v) => !old.includes(v));
    // "Tuesday the 18th." "Hang on, the choir's in on Tuesdays." "Right, Monday the 17th.": the objection is the sign.
    if (fresh.length && !cued && !old.length && subject(u, NUMBERISH).size === 0) {
      for (let k = n - 1; k >= 0 && u.i - units[k].i <= 6; k--) {
        if (units[k].q || replaced.has(k) || !clashes(read[k], fresh) || plan(k) < 0) continue;
        if (units.slice(k + 1, n).some((x) => x.i !== units[k].i && x.i !== u.i && !units[x.n - 1].q && OBJECT.test(x.raw)) || plan(k) !== k) { retire(plan(k), u); break; }
      }
      return;
    }
    if (STEP.test(u.raw) && u.nums.length && AMOUNT.test(u.raw)) {
      const b = units.slice(0, n).reverse().find((x) => !x.q && !replaced.has(x.n) && u.i - x.i <= 8 && x.i !== u.i && x.nums.length && AMOUNT.test(x.raw));
      if (b && b.nums.join() !== u.nums.join()) { replaced.set(b.n, u); return; }
    }
    // "It's forty-eight left, not sixty-two": says outright which number is gone.
    const not = text.match(/\b(\d+(?:\.\d+)?)\b[^.?!]{0,30}?,? (?:not|instead of|rather than) (?:at |on |for )?\$?(\d+(?:\.\d+)?)\b/i);
    if (not && not[1] !== not[2] && +not[2] > 2) {
      const was = units.slice(0, n).filter((b) => !b.q && b.i !== u.i && !replaced.has(b.n) && n - b.n <= 60 && b.nums.includes(+not[2]) && !b.nums.includes(+not[1]));
      const about = subject(u, NUMBERISH), tied = was.filter((b) => [...subject(b, NUMBERISH)].some((w) => about.has(w)));
      for (const b of tied.length ? tied : was.filter((x) => was.at(-1).i - x.i <= 3)) replaced.set(b.n, u);
      if (was.length) return;
    }
    // "I don't want the forty. Stick with twenty.": turns a number down and gives another.
    const mineToo = units.slice(Math.max(0, n - 3), n + 1).filter((x) => x.i === u.i && !x.q);
    for (const x of mineToo) {
      const gone = (read[x.n].text.match(/\b(?:not|don't want|don't do|drop|forget|no longer|isn't|wasn't) (?:the |do |at |on )?(\d+(?:\.\d+)?)\b(?! (?:sure|only))/i) || [])[1];
      if (gone == null || +gone < 3) continue;
      const now = (x === u ? u.nums.filter((v) => v !== +gone) : u.nums);
      const was = units.slice(0, x.n).filter((b) => !b.q && b.i !== u.i && !replaced.has(b.n) && b.nums.includes(+gone) && !AGAINST.test(b.raw));
      if (now.length !== 1 || !was.length) continue;
      for (const b of was) if (was.at(-1).i - b.i <= 6) replaced.set(b.n, u);
      return;
    }
    // The same thing said again with another value, and nothing that tells them apart: "The trusses ship July 20th" … "The trusses are shipping August 10th now."
    if (fresh.length && !cued && !old.length) {
      const about = subject(u, NUMBERISH);
      if (about.size >= 2 && [...about].some(telling)) for (const b of units.slice(0, n)) {
        if (b.q || replaced.has(b.n) || u.i - b.i < 3 || !read[b.n].some((v) => LASTING.test(v.kind)) || !clashes(read[b.n].filter((v) => LASTING.test(v.kind)), fresh)) continue;
        const theirs = subject(b, NUMBERISH);
        if ([...about].every((w) => theirs.has(w))) replaced.set(b.n, u);
      }
      return;
    }
    if (!fresh.length || !(cued || old.length) || /\b(?:also|another|separate(?:ly)?)\b/i.test(u.raw)) return;

    // A new medicine replaces the one named in the same breath, or else the last one prescribed.
    if (cued && fresh.some((v) => v.kind === "drug") && /\b(?:switch|instead|change|stop|rather|swap)/i.test(u.raw)) {
      const now = fresh.filter((v) => v.kind === "drug").map((v) => v.value);
      const named = units.slice(Math.max(0, n - 4), n + 1).filter((x) => x.i === u.i).flatMap((x) => read[x.n]).filter((v) => v.kind === "drug" && !now.includes(v.value)).map((v) => v.value);
      const before = units.slice(0, n).filter((b) => !b.q && b.i !== u.i && read[b.n].some((v) => v.kind === "drug" && !now.includes(v.value)) && (DOSING.test(b.raw) || read[b.n].some((v) => v.kind === "dose")));
      const hit = before.filter((b) => read[b.n].some((v) => named.includes(v.value)));
      for (const b of hit.length ? hit : before.slice(-1)) replaced.set(b.n, u);
      return;
    }

    const mine = subject(u, NUMBERISH), loose = !mine.size || /\b(?:ignore|scratch|forget) what\b|\bthe (?:later|earlier|other) one\b/i.test(u.raw) || /^(?:it|it's|that's|they're|that)\b/i.test(u.text) || /\b(?:postpon|reschedul|mov|push|mak|chang|bump|delay)\w* (?:it|that|this|them)\b/i.test(u.raw) || (mine.size <= 2 && /\b(?:postpone|reschedule|move|push|bump) the \S+ to\b/i.test(u.raw));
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
      if (named ? n - k <= 30 || tie : clash && cued && tie && !AGAINST.test(b.raw)) { replaced.set(k, u); tied = true; }
      else if (clash && cued && loose && u.i - b.i <= 6 && (!nearest || clash > nearest.clash) && plan(k) >= 0) nearest = { k: plan(k), clash };
    }
    // Only one time (or dose, or price) has been mentioned so far, and now there's another one and a sign of a change.
    if (!tied && !nearest && cued && (loose || !mine.size)) for (const f of fresh) {
      if (!LASTING.test(f.kind)) continue;
      const before = units.slice(0, n).filter((b) => !b.q && !replaced.has(b.n) && b.i !== u.i && read[b.n].some((v) => v.kind === f.kind));
      const values = new Set(before.flatMap((b) => read[b.n].filter((v) => v.kind === f.kind).map((v) => v.value)));
      if (values.size === 1 && !values.has(f.value) && !before.some((b) => AGAINST.test(b.raw))) { for (const b of before) replaced.set(b.n, u); tied = true; break; }
    }
    // "Let's do 8:30": nothing says what it's about, so it can only be about what was said a moment ago.
    if (!tied && nearest) retire(nearest.k, u);
  });
  for (const [was, now] of swappedTimes(units, read)) if (!replaced.has(was.n)) replaced.set(was.n, now);
  // Asked and agreed: the answer that repeats the new value reads better than the question.
  for (const [k, u] of replaced) if (u.q) { const said = units.slice(u.n + 1, u.n + 4).find((x) => !x.q && read[x.n].some((v) => read[u.n].some((o) => o.kind === v.kind && o.value === v.value))); if (said) replaced.set(k, said); }
  // A fact changed twice points at the last version.
  for (const k of replaced.keys()) { let v = replaced.get(k); while (replaced.has(v.n)) v = replaced.get(v.n); replaced.set(k, v); }
  return replaced;
}
