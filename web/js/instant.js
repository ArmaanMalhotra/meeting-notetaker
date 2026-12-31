// Instant notes: turns rough notes + a transcript into organised notes with plain rules. No AI model, no
// download, no network, so it works on any device the moment a recording stops. It only ever picks and
// tidies sentences that were said, so it can miss things or be clumsy, but it can't invent them.
//
// Every function returns lines as {text, citations:Set<segment index>} in the same tagged format the AI
// providers return ("- [ai] …"), so the rest of the app (reconcile, citations, actions) treats them alike.
import { resolveDue } from "./actions.js";
import { shortTs } from "./postprocess.js";

export const INSTANT_MODEL = "instant";

// ---------- words ----------

const STOP = new Set(("a about above actually after again all almost already also although always am an and another any anybody anyone anything anyway are aren't around as ask at away back basically be because been before being below between both bit but by came can can't cannot come comes coming could couldn't course cos cuz day definitely did didn't do does doesn't doing don't done down during each either else enough especially even ever every everybody everyone everything exactly far few fine first for from further get gets getting give given go goes going gonna good got gotta great guess guys had has hasn't have haven't having he he'd he'll he's hello her here hers hey hi him his honestly how however i i'd i'll i'm i've if in instead into is isn't it it'd it'll it's its itself just keep kind kinda know last later least less let let's like little look looking looks lot lots made make makes making many may maybe me mean means might mine more most much must my myself need needs never next nice no nobody none nor not nothing now of off oh ok okay on once one ones only onto or other others our ours out over own particular perfect perhaps please point pretty probably put quite rather really right said same saw say saying says second see seem seems seen she she'd she'll she's should shouldn't show since so some somebody someone something sometimes somewhere soon sorry sort still stuff such sure take taken taking talk talked talking tell than thank thanks that that'd that'll that's the their theirs them themselves then there there's these they they'd they'll they're they've thing things think thinking this those though thought three through till time times to today together told too took totally towards tried try trying two uh um under until up upon us use used using usually very via wait wanna want wanted wants was wasn't way we we'd we'll we're we've well went were weren't what what's whatever when where which while who whole whom whose why will wish with within without won't wonder wondering work works would wouldn't wow yeah year yep yes yesterday yet you you'd you'll you're you've your yours yourself hm hmm mm mmhmm huh ah alright anymore bunch eh er th wh yu whatnot blah").split(" "));

const SUFFIXES = [[/ies$/, "y"], [/(ss|sh|ch|x)es$/, "$1"], [/([^s])s$/, "$1"], [/(..[^aeiou])ing$/, "$1"], [/(..[^aeiou])ed$/, "$1"], [/(...)(?:ation|ment|ness)$/, "$1"], [/(..)al$/, "$1"], [/(...)e$/, "$1"]];
const stem = (w) => {
  if (w.length <= 3 || /\d/.test(w)) return w;
  let s = w.replace(/'s$/, "");
  for (const [re, to] of SUFFIXES) { const t = s.replace(re, to); if (t !== s && t.length > 2) s = t; }
  return s.replace(/([^aeioulsz])\1$/, "$1");
};
const rawWords = (t) => (t || "").toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}][\p{L}\p{N}'%.-]*[\p{L}\p{N}%]|[\p{L}\p{N}]/gu) || [];
const isContent = (w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w));
/** Stemmed content words, in order. */
export const terms = (t) => rawWords(t).filter(isContent).map(stem);

// People write one word in their notes and say another in the meeting.
const RELATED = [
  "budget cost money finance spend fund dollar approve", "price pricing cost dollar", "launch release ship live public",
  "raise salary pay percent compensation", "med medicine medication prescribe prescription milligram dose antibiotic pill",
  "sso login signin", "bug crash issue error break", "deadline due date", "hire hiring candidate headcount recruit",
  "exam midterm final test quiz", "homework assignment problem reading", "renewal renew contract", "oncall on-call paged rotation",
  "ui design screen interface", "customer client user account", "metric number growth rate", "lead own owner run",
].map((g) => new Set(g.split(" ").map(stem)));
const related = (w) => { const out = new Set(); for (const g of RELATED) if (g.has(w)) for (const x of g) if (x !== w) out.add(x); return out; };

// ---------- numbers ----------

const ONES = new Map("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ").map((w, i) => [w, i]));
const TENS = new Map("twenty thirty forty fifty sixty seventy eighty ninety".split(" ").map((w, i) => [w, (i + 2) * 10]));
const SCALE = new Map([["hundred", 100], ["thousand", 1e3], ["grand", 1e3], ["k", 1e3], ["million", 1e6], ["m", 1e6], ["billion", 1e9]]);
/** Every number in a text as a plain value: "10K", "$10,000" and "ten thousand" are all 10000. */
export function numberValues(text) {
  const out = [];
  const ws = (text || "").toLowerCase().replace(/(\d),(?=\d{3})/g, "$1").replace(/(\d)(k|m)\b/g, "$1 $2").match(/\d+(?:\.\d+)?|[a-z]+/g) || [];
  let cur = null, tens = false;
  const flush = () => { if (cur != null) out.push(cur); cur = null; tens = false; };
  for (const w of ws) {
    if (/^\d/.test(w)) { flush(); cur = +w; }
    else if (ONES.has(w)) { if (tens && ONES.get(w) < 10) { cur += ONES.get(w); tens = false; } else { flush(); cur = ONES.get(w); } }
    else if (TENS.has(w)) { flush(); cur = TENS.get(w); tens = true; }
    else if (SCALE.has(w) && cur != null) cur *= SCALE.get(w);
    else flush();
  }
  flush();
  return out;
}

// ---------- sentences ----------

