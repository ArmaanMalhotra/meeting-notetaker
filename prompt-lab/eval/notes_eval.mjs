// Scores the no-key instant notes. Usage: node prompt-lab/eval/notes_eval.mjs FILE [--app DIR] [--show]
//   FILE    {"meetings":[{segments, notes, key_facts:[{fact, segs}], corrections:[{old, new, old_segs, new_segs}]}]}.
//           Without key_facts, the moments that answer the set's questions count as the facts to find.
//   --app   another checkout's web/js, to compare versions
// facts       = key facts with a line that points at the right moment and shares a number or a third of the words
// corrections = for facts that changed: is the current one there, and is the old one ever shown as if it still held?
// numbers     = lines with a number that isn't in the moment they point at (should be 0)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const args = process.argv.slice(2), show = args.includes("--show");
const js = args.includes("--app") ? path.resolve(args[args.indexOf("--app") + 1]) : path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/js");
const load = (dir, f) => import(pathToFileURL(path.join(dir, f)));
const { instantEnhance } = await load(js, "instant.js");
// The measuring always uses this checkout's word tools, so two versions are judged the same way.
const { numberValues, terms } = await load(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/js"), "words.js");

const total = { meetings: 0, facts: 0, found: 0, lines: 0, words: 0, firstPerson: 0, wrongNumbers: 0, corrections: 0, currentShown: 0, oldAsCurrent: 0, oldMarked: 0 };
for (const m of JSON.parse(fs.readFileSync(args[0], "utf8")).meetings) {
  total.meetings++;
  const lines = instantEnhance({ segments: m.segments, notes: m.notes || "" }).filter((l) => l.text.includes("[ai] ")).map((l) => ({ text: l.text.replace(/^\s*- \[ai\] /, ""), cites: [...l.citations] })).filter((l) => l.cites.length);
  const share = (a, b) => { const A = new Set(terms(a)), B = new Set(terms(b)); return [...A].filter((x) => B.has(x)).length / (A.size || 1); };
  const facts = m.key_facts || m.questions.filter((q) => q.type === "answered").map((q) => ({ fact: null, segs: q.gold }));
  for (const f of facts) {
    const nums = f.fact ? numberValues(f.fact) : [];
    const ok = lines.some((l) => l.cites.some((c) => f.segs.includes(c)) && (!f.fact || share(f.fact, l.text) >= 1 / 3 || nums.some((n) => numberValues(l.text).includes(n))));
    total.facts++; if (ok) total.found++; else if (show) console.log(`  [no line] ${m.id}: ${f.fact ?? m.segments[f.segs[0]].text}`);
  }
  for (const l of lines) {
    total.lines++; total.words += l.text.split(/\s+/).length;
    if (/\b(?:I|I'm|I'd|I'll|I've|my|me)\b/.test(l.text)) total.firstPerson++;
    const said = new Set(l.cites.flatMap((c) => numberValues(m.segments[c].text)));
    // "(by Friday, Dec 18)" is worked out from the meeting's date, so it isn't checked here.
    if (numberValues(l.text.replace(/^[^:]{1,30}: |\(by [^)]*\)$|Speaker \d+/g, "")).some((n) => !said.has(n))) { total.wrongNumbers++; if (show) console.log(`  [number] ${m.id}: ${l.text}`); }
  }
  for (const c of m.corrections || []) {
    const tell = (x, y) => { const other = new Set([...terms(y), ...numberValues(y).map(String)]); return [...terms(x), ...numberValues(x).map(String)].filter((w) => !other.has(w)); };
    const has = (l, words) => { const t = new Set([...terms(l.text), ...numberValues(l.text).map(String)]); return words.some((w) => t.has(w)); };
    const onlyOld = tell(c.old, c.new), onlyNew = tell(c.new, c.old), marked = (l) => /^Replaced earlier:|\(changed later\)$/.test(l.text);
    const current = lines.some((l) => l.cites.some((x) => c.new_segs.includes(x)) && has(l, onlyNew) && !marked(l));
    const stale = lines.filter((l) => l.cites.some((x) => c.old_segs.includes(x)) && has(l, onlyOld) && !has(l, onlyNew));
    total.corrections++; if (current) total.currentShown++;
    if (stale.some((l) => !marked(l))) total.oldAsCurrent++; else if (stale.length) total.oldMarked++;
    if (show) console.log(`  [changed] ${m.id}: ${c.old} → ${c.new}: ${current ? "current shown" : "current missing"}, ${stale.length ? (stale.every(marked) ? "old marked" : "OLD SHOWN AS CURRENT") : "old left out"}`);
  }
}
const t = total;
console.log(`${t.meetings} meetings, ${(t.lines / t.meetings).toFixed(1)} lines each, ${(t.words / t.lines).toFixed(1)} words a line, ${Math.round((100 * t.firstPerson) / t.lines)}% still in the first person`);
console.log(`facts found ${t.found}/${t.facts} (${Math.round((100 * t.found) / t.facts)}%), lines with a number that wasn't said there: ${t.wrongNumbers}`);
if (t.corrections) console.log(`changed facts ${t.corrections}: current version shown ${t.currentShown}, old one shown as if it still held ${t.oldAsCurrent}, old one marked as replaced ${t.oldMarked}`);
