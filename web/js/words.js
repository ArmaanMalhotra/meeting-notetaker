// Words and numbers: the small text tools the instant notes and Ask are built on.

// ---------- words ----------

const STOP = new Set(("a about above actually after again all almost already also although always am an and another any anybody anyone anything anyway are aren't around as ask at away back basically be because been before being below between both bit but by came can can't cannot come comes coming could couldn't course cos cuz day definitely did didn't do does doesn't doing don't done down during each either else enough especially even ever every everybody everyone everything exactly far few fine first for from further get gets getting give given go goes going gonna good got gotta great guess guys had has hasn't have haven't having he he'd he'll he's hello her here hers hey hi him his honestly how however i i'd i'll i'm i've if in instead into is isn't it it'd it'll it's its itself just keep kind kinda know last later least less let let's like little look looking looks lot lots made make makes making many may maybe me mean means might mine more most much must my myself need needs never next nice no nobody none nor not nothing now of off oh ok okay on once one ones only onto or other others our ours out over own particular perfect perhaps please point pretty probably put quite rather really right said same saw say saying says second see seem seems seen she she'd she'll she's should shouldn't show since so some somebody someone something sometimes somewhere soon sorry sort still stuff such sure take taken taking talk talked talking tell than thank thanks that that'd that'll that's the their theirs them themselves then there there's these they they'd they'll they're they've thing things think thinking this those though thought three through till time times to today together told too took totally towards tried try trying two uh um under until up upon us use used using usually very via wait wanna want wanted wants was wasn't way we we'd we'll we're we've well went were weren't what what's whatever when where which while who whole whom whose why will wish with within without won't wonder wondering work works would wouldn't wow yeah year yep yes yesterday yet you you'd you'll you're you've your yours yourself hm hmm mm mmhmm huh ah alright anymore bunch eh er th wh yu whatnot blah").split(" "));

