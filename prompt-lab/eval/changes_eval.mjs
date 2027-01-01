// Scores how well facts that were changed later are noticed. Usage: node prompt-lab/eval/changes_eval.mjs FILE [--show]
//   FILE  {"meetings":[{segments, corrections:[{old, new, old_segs, new_segs}]}]}; corrections is [] when nothing changed
// caught = the outdated sentence is marked, and points at the current one
// wrong  = a sentence marked as outdated that still holds (worse than missing one)
import fs from "node:fs";
import { buildContext } from "../../web/js/instant.js";

const show = process.argv.includes("--show"), t = { changes: 0, caught: 0, marked: 0, wrong: 0, quiet: 0, quietOk: 0 };
for (const m of JSON.parse(fs.readFileSync(process.argv[2], "utf8")).meetings) {
  const { units, replaced } = buildContext(m), pairs = [...replaced].map(([k, u]) => ({ old: units[k], now: u }));
  const fits = (p, c) => c.old_segs.includes(p.old.i) && (c.new_segs.includes(p.now.i) || p.now.i >= Math.min(...c.new_segs));
  // The old value repeated in a nearby line counts as the same change, so wrong means: points at something else, or nothing changed.
  const wrong = pairs.filter((p) => !m.corrections.some((c) => fits(p, c) || (c.new_segs.includes(p.now.i) && c.old_segs.some((i) => Math.abs(i - p.old.i) <= 3))));
  for (const c of m.corrections) { t.changes++; const ok = pairs.some((p) => fits(p, c)); if (ok) t.caught++; else if (show) console.log(`[missed] ${m.id}: ${c.old} → ${c.new}\n${[...new Set([...c.old_segs, ...c.new_segs])].map((i) => `    ${i} ${m.segments[i].text}`).join("\n")}`); }
  t.marked += pairs.length; t.wrong += wrong.length;
  if (!m.corrections.length) { t.quiet++; if (!pairs.length) t.quietOk++; }
  if (show) for (const p of wrong) console.log(`[wrong] ${m.id}: “${p.old.raw}” ← “${p.now.raw}”`);
}
console.log(`${t.caught} of ${t.changes} changes caught; ${t.wrong} of ${t.marked} sentences marked wrongly; ${t.quietOk} of ${t.quiet} conversations without a change left alone`);
