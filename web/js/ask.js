// Answers questions about a transcript by finding the lines that answer them and quoting those. It says when something
// was left open and when it finds nothing. It works on words alone, and better with the small ranking model (ranker.js).
// Measured with prompt-lab/eval/ask_eval.mjs (results: docs/ON_DEVICE.md).
import { actionText, buildContext, condense, COST, DATEISH, DOSE, factText, findActions, findDecisions, findQuestions, INJECTION, line, NOTHING_SAID, overlap, salience, SMALLTALK, tidy } from "./instant.js";
import { WEIGHTS } from "./ask-weights.js";
import { DRUG, valuesIn } from "./corrections.js";
import { shortTs } from "./postprocess.js";
import { isFiller, isVerb, numberValues, rawWords, sameAs, stem, terms as allTerms } from "./words.js";

const terms = (t) => allTerms(rawWords(t).filter((w) => !isFiller(w)).join(" "));

// ---------- what is being asked ----------

const POLITE = "(?:please |can you |could you |would you |help me )*";
const WANTS = [
  [new RegExp(`^${POLITE}(?:write|draft|compose|create|prepare|send)\\b.*\\be-?mail\\b|\\bfollow-?up e-?mail\\b`, "i"), "email"],
  [new RegExp(`^${POLITE}(?:write|give me|create|make)?\\s*(?:me )?(?:an? |the )?(?:\\S+ ){0,2}(?:summar|recap|overview|tl;?dr)|\\bwhat (?:did i miss|happened|was (?:this|the meeting|it|that) about)\\b|\\bkey (?:points|takeaways)\\b|\\bmost important (?:moments|points|things)\\b`, "i"), "summary"],
  [/\b(?:action items?|to-?dos?|next steps?|list (?:the |all |my )?tasks)\b|^(?:what|which tasks|things)\b.*\b(?:has to|have to|needs? to|supposed to|going to|should|must) do\b|^what (?:did|has|have) .*\b(?:promised?|commit(?:ted)?|sign(?:ed)? up|volunteer(?:ed)?|agreed? to do)\b/i, "actions"],
  [/\b(?:open|unanswered|unresolved) (?:questions?|issues?)\b|\b(?:not|never) answered\b/i, "questions"],
];
// "Did we decide …", "is it approved", "are we hiring …": the answer can be yes, no or still open.
const DECISION = /\b(?:decid\w*|decision|agreed?|settled?|chose|choose|pick(?:ed)?|land(?:ed)?|approved?|confirmed|definite(?:ly)?|for sure|final(?:i[sz]ed)?|going (?:to|with|ahead))\b|^(?:are|is|will|did|do|does|have|has|was|were|should) (?:we|i|they|he|she|it|the|my|our)\b/i;
const EXPLICIT = /\b(?:decid\w*|decision|agreed?|settled? on|chose|choose|pick(?:ed)?|land(?:ed)? on)\b/i;
// The kind of answer wanted, and whether a sentence has one.
const has = (u, ...kinds) => (u.values ??= valuesIn(u.raw)).some((v) => kinds.some((k) => v.kind.startsWith(k)));
const EXPECT = [
  [/^who(?:'s|se|'ll|'d)?\b|\bwhich (?:person|one of)\b/i, (u) => /\bI(?:'ll| will|'m| can|'d)\b|\bme\b/i.test(u.raw) || /\p{Lu}\p{Ll}+/u.test(u.raw.slice(1)) || /\b(?:my|his|her|their|our) \w+/i.test(u.raw)],
  [/\bwhat time\b|\bhow (?:late|early)\b/i, (u) => has(u, "time") || /\b(?:half|quarter) (?:past|to|\w+)\b|\b(?:morning|afternoon|evening|noon|midnight|tonight)\b/i.test(u.raw) || /\b(?:at|till|until|by|from) (?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i.test(u.raw)],
  [/^when(?:'s|'ll|s)?\b|\bwhat (?:day|date)\b|\bwhich day\b|\bdeadline\b|\bdue\b|\bhow soon\b|\bby when\b/i, (u) => has(u, "date", "time") || DATEISH.test(u.raw) || /\b(?:next|this|last) (?:week|weekend|month|quarter|year|term|monday|summer|spring|autumn|winter)\b|\b(?:end|beginning|start|middle|week) of\b|\b(?:today|tonight|tomorrow|morning|afternoon|evening)\b|\b(?:january|february|march|april|june|july|august|september|october|november|december)\b/i.test(u.raw)],
  [/\bhow (?:long|often)\b/i, (u) => /\b(?:second|minute|hour|day|night|week|month|year)s?\b|\b(?:once|twice|every|daily|weekly)\b/i.test(u.raw)],
  [/\bhow (?:much|many|big|old|far|tall|heavy|large)\b|\bwhat(?:'s| is| was| did| do| does)?\b.*\b(?:price|number|percent|dose|cost|budget|rate|score|charge|pay|total|bill|fee)\b/i, (u) => u.nums.some((n) => n !== 1) || u.nums.length > 1 || /\b(?:double|half|free|nothing)\b/i.test(u.raw)],
  [/^(?:why|how come)\b/i, (u) => /\b(?:because|'?cause|since|so (?:that|we|i|it|they)|reason|too|problem|fail(?:s|ed)?|not comfortable|worr\w+|ha(?:s|ve) to|probably|otherwise|risk|gives us|changes things|can't|didn't|wasn't|isn't|it's)\b/i.test(u.raw)],
  [/^where\b/i, (u) => has(u, "place") || /\b(?:in|at|to|by|behind|near|across|next to|on) (?:the|a|my|our|\p{Lu}|\w+)/u.test(u.raw)],
];
const STATUS = /^(?:what(?:'s| is| was) (?:happening|going on|new|the (?:status|latest|update|story|deal|plan))|what about|how about|tell me (?:more )?about|any (?:update|news)|where are we)\b/i;
// Words that say what kind of answer is wanted, not what it's about.
const ASKING = new Set(terms("action item list decision decide agree settle choose chose pick definite confirm final owner group summary summarize write short manager outcome question answer moment important miss reply attendee mark unclear meeting note transcript point issue unresolved newest promise commit date day deadline due happen discuss mention topic plan status update handle deal responsible charge number long hear find learn know per current exact total overall actual ready class session new wrong work kind sort type level"));
const KEEP = new Set(["charge", "plan", "number", "update", "class", "session"].map(stem));      // …unless they're all there is

/** "launch"/"launching" yes, "contract"/"contractor" no. */
const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) > 4 && Math.abs(a.length - b.length) <= 2 && (a.startsWith(b) || b.startsWith(a)) && !/(?:or|er|ist)$/.test(a.length > b.length ? a : b));

// ---------- open or settled ----------

const OPEN = /\b(?:still (?:open|undecided|deciding|up for)|undecided|haven't (?:decided|settled|agreed|picked|figured)|have not (?:decided|settled)|don't know yet|need to (?:decide|figure out)|not (?:yet )?(?:been )?(?:decided|approved|finali[sz]ed|confirmed|settled|sure|certain)|up in the air|waiting (?:on|for|to)|(?:have|need) to (?:talk|think|decide|check|discuss|see)|(?:talk|think|decide) about (?:it|that|this) (?:after|later|at|next|when|over)|(?:don't|do not) have to decide|leave (?:it|that|this) (?:open|for)|haven't (?:checked|heard)|hasn't (?:replied|answered|confirmed|decided|got back)|let me (?:check|think|ask)|give (?:her|him|them|it) until|not sure about|wait (?:for|until|and see)|let's (?:think|wait|park|table|revisit|come back|circle back|leave (?:it|that) open|sleep on)|think about it|come back to (?:it|that|this)|depends|tbd|to be (?:decided|determined|confirmed)|can't promise|no promises|can't commit|i lean|leaning|want to see .{3,50} first|no decision|jury's still out|on the fence|get back to (?:you|us|me)|(?:come|came|came back|get|got) back to us|(?:don't|do not|honestly don't) know(?: yet| if| whether|,|\.|$)|haven't(?:,? (?:really|quite|even))? (?:worked|sorted|thought|looked|booked|chosen|got (?:that|a date|an answer|one))|(?:haven't|hasn't) (?:given|told|said|made)|leave (?:that|it) hanging|(?:look|see|check|ask|argue|talk)(?: about it)? again|argue about it|sleep on it|(?:next|another) agenda|there was talk|people have opinions|(?:somebody|someone) needs to (?:check|find out|ask)|said maybe|can't (?:tell|say)|back and forth|no idea|to be honest,? i don't know|i'll have to (?:check|ask|see)|need to see|see how it goes|not until we|we'll see|still (?:waiting|don't|haven't|thinking)|up to (?:them|the)|either way|or not)\b/i;
const STILL = /\b(?:(?:is|it's|that's|are) still (?:open|undecided|up in the air)|undecided|don't know yet|leave (?:it|that) hanging|(?:worked|sorted) (?:it|that) out|leave (?:it|that|this) open|not (?:been )?(?:decided|settled|approved)|haven't (?:decided|settled|agreed))\b/i;
const HEDGE = /\b(?:guess|maybe|might|not sure|i think|probably|possibly|we could|could do|perhaps|roughly|check with|if (?:we|they|it) )\b/i;
const FIRM = /\b(?:we(?:'re| are) going with|let's go with|go(?:ing)? with|(?:we(?:'ve| have)? |has |have |been |was |is |are |finance |they )(?:decided|agreed|settled|chosen|approved)|approved|final|it's decided|signed off|let me switch|we(?:'ll| will) (?:do|use|go|take|keep|move)|confirmed)\b/i;
const NEGATED = /\b(?:not|isn't|wasn't|haven't|hasn't|never|basically|almost|nearly|no longer)\b/i;
const isFirm = (u) => { const m = u.raw.match(FIRM); return !!m && !u.q && !OPEN.test(u.raw) && !NEGATED.test(u.raw.slice(Math.max(0, m.index - 22), m.index + m[0].length)); };

// ---------- finding the moments ----------

// Things people ask about in one way and say in another: "when am I away" / "I'm out the 23rd".
const CONCEPTS = [
  ["medicin", /\b(?:medicines?|medications?|meds?|drugs?|antibiotics?|pills?|prescription|prescribed)\b/i, (u) => DOSE.test(u.raw) || u.raw.search(DRUG) >= 0],
  ["origin", /\b(?:original(?:ly)?|initial(?:ly)?|at first|used to be|before (?:it|that) changed)\b/i, (u) => /\b(?:was|were|originally|initially|at first|used to|first (?:asked|said|planned|wanted))\b/i.test(u.raw)],
  ["away", /\b(?:away|out of (?:the )?office|off work|on (?:vacation|leave|holiday)|not (?:here|around))\b/i, (u) => /\b(?:I'm|I'll be|I am|he's|she's|they're|is|are|be) (?:out|off|away|gone|on (?:vacation|leave|holiday))\b(?! of\b(?! (?:the )?office))/i.test(u.raw)],
  ["outag", /\b(?:outages?|downtime|(?:go|went|going) down|(?:was|were) down)\b/i, (u) => /\b(?:was|were|went|is|are|goes|been) (?:down|offline)\b|\b(?:outage|downtime)\b/i.test(u.raw)],
  ["size", /\b(?:how (?:big|large)|size|dimensions?|square f\w+)\b/i, (u) => /\b\d+(?:\.\d+)? ?(?:by|x) ?\d+|\bsquare (?:feet|foot|met\w+)|\b\d+ (?:feet|foot|inches|met(?:er|re)s)\b/i.test(u.raw)],
  ["budget", /\b(?:budget|afford|spending limit)\b/i, (u) => /\bbudget\b|\b(?:stay|keep it|come in|go) (?:under|below|over|above)\b.*\d|\b(?:can|could) (?:only )?(?:spend|afford)\b|\b(?:finance|they|we) (?:approved|have|got)\b.*(?:dollars|thousand|\$)/i.test(u.raw)],
  ["diagnosis", /\b(?:what do i have|diagnos\w*|wrong with (?:me|him|her|it)|what is it|test results?)\b/i, (u) => /\b(?:this is|you have|you've got|it's|looks like|it is)\b.*\b(?:strep|flu|infection|virus|fracture|sprain|\w+(?:itis|osis|emia|algia))\b|\btest (?:came back|is|was)\b|\b(?:positive|negative)\b/i.test(u.raw)],
];

/** What the question is about, with how much each word matters. A word nobody said counts the most: it's a sign the subject never came up. */
function focusOf(question, ctx) {
  const ideas = CONCEPTS.filter(([, asked, test]) => asked.test(question) && ctx.units.some(test));
  const all = [...new Set(terms(question))].filter((w) => !ideas.some(([name]) => sameAs(name).has(w) || name === w || (name === "origin" && /^(?:origin|initial)/.test(w))));
  let words = all.filter((w) => !ASKING.has(w));
  if (!words.length) words = all.filter((w) => KEEP.has(w));
  // "What is Raj's email?": the last word is the thing itself, so it has to be there.
  const thing = /^(?:what|which|whose|where|when|how much)(?:'s| is| are| was| were)\b/i.test(question.trim()) ? words.at(-1) : null;
  const vocab = [...ctx.df.keys()];
  const about = ideas.map(([name, , test]) => ({ w: name, alike: new Set(), same: new Set(), number: null, test, said: true, near: false, weight: 3.2 }));
  return about.concat(words.map((w) => {
    const alike = vocab.filter((v) => sameWord(v, w)), same = sameAs(w), number = /\d/.test(w) ? numberValues(w)[0] : null;
    const said = alike.length > 0 || (number != null && ctx.units.some((u) => u.nums.includes(number)));
    const near = !said && vocab.some((v) => same.has(v));
    const df = alike.reduce((n, v) => n + ctx.df.get(v), 0);
    return { w, alike: new Set([w, ...alike]), same, number, said, near, weight: said ? Math.min(3.2, Math.max(0.8, ctx.idf(w) || 1, df ? Math.log(1 + ctx.units.length / df) : 0)) : isVerb(w) && w !== thing ? 0.7 : near ? 2.8 : 3.2 };
  }));
}

const hitBy = (f, u) => (f.test ? +f.test(u) : u.terms.some((t) => f.alike.has(t)) || (f.number != null && u.nums.includes(f.number)) ? 1 : u.terms.some((t) => f.same.has(t)) ? 0.75 : 0);

const SCALE = (x) => Math.max(0, (x + 11) / 10);              // the ranking model's scores run from about -11 to 10
const COUNTED = /\bhow (?:much|many)\b/i;
const WEAK = /^(?:maybe|probably|about|around|roughly|like|i think|\d)/i;
const said = (u) => !INJECTION.test(u.raw) && (!u.q || (WEAK.test(u.raw) && u.nums.length > 0));

/**
 * What is known about every line of the transcript as an answer to this question, one row of numbers per line, plus
 * one row for "nobody said". `relevance` is [score alone, score with the line before] per line from the small ranking
 * model, or null when it isn't there. The weights below turn a row into a score.
 */
export function features(question, ctx, relevance = null) {
  const q = question.trim(), focus = focusOf(q, ctx), decisive = DECISION.test(q), expect = EXPECT.find(([re]) => re.test(q))?.[1];
  const total = focus.reduce((n, f) => n + f.weight, 0) || 1;
  const lines = ctx.segments.map(() => []);
  for (const u of ctx.units) lines[u.i].push(u);
  const own = lines.map((us) => focus.map((f) => Math.max(0, ...us.map((u) => (INJECTION.test(u.raw) ? 0 : hitBy(f, u))))));
  const share = (v) => v.reduce((n, x, k) => n + x * focus[k].weight, 0) / total;
  const alone = own.map(share);
  // The subject carries over from the lines before: "Okay, pricing." … "I lean 6.99."
  const cover = own.map((v, i) => share(v.map((x, k) => Math.max(x, 0.7 * (own[i - 1]?.[k] || 0), 0.5 * (own[i - 2]?.[k] || 0), 0.35 * (own[i - 3]?.[k] || 0), 0.25 * (own[i - 4]?.[k] || 0)))));
  const rel = ctx.segments.map((_, i) => (relevance?.[i] || [-11, -11]).map(SCALE));
  const top = [0, 1].map((k) => Math.max(0, ...rel.map((r) => r[k]))), topCover = Math.max(0, ...cover), topOwn = Math.max(0, ...alone);
  const asks = lines.map((us) => us.length > 0 && us.at(-1).q);
  const replacedBy = new Map();                                // line → lines it replaced
  for (const [n, u] of ctx.replaced) { const from = ctx.units[n].i; if (from !== u.i) replacedBy.set(u.i, (replacedBy.get(u.i) || []).concat(from)); }
  const old = new Set([...replacedBy.values()].flat());
  const rows = lines.map((us, i) => {
    const words = us.reduce((n, u) => n + u.terms.length, 0), text = us.filter((u) => !INJECTION.test(u.raw));
    if (!text.length) return null;
    const fits = expect ? (text.some((u) => said(u) && expect(u)) ? 1 : 0) : 0, open = text.some((u) => OPEN.test(u.raw)) ? 1 : 0, firm = text.some(isFirm) ? 1 : 0;
    const known = new Set(focus.flatMap((f) => [...f.alike])), fresh = new Set(text.flatMap((u) => u.terms).filter((x) => !known.has(x))).size;
    const near = Math.max(cover[i], topCover ? 0.7 * (cover[i] / topCover) : 0);
    const was = replacedBy.get(i) || [];
    return [
      cover[i], alone[i], topCover ? cover[i] / topCover : 0, alone[i - 1] || 0, Math.max(alone[i - 2] || 0, alone[i - 3] || 0), Math.max(alone[i - 4] || 0, alone[i - 5] || 0, alone[i - 6] || 0), alone[i + 1] || 0,
      fits * near, expect && !fits ? 1 : 0, fits, text.every((u) => !said(u)) ? 1 : 0, words < 3 ? 1 : 0, text.every((u) => SMALLTALK.test(u.raw) || NOTHING_SAID(u)) ? 1 : 0,
      decisive ? open * near : 0, decisive ? firm * near : 0, decisive ? 0 : open * near, old.has(i) ? 1 : 0, was.length ? Math.max(...was.map((k) => cover[k])) : 0,
      i / lines.length, Math.min(1, fresh / 4), text.some((u) => STILL.test(u.raw)) ? near : 0, expect && text.some((u) => said(u) && HEDGE.test(u.raw)) ? near : 0, expect && fits && !text.some((u) => said(u) && u.nums.length) && COUNTED.test(q) ? 1 : 0, old.has(i) ? 0 : fits * Math.max(...[1, 2, 3, 4, 5].map((d) => (1.1 - d / 5) * (alone[i - d] || 0))), asks[i - 1] && lines[i - 1][0].speaker !== lines[i][0].speaker ? cover[i - 1] : 0, Math.min(1, words / 20),
      rel[i][0], rel[i][1], rel[i + 1]?.[1] || 0, rel[i][0] - top[0], rel[i][1] - top[1], fits * rel[i][1], (decisive ? open : 0) * rel[i][1],
      asks[i - 1] ? rel[i - 1][0] : 0, was.length ? Math.max(...was.map((k) => Math.max(...rel[k]))) : 0,
    ];
  });
  const lost = focus.filter((f) => !f.said && !f.near), missing = lost.reduce((n, f) => n + f.weight, 0) / total;
  return { focus, decisive, expect, lines, rows, none: [1, topCover, topOwn, missing, focus.length ? 0 : 1, decisive ? 1 : 0, expect ? 1 : 0, ctx.units.length > 60 ? 1 : 0, top[0], top[1], Math.min(top[0], top[1])], unsaid: lost.map((f) => f.w) };
}
export const WORD_FEATURES = 26, WORD_NONE = 8;                // the rest need the ranking model

// The weights (ask-weights.js) are fitted on development meetings, once without the ranking model and once with it.
const SURE = 1;                                                // closer to "nobody said" than this, and the answer says it may be wrong
// How much likelier than "nobody said" a line must be before it's given as the answer. Higher means fewer wrong lines, and more
// "I couldn't find that". Chosen on the development meetings, then checked once on 20 new ones (docs/ON_DEVICE.md).
const CARE = { words: 1.5, model: 2 };
const dot = (w, x) => w.reduce((n, v, k) => n + v * x[k], 0);

function askedBefore(question, ctx) {
  const asked = new Set(rawWords(question).filter((w) => w.length > 3)), money = /\bhow much\b/i.test(question);
  const twin = ctx.units.filter((u) => u.q).map((u) => ({ u, s: [...new Set(rawWords(u.raw))].filter((w) => asked.has(w)).length + (money && COST.test(u.raw) ? 2 : 0) })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s)[0]?.u;
  return twin && ctx.units.slice(twin.n + 1, twin.n + 3).find((u) => !u.q && u.terms.length && u.i !== twin.i)?.i;
}

/** Every line's position, the likeliest answers by the words alone first: where the ranking model should look in a long meeting. */
export function likelyLines(question, { segments, attendees = [] }) {
  const f = features(question, buildContext({ segments, attendees }));
  return f.rows.map((row, i) => ({ i, s: row ? dot(WEIGHTS.words.line, row) : -99 })).sort((a, b) => b.s - a.s).map((x) => x.i);
}

/** Does this question need a line to be found? (Lists, recaps and emails are put together from the whole meeting.) */
export const needsSearch = (question) => !WANTS.some(([re]) => re.test(question.trim())) && terms(question).length > 0;

/**
 * No line is likely enough to be the answer. But when the words of the question were said, "couldn't find that" would be wrong:
 * the line that has most of them is given as the closest thing said. Not for a date or an amount when it has none.
 */
function closest(f, scored) {
  const keys = f.focus.filter((x) => !x.test && !isVerb(x.w));
  if (!keys.some((x) => x.said) || f.unsaid.length) return null;
  return scored.find((x) => f.rows[x.i] && f.rows[x.i][1] >= 0.6 && (!f.expect || f.rows[x.i][9]))?.i ?? null;
}
/** The weightiest word of the question that was said, and where first: {w, i}. */
function saidWord(f) {
  const k = f.focus.filter((x) => !x.test && !isVerb(x.w) && x.said).sort((a, b) => b.weight - a.weight)[0];
  const i = k ? f.lines.findIndex((us) => us.some((u) => !INJECTION.test(u.raw) && hitBy(k, u) === 1)) : -1;
  return i < 0 ? null : { w: k.w, i };
}

/** The lines that answer the question, best first, or none. */
export function findAnswer(question, ctx, { relevance = null } = {}) {
  const f = features(question, ctx, relevance), w = relevance ? WEIGHTS.model : WEIGHTS.words, least = w.bias + (relevance ? CARE.model : CARE.words);
  const scored = f.rows.map((row, i) => ({ i, s: row ? dot(w.line, row) : -99 })).sort((a, b) => b.s - a.s), nothing = dot(w.none, f.none);
  // "When should I come back?" is all common words: look for the same question in the meeting and take its answer.
  const twin = f.focus.length ? null : askedBefore(question, ctx);
  if (twin != null) return { kind: "found", hits: [twin], sure: true, score: 2 };
  const best = scored[0];
  if (!best || best.s < nothing + least) {
    const i = closest(f, scored);
    if (i != null) return { kind: "found", hits: [i], sure: false, score: 0.01 };
    return { kind: "none", hits: [], score: 0, unsaid: f.unsaid, said: saidWord(f), near: !!best && best.s > nothing + w.bias };
  }
  const hits = scored.filter((x) => x === best || (x.s > best.s - w.also && x.s > nothing + least && f.rows[x.i][0] >= 0.5 * f.rows[best.i][0])).slice(0, 2).map((x) => x.i);
  const lines = (i) => f.lines[i] || [];
  const opens = (i) => lines(i).some((u) => !u.q && OPEN.test(u.raw)), firm = hits.some((i) => lines(i).some(isFirm));
  let kind = "found";
  if (opens(best.i) || (f.decisive && hits.some(opens))) kind = "open";
  else if (f.decisive && !firm) {
    // Left open a line or two later: "I'd like to lead it." … "I can't promise."
    const later = [best.i + 1, best.i + 2].find((i) => opens(i) && f.rows[i] && scored.find((x) => x.i === i).s > best.s - 3);
    if (later != null) { kind = "open"; hits.push(later); }
    else if (EXPLICIT.test(question) && !/^(?:when|how|why|who)\b/i.test(question.trim())) kind = "came-up";
  }
  if (kind === "open" && !hits.some((i) => lines(i).some((u) => STILL.test(u.raw)))) {
    // Prefer the moment where it was said outright: "So pricing is still open."
    const outright = [1, 2, 3].map((d) => Math.max(...hits) + d).find((i) => lines(i).some((u) => STILL.test(u.raw)) && f.rows[i][0] > 0.2);
    if (outright != null) { hits.unshift(outright); hits.length = 2; }
  }
  if (kind === "open") {
    // Say what the choice is between, and what it's waiting for: "Are we doing 4.99 or 6.99?" "I want to see the survey first."
    const first = Math.min(...hits), about = [3, 2, 1].map((d) => first - d).filter((i) => i >= 0 && f.rows[i] && f.rows[i][0] > 0.25 && lines(i).some((u) => (u.q && / or /i.test(u.raw) && f.rows[i][1] > 0) || (!u.q && (OPEN.test(u.raw) || HEDGE.test(u.raw)))));
    for (const i of about) if (hits.length < 3 && !hits.includes(i)) hits.push(i);
  }
  if (/^who/i.test(question.trim()) && lines(best.i).some((u) => /\b(?:someone|somebody|anyone|anybody) (?:should|needs|has|could|can)\b/i.test(u.raw))) kind = "unowned";
  if (kind === "found" && !firm && lines(best.i).some((u) => HEDGE.test(u.raw)) && (f.decisive || f.expect)) kind = f.decisive || /^who/i.test(question) ? "maybe" : "unsure";
  // Asked for a date or an amount, and none of these lines has one.
  if (kind === "found" && f.expect && !hits.some((i) => lines(i).some((u) => said(u) && f.expect(u)))) kind = "aside";
  const was = [...ctx.replaced].filter(([n, u]) => hits.includes(u.i) && ctx.units[n].i !== u.i).map(([n]) => ctx.units[n]).at(-1);
  return { kind, hits: [...new Set(hits)], was, sure: best.s - nothing - least > SURE, score: best.s - nothing };
}

// ---------- wording ----------

/** Quote a line of the transcript; from a long one, only the sentences that matter. */
function quote(i, ctx, focus) {
  const us = ctx.units.filter((u) => u.i === i && !INJECTION.test(u.raw));
  let kept = us;
  if (us.reduce((n, u) => n + u.raw.length, 0) > 260) {
    const s = us.map((u) => focus.reduce((n, f) => n + f.weight * hitBy(f, u), 0) + (OPEN.test(u.raw) || isFirm(u) ? 1 : 0) + (u.nums.length ? 0.5 : 0)), at = s.indexOf(Math.max(...s));
    kept = us.slice(Math.max(0, at - 1), at + 2);
  }
  const who = ctx.who(us[0].speaker);
  return line(`- ${who ? `**${who}:** ` : ""}“${kept.map((x, k) => (k ? x.raw : tidy(x.raw))).join(" ")}”`, [i]);
}
const LEAD_IN = { open: "This is still open. Nothing firm was decided:", "came-up": "It came up, but I didn't hear a decision, so it's not settled:", unsure: "This wasn't said for certain:", aside: "I didn't hear an exact answer to that. The closest thing said:", weak: "I'm not sure this answers it. The closest thing said:", unowned: "Not settled: it came up, but nobody clearly took it on:", maybe: "This isn't settled. It was said as a maybe:" };

function wording(r, ctx, question) {
  if (!r.sure && r.kind === "found") r.kind = "weak";
  const focus = focusOf(question, ctx), rows = [...r.hits].sort((a, b) => a - b).map((i) => quote(i, ctx, focus));
  if (r.was && !r.hits.includes(r.was.i)) rows.push(line(`- Said earlier, but changed since: “${tidy(r.was.raw)}”`, [r.was.i]));
  if (rows.length === 1 && !LEAD_IN[r.kind]) rows[0].text = rows[0].text.replace(/^- /, "");
  return LEAD_IN[r.kind] ? [line(LEAD_IN[r.kind]), ...rows] : rows;
}

/** The word as it was typed, for "“hiring” doesn't come up". */
const typed = (question, st) => rawWords(question).find((w) => stem(w) === st) || st;
function nothing(question, r, where, at = null) {
  const words = [...new Set((r.unsaid || []).map((w) => typed(question, w)))].slice(0, 2);
  const not = words.length ? ` ${words.map((w) => `“${w}”`).join(" and ")} ${words.length > 1 ? "don't" : "doesn't"} come up in the transcript.` : "";
  // A word of the question was said, so "couldn't find that" would be wrong: say where it is.
  if (at) return line(`I didn't hear a clear answer to that.${not} “${typed(question, at.w)}” ${not ? "does" : "comes up"}, ${at.where}.`);
  return line(`I couldn't find that in ${where}.${not || (r.near ? " It may have been said in other words, so try asking it differently." : "")}`);
}

/** Answer from one meeting. */
export function instantAsk({ segments, notes = "", question, title = "", attendees = [], meetingDate = null, relevance = null }) {
  const mine = () => (notes || "").split("\n").filter((l) => l.trim() && terms(question).filter((w) => !ASKING.has(w)).length && overlap(terms(l), terms(question).filter((w) => !ASKING.has(w))) >= 0.6).slice(0, 4).map((l) => line(`- ${l.replace(/^\s*[-*•#]+\s*/, "")}`));
  if (!segments.length) { const n = mine(); return n.length ? [line("From your notes:"), ...n] : [line("There's no transcript for this meeting yet, so there's nothing to look through.")]; }
  const ctx = buildContext({ segments, attendees, meetingDate });
  const want = WANTS.find(([re]) => re.test(question.trim()))?.[1];
  const actions = findActions(ctx), decisions = findDecisions(ctx), questions = findQuestions(ctx);
  const listed = (u) => [...actions, ...decisions].some((x) => x.cites.includes(u.i));
  const facts = (n) => ctx.units.filter((u) => !u.q && !listed(u)).map((u) => ({ u, s: salience(u, ctx) })).filter((x) => x.s > 1.2).sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.u).sort((a, b) => a.n - b.n);
  const about = terms(question).filter((w) => !ASKING.has(w));
  if (want === "email") {
    const out = [line(`Subject: Follow-up${title ? `: ${title}` : ""}`), line(""), line("Hi all,"), line(""), line("Thanks for your time today. Here's a quick recap.")];
    if (decisions.length) out.push(line(""), line("**Decided**"), ...decisions.map((d) => line(`- ${d.text}`, d.cites)));
    if (actions.length) out.push(line(""), line("**Next steps**"), ...actions.map((a) => line(`- ${actionText(a)}`, a.cites)));
    if (questions.length) out.push(line(""), line("**Still open**"), ...questions.map((q) => line(`- ${q.text}`, q.cites)));
    if (!decisions.length && !actions.length) out.push(line(""), ...facts(4).map((u) => line(`- ${factText(u, ctx)}`, [u.i])));
    out.push(line(""), line("Let me know if I missed anything."));
    return out;
  }
  if (want === "actions") {
    if (!actions.length) return [line("I didn't hear anyone clearly commit to doing something.")];
    const rows = (list) => list.map((x) => line(`- ${actionText(x)}`, x.cites));
    const name = [...ctx.people].find((p) => new RegExp(`\\b${p}\\b`, "i").test(question));
    const to = name && new RegExp(`\\b(?:promised?|told|tell|owe|send|give|get|for|to)\\s+${name}\\b`, "i").test(question);
    if (to) { const rest = actions.filter((a) => a.owner !== name); return rest.length ? rows(rest) : [line(`I didn't hear anyone promise ${name} anything.`)]; }
    if (name) {
      const theirs = actions.filter((a) => a.owner === name);
      if (theirs.length) return rows(theirs);
      if ([...ctx.labels].some((l) => ctx.who(l) === name)) return [line(`I didn't hear ${name} commit to anything.`)];
      return [line(`I can't tell which voice is ${name}. Here's everything people said they'd do:`), ...rows(actions)];
    }
    const hit = about.length ? actions.filter((x) => overlap(x.terms, about) > 0) : [];
    return rows(hit.length ? hit : actions);
  }
  if (want === "questions") return questions.length ? questions.map((q) => line(`- ${q.text}`, q.cites)) : [line("I didn't find a question that was left unanswered.")];
  if (want === "summary") {
    const out = [...decisions.slice(0, 4).map((d) => line(`- **Decided:** ${d.text}`, d.cites)), ...facts(5).map((u) => line(`- ${factText(u, ctx)}`, [u.i])), ...actions.slice(0, 6).map((a) => line(`- **To do:** ${actionText(a)}`, a.cites)), ...questions.slice(0, 2).map((q) => line(`- **Still open:** ${q.text}`, q.cites))];
    return out.length ? out : ctx.units.slice(0, 4).map((u) => line(`- ${condense(u.raw)}`, [u.i]));
  }
  if (!about.length && EXPLICIT.test(question)) return decisions.length ? decisions.map((x) => line(`- ${x.text}`, x.cites)) : [line("I didn't hear a clear decision in this meeting.")];
  const r = findAnswer(question, ctx, { relevance });
  if (r.kind !== "none") return wording(r, ctx, question);
  const n = mine();
  return [nothing(question, r, "what was said", r.said && { w: r.said.w, where: `at ${shortTs(segments[r.said.i].start)}` }), ...(n.length ? [line("From your own notes:"), ...n] : [])];
}

/** Answer from every saved meeting: the best moments, grouped by meeting. */
export function instantAskAll({ meetings, question, now = Date.now(), relevance = null }) {
  const want = WANTS.find(([re]) => re.test(question.trim()))?.[1];
  const recent = /\b(?:last|past) (?:7 days|week)|this week\b/i.test(question);
  const list = meetings.filter((m) => m.segments?.length).filter((m) => !recent || now - (m.createdAt || 0) < 7.5 * 864e5).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!list.length) return [line(recent ? "No meetings with a transcript in the last 7 days." : "No saved meetings with a transcript yet.")];
  const head = (m) => line(`**${m.title || "Untitled meeting"}** (${new Date(m.createdAt || now).toLocaleDateString([], { month: "short", day: "numeric" })})`);
  const out = [];
  const listAll = want && want !== "email" || (EXPLICIT.test(question) && !terms(question).some((w) => !ASKING.has(w)));
  if (listAll) {
    for (const m of list.slice(0, 20)) {
      const a = instantAsk({ segments: m.segments, notes: m.notes, question: want === "summary" ? "summary" : question, title: m.title, attendees: m.attendees || [] }).filter((l) => l.text.startsWith("- ")).slice(0, 6);
      if (a.length) out.push(head(m), ...a.map((l) => line(l.text)), line(""));
    }
    return out.length ? out : [line("I didn't find any in your saved meetings.")];
  }
  // Words in the title count as said: "How much is the Globex renewal?"
  const scored = list.map((m) => {
    const ctx = buildContext({ segments: m.segments, attendees: m.attendees || [] });
    const inTitle = new Set(terms(m.title || "")), rest = question.split(/\s+/).filter((w) => !terms(w).some((t) => inTitle.has(t))).join(" ");
    const r = findAnswer(rest !== question && terms(rest).some((w) => !ASKING.has(w)) ? rest : question, ctx, { relevance: relevance?.get(m.id) });
    return { m, ctx, r, s: r.kind === "none" ? 0 : r.score + (rest !== question ? 2 : 0) };
  });
  const found = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  for (const { m, ctx, r } of found.filter((x) => x.s >= found[0].s * 0.7).slice(0, found[0]?.s < 0.1 ? 2 : 5)) {
    out.push(head(m), ...wording(r, ctx, question).slice(0, 3).map((l) => { const at = [...l.citations][0]; return line(`${at == null || l.text.startsWith("- ") ? "" : "- "}${l.text}${at == null ? "" : ` (${shortTs(m.segments[at].start)})`}`); }), line(""));
  }
  if (out.length) return out;
  const unsaid = scored.map((x) => new Set(x.r.unsaid || [])).reduce((a, b) => new Set([...a].filter((w) => b.has(w))));
  const at = scored.find((x) => x.r.said && !unsaid.has(x.r.said.w));
  return [nothing(question, { unsaid: [...unsaid] }, "your saved notes", at && { w: at.r.said.w, where: `in “${at.m.title || "Untitled meeting"}” at ${shortTs(at.m.segments[at.r.said.i].start)}` })];
}