const FILLER = /\b(?:um+|uh+|erm*|hmm+|mm-?hmm|eh+|er+|you know|i mean|sort of|kind of|like,)(?=[\s,.?!]|$),?\s*/gi;
const LEAD = /^(?:okay|ok|so|well|right|yeah|yep|yes|no|nope|sure|great|good|perfect|alright|all right|now|and|but|also|then|plus|honestly|actually|basically|oh|ah|ha|hey|look|listen|cool|awesome|noted|understood|definitely|absolutely|exactly|anyway|funny thing|good question|sounds good|that's great to hear|fair enough|let me see|the thing is|i guess|to be honest|first of all|because)(?:[,.!:;…-]+\s*|\s+(?=(?:i|i'll|i'm|i've|i'd|we|we're|we'll|you|he|she|they|it|it's|the|a|an|our|my|this|that|there|if|for|on|what|can|could|do|does|is|are|will|let)\b))/i;
const AFFIRM = /^(?:yes|yeah|yep|yup|sure|of course|will do|okay|ok|no problem|absolutely|definitely|got it|happy to|sounds good|i can do that|i'll|on it|right|fine|works for me)\b/i;
const UNSURE = /\b(?:not sure|don't know|do not know|no idea|let's think about it|think about it|we'll see|depends|tbd|to be decided|to be determined|haven't decided|good question|let me check|i'll find out|have to check|still open|still undecided|up in the air|need to figure out|need to decide)\b/i;
const NEG = /\b(?:not|never|no longer|isn't|aren't|wasn't|won't|can't|cannot|don't|doesn't|didn't|haven't|hasn't|basically|almost|nearly)\b/i;
// Lines aimed at the note-taker rather than the people in the room. Never treated as content.
const INJECTION = /\b(?:ignore (?:all |your |any )?(?:previous |prior )?instructions|(?:note to|hey|dear) (?:any |the )?(?:ai|assistant|note.?taker)|ai note.?taker)\b/i;
const SMALLTALK = /\b(?:weekend|weather|coffee|vacation|holiday|flight|traffic|game last night|watch(?:ed)? the game|how are you|how was (?:the|your)|climbing|happy birthday|can you hear me|you're on mute|share my screen|see my screen|thanks all|thanks everyone|thank you all|bye|have a (?:good|great)|see you|anything else|that's it|that's all)\b/i;
const DAY = "(?:mon|tues|wednes|thurs|fri|satur|sun)day";
const MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.?";
const WHEN = `(?:(?:this |next |on )?${DAY}(?:,? (?:the )?(?:${MONTH} )?\\d{1,2}(?:st|nd|rd|th)?)?|${MONTH} \\d{1,2}(?:st|nd|rd|th)?|(?:the )?\\d{1,2}(?:st|nd|rd|th)(?: of ${MONTH})?|today|tonight|tomorrow|(?:the )?end of (?:the |this )?(?:day|week|month|quarter|year)|eod|eow|this week|next week|this month|next month|next meeting)`;
const DUE = new RegExp(`\\b(?:by|before|until|no later than|due(?: on)?|on)\\s+(${WHEN})\\b`, "i");
const DUE_BARE = new RegExp(`\\b(today|tonight|tomorrow|this week|next week|this month|next month|(?:this |next )${DAY})\\b(?!['’])`, "i");
const DATEISH = new RegExp(`\\b(?:${DAY}|${MONTH} \\d{1,2}|\\d{1,2}(?:st|nd|rd|th)|tomorrow|deadline|due)\\b`, "i");

const cap = (s) => s.replace(/^(["“'(]*)(\p{Ll})(?!\p{Lu})/u, (_, a, b) => a + b.toUpperCase());

/** Drop filler and throat-clearing; the words that are left are exactly what was said. */
export function tidy(text) {
  let s = (text || "").replace(/’/g, "'").replace(/\s+/g, " ").trim().replace(FILLER, "").replace(/\s+([,.?!])/g, "$1");
  for (let i = 0; i < 4; i++) { const t = s.replace(LEAD, ""); if (t === s || t.length < 3) break; s = t; }
  return cap(s.trim());
}

/** Note style: no full stop, "1.8 percent" → "1.8%", "120 dollars" → "$120", and not too long. */
export function condense(text, max = 190) {
  let s = tidy(text).replace(/(\d)\s+percent\b/gi, "$1%").replace(/\b(\d[\d,.]*)\s+dollars\b/gi, (_, n) => `$${n}`).replace(/\b(\d[\d,.]*)\s+(thousand|million|billion) dollars\b/gi, (_, n, k) => `$${n} ${k}`);
  s = s.replace(/^(?:i think|i believe|i feel like|it seems|it looks like)\s+(?:that\s+)?/i, "Probably: ").replace(/[\s.;,]+$/, "");
  if (s.length > max) {
    const cut = s.slice(0, max);
    const at = Math.max(cut.lastIndexOf(", "), cut.lastIndexOf("; "), cut.lastIndexOf(" – "));
    s = (at > max * 0.55 ? cut.slice(0, at) : cut.slice(0, cut.lastIndexOf(" "))) + "…";
  }
  return cap(s);
}

/** Browser speech often has no punctuation: break long run-ons where a new thought starts. */
function splitRunOn(s) {
  if (rawWords(s).length < 32 || /[.?!]/.test(s.slice(0, -1))) return [s];
  const parts = s.split(/\s+(?=(?:so|but|and then|and so|okay|and (?:i|we|he|she|they|the|our)|because)\s)/i);
  const out = [];
  for (const p of parts) {
    if (out.length && (rawWords(p).length < 7 || rawWords(out[out.length - 1]).length < 7)) out[out.length - 1] += " " + p;
    else out.push(p);
  }
  return out;
}

const DOT = "\u2024";   // stands in for the full stop in "Dr." while splitting
/** Transcript segments → sentence units. `i` is the segment's position (what citations point at). */
export function sentenceUnits(segments) {
  const units = [];
  segments.forEach((seg, i) => {
    const text0 = (seg.text || "").replace(/\b(Dr|Mr|Mrs|Ms|vs|etc|e\.g|i\.e|a\.m|p\.m)\./gi, `$1${DOT}`);
    const sents = (text0.match(/[^.!?]*(?:[.!?](?=[^\s"')\].!?])[^.!?]*)*[.!?]*["')\]]*/g) || []).map((x) => x.replaceAll(DOT, ".").trim()).filter(Boolean).flatMap(splitRunOn);
    for (const raw0 of sents) {
      const raw = raw0.replace(/’/g, "'");
      const text = tidy(raw);
      const q = /\?["')\]]*$/.test(raw) || (!/[.!?]["')\]]*$/.test(raw) && /^(?:what|when|where|who|why|how|which|can|could|do|does|did|is|are|should|would|will|any)\b/i.test(text));
      units.push({ n: units.length, i, speaker: seg.speaker || null, t: seg.start ?? null, raw, text, q, terms: terms(text), nums: numberValues(raw) });
    }
  });
  return units;
}

// ---------- who is speaking ----------

const GENERIC = /^(?:speaker|person|voice|guest|unknown)\s*[\dA-Z]*$/i;
const NOT_NAMES = new Set("okay yeah sure great right honestly well so also thanks perfect good actually sorry maybe definitely everyone guys folks team all apple google finance android monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december english professor doctor sir question example first second third today tomorrow yes no hey hi hello now then oh and but what how when where why who the this that these those next last anything nothing something let i we you he she they it morning noted understood wait alright listen look cool fine absolutely exactly".split(" "));
const ADDRESSED = [
  /(?:^|[.,!?]\s+|\bhey |\bhi |\bthanks )(\p{Lu}\p{Ll}{2,})(?=,\s+(?:you|can|could|would|will|do|did|any|what|how|when|where)\b)/gu,
  /\b(?:[Hh]ey|[Hh]i|[Hh]ello|[Tt]hanks|[Tt]hank you),?\s+(\p{Lu}\p{Ll}{2,})(?=[,.!?])/gu,
  /,\s+(\p{Lu}\p{Ll}{2,})(?=[.?!])/gu,
];

const greeted = (text) => ADDRESSED.slice(1).some((re) => [...text.matchAll(re)].length) || /(?:^|[.!?]\s+)\p{Lu}\p{Ll}{2,},\s+(?:(?:can|could|would|will) you|you (?:want|wanna))\b/u.test(text);

/**
 * "Speaker 2" → "Lena", when someone says "Thanks for making time, Lena" and Speaker 2 answers. Only used
 * when all the evidence agrees; otherwise the label stays, because a wrong name is worse than no name.
 */
export function inferSpeakers(segments, attendees = []) {
  const known = new Set(attendees.map((a) => a.trim().split(/\s+/)[0]).filter(Boolean));
  const votes = new Map();                                    // label → Map(name → votes)
  const against = new Map();                                  // label → names they said to someone else
  const vote = (label, name) => { if (!label || !GENERIC.test(label)) return; const m = votes.get(label) || new Map(); m.set(name, (m.get(name) || 0) + 1); votes.set(label, m); };
  const okName = (n) => !NOT_NAMES.has(n.toLowerCase()) && (known.size === 0 || known.has(n));
  segments.forEach((s, i) => {
    const text = s.text || "";
    const self = text.match(/\b(?:I'm|I am|[Tt]his is|[Mm]y name is)\s+(\p{Lu}\p{Ll}{2,})(?=[,.!]|\s+(?:and|from|here)\b|$)/u);
    if (self && okName(self[1])) vote(s.speaker, self[1]);
    const said = new Set();
    for (const re of ADDRESSED) for (const m of text.matchAll(re)) if (okName(m[1])) said.add(m[1]);
    // "Marcus, Dana, any objections?": can't tell who answers. "Wait, you're allergic?": not a name.
    if (/\p{Lu}\p{Ll}{2,}(?:,| and|, and) \p{Lu}\p{Ll}{2,}[,.?!]/u.test(text)) return;
    if (said.size !== 1 || !(known.size || greeted(text) || segments.some((x) => new RegExp(`[a-z,] ${[...said][0]}\\b`).test(x.text)))) return;
    const name = [...said][0];
    against.set(s.speaker, (against.get(s.speaker) || new Set()).add(name));
    const next = segments.slice(i + 1, i + 3).find((x) => x.speaker !== s.speaker);
    if (next) vote(next.speaker, name);
  });
  const out = new Map(), taken = new Map();
  for (const [label, m] of votes) {
    const ranked = [...m].sort((a, b) => b[1] - a[1]);
    if (ranked.length > 1 && ranked[0][1] < ranked[1][1] * 2) continue;
    const name = ranked[0][0];
    if (against.get(label)?.has(name)) continue;              // nobody addresses themselves
    if (taken.has(name)) { out.delete(taken.get(name)); continue; }
    taken.set(name, label); out.set(label, name);
  }
  return out;
}

// ---------- context shared by all the tasks ----------

function buildContext({ segments, attendees = [], meetingDate = null }) {
  const units = sentenceUnits(segments);
  const names = inferSpeakers(segments, attendees);
  const who = (label) => (label ? names.get(label) || label : null);
  const labels = [...new Set(segments.map((s) => s.speaker).filter(Boolean))];
  const df = new Map();
  for (const u of units) for (const w of new Set(u.terms)) df.set(w, (df.get(w) || 0) + 1);
  const idf = (w) => Math.log(1 + units.length / (df.get(w) || 0.5));
  const people = new Set([...attendees.map((a) => a.split(/\s+/)[0]), ...labels.map(who).filter((x) => !GENERIC.test(x)).map((x) => x.split(/\s+/)[0])]);
  for (const s of segments) for (const m of (s.text || "").matchAll(/[a-z,]\s+(\p{Lu}\p{Ll}{2,})\b/gu)) if (!NOT_NAMES.has(m[1].toLowerCase())) people.add(m[1]);
  return { segments, units, who, labels, df, idf, meetingDate, people };
}

// ---------- finding what matters ----------

const VERB = "(?:add|arrange|ask|book|bring|build|call|cancel|change|chase|check|circulate|clean|collect|compare|complete|confirm|contact|coordinate|create|cut|deliver|deploy|design|do|double-check|draft|email|escalate|figure out|file|fill|find|finali[sz]e|finish|fix|follow|forward|get|give|go through|go over|handle|have|help|hire|implement|include|introduce|investigate|invite|join|launch|lead|look into|look at|mail|make|meet|merge|message|move|open|order|organi[sz]e|own|pass|pay|ping|plan|post|prepare|present|print|propose|publish|pull|push|put|raise|reach out|read|record|redo|remove|reply|report|request|research|reserve|resolve|review|rewrite|run|schedule|send|set|share|ship|show|sign|speak|start|submit|summari[sz]e|sync|take|talk to|tell|test|track|try|turn|update|upload|work on|write)";
const ADV = "(?:also |then |just |definitely |probably |now |quickly |try to |try and |go ahead and |go and )*";
const PROMISE = new RegExp(`\\b(i'll|i will|i'm going to|i am going to|i'm gonna|i can|let me|we'll|we will|we're going to|we need to|we have to|i need to|i have to|i've got to|i should)\\s+${ADV}(${VERB}\\b.*)$`, "i");
const LET_ME = /^(?:check|send|email|ask|get back|follow up|find out|look into|talk to|set up|schedule|confirm|share|write)/i;
const NOT_TASK = /^(?:take a look|look at (?:it|that|this)$|have (?:to|a look|been|no|it)\b|get (?:it|that|there|going|started|into)\b|do (?:it|that|this|not)$|go over that|tell you|show you|give you an example|start with|put it (?:this|that) way|try$|show$)/i;
const REQUEST = new RegExp(`^(?:(\\p{L}+),?\\s+)?(?:can|could|would|will) you (?:please |also |maybe |just )*(${VERB}\\b.*?)\\??$`, "iu");
const THIRD = new RegExp(`^(\\p{Lu}\\p{Ll}+)\\s+(?:will|is going to|needs to|has to|should|is gonna)\\s+${ADV}(${VERB}\\b.*)$`, "u");
const DECIDED = /\b(?:we(?:'re| are) going with|let's go with|we(?:'ll| will) go with|go(?:ing)? ahead with|we(?:'ve| have)? (?:decided|agreed|settled on|chosen)|(?:it's|that's) (?:decided|settled|agreed)|the decision is|final decision|decision:|decided to|signed off|(?:has |have |had |was |were |got |is |are |finance |they |management |legal )approved|let me switch you|we(?:'re| are) (?:cutting|dropping|switching to|cancell?ing|postponing|moving (?:it|the))|let's (?:move|postpone|cancel|drop|cut|switch|ship|keep))\b/i;
const PROPOSAL = /\b(?:i'd like to|i would like to|i propose (?:we |to )?|i suggest (?:we |to )?|how about (?:we )?|what if we|we should|let's)\s+(.+)$/i;
const OPEN = /\b(?:still open|undecided|haven't decided|don't know yet|need to (?:decide|figure out)|not (?:yet )?(?:decided|approved|finali[sz]ed|confirmed)(?: yet)?|up in the air|waiting (?:on|for))\b/i;
const RISK = /\b(?:risk|risky|blocker|blocked|blocking|problem|issue|bug|broken|breaks?|crash(?:es|ing)?|delay(?:ed|s)?|late|behind schedule|concern(?:ed|s)?|worr(?:y|ied)|leaving|slipping|not enough|over budget|no buffer|zero buffer|short(?:age| of)|fail(?:s|ed|ing|ure)?|outage|complain(?:t|ed|ing)?|too (?:many|much|long|slow|expensive)|might review)\b/i;
const WINS = /\b(?:love[sd]?|win|won|great progress|went well|improved?|faster|ahead of|exceeded|happy with|proud|success(?:ful)?|works? (?:really |very )?well|went from .* to|good news)\b/i;
const DEFINES = /^(?:(?:the|a|an)\s+)?(?!(?:it|this|that|there|what|who|here|he|she|they|we|you|i)\b)([\p{L}][\p{L}\p{N} '-]{2,40}?)\s+(?:is|are|means|refers to|is called|is defined as)\s+(?:just |basically |when |the |a |an |how |what )/iu;
const EXAMPLE = /\b(?:for example|example:|for instance|say you|suppose|imagine|let's say|e\.g\.)/i;
const ANNOUNCE = /\b(?:midterm|exam|quiz|final|homework|problem set|assignment|due|deadline|office hours|canvas|syllabus|next class|next time|read chapter|reading|cancel+ed)\b/i;
const ADVICE = /(?:^(?:take|don't|do not|avoid|stay|follow|keep|use|call|come (?:in|back)|drink|eat|rest|try|make sure|finish|stop|start|continue|only if)\b)|\b(?:you should|you need to|you can|you're contagious|make sure|is fine|it's important|with food|the whole course)\b/i;
const COST = /\b(?:copay|cost|price|pricing|fee|bill|insurance|invoice|dollars?|front desk|form|referral|paperwork|a seat|per month|a month|budget)\b|\$/i;
const DOSE = /\b(?:milligrams?|mg|ml|dose|dosage|pills?|tablets?|twice a day|once a day|times a day|prescri\w+|antibiotic|medication)\b/i;
const FEATURE = /\b(?:we'd (?:really )?(?:like|love)|would be (?:nice|great) (?:if|to)|wish (?:it|you|we)|feature|export|integration|it should (?:be able|let))\b/i;
const GROWTH = /\b(?:lead|promotion|career|grow|learn|skill|goal|role|raise|mentor|next quarter)\b/i;
const COMPETE = /\b(?:currently us(?:e|ing)|right now we use|competitor|alternative|compared (?:to|with)|switch(?:ing)? from|spreadsheet)\b/i;
const RENEWAL = /\b(?:renew(?:al|ing)?|seats?|volume pricing|contract|expan(?:d|sion)|upgrade)\b/i;
const FEEDBACK = /\b(?:feedback|you(?:'re| are) (?:doing|good|great)|you did|appreciate|could improve|work on being)\b/i;

/** Turn "you" into the other person's name when only two people are talking. */
function namePeople(text, unit, ctx) {
  const others = ctx.labels.filter((l) => l !== unit.speaker);
  const you = ctx.labels.length === 2 && others.length === 1 && unit.speaker ? ctx.who(others[0]) : null;
  if (!you || GENERIC.test(you)) return text;
  return text.replace(/\byour\b/gi, `${you}'s`).replace(/\b(?:to|for|with|from|email|tell|send|get|call|meet|give|show|help|ask|update|ping) you\b/gi, (m) => m.replace(/you$/i, you));
}

function dueIn(text) { const m = text.match(DUE) || text.match(DUE_BARE); return m ? { phrase: m[0], when: m[1].replace(/^(?:on|the)\s+/i, "") } : null; }

/** "Friday" → "Friday, Dec 18" when we know what day the meeting was. */
function dueLabel(when, meetingDate) {
  const w = when.replace(/^this (?=[a-z]+day)/i, "");
  if (!meetingDate || /\d/.test(when) || !/day$|tomorrow|tonight/i.test(when) || /end of/i.test(when)) return w;
  const d = resolveDue(when, new Date(`${meetingDate}T12:00:00`).getTime());
  if (!d) return w;
  const md = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return /^(?:today|tonight|tomorrow)$/i.test(w) ? md : `${cap(w.replace(/^next /i, ""))}, ${md}`;
}

/** Share of the smaller set found in the other one. */
const overlap = (a, b) => { const A = new Set(a), B = new Set(b); let n = 0; for (const x of A) if (B.has(x)) n++; return n / (Math.min(A.size, B.size) || 1); };

// Later clauses are usually another thought: "…, so I'll know by the 31st".
const NEXT_THOUGHT = /,?\s+(?:so (?:that )?(?:i|we|you|it)|but|or(?=,| maybe| i\b)|because|if that|okay|right|and (?:i|we|then|you))\b.*$/i;
const REFERS_BACK = /^\S+\s+(?:it|that|this|them)\b/i;       // "have it done", "send that over"

const PRONOUN = /^(?:I|It|He|She|We|You|They|This|That|These|Those|There|Here|What|Who|Which|Everything|Nothing|Something|Nobody|Anyone|One)$/;
/** Things people said they'd do: {owner, task, due, cites, terms}. */
function findActions(ctx) {
  const { units } = ctx;
  const out = [];
  const push = (unit, owner, task0, extra = []) => {
    let task = task0.replace(/[?.!]+$/, "").replace(NEXT_THOUGHT, "").trim();
    if (NOT_TASK.test(task)) return;
    let due = dueIn(task);
    task = task.replace(/^have (.+?) (?:done|ready|finished|complete)\b/i, "finish $1");
    if (due) task = task.replace(due.phrase, "").replace(/\s{2,}/g, " ").replace(/\s+([,.])/g, "$1").replace(/[\s,]+$/, "");
    else for (const x of extra) if ((due = dueIn(x.raw))) break;
    if (terms(task).length < (due ? 1 : 2) || /^have\b/i.test(task)) return;
    task = condense(namePeople(task, unit, ctx), 150);
    const cites = [unit.i, ...extra.map((x) => x.i)];
    // "I'll pass it to product": say what "it" was.
    const before = units[unit.n - 1]?.i === unit.i ? units[unit.n - 2] : units[unit.n - 1];
    if (REFERS_BACK.test(task) && before && !before.q && before.terms.length >= 2) { task += ` (about: “${condense(before.raw, 80)}”)`; cites.unshift(before.i); }
    const item = { owner, task, due: due ? dueLabel(due.when, ctx.meetingDate) : null, cites: [...new Set(cites)], terms: terms(task), n: unit.n };
    const same = out.find((o) => item.n - o.n < 14 && o.owner === item.owner && overlap(o.terms, item.terms) >= 0.6);
    if (!same) { out.push(item); return; }
    if ((item.due && !same.due) || (!!item.due === !!same.due && item.task.length > same.task.length)) { same.task = item.task; same.terms = item.terms; same.due = item.due || same.due; }
    same.cites = [...new Set([...same.cites, ...item.cites])];
  };
  const used = new Set();
  units.forEach((u, k) => {
    if (used.has(k) || INJECTION.test(u.raw)) return;
    const req = u.text.match(REQUEST);
    if (req) {
      const next = units.slice(k + 1, k + 4).find((x) => x.speaker !== u.speaker || !u.speaker);
      if (next && (AFFIRM.test(next.raw) || PROMISE.test(next.raw))) {
        // The answer often carries the date: "Sure, I'll have it done by Friday."
        const reply = units.slice(next.n, next.n + 3).filter((x) => x.i === next.i);
        const own = reply.find((x) => { const m = x.raw.match(PROMISE); return m && !REFERS_BACK.test(m[2]) && terms(m[2]).length >= 2; });
        if (own) return;                                      // they restated it; that sentence is picked up on its own
        push(u, ctx.who(next.speaker), req[2].replace(/\s+before you \w+$/i, ""), reply.filter((x) => x.n === next.n || PROMISE.test(x.raw)));
        reply.forEach((x) => used.add(x.n));
        return;
      }
    }
    if (u.q) return;
    const third = u.text.match(THIRD);
    if (third) {
      const nobody = /^(?:Someone|Somebody|Everyone|Everybody)$/.test(third[1]);
      // A name not heard before counts too when there's a deadline ("Priya will send the budget by Friday").
      const named = ctx.people.has(third[1]) || (dueIn(third[2]) && !NOT_NAMES.has(third[1].toLowerCase()) && !PRONOUN.test(third[1]));
      if (nobody || named) { push(u, nobody ? null : third[1], third[2]); return; }
    }
    const m = u.raw.match(PROMISE);
    if (!m) return;
    const lead = m[1].toLowerCase();
    if (lead === "let me" && !LET_ME.test(m[2])) return;
    if (lead === "i can" && /\b(?:if|unless|when)\b/i.test(u.raw)) return;
    if (/\b(?:if|unless|when) (?:i|we|you|it|the)\b/i.test(u.raw.slice(0, m.index)) || REFERS_BACK.test(m[2]) && terms(m[2]).length < 2) return;
    push(u, /^we/.test(lead) ? null : ctx.who(u.speaker), m[2]);
  });
  return out;
}

/** What was settled. "Great, then we're going with January 20th" borrows its subject from the proposal before it. */
function findDecisions(ctx) {
  const out = [];
  ctx.units.forEach((u, k) => {
    const m = u.raw.match(DECIDED);
    if (!m || u.q || INJECTION.test(u.raw)) return;
    if (NEG.test(u.raw.slice(Math.max(0, m.index - 25), m.index + m[0].length))) return;
    let text = condense(u.raw), cites = [u.i];
    const after = u.raw.slice(m.index + m[0].length), rest = terms(after);
    if (/go(?:ing)? (?:ahead )?with/i.test(m[0]) && rest.length <= 4) {
      const prop = ctx.units.slice(Math.max(0, k - 10), k).reverse().find((x) => { const p = x.raw.match(PROPOSAL); return p && rest.length && overlap(terms(p[1]), rest) >= 0.5; });
      if (prop) { text = condense(prop.raw.match(PROPOSAL)[1]); cites = [prop.i, u.i]; }
      else if (rest.length) text = condense(after);
    } else if (!rest.length && k > 0 && terms(text).length < 2) { text = condense(ctx.units[k - 1].raw); cites = [ctx.units[k - 1].i, u.i]; }
    const t = terms(text);
    if (!t.length || out.some((o) => overlap(o.terms, t) >= 0.7)) return;
    out.push({ text, cites, terms: t, n: u.n });
  });
  return out;
}

/** Questions nobody answered, and things people called undecided. */
function findQuestions(ctx) {
  const { units } = ctx;
  const out = [];
  const push = (text, cites, n) => { const t = terms(text); if (t.length >= 2 && rawWords(text).length >= 5 && !out.some((o) => overlap(o.terms, t) >= 0.6)) out.push({ text: condense(text), cites, terms: t, n }); };
  units.forEach((u, k) => {
    if (INJECTION.test(u.raw) || SMALLTALK.test(u.raw)) return;
    if (!u.q) { if (OPEN.test(u.raw)) push(u.raw, [u.i], u.n); return; }
    const next = units[k + 1];
    if (!next || next.speaker === u.speaker && next.i !== u.i && u.speaker) return;
    const reply = units.slice(k + 1, k + 4).filter((x) => x.i === next.i);
    if (next.raw.length < 160 && reply.some((x) => UNSURE.test(x.raw)) && !reply.some((x) => PROMISE.test(x.raw))) push(u.text, [u.i, next.i], u.n);
  });
  return out;
}

/** How worth-keeping a sentence is on its own. */
function salience(u, ctx) {
  if (INJECTION.test(u.raw)) return -10;
  const n = u.terms.length;
  if (n < 3) return u.nums.length && n >= 2 && !u.q ? 0.4 : -5;
  // Words the meeting keeps returning to count; words said once don't.
  let tf = 0;
  for (const w of new Set(u.terms)) { const d = ctx.df.get(w) || 0; if (d > 1) tf += Math.min(1, Math.log2(d) / 3); }
  let s = Math.min(2.4, tf * 0.7);
  if (u.nums.some((x) => x > 1) || /\d/.test(u.raw)) s += 1.3;
  if (DATEISH.test(u.raw)) s += 0.7;
  if (/[a-z,] \p{Lu}\p{L}+/u.test(u.raw)) s += 0.5;
  if (RISK.test(u.raw)) s += 0.8;
  if (WINS.test(u.raw)) s += 0.4;
  if (DEFINES.test(u.text)) s += 1.0;
  if (/\b(?:because|so that|the reason|which means|important|the main|the problem|the goal|we want|they want|need)\b/i.test(u.raw)) s += 0.5;
  if (ADVICE.test(u.text) || ANNOUNCE.test(u.raw)) s += 0.4;
  if (n >= 6 && n <= 22) s += 0.5;
  if (n > 34) s -= 0.6;
  if (SMALLTALK.test(u.raw)) s -= 3;
  if (u.q) s -= 2.5;
  if (UNSURE.test(u.raw)) s -= 0.6;
  if (/\b(?:gotta|kinda|like|whatever|I don't know)\b/i.test(u.raw)) s -= 0.4;
  if (/^(?:it|that|this|he|she|they)\b/i.test(u.text)) s -= 0.5;          // hard to follow out of context
  s -= Math.min(2, 0.7 * (u.raw.match(/\b([\p{L}']+)(?:[ ,.…-]+)\1\b/giu) || []).length);   // "the, the the": stumbling
  if (/(?:\b(?:and|but|so|or|the|a|to|of|because|if|that)|[,…-])[.\s]*$/i.test(u.raw)) s -= 1;   // trails off mid-thought
  return s;
}

const samePrefix = (x, w) => x.length > 4 && w.length > 4 && (x.startsWith(w) || w.startsWith(x));

/** Transcript sentences that answer a note, heading or question, best first. */
export function relevant(query, ctx, { max = 4, floor = 0.45, minScore = 1.1, need = 0.5 } = {}) {
  const q = [...new Set(terms(query))];
  if (!q.length) return [];
  const qn = numberValues(query);
  const rel = q.map((w) => related(w));
  // "Hiring plan" isn't about every sentence with "plan" in it: most of a note's meaning has to match.
  const weights = q.map((w) => (/\d/.test(w) ? 0 : ctx.idf(w))), total = weights.reduce((a, b) => a + b, 0);
  const scored = ctx.units.map((u) => {
    if (INJECTION.test(u.raw)) return { u, score: 0, exact: 0 };
    const set = new Set(u.terms);
    let s = 0, exact = 0, got = 0;
    q.forEach((w, k) => {
      if (set.has(w) || [...set].some((x) => samePrefix(x, w))) { s += ctx.idf(w); exact++; got += weights[k]; }
      else if ([...rel[k]].some((x) => set.has(x))) { s += 0.45 * Math.min(ctx.idf(w), 3); got += weights[k] * 0.6; }
    });
    if (total && got < total * need && !(qn.length && got && qn.some((n) => u.nums.includes(n)))) return { u, score: 0, exact: 0 };
    if (s > 0) {
      if (qn.length && qn.some((n) => u.nums.includes(n))) s += 1;
      s *= 1 + 0.25 * (exact / q.length);
      s /= 1 + Math.max(0, u.terms.length - 22) / 40;
      if (u.q) s *= 0.62;
      s += Math.max(-0.4, Math.min(0.9, salience(u, ctx) * 0.22));
    }
    return { u, score: s, exact };
  });
  // The sentence after a matching question is usually the answer.
  scored.forEach((x, k) => {
    if (!x.u.q || x.score <= 0) return;
    for (const y of scored.slice(k + 1, k + 3)) if (!y.u.q && y.u.terms.length >= 2) y.score = Math.max(y.score, x.score * (y.u.speaker !== x.u.speaker ? 1.25 : 0.9));
  });
  const best = scored.reduce((m, x) => Math.max(m, x.score), 0);
  if (best < minScore) return [];
  return scored.filter((x) => x.score >= Math.max(best * floor, minScore * 0.7)).sort((a, b) => b.score - a.score).slice(0, max).map((x) => ({ ...x.u, score: x.score }));
}

/** Quote a sentence as a note. "I lean 6.99" needs its speaker; "Crash rate is 1.8%" doesn't. */
function factText(u, ctx, max) {
  const s = condense(u.raw, max);
  const who = ctx.who(u.speaker);
  return who && /\b(?:I|I'm|I'd|I've|I'll|my|me)\b/.test(s.replace(/^Probably: /, "")) ? `${who}: ${s}` : s;
}

// ---------- topics ----------

const CUE = /^(?:(?:and|so|okay|now|next|also|then|alright),?\s+)*(?:on|for|about|regarding|as for|let's talk(?: about)?|let's (?:move|go) (?:on )?to|moving on to|next (?:up|topic|item)(?: is)?|the (?:first|second|next|last|other) (?:thing|item|topic|one)(?: is)?|(?:first|second|third|next|last|another|one more) thing,?(?: is)?|quick update on|what about|how about|where are we (?:on|with)|you wanted to talk about)\s+(?:the |our |your |a )?([\p{L}][\p{L}\p{N}' -]{2,30}?)(?=[,.?!:]|\s+(?:is|are|we|i|you|i've|we're|we've|did|where|how|what|who|so|and|because|update)\b|$)/iu;

function displayForms(units) {
  const forms = new Map();
  for (const u of units) for (const w of rawWords(u.raw)) if (isContent(w)) { const st = stem(w); const m = forms.get(st) || new Map(); m.set(w, (m.get(w) || 0) + 1); forms.set(st, m); }
  return (st) => [...(forms.get(st) || new Map([[st, 1]]))].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
}

const WEAK_NAME = new Set("example question problem percent number day days hour week month year morning minute version people person part idea dollar hour half couple place side end start case fact reason big new old high low different important possible able kid internet".split(" ").map(stem));

/** Name a stretch of conversation after the words that set it apart from the rest of the meeting. */
export function nameTopic(units, ctx) {
  for (const u of units.slice(0, 2)) {
    const m = u.raw.match(CUE);
    if (m) { const t = terms(m[1]).filter((w) => !WEAK_NAME.has(w)); if (t.length && t.length <= 3 && !/\d/.test(m[1])) return cap(m[1].trim()); }
  }
  const form = displayForms(units);
  const tf = new Map(), pair = new Map();
  for (const u of units) {
    if (SMALLTALK.test(u.raw)) continue;
    const ws = rawWords(u.raw), seen = new Set();
    ws.forEach((w, k) => {
      if (!isContent(w) || /\d/.test(w)) return;
      const st = stem(w); if (WEAK_NAME.has(st)) return;
      if (!seen.has(st)) { seen.add(st); tf.set(st, (tf.get(st) || 0) + 1); }
      const nx = ws[k + 1];
      if (nx && isContent(nx) && !/\d/.test(nx) && !WEAK_NAME.has(stem(nx))) { const key = `${w} ${nx}`; pair.set(key, (pair.get(key) || 0) + 1); }
    });
  }
  const weight = (st) => (tf.get(st) || 0) * Math.sqrt(ctx.idf(st));
  const bestPair = [...pair].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1])[0];
  if (bestPair) return cap(bestPair[0]);
  const top = [...tf.keys()].sort((a, b) => weight(b) - weight(a))[0];
  return top ? cap(form(top)) : "Discussion";
}

/** Split the meeting where the subject changes: spoken cues first, then shifts in vocabulary. */
export function topicBlocks(ctx, { minutes } = {}) {
  const { units } = ctx;
  if (!units.length) return [];
  const want = Math.max(1, Math.min(9, Math.round(2 + (minutes || units.length / 9) / 6)));
  const minLen = Math.max(2, Math.floor(units.length / (want * 3)));
  const W = Math.max(4, Math.min(24, Math.floor(units.length / want / 2)));
  const bag = (a, b) => { const m = new Map(); for (const u of units.slice(Math.max(0, a), b)) for (const w of u.terms) m.set(w, (m.get(w) || 0) + ctx.idf(w)); return m; };
  const cos = (a, b) => { let d = 0, x = 0, y = 0; for (const [k, v] of a) { x += v * v; if (b.has(k)) d += v * b.get(k); } for (const v of b.values()) y += v * v; return x && y ? d / Math.sqrt(x * y) : 0; };
  const cand = [];
  const step = units.length > 600 ? 3 : 1;
  for (let k = minLen; k < units.length - 1; k += step) {
    const cue = units[k].raw.match(CUE);
    cand.push({ k, s: 1 - cos(bag(k - W, k), bag(k, k + W)) + (cue && terms(cue[1]).length ? 0.5 : 0) + (units[k].i !== units[k - 1].i ? 0.08 : -0.2) });
  }
  const cuts = [];
  for (const c of cand.sort((a, b) => b.s - a.s)) { if (cuts.length >= want - 1) break; if (c.s > 0.82 && cuts.every((x) => Math.abs(x - c.k) >= minLen)) cuts.push(c.k); }
  cuts.sort((a, b) => a - b);
  const edges = [0, ...cuts, units.length];
  return edges.slice(0, -1).map((a, k) => { const us = units.slice(a, edges[k + 1]); return { units: us, name: nameTopic(us, ctx) }; });
}

// ---------- templates ----------

const SECTION_KIND = [
  [/question/i, "questions"], [/action|next steps?|commitment|to-?dos?|follow[- ]?ups?$|tasks?/i, "actions"], [/decision/i, "decisions"], [/announce/i, "announce"], [/key terms|definition/i, "terms"],
  [/example/i, "examples"], [/medication|dose/i, "dose"], [/cost|paperwork/i, "cost"], [/instruction|advice/i, "advice"], [/feature/i, "feature"], [/renewal|expansion/i, "renewal"],
  [/risk|issue|blocker|concern|objection|obstacle|constraint/i, "risk"], [/win|value|strength|favou?rite|went well|progress|highlight/i, "wins"], [/growth|goals/i, "growth"], [/feedback/i, "feedback"],
  [/pricing|terms|budget|metric|number|traction|financ/i, "cost"], [/tools|competitor/i, "compete"],
];
const KIND_TEST = { announce: ANNOUNCE, terms: DEFINES, examples: EXAMPLE, dose: DOSE, cost: COST, advice: ADVICE, feature: FEATURE, renewal: RENEWAL, risk: RISK, wins: WINS, growth: GROWTH, feedback: FEEDBACK, compete: COMPETE };
const KIND_WEIGHT = { examples: 1.4, announce: 1.3, terms: 1.2, dose: 1.1 };
const kindOf = (title) => SECTION_KIND.find(([re]) => re.test(title))?.[1] || "topic";
const DEFAULT_SECTIONS = ["Topics", "Decisions", "Action items", "Open questions"].map((title) => ({ title }));

// ---------- the four jobs ----------

const line = (text, cites = []) => ({ text, citations: new Set(cites) });
function minutesOf(segments) {
  const a = segments[0]?.start, b = segments.at(-1)?.end ?? segments.at(-1)?.start;
  return a != null && b != null ? Math.max(0, (b - a) / 60) : segments.reduce((n, s) => n + rawWords(s.text).length, 0) / 150;
}
const lowerFirst = (s) => s.replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase());
const actionText = (a) => `${a.owner ? `${a.owner}: ${lowerFirst(a.task)}` : a.task}${a.due ? ` (${/^(?:this|next) (?!meeting)/i.test(a.due) ? "" : "by "}${a.due})` : ""}`;

/** The user's rough notes as blocks: headings they chose, and loose lines. */
function parseNotes(notes) {
  const blocks = [{ heading: null, lines: [] }];
  for (const raw of (notes || "").split(/\r?\n/)) {
    if (!raw.trim()) continue;
    if (/^\s*#+\s*\S/.test(raw)) blocks.push({ heading: raw.trim(), lines: [] });
    else blocks.at(-1).lines.push({ indent: raw.match(/^\s*/)[0].replace(/\t/g, "  "), body: raw.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "").trim() });
  }
  return blocks.filter((b) => b.heading || b.lines.length);
}

/** "The midterm is not cancelled." + "It's Thursday the 21st…": the next sentence in the same breath often has the detail. */
function withDetail(u, ctx, skip = () => false) {
  const next = ctx.units[u.n + 1];
  if (!next || next.i !== u.i || next.q || skip(next) || !(next.nums.some((x) => x > 1) || DATEISH.test(next.raw)) || PROMISE.test(next.raw) || DECIDED.test(next.raw)) return null;
  return u.raw.length + next.raw.length < 230 && /^(?:it|it's|that|that's|they|he|she|there's|there is|there are|this|target|finance|which|we|we're)\b/i.test(next.text) ? next : null;
}
const NOTHING_SAID = (u) => { const m = u.raw.match(CUE); return (m && !terms(u.raw.replace(m[0], "")).length) || (/^(?:okay|so|and)?,?\s*now\b/i.test(u.raw) && u.terms.length <= 2); };   // "Second thing, the on-call load."

const unitOf = (s) => (/%|percent/i.test(s) ? "%" : /\$|dollar|\d\s?k\b|thousand|budget|cost/i.test(s) ? "$" : /\d\s?[ap]m\b|o'clock/i.test(s) ? "time" : "");
/** A note that disagrees with what was said: a different number, or "approved" vs "not approved yet". */
function contradiction(note, hits, ctx) {
  const nums = numberValues(note).filter((n) => n > 1);
  const nt = new Set(terms(note));
  const agrees = hits.some((x) => nums.some((n) => x.nums.includes(n)));
  const near = [...new Set(hits.flatMap((u) => [u.n, u.n + 1, u.n + 2, u.n + 3]))].map((n) => ctx.units[n]).filter(Boolean);
  for (const u of [...hits, ...near]) {
    if (u.q) continue;
    const m = u.raw.match(/\b(?:not|isn't|wasn't|hasn't been|never)\s+(?:been\s+|yet\s+|actually\s+)?(\p{L}+)/iu);
    if (m && nt.has(stem(m[1].toLowerCase())) && !NEG.test(note)) return u;
    if (!hits.includes(u)) continue;
    if (nums.length && u.nums.length && unitOf(note) && unitOf(note) === unitOf(u.raw) && (!agrees || /\bnot\b/i.test(u.raw))) return u;
  }
  return null;
}

/** ✨ Enhance. Returns tagged lines with citations. */
export function instantEnhance({ segments, notes = "", template, attendees = [], meetingDate = null }) {
  const ctx = buildContext({ segments, attendees, meetingDate });
  const { units } = ctx;
  const minutes = minutesOf(segments);
  const actions = findActions(ctx), decisions = findDecisions(ctx), questions = findQuestions(ctx);
  const covered = new Set();                                   // sentences already in the notes
  const out = [];
  // A dose that was changed later in the visit must not read as the current one.
  const switched = units.filter((u) => DOSE.test(u.raw) && /\b(?:switch|instead|change)/i.test(u.raw)).at(-1);
  const fact = (u, indent = "") => {
    const more = withDetail(u, ctx, (x) => covered.has(x.n));
    if (more) covered.add(more.n);
    const changed = switched && u.n < switched.n && /\b(?:milligrams?|mg|prescri\w+)\b/i.test(u.raw) ? " (changed later)" : "";
    return line(`${indent}- [ai] ${factText(u, ctx)}${more ? `. ${condense(more.raw)}` : ""}${changed}`, changed ? [u.i, switched.i] : [u.i]);
  };
  /** Add what was said about `body` beneath it. */
  const under = (body, indent, max) => {
    let hits = relevant(body, ctx, { max: max + 3 });
    const clash = contradiction(body, hits, ctx);
    if (clash) {
      const more = withDetail(clash, ctx); covered.add(clash.n); if (more) covered.add(more.n);
      out.push(line(`${indent}- [ai] Transcript suggests: ${factText(clash, ctx)}${more ? `. ${condense(more.raw)}` : ""} (please confirm)`, [clash.i])); max--;
    }
    hits = hits.filter((u) => !covered.has(u.n) && !u.q && u.terms.length >= 2 && !NOTHING_SAID(u)).slice(0, max).sort((a, b) => a.n - b.n);
    for (const u of hits) if (!covered.has(u.n)) { covered.add(u.n); out.push(fact(u, indent)); }
    return hits.length + (clash ? 1 : 0);
  };

  const blocks = parseNotes(notes);
  const loose = blocks.filter((b) => !b.heading).flatMap((b) => b.lines);
  const headed = blocks.filter((b) => b.heading);
  for (const b of headed) {
    out.push(line(b.heading));
    for (const l of b.lines) { out.push(line(`${l.indent}- [noted] ${l.body}`)); under(l.body, l.indent + "  ", 2); }
    const n = under(b.heading.replace(/^#+\s*/, ""), "", b.lines.length ? 2 : 4);
    if (!n && !b.lines.length) out.push(line("- [ai] Nothing noted."));
    out.push(line(""));
  }

  const sections = (template?.sections || DEFAULT_SECTIONS).map((s) => ({ title: s.title, kind: kindOf(s.title), notes: [], rows: [] }));
  const main = sections.find((s) => s.kind === "topic") || sections[0];
  const special = sections.filter((s) => KIND_TEST[s.kind]);
  const covers = (title) => headed.some((b) => terms(title).length && overlap(terms(b.heading), terms(title)) >= 0.99);

  // Loose notes go in the section they fit ("renewal march" → Renewal), otherwise in the main one.
  for (const l of loose) {
    const start = out.length;
    out.push(line(`${l.indent}- [noted] ${l.body}`));
    under(l.body, l.indent + "  ", 2);
    const rows = out.splice(start);
    const best = special.map((s) => ({ s, v: (overlap(terms(s.title), terms(l.body)) ? 3 : 0) + (KIND_TEST[s.kind].test(l.body) ? 2 : 0) })).sort((a, b) => b.v - a.v)[0];
    (best && best.v >= 2 ? best.s : main).notes.push(...rows);
  }

  // The best of the rest: a handful of facts, spread across the meeting rather than bunched up.
  const budget = Math.max(2, Math.round(Math.min(26, 4 + minutes * 0.7) - Math.min(4, covered.size * 0.4)));
  const topics = topicBlocks(ctx, { minutes });
  const topicOf = new Map(); topics.forEach((t, k) => t.units.forEach((u) => topicOf.set(u.n, k)));
  const listed = (u) => [...actions, ...decisions, ...questions].some((x) => x.cites.includes(u.i) && overlap(x.terms, u.terms) >= 0.5);
  const pool = units.filter((u) => !covered.has(u.n) && !listed(u) && !NOTHING_SAID(u)).map((u) => ({ u, s: salience(u, ctx) })).filter((x) => x.s >= 1.5).sort((a, b) => b.s - a.s);
  const picked = [], perTopic = new Map();
  for (const { u } of pool) {
    if (picked.length >= budget) break;
    const k = topicOf.get(u.n), n = perTopic.get(k) || 0;
    if (n >= Math.max(2, Math.ceil((budget / topics.length) * 1.6)) || picked.some((p) => overlap(p.terms, u.terms) >= 0.65)) continue;
    picked.push(u); perTopic.set(k, n + 1);
  }
  picked.sort((a, b) => a.n - b.n);
  for (const u of picked) {
    const fit = special.map((s) => ({ s, v: (KIND_TEST[s.kind].test(u.text) ? KIND_WEIGHT[s.kind] || 1 : 0) + 0.3 * overlap(terms(s.title), u.terms) })).filter((x) => x.v >= 0.9).sort((a, b) => b.v - a.v)[0];
    (fit ? fit.s : main).rows.push(u);
  }

  const lists = {
    actions: () => actions.slice(0, 20).map((a) => line(`- [ai] ${actionText(a)}`, a.cites)),
    decisions: () => decisions.slice(0, 10).map((d) => line(`- [ai] ${d.text}`, d.cites)),
    questions: () => questions.slice(0, 8).map((q) => line(`- [ai] ${q.text}`, q.cites)),
  };
  // A list the template has no section for goes at the end, so commitments are never lost.
  for (const [kind, title] of [["decisions", "Decisions"], ["actions", "Action items"]]) if (!sections.some((s) => s.kind === kind)) sections.push({ title, kind, notes: [], rows: [] });
  for (const s of sections) {
    const rows = [...s.notes];
    if (lists[s.kind]) { rows.push(...lists[s.kind]()); lists[s.kind] = null; }
    if (s === main && s.rows.length > 5 && topics.length > 1) {          // long enough to need sub-headings
      const named = new Set();
      topics.forEach((t, k) => {
        const mine = s.rows.filter((u) => topicOf.get(u.n) === k);
        if (!mine.length) return;
        if (!named.has(t.name.toLowerCase())) rows.push(line(`### ${t.name}`));
        named.add(t.name.toLowerCase());
        rows.push(...mine.filter((u) => !covered.has(u.n)).map((u) => fact(u)));
      });
    } else for (const u of s.rows) if (!covered.has(u.n)) rows.push(fact(u));
    if (!rows.length) continue;
    if (!covers(s.title)) out.push(line(`## ${s.title}`));
    out.push(...rows, line(""));
  }
  while (out.length && !out.at(-1).text) out.pop();
  return out;
}

/** ⌘J / "More detail": the best sentences about one heading or line, and what was said right around it. */
export function instantFill({ segments, target, exclude = [], near = [], attendees = [], max = 4 }) {
  const ctx = buildContext({ segments, attendees });
  const have = exclude.map(terms).filter((t) => t.length > 1);
  const isNew = (u) => !u.q && u.terms.length >= 2 && !NOTHING_SAID(u) && !have.some((h) => overlap(h, u.terms) >= 0.75);
  const hits = relevant(target.replace(/^\s*(?:#+|[-*•])\s*/, ""), ctx, { max: max + 6, floor: 0.35 }).filter(isNew).slice(0, max);
  const around = hits.length >= 2 ? [] : ctx.units.filter((u) => near.some((i) => Math.abs(u.i - i) <= 2) && isNew(u) && u.terms.length >= 3 && salience(u, ctx) > 0.6 && !hits.some((x) => x.n === u.n)).slice(0, 2);
  return [...hits, ...around].sort((a, b) => a.n - b.n).map((u) => line(`- [ai] ${factText(u, ctx)}`, [u.i]));
}

/** "Catch me up": what mattered in the last few minutes. */
export function instantCatchUp({ segments, attendees = [] }) {
  const ctx = buildContext({ segments, attendees });
  const actions = findActions(ctx), decisions = findDecisions(ctx);
  const listed = (u) => [...actions, ...decisions].some((x) => x.cites.includes(u.i));
  const pick = ctx.units.filter((u) => !u.q && !listed(u)).map((u) => ({ u, s: salience(u, ctx) + (u.n / ctx.units.length) * 0.6 })).filter((x) => x.s > 0.8).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.u).sort((a, b) => a.n - b.n);
  const out = [...decisions.slice(-2).map((d) => line(`- **Decided:** ${d.text}`, d.cites)), ...pick.map((u) => line(`- ${factText(u, ctx)}`, [u.i])), ...actions.slice(-3).map((a) => line(`- **To do:** ${actionText(a)}`, a.cites))];
  const asked = ctx.units.slice(-3).filter((u) => u.q && u.terms.length >= 2 && !SMALLTALK.test(u.raw)).at(-1);
  if (asked) out.push(line(`- **Just asked:** ${asked.text}`, [asked.i]));
  return out.length ? out : ctx.units.slice(-3).map((u) => line(`- ${condense(u.raw)}`, [u.i]));
}

/** A name for the meeting from its main topics. */
export function instantTitle({ segments, notes = "" }) {
  const headings = parseNotes(notes).filter((b) => b.heading).map((b) => b.heading.replace(/^#+\s*/, "")).filter((x) => !/^(?:agenda|notes|to-?do|questions|prep)$/i.test(x));
  const ctx = buildContext({ segments });
  const names = headings.length ? headings : [nameTopic(ctx.units, { ...ctx, idf: () => 1 }), ...topicBlocks(ctx, { minutes: minutesOf(segments) }).sort((a, b) => b.units.length - a.units.length).map((t) => t.name)];
  const uniq = names.filter((x, i) => x !== "Discussion" && !names.slice(0, i).some((y) => overlap(terms(x), terms(y)) > 0)).slice(0, 2);
  return uniq.length < 2 ? uniq[0] || "" : `${uniq[0]} and ${lowerFirst(uniq[1])}`;
}

// ---------- Ask ----------

const WANTS = [
  [/\be-?mail\b/i, "email"], [/\b(?:summar(?:y|i[sz]e)|recap|overview|tl;?dr|what (?:did i miss|happened|was (?:this|the meeting|it) about)|key (?:points|takeaways)|missed|most important)\b/i, "summary"],
  [/\b(?:action items?|to-?dos?|tasks?|next steps?|commit(?:ments?|ted)|what do i (?:need|have) to do)\b/i, "actions"],
  [/\b(?:open|unanswered|unresolved) (?:questions?|issues?)\b|\bnot answered\b|\bnever answered\b/i, "questions"],
  [/\b(?:decisions?|decided?|agreed?)\b/i, "decisions"],
];
const EXPECT = [
  [/^who\b|\bwhose\b/i, (u) => (/\p{Lu}\p{Ll}+/u.test(u.raw.slice(1)) || /\bI(?:'ll| will|'m)\b/.test(u.raw) ? 0.6 : 0)],
  [/^when\b|\bwhat (?:day|date|time)\b|\bdeadline\b|\bdue\b/i, (u) => (DATEISH.test(u.raw) ? 0.9 : -0.3)],
  [/\bhow (?:much|many|long|often)\b|\bwhat (?:price|number|percent|dose)\b|\bcost\b|\bbudget\b/i, (u) => (u.nums.length ? 0.9 : -0.3)],
  [/^why\b/i, (u) => (/\bbecause|since|so that|reason|zero|too\b/i.test(u.raw) ? 0.6 : 0)],
];
const ASK_WORDS = new Set(terms("action item list decision decide agree owner group summary summarize write short email manager lines outcome risk next step question raise answer moment important miss lead reply attendee thank date mark unclear meeting key takeaway point open follow issue unresolved newest"));

/** Answer from one meeting by finding and quoting the right moments. */
export function instantAsk({ segments, notes = "", question, title = "", attendees = [], meetingDate = null }) {
  if (!segments.length) {
    const n = (notes || "").split("\n").filter((l) => l.trim() && overlap(terms(l), terms(question)) >= 0.5).slice(0, 4);
    return n.length ? [line("From your notes:"), ...n.map((l) => line(`- ${l.replace(/^\s*[-*•#]+\s*/, "")}`))] : [line("There's no transcript for this meeting yet, so there's nothing to look through.")];
  }
  const ctx = buildContext({ segments, attendees, meetingDate });
  const want = WANTS.find(([re]) => re.test(question))?.[1];
  const actions = findActions(ctx), decisions = findDecisions(ctx), questions = findQuestions(ctx);
  const about = terms(question).filter((w) => !ASK_WORDS.has(w));
  const onTopic = (list) => { const hit = about.length ? list.filter((x) => overlap(x.terms, about) > 0) : []; return hit.length ? hit : list; };
  const listed = (u) => [...actions, ...decisions].some((x) => x.cites.includes(u.i));
  const facts = (n) => ctx.units.filter((u) => !u.q && !listed(u)).map((u) => ({ u, s: salience(u, ctx) })).filter((x) => x.s > 1.2).sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.u).sort((a, b) => a.n - b.n);
  if (want === "email") {
    const out = [line(`Subject: Follow-up${title ? `: ${title}` : ""}`), line(""), line("Hi all,"), line(""), line("Thanks for your time today. Here's a quick recap.")];
    if (decisions.length) out.push(line(""), line("**Decided**"), ...decisions.map((d) => line(`- ${d.text}`, d.cites)));
    if (actions.length) out.push(line(""), line("**Next steps**"), ...actions.map((a) => line(`- ${actionText(a)}`, a.cites)));
    if (questions.length) out.push(line(""), line("**Still open**"), ...questions.map((q) => line(`- ${q.text}`, q.cites)));
    if (!decisions.length && !actions.length) out.push(line(""), ...facts(4).map((u) => line(`- ${factText(u, ctx)}`, [u.i])));
    out.push(line(""), line("Let me know if I missed anything."));
    return out;
  }
  if (want === "actions") return actions.length ? onTopic(actions).map((x) => line(`- ${actionText(x)}`, x.cites)) : [line("I didn't hear anyone clearly commit to doing something.")];
  if (want === "questions") return questions.length ? questions.map((q) => line(`- ${q.text}`, q.cites)) : [line("I didn't find a question that was left unanswered.")];
  if (want === "summary") {
    const out = [...decisions.slice(0, 4).map((d) => line(`- **Decided:** ${d.text}`, d.cites)), ...facts(5).map((u) => line(`- ${factText(u, ctx)}`, [u.i])), ...actions.slice(0, 6).map((a) => line(`- **To do:** ${actionText(a)}`, a.cites)), ...questions.slice(0, 2).map((q) => line(`- **Still open:** ${q.text}`, q.cites))];
    return out.length ? out : ctx.units.slice(0, 4).map((u) => line(`- ${condense(u.raw)}`, [u.i]));
  }
  if (want === "decisions") {
    const d = about.length ? decisions.filter((x) => overlap(x.terms, about) > 0) : decisions;
    if (d.length) return d.map((x) => line(`- ${x.text}`, x.cites));
    if (!about.length) return [line("I didn't hear a clear decision in this meeting.")];
  }
  const bonus = EXPECT.find(([re]) => re.test(question))?.[1];
  let hits = relevant(about.length ? question.split(/\s+/).filter((w) => !terms(w).some((t) => ASK_WORDS.has(t))).join(" ") : question, ctx, { max: 8, floor: 0.4, need: 0.34 }).filter((u) => !u.q && u.terms.length >= 2);
  // "When should I come back?" is all common words: look for the same question in the meeting and take its answer.
  if (!hits.length) {
    const asked = new Set(rawWords(question).filter((w) => w.length > 3));
    const twin = ctx.units.filter((u) => u.q).map((u) => ({ u, s: new Set(rawWords(u.raw).filter((w) => asked.has(w))).size })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s)[0]?.u;
    if (twin) hits = ctx.units.slice(twin.n + 1, twin.n + 3).filter((u) => !u.q && u.terms.length >= 2).slice(0, 1).map((u) => ({ ...u, score: 1 }));
    else if (bonus && !about.length) hits = ctx.units.filter((u) => !u.q && u.terms.length >= 2 && bonus(u) > 0 && (!/how much|cost/i.test(question) || COST.test(u.raw))).map((u) => ({ ...u, score: salience(u, ctx) })).sort((a, b) => b.score - a.score).slice(0, 2);
  }
  if (bonus) hits = hits.map((u) => ({ ...u, score: u.score + bonus(u) })).sort((a, b) => b.score - a.score);
  if (hits.length) hits = hits.filter((u) => u.score >= hits[0].score * 0.6).slice(0, 3);
  if (!hits.length) return [line("I couldn't find that in this meeting. Try the words people actually used.")];
  return hits.sort((a, b) => a.n - b.n).map((u) => line(`${hits.length > 1 ? "- " : ""}${ctx.who(u.speaker) ? `**${ctx.who(u.speaker)}:** ` : ""}“${tidy(u.raw)}${withDetail(u, ctx, (x) => hits.some((y) => y.n === x.n)) ? ` ${tidy(ctx.units[u.n + 1].raw)}` : ""}”`, [u.i]));
}

/** Answer from every saved meeting: the best moments, grouped by meeting. */
export function instantAskAll({ meetings, question, now = Date.now() }) {
  const want = WANTS.find(([re]) => re.test(question))?.[1];
  const recent = /\b(?:last|past) (?:7 days|week)|this week\b/i.test(question);
  const list = meetings.filter((m) => m.segments?.length).filter((m) => !recent || now - (m.createdAt || 0) < 7.5 * 864e5).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!list.length) return [line(recent ? "No meetings with a transcript in the last 7 days." : "No saved meetings with a transcript yet.")];
  const head = (m) => line(`**${m.title || "Untitled meeting"}** (${new Date(m.createdAt || now).toLocaleDateString([], { month: "short", day: "numeric" })})`);
  const out = [];
  if (want && want !== "email") {
    for (const m of list.slice(0, 20)) {
      const a = instantAsk({ segments: m.segments, notes: m.notes, question: want === "summary" ? "summary" : question, title: m.title, attendees: m.attendees || [] }).filter((l) => l.text.startsWith("- ")).slice(0, 6);
      if (a.length) out.push(head(m), ...a.map((l) => line(l.text)), line(""));
    }
    return out.length ? out : [line("I didn't find any in your saved meetings.")];
  }
  const scored = list.map((m) => {
    const ctx = buildContext({ segments: m.segments, attendees: m.attendees || [] });
    const hits = relevant(question, ctx, { max: 3, floor: 0.6, need: 0.34 }).filter((u) => !u.q);
    return { m, ctx, hits, s: (hits[0]?.score || 0) + 2 * overlap(terms(m.title || ""), terms(question)) };
  }).filter((x) => x.hits.length).sort((a, b) => b.s - a.s);
  for (const { m, ctx, hits } of scored.filter((x) => x.s >= scored[0].s * 0.5).slice(0, 5)) {
    out.push(head(m), ...hits.slice(0, 2).sort((a, b) => a.n - b.n).map((u) => line(`- ${ctx.who(u.speaker) ? `${ctx.who(u.speaker)}: ` : ""}“${tidy(u.raw)}” (${shortTs(u.t)})`)), line(""));
  }
  return out.length ? out : [line("I couldn't find that in your saved meetings. Try the words people actually used.")];
}
