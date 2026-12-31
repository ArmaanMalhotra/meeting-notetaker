// Scores the no-key Ask answers. Usage: node prompt-lab/eval/ask_eval.mjs [--file FILE] [--ranks SCORES] [--show] [--all]
//   --file  a set of the form {"meetings":[{segments, questions}]} instead of ask_questions.json + cases/
//   --ranks the ranking model's scores, made by ask_ranks.mjs. Without it: the words alone
//   --show  print every answer that wasn't right     --all  print every answer
// right      = quotes a moment that answers (and mostly those), or says nothing was found when nothing was said;
//              for an undecided question it must also say that it's open
// misleading = answers, but without any moment that answers the question
// missed     = says nothing was found although it was discussed
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { instantAsk } = await import(path.join(here, "../../web/js/ask.js"));
const args = process.argv.slice(2), file = args.includes("--file") ? args[args.indexOf("--file") + 1] : null;

function readCase(name) {
  const lines = fs.readFileSync(path.join(here, "cases", name, "transcript.txt"), "utf8").trim().split("\n");
  const segs = lines.map((l, idx) => { const m = l.match(/^\[(\d+):(\d+):(\d+)\]\s*(?:([^:]{1,30}):\s)?(.*)$/); return { idx, start: +m[1] * 3600 + +m[2] * 60 + +m[3], speaker: m[4] || null, text: m[5] }; });
  segs.forEach((s, k) => { s.end = segs[k + 1]?.start ?? s.start + 5; });
  return segs;
}
const ranks = args.includes("--ranks") ? new Map(JSON.parse(fs.readFileSync(args[args.indexOf("--ranks") + 1], "utf8")).flatMap((m) => m.questions.map((q, k) => [`${m.name}|${q.q}|${q.until ?? ""}`, m.scores[k].alone.map((a, i) => [a, m.scores[k].prev[i]])]))) : null;
export function sampleSets() {
  const all = JSON.parse(fs.readFileSync(path.join(here, "ask_questions.json"), "utf8"));
  return [...new Set(all.map((q) => q.case))].map((name) => ({ name, segments: readCase(name), questions: all.filter((q) => q.case === name) }));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
let sets;
if (file) sets = JSON.parse(fs.readFileSync(file, "utf8")).meetings.map((m) => ({ name: m.id, segments: m.segments, questions: m.questions }));
else sets = sampleSets();

const NOTHING = /couldn't find|don't hear|didn't come up|wasn't discussed|didn't hear/i, OPEN = /still open|not (?:yet )?(?:decided|settled|approved)|undecided|no decision|isn't (?:decided|settled)/i;
const tally = {}, bump = (k, r, bold) => { const t = (tally[k] ??= { n: 0, right: 0, misleading: 0, missed: 0, partly: 0, bold: 0 }); t.n++; t[r]++; if (bold) t.bold++; };
for (const { name, segments, questions } of sets) for (const q of questions) {
  const segs = q.until != null ? segments.slice(0, q.until + 1) : segments;
  const lines = instantAsk({ segments: segs, question: q.q, relevance: ranks?.get(`${name}|${q.q}|${q.until ?? ""}`) || null });
  const cites = [...new Set(lines.flatMap((l) => [...l.citations]))], text = lines.map((l) => l.text).join("\n");
  const none = !cites.length && NOTHING.test(text);
  const hit = cites.some((i) => q.gold.includes(i)), stray = cites.filter((i) => !q.gold.includes(i) && !(q.also_ok || []).includes(i)).length;
  let r;
  if (q.type === "absent") r = none ? "right" : "misleading";
  else if (none) r = "missed";
  else if (!hit) r = "misleading";
  else r = stray > cites.length / 2 || (q.type === "undecided" && !OPEN.test(text)) ? "partly" : "right";
  const bold = r === "misleading" && !/not sure this answers|said for certain|exact answer/i.test(text);
  bump("all", r, bold); bump(q.type, r, bold); if (file) bump(name, r, bold);
  if (args.includes("--all") || (args.includes("--show") && r !== "right")) console.log(`[${r}] ${name}${q.until != null ? ` (up to line ${q.until})` : ""} ${q.type}: ${q.q}\n${lines.map((l) => `      ${l.text}`).join("\n")}`);
}
const pct = (a, b) => `${Math.round((100 * a) / b)}%`.padStart(5);
console.log("".padEnd(28), "    n  right  partly  missed  misleading (without a warning)");
for (const [k, t] of Object.entries(tally)) console.log(k.padEnd(28), String(t.n).padStart(5), pct(t.right, t.n), " ", pct(t.partly, t.n), " ", pct(t.missed, t.n), "    ", pct(t.misleading, t.n), " ", pct(t.bold, t.n));
}
