// Writes one row of numbers per transcript line and question, for ask_fit.py. Usage: node ask_features.mjs SETS.json OUT.json
//   SETS.json is made by ask_ranks.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const js = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/js/");
const { features } = await import(js + "ask.js"), { buildContext } = await import(js + "instant.js");
const out = [];
for (const m of JSON.parse(fs.readFileSync(process.argv[2], "utf8"))) m.questions.forEach((q, k) => {
  const segments = q.until != null ? m.segments.slice(0, q.until + 1) : m.segments, s = m.scores?.[k];
  const f = features(q.q, buildContext({ segments }), s ? s.alone.map((a, i) => [a, s.prev[i]]) : null);
  out.push({ meeting: m.name, group: m.group, q: q.q, type: q.type, gold: q.gold, also: q.also_ok || [], rows: f.rows, none: f.none });
});
fs.writeFileSync(process.argv[3], JSON.stringify(out));