const SUFFIXES = [[/ies$/, "y"], [/(ss|sh|ch|x)es$/, "$1"], [/([^s])s$/, "$1"], [/(..[^aeiou])ing$/, "$1"], [/(..[^aeiou])ed$/, "$1"], [/(...)(?:ation|ment|ness)$/, "$1"], [/(..)al$/, "$1"], [/(...)e$/, "$1"]];
const IRREGULAR = new Map(("lost lose,sent send,wrote write,written write,bought buy,chose choose,chosen choose,broke break,broken break,sold sell,paid pay,left leave,built build,spent spend,held hold,met meet,ran run,began begin,begun begin,taught teach,thought think,brought bring,caught catch,fell fall,grew grow,grown grow,drove drive,flew fly,ate eat,slept sleep,won win,hurt hurt,led lead,heard hear,found find,felt feel,kept keep,shipped ship,children child,people person,women woman,men man,teeth tooth,feet foot,spoke speak,spoken speak,drew draw,drawn draw,hid hide,stole steal,fought fight,forgot forget,forgotten forget,lent lend,rose rise,risen rise,wore wear,signups signup").split(",").map((x) => x.split(" ")));
export const stem = (w0) => {
  const w = IRREGULAR.get(w0) || w0;
  if (w.length <= 3 || /\d/.test(w)) return w;
  let s = w.replace(/'s$/, "");
  for (const [re, to] of SUFFIXES) { const t = s.replace(re, to); if (t !== s && t.length > 2) s = t; }
  return s.replace(/([^aeioulsz])\1$/, "$1");
};
export const rawWords = (t) => (t || "").toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}][\p{L}\p{N}'%.-]*[\p{L}\p{N}%]|[\p{L}\p{N}]/gu) || [];
export const isContent = (w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w));
/** A short mark of a text: tells whether it changed, and holds none of its words. */
export function mark(s) { let a = 0xdeadbeef, b = 0x41c6ce57; for (const c of s) { const k = c.codePointAt(0); a = Math.imul(a ^ k, 2654435761); b = Math.imul(b ^ k, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }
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
export const related = (w) => { const out = new Set(); for (const g of RELATED) if (g.has(w)) for (const x of g) if (x !== w) out.add(x); return out; };

// ---------- numbers ----------

const ONES = new Map("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ").map((w, i) => [w, i]));
const TENS = new Map("twenty thirty forty fifty sixty seventy eighty ninety".split(" ").map((w, i) => [w, (i + 2) * 10]));
const SCALE = new Map([["hundred", 100], ["thousand", 1e3], ["grand", 1e3], ["k", 1e3], ["million", 1e6], ["m", 1e6], ["billion", 1e9]]);
/** Every number in a text as a plain value: "10K", "$10,000" and "ten thousand" are all 10000, "a hundred and four" is 104,
 * "six point two" is 6.2 and "one and a half" is 1.5. */
export function numberValues(text) {
  const out = [];
  const ws = (text || "").toLowerCase().replace(/(\d),(?=\d{3})/g, "$1").replace(/(\d)(k|m)\b/g, "$1 $2").match(/\d+(?:\.\d+)?|[a-z]+|[,.;:?!]/g) || [];
  // `sum` holds finished thousands ("seven thousand" …), `cur` the part being said, `room` what can still be added to it.
  let sum = 0, cur = null, room = 0, linked = false;
  const flush = () => { if (cur != null || sum) out.push(sum + (cur || 0)); sum = 0; cur = null; room = 0; linked = false; };
  let skip = 0;
  ws.forEach((w, k) => {
    if (skip) { skip--; return; }
    if (cur != null && w === "point" && ONES.get(ws[k + 1]) < 10) {
      let d = ""; while (ONES.get(ws[k + 1 + d.length]) < 10) d += ONES.get(ws[k + 1 + d.length]);
      cur = +`${cur}.${d}`; room = 0; skip = d.length; return;
    }
    if (cur != null && w === "and" && ws[k + 1] === "a" && ws[k + 2] === "half") { cur += 0.5; room = 0; skip = 2; return; }
    const digit = /^\d/.test(w), v = digit ? +w : ONES.has(w) ? ONES.get(w) : TENS.has(w) ? TENS.get(w) : null;
    if (v != null) {
      // "seven thousand" + "six" (hundred), "a hundred" + ("and") "four", "twenty" + "five"
      const next = ws[k + 1], group = v * (next === "hundred" ? 100 : 1);
      if (!digit && cur != null && room > v && v > 0) { cur += v; room = TENS.has(w) ? 10 : 0; }
      else if (!digit && cur == null && sum && group < 1000 && !linked) { cur = v; room = TENS.has(w) ? 10 : 0; }
      else if (!digit && cur == null && sum && linked && v < 100) { cur = v; room = TENS.has(w) ? 10 : 0; }
      else { flush(); cur = v; room = !digit && TENS.has(w) ? 10 : 0; }
      linked = false;
    } else if (SCALE.has(w)) {
      const s = SCALE.get(w);
      if (cur == null && !sum) { if (ws[k - 1] === "a" && s >= 100 && !/^(?:k|m|grand)$/.test(w)) { cur = 1; } else return; }
      if (s === 100) { cur = (cur ?? 1) * 100; room = 100; } else { sum += (cur ?? 0) * s; if (cur == null) sum *= s; cur = null; room = 0; if (/\d/.test(ws[k - 1])) flush(); }
      linked = false;
    } else if (w === "and" && (room === 100 || (sum && cur == null))) linked = true;
    else flush();
  });
  flush();
  return out;
}

// Everyday words for the same thing, used when a question is put differently from how it was said.
const SAME = [
  "price pricing cost charge fee pay payment quote copay", "budget money fund funding spend afford", "launch release ship live rollout", "raise salary pay compensation increase wage",
  "medicine medication med drug prescribe prescription antibiotic pill tablet", "dose dosage milligram mg", "bug crash issue error break problem defect fault trouble complaint wrong glitch",
  "outage down offline incident downtime crash", "fix repair resolve solve patch renew renewal", "late delay slip behind postpone push reschedule", "leave quit resign depart exit", "hire hiring recruit headcount recruiting engineer job",
  "exam midterm test quiz", "homework assignment pset coursework", "document doc report file", "renew renewal contract extend", "customer client user account shopper", "approve approval signoff greenlight permission",
  "feature request functionality export integration", "venue place location room hall studio space", "food snack lunch catering meal dinner menu", "kid child son daughter baby", "pain hurt ache sore", "buy purchase order", "cancel scrap drop call-off",
  "signup registration register enrol enroll", "deadline due", "boss manager supervisor", "vacation holiday trip travel", "contagious infectious spread", "discount volume cheaper", "oncall on-call paged pager", "chapter reading read", "ticket case",
  "hard difficult tough tricky", "swap switch change replace", "start begin kickoff", "finish complete done wrap", "teammate colleague coworker", "email mail message", "phone call ring", "car drive ride lift", "volunteer helper",
  "microphone mic audio sound", "guest speaker visitor", "episode show podcast", "sponsor sponsorship advert ad ads", "picture photo image", "cause reason", "alert alarm notification", "senior junior level seniority", "big size large dimension square",
  "house home apartment flat place", "rent lease", "doctor physician gp", "nurse clinic hospital", "surgery operation procedure", "teacher professor instructor", "class lecture course lesson", "grade mark score", "paper essay",
  "money cash", "refund reimburse reimbursement", "invoice bill", "insurance coverage policy", "warranty guarantee", "agree agreement", "meet meeting", "website site page web", "video clip film footage", "picture poster flyer design", "computer laptop machine",
  "password login signin sso", "security safety", "revenue sales income", "profit margin", "growth grow increase", "decrease drop decline fall", "goal target objective", "risk danger threat", "win success", "strategy plan approach", "schedule calendar timetable",
  "shift hour rota rotation", "driver driving", "hotel accommodation stay lodging airbnb", "flight plane fly airport", "train bus transport", "weather rain forecast", "band music dj song", "drink bar beer wine", "invite invitation", "parent mum mom dad mother father",
  "husband wife spouse partner", "physio physiotherapy therapy exercise", "allergy allergic reaction", "symptom fever cough", "temperature fever", "counter countertop worktop", "delivery deliver shipping arrive arrival", "supplier vendor contractor provider", "worker staff employee team",
  "fired dismissed sacked laid-off", "candidate applicant interviewee", "offer proposal", "survey poll questionnaire", "feedback review comment", "data number figure statistic", "test trial pilot experiment beta", "store shop", "print printing", "deposit downpayment upfront",
].map((g) => new Set(g.split(" ").flatMap((w) => [w, stem(w)])));
/** Other words for the same thing. */
export const sameAs = (w) => { const out = new Set(); for (const g of SAME) if (g.has(w)) for (const x of g) if (x !== w) out.add(x); return out; };
// Doing-words are often swapped when people ask ("who's writing it" / "I'll draft it"), so missing one means little.
const VERBS = new Set("add ask audit begin book break bring build buy call cancel cause change check choose clean close collect come complete cover create cut delay deliver design do draft drive edit email fail finish fix get give go grow handle happen hear help hire hold improve increase invite join keep lead learn leave let lose make manage mean meet miss move need offer open order organize pay pick plan postpone prepare present promise provide publish push put reach record reduce remove rent repair replace report request review run say schedule sell send set share ship show sign spend start stay stop suggest take talk teach tell test think train try turn update upgrade use visit volunteer wait want watch win work write arrive attend bake carry eat feel fly pack paint perform print raise return sing speak sort store wear".split(" ").map(stem));
export const isVerb = (st) => VERBS.has(st);
const STOP_STEMS = new Set([...STOP].filter((w) => !w.includes("'")).map(stem));
export const isFiller = (w) => (/(?:ing|ed|s)$/.test(w) && STOP_STEMS.has(stem(w))) || /^(?:who|what|when|where|how|why|there|here|that|it|let)'s$/.test(w);
